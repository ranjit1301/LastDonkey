import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  History,
  Sparkles,
} from 'lucide-react';
import { isRedSuit, type TrickOutcome } from '../engine';
import {
  buildTrickHistoryView,
  type TrickHistoryEntry,
  type TrickHistoryPlayerLookup,
} from '../lib/trickHistory';
import { PlayingCard } from './PlayingCard';
import { SkeuoPanel } from './SkeuoUI';

type TrickFilter = 'all' | 'success' | 'failed';

interface TrickHistorySectionProps {
  trickHistory: readonly TrickOutcome[];
  players: readonly TrickHistoryPlayerLookup[];
  fallbackSeats?: readonly { playerId: string; name: string }[];
}

export const TrickHistorySection: React.FC<TrickHistorySectionProps> = ({
  trickHistory,
  players,
  fallbackSeats = [],
}) => {
  const [expanded, setExpanded] = useState(false);
  const [filter, setFilter] = useState<TrickFilter>('all');

  const historyView = useMemo(
    () => buildTrickHistoryView(trickHistory, players, fallbackSeats),
    [trickHistory, players, fallbackSeats]
  );

  const filteredEntries = useMemo(() => {
    if (filter === 'all') return historyView.entries;
    return historyView.entries.filter((entry) => entry.type === filter);
  }, [historyView.entries, filter]);

  const { totalTricks, successfulTricks, failedTricks } = historyView.summary;

  return (
    <SkeuoPanel aria-label="Trick History" className="overflow-hidden">
      {/* Collapsible Header Bar with Summary Counts */}
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        aria-expanded={expanded}
        aria-controls="trick-history-panel"
        className="w-full px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-left hover:bg-[#EFE7D8]/55 dark:hover:bg-white/[0.04] transition-colors cursor-pointer"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="w-9 h-9 rounded-full skeuo-btn-silver text-[#1B4930] dark:text-[#6EE7B7] flex items-center justify-center shrink-0">
            <History className="w-4 h-4" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <h2 className="font-display text-lg font-bold text-[#282119] dark:text-[#F4F6FA] leading-tight">
              Trick History
            </h2>
            <p className="text-xs text-[#635648] dark:text-[#9AA5B8] mt-0.5">
              {totalTricks === 0
                ? 'No completed tricks recorded'
                : expanded
                  ? 'Chronological breakdown of every trick played'
                  : 'Tap to review every card played in this match'}
            </p>
          </div>
        </div>

        <div className="flex items-center justify-between sm:justify-end gap-2 flex-wrap">
          <div className="flex items-center gap-1.5 flex-wrap tabular-nums">
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#E5F2EA] border border-[#A5CFAF] text-[#194F30] dark:bg-[#102B1F] dark:border-[#34D399]/35 dark:text-[#6EE7B7] text-xs font-bold">
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              {successfulTricks} Successful
            </span>
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#FBEAE7] border border-[#E4AFA6] text-[#A4291E] dark:bg-[#2F1414] dark:border-[#F87171]/35 dark:text-[#FCA5A5] text-xs font-bold">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              {failedTricks} Failed
            </span>
          </div>

          <span className="inline-flex items-center gap-1 text-xs font-bold text-[#5A4B3E] dark:text-[#CBD5E1] pl-1 shrink-0">
            <span>{expanded ? 'Hide' : 'Review'}</span>
            <ChevronDown
              className={`w-4 h-4 transition-transform duration-150 ${
                expanded ? 'rotate-180' : ''
              }`}
              aria-hidden="true"
            />
          </span>
        </div>
      </button>

      {/* Expandable Chronological Trick List */}
      {expanded && (
        <div
          id="trick-history-panel"
          className="border-t border-[#E3D8C5] dark:border-white/10 px-4 sm:px-5 py-4 space-y-3.5 bg-[#F4ECE0]/60 dark:bg-[#11151E]/85"
        >
          {totalTricks === 0 ? (
            <p className="text-sm text-[#635648] dark:text-[#9AA5B8] text-center py-4">
              No completed tricks were recorded in this match.
            </p>
          ) : (
            <>
              {/* Filter Controls + Summary Bar */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div
                  role="group"
                  aria-label="Filter trick history"
                  className="skeuo-segment-track rounded-full p-1 inline-flex items-center gap-1 flex-wrap"
                >
                  {(
                    [
                      { id: 'all', label: `All (${totalTricks})` },
                      { id: 'success', label: `Successful (${successfulTricks})` },
                      { id: 'failed', label: `Failed (${failedTricks})` },
                    ] as const
                  ).map((tab) => {
                    const active = filter === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setFilter(tab.id)}
                        aria-pressed={active}
                        className={`min-h-[34px] px-3 py-1 rounded-full text-xs font-bold transition-all cursor-pointer tabular-nums ${
                          active
                            ? tab.id === 'failed'
                              ? 'skeuo-btn-danger'
                              : 'skeuo-segment-active-emerald'
                            : 'text-[#5C4E41] hover:text-[#282119] dark:text-[#A3AEBF] dark:hover:text-[#F4F6FA]'
                        }`}
                      >
                        {tab.label}
                      </button>
                    );
                  })}
                </div>
                <span className="text-[11px] font-medium text-[#6B5D4F] dark:text-[#9AA5B8]">
                  Shown in play order (Trick 1 → {totalTricks})
                </span>
              </div>

              {filteredEntries.length === 0 ? (
                <p className="text-sm text-[#635648] dark:text-[#9AA5B8] text-center py-4">
                  No {filter === 'success' ? 'successful' : 'failed'} tricks in this match.
                </p>
              ) : (
                <ol className="space-y-3 max-h-[60vh] overflow-y-auto pr-0.5">
                  {filteredEntries.map((entry) => (
                    <TrickHistoryCard key={entry.trickNumber} entry={entry} />
                  ))}
                </ol>
              )}
            </>
          )}
        </div>
      )}
    </SkeuoPanel>
  );
};

