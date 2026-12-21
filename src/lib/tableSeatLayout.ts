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
  /** True on 7–12P mobile portrait when effective table height is constrained (e.g. expanded chat on <= 680px screens) */
  isTightExpandedPortrait: boolean;
  /** True on 7–12P desktop when viewport height < 860px so 2 rows of played cards & hand fit without vertical scroll */
  isCompactDesktop: boolean;
  /** True when opponent seats should render as compact horizontal plaques in mobile/landscape */
  useHorizontalOpponentPlaque: boolean;
  /** True only on exceptionally small screens or open portrait keyboard where main needs scroll fallback */
  allowsFallbackScroll: boolean;
  density: MobileTableDensity;
  opponentCount: number;
  /** Number of columns in the opponent grid (equals opponentCount for 2–6P single row; 3–6 for 7–12P two-row grid) */
  opponentGridCols: number;
  /** True when rendering an expanded 7–12 player table */
  isExpandedTable: boolean;
  /** True when Zone 2 played cards wrap cleanly into balanced rows (up to 12 cards) */
  playedCardsWrap: boolean;
  /** True when mobile portrait/landscape played cards use compact expanded-table sizing */
  isMicroPlayedCards: boolean;
  /** True when 4+ opponents are seated on a mobile or compact landscape screen and need compact cards */
  isDenseMobileOpponents: boolean;
  opponentAvatarSize: TableAvatarSize;
  /** Responsive container layout: single flat row on mobile/landscape for 2-6p; 2-row balanced grid for 7-12p; unchanged flex row on sm+ 2-6p desktop */
  opponentContainerClass: string;
  /** Responsive per-seat sizing class: fills mobile grid columns cleanly; unchanged flex sizing on sm+ 2-6p desktop */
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

function getExpandedGridColsClass(cols: number, compactGap: boolean): string {
  const gapClass = compactGap ? 'gap-1' : 'gap-1 sm:gap-2';
  if (cols <= 3) return `grid grid-cols-3 ${gapClass}`;
  if (cols === 4) return `grid grid-cols-4 ${gapClass}`;
  if (cols === 5) return `grid grid-cols-5 ${gapClass}`;
  return `grid grid-cols-6 ${gapClass}`;
}

/**
 * Shared responsive layout model for the flat Card Table across 2–12 players.
 * - 2–6 players: preserves the exact single-row oval/flat geometry across Portrait, Landscape, and Desktop.
 * - 7–12 players: adapts opponents into a stable 2-row balanced grid (3–6 columns), wraps up to
 *   12 played cards cleanly across at most 2 rows, and fits up to 15-card hands without page scroll
 *   wherever viewport dimensions permit (with fallback scroll on ultra-small/keyboard states).
 */
/**
 * Determines whether all played cards (7–12) fit cleanly on ONE horizontal row
 * inside a compact landscape table area of the given available width.
 */
export function shouldUseSingleRowLandscapePlayedCards(
  availableWidthPx: number,
  playedCardsCount: number
): boolean {
  if (playedCardsCount <= 6) return true;
  const innerW = Math.max(0, availableWidthPx - 24);
  const minCardWidthPx = 41;
  const cardGapPx = 3;
  return innerW >= playedCardsCount * minCardWidthPx + (playedCardsCount - 1) * cardGapPx;
}

/**
 * Dynamically scales compact landscape single-row played card dimensions so
 * 7–12 cards use available horizontal space without clipping or overlap.
 */
