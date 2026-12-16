/**
 * Pure math and state logic for the Active Player Clockwise Countdown Border
 * and the final-20% red-phase ticking cue.
 *
 * Syncs directly to the existing server/client turn deadline (`deadlineAt`)
 * without creating any duplicate or independent turn timer.
 */

export type CountdownPhase = 'green' | 'yellow' | 'red';

export interface CountdownPalette {
  phase: CountdownPhase;
  stroke: string;
  glow: string;
  track: string;
}

export const COUNTDOWN_PHASE_PALETTES: Record<CountdownPhase, CountdownPalette> = {
  green: {
    phase: 'green',
    stroke: '#22C55E',
    glow: 'rgba(34, 197, 94, 0.72)',
    track: 'rgba(34, 197, 94, 0.22)',
  },
  yellow: {
    phase: 'yellow',
    stroke: '#F59E0B',
    glow: 'rgba(245, 158, 11, 0.78)',
    track: 'rgba(245, 158, 11, 0.22)',
  },
  red: {
    phase: 'red',
    stroke: '#EF4444',
    glow: 'rgba(239, 68, 68, 0.88)',
    track: 'rgba(239, 68, 68, 0.26)',
  },
};

export interface CountdownSnapshot {
  /** Fraction of turn time remaining, clamped to [0, 1]. Constant 1 when timer is disabled. */
  ratio: number;
  /** Remaining milliseconds (0 when timer is disabled or expired). */
  remainingMs: number;
  /** Ceiling seconds remaining (0 when timer is disabled or expired). */
  remainingSeconds: number;
  /** Color threshold phase: first 50% green, next 30% yellow, final 20% red. */
  phase: CountdownPhase;
  /** True when actively counting down against a real deadline. */
  isTimed: boolean;
}

/**
 * Maps remaining ratio [0..1] to the exact threshold phases:
 * - First 50% of timer elapsed => remaining ratio > 0.5 => green
 * - Next 30% of timer elapsed => remaining ratio > 0.2 and <= 0.5 => yellow
 * - Final 20% of timer remaining => remaining ratio <= 0.2 => red
 */
export function getCountdownPhase(remainingRatio: number): CountdownPhase {
  if (!Number.isFinite(remainingRatio) || remainingRatio > 0.5) return 'green';
  if (remainingRatio > 0.2) return 'yellow';
  return 'red';
}

export function computeCountdownSnapshot(params: {
  totalSeconds: number;
  deadlineAt: number | null;
  nowMs: number;
  isTimerEnabled?: boolean;
}): CountdownSnapshot {
  const { totalSeconds, deadlineAt, nowMs } = params;
  const timerActive =
    (params.isTimerEnabled ?? totalSeconds > 0) &&
    totalSeconds > 0 &&
    typeof deadlineAt === 'number' &&
    Number.isFinite(deadlineAt);

  if (!timerActive) {
    return {
      ratio: 1,
      remainingMs: 0,
      remainingSeconds: 0,
      phase: 'green',
      isTimed: false,
    };
  }

  const totalMs = totalSeconds * 1000;
  const remainingMs = Math.max(0, deadlineAt - nowMs);
  const ratio = Math.max(0, Math.min(1, remainingMs / totalMs));
  const remainingSeconds = remainingMs > 0 ? Math.ceil(remainingMs / 1000) : 0;

  return {
    ratio,
    remainingMs,
    remainingSeconds,
    phase: getCountdownPhase(ratio),
    isTimed: true,
  };
}

/**
 * Computes SVG stroke-dasharray / stroke-dashoffset (with pathLength=100)
 * so a path starting at top-center going clockwise depletes clockwise from top-center.
 */
export function computeClockwiseDepletionDash(ratio: number): {
  strokeDasharray: string;
  strokeDashoffset: number;
} {
  const clamped = Math.max(0, Math.min(1, Number.isFinite(ratio) ? ratio : 1));
  const visibleLen = Number((clamped * 100).toFixed(3));
  const depletedLen = Number(((1 - clamped) * 100).toFixed(3));
  return {
    strokeDasharray: `${visibleLen} 100`,
    strokeDashoffset: depletedLen === 0 ? 0 : -depletedLen,
  };
}

/**
 * Builds a closed SVG rounded-rectangle path starting at top-center (w/2, inset)
 * and traversing CLOCKWISE all the way back to top-center.
 */
export function buildTopCenterClockwiseRoundedRectPath(
  width: number,
  height: number,
  borderRadius: number,
  inset = 1.75
): string {
  const safeW = Math.max(4, width);
  const safeH = Math.max(4, height);
  const x0 = inset;
  const y0 = inset;
  const x1 = safeW - inset;
  const y1 = safeH - inset;
  const innerW = Math.max(1, x1 - x0);
  const innerH = Math.max(1, y1 - y0);
  const r = Math.max(0, Math.min(borderRadius, innerW / 2, innerH / 2));
  const cx = safeW / 2;

  return [
    `M ${cx.toFixed(2)} ${y0.toFixed(2)}`,
    `L ${(x1 - r).toFixed(2)} ${y0.toFixed(2)}`,
    `A ${r.toFixed(2)} ${r.toFixed(2)} 0 0 1 ${x1.toFixed(2)} ${(y0 + r).toFixed(2)}`,
    `L ${x1.toFixed(2)} ${(y1 - r).toFixed(2)}`,
    `A ${r.toFixed(2)} ${r.toFixed(2)} 0 0 1 ${(x1 - r).toFixed(2)} ${y1.toFixed(2)}`,
    `L ${(x0 + r).toFixed(2)} ${y1.toFixed(2)}`,
    `A ${r.toFixed(2)} ${r.toFixed(2)} 0 0 1 ${x0.toFixed(2)} ${(y1 - r).toFixed(2)}`,
    `L ${x0.toFixed(2)} ${(y0 + r).toFixed(2)}`,
    `A ${r.toFixed(2)} ${r.toFixed(2)} 0 0 1 ${(x0 + r).toFixed(2)} ${y0.toFixed(2)}`,
    `L ${cx.toFixed(2)} ${y0.toFixed(2)}`,
    'Z',
  ].join(' ');
}

/**
 * Pure guard for the final-20% red-phase ticking audio cue.
 * Ensures the tick plays ONLY once per second during the local player's own actionable turn.
 */
export function shouldPlayRedCountdownTick(params: {
  isLocalActionableTurn: boolean;
  soundEnabled: boolean;
  isTimed: boolean;
  isPaused: boolean;
  phase: CountdownPhase;
  remainingSeconds: number;
  lastTickedSecond: number | null;
}): boolean {
  return (
    params.isLocalActionableTurn &&
    params.soundEnabled &&
    params.isTimed &&
    !params.isPaused &&
    params.phase === 'red' &&
    params.remainingSeconds >= 1 &&
    params.remainingSeconds !== params.lastTickedSecond
  );
}
