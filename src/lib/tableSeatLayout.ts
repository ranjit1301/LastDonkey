export type TableArrangementMode = '2p' | '3p' | '4p' | '5p' | '6p';

export type OpponentSeatSlot =
  | 'top-center'
  | 'upper-left'
  | 'upper-right'
  | 'top-left'
  | 'top-right'
  | 'left'
  | 'right';

export interface PositionedOpponent<T> {
  opponent: T;
  slot: OpponentSeatSlot;
}

export interface OvalSeatArrangement<T> {
  mode: TableArrangementMode;
  totalPlayers: number;
  /** Opponents placed along the top arc of the oval table (0 to 3 seats) */
  topRow: PositionedOpponent<T>[];
  /** Opponent placed at the left flank / upper-left shoulder (clockwise #1 for 4-6p) */
  leftSeat: PositionedOpponent<T> | null;
  /** Opponent placed at the right flank / upper-right shoulder (last clockwise for 4-6p) */
  rightSeat: PositionedOpponent<T> | null;
}

/**
 * Maps clockwise opponents (starting after the local player seated at Bottom / 6 o'clock)
 * onto an oval-inspired card table layout for 2 to 6 players:
 * - 2 players (1 opp):  Top Center
 * - 3 players (2 opps): Upper-Left, Upper-Right
 * - 4 players (3 opps): Left (clockwise #1), Top Center (#2), Right (#3)
 * - 5 players (4 opps): Left (#1), Top-Left (#2), Top-Right (#3), Right (#4)
 * - 6 players (5 opps): Left (#1), Top-Left (#2), Top Center (#3), Top-Right (#4), Right (#5)
 */
export function assignOvalOpponentSeats<T>(
  clockwiseOpponents: readonly T[]
): OvalSeatArrangement<T> {
  const count = clockwiseOpponents.length;

  if (count <= 1) {
    return {
      mode: '2p',
      totalPlayers: count + 1,
      topRow: clockwiseOpponents[0]
        ? [{ opponent: clockwiseOpponents[0], slot: 'top-center' }]
        : [],
      leftSeat: null,
      rightSeat: null,
    };
  }

  if (count === 2) {
    return {
      mode: '3p',
      totalPlayers: 3,
      topRow: [
        { opponent: clockwiseOpponents[0], slot: 'upper-left' },
        { opponent: clockwiseOpponents[1], slot: 'upper-right' },
      ],
      leftSeat: null,
      rightSeat: null,
    };
  }

  if (count === 3) {
    return {
      mode: '4p',
      totalPlayers: 4,
      topRow: [{ opponent: clockwiseOpponents[1], slot: 'top-center' }],
      leftSeat: { opponent: clockwiseOpponents[0], slot: 'left' },
      rightSeat: { opponent: clockwiseOpponents[2], slot: 'right' },
    };
  }

  if (count === 4) {
    return {
      mode: '5p',
      totalPlayers: 5,
      topRow: [
        { opponent: clockwiseOpponents[1], slot: 'top-left' },
        { opponent: clockwiseOpponents[2], slot: 'top-right' },
      ],
      leftSeat: { opponent: clockwiseOpponents[0], slot: 'left' },
      rightSeat: { opponent: clockwiseOpponents[3], slot: 'right' },
    };
  }

  // 6 players (5 opponents) — gracefully caps any extra entries if ever passed
  return {
    mode: '6p',
    totalPlayers: count + 1,
    topRow: [
      { opponent: clockwiseOpponents[1], slot: 'top-left' },
      { opponent: clockwiseOpponents[2], slot: 'top-center' },
      { opponent: clockwiseOpponents[3], slot: 'top-right' },
    ],
    leftSeat: { opponent: clockwiseOpponents[0], slot: 'left' },
    rightSeat: { opponent: clockwiseOpponents[4], slot: 'right' },
  };
}

export interface ViewportBudgetInput {
  widthPx: number;
  heightPx: number;
  totalPlayers: number;
  handSize: number;
  hasMediumAssist?: boolean;
}

