import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  Ban,
  Check,
  ChevronDown,
  ChevronRight,
  Flag,
  MessageSquare,
  Send,
  ShieldAlert,
  Smile,
  VolumeX,
} from 'lucide-react';
import { PlayerAvatar } from './BotAvatar';
import {
  CHAT_EMOJI_CHOICES,
  CHAT_MAX_LENGTH,
  CHAT_QUICK_MESSAGES,
  CHAT_REPORT_REASONS,
  type ChatSpeechBubble as ChatSpeechBubbleModel,
} from '../lib/chatModeration';
import type { ChatDockMode } from '../lib/useViewportOrientation';
import type { RoomChatMessage } from '../server/roomTypes';

export interface RoomChatStateProps {
  messages: RoomChatMessage[];
  unreadCount: number;
  isOpen: boolean;
  onToggleOpen: () => void;
  onClose: () => void;
  draft: string;
  onDraftChange: (next: string) => void;
  onSendMessage: (text: string, quickMessage?: boolean) => void;
  onReportMessage: (messageId: string, reason: string) => void;
  mutedPlayerIds: ReadonlySet<string>;
  blockedPlayerIds: ReadonlySet<string>;
  reportedMessageIds: ReadonlySet<string>;
  onToggleMutePlayer: (playerId: string, playerName: string) => void;
  onToggleBlockPlayer: (playerId: string, playerName: string) => void;
  cooldownUntilMs?: number | null;
  feedback?: { kind: 'error' | 'success'; text: string } | null;
  onDismissFeedback?: () => void;
  /** Active temporary speech bubbles (3.5s) indexed by sender player ID */
  incomingBubblesByPlayerId?: Readonly<Record<string, ChatSpeechBubbleModel>>;
  /** Increments whenever the server confirms our own sent chat message */
  lastConfirmedSendSeq?: number;
}

export interface RoomChatPanelProps {
  /** Room code shown in header */
  roomCode: string;
  /** Current user's authoritative seat player ID */
  currentPlayerId: string;
  /** Live room chat messages */
  messages: RoomChatMessage[];
  /** Unread message count shown on collapsed portrait dock button */
  unreadCount: number;
  /** Whether the chat panel is currently expanded */
  isOpen: boolean;
  /** Toggle open/closed state */
  onToggleOpen: () => void;
  /** Collapse panel */
  onClose: () => void;
  /** Controlled draft text (preserved on rejection and across orientation rotations) */
  draft: string;
  onDraftChange: (next: string) => void;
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
  /** Server-reported rate-limit expiry epoch ms for live cooldown display */
  cooldownUntilMs?: number | null;
  /** Optional inline status or rate-limit feedback */
  chatFeedback?: { kind: 'error' | 'success'; text: string } | null;
  onDismissFeedback?: () => void;
  /** Increments when the server confirms delivery of our message */
  lastConfirmedSendSeq?: number;
  /** Disables sending while disconnected */
  disabled?: boolean;
  /** Non-blocking dock placement: 'bottom' in portrait mobile, 'right' in landscape & desktop */
  dockMode: ChatDockMode;
  /** Reserved pixel width when dockMode === 'right' */
  rightWidthPx?: number;
  /** Compact density hint for short mobile landscape viewports or active mobile keyboard */
  compact?: boolean;
  /** True when software keyboard is open */
  keyboardOpen?: boolean;
  /** True on desktop-sized screens where virtual keyboard typing mode isn't needed */
  isDesktop?: boolean;
  /** Reports when chat temporarily collapses into slim above-keyboard typing bar */
  onTypingModeChange?: (typing: boolean) => void;
}

export interface RoomChatToggleButtonProps {
  unreadCount: number;
  isOpen: boolean;
  onToggle: () => void;
  compact?: boolean;
  testId?: string;
}

/**
 * Compact header/dock toggle button for opening/collapsing the docked room chat pane,
 * complete with an accessible unread count badge.
 */