export function computeCompactLandscapeSingleRowCardSize(
  availableWidthPx: number,
  playedCardsCount: number,
  viewportHeightPx = 390
): { widthPx: number; heightPx: number; gapPx: number } {
  const count = Math.max(1, playedCardsCount);
  const gapPx = count >= 10 ? 3 : 4;
  const innerW = Math.max(200, availableWidthPx - 28);
  const widthFromSpace = Math.floor((innerW - (count - 1) * gapPx) / count);
  const maxW = count <= 6 ? 56 : count <= 9 ? 54 : 52;
  const widthPx = Math.max(40, Math.min(maxW, widthFromSpace));
  const maxH = viewportHeightPx <= 375 ? 42 : viewportHeightPx <= 410 ? 49 : 58;
  const heightPx = Math.max(42, Math.min(maxH, Math.round(widthPx * 1.12)));
  return { widthPx, heightPx, gapPx };
}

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

  const isExpandedTable = totalPlayers >= 7;
  const opponentCount = isExpandedTable
    ? Math.max(6, Math.min(11, totalPlayers - 1))
    : Math.max(1, Math.min(5, totalPlayers - 1));
  const opponentGridCols = isExpandedTable ? Math.ceil(opponentCount / 2) : opponentCount;
  const isCompactLandscape = viewportWidth > viewportHeight && viewportHeight <= 540;
  const isMobile = viewportWidth < 640;

  if (isExpandedTable) {
    if (isCompactLandscape) {
      const oppGap = opponentGridCols >= 4 ? 4 : 6;
      const usableWidth = Math.max(240, viewportWidth - 16);
      const estSeatWidth = Math.floor(
        (usableWidth - (opponentGridCols - 1) * oppGap) / opponentGridCols
      );
      const useHorizontalOpponentPlaque = estSeatWidth >= 102;
      const hasSuitJumpBar = handSize >= 13;
      const fitsSingleRow = shouldUseSingleRowLandscapePlayedCards(viewportWidth, playedCardsCount);
      const playedRows = playedCardsCount >= 7 && !fitsSingleRow ? 2 : 1;
      const playedAreaH = playedRows === 2 ? 92 : 68;
      const opponentsH = useHorizontalOpponentPlaque ? 54 : 62;
      const minLandscapeFitH =
        28 +
        (hasMediumAssist ? 20 : 0) +
        opponentsH +
        (16 + playedAreaH + 34 + 6) +
        (4 + (hasSuitJumpBar ? 20 : 0) + 8 + 42 + 24) +
        4;

      return {
        isMobile,
        isCompactLandscape: true,
        isCompactPortrait: false,
        isTightExpandedPortrait: false,
        isCompactDesktop: false,
        useHorizontalOpponentPlaque,
        allowsFallbackScroll: viewportHeight < minLandscapeFitH || keyboardOpen,
        density: 'ultra',
        opponentCount,
        opponentGridCols,
        isExpandedTable: true,
        playedCardsWrap: true,
        isMicroPlayedCards: true,
        isDenseMobileOpponents: true,
        opponentAvatarSize: 'xs',
        opponentContainerClass: `${getExpandedGridColsClass(opponentGridCols, true)}${
          opponentGridCols === 3 ? ' max-w-[540px] mx-auto' : ''
        }`,
        opponentCardClass: 'min-w-0',
        playedCardSize: 'xs',
        handCardSizeOverride: 'sm',
        compactMobileHand: true,
      };
    }

    if (!isMobile) {
      const usableWidth = Math.max(300, Math.min(1024, viewportWidth - 40));
      const estDesktopSeatWidth = Math.floor(
        (usableWidth - (opponentGridCols - 1) * 8) / opponentGridCols
      );
      const useHorizontalOpponentPlaque = estDesktopSeatWidth >= 126;
      const isCompactDesktop = viewportHeight < 860 || usableWidth < 560;
      const playedRows = playedCardsCount >= 7 ? 2 : 1;
      const playedCardH = isCompactDesktop ? 60 : 70;
      const playedAreaH = playedRows === 2 ? playedCardH * 2 + 44 : playedCardH + 22;
      const handCardSizeOverride: MobileHandCardSize | undefined =
        isCompactDesktop ? 'compact' : undefined;
      const handCardH = isCompactDesktop ? 88 : 112;
      const desktopHandH =
        10 + (handSize >= 13 ? 26 : 0) + 20 + handCardH + 40;
      const opponentsH = useHorizontalOpponentPlaque ? 80 : 96;
      const minDesktopFitH =
        46 +
        (hasMediumAssist ? 30 : 0) +
        opponentsH +
        (26 + playedAreaH + 38 + 20) +
        desktopHandH +
        18;

      return {
        isMobile: false,
        isCompactLandscape: false,
        isCompactPortrait: false,
        isTightExpandedPortrait: false,
        isCompactDesktop,
        useHorizontalOpponentPlaque,
        allowsFallbackScroll: viewportHeight < minDesktopFitH,
        density: 'compact',
        opponentCount,
        opponentGridCols,
        isExpandedTable: true,
        playedCardsWrap: true,
        isMicroPlayedCards: false,
        isDenseMobileOpponents: true,
        opponentAvatarSize: estDesktopSeatWidth < 132 || opponentCount >= 9 ? 'xs' : 'sm',
        opponentContainerClass: getExpandedGridColsClass(opponentGridCols, false),
        opponentCardClass: 'min-w-0',
        playedCardSize: 'sm',
        handCardSizeOverride,
        compactMobileHand: isCompactDesktop,
      };
    }

    // Mobile portrait (< 640px) for 7–12 players
    const reservedChatH = bottomChatOpen
      ? computePortraitBottomChatHeightPx(viewportHeight, true, keyboardOpen, bottomChatTyping)
      : bottomChatCollapsed
        ? 44
        : 0;
    const effectiveTableHeight = Math.max(
      240,
      viewportHeight - reservedChatH - (hasMediumAssist ? 22 : 0)
    );
    const density: MobileTableDensity =
      effectiveTableHeight >= 760 ? 'compact' : 'ultra';
    const isCompactPortrait = true;
    const isTightExpandedPortrait = effectiveTableHeight < 580;
    const hasSuitJumpBar = handSize >= 13;
    const playedRows = playedCardsCount >= 7 ? 2 : 1;
    const opponentsH = isTightExpandedPortrait ? 68 : 78;
    const playedAreaH =
      playedRows === 2
        ? isTightExpandedPortrait
          ? 116
          : 140
        : isTightExpandedPortrait
          ? 60
          : 72;
    const handCardH = isTightExpandedPortrait ? 54 : 70;
    const handFooterH = isTightExpandedPortrait ? 28 : 34;
    const minExpandedPortraitTableH =
      34 +
      opponentsH +
      (18 + playedAreaH + 28 + 6) +
      (4 + (hasSuitJumpBar ? 22 : 0) + 10 + handCardH + handFooterH) +
      6;
    const allowsFallbackScroll =
      keyboardOpen || viewportWidth < 330 || effectiveTableHeight < minExpandedPortraitTableH;

    return {
      isMobile: true,
      isCompactLandscape: false,
      isCompactPortrait,
      isTightExpandedPortrait,
      isCompactDesktop: false,
      useHorizontalOpponentPlaque: false,
      allowsFallbackScroll,
      density,
      opponentCount,
      opponentGridCols,
      isExpandedTable: true,
      playedCardsWrap: true,
      isMicroPlayedCards: true,
      isDenseMobileOpponents: true,
      opponentAvatarSize: 'xs',
      opponentContainerClass: getExpandedGridColsClass(opponentGridCols, true),
      opponentCardClass: 'min-w-0',
      playedCardSize: 'xs',
      handCardSizeOverride: 'sm',
      compactMobileHand: true,
    };
  }

  // ============================================================================
  // 2–6 PLAYERS (100% preserved existing behavior across Desktop, Portrait, Landscape)
  // ============================================================================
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
      isTightExpandedPortrait: false,
      isCompactDesktop: false,
      useHorizontalOpponentPlaque,
      allowsFallbackScroll: viewportHeight < minLandscapeFitH || keyboardOpen,
      density: 'ultra',
      opponentCount,
      opponentGridCols,
      isExpandedTable: false,
      playedCardsWrap: playedCardsCount >= 7,
      isMicroPlayedCards: false,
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
      isTightExpandedPortrait: false,
      isCompactDesktop: false,
      useHorizontalOpponentPlaque: true,
      allowsFallbackScroll: viewportHeight < 500,
      density: 'normal',
      opponentCount,
      opponentGridCols,
      isExpandedTable: false,
      playedCardsWrap: playedCardsCount >= 7,
      isMicroPlayedCards: false,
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
    isTightExpandedPortrait: false,
    isCompactDesktop: false,
    useHorizontalOpponentPlaque: opponentCount <= 2,
    allowsFallbackScroll,
    density,
    opponentCount,
    opponentGridCols,
    isExpandedTable: false,
    playedCardsWrap: playedCardsCount >= 7,
    isMicroPlayedCards: false,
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
 * so unit tests can mathematically guard against avatar clipping or overflow across 2–12 players.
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

  const oppGap = layout.opponentGridCols >= 4 ? 4 : 6;
  const opponentSeatWidthPx =
    layout.opponentGridCols === 1
      ? Math.min(200, usableWidth)
      : Math.floor((usableWidth - (layout.opponentGridCols - 1) * oppGap) / layout.opponentGridCols);

  const playedCardW = layout.isCompactLandscape
    ? layout.isMicroPlayedCards
      ? 32
      : 36
    : layout.isExpandedTable && !layout.isMobile
      ? layout.isCompactDesktop
        ? 50
        : 64
      : layout.isMicroPlayedCards
        ? layout.isTightExpandedPortrait
          ? 36
          : 40
        : layout.playedCardSize === 'xs'
          ? 44
          : 56;
  const playedGap =
    layout.isCompactLandscape || layout.isMicroPlayedCards || layout.isCompactDesktop || playedCardsCount >= 5
      ? 4
      : 8;
  const cardsPerPlayedRow = layout.playedCardsWrap
    ? Math.ceil(playedCardsCount / (playedCardsCount > 6 ? 2 : 1))
    : playedCardsCount;
  const playedCardsRowWidthPx =
    cardsPerPlayedRow > 0 ? cardsPerPlayedRow * playedCardW + (cardsPerPlayedRow - 1) * playedGap : 0;

  // Vertical budget (px) matching CardTableScreen + PlayerHandTray + compact landscape/portrait/expanded classes
  const headerH = layout.isCompactLandscape
    ? layout.isExpandedTable
      ? 26
      : 28
    : layout.isExpandedTable && layout.isMobile
      ? layout.isTightExpandedPortrait
        ? 34
        : 38
      : layout.isCompactPortrait
        ? 40
        : 46;
  const mediumBarH = hasMediumAssist
    ? layout.isCompactLandscape
      ? 20
      : layout.isCompactPortrait
        ? 22
        : 30
    : 0;
  const opponentsH = layout.isExpandedTable
    ? layout.isCompactLandscape
      ? layout.useHorizontalOpponentPlaque
        ? 44
        : 56
      : !layout.isMobile
        ? layout.useHorizontalOpponentPlaque
          ? 80
          : 96
        : layout.isTightExpandedPortrait
          ? 68
          : 78
    : layout.isCompactLandscape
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

  const playedCardH = layout.isCompactLandscape
    ? layout.isMicroPlayedCards
      ? 34
      : 42
    : layout.isExpandedTable && !layout.isMobile
      ? layout.isCompactDesktop
        ? 60
        : 70
      : layout.isMicroPlayedCards
        ? layout.isTightExpandedPortrait
          ? 44
          : 54
        : layout.playedCardSize === 'xs'
          ? 64
          : 80;
  const playedRows = layout.playedCardsWrap && playedCardsCount >= 7 ? 2 : 1;
  const centerFeltH = layout.isExpandedTable
    ? layout.isCompactLandscape
      ? 16 + (playedRows === 2 ? 92 : 50) + 26 + 4
      : !layout.isMobile
        ? 26 + (playedRows === 2 ? playedCardH * 2 + 44 : playedCardH + 22) + 38 + 20
        : (layout.isTightExpandedPortrait ? 18 : 20) +
          (playedRows === 2
            ? layout.isTightExpandedPortrait
              ? 116
              : 140
            : layout.isTightExpandedPortrait
              ? 60
              : 72) +
          (layout.isTightExpandedPortrait ? 28 : 32) +
          (layout.isTightExpandedPortrait ? 6 : 8)
    : layout.isCompactLandscape
      ? 4 + 17 + (playedCardH + 10 + 12) + 30
      : layout.isCompactPortrait
        ? 20 + (playedCardH + 13) + 36 + 10
        : 22 + 4 + (playedCardH + 18) + 4 + 48 + 22;

  const naturalHandCardH = handSize <= 18 ? 100 : handSize <= 28 ? 90 : 80;
  const effectiveHandCardH = layout.isCompactLandscape
    ? layout.isExpandedTable
      ? 42
      : 48
    : layout.isExpandedTable && !layout.isMobile
      ? layout.isCompactDesktop
        ? 88
        : 112
      : layout.isCompactPortrait
        ? layout.isTightExpandedPortrait
          ? 54
          : 70
        : layout.handCardSizeOverride === 'sm'
          ? 80
          : layout.handCardSizeOverride === 'compact'
            ? Math.min(naturalHandCardH, 90)
            : naturalHandCardH;

  // Suit counts & jump navigation are unified inside the local player footer row (no duplicate bar above the hand).
  const suitBarH = 0;
  const handTrackPadH = layout.isCompactLandscape
    ? layout.isExpandedTable
      ? 8
      : 14
    : layout.isExpandedTable && !layout.isMobile
      ? 20
      : layout.isCompactPortrait
        ? 10
        : layout.compactMobileHand
          ? 14
          : 24;
  const handContainerPadH = layout.isCompactLandscape
    ? 4
    : layout.isExpandedTable && !layout.isMobile
      ? 8
      : layout.isCompactPortrait
        ? 4
        : 12;
  const footerH = layout.isCompactLandscape
    ? layout.isExpandedTable
      ? 24
      : 25
    : layout.isExpandedTable && !layout.isMobile
      ? 40
      : layout.isCompactPortrait
        ? layout.isTightExpandedPortrait
          ? 28
          : 34
        : 48;
  const handZoneH = handContainerPadH + suitBarH + handTrackPadH + effectiveHandCardH + footerH;
  const mainVerticalPadAndGaps = layout.isCompactLandscape
    ? 4
    : layout.isExpandedTable && !layout.isMobile
      ? 18
      : layout.isCompactPortrait
        ? layout.isTightExpandedPortrait
          ? 6
          : 8
        : 18;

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

  const minSeatWidth = layout.isExpandedTable ? 48 : 56;
  const hasHorizontalOverflow =
    opponentSeatWidthPx < minSeatWidth || playedCardsRowWidthPx > usableWidth;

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
 * Supports both single-row (2–6P) and balanced 2-row grids (7–12P via `gridCols`).
 */
