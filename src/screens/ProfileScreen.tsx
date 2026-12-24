import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Award,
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
import {
  MechanicalCounter,
  SkeuoPanel,
  SkeuoTopBar,
  TactileProgressBar,
} from '../components/SkeuoUI';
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
import { AccountAuthPanel, type AccountPanelMode } from '../components/AccountAuthPanel';
import {
  deleteMyCustomAvatar,
  ensureGuestProfile,
  fetchMyProfile,
  recoverProfileByCode,
  rotateMyRecoveryCode,
  updateMyProfile,
  type PendingAccountLinkChallenge,
  type ProfileWithAccount,
} from '../lib/profileClient';
import { copyTextWithFallback } from '../lib/roomInvite';
import type {
  GameHistoryEntry,
  PlayerModeStats,
  PlayerProfileSummary,
} from '../server/profileStore';

interface ProfileScreenProps {
  initialData: ProfileWithAccount | null;
  initialRecoveryCode?: string;
  initialAuthMode?: AccountPanelMode;
  defaultExpandedSection?: ProfileAccordionSectionId | null;
  onProfileSynced: (data: ProfileWithAccount, recoveryCode?: string) => void;
  onAccountLinkRequired?: (challenge: PendingAccountLinkChallenge) => void;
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
  progressTone: 'emerald' | 'brass';
  testId: string;
}> = ({ title, subtitle, icon, stats, accentClass, progressTone, testId }) => (
  <div
    data-testid={testId}
    className="rounded-2xl skeuo-card-inset p-3.5 sm:p-4 space-y-3"
  >
    <div className="flex items-start justify-between gap-2">
      <div className="min-w-0">
        <h3 className="font-display text-base font-bold text-[#282119] dark:text-[#F4F6FA] flex items-center gap-2">
          {icon}
          <span className="truncate">{title}</span>
        </h3>
        <p className="text-[11px] text-[#635648] dark:text-[#9AA5B8] mt-0.5">{subtitle}</p>
      </div>
      <span
        className={`px-2.5 py-0.5 rounded-full text-xs font-mono font-bold tabular-nums shrink-0 ${accentClass}`}
      >
        {stats.winPercentage}% Win
      </span>
    </div>

    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center tabular-nums">
      <div className="rounded-xl skeuo-recessed py-2 px-1.5 flex flex-col items-center gap-1">
        <MechanicalCounter value={stats.gamesPlayed} minDigits={3} size="sm" label="Played" />
        <div className="text-[11px] font-semibold text-[#5E5244] dark:text-[#9AA5B8]">Played</div>
        <span className="sr-only">{stats.gamesPlayed}</span>
      </div>
      <div className="rounded-xl skeuo-recessed py-2 px-1.5 flex flex-col items-center gap-1">
        <MechanicalCounter value={stats.wins} minDigits={3} size="sm" label="Wins" />
        <div className="text-[11px] font-semibold text-[#1E5B3A] dark:text-[#6EE7B7]">Wins</div>
        <span className="sr-only">{stats.wins}</span>
      </div>
      <div className="rounded-xl skeuo-recessed py-2 px-1.5 flex flex-col items-center gap-1">
        <MechanicalCounter value={stats.losses} minDigits={3} size="sm" label="Losses" />
        <div className="text-[11px] font-semibold text-[#B52F21] dark:text-[#FCA5A5]">Losses</div>
        <span className="sr-only">{stats.losses}</span>
      </div>
      <div className="rounded-xl skeuo-recessed py-2 px-1.5 flex flex-col items-center gap-1">
        <MechanicalCounter
          value={stats.winPercentage}
          minDigits={2}
          suffix="%"
          size="sm"
          label="Win %"
        />
        <div className="text-[11px] font-semibold text-[#8E5810] dark:text-[#FCD34D]">Win %</div>
        <span className="sr-only">{stats.winPercentage}%</span>
      </div>
    </div>

    <TactileProgressBar
      value={stats.winPercentage}
      max={100}
      tone={progressTone}
      ariaLabel={`${title} win percentage`}
    />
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
        className: 'bg-[#FDF4DF] text-[#8A4F00] border-[#D9B768] dark:bg-[#2A2010] dark:text-[#FCD34D] dark:border-[#F59E0B]/40',
      };
    }
    if (entry.status === 'interrupted') {
      return {
        label: 'Interrupted',
        className: 'bg-[#EFE7D8] text-[#635648] border-[#D3C6B0] dark:bg-[#1E2432] dark:text-[#A3AEBF] dark:border-white/12',
      };
    }
    if (entry.status === 'abandoned') {
      return {
        label: 'Abandoned',
        className: 'bg-[#EFE7D8] text-[#635648] border-[#D3C6B0] dark:bg-[#1E2432] dark:text-[#A3AEBF] dark:border-white/12',
      };
    }
    if (entry.outcome === 'win') {
      return {
        label: entry.yourFinishOrder ? `Safe #${entry.yourFinishOrder} · Win` : 'Win',
        className: 'bg-[#E6F3EA] text-[#1A4E30] border-[#A7CFAF] dark:bg-[#112A1E] dark:text-[#6EE7B7] dark:border-[#34D399]/35',
      };
    }
    if (entry.outcome === 'loss') {
      return {
        label:
          entry.yourStatus === 'exited_forfeit' ? 'Forfeit · Loss' : 'Last Donkey · Loss',
        className: 'bg-[#FCEBE8] text-[#9A2511] border-[#E39F93] dark:bg-[#2F1414] dark:text-[#FCA5A5] dark:border-[#F87171]/35',
      };
    }
    return {
      label: 'Exited Early',
      className: 'bg-[#EFE7D8] text-[#635648] border-[#D3C6B0] dark:bg-[#1E2432] dark:text-[#A3AEBF] dark:border-white/12',
    };
  })();

  return (
    <div className="rounded-2xl skeuo-card-inset p-3.5 sm:p-4 space-y-2.5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-bold ${
                entry.mode === 'practice_bots'
                  ? 'bg-[#E6F3EA] text-[#1A4E30] border-[#A7CFAF] dark:bg-[#112A1E] dark:text-[#6EE7B7] dark:border-[#34D399]/35'
                  : 'bg-[#EFE7D8] text-[#3A2E25] border-[#D3C6B0] dark:bg-[#222938] dark:text-[#E2E8F0] dark:border-white/12'
              }`}
            >
              {entry.mode === 'practice_bots' ? (
                <Bot className="w-3 h-3" aria-hidden="true" />
              ) : (
                <Globe className="w-3 h-3" aria-hidden="true" />
              )}
              {entry.mode === 'practice_bots' ? 'Practice' : 'Online'}
            </span>
            <span className="font-semibold text-sm text-[#282119] dark:text-[#F4F6FA] truncate">
              {entry.tableName || (entry.roomCode ? `Room ${entry.roomCode}` : 'Last Donkey Match')}
            </span>
            {entry.roomCode && (
              <span className="font-mono text-[11px] font-bold text-[#1B4930] dark:text-[#6EE7B7]">
                {entry.roomCode}
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[#635648] dark:text-[#9AA5B8] tabular-nums">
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
          className={`px-2.5 py-1 rounded-full border text-[11px] font-bold shrink-0 ${outcomeBadge.className}`}
        >
          {outcomeBadge.label}
        </span>
      </div>

      {entry.status === 'completed' && entry.donkeyName && (
        <div className="text-xs text-[#5C4E41] dark:text-[#A3AEBF]">
          {entry.yourStatus === 'exited_forfeit'
            ? `Match ended by forfeit.`
            : `Last Donkey: `}
          {entry.yourStatus !== 'exited_forfeit' && (
            <strong className="text-[#282119] dark:text-[#F4F6FA]">{entry.donkeyName}</strong>
          )}
        </div>
      )}

      {entry.status === 'ongoing' && (
        <div className="text-xs text-[#7D5106] dark:text-[#FCD34D]">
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
            className="text-xs font-bold text-[#1B4930] hover:text-[#143925] dark:text-[#6EE7B7] dark:hover:text-[#A7F3D0] inline-flex items-center gap-1 cursor-pointer"
          >
            {expanded ? 'Hide Standings' : 'View Standings'}
            {expanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>

          {expanded && (
            <div className="mt-2 pt-2 border-t border-[#E3D8C5] dark:border-white/10 divide-y divide-[#ECE2D1] dark:divide-white/8">
              {entry.standings.map((s) => (
                <div
                  key={s.seatPlayerId}
                  className="py-1.5 flex items-center justify-between gap-2 text-xs"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <PlayerAvatar
                      name={s.name}
                      type={s.type}
                      avatarColor={s.avatarColor ?? '#1F5C3B'}
                      avatarId={s.avatarId}
                      botAvatarId={s.avatarId}
                      playerId={s.seatPlayerId}
                      size="xs"
                      animated={false}
                    />
                    <span className="font-semibold text-[#282119] dark:text-[#F1F5F9] truncate">
                      {s.name}
                      {s.seatPlayerId === entry.yourSeatPlayerId ? ' (You)' : ''}
                    </span>
                  </div>
                  <span className="font-mono font-semibold shrink-0 text-[#5C4E41] dark:text-[#A3AEBF]">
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
  initialAuthMode = 'overview',
  defaultExpandedSection = DEFAULT_EXPANDED_PROFILE_SECTION,
  onProfileSynced,
  onAccountLinkRequired,
  onBack,
}) => {
  const [data, setData] = useState<ProfileWithAccount | null>(initialData);
  const [recoveryCode, setRecoveryCode] = useState<string>(initialRecoveryCode ?? '');
  const [showRecoveryCode, setShowRecoveryCode] = useState(false);
  const normalizeEditableNickname = (raw: string): string =>
    raw.trim().toLowerCase() === 'guest player' ? '' : raw;
  const nicknameDirtyRef = useRef(false);
  const nicknameFocusedRef = useRef(false);
  const [nicknameInput, setNicknameInput] = useState(() =>
    normalizeEditableNickname(initialData?.profile.nickname ?? '')
  );
  const [avatarPickerOpen, setAvatarPickerOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'success' | 'error' | 'info'; text: string } | null>(
    null
  );
  const pendingNicknameSaveRef = useRef<string | null>(null);
  const pendingAvatarIdRef = useRef<string | null>(null);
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

  const syncNicknameFromServer = (serverNickname: string, force = false) => {
    if (!force && (nicknameDirtyRef.current || nicknameFocusedRef.current)) return;
    nicknameDirtyRef.current = false;
    setNicknameInput(normalizeEditableNickname(serverNickname));
  };

  const applyPendingProfileUpdates = async (loadedData: ProfileWithAccount, recCode?: string) => {
    const queuedNickname = pendingNicknameSaveRef.current;
    const queuedAvatarId = pendingAvatarIdRef.current;
    pendingNicknameSaveRef.current = null;
    pendingAvatarIdRef.current = null;
    if (!queuedNickname && !queuedAvatarId) return;

    const patch: { nickname?: string; avatarId?: string } = {};
    if (queuedNickname) patch.nickname = queuedNickname;
    if (queuedAvatarId) patch.avatarId = queuedAvatarId;

    setSaving(true);
    const updateRes = await updateMyProfile(patch);
    setSaving(false);
    if (!updateRes.ok) {
      setFeedback({ kind: 'error', text: updateRes.error });
      return;
    }
    const next = { ...loadedData, profile: updateRes.profile };
    setData(next);
    if (queuedNickname) syncNicknameFromServer(updateRes.profile.nickname, true);
    onProfileSynced(next, recCode || undefined);
    setFeedback({
      kind: 'success',
      text: queuedNickname ? 'Profile nickname saved.' : 'Profile avatar updated.',
    });
  };

  const refreshProfile = async () => {
    setLoading(true);
    let res = await fetchMyProfile();
    if (!res.ok && res.status === 401) {
      const guest = await ensureGuestProfile({});
      if (guest.ok) {
        if (guest.recoveryCode) setRecoveryCode(guest.recoveryCode);
        res = {
          ok: true,
          data: guest.data,
          cachedRecoveryCode: guest.recoveryCode,
        };
      }
    }
    setLoading(false);
    if (res.ok) {
      setData(res.data);
      syncNicknameFromServer(res.data.profile.nickname);
      if (res.cachedRecoveryCode) setRecoveryCode(res.cachedRecoveryCode);
      onProfileSynced(res.data, res.cachedRecoveryCode);
      await applyPendingProfileUpdates(res.data, res.cachedRecoveryCode);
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
    const trimmed = nicknameInput.trim();
    if (!trimmed) {
      setFeedback({ kind: 'error', text: 'Please enter a player name before saving.' });
      return;
    }
    if (!profile) {
      pendingNicknameSaveRef.current = trimmed;
      nicknameDirtyRef.current = true;
      setFeedback({
        kind: 'info',
        text: loading
          ? 'Finishing profile setup — your nickname will save automatically.'
          : 'Profile not loaded yet. Tap Refresh to retry — your nickname is preserved.',
      });
      if (!loading) {
        void refreshProfile();
      }
      return;
    }
    setSaving(true);
    setFeedback(null);
    const res = await updateMyProfile({ nickname: trimmed });
    setSaving(false);
    if (!res.ok) {
      setFeedback({ kind: 'error', text: res.error });
      return;
    }
    if (data) {
      const next = { ...data, profile: res.profile };
      setData(next);
      syncNicknameFromServer(res.profile.nickname, true);
      onProfileSynced(next, recoveryCode || undefined);
    }
    setFeedback({ kind: 'success', text: 'Profile nickname saved.' });
  };

  const handleSelectAvatar = async (avatarId: string) => {
    if (!avatarId) return;
    if (!profile) {
      pendingAvatarIdRef.current = avatarId;
      setFeedback({
        kind: 'info',
        text: 'Finishing profile setup — your avatar selection will save automatically.',
      });
      if (!loading) void refreshProfile();
      return;
    }
    setSaving(true);
    setFeedback(null);
    const res = await updateMyProfile({ avatarId, customAvatarUrl: null });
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

  const handleUploadPhoto = async (dataUrl: string) => {
    if (!profile) {
      setFeedback({ kind: 'info', text: 'Finishing profile setup — please try again in a moment.' });
      return;
    }
    setSaving(true);
    setFeedback(null);
    const res = await updateMyProfile({ customAvatarUrl: dataUrl });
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
    setFeedback({ kind: 'success', text: 'Custom photo saved.' });
  };

  const handleRemovePhoto = async () => {
    if (!profile) return;
    setSaving(true);
    setFeedback(null);
    const res = await deleteMyCustomAvatar();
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
    setFeedback({ kind: 'success', text: 'Custom photo removed.' });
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
    syncNicknameFromServer(res.data.profile.nickname, true);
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
  const combinedGamesPlayed = onlineStats.gamesPlayed + practiceStats.gamesPlayed;
  const combinedWins = onlineStats.wins + practiceStats.wins;
  const combinedWinRate =
    combinedGamesPlayed > 0 ? Math.round((combinedWins / combinedGamesPlayed) * 100) : 0;
  const ongoingGames = data?.ongoingGames ?? [];

  const { allCompleted, onlineCompleted, practiceCompleted } = useMemo(
    () => partitionCompletedHistory(data?.completedGames ?? []),
    [data?.completedGames]
  );

  return (
    <div className="min-h-dvh skeuo-canvas overflow-x-hidden flex flex-col safe-px-screen">
      <SkeuoTopBar
        title="Player Profile"
        subtitle={
          data?.account?.isVerifiedRegistered
            ? 'Verified · Ranked & Sync'
            : 'Guest · Sign in with Google for Ranked'
        }
        onBack={onBack}
        backLabel="Back to home"
        rightSlot={
          <button
            type="button"
            onClick={() => void refreshProfile()}
            disabled={loading}
            aria-label="Refresh profile and history"
            className="skeuo-btn-silver min-h-[40px] px-3.5 py-1.5 rounded-full text-xs font-bold text-[#282119] dark:text-[#F1F5F9] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60 shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        }
      />

      <main className="flex-1 w-full max-w-3xl mx-auto px-3 sm:px-6 safe-pb-main pt-2 space-y-4">
        {loading && !profile && (
          <div
            role="status"
            data-testid="profile-loading-banner"
            className="rounded-2xl px-4 py-3 text-sm font-medium border shadow-xs bg-[#FAF5EB] border-[#D8CAB2] text-[#4E4235] dark:bg-[#192130] dark:border-[#334155] dark:text-[#CBD5E1]"
          >
            Loading your player profile…
          </div>
        )}
        {feedback && (
          <div
            role={feedback.kind === 'error' ? 'alert' : 'status'}
            className={`rounded-2xl px-4 py-3 text-sm font-medium border shadow-xs ${
              feedback.kind === 'error'
                ? 'bg-[#FCEBE8] border-[#E39F93] text-[#8F2811] dark:bg-[#2F1414] dark:border-[#F87171]/40 dark:text-[#FCA5A5]'
                : feedback.kind === 'info'
                  ? 'bg-[#FFF6DF] border-[#DDB862] text-[#6B4306] dark:bg-[#332712] dark:border-[#966E23] dark:text-[#FCD34D]'
                  : 'bg-[#E6F3EA] border-[#9DC8AA] text-[#1A4E30] dark:bg-[#112A1E] dark:border-[#34D399]/35 dark:text-[#6EE7B7]'
            }`}
          >
            {feedback.text}
          </div>
        )}

        {/* Account Registration, Sign In, Verification & Management */}
        <AccountAuthPanel
          account={data?.account ?? null}
          currentNickname={profile?.nickname ?? ''}
          currentAvatarId={profile?.avatarId}
          initialMode={initialAuthMode}
          onAccountUpdated={(updated) => {
            setData(updated);
            syncNicknameFromServer(updated.profile.nickname, true);
            onProfileSynced(updated, recoveryCode || undefined);
          }}
          onAccountLinkRequired={onAccountLinkRequired}
          onSignedOutOrDeleted={async () => {
            const loaded = await fetchMyProfile();
            if (loaded.ok) {
              setData(loaded.data);
              syncNicknameFromServer(loaded.data.profile.nickname, true);
              onProfileSynced(loaded.data, loaded.cachedRecoveryCode);
              return;
            }
            const guest = await ensureGuestProfile();
            if (guest.ok) {
              setData(guest.data);
              syncNicknameFromServer(guest.data.profile.nickname, true);
              setRecoveryCode(guest.recoveryCode ?? '');
              onProfileSynced(guest.data, guest.recoveryCode);
            }
          }}
          onContinueAsGuest={onBack}
        />

        {/* Identity Card */}
        <SkeuoPanel
          screws
          data-testid="profile-identity-card"
          className="p-5 sm:p-6 space-y-4"
        >
          <div className="flex flex-col sm:flex-row sm:items-center gap-3.5">
            <div className="flex items-center gap-3.5">
              <PlayerAvatar
                name={profile?.nickname ?? 'Guest'}
                type="human"
                avatarColor={avatarProfile?.accentColor ?? '#1F5C3B'}
                avatarId={profile?.avatarId}
                customAvatarUrl={profile?.customAvatarUrl}
                size="lg"
                animated={false}
              />
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-display text-xl font-bold text-[#282119] dark:text-[#F4F6FA] truncate">
                    {profile?.nickname ?? 'Guest Player'}
                  </span>
                  {data?.account?.isVerifiedRegistered ? (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#E6F3EA] dark:bg-[#133322] border border-[#8EC8A3] dark:border-[#2A7C4F] text-[11px] font-bold text-[#166534] dark:text-[#4ADE80]">
                      <ShieldCheck className="w-3 h-3" />
                      Verified Player
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full skeuo-recessed text-[11px] font-semibold text-[#4E4235] dark:text-[#CBD5E1]">
                      <UserCheck className="w-3 h-3 text-[#1B4930] dark:text-[#6EE7B7]" />
                      Guest Profile
                    </span>
                  )}
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[#635648] dark:text-[#9AA5B8]">
                  <span className="font-mono" data-testid="profile-player-id">
                    ID: {profile?.playerId ?? 'Loading...'}
                  </span>
                  {profile?.playerId && (
                    <button
                      type="button"
                      onClick={() => void handleCopy(profile.playerId, 'id')}
                      className="inline-flex items-center gap-1 text-[#1B4930] hover:text-[#123722] dark:text-[#6EE7B7] dark:hover:text-[#A7F3D0] font-bold cursor-pointer"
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
              className="sm:ml-auto min-h-[40px] px-4 py-2 rounded-xl skeuo-btn-ivory text-xs font-bold text-[#282119] dark:text-[#F1F5F9] cursor-pointer self-start sm:self-center"
            >
              {avatarPickerOpen ? 'Close Avatar Picker' : 'Change Avatar'}
            </button>
          </div>

          {avatarPickerOpen && (
            <div className="rounded-2xl skeuo-recessed p-3.5">
              <AvatarPicker
                selectedAvatarId={profile?.avatarId ?? ''}
                customAvatarUrl={profile?.customAvatarUrl}
                allowUploadPhoto
                onSelect={(id) => void handleSelectAvatar(id)}
                onUploadPhoto={(dataUrl) => void handleUploadPhoto(dataUrl)}
                onRemovePhoto={() => void handleRemovePhoto()}
                compact
              />
            </div>
          )}

          <form onSubmit={handleSaveNickname} className="flex flex-col sm:flex-row gap-2.5 pt-0.5">
            <input
              type="text"
              maxLength={20}
              value={nicknameInput}
              onFocus={() => {
                nicknameFocusedRef.current = true;
              }}
              onBlur={() => {
                nicknameFocusedRef.current = false;
              }}
              onChange={(e) => {
                nicknameDirtyRef.current = true;
                setNicknameInput(e.target.value);
              }}
              aria-label="Profile nickname"
              placeholder="Guest Player"
              className="flex-1 min-h-[44px] px-4 rounded-xl skeuo-input text-sm font-semibold text-[#282119] dark:text-[#F4F6FA] focus:outline-none"
            />
            <button
              type="submit"
              disabled={saving || !nicknameInput.trim()}
              className="min-h-[44px] px-5 py-2 rounded-xl skeuo-btn-emerald text-sm font-bold cursor-pointer disabled:opacity-50"
            >
              {saving ? 'Saving...' : loading && !profile ? 'Save When Ready' : 'Save Nickname'}
            </button>
          </form>

          <p className="text-[11px] text-[#635648] dark:text-[#9AA5B8] leading-relaxed">
            No sign-up needed. Your stats and match history stay linked to your permanent Player ID,
            and you can optionally link an account in a future update without losing progress.
          </p>
        </SkeuoPanel>

        {/* Compact Single-Open Accordion Sections */}
        <div className="space-y-2.5" data-testid="profile-accordion-group">
          {/* 1. Statistics */}
          <ProfileAccordionSection
            sectionId="statistics"
            title="Statistics"
            icon={<BarChart3 className="w-4 h-4 text-[#1B4930]" aria-hidden="true" />}
            summary={`Online ${onlineStats.winPercentage}% · Practice ${practiceStats.winPercentage}%`}
            isExpanded={expandedSection === 'statistics'}
            onToggle={() => handleToggleSection('statistics')}
            testId="statistics-section"
          >
            {/* Overall Combined Mechanical Odometer Counters (moved from Home screen) */}
            <div
              data-testid="overall-stats-odometer"
              className="mt-2.5 rounded-2xl skeuo-card-inset px-2 py-3 grid grid-cols-3 divide-x divide-[#DFD4C0] dark:divide-white/10 text-center"
            >
              <div className="px-1 flex flex-col items-center gap-1.5">
                <span className="inline-flex items-center gap-1 text-[11px] sm:text-xs font-display font-semibold text-[#3C3126] dark:text-[#E2E8F0]">
                  <Trophy className="w-3.5 h-3.5 text-[#B48632] dark:text-[#F59E0B] shrink-0" aria-hidden="true" />
                  <span className="truncate">Games</span>
                </span>
                <MechanicalCounter
                  value={combinedGamesPlayed}
                  minDigits={4}
                  size="sm"
                  label="Games Played"
                />
              </div>

              <div className="px-1 flex flex-col items-center gap-1.5">
                <span className="inline-flex items-center gap-1 text-[11px] sm:text-xs font-display font-semibold text-[#3C3126] dark:text-[#E2E8F0]">
                  <Award className="w-3.5 h-3.5 text-[#B48632] dark:text-[#F59E0B] shrink-0" aria-hidden="true" />
                  <span className="truncate">Wins</span>
                </span>
                <MechanicalCounter
                  value={combinedWins}
                  minDigits={4}
                  size="sm"
                  label="Wins"
                />
              </div>

              <div className="px-1 flex flex-col items-center gap-1.5">
                <span className="inline-flex items-center gap-1 text-[11px] sm:text-xs font-display font-semibold text-[#3C3126] dark:text-[#E2E8F0]">
                  <BarChart3 className="w-3.5 h-3.5 text-[#B48632] dark:text-[#F59E0B] shrink-0" aria-hidden="true" />
                  <span className="truncate">Win Rate</span>
                </span>
                <MechanicalCounter
                  value={combinedWinRate}
                  minDigits={2}
                  suffix="%"
                  size="sm"
                  label="Win Rate"
                />
              </div>
            </div>

            <div className="mt-3 grid grid-cols-1 md:grid-cols-2 gap-3">
              <StatsCard
                title="Online Competitive"
                subtitle="Completed multiplayer rooms · Forfeits included"
                icon={<Globe className="w-4 h-4 text-[#A97822] dark:text-[#F59E0B] shrink-0" aria-hidden="true" />}
                stats={onlineStats}
                accentClass="bg-[#FDF4DF] text-[#7D500C] border border-[#DFC078] dark:bg-[#2A2010] dark:text-[#FCD34D] dark:border-[#F59E0B]/40"
                progressTone="brass"
                testId="online-stats-card"
              />
              <StatsCard
                title="Practice vs Bots"
                subtitle="Solo practice matches · Kept separate from Online"
                icon={<Bot className="w-4 h-4 text-[#1B4930] dark:text-[#6EE7B7] shrink-0" aria-hidden="true" />}
                stats={practiceStats}
                accentClass="bg-[#E6F3EA] text-[#1A4E30] border border-[#A7CFAF] dark:bg-[#112A1E] dark:text-[#6EE7B7] dark:border-[#34D399]/35"
                progressTone="emerald"
                testId="practice-stats-card"
              />
            </div>
          </ProfileAccordionSection>

          {/* 2. Ongoing Games */}
          <ProfileAccordionSection
            sectionId="ongoing"
            title="Ongoing Games"
            icon={<Clock className="w-4 h-4 text-[#A97822] dark:text-[#F59E0B]" aria-hidden="true" />}
            count={ongoingGames.length}
            countClassName={ongoingGames.length > 0 ? 'text-[#8A4F00] dark:text-[#FCD34D]' : 'text-[#635648] dark:text-[#9AA5B8]'}
            summary={ongoingGames.length > 0 ? 'In progress' : 'None active'}
            isExpanded={expandedSection === 'ongoing'}
            onToggle={() => handleToggleSection('ongoing')}
            testId="ongoing-games-section"
          >
            {ongoingGames.length === 0 ? (
              <div className="mt-2.5 rounded-2xl skeuo-recessed border border-dashed border-[#C7BA9F] dark:border-white/15 px-4 py-5 text-center text-xs text-[#635648] dark:text-[#9AA5B8]">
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
            icon={<Trophy className="w-4 h-4 text-[#A97822]" aria-hidden="true" />}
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
            icon={<Globe className="w-4 h-4 text-[#A97822]" aria-hidden="true" />}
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
            icon={<Bot className="w-4 h-4 text-[#1B4930]" aria-hidden="true" />}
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
        <SkeuoPanel
          screws
          data-testid="recovery-code-card"
          className="p-5 sm:p-6 space-y-3.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-lg font-bold text-[#282119] dark:text-[#F4F6FA] flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-[#A97822] dark:text-[#F59E0B]" />
                <span>Recovery Code</span>
              </h2>
              <p className="text-xs text-[#635648] dark:text-[#9AA5B8] mt-0.5">
                Use this private code to restore your profile and game history on another device or
                browser.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setRecoverOpen((prev) => !prev)}
              className="min-h-[36px] px-3.5 py-1 rounded-xl skeuo-btn-ivory text-xs font-bold text-[#1B4930] dark:text-[#6EE7B7] cursor-pointer"
            >
              {recoverOpen ? 'Cancel Restore' : 'Restore Another Profile'}
            </button>
          </div>

          <div className="rounded-2xl skeuo-recessed p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="font-mono text-sm font-bold tracking-wider text-[#282119] dark:text-[#F4F6FA]">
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
                    className="min-h-[36px] px-3 py-1 rounded-lg skeuo-btn-ivory text-xs font-semibold text-[#282119] dark:text-[#F1F5F9] inline-flex items-center gap-1 cursor-pointer"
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
                    className="min-h-[36px] px-3 py-1 rounded-lg skeuo-btn-ivory text-xs font-semibold text-[#282119] dark:text-[#F1F5F9] inline-flex items-center gap-1 cursor-pointer"
                  >
                    {copiedKey === 'recovery' ? (
                      <Check className="w-3.5 h-3.5 text-[#1B4930] dark:text-[#6EE7B7]" />
                    ) : (
                      <Copy className="w-3.5 h-3.5 text-[#A97822] dark:text-[#F59E0B]" />
                    )}
                    {copiedKey === 'recovery' ? 'Copied' : 'Copy Code'}
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => void handleRotateCode()}
                className="min-h-[36px] px-3 py-1 rounded-lg skeuo-btn-silver text-xs font-semibold text-[#282119] dark:text-[#E2E8F0] inline-flex items-center gap-1 cursor-pointer"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                {recoveryCode ? 'Rotate Code' : 'Generate Code'}
              </button>
            </div>
          </div>

          {recoverOpen && (
            <form
              onSubmit={handleRecoverSubmit}
              className="rounded-2xl skeuo-card-inset p-4 space-y-2.5"
            >
              <label
                htmlFor="recovery-code-input"
                className="block text-xs font-bold text-[#282119] dark:text-[#F4F6FA]"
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
                  className="flex-1 min-h-[44px] px-3.5 rounded-xl skeuo-input font-mono text-sm font-semibold uppercase text-[#282119] dark:text-[#F4F6FA] focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={recovering || !recoverInput.trim()}
                  className="min-h-[44px] px-5 py-2 rounded-xl skeuo-btn-emerald text-sm font-bold cursor-pointer disabled:opacity-50"
                >
                  {recovering ? 'Restoring...' : 'Restore Profile'}
                </button>
              </div>
            </form>
          )}
        </SkeuoPanel>
      </main>
    </div>
  );
};
