import { useEffect, useState } from 'react';
import { isCapacitorAndroidRuntime } from '../lib/multiplayerClient';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

interface InstalledRelatedApp {
  id?: string;
  platform?: string;
  url?: string;
}

interface InstallDetectionEnv {
  matchMedia?: (query: string) => { matches: boolean };
  navigatorStandalone?: boolean;
  referrer?: string;
  capacitorNative?: boolean;
  capacitorAndroidWebView?: boolean;
}

const INSTALLED_DISPLAY_MODES = [
  '(display-mode: standalone)',
  '(display-mode: fullscreen)',
  '(display-mode: minimal-ui)',
  '(display-mode: window-controls-overlay)',
] as const;

export function detectInstalledAppRuntime(env?: InstallDetectionEnv): boolean {
  if (env) {
    if (env.capacitorNative || env.capacitorAndroidWebView) return true;
    if (env.navigatorStandalone === true) return true;
    if (env.referrer && env.referrer.startsWith('android-app://')) return true;
    if (env.matchMedia) {
      for (const query of INSTALLED_DISPLAY_MODES) {
        if (env.matchMedia(query).matches) return true;
      }
    }
    return false;
  }

  if (typeof window === 'undefined') return false;

  const cap = (
    window as unknown as {
      Capacitor?: { isNativePlatform?: () => boolean };
    }
  ).Capacitor;
  if (cap && typeof cap.isNativePlatform === 'function' && cap.isNativePlatform()) {
    return true;
  }

  if (isCapacitorAndroidRuntime()) {
    return true;
  }

  if ((window.navigator as unknown as { standalone?: boolean }).standalone === true) {
    return true;
  }

  if (typeof document !== 'undefined' && document.referrer.startsWith('android-app://')) {
    return true;
  }

  if (typeof window.matchMedia === 'function') {
    for (const query of INSTALLED_DISPLAY_MODES) {
      if (window.matchMedia(query).matches) {
        return true;
      }
    }
  }

  return false;
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState<boolean>(() => detectInstalledAppRuntime());
  const [isIOS, setIsIOS] = useState(false);
  const [isAndroid, setIsAndroid] = useState(false);

  useEffect(() => {
    let active = true;

    const syncInstalledState = () => {
      if (detectInstalledAppRuntime()) {
        setIsInstalled(true);
        setDeferredPrompt(null);
      }
    };

    syncInstalledState();

    const ua = window.navigator.userAgent.toLowerCase();
    setIsIOS(/iphone|ipad|ipod/.test(ua));
    setIsAndroid(/android/.test(ua));

    // Check Chromium/Android installed related apps API when available
    const navWithRelated = window.navigator as Navigator & {
      getInstalledRelatedApps?: () => Promise<InstalledRelatedApp[]>;
    };
    if (typeof navWithRelated.getInstalledRelatedApps === 'function') {
      navWithRelated
        .getInstalledRelatedApps()
        .then((apps) => {
          if (active && Array.isArray(apps) && apps.length > 0) {
            setIsInstalled(true);
            setDeferredPrompt(null);
          }
        })
        .catch(() => {
          // Ignore unsupported/blocked related-app queries gracefully
        });
    }

    const mediaQueries =
      typeof window.matchMedia === 'function'
        ? INSTALLED_DISPLAY_MODES.map((q) => window.matchMedia(q))
        : [];
    const handleDisplayModeChange = () => syncInstalledState();
    for (const mq of mediaQueries) {
      mq.addEventListener?.('change', handleDisplayModeChange);
    }

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      if (!detectInstalledAppRuntime()) {
        setDeferredPrompt(e as BeforeInstallPromptEvent);
      }
    };

    const handleAppInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);

    return () => {
      active = false;
      for (const mq of mediaQueries) {
        mq.removeEventListener?.('change', handleDisplayModeChange);
      }
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, []);

  const install = async (): Promise<boolean> => {
    if (!deferredPrompt) return false;
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      setIsInstalled(true);
      setDeferredPrompt(null);
      return true;
    }
    return false;
  };

  return {
    isInstallable: Boolean(deferredPrompt),
    isInstalled,
    isIOS,
    isAndroid,
    install,
  };
}
