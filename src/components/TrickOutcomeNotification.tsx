import React from 'react';
import { motion } from 'motion/react';
import { AlertTriangle, CheckCircle2, Sparkles } from 'lucide-react';
import { formatCard, SUIT_SYMBOLS, type TrickOutcome } from '../engine';
import { getTrickBannerInteraction } from '../lib/turnTimer';

interface TrickOutcomeNotificationProps {
  outcome: TrickOutcome;
  players: Array<{ id: string; name: string }>;
  autoAdvance: boolean;
  durationMs: number;
  isServerControlled?: boolean;
  onContinue?: () => void;
}

export const TrickOutcomeNotification: React.FC<TrickOutcomeNotificationProps> = ({
  outcome,
  players,
  autoAdvance,
  durationMs,
  isServerControlled = false,
  onContinue,
}) => {
  const getName = (id: string | null) => {
    if (!id) return 'Unknown';
    return players.find((p) => p.id === id)?.name ?? 'Player';
  };

  const isSuccess = outcome.type === 'success';
  const nextLeaderName = getName(outcome.nextLeaderId);
  const finishedNames = outcome.newlyFinishedIds.map((id) => getName(id));
  const interaction = getTrickBannerInteraction({ isServerControlled, autoAdvance });

  return (
    <motion.div
      role="status"
      aria-live="polite"
      initial={{ opacity: 0, y: 6, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: -4, scale: 0.98 }}
      transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
      onClick={interaction.allowClickToAdvance ? onContinue : undefined}
      title={interaction.tooltip}
      className={`relative overflow-hidden w-full max-w-lg rounded-2xl px-3.5 py-2 sm:px-4 sm:py-2.5 shadow-[0_10px_24px_rgba(25,20,12,0.34)] border shrink-0 ${
        interaction.cursorClass
      } ${
        isSuccess
          ? 'bg-gradient-to-b from-[#FCFBF6] to-[#EDF5EE] border-[#7DBE94]'
          : 'bg-gradient-to-b from-[#FFF9F7] to-[#FCECE8] border-[#DF8B7D]'
      }`}
    >
      <div className="flex items-center gap-2.5 sm:gap-3">
        <div
          className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 shadow-xs ${
            isSuccess
              ? 'bg-[#1E6B42] text-[#F5FFF8]'
              : 'bg-[#C42B1C] text-white'
          }`}
        >
          {isSuccess ? (
            <CheckCircle2 className="w-4 h-4 sm:w-5 sm:h-5" />
          ) : (
            <AlertTriangle className="w-4 h-4 sm:w-5 sm:h-5" />
          )}
        </div>

        <div className="flex-1 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <h2
              className={`font-display text-sm sm:text-base font-bold leading-tight ${
                isSuccess ? 'text-[#154A2C]' : 'text-[#8E2014]'
              }`}
            >
              {isSuccess ? 'Successful Trick' : 'Failed Trick (Rang Vapas!)'}
            </h2>
            <span className="text-[11px] font-mono font-bold text-[#645748] tabular-nums shrink-0">
              Trick {outcome.trickNumber} · {SUIT_SYMBOLS[outcome.ledSuit]}
            </span>
          </div>

          <p className="mt-0.5 text-xs sm:text-sm text-[#3C3126] leading-snug">
            {isSuccess ? (
              <>
                <strong className="text-[#1B5B39] tabular-nums">
                  {outcome.removedCards.length} cards
                </strong>{' '}
                removed.{' '}
                {outcome.nextLeaderId && (
                  <>
                    <strong className="text-[#231D17]">{nextLeaderName}</strong> leads next.
                  </>
                )}
              </>
            ) : (
              <>
                <strong className="text-[#9D2216]">
                  {getName(outcome.offSuitPlay.playerId)}
                </strong>{' '}
                cut with{' '}
                <strong className="text-[#231D17]">{formatCard(outcome.offSuitPlay.card)}</strong>.{' '}
                <strong className="text-[#8E6520]">{getName(outcome.collectorId)}</strong>{' '}
                collects{' '}
                <strong className="tabular-nums">{outcome.collectedCards.length} cards</strong>{' '}
                and leads next.
              </>
            )}
          </p>

          {finishedNames.length > 0 && (
            <div className="mt-1 inline-flex items-center gap-1.5 text-xs font-bold text-[#1B5B39]">
              <Sparkles className="w-3.5 h-3.5 shrink-0" />
              <span>
                {finishedNames.length > 1
                  ? `${finishedNames.join(' & ')} finished simultaneously!`
                  : `${finishedNames[0]} finished and left the table!`}
              </span>
            </div>
          )}
        </div>

        {interaction.showManualContinueButton && onContinue && (
          <button
            type="button"
            onClick={onContinue}
            className={`min-h-[36px] px-3 py-1.5 rounded-lg font-bold text-xs cursor-pointer whitespace-nowrap shrink-0 self-center ${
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
            key={`${outcome.trickNumber}-${outcome.type}`}
            initial={{ scaleX: 1 }}
            animate={{ scaleX: 0 }}
            transition={{ duration: durationMs / 1000, ease: 'linear' }}
            style={{ transformOrigin: 'left center' }}
            className={`h-full w-full ${isSuccess ? 'bg-[#1E6B42]' : 'bg-[#C42B1C]'}`}
          />
        </div>
      )}
    </motion.div>
  );
};
