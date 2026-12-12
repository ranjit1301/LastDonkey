export type GameSpeed = 'relaxed' | 'normal' | 'fast';

export interface GameSpeedTimingProfile {
  /** Delay before each bot plays a card (ms). */
  readonly botDelayMs: number;
  /** Duration successful trick cards remain visible before the next trick begins (ms). */
  readonly trickSuccessMs: number;
  /** Duration failed (cut / Rang Vapas) trick cards remain visible before the next trick begins (ms). */
  readonly trickFailedMs: number;
}

export const DEFAULT_GAME_SPEED: GameSpeed = 'normal';

/**
 * Centralized game speed timing configuration shared by client (Practice & Pass & Play)
 * and server (Public & Private online rooms).
 */
export const GAME_SPEED_TIMINGS: Readonly<Record<GameSpeed, GameSpeedTimingProfile>> = {
  fast: {
    botDelayMs: 400,
    trickSuccessMs: 850,
    trickFailedMs: 1500,
  },
  normal: {
    botDelayMs: 750,
    trickSuccessMs: 1350,
    trickFailedMs: 2500,
  },
  relaxed: {
    botDelayMs: 1100,
    trickSuccessMs: 2100,
    trickFailedMs: 3500,
  },
} as const;

/** Synchronized speed profile enforced by the server for all public and private online rooms. */
export const ONLINE_GAME_SPEED: GameSpeed = 'normal';
export const ONLINE_GAME_TIMINGS: GameSpeedTimingProfile = GAME_SPEED_TIMINGS[ONLINE_GAME_SPEED];

/** Normalizes any untrusted/persisted speed value into a valid GameSpeed (default: 'normal'). */
export function normalizeGameSpeed(speed: string | null | undefined): GameSpeed {
  if (speed === 'fast' || speed === 'normal' || speed === 'relaxed') {
    return speed;
  }
  return DEFAULT_GAME_SPEED;
}

/** Returns the complete timing profile for the requested game speed. */
export function getGameSpeedTimings(
  speed: GameSpeed | string | null | undefined = DEFAULT_GAME_SPEED
): GameSpeedTimingProfile {
  return GAME_SPEED_TIMINGS[normalizeGameSpeed(speed)];
}

/** Returns the bot play delay (ms) for the requested game speed. */
export function getBotPlayDelayMs(speed: GameSpeed = DEFAULT_GAME_SPEED): number {
  return getGameSpeedTimings(speed).botDelayMs;
}

/** Returns the trick resolution display duration (ms) for the requested outcome and speed. */
export function getTrickResolutionDurationMs(
  isFailed: boolean,
  speed: GameSpeed = DEFAULT_GAME_SPEED
): number {
  const timings = getGameSpeedTimings(speed);
  return isFailed ? timings.trickFailedMs : timings.trickSuccessMs;
}

export interface FailedTrickTimelineMs {
  /** Initial cut flash & card shake accent (ms). */
  readonly cutHighlightEnd: number;
  /** Brief pause before collector "+N" impact indicator appears (ms). */
  readonly gatherEnd: number;
  /** Flight duration for overlay compatibility (ms). */
  readonly flightDuration: number;
  /** Flight completion timestamp (ms). */
  readonly flightEnd: number;
  /** Total failed-trick visual effect duration matching the active resolution window (ms). */
  readonly effectEnd: number;
}

/**
 * Computes a failed-trick visual timeline that always completes within the
 * active trick resolution duration (1500ms Fast, 2500ms Normal/Online, 3500ms Relaxed).
 */
export function getFailedTrickTimelineMs(totalDurationMs: number): FailedTrickTimelineMs {
  const safeTotal = Math.max(400, Math.round(totalDurationMs));
  const cutHighlightEnd = Math.min(340, Math.round(safeTotal * 0.2));
  const flightDuration = Math.min(600, Math.round(safeTotal * 0.32));
  const flightEnd = Math.min(safeTotal - 80, cutHighlightEnd + flightDuration);
  return {
    cutHighlightEnd,
    gatherEnd: cutHighlightEnd,
    flightDuration,
    flightEnd,
    effectEnd: safeTotal,
  };
}

export interface ReliefAnimationTimelineMs {
  readonly frame0HoldMs: number;
  readonly frame1ExhaleMs: number;
  readonly frame2SmileMs: number;
  readonly frame3SettleMs: number;
  readonly totalDurationMs: number;
}

/**
 * Scales the 4-frame Sigh of Relief animation so every frame completes strictly
 * within the active successful-trick resolution window (850ms Fast, 1350ms Normal/Online, 2100ms Relaxed).
 */
export function getReliefAnimationTimelineMs(resolutionDurationMs: number): ReliefAnimationTimelineMs {
  const safeTotal = Math.max(300, Math.min(1680, Math.round(resolutionDurationMs - 50)));
  return {
    frame0HoldMs: 0,
    frame1ExhaleMs: Math.round(safeTotal * 0.15),
    frame2SmileMs: Math.round(safeTotal * 0.5),
    frame3SettleMs: Math.round(safeTotal * 0.8),
    totalDurationMs: safeTotal,
  };
}
