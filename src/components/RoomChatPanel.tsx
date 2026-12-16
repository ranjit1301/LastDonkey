import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Ban,
  Check,
  Flag,
  MessageSquare,
  Send,
  ShieldAlert,
  Smile,
  VolumeX,
  X,
} from 'lucide-react';
import { PlayerAvatar } from './BotAvatar';
import {
  CHAT_EMOJI_CHOICES,
  CHAT_MAX_LENGTH,
  CHAT_QUICK_MESSAGES,
  CHAT_REPORT_REASONS,
} from '../lib/chatModeration';
import type { RoomChatMessage } from '../server/roomTypes';

export interface RoomChatPanelProps {
  /** Room code shown in header */
  roomCode: string;
  /** Current user's authoritative seat player ID */
  currentPlayerId: string;
  /** Live room chat messages */
  messages: RoomChatMessage[];
  /** Whether the chat panel is currently expanded */
  isOpen: boolean;
  /** Toggle open/closed state */
  onClose: () => void;
  /** Send a chat message */
  onSendMessage: (text: string, quickMessage?: boolean) => void;
  /** Report a chat message to server moderation */
  onReportMessage: (messageId: string, reason: string) => void;
  /** Locally muted sender IDs (hides messages in this room session) */
  mutedPlayerIds: ReadonlySet<string>;
  /** Locally blocked sender IDs (persisted locally across rooms) */
  blockedPlayerIds: ReadonlySet<string>;
  /** Message IDs already reported by this user */
  reportedMessageIds: ReadonlySet<string>;
  onToggleMutePlayer: (playerId: string, playerName: string) => void;
  onToggleBlockPlayer: (playerId: string, playerName: string) => void;
  /** Optional inline status or rate-limit feedback */
  chatFeedback?: { kind: 'error' | 'success'; text: string } | null;
  onDismissFeedback?: () => void;
  /** Disables sending while disconnected */
  disabled?: boolean;
}

export interface RoomChatToggleButtonProps {
  unreadCount: number;
  isOpen: boolean;
  onToggle: () => void;
  compact?: boolean;
}

/**
 * Compact header/toolbar toggle button for opening the collapsible room chat drawer,
 * complete with an accessible unread count badge.
 */
