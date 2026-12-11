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

const STATE_TTL_MS = 10 * 60_000; // 10 minutes
const EXCHANGE_TTL_MS = 2 * 60_000; // 2 minutes
const MAX_PENDING_ENTRIES = 1000;

export const OAUTH_NONCE_COOKIE = 'ld_oauth_state_nonce';
export const OAUTH_EXCHANGE_COOKIE = 'ld_google_exchange';

const globalOAuthStore = globalThis as typeof globalThis & {
  __ldGoogleOAuthStates?: Map<string, PendingOAuthState>;
  __ldGoogleOAuthExchanges?: Map<string, PendingExchangeTicket>;
};

const pendingStates = (globalOAuthStore.__ldGoogleOAuthStates ??= new Map<
  string,
  PendingOAuthState
>());
const pendingExchanges = (globalOAuthStore.__ldGoogleOAuthExchanges ??= new Map<
  string,
  PendingExchangeTicket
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

export function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const rawVal = part.slice(idx + 1).trim();
    if (!key) continue;
    try {
      out[key] = decodeURIComponent(rawVal);
    } catch {
      out[key] = rawVal;
    }
  }
  return out;
}

export function buildOAuthCookieHeader(params: {
  name: string;
  value: string;
  path: string;
  maxAgeSeconds: number;
  secure: boolean;
}): string {
  const parts = [
    `${params.name}=${encodeURIComponent(params.value)}`,
    'HttpOnly',
    `Path=${params.path}`,
    `Max-Age=${Math.max(0, Math.floor(params.maxAgeSeconds))}`,
    params.secure ? 'SameSite=None' : 'SameSite=Lax',
  ];
  if (params.secure) {
    parts.push('Secure');
  }
  return parts.join('; ');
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
  cookieNonce: string | undefined
):
  | { ok: true; codeVerifier: string; guestPlayerId: string | null }
  | { ok: false; message: string } {
  if (!state || !cookieNonce) {
    return { ok: false, message: 'Missing OAuth state or verification cookie. Please try signing in again.' };
  }
  const entry = pendingStates.get(state);
  pendingStates.delete(state);
  if (!entry || entry.expiresAt <= Date.now()) {
    return { ok: false, message: 'Sign-in session expired. Please try again.' };
  }

  const actualHash = Buffer.from(sha256Hex(cookieNonce), 'hex');
  const expectedHash = Buffer.from(entry.nonceHash, 'hex');
  if (actualHash.length !== expectedHash.length || !crypto.timingSafeEqual(actualHash, expectedHash)) {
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
  ticket: string | undefined
): { sessionToken: string; playerId: string } | null {
  if (!ticket) return null;
  const entry = pendingExchanges.get(ticket);
  pendingExchanges.delete(ticket);
  if (!entry || entry.expiresAt <= Date.now()) return null;
  return { sessionToken: entry.sessionToken, playerId: entry.playerId };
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
  outcome: { ok: true } | { ok: false; error: string }
): string {
  const payloadJson = JSON.stringify(
    outcome.ok
      ? { type: 'OAUTH_AUTH_SUCCESS' }
      : { type: 'OAUTH_AUTH_ERROR', error: outcome.error }
  ).replace(/</g, '\\u003c');

  const heading = outcome.ok ? 'Sign-In Complete' : 'Sign-In Unsuccessful';
  const bodyText = outcome.ok
    ? 'Returning you to Last Donkey… This window will close automatically.'
    : outcome.error;

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${escapeHtml(heading)} — Last Donkey</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; background: #141922; color: #f4f7fc; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; padding: 24px; text-align: center; }
    .card { max-width: 360px; background: #1d2432; border: 1px solid #323e54; border-radius: 16px; padding: 24px; }
    h1 { font-size: 18px; margin: 0 0 8px; }
    p { font-size: 14px; color: #b5c0d4; margin: 0; line-height: 1.5; }
  </style>
</head>
<body>
  <div class="card">
    <h1>${escapeHtml(heading)}</h1>
    <p>${escapeHtml(bodyText)}</p>
  </div>
  <script>
    (function () {
      var payload = ${payloadJson};
      try {
        if (window.opener && !window.opener.closed) {
          window.opener.postMessage(payload, window.location.origin);
        }
      } catch (e) {}
      if (payload.type === 'OAUTH_AUTH_SUCCESS') {
        window.close();
      }
    })();
  </script>
</body>
</html>`;
}
