export interface MobileHomeFitInput {
  viewportWidth: number;
  viewportHeight: number;
  visualHeight?: number;
  safeAreaTopPx?: number;
  safeAreaBottomPx?: number;
  safeAreaLeftPx?: number;
  safeAreaRightPx?: number;
  keyboardOpen?: boolean;
}

export interface MobileHomeLayoutMetrics {
  mode: 'mobile-portrait' | 'mobile-landscape' | 'mobile-small-fallback' | 'desktop';
  headerHeightPx: number;
  heroMascotPx: number;
  heroRibbonWidthPx: number;
  heroHeightPx: number;
  playOnlineMinHeightPx: number;
  midRowCardMinHeightPx: number;
  offlineCardMinHeightPx: number;
  codeControlHeightPx: number;
  navControlSizePx: number;
  totalRequiredHeightPx: number;
  usableHeightPx: number;
  fitsWithoutScroll: boolean;
  allowsFallbackScroll: boolean;
  minInteractiveTouchPx: number;
}

function clamp(min: number, val: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

/**
 * Pure geometry model matching `.lobby-home-root` mobile CSS `clamp()` + safe-area
 * `--home-safe-v` / `--home-safe-w` adaptive sizing rules across Classic, Midnight,
 * and Legacy themes.
 * Desktop viewports (width >= 920 and height > 540) are untouched (`mode: 'desktop'`).
 */
export function evaluateMobileHomeFitBudget(
  input: MobileHomeFitInput
): MobileHomeLayoutMetrics {
  const width = Math.max(280, Math.round(input.viewportWidth));
  const height = Math.max(240, Math.round(input.viewportHeight));
  const visualHeight = Math.max(200, Math.min(height, Math.round(input.visualHeight ?? height)));
  const safeTop = Math.max(0, input.safeAreaTopPx ?? 0);
  const safeBottom = Math.max(0, input.safeAreaBottomPx ?? 0);
  const safeLeft = Math.max(0, input.safeAreaLeftPx ?? 0);
  const safeRight = Math.max(0, input.safeAreaRightPx ?? 0);
  const keyboardOpen = Boolean(input.keyboardOpen) || height - visualHeight > 120;

  const isDesktop = width >= 920 && height > 540;
  if (isDesktop) {
    return {
      mode: 'desktop',
      headerHeightPx: 74,
      heroMascotPx: 244,
      heroRibbonWidthPx: 424,
      heroHeightPx: 380,
      playOnlineMinHeightPx: 156,
      midRowCardMinHeightPx: 158,
      offlineCardMinHeightPx: 74,
      codeControlHeightPx: 40,
      navControlSizePx: 44,
      totalRequiredHeightPx: 620,
      usableHeightPx: height - safeTop - safeBottom,
      fitsWithoutScroll: height - safeTop - safeBottom >= 620,
      allowsFallbackScroll: true,
      minInteractiveTouchPx: 40,
    };
  }

  const isLandscape = width > height;
  const usableHeight = Math.max(200, visualHeight - safeTop - safeBottom);
  const usableWidth = Math.max(260, width - safeLeft - safeRight);

  // Exceptionally small mobile screens or open software keyboard allow fallback scrolling cleanly
  if (
    keyboardOpen ||
    (!isLandscape && (height < 590 || width < 345)) ||
    (isLandscape && (height < 335 || width < 560))
  ) {
    return {
      mode: 'mobile-small-fallback',
      headerHeightPx: 60,
      heroMascotPx: 120,
      heroRibbonWidthPx: 240,
      heroHeightPx: 220,
      playOnlineMinHeightPx: 92,
      midRowCardMinHeightPx: 92,
      offlineCardMinHeightPx: 52,
      codeControlHeightPx: 38,
      navControlSizePx: 40,
      totalRequiredHeightPx: isLandscape ? 320 : 615,
      usableHeightPx: usableHeight,
      fitsWithoutScroll: false,
      allowsFallbackScroll: true,
      minInteractiveTouchPx: 38,
    };
  }

  if (isLandscape) {
    // Mirrors @media (orientation: landscape) and (max-height: 540px) and (min-width: 560px)
    const sv = usableHeight;
    const sw = usableWidth;
    const navControl = clamp(34, 0.088 * sv, 40);
    const headerPadTop = safeTop + clamp(3, 0.008 * sv, 7);
    const headerPadBottom = clamp(1.5, 0.004 * sv, 4);
    const navbarPadY = clamp(3.5, 0.008 * sv, 6);
    const headerHeight = headerPadTop + headerPadBottom + navbarPadY * 2 + Math.max(navControl, 34);

    const mainPadY = clamp(2, 0.006 * sv, 5) + safeBottom + clamp(4, 0.011 * sv, 9);

    const heroCardHeight = clamp(46, 0.148 * sv, 70);
    const heroCardOverlap = clamp(15, 0.048 * sv, 23);
    const heroMascot = clamp(84, 0.255 * sv, 144);
    const heroRibbonWidth = clamp(190, Math.min(0.30 * sw, 0.58 * sv), 300);
    const heroRibbonVisible = heroRibbonWidth * (80 / 380) - clamp(6, 0.018 * sv, 12);
    const statusPillHeight = clamp(22, 0.062 * sv, 28);
    const heroHeight =
      heroCardHeight - heroCardOverlap + heroMascot + heroRibbonVisible + statusPillHeight;

    const actionsGap = clamp(5, 0.015 * sv, 9);
    const playOnlineH = clamp(72, 0.215 * sv, 106);
    const midRowH = clamp(88, 0.265 * sv, 124);
    const offlineH = clamp(44, 0.128 * sv, 58);
    const codeControlH = clamp(34, 0.092 * sv, 40);

    const rightColumnH = playOnlineH + actionsGap + midRowH + actionsGap + offlineH;
    const totalRequired = headerHeight + mainPadY + Math.max(heroHeight, rightColumnH);

    return {
      mode: 'mobile-landscape',
      headerHeightPx: Math.round(headerHeight),
      heroMascotPx: Math.round(heroMascot),
      heroRibbonWidthPx: Math.round(heroRibbonWidth),
      heroHeightPx: Math.round(heroHeight),
      playOnlineMinHeightPx: Math.round(playOnlineH),
      midRowCardMinHeightPx: Math.round(midRowH),
      offlineCardMinHeightPx: Math.round(offlineH),
      codeControlHeightPx: Math.round(codeControlH),
      navControlSizePx: Math.round(navControl),
      totalRequiredHeightPx: Math.round(totalRequired),
      usableHeightPx: Math.round(usableHeight),
      fitsWithoutScroll: totalRequired <= height,
      allowsFallbackScroll: true,
      minInteractiveTouchPx: Math.round(Math.min(navControl, codeControlH, offlineH)),
    };
  }

  // Mobile Portrait: mirrors @media (max-width: 919px) and (orientation: portrait)
  const sv = usableHeight;
  const sw = usableWidth;
  const navControl = clamp(40, 0.052 * sv, 44);
  const headerPadTop = safeTop + clamp(4, 0.008 * sv, 12);
  const headerPadBottom = clamp(2, 0.004 * sv, 5);
  const navbarPadY = clamp(4, 0.007 * sv, 8);
  const headerHeight = headerPadTop + headerPadBottom + navbarPadY * 2 + navControl;

  const mainPadY = clamp(2, 0.005 * sv, 8) + safeBottom + clamp(5, 0.01 * sv, 14);

  const heroCardHeight = clamp(50, Math.min(0.155 * sw, 0.08 * sv), 86);
  const heroCardOverlap = clamp(18, Math.min(0.06 * sw, 0.032 * sv), 32);
  const heroMascot = clamp(102, Math.min(0.38 * sw, 0.195 * sv), 184);
  const heroRibbonWidth = clamp(220, Math.min(0.72 * sw, 0.39 * sv), 346);
  const heroRibbonVisible = heroRibbonWidth * (80 / 380) - clamp(9, 0.018 * sv, 16);
  const statusPillHeight = clamp(24, 0.033 * sv, 30);
  const heroHeight =
    heroCardHeight - heroCardOverlap + heroMascot + heroRibbonVisible + statusPillHeight;

  const splitGap = clamp(6, 0.012 * sv, 14);
  const actionsGap = clamp(6, 0.0115 * sv, 13);
  const playOnlineH = clamp(76, 0.132 * sv, 120);
  const friendsH = clamp(66, 0.112 * sv, 106);
  const joinCodeH = clamp(72, 0.12 * sv, 110);
  const offlineH = clamp(46, 0.074 * sv, 66);
  const codeControlH = clamp(38, 0.052 * sv, 42);

  const actionsTotal = playOnlineH + friendsH + joinCodeH + offlineH + actionsGap * 3;
  const totalRequired = headerHeight + mainPadY + heroHeight + splitGap + actionsTotal;

  return {
    mode: 'mobile-portrait',
    headerHeightPx: Math.round(headerHeight),
    heroMascotPx: Math.round(heroMascot),
    heroRibbonWidthPx: Math.round(heroRibbonWidth),
    heroHeightPx: Math.round(heroHeight),
    playOnlineMinHeightPx: Math.round(playOnlineH),
    midRowCardMinHeightPx: Math.round(Math.max(friendsH, joinCodeH)),
    offlineCardMinHeightPx: Math.round(offlineH),
    codeControlHeightPx: Math.round(codeControlH),
    navControlSizePx: Math.round(navControl),
    totalRequiredHeightPx: Math.round(totalRequired),
    usableHeightPx: Math.round(usableHeight),
    fitsWithoutScroll: totalRequired <= height,
    allowsFallbackScroll: true,
    minInteractiveTouchPx: Math.round(Math.min(navControl, codeControlH, offlineH)),
  };
}
