import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  ChevronLeft,
  ChevronRight,
  Flag,
  Info,
  Medal,
  RefreshCw,
  ShieldCheck,
  Trophy,
  UserPlus,
  X,
} from 'lucide-react';
import { PlayerAvatar } from '../components/BotAvatar';
import { HowPointsWorkModal } from '../components/HowPointsWorkModal';
import { SkeuoPanel, SkeuoTopBar } from '../components/SkeuoUI';
import { fetchLeaderboard, reportPlayerAvatar } from '../lib/profileClient';
import {
  DOUBLE_DECK_PLAYER_COUNTS,
  SINGLE_DECK_PLAYER_COUNTS,
  formatSignedPoints,
  getDeckModeForPlayerCount,
  type DeckMode,
  type LeaderboardPeriod,
  type RankedPlayerCount,
} from '../lib/rankingConfig';
import type { AuthenticatedAccountDetails } from '../server/authService';
import type { LeaderboardEntry, LeaderboardPageResponse } from '../server/leaderboardService';

interface LeaderboardScreenProps {
  account: AuthenticatedAccountDetails | null;
  onOpenRegistration: () => void;
  onBack: () => void;
}

const PERIOD_LABELS: ReadonlyArray<{ id: LeaderboardPeriod; label: string }> = [
  { id: 'weekly', label: 'Weekly' },
  { id: 'monthly', label: 'Monthly' },
  { id: 'all_time', label: 'All Time' },
];

const PAGE_SIZE = 25;

const RankBadge: React.FC<{ rank: number }> = ({ rank }) => {
  if (rank === 1) {
    return (
      <span
        data-testid="leaderboard-medal-gold"
        className="w-8 h-8 rounded-full inline-flex items-center justify-center font-mono text-xs font-black text-[#3B2504] shrink-0 tabular-nums"
        style={{
          background: 'radial-gradient(circle at 32% 28%, #FCE9A4 0%, #D9A73E 62%, #A67418 100%)',
          border: '1px solid #8F6312',
          boxShadow: 'inset 0 1px 1px rgba(255,255,255,0.8), 0 2px 6px rgba(133,90,14,0.35)',
        }}
        title="1st Place"
      >
        #1
      </span>
    );
  }
  if (rank === 2) {
    return (
      <span
        data-testid="leaderboard-medal-silver"
        className="w-8 h-8 rounded-full inline-flex items-center justify-center font-mono text-xs font-black text-[#262930] shrink-0 tabular-nums"
        style={{
          background: 'radial-gradient(circle at 32% 28%, #FFFFFF 0%, #D5DCE6 62%, #A5B0BF 100%)',
          border: '1px solid #8793A4',
          boxShadow: 'inset 0 1px 1px rgba(255,255,255,0.9), 0 2px 6px rgba(38,44,58,0.24)',
        }}
        title="2nd Place"
      >
        #2
      </span>
    );
  }
  if (rank === 3) {
    return (
      <span
        data-testid="leaderboard-medal-bronze"
        className="w-8 h-8 rounded-full inline-flex items-center justify-center font-mono text-xs font-black text-[#3A1D0A] shrink-0 tabular-nums"
        style={{
          background: 'radial-gradient(circle at 32% 28%, #F0C49E 0%, #C27B46 64%, #8F5225 100%)',
          border: '1px solid #75401B',
          boxShadow: 'inset 0 1px 1px rgba(255,255,255,0.65), 0 2px 6px rgba(84,42,14,0.28)',
        }}
        title="3rd Place"
      >
        #3
      </span>
    );
  }
  return (
    <span className="w-8 h-8 rounded-full inline-flex items-center justify-center font-mono text-xs font-bold text-[#4F4336] dark:text-[#BCC7DA] skeuo-recessed shrink-0 tabular-nums">
      #{rank}
    </span>
  );
};