const TrickHistoryCard: React.FC<{ entry: TrickHistoryEntry }> = ({ entry }) => {
  const isSuccess = entry.type === 'success';
  const redSuit = isRedSuit(entry.ledSuit);

  return (
    <li
      className={`rounded-2xl border border-l-4 p-3.5 sm:p-4 space-y-3 shadow-xs ${
        isSuccess
          ? 'bg-[#EEF7F1] border-[#B6DAC2] border-l-[#1F613E] dark:bg-[#11241B] dark:border-[#34D399]/25 dark:border-l-[#34D399]'
          : 'bg-[#FCF0EE] border-[#EABEB7] border-l-[#B83227] dark:bg-[#261414] dark:border-[#F87171]/25 dark:border-l-[#F87171]'
      }`}
    >
      {/* Top Row: Trick Number, Led Suit & Outcome Badge */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="font-mono font-bold text-xs sm:text-sm text-[#282119] dark:text-[#F4F6FA] tabular-nums">
            Trick #{entry.trickNumber}
          </span>
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white/90 border border-[#DFD3C1] text-[11px] font-semibold text-[#3B3027] dark:bg-[#1A202D] dark:border-white/12 dark:text-[#E2E8F0]">
            <span>Led:</span>
            <span className={redSuit ? 'text-[#C81E1E] dark:text-[#F87171]' : 'text-[#141A21] dark:text-white'}>
              {entry.ledSuitSymbol}
            </span>
            <span>{entry.ledSuitLabel}</span>
          </span>
        </div>

        <span
          className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-extrabold tracking-wide uppercase ${
            isSuccess ? 'bg-[#1F613E] text-white' : 'bg-[#B83227] text-white'
          }`}
        >
          {isSuccess ? (
            <CheckCircle2 className="w-3 h-3 shrink-0" aria-hidden="true" />
          ) : (
            <AlertTriangle className="w-3 h-3 shrink-0" aria-hidden="true" />
          )}
          {isSuccess ? 'Successful' : 'Failed · Cut'}
        </span>
      </div>

      {/* Cards Played in Exact Chronological Play Order */}
      <div className="flex flex-wrap items-end gap-2 sm:gap-2.5">
        {entry.plays.map((play, idx) => (
          <div
            key={`${entry.trickNumber}-${play.order}-${play.card.id}`}
            className={`flex flex-col items-center gap-1 rounded-xl px-2 py-1.5 border ${
              play.isOffSuitCut
                ? 'bg-[#FDE2DE] border-[#DF8B81] dark:bg-[#3A1919] dark:border-[#F87171]/45'
                : play.isHighestLed
                  ? isSuccess
                    ? 'bg-[#DCF0E2] border-[#7DC496] dark:bg-[#153526] dark:border-[#34D399]/45'
                    : 'bg-[#FDF1D6] border-[#DDB65E] dark:bg-[#312511] dark:border-[#F59E0B]/45'
                  : 'bg-[#FBF8F1] border-[#E5DAC8] dark:bg-[#191F2C] dark:border-white/10'
            }`}
          >
            <div className="flex items-center gap-1 text-[10px] font-bold leading-none">
              <span className="font-mono text-[#6E6052] dark:text-[#9AA5B8] tabular-nums">#{idx + 1}</span>
              {play.isOffSuitCut ? (
                <span className="text-[#B42318] dark:text-[#FCA5A5] uppercase">Cut</span>
              ) : play.isHighestLed ? (
                <span className={isSuccess ? 'text-[#194F30] dark:text-[#6EE7B7]' : 'text-[#8E5810] dark:text-[#FCD34D]'}>
                  {isSuccess ? 'High' : 'Collects'}
                </span>
              ) : play.isLead ? (
                <span className="text-[#4F4338] dark:text-[#CBD5E1]">Lead</span>
              ) : null}
            </div>

            <PlayingCard
              card={play.card}
              size="xs"
              highlighted={play.isHighestLed && isSuccess}
            />

            <span
              className="text-[11px] font-semibold text-[#282119] dark:text-[#E2E8F0] max-w-[68px] truncate text-center leading-tight"
              title={play.playerName}
            >
              {play.playerName}
            </span>
          </div>
        ))}
      </div>

      {/* Outcome & Failure Details */}
      <div className="space-y-1 text-xs leading-snug">
        {entry.failureReason && (
          <p className="font-semibold text-[#9F241B] dark:text-[#FCA5A5]">
            <span className="font-bold">Reason:</span> {entry.failureReason}
          </p>
        )}
        <p className={isSuccess ? 'text-[#1D4B2B] dark:text-[#A7F3D0] font-medium' : 'text-[#5C2B25] dark:text-[#FECACA] font-medium'}>
          {entry.outcomeText}
        </p>
        {entry.newlyFinishedNames.length > 0 && (
          <p className="inline-flex items-center gap-1 text-[#194F30] dark:text-[#6EE7B7] font-semibold pt-0.5">
            <Sparkles className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>
              {entry.newlyFinishedNames.length > 1
                ? `${entry.newlyFinishedNames.join(' & ')} finished safe on this trick`
                : `${entry.newlyFinishedNames[0]} finished safe on this trick`}
            </span>
          </p>
        )}
      </div>
    </li>
  );
};
