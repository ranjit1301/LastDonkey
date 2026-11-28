import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  BarChart3,
  Bot,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  Eye,
  EyeOff,
  Globe,
  KeyRound,
  RefreshCw,
  ShieldCheck,
  Trophy,
  UserCheck,
} from 'lucide-react';
import { AvatarPicker } from '../components/AvatarPicker';
import { PlayerAvatar } from '../components/BotAvatar';
import {
  ProfileAccordionSection,
  ProfilePaginatedHistoryList,
} from '../components/ProfileAccordion';
import { DIFFICULTY_META } from '../engine';
import { getBotAvatarById } from '../lib/botAvatars';
import {
  DEFAULT_EXPANDED_PROFILE_SECTION,
  HISTORY_PAGE_SIZE,
  createInitialHistoryVisibleCounts,
  getNextHistoryVisibleLimit,
  partitionCompletedHistory,
  toggleProfileAccordionSection,
  type ProfileAccordionSectionId,
  type ProfileHistorySectionId,
} from '../lib/profileAccordion';
import {
  fetchMyProfile,
  recoverProfileByCode,
  rotateMyRecoveryCode,
  updateMyProfile,
} from '../lib/profileClient';
import { copyTextWithFallback } from '../lib/roomInvite';
import type {
  GameHistoryEntry,
  PlayerModeStats,
  PlayerProfileSummary,
  ProfileWithHistory,
} from '../server/profileStore';

interface ProfileScreenProps {
  initialData: ProfileWithHistory | null;
  initialRecoveryCode?: string;
  defaultExpandedSection?: ProfileAccordionSectionId | null;
  onProfileSynced: (data: ProfileWithHistory, recoveryCode?: string) => void;
  onBack: () => void;
}

function formatDateTime(ts: number | null): string {
  if (!ts) return '';
  try {
    return new Intl.DateTimeFormat(undefined, {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    }).format(new Date(ts));
  } catch {
    return '';
  }
}

const StatsCard: React.FC<{
  title: string;
  subtitle: string;
  icon: React.ReactNode;
  stats: PlayerModeStats;
  accentClass: string;
  testId: string;
}> = ({ title, subtitle, icon, stats, accentClass, testId }) => (
  <div
    data-testid={testId}
    className="rounded-2xl bg-[#FAF5ED] border border-[#DFD3C1] p-3.5 sm:p-4 space-y-2.5"
  >
    <div className="flex items-start justify-between gap-2">
      <div className="min-w-0">
        <h3 className="font-display text-base font-bold text-[#261E18] flex items-center gap-2">
          {icon}
          <span className="truncate">{title}</span>
        </h3>
        <p className="text-[11px] text-[#6E6052] mt-0.5">{subtitle}</p>
      </div>
      <span
        className={`px-2 py-0.5 rounded-lg text-xs font-mono font-bold tabular-nums shrink-0 ${accentClass}`}
      >
        {stats.winPercentage}% Win
      </span>
    </div>

    <div className="grid grid-cols-4 gap-1.5 sm:gap-2 text-center tabular-nums">
      <div className="rounded-xl bg-[#F4ECE0] border border-[#E4D8C6] py-2 px-1">
        <div className="font-mono text-base sm:text-lg font-bold text-[#261E18]">
          {stats.gamesPlayed}
        </div>
        <div className="text-[11px] font-medium text-[#6E6052]">Played</div>
      </div>
      <div className="rounded-xl bg-[#F4ECE0] border border-[#E4D8C6] py-2 px-1">
        <div className="font-mono text-base sm:text-lg font-bold text-[#2E6340]">{stats.wins}</div>
        <div className="text-[11px] font-medium text-[#6E6052]">Wins</div>
      </div>
      <div className="rounded-xl bg-[#F4ECE0] border border-[#E4D8C6] py-2 px-1">
        <div className="font-mono text-base sm:text-lg font-bold text-[#B92D14]">
          {stats.losses}
        </div>
        <div className="text-[11px] font-medium text-[#6E6052]">Losses</div>
      </div>
      <div className="rounded-xl bg-[#F4ECE0] border border-[#E4D8C6] py-2 px-1">
        <div className="font-mono text-base sm:text-lg font-bold text-[#9A5B00]">
          {stats.winPercentage}%
        </div>
        <div className="text-[11px] font-medium text-[#6E6052]">Win %</div>
      </div>
    </div>
  </div>
);