export interface ViewportBudgetEstimate {
  usableWidthPx: number;
  topSeatMinWidthPx: number;
  shoulderRowTotalWidthPx: number;
  ovalCenterWidthPx: number;
  estimatedTotalHeightPx: number;
  fitsWithoutPortraitScroll: boolean;
  hasHorizontalOverflow: boolean;
}

/**
 * Estimates exact pixel geometry for the oval table layout at a given viewport
 * so automated tests can guard against horizontal overflow, overlapping seats,
 * or portrait vertical scroll regressions across mobile & landscape viewports.
 */
export function estimateOvalViewportBudget(
  input: ViewportBudgetInput
): ViewportBudgetEstimate {
  const { widthPx, heightPx, totalPlayers, handSize, hasMediumAssist = false } = input;
  const isSmOrWider = widthPx >= 640;
  const horizontalPadding = isSmOrWider ? 48 : 20;
  const usableWidthPx = Math.min(isSmOrWider ? 896 : widthPx, widthPx - horizontalPadding);

  const oppCount = Math.max(1, Math.min(5, totalPlayers - 1));
  const hasSides = oppCount >= 3;
  const topCount = oppCount === 1 || oppCount === 3 ? 1 : oppCount === 2 || oppCount === 4 ? 2 : 3;

  // Top row seat widths
  const topGap = 6;
  const topSeatMinWidthPx =
    topCount === 1
      ? Math.min(200, usableWidthPx)
      : Math.floor((usableWidthPx - (topCount - 1) * topGap) / topCount);

  // Mobile (<640px): left & right shoulders flank the compact suit pill (~76px) above played cards,
  // giving the played cards full inner oval width.
  // Desktop/Landscape (>=640px): left & right seats flank the oval felt directly (~136px each).
  const shoulderRowTotalWidthPx = hasSides
    ? isSmOrWider
      ? Math.min(usableWidthPx, 136 * 2 + 24 + 340)
      : usableWidthPx
    : usableWidthPx;

  const ovalCenterWidthPx =
    hasSides && isSmOrWider
      ? Math.max(240, usableWidthPx - 136 * 2 - 20)
      : Math.max(240, usableWidthPx - 16);

  // Vertical budget breakdown (px)
  const headerH = 48;
  const mediumBarH = hasMediumAssist ? 38 : 0;
  const topRowH = 44;
  const mobileShouldersH = hasSides && !isSmOrWider ? 44 : 0;
  const ovalFeltH = isSmOrWider ? 136 : 122;
  const turnBannerH = isSmOrWider ? 42 : 56;
  const handCardH = handSize <= 18 ? 100 : handSize <= 28 ? 90 : 80;
  const handUtilityH = handSize >= 13 ? 36 : 0;
  const handZoneH = handUtilityH + (isSmOrWider ? 40 : 36) + handCardH + 66;
  const gapsH = isSmOrWider ? 28 : 24;

  const estimatedTotalHeightPx =
    headerH + mediumBarH + topRowH + mobileShouldersH + ovalFeltH + turnBannerH + handZoneH + gapsH;

  const minReadableSeatWidth = topCount === 3 ? 96 : 112;
  const hasHorizontalOverflow =
    topSeatMinWidthPx < minReadableSeatWidth || ovalCenterWidthPx < 240;

  return {
    usableWidthPx,
    topSeatMinWidthPx,
    shoulderRowTotalWidthPx,
    ovalCenterWidthPx,
    estimatedTotalHeightPx,
    fitsWithoutPortraitScroll: estimatedTotalHeightPx <= heightPx,
    hasHorizontalOverflow,
  };
}

export type MobileTableDensity = 'normal' | 'compact' | 'ultra';
export type TableAvatarSize = 'xs' | 'sm' | 'md';
export type TablePlayedCardSize = 'xs' | 'sm';
export type MobileHandCardSize = 'lg' | 'compact' | 'sm';

