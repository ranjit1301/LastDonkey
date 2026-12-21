import type { AndroidUpdatePolicy } from '../server/appUpdatePolicy';

export const PLAY_STORE_LISTING_URL =
  'https://play.google.com/store/apps/details?id=com.lastdonkey.game';
export const UPDATE_DISMISS_STORAGE_KEY = 'last_donkey_update_dismissed_v1';
export const UPDATE_DISMISS_COOLDOWN_MS = 24 * 60 * 60 * 1000;
export const UPDATE_POLICY_TIMEOUT_MS = 6_000;

export type NativeUpdateEventStatus =
  | 'unsupported'
  | 'not_available'
  | 'available'
  | 'downloading'
  | 'downloaded'
  | 'installing'
  | 'installed'
  | 'canceled'
  | 'failed'
  | 'immediate_active';

export interface NativePlayUpdateEvent {
  status: NativeUpdateEventStatus;
  availableVersionCode?: number;
  bytesDownloaded?: number;
  totalBytesToDownload?: number;
  message?: string;
}

export interface LastDonkeyNativeUpdateBridge {
  isSupported?: () => boolean;
  checkAndStartUpdate?: (
    allowImmediate: boolean,
    minSupportedVersionCode: number,
    latestVersionCode: number
  ) => void;
  completeFlexibleUpdate?: () => void;
  openPlayStore?: () => void;
}

declare global {
  interface Window {
    LastDonkeyNativeUpdate?: LastDonkeyNativeUpdateBridge;
  }
}

export type AppUpdateUiMode = 'none' | 'web-flexible' | 'web-immediate' | 'native-downloaded';

export type AppUpdateSuppressReason =
  | 'not-android-native'
  | 'unknown-installed-version'
  | 'policy-unavailable'
  | 'disabled'
  | 'up-to-date'
  | 'unsafe-context'
  | 'dismissed-cooldown'
  | 'native-flow-active';

export interface UpdateSafetyContext {
  isHomeScreen: boolean;
  showStartupSplash: boolean;
  isRestoringSession: boolean;
  hasActiveOnlineRoom: boolean;
  hasActiveLocalGame: boolean;
  hasIncomingInvite: boolean;
  hasRejoinableRoom: boolean;
  isVoiceActive: boolean;
}

export interface UpdateEvaluationResult {
  shouldShowModal: boolean;
  mode: AppUpdateUiMode;
  reason: AppUpdateSuppressReason | 'eligible';
  installedVersionLabel: string | null;
  availableVersionLabel: string | null;
  installedVersionCode: number | null;
  availableVersionCode: number | null;
  releaseNotes: string;
  playStoreUrl: string;
  /** Whether the native Google Play in-app update flow should be attempted first. */
  shouldAttemptNativePlayFlow: boolean;
  isCriticalImmediate: boolean;
}

export interface UpdateDismissRecord {
  [versionCode: string]: number;
}

export function isSafeToShowUpdatePrompt(ctx: UpdateSafetyContext): boolean {
  return (
    ctx.isHomeScreen &&
    !ctx.showStartupSplash &&
    !ctx.isRestoringSession &&
    !ctx.hasActiveOnlineRoom &&
    !ctx.hasActiveLocalGame &&
    !ctx.hasIncomingInvite &&
    !ctx.hasRejoinableRoom &&
    !ctx.isVoiceActive
  );
}

