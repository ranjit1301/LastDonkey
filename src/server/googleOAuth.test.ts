import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildOAuthCookieHeader,
  consumeGoogleExchangeTicket,
  consumeGoogleOAuthState,
  consumeGoogleStartTicket,
  createGoogleAuthorizationRequest,
  issueGoogleExchangeTicket,
  issueGoogleStartTicket,
  OAUTH_EXCHANGE_COOKIE,
  OAUTH_NONCE_COOKIE,
  parseAllCookies,
  renderOAuthCallbackHtml,
  resolveOAuthCookieSameSite,
} from './googleOAuth';

describe('Google OAuth browser compatibility (Brave / Safari / Chrome / iframe) & CSRF hardening', () => {
  it('uses SameSite=Lax for top-level HTTPS browsers (Brave/Safari/Chrome) and SameSite=None only for cross-site iframes', () => {
    // Standard top-level browser (e.g. Brave on Render HTTPS)
    assert.equal(
      resolveOAuthCookieSameSite({
        secure: true,
        secFetchDest: 'document',
        secFetchSite: 'same-origin',
      }),
      'Lax'
    );

    // Fetch from top-level app page (same-origin)
    assert.equal(
      resolveOAuthCookieSameSite({
        secure: true,
        secFetchDest: 'empty',
        secFetchSite: 'same-origin',
      }),
      'Lax'
    );

    // Embedded cross-site iframe over HTTPS (e.g., AI Studio preview)
    assert.equal(
      resolveOAuthCookieSameSite({
        secure: true,
        secFetchDest: 'iframe',
        secFetchSite: 'cross-site',
      }),
      'None'
    );

    // Local HTTP dev always uses Lax
    assert.equal(
      resolveOAuthCookieSameSite({
        secure: false,
        secFetchSite: 'cross-site',
      }),
      'Lax'
    );

    const topLevelHeader = buildOAuthCookieHeader({
      name: OAUTH_NONCE_COOKIE,
      value: 'abc123',
      path: '/',
      maxAgeSeconds: 600,
      secure: true,
      sameSite: 'Lax',
    });
    assert.ok(topLevelHeader.includes('HttpOnly'));
    assert.ok(topLevelHeader.includes('Path=/'));
    assert.ok(topLevelHeader.includes('SameSite=Lax'));
    assert.ok(topLevelHeader.includes('Secure'));

    const iframeHeader = buildOAuthCookieHeader({
      name: OAUTH_NONCE_COOKIE,
      value: 'abc123',
      path: '/',
      maxAgeSeconds: 600,
      secure: true,
      sameSite: 'None',
    });
    assert.ok(iframeHeader.includes('SameSite=None'));
    assert.ok(iframeHeader.includes('Secure'));
  });

  it('issues and consumes single-use Google start tickets for first-party /auth/google/start navigation', () => {
    const ticket = issueGoogleStartTicket('player-123');
    assert.ok(ticket.length >= 24);

    const consumed = consumeGoogleStartTicket(ticket);
    assert.ok(consumed);
    assert.equal(consumed.guestPlayerId, 'player-123');

    // Replay must fail (single-use)
    assert.equal(consumeGoogleStartTicket(ticket), null);
  });

  it('handles duplicate stale + fresh cookies safely via parseAllCookies without weakening CSRF validation', () => {
    const authReq = createGoogleAuthorizationRequest({
      guestPlayerId: 'player-abc',
      env: {
        GOOGLE_CLIENT_ID: 'test-client.apps.googleusercontent.com',
        GOOGLE_CLIENT_SECRET: 'test-secret',
        APP_URL: 'https://last-donkey.example',
      },
    });
    assert.equal(authReq.ok, true);
    if (!authReq.ok) return;

    // Simulate Brave/Chrome sending both an older stale cookie (from legacy Path=/auth/callback)
    // and the fresh Path=/ cookie in the same Cookie header
    const rawHeader = `${OAUTH_NONCE_COOKIE}=stale_old_nonce; other=1; ${OAUTH_NONCE_COOKIE}=${authReq.nonce}`;
    const allNonces = parseAllCookies(rawHeader)[OAUTH_NONCE_COOKIE];
    assert.deepEqual(allNonces, ['stale_old_nonce', authReq.nonce]);

    // Wrong-only nonce must still fail CSRF verification (note: consumes state on attempt, so mint a separate one to test wrong-only)
    const wrongReq = createGoogleAuthorizationRequest({
      guestPlayerId: 'player-wrong',
      env: {
        GOOGLE_CLIENT_ID: 'test-client.apps.googleusercontent.com',
        GOOGLE_CLIENT_SECRET: 'test-secret',
        APP_URL: 'https://last-donkey.example',
      },
    });
    assert.equal(wrongReq.ok, true);
    if (!wrongReq.ok) return;
    const wrongAttempt = consumeGoogleOAuthState(wrongReq.state, ['stale_old_nonce']);
    assert.equal(wrongAttempt.ok, false);

    // Providing all cookie candidates matches the fresh nonce cleanly
    const consumed = consumeGoogleOAuthState(authReq.state, allNonces);
    assert.equal(consumed.ok, true);
    if (!consumed.ok) return;
    assert.equal(consumed.guestPlayerId, 'player-abc');
    assert.ok(consumed.codeVerifier.length >= 32);

    // Replay of the same state must fail
    const replay = consumeGoogleOAuthState(authReq.state, allNonces);
    assert.equal(replay.ok, false);
  });

  it('enforces single-use exchange ticket validation across multi-cookie headers', () => {
    const ticket = issueGoogleExchangeTicket('sess-token-xyz', 'player-abc');

    const header = `${OAUTH_EXCHANGE_COOKIE}=expired_ticket; ${OAUTH_EXCHANGE_COOKIE}=${ticket}`;
    const candidates = parseAllCookies(header)[OAUTH_EXCHANGE_COOKIE];

    const payload = consumeGoogleExchangeTicket(candidates);
    assert.ok(payload);
    assert.equal(payload.sessionToken, 'sess-token-xyz');
    assert.equal(payload.playerId, 'player-abc');

    // Replay fails
    assert.equal(consumeGoogleExchangeTicket(candidates), null);
  });

  it('renders callback HTML supporting both popup postMessage and same-tab redirect fallback', () => {
    const html = renderOAuthCallbackHtml({ ok: true });
    assert.ok(html.includes('window.opener.postMessage'));
    assert.ok(html.includes('window.location.replace'));
    assert.ok(html.includes('/?google_auth=complete'));
    assert.ok(html.includes('Sign-In Complete'));
  });
});