const LeaderboardRow: React.FC<{
  entry: LeaderboardEntry;
  isCurrentUser: boolean;
  onReportAvatar?: (entry: LeaderboardEntry) => void;
}> = ({ entry, isCurrentUser, onReportAvatar }) => {
  const top3Border =
    entry.rank === 1
      ? 'border-[#D4A63E] dark:border-[#EAB308]/60 bg-[#FFFDF5] dark:bg-[#231D11]'
      : entry.rank === 2
        ? 'border-[#B8C0CC] dark:border-[#94A3B8]/45 bg-[#FAFBFD] dark:bg-[#1B2230]'
        : entry.rank === 3
          ? 'border-[#CE9367] dark:border-[#D97706]/45 bg-[#FDF8F3] dark:bg-[#221A14]'
          : 'border-[#E0D4BE] dark:border-[#2B3548]';

  return (
    <div
      data-testid={`leaderboard-row-${entry.rank}`}
      data-current-user={isCurrentUser ? 'true' : 'false'}
      className={`rounded-2xl border px-3 sm:px-4 py-2.5 flex items-center gap-2.5 sm:gap-3.5 transition-colors ${
        isCurrentUser
          ? 'ring-2 ring-[#1F7A47] dark:ring-[#F97316] bg-[#EDF8F1] dark:bg-[#192822] border-[#7EC199] dark:border-[#F97316]/70'
          : `skeuo-card-inset ${top3Border}`
      }`}
    >
      <RankBadge rank={entry.rank} />

      <PlayerAvatar
        name={entry.displayName}
        type="human"
        avatarColor="#1F5C3B"
        avatarId={entry.avatarId}
        customAvatarUrl={entry.customAvatarUrl}
        playerId={entry.playerId}
        size="sm"
        animated={false}
      />

      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="font-display text-sm sm:text-base font-bold text-[#231D17] dark:text-[#F4F7FC] truncate">
            {entry.displayName}
          </span>
          {isCurrentUser && (
            <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wide bg-[#1B683E] text-white dark:bg-[#F97316] shrink-0">
              You
            </span>
          )}
          {!isCurrentUser && entry.customAvatarUrl && onReportAvatar && (
            <button
              type="button"
              onClick={() => onReportAvatar(entry)}
              title="Report inappropriate photo"
              aria-label={`Report ${entry.displayName}'s profile photo`}
              className="p-1 rounded-full text-[#8B7A66] hover:text-[#B42318] dark:text-[#8A98B0] dark:hover:text-[#FCA5A5] cursor-pointer shrink-0"
            >
              <Flag className="w-3 h-3" aria-hidden="true" />
            </button>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-[#645748] dark:text-[#9AA7BD] tabular-nums">
          <span>{entry.gamesPlayed} {entry.gamesPlayed === 1 ? 'game' : 'games'}</span>
          <span className="text-[#166534] dark:text-[#4ADE80] font-semibold">
            {entry.safePercentage}% Safe
          </span>
          <span className="text-[#B91C1C] dark:text-[#F87171] font-semibold">
            {entry.donkeyPercentage}% Donkey
          </span>
        </div>
      </div>

      <div className="text-right shrink-0 tabular-nums">
        <div
          className={`font-mono text-sm sm:text-base font-extrabold ${
            entry.points >= 0
              ? 'text-[#166534] dark:text-[#4ADE80]'
              : 'text-[#B91C1C] dark:text-[#F87171]'
          }`}
        >
          {formatSignedPoints(entry.points)}
        </div>
        <div className="text-[10px] font-bold uppercase tracking-wider text-[#7A6B5C] dark:text-[#8A98B0]">
          pts
        </div>
      </div>
    </div>
  );
};

export const LeaderboardScreen: React.FC<LeaderboardScreenProps> = ({
  account,
  onOpenRegistration,
  onBack,
}) => {
  const [deckMode, setDeckMode] = useState<DeckMode>('single');
  const [singlePlayerCount, setSinglePlayerCount] = useState<RankedPlayerCount>(4);
  const [doublePlayerCount, setDoublePlayerCount] = useState<RankedPlayerCount>(7);
  const playerCount = deckMode === 'single' ? singlePlayerCount : doublePlayerCount;
  const visiblePlayerCounts =
    deckMode === 'single' ? SINGLE_DECK_PLAYER_COUNTS : DOUBLE_DECK_PLAYER_COUNTS;
  const [period, setPeriod] = useState<LeaderboardPeriod>('weekly');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<LeaderboardPageResponse | null>(null);
  const [showHowPointsWork, setShowHowPointsWork] = useState(false);
  const [reportingEntry, setReportingEntry] = useState<LeaderboardEntry | null>(null);
  const [reportReason, setReportReason] = useState('');
  const [reportSubmitting, setReportSubmitting] = useState(false);
  const [reportFeedback, setReportFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(
    null
  );

  const handleSubmitAvatarReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reportingEntry) return;
    setReportSubmitting(true);
    setReportFeedback(null);
    const res = await reportPlayerAvatar(reportingEntry.playerId, reportReason);
    setReportSubmitting(false);
    if (!res.ok) {
      setReportFeedback({ kind: 'err', text: res.error });
      return;
    }
    setReportFeedback({ kind: 'ok', text: 'Report submitted for review. Thank you.' });
    setReportReason('');
  };

  const loadLeaderboard = useCallback(
    async (targetCount: RankedPlayerCount, targetPeriod: LeaderboardPeriod, targetPage: number) => {
      setLoading(true);
      setError(null);
      const res = await fetchLeaderboard({
        playerCount: targetCount,
        period: targetPeriod,
        page: targetPage,
        pageSize: PAGE_SIZE,
      });
      if (!res.ok) {
        setError(res.error);
        setLoading(false);
        return;
      }
      setData(res.data);
      setLoading(false);
    },
    []
  );

  useEffect(() => {
    void loadLeaderboard(playerCount, period, page);
  }, [playerCount, period, page, loadLeaderboard]);

  const isVerifiedPlayer = Boolean(account?.isVerifiedRegistered);
  const viewerInVisiblePage = Boolean(
    data?.viewerEntry && data.entries.some((e) => e.playerId === data.viewerEntry?.playerId)
  );
  const totalPages = data ? Math.max(1, Math.ceil(data.totalPlayers / data.pageSize)) : 1;

  return (
    <div
      data-testid="leaderboard-screen"
      className="min-h-dvh skeuo-canvas overflow-x-hidden flex flex-col pl-[env(safe-area-inset-left,0px)] pr-[env(safe-area-inset-right,0px)]"
    >
      <SkeuoTopBar
        title="Leaderboard"
        subtitle="Global Ranked Standings"
        onBack={onBack}
        backLabel="Home"
        rightSlot={
          <button
            type="button"
            data-testid="how-points-work-button"
            onClick={() => setShowHowPointsWork(true)}
            className="skeuo-btn-ivory min-h-[38px] px-3 sm:px-3.5 py-1.5 rounded-full text-xs font-bold text-[#1B4930] dark:text-[#FBBF24] inline-flex items-center gap-1.5 cursor-pointer shrink-0"
          >
            <Info className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>How Points Work</span>
          </button>
        }
      />

      <main className="flex-1 w-full max-w-3xl mx-auto px-3 sm:px-6 pt-2 pb-[calc(env(safe-area-inset-bottom,0px)+2rem)] space-y-4">
        {/* Non-intrusive Guest Invitation Banner */}
        {!isVerifiedPlayer && (
          <SkeuoPanel
            data-testid="leaderboard-guest-banner"
            className="px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-[#D4B46A] dark:border-[#9A6F26]/65"
          >
            <div className="flex items-start gap-2.5 min-w-0">
              <span className="w-9 h-9 rounded-full bg-[#FDF3D7] dark:bg-[#2F2414] border border-[#D4AF54] dark:border-[#9A6F26] flex items-center justify-center text-[#9A6512] dark:text-[#FBBF24] shrink-0">
                <ShieldCheck className="w-4 h-4" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <div className="font-display text-sm font-bold text-[#231D17] dark:text-[#F4F7FC]">
                  Compete on the Global Leaderboard
                </div>
                <p className="text-xs text-[#645748] dark:text-[#9AA7BD] leading-relaxed">
                  Guests can browse standings and play all modes freely. Sign in with Google to
                  earn ranking points in ranked public tables.
                </p>
              </div>
            </div>
            <button
              type="button"
              data-testid="leaderboard-create-profile-cta"
              onClick={onOpenRegistration}
              className="min-h-[40px] px-4 py-2 rounded-xl skeuo-btn-emerald midnight-action-orange text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
            >
              <UserPlus className="w-3.5 h-3.5" aria-hidden="true" />
              Sign In
            </button>
          </SkeuoPanel>
        )}

        {/* Controls Panel: Deck Mode + Player-Count Category Tabs + Time Period Filters */}
        <SkeuoPanel screws className="p-3.5 sm:p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 flex-wrap">
              <Trophy className="w-4 h-4 text-[#A6781E] dark:text-[#FBBF24]" aria-hidden="true" />
              <span className="font-display text-sm sm:text-base font-bold text-[#231D17] dark:text-[#F4F7FC]">
                {playerCount}-Player Rankings
              </span>
              <span className="text-[11px] font-bold px-2 py-0.5 rounded-md skeuo-recessed text-[#1B4930] dark:text-[#5EEAD4]">
                {getDeckModeForPlayerCount(playerCount) === 'double'
                  ? 'Double Deck · 2 Decks'
                  : 'Single Deck'}
              </span>
              {data && (
                <span className="text-xs font-mono text-[#645748] dark:text-[#9AA7BD] tabular-nums">
                  ({data.totalPlayers} ranked)
                </span>
              )}
            </div>

            <button
              type="button"
              onClick={() => void loadLeaderboard(playerCount, period, page)}
              disabled={loading}
              aria-label="Refresh leaderboard"
              className="skeuo-btn-silver w-9 h-9 rounded-full flex items-center justify-center text-[#2C241B] dark:text-[#E6ECF7] cursor-pointer disabled:opacity-60"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            </button>
          </div>

          {/* Single Deck (2–6P) vs Double Deck (7–12P) Switcher */}
          <div
            role="tablist"
            aria-label="Deck category"
            className="grid grid-cols-2 gap-1.5 p-1 rounded-2xl skeuo-segment-track"
          >
            {(
              [
                { id: 'single', label: 'Single Deck (2–6P)' },
                { id: 'double', label: 'Double Deck (7–12P)' },
              ] as const
            ).map((modeOption) => {
              const active = deckMode === modeOption.id;
              return (
                <button
                  key={modeOption.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  data-testid={`leaderboard-deck-${modeOption.id}`}
                  onClick={() => {
                    setDeckMode(modeOption.id);
                    setPage(1);
                  }}
                  className={`min-h-[38px] px-2 rounded-xl text-xs sm:text-sm font-bold transition-all cursor-pointer inline-flex items-center justify-center gap-1.5 ${
                    active
                      ? 'skeuo-option-selected'
                      : 'text-[#645748] dark:text-[#9AA7BD] hover:text-[#231D17] dark:hover:text-[#F4F7FC]'
                  }`}
                >
                  {active && <Check className="w-3.5 h-3.5 stroke-[3] shrink-0" aria-hidden="true" />}
                  <span>{modeOption.label}</span>
                </button>
              );
            })}
          </div>

          {/* Player Count Category Selector */}
          <div
            role="tablist"
            aria-label="Player count category"
            className={`grid gap-1.5 ${deckMode === 'double' ? 'grid-cols-6' : 'grid-cols-5'}`}
          >
            {visiblePlayerCounts.map((count) => {
              const active = playerCount === count;
              return (
                <button
                  key={count}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  data-testid={`leaderboard-tab-${count}p`}
                  onClick={() => {
                    if (deckMode === 'single') {
                      setSinglePlayerCount(count);
                    } else {
                      setDoublePlayerCount(count);
                    }
                    setPage(1);
                  }}
                  className={`min-h-[40px] px-1.5 rounded-xl text-xs sm:text-sm font-display font-bold transition-all cursor-pointer inline-flex items-center justify-center gap-1 ${
                    active
                      ? 'skeuo-option-selected'
                      : 'skeuo-btn-ivory text-[#3A2E25] dark:text-[#DCE5F4]'
                  }`}
                >
                  {active && <Check className="w-3.5 h-3.5 stroke-[3] shrink-0" aria-hidden="true" />}
                  <span>{count}P</span>
                </button>
              );
            })}
          </div>

          {/* Weekly / Monthly / All Time Filter */}
          <div
            role="tablist"
            aria-label="Ranking time period"
            className="grid grid-cols-3 gap-1.5 p-1 rounded-2xl skeuo-segment-track"
          >
            {PERIOD_LABELS.map((item) => {
              const active = period === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  data-testid={`leaderboard-period-${item.id}`}
                  onClick={() => {
                    setPeriod(item.id);
                    setPage(1);
                  }}
                  className={`min-h-[38px] px-2 rounded-xl text-xs sm:text-sm font-bold transition-all cursor-pointer inline-flex items-center justify-center gap-1.5 ${
                    active
                      ? 'skeuo-option-selected'
                      : 'text-[#645748] dark:text-[#9AA7BD] hover:text-[#231D17] dark:hover:text-[#F4F7FC]'
                  }`}
                >
                  {active && <Check className="w-3.5 h-3.5 stroke-[3] shrink-0" aria-hidden="true" />}
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>
        </SkeuoPanel>

        {/* Pinned Current Player Rank Card when outside current page / outside Top 100 */}
        {data?.viewerEntry && !viewerInVisiblePage && (
          <SkeuoPanel data-testid="leaderboard-your-rank-card" className="p-3.5 space-y-2">
            <div className="text-[11px] font-bold uppercase tracking-wider text-[#1B4930] dark:text-[#FBBF24] flex items-center gap-1.5">
              <Medal className="w-3.5 h-3.5" aria-hidden="true" />
              Your Current Standing ({playerCount}P ·{' '}
              {PERIOD_LABELS.find((p) => p.id === period)?.label})
            </div>
            <LeaderboardRow entry={data.viewerEntry} isCurrentUser />
          </SkeuoPanel>
        )}

        {/* Standings List */}
        <SkeuoPanel className="p-3.5 sm:p-4 space-y-2.5">
          {loading ? (
            <div className="py-12 text-center space-y-2" data-testid="leaderboard-loading">
              <RefreshCw className="w-6 h-6 animate-spin mx-auto text-[#1B4930] dark:text-[#FBBF24]" />
              <p className="text-sm font-semibold text-[#5E5244] dark:text-[#9AA7BD]">
                Loading verified rankings...
              </p>
            </div>
          ) : error ? (
            <div className="py-10 text-center space-y-3" data-testid="leaderboard-error">
              <AlertCircle className="w-7 h-7 mx-auto text-[#B91C1C] dark:text-[#F87171]" />
              <p className="text-sm font-semibold text-[#9A2511] dark:text-[#FCA5A5]">{error}</p>
              <button
                type="button"
                onClick={() => void loadLeaderboard(playerCount, period, page)}
                className="min-h-[40px] px-4 py-2 rounded-xl skeuo-btn-ivory text-xs font-bold cursor-pointer"
              >
                Try Again
              </button>
            </div>
          ) : !data || data.entries.length === 0 ? (
            <div className="py-10 px-4 text-center space-y-2.5" data-testid="leaderboard-empty">
              <span className="w-12 h-12 rounded-full mx-auto bg-[#F5ECD9] dark:bg-[#1E2635] border border-[#D8C6A2] dark:border-[#344056] flex items-center justify-center text-[#9A6512] dark:text-[#FBBF24]">
                <Trophy className="w-6 h-6" aria-hidden="true" />
              </span>
              <h3 className="font-display text-base font-bold text-[#231D17] dark:text-[#F4F7FC]">
                No Ranked {playerCount}P Matches Yet
              </h3>
              <p className="text-xs sm:text-sm text-[#645748] dark:text-[#9AA7BD] max-w-md mx-auto leading-relaxed">
                Complete an eligible ranked {playerCount}-player public online match with verified
                players (no bots) to claim the #1 spot for this period.
              </p>
            </div>
          ) : (
            <>
              <div className="space-y-2">
                {data.entries.map((entry) => (
                  <LeaderboardRow
                    key={entry.playerId}
                    entry={entry}
                    isCurrentUser={Boolean(account && entry.playerId === account.playerId)}
                    onReportAvatar={(target) => {
                      setReportingEntry(target);
                      setReportReason('');
                      setReportFeedback(null);
                    }}
                  />
                ))}
              </div>

              {totalPages > 1 && (
                <div className="pt-2 flex items-center justify-between gap-2 border-t border-[#E0D4BE] dark:border-[#2B3548]">
                  <button
                    type="button"
                    disabled={page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className="min-h-[38px] px-3 py-1.5 rounded-xl skeuo-btn-ivory text-xs font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-45"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
                    Previous
                  </button>
                  <span className="text-xs font-mono font-bold text-[#5E5244] dark:text-[#9AA7BD] tabular-nums">
                    Page {page} of {totalPages}
                  </span>
                  <button
                    type="button"
                    disabled={!data.hasMore}
                    onClick={() => setPage((p) => p + 1)}
                    className="min-h-[38px] px-3 py-1.5 rounded-xl skeuo-btn-ivory text-xs font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-45"
                  >
                    Next
                    <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              )}
            </>
          )}
        </SkeuoPanel>
      </main>

      {reportingEntry && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Report ${reportingEntry.displayName}'s photo`}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-[2px] p-4"
        >
          <SkeuoPanel className="w-full max-w-sm p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display text-base font-bold text-[#231D17] dark:text-[#F4F7FC]">
                Report Profile Photo
              </h3>
              <button
                type="button"
                onClick={() => setReportingEntry(null)}
                aria-label="Close report dialog"
                className="w-8 h-8 rounded-full skeuo-btn-silver inline-flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
            <p className="text-xs text-[#645748] dark:text-[#9AA7BD]">
              Let our moderators know why <strong>{reportingEntry.displayName}</strong>’s custom photo should be reviewed.
            </p>
            <form onSubmit={(e) => void handleSubmitAvatarReport(e)} className="space-y-3">
              <textarea
                rows={3}
                maxLength={300}
                required
                minLength={3}
                value={reportReason}
                onChange={(e) => setReportReason(e.target.value)}
                placeholder="Briefly describe the issue..."
                className="w-full rounded-xl skeuo-input px-3 py-2 text-xs text-[#231D17] dark:text-[#F4F7FC]"
              />
              {reportFeedback && (
                <p
                  role="status"
                  className={`text-xs font-semibold ${
                    reportFeedback.kind === 'ok'
                      ? 'text-[#15623A] dark:text-[#86EFAC]'
                      : 'text-[#B42318] dark:text-[#FCA5A5]'
                  }`}
                >
                  {reportFeedback.text}
                </p>
              )}
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setReportingEntry(null)}
                  className="min-h-[36px] px-3 py-1 rounded-xl skeuo-btn-silver text-xs font-bold cursor-pointer"
                >
                  Close
                </button>
                <button
                  type="submit"
                  disabled={reportSubmitting || reportFeedback?.kind === 'ok'}
                  className="min-h-[36px] px-4 py-1 rounded-xl bg-[#B42318] text-white text-xs font-bold cursor-pointer disabled:opacity-60"
                >
                  {reportSubmitting ? 'Sending…' : 'Submit Report'}
                </button>
              </div>
            </form>
          </SkeuoPanel>
        </div>
      )}

      <HowPointsWorkModal open={showHowPointsWork} onClose={() => setShowHowPointsWork(false)} />
    </div>
  );
};
