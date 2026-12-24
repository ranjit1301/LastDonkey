/**
 * Google OAuth 2.0 (OpenID Connect) Popup Sign-In Helper
 *
 * Security design:
 * - Zero paid services (uses standard free Google Cloud OAuth 2.0 Web Client).
 * - Browser-bound CSRF protection: single-use `state` paired with an HttpOnly
 *   `oauth_state_nonce` cookie verified via `crypto.timingSafeEqual`.
 * - PKCE (`S256`) code challenge/verifier on every authorization request.
 * - Redirect URI is derived strictly from server-side `APP_URL` (never from `Host`).
 * - Zero tokens or secrets are ever placed in `postMessage` or HTML: the callback
 *   mints a short-lived, single-use HttpOnly exchange cookie consumed by
 *   `POST /api/auth/google/exchange` with strict `Origin` verification.
 */

import crypto from 'node:crypto';

export interface GoogleOAuthProfile {
  sub: string;
  email: string;
  emailVerified: boolean;
  name: string;
}

interface PendingOAuthState {
  nonceHash: string;
  codeVerifier: string;
  guestPlayerId: string | null;
  expiresAt: number;
}

interface PendingExchangeTicket {
  sessionToken: string;
  playerId: string;
  expiresAt: number;
}

interface PendingStartTicket {
  guestPlayerId: string | null;
  expiresAt: number;
}

const STATE_TTL_MS = 10 * 60_000; // 10 minutes
const EXCHANGE_TTL_MS = 2 * 60_000; // 2 minutes
const START_TICKET_TTL_MS = 2 * 60_000; // 2 minutes
const MAX_PENDING_ENTRIES = 1000;

export const OAUTH_NONCE_COOKIE = 'ld_oauth_state_nonce';
export const OAUTH_EXCHANGE_COOKIE = 'ld_google_exchange';

const globalOAuthStore = globalThis as typeof globalThis & {
  __ldGoogleOAuthStates?: Map<string, PendingOAuthState>;
  __ldGoogleOAuthExchanges?: Map<string, PendingExchangeTicket>;
  __ldGoogleOAuthStartTickets?: Map<string, PendingStartTicket>;
};

const pendingStates = (globalOAuthStore.__ldGoogleOAuthStates ??= new Map<
  string,
  PendingOAuthState
>());
const pendingExchanges = (globalOAuthStore.__ldGoogleOAuthExchanges ??= new Map<
  string,
  PendingExchangeTicket
>());
const pendingStartTickets = (globalOAuthStore.__ldGoogleOAuthStartTickets ??= new Map<
  string,
  PendingStartTicket
>());

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function sha256Base64Url(value: string): string {
  return crypto.createHash('sha256').update(value).digest('base64url');
}

function pruneMap<T extends { expiresAt: number }>(map: Map<string, T>, now: number): void {
  for (const [key, entry] of map) {
    if (entry.expiresAt <= now) {
      map.delete(key);
    }
  }
  while (map.size >= MAX_PENDING_ENTRIES) {
    const oldest = map.keys().next().value;
    if (!oldest) break;
    map.delete(oldest);
  }
}

export function isGoogleOAuthConfigured(
  env: Record<string, string | undefined> = process.env
): boolean {
  return Boolean(env.GOOGLE_CLIENT_ID?.trim() && env.GOOGLE_CLIENT_SECRET?.trim());
}

export function getAppUrl(env: Record<string, string | undefined> = process.env): string {
  const raw = env.APP_URL?.trim();
  if (raw && /^https?:\/\//i.test(raw)) {
    return raw.replace(/\/+$/, '');
  }
  const parsedPort = Number(env.PORT);
  const port =
    Number.isInteger(parsedPort) && parsedPort > 0 && parsedPort <= 65535 ? parsedPort : 3000;
  return `http://localhost:${port}`;
}

export function getGoogleRedirectUri(
  env: Record<string, string | undefined> = process.env
): string {
  return `${getAppUrl(env)}/auth/callback`;
}

export function isHttpsAppUrl(env: Record<string, string | undefined> = process.env): boolean {
  return getAppUrl(env).toLowerCase().startsWith('https://');
}

export function isAllowedRequestOrigin(
  originHeader: string | undefined,
  env: Record<string, string | undefined> = process.env
): boolean {
  if (!originHeader) return false;
  try {
    const incoming = new URL(originHeader).origin;
    const expected = new URL(getAppUrl(env)).origin;
    if (incoming === expected) return true;
    // Allow localhost <-> 127.0.0.1 loopback parity only when APP_URL is local HTTP
    if (expected.startsWith('http://localhost:') || expected.startsWith('http://127.0.0.1:')) {
      const incomingUrl = new URL(incoming);
      const expectedUrl = new URL(expected);
      return (
        incomingUrl.protocol === 'http:' &&
        incomingUrl.port === expectedUrl.port &&
        (incomingUrl.hostname === 'localhost' || incomingUrl.hostname === '127.0.0.1')
      );
    }
    return false;
  } catch {
    return false;
  }
}

export function parseAllCookies(cookieHeader: string | undefined): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const rawVal = part.slice(idx + 1).trim();
    if (!key) continue;
    let decoded = rawVal;
    try {
      decoded = decodeURIComponent(rawVal);
    } catch {
      decoded = rawVal;
    }
    if (!out[key]) {
      out[key] = [];
    }
    out[key].push(decoded);
  }
  return out;
}

