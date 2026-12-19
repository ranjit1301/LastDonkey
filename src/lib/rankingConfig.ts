/**
 * Centralized, Configurable Ranking Points & Leaderboard Rules
 *
 * Single source of truth used by:
 * 1. Server-side authoritative scoring & leaderboard aggregation (`src/server/leaderboardService.ts`)
 * 2. Client-side "How Points Work" modal (`src/components/HowPointsWorkModal.tsx`)
 * 3. Automated tests verifying scoring accuracy, shared safe ranks, and doc-to-engine sync
 *
 * Ranking points have zero monetary value and exist purely for friendly competition.
 */

export type RankedPlayerCount = 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12;
export type DeckMode = 'single' | 'double';
export type LeaderboardPeriod = 'weekly' | 'monthly' | 'all_time';

export const SINGLE_DECK_PLAYER_COUNTS: readonly RankedPlayerCount[] = [2, 3, 4, 5, 6] as const;
export const DOUBLE_DECK_PLAYER_COUNTS: readonly RankedPlayerCount[] = [
  7, 8, 9, 10, 11, 12,
] as const;
export const RANKED_PLAYER_COUNTS: readonly RankedPlayerCount[] = [
  ...SINGLE_DECK_PLAYER_COUNTS,
  ...DOUBLE_DECK_PLAYER_COUNTS,
] as const;
export const LEADERBOARD_PERIODS: readonly LeaderboardPeriod[] = [
  'weekly',
  'monthly',
  'all_time',
] as const;

export function getDeckModeForPlayerCount(playerCount: number): DeckMode {
  return playerCount >= 7 ? 'double' : 'single';
}

export interface PlayerCountScoringRule {
  playerCount: RankedPlayerCount;
  /** Map of competition Safe finish rank (1 .. playerCount - 1) -> points awarded */
  safeRankPoints: Readonly<Record<number, number>>;
  /** Points applied to the Last Donkey finisher */
  donkeyPoints: number;
}

export interface RankingPolicyConfig {
  /** Minimum number of verified registered human players required at match start for a public game to be ranked */
  minRegisteredPlayersForRanked: number;
  /** Whether bot-filled seats at match start are permitted in ranked matches */
  allowBotsAtRankedStart: boolean;
  /** Points penalty applied when a player is removed for abandonment (e.g., 3 consecutive missed turns or mid-match forfeit) in a ranked game */
  abandonmentPenaltyPoints: number;
  /** Whether temporary disconnect followed by successful reconnect incurs a penalty */
  temporaryDisconnectPenalty: number;
  /** Rolling window (ms) for anti-collusion repeated-opponent checks */
  collusionWindowMs: number;
  /** Maximum ranked matches between the exact same pair of registered players within the rolling window before flagging for collusion guard */
  maxRankedMatchesPerPairInWindow: number;
  /** Scoring matrix per original starting player count (2P–12P) */
  scoringMatrix: Readonly<Record<RankedPlayerCount, PlayerCountScoringRule>>;
}

export const RANKING_POLICY: RankingPolicyConfig = {
  minRegisteredPlayersForRanked: 2,
  allowBotsAtRankedStart: false,
  abandonmentPenaltyPoints: -10,
  temporaryDisconnectPenalty: 0,
  collusionWindowMs: 24 * 60 * 60 * 1000, // 24 hours
  maxRankedMatchesPerPairInWindow: 12,
  scoringMatrix: {
    2: {
      playerCount: 2,
      safeRankPoints: { 1: 10 },
      donkeyPoints: -10,
    },
    3: {
      playerCount: 3,
      safeRankPoints: { 1: 10, 2: 5 },
      donkeyPoints: -10,
    },
    4: {
      playerCount: 4,
      safeRankPoints: { 1: 10, 2: 7, 3: 4 },
      donkeyPoints: -10,
    },
    5: {
      playerCount: 5,
      safeRankPoints: { 1: 10, 2: 8, 3: 5, 4: 3 },
      donkeyPoints: -10,
    },
    6: {
      playerCount: 6,
      safeRankPoints: { 1: 10, 2: 8, 3: 6, 4: 4, 5: 2 },
      donkeyPoints: -10,
    },
    7: {
      playerCount: 7,
      safeRankPoints: { 1: 12, 2: 10, 3: 8, 4: 6, 5: 4, 6: 2 },
      donkeyPoints: -10,
    },
    8: {
      playerCount: 8,
      safeRankPoints: { 1: 12, 2: 10, 3: 8, 4: 6, 5: 5, 6: 3, 7: 2 },
      donkeyPoints: -10,
    },
    9: {
      playerCount: 9,
      safeRankPoints: { 1: 13, 2: 11, 3: 9, 4: 8, 5: 6, 6: 5, 7: 3, 8: 2 },
      donkeyPoints: -10,
    },
    10: {
      playerCount: 10,
      safeRankPoints: { 1: 14, 2: 12, 3: 10, 4: 8, 5: 7, 6: 5, 7: 4, 8: 3, 9: 2 },
      donkeyPoints: -10,
    },
    11: {
      playerCount: 11,
      safeRankPoints: { 1: 14, 2: 12, 3: 11, 4: 9, 5: 8, 6: 6, 7: 5, 8: 4, 9: 3, 10: 2 },
      donkeyPoints: -10,
    },
    12: {
      playerCount: 12,
      safeRankPoints: { 1: 15, 2: 13, 3: 12, 4: 10, 5: 9, 6: 8, 7: 6, 8: 5, 9: 4, 10: 3, 11: 2 },
      donkeyPoints: -10,
    },
  },
} as const;

