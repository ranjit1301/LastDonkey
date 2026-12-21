import React, { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { CheckCircle2, Clock, Flame, Sparkles } from 'lucide-react';
import { formatCard, isRedSuit, SUIT_SYMBOLS, type TrickOutcome } from '../engine';
import { formatTrickNotificationCopy } from '../lib/trickLifecycle';
import { getTrickBannerInteraction } from '../lib/turnTimer';

interface TrickOutcomeNotificationProps {
  trickId: string;
  outcome: TrickOutcome;
  players: Array<{ id: string; name: string }>;
  autoAdvance: boolean;
  durationMs: number;
  resolutionEndsAt?: number | null;
  isServerControlled?: boolean;
  animated?: boolean;
  compact?: boolean;
  onContinue?: () => void;
}

/**
 * Compact, theme-consistent, non-blocking trick result notification.
 * - Failed trick: "RANG VAPAS!" / "{Cutter} cut with {Card}" / "{Collector} collects {N} card(s)." + live 5s countdown.
 * - Successful trick: "Successful Trick" / "{N} cards discarded." + live 2s countdown.
 *
 * Strictly scoped by unique `trickId`, keeps all played cards visible until the countdown finishes,
 * and never relies on AnimatePresence exit locks.
 */
export const TrickOutcomeNotification: React.FC<TrickOutcomeNotificationProps> = ({
  trickId,
  outcome,
  players,
  autoAdvance,
  durationMs,
  resolutionEndsAt = null,
  isServerControlled = false,
  animated = true,
  compact = false,
  onContinue,
}) => {
  const getName = (id: string | null) => {
    if (!id) return 'Unknown';
    return players.find((p) => p.id === id)?.name ?? 'Player';
  };

  const copy = formatTrickNotificationCopy(outcome, players);
  const isSuccess = !copy.isFailed;
  const finishedNames = outcome.newlyFinishedIds.map((id) => getName(id));
  const interaction = getTrickBannerInteraction({ isServerControlled, autoAdvance });
  const showCountdown = isServerControlled || autoAdvance;
  // Keep cards visible through the countdown unless user is in explicit manual-continue mode
  const isInteractive = interaction.showManualContinueButton;

  const [fallbackEndsAt, setFallbackEndsAt] = useState<number>(() => Date.now() + durationMs);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    const now = Date.now();
    setNowMs(now);
    setFallbackEndsAt(now + durationMs);
  }, [trickId, durationMs]);

  const effectiveEndsAt = resolutionEndsAt ?? (showCountdown ? fallbackEndsAt : null);

  useEffect(() => {
    if (!showCountdown || !effectiveEndsAt) return;
    setNowMs(Date.now());
    const id = window.setInterval(() => {
      setNowMs(Date.now());
    }, 100);
    return () => window.clearInterval(id);
  }, [showCountdown, effectiveEndsAt, trickId]);

  const maxSeconds = Math.max(1, Math.ceil(durationMs / 1000));
  const remainingSeconds =
    showCountdown && effectiveEndsAt
      ? Math.min(maxSeconds, Math.max(1, Math.ceil(Math.max(0, effectiveEndsAt - nowMs) / 1000)))
      : null;

  return (
    <motion.div
      role="status"
      aria-live="polite"
      data-testid="trick-outcome-notification"
      data-trick-id={trickId}
      data-trick-number={outcome.trickNumber}
      data-outcome-type={outcome.type}
      initial={animated ? { opacity: 0, y: 6, scale: 0.98 } : false}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ duration: animated ? 0.16 : 0, ease: [0.16, 1, 0.3, 1] }}
      className={`relative overflow-hidden w-full max-w-lg ${
        compact ? 'rounded-xl px-2 pt-[3px] pb-[5px]' : 'rounded-2xl px-3 py-1.5 sm:px-3.5 sm:py-2'
      } shadow-[0_8px_20px_rgba(25,20,12,0.3)] dark:shadow-[0_12px_26px_rgba(0,0,0,0.58)] border shrink-0 ${
        isInteractive ? 'pointer-events-auto' : 'pointer-events-none'
      } ${
        isSuccess
          ? 'bg-gradient-to-b from-[#FCFBF6] to-[#EDF6EF] border-[#78BC91] dark:from-[#172822] dark:to-[#111D19] dark:border-[#2E9E66]/70'
          : 'bg-gradient-to-b from-[#FFF9F6] to-[#FCEBE5] border-[#DC2626] dark:from-[#2C1718] dark:to-[#1C1013] dark:border-[#EF4444]/85'
      }`}
    >
      <div className={`flex items-center ${compact ? 'gap-1.5' : 'gap-2'}`}>
        <div
          className={`${compact ? 'w-5 h-5 rounded-md' : 'w-7 h-7 sm:w-8 sm:h-8 rounded-xl'} flex items-center justify-center shrink-0 shadow-xs ${
            isSuccess
              ? 'bg-gradient-to-b from-[#2A7C4F] to-[#1A5836] text-[#F5FFF8]'
              : 'bg-gradient-to-b from-[#DC2626] to-[#991B1B] text-white'
          }`}
        >
          {isSuccess ? (
            <CheckCircle2 className={compact ? 'w-3 h-3' : 'w-4 h-4'} aria-hidden="true" />
          ) : (
            <Flame className={compact ? 'w-3 h-3' : 'w-4 h-4'} aria-hidden="true" />
          )}
        </div>

        <div className="flex-1 min-w-0">
          <div className="flex items-center justify-between gap-1.5">
            <div className="flex items-center gap-1 min-w-0">
              <h2
                className={`font-display ${
                  compact ? 'text-[11px] leading-[13px]' : 'text-xs sm:text-sm leading-tight'
                } font-extrabold tracking-wide truncate ${
                  isSuccess
                    ? 'text-[#154A2C] dark:text-[#4ADE80]'
                    : 'text-[#B91C1C] dark:text-[#F87171] uppercase'
                }`}
              >
                {copy.title}
              </h2>
              <span
                className={`hidden sm:inline ${
                  compact ? 'text-[9.5px] leading-[12px]' : 'text-[10px] sm:text-[11px]'
                } font-mono font-bold text-[#645748] dark:text-[#9AA8BE] tabular-nums shrink-0`}
              >
                · Trick {outcome.trickNumber} ({SUIT_SYMBOLS[outcome.ledSuit]})
              </span>
            </div>

            {remainingSeconds !== null && (
              <span
                data-testid="trick-countdown"
                data-remaining-seconds={remainingSeconds}
                className={`inline-flex items-center gap-1 ${
                  compact
                    ? 'px-1.5 py-0 text-[9.5px] leading-[14px]'
                    : 'px-2 py-0.5 text-[10px] sm:text-[11px]'
                } rounded-full font-mono font-extrabold tabular-nums whitespace-nowrap shrink-0 border ${
                  isSuccess
                    ? 'bg-[#E3F5EA] border-[#8EC8A3] text-[#14532D] dark:bg-[#133223] dark:border-[#2E9E66]/70 dark:text-[#6EE7B7]'
                    : 'bg-[#FEE2E2] border-[#EF4444]/70 text-[#991B1B] dark:bg-[#3B1416] dark:border-[#EF4444]/80 dark:text-[#FCA5A5]'
                }`}
              >
                <Clock className={compact ? 'w-2.5 h-2.5 shrink-0' : 'w-3 h-3 shrink-0'} aria-hidden="true" />
                <span>Next trick in {remainingSeconds}s</span>
              </span>
            )}
          </div>

          {copy.isFailed && copy.cuttingCard ? (
            <div
              className={`${
                compact
                  ? 'mt-[1px] text-[9.5px] leading-[12px] flex flex-wrap items-center gap-x-1.5 gap-y-0'
                  : 'mt-0.5 text-[11px] sm:text-xs leading-snug space-y-0.5'
              } text-[#3C3126] dark:text-[#D5DFEE]`}
            >
              <div className="flex items-center gap-1 flex-wrap" data-testid="trick-cut-summary">
                <strong className="text-[#B91C1C] dark:text-[#FCA5A5] truncate max-w-[130px] sm:max-w-[165px]">
                  {copy.cutterName}
                </strong>
                <span>cut with</span>
                <span
                  data-testid="trick-cut-card-badge"
                  className={`inline-flex items-center ${
                    compact ? 'px-1 py-0 text-[9px] leading-[11px]' : 'px-1.5 py-[0.5px] text-[11px] leading-tight'
                  } rounded-md bg-white border border-[#DC2626] font-mono font-extrabold shadow-2xs ${
                    isRedSuit(copy.cuttingCard.suit) ? 'text-[#C62828]' : 'text-[#1C1917]'
                  }`}
                >
                  {formatCard(copy.cuttingCard)}
                </span>
              </div>
              <div
                data-testid="trick-collector-summary"
                className={`${compact ? 'text-[9.5px] leading-[12px]' : 'text-[11px] sm:text-xs'} font-semibold text-[#5A4834] dark:text-[#B4C0D4]`}
              >
                <strong className="text-[#99660A] dark:text-[#FBBF24]">{copy.collectorName}</strong>{' '}
                collects{' '}
                <strong className="text-[#231D17] dark:text-[#F4F7FC] tabular-nums">
                  {copy.cardCount} {copy.cardCount === 1 ? 'card' : 'cards'}
                </strong>
                .
              </div>
            </div>
          ) : (
            <p
              className={`${
                compact ? 'mt-[1px] text-[9.5px] leading-[12px]' : 'mt-0.5 text-[11px] sm:text-xs leading-snug'
              } text-[#3C3126] dark:text-[#D5DFEE]`}
            >
              <strong className="text-[#1B5B39] dark:text-[#4ADE80] tabular-nums">
                {copy.cardCount} {copy.cardCount === 1 ? 'card' : 'cards'}
              </strong>{' '}
              discarded ·{' '}
              <strong className="text-[#231D17] dark:text-[#F4F7FC]">
                {getName(outcome.nextLeaderId)}
              </strong>{' '}
              leads next.
            </p>
          )}

          {finishedNames.length > 0 && (
            <div
              className={`${
                compact ? 'mt-0 text-[9.5px] leading-[12px]' : 'mt-0.5 text-[11px]'
              } inline-flex items-center gap-1 font-bold text-[#1B5B39] dark:text-[#4ADE80]`}
            >
              <Sparkles className="w-3 h-3 shrink-0" aria-hidden="true" />
              <span className="truncate">
                {finishedNames.length > 1
                  ? `${finishedNames.join(' & ')} finished safe!`
                  : `${finishedNames[0]} finished safe!`}
              </span>
            </div>
          )}
        </div>

        {interaction.showManualContinueButton && onContinue && (
          <button
            type="button"
            onClick={onContinue}
            className={`pointer-events-auto min-h-[34px] px-3 py-1 rounded-lg font-bold text-xs cursor-pointer whitespace-nowrap shrink-0 self-center ${
              isSuccess ? 'skeuo-btn-emerald' : 'skeuo-btn-danger'
            }`}
          >
            Continue
          </button>
        )}
      </div>

      {interaction.showProgressBar && (
        <div
          className={`absolute inset-x-0 bottom-0 ${
            compact ? 'h-[2px]' : 'h-[3px]'
          } bg-black/10 dark:bg-white/10`}
        >
          <motion.div
            key={`bar-${trickId}-${durationMs}`}
            initial={{ scaleX: 1 }}
            animate={{ scaleX: 0 }}
            transition={{ duration: Math.max(0.2, durationMs / 1000), ease: 'linear' }}
            style={{ transformOrigin: 'left center' }}
            className={`h-full w-full ${
              isSuccess ? 'bg-[#1E6B42] dark:bg-[#34D399]' : 'bg-[#DC2626] dark:bg-[#EF4444]'
            }`}
          />
        </div>
      )}
    </motion.div>
  );
};
