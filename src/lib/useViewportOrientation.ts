import { useEffect, useState } from 'react';

export type ScreenOrientationKind = 'portrait' | 'landscape';
export type ChatDockMode = 'bottom' | 'right';

export interface ViewportOrientationState {
  width: number;
  height: number;
  /** Visual viewport height (shrinks cleanly when mobile software keyboard opens) */
  visualHeight: number;
  orientation: ScreenOrientationKind;
  isLandscape: boolean;
  isDesktop: boolean;
  /** True on phones/compact devices held horizontally (landscape with short height) */
  isCompactLandscape: boolean;
  /** True when software keyboard is likely open on mobile */
  keyboardOpen: boolean;
  /** Portrait mobile docks chat below player cards; Landscape & Desktop dock on the right */
  chatDockMode: ChatDockMode;
  /** Reserved right-pane width in px when chat is docked on the right and open */
  dockedChatWidthPx: number;
}

/**
 * Pure geometry resolver for orientation, compact landscape, and non-blocking chat docking.
 * - Portrait mobile (portrait AND width < 768): chat docks below player's cards ('bottom')
 * - Landscape (any width > height) or Desktop/Tablet (width >= 768): chat reserves dedicated space on the right ('right')
 */
export function computeViewportOrientationState(
  width: number,
  height: number,
  visualHeight = height
): ViewportOrientationState {
  const safeW = Math.max(320, Math.round(width || 390));
  const safeH = Math.max(240, Math.round(height || 844));
  const safeVisualH = Math.max(200, Math.min(safeH, Math.round(visualHeight || safeH)));

  const isLandscape = safeW > safeH;
  const orientation: ScreenOrientationKind = isLandscape ? 'landscape' : 'portrait';
  const isDesktop = safeW >= 920 && safeH >= 560;
  const isCompactLandscape = isLandscape && safeH <= 540;
  const keyboardOpen = safeH - safeVisualH > 120;

  // Portrait mobile docks chat below player's cards; Landscape & Desktop reserve dedicated right column
  const chatDockMode: ChatDockMode = isLandscape || safeW >= 768 ? 'right' : 'bottom';

  const dockedChatWidthPx =
    chatDockMode === 'right'
      ? safeW >= 1200
        ? 332
        : safeW >= 920
          ? 300
          : isCompactLandscape
            ? Math.max(236, Math.min(276, Math.round(safeW * 0.34)))
            : 280
      : 0;

  return {
    width: safeW,
    height: safeH,
    visualHeight: safeVisualH,
    orientation,
    isLandscape,
    isDesktop,
    isCompactLandscape,
    keyboardOpen,
    chatDockMode,
    dockedChatWidthPx,
  };
}

function readBrowserViewport(): ViewportOrientationState {
  if (typeof window === 'undefined') {
    return computeViewportOrientationState(1024, 768, 768);
  }
  const width = window.innerWidth || document.documentElement.clientWidth || 390;
  const height = window.innerHeight || document.documentElement.clientHeight || 844;
  const visualHeight = window.visualViewport?.height ?? height;
  return computeViewportOrientationState(width, height, visualHeight);
}

function syncViewportCssVariables(state: ViewportOrientationState): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const effectiveHomeHeight = state.keyboardOpen ? state.height : state.visualHeight;
  root.style.setProperty('--home-viewport-w', `${state.width}px`);
  root.style.setProperty('--home-viewport-h', `${effectiveHomeHeight}px`);
  root.style.setProperty('--table-viewport-h', `${state.visualHeight}px`);
}

/**
 * Reactive viewport & orientation hook that tracks window resize, orientationchange,
 * screen.orientation.change, app resume, and visualViewport (mobile keyboard)
 * without remounting components or resetting state.
 */
export function useViewportOrientation(): ViewportOrientationState {
  const [state, setState] = useState<ViewportOrientationState>(() => readBrowserViewport());

  useEffect(() => {
    let rafId: number | null = null;
    let delayedRotateTimer: number | null = null;

    const applyLatest = () => {
      const next = readBrowserViewport();
      syncViewportCssVariables(next);
      setState((prev) => {
        if (
          prev.width === next.width &&
          prev.height === next.height &&
          prev.visualHeight === next.visualHeight &&
          prev.chatDockMode === next.chatDockMode &&
          prev.keyboardOpen === next.keyboardOpen
        ) {
          return prev;
        }
        return next;
      });
    };

    syncViewportCssVariables(readBrowserViewport());

    const sync = () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        applyLatest();
      });
    };

    const syncAfterRotation = () => {
      sync();
      if (delayedRotateTimer !== null) window.clearTimeout(delayedRotateTimer);
      delayedRotateTimer = window.setTimeout(applyLatest, 120);
    };

    window.addEventListener('resize', sync);
    window.addEventListener('orientationchange', syncAfterRotation);
    window.addEventListener('lastdonkey:app-resume', syncAfterRotation);
    window.visualViewport?.addEventListener('resize', sync);
    const screenOrientation = window.screen?.orientation;
    screenOrientation?.addEventListener?.('change', syncAfterRotation);

    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      if (delayedRotateTimer !== null) window.clearTimeout(delayedRotateTimer);
      window.removeEventListener('resize', sync);
      window.removeEventListener('orientationchange', syncAfterRotation);
      window.removeEventListener('lastdonkey:app-resume', syncAfterRotation);
      window.visualViewport?.removeEventListener('resize', sync);
      screenOrientation?.removeEventListener?.('change', syncAfterRotation);
    };
  }, []);

  return state;
}
