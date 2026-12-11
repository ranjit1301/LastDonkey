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
}

export const MediumAssistBar: React.FC<MediumAssistBarProps> = ({ removedCards, hint }) => {
  const counts = useMemo(() => getPublicRemainingSuitCounts(removedCards), [removedCards]);

  return (
    <div
      aria-label="Remaining cards in play by suit"
      className="relative z-20 shrink-0 w-full max-w-2xl mx-auto flex flex-col items-center gap-1"
    >
      <div className="inline-flex flex-wrap items-center justify-center gap-1 sm:gap-1.5 px-2.5 py-0.5 rounded-xl skeuo-panel">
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
              className={`inline-flex items-center gap-1 px-1.5 py-[1px] rounded-md skeuo-recessed text-[11px] font-bold tabular-nums ${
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
          className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-lg bg-[#FFF6DF] dark:bg-[#2A2013] border border-[#DDB862] dark:border-[#926B22] text-[11px] font-medium text-[#593B07] dark:text-[#FDE68A] max-w-md text-center shadow-xs"
        >
          <Lightbulb className="w-3.5 h-3.5 text-[#A47A2A] dark:text-[#FBBF24] shrink-0" />
          <span>{hint}</span>
        </div>
      )}
    </div>
  );
};
