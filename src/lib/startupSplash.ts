/**
 * Startup splash screen eligibility, session-guard, and timing policy for Last Donkey.
 *
 * Ensures the restored original emerald startup animation:
 * - Plays once on a fresh app launch (web, installed PWA, and Capacitor Android APK)
 * - Remains visible for at least ~2 seconds before smoothly transitioning to Home
 * - Never replays during internal navigation, multiplayer reconnection, or returning from background
 * - Never blocks or interferes with WhatsApp invitation links or Android App Link deep links
 */

export const STARTUP_SPLASH_SESSION_KEY = 'last_donkey_startup_splash_seen_v1';
export const STARTUP_SPLASH_MIN_DURATION_MS = 2100;
export const STARTUP_SPLASH_EXIT_DURATION_MS = 460;
export const STARTUP_SPLASH_MAX_WAIT_MS = 3200;

// Exact storage keys shared with MultiplayerClient for synchronous reconnect detection
const ONLINE_SESSION_STORAGE_KEY = 'last_donkey_online_session_v1';
const ANDROID_SESSION_BACKUP_KEY = 'last_donkey_android_session_v1';
const AWAY_ON_HOME_KEY = 'last_donkey_away_on_home_room_v1';
const ANDROID_SESSION_TTL_MS = 45 * 60 * 1000;

export interface MinimalStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface StartupSplashPolicyInput {
  alreadyShownInSession: boolean;
  hasIncomingInvite: boolean;
  hasActiveReconnectSession: boolean;
  isReturningFromBackground?: boolean;
  isPublicLegalRoute?: boolean;
}

/**
 * Determines whether the animated startup splash screen should play on initial mount.
 */
export function shouldShowStartupSplash(input: StartupSplashPolicyInput): boolean {
  if (input.isPublicLegalRoute) return false;
  if (input.alreadyShownInSession) return false;
  if (input.hasIncomingInvite) return false;
  if (input.hasActiveReconnectSession) return false;
  if (input.isReturningFromBackground) return false;
  return true;
}

/**
 * Computes how many milliseconds remain before the splash may begin its exit transition,
 * enforcing the minimum visible duration while never returning a negative delay.
 */
export function computeRemainingSplashMs(
  startedAtMs: number,
  nowMs: number,
  minDurationMs: number = STARTUP_SPLASH_MIN_DURATION_MS
): number {
  const elapsed = Math.max(0, nowMs - startedAtMs);
  return Math.max(0, minDurationMs - elapsed);
}

/**
 * Reads whether the startup splash has already played in the current app/tab session.
 */
export function readStartupSplashSeen(storage?: MinimalStorage | null): boolean {
  const target =
    storage !== undefined
      ? storage
      : typeof window !== 'undefined'
        ? window.sessionStorage
        : null;
  if (!target) return false;
  try {
    return target.getItem(STARTUP_SPLASH_SESSION_KEY) === '1';
  } catch {
    return false;
  }
}

/**
 * Marks the startup splash as shown for the current app/tab session so reloads,
 * internal navigation, deep-link re-entries, and background resumes do not replay it.
 */
export function markStartupSplashSeen(storage?: MinimalStorage | null): void {
  const target =
    storage !== undefined
      ? storage
      : typeof window !== 'undefined'
        ? window.sessionStorage
        : null;
  if (!target) return;
  try {
    target.setItem(STARTUP_SPLASH_SESSION_KEY, '1');
  } catch {
    // Ignore storage quota or private-mode restrictions
  }
}

function parseStoredRoomCode(raw: string | null, maxAgeMs?: number, nowMs = Date.now()): string | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as {
      roomCode?: unknown;
      sessionToken?: unknown;
      savedAt?: unknown;
    };
    if (typeof parsed.roomCode !== 'string' || typeof parsed.sessionToken !== 'string') {
      return null;
    }
    const roomCode = parsed.roomCode.trim().toUpperCase();
    const sessionToken = parsed.sessionToken.trim();
    if (!roomCode || !sessionToken) return null;
    if (maxAgeMs !== undefined) {
      if (typeof parsed.savedAt !== 'number' || nowMs - parsed.savedAt > maxAgeMs) {
        return null;
      }
    }
    return roomCode;
  } catch {
    return null;
  }
}

function readAwayOnHomeRoomCode(
  sessionStore?: MinimalStorage | null,
  localStore?: MinimalStorage | null
): string | null {
  for (const store of [sessionStore, localStore]) {
    if (!store) continue;
    try {
      const value = store.getItem(AWAY_ON_HOME_KEY);
      if (value && value.trim().length > 0) {
        return value.trim().toUpperCase();
      }
    } catch {
      // ignore
    }
  }
  return null;
}

/**
 * Synchronously checks whether an active multiplayer session will be auto-restored
 * on launch (excluding rooms where the player deliberately navigated Home to reserve a seat).
 */
export function hasActiveReconnectStoredSession(options?: {
  sessionStorage?: MinimalStorage | null;
  localStorage?: MinimalStorage | null;
  isAndroidCapacitor?: boolean;
  nowMs?: number;
}): boolean {
  const sStore =
    options?.sessionStorage !== undefined
      ? options.sessionStorage
      : typeof window !== 'undefined'
        ? window.sessionStorage
        : null;
  const lStore =
    options?.localStorage !== undefined
      ? options.localStorage
      : typeof window !== 'undefined'
        ? window.localStorage
        : null;
  const nowMs = options?.nowMs ?? Date.now();

  let roomCode: string | null = null;
  if (sStore) {
    try {
      roomCode = parseStoredRoomCode(sStore.getItem(ONLINE_SESSION_STORAGE_KEY));
    } catch {
      roomCode = null;
    }
  }

  if (!roomCode && options?.isAndroidCapacitor && lStore) {
    try {
      roomCode = parseStoredRoomCode(
        lStore.getItem(ANDROID_SESSION_BACKUP_KEY),
        ANDROID_SESSION_TTL_MS,
        nowMs
      );
    } catch {
      roomCode = null;
    }
  }

  if (!roomCode) return false;

  const awayRoom = readAwayOnHomeRoomCode(sStore, lStore);
  if (awayRoom && awayRoom === roomCode) {
    // Player deliberately navigated Home; no auto-reconnect screen takeover will occur.
    return false;
  }

  return true;
}

/**
 * Syncs the document boot class & mobile browser theme-color so cold launches
 * match the original #0C3724 emerald splash and transition cleanly into the
 * user's active theme (Classic #EFE7D8, Midnight #11141B, or Legacy #FAF5ED).
 */
export function syncBootThemeColor(mode: 'splash' | 'home'): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  if (mode === 'splash') {
    root.classList.add('ld-boot-emerald');
  } else {
    root.classList.remove('ld-boot-emerald');
  }
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) {
    const isMidnight = root.dataset.theme === 'midnight' || root.classList.contains('dark');
    const isLegacy = root.dataset.theme === 'legacy';
    meta.setAttribute(
      'content',
      mode === 'splash' ? '#0C3724' : isMidnight ? '#11141B' : isLegacy ? '#FAF5ED' : '#EFE7D8'
    );
  }
}