export const RoomChatToggleButton: React.FC<RoomChatToggleButtonProps> = ({
  unreadCount,
  isOpen,
  onToggle,
  compact = false,
}) => {
  return (
    <button
      type="button"
      data-testid="room-chat-toggle-btn"
      aria-expanded={isOpen}
      aria-label={
        unreadCount > 0 ? `Room chat (${unreadCount} unread messages)` : 'Open room chat'
      }
      onClick={onToggle}
      className={`relative inline-flex items-center justify-center gap-1.5 rounded-full cursor-pointer transition-all shrink-0 ${
        compact ? 'w-9 h-9' : 'min-h-[40px] px-3.5 py-1.5 text-xs font-bold'
      } ${
        isOpen
          ? 'skeuo-option-selected'
          : 'skeuo-btn-silver text-[#2B2118] dark:text-[#E6ECF7]'
      }`}
      title="Room Chat"
    >
      <MessageSquare className="w-4 h-4 shrink-0" aria-hidden="true" />
      {!compact && <span className="hidden xs:inline">Chat</span>}
      {unreadCount > 0 && !isOpen && (
        <span
          data-testid="room-chat-unread-badge"
          className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-[#DC2626] text-white text-[10px] font-extrabold leading-none inline-flex items-center justify-center shadow-sm ring-2 ring-[#FAF6ED] dark:ring-[#0F172A] tabular-nums"
        >
          {unreadCount > 99 ? '99+' : unreadCount}
        </span>
      )}
    </button>
  );
};

function formatMessageTime(timestamp: number): string {
  try {
    return new Date(timestamp).toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

/**
 * Collapsible Real-Time Room Text Chat Panel for Online Multiplayer Rooms.
 * - Desktop: Right-side collapsible panel (closed by default)
 * - Mobile: Collapsible bottom sheet with safe-area & keyboard handling
 * - Strictly plain-text React rendering, 200-char limit, quick replies, emoji picker,
 *   and Mute / Block / Report moderation tools.
 */
export const RoomChatPanel: React.FC<RoomChatPanelProps> = ({
  roomCode,
  currentPlayerId,
  messages,
  isOpen,
  onClose,
  onSendMessage,
  onReportMessage,
  mutedPlayerIds,
  blockedPlayerIds,
  reportedMessageIds,
  onToggleMutePlayer,
  onToggleBlockPlayer,
  chatFeedback = null,
  onDismissFeedback,
  disabled = false,
}) => {
  const [draft, setDraft] = useState('');
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [reportingMessage, setReportingMessage] = useState<RoomChatMessage | null>(null);
  const [selectedReason, setSelectedReason] = useState<string>(CHAT_REPORT_REASONS[0]);
  const [showHiddenManager, setShowHiddenManager] = useState(false);

  const listEndRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const visibleMessages = useMemo(
    () =>
      messages.filter(
        (m) =>
          m.senderId === currentPlayerId ||
          (!mutedPlayerIds.has(m.senderId) && !blockedPlayerIds.has(m.senderId))
      ),
    [messages, currentPlayerId, mutedPlayerIds, blockedPlayerIds]
  );

  const hiddenSenderSummaries = useMemo(() => {
    const map = new Map<string, { id: string; name: string; muted: boolean; blocked: boolean }>();
    for (const msg of messages) {
      if (msg.senderId === currentPlayerId) continue;
      const muted = mutedPlayerIds.has(msg.senderId);
      const blocked = blockedPlayerIds.has(msg.senderId);
      if (muted || blocked) {
        map.set(msg.senderId, { id: msg.senderId, name: msg.senderName, muted, blocked });
      }
    }
    for (const id of mutedPlayerIds) {
      if (!map.has(id)) map.set(id, { id, name: 'Player', muted: true, blocked: blockedPlayerIds.has(id) });
    }
    for (const id of blockedPlayerIds) {
      if (!map.has(id)) map.set(id, { id, name: 'Player', muted: mutedPlayerIds.has(id), blocked: true });
    }
    return Array.from(map.values());
  }, [messages, currentPlayerId, mutedPlayerIds, blockedPlayerIds]);

  // Auto-scroll to newest visible message when open
  useEffect(() => {
    if (!isOpen) return;
    listEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [isOpen, visibleMessages.length]);

  // Close on Escape key
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (reportingMessage) {
          setReportingMessage(null);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, reportingMessage, onClose]);

  if (!isOpen) return null;

  const trimmed = draft.trim();
  const remainingChars = CHAT_MAX_LENGTH - draft.length;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (disabled || !trimmed) return;
    onSendMessage(trimmed, false);
    setDraft('');
    setEmojiOpen(false);
  };

  const handleQuickSend = (text: string) => {
    if (disabled) return;
    onSendMessage(text, true);
  };

  const handleInsertEmoji = (emoji: string) => {
    setDraft((prev) => {
      const next = prev + emoji;
      return next.length <= CHAT_MAX_LENGTH ? next : prev;
    });
    inputRef.current?.focus();
  };

  const handleConfirmReport = () => {
    if (!reportingMessage) return;
    onReportMessage(reportingMessage.id, selectedReason);
    setReportingMessage(null);
    setSelectedReason(CHAT_REPORT_REASONS[0]);
  };

  return (
    <div
      data-testid="room-chat-panel-backdrop"
      className="fixed inset-0 z-50 pointer-events-none flex items-end sm:items-stretch sm:justify-end"
    >
      {/* Mobile backdrop tap-to-close (keeps desktop card table unobstructed) */}
      <button
        type="button"
        aria-label="Close room chat"
        onClick={onClose}
        className="sm:hidden pointer-events-auto fixed inset-0 bg-[#1B1610]/45 dark:bg-[#050811]/70 backdrop-blur-[2px]"
      />

      <aside
        role="dialog"
        aria-label="Room Chat"
        data-testid="room-chat-panel"
        className="pointer-events-auto relative z-10 w-full sm:w-[356px] max-h-[72dvh] sm:max-h-[calc(100dvh-5.5rem)] sm:my-auto sm:mr-3 sm:mt-[4.5rem] sm:mb-3 rounded-t-[24px] sm:rounded-[22px] skeuo-panel flex flex-col overflow-hidden shadow-[0_-12px_36px_rgba(24,18,12,0.28)] sm:shadow-[0_18px_48px_rgba(24,18,12,0.34)] dark:shadow-[0_18px_56px_rgba(0,0,0,0.82)] pb-[env(safe-area-inset-bottom,0px)]"
      >
        {/* Header */}
        <div className="skeuo-topbar-active px-4 py-3 flex items-center justify-between gap-2 shrink-0 border-b border-[#D8CBB5] dark:border-[#2B374C]">
          <div className="flex items-center gap-2 min-w-0">
            <span className="skeuo-topbar-accent-icon w-8 h-8 rounded-full inline-flex items-center justify-center shrink-0">
              <MessageSquare className="w-4 h-4" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h2 className="skeuo-topbar-title font-display text-base font-bold leading-tight truncate">
                Room Chat
              </h2>
              <p className="skeuo-topbar-subtitle text-[11px] font-semibold truncate">
                Room {roomCode} · Live table messages
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {hiddenSenderSummaries.length > 0 && (
              <button
                type="button"
                onClick={() => setShowHiddenManager((prev) => !prev)}
                className="min-h-[32px] px-2.5 rounded-full skeuo-btn-ivory text-[11px] font-bold text-[#5C4D3E] dark:text-[#CBD5E1] cursor-pointer"
                title="Manage muted and blocked players"
              >
                Hidden ({hiddenSenderSummaries.length})
              </button>
            )}
            <button
              type="button"
              data-testid="room-chat-close-btn"
              onClick={onClose}
              aria-label="Close room chat"
              className="skeuo-btn-silver w-8 h-8 rounded-full inline-flex items-center justify-center text-[#2B2118] dark:text-[#E6ECF7] cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Muted / Blocked Players Manager */}
        {showHiddenManager && hiddenSenderSummaries.length > 0 && (
          <div className="px-3.5 py-2.5 bg-[#F6EFE2] dark:bg-[#141D2D] border-b border-[#DDD0BA] dark:border-[#2B374C] space-y-1.5 shrink-0">
            <div className="flex items-center justify-between text-[11px] font-bold text-[#5C4D3E] dark:text-[#94A3B8]">
              <span>Muted &amp; Blocked Players</span>
              <button
                type="button"
                onClick={() => setShowHiddenManager(false)}
                className="underline cursor-pointer"
              >
                Done
              </button>
            </div>
            <div className="space-y-1 max-h-24 overflow-y-auto">
              {hiddenSenderSummaries.map((entry) => (
                <div
                  key={entry.id}
                  className="flex items-center justify-between gap-2 text-xs bg-[#FFFDF8] dark:bg-[#1B2538] rounded-xl px-2.5 py-1.5 border border-[#E0D4BE] dark:border-[#303E56]"
                >
                  <span className="font-semibold text-[#2B2118] dark:text-[#F4F7FC] truncate">
                    {entry.name}
                  </span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {entry.muted && (
                      <button
                        type="button"
                        onClick={() => onToggleMutePlayer(entry.id, entry.name)}
                        className="px-2 py-0.5 rounded-md bg-[#E8F4EC] dark:bg-[#163626] text-[#145A38] dark:text-[#86EFAC] text-[10px] font-bold cursor-pointer"
                      >
                        Unmute
                      </button>
                    )}
                    {entry.blocked && (
                      <button
                        type="button"
                        onClick={() => onToggleBlockPlayer(entry.id, entry.name)}
                        className="px-2 py-0.5 rounded-md bg-[#FFF0EC] dark:bg-[#3A1916] text-[#8E2014] dark:text-[#FCA5A5] text-[10px] font-bold cursor-pointer"
                      >
                        Unblock
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Inline Feedback / Rate-Limit / Report Ack Banner */}
        {chatFeedback && (
          <div
            role="status"
            className={`px-3.5 py-2 text-xs font-semibold flex items-center justify-between gap-2 shrink-0 border-b ${
              chatFeedback.kind === 'error'
                ? 'bg-[#FFF0EC] dark:bg-[#3A1916] border-[#DC8F80] dark:border-[#993B32] text-[#8E2014] dark:text-[#FCA5A5]'
                : 'bg-[#ECF8F0] dark:bg-[#143323] border-[#8AC4A0] dark:border-[#2C8454] text-[#154A2C] dark:text-[#86EFAC]'
            }`}
          >
            <span>{chatFeedback.text}</span>
            {onDismissFeedback && (
              <button
                type="button"
                onClick={onDismissFeedback}
                className="underline text-[11px] font-bold shrink-0 cursor-pointer"
              >
                Dismiss
              </button>
            )}
          </div>
        )}

        {/* Report Message Dialog Strip */}
        {reportingMessage && (
          <div
            data-testid="room-chat-report-box"
            className="px-3.5 py-3 bg-[#FFF5F2] dark:bg-[#2B1718] border-b border-[#E1A094] dark:border-[#7F2D2B] space-y-2 shrink-0"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-bold text-[#8E2014] dark:text-[#FCA5A5]">
                <ShieldAlert className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Report message from {reportingMessage.senderName}</span>
              </div>
              <button
                type="button"
                onClick={() => setReportingMessage(null)}
                className="text-xs font-bold text-[#6E6051] dark:text-[#94A3B8] cursor-pointer"
              >
                Cancel
              </button>
            </div>
            <p className="text-[11px] italic text-[#5C4D3E] dark:text-[#CBD5E1] line-clamp-2">
              &ldquo;{reportingMessage.text}&rdquo;
            </p>
            <div className="flex flex-wrap gap-1.5">
              {CHAT_REPORT_REASONS.map((reason) => {
                const active = selectedReason === reason;
                return (
                  <button
                    key={reason}
                    type="button"
                    onClick={() => setSelectedReason(reason)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer inline-flex items-center gap-1 ${
                      active
                        ? 'skeuo-option-selected'
                        : 'skeuo-btn-ivory text-[#3A3025] dark:text-[#CBD5E1]'
                    }`}
                  >
                    {active && <Check className="w-3 h-3 shrink-0" aria-hidden="true" />}
                    <span>{reason}</span>
                  </button>
                );
              })}
            </div>
            <div className="flex items-center justify-end gap-2 pt-0.5">
              <button
                type="button"
                onClick={() => setReportingMessage(null)}
                className="min-h-[32px] px-3 rounded-lg skeuo-btn-ivory text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                data-testid="room-chat-confirm-report-btn"
                onClick={handleConfirmReport}
                className="min-h-[32px] px-3.5 rounded-lg bg-[#C84B31] text-white text-xs font-bold cursor-pointer hover:brightness-110"
              >
                Submit Report
              </button>
            </div>
          </div>
        )}

        {/* Messages Feed */}
        <div
          data-testid="room-chat-messages"
          className="flex-1 min-h-[150px] overflow-y-auto overscroll-contain px-3.5 py-3 space-y-2.5 hand-scrollbar"
        >
          {visibleMessages.length === 0 ? (
            <div className="h-full min-h-[120px] flex flex-col items-center justify-center text-center px-3 py-6 space-y-1.5">
              <MessageSquare
                className="w-6 h-6 text-[#9B8B77] dark:text-[#64748B]"
                aria-hidden="true"
              />
              <p className="text-xs font-bold text-[#3C3126] dark:text-[#E2E8F0]">
                No messages yet
              </p>
              <p className="text-[11px] text-[#6E6051] dark:text-[#94A3B8] max-w-[240px]">
                Say hello or tap a quick message below. Chat stays inside this room only and never
                pauses turns.
              </p>
            </div>
          ) : (
            visibleMessages.map((msg) => {
              const isOwn = msg.senderId === currentPlayerId;
              const isReported = reportedMessageIds.has(msg.id);

              return (
                <div
                  key={msg.id}
                  data-testid="room-chat-message-item"
                  className={`flex items-start gap-2 ${isOwn ? 'flex-row-reverse' : ''}`}
                >
                  <div className="shrink-0 mt-0.5">
                    <PlayerAvatar
                      name={msg.senderName}
                      type="human"
                      avatarColor={msg.senderAvatarColor}
                      avatarId={msg.senderAvatarId}
                      playerId={msg.senderId}
                      size="xs"
                      animated={false}
                    />
                  </div>
                  <div
                    className={`min-w-0 max-w-[82%] rounded-2xl px-3 py-2 border ${
                      isOwn
                        ? 'bg-[#E6F5EC] border-[#9BD1B0] dark:bg-[#143726] dark:border-[#2B7A50] text-[#153E28] dark:text-[#ECFDF5]'
                        : 'skeuo-card-inset text-[#2B2118] dark:text-[#F4F7FC]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-[10px]">
                      <span className="font-bold truncate">
                        {isOwn ? 'You' : msg.senderName}
                      </span>
                      <span className="opacity-70 shrink-0 tabular-nums">
                        {formatMessageTime(msg.timestamp)}
                      </span>
                    </div>

                    <p className="mt-0.5 text-xs sm:text-[13px] leading-snug break-words whitespace-pre-wrap">
                      {msg.text}
                    </p>

                    {!isOwn && (
                      <div className="mt-1.5 pt-1 border-t border-black/5 dark:border-white/10 flex items-center gap-2 text-[10px] font-semibold text-[#6E6051] dark:text-[#94A3B8]">
                        <button
                          type="button"
                          onClick={() => onToggleMutePlayer(msg.senderId, msg.senderName)}
                          className="inline-flex items-center gap-0.5 hover:text-[#2B2118] dark:hover:text-white cursor-pointer"
                          title={`Mute ${msg.senderName} in this room`}
                        >
                          <VolumeX className="w-3 h-3" aria-hidden="true" />
                          <span>Mute</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onToggleBlockPlayer(msg.senderId, msg.senderName)}
                          className="inline-flex items-center gap-0.5 hover:text-[#B4281B] dark:hover:text-[#FCA5A5] cursor-pointer"
                          title={`Block ${msg.senderName}`}
                        >
                          <Ban className="w-3 h-3" aria-hidden="true" />
                          <span>Block</span>
                        </button>
                        {isReported ? (
                          <span className="inline-flex items-center gap-0.5 text-[#145A38] dark:text-[#4ADE80] font-bold">
                            <Check className="w-3 h-3" aria-hidden="true" />
                            Reported
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setReportingMessage(msg)}
                            className="inline-flex items-center gap-0.5 hover:text-[#B4281B] dark:hover:text-[#FCA5A5] cursor-pointer"
                            title="Report this message"
                          >
                            <Flag className="w-3 h-3" aria-hidden="true" />
                            <span>Report</span>
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })
          )}
          <div ref={listEndRef} />
        </div>

        {/* Quick Replies Row */}
        <div className="px-3 pt-2 pb-1.5 border-t border-[#E0D4BE] dark:border-[#263246] flex items-center gap-1.5 overflow-x-auto no-scrollbar shrink-0">
          {CHAT_QUICK_MESSAGES.map((qm) => (
            <button
              key={qm}
              type="button"
              disabled={disabled}
              onClick={() => handleQuickSend(qm)}
              className="px-2.5 py-1 rounded-full skeuo-btn-ivory text-[11px] font-bold text-[#2B2118] dark:text-[#E6ECF7] whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
            >
              {qm}
            </button>
          ))}
        </div>

        {/* Lightweight Emoji Picker Tray */}
        {emojiOpen && (
          <div
            data-testid="room-chat-emoji-picker"
            className="px-3 py-2 border-t border-[#E0D4BE] dark:border-[#263246] bg-[#FAF4E8] dark:bg-[#131C2B] flex flex-wrap items-center gap-1.5 shrink-0"
          >
            {CHAT_EMOJI_CHOICES.map((emoji) => (
              <button
                key={emoji}
                type="button"
                onClick={() => handleInsertEmoji(emoji)}
                className="w-8 h-8 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 text-base flex items-center justify-center cursor-pointer"
                aria-label={`Insert ${emoji}`}
              >
                {emoji}
              </button>
            ))}
          </div>
        )}

        {/* Composer */}
        <form
          onSubmit={handleSubmit}
          className="px-3 py-2.5 border-t border-[#D8CBB5] dark:border-[#2B374C] space-y-1 shrink-0"
        >
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setEmojiOpen((prev) => !prev)}
              aria-label="Toggle emoji picker"
              aria-pressed={emojiOpen}
              className={`w-9 h-9 rounded-xl inline-flex items-center justify-center shrink-0 cursor-pointer ${
                emojiOpen
                  ? 'skeuo-option-selected'
                  : 'skeuo-btn-ivory text-[#5C4D3E] dark:text-[#CBD5E1]'
              }`}
            >
              <Smile className="w-4 h-4" aria-hidden="true" />
            </button>
            <input
              ref={inputRef}
              type="text"
              data-testid="room-chat-input"
              maxLength={CHAT_MAX_LENGTH}
              value={draft}
              disabled={disabled}
              onChange={(e) => setDraft(e.target.value)}
              placeholder={disabled ? 'Reconnecting to room...' : 'Message players in this room...'}
              className="flex-1 min-w-0 min-h-[38px] px-3 rounded-xl skeuo-input text-xs sm:text-sm font-medium text-[#2B2118] dark:text-[#F4F7FC] placeholder:text-[#8E7F6F] dark:placeholder:text-[#7D8BA3] disabled:opacity-60"
            />
            <button
              type="submit"
              data-testid="room-chat-send-btn"
              disabled={disabled || trimmed.length === 0}
              aria-label="Send chat message"
              className="w-9 h-9 rounded-xl skeuo-btn-emerald midnight-action-orange inline-flex items-center justify-center shrink-0 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
            >
              <Send className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
          <div className="flex items-center justify-between text-[10px] text-[#7A6B5B] dark:text-[#8A98B0] px-0.5">
            <span>Be respectful · No personal info</span>
            <span className="tabular-nums">
              {remainingChars}/{CHAT_MAX_LENGTH}
            </span>
          </div>
        </form>
      </aside>
    </div>
  );
};
