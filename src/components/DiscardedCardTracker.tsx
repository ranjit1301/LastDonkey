import React, { useEffect, useMemo } from 'react';
import { Layers, X } from 'lucide-react';
import {
  getPublicCardTrackerSummary,
  isRedSuit,
  SUIT_NAMES,
  SUIT_SYMBOLS,
  TRACKER_SUIT_ORDER,
  type Card,
  type PublicCardTrackerSummary,
} from '../engine';

interface DiscardedCardTrackerProps {
  removedCards: readonly Card[];
  variant: 'sidebar' | 'drawer';
  open?: boolean;
  onClose?: () => void;
  deckCount?: 1 | 2;
}

const TrackerBody: React.FC<{ summary: PublicCardTrackerSummary }> = ({ summary }) => {
  const isDoubleDeck = summary.deckCount === 2;

  return (
    <div data-testid="easy-tracker-body" className="space-y-2">
      {/* Totals across all suits + compact visual key */}
      <div
        data-testid="easy-tracker-totals"
        className="rounded-xl skeuo-card-inset px-2.5 py-2 space-y-1.5"
      >
        <div className="flex items-center justify-between gap-2 text-[11px] font-bold tabular-nums">
          <span
            data-testid="easy-total-remaining"
            className="inline-flex items-center gap-1 text-[#17613D] dark:text-[#4ADE80]"
          >
            <span>In Game:</span>
            <span className="font-mono">{summary.totalRemaining}</span>
          </span>
          <span
            data-testid="easy-total-discarded"
            className="inline-flex items-center gap-1 text-[#645748] dark:text-[#9AA8BE]"
          >
            <span>Discarded:</span>
            <span className="font-mono">{summary.totalDiscarded}</span>
          </span>
          <span className="font-mono text-[10px] text-[#7D6E5D] dark:text-[#8492A8]">
            /{summary.totalDeckCards}
          </span>
        </div>

        <div className="flex items-center justify-between gap-2 text-[9.5px] text-[#5C4D3E] dark:text-[#94A3B8]">
          {isDoubleDeck ? (
            <div className="flex items-center gap-2 flex-wrap">
              <span className="inline-flex items-center gap-1">
                <span className="px-1 rounded bg-[#E7F6EC] text-[#145B35] dark:bg-[#133827] dark:text-[#4ADE80] font-mono font-extrabold">
                  2
                </span>
                <span>Both in</span>
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="px-1 rounded bg-[#FCE5A6] text-[#784905] dark:bg-[#452B0B] dark:text-[#FCD34D] font-mono font-extrabold">
                  1
                </span>
                <span>1 left</span>
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="px-1 rounded bg-[#E5DDD0] text-[#5C5044] dark:bg-[#1B2436] dark:text-[#64748B] font-mono font-bold line-through">
                  0
                </span>
                <span>Out</span>
              </span>
            </div>
          ) : (
            <div className="flex items-center gap-2.5 flex-wrap">
              <span className="inline-flex items-center gap-1">
                <span className="px-1 rounded bg-[#FFFEFA] dark:bg-[#263248] border border-[#CFC3AE] dark:border-[#495B7A] text-[#1A1A1A] dark:text-[#F4F7FC] font-mono font-bold">
                  A
                </span>
                <span>In Game</span>
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="px-1 rounded bg-[#E5DDD0]/75 dark:bg-[#0D131F] border border-[#D4C7B2]/60 dark:border-[#242F42] text-[#6D6052] dark:text-[#64748B] font-mono font-bold line-through opacity-75">
                  A
                </span>
                <span>Discarded</span>
              </span>
            </div>
          )}
        </div>
      </div>

      {/* All 4 Suits with All 13 Individual Ranks */}
      {TRACKER_SUIT_ORDER.map((suit) => {
        const suitSummary = summary.suits[suit];
        const red = isRedSuit(suit);

        return (
          <div
            key={suit}
            data-testid={`easy-tracker-suit-${suit}`}
            className="rounded-xl skeuo-card-inset p-2"
          >
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <div className="flex items-center gap-1.5 text-xs font-bold text-[#231D17] dark:text-[#F4F7FC]">
                <span
                  className={`text-sm leading-none px-1.5 py-0.5 rounded bg-white dark:bg-[#141C2B] border border-[#D4C7B2] dark:border-[#3A465C] shadow-xs ${
                    red ? 'text-[#C62828] dark:text-[#F87171]' : 'text-[#1A1A1A] dark:text-[#F4F7FC]'
                  }`}
                >
                  {SUIT_SYMBOLS[suit]}
                </span>
                <span>{SUIT_NAMES[suit]}</span>
              </div>
              <div
                data-testid={`easy-tracker-suit-counts-${suit}`}
                className="flex items-center gap-1.5 text-[10.5px] font-mono font-bold tabular-nums"
              >
                <span
                  data-testid={`easy-suit-remaining-${suit}`}
                  className="text-[#17613D] dark:text-[#4ADE80]"
                  title={`${SUIT_NAMES[suit]} still in game: ${suitSummary.remainingCount}`}
                >
                  {suitSummary.remainingCount} in
                </span>
                <span aria-hidden="true" className="text-[#9E8E7B] dark:text-[#5B6982]">
                  ·
                </span>
                <span
                  data-testid={`easy-suit-discarded-${suit}`}
                  className="text-[#645748] dark:text-[#9AA8BE]"
                  title={`${SUIT_NAMES[suit]} permanently discarded: ${suitSummary.discardedCount}`}
                >
                  {suitSummary.discardedCount} out
                </span>
              </div>
            </div>

            <div className="grid grid-cols-7 gap-[3px]">
              {suitSummary.ranks.map((entry) => {
                const isDiscarded = entry.status === 'discarded';
                const isPartial = entry.status === 'partial';

                const tileStyle = isDiscarded
                  ? 'bg-[#E5DDD0]/65 dark:bg-[#0D131F]/80 border-[#D4C7B2]/60 dark:border-[#242F42] opacity-50 text-[#6D6052] dark:text-[#64748B]'
                  : isPartial
                    ? 'bg-gradient-to-b from-[#FFF9E6] to-[#F6E6B9] dark:from-[#2F2513] dark:to-[#241C0E] border-[#D4A74A] dark:border-[#D97706]/80 shadow-xs'
                    : 'bg-gradient-to-b from-[#FFFEFA] to-[#F3EAD8] dark:from-[#263248] dark:to-[#1D273B] border-[#CFC3AE] dark:border-[#495B7A] shadow-xs';

                const rankTextColor = isDiscarded
                  ? 'line-through text-[#6D6052] dark:text-[#64748B]'
                  : red
                    ? 'text-[#C62828] dark:text-[#FCA5A5]'
                    : 'text-[#1A1A1A] dark:text-[#F4F7FC]';

                const qtyBadgeStyle =
                  entry.remainingCount === 0
                    ? 'bg-[#D7CEBF]/80 text-[#5C5044] dark:bg-[#1B2436] dark:text-[#64748B]'
                    : entry.remainingCount === 1
                      ? 'bg-[#FCE5A6] text-[#784905] dark:bg-[#452B0B] dark:text-[#FCD34D]'
                      : 'bg-[#E7F6EC] text-[#145B35] dark:bg-[#133827] dark:text-[#4ADE80]';

                return (
                  <div
                    key={`${suit}-${entry.rank}`}
                    data-testid={`easy-tracker-rank-${suit}-${entry.rank}`}
                    data-card-status={entry.status}
                    data-remaining-count={entry.remainingCount}
                    data-discarded-count={entry.discardedCount}
                    title={`${entry.label}${SUIT_SYMBOLS[suit]}: ${entry.remainingCount} in game, ${entry.discardedCount} discarded`}
                    aria-label={`${entry.label} of ${SUIT_NAMES[suit]}: ${entry.remainingCount} remaining in game, ${entry.discardedCount} discarded`}
                    className={`h-[24px] rounded-md border flex items-center justify-center font-mono font-bold tabular-nums select-none ${
                      isDoubleDeck ? 'gap-[1.5px] px-[1.5px]' : 'px-1'
                    } ${tileStyle}`}
                  >
                    <span
                      className={`${
                        isDoubleDeck
                          ? 'text-[10px] tracking-tighter leading-none'
                          : 'text-[11px] leading-none'
                      } ${rankTextColor}`}
                    >
                      {entry.label}
                    </span>
                    {isDoubleDeck && (
                      <span
                        data-testid={`easy-tracker-qty-${suit}-${entry.rank}`}
                        className={`text-[8px] leading-none px-[2.5px] py-[1px] rounded font-extrabold ${qtyBadgeStyle}`}
                      >
                        {entry.remainingCount}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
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
  deckCount = 1,
}) => {
  const summary = useMemo(
    () => getPublicCardTrackerSummary(removedCards, deckCount),
    [removedCards, deckCount]
  );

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
        data-testid="easy-tracker-sidebar"
        className="hidden lg:flex lg:flex-col w-72 shrink-0 border-l skeuo-drawer overflow-hidden"
      >
        <div className="px-3.5 py-2.5 border-b border-[#D7C39A] dark:border-white/10 bg-gradient-to-b from-[#FDFBF6] to-[#F3EBDA] dark:from-[#222B3F]/80 dark:to-[#182032]/90 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Layers className="w-4 h-4 text-[#17613D] dark:text-[#4ADE80] shrink-0" />
            <div className="min-w-0">
              <h2 className="font-display text-xs font-extrabold uppercase tracking-wider text-[#17613D] dark:text-[#FFFFFF] truncate">
                Card Tracker
              </h2>
              <p className="text-[10px] text-[#5C4D3E] dark:text-[#94A3B8] truncate">
                Easy · {summary.deckCount === 2 ? '2 Decks (104)' : '1 Deck (52)'} · CUT stays in
              </p>
            </div>
          </div>
          <span className="text-[11px] font-mono font-bold text-[#17613D] dark:text-[#4ADE80] tabular-nums shrink-0">
            {summary.totalRemaining}/{summary.totalDeckCards}
          </span>
        </div>

        <div className="flex-1 overflow-y-auto p-2.5">
          <TrackerBody summary={summary} />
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
      data-testid="easy-tracker-drawer"
      onClick={onClose}
    >
      <div
        className="w-[86vw] max-w-xs h-full skeuo-drawer border-l flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-3.5 py-3 border-b border-[#D7C39A] dark:border-white/10 bg-gradient-to-b from-[#FDFBF6] to-[#F3EBDA] dark:from-[#222B3F]/80 dark:to-[#182032]/90 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Layers className="w-4 h-4 text-[#17613D] dark:text-[#4ADE80] shrink-0" aria-hidden="true" />
            <div className="min-w-0">
              <h2
                id="discard-drawer-title"
                className="font-display text-sm font-bold text-[#17613D] dark:text-[#FFFFFF] truncate"
              >
                Card Tracker ({summary.totalRemaining}/{summary.totalDeckCards})
              </h2>
              <p className="text-[10.5px] text-[#5C4D3E] dark:text-[#94A3B8] truncate">
                Successful tricks out · CUT cards stay in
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

        <div className="flex-1 overflow-y-auto p-3">
          <TrackerBody summary={summary} />
        </div>
      </div>
    </div>
  );
};

