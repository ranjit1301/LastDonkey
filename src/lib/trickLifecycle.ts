import type {
  Card,
  FailedTrickOutcome,
  GameState,
  TrickOutcome,
  TrickPlay,
} from '../engine/index.ts';
import type { ClientGameStateView, ClientRoomState } from '../server/roomTypes.ts';
import {
  DEFAULT_GAME_SPEED,
  GAME_SPEED_TIMINGS,
  ONLINE_GAME_SPEED,
  ONLINE_GAME_TIMINGS,
  getBotPlayDelayMs,
  getFailedTrickTimelineMs,
  getGameSpeedTimings,
  getReliefAnimationTimelineMs,
  getTrickResolutionDurationMs,
  normalizeGameSpeed,
  type FailedTrickTimelineMs,
  type GameSpeed,
  type GameSpeedTimingProfile,
  type ReliefAnimationTimelineMs,
} from './gameTimings.ts';

export {
  DEFAULT_GAME_SPEED,
  GAME_SPEED_TIMINGS,
  ONLINE_GAME_SPEED,
  ONLINE_GAME_TIMINGS,
  getBotPlayDelayMs,
  getFailedTrickTimelineMs,
  getGameSpeedTimings,
  getReliefAnimationTimelineMs,
  getTrickResolutionDurationMs,
  normalizeGameSpeed,
  type FailedTrickTimelineMs,
  type GameSpeed,
  type GameSpeedTimingProfile,
  type ReliefAnimationTimelineMs,
};

/** Default (Normal / synchronized online) delay before each bot plays a card (ms). */
export const BOT_PLAY_DELAY_MS = ONLINE_GAME_TIMINGS.botDelayMs;

/** Default (Normal / synchronized online) visibility window for successful trick cards (ms). */
export const TRICK_SUCCESS_DISPLAY_MS = ONLINE_GAME_TIMINGS.trickSuccessMs;

/** Default (Normal / synchronized online) visibility window for failed (cut / Rang Vapas) trick cards (ms). */
export const TRICK_FAILED_DISPLAY_MS = ONLINE_GAME_TIMINGS.trickFailedMs;

/** Returns the exact trick visibility duration in ms for a trick outcome and game speed. */
export function getTrickDisplayDurationMs(
  isFailed: boolean,
  speed: GameSpeed = DEFAULT_GAME_SPEED
): number {
  return getTrickResolutionDurationMs(isFailed, speed);
}

/** Legacy default auto-dismiss timeout when an explicit outcome duration is not provided (ms). */
export const TRICK_NOTIFICATION_DURATION_MS = TRICK_SUCCESS_DISPLAY_MS;

/** Default (Normal / synchronized online) failed-trick visual effect duration (ms). */
export const FAILED_TRICK_EFFECT_DURATION_MS = TRICK_FAILED_DISPLAY_MS;

/**
 * Default (Normal / synchronized online) visual highlight timeline for failed tricks.
 * For speed-scaled local timelines, use `getFailedTrickTimelineMs(durationMs)`.
 */
export const FAILED_TRICK_TIMELINE_MS: FailedTrickTimelineMs = getFailedTrickTimelineMs(
  FAILED_TRICK_EFFECT_DURATION_MS
);

export type FailedTrickVisualStage =
  | 'idle'
  | 'cut_highlight'
  | 'gather'
  | 'fly'
  | 'collect_impact';

export interface FailedTrickVisualSnapshot {
  gameId: string;
  trickId: string;
  trickNumber: number;
  ledSuit: FailedTrickOutcome['ledSuit'];
  /** Exact cards played in this failed trick ONLY (immutable snapshot, never mutates game state). */
  plays: readonly TrickPlay[];
  cuttingCard: Card;
  cutterId: string;
  cutterName: string;
  collectorId: string;
  collectorName: string;
  collectedCount: number;
  outcome: FailedTrickOutcome;
}

export interface ActiveTrickNotification {
  gameId: string;
  trickId: string;
  trickNumber: number;
  outcome: TrickOutcome;
  /** Monotonic token ensuring an older timer can never dismiss a newer notification. */
  token: number;
  /** Timestamp when this notification was activated. */
  shownAtMs: number;
  /** Auto-dismiss duration in ms (2500ms). */
  durationMs: number;
}

