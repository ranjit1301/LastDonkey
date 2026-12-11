import React from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ChevronDown } from 'lucide-react';
import {
  HISTORY_PAGE_SIZE,
  paginateHistoryEntries,
  type ProfileAccordionSectionId,
  type ProfileHistorySectionId,
} from '../lib/profileAccordion';
import type { GameHistoryEntry } from '../server/profileStore';

export interface ProfileAccordionSectionProps {
  sectionId: ProfileAccordionSectionId;
  title: string;
  icon: React.ReactNode;
  summary?: React.ReactNode;
  count?: number;
  countClassName?: string;
  isExpanded: boolean;
  onToggle: () => void;
  testId: string;
  children?: React.ReactNode;
}

export const ProfileAccordionSection: React.FC<ProfileAccordionSectionProps> = ({
  sectionId,
  title,
  icon,
  summary,
  count,
  countClassName = 'text-[#635648] dark:text-[#9AA5B8]',
  isExpanded,
  onToggle,
  testId,
  children,
}) => {
  const buttonId = `profile-accordion-trigger-${sectionId}`;
  const panelId = `profile-accordion-panel-${sectionId}`;

  return (
    <section
      data-testid={testId}
      data-expanded={isExpanded ? 'true' : 'false'}
      className="rounded-[24px] skeuo-panel overflow-hidden transition-colors"
    >
      <h2 className="m-0">
        <button
          id={buttonId}
          type="button"
          data-testid={`accordion-toggle-${sectionId}`}
          aria-expanded={isExpanded}
          aria-controls={panelId}
          onClick={onToggle}
          className="w-full min-h-[56px] px-4 sm:px-5 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-[#EFE7D8]/60 active:bg-[#E7DEC9] dark:hover:bg-white/[0.04] dark:active:bg-white/[0.07] transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#1F613E] dark:focus-visible:ring-[#34D399]"
        >
          <span className="flex items-center gap-2.5 min-w-0">
            <span className="w-8 h-8 rounded-full skeuo-btn-silver inline-flex items-center justify-center shrink-0">
              {icon}
            </span>
            <span className="font-display text-base sm:text-lg font-bold text-[#282119] dark:text-[#F4F6FA] truncate">
              {title}
            </span>
            {typeof count === 'number' && (
              <span
                className={`text-xs font-mono font-semibold tabular-nums shrink-0 ${countClassName}`}
              >
                ({count})
              </span>
            )}
          </span>

          <span className="flex items-center gap-2.5 shrink-0">
            {summary && (
              <span className="hidden sm:inline-flex items-center text-[11px] font-mono font-semibold text-[#635648] dark:text-[#9AA5B8] tabular-nums">
                {summary}
              </span>
            )}
            <ChevronDown
              aria-hidden="true"
              className={`w-4 h-4 shrink-0 transition-transform duration-200 ${
                isExpanded
                  ? 'rotate-180 text-[#1B4930] dark:text-[#6EE7B7]'
                  : 'text-[#635648] dark:text-[#9AA5B8]'
              }`}
            />
          </span>
        </button>
      </h2>

      <AnimatePresence initial={false}>
        {isExpanded && (
          <motion.div
            id={panelId}
            role="region"
            aria-labelledby={buttonId}
            data-testid={`accordion-panel-${sectionId}`}
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.2, ease: 'easeInOut' }}
            className="overflow-hidden"
          >
            <div className="px-4 sm:px-5 pb-4 sm:pb-5 pt-1 border-t border-[#E3D8C5] dark:border-white/10">
              {children}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
};

export interface ProfilePaginatedHistoryListProps {
  sectionId: ProfileHistorySectionId;
  entries: readonly GameHistoryEntry[];
  visibleLimit: number;
  emptyMessage: string;
  onLoadMore: () => void;
  renderEntry: (entry: GameHistoryEntry) => React.ReactNode;
}

export const ProfilePaginatedHistoryList: React.FC<ProfilePaginatedHistoryListProps> = ({
  sectionId,
  entries,
  visibleLimit,
  emptyMessage,
  onLoadMore,
  renderEntry,
}) => {
  const slice = paginateHistoryEntries(entries, visibleLimit, HISTORY_PAGE_SIZE);

  if (slice.totalCount === 0) {
    return (
      <div className="mt-2.5 rounded-2xl skeuo-recessed border border-dashed border-[#C7BA9F] dark:border-white/15 px-4 py-5 text-center text-xs text-[#635648] dark:text-[#9AA5B8]">
        {emptyMessage}
      </div>
    );
  }

  return (
    <div className="mt-2.5 space-y-2.5">
      {slice.totalCount > HISTORY_PAGE_SIZE && (
        <div
          data-testid={`history-count-${sectionId}`}
          className="text-[11px] font-medium text-[#635648] dark:text-[#9AA5B8] tabular-nums"
        >
          Showing latest {slice.visibleCount} of {slice.totalCount} games
        </div>
      )}

      <div className="space-y-2.5">{slice.visibleEntries.map((entry) => renderEntry(entry))}</div>

      {slice.hasMore && (
        <div className="pt-1 flex justify-center">
          <button
            type="button"
            data-testid={`load-more-${sectionId}`}
            onClick={onLoadMore}
            className="w-full sm:w-auto min-h-[42px] px-5 py-2 rounded-xl skeuo-btn-ivory text-xs font-bold text-[#282119] dark:text-[#F1F5F9] inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <span>
              Load More ({slice.nextBatchCount} more · {slice.remainingCount} remaining)
            </span>
            <ChevronDown className="w-3.5 h-3.5 text-[#1B4930] dark:text-[#6EE7B7]" aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );
};
