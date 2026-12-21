import React, { useEffect, useState } from 'react';
import { ArrowLeft } from 'lucide-react';

/**
 * Splits a non-negative integer into fixed-width odometer character tiles,
 * optionally appending a trailing unit tile (e.g. '%').
 */
export function formatMechanicalDigits(
  value: number,
  minDigits = 4,
  suffix?: string
): string[] {
  const safeVal = Number.isFinite(value) ? Math.max(0, Math.round(value)) : 0;
  const raw = String(safeVal).padStart(minDigits, '0');
  const chars = raw.split('');
  if (suffix) chars.push(suffix);
  return chars;
}

/**
 * Pure geometry helper for the compact analog countdown dial.
 */
export function computeAnalogTimerState(secondsLeft: number, totalSeconds: number) {
  const safeTotal = Math.max(1, totalSeconds);
  const clamped = Math.max(0, Math.min(safeTotal, secondsLeft));
  const ratio = clamped / safeTotal;
  // Sweeps from -130deg (empty) to +130deg (full) or 0..360 clockwise
  const sweepDeg = ratio * 360;
  const needleAngleDeg = (1 - ratio) * 360;
  const urgency: 'normal' | 'warning' | 'urgent' =
    clamped <= 5 ? 'urgent' : clamped <= Math.max(8, Math.ceil(safeTotal * 0.33)) ? 'warning' : 'normal';
  return { clamped, ratio, sweepDeg, needleAngleDeg, urgency };
}

interface SkeuoPanelProps extends React.HTMLAttributes<HTMLDivElement> {
  screws?: boolean;
  as?: 'div' | 'section' | 'form';
}

/**
 * Warm ivory beveled card panel with optional slotted corner flathead screws.
 */
export const SkeuoPanel: React.FC<SkeuoPanelProps> = ({
  screws = false,
  className = '',
  children,
  ...rest
}) => {
  return (
    <div
      className={`relative skeuo-panel ${className}`}
      {...rest}
    >
      {screws && (
        <>
          <span aria-hidden="true" className="skeuo-screw pointer-events-none absolute top-[8px] left-[8px] opacity-85 z-20" />
          <span aria-hidden="true" className="skeuo-screw pointer-events-none absolute top-[8px] right-[8px] opacity-85 z-20" />
          <span aria-hidden="true" className="skeuo-screw pointer-events-none absolute bottom-[8px] left-[8px] opacity-85 z-20" />
          <span aria-hidden="true" className="skeuo-screw pointer-events-none absolute bottom-[8px] right-[8px] opacity-85 z-20" />
        </>
      )}
      {children}
    </div>
  );
};

interface MechanicalCounterProps {
  value: number;
  minDigits?: number;
  suffix?: string;
  size?: 'sm' | 'md';
  label?: string;
  className?: string;
  testId?: string;
}

/**
 * Mechanical split-flap / odometer number counter inspired by Sample 1 & Ref 1.
 */
export const MechanicalCounter: React.FC<MechanicalCounterProps> = ({
  value,
  minDigits = 4,
  suffix,
  size = 'md',
  label,
  className = '',
  testId,
}) => {
  const digits = formatMechanicalDigits(value, minDigits, suffix);
  const tileSize =
    size === 'sm'
      ? 'min-w-[20px] h-[26px] text-xs rounded-[5px]'
      : 'min-w-[23px] sm:min-w-[26px] h-[30px] sm:h-[34px] text-sm sm:text-base rounded-[6px]';

  return (
    <div
      data-testid={testId}
      aria-label={label ? `${label}: ${Math.max(0, Math.round(value))}${suffix ?? ''}` : undefined}
      className={`inline-flex items-center gap-[3px] p-[3px] rounded-[9px] skeuo-odometer-tray tabular-nums ${className}`}
    >
      {digits.map((ch, idx) => (
        <span
          key={`${idx}-${ch}`}
          aria-hidden="true"
          className={`skeuo-odometer-digit ${tileSize} px-1 font-mono font-bold inline-flex items-center justify-center leading-none select-none`}
        >
          {ch}
        </span>
      ))}
    </div>
  );
};

interface AnalogCountdownTimerProps {
  secondsLeft: number;
  totalSeconds?: number;
  size?: '2xs' | 'xs' | 'sm' | 'md';
  className?: string;
  testId?: string;
}

/**
 * Compact brushed-silver & ivory analog countdown dial with graduated ticks,
 * sweeping progress arc, mechanical needle, and crisp numeric seconds.
 */
