/**
 * Responsive Home Header Navigation Architecture
 *
 * Designed for Tutorial and future non-home-canvas features (Leaderboard, Rewards,
 * Shop, Premium). Play and Public Rooms are intentionally excluded because those
 * primary actions already live directly on the home screen.
 *
 * Rules enforced by this module:
 * 1. Only enabled features with a bound functional handler are surfaced.
 *    Future features stay disabled until implemented (no placeholders, no monetization yet).
 * 2. On mobile viewports (< 768px), inline capacity is 0 so no empty navigation
 *    row is ever rendered; all active items overflow into the hamburger menu.
 * 3. On tablet/desktop viewports, active items fill available inline slots using
 *    compact icons + short labels, and any excess items automatically overflow
 *    into the hamburger menu with zero duplication.
 */

export type HomeNavItemId = 'tutorial' | 'themes' | 'leaderboard' | 'rewards' | 'shop' | 'premium';

export type HomeNavIconKey =
  | 'graduation-cap'
  | 'palette'
  | 'trophy'
  | 'gift'
  | 'shopping-bag'
  | 'crown';

export type HomeNavTone = 'emerald' | 'gold' | 'ivory';

export interface HomeNavItemConfig {
  id: HomeNavItemId;
  /** Short label rendered beside the compact icon in the header bar */
  shortLabel: string;
  /** Full label rendered if the item overflows into the hamburger menu */
  menuLabel: string;
  /** Concise subtitle rendered inside the hamburger menu */
  description: string;
  icon: HomeNavIconKey;
  tone: HomeNavTone;
  /** Only currently functional features are enabled; future features stay hidden until built */
  enabled: boolean;
  /** Lower priority number stays visible inline longer before overflowing into the menu */
  priority: number;
}

export const HOME_NAV_REGISTRY: readonly HomeNavItemConfig[] = [
  {
    id: 'tutorial',
    shortLabel: 'Tutorial',
    menuLabel: 'Tutorial',
    description: 'Guided video & practice',
    icon: 'graduation-cap',
    tone: 'emerald',
    enabled: true,
    priority: 1,
  },
  {
    id: 'themes',
    shortLabel: 'Themes',
    menuLabel: 'Themes',
    description: 'Classic, Midnight & Legacy',
    icon: 'palette',
    tone: 'gold',
    enabled: true,
    priority: 2,
  },
  {
    id: 'leaderboard',
    shortLabel: 'Leaderboard',
    menuLabel: 'Leaderboard',
    description: 'Global 2P–6P competitive rankings',
    icon: 'trophy',
    tone: 'gold',
    enabled: true,
    priority: 3,
  },
  {
    id: 'rewards',
    shortLabel: 'Rewards',
    menuLabel: 'Rewards',
    description: 'Milestones & seasonal unlocks',
    icon: 'gift',
    tone: 'gold',
    enabled: false,
    priority: 4,
  },
  {
    id: 'shop',
    shortLabel: 'Shop',
    menuLabel: 'Shop',
    description: 'Card decks & table themes',
    icon: 'shopping-bag',
    tone: 'ivory',
    enabled: false,
    priority: 5,
  },
  {
    id: 'premium',
    shortLabel: 'Premium',
    menuLabel: 'Premium',
    description: 'Supporter perks & extras',
    icon: 'crown',
    tone: 'gold',
    enabled: false,
    priority: 6,
  },
] as const;

export const MOBILE_NAV_BREAKPOINT_PX = 768;
export const DESKTOP_NAV_BREAKPOINT_PX = 1024;
const RESERVED_HEADER_CHROME_PX = 430;
const ESTIMATED_COMPACT_NAV_ITEM_PX = 104;
const MAX_INLINE_TABLET_ITEMS = 2;
const MAX_INLINE_DESKTOP_ITEMS = 5;

/**
 * Computes how many compact header navigation items can be displayed inline
 * without wrapping or crowding the greeting / utility controls.
 *
 * Returns 0 on mobile (< 768px) so mobile never displays an inline nav row
 * and routes all active items cleanly into the hamburger menu.
 */
export function getInlineNavCapacity(viewportWidth: number, headerWidth?: number): number {
  if (!Number.isFinite(viewportWidth) || viewportWidth < MOBILE_NAV_BREAKPOINT_PX) {
    return 0;
  }

  const effectiveHeaderWidth =
    typeof headerWidth === 'number' && Number.isFinite(headerWidth) && headerWidth > 0
      ? headerWidth
      : Math.min(viewportWidth - 48, 976);

  if (effectiveHeaderWidth < 660) {
    return 0;
  }

  const availableCenterWidth = Math.max(0, effectiveHeaderWidth - RESERVED_HEADER_CHROME_PX);
  const fitCount = Math.floor(availableCenterWidth / ESTIMATED_COMPACT_NAV_ITEM_PX);
  const breakpointCap =
    viewportWidth >= DESKTOP_NAV_BREAKPOINT_PX ? MAX_INLINE_DESKTOP_ITEMS : MAX_INLINE_TABLET_ITEMS;

  return Math.max(1, Math.min(breakpointCap, fitCount));
}

export interface PartitionHomeNavResult {
  /** All currently enabled + functional items in priority order */
  activeItems: HomeNavItemConfig[];
  /** Items displayed inline in the header bar */
  inlineItems: HomeNavItemConfig[];
  /** Items routed into the hamburger menu (strictly disjoint from inlineItems) */
  overflowItems: HomeNavItemConfig[];
}

/**
 * Filters to functional enabled items and partitions them into strictly disjoint
 * inline header items and hamburger overflow items (guaranteeing zero duplicates).
 */
export function partitionHomeNavItems(params: {
  items?: readonly HomeNavItemConfig[];
  availableHandlers: Partial<Record<HomeNavItemId, (() => void) | undefined>>;
  maxInlineItems: number;
}): PartitionHomeNavResult {
  const { items = HOME_NAV_REGISTRY, availableHandlers, maxInlineItems } = params;
  const safeMax = Number.isFinite(maxInlineItems) ? Math.max(0, Math.floor(maxInlineItems)) : 0;

  const activeItems = items
    .filter((item) => item.enabled && typeof availableHandlers[item.id] === 'function')
    .slice()
    .sort((a, b) => a.priority - b.priority);

  const inlineItems = activeItems.slice(0, safeMax);
  const overflowItems = activeItems.slice(safeMax);

  return {
    activeItems,
    inlineItems,
    overflowItems,
  };
}