export interface MobileTableLayoutInput {
  viewportWidth: number;
  viewportHeight: number;
  totalPlayers: number;
  playedCardsCount: number;
  handSize: number;
  hasMediumAssist?: boolean;
  /** True when portrait bottom-docked chat is expanded (reduces vertical table space) */
  bottomChatOpen?: boolean;
  /** True when portrait bottom-docked chat is collapsed (reserves collapsed bar below hand) */
  bottomChatCollapsed?: boolean;
  /** True when typing in portrait chat (temporarily collapses chat into a slim 48px composer bar) */
  bottomChatTyping?: boolean;
  /** True when mobile software keyboard is open */
  keyboardOpen?: boolean;
}

export interface MobileTableLayoutSpec {
  isMobile: boolean;
  /** True on phones/compact devices held in landscape (width > height && height <= 540) */
  isCompactLandscape: boolean;
  /** True on mobile portrait when height is tight or bottom chat is expanded */
  isCompactPortrait: boolean;
  /** True when opponent seats should render as compact horizontal plaques in mobile/landscape */
  useHorizontalOpponentPlaque: boolean;
  /** True only on exceptionally small screens or open portrait keyboard where main needs scroll fallback */
  allowsFallbackScroll: boolean;
  density: MobileTableDensity;
  opponentCount: number;
  /** True when 4+ opponents are seated on a mobile or compact landscape screen and need compact cards */
  isDenseMobileOpponents: boolean;
  opponentAvatarSize: TableAvatarSize;
  /** Responsive container layout: single flat row on mobile/landscape for 2-6p; unchanged flex row on sm+ desktop */
  opponentContainerClass: string;
  /** Responsive per-seat sizing class: fills mobile grid columns cleanly; unchanged flex sizing on sm+ desktop */
  opponentCardClass: string;
  playedCardSize: TablePlayedCardSize;
  /** Optional mobile/landscape card size cap for PlayerHandTray (undefined on tall desktop so desktop is 100% unchanged) */
  handCardSizeOverride?: MobileHandCardSize;
  compactMobileHand: boolean;
}

/**
 * Computes the reserved vertical height (px) for portrait bottom-docked Room Chat
 * so table layout and chat panel never overlap or trigger whole-page scrolling.
 */
export function computePortraitBottomChatHeightPx(
  viewportHeight: number,
  isOpen: boolean,
  keyboardOpen = false,
  typingOnly = false
): number {
  if (!isOpen) return 44;
  if (typingOnly) return 48;
  if (keyboardOpen) {
    return Math.max(138, Math.min(200, Math.round(viewportHeight * 0.33)));
  }
  return Math.max(160, Math.min(244, Math.round(viewportHeight * 0.28)));
}

/**
 * Shared responsive layout model for the flat Card Table across 2–6 players.
 * - Tall Desktop (>= 640px & height > 540px): returns exact original sizing and classes (zero desktop layout change).
 * - Compact Landscape (width > height & height <= 540px): ultra-compact single-row seats, xs avatars,
 *   and compact landscape cards so 2–6 players and docked right chat fit cleanly without vertical scrolling or clipping.
 * - Portrait Mobile (< 640px): keeps all opponent seats on one flat horizontal row, keeps played cards on
 *   one flat horizontal row, and adapts vertical spacing & card heights to available viewport height
 *   (including collapsed/expanded bottom chat) so every avatar, card, timer, and button fits without scrolling.
 */