export function isRankedPlayerCount(value: number): value is RankedPlayerCount {
  return Number.isInteger(value) && value >= 2 && value <= 12;
}

export function getScoringRuleForPlayerCount(playerCount: number): PlayerCountScoringRule | null {
  if (!isRankedPlayerCount(playerCount)) return null;
  return RANKING_POLICY.scoringMatrix[playerCount];
}

/**
 * Resolves the exact points awarded for a Safe rank in a given player-count category.
 * Shared safe ranks (e.g., two players finishing simultaneously at rank #1) receive
 * the exact same points for that rank.
 */
export function getPointsForSafeRank(
  playerCount: RankedPlayerCount,
  safeRank: number,
  policy: RankingPolicyConfig = RANKING_POLICY
): number {
  const rule = policy.scoringMatrix[playerCount];
  const clampedRank = Math.max(1, Math.min(playerCount - 1, Math.floor(safeRank)));
  return rule.safeRankPoints[clampedRank] ?? 0;
}

export function getPointsForDonkey(
  playerCount: RankedPlayerCount,
  policy: RankingPolicyConfig = RANKING_POLICY
): number {
  return policy.scoringMatrix[playerCount].donkeyPoints;
}

export function formatSignedPoints(points: number): string {
  if (points > 0) return `+${points}`;
  return String(points);
}

/**
 * ISO-8601 UTC week key (Monday 00:00:00 UTC reset), e.g. "2026-W50".
 */
