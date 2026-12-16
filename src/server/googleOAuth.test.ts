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