export interface TrickNotificationControllerState {
  gameId: string | null;
  active: ActiveTrickNotification | null;
  highestTrickNumberSeen: number;
  seenTrickIds: readonly string[];
  nextToken: number;
}

export const INITIAL_TRICK_NOTIFICATION_STATE: TrickNotificationControllerState = {
  gameId: null,
  active: null,
  highestTrickNumberSeen: 0,
  seenTrickIds: [],
  nextToken: 1,
};

/**
 * Builds a unique, collision-free identifier scoped to both the game/match ID
 * and the specific trick outcome.
 */
export function buildTrickEventId(
  gameId: string,
  outcome: Pick<TrickOutcome, 'trickNumber' | 'type' | 'plays'>
): string {
  const safeGameId = gameId.trim() || 'default-game';
  const lastCardId = outcome.plays[outcome.plays.length - 1]?.card.id ?? 'none';
  return `${safeGameId}:trick:${outcome.trickNumber}:${outcome.type}:${outcome.plays.length}:${lastCardId}`;
}

/**
 * Authoritatively extracts the cutter, cutting card, collector, collected card count,
 * and played-card snapshot strictly from the engine's FailedTrickOutcome.
 * Never infers cutter or collector from seat index, turn order, or animation order.
 */
export function extractFailedTrickSnapshot(
  gameId: string,
  outcome: FailedTrickOutcome,
  players: ReadonlyArray<{ id: string; name: string }>
): FailedTrickVisualSnapshot {
  const cutterId = outcome.offSuitPlay.playerId;
  const collectorId = outcome.collectorId;
  const cutterName = players.find((p) => p.id === cutterId)?.name ?? 'Player';
  const collectorName = players.find((p) => p.id === collectorId)?.name ?? 'Player';

  return {
    gameId,
    trickId: buildTrickEventId(gameId, outcome),
    trickNumber: outcome.trickNumber,
    ledSuit: outcome.ledSuit,
    plays: outcome.plays.map((tp) => ({
      playerId: tp.playerId,
      order: tp.order,
      card: { ...tp.card },
    })),
    cuttingCard: { ...outcome.offSuitPlay.card },
    cutterId,
    cutterName,
    collectorId,
    collectorName,
    collectedCount: outcome.collectedCards.length,
    outcome,
  };
}

export interface ReconcileTrickNotificationInput {
  gameId: string | null;
  gameState: Pick<GameState | ClientGameStateView, 'phase' | 'currentTrick' | 'lastOutcome'> | null;
  nowMs?: number;
  /**
   * When true (e.g., immediately after reconnecting to an ongoing room),
   * marks any existing historical trick outcome as already seen without
   * replaying its notification banner.
   */
  suppressReplay?: boolean;
  durationMs?: number;
}

export interface ReconcileTrickNotificationResult {
  state: TrickNotificationControllerState;
  /** True when a brand-new notification became active and needs a fresh auto-dismiss timer. */
  activatedNewNotification: boolean;
  /** True when a previously active notification was cleared (e.g. new trick started, restart, exit). */
  clearedPreviousNotification: boolean;
}

const MAX_SEEN_TRICK_IDS = 120;

function appendSeenTrickId(seen: readonly string[], trickId: string): readonly string[] {
  if (seen.includes(trickId)) return seen;
  const next = [...seen, trickId];
  return next.length > MAX_SEEN_TRICK_IDS ? next.slice(next.length - MAX_SEEN_TRICK_IDS) : next;
}

/**
 * Pure, deterministic state transition for the trick result notification lifecycle.
 *
 * Guarantees:
 * - Resets completely on gameId change (restart, rematch, room switch) or null gameState (room exit).
 * - Immediately dismisses any active notification when the game finishes (`phase === 'finished'`).
 * - Immediately dismisses the previous trick notification the instant a new trick starts
 *   (`phase === 'playing'` with `currentTrick.trickNumber > active.trickNumber` or `plays.length > 0`).
 * - Never resurrects outdated notifications from delayed/duplicate state snapshots.
 * - Never replays historical notifications on reconnect (`suppressReplay === true`).
 * - Assigns a fresh monotonic `token` to every activated notification so stale timers cannot dismiss newer ones.
 */
