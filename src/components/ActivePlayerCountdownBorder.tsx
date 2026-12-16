import React, { useEffect, useRef, useState } from 'react';
import {
  buildTopCenterClockwiseRoundedRectPath,
  computeClockwiseDepletionDash,
  computeCountdownSnapshot,
  COUNTDOWN_PHASE_PALETTES,
  type CountdownPhase,
} from '../lib/turnCountdown';

interface ActivePlayerCountdownBorderProps {
  /** Whether this player box currently owns the active turn. */
  active: boolean;
  /** Configured turn duration in seconds (0 when turn timer is disabled). */
  totalSeconds: number;
  /** Epoch ms deadline synced to existing turn timer (null when untimed/bot turn). */
  deadlineAt: number | null;
  /** Pauses or hides depletion during trick resolution, animations, modals, or finished state. */
  paused?: boolean;
  /** Border radius in pixels matching the host player box container. */
  borderRadius?: number;
  /** Stroke thickness in pixels (defaults to 3.5 for crisp visibility across all themes). */
  strokeWidth?: number;
  /** Optional test id for automated checks. */
  testId?: string;
}

/**
 * Full-box luminous clockwise-depleting countdown border for the active player's
 * entire info card (both opponent cards and the local player's box).
 *
 * - Synced strictly to the existing `deadlineAt` + `totalSeconds` turn timer.
 * - Starts full at top-center and depletes clockwise smoothly via requestAnimationFrame.
 * - Color phases: first 50% Green, next 30% Yellow, final 20% Red.
 * - Displays a constant full green glowing border when turn timer is disabled/untimed.
 * - Zero layout shift: positioned as an inset pointer-events-none SVG overlay.
 */
export const ActivePlayerCountdownBorder: React.FC<ActivePlayerCountdownBorderProps> = ({
  active,
  totalSeconds,
  deadlineAt,
  paused = false,
  borderRadius = 16,
  strokeWidth = 3.5,
  testId = 'active-player-countdown-border',
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [size, setSize] = useState<{ width: number; height: number }>({ width: 0, height: 0 });
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  const isTimed =
    active &&
    !paused &&
    totalSeconds > 0 &&
    typeof deadlineAt === 'number' &&
    Number.isFinite(deadlineAt);

  // Measure the parent player box cleanly with zero layout shift
  useEffect(() => {
    if (!active) return;
    const node = containerRef.current;
    if (!node) return;

    const updateSize = () => {
      const rect = node.getBoundingClientRect();
      const w = Math.round(rect.width * 10) / 10;
      const h = Math.round(rect.height * 10) / 10;
      setSize((prev) => (prev.width === w && prev.height === h ? prev : { width: w, height: h }));
    };

    updateSize();

    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(updateSize);
      observer.observe(node);
      return () => observer.disconnect();
    }

    window.addEventListener('resize', updateSize);
    return () => window.removeEventListener('resize', updateSize);
  }, [active]);

  // Smooth clockwise frame updates synced directly to deadlineAt
  useEffect(() => {
    if (!isTimed) return;
    let rafId = 0;
    const tick = () => {
      const current = Date.now();
      setNowMs(current);
      if (deadlineAt !== null && current < deadlineAt + 60) {
        rafId = window.requestAnimationFrame(tick);
      }
    };
    setNowMs(Date.now());
    rafId = window.requestAnimationFrame(tick);
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [isTimed, deadlineAt, totalSeconds]);

  if (!active || paused) return null;

  const snapshot = computeCountdownSnapshot({
    totalSeconds,
    deadlineAt,
    nowMs,
    isTimerEnabled: totalSeconds > 0,
  });

  const palette = COUNTDOWN_PHASE_PALETTES[snapshot.phase as CountdownPhase];
  const inset = strokeWidth / 2;
  const hasDimensions = size.width > 4 && size.height > 4;
  const pathD = hasDimensions
    ? buildTopCenterClockwiseRoundedRectPath(size.width, size.height, borderRadius, inset)
    : '';
  const dash = computeClockwiseDepletionDash(snapshot.ratio);

  return (
    <div
      ref={containerRef}
      aria-hidden="true"
      data-testid={testId}
      data-countdown-phase={snapshot.phase}
      data-countdown-timed={snapshot.isTimed ? 'true' : 'false'}
      className="pointer-events-none absolute -inset-[2px] z-30 overflow-visible rounded-[inherit]"
    >
      {hasDimensions && (
        <svg
          width={size.width}
          height={size.height}
          viewBox={`0 0 ${size.width} ${size.height}`}
          fill="none"
          className={`w-full h-full overflow-visible ${
            snapshot.isTimed && snapshot.phase === 'red' ? 'countdown-border-red-pulse' : ''
          }`}
        >
          {/* Subtle base track around the full box perimeter so depletion is immediately legible */}
          <path
            d={pathD}
            stroke={palette.track}
            strokeWidth={Math.max(2, strokeWidth - 1)}
            strokeLinejoin="round"
            fill="none"
          />

          {/* Luminous clockwise-depleting border starting at top-center */}
          {snapshot.ratio > 0.002 && (
            <path
              d={pathD}
              pathLength={100}
              stroke={palette.stroke}
              strokeWidth={strokeWidth}
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeDasharray={dash.strokeDasharray}
              strokeDashoffset={dash.strokeDashoffset}
              fill="none"
              style={{
                filter: `drop-shadow(0 0 6px ${palette.glow}) drop-shadow(0 0 12px ${palette.glow})`,
              }}
            />
          )}
        </svg>
      )}
    </div>
  );
};
