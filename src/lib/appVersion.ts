import { Capacitor } from '@capacitor/core';
import { App as CapacitorApp, type AppInfo } from '@capacitor/app';
import { isCapacitorAndroidRuntime } from './multiplayerClient';

declare const __WEB_BUILD_VERSION__: string | undefined;

export interface ResolvedAppVersionInfo {
  platform: 'android' | 'web';
  androidVersionName: string | null;
  androidVersionCode: string | null;
  webBuildVersion: string;
}

export interface ResolveAppVersionDeps {
  isAndroidNative?: () => boolean;
  getNativeAppInfo?: () => Promise<Pick<AppInfo, 'version' | 'build'>>;
  getWebVersion?: () => string;
}

export function getWebBuildVersion(): string {
  if (typeof __WEB_BUILD_VERSION__ === 'string' && __WEB_BUILD_VERSION__.trim().length > 0) {
    return __WEB_BUILD_VERSION__.trim();
  }
  return 'dev';
}

function defaultIsAndroidNative(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    if (Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android') {
      return true;
    }
  } catch {
    // Fallback to runtime bridge check below
  }
  return isCapacitorAndroidRuntime();
}

/**
 * Dynamically resolves installed Android versionName/versionCode via Capacitor's
 * native App.getInfo() bridge on Android, or the Vite web build version on browsers.
 * Never hardcodes Android version numbers since Android loads the live Render website.
 */
export async function resolveAppVersionInfo(
  deps?: ResolveAppVersionDeps
): Promise<ResolvedAppVersionInfo> {
  const webBuildVersion = (deps?.getWebVersion ?? getWebBuildVersion)();
  const isAndroidNative = (deps?.isAndroidNative ?? defaultIsAndroidNative)();

  if (!isAndroidNative) {
    return {
      platform: 'web',
      androidVersionName: null,
      androidVersionCode: null,
      webBuildVersion,
    };
  }

  const fetchNativeInfo = deps?.getNativeAppInfo ?? (() => CapacitorApp.getInfo());
  try {
    const nativeInfo = await fetchNativeInfo();
    const versionName =
      typeof nativeInfo?.version === 'string' && nativeInfo.version.trim().length > 0
        ? nativeInfo.version.trim()
        : null;
    const versionCode =
      nativeInfo?.build !== undefined &&
      nativeInfo?.build !== null &&
      String(nativeInfo.build).trim().length > 0
        ? String(nativeInfo.build).trim()
        : null;

    return {
      platform: 'android',
      androidVersionName: versionName,
      androidVersionCode: versionCode,
      webBuildVersion,
    };
  } catch {
    return {
      platform: 'android',
      androidVersionName: null,
      androidVersionCode: null,
      webBuildVersion,
    };
  }
}

export function formatAppVersionLabel(info: ResolvedAppVersionInfo): string {
  if (info.platform === 'android') {
    if (info.androidVersionName && info.androidVersionCode) {
      return `Last Donkey v${info.androidVersionName} (Build ${info.androidVersionCode})`;
    }
    if (info.androidVersionName) {
      return `Last Donkey v${info.androidVersionName}`;
    }
    return `Last Donkey · Android App · Web ${info.webBuildVersion}`;
  }

  return `Last Donkey · Web Build ${info.webBuildVersion}`;
}