describe('Native Android Credential Manager — Google ID token verification & bridge security', async () => {
  const crypto = await import('node:crypto');
  const { readFileSync } = await import('node:fs');
  const { resolve } = await import('node:path');
  const {
    consumeGoogleNativeNonce,
    issueGoogleNativeNonce,
    verifyGoogleIdToken,
  } = await import('./googleOAuth');

  const TEST_CLIENT_ID = '1234567890-webclient.apps.googleusercontent.com';
  const TEST_ANDROID_ID = '1234567890-androidclient.apps.googleusercontent.com';
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const { privateKey: otherPrivateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const exportedJwk = publicKey.export({ format: 'jwk' });
  const validJwk = {
    kty: 'RSA',
    kid: 'test-kid-1',
    use: 'sig',
    alg: 'RS256',
    n: exportedJwk.n,
    e: exportedJwk.e,
  };

  function signJwt(
    payload: Record<string, unknown>,
    opts: { kid?: string; alg?: string; key?: ReturnType<typeof crypto.createPrivateKey> } = {}
  ): string {
    const header = { alg: opts.alg ?? 'RS256', typ: 'JWT', kid: opts.kid ?? 'test-kid-1' };
    const hB64 = Buffer.from(JSON.stringify(header), 'utf8').toString('base64url');
    const pB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
    const signingInput = Buffer.from(`${hB64}.${pB64}`, 'utf8');
    const sig = crypto.sign('RSA-SHA256', signingInput, opts.key ?? privateKey);
    return `${hB64}.${pB64}.${sig.toString('base64url')}`;
  }

  function basePayload(nonce: string, nowSec: number, overrides: Record<string, unknown> = {}) {
    return {
      iss: 'https://accounts.google.com',
      aud: TEST_CLIENT_ID,
      azp: TEST_ANDROID_ID,
      sub: 'google-native-sub-1',
      email: 'Player@Example.com',
      email_verified: true,
      name: 'Native Player',
      nonce,
      iat: nowSec - 10,
      exp: nowSec + 3600,
      ...overrides,
    };
  }

  it('verifies a valid RS256 Google ID token, enforces single-use nonces, and rejects token replay', async () => {
    const nowMs = Date.now();
    const nowSec = Math.floor(nowMs / 1000);
    const nonce = issueGoogleNativeNonce({ purpose: 'signin', guestPlayerId: 'ply_guest_99' });

    const consumed = consumeGoogleNativeNonce(nonce, 'signin');
    assert.equal(consumed.ok, true);
    if (!consumed.ok) return;
    assert.equal(consumed.guestPlayerId, 'ply_guest_99');

    // Nonce is strictly single-use
    const replayedNonce = consumeGoogleNativeNonce(nonce, 'signin');
    assert.equal(replayedNonce.ok, false);

    // delete_verify nonce must never carry guestPlayerId and must fail if consumed as signin
    const delNonce = issueGoogleNativeNonce({ purpose: 'delete_verify', guestPlayerId: 'ply_should_drop' });
    const wrongPurpose = consumeGoogleNativeNonce(delNonce, 'signin');
    assert.equal(wrongPurpose.ok, false);
    const delNonce2 = issueGoogleNativeNonce({ purpose: 'delete_verify', guestPlayerId: 'ply_should_drop' });
    const delConsumed = consumeGoogleNativeNonce(delNonce2, 'delete_verify');
    assert.equal(delConsumed.ok, true);
    if (!delConsumed.ok) return;
    assert.equal(delConsumed.guestPlayerId, null);

    // Verify valid token
    const token = signJwt(basePayload(nonce, nowSec));
    const okRes = await verifyGoogleIdToken({
      idToken: token,
      expectedNonce: nonce,
      env: { GOOGLE_CLIENT_ID: TEST_CLIENT_ID },
      nowMs,
      getJwks: async () => [validJwk],
    });
    assert.equal(okRes.ok, true);
    if (!okRes.ok) return;
    assert.equal(okRes.profile.sub, 'google-native-sub-1');
    assert.equal(okRes.profile.email, 'player@example.com');
    assert.equal(okRes.profile.emailVerified, true);
    assert.equal(okRes.profile.name, 'Native Player');

    // Exact same token cannot be replayed
    const replayRes = await verifyGoogleIdToken({
      idToken: token,
      expectedNonce: nonce,
      env: { GOOGLE_CLIENT_ID: TEST_CLIENT_ID },
      nowMs,
      getJwks: async () => [validJwk],
    });
    assert.equal(replayRes.ok, false);
    if (!replayRes.ok) {
      assert.equal(replayRes.code, 'TOKEN_REPLAYED');
    }
  });

  it('rejects invalid signature, wrong issuer, wrong audience, unauthorized azp, expired token, bad nonce, and unverified email', async () => {
    const nowMs = Date.now();
    const nowSec = Math.floor(nowMs / 1000);
    const env = { GOOGLE_CLIENT_ID: TEST_CLIENT_ID };
    const getJwks = async () => [validJwk];

    // Invalid signature
    const badSig = signJwt(basePayload('n1', nowSec), { key: otherPrivateKey });
    const rSig = await verifyGoogleIdToken({ idToken: badSig, expectedNonce: 'n1', env, nowMs, getJwks, skipReplayStore: true });
    assert.equal(rSig.ok, false);
    assert.equal(!rSig.ok && rSig.code, 'INVALID_TOKEN_SIGNATURE');

    // Wrong issuer
    const badIss = signJwt(basePayload('n2', nowSec, { iss: 'https://evil.example.com' }));
    const rIss = await verifyGoogleIdToken({ idToken: badIss, expectedNonce: 'n2', env, nowMs, getJwks, skipReplayStore: true });
    assert.equal(rIss.ok, false);
    assert.equal(!rIss.ok && rIss.code, 'INVALID_TOKEN_ISSUER');

    // Wrong audience
    const badAud = signJwt(basePayload('n3', nowSec, { aud: 'other-app.apps.googleusercontent.com' }));
    const rAud = await verifyGoogleIdToken({ idToken: badAud, expectedNonce: 'n3', env, nowMs, getJwks, skipReplayStore: true });
    assert.equal(rAud.ok, false);
    assert.equal(!rAud.ok && rAud.code, 'INVALID_TOKEN_AUDIENCE');

    // Unauthorized azp when allowlist configured (and both configured Android client IDs accepted)
    const envWithAllowlist = {
      GOOGLE_CLIENT_ID: TEST_CLIENT_ID,
      GOOGLE_ANDROID_CLIENT_IDS: ' allowed-android-1.apps.googleusercontent.com , allowed-android-2.apps.googleusercontent.com , ',
    };
    const okAzp1 = signJwt(basePayload('n4a', nowSec, { azp: 'allowed-android-1.apps.googleusercontent.com' }));
    const rAzp1 = await verifyGoogleIdToken({ idToken: okAzp1, expectedNonce: 'n4a', env: envWithAllowlist, nowMs, getJwks, skipReplayStore: true });
    assert.equal(rAzp1.ok, true);

    const okAzp2 = signJwt(basePayload('n4b', nowSec, { azp: 'allowed-android-2.apps.googleusercontent.com' }));
    const rAzp2 = await verifyGoogleIdToken({ idToken: okAzp2, expectedNonce: 'n4b', env: envWithAllowlist, nowMs, getJwks, skipReplayStore: true });
    assert.equal(rAzp2.ok, true);

    const badAzp = signJwt(basePayload('n4c', nowSec, { azp: 'rogue-android.apps.googleusercontent.com' }));
    const rAzp = await verifyGoogleIdToken({ idToken: badAzp, expectedNonce: 'n4c', env: envWithAllowlist, nowMs, getJwks, skipReplayStore: true });
    assert.equal(rAzp.ok, false);
    assert.equal(!rAzp.ok && rAzp.code, 'INVALID_AUTHORIZED_PARTY');

    // Expired token
    const expired = signJwt(basePayload('n5', nowSec, { exp: nowSec - 120, iat: nowSec - 600 }));
    const rExp = await verifyGoogleIdToken({ idToken: expired, expectedNonce: 'n5', env, nowMs, getJwks, skipReplayStore: true });
    assert.equal(rExp.ok, false);
    assert.equal(!rExp.ok && rExp.code, 'TOKEN_EXPIRED');

    // Nonce mismatch
    const wrongNonce = signJwt(basePayload('nonce-a', nowSec));
    const rNonce = await verifyGoogleIdToken({ idToken: wrongNonce, expectedNonce: 'nonce-b', env, nowMs, getJwks, skipReplayStore: true });
    assert.equal(rNonce.ok, false);
    assert.equal(!rNonce.ok && rNonce.code, 'INVALID_TOKEN_NONCE');

    // Unverified email
    const unverified = signJwt(basePayload('n7', nowSec, { email_verified: false }));
    const rEmail = await verifyGoogleIdToken({ idToken: unverified, expectedNonce: 'n7', env, nowMs, getJwks, skipReplayStore: true });
    assert.equal(rEmail.ok, false);
    assert.equal(!rEmail.ok && rEmail.code, 'EMAIL_NOT_VERIFIED');
  });

  it('refreshes Google JWKS once when encountering an unknown rotated kid', async () => {
    const nowMs = Date.now();
    const nowSec = Math.floor(nowMs / 1000);
    let calls = 0;
    const token = signJwt(basePayload('n-rot', nowSec), { kid: 'rotated-kid' });
    const rotatedJwk = { ...validJwk, kid: 'rotated-kid' };

    const res = await verifyGoogleIdToken({
      idToken: token,
      expectedNonce: 'n-rot',
      env: { GOOGLE_CLIENT_ID: TEST_CLIENT_ID },
      nowMs,
      skipReplayStore: true,
      getJwks: async (forceRefresh) => {
        calls += 1;
        return forceRefresh ? [rotatedJwk] : [validJwk];
      },
    });
    assert.equal(res.ok, true);
    assert.equal(calls, 2);
  });

  it('wires Android Credential Manager + optional Firebase Auth bridge securely without hardcoded secrets', () => {
    const root = process.cwd();
    const gradle = readFileSync(resolve(root, 'android/app/build.gradle'), 'utf8');
    const mainActivity = readFileSync(
      resolve(root, 'android/app/src/main/java/com/lastdonkey/game/MainActivity.java'),
      'utf8'
    );
    const profileClient = readFileSync(resolve(root, 'src/lib/profileClient.ts'), 'utf8');

    assert.ok(gradle.includes('androidx.credentials:credentials:1.5.0'));
    assert.ok(gradle.includes('androidx.credentials:credentials-play-services-auth:1.5.0'));
    assert.ok(gradle.includes('com.google.android.libraries.identity.googleid:googleid:1.1.1'));
    assert.ok(gradle.includes('versionCode 11'));
    assert.ok(gradle.includes('versionName "1.10"'));
    assert.ok(gradle.includes('firebase-bom:33.10.0'));
    assert.ok(gradle.includes("def servicesJSON = file('google-services.json')"));
    assert.ok(gradle.includes("apply plugin: 'com.google.gms.google-services'"));

    assert.ok(mainActivity.includes('NATIVE_AUTH_JS_BRIDGE_NAME = "LastDonkeyNativeAuth"'));
    assert.ok(mainActivity.includes('isWebViewOnTrustedOrigin()'));
    assert.ok(mainActivity.includes('GetSignInWithGoogleOption'));
    assert.equal(mainActivity.includes('GetGoogleIdOption'), false);
    assert.ok(mainActivity.includes('CONFIGURATION_ERROR'));
    assert.ok(mainActivity.includes('NETWORK_ERROR'));
    assert.ok(mainActivity.includes('.setNonce(cleanNonce)'));
    assert.ok(mainActivity.includes('GetCredentialCancellationException'));
    assert.ok(mainActivity.includes('NoCredentialException'));
    assert.ok(mainActivity.includes('ContextCompat.getMainExecutor(MainActivity.this)'));
    assert.ok(!mainActivity.includes('catch (GoogleIdTokenParsingException'));
    assert.ok(mainActivity.includes('catch (Exception ex)'));
    assert.ok(mainActivity.includes('instanceof GoogleIdTokenParsingException'));
    assert.ok(!/[0-9]+-[a-z0-9]+\.apps\.googleusercontent\.com/i.test(mainActivity));

    assert.ok(profileClient.includes('/api/auth/google/native/config?purpose='));
    assert.ok(profileClient.includes('/api/auth/google/native'));
    assert.ok(profileClient.includes("performNativeGoogleSignIn('delete_verify', null)"));
  });
});