export function reconcileTrickNotification(
  prev: TrickNotificationControllerState,
  input: ReconcileTrickNotificationInput
): ReconcileTrickNotificationResult {
  const {
    gameId,
    gameState,
    nowMs = Date.now(),
    suppressReplay = false,
    durationMs,
  } = input;

  // Room exit or no active game -> full reset
  if (!gameId || !gameState) {
    const hadActive = prev.active !== null;
    if (prev.gameId === null && !hadActive && prev.seenTrickIds.length === 0) {
      return {
        state: prev,
        activatedNewNotification: false,
        clearedPreviousNotification: false,
      };
    }
    return {
      state: {
        gameId: null,
        active: null,
        highestTrickNumberSeen: 0,
        seenTrickIds: [],
        nextToken: prev.nextToken + 1,
      },
      activatedNewNotification: false,
      clearedPreviousNotification: hadActive,
    };
  }

  // New match / restart / rematch -> reset per-game tracking completely
  let working: TrickNotificationControllerState = prev;
  let clearedBecauseReset = false;
  if (prev.gameId !== gameId) {
    clearedBecauseReset = prev.active !== null;
    working = {
      gameId,
      active: null,
      highestTrickNumberSeen: 0,
      seenTrickIds: [],
      nextToken: prev.nextToken + 1,
    };
  }

  // Game completed -> clear transient trick notification cleanly
  if (gameState.phase === 'finished') {
    const hadActive = working.active !== null;
    const finalTrickNum = Math.max(
      working.highestTrickNumberSeen,
      gameState.lastOutcome?.trickNumber ?? 0,
      gameState.currentTrick.trickNumber
    );
    const nextSeen = gameState.lastOutcome
      ? appendSeenTrickId(working.seenTrickIds, buildTrickEventId(gameId, gameState.lastOutcome))
      : working.seenTrickIds;

    return {
      state: {
        ...working,
        active: null,
        highestTrickNumberSeen: finalTrickNum,
        seenTrickIds: nextSeen,
      },
      activatedNewNotification: false,
      clearedPreviousNotification: clearedBecauseReset || hadActive,
    };
  }

  // Playing phase (new trick started or card played in next trick) -> IMMEDIATELY dismiss prior trick notification!
  if (gameState.phase === 'playing') {
    const currentTrickNum = gameState.currentTrick.trickNumber;
    const highestTrickNumberSeen = Math.max(working.highestTrickNumberSeen, currentTrickNum);
    const hadActive = working.active !== null;
    const nextSeen = gameState.lastOutcome
      ? appendSeenTrickId(working.seenTrickIds, buildTrickEventId(gameId, gameState.lastOutcome))
      : working.seenTrickIds;

    if (!hadActive && highestTrickNumberSeen === working.highestTrickNumberSeen && nextSeen === working.seenTrickIds) {
      return {
        state: working,
        activatedNewNotification: false,
        clearedPreviousNotification: clearedBecauseReset,
      };
    }

    return {
      state: {
        ...working,
        active: null,
        highestTrickNumberSeen,
        seenTrickIds: nextSeen,
      },
      activatedNewNotification: false,
      clearedPreviousNotification: clearedBecauseReset || hadActive,
    };
  }

  // phase === 'trick_result'
  const outcome = gameState.lastOutcome;
  if (!outcome) {
    const hadActive = working.active !== null;
    return {
      state: { ...working, active: null },
      activatedNewNotification: false,
      clearedPreviousNotification: clearedBecauseReset || hadActive,
    };
  }

  const trickId = buildTrickEventId(gameId, outcome);

  // If this exact notification is already currently active, keep it untouched (no duplicate timer reset)
  if (working.active && working.active.trickId === trickId) {
    return {
      state: working,
      activatedNewNotification: false,
      clearedPreviousNotification: clearedBecauseReset,
    };
  }

  // Reject stale/outdated trick outcomes from an earlier trick or already-dismissed trick
  if (
    outcome.trickNumber < working.highestTrickNumberSeen ||
    working.seenTrickIds.includes(trickId)
  ) {
    return {
      state: working,
      activatedNewNotification: false,
      clearedPreviousNotification: clearedBecauseReset,
    };
  }

  const nextSeen = appendSeenTrickId(working.seenTrickIds, trickId);
  const nextHighest = Math.max(working.highestTrickNumberSeen, outcome.trickNumber);

  // Reconnect suppression: record as seen so it never pops up or replays, without showing banner
  if (suppressReplay) {
    const hadActive = working.active !== null;
    return {
      state: {
        ...working,
        active: null,
        highestTrickNumberSeen: nextHighest,
        seenTrickIds: nextSeen,
      },
      activatedNewNotification: false,
      clearedPreviousNotification: clearedBecauseReset || hadActive,
    };
  }

  // Activate brand-new notification with fresh monotonic token
  const token = working.nextToken;
  const hadPreviousActive = working.active !== null;

  const resolvedDurationMs = durationMs ?? getTrickDisplayDurationMs(outcome.type === 'failed');

  return {
    state: {
      gameId,
      active: {
        gameId,
        trickId,
        trickNumber: outcome.trickNumber,
        outcome,
        token,
        shownAtMs: nowMs,
        durationMs: resolvedDurationMs,
      },
      highestTrickNumberSeen: nextHighest,
      seenTrickIds: nextSeen,
      nextToken: token + 1,
    },
    activatedNewNotification: true,
    clearedPreviousNotification: clearedBecauseReset || hadPreviousActive,
  };
}

