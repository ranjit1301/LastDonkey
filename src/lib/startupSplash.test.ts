import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it } from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { StartupSplashScreen } from '../components/StartupSplashScreen';
import { parseInviteFromLocation } from './roomInvite';
import {
  computeRemainingSplashMs,
  hasActiveReconnectStoredSession,
  markStartupSplashSeen,
  readStartupSplashSeen,
  shouldShowStartupSplash,
  STARTUP_SPLASH_EXIT_DURATION_MS,
  STARTUP_SPLASH_MIN_DURATION_MS,
  STARTUP_SPLASH_SESSION_KEY,
  type MinimalStorage,
} from './startupSplash';

function createMemoryStorage(initial: Record<string, string> = {}): MinimalStorage {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    getItem: (key: string) => (map.has(key) ? map.get(key)! : null),
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
  };
}

describe('Startup Splash Screen — fresh-launch policy, timing, deep links & assets', () => {
  it('shows the startup splash only on a fresh launch and never replays within the same session', () => {
    const sessionStore = createMemoryStorage();
    assert.equal(readStartupSplashSeen(sessionStore), false);

    assert.equal(
      shouldShowStartupSplash({
        alreadyShownInSession: readStartupSplashSeen(sessionStore),
        hasIncomingInvite: false,
        hasActiveReconnectSession: false,
      }),
      true
    );

    markStartupSplashSeen(sessionStore);
    assert.equal(sessionStore.getItem(STARTUP_SPLASH_SESSION_KEY), '1');
    assert.equal(readStartupSplashSeen(sessionStore), true);

    assert.equal(
      shouldShowStartupSplash({
        alreadyShownInSession: readStartupSplashSeen(sessionStore),
        hasIncomingInvite: false,
        hasActiveReconnectSession: false,
      }),
      false
    );
  });

  it('skips the startup splash on WhatsApp invite links, deep links, active reconnects, and background resume', () => {
    // WhatsApp invite URL formats: /?room=..., /join?room=..., /invite/CODE
    const inviteQuery = parseInviteFromLocation('?room=ABC123&invite=tok999', '/');
    const inviteJoin = parseInviteFromLocation('?room=ABC123&invite=tok999', '/join');
    const invitePath = parseInviteFromLocation('?invite=tok999', '/invite/ABC123');
    assert.ok(inviteQuery && inviteJoin && invitePath);

    assert.equal(
      shouldShowStartupSplash({
        alreadyShownInSession: false,
        hasIncomingInvite: Boolean(inviteQuery),
        hasActiveReconnectSession: false,
      }),
      false
    );

    // Multiplayer reconnection
    assert.equal(
      shouldShowStartupSplash({
        alreadyShownInSession: false,
        hasIncomingInvite: false,
        hasActiveReconnectSession: true,
      }),
      false
    );

    // Returning from background
    assert.equal(
      shouldShowStartupSplash({
        alreadyShownInSession: false,
        hasIncomingInvite: false,
        hasActiveReconnectSession: false,
        isReturningFromBackground: true,
      }),
      false
    );
  });

  it('detects active multiplayer reconnect sessions while allowing fresh launch when player navigated Home', () => {
    const now = 1_760_000_000_000;

    // Active web tab session -> reconnect pending -> skip splash
    const activeWebSession = createMemoryStorage({
      last_donkey_online_session_v1: JSON.stringify({
        roomCode: 'ROOM42',
        sessionToken: 'tok-live',
      }),
    });
    assert.equal(
      hasActiveReconnectStoredSession({
        sessionStorage: activeWebSession,
        localStorage: createMemoryStorage(),
        isAndroidCapacitor: false,
        nowMs: now,
      }),
      true
    );

    // Player deliberately navigated Home reserving their seat -> not an active auto-reconnect -> allow fresh launch splash
    const awayOnHomeSession = createMemoryStorage({
      last_donkey_online_session_v1: JSON.stringify({
        roomCode: 'ROOM42',
        sessionToken: 'tok-live',
      }),
      last_donkey_away_on_home_room_v1: 'ROOM42',
    });
    assert.equal(
      hasActiveReconnectStoredSession({
        sessionStorage: awayOnHomeSession,
        localStorage: createMemoryStorage(),
        isAndroidCapacitor: false,
        nowMs: now,
      }),
      false
    );

    // Android Capacitor unexpired backup session -> active reconnect -> skip splash
    const androidLocalBackup = createMemoryStorage({
      last_donkey_android_session_v1: JSON.stringify({
        roomCode: 'ANDR88',
        sessionToken: 'tok-android',
        savedAt: now - 60_000,
      }),
    });
    assert.equal(
      hasActiveReconnectStoredSession({
        sessionStorage: createMemoryStorage(),
        localStorage: androidLocalBackup,
        isAndroidCapacitor: true,
        nowMs: now,
      }),
      true
    );

    // Expired Android backup (>45 min) -> treated as fresh launch -> allow splash
    const expiredAndroidBackup = createMemoryStorage({
      last_donkey_android_session_v1: JSON.stringify({
        roomCode: 'ANDR88',
        sessionToken: 'tok-android',
        savedAt: now - 50 * 60 * 1000,
      }),
    });
    assert.equal(
      hasActiveReconnectStoredSession({
        sessionStorage: createMemoryStorage(),
        localStorage: expiredAndroidBackup,
        isAndroidCapacitor: true,
        nowMs: now,
      }),
      false
    );
  });

  it('enforces a minimum visible duration of at least 2 seconds and valid exit transition timing', () => {
    assert.ok(
      STARTUP_SPLASH_MIN_DURATION_MS >= 2000,
      `Expected minimum splash duration >= 2000ms, got ${STARTUP_SPLASH_MIN_DURATION_MS}`
    );
    assert.ok(
      STARTUP_SPLASH_EXIT_DURATION_MS >= 300 && STARTUP_SPLASH_EXIT_DURATION_MS <= 700,
      `Expected smooth exit transition between 300ms and 700ms, got ${STARTUP_SPLASH_EXIT_DURATION_MS}`
    );

    assert.equal(computeRemainingSplashMs(1000, 1000, 2100), 2100);
    assert.equal(computeRemainingSplashMs(1000, 1600, 2100), 1500);
    assert.equal(computeRemainingSplashMs(1000, 3100, 2100), 0);
    assert.equal(computeRemainingSplashMs(1000, 5000, 2100), 0);
    assert.equal(computeRemainingSplashMs(2000, 1000, 2100), 2100);
  });

  it('renders StartupSplashScreen with original Last Donkey crest, Rang Vapas branding, and accessible status markup', () => {
    const html = renderToStaticMarkup(
      React.createElement(StartupSplashScreen, { onComplete: () => {} })
    );
    assert.ok(html.includes('data-testid="startup-splash-screen"'));
    assert.ok(html.includes('role="status"'));
    assert.ok(html.includes('startup-splash-backdrop'));
    assert.ok(html.includes('src="/logo.png"'));
    assert.ok(html.includes('Last Donkey'));
    assert.ok(html.includes('Rang Vapas'));
    assert.ok(html.includes('startup-splash-card-left'));
    assert.ok(html.includes('startup-splash-card-right'));
    assert.ok(html.includes('startup-splash-progress-fill'));
  });

  it('keeps web, PWA, and Android shell startup assets aligned on the original #0C3724 emerald theme with zero duplicate splash mismatch', () => {
    const root = process.cwd();
    const indexHtml = readFileSync(resolve(root, 'index.html'), 'utf8');
    const css = readFileSync(resolve(root, 'src/index.css'), 'utf8');
    const androidShell = readFileSync(resolve(root, 'android-shell/index.html'), 'utf8');
    const syncedAndroidShell = readFileSync(
      resolve(root, 'android/app/src/main/assets/public/index.html'),
      'utf8'
    );
    const viteConfig = readFileSync(resolve(root, 'vite.config.ts'), 'utf8');

    assert.ok(indexHtml.includes('ld-boot-emerald'));
    assert.ok(indexHtml.includes('last_donkey_startup_splash_seen_v1'));
    assert.ok(css.includes('.startup-splash-backdrop'));
    assert.ok(css.includes('#0c3724'));
    assert.equal(androidShell, syncedAndroidShell);
    assert.ok(androidShell.includes('logo.png'));
    assert.ok(androidShell.includes('#0c3724'));
    assert.ok(viteConfig.includes("background_color: '#0C3724'"));
  });
});