export function computeMobileTableLayout(
  input: MobileTableLayoutInput
): MobileTableLayoutSpec {
  const {
    viewportWidth,
    viewportHeight,
    totalPlayers,
    playedCardsCount,
    handSize,
    hasMediumAssist = false,
    bottomChatOpen = false,
    bottomChatCollapsed = false,
    bottomChatTyping = false,
    keyboardOpen = false,
  } = input;

  const opponentCount = Math.max(1, Math.min(5, totalPlayers - 1));
  const isCompactLandscape = viewportWidth > viewportHeight && viewportHeight <= 540;
  const isMobile = viewportWidth < 640;

  // Desktop (>= 640px): exact legacy layout rules, zero changes
  const desktopCardClass =
    opponentCount <= 2
      ? 'sm:flex-1 sm:max-w-[200px] sm:min-w-[126px]'
      : opponentCount === 3
        ? 'sm:flex-1 sm:max-w-[180px] sm:min-w-[98px]'
        : 'sm:flex-1 sm:max-w-[168px] sm:min-w-[116px]';

  if (isCompactLandscape) {
    const landscapeGridClass =
      opponentCount === 1
        ? 'flex items-stretch justify-center gap-2'
        : opponentCount === 2
          ? 'grid grid-cols-2 gap-1.5 max-w-[420px] mx-auto'
          : opponentCount === 3
            ? 'grid grid-cols-3 gap-1.5'
            : opponentCount === 4
              ? 'grid grid-cols-4 gap-1'
              : 'grid grid-cols-5 gap-1';

    const landscapeSeatClass =
      opponentCount === 1 ? 'flex-1 max-w-[210px] min-w-[132px]' : 'min-w-0';

    const oppGap = opponentCount >= 4 ? 4 : 6;
    const usableWidth = Math.max(240, viewportWidth - 16);
    const estSeatWidth =
      opponentCount === 1
        ? Math.min(210, usableWidth)
        : Math.floor((usableWidth - (opponentCount - 1) * oppGap) / opponentCount);
    // Keep horizontal plaques when seats are wide enough (>= 124px) for full names + mini avatar;
    // when denser (e.g. 6P with 25% chat open), switch to 2-row plaques so names span full seat width.
    const useHorizontalOpponentPlaque = opponentCount <= 2 || estSeatWidth >= 124;
    const hasSuitJumpBar = handSize >= 13;
    const minLandscapeFitH =
      28 +
      (hasMediumAssist ? 20 : 0) +
      (useHorizontalOpponentPlaque ? 28 : 38) +
      115 +
      4 +
      (hasSuitJumpBar ? 21 : 0) +
      14 +
      48 +
      25 +
      4;

    return {
      isMobile,
      isCompactLandscape: true,
      isCompactPortrait: false,
      useHorizontalOpponentPlaque,
      allowsFallbackScroll: viewportHeight < minLandscapeFitH || keyboardOpen,
      density: 'ultra',
      opponentCount,
      isDenseMobileOpponents: opponentCount >= 4,
      opponentAvatarSize: 'xs',
      opponentContainerClass: landscapeGridClass,
      opponentCardClass: landscapeSeatClass,
      playedCardSize: 'xs',
      handCardSizeOverride: 'sm',
      compactMobileHand: true,
    };
  }

  if (!isMobile) {
    return {
      isMobile: false,
      isCompactLandscape: false,
      isCompactPortrait: false,
      useHorizontalOpponentPlaque: true,
      allowsFallbackScroll: viewportHeight < 500,
      density: 'normal',
      opponentCount,
      isDenseMobileOpponents: false,
      opponentAvatarSize: opponentCount >= 4 ? 'sm' : 'md',
      opponentContainerClass:
        'flex items-stretch justify-center gap-2 sm:gap-3 flex-wrap sm:flex-nowrap',
      opponentCardClass: desktopCardClass.replaceAll('sm:', ''),
      playedCardSize: 'sm',
      handCardSizeOverride: undefined,
      compactMobileHand: false,
    };
  }

  // Mobile (< 640px) density tier tuned for both standard viewports (360x640..430x932),
  // expanded browser bars, and open/collapsed bottom-docked chat.
  const reservedChatH = bottomChatOpen
    ? computePortraitBottomChatHeightPx(viewportHeight, true, keyboardOpen, bottomChatTyping)
    : bottomChatCollapsed
      ? 44
      : 0;
  const effectiveTableHeight = Math.max(
    240,
    viewportHeight - reservedChatH - (hasMediumAssist ? 26 : 0)
  );

  let density: MobileTableDensity;
  if (effectiveTableHeight >= 760) {
    density = 'normal';
  } else if (effectiveTableHeight >= 635) {
    density = 'compact';
  } else {
    density = 'ultra';
  }

  const isCompactPortrait = density === 'ultra' || bottomChatOpen;
  const isDenseMobileOpponents = opponentCount >= 4;

  // Single flat horizontal row on mobile for every player count (2P–6P),
  // switching back to the exact original sm:flex layout on desktop.
  let mobileGridClass: string;
  let mobileSeatClass: string;
  if (opponentCount === 1) {
    mobileGridClass = 'flex items-stretch justify-center gap-2';
    mobileSeatClass = 'flex-1 max-w-[200px] min-w-[132px]';
  } else if (opponentCount === 2) {
    mobileGridClass = 'grid grid-cols-2 gap-1.5 max-w-[344px] mx-auto';
    mobileSeatClass = 'min-w-0';
  } else if (opponentCount === 3) {
    mobileGridClass = 'grid grid-cols-3 gap-1.5';
    mobileSeatClass = 'min-w-0';
  } else if (opponentCount === 4) {
    mobileGridClass = 'grid grid-cols-4 gap-1';
    mobileSeatClass = 'min-w-0';
  } else {
    mobileGridClass = 'grid grid-cols-5 gap-1';
    mobileSeatClass = 'min-w-0';
  }

  const opponentContainerClass = `${mobileGridClass} sm:max-w-none sm:flex sm:items-stretch sm:justify-center sm:gap-3 sm:flex-nowrap`;
  const opponentCardClass = `${mobileSeatClass} ${desktopCardClass}`;

  const opponentAvatarSize: TableAvatarSize =
    opponentCount >= 4 || density === 'ultra' ? 'xs' : 'sm';

  // Keep all played cards on one flat row without overflowing 360px screens
  const playedCardSize: TablePlayedCardSize =
    playedCardsCount >= 5 || isCompactPortrait ? 'xs' : 'sm';

  // Adapt hand card height smoothly on tighter mobile viewports while preserving >= 38px exposed tap width
  let handCardSizeOverride: MobileHandCardSize | undefined;
  if (isCompactPortrait) {
    handCardSizeOverride = 'sm';
  } else if (density === 'compact') {
    // Only step down 'lg' (<= 18 cards) to 'compact'; 19-28 is already 'compact' and 29+ is already 'sm'
    handCardSizeOverride = handSize <= 18 ? 'compact' : undefined;
  }

  const minPortraitFitTableH = hasMediumAssist ? 404 : 384;
  const allowsFallbackScroll =
    keyboardOpen || viewportWidth < 340 || effectiveTableHeight < minPortraitFitTableH;

  return {
    isMobile: true,
    isCompactLandscape: false,
    isCompactPortrait,
    useHorizontalOpponentPlaque: opponentCount <= 2,
    allowsFallbackScroll,
    density,
    opponentCount,
    isDenseMobileOpponents,
    opponentAvatarSize,
    opponentContainerClass,
    opponentCardClass,
    playedCardSize,
    handCardSizeOverride,
    compactMobileHand: density !== 'normal' || bottomChatOpen,
  };
}

