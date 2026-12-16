import React, { useEffect, useRef, useState } from 'react';
import {
  Bot,
  Check,
  Clock,
  Copy,
  Crown,
  Globe,
  Link2,
  Lock,
  MessageCircle,
  MessageSquare,
  Play,
  Plus,
  RefreshCw,
  ShieldCheck,
  ShieldOff,
  Trophy,
  User,
  Users,
  X,
} from 'lucide-react';
import { DIFFICULTY_META, getDealingCounts, type PlayerConfig } from '../engine';
import { AvatarPicker } from '../components/AvatarPicker';
import { PlayerAvatar } from '../components/BotAvatar';
import { ConnectionBanner } from '../components/ConnectionBanner';
import { DifficultySelector } from '../components/DifficultySelector';
import { MakeHostConfirmModal } from '../components/MakeHostConfirmModal';
import {
  RoomChatPanel,
  RoomChatToggleButton,
  type RoomChatStateProps,
} from '../components/RoomChatPanel';
import { SkeuoPanel, SkeuoTopBar } from '../components/SkeuoUI';
import { getBotAvatarById } from '../lib/botAvatars';
import type { ConnectionStatusInfo } from '../lib/multiplayerClient';
import { useViewportOrientation } from '../lib/useViewportOrientation';
import {
  buildInviteMessage,
  buildSmsShareUrl,
  buildWhatsAppShareUrl,
  copyTextWithFallback,
  isMobileUserAgent,
} from '../lib/roomInvite';
import {
  addLocalLobbySeat,
  AVATAR_COLORS,
  removeLocalLobbySeat,
  updateLocalLobbyPlayer,
  validateLocalLobbyConfig,
  type LocalLobbyConfig,
  type TurnTimerSeconds,
} from '../lib/settings';
import type { ClientRoomState } from '../server/roomTypes';

const ONLINE_TIMER_OPTIONS: readonly TurnTimerSeconds[] = [0, 10, 15, 20, 30];

interface GameLobbyScreenProps {
  /** Present when in a live online multiplayer room */
  onlineRoom: ClientRoomState | null;
  /** Present when in offline Practice / Pass-and-Play lobby */
  localConfig: LocalLobbyConfig | null;
  onUpdateLocalConfig?: (next: LocalLobbyConfig) => void;
  onStartLocalGame?: (config: LocalLobbyConfig) => void;
  onLeave: () => void;
  // Online multiplayer actions
  onOnlineAddBot?: () => void;
  onOnlineRemoveSeat?: (targetPlayerId: string) => void;
  onOnlineUpdateAvatar?: (avatarId: string) => void;
  onOnlineUpdateBotCharacter?: (targetPlayerId: string, avatarId: string) => void;
  onOnlineStartGame?: () => void;
  onOnlineCancelRoom?: () => void;
  onOnlineRevokeInvite?: () => void;
  onOnlineRegenerateCode?: () => void;
  onOnlineUpdateTurnTimer?: (turnTimerSeconds: TurnTimerSeconds) => void;
  onOnlineTransferHost?: (targetPlayerId: string) => void;
  onOnlineRequestHostTransfer?: (targetPlayerId: string) => void;
  onOnlineRespondHostTransfer?: (accept: boolean) => void;
  connectionInfo?: ConnectionStatusInfo;
  onRetryReconnect?: () => void;
  onReturnHome?: () => void;
  roomChat?: RoomChatStateProps;
}