/**
 * Dismisses the active notification ONLY if its token matches the firing timer's token.
 * Prevents a stale timer from accidentally dismissing a newer notification.
 */
export function dismissTrickNotificationByToken(
  state: TrickNotificationControllerState,
  token: number
): TrickNotificationControllerState {
  if (!state.active || state.active.token !== token) {
    return state;
  }
  return {
    ...state,
    active: null,
  };
}

/**
 * Immediately clears the active notification (e.g. manual tap-to-continue or unmount).
 */
export function clearActiveTrickNotification(
  state: TrickNotificationControllerState
): TrickNotificationControllerState {
  if (!state.active) return state;
  return {
    ...state,
    active: null,
  };
}

/**
 * Authoritative client-side multiplayer packet freshness guard.
 * Rejects delayed, stale, or out-of-order `room_state` updates so an old trick
 * notification or earlier game phase can never resurrect after a newer trick begins.
 */
export function shouldAcceptRoomStateUpdate(
  prevRoom: ClientRoomState | null,
  nextRoom: ClientRoomState,
  options: { isReconnectSnapshot?: boolean } = {}
): boolean {
  if (!prevRoom) return true;
  if (prevRoom.roomCode !== nextRoom.roomCode) return true;

  // Room recreated or server restarted with the same roomCode -> stateVersion starts fresh from 1
  if (
    typeof prevRoom.createdAt === 'number' &&
    typeof nextRoom.createdAt === 'number' &&
    prevRoom.createdAt !== nextRoom.createdAt
  ) {
    return true;
  }

  // Within the same room instance (same roomCode & createdAt), stateVersion is strictly monotonic
  // across waiting -> playing -> finished -> rematch (new matchId).
  const prevVer = prevRoom.stateVersion;
  const nextVer = nextRoom.stateVersion;
  if (typeof prevVer === 'number' && typeof nextVer === 'number') {
    if (nextVer < prevVer) {
      // Allow explicit reconnect snapshot ONLY if server transitioned to a brand-new match/restart
      // (e.g. server restarted in the same millisecond with a new matchId)
      if (
        options.isReconnectSnapshot &&
        prevRoom.matchId !== nextRoom.matchId &&
        nextRoom.matchId !== null
      ) {
        return true;
      }
      return false;
    }
    if (nextVer === prevVer && !options.isReconnectSnapshot) {
      // Exact duplicate packet (already applied)
      return false;
    }
    return true;
  }

  // Fallback monotonic progression check when stateVersion is absent (e.g. legacy mock snapshots)
  const prevMatchId = prevRoom.matchId;
  const nextMatchId = nextRoom.matchId;
  if (
    prevMatchId &&
    nextMatchId &&
    prevMatchId === nextMatchId &&
    prevRoom.gameState &&
    nextRoom.gameState
  ) {
    const prevGs = prevRoom.gameState;
    const nextGs = nextRoom.gameState;

    // Never regress from finished back to an active phase within the same matchId
    if (prevGs.phase === 'finished' && nextGs.phase !== 'finished') {
      return false;
    }
    // Never regress to an earlier trick number within the same matchId
    if (nextGs.currentTrick.trickNumber < prevGs.currentTrick.trickNumber) {
      return false;
    }
    // Within the same trickNumber:
    if (nextGs.currentTrick.trickNumber === prevGs.currentTrick.trickNumber) {
      // Never regress from trick_result back to playing in the same trickNumber
      if (prevGs.phase === 'trick_result' && nextGs.phase === 'playing') {
        return false;
      }
      // Never regress play count within the same trickNumber
      if (nextGs.currentTrick.plays.length < prevGs.currentTrick.plays.length) {
        return false;
      }
    }
  }

  return true;
}