export function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const all = parseAllCookies(cookieHeader);
  const out: Record<string, string> = {};
  for (const [key, values] of Object.entries(all)) {
    if (values.length > 0) {
      out[key] = values[values.length - 1];
    }
  }
  return out;
}

/**
 * Selects SameSite=None ONLY for HTTPS cross-site / iframe requests (e.g. embedded previews),
 * and uses first-party SameSite=Lax for standard top-level browsers (Brave, Chrome, Safari,
 * Firefox, Edge, Android) so strict privacy shields never drop the OAuth verification cookie.
 */
export function resolveOAuthCookieSameSite(params: {
  secure: boolean;
  secFetchSite?: string | undefined;
  secFetchDest?: string | undefined;
}): 'Lax' | 'None' {
  if (!params.secure) return 'Lax';
  const fetchSite = (params.secFetchSite ?? '').trim().toLowerCase();
  const fetchDest = (params.secFetchDest ?? '').trim().toLowerCase();
  if (fetchSite === 'cross-site' || fetchDest === 'iframe') {
    return 'None';
  }
  return 'Lax';
}

export function buildOAuthCookieHeader(params: {
  name: string;
  value: string;
  path: string;
  maxAgeSeconds: number;
  secure: boolean;
  sameSite?: 'Lax' | 'None';
}): string {
  const sameSite: 'Lax' | 'None' = params.secure ? (params.sameSite ?? 'Lax') : 'Lax';
  const parts = [
    `${params.name}=${encodeURIComponent(params.value)}`,
    'HttpOnly',
    `Path=${params.path}`,
    `Max-Age=${Math.max(0, Math.floor(params.maxAgeSeconds))}`,
    `SameSite=${sameSite}`,
  ];
  if (params.secure) {
    parts.push('Secure');
  }
  return parts.join('; ');
}

/**
 * Issues a single-use short-lived ticket so a popup or top-level navigation to
 * `/auth/google/start?ticket=...` can bind the HttpOnly OAuth state nonce cookie directly
 * on a first-party navigation response (fixing Brave Shields / Safari ITP cookie isolation).
 */
export function issueGoogleStartTicket(guestPlayerId: string | null): string {
  const now = Date.now();
  pruneMap(pendingStartTickets, now);
  const ticket = crypto.randomBytes(24).toString('base64url');
  pendingStartTickets.set(ticket, {
    guestPlayerId,
    expiresAt: now + START_TICKET_TTL_MS,
  });
  return ticket;
}

export function consumeGoogleStartTicket(
  ticket: string | undefined
): { guestPlayerId: string | null } | null {
  if (!ticket) return null;
  const entry = pendingStartTickets.get(ticket);
  pendingStartTickets.delete(ticket);
  if (!entry || entry.expiresAt <= Date.now()) return null;
  return { guestPlayerId: entry.guestPlayerId };
}

export function createGoogleAuthorizationRequest(params: {
  guestPlayerId?: string | null;
  env?: Record<string, string | undefined>;
}): { ok: true; url: string; nonce: string; state: string } | { ok: false; code: string; message: string } {
  const env = params.env ?? process.env;
  const clientId = env.GOOGLE_CLIENT_ID?.trim() || '';
  const clientSecret = env.GOOGLE_CLIENT_SECRET?.trim() || '';
  if (!clientId || !clientSecret) {
    return {
      ok: false,
      code: 'GOOGLE_OAUTH_NOT_CONFIGURED',
      message:
        'Google Sign-In is not configured on this server yet. Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET.',
    };
  }

  const now = Date.now();
  pruneMap(pendingStates, now);

  const state = crypto.randomBytes(24).toString('base64url');
  const nonce = crypto.randomBytes(24).toString('base64url');
  const codeVerifier = crypto.randomBytes(32).toString('base64url');
  const codeChallenge = sha256Base64Url(codeVerifier);

  pendingStates.set(state, {
    nonceHash: sha256Hex(nonce),
    codeVerifier,
    guestPlayerId: params.guestPlayerId ?? null,
    expiresAt: now + STATE_TTL_MS,
  });

  const redirectUri = getGoogleRedirectUri(env);
  const authUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  authUrl.searchParams.set('client_id', clientId);
  authUrl.searchParams.set('redirect_uri', redirectUri);
  authUrl.searchParams.set('response_type', 'code');
  authUrl.searchParams.set('scope', 'openid email profile');
  authUrl.searchParams.set('state', state);
  authUrl.searchParams.set('code_challenge', codeChallenge);
  authUrl.searchParams.set('code_challenge_method', 'S256');
  authUrl.searchParams.set('prompt', 'select_account');

  return { ok: true, url: authUrl.toString(), nonce, state };
}