export function parseStrictVersionCode(raw: string | number | null | undefined): number | null {
  if (typeof raw === 'number') {
    return Number.isSafeInteger(raw) && raw > 0 ? raw : null;
  }
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const parsed = Number.parseInt(trimmed, 10);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

export function formatInstalledAndroidVersion(
  versionName: string | null | undefined,
  versionCode: number
): string {
  const cleanName = typeof versionName === 'string' ? versionName.trim() : '';
  if (cleanName) {
    return `v${cleanName} (Build ${versionCode})`;
  }
  return `Build ${versionCode}`;
}

export function formatAvailableAndroidVersion(
  versionName: string,
  versionCode: number
): string {
  const cleanName = versionName.trim();
  if (cleanName) {
    return `v${cleanName} (Build ${versionCode})`;
  }
  return `Build ${versionCode}`;
}

export function readUpdateDismissRecord(): UpdateDismissRecord {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(UPDATE_DISMISS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const clean: UpdateDismissRecord = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (/^\d+$/.test(k) && typeof v === 'number' && Number.isFinite(v) && v > 0) {
        clean[k] = v;
      }
    }
    return clean;
  } catch {
    return {};
  }
}

export function writeUpdateDismissRecord(record: UpdateDismissRecord): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(UPDATE_DISMISS_STORAGE_KEY, JSON.stringify(record));
  } catch {
    // Ignore storage quota/privacy restrictions
  }
}

export function markUpdateDismissed(
  versionCode: number,
  nowMs: number = Date.now(),
  existing?: UpdateDismissRecord
): UpdateDismissRecord {
  const next: UpdateDismissRecord = { ...(existing ?? readUpdateDismissRecord()) };
  next[String(versionCode)] = nowMs;
  if (!existing) {
    writeUpdateDismissRecord(next);
  }
  return next;
}

export function isUpdateDismissedWithinCooldown(
  versionCode: number,
  record: UpdateDismissRecord,
  nowMs: number = Date.now()
): boolean {
  const dismissedAt = record[String(versionCode)];
  if (typeof dismissedAt !== 'number' || !Number.isFinite(dismissedAt) || dismissedAt <= 0) {
    return false;
  }
  const elapsed = nowMs - dismissedAt;
  return elapsed >= 0 && elapsed < UPDATE_DISMISS_COOLDOWN_MS;
}

/**
 * Pure decision function determining whether to trigger native Play In-App Updates,
 * show a web-based fallback update modal, show the flexible restart-to-install prompt,
 * or suppress notifications completely.
 *
 * Strictly ignores web build versions and never guesses when native versionCode is unknown.
 */
