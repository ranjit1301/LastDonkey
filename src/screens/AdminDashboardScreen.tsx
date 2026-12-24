import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Bell,
  ChevronRight,
  Flag,
  Gamepad2,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  Trash2,
  Trophy,
  UserCheck,
  Users,
} from 'lucide-react';
import { AdminMetricDetailPanel, type AdminMetricKey } from '../components/AdminMetricDetailPanel';
import { SkeuoPanel, SkeuoTopBar } from '../components/SkeuoUI';
import {
  adminDismissAvatarReport,
  adminRemovePlayerAvatar,
  fetchAdminAvatarReports,
  fetchAdminOverview,
  fetchAdminPlayers,
  sendAdminNotification,
  type AvatarReportItem,
} from '../lib/profileClient';
import type { AdminOverviewStats, AdminPlayerRow } from '../server/adminService';

interface AdminDashboardScreenProps {
  onBack: () => void;
}

export const AdminDashboardScreen: React.FC<AdminDashboardScreenProps> = ({ onBack }) => {
  const [overview, setOverview] = useState<AdminOverviewStats | null>(null);
  const [players, setPlayers] = useState<AdminPlayerRow[]>([]);
  const [totalPlayers, setTotalPlayers] = useState(0);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeMetric, setActiveMetric] = useState<AdminMetricKey | null>(null);

  // Notification composer state
  const [targetPlayerId, setTargetPlayerId] = useState('');
  const [notifTitle, setNotifTitle] = useState('');
  const [notifBody, setNotifBody] = useState('');
  const [notifCategory, setNotifCategory] = useState<'announcement' | 'event' | 'reward' | 'update' | 'system'>('announcement');
  const [sendPush, setSendPush] = useState(true);
  const [sending, setSending] = useState(false);
  const [sendFeedback, setSendFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const [avatarReports, setAvatarReports] = useState<AvatarReportItem[]>([]);
  const [modFeedback, setModFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [moderatingId, setModeratingId] = useState<string | null>(null);

  const loadData = useCallback(async (queryText: string) => {
    setLoading(true);
    setError(null);
    const [ovRes, plRes, arRes] = await Promise.all([
      fetchAdminOverview(),
      fetchAdminPlayers({ search: queryText, limit: 50, offset: 0 }),
      fetchAdminAvatarReports('open'),
    ]);
    if (!ovRes.ok) {
      setError(ovRes.error);
      setLoading(false);
      return;
    }
    setOverview(ovRes.overview);
    if (plRes.ok) {
      setPlayers(plRes.players);
      setTotalPlayers(plRes.total);
    }
    if (arRes.ok) {
      setAvatarReports(arRes.reports);
    }
    setLoading(false);
  }, []);

  const handleRemoveReportedAvatar = async (report: AvatarReportItem) => {
    setModeratingId(report.id);
    setModFeedback(null);
    const res = await adminRemovePlayerAvatar(report.reportedPlayerId);
    setModeratingId(null);
    if (!res.ok) {
      setModFeedback({ kind: 'err', text: res.error });
      return;
    }
    setModFeedback({ kind: 'ok', text: `Removed custom photo for ${report.reportedNickname}.` });
    void loadData(search);
  };

  const handleDismissAvatarReport = async (report: AvatarReportItem) => {
    setModeratingId(report.id);
    setModFeedback(null);
    const res = await adminDismissAvatarReport(report.id);
    setModeratingId(null);
    if (!res.ok) {
      setModFeedback({ kind: 'err', text: res.error });
      return;
    }
    setModFeedback({ kind: 'ok', text: `Dismissed report for ${report.reportedNickname}.` });
    void loadData(search);
  };

  useEffect(() => {
    void loadData('');
  }, [loadData]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void loadData(search);
  };

  const handleSendNotification = async (e: React.FormEvent) => {
    e.preventDefault();
    setSending(true);
    setSendFeedback(null);
    const res = await sendAdminNotification({
      recipientPlayerId: targetPlayerId.trim() || null,
      title: notifTitle,
      body: notifBody,
      category: notifCategory,
      sendPush,
    });
    setSending(false);
    if (!res.ok) {
      setSendFeedback({ kind: 'err', text: res.error });
      return;
    }
    const pushNote =
      res.push.skippedReason === 'PUSH_NOT_REQUESTED'
        ? ' (In-app saved only.)'
        : res.push.skippedReason === 'FCM_NOT_CONFIGURED'
          ? ' (In-app saved; FCM server credentials not configured yet.)'
          : res.push.attempted > 0
            ? ` (FCM accepted ${res.push.sent}/${res.push.attempted} request(s); device delivery receipt unavailable via FCM HTTP v1.)`
            : ' (In-app saved.)';
    setSendFeedback({
      kind: 'ok',
      text: `${targetPlayerId.trim() ? 'Targeted notification sent' : 'Broadcast sent'}${pushNote}`,
    });
    setNotifTitle('');
    setNotifBody('');
    setTargetPlayerId('');
    void loadData(search);
  };

  const totalDiffGames = overview
    ? Math.max(
        1,
        overview.difficultyBreakdown.easy +
          overview.difficultyBreakdown.medium +
          overview.difficultyBreakdown.hard
      )
    : 1;

  return (
    <div
      data-testid="admin-dashboard-screen"
      className="min-h-dvh skeuo-canvas flex flex-col safe-px-screen"
    >
      <SkeuoTopBar
        title="Admin Dashboard"
        subtitle="Players, activity metrics & announcements"
        onBack={onBack}
        backLabel="Home"
        rightSlot={
          <button
            type="button"
            onClick={() => void loadData(search)}
            aria-label="Refresh admin metrics"
            className="skeuo-btn-silver w-10 h-10 rounded-full flex items-center justify-center text-[#2B2118] dark:text-[#E6ECF7] cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
          </button>
        }
      />

      <main className="flex-1 w-full max-w-5xl mx-auto px-3 sm:px-6 safe-pb-main pt-2 space-y-5">
        {error && (
          <div
            role="alert"
            className="rounded-2xl bg-[#FFF0EC] dark:bg-[#3A1916] border border-[#DC8F80] dark:border-[#993B32] px-4 py-3 text-sm font-semibold text-[#8E2014] dark:text-[#FCA5A5]"
          >
            {error}
          </div>
        )}

        {/* Overview KPI Grid (All 6 cards clickable — detail loads strictly on demand) */}
        {overview && (
          <section
            aria-label="Overview metrics"
            className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3"
          >
            {(
              [
                { key: 'registered', label: 'Registered', value: overview.registeredUsers, icon: UserCheck },
                { key: 'guests', label: 'Guests', value: overview.guestUsers, icon: Users },
                { key: 'games', label: 'Games Played', value: overview.gamesPlayed, icon: Gamepad2 },
                { key: 'active24h', label: 'Active (24h)', value: overview.activeTodayUsers, icon: Activity },
                { key: 'pushDevices', label: 'Push Devices', value: overview.enabledPushDevices, icon: Bell },
                { key: 'alertsSent', label: 'Alerts Sent', value: overview.totalNotificationsSent, icon: Send },
              ] as const
            ).map(({ key, label, value, icon: Icon }) => {
              const isSelected = activeMetric === key;
              return (
                <button
                  key={key}
                  type="button"
                  data-testid={`admin-kpi-card-${key}`}
                  aria-expanded={isSelected}
                  onClick={() => setActiveMetric((prev) => (prev === key ? null : key))}
                  className={`skeuo-panel p-3.5 text-center space-y-1 cursor-pointer transition-transform active:scale-[0.98] hover:-translate-y-0.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#17613D] dark:focus-visible:outline-[#4ADE80] ${
                    isSelected
                      ? 'ring-2 ring-[#17613D] dark:ring-[#4ADE80]'
                      : ''
                  }`}
                >
                  <Icon className="w-4 h-4 mx-auto text-[#17613D] dark:text-[#4ADE80]" aria-hidden="true" />
                  <div className="font-display text-xl font-bold text-[#2B2118] dark:text-[#FFFFFF] tabular-nums">
                    {value.toLocaleString()}
                  </div>
                  <div className="text-[11px] font-semibold text-[#635648] dark:text-[#94A3B8] inline-flex items-center justify-center gap-0.5">
                    <span>{label}</span>
                    <ChevronRight
                      className={`w-3 h-3 transition-transform ${isSelected ? 'rotate-90 text-[#17613D] dark:text-[#4ADE80]' : 'opacity-60'}`}
                      aria-hidden="true"
                    />
                  </div>
                </button>
              );
            })}
          </section>
        )}

        {/* On-Demand Dedicated Metric Detail View */}
        {overview && activeMetric && (
          <AdminMetricDetailPanel
            key={activeMetric}
            metric={activeMetric}
            overview={overview}
            onClose={() => setActiveMetric(null)}
            onDataChanged={() => void loadData(search)}
          />
        )}

        {/* Difficulty Preferences Breakdown */}
        {overview && (
          <SkeuoPanel className="p-4 sm:p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-base font-bold text-[#145A38] dark:text-[#FFFFFF] flex items-center gap-2">
                <Trophy className="w-4 h-4 text-[#B4842E] dark:text-[#F6C86E]" aria-hidden="true" />
                Difficulty Preferences
              </h2>
              <span className="text-[11px] font-semibold text-[#635648] dark:text-[#94A3B8]">
                {overview.fcmPushConfigured ? 'FCM Push Ready' : 'FCM Push Not Configured'}
              </span>
            </div>
            <div className="grid grid-cols-3 gap-3">
              {(['easy', 'medium', 'hard'] as const).map((diff) => {
                const count = overview.difficultyBreakdown[diff];
                const pct = Math.round((count / totalDiffGames) * 100);
                return (
                  <div key={diff} className="rounded-xl skeuo-recessed p-3 space-y-1.5">
                    <div className="flex items-center justify-between text-xs font-bold capitalize text-[#2B2118] dark:text-[#F2F5FA]">
                      <span>{diff}</span>
                      <span className="tabular-nums">{count}</span>
                    </div>
                    <div className="h-2 rounded-full bg-[#DFD3BF] dark:bg-[#1E2636] overflow-hidden">
                      <div
                        className={`h-full rounded-full ${
                          diff === 'easy'
                            ? 'bg-[#22C55E]'
                            : diff === 'medium'
                              ? 'bg-[#EAB308]'
                              : 'bg-[#EF4444]'
                        }`}
                        style={{ width: `${Math.min(100, pct)}%` }}
                      />
                    </div>
                    <div className="text-[10px] text-[#635648] dark:text-[#94A3B8] tabular-nums">
                      {pct}% of matches
                    </div>
                  </div>
                );
              })}
            </div>
          </SkeuoPanel>
        )}

        {/* Announcement Composer */}
        <SkeuoPanel className="p-4 sm:p-5 space-y-3">
          <h2 className="font-display text-base font-bold text-[#145A38] dark:text-[#FFFFFF] flex items-center gap-2">
            <Bell className="w-4 h-4 text-[#17613D] dark:text-[#4ADE80]" aria-hidden="true" />
            Send Notification
          </h2>

          <form onSubmit={handleSendNotification} className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label
                  htmlFor="admin-notif-recipient"
                  className="block text-[11px] font-bold uppercase tracking-wider text-[#5C4D3E] dark:text-[#94A3B8]"
                >
                  Target Player ID (blank = Broadcast)
                </label>
                <input
                  id="admin-notif-recipient"
                  type="text"
                  value={targetPlayerId}
                  onChange={(e) => setTargetPlayerId(e.target.value)}
                  placeholder="All players (broadcast)"
                  className="w-full min-h-[42px] px-3 rounded-xl skeuo-input text-sm text-[#2B2118] dark:text-[#F4F7FC]"
                />
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="admin-notif-category"
                  className="block text-[11px] font-bold uppercase tracking-wider text-[#5C4D3E] dark:text-[#94A3B8]"
                >
                  Category
                </label>
                <select
                  id="admin-notif-category"
                  value={notifCategory}
                  onChange={(e) =>
                    setNotifCategory(
                      e.target.value as 'announcement' | 'event' | 'reward' | 'update' | 'system'
                    )
                  }
                  className="w-full min-h-[42px] px-3 rounded-xl skeuo-input text-sm text-[#2B2118] dark:text-[#F4F7FC]"
                >
                  <option value="announcement">Announcement</option>
                  <option value="event">Event</option>
                  <option value="reward">Reward</option>
                  <option value="update">Update</option>
                  <option value="system">System</option>
                </select>
              </div>
            </div>

            <div className="space-y-1">
              <label
                htmlFor="admin-notif-title"
                className="block text-[11px] font-bold uppercase tracking-wider text-[#5C4D3E] dark:text-[#94A3B8]"
              >
                Title
              </label>
              <input
                id="admin-notif-title"
                type="text"
                maxLength={80}
                required
                value={notifTitle}
                onChange={(e) => setNotifTitle(e.target.value)}
                placeholder="Weekend Rang Vapas Event"
                className="w-full min-h-[42px] px-3 rounded-xl skeuo-input text-sm text-[#2B2118] dark:text-[#F4F7FC]"
              />
            </div>

            <div className="space-y-1">
              <label
                htmlFor="admin-notif-body"
                className="block text-[11px] font-bold uppercase tracking-wider text-[#5C4D3E] dark:text-[#94A3B8]"
              >
                Message
              </label>
              <textarea
                id="admin-notif-body"
                maxLength={400}
                rows={3}
                required
                value={notifBody}
                onChange={(e) => setNotifBody(e.target.value)}
                placeholder="Write a concise update for players..."
                className="w-full px-3 py-2 rounded-xl skeuo-input text-sm text-[#2B2118] dark:text-[#F4F7FC]"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#4E4136] dark:text-[#CBD5E1] cursor-pointer">
                <input
                  type="checkbox"
                  checked={sendPush}
                  onChange={(e) => setSendPush(e.target.checked)}
                  className="rounded"
                />
                <span>Also send background Android push alert (FCM)</span>
              </label>

              <button
                type="submit"
                disabled={sending}
                data-testid="admin-send-notification-btn"
                className="min-h-[42px] px-5 py-2 rounded-xl skeuo-btn-emerald text-sm font-bold inline-flex items-center gap-2 cursor-pointer disabled:opacity-60"
              >
                <Send className="w-4 h-4" aria-hidden="true" />
                {sending ? 'Sending…' : 'Send Notification'}
              </button>
            </div>

            {sendFeedback && (
              <div
                role="status"
                className={`rounded-xl px-3.5 py-2 text-xs font-semibold ${
                  sendFeedback.kind === 'ok'
                    ? 'bg-[#ECF8F0] dark:bg-[#143323] text-[#154A2C] dark:text-[#86EFAC] border border-[#8AC4A0] dark:border-[#2C8454]'
                    : 'bg-[#FFF0EC] dark:bg-[#3A1916] text-[#8E2014] dark:text-[#FCA5A5] border border-[#DC8F80] dark:border-[#993B32]'
                }`}
              >
                {sendFeedback.text}
              </div>
            )}
          </form>
        </SkeuoPanel>

        {/* Photo Moderation Queue */}
        <SkeuoPanel data-testid="admin-avatar-moderation" className="p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-base font-bold text-[#145A38] dark:text-[#FFFFFF] flex items-center gap-2">
              <Flag className="w-4 h-4 text-[#B42318] dark:text-[#FCA5A5]" aria-hidden="true" />
              Reported Profile Photos ({avatarReports.length})
            </h2>
          </div>

          {modFeedback && (
            <div
              role="status"
              className={`rounded-xl px-3.5 py-2 text-xs font-semibold ${
                modFeedback.kind === 'ok'
                  ? 'bg-[#ECF8F0] dark:bg-[#143323] text-[#154A2C] dark:text-[#86EFAC] border border-[#8AC4A0] dark:border-[#2C8454]'
                  : 'bg-[#FFF0EC] dark:bg-[#3A1916] text-[#8E2014] dark:text-[#FCA5A5] border border-[#DC8F80] dark:border-[#993B32]'
              }`}
            >
              {modFeedback.text}
            </div>
          )}

          {avatarReports.length === 0 ? (
            <p className="text-xs text-[#635648] dark:text-[#94A3B8]">
              No open profile photo reports right now.
            </p>
          ) : (
            <div className="space-y-2.5">
              {avatarReports.map((report) => (
                <div
                  key={report.id}
                  data-testid={`admin-avatar-report-${report.id}`}
                  className="rounded-2xl skeuo-recessed p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    {report.reportedCustomAvatarUrl ? (
                      <img
                        src={report.reportedCustomAvatarUrl}
                        alt={`${report.reportedNickname} reported avatar`}
                        className="w-12 h-12 rounded-full object-cover ring-2 ring-[#B42318]/60 shrink-0"
                      />
                    ) : (
                      <span className="w-12 h-12 rounded-full bg-[#DFD3BF] dark:bg-[#1E2636] flex items-center justify-center text-[10px] font-bold text-[#635648] shrink-0">
                        None
                      </span>
                    )}
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-[#2B2118] dark:text-[#F4F7FC] truncate">
                        {report.reportedNickname}{' '}
                        <span className="font-mono font-normal text-[10px] text-[#7A6B5A]">
                          ({report.reportedPlayerId})
                        </span>
                      </div>
                      <div className="text-[11px] text-[#5C4D3E] dark:text-[#CBD5E1] break-words">
                        Reason: {report.reason}
                      </div>
                      <div className="text-[10px] text-[#7A6B5A] dark:text-[#94A3B8]">
                        Reported by {report.reporterNickname}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={moderatingId === report.id}
                      onClick={() => void handleDismissAvatarReport(report)}
                      className="min-h-[34px] px-3 py-1 rounded-xl skeuo-btn-silver text-xs font-bold text-[#2B2118] dark:text-[#E6ECF7] cursor-pointer disabled:opacity-60"
                    >
                      Keep
                    </button>
                    <button
                      type="button"
                      disabled={moderatingId === report.id}
                      onClick={() => void handleRemoveReportedAvatar(report)}
                      className="min-h-[34px] px-3 py-1 rounded-xl bg-[#B42318] hover:bg-[#912018] text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-60"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      Remove Photo
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </SkeuoPanel>

        {/* Player Activity Directory */}
        <SkeuoPanel className="p-4 sm:p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-display text-base font-bold text-[#145A38] dark:text-[#FFFFFF] flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-[#17613D] dark:text-[#4ADE80]" aria-hidden="true" />
              Players &amp; Activity ({totalPlayers.toLocaleString()})
            </h2>

            <form onSubmit={handleSearchSubmit} className="flex items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[#7A6B5A]" aria-hidden="true" />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search name or ID"
                  className="min-h-[38px] pl-8 pr-3 rounded-xl skeuo-input text-xs text-[#2B2118] dark:text-[#F4F7FC]"
                />
              </div>
              <button
                type="submit"
                className="min-h-[38px] px-3 rounded-xl skeuo-btn-ivory text-xs font-bold text-[#2B2118] dark:text-[#EDF2F9] cursor-pointer"
              >
                Search
              </button>
            </form>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse min-w-[660px]">
              <thead>
                <tr className="border-b border-[#E3D8C5] dark:border-[#283144] text-[10px] uppercase tracking-wider text-[#635648] dark:text-[#94A3B8]">
                  <th className="py-2 pr-3 font-bold">Player</th>
                  <th className="py-2 pr-3 font-bold">Account</th>
                  <th className="py-2 pr-3 font-bold text-right">Games</th>
                  <th className="py-2 pr-3 font-bold text-right">W / L</th>
                  <th className="py-2 pr-3 font-bold text-right">Points</th>
                  <th className="py-2 pr-3 font-bold">Pref. Mode</th>
                  <th className="py-2 pr-3 font-bold text-right">Level</th>
                  <th className="py-2 font-bold text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#ECE3D4] dark:divide-[#232C3F]">
                {players.map((p) => (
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
                    <td className="py-2.5 pr-3 capitalize">
                      {p.preferredDifficulty || '—'}
                    </td>
                    <td className="py-2.5 pr-3 text-right tabular-nums">
                      Lv.{p.progression.level}
                    </td>
                    <td className="py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => setTargetPlayerId(p.playerId)}
                        className="text-[11px] font-bold text-[#145A38] dark:text-[#4ADE80] underline cursor-pointer"
                      >
                        Notify
                      </button>
                    </td>
                  </tr>
                ))}
                {players.length === 0 && !loading && (
                  <tr>
                    <td
                      colSpan={8}
                      className="py-8 text-center text-[#635648] dark:text-[#94A3B8]"
                    >
                      No players matched your filter.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </SkeuoPanel>
      </main>
    </div>
  );
};