export const RoomChatToggleButton: React.FC<RoomChatToggleButtonProps> = ({
  unreadCount,
  isOpen,
  onToggle,
  compact = false,
  testId = 'room-chat-toggle-btn',
}) => {
  return (
    <button
      type="button"
      data-testid={testId}
      aria-expanded={isOpen}
      aria-label={
        unreadCount > 0 ? `Room chat (${unreadCount} unread messages)` : isOpen ? 'Collapse room chat' : 'Open room chat'
      }
      onClick={onToggle}
      className={`relative inline-flex items-center justify-center gap-1.5 rounded-full cursor-pointer transition-all shrink-0 ${
        compact ? 'w-9 h-9' : 'min-h-[38px] px-3.5 py-1.5 text-xs font-bold'
      } ${
        isOpen
          ? 'skeuo-option-selected'
          : 'skeuo-btn-silver text-[#2B2118] dark:text-[#E6ECF7]'
      }`}
      title={isOpen ? 'Collapse Room Chat' : 'Open Room Chat'}
    >
      <MessageSquare className="w-4 h-4 shrink-0" aria-hidden="true" />
      {!compact && <span>Chat</span>}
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

interface ChatSpeechBubbleProps {
  bubble: ChatSpeechBubbleModel;
  align?: 'left' | 'center' | 'right';
  /** In 2-player matches, place bubble neatly beside the centered top opponent seat */
  sideOfSeat?: boolean;
  compact?: boolean;
  animated?: boolean;
}

/**
 * Non-blocking temporary incoming chat speech bubble rendered near the sender's seat/avatar
 * (auto-expires after 3.5s). Positioned outside the seat bounds so cards, player names,
 * and turn indicators stay 100% unobstructed across 2–6 players and all 3 themes.
 */
export const ChatSpeechBubble: React.FC<ChatSpeechBubbleProps> = ({
  bubble,
  align = 'center',
  sideOfSeat = false,
  compact = false,
  animated = true,
}) => {
  const positionClass = sideOfSeat
    ? 'left-[calc(100%+7px)] top-1/2 -translate-y-1/2'
    : align === 'left'
      ? 'top-[calc(100%+5px)] left-0'
      : align === 'right'
        ? 'top-[calc(100%+5px)] right-0'
        : 'top-[calc(100%+5px)] left-1/2 -translate-x-1/2';

  const caretClass = sideOfSeat
    ? '-left-[5px] top-1/2 -translate-y-1/2 border-b border-l'
    : align === 'left'
      ? '-top-[5px] left-3.5 border-t border-l'
      : align === 'right'
        ? '-top-[5px] right-3.5 border-t border-l'
        : '-top-[5px] left-1/2 -translate-x-1/2 border-t border-l';

  return (
    <motion.div
      data-testid="chat-speech-bubble"
      data-sender-id={bubble.senderId}
      role="status"
      aria-live="polite"
      aria-label={`${bubble.senderName} says: ${bubble.text}`}
      initial={animated ? { opacity: 0, scale: 0.9, y: sideOfSeat ? 0 : -4 } : false}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      exit={animated ? { opacity: 0, scale: 0.92, y: sideOfSeat ? 0 : -4 } : undefined}
      transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
      className={`pointer-events-none select-none absolute z-30 ${positionClass}`}
    >
      <div
        className={`relative rounded-xl bg-[#FFFDF8]/96 dark:bg-[#141C2B]/96 border border-[#C79A3F] dark:border-[#F59E0B]/70 shadow-[0_6px_16px_rgba(20,14,8,0.28)] text-[#231D17] dark:text-[#F4F7FC] ${
          compact
            ? 'max-w-[144px] px-2 py-1 text-[10px] leading-tight'
            : 'max-w-[164px] sm:max-w-[196px] px-2.5 py-1.5 text-[11px] leading-snug'
        } font-semibold`}
      >
        <span
          aria-hidden="true"
          className={`absolute w-2 h-2 rotate-45 bg-[#FFFDF8] dark:bg-[#141C2B] border-[#C79A3F] dark:border-[#F59E0B]/70 ${caretClass}`}
        />
        <p className={compact ? 'truncate' : 'line-clamp-2 break-words'}>
          {bubble.text}
        </p>
      </div>
    </motion.div>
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
 * Non-Blocking Docked Real-Time Room Chat Pane for Online Multiplayer Rooms.
 * - Collapsed by default with an unread count badge on the chat icon.
 * - Quick replies and emoji reactions stay accessible in 1 tap without opening the keyboard.
 * - Portrait mobile (`dockMode="bottom"`): docked directly below the player's cards.
 * - Landscape & Desktop (`dockMode="right"`): reserves ~25% right width in mobile landscape
 *   (or standard column on desktop), automatically resizing the game table.
 * - Typing-focused mode on mobile: temporarily hides chat header, history, quick replies,
 *   and footer to show only a compact message input + Send button + Dismiss control above
 *   the keyboard, maximizing timer and card visibility.
 * - Preserves unsent draft text (including rate-limited messages) and auto-dismisses keyboard
 *   after confirmed sends.
 */
export const RoomChatPanel: React.FC<RoomChatPanelProps> = ({
  roomCode,
  currentPlayerId,
  messages,
  unreadCount,
  isOpen,
  onToggleOpen,
  onClose,
  draft,
  onDraftChange,
  onSendMessage,
  onReportMessage,
  mutedPlayerIds,
  blockedPlayerIds,
  reportedMessageIds,
  onToggleMutePlayer,
  onToggleBlockPlayer,
  cooldownUntilMs = null,
  chatFeedback = null,
  onDismissFeedback,
  lastConfirmedSendSeq = 0,
  disabled = false,
  dockMode,
  rightWidthPx = 300,
  compact = false,
  keyboardOpen = false,
  isDesktop = false,
  onTypingModeChange,
}) => {
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [collapsedEmojiOpen, setCollapsedEmojiOpen] = useState(false);
  const [isInputFocused, setIsInputFocused] = useState(false);
  const [reportingMessage, setReportingMessage] = useState<RoomChatMessage | null>(null);
  const [selectedReason, setSelectedReason] = useState<string>(CHAT_REPORT_REASONS[0]);
  const [showHiddenManager, setShowHiddenManager] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const listEndRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const quickRepliesRef = useRef<HTMLDivElement | null>(null);
  const collapsedQuickRef = useRef<HTMLDivElement | null>(null);
  const collapsedEmojiRef = useRef<HTMLDivElement | null>(null);
  const prevConfirmedSendSeqRef = useRef(lastConfirmedSendSeq);
  const prevKeyboardOpenRef = useRef(keyboardOpen);

  // Typing-focused minimal bar activates when editing in mobile/touch viewports (desktop keeps standard layout)
  const isTypingMode = Boolean(isOpen && isInputFocused && (!isDesktop || keyboardOpen));

  useEffect(() => {
    onTypingModeChange?.(isTypingMode);
  }, [isTypingMode, onTypingModeChange]);

  useEffect(() => {
    if (!isOpen) {
      setIsInputFocused(false);
      setEmojiOpen(false);
    } else {
      setCollapsedEmojiOpen(false);
    }
  }, [isOpen]);

  // Auto-dismiss keyboard and restore docked layout when our sent message is confirmed by server
  useEffect(() => {
    if (lastConfirmedSendSeq > prevConfirmedSendSeqRef.current) {
      prevConfirmedSendSeqRef.current = lastConfirmedSendSeq;
      inputRef.current?.blur();
      setIsInputFocused(false);
      setEmojiOpen(false);
    } else {
      prevConfirmedSendSeqRef.current = lastConfirmedSendSeq;
    }
  }, [lastConfirmedSendSeq]);

  // Android/iOS WebView system back/hide-keyboard button can close keyboard without firing input blur
  useEffect(() => {
    if (prevKeyboardOpenRef.current && !keyboardOpen && isInputFocused) {
      inputRef.current?.blur();
      setIsInputFocused(false);
    }
    prevKeyboardOpenRef.current = keyboardOpen;
  }, [keyboardOpen, isInputFocused]);

  // Dismiss collapsed quick-emoji tray when clicking outside
  useEffect(() => {
    if (!collapsedEmojiOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (collapsedEmojiRef.current && !collapsedEmojiRef.current.contains(e.target as Node)) {
        setCollapsedEmojiOpen(false);
      }
    };
    window.addEventListener('mousedown', onPointerDown);
    return () => window.removeEventListener('mousedown', onPointerDown);
  }, [collapsedEmojiOpen]);

  // Live 250ms ticker while a rate-limit cooldown is active so remaining seconds count down accurately
  const hasActiveCooldown = typeof cooldownUntilMs === 'number' && cooldownUntilMs > nowMs;
  useEffect(() => {
    if (typeof cooldownUntilMs !== 'number' || cooldownUntilMs <= Date.now()) return;
    setNowMs(Date.now());
    const id = window.setInterval(() => {
      const curr = Date.now();
      setNowMs(curr);
      if (curr >= cooldownUntilMs) {
        window.clearInterval(id);
      }
    }, 250);
    return () => window.clearInterval(id);
  }, [cooldownUntilMs]);

  const cooldownRemainingSeconds =
    typeof cooldownUntilMs === 'number' && cooldownUntilMs > nowMs
      ? Math.max(1, Math.ceil((cooldownUntilMs - nowMs) / 1000))
      : 0;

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

  // Auto-scroll newest visible message into view without scrolling the whole page
  useEffect(() => {
    if (!isOpen || isTypingMode) return;
    listEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [isOpen, isTypingMode, visibleMessages.length]);

  const trimmed = draft.trim();
  const remainingChars = CHAT_MAX_LENGTH - draft.length;
  const sendBlockedByCooldown = cooldownRemainingSeconds > 0;

  const handleHorizontalWheel = (ref: React.RefObject<HTMLDivElement | null>) => (
    e: React.WheelEvent<HTMLDivElement>
  ) => {
    const el = ref.current;
    if (!el) return;
    const maxScroll = el.scrollWidth - el.clientWidth;
    if (maxScroll <= 2) return;
    if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
      el.scrollLeft = Math.max(0, Math.min(maxScroll, el.scrollLeft + e.deltaY));
    }
  };

  // In landscape/desktop right-dock mode, collapsed state takes 0px (header toggle & emoji triggers live in header)
  if (!isOpen && dockMode === 'right') {
    return null;
  }

  // In portrait mobile bottom-dock mode, collapsed state keeps quick replies & emoji reactions accessible with zero keyboard
  if (!isOpen && dockMode === 'bottom') {
    return (
      <div
        ref={collapsedEmojiRef}
        data-testid="room-chat-collapsed-bar"
        data-dock-mode="bottom"
        className="relative shrink-0 w-full flex items-center justify-between gap-1.5 px-2.5 pt-0.5 pb-[calc(env(safe-area-inset-bottom,0px)+0.25rem)]"
      >
        {collapsedEmojiOpen && (
          <div
            data-testid="collapsed-chat-emoji-tray"
            role="dialog"
            aria-label="Quick chat emoji reactions"
            className="absolute bottom-full right-2 mb-1.5 z-40 max-w-[calc(100vw-1rem)] rounded-2xl skeuo-panel px-2 py-1.5 flex items-center gap-1 overflow-x-auto touch-pan-x overscroll-x-contain chat-quick-scrollbar shadow-lg"
          >
            {CHAT_EMOJI_CHOICES.map((emoji) => (
              <button
                key={emoji}
                type="button"
                disabled={disabled || sendBlockedByCooldown}
                onClick={() => {
                  if (disabled || sendBlockedByCooldown) return;
                  onSendMessage(emoji, true);
                  setCollapsedEmojiOpen(false);
                }}
                aria-label={`Send ${emoji} reaction`}
                className="w-8 h-8 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 active:scale-95 text-base flex items-center justify-center shrink-0 cursor-pointer disabled:opacity-45"
              >
                {emoji}
              </button>
            ))}
          </div>
        )}

        <div
          ref={collapsedQuickRef}
          role="region"
          aria-label="Quick chat replies"
          data-testid="room-chat-quick-bar-collapsed"
          onWheel={handleHorizontalWheel(collapsedQuickRef)}
          className="flex-1 min-w-0 flex items-center gap-1 overflow-x-auto overflow-y-hidden touch-pan-x overscroll-x-contain chat-quick-scrollbar py-0.5"
        >
          {CHAT_QUICK_MESSAGES.map((qm) => (
            <button
              key={qm}
              type="button"
              disabled={disabled || sendBlockedByCooldown}
              onClick={() => {
                if (disabled || sendBlockedByCooldown) return;
                onSendMessage(qm, true);
              }}
              className="px-2.5 py-1 rounded-full skeuo-btn-ivory text-[10.5px] font-bold text-[#2B2118] dark:text-[#E6ECF7] whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
            >
              {qm}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            data-testid="collapsed-chat-emoji-btn"
            aria-label="Quick emoji reactions"
            aria-expanded={collapsedEmojiOpen}
            disabled={disabled}
            onClick={() => setCollapsedEmojiOpen((prev) => !prev)}
            className={`w-9 h-9 rounded-full inline-flex items-center justify-center shrink-0 cursor-pointer ${
              collapsedEmojiOpen
                ? 'skeuo-option-selected'
                : 'skeuo-btn-silver text-[#6D532B] dark:text-[#E6ECF7]'
            } disabled:opacity-50`}
            title="Quick emoji reactions"
          >
            <Smile className="w-4 h-4" aria-hidden="true" />
          </button>

          <RoomChatToggleButton
            unreadCount={unreadCount}
            isOpen={false}
            onToggle={onToggleOpen}
            testId="portrait-chat-collapsed-btn"
          />
        </div>
      </div>
    );
  }

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (disabled || sendBlockedByCooldown || !trimmed) return;
    onSendMessage(trimmed, false);
    setEmojiOpen(false);
  };

  const handleQuickSend = (text: string) => {
    if (disabled || sendBlockedByCooldown) return;
    onSendMessage(text, true);
  };

  const handleInsertEmoji = (emoji: string) => {
    // Never force the software keyboard open when tapping an emoji in the picker
    if (trimmed.length === 0) {
      if (!disabled && !sendBlockedByCooldown) {
        onSendMessage(emoji, true);
        setEmojiOpen(false);
      }
      return;
    }
    const next = draft + emoji;
    if (next.length <= CHAT_MAX_LENGTH) {
      onDraftChange(next);
    }
  };

  const handleDismissKeyboard = () => {
    inputRef.current?.blur();
    setIsInputFocused(false);
  };

  const handleConfirmReport = () => {
    if (!reportingMessage) return;
    onReportMessage(reportingMessage.id, selectedReason);
    setReportingMessage(null);
    setSelectedReason(CHAT_REPORT_REASONS[0]);
  };

  const isRightDock = dockMode === 'right';
  const isCompactRightDock = isRightDock && compact;

  const dockContainerClass = isRightDock
    ? isTypingMode
      ? 'shrink-0 h-full flex flex-col justify-end overflow-hidden bg-transparent border-0 shadow-none pointer-events-none'
      : 'shrink-0 h-full flex flex-col overflow-hidden skeuo-panel rounded-none border-y-0 border-r-0 border-l border-[#D8CBB5] dark:border-[#2B374C] pb-[env(safe-area-inset-bottom,0px)]'
    : isTypingMode
      ? 'shrink-0 w-full flex flex-col overflow-hidden skeuo-panel rounded-t-[14px] rounded-b-none border-x-0 border-b-0 border-t border-[#D8CBB5] dark:border-[#2B374C] pb-[env(safe-area-inset-bottom,0px)] h-auto'
      : `shrink-0 w-full flex flex-col overflow-hidden skeuo-panel rounded-t-[18px] rounded-b-none border-x-0 border-b-0 border-t border-[#D8CBB5] dark:border-[#2B374C] pb-[env(safe-area-inset-bottom,0px)] ${
          keyboardOpen
            ? 'h-[clamp(138px,33dvh,200px)]'
            : 'h-[clamp(160px,28dvh,244px)]'
        }`;

  const handleQuickRepliesWheel = handleHorizontalWheel(quickRepliesRef);

  return (
    <aside
      aria-label="Room Chat"
      data-testid="room-chat-panel"
      data-dock-mode={dockMode}
      data-typing-mode={isTypingMode ? 'true' : 'false'}
      style={isRightDock ? { width: `${rightWidthPx}px` } : undefined}
      className={dockContainerClass}
    >
      {/* Docked Header (hidden while typing to maximize gameplay & timer visibility) */}
      {!isTypingMode && (
        <div
          data-testid="room-chat-header"
          className={`skeuo-topbar-active ${
            isCompactRightDock ? 'px-2 py-1' : compact || !isRightDock ? 'px-3 py-1.5' : 'px-3.5 py-2.5'
          } flex items-center justify-between gap-1.5 shrink-0 border-b border-[#D8CBB5] dark:border-[#2B374C]`}
        >
          <div className="flex items-center gap-1.5 min-w-0">
            <span
              className={`skeuo-topbar-accent-icon ${
                isCompactRightDock ? 'w-6 h-6' : 'w-7 h-7'
              } rounded-full inline-flex items-center justify-center shrink-0`}
            >
              <MessageSquare className={isCompactRightDock ? 'w-3 h-3' : 'w-3.5 h-3.5'} aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h2
                className={`skeuo-topbar-title font-display ${
                  isCompactRightDock ? 'text-[11px]' : 'text-xs sm:text-sm'
                } font-bold leading-tight truncate`}
              >
                Room Chat
              </h2>
              <p
                className={`skeuo-topbar-subtitle ${
                  isCompactRightDock ? 'text-[9px]' : 'text-[10px]'
                } font-semibold truncate`}
              >
                Room {roomCode} · Live table
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {hiddenSenderSummaries.length > 0 && (
              <button
                type="button"
                onClick={() => setShowHiddenManager((prev) => !prev)}
                className="min-h-[28px] px-2 rounded-full skeuo-btn-ivory text-[10px] font-bold text-[#5C4D3E] dark:text-[#CBD5E1] cursor-pointer"
                title="Manage muted and blocked players"
              >
                Hidden ({hiddenSenderSummaries.length})
              </button>
            )}
            <button
              type="button"
              data-testid="room-chat-close-btn"
              onClick={onClose}
              aria-label="Collapse room chat"
              title="Collapse chat"
              className={`skeuo-btn-silver ${
                isCompactRightDock ? 'w-6 h-6' : 'w-7 h-7'
              } rounded-full inline-flex items-center justify-center text-[#2B2118] dark:text-[#E6ECF7] cursor-pointer shrink-0`}
            >
              {isRightDock ? (
                <ChevronRight className="w-4 h-4" aria-hidden="true" />
              ) : (
                <ChevronDown className="w-4 h-4" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>
      )}

      {/* Muted / Blocked Players Manager (hidden while typing) */}
      {!isTypingMode && showHiddenManager && hiddenSenderSummaries.length > 0 && (
        <div className="px-3 py-2 bg-[#F6EFE2] dark:bg-[#141D2D] border-b border-[#DDD0BA] dark:border-[#2B374C] space-y-1 shrink-0">
          <div className="flex items-center justify-between text-[10px] font-bold text-[#5C4D3E] dark:text-[#94A3B8]">
            <span>Muted &amp; Blocked Players</span>
            <button
              type="button"
              onClick={() => setShowHiddenManager(false)}
              className="underline cursor-pointer"
            >
              Done
            </button>
          </div>
          <div className="space-y-1 max-h-20 overflow-y-auto">
            {hiddenSenderSummaries.map((entry) => (
              <div
                key={entry.id}
                className="flex items-center justify-between gap-2 text-xs bg-[#FFFDF8] dark:bg-[#1B2538] rounded-lg px-2 py-1 border border-[#E0D4BE] dark:border-[#303E56]"
              >
                <span className="font-semibold text-[#2B2118] dark:text-[#F4F7FC] truncate">
                  {entry.name}
                </span>
                <div className="flex items-center gap-1 shrink-0">
                  {entry.muted && (
                    <button
                      type="button"
                      onClick={() => onToggleMutePlayer(entry.id, entry.name)}
                      className="px-2 py-0.5 rounded bg-[#E8F4EC] dark:bg-[#163626] text-[#145A38] dark:text-[#86EFAC] text-[10px] font-bold cursor-pointer"
                    >
                      Unmute
                    </button>
                  )}
                  {entry.blocked && (
                    <button
                      type="button"
                      onClick={() => onToggleBlockPlayer(entry.id, entry.name)}
                      className="px-2 py-0.5 rounded bg-[#FFF0EC] dark:bg-[#3A1916] text-[#8E2014] dark:text-[#FCA5A5] text-[10px] font-bold cursor-pointer"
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

      {/* Live Cooldown Banner OR Inline Feedback (stays visible in typing mode so rate-limited draft stays clear) */}
      {(hasActiveCooldown || chatFeedback) && (
        <div
          role="status"
          data-testid={hasActiveCooldown ? 'room-chat-cooldown-banner' : 'room-chat-feedback-banner'}
          className={`pointer-events-auto px-2.5 py-1 text-[10.5px] font-semibold flex items-center justify-between gap-2 shrink-0 border-b ${
            isTypingMode && isRightDock ? 'rounded-tl-xl border-l border-t border-[#D8CBB5] dark:border-[#2B374C]' : ''
          } ${
            hasActiveCooldown || chatFeedback?.kind === 'error'
              ? 'bg-[#FFF0EC] dark:bg-[#3A1916] border-[#DC8F80] dark:border-[#993B32] text-[#8E2014] dark:text-[#FCA5A5]'
              : 'bg-[#ECF8F0] dark:bg-[#143323] border-[#8AC4A0] dark:border-[#2C8454] text-[#154A2C] dark:text-[#86EFAC]'
          }`}
        >
          <span className="tabular-nums truncate">
            {hasActiveCooldown
              ? `Rate limit: wait ${cooldownRemainingSeconds}s (draft kept).`
              : chatFeedback?.text}
          </span>
          {!hasActiveCooldown && onDismissFeedback && (
            <button
              type="button"
              onClick={onDismissFeedback}
              className="underline text-[10px] font-bold shrink-0 cursor-pointer"
            >
              Dismiss
            </button>
          )}
        </div>
      )}

      {/* Inline Report Message Strip (hidden while typing) */}
      {!isTypingMode && reportingMessage && (
        <div
          data-testid="room-chat-report-box"
          className="px-3 py-2 bg-[#FFF5F2] dark:bg-[#2B1718] border-b border-[#E1A094] dark:border-[#7F2D2B] space-y-1.5 shrink-0"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-1.5 text-[11px] font-bold text-[#8E2014] dark:text-[#FCA5A5]">
              <ShieldAlert className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>Report {reportingMessage.senderName}</span>
            </div>
            <button
              type="button"
              onClick={() => setReportingMessage(null)}
              className="text-[11px] font-bold text-[#6E6051] dark:text-[#94A3B8] cursor-pointer"
            >
              Cancel
            </button>
          </div>
          <p className="text-[11px] italic text-[#5C4D3E] dark:text-[#CBD5E1] line-clamp-1">
            &ldquo;{reportingMessage.text}&rdquo;
          </p>
          <div className="flex flex-wrap gap-1">
            {CHAT_REPORT_REASONS.map((reason) => {
              const active = selectedReason === reason;
              return (
                <button
                  key={reason}
                  type="button"
                  onClick={() => setSelectedReason(reason)}
                  className={`px-2 py-0.5 rounded-md text-[10px] font-bold cursor-pointer inline-flex items-center gap-1 ${
                    active
                      ? 'skeuo-option-selected'
                      : 'skeuo-btn-ivory text-[#3A3025] dark:text-[#CBD5E1]'
                  }`}
                >
                  {active && <Check className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />}
                  <span>{reason}</span>
                </button>
              );
            })}
          </div>
          <div className="flex items-center justify-end gap-1.5">
            <button
              type="button"
              onClick={() => setReportingMessage(null)}
              className="min-h-[28px] px-2.5 rounded-lg skeuo-btn-ivory text-[11px] font-semibold cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              data-testid="room-chat-confirm-report-btn"
              onClick={handleConfirmReport}
              className="min-h-[28px] px-3 rounded-lg bg-[#C84B31] text-white text-[11px] font-bold cursor-pointer hover:brightness-110"
            >
              Submit Report
            </button>
          </div>
        </div>
      )}

      {/* Messages Feed (temporarily hidden while typing) */}
      {!isTypingMode && (
        <div
          data-testid="room-chat-messages"
          className={`flex-1 min-h-0 overflow-y-auto overscroll-contain ${
            isCompactRightDock ? 'px-1.5 py-1.5 space-y-1.5' : 'px-2.5 py-2 space-y-2'
          } hand-scrollbar`}
        >
          {visibleMessages.length === 0 ? (
            <div className="h-full min-h-[60px] flex flex-col items-center justify-center text-center px-2 py-2 space-y-1">
              <p className="text-xs font-bold text-[#3C3126] dark:text-[#E2E8F0]">No messages yet</p>
              <p className="text-[11px] text-[#6E6051] dark:text-[#94A3B8] max-w-[220px]">
                Say hello or tap a quick message below while you play.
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
                  className={`flex items-start gap-1.5 ${isOwn ? 'flex-row-reverse' : ''}`}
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
                    className={`min-w-0 ${
                      isCompactRightDock ? 'max-w-[88%] rounded-lg px-2 py-1' : 'max-w-[84%] rounded-xl px-2.5 py-1.5'
                    } border ${
                      isOwn
                        ? 'bg-[#E6F5EC] border-[#9BD1B0] dark:bg-[#143726] dark:border-[#2B7A50] text-[#153E28] dark:text-[#ECFDF5]'
                        : 'skeuo-card-inset text-[#2B2118] dark:text-[#F4F7FC]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-[10px]">
                      <span className="font-bold truncate">{isOwn ? 'You' : msg.senderName}</span>
                      <span className="opacity-70 shrink-0 tabular-nums">
                        {formatMessageTime(msg.timestamp)}
                      </span>
                    </div>

                    <p className="mt-0.5 text-xs leading-snug break-words whitespace-pre-wrap">
                      {msg.text}
                    </p>

                    {!isOwn && (
                      <div className="mt-1 pt-1 border-t border-black/5 dark:border-white/10 flex items-center gap-2 text-[10px] font-semibold text-[#6E6051] dark:text-[#94A3B8]">
                        <button
                          type="button"
                          onClick={() => onToggleMutePlayer(msg.senderId, msg.senderName)}
                          className="inline-flex items-center gap-0.5 hover:text-[#2B2118] dark:hover:text-white cursor-pointer"
                          title={`Mute ${msg.senderName} in this room`}
                        >
                          <VolumeX className="w-2.5 h-2.5" aria-hidden="true" />
                          <span>Mute</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onToggleBlockPlayer(msg.senderId, msg.senderName)}
                          className="inline-flex items-center gap-0.5 hover:text-[#B4281B] dark:hover:text-[#FCA5A5] cursor-pointer"
                          title={`Block ${msg.senderName}`}
                        >
                          <Ban className="w-2.5 h-2.5" aria-hidden="true" />
                          <span>Block</span>
                        </button>
                        {isReported ? (
                          <span className="inline-flex items-center gap-0.5 text-[#145A38] dark:text-[#4ADE80] font-bold">
                            <Check className="w-2.5 h-2.5" aria-hidden="true" />
                            Reported
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setReportingMessage(msg)}
                            className="inline-flex items-center gap-0.5 hover:text-[#B4281B] dark:hover:text-[#FCA5A5] cursor-pointer"
                            title="Report this message"
                          >
                            <Flag className="w-2.5 h-2.5" aria-hidden="true" />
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
      )}

      {/* Quick Replies Row (independently scrollable horizontally; hidden while typing) */}
      {!isTypingMode && !keyboardOpen && (
        <div
          ref={quickRepliesRef}
          role="region"
          aria-label="Quick chat messages"
          data-testid="room-chat-quick-replies"
          onWheel={handleQuickRepliesWheel}
          className={`w-full min-w-0 max-w-full ${
            isCompactRightDock ? 'px-1.5 py-1' : 'px-2.5 py-1'
          } border-t border-[#E0D4BE] dark:border-[#263246] flex items-center gap-1 overflow-x-auto overflow-y-hidden touch-pan-x overscroll-x-contain chat-quick-scrollbar shrink-0`}
        >
          {CHAT_QUICK_MESSAGES.map((qm) => (
            <button
              key={qm}
              type="button"
              disabled={disabled || sendBlockedByCooldown}
              onClick={() => handleQuickSend(qm)}
              className="px-2 py-0.5 rounded-full skeuo-btn-ivory text-[10px] font-bold text-[#2B2118] dark:text-[#E6ECF7] whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
            >
              {qm}
            </button>
          ))}
        </div>
      )}

      {/* Lightweight Emoji Picker Tray (hidden while typing; tapping sends reaction cleanly with zero keyboard) */}
      {!isTypingMode && emojiOpen && (
        <div
          data-testid="room-chat-emoji-picker"
          className="px-2.5 py-1.5 border-t border-[#E0D4BE] dark:border-[#263246] bg-[#FAF4E8] dark:bg-[#131C2B] flex flex-wrap items-center gap-1 shrink-0"
        >
          {CHAT_EMOJI_CHOICES.map((emoji) => (
            <button
              key={emoji}
              type="button"
              onClick={() => handleInsertEmoji(emoji)}
              className="w-7 h-7 rounded-md hover:bg-black/5 dark:hover:bg-white/10 text-sm flex items-center justify-center cursor-pointer"
              aria-label={trimmed.length === 0 ? `Send ${emoji} reaction` : `Insert ${emoji}`}
            >
              {emoji}
            </button>
          ))}
        </div>
      )}

      {/* Composer (in typing mode: shows ONLY compact message input + Send button + keyboard dismiss control) */}
      <form
        onSubmit={handleSubmit}
        data-testid={isTypingMode ? 'room-chat-typing-bar' : 'room-chat-composer'}
        className={`pointer-events-auto ${
          isTypingMode
            ? isRightDock
              ? 'px-1.5 py-1.5 skeuo-panel rounded-tl-xl border-t border-l border-[#D8CBB5] dark:border-[#2B374C] pb-[calc(env(safe-area-inset-bottom,0px)+0.25rem)]'
              : 'px-2.5 py-1.5'
            : isCompactRightDock
              ? 'px-1.5 py-1 border-t border-[#D8CBB5] dark:border-[#2B374C] space-y-0.5'
              : 'px-2.5 py-1.5 border-t border-[#D8CBB5] dark:border-[#2B374C] space-y-0.5'
        } shrink-0`}
      >
        <div className={`flex items-center ${isCompactRightDock || isTypingMode ? 'gap-1' : 'gap-1.5'}`}>
          {isTypingMode ? (
            <button
              type="button"
              data-testid="room-chat-dismiss-keyboard-btn"
              onMouseDown={(e) => e.preventDefault()}
              onClick={handleDismissKeyboard}
              aria-label="Dismiss keyboard"
              title="Hide keyboard"
              className="w-8 h-8 rounded-lg skeuo-btn-silver inline-flex items-center justify-center shrink-0 text-[#2B2118] dark:text-[#E6ECF7] cursor-pointer"
            >
              <ChevronDown className="w-4 h-4" aria-hidden="true" />
            </button>
          ) : (
            <button
              type="button"
              data-testid="room-chat-emoji-toggle-btn"
              onClick={() => setEmojiOpen((prev) => !prev)}
              aria-label="Toggle emoji picker"
              aria-pressed={emojiOpen}
              className={`${isCompactRightDock ? 'w-7 h-7' : 'w-8 h-8'} rounded-lg inline-flex items-center justify-center shrink-0 cursor-pointer ${
                emojiOpen
                  ? 'skeuo-option-selected'
                  : 'skeuo-btn-ivory text-[#5C4D3E] dark:text-[#CBD5E1]'
              }`}
            >
              <Smile className={isCompactRightDock ? 'w-3.5 h-3.5' : 'w-4 h-4'} aria-hidden="true" />
            </button>
          )}
          <input
            ref={inputRef}
            type="text"
            name="room-chat-draft-input"
            data-testid="room-chat-input"
            maxLength={CHAT_MAX_LENGTH}
            value={draft}
            disabled={disabled}
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="sentences"
            spellCheck={false}
            aria-autocomplete="none"
            enterKeyHint="send"
            data-lpignore="true"
            data-1p-ignore="true"
            data-bwignore="true"
            data-form-type="other"
            onFocus={() => {
              setIsInputFocused(true);
              setEmojiOpen(false);
            }}
            onBlur={() => setIsInputFocused(false)}
            onKeyDown={(e) => {
              if (e.key === 'Escape' && isTypingMode) {
                e.preventDefault();
                handleDismissKeyboard();
              }
            }}
            onChange={(e) => onDraftChange(e.target.value)}
            placeholder={
              disabled
                ? 'Reconnecting...'
                : sendBlockedByCooldown
                  ? `Wait ${cooldownRemainingSeconds}s...`
                  : 'Message...'
            }
            className={`flex-1 min-w-0 ${
              isCompactRightDock || isTypingMode
                ? 'min-h-[32px] px-2.5 text-xs'
                : 'min-h-[34px] px-2.5 text-xs'
            } rounded-lg skeuo-input font-medium text-[#2B2118] dark:text-[#F4F7FC] placeholder:text-[#8E7F6F] dark:placeholder:text-[#7D8BA3] disabled:opacity-60`}
          />
          <button
            type="submit"
            data-testid="room-chat-send-btn"
            onMouseDown={(e) => e.preventDefault()}
            disabled={disabled || sendBlockedByCooldown || trimmed.length === 0}
            aria-label="Send chat message"
            className={`${
              isCompactRightDock ? 'w-8 h-8' : 'w-8 h-8'
            } rounded-lg skeuo-btn-emerald midnight-action-orange inline-flex items-center justify-center shrink-0 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed`}
          >
            <Send className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
        {!isTypingMode && !compact && !keyboardOpen && (
          <div className="flex items-center justify-between text-[10px] text-[#7A6B5B] dark:text-[#8A98B0] px-0.5">
            <span>
              {sendBlockedByCooldown ? `Cooldown: ${cooldownRemainingSeconds}s` : 'Be respectful'}
            </span>
            <span className="tabular-nums">
              {remainingChars}/{CHAT_MAX_LENGTH}
            </span>
          </div>
        )}
      </form>
    </aside>
  );
};
