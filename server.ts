import express from 'express';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocket, WebSocketServer } from 'ws';
import { isDifficultyMode } from './src/engine/index.ts';
import {
  isRankedPlayerCount,
  type LeaderboardPeriod,
} from './src/lib/rankingConfig.ts';
import { createLastDonkeyDb } from './src/server/db.ts';
import { AuthService, type AuthenticatedAccountDetails } from './src/server/authService.ts';
import {
  OAUTH_EXCHANGE_COOKIE,
  OAUTH_NONCE_COOKIE,
  buildOAuthCookieHeader,
  consumeGoogleExchangeTicket,
  consumeGoogleNativeNonce,
  consumeGoogleOAuthState,
  consumeGoogleStartTicket,
  createGoogleAuthorizationRequest,
  exchangeGoogleCodeForProfile,
  getAppUrl,
  getFirebaseProjectId,
  getGoogleWebClientId,
  isAllowedRequestOrigin,
  isFirebaseAuthConfigured,
  isGoogleNativeIdTokenConfigured,
  isHttpsAppUrl,
  issueGoogleExchangeTicket,
  issueGoogleNativeNonce,
  issueGoogleStartTicket,
  parseAllCookies,
  renderOAuthCallbackHtml,
  resolveOAuthCookieSameSite,
  verifyFirebaseIdToken,
  verifyGoogleIdToken,
  type NativeGoogleAuthPurpose,
} from './src/server/googleOAuth.ts';
import { isAuthorizedAdminAccount } from './src/server/adminAuth.ts';
import { AdminService } from './src/server/adminService.ts';
import { NotificationService } from './src/server/notificationService.ts';
import { LeaderboardService } from './src/server/leaderboardService.ts';
import {
  ProfileStore,
  resolveServerOwnershipIdentity,
  type MatchStandingEntry,
} from './src/server/profileStore.ts';
import { getFaceModelBuffer } from './src/server/avatarFaceValidator.ts';
import { createMultiplayerRuntime } from './src/server/wsHandler.ts';
import { buildAndroidAssetLinks } from './src/server/assetLinks.ts';
import {
  buildCanonicalInviteRedirectPath,
  buildOpenGraphMetadata,
  injectOpenGraphHtml,
  isSocialPreviewCrawler,
  parseInviteRouteParams,
  resolvePublicOrigin,
} from './src/server/inviteMetadata.ts';
import { resolveAndroidUpdatePolicy } from './src/server/appUpdatePolicy.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const parsedPort = Number(process.env.PORT);
const PORT =
  Number.isInteger(parsedPort) && parsedPort > 0 && parsedPort <= 65535 ? parsedPort : 3000;
const isProduction = process.env.NODE_ENV === 'production';

function resolveTrustProxy(raw: string | undefined, prod: boolean): boolean | number {
  const defaultValue = prod || isHttpsAppUrl() ? 1 : false;
  if (!raw || raw.trim() === '') return defaultValue;
  const normalized = raw.trim().toLowerCase();
  if (normalized === 'false' || normalized === '0') return false;
  if (normalized === 'true') return true;
  const hops = Number(normalized);
  if (Number.isInteger(hops) && hops > 0) return hops;
  return defaultValue;
}

const MATCH_LEASE_RENEW_INTERVAL_MS = 30_000;
const STALE_MATCH_RECONCILE_INTERVAL_MS = 60_000;
const SHUTDOWN_PERSISTENCE_TIMEOUT_MS = 2_500;
const SHUTDOWN_HTTP_DRAIN_TIMEOUT_MS = 1_500;

const serverOwnership = resolveServerOwnershipIdentity();
const OAUTH_LINK_COOKIE = 'ld_google_link';
const db = createLastDonkeyDb();
const profileStore = new ProfileStore(db, serverOwnership);
const authService = new AuthService(db, profileStore);
const leaderboardService = new LeaderboardService(db);
const notificationService = new NotificationService(db);
const adminService = new AdminService(db);
const runtime = createMultiplayerRuntime({ db, profileStore, authService, leaderboardService });
const { roomManager } = runtime;
const startedAtMs = Date.now();
let isShuttingDown = false;

function createIpRateLimiter(opts: {
  windowMs: number;
  maxRequests: number;
  maxTrackedIps?: number;
}) {
  const hits = new Map<string, number[]>();
  const maxTracked = opts.maxTrackedIps ?? 2000;
  return (req: express.Request): boolean => {
    const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
    const now = Date.now();
    const recent = (hits.get(clientIp) ?? []).filter((ts) => now - ts < opts.windowMs);
    if (recent.length >= opts.maxRequests) {
      hits.set(clientIp, recent);
      return false;
    }
    recent.push(now);
    hits.set(clientIp, recent);
    if (hits.size > maxTracked) {
      const oldestIp = hits.keys().next().value;
      if (oldestIp) hits.delete(oldestIp);
    }
    return true;
  };
}

// Supports both registered session tokens (lds_...) and legacy guest tokens (ply_...:secret) via AuthService.