export const GameLobbyScreen: React.FC<GameLobbyScreenProps> = ({
  onlineRoom,
  localConfig,
  onUpdateLocalConfig,
  onStartLocalGame,
  onLeave,
  onOnlineAddBot,
  onOnlineRemoveSeat,
  onOnlineUpdateAvatar,
  onOnlineUpdateBotCharacter,
  onOnlineStartGame,
  onOnlineCancelRoom,
  onOnlineRevokeInvite,
  onOnlineRegenerateCode,
  onOnlineUpdateTurnTimer,
  onOnlineTransferHost,
  onOnlineRequestHostTransfer,
  onOnlineRespondHostTransfer,
  connectionInfo,
  onRetryReconnect,
  onReturnHome,
  roomChat,
}) => {
  const [copiedType, setCopiedType] = useState<'code' | 'link' | 'sms' | null>(null);
  const [editingAvatarSeatKey, setEditingAvatarSeatKey] = useState<string | null>(null);
  const [confirmHostTargetId, setConfirmHostTargetId] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const avatarPickerSectionRef = useRef<HTMLElement | null>(null);
  const viewport = useViewportOrientation();

  useEffect(() => {
    if (!editingAvatarSeatKey) return;
    avatarPickerSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [editingAvatarSeatKey]);

  // Automatically close the online character picker if the game starts, target seat disappears,
  // or host permissions change while editing a bot seat.
  useEffect(() => {
    if (!onlineRoom || !editingAvatarSeatKey || editingAvatarSeatKey.startsWith('local:')) return;
    if (onlineRoom.status !== 'waiting') {
      setEditingAvatarSeatKey(null);
      return;
    }
    const targetSeat = onlineRoom.seats.find((s) => s.playerId === editingAvatarSeatKey);
    const isHostNow =
      !onlineRoom.aiHostActive && onlineRoom.hostPlayerId === onlineRoom.yourPlayerId;
    const stillEditable =
      Boolean(targetSeat) &&
      (targetSeat!.playerId === onlineRoom.yourPlayerId ||
        (targetSeat!.type === 'bot' && isHostNow));
    if (!stillEditable) {
      setEditingAvatarSeatKey(null);
    }
  }, [onlineRoom, editingAvatarSeatKey]);

  useEffect(() => {
    if (!onlineRoom?.vacancyExpiresAt) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [onlineRoom?.vacancyExpiresAt]);

  const isOnline = Boolean(onlineRoom);
  const capacity = onlineRoom ? onlineRoom.capacity : localConfig?.capacity ?? 4;
  const roomCode = onlineRoom ? onlineRoom.roomCode : localConfig?.roomCode ?? 'LOCAL1';
  const tableName = onlineRoom ? onlineRoom.tableName : localConfig?.tableName ?? 'Practice Lobby';
  const seatsCount = onlineRoom ? onlineRoom.seats.length : localConfig?.players.length ?? 0;
  const dealingCounts = getDealingCounts(Math.max(2, Math.min(6, seatsCount)));

  const isHumanHost = onlineRoom
    ? !onlineRoom.aiHostActive && onlineRoom.hostPlayerId === onlineRoom.yourPlayerId
    : true;

  const sharePayload = onlineRoom
    ? buildInviteMessage({
        origin: window.location.origin,
        roomCode: onlineRoom.roomCode,
        inviteToken: onlineRoom.inviteToken,
        tableName: onlineRoom.tableName,
        visibility: onlineRoom.visibility,
      })
    : null;
  const inviteUrl = sharePayload?.inviteUrl ?? '';
  const inviteMessage = sharePayload?.message ?? '';
  const userAgent = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  const whatsAppUrl = inviteMessage ? buildWhatsAppShareUrl(inviteMessage) : '';
  const smsUrl = inviteMessage ? buildSmsShareUrl(inviteMessage, userAgent) : '';
  const isMobileDevice = isMobileUserAgent(userAgent);

  const handleCopy = (text: string, kind: 'code' | 'link' | 'sms') => {
    void copyTextWithFallback(text);
    setCopiedType(kind);
    window.setTimeout(() => setCopiedType(null), 2000);
  };

  const updateLocalPlayer = (index: number, patch: Partial<PlayerConfig>) => {
    if (!localConfig || !onUpdateLocalConfig) return;
    onUpdateLocalConfig(updateLocalLobbyPlayer(localConfig, index, patch));
  };

  const addLocalSeat = () => {
    if (!localConfig || !onUpdateLocalConfig || localConfig.players.length >= 6) return;
    onUpdateLocalConfig(addLocalLobbySeat(localConfig));
  };

  const removeLocalSeat = (index: number) => {
    if (!localConfig || !onUpdateLocalConfig) return;
    onUpdateLocalConfig(removeLocalLobbySeat(localConfig, index));
  };

  const localValidation = !isOnline ? validateLocalLobbyConfig(localConfig) : null;

  const vacancyRemainingSec = onlineRoom?.vacancyExpiresAt
    ? Math.max(0, Math.ceil((onlineRoom.vacancyExpiresAt - nowMs) / 1000))
    : null;

  const formatMmSs = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}:${String(s).padStart(2, '0')}`;
  };

  const isOnlineDisconnected =
    Boolean(onlineRoom) && Boolean(connectionInfo) && connectionInfo!.status !== 'connected';

  const confirmHostTargetSeat =
    onlineRoom && isHumanHost && !isOnlineDisconnected && confirmHostTargetId
      ? onlineRoom.seats.find(
          (s) =>
            s.playerId === confirmHostTargetId &&
            s.playerId !== onlineRoom.yourPlayerId &&
            s.type === 'human' &&
            s.connected
        ) ?? null
      : null;

  useEffect(() => {
    if (confirmHostTargetId && !confirmHostTargetSeat) {
      setConfirmHostTargetId(null);
    }
  }, [confirmHostTargetId, confirmHostTargetSeat]);

  const canStartOnline =
    Boolean(onlineRoom) &&
    !isOnlineDisconnected &&
    isHumanHost &&
    onlineRoom!.seats.length === onlineRoom!.capacity;

  const emptySlotsCount = isOnline
    ? Math.max(0, capacity - seatsCount)
    : Math.max(0, 6 - seatsCount);

  const lobbyHeading = isOnline
    ? onlineRoom?.visibility === 'public'
      ? 'Public Room Lobby'
      : 'Private Room Lobby'
    : localConfig?.mode === 'pass-and-play'
      ? 'Pass & Play Lobby'
      : 'Practice vs Bots Lobby';

  const lobbySubtitle = isOnline
    ? `${tableName} · Room ${roomCode}`
    : (() => {
        const modeLabel =
          localConfig?.mode === 'pass-and-play' ? 'Pass & Play' : 'Practice vs Bots';
        return tableName.trim().toLowerCase() === modeLabel.toLowerCase()
          ? `${seatsCount} players · Local table`
          : `${tableName} · ${seatsCount} players`;
      })();

  const lobbyTitleIcon = isOnline ? (
    onlineRoom?.visibility === 'public' ? (
      <Globe className="w-4 h-4" />
    ) : (
      <Lock className="w-4 h-4" />
    )
  ) : localConfig?.mode === 'pass-and-play' ? (
    <Users className="w-4 h-4" />
  ) : (
    <Bot className="w-4 h-4" />
  );

  const hasOnlineChat = Boolean(isOnline && onlineRoom && roomChat);
  const isChatRightDocked = hasOnlineChat && viewport.chatDockMode === 'right';
  const isChatBottomDocked = hasOnlineChat && viewport.chatDockMode === 'bottom';

  return (
    <div
      data-testid="game-lobby-screen"
      className="h-dvh skeuo-canvas overflow-hidden flex flex-col safe-px-screen"
    >
      <SkeuoTopBar
        title={lobbyHeading}
        subtitle={lobbySubtitle}
        titleIcon={lobbyTitleIcon}
        onBack={onLeave}
        backLabel="Back"
        rightSlot={
          <div className="flex items-center gap-1.5 shrink-0">
            {isChatRightDocked && onlineRoom && roomChat && (
              <RoomChatToggleButton
                unreadCount={roomChat.unreadCount}
                isOpen={roomChat.isOpen}
                onToggle={roomChat.onToggleOpen}
              />
            )}
            <button
              type="button"
              onClick={() => handleCopy(roomCode, 'code')}
              className="skeuo-btn-silver min-h-[40px] px-3.5 py-1.5 rounded-full text-xs font-mono font-bold tracking-wider text-[#1B4930] dark:text-[#E6EEF9] inline-flex items-center gap-1.5 cursor-pointer shrink-0"
              title="Copy room code"
            >
              {copiedType === 'code' ? (
                <Check className="w-3.5 h-3.5 text-[#1E6B42] dark:text-[#4ADE80]" />
              ) : (
                <Copy className="w-3.5 h-3.5 text-[#8E6520] dark:text-[#F59E0B]" />
              )}
              {roomCode}
            </button>
          </div>
        }
      />

      <div className="flex-1 min-h-0 flex overflow-hidden">
        <div className="flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden">
          <main className="flex-1 min-h-0 overflow-y-auto overscroll-contain">
            <div className="w-full max-w-3xl mx-auto px-3 sm:px-6 pb-6 pt-2 space-y-5">
        {isOnline && connectionInfo && connectionInfo.status !== 'connected' && (
          <ConnectionBanner
            connectionInfo={connectionInfo}
            variant="lobby"
            onRetryNow={onRetryReconnect}
            onReturnHome={onReturnHome ?? onLeave}
          />
        )}

        {/* Pending Host Transfer Request Banner */}
        {onlineRoom?.pendingHostTransfer &&
          onlineRoom.pendingHostTransfer.toPlayerId === onlineRoom.yourPlayerId && (
            <SkeuoPanel className="p-4 border-[#D6B159] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="text-sm text-[#3A2B09] dark:text-[#FDE68A]">
                <strong>{onlineRoom.pendingHostTransfer.fromPlayerName}</strong> wants to transfer
                Host ownership to you.
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => onOnlineRespondHostTransfer?.(true)}
                  className="min-h-[38px] px-4 py-1.5 rounded-xl skeuo-btn-emerald text-xs font-bold cursor-pointer"
                >
                  Accept Host
                </button>
                <button
                  type="button"
                  onClick={() => onOnlineRespondHostTransfer?.(false)}
                  className="min-h-[38px] px-3.5 py-1.5 rounded-xl skeuo-btn-ivory text-[#2D251C] dark:text-[#E6EEF9] text-xs font-semibold cursor-pointer"
                >
                  Decline
                </button>
              </div>
            </SkeuoPanel>
          )}

        {/* Online Room Share / Visibility / AI Host Info Bar */}
        {onlineRoom && (
          <SkeuoPanel screws className="p-4 sm:p-5 space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-bold text-[#4A3E32] dark:text-[#DCE6F5]">
              <span className="inline-flex items-center gap-1.5">
                {onlineRoom.visibility === 'private' ? (
                  <Lock className="w-3.5 h-3.5 text-[#A47A2A] dark:text-[#FBBF24]" />
                ) : (
                  <Globe className="w-3.5 h-3.5 text-[#1E6B42] dark:text-[#4ADE80]" />
                )}
                {onlineRoom.visibility === 'private' ? 'Private Room' : 'Public Room'} · Fixed{' '}
                {onlineRoom.capacity} Players ·{' '}
                {DIFFICULTY_META[onlineRoom.difficulty ?? 'easy'].shortTag}
              </span>

              {onlineRoom.aiHostActive && (
                <span className="inline-flex items-center gap-1.5 text-[#1E6B42] dark:text-[#4ADE80]">
                  <Bot className="w-3.5 h-3.5" />
                  AI Room Host Active
                </span>
              )}
            </div>

            {/* Ranked vs Unranked Match Indicator */}
            <div
              data-testid="lobby-ranked-status"
              data-ranked={onlineRoom.isRankedEligible ? 'true' : 'false'}
              className={`rounded-xl px-3.5 py-2 text-xs flex items-start gap-2 border ${
                onlineRoom.isRankedEligible
                  ? 'bg-[#FFF6DA] dark:bg-[#2C210C] border-[#DFB958] dark:border-[#9B701C] text-[#5F3F06] dark:text-[#FDE68A]'
                  : 'bg-[#F3ECE0] dark:bg-[#181F2C] border-[#D8CCB8] dark:border-[#2E394E] text-[#5C4E40] dark:text-[#A4B2C7]'
              }`}
            >
              <Trophy
                className={`w-4 h-4 shrink-0 mt-0.5 ${
                  onlineRoom.isRankedEligible
                    ? 'text-[#B48118] dark:text-[#FBBF24]'
                    : 'text-[#8C7D6B] dark:text-[#7E8CA4]'
                }`}
                aria-hidden="true"
              />
              <div className="min-w-0 leading-snug">
                <span className="font-bold">
                  {onlineRoom.isRankedEligible
                    ? `Ranked ${onlineRoom.capacity}P Match`
                    : 'Unranked Match'}
                </span>
                {onlineRoom.rankedStatusReason && (
                  <span className="opacity-90"> · {onlineRoom.rankedStatusReason}</span>
                )}
              </div>
            </div>

            {onlineRoom.aiHostActive && (
              <div
                role="status"
                aria-live="polite"
                className="rounded-xl bg-[#ECF8F0] dark:bg-[#132C21] border border-[#96CCA9] dark:border-[#267A50] px-3.5 py-2 text-xs text-[#154A2C] dark:text-[#6EE7B7] flex items-center gap-2"
              >
                <Bot className="w-4 h-4 shrink-0 text-[#1E6B42] dark:text-[#4ADE80]" aria-hidden="true" />
                <span>
                  {onlineRoom.seats.length < onlineRoom.capacity
                    ? 'AI Room Host is managing this lobby and will automatically start once all seats are filled.'
                    : 'Room is full — AI Room Host is starting the game.'}
                </span>
              </div>
            )}

            {vacancyRemainingSec !== null && (
              <div
                role="status"
                aria-live="polite"
                className="rounded-xl bg-[#FFF6DF] dark:bg-[#2A2013] border border-[#DDB862] dark:border-[#926B22] px-3.5 py-2 text-xs text-[#593B07] dark:text-[#FDE68A] flex items-center gap-2 tabular-nums"
              >
                <Clock className="w-4 h-4 shrink-0 text-[#B48632] dark:text-[#FBBF24]" aria-hidden="true" />
                <span>
                  Public vacancy timer: room will close in{' '}
                  <strong>{formatMmSs(vacancyRemainingSec)}</strong> if no replacement joins.
                </span>
              </div>
            )}

            {/* Turn Timer Configuration */}
            <div className="pt-2.5 border-t border-[#E0D5C2] dark:border-[#2C3548] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-xs font-bold text-[#2D251C] dark:text-[#E6EEF9]">
                  <Clock className="w-3.5 h-3.5 text-[#1E6B42] dark:text-[#4ADE80] shrink-0" />
                  <span>Turn Timer</span>
                  {!isHumanHost && (
                    <span className="text-[11px] font-medium text-[#6E6051] dark:text-[#9AA8BE]">· Host setting</span>
                  )}
                </div>
                <p className="mt-0.5 text-[11px] text-[#6E6051] dark:text-[#9AA8BE]">
                  {onlineRoom.turnTimerSeconds === 0
                    ? 'No turn countdown while connected (15s fallback if disconnected).'
                    : `Auto-plays a random legal card after ${onlineRoom.turnTimerSeconds}s.`}
                </p>
              </div>

              {isHumanHost && onlineRoom.status === 'waiting' ? (
                <div
                  role="group"
                  aria-label="Turn timer setting"
                  className="inline-flex flex-wrap gap-1 p-1 rounded-xl skeuo-segment-track shrink-0"
                >
                  {ONLINE_TIMER_OPTIONS.map((sec) => {
                    const active = onlineRoom.turnTimerSeconds === sec;
                    return (
                      <button
                        key={sec}
                        type="button"
                        disabled={isOnlineDisconnected}
                        aria-pressed={active}
                        onClick={() => onOnlineUpdateTurnTimer?.(sec)}
                        className={`min-h-[38px] px-2.5 py-1 rounded-lg text-xs font-bold font-mono tabular-nums cursor-pointer transition-all inline-flex items-center justify-center gap-1 disabled:opacity-55 disabled:cursor-not-allowed ${
                          active
                            ? 'skeuo-option-selected'
                            : 'text-[#5A4D3F] dark:text-[#A4B2C7] hover:text-[#231D17] dark:hover:text-[#F4F7FC]'
                        }`}
                      >
                        {active && <Check className="w-3.5 h-3.5 stroke-[3] shrink-0" aria-hidden="true" />}
                        <span>{sec === 0 ? 'Off' : `${sec}s`}</span>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <span className="inline-flex items-center self-start sm:self-center px-3 py-1.5 rounded-xl skeuo-recessed text-xs font-mono font-bold text-[#231D17] dark:text-[#F4F7FC] tabular-nums shrink-0">
                  {onlineRoom.turnTimerSeconds === 0 ? 'Off' : `${onlineRoom.turnTimerSeconds}s`}
                </span>
              )}
            </div>

            {/* Invitation Sharing & Host Controls */}
            <div className="pt-2.5 border-t border-[#E0D5C2] dark:border-[#2C3548] space-y-2.5">
              <div className="text-[11px] font-bold uppercase tracking-wider text-[#6E6051] dark:text-[#9AA8BE]">
                Invite Friends
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {whatsAppUrl && (
                  <a
                    href={whatsAppUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    data-testid="invite-whatsapp"
                    className="min-h-[38px] px-3.5 py-1.5 rounded-xl skeuo-btn-emerald text-xs font-bold inline-flex items-center gap-1.5"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    WhatsApp
                  </a>
                )}

                {smsUrl &&
                  (isMobileDevice ? (
                    <a
                      href={smsUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      data-testid="invite-sms"
                      className="min-h-[38px] px-3.5 py-1.5 rounded-xl skeuo-btn-ivory text-xs font-bold text-[#231D17] dark:text-[#F2F5FA] inline-flex items-center gap-1.5"
                    >
                      <MessageSquare className="w-3.5 h-3.5 text-[#1E6B42] dark:text-[#4ADE80]" />
                      SMS / Messages
                    </a>
                  ) : (
                    <button
                      type="button"
                      data-testid="invite-sms"
                      onClick={() => handleCopy(inviteMessage, 'sms')}
                      title="Copy invite text to paste into Messages or SMS"
                      className="min-h-[38px] px-3.5 py-1.5 rounded-xl skeuo-btn-ivory text-xs font-bold text-[#231D17] dark:text-[#F2F5FA] inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      {copiedType === 'sms' ? (
                        <Check className="w-3.5 h-3.5 text-[#1E6B42] dark:text-[#4ADE80]" />
                      ) : (
                        <MessageSquare className="w-3.5 h-3.5 text-[#1E6B42] dark:text-[#4ADE80]" />
                      )}
                      {copiedType === 'sms' ? 'Message Copied for SMS' : 'SMS / Messages'}
                    </button>
                  ))}

                <button
                  type="button"
                  data-testid="invite-copy-link"
                  onClick={() => handleCopy(inviteUrl, 'link')}
                  className="min-h-[38px] px-3.5 py-1.5 rounded-xl skeuo-btn-ivory text-xs font-bold text-[#231D17] dark:text-[#F2F5FA] inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {copiedType === 'link' ? (
                    <Check className="w-3.5 h-3.5 text-[#1E6B42] dark:text-[#4ADE80]" />
                  ) : (
                    <Link2 className="w-3.5 h-3.5 text-[#8E6520] dark:text-[#F59E0B]" />
                  )}
                  {copiedType === 'link' ? 'Invite Link Copied' : 'Copy Link'}
                </button>

                <button
                  type="button"
                  data-testid="invite-copy-code"
                  onClick={() => handleCopy(roomCode, 'code')}
                  className="min-h-[38px] px-3.5 py-1.5 rounded-xl skeuo-btn-ivory text-xs font-bold text-[#231D17] dark:text-[#F2F5FA] inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {copiedType === 'code' ? (
                    <Check className="w-3.5 h-3.5 text-[#1E6B42] dark:text-[#4ADE80]" />
                  ) : (
                    <Copy className="w-3.5 h-3.5 text-[#8E6520] dark:text-[#F59E0B]" />
                  )}
                  {copiedType === 'code' ? 'Code Copied' : `Copy Code (${roomCode})`}
                </button>
              </div>

              {isHumanHost && (
                <div className="flex flex-wrap items-center gap-2 pt-0.5">
                  <button
                    type="button"
                    onClick={onOnlineRevokeInvite}
                    className="min-h-[36px] px-3 py-1 rounded-xl skeuo-btn-silver text-xs font-bold text-[#4A3E32] dark:text-[#E6ECF7] inline-flex items-center gap-1.5 cursor-pointer"
                    title="Revoke old invite link and create a new one"
                  >
                    <ShieldOff className="w-3.5 h-3.5" />
                    Revoke Link
                  </button>

                  <button
                    type="button"
                    onClick={onOnlineRegenerateCode}
                    className="min-h-[36px] px-3 py-1 rounded-xl skeuo-btn-silver text-xs font-bold text-[#4A3E32] dark:text-[#E6ECF7] inline-flex items-center gap-1.5 cursor-pointer"
                    title="Generate a fresh 6-character room code"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    New Code
                  </button>
                </div>
              )}
            </div>
          </SkeuoPanel>
        )}

        {/* Local Practice vs Bots / Pass-and-Play Difficulty Selector */}
        {!onlineRoom && localConfig && onUpdateLocalConfig && (
          <SkeuoPanel screws className="p-4 sm:p-5">
            <DifficultySelector
              compact
              value={localConfig.difficulty}
              onChange={(difficulty) =>
                onUpdateLocalConfig({
                  ...localConfig,
                  difficulty,
                })
              }
            />
          </SkeuoPanel>
        )}

        {/* Section Heading: Players · X/Y */}
        <div className="flex items-baseline justify-between gap-2 px-1">
          <h2 className="font-display text-xl font-bold text-[#1B4930] dark:text-[#F4F7FC] tabular-nums">
            Players · {seatsCount}/{isOnline ? capacity : 6}
          </h2>
          {seatsCount >= 2 && (
            <span className="text-xs font-mono font-semibold text-[#645748] dark:text-[#9AA8BE] tabular-nums">
              Deal: {dealingCounts.join(', ')}
            </span>
          )}
        </div>

        {/* Inline Waiting-Lobby Avatar Picker Panel */}
        {editingAvatarSeatKey &&
          (() => {
            if (onlineRoom && onlineRoom.status === 'waiting') {
              const targetSeat = onlineRoom.seats.find((s) => s.playerId === editingAvatarSeatKey);
              if (!targetSeat) return null;

              const isSelfHuman =
                targetSeat.playerId === onlineRoom.yourPlayerId && Boolean(onOnlineUpdateAvatar);
              const isEditableBot =
                isHumanHost &&
                targetSeat.type === 'bot' &&
                Boolean(onOnlineUpdateBotCharacter);

              if (!isSelfHuman && !isEditableBot) return null;

              const takenIds = new Set(
                onlineRoom.seats
                  .filter((s) => s.playerId !== targetSeat.playerId)
                  .map((s) => s.avatarId ?? s.botAvatarId)
                  .filter((id): id is string => Boolean(id))
              );
              return (
                <section
                  ref={avatarPickerSectionRef}
                  data-testid="lobby-avatar-picker-panel"
                  data-editing-seat-id={targetSeat.playerId}
                  data-editing-seat-type={targetSeat.type}
                  className="rounded-[24px] skeuo-panel p-4 sm:p-5 space-y-2.5 scroll-mt-4"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="font-display text-base font-bold text-[#1B4930] dark:text-[#F4F7FC] truncate">
                        {isEditableBot
                          ? `Select Bot Character · ${targetSeat.name}`
                          : `Choose Avatar for ${targetSeat.name}`}
                      </h3>
                      {isEditableBot && (
                        <p className="text-xs text-[#645748] dark:text-[#9AA8BE]">
                          Pick any available character to replace {targetSeat.name}. Characters already used by players or other bots cannot be duplicated.
                        </p>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => setEditingAvatarSeatKey(null)}
                      className="min-h-[34px] px-3 py-1 rounded-xl skeuo-btn-silver text-xs font-bold text-[#231D17] dark:text-[#E6ECF7] cursor-pointer shrink-0"
                    >
                      Done
                    </button>
                  </div>
                  <AvatarPicker
                    selectedAvatarId={targetSeat.avatarId ?? targetSeat.botAvatarId ?? ''}
                    takenAvatarIds={takenIds}
                    ariaLabel={
                      isEditableBot
                        ? `Choose bot character for ${targetSeat.name}`
                        : `Choose avatar for ${targetSeat.name}`
                    }
                    onSelect={(avatarId) => {
                      if (!avatarId || takenIds.has(avatarId) || isOnlineDisconnected) return;
                      if (isEditableBot) {
                        onOnlineUpdateBotCharacter?.(targetSeat.playerId, avatarId);
                      } else {
                        onOnlineUpdateAvatar?.(avatarId);
                      }
                      setEditingAvatarSeatKey(null);
                    }}
                  />
                </section>
              );
            }

            if (localConfig && editingAvatarSeatKey.startsWith('local:')) {
              const idx = Number(editingAvatarSeatKey.slice('local:'.length));
              const target = localConfig.players[idx];
              if (!target) return null;
              const isBotSeat = target.type === 'bot';
              const takenIds = new Set<string>(
                localConfig.players
                  .filter((_, i) => i !== idx)
                  .map((p) => p.avatarId ?? p.botAvatarId)
                  .filter((id): id is string => Boolean(id))
              );
              return (
                <section
                  ref={avatarPickerSectionRef}
                  data-testid="lobby-avatar-picker-panel"
                  data-editing-seat-index={idx}
                  data-editing-seat-type={target.type}
                  className="rounded-[24px] skeuo-panel p-4 sm:p-5 space-y-2.5 scroll-mt-4"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="font-display text-base font-bold text-[#1B4930] dark:text-[#F4F7FC] truncate">
                        {isBotSeat
                          ? `Select Bot Character · Seat ${idx + 1}`
                          : `Choose Avatar for ${target.name}`}
                      </h3>
                      {isBotSeat && (
                        <p className="text-xs text-[#645748] dark:text-[#9AA8BE]">
                          Pick any available character to replace {target.name}. Already-selected characters cannot be duplicated.
                        </p>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => setEditingAvatarSeatKey(null)}
                      className="min-h-[34px] px-3 py-1 rounded-xl skeuo-btn-silver text-xs font-bold text-[#231D17] dark:text-[#E6ECF7] cursor-pointer shrink-0"
                    >
                      Done
                    </button>
                  </div>
                  <AvatarPicker
                    selectedAvatarId={target.avatarId ?? target.botAvatarId ?? ''}
                    takenAvatarIds={takenIds}
                    ariaLabel={
                      isBotSeat
                        ? `Choose bot character for seat ${idx + 1}`
                        : `Choose avatar for ${target.name}`
                    }
                    onSelect={(avatarId) => {
                      if (!avatarId || takenIds.has(avatarId)) return;
                      const profile = getBotAvatarById(avatarId);
                      if (isBotSeat && profile) {
                        updateLocalPlayer(idx, {
                          avatarId: profile.id,
                          botAvatarId: profile.id,
                          name: profile.name,
                          avatarColor: profile.accentColor,
                        });
                      } else {
                        updateLocalPlayer(idx, { avatarId, botAvatarId: avatarId });
                      }
                      setEditingAvatarSeatKey(null);
                    }}
                  />
                </section>
              );
            }
            return null;
          })()}

        {/* Tactile Seat Cards Grid */}
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3.5">
          {onlineRoom
            ? onlineRoom.seats.map((seat) => {
                const isYou = seat.playerId === onlineRoom.yourPlayerId;
                const isHost = seat.playerId === onlineRoom.hostPlayerId;
                const canTransfer =
                  isHumanHost && !isYou && seat.type === 'human' && seat.connected;
                const canRemove = isHumanHost && !isYou;
                const canEditSelfAvatar =
                  isYou && onlineRoom.status === 'waiting' && Boolean(onOnlineUpdateAvatar);
                const canEditBotCharacter =
                  isHumanHost &&
                  onlineRoom.status === 'waiting' &&
                  seat.type === 'bot' &&
                  Boolean(onOnlineUpdateBotCharacter);
                const canEditSeatCharacter = canEditSelfAvatar || canEditBotCharacter;
                const isEditingThisSeat = editingAvatarSeatKey === seat.playerId;
                const toggleOnlineSeatPicker = () =>
                  setEditingAvatarSeatKey((prev) =>
                    prev === seat.playerId ? null : seat.playerId
                  );

                return (
                  <SkeuoPanel
                    key={seat.playerId}
                    className={`min-w-0 px-3.5 sm:px-4 py-5 flex flex-col items-center text-center transition-shadow ${
                      isEditingThisSeat
                        ? 'ring-2 ring-[#F97316] dark:ring-[#FB923C]'
                        : isYou
                          ? 'ring-2 ring-[#1E6B42]/40 dark:ring-[#34D399]/55'
                          : ''
                    }`}
                  >
                    {canRemove && (
                      <button
                        type="button"
                        disabled={isOnlineDisconnected}
                        onClick={() => {
                          if (isEditingThisSeat) setEditingAvatarSeatKey(null);
                          onOnlineRemoveSeat?.(seat.playerId);
                        }}
                        aria-label={`Remove ${seat.name}`}
                        className="absolute top-2.5 right-2.5 w-8 h-8 rounded-full skeuo-btn-silver flex items-center justify-center text-[#3A3025] dark:text-[#E6ECF7] cursor-pointer disabled:opacity-50"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    )}

                    {canEditSeatCharacter ? (
                      <button
                        type="button"
                        disabled={isOnlineDisconnected}
                        data-testid={`online-seat-avatar-${seat.playerId}`}
                        onClick={toggleOnlineSeatPicker}
                        aria-label={
                          canEditBotCharacter
                            ? `Select bot character for ${seat.name}`
                            : `Change avatar for ${seat.name}`
                        }
                        aria-expanded={isEditingThisSeat}
                        title={
                          canEditBotCharacter
                            ? `Click to replace bot character (${seat.name})`
                            : `Click to change avatar (${seat.name})`
                        }
                        className="group relative rounded-full cursor-pointer transition-transform hover:scale-105 active:scale-95 disabled:opacity-60 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1E6B42] dark:focus-visible:ring-[#4ADE80]"
                      >
                        <PlayerAvatar
                          name={seat.name}
                          type={seat.type}
                          avatarColor={seat.avatarColor}
                          avatarId={seat.avatarId ?? seat.botAvatarId}
                          botAvatarId={seat.botAvatarId}
                          playerId={seat.playerId}
                          size="lg"
                          disconnected={!seat.connected && seat.type === 'human'}
                        />
                      </button>
                    ) : (
                      <PlayerAvatar
                        name={seat.name}
                        type={seat.type}
                        avatarColor={seat.avatarColor}
                        avatarId={seat.avatarId ?? seat.botAvatarId}
                        botAvatarId={seat.botAvatarId}
                        playerId={seat.playerId}
                        size="lg"
                        disconnected={!seat.connected && seat.type === 'human'}
                      />
                    )}

                    <div className="mt-3 font-display font-bold text-sm sm:text-base text-[#231D17] dark:text-[#F4F7FC] truncate w-full">
                      {seat.name}
                    </div>

                    <div className="mt-0.5 text-xs font-medium text-[#645748] dark:text-[#9AA8BE] flex items-center justify-center gap-1 flex-wrap">
                      <span>
                        {isYou && isHost
                          ? 'You · Host'
                          : isYou
                            ? 'You'
                            : isHost
                              ? seat.connected
                                ? 'Host'
                                : 'Host (Reconnecting...)'
                              : seat.type === 'bot'
                                ? `Bot · ${DIFFICULTY_META[onlineRoom.difficulty ?? 'easy'].label}`
                                : !seat.connected && seat.playerId === onlineRoom.suspendedHostId
                                  ? 'Host (Disconnected)'
                                  : seat.connected
                                    ? 'Player'
                                    : 'Disconnected'}
                      </span>
                      {seat.type === 'human' && seat.isVerifiedRegistered && (
                        <span
                          title="Verified registered player (eligible for ranked leaderboard points)"
                          className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-[#E6F5EC] dark:bg-[#143322] border border-[#96CCA9] dark:border-[#25744B] text-[10px] font-bold text-[#154A2C] dark:text-[#6EE7B7]"
                        >
                          <ShieldCheck className="w-2.5 h-2.5" aria-hidden="true" />
                          Verified
                        </span>
                      )}
                    </div>

                    {canEditSelfAvatar && (
                      <button
                        type="button"
                        data-testid="lobby-change-avatar"
                        disabled={isOnlineDisconnected}
                        onClick={toggleOnlineSeatPicker}
                        aria-expanded={isEditingThisSeat}
                        className="mt-2.5 min-h-[34px] px-3 py-1 rounded-xl skeuo-btn-silver text-xs font-bold text-[#231D17] dark:text-[#E6ECF7] cursor-pointer disabled:opacity-50"
                      >
                        {isEditingThisSeat ? 'Close' : 'Change Avatar'}
                      </button>
                    )}

                    {canEditBotCharacter && (
                      <button
                        type="button"
                        data-testid={`online-change-bot-${seat.playerId}`}
                        data-seat-type="bot"
                        disabled={isOnlineDisconnected}
                        onClick={toggleOnlineSeatPicker}
                        aria-expanded={isEditingThisSeat}
                        className="mt-2.5 min-h-[34px] px-3 py-1 rounded-xl skeuo-btn-silver text-xs font-bold text-[#231D17] dark:text-[#E6ECF7] cursor-pointer disabled:opacity-50"
                      >
                        {isEditingThisSeat ? 'Close' : 'Change Bot'}
                      </button>
                    )}

                    {canTransfer && (onOnlineTransferHost || onOnlineRequestHostTransfer) && (
                      <button
                        type="button"
                        data-testid={`make-host-${seat.playerId}`}
                        aria-label={`Make ${seat.name} host`}
                        disabled={isOnlineDisconnected}
                        onClick={() => setConfirmHostTargetId(seat.playerId)}
                        className="mt-2 min-h-[34px] px-3 py-1 rounded-xl skeuo-btn-ivory text-xs font-bold text-[#2D251C] dark:text-[#E6EEF9] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        <Crown className="w-3.5 h-3.5 text-[#A47A2A] dark:text-[#FBBF24]" aria-hidden="true" />
                        Make Host
                      </button>
                    )}
                  </SkeuoPanel>
                );
              })
            : localConfig?.players.map((player, index) => {
                const isHost = index === 0;
                const seatKey = `local:${index}`;
                const isEditingThisSeat = editingAvatarSeatKey === seatKey;
                const toggleSeatPicker = () =>
                  setEditingAvatarSeatKey((prev) => (prev === seatKey ? null : seatKey));
                return (
                  <SkeuoPanel
                    key={player.id}
                    className={`px-3.5 py-5 flex flex-col items-center text-center transition-shadow ${
                      isEditingThisSeat
                        ? 'ring-2 ring-[#F97316] dark:ring-[#FB923C]'
                        : isHost
                          ? 'ring-2 ring-[#1E6B42]/40 dark:ring-[#34D399]/55'
                          : ''
                    }`}
                  >
                    {!isHost && localConfig.players.length > 2 && (
                      <button
                        type="button"
                        onClick={() => {
                          if (isEditingThisSeat) setEditingAvatarSeatKey(null);
                          removeLocalSeat(index);
                        }}
                        aria-label={`Remove ${player.name}`}
                        className="absolute top-2.5 right-2.5 w-8 h-8 rounded-full skeuo-btn-silver flex items-center justify-center text-[#3A3025] dark:text-[#E6ECF7] cursor-pointer"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    )}

                    <button
                      type="button"
                      data-testid={`lobby-seat-avatar-${index}`}
                      onClick={toggleSeatPicker}
                      aria-label={
                        player.type === 'bot'
                          ? `Select bot character for ${player.name}`
                          : `Change avatar for ${player.name}`
                      }
                      aria-expanded={isEditingThisSeat}
                      title={
                        player.type === 'bot'
                          ? `Click to replace bot character (${player.name})`
                          : `Click to change avatar (${player.name})`
                      }
                      className="group relative rounded-full cursor-pointer transition-transform hover:scale-105 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1E6B42] dark:focus-visible:ring-[#4ADE80]"
                    >
                      <PlayerAvatar
                        name={player.name}
                        type={player.type}
                        avatarColor={player.avatarColor ?? AVATAR_COLORS[index % 6]}
                        avatarId={player.avatarId ?? player.botAvatarId}
                        botAvatarId={player.botAvatarId}
                        playerId={player.id}
                        size="lg"
                      />
                    </button>

                    <input
                      type="text"
                      maxLength={18}
                      value={player.name}
                      onChange={(e) => updateLocalPlayer(index, { name: e.target.value })}
                      aria-label={`Seat ${index + 1} name`}
                      className="mt-3 w-full text-center bg-transparent font-display font-bold text-sm sm:text-base text-[#231D17] dark:text-[#F4F7FC] border-b border-transparent focus:border-[#1E6B42] dark:focus:border-[#4ADE80] focus:outline-none truncate"
                    />

                    {isHost ? (
                      <span
                        className="mt-1.5 inline-flex items-center gap-1 text-xs font-semibold text-[#1B5B39] dark:text-[#4ADE80]"
                        title="Seat 1 always remains your human seat in Local Mode"
                      >
                        <User className="w-3 h-3" />
                        You · Host
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() =>
                          updateLocalPlayer(index, {
                            type: player.type === 'human' ? 'bot' : 'human',
                          })
                        }
                        className="mt-1.5 inline-flex items-center gap-1 text-xs font-semibold text-[#645748] dark:text-[#9AA8BE] hover:text-[#1E6B42] dark:hover:text-[#4ADE80] cursor-pointer"
                        title="Tap to switch Human / Bot"
                      >
                        {player.type === 'human' ? (
                          <>
                            <User className="w-3 h-3" />
                            Human
                          </>
                        ) : (
                          <>
                            <Bot className="w-3 h-3" />
                            Bot · {DIFFICULTY_META[localConfig.difficulty].label}
                          </>
                        )}
                      </button>
                    )}

                    <button
                      type="button"
                      data-testid={`lobby-change-avatar-${index}`}
                      data-seat-type={player.type}
                      onClick={toggleSeatPicker}
                      aria-expanded={isEditingThisSeat}
                      className="mt-2.5 min-h-[34px] px-3 py-1 rounded-xl skeuo-btn-silver text-xs font-bold text-[#231D17] dark:text-[#E6ECF7] cursor-pointer"
                    >
                      {isEditingThisSeat
                        ? 'Close'
                        : player.type === 'bot'
                          ? 'Change Bot'
                          : 'Change Avatar'}
                    </button>
                  </SkeuoPanel>
                );
              })}

          {/* Recessed Dashed Empty Seat Slots */}
          {Array.from({ length: emptySlotsCount }).map((_, idx) => (
            <button
              key={`empty-${idx}`}
              type="button"
              onClick={
                isOnline
                  ? isHumanHost
                    ? onOnlineAddBot
                    : undefined
                  : addLocalSeat
              }
              disabled={isOnline && (!isHumanHost || isOnlineDisconnected)}
              className="min-h-[156px] min-w-0 rounded-[26px] border-2 border-dashed border-[#CBBCA5] dark:border-[#323D54] bg-[#F5EFE3]/65 dark:bg-[#141923]/75 flex flex-col items-center justify-center gap-1.5 text-[#756756] dark:text-[#9AA8BE] hover:border-[#1E6B42] dark:hover:border-[#34D399] hover:text-[#1E6B42] dark:hover:text-[#4ADE80] transition-colors disabled:opacity-65 disabled:cursor-default cursor-pointer px-3"
            >
              {(isOnline ? isHumanHost : true) ? (
                <>
                  <span className="w-10 h-10 rounded-full skeuo-btn-silver flex items-center justify-center">
                    <Plus className="w-5 h-5" />
                  </span>
                  <span className="text-xs font-bold mt-1">
                    {isOnline
                      ? `Add ${DIFFICULTY_META[onlineRoom?.difficulty ?? 'easy'].label} Bot`
                      : 'Add Player'}
                  </span>
                </>
              ) : (
                <span className="text-xs font-semibold">Open Seat</span>
              )}
            </button>
          ))}
        </div>
            </div>
          </main>

          {/* Bottom In-Flow Action Footer (auto-resizes with right-docked chat and stays above portrait bottom-docked chat) */}
          <div
            className={`shrink-0 skeuo-topbar border-x-0 border-b-0 rounded-none px-4 pt-3 ${
              isChatBottomDocked ? 'pb-2' : 'safe-pb-sticky'
            }`}
          >
            <div className="w-full max-w-3xl mx-auto flex items-center gap-2.5 sm:gap-3">
              {isOnline && isHumanHost && (
                <button
                  type="button"
                  disabled={isOnlineDisconnected}
                  onClick={onOnlineCancelRoom}
                  className="min-h-[48px] px-4 rounded-2xl skeuo-btn-ivory text-[#8D2418] dark:text-[#FCA5A5] font-bold text-sm cursor-pointer shrink-0 disabled:opacity-50"
                >
                  Cancel
                </button>
              )}

              {isOnline ? (
                <button
                  type="button"
                  disabled={!canStartOnline}
                  onClick={onOnlineStartGame}
                  className="flex-1 min-h-[50px] px-5 sm:px-6 rounded-[18px] skeuo-btn-emerald font-display font-bold text-base sm:text-lg flex items-center justify-center gap-2 cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed"
                >
                  <Play className="w-5 h-5 fill-current shrink-0" />
                  {isOnlineDisconnected
                    ? 'Reconnecting...'
                    : onlineRoom!.seats.length < onlineRoom!.capacity
                      ? `Waiting (${onlineRoom!.seats.length}/${onlineRoom!.capacity})`
                      : isHumanHost
                        ? 'Start Game'
                        : onlineRoom!.aiHostActive
                          ? 'AI Host Starting...'
                          : 'Waiting for Host...'}
                </button>
              ) : (
                <button
                  type="button"
                  disabled={!localValidation?.ok}
                  onClick={() => {
                    if (localValidation?.ok) {
                      onStartLocalGame?.(localValidation.config);
                    }
                  }}
                  className="flex-1 min-h-[50px] px-6 rounded-[18px] skeuo-btn-emerald font-display font-bold text-lg flex items-center justify-center gap-2 cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed"
                >
                  <Play className="w-5 h-5 fill-current" />
                  Start Game
                </button>
              )}
            </div>
          </div>

          {/* Portrait Mobile Online Chat: docked in-flow below footer (collapsed icon at bottom right) */}
          {isChatBottomDocked && onlineRoom && roomChat && (
            <RoomChatPanel
              roomCode={onlineRoom.roomCode}
              currentPlayerId={onlineRoom.yourPlayerId}
              messages={roomChat.messages}
              unreadCount={roomChat.unreadCount}
              isOpen={roomChat.isOpen}
              onToggleOpen={roomChat.onToggleOpen}
              onClose={roomChat.onClose}
              draft={roomChat.draft}
              onDraftChange={roomChat.onDraftChange}
              onSendMessage={roomChat.onSendMessage}
              onReportMessage={roomChat.onReportMessage}
              mutedPlayerIds={roomChat.mutedPlayerIds}
              blockedPlayerIds={roomChat.blockedPlayerIds}
              reportedMessageIds={roomChat.reportedMessageIds}
              onToggleMutePlayer={roomChat.onToggleMutePlayer}
              onToggleBlockPlayer={roomChat.onToggleBlockPlayer}
              cooldownUntilMs={roomChat.cooldownUntilMs}
              chatFeedback={roomChat.feedback}
              onDismissFeedback={roomChat.onDismissFeedback}
              disabled={isOnlineDisconnected}
              dockMode="bottom"
              compact={viewport.isCompactLandscape}
              keyboardOpen={viewport.keyboardOpen}
            />
          )}
        </div>

        {/* Landscape & Desktop Online Chat: reserves dedicated in-flow space on the right */}
        {isChatRightDocked && onlineRoom && roomChat && (
          <RoomChatPanel
            roomCode={onlineRoom.roomCode}
            currentPlayerId={onlineRoom.yourPlayerId}
            messages={roomChat.messages}
            unreadCount={roomChat.unreadCount}
            isOpen={roomChat.isOpen}
            onToggleOpen={roomChat.onToggleOpen}
            onClose={roomChat.onClose}
            draft={roomChat.draft}
            onDraftChange={roomChat.onDraftChange}
            onSendMessage={roomChat.onSendMessage}
            onReportMessage={roomChat.onReportMessage}
            mutedPlayerIds={roomChat.mutedPlayerIds}
            blockedPlayerIds={roomChat.blockedPlayerIds}
            reportedMessageIds={roomChat.reportedMessageIds}
            onToggleMutePlayer={roomChat.onToggleMutePlayer}
            onToggleBlockPlayer={roomChat.onToggleBlockPlayer}
            cooldownUntilMs={roomChat.cooldownUntilMs}
            chatFeedback={roomChat.feedback}
            onDismissFeedback={roomChat.onDismissFeedback}
            disabled={isOnlineDisconnected}
            dockMode="right"
            rightWidthPx={viewport.dockedChatWidthPx}
            compact={viewport.isCompactLandscape}
            keyboardOpen={viewport.keyboardOpen}
          />
        )}
      </div>

      <MakeHostConfirmModal
        targetSeat={confirmHostTargetSeat}
        onCancel={() => setConfirmHostTargetId(null)}
        onConfirm={(targetPlayerId) => {
          setConfirmHostTargetId(null);
          if (onOnlineTransferHost) {
            onOnlineTransferHost(targetPlayerId);
          } else {
            onOnlineRequestHostTransfer?.(targetPlayerId);
          }
        }}
      />
    </div>
  );
};
