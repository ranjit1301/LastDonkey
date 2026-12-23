import { isCapacitorAndroidRuntime } from './multiplayerClient';

interface LastDonkeyNativeTelemetryBridge {
  isSupported?: () => boolean;
  getPushPermissionStatus?: () => 'granted' | 'denied' | 'not_required';
  requestPushPermission?: () => void;
  fetchFcmToken?: () => void;
  setAnalyticsEnabled?: (enabled: boolean) => void;
  logEvent?: (name: string, paramsJson: string) => void;
  setCrashlyticsEnabled?: (enabled: boolean) => void;
  recordNonFatalError?: (message: string, context: string) => void;
  startTrace?: (traceName: string) => void;
  stopTrace?: (traceName: string) => void;
  fetchRemoteConfig?: () => void;
}

export interface RemoteConfigState {
  announcementBanner: string;
  maintenanceMode: boolean;
  featureFlags: Record<string, boolean | string | number>;
}

export const DEFAULT_REMOTE_CONFIG: RemoteConfigState = {
  announcementBanner: '',
  maintenanceMode: false,
  featureFlags: {},
};

function getNativeTelemetryBridge(): LastDonkeyNativeTelemetryBridge | null {
  if (typeof window === 'undefined') return null;
  if (!isCapacitorAndroidRuntime()) return null;
  const bridge = (window as unknown as { LastDonkeyNativeTelemetry?: LastDonkeyNativeTelemetryBridge })
    .LastDonkeyNativeTelemetry;
  if (!bridge) return null;
  try {
    if (typeof bridge.isSupported === 'function' && !bridge.isSupported()) {
      return null;
    }
  } catch {
    return null;
  }
  return bridge;
}

export function isNativeFirebaseTelemetryAvailable(): boolean {
  return getNativeTelemetryBridge() !== null;
}

export function getNativePushPermissionStatus(): 'granted' | 'denied' | 'not_required' | 'unsupported' {
  const bridge = getNativeTelemetryBridge();
  if (!bridge || typeof bridge.getPushPermissionStatus !== 'function') {
    return 'unsupported';
  }
  try {
    return bridge.getPushPermissionStatus();
  } catch {
    return 'unsupported';
  }
}

export function requestNativePushPermission(): boolean {
  const bridge = getNativeTelemetryBridge();
  if (!bridge || typeof bridge.requestPushPermission !== 'function') {
    return false;
  }
  try {
    bridge.requestPushPermission();
    return true;
  } catch {
    return false;
  }
}

export function requestNativeFcmToken(): void {
  const bridge = getNativeTelemetryBridge();
  if (!bridge || typeof bridge.fetchFcmToken !== 'function') return;
  try {
    bridge.fetchFcmToken();
  } catch {
    // safe no-op
  }
}

export function syncFirebaseDiagnosticsPreferences(prefs: {
  analyticsEnabled: boolean;
  crashReportsEnabled: boolean;
}): void {
  const bridge = getNativeTelemetryBridge();
  if (!bridge) return;
  try {
    bridge.setAnalyticsEnabled?.(prefs.analyticsEnabled);
    bridge.setCrashlyticsEnabled?.(prefs.crashReportsEnabled);
  } catch {
    // safe no-op
  }
}

export function trackFirebaseEvent(
  eventName: string,
  params: Record<string, string | number | boolean | undefined> = {},
  analyticsEnabled = true
): void {
  if (!analyticsEnabled) return;
  const bridge = getNativeTelemetryBridge();
  if (!bridge || typeof bridge.logEvent !== 'function') return;
  const safeName = eventName.trim().replace(/[^A-Za-z0-9_]/g, '_').slice(0, 40);
  if (!safeName) return;
  const cleanParams: Record<string, string | number | boolean> = {};
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined) continue;
    cleanParams[k.slice(0, 40)] = typeof v === 'string' ? v.slice(0, 100) : v;
  }
  try {
    bridge.logEvent(safeName, JSON.stringify(cleanParams));
  } catch {
    // never disrupt gameplay
  }
}

export function recordFirebaseNonFatalError(
  message: string,
  context = 'app',
  crashReportsEnabled = true
): void {
  if (!crashReportsEnabled) return;
  const bridge = getNativeTelemetryBridge();
  if (!bridge || typeof bridge.recordNonFatalError !== 'function') return;
  try {
    bridge.recordNonFatalError(message.slice(0, 200), context.slice(0, 100));
  } catch {
    // safe no-op
  }
}

export function startFirebaseTrace(traceName: string, analyticsEnabled = true): void {
  if (!analyticsEnabled) return;
  const bridge = getNativeTelemetryBridge();
  if (!bridge || typeof bridge.startTrace !== 'function') return;
  try {
    bridge.startTrace(traceName);
  } catch {
    // safe no-op
  }
}

export function stopFirebaseTrace(traceName: string): void {
  const bridge = getNativeTelemetryBridge();
  if (!bridge || typeof bridge.stopTrace !== 'function') return;
  try {
    bridge.stopTrace(traceName);
  } catch {
    // safe no-op
  }
}

export function requestNativeRemoteConfigFetch(): void {
  const bridge = getNativeTelemetryBridge();
  if (!bridge || typeof bridge.fetchRemoteConfig !== 'function') return;
  try {
    bridge.fetchRemoteConfig();
  } catch {
    // safe no-op
  }
}

export function parseNativeRemoteConfigDetail(raw: unknown): RemoteConfigState {
  if (!raw || typeof raw !== 'object') return DEFAULT_REMOTE_CONFIG;
  const detail = raw as Record<string, unknown>;
  const announcementBanner =
    typeof detail.announcementBanner === 'string' ? detail.announcementBanner.trim().slice(0, 200) : '';
  const maintenanceMode = detail.maintenanceMode === true;
  let featureFlags: Record<string, boolean | string | number> = {};
  if (typeof detail.featureFlagsJson === 'string' && detail.featureFlagsJson.trim()) {
    try {
      const parsed = JSON.parse(detail.featureFlagsJson) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        const clean: Record<string, boolean | string | number> = {};
        for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
          if (typeof v === 'boolean' || typeof v === 'number' || typeof v === 'string') {
            clean[k.slice(0, 48)] = v;
          }
        }
        featureFlags = clean;
      }
    } catch {
      featureFlags = {};
    }
  }
  return { announcementBanner, maintenanceMode, featureFlags };
}