export function evaluateAndroidUpdate(params: {
  isAndroidNative: boolean;
  installedVersionName: string | null;
  installedVersionCodeRaw: string | number | null | undefined;
  policy: AndroidUpdatePolicy | null;
  safety: UpdateSafetyContext;
  dismissedRecord: UpdateDismissRecord;
  nowMs?: number;
  nativePlaySupported: boolean;
  nativeStatus: NativeUpdateEventStatus | null;
}): UpdateEvaluationResult {
  const {
    isAndroidNative,
    installedVersionName,
    installedVersionCodeRaw,
    policy,
    safety,
    dismissedRecord,
    nowMs = Date.now(),
    nativePlaySupported,
    nativeStatus,
  } = params;

  const baseEmpty = (
    reason: AppUpdateSuppressReason,
    installedCode: number | null = null
  ): UpdateEvaluationResult => ({
    shouldShowModal: false,
    mode: 'none',
    reason,
    installedVersionLabel:
      installedCode !== null ? formatInstalledAndroidVersion(installedVersionName, installedCode) : null,
    availableVersionLabel: policy
      ? formatAvailableAndroidVersion(policy.latestVersionName, policy.latestVersionCode)
      : null,
    installedVersionCode: installedCode,
    availableVersionCode: policy ? policy.latestVersionCode : null,
    releaseNotes: policy?.releaseNotes ?? '',
    playStoreUrl: policy?.playStoreUrl || PLAY_STORE_LISTING_URL,
    shouldAttemptNativePlayFlow: false,
    isCriticalImmediate: false,
  });

  if (!isAndroidNative) {
    return baseEmpty('not-android-native');
  }

  const installedCode = parseStrictVersionCode(installedVersionCodeRaw);
  if (installedCode === null) {
    return baseEmpty('unknown-installed-version');
  }

  if (!policy) {
    return baseEmpty('policy-unavailable', installedCode);
  }

  if (!policy.enabled) {
    return baseEmpty('disabled', installedCode);
  }

  if (installedCode >= policy.latestVersionCode) {
    return baseEmpty('up-to-date', installedCode);
  }

  if (!isSafeToShowUpdatePrompt(safety)) {
    return baseEmpty('unsafe-context', installedCode);
  }

  const isCriticalImmediate =
    policy.minSupportedVersionCode > 0 && installedCode < policy.minSupportedVersionCode;

  // Prefer the downloaded flexible restart prompt if Google Play already finished downloading.
  if (nativeStatus === 'downloaded') {
    if (isUpdateDismissedWithinCooldown(policy.latestVersionCode, dismissedRecord, nowMs)) {
      return baseEmpty('dismissed-cooldown', installedCode);
    }
    return {
      shouldShowModal: true,
      mode: 'native-downloaded',
      reason: 'eligible',
      installedVersionLabel: formatInstalledAndroidVersion(installedVersionName, installedCode),
      availableVersionLabel: formatAvailableAndroidVersion(
        policy.latestVersionName,
        policy.latestVersionCode
      ),
      installedVersionCode: installedCode,
      availableVersionCode: policy.latestVersionCode,
      releaseNotes: policy.releaseNotes,
      playStoreUrl: policy.playStoreUrl || PLAY_STORE_LISTING_URL,
      shouldAttemptNativePlayFlow: false,
      isCriticalImmediate: false,
    };
  }

  // Respect 24h dismissal cooldown for flexible updates (per available versionCode).
  if (
    !isCriticalImmediate &&
    isUpdateDismissedWithinCooldown(policy.latestVersionCode, dismissedRecord, nowMs)
  ) {
    return baseEmpty('dismissed-cooldown', installedCode);
  }

  // Avoid duplicate web and native popups while Google Play native flow is active or downloading.
  if (
    nativePlaySupported &&
    (nativeStatus === 'available' ||
      nativeStatus === 'downloading' ||
      nativeStatus === 'installing' ||
      nativeStatus === 'immediate_active')
  ) {
    return baseEmpty('native-flow-active', installedCode);
  }

  // On v1.6+ APKs with the native bridge, prefer launching the official Google Play flow first.
  const shouldAttemptNativePlayFlow = nativePlaySupported && nativeStatus === null;
  if (shouldAttemptNativePlayFlow) {
    return {
      shouldShowModal: false,
      mode: 'none',
      reason: 'native-flow-active',
      installedVersionLabel: formatInstalledAndroidVersion(installedVersionName, installedCode),
      availableVersionLabel: formatAvailableAndroidVersion(
        policy.latestVersionName,
        policy.latestVersionCode
      ),
      installedVersionCode: installedCode,
      availableVersionCode: policy.latestVersionCode,
      releaseNotes: policy.releaseNotes,
      playStoreUrl: policy.playStoreUrl || PLAY_STORE_LISTING_URL,
      shouldAttemptNativePlayFlow: true,
      isCriticalImmediate,
    };
  }

  // If native Play explicitly reports no update available to this tester on Play Store,
  // do NOT force or show a misleading prompt for an unavailable update.
  if (nativePlaySupported && nativeStatus === 'not_available') {
    return baseEmpty('up-to-date', installedCode);
  }

  // Web-based fallback notification (for existing v1.5 APKs without the native update bridge,
  // or if native flow was unavailable/errored on a non-Play-unavailable device).
  return {
    shouldShowModal: true,
    mode: isCriticalImmediate ? 'web-immediate' : 'web-flexible',
    reason: 'eligible',
    installedVersionLabel: formatInstalledAndroidVersion(installedVersionName, installedCode),
    availableVersionLabel: formatAvailableAndroidVersion(
      policy.latestVersionName,
      policy.latestVersionCode
    ),
    installedVersionCode: installedCode,
    availableVersionCode: policy.latestVersionCode,
    releaseNotes: policy.releaseNotes,
    playStoreUrl: policy.playStoreUrl || PLAY_STORE_LISTING_URL,
    shouldAttemptNativePlayFlow: false,
    isCriticalImmediate,
  };
}

