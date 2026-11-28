import type { GameHistoryEntry } from '../server/profileStore';

export type ProfileAccordionSectionId =
  | 'statistics'
  | 'ongoing'
  | 'completed'
  | 'online_history'
  | 'practice_history';

export type ProfileHistorySectionId = 'completed' | 'online_history' | 'practice_history';

export const PROFILE_ACCORDION_ORDER: readonly ProfileAccordionSectionId[] = [
  'statistics',
  'ongoing',
  'completed',
  'online_history',
  'practice_history',
] as const;

export const DEFAULT_EXPANDED_PROFILE_SECTION: ProfileAccordionSectionId = 'statistics';

export const HISTORY_PAGE_SIZE = 10;

export function createInitialHistoryVisibleCounts(
  pageSize: number = HISTORY_PAGE_SIZE
): Record<ProfileHistorySectionId, number> {
  return {
    completed: pageSize,
    online_history: pageSize,
    practice_history: pageSize,
  };
}

/**
 * Single-open accordion transition:
 * - Clicking the currently open section collapses it (returns null).
 * - Clicking any collapsed section expands it and automatically collapses any other open section.
 */
export function toggleProfileAccordionSection(
  current: ProfileAccordionSectionId | null,
  target: ProfileAccordionSectionId
): ProfileAccordionSectionId | null {
  return current === target ? null : target;
}

/**
 * Partitions completed game history into All, Online Competitive, and Practice vs Bots
 * while preserving the exact server-provided chronological order (latest first).
 */
export function partitionCompletedHistory(completedGames: readonly GameHistoryEntry[]): {
  allCompleted: GameHistoryEntry[];
  onlineCompleted: GameHistoryEntry[];
  practiceCompleted: GameHistoryEntry[];
} {
  const allCompleted = [...completedGames];
  const onlineCompleted = allCompleted.filter((entry) => entry.mode === 'online');
  const practiceCompleted = allCompleted.filter((entry) => entry.mode === 'practice_bots');
  return { allCompleted, onlineCompleted, practiceCompleted };
}

export interface PaginatedHistorySlice<T> {
  visibleEntries: T[];
  totalCount: number;
  visibleCount: number;
  remainingCount: number;
  hasMore: boolean;
  nextBatchCount: number;
}

/**
 * Slices a history list to the currently revealed count (defaulting to the latest 10)
 * and computes remaining/next-batch metadata for the Load More button.
 */
export function paginateHistoryEntries<T>(
  entries: readonly T[],
  visibleLimit: number,
  pageSize: number = HISTORY_PAGE_SIZE
): PaginatedHistorySlice<T> {
  const safeLimit = Math.max(0, Math.floor(visibleLimit));
  const visibleEntries = entries.slice(0, safeLimit);
  const totalCount = entries.length;
  const visibleCount = visibleEntries.length;
  const remainingCount = Math.max(0, totalCount - visibleCount);
  const hasMore = remainingCount > 0;
  const nextBatchCount = Math.min(pageSize, remainingCount);

  return {
    visibleEntries,
    totalCount,
    visibleCount,
    remainingCount,
    hasMore,
    nextBatchCount,
  };
}

/**
 * Computes the next visible limit when a user clicks "Load More" (+10 at a time).
 */
export function getNextHistoryVisibleLimit(
  currentVisibleLimit: number,
  totalCount: number,
  pageSize: number = HISTORY_PAGE_SIZE
): number {
  const next = Math.max(pageSize, currentVisibleLimit) + pageSize;
  return Math.min(Math.max(0, totalCount), next);
}
