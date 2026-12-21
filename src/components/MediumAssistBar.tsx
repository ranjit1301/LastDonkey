import React, { useMemo } from 'react';
import { Lightbulb } from 'lucide-react';
import {
  getPublicDiscardedSuitCounts,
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
  deckCount?: 1 | 2;
}

export const MediumAssistBar: React.FC<MediumAssistBarProps> = ({
  removedCards,
  hint,
  compact = false,
  deckCount = 1,
}) => {
  const remainingCounts = useMemo(
    () => getPublicRemainingSuitCounts(removedCards, deckCount),
    [removedCards, deckCount]
  );
  const discardedCounts = useMemo(
    () => getPublicDiscardedSuitCounts(removedCards, deckCount),
    [removedCards, deckCount]
  );

  const totalRemaining =
    remainingCounts.spades +
    remainingCounts.hearts +
    remainingCounts.clubs +
    remainingCounts.diamonds;
  const totalDiscarded =
    discardedCounts.spades +
    discardedCounts.hearts +
    discardedCounts.clubs +
    discardedCounts.diamonds;

  return (
    <div
      data-testid="medium-assist-bar"
      aria-label="Suit-wise and total remaining and discarded card counts"
      className={`relative z-20 shrink-0 w-full mx-auto flex ${
        compact
          ? 'max-w-3xl flex-row flex-wrap items-center justify-center gap-1'
          : 'max-w-2xl flex-col items-center gap-1'
      }`}
    >
      <div
        className={`inline-flex ${
          compact ? 'flex-nowrap gap-[3px] px-1 py-[2px] rounded-lg max-w-full overflow-x-auto' : 'flex-wrap gap-1 sm:gap-1.5 px-2 py-0.5 rounded-xl'
        } items-center justify-center skeuo-panel`}
      >
        <div
          data-testid="medium-total-counts"
          className={`inline-flex items-center gap-[2px] sm:gap-1 ${
            compact ? 'px-1 py-[1px] text-[8.5px] min-[390px]:text-[9px]' : 'px-1.5 py-[1px] text-[10.5px]'
          } rounded-md skeuo-recessed font-bold tabular-nums shrink-0 whitespace-nowrap`}
          title={`Total remaining in play: ${totalRemaining}, permanently discarded: ${totalDiscarded}`}
        >
          <span
            data-testid="medium-total-remaining"
            className="font-mono text-[#17613D] dark:text-[#4ADE80]"
          >
            In {totalRemaining}
          </span>
          <span aria-hidden="true" className="text-[#9E8E7B] dark:text-[#5B6982]">
            ·
          </span>
          <span
            data-testid="medium-total-discarded"
            className="font-mono text-[#645748] dark:text-[#9AA8BE]"
          >
            Out {totalDiscarded}
          </span>
        </div>

        <div className={`inline-flex ${compact ? 'flex-nowrap gap-[2.5px]' : 'flex-wrap gap-1'} items-center justify-center`}>
          {TRACKER_SUIT_ORDER.map((suit) => {
            const red = isRedSuit(suit);
            const remaining = remainingCounts[suit];
            const discarded = discardedCounts[suit];
            return (
              <div
                key={suit}
                data-testid={`medium-suit-count-${suit}`}
                aria-label={`${SUIT_NAMES[suit]}: ${remaining} remaining, ${discarded} discarded`}
                title={`${SUIT_NAMES[suit]}: ${remaining} remaining · ${discarded} discarded`}
                className={`inline-flex items-center ${
                  compact
                    ? 'gap-[1px] px-1 py-[1px] text-[8.5px] min-[390px]:text-[9px]'
                    : 'gap-[2px] px-1.5 py-[1px] text-[10.5px]'
                } rounded-md skeuo-recessed font-bold tabular-nums whitespace-nowrap shrink-0 ${remaining === 0 ? 'opacity-60' : ''}`}
              >
                <span
                  aria-hidden="true"
                  className={
                    red
                      ? 'text-[#C62828] dark:text-[#F87171]'
                      : 'text-[#1A1A1A] dark:text-[#F4F7FC]'
                  }
                >
                  {SUIT_SYMBOLS[suit]}
                </span>
                <span className="font-mono text-[#17613D] dark:text-[#4ADE80]">
                  {remaining}
                  <span className={`${compact ? 'hidden min-[440px]:inline' : 'inline'} text-[8.5px] font-semibold opacity-85 ml-[1px]`}>in</span>
                </span>
                <span aria-hidden="true" className="text-[#9E8E7B] dark:text-[#5B6982] text-[8px]">
                  {compact ? '/' : '·'}
                </span>
                <span
                  data-testid={`medium-suit-discarded-${suit}`}
                  className="font-mono font-semibold text-[#645748] dark:text-[#9AA8BE]"
                >
                  {discarded}
                  <span className={`${compact ? 'hidden min-[440px]:inline' : 'inline'} text-[8.5px] font-semibold opacity-85 ml-[1px]`}>out</span>
                </span>
              </div>
            );
          })}
        </div>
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