/**
 * Deduplicates trick audio & haptic cues per unique (gameId + trickId) so rapid re-renders,
 * duplicate multiplayer packets, or reconnections never replay historical sounds or vibrations.
 */
export class TrickFeedbackGate {
  private lastGameId: string | null = null;
  private consumedKeys = new Set<string>();

  reset(gameId: string | null = null): void {
    this.lastGameId = gameId;
    this.consumedKeys.clear();
  }

  /**
   * Marks a trick event as already seen without playing sound/haptics (used on reconnect).
   */
  markSeen(gameId: string, trickId: string): void {
    if (this.lastGameId !== gameId) {
      this.reset(gameId);
    }
    this.consumedKeys.add(trickId);
  }

  /**
   * Returns true ONLY on the first live observation of `(gameId, trickId)`.
   * Subsequent calls for the same trickId return false.
   */
  consume(gameId: string, trickId: string, suppressReplay = false): boolean {
    if (this.lastGameId !== gameId) {
      this.reset(gameId);
    }
    if (this.consumedKeys.has(trickId)) {
      return false;
    }
    this.consumedKeys.add(trickId);
    if (this.consumedKeys.size > MAX_SEEN_TRICK_IDS) {
      const oldest = this.consumedKeys.values().next().value;
      if (oldest) this.consumedKeys.delete(oldest);
    }
    return !suppressReplay;
  }
}

/**
 * Computes concise, readable copy for a trick result notification.
 */
export interface FormattedTrickNotificationCopy {
  isFailed: boolean;
  title: string;
  primaryLine: string;
  secondaryLine: string | null;
  cutterName: string | null;
  cuttingCard: Card | null;
  collectorName: string | null;
  cardCount: number;
}

export function formatTrickNotificationCopy(
  outcome: TrickOutcome,
  players: ReadonlyArray<{ id: string; name: string }>
): FormattedTrickNotificationCopy {
  const findName = (id: string) => players.find((p) => p.id === id)?.name ?? 'Player';

  if (outcome.type === 'failed') {
    const cutterName = findName(outcome.offSuitPlay.playerId);
    const collectorName = findName(outcome.collectorId);
    const count = outcome.collectedCards.length;
    return {
      isFailed: true,
      title: 'RANG VAPAS!',
      primaryLine: `${cutterName} cut with`,
      secondaryLine: `${collectorName} collects ${count} ${count === 1 ? 'card' : 'cards'}.`,
      cutterName,
      cuttingCard: outcome.offSuitPlay.card,
      collectorName,
      cardCount: count,
    };
  }

  const discardedCount = outcome.removedCards.length;
  return {
    isFailed: false,
    title: 'Successful Trick',
    primaryLine: `${discardedCount} ${discardedCount === 1 ? 'card' : 'cards'} discarded.`,
    secondaryLine: null,
    cutterName: null,
    cuttingCard: null,
    collectorName: null,
    cardCount: discardedCount,
  };
}
