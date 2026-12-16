import React, { useMemo } from 'react';
import { Lightbulb } from 'lucide-react';
import {
  getPublicRemainingSuitCounts,
  isRedSuit,
  SUIT_NAMES,
  SUIT_SYMBOLS,
  TRACKER_SUIT_ORDER,
  type Card,
} from '../engine';

interface MediumAssistBarProps {
  removedCards: readonly Card[];
  hint: string | null;
  compact?: boolean;
}

export const MediumAssistBar: React.FC<MediumAssistBarProps> = ({
  removedCards,
  hint,
  compact = false,
}) => {
  const counts = useMemo(() => getPublicRemainingSuitCounts(removedCards), [removedCards]);

  return (
    <div
      aria-label="Remaining cards in play by suit"
      className={`relative z-20 shrink-0 w-full mx-auto flex ${
        compact
          ? 'max-w-3xl flex-row flex-wrap items-center justify-center gap-1'
          : 'max-w-2xl flex-col items-center gap-1'
      }`}
    >
      <div
        className={`inline-flex flex-wrap items-center justify-center ${
          compact ? 'gap-1 px-2 py-0.5 rounded-lg' : 'gap-1 sm:gap-1.5 px-2.5 py-0.5 rounded-xl'
        } skeuo-panel`}
      >
        <span className="text-[10px] font-bold uppercase tracking-wider text-[#645748] dark:text-[#9AA8BE] mr-0.5">
          In Play:
        </span>
        {TRACKER_SUIT_ORDER.map((suit) => {
          const red = isRedSuit(suit);
          const count = counts[suit];
          return (
            <div
              key={suit}
              title={`${SUIT_NAMES[suit]} remaining in play: ${count}`}
              className={`inline-flex items-center gap-1 px-1.5 py-[1px] rounded-md skeuo-recessed ${
                compact ? 'text-[10px]' : 'text-[11px]'
              } font-bold tabular-nums ${
                count === 0 ? 'opacity-45' : ''
              }`}
            >
              <span
                className={
                  red
                    ? 'text-[#C62828] dark:text-[#F87171]'
                    : 'text-[#1A1A1A] dark:text-[#F4F7FC]'
                }
              >
                {SUIT_SYMBOLS[suit]}
              </span>
              <span className="font-mono text-[#231D17] dark:text-[#E6EEF9]">{count}</span>
            </div>
          );
        })}
      </div>

      {hint && (
        <div
          role="note"
          title={hint}
          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-[#FFF6DF] dark:bg-[#2A2013] border border-[#DDB862] dark:border-[#926B22] ${
            compact
              ? 'text-[10px] max-w-[240px] sm:max-w-[290px]'
              : 'text-[11px] max-w-md text-center'
          } font-medium text-[#593B07] dark:text-[#FDE68A] shadow-xs min-w-0`}
        >
          <Lightbulb className="w-3 h-3 text-[#A47A2A] dark:text-[#FBBF24] shrink-0" />
          <span className={compact ? 'truncate' : ''}>{hint}</span>
        </div>
      )}
    </div>
  );
};