export function getWeeklyPeriodKey(timestampMs: number = Date.now()): string {
  const date = new Date(timestampMs);
  const utc = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  // ISO week date: Thursday in current week determines the ISO year.
  const dayNum = utc.getUTCDay() || 7; // Mon=1 .. Sun=7
  utc.setUTCDate(utc.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(utc.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((utc.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
  return `${utc.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

/**
 * UTC calendar month key (1st of month 00:00:00 UTC reset), e.g. "2026-12".
 */
export function getMonthlyPeriodKey(timestampMs: number = Date.now()): string {
  const date = new Date(timestampMs);
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
}

export const ALL_TIME_PERIOD_KEY = 'all_time';

export function getPeriodKeyForFilter(
  period: LeaderboardPeriod,
  timestampMs: number = Date.now()
): string {
  if (period === 'weekly') return getWeeklyPeriodKey(timestampMs);
  if (period === 'monthly') return getMonthlyPeriodKey(timestampMs);
  return ALL_TIME_PERIOD_KEY;
}

export interface RankedParticipantOutcomeInput {
  seatPlayerId: string;
  profilePlayerId: string | null;
  isVerifiedRegistered: boolean;
  isBot: boolean;
  finishOrder: number | null;
  isDonkey: boolean;
  /** True when the player was removed due to 3 consecutive missed turns or mid-match forfeit */
  removedForAbandonment: boolean;
}

export interface CalculatedParticipantAward {
  seatPlayerId: string;
  profilePlayerId: string;
  playerCountCategory: RankedPlayerCount;
  finishRank: number | null;
  finishLabel: string;
  isSafe: boolean;
  isDonkey: boolean;
  isAbandonmentPenalty: boolean;
  pointsDelta: number;
}

/**
 * Pure server-side ranking calculation for a single completed ranked match.
 * - Guests and bots are excluded (no points, no leaderboard entry).
 * - Safe finishers (including shared safe ranks) receive exact matrix points for their rank.
 * - The Last Donkey receives `donkeyPoints` (-10).
 * - Players removed for abandonment (3 missed turns / forfeit) receive `abandonmentPenaltyPoints` (-10).
 * - Players who temporarily disconnected and reconnected without being removed suffer zero extra penalty.
 */
export function calculateMatchRankingAwards(params: {
  playerCountCategory: RankedPlayerCount;
  participants: readonly RankedParticipantOutcomeInput[];
  policy?: RankingPolicyConfig;
}): CalculatedParticipantAward[] {
  const { playerCountCategory, participants, policy = RANKING_POLICY } = params;
  const awards: CalculatedParticipantAward[] = [];

  for (const p of participants) {
    if (p.isBot || !p.isVerifiedRegistered || !p.profilePlayerId) {
      continue;
    }

    if (p.isDonkey) {
      awards.push({
        seatPlayerId: p.seatPlayerId,
        profilePlayerId: p.profilePlayerId,
        playerCountCategory,
        finishRank: null,
        finishLabel: 'Last Donkey',
        isSafe: false,
        isDonkey: true,
        isAbandonmentPenalty: p.removedForAbandonment,
        pointsDelta: getPointsForDonkey(playerCountCategory, policy),
      });
      continue;
    }

    if (p.removedForAbandonment) {
      awards.push({
        seatPlayerId: p.seatPlayerId,
        profilePlayerId: p.profilePlayerId,
        playerCountCategory,
        finishRank: null,
        finishLabel: 'Abandoned (Removed)',
        isSafe: false,
        isDonkey: false,
        isAbandonmentPenalty: true,
        pointsDelta: policy.abandonmentPenaltyPoints,
      });
      continue;
    }

    if (typeof p.finishOrder === 'number' && p.finishOrder >= 1) {
      const pointsDelta = getPointsForSafeRank(playerCountCategory, p.finishOrder, policy);
      awards.push({
        seatPlayerId: p.seatPlayerId,
        profilePlayerId: p.profilePlayerId,
        playerCountCategory,
        finishRank: p.finishOrder,
        finishLabel: `Safe #${p.finishOrder}`,
        isSafe: true,
        isDonkey: false,
        isAbandonmentPenalty: false,
        pointsDelta,
      });
    }
  }

  return awards;
}

export interface LeaderboardSortableRow {
  playerId: string;
  points: number;
  gamesPlayed: number;
  safeFinishes: number;
  donkeyFinishes: number;
  updatedAt: number;
}

/**
 * Deterministic tie-breaking comparator for leaderboard rankings:
 * 1. Higher Ranking Points
 * 2. Higher Safe %
 * 3. Lower Donkey %
 * 4. More Eligible Games Played
 * 5. Earlier/Most-Recent Activity (higher updatedAt)
 * 6. Stable Player ID lexicographical order
 */
export function compareLeaderboardRows(
  a: LeaderboardSortableRow,
  b: LeaderboardSortableRow
): number {
  if (b.points !== a.points) return b.points - a.points;

  const safePctA = a.gamesPlayed > 0 ? a.safeFinishes / a.gamesPlayed : 0;
  const safePctB = b.gamesPlayed > 0 ? b.safeFinishes / b.gamesPlayed : 0;
  if (Math.abs(safePctB - safePctA) > 1e-9) return safePctB - safePctA;

  const donkeyPctA = a.gamesPlayed > 0 ? a.donkeyFinishes / a.gamesPlayed : 0;
  const donkeyPctB = b.gamesPlayed > 0 ? b.donkeyFinishes / b.gamesPlayed : 0;
  if (Math.abs(donkeyPctA - donkeyPctB) > 1e-9) return donkeyPctA - donkeyPctB;

  if (b.gamesPlayed !== a.gamesPlayed) return b.gamesPlayed - a.gamesPlayed;
  if (b.updatedAt !== a.updatedAt) return b.updatedAt - a.updatedAt;
  return a.playerId.localeCompare(b.playerId);
}

export const TIE_BREAKING_RULES_SUMMARY: readonly string[] = [
  'Higher total Ranking Points ranks higher.',
  'If tied on points, higher Safe Finish % ranks higher.',
  'If still tied, lower Donkey % ranks higher.',
  'If still tied, more eligible ranked games played ranks higher.',
] as const;

export const PERIOD_WINDOW_EXPLANATIONS: Readonly<Record<LeaderboardPeriod, string>> = {
  weekly: 'Resets every Monday at 00:00 UTC (ISO calendar week). Does not affect All Time totals.',
  monthly: 'Resets on the 1st of each month at 00:00 UTC. Does not affect All Time totals.',
  all_time: 'Permanent cumulative ranking points across all verified ranked matches.',
} as const;
