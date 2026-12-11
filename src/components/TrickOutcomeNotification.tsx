import React from 'react';
import { motion } from 'motion/react';
import { CheckCircle2, Flame, Sparkles } from 'lucide-react';
import { formatCard, isRedSuit, SUIT_SYMBOLS, type TrickOutcome } from '../engine';
import { formatTrickNotificationCopy } from '../lib/trickLifecycle';
import { getTrickBannerInteraction } from '../lib/turnTimer';

interface TrickOutcomeNotificationProps {
  trickId: string;
  outcome: TrickOutcome;
  players: Array<{ id: string; name: string }>;
  autoAdvance: boolean;
  durationMs: number;
  isServerControlled?: boolean;
  animated?: boolean;
  onContinue?: () => void;
}

/**
 * Compact, theme-consistent, non-blocking trick result notification.
 * - Failed trick: "RANG VAPAS!" / "{Cutter} cut with {Card}" / "{Collector} collects {N} card(s)."
 * - Successful trick: "Successful Trick" / "{N} cards discarded."
 *
 * Strictly scoped by unique `trickId`, never blocks card interactions (`pointer-events-none`
 * unless local tap/manual continue is active), and never relies on AnimatePresence exit locks.
 */
export const TrickOutcomeNotification: React.FC<TrickOutcomeNotificationProps> = ({
  trickId,
  outcome,
  players,
  autoAdvance,
  durationMs,
  isServerControlled = false,
  animated = true,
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
  const isInteractive = interaction.allowClickToAdvance || interaction.showManualContinueButton;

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
      onClick={interaction.allowClickToAdvance ? onContinue : undefined}
      title={interaction.tooltip}
      className={`relative overflow-hidden w-full max-w-md rounded-2xl px-3 py-1.5 sm:px-3.5 sm:py-2 shadow-[0_8px_20px_rgba(25,20,12,0.3)] border shrink-0 ${
        isInteractive ? 'pointer-events-auto' : 'pointer-events-none'
      } ${interaction.cursorClass} ${
        isSuccess
          ? 'bg-gradient-to-b from-[#FCFBF6] to-[#EDF6EF] border-[#78BC91]'
          : 'bg-gradient-to-b from-[#FFF9F6] to-[#FCEBE5] border-[#E07A62]'
      }`}
    >
      <div className="flex items-center gap-2.5">
        <div
          className={`w-7 h-7 sm:w-8 sm:h-8 rounded-xl flex items-center justify-center shrink-0 shadow-xs ${
            isSuccess
              ? 'bg-gradient-to-b from-[#2A7C4F] to-[#1A5836] text-[#F5FFF8]'
              : 'bg-gradient-to-b from-[#DF4B2E] to-[#B42818] text-white'
          }`}
        >
          {isSuccess ? (
            <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
          ) : (
            <Flame className="w-4 h-4" aria-hidden="true" />
          )}
        </div>

        <div className="flex-1 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <h2
              className={`font-display text-xs sm:text-sm font-extrabold tracking-wide leading-tight ${
                isSuccess ? 'text-[#154A2C]' : 'text-[#9A2014] uppercase'
              }`}
            >
              {copy.title}
            </h2>
            <span className="text-[10px] sm:text-[11px] font-mono font-bold text-[#645748] tabular-nums shrink-0">
              Trick {outcome.trickNumber} · {SUIT_SYMBOLS[outcome.ledSuit]}
            </span>
          </div>

          {copy.isFailed && copy.cuttingCard ? (
            <div className="mt-0.5 text-[11px] sm:text-xs text-[#3C3126] leading-snug space-y-0.5">
              <div className="flex items-center gap-1 flex-wrap">
                <strong className="text-[#A32214] truncate max-w-[130px] sm:max-w-[160px]">
                  {copy.cutterName}
                </strong>
                <span>cut with</span>
                <span
                  className={`inline-flex items-center px-1.5 py-[0.5px] rounded-md bg-white border border-[#D8CBB7] font-mono font-extrabold text-[11px] leading-tight shadow-2xs ${
                    isRedSuit(copy.cuttingCard.suit) ? 'text-[#C62828]' : 'text-[#1C1917]'
                  }`}
                >
                  {formatCard(copy.cuttingCard)}
                </span>
              </div>
              <div className="text-[11px] sm:text-xs font-semibold text-[#5A4834]">
                <strong className="text-[#99660A]">{copy.collectorName}</strong> collects{' '}
                <strong className="text-[#231D17] tabular-nums">
                  {copy.cardCount} {copy.cardCount === 1 ? 'card' : 'cards'}
                </strong>
                .
              </div>
            </div>
          ) : (
            <p className="mt-0.5 text-[11px] sm:text-xs text-[#3C3126] leading-snug">
              <strong className="text-[#1B5B39] tabular-nums">
                {copy.cardCount} {copy.cardCount === 1 ? 'card' : 'cards'}
              </strong>{' '}
              discarded.
            </p>
          )}

          {finishedNames.length > 0 && (
            <div className="mt-0.5 inline-flex items-center gap-1 text-[11px] font-bold text-[#1B5B39]">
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
        <div className="absolute inset-x-0 bottom-0 h-[3px] bg-black/10">
          <motion.div
            key={`bar-${trickId}`}
            initial={{ scaleX: 1 }}
            animate={{ scaleX: 0 }}
            transition={{ duration: Math.max(0.2, durationMs / 1000), ease: 'linear' }}
            style={{ transformOrigin: 'left center' }}
            className={`h-full w-full ${isSuccess ? 'bg-[#1E6B42]' : 'bg-[#D6391F]'}`}
          />
        </div>
      )}
    </motion.div>
  );
};
