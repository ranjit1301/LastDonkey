import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Award,
  BarChart3,
  BookOpen,
  Bot,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Clock,
  Globe,
  GraduationCap,
  Lock,
  LogOut,
  Menu,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Settings,
  Trophy,
  User,
  Users,
} from 'lucide-react';
import { AvatarPicker } from '../components/AvatarPicker';
import { PlayerAvatar } from '../components/BotAvatar';
import { PWAInstallButton } from '../components/PWAInstallButton';
import { MechanicalCounter, SkeuoPanel } from '../components/SkeuoUI';
import { DIFFICULTY_META } from '../engine';
import { getBotAvatarById } from '../lib/botAvatars';
import { fetchPublicRoomsResult, validateRoomInvite } from '../lib/multiplayerClient';
import type { PublicRoomSummary, RejoinableRoomSummary, RoomVisibility } from '../server/roomTypes';

interface WelcomeHomeStats {
  gamesPlayed: number;
  wins: number;
  winPercentage: number;
}

interface WelcomeScreenProps {
  initialPlayerName: string;
  initialAvatarId: string;
  homeStats?: WelcomeHomeStats;
  incomingInvite: { roomCode: string; inviteToken?: string } | null;
  onClearIncomingInvite: () => void;
  onSavePlayerName: (name: string) => void;
  onSaveAvatarId: (avatarId: string) => void;
  onOpenCreateRoom: (playerName: string, avatarId?: string, visibility?: RoomVisibility) => void;
  onOpenPractice: (playerName: string, avatarId?: string) => void;
  onOpenPassAndPlay: (playerName: string, avatarId?: string) => void;
  onJoinOnlineRoom: (params: {
    roomCode: string;
    playerName: string;
    inviteToken?: string;
    avatarId?: string;
  }) => void;
  rejoinableRoom?: RejoinableRoomSummary | null;
  onRejoinRoom?: () => void;
  onLeaveRejoinableRoom?: () => void;
  onHowToPlay: () => void;
  onOpenTutorial?: () => void;
  showLearnToPlayPrompt?: boolean;
  onAcceptLearnToPlay?: () => void;
  onSkipLearnToPlay?: () => void;
  onSettings: () => void;
  onOpenProfile?: () => void;
  externalError?: string | null;
  onDismissError?: () => void;
}

const HERO_FAN_CARDS = [
  { rank: 'A', suit: '♠', red: false, tilt: '-rotate-15 translate-y-2' },
  { rank: 'K', suit: '♥', red: true, tilt: '-rotate-5 translate-y-0.5' },
  { rank: 'Q', suit: '♣', red: false, tilt: 'rotate-5 translate-y-0.5' },
  { rank: 'J', suit: '♦', red: true, tilt: 'rotate-15 translate-y-2' },
] as const;