async function startServer() {
  await db.init();
  const reviewerSync = await authService.syncPlayReviewerAccountFromEnv();
  if (reviewerSync.status === 'error') {
    console.warn(
      `[server] Play reviewer account sync skipped (${reviewerSync.code}): ${reviewerSync.message}`
    );
  } else if (reviewerSync.status !== 'disabled') {
    console.log(
      `[server] Play reviewer account ready (status=${reviewerSync.status}, email=${reviewerSync.account.emailMasked ?? 'masked'}, rankedEligible=${reviewerSync.account.isVerifiedRegistered}).`
    );
  }
  const interruptedCount = await profileStore.reconcileStaleOngoingMatches();
  if (interruptedCount > 0) {
    console.log(
      `[server] Marked ${interruptedCount} stale ongoing online match(es) as interrupted on startup.`
    );
  }
  console.log(
    `[server] Persistence ready (${db.dialectLabel}, deployment=${serverOwnership.deploymentId}, legacyRecovery=${serverOwnership.canSweepLegacyRows ? 'enabled' : 'disabled'}).`
  );

  // Periodically renew database ownership leases ONLY for active in-memory online matches
  // hosted by this process (performs zero DB calls when idle).
  let leaseRenewInFlight = false;
  const leaseRenewTimer = setInterval(() => {
    if (isShuttingDown || leaseRenewInFlight) return;
    const activeMatchIds = roomManager.getActiveOnlineMatchIds();
    if (activeMatchIds.length === 0) return;
    leaseRenewInFlight = true;
    void profileStore
      .renewMatchLeases(activeMatchIds)
      .catch((err) => {
        console.error(
          '[server] Failed to renew active match leases:',
          err instanceof Error ? err.message : err
        );
      })
      .finally(() => {
        leaseRenewInFlight = false;
      });
  }, MATCH_LEASE_RENEW_INTERVAL_MS);
  if (typeof leaseRenewTimer.unref === 'function') {
    leaseRenewTimer.unref();
  }

  // Periodically sweep genuinely expired leases from crashed peer instances in THIS same
  // deployment (plus legacy NULL-owner rows strictly when enabled on Render production).
  let staleReconcileInFlight = false;
  const staleReconcileTimer = setInterval(() => {
    if (isShuttingDown || staleReconcileInFlight) return;
    staleReconcileInFlight = true;
    void profileStore
      .reconcileStaleOngoingMatches()
      .then((recoveredCount) => {
        if (recoveredCount > 0) {
          console.log(
            `[server] Recovered ${recoveredCount} expired ongoing online match(es) from crashed instance.`
          );
        }
      })
      .catch((err) => {
        console.error(
          '[server] Failed to reconcile stale ongoing matches:',
          err instanceof Error ? err.message : err
        );
      })
      .finally(() => {
        staleReconcileInFlight = false;
      });
  }, STALE_MATCH_RECONCILE_INTERVAL_MS);
  if (typeof staleReconcileTimer.unref === 'function') {
    staleReconcileTimer.unref();
  }

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', resolveTrustProxy(process.env.TRUST_PROXY, isProduction));

  // Iframe-safe baseline security headers
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  app.patch('/api/profile/me', express.json({ limit: '2mb' }));
  app.use(express.json({ limit: '64kb' }));

  // Liveness & readiness health check (never exposes credentials, room codes, tokens, or player data)
  const handleHealth = async (req: express.Request, res: express.Response) => {
    res.setHeader('Cache-Control', 'no-store');
    if (isShuttingDown) {
      res.status(503).json({
        ok: false,
        status: 'shutting_down',
      });
      return;
    }
    const includeDb = req.query.db === '1' || req.query.db === 'true';
    if (!includeDb) {
      res.status(200).json({
        ok: true,
        status: 'healthy',
        uptimeSeconds: Math.floor((Date.now() - startedAtMs) / 1000),
        activeRooms: roomManager.getRoomCount(),
      });
      return;
    }
    const dbHealth = await db.verifySchemaHealth();
    res.status(dbHealth.connected && dbHealth.schemaReady ? 200 : 503).json({
      ok: dbHealth.connected && dbHealth.schemaReady,
      status: dbHealth.connected && dbHealth.schemaReady ? 'healthy' : 'degraded',
      uptimeSeconds: Math.floor((Date.now() - startedAtMs) / 1000),
      activeRooms: roomManager.getRoomCount(),
      database: {
        ...dbHealth,
        deploymentId: serverOwnership.deploymentId,
        legacyRecovery: serverOwnership.canSweepLegacyRows,
      },
    });
  };
  const setHealthzCorsHeaders = (res: express.Response) => {
    // Public liveness check: allow cross-origin reads from the packaged Android shell recovery screen
    // with no credentials so it can detect 429/502/503/504 and honor Retry-After headers.
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
    res.setHeader('Access-Control-Expose-Headers', 'Retry-After');
    res.setHeader('Cache-Control', 'no-store');
  };
  app.options('/healthz', (_req, res) => {
    setHealthzCorsHeaders(res);
    res.status(204).end();
  });
  app.head('/healthz', (_req, res) => {
    setHealthzCorsHeaders(res);
    res.status(isShuttingDown ? 503 : 200).end();
  });
  app.get('/healthz', (req, res) => {
    setHealthzCorsHeaders(res);
    void handleHealth(req, res);
  });
  app.get('/api/health', (req, res) => {
    void handleHealth(req, res);
  });

  // Server-controlled Android release policy for backward-compatible update notifications
  // and Google Play In-App Updates (disabled by default until the signed AAB is live on Play).
  const allowUpdatePolicy = createIpRateLimiter({ windowMs: 60_000, maxRequests: 60 });
  app.get('/api/app-update/policy', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!allowUpdatePolicy(req)) {
      res.status(429).json({
        ok: false,
        error: 'Too many update policy requests. Please wait a moment.',
      });
      return;
    }
    res.status(200).json({
      ok: true,
      android: resolveAndroidUpdatePolicy(process.env),
    });
  });

  // Android App Links (Digital Asset Links) verification for com.lastdonkey.game
  app.get('/.well-known/assetlinks.json', (_req, res) => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.status(200).send(JSON.stringify(buildAndroidAssetLinks(), null, 2));
  });

  // Path-style invite route (/invite/<ROOMCODE>?invite=<TOKEN>):
  // Serve 200 HTML with room Open Graph tags to link-preview crawlers, and redirect
  // interactive browsers to /?room=<CODE>&invite=<TOKEN> preserving both parameters.
  app.get('/invite/:roomCode', (req, res, next) => {
    if (isSocialPreviewCrawler(req.header('user-agent'))) {
      next();
      return;
    }
    const inviteToken = typeof req.query.invite === 'string' ? req.query.invite : undefined;
    const redirectPath = buildCanonicalInviteRedirectPath(req.params.roomCode, inviteToken);
    res.setHeader('Cache-Control', 'no-store');
    res.redirect(302, redirectPath);
  });

  // Public Rooms discovery API (never leaks private rooms)
  app.get('/api/rooms/public', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ rooms: roomManager.getPublicRooms() });
  });

  const allowValidate = createIpRateLimiter({ windowMs: 60_000, maxRequests: 30 });
  const allowGuestCreate = createIpRateLimiter({ windowMs: 60_000, maxRequests: 15 });
  const allowRecovery = createIpRateLimiter({ windowMs: 15 * 60_000, maxRequests: 6 });
  const allowPracticeSave = createIpRateLimiter({ windowMs: 60_000, maxRequests: 30 });

  // Validate room code or invitation link before joining (works even when user isn't logged in)
  app.get('/api/rooms/validate', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!allowValidate(req)) {
      res.status(429).json({
        ok: false,
        error: 'Too many room validation requests. Please wait a moment.',
      });
      return;
    }

    const code = typeof req.query.code === 'string' ? req.query.code : '';
    const invite = typeof req.query.invite === 'string' ? req.query.invite : undefined;
    if (!code) {
      res.status(400).json({ ok: false, error: 'Room code is required.' });
      return;
    }
    const result = roomManager.validateRoomAccess(code, invite);
    if (!result.ok) {
      res.status(400).json(result);
      return;
    }
    res.json(result);
  });

  // Verify whether a stored room session is still rejoinable (POST body so sessionToken never enters URLs/logs)
  app.post('/api/rooms/session-status', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!allowValidate(req)) {
      res.status(429).json({
        valid: false,
        error: 'Too many session check requests. Please wait a moment.',
      });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const roomCode = typeof body.roomCode === 'string' ? body.roomCode : '';
    const sessionToken = typeof body.sessionToken === 'string' ? body.sessionToken : '';
    if (!roomCode || !sessionToken) {
      res.json({ valid: false });
      return;
    }
    res.json(roomManager.getRejoinableRoomSummary(roomCode, sessionToken));
  });

  // Intentional permanent departure from a reserved room while on the Home screen
  app.post('/api/rooms/leave-session', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!allowValidate(req)) {
      res.status(429).json({
        ok: false,
        error: 'Too many requests. Please wait a moment.',
      });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const roomCode = typeof body.roomCode === 'string' ? body.roomCode : '';
    const sessionToken = typeof body.sessionToken === 'string' ? body.sessionToken : '';
    if (!roomCode || !sessionToken) {
      res.status(400).json({ ok: false, error: 'Missing room session credentials.' });
      return;
    }
    const check = roomManager.validateSessionToken(roomCode, sessionToken);
    if (!check.ok) {
      res.json({ ok: true });
      return;
    }
    const leaveRes = roomManager.leaveRoom(check.roomCode, check.playerId);
    if (leaveRes.ok) {
      runtime.detachPlayer(check.roomCode, check.playerId, leaveRes.message ?? 'You left the room.');
    }
    res.json(leaveRes);
  });

  // WebRTC ICE server configuration (defaults to public Google STUN; optional TURN injected via server env)
  app.get('/api/voice/ice-config', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!allowValidate(req)) {
      res.status(429).json({
        ok: false,
        error: 'Too many requests. Please wait a moment.',
      });
      return;
    }
    const defaultIceServers: Array<{
      urls: string | string[];
      username?: string;
      credential?: string;
    }> = [
      { urls: 'stun:stun.l.google.com:19302' },
      { urls: 'stun:stun1.l.google.com:19302' },
    ];
    let iceServers = defaultIceServers;
    const rawEnv = process.env.WEBRTC_ICE_SERVERS_JSON?.trim();
    if (rawEnv) {
      try {
        const parsed = JSON.parse(rawEnv) as unknown;
        if (Array.isArray(parsed) && parsed.length > 0 && parsed.length <= 12) {
          const valid = parsed.filter(
            (entry): entry is { urls: string | string[]; username?: string; credential?: string } =>
              Boolean(entry && typeof entry === 'object') &&
              (typeof (entry as { urls?: unknown }).urls === 'string' ||
                (Array.isArray((entry as { urls?: unknown }).urls) &&
                  ((entry as { urls: unknown[] }).urls.every((u) => typeof u === 'string'))))
          );
          if (valid.length > 0) {
            iceServers = valid.map((item) => ({
              urls: item.urls,
              ...(typeof item.username === 'string' ? { username: item.username } : {}),
              ...(typeof item.credential === 'string' ? { credential: item.credential } : {}),
            }));
          }
        }
      } catch {
        // Fall back safely to default STUN servers if env JSON is malformed
      }
    }
    res.json({ ok: true, iceServers });
  });

  // =========================================================================
  // PLAYER PROFILES & GAME HISTORY REST API (Guest-first + Recovery Codes)
  // =========================================================================

  const requireAuthenticatedAccount = async (
    req: express.Request,
    res: express.Response
  ): Promise<AuthenticatedAccountDetails | null> => {
    const account = await authService.authenticateRequest(req.header('authorization'));
    if (!account) {
      res.status(401).json({ ok: false, error: 'Authentication required.' });
      return null;
    }
    return account;
  };

  const requireAuthenticatedProfile = async (
    req: express.Request,
    res: express.Response
  ): Promise<string | null> => {
    const account = await requireAuthenticatedAccount(req, res);
    return account ? account.playerId : null;
  };

  const requireAdminAccount = async (
    req: express.Request,
    res: express.Response
  ): Promise<AuthenticatedAccountDetails | null> => {
    const account = await requireAuthenticatedAccount(req, res);
    if (!account) return null;
    const allowed = await isAuthorizedAdminAccount(db, account);
    if (!allowed) {
      res.status(403).json({ ok: false, code: 'FORBIDDEN', error: 'Admin access required.' });
      return null;
    }
    return account;
  };

  const allowAuthMutation = createIpRateLimiter({ windowMs: 15 * 60_000, maxRequests: 25 });
  const allowVerificationSend = createIpRateLimiter({ windowMs: 15 * 60_000, maxRequests: 15 });
  const allowLeaderboardRead = createIpRateLimiter({ windowMs: 60_000, maxRequests: 90 });
  const allowNotificationsMutation = createIpRateLimiter({ windowMs: 60_000, maxRequests: 60 });
  const allowAdminMutation = createIpRateLimiter({ windowMs: 60_000, maxRequests: 30 });
  const allowAvatarReport = createIpRateLimiter({ windowMs: 15 * 60_000, maxRequests: 15 });
  const allowAvatarUpload = createIpRateLimiter({ windowMs: 60_000, maxRequests: 12 });
  const allowPublicAccountDeletion = createIpRateLimiter({
    windowMs: 15 * 60_000,
    maxRequests: 10,
  });

  // =========================================================================
  // PLAYER REGISTRATION, VERIFICATION & AUTHENTICATION API
  // =========================================================================

  app.get('/api/auth/providers', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ ok: true, providers: authService.getProviderStatus() });
  });

  app.get('/api/auth/google/url', async (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      if (!allowAuthMutation(req)) {
        res.status(429).json({
          ok: false,
          code: 'RATE_LIMITED',
          error: 'Too many sign-in attempts. Please wait a moment before trying again.',
        });
        return;
      }

      const existing = await authService.authenticateRequest(req.header('authorization'));
      const guestPlayerId = existing && existing.isGuest ? existing.playerId : null;
      const authReq = createGoogleAuthorizationRequest({ guestPlayerId });
      if (!authReq.ok) {
        res.status(503).json({ ok: false, code: authReq.code, error: authReq.message });
        return;
      }

      const startTicket = issueGoogleStartTicket(guestPlayerId);
      const startUrl = `${getAppUrl()}/auth/google/start?ticket=${encodeURIComponent(startTicket)}`;

      const secureCookie = req.secure || isHttpsAppUrl();
      const sameSite = resolveOAuthCookieSameSite({
        secure: secureCookie,
        secFetchSite: req.header('sec-fetch-site'),
        secFetchDest: req.header('sec-fetch-dest'),
      });
      res.setHeader(
        'Set-Cookie',
        buildOAuthCookieHeader({
          name: OAUTH_NONCE_COOKIE,
          value: authReq.nonce,
          path: '/',
          maxAgeSeconds: 600,
          secure: secureCookie,
          sameSite,
        })
      );
      res.json({ ok: true, url: authReq.url, startUrl });
    } catch (err) {
      next(err);
    }
  });

  // First-party top-level OAuth launch route: sets HttpOnly SameSite=Lax nonce cookie
  // directly on the popup/tab navigation response before redirecting to Google.
  // Eliminates Brave Shields / Safari ITP cookie drops caused by XHR-to-popup isolation.
  app.get('/auth/google/start', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const ticket = typeof req.query.ticket === 'string' ? req.query.ticket : '';
    const consumed = consumeGoogleStartTicket(ticket);
    if (!consumed) {
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.status(400).send(
        renderOAuthCallbackHtml({
          ok: false,
          error: 'Sign-in launch link expired. Please click Sign in with Google again.',
        })
      );
      return;
    }

    const authReq = createGoogleAuthorizationRequest({
      guestPlayerId: consumed.guestPlayerId,
    });
    if (!authReq.ok) {
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.status(503).send(renderOAuthCallbackHtml({ ok: false, error: authReq.message }));
      return;
    }

    const secureCookie = req.secure || isHttpsAppUrl();
    const sameSite = resolveOAuthCookieSameSite({
      secure: secureCookie,
      secFetchSite: req.header('sec-fetch-site'),
      secFetchDest: req.header('sec-fetch-dest'),
    });
    res.setHeader('Set-Cookie', [
      // Clear any stale legacy narrow-path cookie from older deploys so it cannot shadow Path=/
      buildOAuthCookieHeader({
        name: OAUTH_NONCE_COOKIE,
        value: '',
        path: '/auth/callback',
        maxAgeSeconds: 0,
        secure: secureCookie,
        sameSite,
      }),
      buildOAuthCookieHeader({
        name: OAUTH_NONCE_COOKIE,
        value: authReq.nonce,
        path: '/',
        maxAgeSeconds: 600,
        secure: secureCookie,
        sameSite,
      }),
    ]);
    res.redirect(302, authReq.url);
  });

  const handleGoogleOAuthCallback: express.RequestHandler = async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    const secureCookie = req.secure || isHttpsAppUrl();
    const sameSite = resolveOAuthCookieSameSite({
      secure: secureCookie,
      secFetchSite: req.header('sec-fetch-site'),
      secFetchDest: req.header('sec-fetch-dest'),
    });
    const clearNonceCookies = [
      buildOAuthCookieHeader({
        name: OAUTH_NONCE_COOKIE,
        value: '',
        path: '/',
        maxAgeSeconds: 0,
        secure: secureCookie,
        sameSite,
      }),
      buildOAuthCookieHeader({
        name: OAUTH_NONCE_COOKIE,
        value: '',
        path: '/auth/callback',
        maxAgeSeconds: 0,
        secure: secureCookie,
        sameSite,
      }),
    ];

    try {
      const oauthError = typeof req.query.error === 'string' ? req.query.error : '';
      if (oauthError) {
        res.setHeader('Set-Cookie', clearNonceCookies);
        res.status(400).send(
          renderOAuthCallbackHtml({
            ok: false,
            error:
              oauthError === 'access_denied'
                ? 'Google sign-in was cancelled.'
                : 'Google sign-in could not be completed. Please try again.',
          })
        );
        return;
      }

      const code = typeof req.query.code === 'string' ? req.query.code : '';
      const state = typeof req.query.state === 'string' ? req.query.state : '';
      const allCookies = parseAllCookies(req.header('cookie'));
      const stateResult = consumeGoogleOAuthState(state, allCookies[OAUTH_NONCE_COOKIE]);

      if (!code || !stateResult.ok) {
        res.setHeader('Set-Cookie', clearNonceCookies);
        res.status(400).send(
          renderOAuthCallbackHtml({
            ok: false,
            error: stateResult.ok
              ? 'Missing Google authorization code.'
              : stateResult.message,
          })
        );
        return;
      }

      const profileResult = await exchangeGoogleCodeForProfile({
        code,
        codeVerifier: stateResult.codeVerifier,
      });
      if (!profileResult.ok) {
        res.setHeader('Set-Cookie', clearNonceCookies);
        res.status(400).send(renderOAuthCallbackHtml({ ok: false, error: profileResult.message }));
        return;
      }

      const signInResult = await authService.completeGoogleSignIn({
        googleSubject: profileResult.profile.sub,
        email: profileResult.profile.email,
        displayName: profileResult.profile.name,
        existingGuestPlayerId: stateResult.guestPlayerId,
        userAgent: req.header('user-agent') ?? null,
      });
      if (!signInResult.ok) {
        if (signInResult.code === 'EMAIL_ACCOUNT_EXISTS') {
          const linkChallenge = await authService.issueAccountLinkChallenge({
            googleSubject: profileResult.profile.sub,
            email: profileResult.profile.email,
            displayName: profileResult.profile.name,
          });
          if (linkChallenge) {
            const setLinkCookie = buildOAuthCookieHeader({
              name: OAUTH_LINK_COOKIE,
              value: linkChallenge.linkToken,
              path: '/',
              maxAgeSeconds: 600,
              secure: secureCookie,
              sameSite,
            });
            res.setHeader('Set-Cookie', [...clearNonceCookies, setLinkCookie]);
            res.status(200).send(renderOAuthCallbackHtml({ ok: true, linkRequired: true }));
            return;
          }
        }
        res.setHeader('Set-Cookie', clearNonceCookies);
        res
          .status(signInResult.status)
          .send(renderOAuthCallbackHtml({ ok: false, error: signInResult.message }));
        return;
      }

      const ticket = issueGoogleExchangeTicket(
        signInResult.sessionToken,
        signInResult.account.playerId
      );
      const setExchangeCookie = buildOAuthCookieHeader({
        name: OAUTH_EXCHANGE_COOKIE,
        value: ticket,
        path: '/',
        maxAgeSeconds: 120,
        secure: secureCookie,
        sameSite,
      });

      res.setHeader('Set-Cookie', [...clearNonceCookies, setExchangeCookie]);
      res.status(200).send(renderOAuthCallbackHtml({ ok: true }));
    } catch {
      res.setHeader('Set-Cookie', clearNonceCookies);
      res.status(500).send(
        renderOAuthCallbackHtml({
          ok: false,
          error: 'An unexpected error occurred while signing in with Google. Please try again.',
        })
      );
    }
  };

  app.get('/auth/callback', handleGoogleOAuthCallback);
  app.get('/auth/callback/', handleGoogleOAuthCallback);

  app.post('/api/auth/google/exchange', async (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    const secureCookie = req.secure || isHttpsAppUrl();
    const sameSite = resolveOAuthCookieSameSite({
      secure: secureCookie,
      secFetchSite: req.header('sec-fetch-site'),
      secFetchDest: req.header('sec-fetch-dest'),
    });
    const clearExchangeCookies = [
      buildOAuthCookieHeader({
        name: OAUTH_EXCHANGE_COOKIE,
        value: '',
        path: '/',
        maxAgeSeconds: 0,
        secure: secureCookie,
        sameSite,
      }),
      buildOAuthCookieHeader({
        name: OAUTH_EXCHANGE_COOKIE,
        value: '',
        path: '/api/auth/google/exchange',
        maxAgeSeconds: 0,
        secure: secureCookie,
        sameSite,
      }),
    ];

    try {
      const origin = req.header('origin');
      if (origin && !isAllowedRequestOrigin(origin)) {
        res.setHeader('Set-Cookie', clearExchangeCookies);
        res.status(403).json({ ok: false, code: 'FORBIDDEN_ORIGIN', error: 'Invalid request origin.' });
        return;
      }

      const clearLinkCookie = buildOAuthCookieHeader({
        name: OAUTH_LINK_COOKIE,
        value: '',
        path: '/',
        maxAgeSeconds: 0,
        secure: secureCookie,
        sameSite,
      });

      const allCookies = parseAllCookies(req.header('cookie'));
      const ticket = consumeGoogleExchangeTicket(allCookies[OAUTH_EXCHANGE_COOKIE]);
      if (!ticket) {
        const rawLinkTokens = allCookies[OAUTH_LINK_COOKIE];
        const candidateLinkToken =
          rawLinkTokens && rawLinkTokens.length > 0
            ? rawLinkTokens[rawLinkTokens.length - 1]
            : undefined;
        res.setHeader('Set-Cookie', [...clearExchangeCookies, clearLinkCookie]);
        if (candidateLinkToken) {
          const preview = await authService.getAccountLinkChallengePreview(candidateLinkToken);
          if (preview) {
            res.status(409).json({
              ok: false,
              code: 'ACCOUNT_LINK_REQUIRED',
              error: preview.message,
              linkChallenge: candidateLinkToken,
              emailMasked: preview.emailMasked,
              hasPassword: preview.hasPassword,
              expiresAt: preview.expiresAt,
            });
            return;
          }
        }
        res.status(401).json({
          ok: false,
          code: 'GOOGLE_EXCHANGE_EXPIRED',
          error: 'Google sign-in session expired. Please try signing in again.',
        });
        return;
      }

      res.setHeader('Set-Cookie', [...clearExchangeCookies, clearLinkCookie]);

      const account = await authService.getAccountDetails(ticket.playerId);
      if (!account) {
        res.status(404).json({ ok: false, code: 'ACCOUNT_NOT_FOUND', error: 'Account not found.' });
        return;
      }

      const isAdmin = await isAuthorizedAdminAccount(db, account);
      res.json({
        ok: true,
        account: { ...account, isAdmin },
        sessionToken: ticket.sessionToken,
      });
    } catch (err) {
      next(err);
    }
  });

  // Native Android Credential Manager Google Sign-In:
  // 1. Issue public Web OAuth client ID + single-use cryptographic nonce.
  //    Never returns GOOGLE_CLIENT_SECRET.
  app.get('/api/auth/google/native/config', async (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      if (!allowAuthMutation(req)) {
        res.status(429).json({
          ok: false,
          code: 'RATE_LIMITED',
          error: 'Too many sign-in attempts. Please wait a moment before trying again.',
        });
        return;
      }
      if (!isGoogleNativeIdTokenConfigured()) {
        res.status(503).json({
          ok: false,
          code: 'GOOGLE_OAUTH_NOT_CONFIGURED',
          error: 'Google Sign-In is not configured on this server yet.',
        });
        return;
      }

      const rawPurpose = typeof req.query.purpose === 'string' ? req.query.purpose.trim() : 'signin';
      if (rawPurpose !== 'signin' && rawPurpose !== 'delete_verify') {
        res.status(400).json({
          ok: false,
          code: 'INVALID_PURPOSE',
          error: 'Invalid Google sign-in request.',
        });
        return;
      }
      const purpose: NativeGoogleAuthPurpose = rawPurpose;

      let guestPlayerId: string | null = null;
      if (purpose === 'signin') {
        const existing = await authService.authenticateRequest(req.header('authorization'));
        guestPlayerId = existing && existing.isGuest ? existing.playerId : null;
      }

      const nonce = issueGoogleNativeNonce({ purpose, guestPlayerId });
      res.json({
        ok: true,
        serverClientId: getGoogleWebClientId(),
        nonce,
        purpose,
        firebaseAuthEnabled: isFirebaseAuthConfigured(),
        ...(isFirebaseAuthConfigured() ? { firebaseProjectId: getFirebaseProjectId() } : {}),
      });
    } catch (err) {
      next(err);
    }
  });

  // 2. Cryptographically verify Google ID token from Android Credential Manager
  //    (RS256 JWKS signature, issuer, audience, optional azp allowlist, expiry,
  //    single-use nonce, verified email, and SHA-256 replay protection).
  //    Never logs raw tokens, nonces, or session tokens.
  app.post('/api/auth/google/native', async (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      if (!allowAuthMutation(req)) {
        res.status(429).json({
          ok: false,
          code: 'RATE_LIMITED',
          error: 'Too many sign-in attempts. Please wait a moment before trying again.',
        });
        return;
      }

      const origin = req.header('origin');
      if (origin && !isAllowedRequestOrigin(origin)) {
        res.status(403).json({
          ok: false,
          code: 'FORBIDDEN_ORIGIN',
          error: 'Invalid request origin.',
        });
        return;
      }

      if (!isGoogleNativeIdTokenConfigured()) {
        res.status(503).json({
          ok: false,
          code: 'GOOGLE_OAUTH_NOT_CONFIGURED',
          error: 'Google Sign-In is not configured on this server yet.',
        });
        return;
      }

      const body = (req.body ?? {}) as Record<string, unknown>;
      const idToken = typeof body.idToken === 'string' ? body.idToken : '';
      const firebaseIdToken =
        typeof body.firebaseIdToken === 'string' ? body.firebaseIdToken : '';
      const nonce = typeof body.nonce === 'string' ? body.nonce : '';
      const rawPurpose = typeof body.purpose === 'string' ? body.purpose.trim() : 'signin';
      if (rawPurpose !== 'signin' && rawPurpose !== 'delete_verify') {
        res.status(400).json({
          ok: false,
          code: 'INVALID_PURPOSE',
          error: 'Invalid Google sign-in request.',
        });
        return;
      }
      const purpose: NativeGoogleAuthPurpose = rawPurpose;

      const nonceCheck = consumeGoogleNativeNonce(nonce, purpose);
      if (!nonceCheck.ok) {
        res.status(401).json({
          ok: false,
          code: 'INVALID_TOKEN_NONCE',
          error: nonceCheck.message,
        });
        return;
      }

      let verifiedProfile:
        | { sub: string; email: string; emailVerified: boolean; name: string }
        | null = null;

      if (firebaseIdToken.trim() && isFirebaseAuthConfigured()) {
        // When Android supplies BOTH the Credential Manager Google ID token (carrying our single-use nonce)
        // and the exchanged Firebase Auth ID token, verify BOTH cryptographically.
        if (idToken.trim()) {
          const googleCheck = await verifyGoogleIdToken({ idToken, expectedNonce: nonce });
          if (!googleCheck.ok) {
            const status =
              googleCheck.code === 'GOOGLE_OAUTH_NOT_CONFIGURED' || googleCheck.code === 'JWKS_UNAVAILABLE'
                ? 503
                : 401;
            res.status(status).json({
              ok: false,
              code: googleCheck.code,
              error: googleCheck.message,
            });
            return;
          }
          const firebaseCheck = await verifyFirebaseIdToken({
            idToken: firebaseIdToken,
            requireRecentAuth: true,
          });
          if (!firebaseCheck.ok) {
            const status =
              firebaseCheck.code === 'FIREBASE_AUTH_NOT_CONFIGURED' ||
              firebaseCheck.code === 'JWKS_UNAVAILABLE'
                ? 503
                : 401;
            res.status(status).json({
              ok: false,
              code: firebaseCheck.code,
              error: firebaseCheck.message,
            });
            return;
          }
          if (firebaseCheck.profile.email !== googleCheck.profile.email) {
            res.status(401).json({
              ok: false,
              code: 'TOKEN_IDENTITY_MISMATCH',
              error: 'Authentication verification mismatch. Please try again.',
            });
            return;
          }
          verifiedProfile = googleCheck.profile;
        } else {
          const firebaseCheck = await verifyFirebaseIdToken({
            idToken: firebaseIdToken,
            requireRecentAuth: true,
          });
          if (!firebaseCheck.ok) {
            const status =
              firebaseCheck.code === 'FIREBASE_AUTH_NOT_CONFIGURED' ||
              firebaseCheck.code === 'JWKS_UNAVAILABLE'
                ? 503
                : 401;
            res.status(status).json({
              ok: false,
              code: firebaseCheck.code,
              error: firebaseCheck.message,
            });
            return;
          }
          verifiedProfile = firebaseCheck.profile;
        }
      } else {
        const verifyRes = await verifyGoogleIdToken({
          idToken,
          expectedNonce: nonce,
        });
        if (!verifyRes.ok) {
          const status =
            verifyRes.code === 'GOOGLE_OAUTH_NOT_CONFIGURED' || verifyRes.code === 'JWKS_UNAVAILABLE'
              ? 503
              : 401;
          res.status(status).json({
            ok: false,
            code: verifyRes.code,
            error: verifyRes.message,
          });
          return;
        }
        verifiedProfile = verifyRes.profile;
      }

      const signInResult = await authService.completeGoogleSignIn({
        googleSubject: verifiedProfile.sub,
        email: verifiedProfile.email,
        displayName: verifiedProfile.name,
        existingGuestPlayerId: purpose === 'signin' ? nonceCheck.guestPlayerId : null,
        userAgent: req.header('user-agent') ?? null,
      });
      if (!signInResult.ok) {
        if (signInResult.code === 'EMAIL_ACCOUNT_EXISTS') {
          const linkChallenge = await authService.issueAccountLinkChallenge({
            googleSubject: verifiedProfile.sub,
            email: verifiedProfile.email,
            displayName: verifiedProfile.name,
          });
          if (linkChallenge) {
            res.status(409).json({
              ok: false,
              code: 'ACCOUNT_LINK_REQUIRED',
              error: linkChallenge.message,
              linkChallenge: linkChallenge.linkToken,
              emailMasked: linkChallenge.emailMasked,
              hasPassword: linkChallenge.hasPassword,
              expiresAt: linkChallenge.expiresAt,
            });
            return;
          }
        }
        res.status(signInResult.status).json({
          ok: false,
          code: signInResult.code,
          error: signInResult.message,
        });
        return;
      }

      const isAdmin = await isAuthorizedAdminAccount(db, signInResult.account);
      res.json({
        ok: true,
        account: { ...signInResult.account, isAdmin },
        sessionToken: signInResult.sessionToken,
      });
    } catch (err) {
      next(err);
    }
  });

  // One-time secure migration endpoints for linking an existing legacy email-based account
  // to a verified Google identity. Strictly requires an active, single-use link challenge
  // bound to both the verified Google identity and the original permanent Player ID.
  // Normal email registration and password-only login remain disabled when ENABLE_EMAIL_AUTH=false.
  app.post('/api/auth/google/link/password', async (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const origin = req.header('origin');
      if (origin && !isAllowedRequestOrigin(origin)) {
        res.status(403).json({ ok: false, code: 'FORBIDDEN_ORIGIN', error: 'Invalid request origin.' });
        return;
      }
      if (!allowAuthMutation(req)) {
        res.status(429).json({
          ok: false,
          code: 'RATE_LIMITED',
          error: 'Too many account linking attempts. Please wait a moment and try again.',
        });
        return;
      }
      const body = (req.body ?? {}) as Record<string, unknown>;
      const result = await authService.completeAccountLinkWithPassword({
        linkToken: typeof body.linkToken === 'string' ? body.linkToken : '',
        password: typeof body.password === 'string' ? body.password : '',
        userAgent: req.header('user-agent') ?? null,
      });
      if (!result.ok) {
        res.status(result.status).json({ ok: false, code: result.code, error: result.message });
        return;
      }
      const isAdmin = await isAuthorizedAdminAccount(db, result.account);
      res.json({
        ok: true,
        account: { ...result.account, isAdmin },
        sessionToken: result.sessionToken,
      });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/auth/google/link/recovery/request', async (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const origin = req.header('origin');
      if (origin && !isAllowedRequestOrigin(origin)) {
        res.status(403).json({ ok: false, code: 'FORBIDDEN_ORIGIN', error: 'Invalid request origin.' });
        return;
      }
      if (!allowVerificationSend(req)) {
        res.status(429).json({
          ok: false,
          code: 'RATE_LIMITED',
          error: 'Too many recovery requests. Please wait a moment before trying again.',
        });
        return;
      }
      const body = (req.body ?? {}) as Record<string, unknown>;
      const result = await authService.requestAccountLinkRecoveryCode(
        typeof body.linkToken === 'string' ? body.linkToken : ''
      );
      if (!result.ok) {
        res.status(result.status).json({ ok: false, code: result.code, error: result.message });
        return;
      }
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/auth/google/link/recovery/confirm', async (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const origin = req.header('origin');
      if (origin && !isAllowedRequestOrigin(origin)) {
        res.status(403).json({ ok: false, code: 'FORBIDDEN_ORIGIN', error: 'Invalid request origin.' });
        return;
      }
      if (!allowAuthMutation(req)) {
        res.status(429).json({
          ok: false,
          code: 'RATE_LIMITED',
          error: 'Too many verification attempts. Please wait a moment and try again.',
        });
        return;
      }
      const body = (req.body ?? {}) as Record<string, unknown>;
      const result = await authService.completeAccountLinkWithRecoveryCode({
        linkToken: typeof body.linkToken === 'string' ? body.linkToken : '',
        code: typeof body.code === 'string' ? body.code : '',
        userAgent: req.header('user-agent') ?? null,
      });
      if (!result.ok) {
        res.status(result.status).json({ ok: false, code: result.code, error: result.message });
        return;
      }
      const isAdmin = await isAuthorizedAdminAccount(db, result.account);
      res.json({
        ok: true,
        account: { ...result.account, isAdmin },
        sessionToken: result.sessionToken,
      });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/auth/google/link/cancel', async (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const secureCookie = req.secure || isHttpsAppUrl();
      const sameSite = resolveOAuthCookieSameSite({
        secure: secureCookie,
        secFetchSite: req.header('sec-fetch-site'),
        secFetchDest: req.header('sec-fetch-dest'),
      });
      res.setHeader(
        'Set-Cookie',
        buildOAuthCookieHeader({
          name: OAUTH_LINK_COOKIE,
          value: '',
          path: '/',
          maxAgeSeconds: 0,
          secure: secureCookie,
          sameSite,
        })
      );
      const body = (req.body ?? {}) as Record<string, unknown>;
      await authService.cancelAccountLinkChallenge(body.linkToken);
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  const EMAIL_AUTH_DISABLED_PAYLOAD = {
    ok: false,
    code: 'EMAIL_AUTH_DISABLED',
    error:
      'Email registration and sign-in are temporarily disabled. Please continue with Google Sign-In or play as a Guest.',
  } as const;

  app.post('/api/auth/register', async (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!authService.isEmailAuthEnabled()) {
      res.status(403).json(EMAIL_AUTH_DISABLED_PAYLOAD);
      return;
    }
    try {
      if (!allowAuthMutation(req)) {
        res.status(429).json({
          ok: false,
          code: 'RATE_LIMITED',
          error: 'Too many registration attempts. Please wait before trying again.',
        });
        return;
      }

      const existing = await authService.authenticateRequest(req.header('authorization'));
      const body = (req.body ?? {}) as Record<string, unknown>;
      const result = await authService.registerAccount({
        displayName: typeof body.displayName === 'string' ? body.displayName : '',
        email: typeof body.email === 'string' ? body.email : '',
        countryCode: typeof body.countryCode === 'string' ? body.countryCode : undefined,
        mobileNumber: typeof body.mobileNumber === 'string' ? body.mobileNumber : undefined,
        password: typeof body.password === 'string' ? body.password : '',
        avatarId: typeof body.avatarId === 'string' ? body.avatarId : undefined,
        ageConfirmed18Plus: body.ageConfirmed18Plus === true,
        acceptedTermsAndPrivacy: body.acceptedTermsAndPrivacy === true,
        existingGuestPlayerId: existing && existing.isGuest ? existing.playerId : null,
        userAgent: req.header('user-agent') ?? null,
      });

      if (!result.ok) {
        res.status(result.status).json({ ok: false, code: result.code, error: result.message });
        return;
      }
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/auth/verify/email/send', async (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!authService.isEmailAuthEnabled()) {
      res.status(403).json(EMAIL_AUTH_DISABLED_PAYLOAD);
      return;
    }
    try {
      if (!allowVerificationSend(req)) {
        res.status(429).json({ ok: false, code: 'RATE_LIMITED', error: 'Too many verification requests.' });
        return;
      }
      const account = await requireAuthenticatedAccount(req, res);
      if (!account) return;
      const result = await authService.sendEmailVerification(account.playerId);
      if (!result.ok) {
        res.status(result.status).json({ ok: false, code: result.code, error: result.message });
        return;
      }
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/auth/verify/email/confirm', async (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!authService.isEmailAuthEnabled()) {
      res.status(403).json(EMAIL_AUTH_DISABLED_PAYLOAD);
      return;
    }
    try {
      if (!allowAuthMutation(req)) {
        res.status(429).json({ ok: false, code: 'RATE_LIMITED', error: 'Too many verification attempts.' });
        return;
      }
      const account = await requireAuthenticatedAccount(req, res);
      if (!account) return;
      const body = (req.body ?? {}) as Record<string, unknown>;
      const result = await authService.confirmEmailVerification(
        account.playerId,
        typeof body.code === 'string' ? body.code : ''
      );
      if (!result.ok) {
        res.status(result.status).json({ ok: false, code: result.code, error: result.message });
        return;
      }
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/auth/verify/phone/send', async (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      if (!allowVerificationSend(req)) {
        res.status(429).json({ ok: false, code: 'RATE_LIMITED', error: 'Too many OTP requests.' });
        return;
      }
      const account = await requireAuthenticatedAccount(req, res);
      if (!account) return;
      const result = await authService.sendMobileOtp(account.playerId);
      if (!result.ok) {
        res.status(result.status).json({ ok: false, code: result.code, error: result.message });
        return;
      }
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/auth/verify/phone/confirm', async (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      if (!allowAuthMutation(req)) {
        res.status(429).json({ ok: false, code: 'RATE_LIMITED', error: 'Too many OTP verification attempts.' });
        return;
      }
      const account = await requireAuthenticatedAccount(req, res);
      if (!account) return;
      const body = (req.body ?? {}) as Record<string, unknown>;
      const result = await authService.confirmMobileOtp(
        account.playerId,
        typeof body.code === 'string' ? body.code : ''
      );
      if (!result.ok) {
        res.status(result.status).json({ ok: false, code: result.code, error: result.message });
        return;
      }
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/auth/signin', async (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!authService.isEmailAuthEnabled()) {
      res.status(403).json(EMAIL_AUTH_DISABLED_PAYLOAD);
      return;
    }
    try {
      if (!allowAuthMutation(req)) {
        res.status(429).json({
          ok: false,
          code: 'RATE_LIMITED',
          error: 'Too many sign-in attempts. Please wait before trying again.',
        });
        return;
      }
      const body = (req.body ?? {}) as Record<string, unknown>;
      const result = await authService.signIn({
        identifier: typeof body.identifier === 'string' ? body.identifier : '',
        password: typeof body.password === 'string' ? body.password : '',
        userAgent: req.header('user-agent') ?? null,
      });
      if (!result.ok) {
        res.status(result.status).json({ ok: false, code: result.code, error: result.message });
        return;
      }
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/auth/signout', async (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      await authService.signOut(req.header('authorization'));
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/auth/recovery/request', async (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!authService.isEmailAuthEnabled()) {
      res.status(403).json(EMAIL_AUTH_DISABLED_PAYLOAD);
      return;
    }
    try {
      if (!allowRecovery(req)) {
        res.status(429).json({
          ok: false,
          code: 'RATE_LIMITED',
          error: 'Too many recovery attempts. Please wait 15 minutes before trying again.',
        });
        return;
      }
      const body = (req.body ?? {}) as Record<string, unknown>;
      const result = await authService.requestAccountRecovery(
        typeof body.identifier === 'string' ? body.identifier : ''
      );
      if (!result.ok) {
        res.status(result.status).json({ ok: false, code: result.code, error: result.message });
        return;
      }
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/auth/recovery/confirm', async (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!authService.isEmailAuthEnabled()) {
      res.status(403).json(EMAIL_AUTH_DISABLED_PAYLOAD);
      return;
    }
    try {
      if (!allowRecovery(req)) {
        res.status(429).json({
          ok: false,
          code: 'RATE_LIMITED',
          error: 'Too many recovery attempts. Please wait 15 minutes before trying again.',
        });
        return;
      }
      const body = (req.body ?? {}) as Record<string, unknown>;
      const result = await authService.completeAccountRecovery({
        identifier: typeof body.identifier === 'string' ? body.identifier : '',
        code: typeof body.code === 'string' ? body.code : '',
        newPassword: typeof body.newPassword === 'string' ? body.newPassword : '',
        userAgent: req.header('user-agent') ?? null,
      });
      if (!result.ok) {
        res.status(result.status).json({ ok: false, code: result.code, error: result.message });
        return;
      }
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  app.delete('/api/auth/account', async (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      if (!allowAuthMutation(req)) {
        res.status(429).json({ ok: false, code: 'RATE_LIMITED', error: 'Too many account requests.' });
        return;
      }
      const account = await requireAuthenticatedAccount(req, res);
      if (!account) return;
      const body = (req.body ?? {}) as Record<string, unknown>;
      const result = await authService.deleteAccount({
        playerId: account.playerId,
        password: typeof body.password === 'string' ? body.password : undefined,
      });
      if (!result.ok) {
        res.status(result.status).json({ ok: false, code: result.code, error: result.message });
        return;
      }
      res.json({ ok: true, deletedAt: result.deletedAt });
    } catch (err) {
      next(err);
    }
  });

  // Public external account deletion endpoint for users who uninstalled the app.
  // Verifies ownership via email/phone + password or guest-only recovery code without requiring Resend.
  app.post('/api/public/delete-account', async (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      if (!allowPublicAccountDeletion(req)) {
        res.status(429).json({
          ok: false,
          code: 'RATE_LIMITED',
          error: 'Too many account deletion attempts. Please wait 15 minutes before trying again.',
        });
        return;
      }
      const body = (req.body ?? {}) as Record<string, unknown>;
      const method = typeof body.method === 'string' ? body.method.trim() : '';
      const confirmText = typeof body.confirmText === 'string' ? body.confirmText : '';

      if (method === 'password') {
        const identifier =
          typeof body.identifier === 'string'
            ? body.identifier
            : typeof body.email === 'string'
              ? body.email
              : '';
        const password = typeof body.password === 'string' ? body.password : '';
        const result = await authService.deleteAccountWithCredentials({
          method: 'password',
          identifier,
          password,
          confirmText,
        });
        if (!result.ok) {
          res.status(result.status).json({ ok: false, code: result.code, error: result.message });
          return;
        }
        res.json({ ok: true, deletedAt: result.deletedAt });
        return;
      }

      if (method === 'recovery_code') {
        const recoveryCode = typeof body.recoveryCode === 'string' ? body.recoveryCode : '';
        const result = await authService.deleteAccountWithCredentials({
          method: 'recovery_code',
          recoveryCode,
          confirmText,
        });
        if (!result.ok) {
          res.status(result.status).json({ ok: false, code: result.code, error: result.message });
          return;
        }
        res.json({ ok: true, deletedAt: result.deletedAt });
        return;
      }

      res.status(400).json({
        ok: false,
        code: 'INVALID_METHOD',
        error: 'Invalid deletion verification method.',
      });
    } catch (err) {
      next(err);
    }
  });

  // =========================================================================
  // COMPETITIVE LEADERBOARD & POST-GAME RANKING SUMMARY API
  // =========================================================================

  app.get('/api/leaderboard', async (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      if (!allowLeaderboardRead(req)) {
        res.status(429).json({ ok: false, error: 'Too many leaderboard requests. Please wait a moment.' });
        return;
      }
      const rawDeckMode = req.query.deckMode === 'double' ? 'double' : 'single';
      const defaultCount = rawDeckMode === 'double' ? 7 : 4;
      const rawCount =
        req.query.playerCount !== undefined ? Number(req.query.playerCount) : defaultCount;
      const playerCount = isRankedPlayerCount(rawCount) ? rawCount : defaultCount;
      const rawPeriod = typeof req.query.period === 'string' ? req.query.period : 'all_time';
      const period: LeaderboardPeriod =
        rawPeriod === 'weekly' || rawPeriod === 'monthly' || rawPeriod === 'all_time'
          ? rawPeriod
          : 'all_time';
      const page = Number(req.query.page ?? 1);
      const pageSize = Number(req.query.pageSize ?? 25);

      const viewerAccount = await authService.authenticateRequest(req.header('authorization'));
      const data = await leaderboardService.getLeaderboard({
        playerCount,
        period,
        page: Number.isFinite(page) ? page : 1,
        pageSize: Number.isFinite(pageSize) ? pageSize : 25,
        viewerPlayerId: viewerAccount?.isVerifiedRegistered ? viewerAccount.playerId : null,
      });
      res.json({ ok: true, ...data });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/matches/:matchId/ranking-summary', async (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const account = await requireAuthenticatedAccount(req, res);
      if (!account) return;
      const matchId = typeof req.params.matchId === 'string' ? req.params.matchId : '';
      if (!matchId) {
        res.status(400).json({ ok: false, error: 'Missing match ID.' });
        return;
      }
      const summary = await leaderboardService.getMatchRankingSummaryForPlayer(
        matchId,
        account.playerId,
        account.isVerifiedRegistered
      );
      res.json({ ok: true, summary });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/profile/guest', async (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      if (!allowGuestCreate(req)) {
        res.status(429).json({
          ok: false,
          error: 'Too many guest profile requests. Please wait a moment.',
        });
        return;
      }
      const body = (req.body ?? {}) as Record<string, unknown>;
      const created = await profileStore.createGuestProfile({
        nickname: typeof body.nickname === 'string' ? body.nickname : undefined,
        avatarId: typeof body.avatarId === 'string' ? body.avatarId : undefined,
      });
      const account = await authService.getAccountDetails(created.profile.playerId);
      res.status(201).json({ ok: true, ...created, account });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/profile/me', async (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const account = await requireAuthenticatedAccount(req, res);
      if (!account) return;
      const data = await profileStore.getProfileWithHistory(account.playerId);
      if (!data) {
        res.status(404).json({ ok: false, error: 'Profile not found.' });
        return;
      }
      const isAdmin = await isAuthorizedAdminAccount(db, account);
      res.json({ ok: true, ...data, account: { ...account, isAdmin } });
    } catch (err) {
      next(err);
    }
  });

  app.patch('/api/profile/me', async (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const playerId = await requireAuthenticatedProfile(req, res);
      if (!playerId) return;
      const body = (req.body ?? {}) as Record<string, unknown>;
      const incomingAvatarUpload =
        typeof body.customAvatarUrl === 'string' && body.customAvatarUrl.trim().startsWith('data:')
          ? body.customAvatarUrl
          : null;
      if (incomingAvatarUpload && !allowAvatarUpload(req)) {
        res.status(429).json({
          ok: false,
          code: 'VALIDATION_BUSY',
          error: 'Too many photo uploads. Please wait a moment and try again.',
        });
        return;
      }
      const updated = await profileStore.updateProfile(playerId, {
        nickname: typeof body.nickname === 'string' ? body.nickname : undefined,
        avatarId: typeof body.avatarId === 'string' ? body.avatarId : undefined,
        customAvatarUrl:
          body.customAvatarUrl === null
            ? null
            : typeof body.customAvatarUrl === 'string'
              ? body.customAvatarUrl
              : undefined,
      });
      if (!updated.ok) {
        const status =
          updated.code === 'VALIDATION_BUSY'
            ? 429
            : updated.code === 'VALIDATION_UNAVAILABLE'
              ? 503
              : 400;
        res.status(status).json(updated);
        return;
      }
      res.json({ ok: true, profile: updated.profile });
    } catch (err) {
      next(err);
    }
  });

  app.delete('/api/profile/me/avatar', async (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const playerId = await requireAuthenticatedProfile(req, res);
      if (!playerId) return;
      const cleared = await profileStore.clearCustomAvatar(playerId);
      if (!cleared.ok) {
        res.status(400).json(cleared);
        return;
      }
      res.json({ ok: true, profile: cleared.profile });
    } catch (err) {
      next(err);
    }
  });

  // Serve the compact MIT-licensed local face-detection cascade (235 KB) on demand
  // so the client bundle stays slim and face checks never contact external AI services.
  app.get('/api/avatars/face-model', (_req, res) => {
    const modelBuffer = getFaceModelBuffer();
    if (!modelBuffer) {
      res.setHeader('Cache-Control', 'no-store');
      res.status(503).json({ ok: false, error: 'Face validation model unavailable.' });
      return;
    }
    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.status(200).send(modelBuffer);
  });

  // Public read-only avatar image endpoint (binary WebP/PNG/JPEG, metadata already stripped).
  // Uses safe same-origin URLs so raw base64 image data is never sent over WebSockets.
  app.get('/api/avatars/:playerId', async (req, res, next) => {
    try {
      const playerId = String(req.params.playerId ?? '').trim();
      const record = await profileStore.getCustomAvatarBinary(playerId);
      if (!record) {
        res.setHeader('Cache-Control', 'no-store');
        res.status(404).end();
        return;
      }
      const requestedVersion = typeof req.query.v === 'string' ? Number(req.query.v) : 0;
      const isVersioned =
        Number.isFinite(requestedVersion) &&
        requestedVersion > 0 &&
        Math.floor(requestedVersion) === Math.floor(record.updatedAt);

      res.setHeader('Content-Type', record.mimeType);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Disposition', 'inline');
      res.setHeader(
        'Cache-Control',
        isVersioned ? 'public, max-age=86400, immutable' : 'public, max-age=300'
      );
      res.status(200).send(record.buffer);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/avatars/:playerId/report', async (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      if (!allowAvatarReport(req)) {
        res.status(429).json({ ok: false, error: 'Too many report requests. Please wait a moment.' });
        return;
      }
      const reporterPlayerId = await requireAuthenticatedProfile(req, res);
      if (!reporterPlayerId) return;
      const reportedPlayerId = String(req.params.playerId ?? '').trim();
      const body = (req.body ?? {}) as Record<string, unknown>;
      const reason = typeof body.reason === 'string' ? body.reason : '';
      const result = await profileStore.createAvatarReport({
        reportedPlayerId,
        reporterPlayerId,
        reason,
      });
      if (!result.ok) {
        res.status(result.status).json({ ok: false, error: result.error });
        return;
      }
      res.status(201).json({ ok: true, reportId: result.reportId });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/profile/recovery-code/rotate', async (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const playerId = await requireAuthenticatedProfile(req, res);
      if (!playerId) return;
      const rotated = await profileStore.rotateRecoveryCode(playerId);
      if (!rotated.ok) {
        res.status(400).json(rotated);
        return;
      }
      res.json(rotated);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/profile/recover', async (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      if (!allowRecovery(req)) {
        res.status(429).json({
          ok: false,
          error: 'Too many recovery attempts. Please wait 15 minutes before trying again.',
        });
        return;
      }
      const body = (req.body ?? {}) as Record<string, unknown>;
      const code = typeof body.recoveryCode === 'string' ? body.recoveryCode : '';
      const recovered = await profileStore.recoverProfileByCode(code);
      if (!recovered.ok) {
        res.status(400).json(recovered);
        return;
      }
      res.json({ ok: true, ...recovered.result });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/matches/:matchId', async (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const playerId = await requireAuthenticatedProfile(req, res);
      if (!playerId) return;
      const matchId = typeof req.params.matchId === 'string' ? req.params.matchId : '';
      const summary = await profileStore.getMatchSummaryForPlayer(matchId, playerId);
      if (!summary) {
        res.status(404).json({ ok: false, error: 'Match not found.' });
        return;
      }
      res.json({ ok: true, match: summary });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/matches/practice', async (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      if (!allowPracticeSave(req)) {
        res.status(429).json({
          ok: false,
          error: 'Too many match save requests. Please wait a moment.',
        });
        return;
      }
      const playerId = await requireAuthenticatedProfile(req, res);
      if (!playerId) return;

      const body = (req.body ?? {}) as Record<string, unknown>;
      const difficulty = isDifficultyMode(body.difficulty) ? body.difficulty : 'easy';
      const standings = Array.isArray(body.standings)
        ? (body.standings as MatchStandingEntry[])
        : [];
      const saved = await profileStore.recordPracticeMatchCompleted(playerId, {
        matchId: typeof body.matchId === 'string' ? body.matchId : '',
        difficulty,
        playerCount: Number(body.playerCount),
        yourSeatPlayerId: typeof body.yourSeatPlayerId === 'string' ? body.yourSeatPlayerId : 'p1',
        yourDisplayName: typeof body.yourDisplayName === 'string' ? body.yourDisplayName : 'You',
        yourAvatarId: typeof body.yourAvatarId === 'string' ? body.yourAvatarId : null,
        yourFinishOrder:
          typeof body.yourFinishOrder === 'number' && Number.isInteger(body.yourFinishOrder)
            ? body.yourFinishOrder
            : null,
        yourIsDonkey: Boolean(body.yourIsDonkey),
        yourRemoved: Boolean(body.yourRemoved),
        donkeySeatPlayerId:
          typeof body.donkeySeatPlayerId === 'string' ? body.donkeySeatPlayerId : null,
        donkeyName: typeof body.donkeyName === 'string' ? body.donkeyName : null,
        endReason: typeof body.endReason === 'string' ? body.endReason : null,
        tricksPlayed: Number(body.tricksPlayed ?? 0),
        standings,
        startedAt: typeof body.startedAt === 'number' ? body.startedAt : undefined,
        completedAt: typeof body.completedAt === 'number' ? body.completedAt : undefined,
      });
      if (!saved.ok) {
        res.status(400).json(saved);
        return;
      }
      res.status(201).json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  // =========================================================================
  // NOTIFICATIONS & FCM DEVICE TOKEN API (Turso-backed, never interrupts games)
  // =========================================================================

  app.get('/api/notifications', async (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const playerId = await requireAuthenticatedProfile(req, res);
      if (!playerId) return;
      const limitRaw = typeof req.query.limit === 'string' ? Number(req.query.limit) : 50;
      const result = await notificationService.listForPlayer(
        playerId,
        Number.isFinite(limitRaw) ? limitRaw : 50
      );
      res.json({ ok: true, ...result });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/notifications/read', async (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      if (!allowNotificationsMutation(req)) {
        res.status(429).json({ ok: false, error: 'Too many requests. Please slow down.' });
        return;
      }
      const playerId = await requireAuthenticatedProfile(req, res);
      if (!playerId) return;
      const body = (req.body ?? {}) as Record<string, unknown>;
      const notificationId = typeof body.notificationId === 'string' ? body.notificationId : '';
      const result = await notificationService.markRead(playerId, notificationId);
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/notifications/read-all', async (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      if (!allowNotificationsMutation(req)) {
        res.status(429).json({ ok: false, error: 'Too many requests. Please slow down.' });
        return;
      }
      const playerId = await requireAuthenticatedProfile(req, res);
      if (!playerId) return;
      const result = await notificationService.markAllRead(playerId);
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/notifications/push-token', async (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      if (!allowNotificationsMutation(req)) {
        res.status(429).json({ ok: false, error: 'Too many requests. Please slow down.' });
        return;
      }
      const playerId = await requireAuthenticatedProfile(req, res);
      if (!playerId) return;
      const body = (req.body ?? {}) as Record<string, unknown>;
      const result = await notificationService.upsertPushToken({
        playerId,
        token: typeof body.token === 'string' ? body.token : '',
        platform: typeof body.platform === 'string' ? body.platform : 'android',
        enabled: body.enabled !== false,
      });
      if (!result.ok) {
        res.status(400).json(result);
        return;
      }
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  app.delete('/api/notifications/push-token', async (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      if (!allowNotificationsMutation(req)) {
        res.status(429).json({ ok: false, error: 'Too many requests. Please slow down.' });
        return;
      }
      const playerId = await requireAuthenticatedProfile(req, res);
      if (!playerId) return;
      const body = (req.body ?? {}) as Record<string, unknown>;
      const token = typeof body.token === 'string' ? body.token : undefined;
      await notificationService.disablePushTokensForPlayer(playerId, token);
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  // =========================================================================
  // SECURE ADMIN DASHBOARD API (Strict fail-closed RBAC allowlist)
  // =========================================================================

  app.get('/api/admin/overview', async (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const admin = await requireAdminAccount(req, res);
      if (!admin) return;
      const overview = await adminService.getOverview();
      res.json({ ok: true, overview });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/admin/players', async (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const admin = await requireAdminAccount(req, res);
      if (!admin) return;
      const search = typeof req.query.search === 'string' ? req.query.search : '';
      const accountTypeRaw = typeof req.query.accountType === 'string' ? req.query.accountType : 'all';
      const accountType =
        accountTypeRaw === 'registered' || accountTypeRaw === 'guest' ? accountTypeRaw : 'all';
      const activeWindowRaw = typeof req.query.activeWindow === 'string' ? req.query.activeWindow : 'all';
      const activeWindow =
        activeWindowRaw === '24h' || activeWindowRaw === '7d' ? activeWindowRaw : 'all';
      const sortByRaw = typeof req.query.sortBy === 'string' ? req.query.sortBy : 'lastActive';
      const sortBy =
        sortByRaw === 'createdAt' ||
        sortByRaw === 'gamesPlayed' ||
        sortByRaw === 'rankingPoints' ||
        sortByRaw === 'wins' ||
        sortByRaw === 'nickname' ||
        sortByRaw === 'level'
          ? sortByRaw
          : 'lastActive';
      const sortDir = req.query.sortDir === 'asc' ? 'asc' : 'desc';
      const limitRaw = typeof req.query.limit === 'string' ? Number(req.query.limit) : 50;
      const offsetRaw = typeof req.query.offset === 'string' ? Number(req.query.offset) : 0;
      const result = await adminService.listPlayers({
        search,
        accountType,
        activeWindow,
        sortBy,
        sortDir,
        limit: Number.isFinite(limitRaw) ? limitRaw : 50,
        offset: Number.isFinite(offsetRaw) ? offsetRaw : 0,
      });
      res.json({ ok: true, ...result });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/admin/matches', async (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const admin = await requireAdminAccount(req, res);
      if (!admin) return;
      const search = typeof req.query.search === 'string' ? req.query.search : '';
      const mode = typeof req.query.mode === 'string' ? req.query.mode : 'all';
      const status = typeof req.query.status === 'string' ? req.query.status : 'all';
      const difficulty = typeof req.query.difficulty === 'string' ? req.query.difficulty : 'all';
      const sortByRaw = typeof req.query.sortBy === 'string' ? req.query.sortBy : 'updatedAt';
      const sortBy =
        sortByRaw === 'startedAt' || sortByRaw === 'tricksPlayed' || sortByRaw === 'playerCount'
          ? sortByRaw
          : 'updatedAt';
      const sortDir = req.query.sortDir === 'asc' ? 'asc' : 'desc';
      const limitRaw = typeof req.query.limit === 'string' ? Number(req.query.limit) : 25;
      const offsetRaw = typeof req.query.offset === 'string' ? Number(req.query.offset) : 0;
      const result = await adminService.listMatches({
        search,
        mode,
        status,
        difficulty,
        sortBy,
        sortDir,
        limit: Number.isFinite(limitRaw) ? limitRaw : 25,
        offset: Number.isFinite(offsetRaw) ? offsetRaw : 0,
      });
      res.json({ ok: true, ...result });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/admin/push-devices', async (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const admin = await requireAdminAccount(req, res);
      if (!admin) return;
      const search = typeof req.query.search === 'string' ? req.query.search : '';
      const statusRaw = typeof req.query.status === 'string' ? req.query.status : 'enabled';
      const status =
        statusRaw === 'disabled' || statusRaw === 'all' ? statusRaw : 'enabled';
      const platformRaw = typeof req.query.platform === 'string' ? req.query.platform : 'all';
      const platform =
        platformRaw === 'android' || platformRaw === 'web' || platformRaw === 'ios'
          ? platformRaw
          : 'all';
      const sortByRaw = typeof req.query.sortBy === 'string' ? req.query.sortBy : 'updatedAt';
      const sortBy =
        sortByRaw === 'platform' || sortByRaw === 'nickname' || sortByRaw === 'enabled'
          ? sortByRaw
          : 'updatedAt';
      const sortDir = req.query.sortDir === 'asc' ? 'asc' : 'desc';
      const limitRaw = typeof req.query.limit === 'string' ? Number(req.query.limit) : 25;
      const offsetRaw = typeof req.query.offset === 'string' ? Number(req.query.offset) : 0;
      const result = await adminService.listPushDevices({
        search,
        status,
        platform,
        sortBy,
        sortDir,
        limit: Number.isFinite(limitRaw) ? limitRaw : 25,
        offset: Number.isFinite(offsetRaw) ? offsetRaw : 0,
      });
      res.json({ ok: true, ...result });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/admin/notifications', async (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const admin = await requireAdminAccount(req, res);
      if (!admin) return;
      const search = typeof req.query.search === 'string' ? req.query.search : '';
      const scopeRaw = typeof req.query.scope === 'string' ? req.query.scope : 'all';
      const scope =
        scopeRaw === 'broadcast' || scopeRaw === 'targeted' ? scopeRaw : 'all';
      const category = typeof req.query.category === 'string' ? req.query.category : 'all';
      const pushStatusRaw = typeof req.query.pushStatus === 'string' ? req.query.pushStatus : 'all';
      const pushStatus =
        pushStatusRaw === 'accepted' ||
        pushStatusRaw === 'failed' ||
        pushStatusRaw === 'skipped' ||
        pushStatusRaw === 'not_requested' ||
        pushStatusRaw === 'untracked'
          ? pushStatusRaw
          : 'all';
      const sortByRaw = typeof req.query.sortBy === 'string' ? req.query.sortBy : 'createdAt';
      const sortBy =
        sortByRaw === 'readCount' || sortByRaw === 'category' || sortByRaw === 'title'
          ? sortByRaw
          : 'createdAt';
      const sortDir = req.query.sortDir === 'asc' ? 'asc' : 'desc';
      const limitRaw = typeof req.query.limit === 'string' ? Number(req.query.limit) : 25;
      const offsetRaw = typeof req.query.offset === 'string' ? Number(req.query.offset) : 0;
      const result = await adminService.listNotificationsHistory({
        search,
        scope,
        category,
        pushStatus,
        sortBy,
        sortDir,
        limit: Number.isFinite(limitRaw) ? limitRaw : 25,
        offset: Number.isFinite(offsetRaw) ? offsetRaw : 0,
      });
      res.json({ ok: true, ...result });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/admin/notifications/send', async (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      if (!allowAdminMutation(req)) {
        res.status(429).json({ ok: false, error: 'Too many admin notification requests.' });
        return;
      }
      const admin = await requireAdminAccount(req, res);
      if (!admin) return;
      const body = (req.body ?? {}) as Record<string, unknown>;
      const sent = await notificationService.sendNotification({
        recipientPlayerId:
          typeof body.recipientPlayerId === 'string' && body.recipientPlayerId.trim()
            ? body.recipientPlayerId.trim()
            : null,
        title: typeof body.title === 'string' ? body.title : '',
        body: typeof body.body === 'string' ? body.body : '',
        category: typeof body.category === 'string' ? body.category : 'announcement',
        actionUrl: typeof body.actionUrl === 'string' ? body.actionUrl : null,
        createdByPlayerId: admin.playerId,
        sendPush: body.sendPush === true,
      });
      if (!sent.ok) {
        res.status(sent.status).json({ ok: false, error: sent.error });
        return;
      }
      res.status(201).json(sent);
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/admin/avatar-reports', async (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const admin = await requireAdminAccount(req, res);
      if (!admin) return;
      const statusRaw = typeof req.query.status === 'string' ? req.query.status : 'open';
      const status: 'open' | 'removed' | 'dismissed' | 'all' =
        statusRaw === 'removed' || statusRaw === 'dismissed' || statusRaw === 'all'
          ? statusRaw
          : 'open';
      const reports = await profileStore.listAvatarReports({ status, limit: 100 });
      res.json({ ok: true, reports });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/admin/avatars/:playerId/remove', async (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      if (!allowAdminMutation(req)) {
        res.status(429).json({ ok: false, error: 'Too many admin moderation requests.' });
        return;
      }
      const admin = await requireAdminAccount(req, res);
      if (!admin) return;
      const targetPlayerId = String(req.params.playerId ?? '').trim();
      const result = await profileStore.adminRemoveCustomAvatar(targetPlayerId, admin.playerId);
      if (!result.ok) {
        res.status(400).json(result);
        return;
      }
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/admin/avatar-reports/:reportId/dismiss', async (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      if (!allowAdminMutation(req)) {
        res.status(429).json({ ok: false, error: 'Too many admin moderation requests.' });
        return;
      }
      const admin = await requireAdminAccount(req, res);
      if (!admin) return;
      const reportId = String(req.params.reportId ?? '').trim();
      const result = await profileStore.adminDismissAvatarReport(reportId, admin.playerId);
      if (!result.ok) {
        res.status(400).json(result);
        return;
      }
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  // Return clean JSON 404 for unknown API paths instead of falling through to index.html
  app.use('/api', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.status(404).json({ ok: false, error: 'Endpoint not found.' });
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true, maxPayload: 32 * 1024 });
  runtime.attach(wss);

  const renderHtmlWithOpenGraph = (baseHtml: string, req: express.Request): string => {
    const origin = resolvePublicOrigin({
      protocol: req.protocol,
      forwardedProto: req.header('x-forwarded-proto'),
      host: req.get('host'),
      envAppUrl: process.env.APP_URL,
      envRenderUrl: process.env.RENDER_EXTERNAL_URL,
    });
    const parsed = parseInviteRouteParams({
      pathname: req.path,
      roomQuery: req.query.room,
      inviteQuery: req.query.invite,
    });
    const meta = buildOpenGraphMetadata({
      origin,
      roomCode: parsed.roomCode,
      pathname: req.path,
    });
    return injectOpenGraphHtml(baseHtml, meta);
  };

  // Mount Vite middleware in dev, or serve static dist in production
  if (!isProduction) {
    // In dev/preview mode (where HMR & dev SW are disabled), any previously registered
    // browser Service Worker (/dev-sw.js or /sw.js) would otherwise get an HTML SPA
    // fallback and stay stuck serving stale cached bundles forever. Serve a tiny
    // self-unregistering JS worker that clears stale caches and refreshes clients.
    const devKillSwScript = [
      "self.addEventListener('install', () => self.skipWaiting());",
      "self.addEventListener('activate', (event) => {",
      '  event.waitUntil(',
      '    caches.keys()',
      '      .then((keys) => Promise.all(keys.map((key) => caches.delete(key))))',
      '      .then(() => self.registration.unregister())',
      '  );',
      '});',
    ].join('\n');

    const devCleanupRegisterSwScript = [
      "if ('serviceWorker' in navigator) {",
      '  navigator.serviceWorker.getRegistrations().then((regs) => {',
      '    regs.forEach((reg) => reg.unregister());',
      '  }).catch(() => {});',
      '}',
    ].join('\n');

    app.get(['/sw.js', '/dev-sw.js'], (_req, res) => {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.status(200).send(devKillSwScript);
    });

    app.get('/registerSW.js', (_req, res) => {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.status(200).send(devCleanupRegisterSwScript);
    });

    // Never serve index.html (text/html) for stale production Workbox/bundle requests in dev mode
    app.get(/^\/workbox-[^/]+\.js$/, (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.status(404).type('text/plain').send('Not found in development mode');
    });

    app.get('/manifest.webmanifest', (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.status(404).type('application/json').send('{}');
    });

    app.use('/assets', (req, res, next) => {
      // Allow legitimate public/assets/* files if present, but block SPA HTML fallback for missing dist bundles
      const reqPath = req.path.replace(/^\/+/, '');
      if (/\.(?:js|mjs|css|map)$/i.test(reqPath)) {
        res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
        res.status(404).type('text/plain').send('Asset not found in development mode');
        return;
      }
      next();
    });

    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        ws: { server },
        hmr: false,
      },
      appType: 'spa',
    });
    const devIndexHtmlPath = path.resolve(__dirname, 'index.html');
    app.get(
      [
        '/',
        '/join',
        '/invite/:roomCode',
        '/delete-account',
        '/delete-account/',
        '/privacy',
        '/privacy/',
        '/privacy-policy',
        '/privacy-policy/',
      ],
      async (req, res, next) => {
      try {
        const rawHtml = await fs.promises.readFile(devIndexHtmlPath, 'utf8');
        const transformed = await vite.transformIndexHtml(req.originalUrl, rawHtml);
        const finalHtml = renderHtmlWithOpenGraph(transformed, req);
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
        res.status(200).send(finalHtml);
      } catch (err) {
        next(err);
      }
    });
    app.use('/audio', (req, res, next) => {
      const publicAudioRoot = path.resolve(__dirname, 'public', 'audio');
      let requestedRel = '';
      try {
        requestedRel = decodeURIComponent(req.path).replace(/^\/+/, '');
      } catch {
        res.setHeader('Cache-Control', 'no-store');
        res.status(400).json({ ok: false, error: 'Invalid audio path.' });
        return;
      }
      const resolved = path.resolve(publicAudioRoot, requestedRel);
      const isInsideAudioRoot =
        resolved === publicAudioRoot || resolved.startsWith(`${publicAudioRoot}${path.sep}`);
      if (!isInsideAudioRoot || !fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) {
        res.setHeader('Cache-Control', 'no-store');
        res.status(404).json({ ok: false, error: 'Audio clip not found.' });
        return;
      }
      next();
    });
    app.use((req, res, next) => {
      if (req.method === 'GET' && !req.path.includes('.')) {
        res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      }
      next();
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    const indexHtmlPath = path.join(distDir, 'index.html');
    const prodIndexHtmlTemplate = fs.readFileSync(indexHtmlPath, 'utf8');

    // Version-aware caching for bundled audio: versioned (?v=<hash>) MP3s cache cleanly,
    // unversioned URLs revalidate, and missing audio files return an uncached 404 (never index.html).
    app.use('/audio', (req, res, next) => {
      const distAudioRoot = path.resolve(distDir, 'audio');
      let requestedRel = '';
      try {
        requestedRel = decodeURIComponent(req.path).replace(/^\/+/, '');
      } catch {
        res.setHeader('Cache-Control', 'no-store');
        res.status(400).json({ ok: false, error: 'Invalid audio path.' });
        return;
      }
      const resolved = path.resolve(distAudioRoot, requestedRel);
      const isInsideAudioRoot =
        resolved === distAudioRoot || resolved.startsWith(`${distAudioRoot}${path.sep}`);
      if (!isInsideAudioRoot || !fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) {
        res.setHeader('Cache-Control', 'no-store');
        res.status(404).json({ ok: false, error: 'Audio clip not found.' });
        return;
      }
      const versionParam = typeof req.query.v === 'string' ? req.query.v : '';
      if (/^[a-zA-Z0-9_-]{6,32}$/.test(versionParam)) {
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      } else {
        res.setHeader('Cache-Control', 'no-cache, must-revalidate');
      }
      next();
    });

    app.use(
      express.static(distDir, {
        index: false,
        setHeaders(res, filePath) {
          const baseName = path.basename(filePath);
          if (
            baseName === 'index.html' ||
            baseName === 'sw.js' ||
            baseName === 'manifest.webmanifest'
          ) {
            // Ensure PWA updates and new deployments are picked up immediately on refresh
            res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
          } else if (filePath.includes(`${path.sep}assets${path.sep}`)) {
            // Content-hashed Vite bundles are safe for long-lived immutable caching
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          } else if (filePath.includes(`${path.sep}audio${path.sep}`)) {
            // Preserve the version-aware Cache-Control header set by the /audio middleware above
            if (!res.getHeader('Cache-Control')) {
              res.setHeader('Cache-Control', 'no-cache, must-revalidate');
            }
          } else {
            res.setHeader('Cache-Control', 'public, max-age=3600');
          }
        },
      })
    );
    app.get('*', (req, res) => {
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.status(200).send(renderHtmlWithOpenGraph(prodIndexHtmlTemplate, req));
    });
  }

  // Safe error-handling middleware (never leaks stack traces or sensitive payloads)
  app.use(
    (
      err: Error & { status?: number; type?: string },
      _req: express.Request,
      res: express.Response,
      _next: express.NextFunction
    ) => {
      if (res.headersSent) return;
      if (err.type === 'entity.parse.failed') {
        res.status(400).json({ ok: false, error: 'Invalid JSON request body.' });
        return;
      }
      console.error('[server] Request error:', err.message);
      res.status(err.status && err.status >= 400 && err.status < 600 ? err.status : 500).json({
        ok: false,
        error: 'Internal server error.',
      });
    }
  );

  server.on('upgrade', (request, socket, head) => {
    if (isShuttingDown) {
      socket.write('HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }
    let pathname: string;
    try {
      pathname = new URL(
        request.url ?? '/',
        `http://${request.headers.host ?? 'localhost'}`
      ).pathname;
    } catch {
      socket.destroy();
      return;
    }
    if (pathname === '/ws') {
      wss.handleUpgrade(request, socket, head, (ws) => {
        wss.emit('connection', ws, request);
      });
    } else if (isProduction) {
      socket.destroy();
    }
  });

  server.on('error', (err) => {
    console.error('[server] HTTP server error:', err.message);
  });

  /**
   * Graceful shutdown handler (SIGTERM/SIGINT):
   * Live multiplayer rooms are held in this process's memory, so active matches hosted by
   * a shutting-down process do NOT survive process termination (including during a Render
   * deployment restart). We immediately stop timers and stop accepting new HTTP/WS traffic,
   * close connected sockets and idle keep-alive connections, mark ONLY this instance's own
   * ongoing matches as 'interrupted' (bounded by a timeout with explicit rejection handling),
   * allow in-flight HTTP requests to drain briefly, and only then close the database.
   */
  const gracefulShutdown = (signal: string) => {
    if (isShuttingDown) return;
    isShuttingDown = true;
    console.log(`[server] Received ${signal}. Starting graceful shutdown...`);

    clearInterval(leaseRenewTimer);
    clearInterval(staleReconcileTimer);

    const forceExitTimer = setTimeout(() => {
      console.error('[server] Forced exit after graceful shutdown timeout.');
      process.exit(1);
    }, 5000);
    if (typeof forceExitTimer.unref === 'function') {
      forceExitTimer.unref();
    }

    // Stop accepting new HTTP connections immediately and close idle keep-alive sockets
    // while letting any active in-flight HTTP requests finish before db.close().
    const serverClosedPromise = new Promise<void>((resolve) => {
      server.close(() => resolve());
    });
    if (typeof server.closeIdleConnections === 'function') {
      server.closeIdleConnections();
    }

    // Notify connected WebSocket clients cleanly so their auto-reconnect UI engages immediately
    for (const client of wss.clients) {
      if (client.readyState === WebSocket.OPEN || client.readyState === WebSocket.CONNECTING) {
        try {
          client.close(1001, 'Server restarting');
        } catch {
          client.terminate();
        }
      }
    }

    runtime.dispose();
    wss.close();

    void (async () => {
      let shutdownPersistTimer: ReturnType<typeof setTimeout> | undefined;
      let httpDrainTimer: ReturnType<typeof setTimeout> | undefined;
      try {
        // Attach rejection handling directly to the persistence promise so that if the
        // timeout fires first and db.close() subsequently aborts the in-flight query,
        // it can never produce an unhandledRejection.
        const persistPromise = profileStore
          .markOwnOngoingMatchesInterrupted()
          .catch((err) => {
            console.error(
              '[server] Failed to mark own ongoing matches interrupted during shutdown:',
              err instanceof Error ? err.message : err
            );
            return -2;
          });

        const markedCount = await Promise.race<number>([
          persistPromise,
          new Promise<number>((resolve) => {
            shutdownPersistTimer = setTimeout(() => resolve(-1), SHUTDOWN_PERSISTENCE_TIMEOUT_MS);
            if (typeof shutdownPersistTimer.unref === 'function') {
              shutdownPersistTimer.unref();
            }
          }),
        ]);
        if (markedCount > 0) {
          console.log(
            `[server] Marked ${markedCount} own ongoing online match(es) as interrupted during shutdown.`
          );
        } else if (markedCount === -1) {
          console.warn(
            '[server] Timed out marking own ongoing matches interrupted during shutdown; lease expiry will recover them.'
          );
        }

        // Wait briefly for in-flight HTTP requests to finish before closing the DB.
        await Promise.race<void>([
          serverClosedPromise,
          new Promise<void>((resolve) => {
            httpDrainTimer = setTimeout(() => resolve(), SHUTDOWN_HTTP_DRAIN_TIMEOUT_MS);
            if (typeof httpDrainTimer.unref === 'function') {
              httpDrainTimer.unref();
            }
          }),
        ]);
      } finally {
        if (shutdownPersistTimer) {
          clearTimeout(shutdownPersistTimer);
        }
        if (httpDrainTimer) {
          clearTimeout(httpDrainTimer);
        }
        db.close();
        if (typeof server.closeAllConnections === 'function') {
          server.closeAllConnections();
        }
        clearTimeout(forceExitTimer);
        console.log('[server] Shutdown complete.');
        process.exit(0);
      }
    })();
  };

  process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
  process.on('SIGINT', () => gracefulShutdown('SIGINT'));

  process.on('unhandledRejection', (reason) => {
    const msg = reason instanceof Error ? reason.message : String(reason);
    console.error('[server] Unhandled promise rejection:', msg);
  });

  process.on('uncaughtException', (err) => {
    console.error('[server] Uncaught exception:', err.message);
    gracefulShutdown('uncaughtException');
  });

  server.listen(PORT, '0.0.0.0', () => {
    console.log(
      `Last Donkey (Rang Vapas) server listening on http://0.0.0.0:${PORT} (${isProduction ? 'production' : 'development'})`
    );
  });
}

startServer().catch((err) => {
  console.error('Failed to start Last Donkey server:', err instanceof Error ? err.message : err);
  process.exit(1);
});