export const AnalogCountdownTimer: React.FC<AnalogCountdownTimerProps> = ({
  secondsLeft,
  totalSeconds = 20,
  size = 'sm',
  className = '',
  testId = 'analog-countdown-timer',
}) => {
  const { clamped, ratio, needleAngleDeg, urgency } = computeAnalogTimerState(
    secondsLeft,
    totalSeconds
  );
  const dim = size === '2xs' ? 24 : size === 'xs' ? 32 : size === 'sm' ? 42 : 52;
  const r = 17;
  const circumference = 2 * Math.PI * r;
  const dashOffset = circumference * (1 - ratio);

  const arcColor =
    urgency === 'urgent' ? '#C42B1C' : urgency === 'warning' ? '#C78214' : '#1F6B43';
  const textColor =
    urgency === 'urgent' ? '#991B1B' : urgency === 'warning' ? '#8A5200' : '#174A2F';

  return (
    <div
      role="timer"
      aria-label={`${clamped} seconds remaining`}
      data-testid={testId}
      data-urgency={urgency}
      className={`inline-flex items-center gap-1.5 shrink-0 ${className}`}
    >
      <div
        className="relative rounded-full flex items-center justify-center shrink-0 analog-timer-bezel"
        style={{
          width: dim,
          height: dim,
          padding: size === '2xs' ? 2 : 3,
        }}
      >
        <svg
          viewBox="0 0 44 44"
          className="w-full h-full overflow-visible"
          aria-hidden="true"
        >
          {/* Recessed dial face */}
          <circle
            cx="22"
            cy="22"
            r="19"
            className="analog-timer-face"
            strokeWidth="1"
          />
          {/* 12 subtle radial tick marks */}
          {Array.from({ length: 12 }).map((_, i) => {
            const angle = (i * 30 * Math.PI) / 180;
            const inner = i % 3 === 0 ? 13.8 : 15.2;
            const outer = 17.6;
            const x1 = 22 + Math.sin(angle) * inner;
            const y1 = 22 - Math.cos(angle) * inner;
            const x2 = 22 + Math.sin(angle) * outer;
            const y2 = 22 - Math.cos(angle) * outer;
            return (
              <line
                key={i}
                x1={x1}
                y1={y1}
                x2={x2}
                y2={y2}
                stroke={i % 3 === 0 ? '#786B5A' : '#B5A894'}
                className={i % 3 === 0 ? 'analog-timer-tick-major' : 'analog-timer-tick-minor'}
                strokeWidth={i % 3 === 0 ? 1.2 : 0.8}
                strokeLinecap="round"
              />
            );
          })}
          {/* Remaining time progress arc */}
          <circle
            cx="22"
            cy="22"
            r={r}
            fill="none"
            stroke={arcColor}
            strokeOpacity="0.22"
            strokeWidth="2.6"
          />
          <circle
            cx="22"
            cy="22"
            r={r}
            fill="none"
            stroke={arcColor}
            strokeWidth="2.8"
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={dashOffset}
            transform="rotate(-90 22 22)"
          />
          {/* Subtle indicator needle */}
          <g transform={`rotate(${needleAngleDeg} 22 22)`}>
            <line
              x1="22"
              y1="22"
              x2="22"
              y2="8.5"
              stroke={arcColor}
              strokeWidth="1.4"
              strokeLinecap="round"
              opacity="0.55"
            />
          </g>
          {/* Crisp centered numeric seconds */}
          <text
            x="22"
            y={size === '2xs' ? '26' : '25.5'}
            textAnchor="middle"
            fill={textColor}
            data-urgency={urgency}
            className="analog-timer-text"
            fontSize={size === '2xs' ? '13' : '11.5'}
            fontWeight="800"
            fontFamily="var(--font-mono)"
          >
            {clamped}s
          </text>
        </svg>
      </div>
    </div>
  );
};

interface LiveAnalogCountdownTimerProps {
  deadlineAt: number | null;
  totalSeconds?: number;
  size?: '2xs' | 'xs' | 'sm' | 'md';
  className?: string;
  testId?: string;
}

/**
 * Self-ticking wrapper around AnalogCountdownTimer that re-renders ONLY itself
 * when the displayed integer second changes — eliminating 4Hz full-table re-renders.
 */
export const LiveAnalogCountdownTimer: React.FC<LiveAnalogCountdownTimerProps> = React.memo(({
  deadlineAt,
  totalSeconds = 20,
  size = 'sm',
  className = '',
  testId = 'analog-countdown-timer',
}) => {
  const computeLeft = (target: number | null) =>
    target === null ? null : Math.max(0, Math.ceil((target - Date.now()) / 1000));

  const [secondsLeft, setSecondsLeft] = useState<number | null>(() => computeLeft(deadlineAt));

  useEffect(() => {
    const initial = computeLeft(deadlineAt);
    setSecondsLeft(initial);
    if (deadlineAt === null) return;

    const id = window.setInterval(() => {
      const next = computeLeft(deadlineAt);
      setSecondsLeft((prev) => (prev === next ? prev : next));
    }, 200);
    return () => window.clearInterval(id);
  }, [deadlineAt]);

  if (secondsLeft === null) return null;
  return (
    <AnalogCountdownTimer
      secondsLeft={secondsLeft}
      totalSeconds={totalSeconds}
      size={size}
      className={className}
      testId={testId}
    />
  );
});
LiveAnalogCountdownTimer.displayName = 'LiveAnalogCountdownTimer';