function getInitials(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'PL';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ''}${parts[1][0] ?? ''}`.toUpperCase();
}

export const WelcomeScreen: React.FC<WelcomeScreenProps> = ({
  initialPlayerName,
  initialAvatarId,
  homeStats,
  incomingInvite,
  onClearIncomingInvite,
  onSavePlayerName,
  onSaveAvatarId,
  onOpenCreateRoom,
  onOpenPractice,
  onOpenPassAndPlay,
  onJoinOnlineRoom,
  rejoinableRoom = null,
  onRejoinRoom,
  onLeaveRejoinableRoom,
  onHowToPlay,
  onOpenTutorial,
  showLearnToPlayPrompt = false,
  onAcceptLearnToPlay,
  onSkipLearnToPlay,
  onSettings,
  onOpenProfile,
  externalError,
  onDismissError,
}) => {
  const [name, setName] = useState(initialPlayerName);
  const [selectedAvatarId, setSelectedAvatarId] = useState(initialAvatarId);
  const [avatarPickerOpen, setAvatarPickerOpen] = useState(false);
  const [roomCode, setRoomCode] = useState(incomingInvite?.roomCode ?? '');
  const [joinError, setJoinError] = useState<string | null>(null);
  const [inviteInfo, setInviteInfo] = useState<string | null>(null);
  const [publicRooms, setPublicRooms] = useState<PublicRoomSummary[]>([]);
  const [loadingRooms, setLoadingRooms] = useState(true);
  const [hasLoadedRooms, setHasLoadedRooms] = useState(false);
  const [roomsError, setRoomsError] = useState<string | null>(null);
  const [publicJoinError, setPublicJoinError] = useState<string | null>(null);
  const [joiningRoomCode, setJoiningRoomCode] = useState<string | null>(null);
  const [capacityFilter, setCapacityFilter] = useState<number | 'all'>('all');
  const [openOnlyFilter, setOpenOnlyFilter] = useState(false);
  const [confirmLeaveRejoin, setConfirmLeaveRejoin] = useState(false);

  const selectedAvatarProfile = getBotAvatarById(selectedAvatarId);
  const chosenAvatarOrUndefined = selectedAvatarProfile?.id;

  useEffect(() => {
    setSelectedAvatarId(initialAvatarId);
  }, [initialAvatarId]);

  useEffect(() => {
    if (initialPlayerName && !name) {
      setName(initialPlayerName);
    }
  }, [initialPlayerName, name]);

  const handleSelectAvatar = (nextAvatarId: string) => {
    setSelectedAvatarId(nextAvatarId);
    onSaveAvatarId(nextAvatarId);
  };

  const inFlightRef = useRef(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (incomingInvite?.roomCode) {
      setRoomCode(incomingInvite.roomCode);
      validateRoomInvite(incomingInvite.roomCode, incomingInvite.inviteToken).then((res) => {
        if (!mountedRef.current) return;
        if (res.ok) {
          setJoinError(null);
          setInviteInfo(
            `Invited to "${res.room.tableName}" (${res.room.playerCount}/${res.room.capacity} players). Enter your name and tap Join Room.`
          );
        } else {
          setInviteInfo(null);
          setJoinError(res.error);
        }
      });
    }
  }, [incomingInvite]);

  const loadPublic = useCallback(async (options: { force?: boolean } = {}) => {
    if (inFlightRef.current && !options.force) return;
    inFlightRef.current = true;
    setLoadingRooms(true);
    const result = await fetchPublicRoomsResult();
    inFlightRef.current = false;
    if (!mountedRef.current) return;
    setLoadingRooms(false);
    setHasLoadedRooms(true);
    if (result.ok) {
      setPublicRooms(result.rooms);
      setRoomsError(null);
    } else if (result.error) {
      setRoomsError(result.error);
    }
  }, []);

  useEffect(() => {
    loadPublic({ force: true });

    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        loadPublic();
      }
    }, 15_000);

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        loadPublic();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [loadPublic]);

  useEffect(() => {
    if (externalError) {
      loadPublic();
    }
  }, [externalError, loadPublic]);

  const persistName = (value: string) => {
    setName(value);
    onSavePlayerName(value);
  };

  const safeName = () => name.trim() || 'Player';
  const greetingName = name.trim() || 'Player';

  const handleJoinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = roomCode.trim().toUpperCase();
    if (cleaned.length !== 6) {
      setJoinError('Enter a 6-character room code (for example SES8YJ).');
      return;
    }
    setJoinError(null);
    setPublicJoinError(null);
    onDismissError?.();

    const tokenToUse =
      incomingInvite && incomingInvite.roomCode === cleaned
        ? incomingInvite.inviteToken
        : undefined;

    const check = await validateRoomInvite(cleaned, tokenToUse);
    if (!check.ok) {
      setJoinError(check.error);
      return;
    }

    onClearIncomingInvite();
    onJoinOnlineRoom({
      roomCode: cleaned,
      playerName: safeName(),
      inviteToken: tokenToUse,
      avatarId: chosenAvatarOrUndefined,
    });
  };

  const handleJoinPublicRoom = async (room: PublicRoomSummary) => {
    if (!room.joinable || joiningRoomCode) return;
    setPublicJoinError(null);
    onDismissError?.();
    setJoiningRoomCode(room.roomCode);

    const check = await validateRoomInvite(room.roomCode);
    if (!mountedRef.current) return;
    setJoiningRoomCode(null);

    if (!check.ok) {
      setPublicJoinError(
        `${room.tableName} (${room.roomCode}) is no longer available: ${check.error}`
      );
      loadPublic({ force: true });
      return;
    }

    onClearIncomingInvite();
    onJoinOnlineRoom({
      roomCode: room.roomCode,
      playerName: safeName(),
      avatarId: chosenAvatarOrUndefined,
    });
  };

  const openJoinableCount = publicRooms.filter((r) => r.joinable).length;
  const filteredPublicRooms = publicRooms.filter((r) => {
    if (capacityFilter !== 'all' && r.capacity !== capacityFilter) return false;
    if (openOnlyFilter && !r.joinable) return false;
    return true;
  });

  const gamesPlayedCount = homeStats?.gamesPlayed ?? 0;
  const winsCount = homeStats?.wins ?? 0;
  const winRatePct = homeStats?.winPercentage ?? 0;

  return (
    <div className="min-h-screen skeuo-canvas overflow-x-hidden flex flex-col">
      {/* Sample 1 Brushed Silver-Linen Top Bar */}
      <header className="w-full max-w-5xl mx-auto px-3.5 sm:px-6 pt-3 sm:pt-4 pb-1">
        <div className="skeuo-topbar rounded-[22px] px-2.5 sm:px-4 py-2 flex items-center justify-between gap-2">
          {/* Left: Brushed silver menu button + Personal Greeting */}
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <button
              type="button"
              onClick={onHowToPlay}
              aria-label="How to Play and Rules"
              title="How to Play"
              className="skeuo-btn-silver w-10 h-10 sm:w-11 sm:h-11 rounded-full flex items-center justify-center text-[#2C241B] cursor-pointer shrink-0"
            >
              <Menu className="w-4 h-4 sm:w-5 sm:h-5" aria-hidden="true" />
            </button>
            <div className="min-w-0">
              <div className="font-display text-base sm:text-xl font-bold text-[#231D17] leading-tight truncate">
                Hi, {greetingName}
              </div>
              <div className="flex items-center gap-1.5 text-[11px] sm:text-xs font-medium text-[#645748] leading-tight">
                <span
                  aria-hidden="true"
                  className="w-2 h-2 rounded-full bg-[#2E9E5B] shadow-[0_0_5px_rgba(46,158,91,0.55)] shrink-0"
                />
                <span className="truncate">
                  {openJoinableCount > 0 ? `${openJoinableCount} open tables` : 'Ready to play'}
                </span>
              </div>
            </div>
          </div>

          {/* Right: PWA Install (if available), Brushed Brass Create (+), Brushed Silver Tutorial, Enamel Profile */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <PWAInstallButton variant="header" />

            <button
              type="button"
              onClick={() => onOpenCreateRoom(safeName(), chosenAvatarOrUndefined, 'private')}
              aria-label="Create Room"
              title="Create Room"
              className="skeuo-btn-brass w-10 h-10 sm:w-11 sm:h-11 rounded-full flex items-center justify-center text-[#3A280A] cursor-pointer shrink-0"
            >
              <Plus className="w-5 h-5 stroke-[2.6]" aria-hidden="true" />
            </button>

            {onOpenTutorial && (
              <button
                type="button"
                data-testid="open-tutorial-button"
                onClick={onOpenTutorial}
                aria-label="Open Foxy Tutorial"
                title="Foxy Tutorial"
                className="skeuo-btn-silver w-10 h-10 sm:w-11 sm:h-11 rounded-full flex items-center justify-center text-[#1B5335] cursor-pointer shrink-0"
              >
                <GraduationCap className="w-4 h-4 sm:w-5 sm:h-5" aria-hidden="true" />
              </button>
            )}

            {onOpenProfile && (
              <button
                type="button"
                data-testid="open-profile-button"
                onClick={onOpenProfile}
                aria-label="Open Player Profile and Stats"
                title="Profile & Stats"
                className="skeuo-enamel-badge w-10 h-10 sm:w-11 sm:h-11 rounded-full flex items-center justify-center font-display font-bold text-xs sm:text-sm tracking-wide cursor-pointer shrink-0"
              >
                {getInitials(greetingName)}
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Sample 1 Brand Emblem Hero with Fanned Cards & Official Logo */}
      <section className="w-full max-w-5xl mx-auto px-4 sm:px-6 pt-3 sm:pt-5 pb-3 sm:pb-5 flex flex-col items-center text-center">
        {/* Fanned Miniature Classic Cards */}
        <div
          aria-hidden="true"
          className="relative z-0 flex items-end justify-center -space-x-2.5 sm:-space-x-2 mb-[-18px] sm:mb-[-22px] select-none pointer-events-none"
        >
          {HERO_FAN_CARDS.map((card) => (
            <div
              key={card.rank}
              className={`w-12 h-16 sm:w-14 sm:h-[76px] rounded-[9px] bg-gradient-to-b from-[#FFFEFA] to-[#F3EAD8] border border-[#D4C7B1] shadow-[0_6px_14px_rgba(38,29,18,0.16),inset_0_1px_0_rgba(255,255,255,0.95)] flex flex-col items-start justify-between p-1.5 ${card.tilt}`}
            >
              <span
                className={`font-display text-sm sm:text-base font-bold leading-none ${
                  card.red ? 'text-[#C62828]' : 'text-[#211C16]'
                }`}
              >
                {card.rank}
              </span>
              <span
                className={`self-center text-lg sm:text-xl leading-none -mt-1 ${
                  card.red ? 'text-[#C62828]' : 'text-[#211C16]'
                }`}
              >
                {card.suit}
              </span>
            </div>
          ))}
        </div>

        {/* Beveled Champagne Emblem Plaque with Official Last Donkey Logo */}
        <div className="relative z-10 inline-flex items-center gap-3 sm:gap-4 px-5 sm:px-7 py-2.5 sm:py-3 rounded-full skeuo-emblem-plaque">
          <img
            src="/logo.png"
            alt="Last Donkey — Rang Vapas logo"
            className="w-12 h-12 sm:w-14 sm:h-14 rounded-full object-cover ring-2 ring-[#C9A861]/75 shadow-md shrink-0 select-none"
            draggable={false}
          />
          <div className="text-left pr-1">
            <h1 className="font-display text-3xl sm:text-5xl font-bold tracking-tight text-[#174A2E] leading-[1.02] drop-shadow-[0_1px_0_rgba(255,255,255,0.9)]">
              Last Donkey
            </h1>
            <p className="text-[11px] sm:text-xs font-semibold uppercase tracking-[0.14em] text-[#7D6644] mt-0.5">
              Rang Vapas · Classic Card Game
            </p>
          </div>
        </div>

        <p className="mt-2.5 font-display italic text-sm sm:text-base text-[#3D3329] max-w-md">
          The classic card game of strategy, timing and fun!
        </p>
      </section>

      {/* Main Responsive Content */}
      <main className="flex-1 w-full max-w-5xl mx-auto px-3.5 sm:px-6 pb-10">
        {/* Rejoin Previous Room Banner */}
        {rejoinableRoom && onRejoinRoom && (
          <SkeuoPanel
            aria-label="Rejoin previous room"
            data-testid="rejoin-room-banner"
            className="max-w-xl mx-auto lg:max-w-none mb-5 p-4 sm:p-5 border-[#D6B159] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4"
          >
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1 rounded-full bg-[#1E6B42] text-[#F4FBF6] px-2.5 py-0.5 text-[11px] font-bold shadow-xs">
                  <RotateCcw className="w-3 h-3" aria-hidden="true" />
                  Seat Reserved
                </span>
                <span className="font-mono text-xs font-extrabold text-[#4B3610] tracking-wider">
                  Room {rejoinableRoom.roomCode}
                </span>
                {rejoinableRoom.isHost && (
                  <span className="text-[11px] font-bold text-[#9A6812]">Host</span>
                )}
              </div>
              <h2 className="font-display text-base sm:text-lg font-bold text-[#231D17] leading-snug">
                Return to {rejoinableRoom.tableName}
              </h2>
              <p className="text-xs sm:text-sm text-[#5C4F41] tabular-nums">
                {rejoinableRoom.seatCount}/{rejoinableRoom.capacity} seats ·{' '}
                {rejoinableRoom.rematchActive
                  ? 'Rematch waiting for you'
                  : rejoinableRoom.status === 'finished'
                    ? 'Match results · Ready for rematch'
                    : rejoinableRoom.status === 'playing'
                      ? 'Game in progress'
                      : 'Lobby waiting'}
              </p>
            </div>

            <div className="w-full sm:w-auto flex flex-col xs:flex-row sm:flex-row items-stretch sm:items-center gap-2 shrink-0">
              <button
                type="button"
                data-testid="welcome-rejoin-room-btn"
                onClick={() => {
                  setConfirmLeaveRejoin(false);
                  onRejoinRoom();
                }}
                className="min-h-[44px] px-5 py-2 rounded-xl skeuo-btn-emerald text-sm font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap touch-manipulation"
              >
                <RotateCcw className="w-4 h-4" aria-hidden="true" />
                Rejoin Room
              </button>

              {onLeaveRejoinableRoom && !confirmLeaveRejoin && (
                <button
                  type="button"
                  data-testid="welcome-leave-rejoinable-room-btn"
                  onClick={() => setConfirmLeaveRejoin(true)}
                  className="min-h-[44px] px-4 py-2 rounded-xl skeuo-btn-ivory text-[#8D2418] text-sm font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap touch-manipulation"
                >
                  <LogOut className="w-4 h-4" aria-hidden="true" />
                  Leave Room
                </button>
              )}

              {onLeaveRejoinableRoom && confirmLeaveRejoin && (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    data-testid="welcome-confirm-leave-rejoin-btn"
                    onClick={() => {
                      setConfirmLeaveRejoin(false);
                      onLeaveRejoinableRoom();
                    }}
                    className="min-h-[44px] px-3.5 py-2 rounded-xl skeuo-btn-danger text-xs font-bold cursor-pointer whitespace-nowrap"
                  >
                    Confirm Leave
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmLeaveRejoin(false)}
                    className="min-h-[44px] px-3 py-2 rounded-xl skeuo-btn-ivory text-[#231D17] text-xs font-semibold cursor-pointer whitespace-nowrap"
                  >
                    Cancel
                  </button>
                </div>
              )}
            </div>
          </SkeuoPanel>
        )}

        {/* Dismissible First-Time Learn to Play Prompt */}
        {showLearnToPlayPrompt && !incomingInvite && onAcceptLearnToPlay && onSkipLearnToPlay && (
          <SkeuoPanel
            aria-label="Learn to Play Last Donkey"
            data-testid="learn-to-play-prompt"
            className="max-w-xl mx-auto lg:max-w-none mb-5 p-4 sm:p-5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4"
          >
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="skeuo-enamel-frame p-0.5 rounded-full shrink-0">
                <img
                  src="/assets/foxy/happy.jpg"
                  alt="Foxy the fox mascot"
                  className="w-14 h-14 sm:w-16 sm:h-16 rounded-full object-cover select-none"
                  draggable={false}
                />
              </div>
              <div className="min-w-0">
                <h2 className="font-display text-base sm:text-lg font-bold text-[#1B4930] leading-snug">
                  New to Last Donkey?
                </h2>
                <p className="mt-0.5 text-xs sm:text-sm text-[#5A4D3F] leading-relaxed">
                  Foxy can teach you card basics, game rules, and guide a relaxed practice round—in
                  English or Telugu.
                </p>
              </div>
            </div>
            <div className="w-full sm:w-auto flex flex-col xs:flex-row sm:flex-row items-stretch sm:items-center gap-2 shrink-0">
              <button
                type="button"
                data-testid="prompt-learn-to-play"
                onClick={onAcceptLearnToPlay}
                className="min-h-[44px] px-4 py-2 rounded-xl skeuo-btn-emerald text-sm font-bold cursor-pointer whitespace-nowrap touch-manipulation"
              >
                Learn to Play
              </button>
              <button
                type="button"
                data-testid="prompt-skip-for-now"
                onClick={onSkipLearnToPlay}
                className="min-h-[44px] px-4 py-2 rounded-xl skeuo-btn-ivory text-[#3A3025] text-sm font-semibold cursor-pointer whitespace-nowrap touch-manipulation"
              >
                Skip for Now
              </button>
            </div>
          </SkeuoPanel>
        )}

        {(externalError || inviteInfo) && (
          <div className="max-w-xl mx-auto lg:max-w-none mb-5 space-y-2">
            {externalError && (
              <div
                role="alert"
                className="rounded-2xl bg-[#FFF0EC] border border-[#DC8F80] px-4 py-3 text-sm text-[#8E2014] flex items-center justify-between gap-3 shadow-xs"
              >
                <span>{externalError}</span>
                {onDismissError && (
                  <button
                    type="button"
                    onClick={onDismissError}
                    className="text-xs font-bold underline shrink-0 cursor-pointer"
                  >
                    Dismiss
                  </button>
                )}
              </div>
            )}
            {inviteInfo && (
              <div className="rounded-2xl bg-[#ECF8F0] border border-[#8AC4A0] px-4 py-3 text-sm text-[#154A2C] shadow-xs">
                {inviteInfo}
              </div>
            )}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-7 items-start">
          {/* Left / Primary Action Column — Closely matching Sample 1 */}
          <div className="lg:col-span-6 w-full max-w-lg mx-auto lg:max-w-none space-y-4">
            <SkeuoPanel screws className="px-4 sm:px-6 pt-5 pb-5 space-y-3.5">
              {/* Compact Recessed Player Identity Strip */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="home-nickname"
                    className="text-[11px] font-bold uppercase tracking-[0.08em] text-[#6E6051]"
                  >
                    Player Name &amp; Avatar
                  </label>
                  <span className="text-[11px] text-[#7D6E5D]">
                    {selectedAvatarProfile ? selectedAvatarProfile.name : 'Auto character'}
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  {/* Desktop inline avatar trigger */}
                  <button
                    type="button"
                    data-testid="desktop-avatar-trigger"
                    onClick={() => setAvatarPickerOpen((prev) => !prev)}
                    aria-expanded={avatarPickerOpen}
                    aria-label="Choose your character avatar"
                    title={
                      selectedAvatarProfile
                        ? `${selectedAvatarProfile.name} — tap to change avatar`
                        : 'Auto-assign character — tap to choose avatar'
                    }
                    className="hidden sm:flex shrink-0 min-h-[48px] px-2.5 rounded-2xl skeuo-btn-ivory items-center gap-2 cursor-pointer"
                  >
                    {selectedAvatarProfile ? (
                      <PlayerAvatar
                        name={selectedAvatarProfile.name}
                        type="human"
                        avatarColor={selectedAvatarProfile.accentColor}
                        avatarId={selectedAvatarProfile.id}
                        size="sm"
                        animated={false}
                      />
                    ) : (
                      <span className="w-8 h-8 rounded-full skeuo-enamel-badge flex items-center justify-center text-[11px] font-bold">
                        Auto
                      </span>
                    )}
                    <span className="text-xs font-bold text-[#2D251C] max-w-[74px] truncate">
                      {selectedAvatarProfile ? selectedAvatarProfile.name.split(' ')[0] : 'Avatar'}
                    </span>
                  </button>

                  <input
                    id="home-nickname"
                    type="text"
                    maxLength={20}
                    value={name}
                    onChange={(e) => persistName(e.target.value)}
                    placeholder="Enter your nickname"
                    className="flex-1 min-w-0 min-h-[48px] px-3.5 rounded-2xl skeuo-input text-sm sm:text-base font-semibold text-[#231D17] placeholder:text-[#8E7F6F]"
                  />
                </div>

                {/* Mobile Avatar Selector Trigger (< 640px) */}
                <div className="sm:hidden">
                  <button
                    type="button"
                    data-testid="mobile-avatar-trigger"
                    onClick={() => setAvatarPickerOpen((prev) => !prev)}
                    aria-expanded={avatarPickerOpen}
                    aria-label="Choose your character avatar"
                    className="w-full min-h-[50px] px-3 py-2 rounded-2xl skeuo-card-inset flex items-center justify-between gap-2.5 text-left cursor-pointer"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      {selectedAvatarProfile ? (
                        <PlayerAvatar
                          name={selectedAvatarProfile.name}
                          type="human"
                          avatarColor={selectedAvatarProfile.accentColor}
                          avatarId={selectedAvatarProfile.id}
                          size="sm"
                          animated={false}
                        />
                      ) : (
                        <span className="w-8 h-8 rounded-full skeuo-enamel-badge flex items-center justify-center text-[11px] font-bold shrink-0">
                          Auto
                        </span>
                      )}
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-[#231D17] leading-snug truncate">
                          {selectedAvatarProfile
                            ? selectedAvatarProfile.name
                            : 'Auto-Assigned Character'}
                        </div>
                        <div className="text-[11px] text-[#6E6051] leading-snug truncate">
                          {selectedAvatarProfile
                            ? selectedAvatarProfile.personality
                            : 'Tap to choose from 36 characters'}
                        </div>
                      </div>
                    </div>
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl skeuo-btn-silver text-[11px] font-bold text-[#231D17] shrink-0">
                      {avatarPickerOpen ? 'Done' : selectedAvatarProfile ? 'Change' : 'Choose'}
                      {avatarPickerOpen ? (
                        <ChevronUp className="w-3.5 h-3.5 text-[#1E6B42]" aria-hidden="true" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5 text-[#1E6B42]" aria-hidden="true" />
                      )}
                    </span>
                  </button>
                </div>

                {avatarPickerOpen && (
                  <div className="rounded-2xl skeuo-card-inset p-3">
                    <AvatarPicker
                      selectedAvatarId={selectedAvatarId}
                      onSelect={(id) => {
                        handleSelectAvatar(id);
                        if (id) setAvatarPickerOpen(false);
                      }}
                      allowAuto
                      compact
                    />
                  </div>
                )}
              </div>

              {/* Primary Emerald CTA — Sample 1 "Play Online" */}
              <button
                type="button"
                onClick={() => onOpenCreateRoom(safeName(), chosenAvatarOrUndefined, 'public')}
                className="w-full min-h-[68px] px-5 py-3 rounded-[18px] skeuo-btn-emerald text-left flex items-center justify-between gap-3 cursor-pointer"
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <span className="w-10 h-10 rounded-full bg-white/14 border border-white/25 flex items-center justify-center shrink-0 shadow-inner">
                    <Play className="w-5 h-5 fill-current text-[#F8FFF9] ml-0.5" aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <div className="font-display text-lg sm:text-xl font-bold text-[#F9FFF9] leading-tight">
                      Play Online
                    </div>
                    <div className="text-xs text-[#D5EFE0] leading-snug mt-0.5">
                      Join public rooms or create a private room
                    </div>
                  </div>
                </div>
                <ChevronRight className="w-5 h-5 text-[#D5EFE0] shrink-0" aria-hidden="true" />
              </button>

              {/* Secondary Warm Ivory CTA — Sample 1 "Play with Friends" */}
              <button
                type="button"
                onClick={() => onOpenCreateRoom(safeName(), chosenAvatarOrUndefined, 'private')}
                className="w-full min-h-[64px] px-5 py-3 rounded-[18px] skeuo-btn-ivory text-left flex items-center justify-between gap-3 cursor-pointer"
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <span className="w-10 h-10 rounded-full bg-[#EFE5D2] border border-[#D4C4A8] flex items-center justify-center shrink-0 shadow-inner text-[#6D532B]">
                    <Users className="w-5 h-5" aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <div className="font-display text-lg sm:text-xl font-bold text-[#231D17] leading-tight">
                      Play with Friends
                    </div>
                    <div className="text-xs text-[#645748] leading-snug mt-0.5">
                      Create a private room and invite
                    </div>
                  </div>
                </div>
                <ChevronRight className="w-5 h-5 text-[#7A6B5A] shrink-0" aria-hidden="true" />
              </button>

              {/* 2-Column Tactile Ivory Modes — Sample 1 "Practice vs Bots" & "Pass & Play" */}
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => onOpenPractice(safeName(), chosenAvatarOrUndefined)}
                  className="min-h-[54px] px-2.5 sm:px-4 py-2.5 rounded-[16px] skeuo-btn-ivory font-display font-bold text-[13px] sm:text-base text-[#231D17] flex items-center justify-center gap-1.5 sm:gap-2 cursor-pointer"
                >
                  <Bot className="w-4 h-4 sm:w-5 sm:h-5 text-[#6D532B] shrink-0" aria-hidden="true" />
                  <span className="whitespace-nowrap">Practice vs Bots</span>
                </button>

                <button
                  type="button"
                  onClick={() => onOpenPassAndPlay(safeName(), chosenAvatarOrUndefined)}
                  className="min-h-[54px] px-2.5 sm:px-4 py-2.5 rounded-[16px] skeuo-btn-ivory font-display font-bold text-[13px] sm:text-base text-[#231D17] flex items-center justify-center gap-1.5 sm:gap-2 cursor-pointer"
                >
                  <Users className="w-4 h-4 sm:w-5 sm:h-5 text-[#6D532B] shrink-0" aria-hidden="true" />
                  <span className="whitespace-nowrap">Pass &amp; Play</span>
                </button>
              </div>

              {/* Sample 1 Mechanical Odometer Real Statistics Strip */}
              <div className="pt-3 border-t border-[#E0D5C2]">
                <button
                  type="button"
                  onClick={onOpenProfile}
                  className="w-full grid grid-cols-3 divide-x divide-[#DFD4C0] text-center group cursor-pointer rounded-2xl py-1 hover:bg-[#EFE7D8]/50 transition-colors"
                  aria-label={`View full stats: ${gamesPlayedCount} games played, ${winsCount} wins, ${winRatePct}% win rate`}
                >
                  <div className="px-1 flex flex-col items-center gap-1.5">
                    <span className="inline-flex items-center gap-1 text-[11px] sm:text-xs font-display font-semibold text-[#3C3126]">
                      <Trophy className="w-3.5 h-3.5 text-[#B48632] shrink-0" aria-hidden="true" />
                      <span className="truncate">Games</span>
                    </span>
                    <MechanicalCounter
                      value={gamesPlayedCount}
                      minDigits={4}
                      size="sm"
                      label="Games Played"
                    />
                  </div>

                  <div className="px-1 flex flex-col items-center gap-1.5">
                    <span className="inline-flex items-center gap-1 text-[11px] sm:text-xs font-display font-semibold text-[#3C3126]">
                      <Award className="w-3.5 h-3.5 text-[#B48632] shrink-0" aria-hidden="true" />
                      <span className="truncate">Wins</span>
                    </span>
                    <MechanicalCounter
                      value={winsCount}
                      minDigits={4}
                      size="sm"
                      label="Wins"
                    />
                  </div>

                  <div className="px-1 flex flex-col items-center gap-1.5">
                    <span className="inline-flex items-center gap-1 text-[11px] sm:text-xs font-display font-semibold text-[#3C3126]">
                      <BarChart3 className="w-3.5 h-3.5 text-[#B48632] shrink-0" aria-hidden="true" />
                      <span className="truncate">Win Rate</span>
                    </span>
                    <MechanicalCounter
                      value={winRatePct}
                      minDigits={2}
                      suffix="%"
                      size="sm"
                      label="Win Rate"
                    />
                  </div>
                </button>
              </div>
            </SkeuoPanel>

            {/* Sample 1 Bottom 4 Circular Brushed-Metal Quick Controls */}
            <nav
              aria-label="Quick navigation"
              className="grid grid-cols-4 gap-2 pt-1 pb-1"
            >
              <button
                type="button"
                onClick={onHowToPlay}
                className="flex flex-col items-center gap-1.5 group cursor-pointer"
              >
                <span className="skeuo-enamel-frame w-14 h-14 sm:w-[60px] sm:h-[60px] rounded-full p-[3px] flex items-center justify-center transition-transform group-active:scale-95">
                  <span className="w-full h-full rounded-full bg-gradient-to-b from-[#FBF7EE] to-[#EAE0CD] flex items-center justify-center text-[#6D532B] shadow-inner">
                    <BookOpen className="w-5 h-5 sm:w-6 sm:h-6" aria-hidden="true" />
                  </span>
                </span>
                <span className="font-display text-xs sm:text-sm font-bold text-[#2B231B]">
                  How to Play
                </span>
              </button>

              <button
                type="button"
                onClick={onOpenProfile}
                className="flex flex-col items-center gap-1.5 group cursor-pointer"
              >
                <span className="skeuo-enamel-frame w-14 h-14 sm:w-[60px] sm:h-[60px] rounded-full p-[3px] flex items-center justify-center transition-transform group-active:scale-95">
                  <span className="w-full h-full rounded-full bg-gradient-to-b from-[#FBF7EE] to-[#EAE0CD] flex items-center justify-center text-[#6D532B] shadow-inner">
                    <BarChart3 className="w-5 h-5 sm:w-6 sm:h-6" aria-hidden="true" />
                  </span>
                </span>
                <span className="font-display text-xs sm:text-sm font-bold text-[#2B231B]">
                  Stats
                </span>
              </button>

              <button
                type="button"
                onClick={onOpenTutorial ?? onHowToPlay}
                className="flex flex-col items-center gap-1.5 group cursor-pointer"
              >
                <span className="skeuo-enamel-frame w-14 h-14 sm:w-[60px] sm:h-[60px] rounded-full p-[3px] flex items-center justify-center transition-transform group-active:scale-95">
                  <span className="w-full h-full rounded-full bg-gradient-to-b from-[#FBF7EE] to-[#EAE0CD] flex items-center justify-center text-[#1B5B39] shadow-inner">
                    <GraduationCap className="w-5 h-5 sm:w-6 sm:h-6" aria-hidden="true" />
                  </span>
                </span>
                <span className="font-display text-xs sm:text-sm font-bold text-[#2B231B]">
                  Tutorial
                </span>
              </button>

              <button
                type="button"
                onClick={onSettings}
                className="flex flex-col items-center gap-1.5 group cursor-pointer"
              >
                <span className="skeuo-enamel-frame w-14 h-14 sm:w-[60px] sm:h-[60px] rounded-full p-[3px] flex items-center justify-center transition-transform group-active:scale-95">
                  <span className="w-full h-full rounded-full bg-gradient-to-b from-[#FBF7EE] to-[#EAE0CD] flex items-center justify-center text-[#6D532B] shadow-inner">
                    <Settings className="w-5 h-5 sm:w-6 sm:h-6" aria-hidden="true" />
                  </span>
                </span>
                <span className="font-display text-xs sm:text-sm font-bold text-[#2B231B]">
                  Settings
                </span>
              </button>
            </nav>
          </div>

          {/* Right / Multiplayer Discovery Column: Join by Room Code + Public Rooms */}
          <div className="lg:col-span-6 w-full max-w-lg mx-auto lg:max-w-none space-y-4">
            {/* Join by Room Code Panel */}
            <SkeuoPanel screws className="p-5">
              <form onSubmit={handleJoinSubmit} className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-display text-lg font-bold text-[#1B4930] flex items-center gap-1.5">
                    <Lock className="w-4 h-4 text-[#A47A2A] shrink-0" aria-hidden="true" />
                    Join by Code
                  </h2>
                  <span className="text-xs text-[#6E6051]">Private or 6-char code</span>
                </div>

                <div className="flex flex-col sm:flex-row gap-2.5">
                  <input
                    type="text"
                    maxLength={6}
                    value={roomCode}
                    onChange={(e) => {
                      setRoomCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''));
                      if (joinError) setJoinError(null);
                    }}
                    placeholder="SES8YJ"
                    aria-label="6-character room code"
                    className="flex-1 min-h-[48px] px-4 rounded-xl skeuo-input font-mono text-base font-bold tracking-[0.2em] uppercase text-[#231D17] placeholder:text-[#9A8C7B]"
                  />
                  <button
                    type="submit"
                    className="min-h-[48px] px-6 py-2.5 rounded-xl skeuo-btn-emerald font-bold text-sm cursor-pointer whitespace-nowrap"
                  >
                    Join Room
                  </button>
                </div>

                {joinError && (
                  <p role="alert" className="text-xs font-semibold text-[#B4281B]">
                    {joinError}
                  </p>
                )}
              </form>
            </SkeuoPanel>

            {/* Public Rooms Discovery Panel */}
            <SkeuoPanel screws className="p-5 sm:p-6">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="font-display text-xl font-bold text-[#1B4930] flex items-center gap-2 flex-wrap">
                    <Globe className="w-5 h-5 text-[#1E6B42] shrink-0" aria-hidden="true" />
                    <span>Public Rooms</span>
                    {hasLoadedRooms && !roomsError && (
                      <span className="text-xs font-sans font-bold text-[#1E6B42] tabular-nums">
                        ({openJoinableCount} open)
                      </span>
                    )}
                  </h2>
                  <p className="text-xs text-[#6E6051] mt-0.5">
                    Open public tables only · Private rooms require a code or link
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => loadPublic({ force: true })}
                  disabled={loadingRooms}
                  aria-label="Refresh public rooms"
                  className="skeuo-btn-silver min-h-[40px] min-w-[40px] rounded-full flex items-center justify-center text-[#2C241B] cursor-pointer disabled:opacity-60 shrink-0"
                >
                  <RefreshCw className={`w-4 h-4 ${loadingRooms ? 'animate-spin' : ''}`} />
                </button>
              </div>

              {/* Room Capacity & Availability Tactile Filter Bar */}
              <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
                <div className="skeuo-segment-track p-1 rounded-xl inline-flex items-center gap-1 overflow-x-auto no-scrollbar max-w-full">
                  {(['all', 2, 3, 4, 5, 6] as const).map((cap) => {
                    const active = capacityFilter === cap;
                    return (
                      <button
                        key={cap}
                        type="button"
                        onClick={() => setCapacityFilter(cap)}
                        className={`min-h-[32px] px-2.5 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                          active
                            ? 'skeuo-segment-active-emerald'
                            : 'text-[#5A4D3F] hover:text-[#231D17]'
                        }`}
                      >
                        {cap === 'all' ? 'All' : `${cap}P`}
                      </button>
                    );
                  })}
                </div>

                <button
                  type="button"
                  onClick={() => setOpenOnlyFilter((prev) => !prev)}
                  aria-pressed={openOnlyFilter}
                  className={`min-h-[34px] px-3 py-1 rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                    openOnlyFilter
                      ? 'skeuo-btn-emerald'
                      : 'skeuo-btn-ivory text-[#3C3126]'
                  }`}
                >
                  {openOnlyFilter ? 'Open Seats Only' : 'All Status'}
                </button>
              </div>

              {publicJoinError && (
                <div
                  role="alert"
                  className="mt-3 rounded-2xl bg-[#FFF0EC] border border-[#DC8F80] px-3.5 py-2.5 text-xs text-[#8E2014] flex items-center justify-between gap-2"
                >
                  <span>{publicJoinError}</span>
                  <button
                    type="button"
                    onClick={() => setPublicJoinError(null)}
                    className="font-bold underline shrink-0 cursor-pointer"
                  >
                    Dismiss
                  </button>
                </div>
              )}

              {/* Public Room List */}
              <div className="mt-4 space-y-2.5">
                {!hasLoadedRooms && loadingRooms ? (
                  <div className="rounded-2xl skeuo-card-inset px-4 py-8 text-center">
                    <RefreshCw className="w-5 h-5 text-[#1E6B42] animate-spin mx-auto" />
                    <p className="mt-2 text-sm font-semibold text-[#3C3126]">
                      Loading public rooms...
                    </p>
                  </div>
                ) : roomsError ? (
                  <div
                    role="alert"
                    className="rounded-2xl bg-[#FFF0EC] border border-[#DC8F80] px-4 py-6 text-center space-y-2.5"
                  >
                    <AlertCircle className="w-5 h-5 text-[#B4281B] mx-auto" />
                    <p className="text-sm font-semibold text-[#8E2014]">{roomsError}</p>
                    <button
                      type="button"
                      onClick={() => loadPublic({ force: true })}
                      className="min-h-[38px] px-4 py-1.5 rounded-xl skeuo-btn-emerald text-xs font-bold cursor-pointer"
                    >
                      Try Again
                    </button>
                  </div>
                ) : filteredPublicRooms.length === 0 ? (
                  <div className="rounded-2xl skeuo-card-inset border-dashed px-4 py-7 text-center space-y-2">
                    <p className="text-sm font-bold text-[#2D251C]">
                      {publicRooms.length === 0
                        ? 'No public rooms right now'
                        : 'No public rooms match this filter'}
                    </p>
                    <p className="text-xs text-[#6E6051] leading-relaxed">
                      {publicRooms.length === 0 ? (
                        <>
                          Tap <strong>Play Online</strong> to host a public table for 2–6 players,
                          or start <strong>Practice vs Bots</strong>.
                        </>
                      ) : (
                        'Reset your filters to view other public rooms.'
                      )}
                    </p>
                    {publicRooms.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setCapacityFilter('all');
                          setOpenOnlyFilter(false);
                        }}
                        className="mt-1 min-h-[36px] px-3.5 py-1 rounded-xl skeuo-btn-ivory text-xs font-bold text-[#231D17] cursor-pointer"
                      >
                        Show All Public Rooms
                      </button>
                    )}
                  </div>
                ) : (
                  filteredPublicRooms.map((room) => {
                    const isJoiningThis = joiningRoomCode === room.roomCode;
                    const statusLabel =
                      room.status === 'playing'
                        ? 'In Progress'
                        : room.isFull
                          ? 'Full'
                          : 'Waiting';
                    const statusColorClass =
                      room.status === 'playing'
                        ? 'text-[#7C4E07] bg-[#FFF4DC] border-[#DFC075]'
                        : room.isFull
                          ? 'text-[#6E6051] bg-[#EAE0CE] border-[#CFC3AE]'
                          : 'text-[#154A2C] bg-[#ECF8F0] border-[#8EC8A3]';
                    const timerLabel =
                      room.turnTimerSeconds === 0 ? 'Timer Off' : `${room.turnTimerSeconds}s timer`;

                    return (
                      <div
                        key={room.roomCode}
                        className="rounded-2xl skeuo-card-inset p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div className="min-w-0 space-y-1.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-bold text-sm sm:text-base text-[#231D17] truncate max-w-full">
                              {room.tableName}
                            </span>
                            <span className="font-mono text-xs text-[#1B5B39] font-bold shrink-0">
                              {room.roomCode}
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded-md border text-[11px] font-bold shrink-0 ${statusColorClass}`}
                            >
                              {statusLabel}
                            </span>
                          </div>

                          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[#5A4D3F] tabular-nums">
                            <span className="inline-flex items-center gap-1">
                              {room.aiHostActive ? (
                                <Bot className="w-3.5 h-3.5 text-[#1E6B42] shrink-0" />
                              ) : (
                                <User className="w-3.5 h-3.5 text-[#6E6051] shrink-0" />
                              )}
                              <span className="truncate max-w-[140px]">Host: {room.hostName}</span>
                            </span>
                            <span aria-hidden="true" className="text-[#B8AA95]">
                              ·
                            </span>
                            <span>
                              {room.playerCount}/{room.capacity} seated
                              {room.joinable
                                ? ` (${room.availableSeats} ${room.availableSeats === 1 ? 'seat' : 'seats'} open)`
                                : ''}
                            </span>
                          </div>

                          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-[#6E6051] tabular-nums">
                            <span className="inline-flex items-center gap-1 font-semibold">
                              <Clock className="w-3 h-3 text-[#1E6B42]" />
                              {timerLabel}
                            </span>
                            <span aria-hidden="true" className="text-[#B8AA95]">
                              ·
                            </span>
                            <span className="font-semibold">
                              {DIFFICULTY_META[room.difficulty ?? 'easy'].shortTag}
                            </span>
                          </div>
                        </div>

                        {room.joinable ? (
                          <button
                            type="button"
                            disabled={Boolean(joiningRoomCode)}
                            onClick={() => handleJoinPublicRoom(room)}
                            className="w-full sm:w-auto min-h-[42px] px-5 py-2 rounded-xl skeuo-btn-emerald text-xs font-bold cursor-pointer disabled:opacity-60 disabled:cursor-wait whitespace-nowrap shrink-0"
                          >
                            {isJoiningThis ? 'Joining...' : 'Join'}
                          </button>
                        ) : (
                          <span className="inline-flex items-center justify-center px-3.5 py-2 rounded-xl skeuo-recessed text-[#6E6051] text-xs font-semibold whitespace-nowrap shrink-0">
                            {room.status === 'playing' ? 'In Progress' : 'Room Full'}
                          </span>
                        )}
                      </div>
                    );
                  })
                )}
              </div>

              <div className="mt-4 pt-3 border-t border-[#E0D5C2] flex items-center gap-2 text-xs text-[#6E6051]">
                <Lock className="w-3.5 h-3.5 shrink-0 text-[#1E6B42]" aria-hidden="true" />
                <span>Private rooms never appear here and require a code or invite link.</span>
              </div>
            </SkeuoPanel>
          </div>
        </div>
      </main>
    </div>
  );
};