export function getOpponentBadgeAlignment(
  seatIndex: number,
  opponentCount: number,
  gridCols?: number
): SeatBadgeAlignment {
  if (opponentCount <= 1) return 'center';
  if (typeof gridCols === 'number' && gridCols > 1 && gridCols < opponentCount) {
    const colIndex = seatIndex % gridCols;
    const rowStart = Math.floor(seatIndex / gridCols) * gridCols;
    const colsInThisRow = Math.min(gridCols, opponentCount - rowStart);
    if (colsInThisRow <= 1) return 'center';
    if (colIndex === 0) return 'left';
    if (colIndex >= colsInThisRow - 1) return 'right';
    return 'center';
  }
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
 * collection/CUT badge on mobile or desktop (1-row 2–6P or 2-row 7–12P)
 * so tests can guarantee zero clipping.
 */
export function estimateOpponentBadgeBounds(params: {
  viewportWidth: number;
  opponentCount: number;
  seatIndex: number;
  badgeWidthPx: number;
  gridCols?: number;
}): EdgeBadgeBoundsEstimate {
  const { viewportWidth, opponentCount, seatIndex, badgeWidthPx, gridCols } = params;
  const isMobile = viewportWidth < 640;
  const mainPad = isMobile ? 8 : 20;
  const usableWidth = Math.min(isMobile ? viewportWidth - mainPad * 2 : 1024, viewportWidth - mainPad * 2);
  const effectiveCols =
    typeof gridCols === 'number' && gridCols > 1 && gridCols < opponentCount
      ? gridCols
      : opponentCount;
  const rowLeft = (viewportWidth - usableWidth) / 2;
  const gap = isMobile ? (effectiveCols >= 4 ? 4 : 6) : 12;
  const seatWidth =
    effectiveCols <= 1
      ? Math.min(200, usableWidth)
      : (usableWidth - (effectiveCols - 1) * gap) / effectiveCols;

  const colIndex = effectiveCols === opponentCount ? seatIndex : seatIndex % effectiveCols;
  const seatLeft =
    effectiveCols <= 1
      ? (viewportWidth - seatWidth) / 2
      : rowLeft + colIndex * (seatWidth + gap);

  const avatarSize = isMobile ? (effectiveCols >= 4 ? 28 : 36) : 40;
  const avatarLeft =
    isMobile && effectiveCols >= 3
      ? seatLeft + (seatWidth - avatarSize) / 2
      : seatLeft + 10;
  const avatarRight = avatarLeft + avatarSize;
  const avatarCenter = avatarLeft + avatarSize / 2;

  const alignment = getOpponentBadgeAlignment(seatIndex, opponentCount, gridCols);
  const edgeOffset = 0;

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

