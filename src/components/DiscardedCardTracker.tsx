import React, { useEffect, useMemo } from 'react';
import { Layers, X } from 'lucide-react';
import {
  formatRank,
  getDiscardedCardsBySuit,
  isRedSuit,
  SUIT_NAMES,
  SUIT_SYMBOLS,
  TRACKER_SUIT_ORDER,
  type Card,
} from '../engine';

interface DiscardedCardTrackerProps {
  removedCards: readonly Card[];
  variant: 'sidebar' | 'drawer';
  open?: boolean;
  onClose?: () => void;
}

const TrackerBody: React.FC<{ removedCards: readonly Card[] }> = ({ removedCards }) => {
  const bySuit = useMemo(() => getDiscardedCardsBySuit(removedCards), [removedCards]);

  return (
    <div className="space-y-2.5">
      {TRACKER_SUIT_ORDER.map((suit) => {
        const cards = bySuit[suit];
        const red = isRedSuit(suit);
        return (
          <div key={suit} className="rounded-xl skeuo-card-inset p-2.5">
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <div className="flex items-center gap-1.5 text-xs font-bold text-[#231D17] dark:text-[#F4F7FC]">
                <span
                  className={`text-sm leading-none px-1.5 py-0.5 rounded bg-white border border-[#D4C7B2] dark:border-[#3A465C] shadow-xs ${
                    red ? 'text-[#C62828]' : 'text-[#1A1A1A]'
                  }`}
                >
                  {SUIT_SYMBOLS[suit]}
                </span>
                <span>{SUIT_NAMES[suit]}</span>
              </div>
              <span className="text-[11px] font-mono font-bold text-[#645748] dark:text-[#9AA8BE] tabular-nums">
                {cards.length}/13
              </span>
            </div>

            {cards.length === 0 ? (
              <p className="text-[11px] text-[#7D6E5D] dark:text-[#8492A8] italic">None discarded yet</p>
            ) : (
              <div className="flex flex-wrap gap-1">
                {cards.map((card) => (
                  <span
                    key={card.id}
                    className={`inline-flex items-center justify-center min-w-[28px] px-1.5 py-0.5 rounded-md bg-gradient-to-b from-[#FFFEFA] to-[#F3EAD8] border border-[#CFC3AE] font-mono text-[11px] font-bold shadow-xs ${
                      red ? 'text-[#C62828]' : 'text-[#1A1A1A]'
                    }`}
                  >
                    {formatRank(card.rank)}
                    <span className="ml-0.5 text-[10px]">{SUIT_SYMBOLS[suit]}</span>
                  </span>
                ))}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
};

export const DiscardedCardTracker: React.FC<DiscardedCardTrackerProps> = ({
  removedCards,
  variant,
  open = false,
  onClose,
}) => {
  useEffect(() => {
    if (variant !== 'drawer' || !open || !onClose) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [variant, open, onClose]);

  if (variant === 'sidebar') {
    return (
      <aside
        aria-label="Discarded cards tracker"
        className="hidden lg:flex lg:flex-col w-72 shrink-0 border-l skeuo-drawer overflow-hidden"
      >
        <div className="px-4 py-3 border-b border-[#D7C39A] dark:border-white/10 bg-gradient-to-b from-[#FDFBF6] to-[#F3EBDA] dark:from-[#222B3F]/80 dark:to-[#182032]/90 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Layers className="w-4 h-4 text-[#17613D] dark:text-[#4ADE80]" />
            <div>
              <h2 className="font-display text-xs font-extrabold uppercase tracking-wider text-[#17613D] dark:text-[#FFFFFF]">
                Discarded Cards
              </h2>
              <p className="text-[10px] text-[#5C4D3E] dark:text-[#94A3B8]">Easy Mode · Successful tricks only</p>
            </div>
          </div>
          <span className="text-xs font-mono font-bold text-[#17613D] dark:text-[#4ADE80] tabular-nums">
            {removedCards.length}/52
          </span>
        </div>

        <div className="flex-1 overflow-y-auto p-3">
          <TrackerBody removedCards={removedCards} />
        </div>
      </aside>
    );
  }

  if (!open) return null;

  return (
    <div
      className="lg:hidden fixed inset-0 z-40 bg-[#1B1610]/55 dark:bg-[#050811]/78 backdrop-blur-[3px] flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-labelledby="discard-drawer-title"
      onClick={onClose}
    >
      <div
        className="w-[86vw] max-w-xs h-full skeuo-drawer border-l flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-4 py-3.5 border-b border-[#D7C39A] dark:border-white/10 bg-gradient-to-b from-[#FDFBF6] to-[#F3EBDA] dark:from-[#222B3F]/80 dark:to-[#182032]/90 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Layers className="w-4 h-4 text-[#17613D] dark:text-[#4ADE80] shrink-0" aria-hidden="true" />
            <div className="min-w-0">
              <h2 id="discard-drawer-title" className="font-display text-sm font-bold text-[#17613D] dark:text-[#FFFFFF] truncate">
                Discarded Cards ({removedCards.length}/52)
              </h2>
              <p className="text-[11px] text-[#5C4D3E] dark:text-[#94A3B8]">
                Successful tricks only · Returned cards stay in play
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close discarded cards drawer"
            className="w-8 h-8 rounded-full skeuo-btn-silver text-[#2B2118] dark:text-[#E6ECF7] flex items-center justify-center cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-3.5">
          <TrackerBody removedCards={removedCards} />
        </div>
      </div>
    </div>
  );
};
