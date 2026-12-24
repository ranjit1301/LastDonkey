export const LAST_DONKEY_ANDROID_PACKAGE = 'com.lastdonkey.game';
export const LAST_DONKEY_PLAY_STORE_URL =
  'https://play.google.com/store/apps/details?id=com.lastdonkey.game';

export type ServerUpdateMode = 'none' | 'flexible' | 'immediate';

export interface AndroidUpdatePolicy {
  /** Whether Android update notifications are enabled on the server (default: false). */
  enabled: boolean;
  /** Latest Android release versionName published on Google Play (e.g. "1.10"). */
  latestVersionName: string;
  /** Latest Android release versionCode published on Google Play (e.g. 11). */
  latestVersionCode: number;
  /**
   * Minimum supported Android versionCode. Defaults to 0 (no forced/immediate updates).
   * Only set > 0 for explicitly designated critical releases that are live on Google Play.
   */
  minSupportedVersionCode: number;
  /** Optional short release notes shown in the update modal (empty string if unset). */
  releaseNotes: string;
  /** Official Google Play Store listing URL for Last Donkey. */
  playStoreUrl: string;
  /** Convenience policy summary: 'none' if disabled, 'immediate' if minSupported > 0, else 'flexible'. */
  updateMode: ServerUpdateMode;
}

const MAX_VERSION_NAME_LEN = 32;
const MAX_RELEASE_NOTES_LEN = 280;

function parsePositiveInt(raw: string | undefined, fallback: number): number {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return fallback;
  const parsed = Number.parseInt(trimmed, 10);
  if (!Number.isSafeInteger(parsed) || parsed < 0) return fallback;
  return parsed;
}

function sanitizeText(raw: string | undefined, maxLen: number): string {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

/**
 * Resolves the server-controlled Android update release policy from environment variables.
 * Notifications default to DISABLED so users are never prompted for an AAB before it is live
 * and available to eligible Google Play testers, and forced/immediate updates default to OFF (0).
 */
export function resolveAndroidUpdatePolicy(
  env: Record<string, string | undefined> = process.env
): AndroidUpdatePolicy {
  const enabled = env.ANDROID_UPDATE_NOTIFICATIONS_ENABLED?.trim().toLowerCase() === 'true';

  const rawVersionName = sanitizeText(env.ANDROID_LATEST_VERSION_NAME, MAX_VERSION_NAME_LEN);
  const latestVersionName = rawVersionName || '1.10';

  const latestCodeRaw = parsePositiveInt(env.ANDROID_LATEST_VERSION_CODE, 11);
  const latestVersionCode = latestCodeRaw > 0 ? latestCodeRaw : 11;

  const rawMinSupported = parsePositiveInt(env.ANDROID_MIN_SUPPORTED_VERSION_CODE, 0);
  const minSupportedVersionCode =
    rawMinSupported > 0 ? Math.min(rawMinSupported, latestVersionCode) : 0;

  const releaseNotes = sanitizeText(env.ANDROID_UPDATE_RELEASE_NOTES, MAX_RELEASE_NOTES_LEN);

  const updateMode: ServerUpdateMode = !enabled
    ? 'none'
    : minSupportedVersionCode > 0
      ? 'immediate'
      : 'flexible';

  return {
    enabled,
    latestVersionName,
    latestVersionCode,
    minSupportedVersionCode,
    releaseNotes,
    playStoreUrl: LAST_DONKEY_PLAY_STORE_URL,
    updateMode,
  };
}