interface TactileProgressBarProps {
  value: number;
  max?: number;
  tone?: 'emerald' | 'brass' | 'danger';
  ariaLabel?: string;
  className?: string;
}

/**
 * Recessed tactile segmented progress track inspired by Ref 1.
 */
export const TactileProgressBar: React.FC<TactileProgressBarProps> = ({
  value,
  max = 100,
  tone = 'emerald',
  ariaLabel,
  className = '',
}) => {
  const safeMax = Math.max(1, max);
  const pct = Math.max(0, Math.min(100, (value / safeMax) * 100));

  const fillBg =
    tone === 'brass'
      ? 'linear-gradient(180deg, #E4C26E 0%, #BD943D 100%)'
      : tone === 'danger'
        ? 'linear-gradient(180deg, #DC5644 0%, #AC2C1D 100%)'
        : 'linear-gradient(180deg, #32885A 0%, #1B5D3A 100%)';

  return (
    <div
      role="progressbar"
      aria-label={ariaLabel}
      aria-valuenow={Math.round(value)}
      aria-valuemin={0}
      aria-valuemax={safeMax}
      className={`h-2.5 w-full rounded-full skeuo-recessed overflow-hidden p-[1.5px] ${className}`}
    >
      <div
        className="h-full rounded-full transition-[width] duration-300"
        style={{
          width: `${pct}%`,
          backgroundImage: `${fillBg}, repeating-linear-gradient(90deg, rgba(255,255,255,0.22) 0px, rgba(255,255,255,0.22) 1px, transparent 1px, transparent 8px)`,
          boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.38)',
        }}
      />
    </div>
  );
};

interface SkeuoTopBarProps {
  title: string;
  subtitle?: string;
  titleIcon?: React.ReactNode;
  onBack?: () => void;
  backLabel?: string;
  rightSlot?: React.ReactNode;
  maxWidthClass?: string;
}

/**
 * Consistent brushed-metal top header bar for secondary screens with
 * theme-based active window accent highlighting and a uniform circular back button.
 */
export const SkeuoTopBar: React.FC<SkeuoTopBarProps> = ({
  title,
  subtitle,
  titleIcon,
  onBack,
  backLabel = 'Back',
  rightSlot,
  maxWidthClass = 'max-w-3xl',
}) => {
  const showBackText = backLabel !== 'Back';
  return (
    <header
      data-testid="screen-top-bar"
      className={`relative z-20 w-full ${maxWidthClass} mx-auto px-3 sm:px-6 pt-[calc(env(safe-area-inset-top,0px)+0.85rem)] sm:pt-[calc(env(safe-area-inset-top,0px)+1.15rem)] pb-2`}
    >
      <div className="skeuo-topbar skeuo-topbar-active midnight-specular-rim px-3.5 sm:px-5 py-2.5 min-h-[60px] sm:min-h-[66px] flex items-center justify-between gap-2.5">
        <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 text-left">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              aria-label={backLabel}
              data-testid="topbar-back-btn"
              className={`skeuo-btn-silver skeuo-topbar-back-btn ${
                showBackText ? 'min-h-[40px] min-w-[40px] px-3 gap-1.5' : 'w-10 h-10'
              } rounded-full inline-flex items-center justify-center text-xs sm:text-sm font-bold text-[#2B2118] dark:text-[#E6ECF7] cursor-pointer shrink-0`}
            >
              <ArrowLeft className="w-4 h-4 shrink-0" aria-hidden="true" />
              {showBackText && <span className="hidden xs:inline">{backLabel}</span>}
            </button>
          )}
          {titleIcon && (
            <span
              aria-hidden="true"
              className="skeuo-topbar-accent-icon w-9 h-9 rounded-full inline-flex items-center justify-center shrink-0"
            >
              {titleIcon}
            </span>
          )}
          <div className="min-w-0 text-left">
            <h1 className="skeuo-topbar-title font-display text-[15px] min-[390px]:text-[17px] sm:text-2xl font-bold leading-tight truncate">
              {title}
            </h1>
            {subtitle && (
              <p className="skeuo-topbar-subtitle text-[10.5px] sm:text-xs leading-snug line-clamp-2 sm:truncate mt-0.5">
                {subtitle}
              </p>
            )}
          </div>
        </div>
        {rightSlot && <div className="flex items-center gap-2 shrink-0">{rightSlot}</div>}
      </div>
    </header>
  );
};

