import React, { useEffect, useState } from 'react';
import {
  Activity,
  ArrowDown,
  ArrowUp,
  Bell,
  ChevronLeft,
  ChevronRight,
  Gamepad2,
  Info,
  RefreshCw,
  Search,
  Send,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { SkeuoPanel } from './SkeuoUI';
import {
  fetchAdminMatches,
  fetchAdminNotifications,
  fetchAdminPlayers,
  fetchAdminPushDevices,
  sendAdminNotification,
} from '../lib/profileClient';
import type {
  AdminMatchRow,
  AdminMatchSortField,
  AdminNotificationHistoryRow,
  AdminNotificationPushFilter,
  AdminNotificationScopeFilter,
  AdminNotificationSortField,
  AdminOverviewStats,
  AdminPlayerRow,
  AdminPlayerSortField,
  AdminPushDeviceRow,
  AdminPushPlatformFilter,
  AdminPushSortField,
  AdminPushStatusFilter,
  AdminSortDirection,
} from '../server/adminService';

export type AdminMetricKey =
  | 'registered'
  | 'guests'
  | 'games'
  | 'active24h'
  | 'pushDevices'
  | 'alertsSent';

interface AdminMetricDetailPanelProps {
  metric: AdminMetricKey;
  overview: AdminOverviewStats;
  onClose: () => void;
  onDataChanged: () => void;
}

const PAGE_SIZE = 20;

const METRIC_META: Record<
  AdminMetricKey,
  {
    title: string;
    subtitle: string;
    searchPlaceholder: string;
    icon: React.ComponentType<{ className?: string; 'aria-hidden'?: boolean }>;
  }
> = {
  registered: {
    title: 'Registered Accounts',
    subtitle: 'Non-deleted verified and registered player accounts',
    searchPlaceholder: 'Search nickname, ID, or masked email',
    icon: UserCheck,
  },
  guests: {
    title: 'Guest Players',
    subtitle: 'Non-deleted guest profiles currently stored',
    searchPlaceholder: 'Search nickname or player ID',
    icon: Users,
  },
  games: {
    title: 'Games Played',
    subtitle: 'Recorded matches across all game modes and statuses',
    searchPlaceholder: 'Search match ID, room code, table, or donkey',
    icon: Gamepad2,
  },
  active24h: {
    title: 'Active Players (24h)',
    subtitle: 'Non-deleted players who participated in a match updated in the last 24 hours',
    searchPlaceholder: 'Search nickname, ID, or masked email',
    icon: Activity,
  },
  pushDevices: {
    title: 'Push Devices',
    subtitle: 'Registered FCM device records (tokens masked with SHA-256 fingerprints)',
    searchPlaceholder: 'Search nickname, player ID, or masked email',
    icon: Bell,
  },
  alertsSent: {
    title: 'Notification History',
    subtitle: 'Sent in-app notifications, read counts, and FCM request acceptance status',
    searchPlaceholder: 'Search title, message, ID, or recipient',
    icon: Send,
  },
};

function formatDateTime(ts: number | null | undefined): string {
  if (!ts || !Number.isFinite(ts) || ts <= 0) return '—';
  try {
    return new Date(ts).toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '—';
  }
}

function getPushStatusBadge(row: AdminNotificationHistoryRow): {
  label: string;
  className: string;
} {
  if (row.pushTrackingStatus === 'untracked_legacy') {
    return {
      label: 'Untracked (legacy)',
      className: 'bg-[#EFE7D8] dark:bg-[#232B3A] text-[#635648] dark:text-[#94A3B8]',
    };
  }
  if (!row.pushRequested) {
    return {
      label: 'In-app only',
      className: 'bg-[#EFE7D8] dark:bg-[#232B3A] text-[#5C4D3E] dark:text-[#CBD5E1]',
    };
  }
  const attempted = row.pushAttempted ?? 0;
  const accepted = row.pushAccepted ?? 0;
  const failed = row.pushFailed ?? 0;
  if (attempted === 0 && row.pushSkippedReason) {
    const reasonLabel =
      row.pushSkippedReason === 'FCM_NOT_CONFIGURED'
        ? 'FCM unconfigured'
        : row.pushSkippedReason === 'NO_ACTIVE_DEVICES'
          ? 'No active devices'
          : row.pushSkippedReason;
    return {
      label: `Skipped: ${reasonLabel}`,
      className: 'bg-[#FEF3C7] dark:bg-[#3A2B12] text-[#92400E] dark:text-[#FCD34D]',
    };
  }
  if (failed > 0 && accepted === 0) {
    return {
      label: `FCM failed (${failed}/${attempted})`,
      className: 'bg-[#FFF0EC] dark:bg-[#3A1916] text-[#8E2014] dark:text-[#FCA5A5]',
    };
  }
  if (failed > 0) {
    return {
      label: `FCM accepted ${accepted}/${attempted} (${failed} failed)`,
      className: 'bg-[#FEF3C7] dark:bg-[#3A2B12] text-[#92400E] dark:text-[#FCD34D]',
    };
  }
  return {
    label: `FCM accepted ${accepted}/${attempted}`,
    className: 'bg-[#E6F3EA] dark:bg-[#143726] text-[#17613D] dark:text-[#4ADE80]',
  };
}

export const AdminMetricDetailPanel: React.FC<AdminMetricDetailPanelProps> = ({
  metric,
  overview,
  onClose,
  onDataChanged,
}) => {
  const isPlayerMetric = metric === 'registered' || metric === 'guests' || metric === 'active24h';
  const meta = METRIC_META[metric];
  const Icon = meta.icon;

  // Shared query state
  const [searchInput, setSearchInput] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [sortDir, setSortDir] = useState<AdminSortDirection>('desc');
  const [page, setPage] = useState(0);
  const [refreshTick, setRefreshTick] = useState(0);

  // Metric-specific filters & sort keys
  const [playerSortBy, setPlayerSortBy] = useState<AdminPlayerSortField>('lastActive');
  const [activeAccountFilter, setActiveAccountFilter] = useState<'all' | 'registered' | 'guest'>('all');

  const [matchMode, setMatchMode] = useState('all');
  const [matchStatus, setMatchStatus] = useState('all');
  const [matchDifficulty, setMatchDifficulty] = useState('all');
  const [matchSortBy, setMatchSortBy] = useState<AdminMatchSortField>('updatedAt');

  // Default Push Devices filter to 'enabled' so total matches the overview KPI card count exactly.
  const [pushStatus, setPushStatus] = useState<AdminPushStatusFilter>('enabled');
  const [pushPlatform, setPushPlatform] = useState<AdminPushPlatformFilter>('all');
  const [pushSortBy, setPushSortBy] = useState<AdminPushSortField>('updatedAt');
  const [pushCounts, setPushCounts] = useState<{ enabled: number; disabled: number }>({
    enabled: overview.enabledPushDevices,
    disabled: 0,
  });

  const [notifScope, setNotifScope] = useState<AdminNotificationScopeFilter>('all');
  const [notifCategory, setNotifCategory] = useState('all');
  const [notifPushStatus, setNotifPushStatus] = useState<AdminNotificationPushFilter>('all');
  const [notifSortBy, setNotifSortBy] = useState<AdminNotificationSortField>('createdAt');
  const [deliveryNotice, setDeliveryNotice] = useState('');

  // Data state
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [total, setTotal] = useState(0);
  const [playerRows, setPlayerRows] = useState<AdminPlayerRow[]>([]);
  const [matchRows, setMatchRows] = useState<AdminMatchRow[]>([]);
  const [pushRows, setPushRows] = useState<AdminPushDeviceRow[]>([]);
  const [notifRows, setNotifRows] = useState<AdminNotificationHistoryRow[]>([]);

  // Inline targeted notification composer (triggered from player details)
  const [selectedTarget, setSelectedTarget] = useState<{
    playerId: string;
    nickname: string;
    emailMasked: string | null;
    isGuest: boolean;
    enabledPushDevices?: number;
    statsLine?: string;
  } | null>(null);
  const [targetTitle, setTargetTitle] = useState('');
  const [targetBody, setTargetBody] = useState('');
  const [targetCategory, setTargetCategory] = useState<
    'announcement' | 'event' | 'reward' | 'update' | 'system'
  >('announcement');
  const [targetSendPush, setTargetSendPush] = useState(true);
  const [targetSending, setTargetSending] = useState(false);
  const [targetFeedback, setTargetFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(
    null
  );

  // Reset pagination/search/selection when switching between cards
  useEffect(() => {
    setSearchInput('');
    setAppliedSearch('');
    setSortDir('desc');
    setPage(0);
    setError(null);
    setSelectedTarget(null);
    setTargetFeedback(null);
    setPlayerSortBy('lastActive');
    setActiveAccountFilter('all');
    setMatchMode('all');
    setMatchStatus('all');
    setMatchDifficulty('all');
    setMatchSortBy('updatedAt');
    setPushStatus('enabled');
    setPushPlatform('all');
    setPushSortBy('updatedAt');
    setNotifScope('all');
    setNotifCategory('all');
    setNotifPushStatus('all');
    setNotifSortBy('createdAt');
  }, [metric]);

  // Keyboard Escape closes the detail panel
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  // Strictly on-demand fetch: runs ONLY when opened, or when search/filter/sort/page/refresh changes.
  // Zero background polling.
  useEffect(() => {
    let cancelled = false;
    const offset = page * PAGE_SIZE;

    const run = async () => {
      setLoading(true);
      setError(null);

      if (metric === 'registered' || metric === 'guests' || metric === 'active24h') {
        const res = await fetchAdminPlayers({
          search: appliedSearch,
          accountType:
            metric === 'registered'
              ? 'registered'
              : metric === 'guests'
                ? 'guest'
                : activeAccountFilter,
          activeWindow: metric === 'active24h' ? '24h' : 'all',
          sortBy: playerSortBy,
          sortDir,
          limit: PAGE_SIZE,
          offset,
        });
        if (cancelled) return;
        if (!res.ok) {
          setError(res.error);
          setPlayerRows([]);
          setTotal(0);
        } else {
          setPlayerRows(res.players);
          setTotal(res.total);
        }
      } else if (metric === 'games') {
        const res = await fetchAdminMatches({
          search: appliedSearch,
          mode: matchMode,
          status: matchStatus,
          difficulty: matchDifficulty,
          sortBy: matchSortBy,
          sortDir,
          limit: PAGE_SIZE,
          offset,
        });
        if (cancelled) return;
        if (!res.ok) {
          setError(res.error);
          setMatchRows([]);
          setTotal(0);
        } else {
          setMatchRows(res.matches);
          setTotal(res.total);
        }
      } else if (metric === 'pushDevices') {
        const res = await fetchAdminPushDevices({
          search: appliedSearch,
          status: pushStatus,
          platform: pushPlatform,
          sortBy: pushSortBy,
          sortDir,
          limit: PAGE_SIZE,
          offset,
        });
        if (cancelled) return;
        if (!res.ok) {
          setError(res.error);
          setPushRows([]);
          setTotal(0);
        } else {
          setPushRows(res.devices);
          setTotal(res.total);
          setPushCounts({ enabled: res.enabledCount, disabled: res.disabledCount });
        }
      } else {
        const res = await fetchAdminNotifications({
          search: appliedSearch,
          scope: notifScope,
          category: notifCategory,
          pushStatus: notifPushStatus,
          sortBy: notifSortBy,
          sortDir,
          limit: PAGE_SIZE,
          offset,
        });
        if (cancelled) return;
        if (!res.ok) {
          setError(res.error);
          setNotifRows([]);
          setTotal(0);
        } else {
          setNotifRows(res.notifications);
          setTotal(res.total);
          setDeliveryNotice(res.deliveryReceiptNotice);
        }
      }

      if (!cancelled) setLoading(false);
    };

    void run();
    return () => {
      cancelled = true;
    };
  }, [
    metric,
    page,
    appliedSearch,
    sortDir,
    refreshTick,
    playerSortBy,
    activeAccountFilter,
    matchMode,
    matchStatus,
    matchDifficulty,
    matchSortBy,
    pushStatus,
    pushPlatform,
    pushSortBy,
    notifScope,
    notifCategory,
    notifPushStatus,
    notifSortBy,
  ]);

  const overviewCardCount =
    metric === 'registered'
      ? overview.registeredUsers
      : metric === 'guests'
        ? overview.guestUsers
        : metric === 'games'
          ? overview.gamesPlayed
          : metric === 'active24h'
            ? overview.activeTodayUsers
            : metric === 'pushDevices'
              ? overview.enabledPushDevices
              : overview.totalNotificationsSent;

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setPage(0);
    setAppliedSearch(searchInput.trim());
  };

  const handleClearSearch = () => {
    setSearchInput('');
    setAppliedSearch('');
    setPage(0);
  };

  const handleSendTargeted = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTarget) return;
    setTargetSending(true);
    setTargetFeedback(null);
    const res = await sendAdminNotification({
      recipientPlayerId: selectedTarget.playerId,
      title: targetTitle,
      body: targetBody,
      category: targetCategory,
      sendPush: targetSendPush,
    });
    setTargetSending(false);
    if (!res.ok) {
      setTargetFeedback({ kind: 'err', text: res.error });
      return;
    }
    const pushNote =
      res.push.skippedReason === 'PUSH_NOT_REQUESTED'
        ? ' In-app only.'
        : res.push.skippedReason === 'FCM_NOT_CONFIGURED'
          ? ' In-app saved; FCM server credentials not configured.'
          : res.push.skippedReason === 'NO_ACTIVE_DEVICES'
            ? ' In-app saved; no active push devices for this player.'
            : ` FCM accepted ${res.push.sent}/${res.push.attempted} request(s) (device delivery receipt unavailable via FCM HTTP v1).`;
    setTargetFeedback({
      kind: 'ok',
      text: `Targeted notification sent to ${selectedTarget.nickname}.${pushNote}`,
    });
    setTargetTitle('');
    setTargetBody('');
    onDataChanged();
  };

  return (
    <SkeuoPanel
      data-testid={`admin-metric-detail-${metric}`}
      className="p-4 sm:p-5 space-y-4 border-2 border-[#17613D]/35 dark:border-[#4ADE80]/35"
    >
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <Icon className="w-5 h-5 text-[#17613D] dark:text-[#4ADE80] shrink-0" aria-hidden={true} />
            <h2 className="font-display text-lg font-bold text-[#145A38] dark:text-[#FFFFFF]">
              {meta.title}
            </h2>
            <span
              data-testid="admin-detail-count-badge"
              className="text-xs font-bold tabular-nums px-2 py-0.5 rounded-full bg-[#E6F3EA] dark:bg-[#143726] text-[#17613D] dark:text-[#4ADE80]"
            >
              {total.toLocaleString()} shown
            </span>
            {total !== overviewCardCount && (
              <span className="text-[11px] font-semibold text-[#635648] dark:text-[#94A3B8] tabular-nums">
                (Card total: {overviewCardCount.toLocaleString()})
              </span>
            )}
          </div>
          <p className="text-xs text-[#635648] dark:text-[#94A3B8]">{meta.subtitle}</p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setRefreshTick((t) => t + 1)}
            aria-label="Refresh detail view"
            className="min-h-[36px] px-3 rounded-xl skeuo-btn-silver text-xs font-bold text-[#2B2118] dark:text-[#E6ECF7] inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            Refresh
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close detail view"
            data-testid="admin-detail-close-btn"
            className="min-h-[36px] w-9 rounded-xl skeuo-btn-ivory text-[#2B2118] dark:text-[#EDF2F9] flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* FCM Delivery Honesty Banner for Notification History */}
      {metric === 'alertsSent' && (
        <div
          data-testid="admin-fcm-honesty-banner"
          className="rounded-xl skeuo-recessed px-3.5 py-2.5 flex items-start gap-2.5 text-[11px] leading-relaxed text-[#4E4136] dark:text-[#CBD5E1]"
        >
          <Info className="w-4 h-4 text-[#17613D] dark:text-[#4ADE80] shrink-0 mt-0.5" aria-hidden="true" />
          <span>
            <strong>Delivery status note:</strong>{' '}
            {deliveryNotice ||
              'FCM acceptance confirms Google FCM accepted the send request; per-device delivery confirmation is not available via the FCM HTTP v1 server API.'}{' '}
            Older notifications created before tracking was added are shown as{' '}
            <strong>Untracked (legacy)</strong> rather than estimated.
          </span>
        </div>
      )}

      {/* Search, Filters & Sort Controls */}
      <div className="space-y-2.5">
        <form onSubmit={handleSearchSubmit} className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[200px]">
            <Search
              className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[#7A6B5A]"
              aria-hidden="true"
            />
            <input
              type="search"
              data-testid="admin-detail-search"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder={meta.searchPlaceholder}
              className="w-full min-h-[38px] pl-8 pr-3 rounded-xl skeuo-input text-xs text-[#2B2118] dark:text-[#F4F7FC]"
            />
          </div>
          <button
            type="submit"
            className="min-h-[38px] px-3.5 rounded-xl skeuo-btn-emerald text-xs font-bold cursor-pointer"
          >
            Search
          </button>
          {appliedSearch && (
            <button
              type="button"
              onClick={handleClearSearch}
              className="min-h-[38px] px-3 rounded-xl skeuo-btn-ivory text-xs font-bold text-[#2B2118] dark:text-[#EDF2F9] cursor-pointer"
            >
              Clear
            </button>
          )}
        </form>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          {/* Metric-specific Filters */}
          {metric === 'active24h' && (
            <label className="inline-flex items-center gap-1.5 text-[#5C4D3E] dark:text-[#94A3B8] font-semibold">
              Account
              <select
                aria-label="Filter active players by account type"
                value={activeAccountFilter}
                onChange={(e) => {
                  setActiveAccountFilter(e.target.value as 'all' | 'registered' | 'guest');
                  setPage(0);
                }}
                className="min-h-[34px] px-2.5 rounded-lg skeuo-input text-xs text-[#2B2118] dark:text-[#F4F7FC]"
              >
                <option value="all">All</option>
                <option value="registered">Registered</option>
                <option value="guest">Guests</option>
              </select>
            </label>
          )}

          {metric === 'games' && (
            <>
              <label className="inline-flex items-center gap-1.5 text-[#5C4D3E] dark:text-[#94A3B8] font-semibold">
                Mode
                <select
                  aria-label="Filter matches by mode"
                  value={matchMode}
                  onChange={(e) => {
                    setMatchMode(e.target.value);
                    setPage(0);
                  }}
                  className="min-h-[34px] px-2.5 rounded-lg skeuo-input text-xs text-[#2B2118] dark:text-[#F4F7FC]"
                >
                  <option value="all">All Modes</option>
                  <option value="online">Online</option>
                  <option value="private">Private</option>
                  <option value="friends">Friends</option>
                  <option value="code">Room Code</option>
                  <option value="offline">Offline</option>
                  <option value="practice">Practice</option>
                </select>
              </label>
              <label className="inline-flex items-center gap-1.5 text-[#5C4D3E] dark:text-[#94A3B8] font-semibold">
                Status
                <select
                  aria-label="Filter matches by status"
                  value={matchStatus}
                  onChange={(e) => {
                    setMatchStatus(e.target.value);
                    setPage(0);
                  }}
                  className="min-h-[34px] px-2.5 rounded-lg skeuo-input text-xs text-[#2B2118] dark:text-[#F4F7FC]"
                >
                  <option value="all">All Statuses</option>
                  <option value="completed">Completed</option>
                  <option value="active">Active</option>
                  <option value="in_progress">In Progress</option>
                  <option value="waiting">Waiting</option>
                  <option value="abandoned">Abandoned</option>
                </select>
              </label>
              <label className="inline-flex items-center gap-1.5 text-[#5C4D3E] dark:text-[#94A3B8] font-semibold">
                Difficulty
                <select
                  aria-label="Filter matches by difficulty"
                  value={matchDifficulty}
                  onChange={(e) => {
                    setMatchDifficulty(e.target.value);
                    setPage(0);
                  }}
                  className="min-h-[34px] px-2.5 rounded-lg skeuo-input text-xs text-[#2B2118] dark:text-[#F4F7FC]"
                >
                  <option value="all">All</option>
                  <option value="easy">Easy</option>
                  <option value="medium">Medium</option>
                  <option value="hard">Hard</option>
                </select>
              </label>
            </>
          )}

          {metric === 'pushDevices' && (
            <>
              <label className="inline-flex items-center gap-1.5 text-[#5C4D3E] dark:text-[#94A3B8] font-semibold">
                Status
                <select
                  aria-label="Filter push devices by status"
                  data-testid="admin-push-status-filter"
                  value={pushStatus}
                  onChange={(e) => {
                    setPushStatus(e.target.value as AdminPushStatusFilter);
                    setPage(0);
                  }}
                  className="min-h-[34px] px-2.5 rounded-lg skeuo-input text-xs text-[#2B2118] dark:text-[#F4F7FC]"
                >
                  <option value="enabled">Enabled ({pushCounts.enabled})</option>
                  <option value="disabled">Disabled ({pushCounts.disabled})</option>
                  <option value="all">All ({pushCounts.enabled + pushCounts.disabled})</option>
                </select>
              </label>
              <label className="inline-flex items-center gap-1.5 text-[#5C4D3E] dark:text-[#94A3B8] font-semibold">
                Platform
                <select
                  aria-label="Filter push devices by platform"
                  value={pushPlatform}
                  onChange={(e) => {
                    setPushPlatform(e.target.value as AdminPushPlatformFilter);
                    setPage(0);
                  }}
                  className="min-h-[34px] px-2.5 rounded-lg skeuo-input text-xs text-[#2B2118] dark:text-[#F4F7FC]"
                >
                  <option value="all">All Platforms</option>
                  <option value="android">Android</option>
                  <option value="web">Web</option>
                  <option value="ios">iOS</option>
                </select>
              </label>
            </>
          )}

          {metric === 'alertsSent' && (
            <>
              <label className="inline-flex items-center gap-1.5 text-[#5C4D3E] dark:text-[#94A3B8] font-semibold">
                Scope
                <select
                  aria-label="Filter notifications by scope"
                  value={notifScope}
                  onChange={(e) => {
                    setNotifScope(e.target.value as AdminNotificationScopeFilter);
                    setPage(0);
                  }}
                  className="min-h-[34px] px-2.5 rounded-lg skeuo-input text-xs text-[#2B2118] dark:text-[#F4F7FC]"
                >
                  <option value="all">All</option>
                  <option value="broadcast">Broadcast</option>
                  <option value="targeted">Targeted</option>
                </select>
              </label>
              <label className="inline-flex items-center gap-1.5 text-[#5C4D3E] dark:text-[#94A3B8] font-semibold">
                Category
                <select
                  aria-label="Filter notifications by category"
                  value={notifCategory}
                  onChange={(e) => {
                    setNotifCategory(e.target.value);
                    setPage(0);
                  }}
                  className="min-h-[34px] px-2.5 rounded-lg skeuo-input text-xs text-[#2B2118] dark:text-[#F4F7FC]"
                >
                  <option value="all">All</option>
                  <option value="announcement">Announcement</option>
                  <option value="event">Event</option>
                  <option value="reward">Reward</option>
                  <option value="update">Update</option>
                  <option value="system">System</option>
                </select>
              </label>
              <label className="inline-flex items-center gap-1.5 text-[#5C4D3E] dark:text-[#94A3B8] font-semibold">
                Push
                <select
                  aria-label="Filter notifications by push status"
                  value={notifPushStatus}
                  onChange={(e) => {
                    setNotifPushStatus(e.target.value as AdminNotificationPushFilter);
                    setPage(0);
                  }}
                  className="min-h-[34px] px-2.5 rounded-lg skeuo-input text-xs text-[#2B2118] dark:text-[#F4F7FC]"
                >
                  <option value="all">All</option>
                  <option value="accepted">FCM Accepted</option>
                  <option value="failed">Has Failures</option>
                  <option value="skipped">Skipped</option>
                  <option value="not_requested">In-app Only</option>
                  <option value="untracked">Untracked (Legacy)</option>
                </select>
              </label>
            </>
          )}

          {/* Sort Controls */}
          <div className="flex items-center gap-1.5 ml-auto">
            <label className="inline-flex items-center gap-1.5 text-[#5C4D3E] dark:text-[#94A3B8] font-semibold">
              Sort
              {isPlayerMetric && (
                <select
                  aria-label="Sort players"
                  value={playerSortBy}
                  onChange={(e) => {
                    setPlayerSortBy(e.target.value as AdminPlayerSortField);
                    setPage(0);
                  }}
                  className="min-h-[34px] px-2.5 rounded-lg skeuo-input text-xs text-[#2B2118] dark:text-[#F4F7FC]"
                >
                  <option value="lastActive">Last Active</option>
                  <option value="createdAt">Created Date</option>
                  <option value="gamesPlayed">Games Played</option>
                  <option value="rankingPoints">Points</option>
                  <option value="wins">Wins</option>
                  <option value="level">Level</option>
                  <option value="nickname">Nickname</option>
                </select>
              )}
              {metric === 'games' && (
                <select
                  aria-label="Sort matches"
                  value={matchSortBy}
                  onChange={(e) => {
                    setMatchSortBy(e.target.value as AdminMatchSortField);
                    setPage(0);
                  }}
                  className="min-h-[34px] px-2.5 rounded-lg skeuo-input text-xs text-[#2B2118] dark:text-[#F4F7FC]"
                >
                  <option value="updatedAt">Last Updated</option>
                  <option value="startedAt">Started At</option>
                  <option value="tricksPlayed">Tricks Played</option>
                  <option value="playerCount">Player Count</option>
                </select>
              )}
              {metric === 'pushDevices' && (
                <select
                  aria-label="Sort push devices"
                  value={pushSortBy}
                  onChange={(e) => {
                    setPushSortBy(e.target.value as AdminPushSortField);
                    setPage(0);
                  }}
                  className="min-h-[34px] px-2.5 rounded-lg skeuo-input text-xs text-[#2B2118] dark:text-[#F4F7FC]"
                >
                  <option value="updatedAt">Updated At</option>
                  <option value="platform">Platform</option>
                  <option value="nickname">Nickname</option>
                  <option value="enabled">Status</option>
                </select>
              )}
              {metric === 'alertsSent' && (
                <select
                  aria-label="Sort notifications"
                  value={notifSortBy}
                  onChange={(e) => {
                    setNotifSortBy(e.target.value as AdminNotificationSortField);
                    setPage(0);
                  }}
                  className="min-h-[34px] px-2.5 rounded-lg skeuo-input text-xs text-[#2B2118] dark:text-[#F4F7FC]"
                >
                  <option value="createdAt">Sent At</option>
                  <option value="readCount">Read Count</option>
                  <option value="category">Category</option>
                  <option value="title">Title</option>
                </select>
              )}
            </label>
            <button
              type="button"
              onClick={() => {
                setSortDir((d) => (d === 'desc' ? 'asc' : 'desc'));
                setPage(0);
              }}
              aria-label={`Sort direction: ${sortDir === 'desc' ? 'descending' : 'ascending'}`}
              title={sortDir === 'desc' ? 'Descending (click for ascending)' : 'Ascending (click for descending)'}
              className="min-h-[34px] w-9 rounded-lg skeuo-btn-silver text-[#2B2118] dark:text-[#E6ECF7] flex items-center justify-center cursor-pointer"
            >
              {sortDir === 'desc' ? (
                <ArrowDown className="w-3.5 h-3.5" aria-hidden="true" />
              ) : (
                <ArrowUp className="w-3.5 h-3.5" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>
      </div>

      {/* Inline Player Detail & Targeted Notification Composer */}
      {selectedTarget && (
        <div
          data-testid="admin-targeted-composer"
          className="rounded-2xl skeuo-recessed p-3.5 sm:p-4 space-y-3 border border-[#17613D]/30 dark:border-[#4ADE80]/30"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="text-xs font-bold text-[#145A38] dark:text-[#4ADE80]">
                Targeted Notification — {selectedTarget.nickname}
              </div>
              <div className="text-[11px] font-mono text-[#635648] dark:text-[#94A3B8] break-all">
                {selectedTarget.emailMasked || selectedTarget.playerId} ·{' '}
                {selectedTarget.isGuest ? 'Guest' : 'Registered'}
                {typeof selectedTarget.enabledPushDevices === 'number'
                  ? ` · ${selectedTarget.enabledPushDevices} active push device(s)`
                  : ''}
              </div>
              {selectedTarget.statsLine && (
                <div className="text-[11px] text-[#5C4D3E] dark:text-[#CBD5E1] mt-0.5">
                  {selectedTarget.statsLine}
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={() => {
                setSelectedTarget(null);
                setTargetFeedback(null);
              }}
              aria-label="Close targeted notification composer"
              className="w-7 h-7 rounded-lg skeuo-btn-ivory flex items-center justify-center text-[#2B2118] dark:text-[#EDF2F9] cursor-pointer shrink-0"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>

          <form onSubmit={handleSendTargeted} className="space-y-2.5">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <input
                type="text"
                maxLength={80}
                required
                value={targetTitle}
                onChange={(e) => setTargetTitle(e.target.value)}
                placeholder="Notification title"
                className="sm:col-span-2 min-h-[38px] px-3 rounded-xl skeuo-input text-xs text-[#2B2118] dark:text-[#F4F7FC]"
              />
              <select
                aria-label="Targeted notification category"
                value={targetCategory}
                onChange={(e) =>
                  setTargetCategory(
                    e.target.value as 'announcement' | 'event' | 'reward' | 'update' | 'system'
                  )
                }
                className="min-h-[38px] px-3 rounded-xl skeuo-input text-xs text-[#2B2118] dark:text-[#F4F7FC]"
              >
                <option value="announcement">Announcement</option>
                <option value="event">Event</option>
                <option value="reward">Reward</option>
                <option value="update">Update</option>
                <option value="system">System</option>
              </select>
            </div>
            <textarea
              rows={2}
              maxLength={400}
              required
              value={targetBody}
              onChange={(e) => setTargetBody(e.target.value)}
              placeholder={`Write a message directly to ${selectedTarget.nickname}...`}
              className="w-full px-3 py-2 rounded-xl skeuo-input text-xs text-[#2B2118] dark:text-[#F4F7FC]"
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="inline-flex items-center gap-2 text-[11px] font-semibold text-[#4E4136] dark:text-[#CBD5E1] cursor-pointer">
                <input
                  type="checkbox"
                  checked={targetSendPush}
                  onChange={(e) => setTargetSendPush(e.target.checked)}
                  className="rounded"
                />
                <span>Also request FCM push notification</span>
              </label>
              <button
                type="submit"
                disabled={targetSending}
                className="min-h-[36px] px-4 rounded-xl skeuo-btn-emerald text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                <Send className="w-3.5 h-3.5" aria-hidden="true" />
                {targetSending ? 'Sending…' : 'Send to Player'}
              </button>
            </div>
            {targetFeedback && (
              <div
                role="status"
                className={`rounded-xl px-3 py-2 text-[11px] font-semibold ${
                  targetFeedback.kind === 'ok'
                    ? 'bg-[#ECF8F0] dark:bg-[#143323] text-[#154A2C] dark:text-[#86EFAC] border border-[#8AC4A0] dark:border-[#2C8454]'
                    : 'bg-[#FFF0EC] dark:bg-[#3A1916] text-[#8E2014] dark:text-[#FCA5A5] border border-[#DC8F80] dark:border-[#993B32]'
                }`}
              >
                {targetFeedback.text}
              </div>
            )}
          </form>
        </div>
      )}

      {/* Error */}
      {error && (
        <div
          role="alert"
          className="rounded-xl bg-[#FFF0EC] dark:bg-[#3A1916] border border-[#DC8F80] dark:border-[#993B32] px-3.5 py-2.5 text-xs font-semibold text-[#8E2014] dark:text-[#FCA5A5]"
        >
          {error}
        </div>
      )}

      {/* Table Content */}
      <div className="overflow-x-auto -mx-1 px-1">
        {loading && (
          <div className="py-8 text-center text-xs font-semibold text-[#635648] dark:text-[#94A3B8]">
            Loading {meta.title.toLowerCase()}…
          </div>
        )}

        {!loading && isPlayerMetric && (
          <table className="w-full text-left text-xs border-collapse min-w-[680px]">
            <thead>
              <tr className="border-b border-[#E3D8C5] dark:border-[#283144] text-[10px] uppercase tracking-wider text-[#635648] dark:text-[#94A3B8]">
                <th className="py-2 pr-3 font-bold">Player</th>
                <th className="py-2 pr-3 font-bold">Account</th>
                <th className="py-2 pr-3 font-bold text-right">Games</th>
                <th className="py-2 pr-3 font-bold text-right">W / L</th>
                <th className="py-2 pr-3 font-bold text-right">Points</th>
                <th className="py-2 pr-3 font-bold text-right">Push</th>
                <th className="py-2 pr-3 font-bold">Last Active</th>
                <th className="py-2 font-bold text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#ECE3D4] dark:divide-[#232C3F]">
              {playerRows.map((p) => (
                <tr key={p.playerId} className="text-[#2B2118] dark:text-[#E2E8F0]">
                  <td className="py-2.5 pr-3">
                    <div className="font-bold">{p.nickname}</div>
                    <div className="text-[10px] font-mono text-[#7A6B5A] dark:text-[#94A3B8]">
                      {p.emailMasked || p.playerId}
                    </div>
                  </td>
                  <td className="py-2.5 pr-3">
                    <span
                      className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-bold ${
                        p.isGuest
                          ? 'bg-[#EFE7D8] dark:bg-[#232B3A] text-[#635648] dark:text-[#94A3B8]'
                          : 'bg-[#E6F3EA] dark:bg-[#143726] text-[#17613D] dark:text-[#4ADE80]'
                      }`}
                    >
                      {p.isGuest ? 'Guest' : p.authProvider || 'Registered'}
                    </span>
                  </td>
                  <td className="py-2.5 pr-3 text-right tabular-nums">{p.gamesPlayed}</td>
                  <td className="py-2.5 pr-3 text-right tabular-nums">
                    {p.wins} / {p.losses}
                  </td>
                  <td className="py-2.5 pr-3 text-right font-bold tabular-nums">
                    {p.rankingPoints}
                  </td>
                  <td className="py-2.5 pr-3 text-right tabular-nums">{p.enabledPushDevices}</td>
                  <td className="py-2.5 pr-3 whitespace-nowrap text-[11px] text-[#635648] dark:text-[#94A3B8]">
                    {formatDateTime(p.lastActiveAt)}
                  </td>
                  <td className="py-2.5 text-right">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedTarget({
                          playerId: p.playerId,
                          nickname: p.nickname,
                          emailMasked: p.emailMasked,
                          isGuest: p.isGuest,
                          enabledPushDevices: p.enabledPushDevices,
                          statsLine: `Games: ${p.gamesPlayed} (${p.wins}W/${p.losses}L) · Points: ${p.rankingPoints} · Lv.${p.progression.level} · Pref: ${p.preferredDifficulty || '—'}`,
                        });
                        setTargetFeedback(null);
                      }}
                      className="text-[11px] font-bold text-[#145A38] dark:text-[#4ADE80] underline cursor-pointer whitespace-nowrap"
                    >
                      Notify Player
                    </button>
                  </td>
                </tr>
              ))}
              {playerRows.length === 0 && (
                <tr>
                  <td
                    colSpan={8}
                    className="py-8 text-center text-[#635648] dark:text-[#94A3B8]"
                  >
                    No matching players found.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        )}

        {!loading && metric === 'games' && (
          <table className="w-full text-left text-xs border-collapse min-w-[700px]">
            <thead>
              <tr className="border-b border-[#E3D8C5] dark:border-[#283144] text-[10px] uppercase tracking-wider text-[#635648] dark:text-[#94A3B8]">
                <th className="py-2 pr-3 font-bold">Match</th>
                <th className="py-2 pr-3 font-bold">Mode / Status</th>
                <th className="py-2 pr-3 font-bold">Difficulty</th>
                <th className="py-2 pr-3 font-bold text-right">Players</th>
                <th className="py-2 pr-3 font-bold text-right">Tricks</th>
                <th className="py-2 pr-3 font-bold">Donkey</th>
                <th className="py-2 font-bold">Updated</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#ECE3D4] dark:divide-[#232C3F]">
              {matchRows.map((m) => (
                <tr key={m.matchId} className="text-[#2B2118] dark:text-[#E2E8F0]">
                  <td className="py-2.5 pr-3">
                    <div className="font-bold">
                      {m.tableName || (m.roomCode ? `Room ${m.roomCode}` : m.matchId)}
                    </div>
                    <div className="text-[10px] font-mono text-[#7A6B5A] dark:text-[#94A3B8]">
                      {m.matchId}
                      {m.isRanked ? ' · Ranked' : ''}
                    </div>
                  </td>
                  <td className="py-2.5 pr-3 capitalize">
                    <div className="font-semibold">{m.mode || '—'}</div>
                    <div className="text-[10px] text-[#635648] dark:text-[#94A3B8]">
                      {m.status.replace('_', ' ')}
                    </div>
                  </td>
                  <td className="py-2.5 pr-3 capitalize">{m.difficulty || '—'}</td>
                  <td className="py-2.5 pr-3 text-right tabular-nums">
                    {m.playerCount}
                    <span className="text-[10px] text-[#7A6B5A] dark:text-[#94A3B8]">
                      {' '}
                      ({m.humanParticipants}H)
                    </span>
                  </td>
                  <td className="py-2.5 pr-3 text-right tabular-nums">{m.tricksPlayed}</td>
                  <td className="py-2.5 pr-3">{m.donkeyName || '—'}</td>
                  <td className="py-2.5 whitespace-nowrap text-[11px] text-[#635648] dark:text-[#94A3B8]">
                    {formatDateTime(m.updatedAt)}
                  </td>
                </tr>
              ))}
              {matchRows.length === 0 && (
                <tr>
                  <td
                    colSpan={7}
                    className="py-8 text-center text-[#635648] dark:text-[#94A3B8]"
                  >
                    No matching games found.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        )}

        {!loading && metric === 'pushDevices' && (
          <table className="w-full text-left text-xs border-collapse min-w-[660px]">
            <thead>
              <tr className="border-b border-[#E3D8C5] dark:border-[#283144] text-[10px] uppercase tracking-wider text-[#635648] dark:text-[#94A3B8]">
                <th className="py-2 pr-3 font-bold">Player</th>
                <th className="py-2 pr-3 font-bold">Device Fingerprint</th>
                <th className="py-2 pr-3 font-bold">Platform</th>
                <th className="py-2 pr-3 font-bold">Status</th>
                <th className="py-2 pr-3 font-bold">Last Updated</th>
                <th className="py-2 font-bold text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#ECE3D4] dark:divide-[#232C3F]">
              {pushRows.map((d) => (
                <tr
                  key={`${d.deviceFingerprint}-${d.playerId}`}
                  className="text-[#2B2118] dark:text-[#E2E8F0]"
                >
                  <td className="py-2.5 pr-3">
                    <div className="font-bold">{d.nickname}</div>
                    <div className="text-[10px] font-mono text-[#7A6B5A] dark:text-[#94A3B8]">
                      {d.emailMasked || d.playerId}
                    </div>
                  </td>
                  <td className="py-2.5 pr-3 font-mono text-[11px] text-[#5C4D3E] dark:text-[#CBD5E1]">
                    {d.deviceFingerprint}
                  </td>
                  <td className="py-2.5 pr-3 capitalize">{d.platform}</td>
                  <td className="py-2.5 pr-3">
                    <span
                      className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-bold ${
                        d.enabled
                          ? 'bg-[#E6F3EA] dark:bg-[#143726] text-[#17613D] dark:text-[#4ADE80]'
                          : 'bg-[#EFE7D8] dark:bg-[#232B3A] text-[#635648] dark:text-[#94A3B8]'
                      }`}
                    >
                      {d.enabled ? 'Enabled' : 'Disabled'}
                    </span>
                  </td>
                  <td className="py-2.5 pr-3 whitespace-nowrap text-[11px] text-[#635648] dark:text-[#94A3B8]">
                    {formatDateTime(d.updatedAt)}
                  </td>
                  <td className="py-2.5 text-right">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedTarget({
                          playerId: d.playerId,
                          nickname: d.nickname,
                          emailMasked: d.emailMasked,
                          isGuest: d.isGuest,
                          statsLine: `Platform: ${d.platform} · Device ${d.deviceFingerprint} (${d.enabled ? 'enabled' : 'disabled'})`,
                        });
                        setTargetFeedback(null);
                      }}
                      className="text-[11px] font-bold text-[#145A38] dark:text-[#4ADE80] underline cursor-pointer whitespace-nowrap"
                    >
                      Notify Player
                    </button>
                  </td>
                </tr>
              ))}
              {pushRows.length === 0 && (
                <tr>
                  <td
                    colSpan={6}
                    className="py-8 text-center text-[#635648] dark:text-[#94A3B8]"
                  >
                    No push devices matched your filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        )}

        {!loading && metric === 'alertsSent' && (
          <table className="w-full text-left text-xs border-collapse min-w-[740px]">
            <thead>
              <tr className="border-b border-[#E3D8C5] dark:border-[#283144] text-[10px] uppercase tracking-wider text-[#635648] dark:text-[#94A3B8]">
                <th className="py-2 pr-3 font-bold">Notification</th>
                <th className="py-2 pr-3 font-bold">Target</th>
                <th className="py-2 pr-3 font-bold text-right">Reads</th>
                <th className="py-2 pr-3 font-bold">FCM Request Status</th>
                <th className="py-2 pr-3 font-bold">Device Receipt</th>
                <th className="py-2 font-bold">Sent At</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#ECE3D4] dark:divide-[#232C3F]">
              {notifRows.map((n) => {
                const badge = getPushStatusBadge(n);
                return (
                  <tr key={n.id} className="text-[#2B2118] dark:text-[#E2E8F0] align-top">
                    <td className="py-2.5 pr-3 max-w-[260px]">
                      <div className="font-bold">{n.title}</div>
                      <div className="text-[11px] text-[#5C4D3E] dark:text-[#CBD5E1] line-clamp-2">
                        {n.body}
                      </div>
                      <div className="text-[10px] text-[#7A6B5A] dark:text-[#94A3B8] mt-0.5 capitalize">
                        {n.category}
                        {n.createdByNickname ? ` · by ${n.createdByNickname}` : ''}
                      </div>
                    </td>
                    <td className="py-2.5 pr-3">
                      {n.isBroadcast ? (
                        <span className="inline-block px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#E6F3EA] dark:bg-[#143726] text-[#17613D] dark:text-[#4ADE80]">
                          Broadcast
                        </span>
                      ) : (
                        <div>
                          <div className="font-semibold">{n.recipientNickname || 'Player'}</div>
                          <div className="text-[10px] font-mono text-[#7A6B5A] dark:text-[#94A3B8]">
                            {n.recipientPlayerId}
                          </div>
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 pr-3 text-right tabular-nums font-semibold">
                      {n.readCount}
                    </td>
                    <td className="py-2.5 pr-3">
                      <span
                        title={n.deliveryNote}
                        className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-bold ${badge.className}`}
                      >
                        {badge.label}
                      </span>
                      {n.pushTrackingStatus === 'tracked' && (n.pushDisabledTokens ?? 0) > 0 && (
                        <div className="text-[10px] text-[#7A6B5A] dark:text-[#94A3B8] mt-0.5">
                          {n.pushDisabledTokens} stale token(s) disabled
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 pr-3 text-[10px] text-[#635648] dark:text-[#94A3B8]">
                      Not available
                    </td>
                    <td className="py-2.5 whitespace-nowrap text-[11px] text-[#635648] dark:text-[#94A3B8]">
                      {formatDateTime(n.createdAt)}
                    </td>
                  </tr>
                );
              })}
              {notifRows.length === 0 && (
                <tr>
                  <td
                    colSpan={6}
                    className="py-8 text-center text-[#635648] dark:text-[#94A3B8]"
                  >
                    No notifications matched your filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        )}
      </div>

      {/* Pagination */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#ECE3D4] dark:border-[#232C3F] text-xs">
        <span className="text-[#635648] dark:text-[#94A3B8] tabular-nums">
          Page {page + 1} of {totalPages} · {total.toLocaleString()} total record(s)
        </span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={page <= 0 || loading}
            onClick={() => setPage((p) => Math.max(0, p - 1))}
            className="min-h-[34px] px-3 rounded-xl skeuo-btn-silver text-xs font-bold text-[#2B2118] dark:text-[#E6ECF7] inline-flex items-center gap-1 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
            Prev
          </button>
          <button
            type="button"
            disabled={page + 1 >= totalPages || loading}
            onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
            className="min-h-[34px] px-3 rounded-xl skeuo-btn-silver text-xs font-bold text-[#2B2118] dark:text-[#E6ECF7] inline-flex items-center gap-1 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            Next
            <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>
    </SkeuoPanel>
  );
};