export function consumeGoogleOAuthState(
  state: string | undefined,
  cookieNonce: string | readonly string[] | undefined
):
  | { ok: true; codeVerifier: string; guestPlayerId: string | null }
  | { ok: false; message: string } {
  const candidates = Array.isArray(cookieNonce)
    ? cookieNonce.filter((v): v is string => typeof v === 'string' && v.length > 0)
    : typeof cookieNonce === 'string' && cookieNonce.length > 0
      ? [cookieNonce]
      : [];

  if (!state || candidates.length === 0) {
    return { ok: false, message: 'Missing OAuth state or verification cookie. Please try signing in again.' };
  }
  const entry = pendingStates.get(state);
  pendingStates.delete(state);
  if (!entry || entry.expiresAt <= Date.now()) {
    return { ok: false, message: 'Sign-in session expired. Please try again.' };
  }

  const expectedHash = Buffer.from(entry.nonceHash, 'hex');
  const matched = candidates.some((candidate) => {
    const actualHash = Buffer.from(sha256Hex(candidate), 'hex');
    return (
      actualHash.length === expectedHash.length &&
      crypto.timingSafeEqual(actualHash, expectedHash)
    );
  });

  if (!matched) {
    return { ok: false, message: 'Sign-in security verification failed. Please try again.' };
  }

  return {
    ok: true,
    codeVerifier: entry.codeVerifier,
    guestPlayerId: entry.guestPlayerId,
  };
}

export async function exchangeGoogleCodeForProfile(params: {
  code: string;
  codeVerifier: string;
  env?: Record<string, string | undefined>;
}): Promise<{ ok: true; profile: GoogleOAuthProfile } | { ok: false; message: string }> {
  const env = params.env ?? process.env;
  const clientId = env.GOOGLE_CLIENT_ID?.trim() || '';
  const clientSecret = env.GOOGLE_CLIENT_SECRET?.trim() || '';
  if (!clientId || !clientSecret) {
    return { ok: false, message: 'Google Sign-In is not configured on this server.' };
  }

  const redirectUri = getGoogleRedirectUri(env);
  try {
    const tokenBody = new URLSearchParams({
      code: params.code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri,
      grant_type: 'authorization_code',
      code_verifier: params.codeVerifier,
    });

    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json',
      },
      body: tokenBody.toString(),
    });

    if (!tokenRes.ok) {
      return { ok: false, message: 'Google token exchange failed. Please verify OAuth redirect URI settings.' };
    }

    const tokenData = (await tokenRes.json()) as { access_token?: string };
    const accessToken = tokenData.access_token;
    if (!accessToken) {
      return { ok: false, message: 'Google did not return an access token.' };
    }

    const userRes = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: 'application/json',
      },
    });
    if (!userRes.ok) {
      return { ok: false, message: 'Unable to fetch your verified Google profile.' };
    }

    const userInfo = (await userRes.json()) as {
      sub?: unknown;
      email?: unknown;
      email_verified?: unknown;
      name?: unknown;
      given_name?: unknown;
    };

    const sub = typeof userInfo.sub === 'string' ? userInfo.sub.trim() : '';
    const email = typeof userInfo.email === 'string' ? userInfo.email.trim().toLowerCase() : '';
    const emailVerified = userInfo.email_verified === true;
    const rawName =
      typeof userInfo.name === 'string' && userInfo.name.trim()
        ? userInfo.name.trim()
        : typeof userInfo.given_name === 'string' && userInfo.given_name.trim()
          ? userInfo.given_name.trim()
          : email.split('@')[0] || 'Player';

    if (!sub || !email) {
      return { ok: false, message: 'Google account did not provide a valid email address.' };
    }
    if (!emailVerified) {
      return {
        ok: false,
        message: 'Your Google account email address must be verified before signing in.',
      };
    }

    return {
      ok: true,
      profile: {
        sub,
        email,
        emailVerified: true,
        name: rawName,
      },
    };
  } catch {
    return {
      ok: false,
      message: 'Could not reach Google authentication services. Please try again shortly.',
    };
  }
}

export function issueGoogleExchangeTicket(sessionToken: string, playerId: string): string {
  const now = Date.now();
  pruneMap(pendingExchanges, now);
  const ticket = crypto.randomBytes(24).toString('base64url');
  pendingExchanges.set(ticket, {
    sessionToken,
    playerId,
    expiresAt: now + EXCHANGE_TTL_MS,
  });
  return ticket;
}