const HistoryCard: React.FC<{
  entry: GameHistoryEntry;
}> = ({ entry }) => {
  const [expanded, setExpanded] = useState(false);

  const outcomeBadge = (() => {
    if (entry.status === 'ongoing') {
      return {
        label:
          entry.yourStatus === 'departed_safe' && entry.yourFinishOrder
            ? `Safe #${entry.yourFinishOrder} · Game in Progress`
            : 'Game in Progress',
        className: 'bg-[#FFF4DC] text-[#8A4F00] border-[#E7C67A]',
      };
    }
    if (entry.status === 'interrupted') {
      return {
        label: 'Interrupted',
        className: 'bg-[#EFE6D8] text-[#6E6052] border-[#D8CBB8]',
      };
    }
    if (entry.status === 'abandoned') {
      return {
        label: 'Abandoned',
        className: 'bg-[#EFE6D8] text-[#6E6052] border-[#D8CBB8]',
      };
    }
    if (entry.outcome === 'win') {
      return {
        label: entry.yourFinishOrder ? `Safe #${entry.yourFinishOrder} · Win` : 'Win',
        className: 'bg-[#EBF5EE] text-[#1E4A2C] border-[#B2D3BC]',
      };
    }
    if (entry.outcome === 'loss') {
      return {
        label:
          entry.yourStatus === 'exited_forfeit' ? 'Forfeit · Loss' : 'Last Donkey · Loss',
        className: 'bg-[#FEECE8] text-[#9A2511] border-[#E59887]',
      };
    }
    return {
      label: 'Exited Early',
      className: 'bg-[#EFE6D8] text-[#6E6052] border-[#D8CBB8]',
    };
  })();

  return (
    <div className="rounded-2xl bg-[#FAF5ED] border border-[#DFD3C1] p-3.5 sm:p-4 space-y-2.5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-bold ${
                entry.mode === 'practice_bots'
                  ? 'bg-[#EBF5EE] text-[#1E4A2C] border-[#B2D3BC]'
                  : 'bg-[#EFE6D8] text-[#3A2E25] border-[#D8CBB8]'
              }`}
            >
              {entry.mode === 'practice_bots' ? (
                <Bot className="w-3 h-3" aria-hidden="true" />
              ) : (
                <Globe className="w-3 h-3" aria-hidden="true" />
              )}
              {entry.mode === 'practice_bots' ? 'Practice' : 'Online'}
            </span>
            <span className="font-semibold text-sm text-[#261E18] truncate">
              {entry.tableName || (entry.roomCode ? `Room ${entry.roomCode}` : 'Last Donkey Match')}
            </span>
            {entry.roomCode && (
              <span className="font-mono text-[11px] font-bold text-[#D95732]">
                {entry.roomCode}
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[#6E6052] tabular-nums">
            <span>{entry.playerCount} players</span>
            <span>·</span>
            <span>{DIFFICULTY_META[entry.difficulty ?? 'easy'].label}</span>
            <span>·</span>
            <span>{entry.tricksPlayed} tricks</span>
            <span>·</span>
            <span>{formatDateTime(entry.completedAt ?? entry.startedAt)}</span>
          </div>
        </div>

        <span
          className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold shrink-0 ${outcomeBadge.className}`}
        >
          {outcomeBadge.label}
        </span>
      </div>

      {entry.status === 'completed' && entry.donkeyName && (
        <div className="text-xs text-[#5C4E41]">
          {entry.yourStatus === 'exited_forfeit'
            ? `Match ended by forfeit.`
            : `Last Donkey: `}
          {entry.yourStatus !== 'exited_forfeit' && (
            <strong className="text-[#261E18]">{entry.donkeyName}</strong>
          )}
        </div>
      )}

      {entry.status === 'ongoing' && (
        <div className="text-xs text-[#7D5106]">
          {entry.yourStatus === 'departed_safe'
            ? 'Your safe finishing rank is locked. Final outcome and stats update automatically when remaining players finish.'
            : 'Match is currently active.'}
        </div>
      )}

      {entry.standings.length > 0 && (
        <div>
          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            className="text-xs font-semibold text-[#365B40] hover:text-[#D95732] inline-flex items-center gap-1 cursor-pointer"
          >
            {expanded ? 'Hide Standings' : 'View Standings'}
            {expanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>

          {expanded && (
            <div className="mt-2 pt-2 border-t border-[#E6DAC7] divide-y divide-[#EDE2D2]">
              {entry.standings.map((s) => (
                <div
                  key={s.seatPlayerId}
                  className="py-1.5 flex items-center justify-between gap-2 text-xs"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <PlayerAvatar
                      name={s.name}
                      type={s.type}
                      avatarColor={s.avatarColor ?? '#365B40'}
                      avatarId={s.avatarId}
                      botAvatarId={s.avatarId}
                      playerId={s.seatPlayerId}
                      size="xs"
                      animated={false}
                    />
                    <span className="font-semibold text-[#261E18] truncate">
                      {s.name}
                      {s.seatPlayerId === entry.yourSeatPlayerId ? ' (You)' : ''}
                    </span>
                  </div>
                  <span className="font-mono font-semibold shrink-0 text-[#5C4E41]">
                    {s.finishOrder !== null
                      ? `#${s.finishOrder} Safe`
                      : s.isDonkey && !s.removed
                        ? 'Last Donkey'
                        : s.isDonkey && s.removed
                          ? 'Donkey · Exited'
                          : s.removed
                            ? 'Exited'
                            : entry.status === 'ongoing'
                              ? `${s.cardCount} cards`
                              : '—'}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export const ProfileScreen: React.FC<ProfileScreenProps> = ({
  initialData,
  initialRecoveryCode,
  defaultExpandedSection = DEFAULT_EXPANDED_PROFILE_SECTION,
  onProfileSynced,
  onBack,
}) => {
  const [data, setData] = useState<ProfileWithHistory | null>(initialData);
  const [recoveryCode, setRecoveryCode] = useState<string>(initialRecoveryCode ?? '');
  const [showRecoveryCode, setShowRecoveryCode] = useState(false);
  const [nicknameInput, setNicknameInput] = useState(initialData?.profile.nickname ?? '');
  const [avatarPickerOpen, setAvatarPickerOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'success' | 'error'; text: string } | null>(
    null
  );
  const [copiedKey, setCopiedKey] = useState<'id' | 'recovery' | null>(null);
  const [recoverOpen, setRecoverOpen] = useState(false);
  const [recoverInput, setRecoverInput] = useState('');
  const [recovering, setRecovering] = useState(false);
  const [expandedSection, setExpandedSection] = useState<ProfileAccordionSectionId | null>(
    defaultExpandedSection
  );
  const [historyVisibleCounts, setHistoryVisibleCounts] = useState<
    Record<ProfileHistorySectionId, number>
  >(() => createInitialHistoryVisibleCounts(HISTORY_PAGE_SIZE));

  const refreshProfile = async () => {
    setLoading(true);
    const res = await fetchMyProfile();
    setLoading(false);
    if (res.ok) {
      setData(res.data);
      setNicknameInput(res.data.profile.nickname);
      if (res.cachedRecoveryCode) setRecoveryCode(res.cachedRecoveryCode);
      onProfileSynced(res.data, res.cachedRecoveryCode);
    } else {
      setFeedback({ kind: 'error', text: res.error });
    }
  };

  useEffect(() => {
    void refreshProfile();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const profile: PlayerProfileSummary | null = data?.profile ?? null;
  const avatarProfile = getBotAvatarById(profile?.avatarId);

  const handleToggleSection = (sectionId: ProfileAccordionSectionId) => {
    setExpandedSection((prev) => toggleProfileAccordionSection(prev, sectionId));
  };

  const handleLoadMore = (sectionId: ProfileHistorySectionId, totalCount: number) => {
    setHistoryVisibleCounts((prev) => ({
      ...prev,
      [sectionId]: getNextHistoryVisibleLimit(prev[sectionId], totalCount, HISTORY_PAGE_SIZE),
    }));
  };

  const handleCopy = async (text: string, key: 'id' | 'recovery') => {
    await copyTextWithFallback(text);
    setCopiedKey(key);
    window.setTimeout(() => setCopiedKey(null), 1800);
  };

  const handleSaveNickname = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    setSaving(true);
    setFeedback(null);
    const res = await updateMyProfile({ nickname: nicknameInput });
    setSaving(false);
    if (!res.ok) {
      setFeedback({ kind: 'error', text: res.error });
      return;
    }
    if (data) {
      const next = { ...data, profile: res.profile };
      setData(next);
      setNicknameInput(res.profile.nickname);
      onProfileSynced(next, recoveryCode || undefined);
    }
    setFeedback({ kind: 'success', text: 'Profile nickname saved.' });
  };

  const handleSelectAvatar = async (avatarId: string) => {
    if (!avatarId || !profile) return;
    setSaving(true);
    setFeedback(null);
    const res = await updateMyProfile({ avatarId });
    setSaving(false);
    if (!res.ok) {
      setFeedback({ kind: 'error', text: res.error });
      return;
    }
    if (data) {
      const next = { ...data, profile: res.profile };
      setData(next);
      onProfileSynced(next, recoveryCode || undefined);
    }
    setAvatarPickerOpen(false);
    setFeedback({ kind: 'success', text: 'Profile avatar updated.' });
  };

  const handleRotateCode = async () => {
    setFeedback(null);
    const res = await rotateMyRecoveryCode();
    if (!res.ok) {
      setFeedback({ kind: 'error', text: res.error });
      return;
    }
    setRecoveryCode(res.recoveryCode);
    setShowRecoveryCode(true);
    if (data) onProfileSynced(data, res.recoveryCode);
    setFeedback({
      kind: 'success',
      text: 'New Recovery Code generated. Save it safely to restore your profile on another device.',
    });
  };

  const handleRecoverSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!recoverInput.trim()) return;
    setRecovering(true);
    setFeedback(null);
    const res = await recoverProfileByCode(recoverInput);
    setRecovering(false);
    if (!res.ok) {
      setFeedback({ kind: 'error', text: res.error });
      return;
    }
    setData(res.data);
    setNicknameInput(res.data.profile.nickname);
    setRecoveryCode(res.recoveryCode);
    setHistoryVisibleCounts(createInitialHistoryVisibleCounts(HISTORY_PAGE_SIZE));
    setRecoverInput('');
    setRecoverOpen(false);
    onProfileSynced(res.data, res.recoveryCode);
    setFeedback({
      kind: 'success',
      text: `Profile "${res.data.profile.nickname}" restored on this device!`,
    });
  };

  const onlineStats = data?.onlineStats ?? {
    gamesPlayed: 0,
    wins: 0,
    losses: 0,
    winPercentage: 0,
  };
  const practiceStats = data?.practiceStats ?? {
    gamesPlayed: 0,
    wins: 0,
    losses: 0,
    winPercentage: 0,
  };
  const ongoingGames = data?.ongoingGames ?? [];

  const { allCompleted, onlineCompleted, practiceCompleted } = useMemo(
    () => partitionCompletedHistory(data?.completedGames ?? []),
    [data?.completedGames]
  );

  return (
    <div className="min-h-screen cream-surface overflow-x-hidden flex flex-col">
      <header className="w-full max-w-3xl mx-auto px-4 sm:px-6 pt-4 pb-2.5 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onBack}
            aria-label="Back to home"
            className="w-11 h-11 rounded-full bg-[#EFE6D8] hover:bg-[#E6DAC7] flex items-center justify-center text-[#261E18] transition-colors cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div className="min-w-0">
            <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#261E18] leading-tight">
              Player Profile
            </h1>
            <p className="text-xs text-[#6E6052]">
              Guest profile · Saved across refreshes &amp; devices with Recovery Code
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void refreshProfile()}
          disabled={loading}
          aria-label="Refresh profile and history"
          className="min-h-[40px] px-3.5 py-1.5 rounded-xl bg-[#EFE6D8] border border-[#DDD1BE] text-xs font-semibold text-[#261E18] hover:border-[#D95732] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60 shrink-0"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </header>

      <main className="flex-1 w-full max-w-3xl mx-auto px-4 sm:px-6 pb-10 pt-2 space-y-4">
        {feedback && (
          <div
            role={feedback.kind === 'error' ? 'alert' : 'status'}
            className={`rounded-2xl px-4 py-3 text-sm font-medium border ${
              feedback.kind === 'error'
                ? 'bg-[#FEECE8] border-[#E59887] text-[#8F2811]'
                : 'bg-[#EBF5EE] border-[#9DC6A9] text-[#1E4A2C]'
            }`}
          >
            {feedback.text}
          </div>
        )}

        {/* Identity Card */}
        <section
          data-testid="profile-identity-card"
          className="rounded-3xl bg-[#F4ECE0] border border-[#E2D6C4] p-4 sm:p-5 space-y-3.5 shadow-xs"
        >
          <div className="flex flex-col sm:flex-row sm:items-center gap-3.5">
            <div className="flex items-center gap-3.5">
              <PlayerAvatar
                name={profile?.nickname ?? 'Guest'}
                type="human"
                avatarColor={avatarProfile?.accentColor ?? '#365B40'}
                avatarId={profile?.avatarId}
                size="lg"
                animated={false}
              />
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-display text-xl font-bold text-[#261E18] truncate">
                    {profile?.nickname ?? 'Guest Player'}
                  </span>
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#FAF5ED] border border-[#D8CBB8] text-[11px] font-semibold text-[#5C4E41]">
                    <UserCheck className="w-3 h-3 text-[#365B40]" />
                    Guest Profile
                  </span>
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[#6E6052]">
                  <span className="font-mono" data-testid="profile-player-id">
                    ID: {profile?.playerId ?? 'Loading...'}
                  </span>
                  {profile?.playerId && (
                    <button
                      type="button"
                      onClick={() => void handleCopy(profile.playerId, 'id')}
                      className="inline-flex items-center gap-1 text-[#365B40] hover:text-[#D95732] font-semibold cursor-pointer"
                    >
                      {copiedKey === 'id' ? (
                        <Check className="w-3 h-3" />
                      ) : (
                        <Copy className="w-3 h-3" />
                      )}
                      {copiedKey === 'id' ? 'Copied' : 'Copy ID'}
                    </button>
                  )}
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setAvatarPickerOpen((prev) => !prev)}
              className="sm:ml-auto min-h-[40px] px-4 py-2 rounded-xl bg-[#FAF5ED] border border-[#D8CBB8] text-xs font-bold text-[#261E18] hover:border-[#D95732] cursor-pointer self-start sm:self-center"
            >
              {avatarPickerOpen ? 'Close Avatar Picker' : 'Change Avatar'}
            </button>
          </div>

          {avatarPickerOpen && (
            <div className="rounded-2xl bg-[#EFE6D8] border border-[#DFD3C1] p-3.5">
              <AvatarPicker
                selectedAvatarId={profile?.avatarId ?? ''}
                onSelect={(id) => void handleSelectAvatar(id)}
                compact
              />
            </div>
          )}

          <form onSubmit={handleSaveNickname} className="flex flex-col sm:flex-row gap-2.5 pt-0.5">
            <input
              type="text"
              maxLength={20}
              value={nicknameInput}
              onChange={(e) => setNicknameInput(e.target.value)}
              aria-label="Profile nickname"
              placeholder="Your nickname"
              className="flex-1 min-h-[44px] px-4 rounded-xl bg-[#FAF5ED] border border-[#D8CBB8] text-sm font-semibold text-[#261E18] focus:outline-none focus:border-[#D95732]"
            />
            <button
              type="submit"
              disabled={saving || !nicknameInput.trim()}
              className="min-h-[44px] px-5 py-2 rounded-xl bg-[#365B40] hover:bg-[#2B4B34] text-white text-sm font-bold cursor-pointer disabled:opacity-50"
            >
              {saving ? 'Saving...' : 'Save Nickname'}
            </button>
          </form>

          <p className="text-[11px] text-[#6E6052] leading-relaxed">
            No sign-up needed. Your stats and match history stay linked to your permanent Player ID,
            and you can optionally link an account in a future update without losing progress.
          </p>
        </section>

        {/* Compact Single-Open Accordion Sections */}
        <div className="space-y-2.5" data-testid="profile-accordion-group">
          {/* 1. Statistics */}
          <ProfileAccordionSection
            sectionId="statistics"
            title="Statistics"
            icon={<BarChart3 className="w-4 h-4 text-[#D95732]" aria-hidden="true" />}
            summary={`Online ${onlineStats.winPercentage}% · Practice ${practiceStats.winPercentage}%`}
            isExpanded={expandedSection === 'statistics'}
            onToggle={() => handleToggleSection('statistics')}
            testId="statistics-section"
          >
            <div className="mt-2.5 grid grid-cols-1 md:grid-cols-2 gap-3">
              <StatsCard
                title="Online Competitive"
                subtitle="Completed multiplayer rooms · Forfeits included"
                icon={<Globe className="w-4 h-4 text-[#D95732] shrink-0" aria-hidden="true" />}
                stats={onlineStats}
                accentClass="bg-[#FEECE8] text-[#9A2511] border border-[#E59887]"
                testId="online-stats-card"
              />
              <StatsCard
                title="Practice vs Bots"
                subtitle="Solo practice matches · Kept separate from Online"
                icon={<Bot className="w-4 h-4 text-[#365B40] shrink-0" aria-hidden="true" />}
                stats={practiceStats}
                accentClass="bg-[#EBF5EE] text-[#1E4A2C] border border-[#B2D3BC]"
                testId="practice-stats-card"
              />
            </div>
          </ProfileAccordionSection>

          {/* 2. Ongoing Games */}
          <ProfileAccordionSection
            sectionId="ongoing"
            title="Ongoing Games"
            icon={<Clock className="w-4 h-4 text-[#C98500]" aria-hidden="true" />}
            count={ongoingGames.length}
            countClassName={ongoingGames.length > 0 ? 'text-[#8A4F00]' : 'text-[#6E6052]'}
            summary={ongoingGames.length > 0 ? 'In progress' : 'None active'}
            isExpanded={expandedSection === 'ongoing'}
            onToggle={() => handleToggleSection('ongoing')}
            testId="ongoing-games-section"
          >
            {ongoingGames.length === 0 ? (
              <div className="mt-2.5 rounded-2xl bg-[#FAF5ED] border border-dashed border-[#D8CBB8] px-4 py-5 text-center text-xs text-[#6E6052]">
                No ongoing games right now. If you finish safe early in a multiplayer match while
                others continue playing, it appears here as <strong>Game in Progress</strong> until
                final completion.
              </div>
            ) : (
              <div className="mt-2.5 space-y-2.5">
                {ongoingGames.map((entry) => (
                  <HistoryCard key={entry.matchId} entry={entry} />
                ))}
              </div>
            )}
          </ProfileAccordionSection>

          {/* 3. Completed Game History (All modes, latest 10 + Load More) */}
          <ProfileAccordionSection
            sectionId="completed"
            title="Completed Game History"
            icon={<Trophy className="w-4 h-4 text-[#D95732]" aria-hidden="true" />}
            count={allCompleted.length}
            summary={allCompleted.length > 0 ? 'Latest first' : 'No matches yet'}
            isExpanded={expandedSection === 'completed'}
            onToggle={() => handleToggleSection('completed')}
            testId="completed-games-section"
          >
            <ProfilePaginatedHistoryList
              sectionId="completed"
              entries={allCompleted}
              visibleLimit={historyVisibleCounts.completed}
              emptyMessage="No completed games recorded yet. Play an Online match or Practice vs Bots game to see your full match history here."
              onLoadMore={() => handleLoadMore('completed', allCompleted.length)}
              renderEntry={(entry) => <HistoryCard key={entry.matchId} entry={entry} />}
            />
          </ProfileAccordionSection>

          {/* 4. Online Competitive History */}
          <ProfileAccordionSection
            sectionId="online_history"
            title="Online Competitive History"
            icon={<Globe className="w-4 h-4 text-[#D95732]" aria-hidden="true" />}
            count={onlineCompleted.length}
            summary={
              onlineStats.gamesPlayed > 0
                ? `${onlineStats.wins}W · ${onlineStats.losses}L`
                : 'No online matches'
            }
            isExpanded={expandedSection === 'online_history'}
            onToggle={() => handleToggleSection('online_history')}
            testId="online-history-section"
          >
            <ProfilePaginatedHistoryList
              sectionId="online_history"
              entries={onlineCompleted}
              visibleLimit={historyVisibleCounts.online_history}
              emptyMessage="No completed Online Competitive games yet. Join or create an Online room to track your competitive match history here."
              onLoadMore={() => handleLoadMore('online_history', onlineCompleted.length)}
              renderEntry={(entry) => <HistoryCard key={entry.matchId} entry={entry} />}
            />
          </ProfileAccordionSection>

          {/* 5. Practice vs Bots History */}
          <ProfileAccordionSection
            sectionId="practice_history"
            title="Practice vs Bots History"
            icon={<Bot className="w-4 h-4 text-[#365B40]" aria-hidden="true" />}
            count={practiceCompleted.length}
            summary={
              practiceStats.gamesPlayed > 0
                ? `${practiceStats.wins}W · ${practiceStats.losses}L`
                : 'No practice matches'
            }
            isExpanded={expandedSection === 'practice_history'}
            onToggle={() => handleToggleSection('practice_history')}
            testId="practice-history-section"
          >
            <ProfilePaginatedHistoryList
              sectionId="practice_history"
              entries={practiceCompleted}
              visibleLimit={historyVisibleCounts.practice_history}
              emptyMessage="No completed Practice vs Bots games yet. Play a solo Practice match against AI bots to see your history here."
              onLoadMore={() => handleLoadMore('practice_history', practiceCompleted.length)}
              renderEntry={(entry) => <HistoryCard key={entry.matchId} entry={entry} />}
            />
          </ProfileAccordionSection>
        </div>

        {/* Recovery Code & Device Transfer Card */}
        <section
          data-testid="recovery-code-card"
          className="rounded-3xl bg-[#F4ECE0] border border-[#E2D6C4] p-4 sm:p-5 space-y-3 shadow-xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-lg font-bold text-[#261E18] flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-[#D95732]" />
                <span>Recovery Code</span>
              </h2>
              <p className="text-xs text-[#6E6052] mt-0.5">
                Use this private code to restore your profile and game history on another device or
                browser.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setRecoverOpen((prev) => !prev)}
              className="min-h-[36px] px-3 py-1 rounded-xl bg-[#FAF5ED] border border-[#D8CBB8] text-xs font-semibold text-[#365B40] hover:border-[#365B40] cursor-pointer"
            >
              {recoverOpen ? 'Cancel Restore' : 'Restore Another Profile'}
            </button>
          </div>

          <div className="rounded-2xl bg-[#FAF5ED] border border-[#DFD3C1] p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="font-mono text-sm font-bold tracking-wider text-[#261E18]">
              {recoveryCode
                ? showRecoveryCode
                  ? recoveryCode
                  : 'LD-••••-••••-••••'
                : 'Generate a code to back up this device'}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {recoveryCode && (
                <>
                  <button
                    type="button"
                    onClick={() => setShowRecoveryCode((prev) => !prev)}
                    className="min-h-[36px] px-3 py-1 rounded-lg bg-[#EFE6D8] text-xs font-semibold text-[#261E18] inline-flex items-center gap-1 cursor-pointer"
                  >
                    {showRecoveryCode ? (
                      <EyeOff className="w-3.5 h-3.5" />
                    ) : (
                      <Eye className="w-3.5 h-3.5" />
                    )}
                    {showRecoveryCode ? 'Hide' : 'Reveal'}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleCopy(recoveryCode, 'recovery')}
                    className="min-h-[36px] px-3 py-1 rounded-lg bg-[#EFE6D8] text-xs font-semibold text-[#261E18] inline-flex items-center gap-1 cursor-pointer"
                  >
                    {copiedKey === 'recovery' ? (
                      <Check className="w-3.5 h-3.5 text-[#365B40]" />
                    ) : (
                      <Copy className="w-3.5 h-3.5 text-[#D95732]" />
                    )}
                    {copiedKey === 'recovery' ? 'Copied' : 'Copy Code'}
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => void handleRotateCode()}
                className="min-h-[36px] px-3 py-1 rounded-lg bg-[#FAF5ED] border border-[#D8CBB8] text-xs font-semibold text-[#5C4E41] hover:border-[#D95732] inline-flex items-center gap-1 cursor-pointer"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                {recoveryCode ? 'Rotate Code' : 'Generate Code'}
              </button>
            </div>
          </div>

          {recoverOpen && (
            <form
              onSubmit={handleRecoverSubmit}
              className="rounded-2xl bg-[#EFE6D8] border border-[#D8CBB8] p-4 space-y-2.5"
            >
              <label
                htmlFor="recovery-code-input"
                className="block text-xs font-bold text-[#261E18]"
              >
                Enter your saved Recovery Code (LD-XXXX-XXXX-XXXX)
              </label>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  id="recovery-code-input"
                  type="text"
                  maxLength={24}
                  value={recoverInput}
                  onChange={(e) => setRecoverInput(e.target.value.toUpperCase())}
                  placeholder="LD-XXXX-XXXX-XXXX"
                  className="flex-1 min-h-[44px] px-3.5 rounded-xl bg-[#FAF5ED] border border-[#D8CBB8] font-mono text-sm font-semibold uppercase text-[#261E18] focus:outline-none focus:border-[#D95732]"
                />
                <button
                  type="submit"
                  disabled={recovering || !recoverInput.trim()}
                  className="min-h-[44px] px-5 py-2 rounded-xl btn-orange-3d text-sm font-bold cursor-pointer disabled:opacity-50"
                >
                  {recovering ? 'Restoring...' : 'Restore Profile'}
                </button>
              </div>
            </form>
          )}
        </section>
      </main>
    </div>
  );
};