export interface FlatMobileBudgetEstimate {
  density: MobileTableDensity;
  opponentSeatWidthPx: number;
  playedCardsRowWidthPx: number;
  reservedBottomChatHeightPx: number;
  estimatedTotalHeightPx: number;
  fitsWithoutVerticalScroll: boolean;
  hasHorizontalOverflow: boolean;
  allowsFallbackScroll: boolean;
}

/**
 * Estimates exact vertical and horizontal pixel geometry of the flat Card Table on mobile
 * and compact landscape (including collapsed/open bottom chat and docked right chat)
 * so unit tests can mathematically guard against avatar clipping or overflow across 2–6 players.
 */
export function estimateFlatMobileViewportBudget(
  input: MobileTableLayoutInput
): FlatMobileBudgetEstimate {
  const layout = computeMobileTableLayout(input);
  const {
    viewportWidth,
    viewportHeight,
    playedCardsCount,
    handSize,
    hasMediumAssist = false,
    bottomChatOpen = false,
    bottomChatCollapsed = false,
    bottomChatTyping = false,
    keyboardOpen = false,
  } = input;

  const mainHorizontalPadding = layout.isMobile || layout.isCompactLandscape ? 16 : 48;
  const usableWidth = viewportWidth - mainHorizontalPadding;

  const oppGap = layout.opponentCount >= 4 ? 4 : 6;
  const opponentSeatWidthPx =
    layout.opponentCount === 1
      ? Math.min(200, usableWidth)
      : Math.floor((usableWidth - (layout.opponentCount - 1) * oppGap) / layout.opponentCount);

  const playedCardW = layout.isCompactLandscape ? 36 : layout.playedCardSize === 'xs' ? 44 : 56;
  const playedGap = layout.isCompactLandscape || playedCardsCount >= 5 ? 4 : 6;
  const playedCardsRowWidthPx =
    playedCardsCount > 0 ? playedCardsCount * playedCardW + (playedCardsCount - 1) * playedGap : 0;

  // Vertical budget (px) matching CardTableScreen + PlayerHandTray + compact landscape/portrait classes
  const headerH = layout.isCompactLandscape ? 28 : layout.isCompactPortrait ? 40 : 48;
  const mediumBarH = hasMediumAssist ? (layout.isCompactLandscape ? 20 : layout.isCompactPortrait ? 24 : 34) : 0;
  const opponentsH = layout.isCompactLandscape
    ? layout.useHorizontalOpponentPlaque
      ? 28
      : 38
    : layout.isCompactPortrait
      ? layout.useHorizontalOpponentPlaque
        ? 42
        : 56
      : layout.opponentAvatarSize === 'xs'
        ? 72
        : 80;

  const playedCardH = layout.isCompactLandscape ? 42 : layout.playedCardSize === 'xs' ? 64 : 80;
  const centerFeltH = layout.isCompactLandscape
    ? 4 + 17 + (playedCardH + 10 + 12) + 30
    : layout.isCompactPortrait
      ? 20 + (playedCardH + 13) + 36 + 10
      : 22 + 4 + (playedCardH + 18) + 4 + 48 + 22;

  const naturalHandCardH = handSize <= 18 ? 100 : handSize <= 28 ? 90 : 80;
  const effectiveHandCardH = layout.isCompactLandscape
    ? 48
    : layout.isCompactPortrait
      ? 70
      : layout.handCardSizeOverride === 'sm'
        ? 80
        : layout.handCardSizeOverride === 'compact'
          ? Math.min(naturalHandCardH, 90)
          : naturalHandCardH;

  const suitBarH = handSize >= 13 ? (layout.isCompactLandscape ? 21 : layout.isCompactPortrait ? 24 : layout.compactMobileHand ? 26 : 36) : 0;
  const handTrackPadH = layout.isCompactLandscape ? 14 : layout.isCompactPortrait ? 10 : layout.compactMobileHand ? 14 : 24;
  const handContainerPadH = layout.isCompactLandscape ? 4 : layout.isCompactPortrait ? 6 : 12;
  const footerH = layout.isCompactLandscape ? 25 : layout.isCompactPortrait ? 36 : 48;
  const handZoneH = handContainerPadH + suitBarH + handTrackPadH + effectiveHandCardH + footerH;
  const mainVerticalPadAndGaps = layout.isCompactLandscape ? 4 : layout.isCompactPortrait ? 12 : 18;

  const reservedBottomChatHeightPx = !layout.isCompactLandscape && layout.isMobile
    ? bottomChatOpen
      ? computePortraitBottomChatHeightPx(viewportHeight, true, keyboardOpen, bottomChatTyping)
      : bottomChatCollapsed
        ? 44
        : 0
    : 0;

  const estimatedTotalHeightPx =
    headerH +
    mediumBarH +
    opponentsH +
    centerFeltH +
    handZoneH +
    mainVerticalPadAndGaps +
    reservedBottomChatHeightPx;

  const hasHorizontalOverflow =
    opponentSeatWidthPx < 56 || playedCardsRowWidthPx > usableWidth;

  return {
    density: layout.density,
    opponentSeatWidthPx,
    playedCardsRowWidthPx,
    reservedBottomChatHeightPx,
    estimatedTotalHeightPx,
    fitsWithoutVerticalScroll: estimatedTotalHeightPx <= viewportHeight,
    hasHorizontalOverflow,
    allowsFallbackScroll: layout.allowsFallbackScroll,
  };
}