export function consumeGoogleExchangeTicket(
  ticket: string | readonly string[] | undefined
): { sessionToken: string; playerId: string } | null {
  const candidates = Array.isArray(ticket)
    ? ticket.filter((v): v is string => typeof v === 'string' && v.length > 0)
    : typeof ticket === 'string' && ticket.length > 0
      ? [ticket]
      : [];
  if (candidates.length === 0) return null;

  const now = Date.now();
  for (const candidate of candidates) {
    const entry = pendingExchanges.get(candidate);
    if (!entry) continue;
    pendingExchanges.delete(candidate);
    if (entry.expiresAt > now) {
      return { sessionToken: entry.sessionToken, playerId: entry.playerId };
    }
  }
  return null;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function renderOAuthCallbackHtml(
  outcome:
    | { ok: true; linkRequired?: false }
    | { ok: true; linkRequired: true }
    | { ok: false; error: string }
): string {
  const isLinkRequired = outcome.ok && outcome.linkRequired === true;
  const payloadJson = JSON.stringify(
    !outcome.ok
      ? { type: 'OAUTH_AUTH_ERROR', error: outcome.error }
      : isLinkRequired
        ? { type: 'OAUTH_AUTH_LINK_REQUIRED' }
        : { type: 'OAUTH_AUTH_SUCCESS' }
  ).replace(/</g, '\\u003c');

  const heading = !outcome.ok
    ? 'Sign-In Unsuccessful'
    : isLinkRequired
      ? 'Link Existing Account'
      : 'Sign-In Complete';
  const bodyText = !outcome.ok
    ? outcome.error
    : isLinkRequired
      ? 'Existing account found. Returning you to Last Donkey to confirm ownership…'
      : 'Returning you to Last Donkey…';
  const fallbackReturnUrl = !outcome.ok
    ? `/?google_auth=error&message=${encodeURIComponent(outcome.error)}`
    : isLinkRequired
      ? '/?google_auth=link_required'
      : '/?google_auth=complete';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${escapeHtml(heading)} — Last Donkey</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; background: #141922; color: #f4f7fc; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; padding: 24px; text-align: center; }
    .card { max-width: 380px; background: #1d2432; border: 1px solid #323e54; border-radius: 16px; padding: 24px; }
    h1 { font-size: 18px; margin: 0 0 8px; }
    p { font-size: 14px; color: #b5c0d4; margin: 0; line-height: 1.5; }
    a.btn { display: inline-block; margin-top: 16px; padding: 10px 18px; border-radius: 10px; background: #1d7a4b; color: #ffffff; text-decoration: none; font-weight: 700; font-size: 14px; }
  </style>
</head>
<body>
  <div class="card">
    <h1>${escapeHtml(heading)}</h1>
    <p>${escapeHtml(bodyText)}</p>
    <a class="btn" href="${escapeHtml(fallbackReturnUrl)}">Return to Last Donkey</a>
  </div>
  <script>
    (function () {
      var payload = ${payloadJson};
      var deliveredToOpener = false;
      try {
        if (window.opener && !window.opener.closed) {
          window.opener.postMessage(payload, window.location.origin);
          deliveredToOpener = true;
        }
      } catch (e) {}
      if (deliveredToOpener) {
        if (payload.type === 'OAUTH_AUTH_SUCCESS' || payload.type === 'OAUTH_AUTH_LINK_REQUIRED') {
          window.close();
        }
      } else if (payload.type === 'OAUTH_AUTH_SUCCESS' || payload.type === 'OAUTH_AUTH_LINK_REQUIRED') {
        window.location.replace(${JSON.stringify(fallbackReturnUrl)});
      }
    })();
  </script>
</body>
</html>`;
}

// =========================================================================
// NATIVE ANDROID CREDENTIAL MANAGER — GOOGLE ID TOKEN VERIFICATION
// =========================================================================

export type NativeGoogleAuthPurpose = 'signin' | 'delete_verify';

interface PendingNativeNonce {
  purpose: NativeGoogleAuthPurpose;
  guestPlayerId: string | null;
  expiresAt: number;
}

interface ConsumedTokenEntry {
  expiresAt: number;
}

export interface GoogleJwk {
  kty: string;
  kid?: string;
  use?: string;
  alg?: string;
  n?: string;
  e?: string;
}

interface CachedGoogleJwks {
  keys: GoogleJwk[];
  expiresAt: number;
}

const NATIVE_NONCE_TTL_MS = 5 * 60_000; // 5 minutes
const JWKS_DEFAULT_TTL_MS = 60 * 60_000; // 1 hour
const CLOCK_SKEW_SECONDS = 30;
const MAX_ID_TOKEN_LENGTH = 8192;
const GOOGLE_CERTS_URL = 'https://www.googleapis.com/oauth2/v3/certs';

const globalNativeOAuthStore = globalThis as typeof globalThis & {
  __ldGoogleNativeNonces?: Map<string, PendingNativeNonce>;
  __ldGoogleConsumedTokenHashes?: Map<string, ConsumedTokenEntry>;
  __ldGoogleJwksCache?: CachedGoogleJwks | null;
};

const pendingNativeNonces = (globalNativeOAuthStore.__ldGoogleNativeNonces ??= new Map<
  string,
  PendingNativeNonce
>());
const consumedIdTokenHashes = (globalNativeOAuthStore.__ldGoogleConsumedTokenHashes ??= new Map<
  string,
  ConsumedTokenEntry
>());

export function isGoogleNativeIdTokenConfigured(
  env: Record<string, string | undefined> = process.env
): boolean {
  return Boolean(env.GOOGLE_CLIENT_ID?.trim());
}

export function getGoogleWebClientId(
  env: Record<string, string | undefined> = process.env
): string {
  return env.GOOGLE_CLIENT_ID?.trim() || '';
}

function parseAllowedAndroidClientIds(
  env: Record<string, string | undefined> = process.env
): Set<string> | null {
  const raw = env.GOOGLE_ANDROID_CLIENT_IDS?.trim();
  if (!raw) return null;
  const ids = raw
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  return ids.length > 0 ? new Set(ids) : null;
}

function timingSafeEqualStrings(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Issues a single-use cryptographic nonce for native Android Credential Manager
 * Google Sign-In. Binds the caller's verified guestPlayerId strictly when purpose is 'signin'.
 */
export function issueGoogleNativeNonce(params: {
  purpose: NativeGoogleAuthPurpose;
  guestPlayerId?: string | null;
}): string {
  const now = Date.now();
  pruneMap(pendingNativeNonces, now);
  const nonce = crypto.randomBytes(24).toString('base64url');
  pendingNativeNonces.set(nonce, {
    purpose: params.purpose,
    guestPlayerId: params.purpose === 'signin' ? (params.guestPlayerId ?? null) : null,
    expiresAt: now + NATIVE_NONCE_TTL_MS,
  });
  return nonce;
}

/**
 * Atomically consumes a server-issued native nonce (single-use; deletes on lookup).
 */
export function consumeGoogleNativeNonce(
  nonce: string | undefined,
  expectedPurpose: NativeGoogleAuthPurpose
):
  | { ok: true; guestPlayerId: string | null }
  | { ok: false; message: string } {
  const clean = typeof nonce === 'string' ? nonce.trim() : '';
  if (!clean) {
    return {
      ok: false,
      message: 'Missing Google sign-in verification nonce. Please try again.',
    };
  }
  const entry = pendingNativeNonces.get(clean);
  pendingNativeNonces.delete(clean);
  if (!entry || entry.expiresAt <= Date.now()) {
    return {
      ok: false,
      message: 'Google sign-in session expired. Please try again.',
    };
  }
  if (entry.purpose !== expectedPurpose) {
    return {
      ok: false,
      message: 'Google sign-in verification mismatch. Please try again.',
    };
  }
  return {
    ok: true,
    guestPlayerId: expectedPurpose === 'signin' ? entry.guestPlayerId : null,
  };
}

function parseCacheControlMaxAgeMs(headerValue: string | null): number {
  if (!headerValue) return JWKS_DEFAULT_TTL_MS;
  const match = headerValue.match(/max-age=(\d+)/i);
  if (!match) return JWKS_DEFAULT_TTL_MS;
  const seconds = Number(match[1]);
  if (!Number.isFinite(seconds) || seconds <= 0) return JWKS_DEFAULT_TTL_MS;
  return Math.min(Math.max(seconds, 60), 24 * 60 * 60) * 1000;
}

async function fetchGooglePublicJwks(forceRefresh = false): Promise<GoogleJwk[]> {
  const now = Date.now();
  const cached = globalNativeOAuthStore.__ldGoogleJwksCache;
  if (!forceRefresh && cached && cached.expiresAt > now && cached.keys.length > 0) {
    return cached.keys;
  }

  const res = await fetch(GOOGLE_CERTS_URL, {
    headers: { Accept: 'application/json' },
    cache: 'no-store',
  });
  if (!res.ok) {
    throw new Error('Failed to fetch Google signing certificates.');
  }
  const data = (await res.json()) as { keys?: unknown };
  const keys = Array.isArray(data.keys)
    ? data.keys.filter(
        (k): k is GoogleJwk =>
          Boolean(k && typeof k === 'object') &&
          (k as GoogleJwk).kty === 'RSA' &&
          typeof (k as GoogleJwk).n === 'string' &&
          typeof (k as GoogleJwk).e === 'string'
      )
    : [];
  if (keys.length === 0) {
    throw new Error('Google signing certificates response contained no RSA keys.');
  }

  const ttlMs = parseCacheControlMaxAgeMs(res.headers.get('cache-control'));
  globalNativeOAuthStore.__ldGoogleJwksCache = {
    keys,
    expiresAt: now + ttlMs,
  };
  return keys;
}

function decodeBase64UrlJson(segment: string): Record<string, unknown> | null {
  try {
    const raw = Buffer.from(segment, 'base64url').toString('utf8');
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

export interface VerifyGoogleIdTokenOptions {
  idToken: string;
  expectedNonce: string;
  env?: Record<string, string | undefined>;
  nowMs?: number;
  getJwks?: (forceRefresh: boolean) => Promise<GoogleJwk[]>;
  skipReplayStore?: boolean;
}

/**
 * Cryptographically verifies a Google ID token (RS256 signature via Google JWKS,
 * issuer, audience, optional azp Android client allowlist, expiry/iat, nonce,
 * verified email, and SHA-256 replay prevention).
 */
export async function verifyGoogleIdToken(
  options: VerifyGoogleIdTokenOptions
): Promise<{ ok: true; profile: GoogleOAuthProfile } | { ok: false; code: string; message: string }> {
  const env = options.env ?? process.env;
  const serverClientId = getGoogleWebClientId(env);
  if (!serverClientId) {
    return {
      ok: false,
      code: 'GOOGLE_OAUTH_NOT_CONFIGURED',
      message: 'Google Sign-In is not configured on this server yet.',
    };
  }

  const rawToken = typeof options.idToken === 'string' ? options.idToken.trim() : '';
  if (!rawToken || rawToken.length > MAX_ID_TOKEN_LENGTH) {
    return {
      ok: false,
      code: 'INVALID_ID_TOKEN',
      message: 'Invalid Google sign-in token. Please try again.',
    };
  }

  const parts = rawToken.split('.');
  if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) {
    return {
      ok: false,
      code: 'INVALID_ID_TOKEN',
      message: 'Malformed Google sign-in token. Please try again.',
    };
  }

  const header = decodeBase64UrlJson(parts[0]);
  const payload = decodeBase64UrlJson(parts[1]);
  if (!header || !payload) {
    return {
      ok: false,
      code: 'INVALID_ID_TOKEN',
      message: 'Malformed Google sign-in token. Please try again.',
    };
  }

  if (header.alg !== 'RS256' || typeof header.kid !== 'string' || !header.kid.trim()) {
    return {
      ok: false,
      code: 'INVALID_ID_TOKEN',
      message: 'Unsupported Google sign-in token format. Please try again.',
    };
  }

  const kid = header.kid.trim();
  const getJwks = options.getJwks ?? fetchGooglePublicJwks;
  let jwk: GoogleJwk | undefined;
  try {
    const keys = await getJwks(false);
    jwk = keys.find((k) => k.kid === kid);
    if (!jwk) {
      const refreshedKeys = await getJwks(true);
      jwk = refreshedKeys.find((k) => k.kid === kid);
    }
  } catch {
    return {
      ok: false,
      code: 'JWKS_UNAVAILABLE',
      message: 'Could not reach Google authentication services. Please try again shortly.',
    };
  }

  if (!jwk) {
    return {
      ok: false,
      code: 'INVALID_TOKEN_SIGNATURE',
      message: 'Google sign-in token could not be verified. Please try again.',
    };
  }

  let signatureValid = false;
  try {
    const publicKey = crypto.createPublicKey({
      key: jwk as unknown as crypto.JsonWebKey,
      format: 'jwk',
    });
    const signingInput = Buffer.from(`${parts[0]}.${parts[1]}`, 'utf8');
    const signature = Buffer.from(parts[2], 'base64url');
    signatureValid = crypto.verify('RSA-SHA256', signingInput, publicKey, signature);
  } catch {
    signatureValid = false;
  }

  if (!signatureValid) {
    return {
      ok: false,
      code: 'INVALID_TOKEN_SIGNATURE',
      message: 'Google sign-in token signature verification failed.',
    };
  }

  const nowMs = options.nowMs ?? Date.now();
  const nowSec = Math.floor(nowMs / 1000);

  const iss = typeof payload.iss === 'string' ? payload.iss.trim() : '';
  if (iss !== 'https://accounts.google.com' && iss !== 'accounts.google.com') {
    return {
      ok: false,
      code: 'INVALID_TOKEN_ISSUER',
      message: 'Google sign-in token issuer is invalid.',
    };
  }

  const aud = typeof payload.aud === 'string' ? payload.aud.trim() : '';
  if (aud !== serverClientId) {
    return {
      ok: false,
      code: 'INVALID_TOKEN_AUDIENCE',
      message: 'Google sign-in token is not valid for this application.',
    };
  }

  const allowedAndroidIds = parseAllowedAndroidClientIds(env);
  if (allowedAndroidIds && typeof payload.azp === 'string' && payload.azp.trim()) {
    const azp = payload.azp.trim();
    if (azp !== serverClientId && !allowedAndroidIds.has(azp)) {
      return {
        ok: false,
        code: 'INVALID_AUTHORIZED_PARTY',
        message: 'Google sign-in token originated from an unauthorized client.',
      };
    }
  }

  const exp = typeof payload.exp === 'number' && Number.isFinite(payload.exp) ? payload.exp : 0;
  if (exp <= 0 || nowSec > exp + CLOCK_SKEW_SECONDS) {
    return {
      ok: false,
      code: 'TOKEN_EXPIRED',
      message: 'Google sign-in token has expired. Please try again.',
    };
  }

  const iat = typeof payload.iat === 'number' && Number.isFinite(payload.iat) ? payload.iat : 0;
  if (iat <= 0 || iat > nowSec + CLOCK_SKEW_SECONDS) {
    return {
      ok: false,
      code: 'INVALID_TOKEN_TIME',
      message: 'Google sign-in token timestamp is invalid. Please try again.',
    };
  }

  const tokenNonce = typeof payload.nonce === 'string' ? payload.nonce.trim() : '';
  const expectedNonce = typeof options.expectedNonce === 'string' ? options.expectedNonce.trim() : '';
  if (!expectedNonce || !tokenNonce || !timingSafeEqualStrings(tokenNonce, expectedNonce)) {
    return {
      ok: false,
      code: 'INVALID_TOKEN_NONCE',
      message: 'Google sign-in security verification failed. Please try again.',
    };
  }

  const sub = typeof payload.sub === 'string' ? payload.sub.trim() : '';
  const email = typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : '';
  const emailVerified = payload.email_verified === true;
  if (!sub || !email || !email.includes('@')) {
    return {
      ok: false,
      code: 'INVALID_GOOGLE_PROFILE',
      message: 'Google account did not provide a valid email address.',
    };
  }
  if (!emailVerified) {
    return {
      ok: false,
      code: 'EMAIL_NOT_VERIFIED',
      message: 'Your Google account email address must be verified before signing in.',
    };
  }

  if (!options.skipReplayStore) {
    pruneMap(consumedIdTokenHashes, nowMs);
    const tokenHash = sha256Hex(rawToken);
    if (consumedIdTokenHashes.has(tokenHash)) {
      return {
        ok: false,
        code: 'TOKEN_REPLAYED',
        message: 'This Google sign-in token has already been used. Please try again.',
      };
    }
    consumedIdTokenHashes.set(tokenHash, {
      expiresAt: (exp + CLOCK_SKEW_SECONDS + 30) * 1000,
    });
  }

  const rawName =
    typeof payload.name === 'string' && payload.name.trim()
      ? payload.name.trim()
      : typeof payload.given_name === 'string' && payload.given_name.trim()
        ? payload.given_name.trim()
        : email.split('@')[0] || 'Player';

  return {
    ok: true,
    profile: {
      sub,
      email,
      emailVerified: true,
      name: rawName,
    },
  };
}

// =========================================================================
// FIREBASE AUTHENTICATION — FIREBASE ID TOKEN VERIFICATION
// =========================================================================

const FIREBASE_CERTS_URL =
  'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';
const MAX_FIREBASE_AUTH_AGE_SECONDS = 5 * 60; // Require recent sign-in when used standalone

const globalFirebaseOAuthStore = globalThis as typeof globalThis & {
  __ldFirebaseJwksCache?: CachedGoogleJwks | null;
};

export function getFirebaseProjectId(
  env: Record<string, string | undefined> = process.env
): string {
  return env.FIREBASE_PROJECT_ID?.trim() || '';
}

export function isFirebaseAuthConfigured(
  env: Record<string, string | undefined> = process.env
): boolean {
  return Boolean(getFirebaseProjectId(env));
}

async function fetchFirebasePublicJwks(forceRefresh = false): Promise<GoogleJwk[]> {
  const now = Date.now();
  const cached = globalFirebaseOAuthStore.__ldFirebaseJwksCache;
  if (!forceRefresh && cached && cached.expiresAt > now && cached.keys.length > 0) {
    return cached.keys;
  }

  const res = await fetch(FIREBASE_CERTS_URL, {
    headers: { Accept: 'application/json' },
    cache: 'no-store',
  });
  if (!res.ok) {
    throw new Error('Failed to fetch Firebase signing certificates.');
  }
  const data = (await res.json()) as { keys?: unknown };
  const keys = Array.isArray(data.keys)
    ? data.keys.filter(
        (k): k is GoogleJwk =>
          Boolean(k && typeof k === 'object') &&
          (k as GoogleJwk).kty === 'RSA' &&
          typeof (k as GoogleJwk).n === 'string' &&
          typeof (k as GoogleJwk).e === 'string'
      )
    : [];
  if (keys.length === 0) {
    throw new Error('Firebase signing certificates response contained no RSA keys.');
  }

  const ttlMs = parseCacheControlMaxAgeMs(res.headers.get('cache-control'));
  globalFirebaseOAuthStore.__ldFirebaseJwksCache = {
    keys,
    expiresAt: now + ttlMs,
  };
  return keys;
}

export interface VerifyFirebaseIdTokenOptions {
  idToken: string;
  env?: Record<string, string | undefined>;
  nowMs?: number;
  getJwks?: (forceRefresh: boolean) => Promise<GoogleJwk[]>;
  skipReplayStore?: boolean;
  /** Enforce recent auth_time (default true) to mitigate stale/stolen Firebase ID tokens. */
  requireRecentAuth?: boolean;
}

/**
 * Cryptographically verifies a Firebase Auth ID token issued after Google Sign-In
 * (RS256 signature via Google securetoken JWKS, issuer, audience == FIREBASE_PROJECT_ID,
 * expiry/iat, optional auth_time freshness, verified email, and SHA-256 replay protection).
 * Extracts the underlying Google provider subject (`firebase.identities['google.com'][0]`)
 * when available so existing player IDs linked by Google `sub` are preserved seamlessly.
 */
export async function verifyFirebaseIdToken(
  options: VerifyFirebaseIdTokenOptions
): Promise<{ ok: true; profile: GoogleOAuthProfile } | { ok: false; code: string; message: string }> {
  const env = options.env ?? process.env;
  const projectId = getFirebaseProjectId(env);
  if (!projectId) {
    return {
      ok: false,
      code: 'FIREBASE_AUTH_NOT_CONFIGURED',
      message: 'Firebase Authentication is not configured on this server yet.',
    };
  }

  const rawToken = typeof options.idToken === 'string' ? options.idToken.trim() : '';
  if (!rawToken || rawToken.length > MAX_ID_TOKEN_LENGTH) {
    return {
      ok: false,
      code: 'INVALID_ID_TOKEN',
      message: 'Invalid Firebase sign-in token. Please try again.',
    };
  }

  const parts = rawToken.split('.');
  if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) {
    return {
      ok: false,
      code: 'INVALID_ID_TOKEN',
      message: 'Malformed Firebase sign-in token. Please try again.',
    };
  }

  const header = decodeBase64UrlJson(parts[0]);
  const payload = decodeBase64UrlJson(parts[1]);
  if (!header || !payload) {
    return {
      ok: false,
      code: 'INVALID_ID_TOKEN',
      message: 'Malformed Firebase sign-in token. Please try again.',
    };
  }

  if (header.alg !== 'RS256' || typeof header.kid !== 'string' || !header.kid.trim()) {
    return {
      ok: false,
      code: 'INVALID_ID_TOKEN',
      message: 'Unsupported Firebase sign-in token format. Please try again.',
    };
  }

  const kid = header.kid.trim();
  const getJwks = options.getJwks ?? fetchFirebasePublicJwks;
  let jwk: GoogleJwk | undefined;
  try {
    const keys = await getJwks(false);
    jwk = keys.find((k) => k.kid === kid);
    if (!jwk) {
      const refreshedKeys = await getJwks(true);
      jwk = refreshedKeys.find((k) => k.kid === kid);
    }
  } catch {
    return {
      ok: false,
      code: 'JWKS_UNAVAILABLE',
      message: 'Could not reach Firebase authentication services. Please try again shortly.',
    };
  }

  if (!jwk) {
    return {
      ok: false,
      code: 'INVALID_TOKEN_SIGNATURE',
      message: 'Firebase sign-in token could not be verified. Please try again.',
    };
  }

  let signatureValid = false;
  try {
    const publicKey = crypto.createPublicKey({
      key: jwk as unknown as crypto.JsonWebKey,
      format: 'jwk',
    });
    const signingInput = Buffer.from(`${parts[0]}.${parts[1]}`, 'utf8');
    const signature = Buffer.from(parts[2], 'base64url');
    signatureValid = crypto.verify('RSA-SHA256', signingInput, publicKey, signature);
  } catch {
    signatureValid = false;
  }

  if (!signatureValid) {
    return {
      ok: false,
      code: 'INVALID_TOKEN_SIGNATURE',
      message: 'Firebase sign-in token signature verification failed.',
    };
  }

  const nowMs = options.nowMs ?? Date.now();
  const nowSec = Math.floor(nowMs / 1000);

  const expectedIss = `https://securetoken.google.com/${projectId}`;
  const iss = typeof payload.iss === 'string' ? payload.iss.trim() : '';
  if (iss !== expectedIss) {
    return {
      ok: false,
      code: 'INVALID_TOKEN_ISSUER',
      message: 'Firebase sign-in token issuer is invalid.',
    };
  }

  const aud = typeof payload.aud === 'string' ? payload.aud.trim() : '';
  if (aud !== projectId) {
    return {
      ok: false,
      code: 'INVALID_TOKEN_AUDIENCE',
      message: 'Firebase sign-in token is not valid for this application.',
    };
  }

  const exp = typeof payload.exp === 'number' && Number.isFinite(payload.exp) ? payload.exp : 0;
  if (exp <= 0 || nowSec > exp + CLOCK_SKEW_SECONDS) {
    return {
      ok: false,
      code: 'TOKEN_EXPIRED',
      message: 'Firebase sign-in token has expired. Please try again.',
    };
  }

  const iat = typeof payload.iat === 'number' && Number.isFinite(payload.iat) ? payload.iat : 0;
  if (iat <= 0 || iat > nowSec + CLOCK_SKEW_SECONDS) {
    return {
      ok: false,
      code: 'INVALID_TOKEN_TIME',
      message: 'Firebase sign-in token timestamp is invalid. Please try again.',
    };
  }

  const authTime =
    typeof payload.auth_time === 'number' && Number.isFinite(payload.auth_time)
      ? payload.auth_time
      : 0;
  if (authTime <= 0 || authTime > nowSec + CLOCK_SKEW_SECONDS) {
    return {
      ok: false,
      code: 'INVALID_AUTH_TIME',
      message: 'Firebase sign-in authentication time is invalid. Please try again.',
    };
  }
  if (
    options.requireRecentAuth !== false &&
    nowSec - authTime > MAX_FIREBASE_AUTH_AGE_SECONDS + CLOCK_SKEW_SECONDS
  ) {
    return {
      ok: false,
      code: 'STALE_AUTH_TOKEN',
      message: 'Please sign in again to verify your Google account.',
    };
  }

  const firebaseClaim =
    payload.firebase && typeof payload.firebase === 'object' && !Array.isArray(payload.firebase)
      ? (payload.firebase as Record<string, unknown>)
      : null;
  const identities =
    firebaseClaim?.identities &&
    typeof firebaseClaim.identities === 'object' &&
    !Array.isArray(firebaseClaim.identities)
      ? (firebaseClaim.identities as Record<string, unknown>)
      : null;
  const googleIds = Array.isArray(identities?.['google.com'])
    ? (identities?.['google.com'] as unknown[])
    : null;
  const googleSub =
    googleIds && typeof googleIds[0] === 'string' && googleIds[0].trim()
      ? googleIds[0].trim()
      : '';
  const firebaseUid = typeof payload.sub === 'string' ? payload.sub.trim() : '';
  const sub = googleSub || firebaseUid;
  const email = typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : '';
  const emailVerified = payload.email_verified === true;

  if (!firebaseUid || !sub || !email || !email.includes('@')) {
    return {
      ok: false,
      code: 'INVALID_GOOGLE_PROFILE',
      message: 'Firebase account did not provide a valid email address.',
    };
  }
  if (!emailVerified) {
    return {
      ok: false,
      code: 'EMAIL_NOT_VERIFIED',
      message: 'Your Google account email address must be verified before signing in.',
    };
  }

  if (!options.skipReplayStore) {
    pruneMap(consumedIdTokenHashes, nowMs);
    const tokenHash = sha256Hex(rawToken);
    if (consumedIdTokenHashes.has(tokenHash)) {
      return {
        ok: false,
        code: 'TOKEN_REPLAYED',
        message: 'This sign-in token has already been used. Please try again.',
      };
    }
    consumedIdTokenHashes.set(tokenHash, {
      expiresAt: (exp + CLOCK_SKEW_SECONDS + 30) * 1000,
    });
  }

  const rawName =
    typeof payload.name === 'string' && payload.name.trim()
      ? payload.name.trim()
      : email.split('@')[0] || 'Player';

  return {
    ok: true,
    profile: {
      sub,
      email,
      emailVerified: true,
      name: rawName,
    },
  };
}


