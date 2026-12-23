import React, { useEffect } from 'react';
import { Bell, BellOff, CheckCheck, Megaphone, Sparkles, UserCheck, X } from 'lucide-react';
import { SkeuoPanel } from './SkeuoUI';
import type { NotificationItem } from '../server/notificationService';

interface NotificationsModalProps {
  open: boolean;
  notifications: NotificationItem[];
  unreadCount: number;
  loading: boolean;
  error: string | null;
  pushEnabled: boolean;
  pushPermissionStatus: 'granted' | 'denied' | 'not_required' | 'unsupported';
  onTogglePush: (nextEnabled: boolean) => void;
  onMarkRead: (notificationId: string) => void;
  onMarkAllRead: () => void;
  onClose: () => void;
}

function formatRelativeTime(timestampMs: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - timestampMs) / 1000));
  if (diffSec < 60) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return new Date(timestampMs).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function getCategoryLabel(category: NotificationItem['category']): string {
  switch (category) {
    case 'event':
      return 'Event';
    case 'reward':
      return 'Reward';
    case 'update':
      return 'Update';
    case 'system':
      return 'System';
    default:
      return 'Announcement';
  }
}

export const NotificationsModal: React.FC<NotificationsModalProps> = ({
  open,
  notifications,
  unreadCount,
  loading,
  error,
  pushEnabled,
  pushPermissionStatus,
  onTogglePush,
  onMarkRead,
  onMarkAllRead,
  onClose,
}) => {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="notifications-modal-title"
      data-testid="notifications-modal"
      className="fixed inset-0 z-50 flex items-center justify-center px-3 sm:px-4 pt-[calc(env(safe-area-inset-top,0px)+0.75rem)] pb-[calc(env(safe-area-inset-bottom,0px)+0.75rem)] bg-[#1E1914]/50 dark:bg-[#05070B]/78 backdrop-blur-[2px]"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <SkeuoPanel
        screws
        className="w-full max-w-lg max-h-[88dvh] flex flex-col overflow-hidden shadow-[0_20px_46px_rgba(30,22,14,0.34)] dark:shadow-[0_24px_56px_rgba(0,0,0,0.82)]"
      >
        {/* Header */}
        <div className="px-4 sm:px-5 pt-4 pb-3 border-b border-[#E3D8C5] dark:border-[#283144] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-9 h-9 rounded-full bg-[#E6F3EA] dark:bg-[#143726] border border-[#A7CFAF] dark:border-[#2C7F54] text-[#17613D] dark:text-[#4ADE80] flex items-center justify-center shrink-0">
              <Bell className="w-4 h-4" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h2
                id="notifications-modal-title"
                className="font-display text-lg font-bold text-[#145A38] dark:text-[#FFFFFF] leading-tight flex items-center gap-2"
              >
                <span>Notifications</span>
                {unreadCount > 0 && (
                  <span
                    data-testid="notifications-modal-unread-count"
                    className="inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded-full bg-[#C83226] text-[#FFFFFF] text-[11px] font-bold tabular-nums"
                  >
                    {unreadCount}
                  </span>
                )}
              </h2>
              <p className="text-[11px] text-[#5C4D3E] dark:text-[#94A3B8]">
                Announcements, events &amp; player updates
              </p>
            </div>
          </div>

          <button
            type="button"
            data-testid="notifications-close-btn"
            onClick={onClose}
            aria-label="Close notifications"
            className="skeuo-btn-silver w-9 h-9 rounded-full flex items-center justify-center text-[#2B2118] dark:text-[#E6ECF7] cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Phone alerts opt-in bar + Mark All Read */}
        <div className="px-4 sm:px-5 py-2.5 bg-[#F5EFE3]/80 dark:bg-[#121926]/80 border-b border-[#E3D8C5] dark:border-[#283144] flex flex-wrap items-center justify-between gap-2 shrink-0">
          <button
            type="button"
            data-testid="notifications-push-toggle"
            role="switch"
            aria-checked={pushEnabled}
            onClick={() => onTogglePush(!pushEnabled)}
            className={`min-h-[34px] px-3 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-all ${
              pushEnabled
                ? 'skeuo-option-selected'
                : 'skeuo-btn-ivory text-[#4E4136] dark:text-[#CBD5E1]'
            }`}
          >
            {pushEnabled ? (
              <Bell className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            ) : (
              <BellOff className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            )}
            <span>{pushEnabled ? 'Phone Alerts On' : 'Enable Phone Alerts'}</span>
          </button>

          {unreadCount > 0 && (
            <button
              type="button"
              data-testid="notifications-mark-all-read"
              onClick={onMarkAllRead}
              className="min-h-[34px] px-3 rounded-xl skeuo-btn-ivory text-xs font-bold text-[#145A38] dark:text-[#4ADE80] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <CheckCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>Mark All as Read</span>
            </button>
          )}
        </div>

        {pushPermissionStatus === 'denied' && pushEnabled && (
          <div className="px-4 sm:px-5 py-2 bg-[#FFF4E5] dark:bg-[#3A2814] border-b border-[#E7C68B] dark:border-[#7B5220] text-[11px] font-medium text-[#7A4F0B] dark:text-[#FCD34D]">
            Phone notification permission is blocked in Android Settings. In-app notifications will still appear here.
          </div>
        )}

        {/* List */}
        <div className="flex-1 overflow-y-auto overscroll-contain p-3 sm:p-4 space-y-2.5">
          {error && (
            <div
              role="alert"
              className="rounded-xl bg-[#FFF0EC] dark:bg-[#3A1916] border border-[#DC8F80] dark:border-[#993B32] px-3.5 py-2.5 text-xs font-medium text-[#8E2014] dark:text-[#FCA5A5]"
            >
              {error}
            </div>
          )}

          {loading && notifications.length === 0 ? (
            <div className="py-10 text-center text-sm text-[#635648] dark:text-[#94A3B8]">
              Loading notifications…
            </div>
          ) : notifications.length === 0 ? (
            <div
              data-testid="notifications-empty-state"
              className="py-10 px-4 text-center space-y-2"
            >
              <Sparkles className="w-8 h-8 mx-auto text-[#B4842E] dark:text-[#F6C86E]" aria-hidden="true" />
              <div className="font-display text-base font-bold text-[#2B2118] dark:text-[#F2F5FA]">
                You&apos;re all caught up
              </div>
              <p className="text-xs text-[#635648] dark:text-[#94A3B8]">
                Announcements, events, and updates from Last Donkey will appear here.
              </p>
            </div>
          ) : (
            notifications.map((item) => (
              <button
                key={item.id}
                type="button"
                data-testid={`notification-item-${item.id}`}
                data-read={item.isRead ? 'true' : 'false'}
                onClick={() => {
                  if (!item.isRead) {
                    onMarkRead(item.id);
                  }
                }}
                className={`w-full text-left rounded-2xl p-3.5 border transition-all cursor-pointer ${
                  item.isRead
                    ? 'bg-[#FAF6EE]/65 dark:bg-[#171E2C]/65 border-[#E3D8C5] dark:border-[#263044]'
                    : 'bg-[#FFFBF2] dark:bg-[#1A263A] border-[#C9A45C] dark:border-[#3D825D] shadow-xs'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    {!item.isRead && (
                      <span
                        aria-label="Unread"
                        className="w-2 h-2 rounded-full bg-[#C83226] shrink-0"
                      />
                    )}
                    <span className="font-display text-sm font-bold text-[#2B2118] dark:text-[#F8FAFC] leading-snug">
                      {item.title}
                    </span>
                  </div>
                  <span className="text-[10px] font-medium text-[#7A6B5A] dark:text-[#94A3B8] shrink-0 tabular-nums">
                    {formatRelativeTime(item.createdAt)}
                  </span>
                </div>

                <p className="mt-1 text-xs leading-relaxed text-[#4E4136] dark:text-[#CBD5E1] whitespace-pre-wrap break-words">
                  {item.body}
                </p>

                <div className="mt-2 flex items-center gap-2 text-[10px] font-semibold">
                  <span className="inline-flex items-center gap-1 text-[#17613D] dark:text-[#4ADE80]">
                    {item.isBroadcast ? (
                      <Megaphone className="w-3 h-3" aria-hidden="true" />
                    ) : (
                      <UserCheck className="w-3 h-3" aria-hidden="true" />
                    )}
                    {item.isBroadcast ? 'Everyone' : 'Just for you'}
                  </span>
                  <span className="text-[#9E8E7B] dark:text-[#64748B]">&middot;</span>
                  <span className="text-[#6E5C49] dark:text-[#94A3B8]">
                    {getCategoryLabel(item.category)}
                  </span>
                </div>
              </button>
            ))
          )}
        </div>
      </SkeuoPanel>
    </div>
  );
};