export type SeatBadgeAlignment = 'left' | 'center' | 'right';

/**
 * Computes horizontal alignment for avatar overlay badges (such as "+N CARDS",
 * "CUT!", and Rang Vapas taunts) so edge seats expand inward instead of clipping
 * outside the viewport or horizontal overflow container on narrow mobile screens.
 */
export function getOpponentBadgeAlignment(
  seatIndex: number,
  opponentCount: number
): SeatBadgeAlignment {
  if (opponentCount <= 1) return 'center';
  if (seatIndex <= 0) return 'left';
  if (seatIndex >= opponentCount - 1) return 'right';
  return 'center';
}

export interface EdgeBadgeBoundsEstimate {
  alignment: SeatBadgeAlignment;
  badgeLeftPx: number;
  badgeRightPx: number;
  clippedLeft: boolean;
  clippedRight: boolean;
  withinViewport: boolean;
}

/**
 * Estimates the exact viewport-relative horizontal bounds of an opponent's
 * collection/CUT badge on mobile or desktop so tests can guarantee zero clipping.
 */
export function estimateOpponentBadgeBounds(params: {
  viewportWidth: number;
  opponentCount: number;
  seatIndex: number;
  badgeWidthPx: number;
}): EdgeBadgeBoundsEstimate {
  const { viewportWidth, opponentCount, seatIndex, badgeWidthPx } = params;
  const isMobile = viewportWidth < 640;
  const mainPad = isMobile ? 8 : 20;
  const usableWidth = Math.min(isMobile ? viewportWidth - mainPad * 2 : 1024, viewportWidth - mainPad * 2);
  const rowLeft = (viewportWidth - usableWidth) / 2;
  const gap = isMobile ? (opponentCount >= 4 ? 4 : 6) : 12;
  const seatWidth =
    opponentCount <= 1
      ? Math.min(200, usableWidth)
      : (usableWidth - (opponentCount - 1) * gap) / opponentCount;

  const seatLeft =
    opponentCount <= 1
      ? (viewportWidth - seatWidth) / 2
      : rowLeft + seatIndex * (seatWidth + gap);

  const avatarSize = isMobile ? (opponentCount >= 4 ? 28 : 36) : 40;
  const avatarLeft =
    isMobile && opponentCount >= 3
      ? seatLeft + (seatWidth - avatarSize) / 2
      : seatLeft + 10;
  const avatarRight = avatarLeft + avatarSize;
  const avatarCenter = avatarLeft + avatarSize / 2;

  const alignment = getOpponentBadgeAlignment(seatIndex, opponentCount);
  const edgeOffset = isMobile && opponentCount >= 4 ? 4 : 0;

  let badgeLeftPx: number;
  let badgeRightPx: number;
  if (alignment === 'left') {
    badgeLeftPx = avatarLeft - edgeOffset;
    badgeRightPx = badgeLeftPx + badgeWidthPx;
  } else if (alignment === 'right') {
    badgeRightPx = avatarRight + edgeOffset;
    badgeLeftPx = badgeRightPx - badgeWidthPx;
  } else {
    badgeLeftPx = avatarCenter - badgeWidthPx / 2;
    badgeRightPx = avatarCenter + badgeWidthPx / 2;
  }

  const clippedLeft = badgeLeftPx < mainPad;
  const clippedRight = badgeRightPx > viewportWidth - mainPad;

  return {
    alignment,
    badgeLeftPx,
    badgeRightPx,
    clippedLeft,
    clippedRight,
    withinViewport: !clippedLeft && !clippedRight,
  };
}