export function isNativePlayUpdateBridgeSupported(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const bridge = window.LastDonkeyNativeUpdate;
    return Boolean(bridge && typeof bridge.isSupported === 'function' && bridge.isSupported());
  } catch {
    return false;
  }
}

export function triggerNativePlayUpdateCheck(params: {
  allowImmediate: boolean;
  minSupportedVersionCode: number;
  latestVersionCode: number;
}): boolean {
  if (!isNativePlayUpdateBridgeSupported()) return false;
  try {
    window.LastDonkeyNativeUpdate?.checkAndStartUpdate?.(
      params.allowImmediate,
      params.minSupportedVersionCode,
      params.latestVersionCode
    );
    return true;
  } catch {
    return false;
  }
}

export function triggerNativeFlexibleUpdateInstall(): boolean {
  if (!isNativePlayUpdateBridgeSupported()) return false;
  try {
    window.LastDonkeyNativeUpdate?.completeFlexibleUpdate?.();
    return true;
  } catch {
    return false;
  }
}

export function openOfficialPlayStoreListing(url: string = PLAY_STORE_LISTING_URL): void {
  const safeUrl =
    typeof url === 'string' && url.startsWith('https://play.google.com/store/apps/details?id=com.lastdonkey.game')
      ? url
      : PLAY_STORE_LISTING_URL;

  if (typeof window === 'undefined') return;

  try {
    if (
      window.LastDonkeyNativeUpdate &&
      typeof window.LastDonkeyNativeUpdate.openPlayStore === 'function'
    ) {
      window.LastDonkeyNativeUpdate.openPlayStore();
      return;
    }
  } catch {
    // Fallback to standard navigation below
  }

  try {
    const link = document.createElement('a');
    link.href = safeUrl;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  } catch {
    window.location.assign(safeUrl);
  }
}

/**
 * Fetches the server-controlled Android update policy with a bounded timeout.
 * Returns null cleanly when offline or on any HTTP/network error so startup is never blocked.
 */
export async function fetchAppUpdatePolicy(
  timeoutMs: number = UPDATE_POLICY_TIMEOUT_MS
): Promise<AndroidUpdatePolicy | null> {
  if (typeof window === 'undefined' || typeof fetch !== 'function') return null;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return null;

  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? window.setTimeout(() => controller.abort(), timeoutMs) : null;

  try {
    const res = await fetch('/api/app-update/policy', {
      cache: 'no-store',
      signal: controller?.signal,
    });
    if (!res.ok) return null;
    const json = (await res.json()) as { ok?: boolean; android?: Partial<AndroidUpdatePolicy> };
    if (!json || !json.ok || !json.android) return null;
    const a = json.android;
    const latestCode = parseStrictVersionCode(a.latestVersionCode);
    if (latestCode === null) return null;
    const rawMin = parseStrictVersionCode(a.minSupportedVersionCode) ?? 0;
    return {
      enabled: Boolean(a.enabled),
      latestVersionName: typeof a.latestVersionName === 'string' ? a.latestVersionName : '',
      latestVersionCode: latestCode,
      minSupportedVersionCode: rawMin > 0 ? Math.min(rawMin, latestCode) : 0,
      releaseNotes: typeof a.releaseNotes === 'string' ? a.releaseNotes : '',
      playStoreUrl: PLAY_STORE_LISTING_URL,
      updateMode:
        !a.enabled ? 'none' : rawMin > 0 ? 'immediate' : 'flexible',
    };
  } catch {
    return null;
  } finally {
    if (timer !== null) {
      window.clearTimeout(timer);
    }
  }
}
