import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  BarChart3,
  BookOpen,
  Bot,
  Check,
  ChevronRight,
  Clock,
  Crown,
  ExternalLink,
  Gift,
  Globe,
  GraduationCap,
  Lock,
  LogOut,
  Menu,
  Palette,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Settings,
  ShoppingBag,
  Trophy,
  User,
  Users,
  X,
} from 'lucide-react';
import { AvatarPicker } from '../components/AvatarPicker';
import { PlayerAvatar } from '../components/BotAvatar';
import {
  ArchedGoldRibbon,
  BotsModeWatermark,
  CardCornerRivets,
  ClassicViewportFrame,
  HeroBrandingDecor,
  MidnightSideEdgeFlares,
  PassPlayModeWatermark,
  PlayFriendsCardArt,
  PlayOnlineCardArt,
  SegmentedRoomCodeInput,
  sanitizeRoomCode,
} from '../components/HomeLobbyArt';
import { SkeuoPanel } from '../components/SkeuoUI';
import { DIFFICULTY_META } from '../engine';
import { getBotAvatarById } from '../lib/botAvatars';
import {
  partitionHomeNavItems,
  type HomeNavIconKey,
  type HomeNavItemConfig,
  type HomeNavItemId,
} from '../lib/homeNavigation';
import { fetchPublicRoomsResult, validateRoomInvite } from '../lib/multiplayerClient';
import type { PublicRoomSummary, RejoinableRoomSummary, RoomVisibility } from '../server/roomTypes';

interface WelcomeScreenProps {
  initialPlayerName: string;
  initialAvatarId: string;
  incomingInvite: { roomCode: string; inviteToken?: string } | null;
  onClearIncomingInvite: () => void;
  onSavePlayerName: (name: string) => void;
  onCommitPlayerName?: (name: string) => void;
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
  onOpenThemes?: () => void;
  onOpenLeaderboard?: () => void;
  onOpenRewards?: () => void;
  onOpenShop?: () => void;
  onOpenPremium?: () => void;
  showLearnToPlayPrompt?: boolean;
  onAcceptLearnToPlay?: () => void;
  onSkipLearnToPlay?: () => void;
  onSettings: () => void;
  onOpenProfile?: () => void;
  externalError?: string | null;
  onDismissError?: () => void;
}

const HERO_FAN_CARDS = [
  { rank: 'A', suit: '♠', red: false, tilt: '-rotate-[20deg] translate-y-2.5 sm:translate-y-3' },
  { rank: 'K', suit: '♥', red: true, tilt: '-rotate-[7deg] translate-y-0.5' },
  { rank: 'Q', suit: '♣', red: false, tilt: 'rotate-[7deg] translate-y-0.5' },
  { rank: 'J', suit: '♦', red: true, tilt: 'rotate-[20deg] translate-y-2.5 sm:translate-y-3' },
] as const;

function getInitials(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'GP';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ''}${parts[1][0] ?? ''}`.toUpperCase();
}

export const WelcomeScreen: React.FC<WelcomeScreenProps> = ({
  initialPlayerName,
  initialAvatarId,
  incomingInvite,
  onClearIncomingInvite,
  onSavePlayerName,
  onCommitPlayerName,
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
  onOpenThemes,
  onOpenLeaderboard,
  onOpenRewards,
  onOpenShop,
  onOpenPremium,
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
  const [menuOpen, setMenuOpen] = useState(false);
  const [profileEditorOpen, setProfileEditorOpen] = useState(false);
  const [publicBrowserOpen, setPublicBrowserOpen] = useState(false);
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

  const menuContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setSelectedAvatarId(initialAvatarId);
  }, [initialAvatarId]);

  useEffect(() => {
    if (initialPlayerName && !name) {
      setName(initialPlayerName);
    }
  }, [initialPlayerName, name]);

  const closeProfileEditor = useCallback(() => {
    setProfileEditorOpen(false);
    onCommitPlayerName?.(name);
  }, [name, onCommitPlayerName]);

  useEffect(() => {
    if (!menuOpen && !profileEditorOpen && !publicBrowserOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (menuOpen) setMenuOpen(false);
        if (profileEditorOpen) closeProfileEditor();
        if (publicBrowserOpen) setPublicBrowserOpen(false);
      }
    };
    const onPointerDown = (e: MouseEvent) => {
      if (
        menuOpen &&
        menuContainerRef.current &&
        !menuContainerRef.current.contains(e.target as Node)
      ) {
        setMenuOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    document.addEventListener('mousedown', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('mousedown', onPointerDown);
    };
  }, [menuOpen, profileEditorOpen, publicBrowserOpen, closeProfileEditor]);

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
      setRoomCode(sanitizeRoomCode(incomingInvite.roomCode));
      validateRoomInvite(incomingInvite.roomCode, incomingInvite.inviteToken).then((res) => {
        if (!mountedRef.current) return;
        if (res.ok) {
          setJoinError(null);
          setInviteInfo(
            `Invited to "${res.room.tableName}" (${res.room.playerCount}/${res.room.capacity} players). Tap Join Room to enter.`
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

  const safeName = () => name.trim() || 'Guest Player';
  const greetingName = name.trim() || 'Guest Player';

  const handleRoomCodeChange = (next: string) => {
    setRoomCode(sanitizeRoomCode(next));
    if (joinError) setJoinError(null);
  };

  const handleJoinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = sanitizeRoomCode(roomCode);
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

    setPublicBrowserOpen(false);
    onClearIncomingInvite();
    onJoinOnlineRoom({
      roomCode: room.roomCode,
      playerName: safeName(),
      avatarId: chosenAvatarOrUndefined,
    });
  };

  const openJoinableCount = publicRooms.filter((r) => r.joinable).length;
  const liveSeatedPlayers = publicRooms.reduce((sum, room) => sum + (room.playerCount || 0), 0);
  const filteredPublicRooms = publicRooms.filter((r) => {
    if (capacityFilter !== 'all' && r.capacity !== capacityFilter) return false;
    if (openOnlyFilter && !r.joinable) return false;
    return true;
  });

  const liveLobbyStatusText =
    liveSeatedPlayers > 0
      ? `${liveSeatedPlayers.toLocaleString()} ${liveSeatedPlayers === 1 ? 'Player' : 'Players'} Online`
      : hasLoadedRooms && !roomsError
        ? '0 Players Online'
        : 'Online Lobby · Live';

  const navHandlers: Partial<Record<HomeNavItemId, (() => void) | undefined>> = {
    tutorial: onOpenTutorial ?? onHowToPlay,
    themes: onOpenThemes,
    leaderboard: onOpenLeaderboard,
    rewards: onOpenRewards,
    shop: onOpenShop,
    premium: onOpenPremium,
  };

  // Keep the floating top navigation bar minimal on both Desktop and Mobile:
  // Tutorial, Themes, Leaderboard, Settings, and Quick Rules live inside the hamburger menu.
  const { overflowItems: overflowNavItems } = partitionHomeNavItems({
    availableHandlers: navHandlers,
    maxInlineItems: 0,
  });

  const renderNavIcon = (icon: HomeNavIconKey, className: string) => {
    switch (icon) {
      case 'graduation-cap':
        return <GraduationCap className={className} aria-hidden="true" />;
      case 'palette':
        return <Palette className={className} aria-hidden="true" />;
      case 'trophy':
        return <Trophy className={className} aria-hidden="true" />;
      case 'gift':
        return <Gift className={className} aria-hidden="true" />;
      case 'shopping-bag':
        return <ShoppingBag className={className} aria-hidden="true" />;
      case 'crown':
        return <Crown className={className} aria-hidden="true" />;
    }
  };

  const getMenuToneClasses = (tone: HomeNavItemConfig['tone']) => {
    if (tone === 'emerald') {
      return {
        badge:
          'bg-[#E6F3EA] border-[#A7CFAF] text-[#17613D] dark:bg-[#143726] dark:border-[#2C7F54] dark:text-[#4ADE80]',
        title: 'text-[#17613D] dark:text-[#ECF5F0]',
      };
    }
    if (tone === 'gold') {
      return {
        badge:
          'bg-[#F8EED3] border-[#D8BE7A] text-[#8E6418] dark:bg-[#3A2814] dark:border-[#8B5D25] dark:text-[#F5A342]',
        title: 'text-[#3B2609] dark:text-[#F8E7C9]',
      };
    }
    return {
      badge:
        'bg-[#EFE5D2] border-[#D4C4A8] text-[#6D532B] dark:bg-[#232B3A] dark:border-[#39455D] dark:text-[#B9C5D9]',
      title: 'text-[#2B2118] dark:text-[#F2F5FA]',
    };
  };

  return (
    <div className="relative min-h-dvh skeuo-canvas overflow-x-hidden flex flex-col pl-[env(safe-area-inset-left,0px)] pr-[env(safe-area-inset-right,0px)]">
      {/* Classic 1px Double-Line Gold Viewport Frame with Vintage Corner Flourishes */}
      <ClassicViewportFrame />

      {/* Midnight Multi-Layered Ambient Radial Light Orbs (z-index: 0, pointer-events: none) */}
      <div
        aria-hidden="true"
        data-testid="midnight-ambient-orbs"
        className="midnight-only midnight-ambient-orbs"
      />

      {/* Clean Floating Pill Top Navigation Bar (Desktop & Mobile) */}
      <header className="w-full max-w-[1160px] mx-auto px-4 sm:px-7 pt-[calc(env(safe-area-inset-top,0px)+1rem)] sm:pt-[calc(env(safe-area-inset-top,0px)+1.35rem)] pb-1 relative z-30">
        <div
          ref={menuContainerRef}
          data-testid="home-top-navbar"
          className="skeuo-topbar midnight-specular-rim px-3.5 sm:px-5 py-2 sm:py-2.5 flex items-center justify-between gap-3 relative"
        >
          {/* Left: Circular Hamburger Button + Greeting + Live Ready Status */}
          <div className="flex items-center gap-3 sm:gap-3.5 min-w-0">
            <button
              type="button"
              data-testid="home-menu-button"
              onClick={() => setMenuOpen((prev) => !prev)}
              aria-label="Open menu"
              aria-expanded={menuOpen}
              aria-haspopup="menu"
              title="Menu"
              className="skeuo-btn-silver w-10 h-10 sm:w-11 sm:h-11 rounded-full flex items-center justify-center text-[#2B2118] dark:text-[#E6ECF7] cursor-pointer shrink-0"
            >
              {menuOpen ? (
                <X className="w-4 h-4 sm:w-5 sm:h-5" aria-hidden="true" />
              ) : (
                <Menu className="w-4 h-4 sm:w-5 sm:h-5" aria-hidden="true" />
              )}
            </button>
            <div className="min-w-0">
              <div className="font-display text-base sm:text-xl font-bold text-[#2B2118] dark:text-[#FFFFFF] leading-tight truncate">
                Hi, {greetingName}
              </div>
              <div className="flex items-center gap-1.5 text-[11px] sm:text-xs font-medium text-[#5C4D3E] dark:text-[#94A3B8] leading-tight mt-0.5">
                <span
                  aria-hidden="true"
                  className="w-2 h-2 rounded-full bg-[#22C55E] shadow-[0_0_7px_rgba(34,197,94,0.8)] shrink-0"
                />
                <span className="truncate">Ready to play</span>
              </div>
            </div>
          </div>

          {/* Right: Circular Gold-Rimmed Profile Avatar Badge ONLY */}
          <button
            type="button"
            data-testid="open-profile-button"
            onClick={() => {
              setMenuOpen(false);
              if (onOpenProfile) {
                onOpenProfile();
              } else {
                setProfileEditorOpen(true);
              }
            }}
            aria-label="Player profile, stats, and account"
            title="Player Profile, Stats & Account"
            className="skeuo-enamel-badge w-10 h-10 sm:w-11 sm:h-11 rounded-full flex items-center justify-center font-display font-bold text-xs sm:text-sm tracking-wide cursor-pointer shrink-0"
          >
            {getInitials(greetingName)}
          </button>

          {/* Hamburger Dropdown Menu (Tutorial, Themes, Leaderboard, Settings & Quick Rules) */}
          {menuOpen && (
            <div
              role="menu"
              data-testid="home-nav-menu"
              aria-label="Main menu"
              className="absolute left-0 top-[calc(100%+8px)] w-64 sm:w-72 z-40"
            >
              <SkeuoPanel className="p-2 space-y-1 shadow-[0_14px_30px_rgba(38,29,18,0.22)] dark:shadow-[0_18px_38px_rgba(0,0,0,0.72)]">
                {overflowNavItems.map((item) => {
                  const toneClasses = getMenuToneClasses(item.tone);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      role="menuitem"
                      data-testid={`menu-${item.id}-button`}
                      onClick={() => {
                        setMenuOpen(false);
                        navHandlers[item.id]?.();
                      }}
                      className="w-full px-3 py-2.5 rounded-xl skeuo-btn-ivory text-left flex items-center gap-3 cursor-pointer"
                    >
                      <span
                        className={`w-9 h-9 rounded-full border flex items-center justify-center shrink-0 ${toneClasses.badge}`}
                      >
                        {renderNavIcon(item.icon, 'w-4 h-4')}
                      </span>
                      <div className="min-w-0">
                        <div
                          className={`font-display text-sm font-bold leading-tight ${toneClasses.title}`}
                        >
                          {item.menuLabel}
                        </div>
                        <div className="text-[11px] text-[#5C4D3E] dark:text-[#94A3B8] leading-tight mt-0.5">
                          {item.description}
                        </div>
                      </div>
                    </button>
                  );
                })}

                <button
                  type="button"
                  role="menuitem"
                  data-testid="menu-settings-button"
                  onClick={() => {
                    setMenuOpen(false);
                    onSettings();
                  }}
                  className="w-full px-3 py-2.5 rounded-xl skeuo-btn-ivory text-left flex items-center gap-3 cursor-pointer"
                >
                  <span className="w-9 h-9 rounded-full bg-[#EFE5D2] dark:bg-[#242D3E] border border-[#D4C4A8] dark:border-[#39455D] flex items-center justify-center text-[#6D532B] dark:text-[#C4D0E3] shrink-0">
                    <Settings className="w-4 h-4" aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <div className="font-display text-sm font-bold text-[#2B2118] dark:text-[#F2F5FA] leading-tight">
                      Settings
                    </div>
                    <div className="text-[11px] text-[#5C4D3E] dark:text-[#94A3B8] leading-tight mt-0.5">
                      Timer, sound &amp; controls
                    </div>
                  </div>
                </button>

                <div className="pt-1 mt-1 border-t border-[#E0D5C2] dark:border-white/10">
                  <button
                    type="button"
                    role="menuitem"
                    data-testid="menu-rules-button"
                    onClick={() => {
                      setMenuOpen(false);
                      onHowToPlay();
                    }}
                    className="w-full px-3 py-2 rounded-xl hover:bg-[#EFE7D8]/70 dark:hover:bg-white/5 text-left flex items-center gap-2.5 text-xs font-semibold text-[#5A4D3F] dark:text-[#94A3B8] hover:text-[#2B2118] dark:hover:text-[#FFFFFF] transition-colors cursor-pointer"
                  >
                    <BookOpen className="w-4 h-4 text-[#7A6B5A] dark:text-[#8E9CB4] shrink-0" aria-hidden="true" />
                    <span>Quick Rules Reference</span>
                  </button>
                </div>
              </SkeuoPanel>
            </div>
          )}
        </div>
      </header>

      {/* Main Responsive Home Lobby — Desktop (min-width: 920px) 40/60 Split, Mobile Vertical Stack */}
      <main className="relative z-10 flex-1 w-full max-w-[1160px] mx-auto px-4 sm:px-7 pt-2 sm:pt-4 min-[920px]:py-6 pb-[calc(env(safe-area-inset-bottom,0px)+1.75rem)] flex flex-col justify-center overflow-visible">
        {/* Rejoin Previous Room Banner */}
        {rejoinableRoom && onRejoinRoom && (
          <SkeuoPanel
            aria-label="Rejoin previous room"
            data-testid="rejoin-room-banner"
            className="w-full max-w-xl mx-auto lg:max-w-none mb-4 p-3.5 sm:p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3"
          >
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1 rounded-full bg-[#145A38] text-[#F4FBF6] px-2.5 py-0.5 text-[11px] font-bold shadow-xs">
                  <RotateCcw className="w-3 h-3" aria-hidden="true" />
                  Seat Reserved
                </span>
                <span className="font-mono text-xs font-extrabold text-[#4B3610] dark:text-[#F6C86E] tracking-wider">
                  Room {rejoinableRoom.roomCode}
                </span>
                {rejoinableRoom.isHost && (
                  <span className="text-[11px] font-bold text-[#9A6812] dark:text-[#F5A342]">Host</span>
                )}
              </div>
              <h2 className="font-display text-base sm:text-lg font-bold text-[#2B2118] dark:text-[#FFFFFF] leading-snug">
                Return to {rejoinableRoom.tableName}
              </h2>
              <p className="text-xs sm:text-sm text-[#5C4D3E] dark:text-[#94A3B8] tabular-nums">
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
                  className="min-h-[44px] px-4 py-2 rounded-xl skeuo-btn-ivory text-[#8D2418] dark:text-[#FCA5A5] text-sm font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap touch-manipulation"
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
                    className="min-h-[44px] px-3 py-2 rounded-xl skeuo-btn-ivory text-[#2B2118] dark:text-[#EDF2F9] text-xs font-semibold cursor-pointer whitespace-nowrap"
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
            className="w-full max-w-xl mx-auto lg:max-w-none mb-4 p-3.5 sm:p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3"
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
                <h2 className="font-display text-base sm:text-lg font-bold text-[#145A38] dark:text-[#FFFFFF] leading-snug">
                  New to Last Donkey?
                </h2>
                <p className="mt-0.5 text-xs sm:text-sm text-[#5C4D3E] dark:text-[#94A3B8] leading-relaxed">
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
                className="min-h-[44px] px-4 py-2 rounded-xl skeuo-btn-ivory text-[#3A3025] dark:text-[#CBD5E1] text-sm font-semibold cursor-pointer whitespace-nowrap touch-manipulation"
              >
                Skip for Now
              </button>
            </div>
          </SkeuoPanel>
        )}

        {(externalError || inviteInfo) && (
          <div className="w-full max-w-xl mx-auto lg:max-w-none mb-4 space-y-2">
            {externalError && (
              <div
                role="alert"
                className="rounded-2xl bg-[#FFF0EC] dark:bg-[#3A1916] border border-[#DC8F80] dark:border-[#993B32] px-4 py-3 text-sm text-[#8E2014] dark:text-[#FCA5A5] flex items-center justify-between gap-3 shadow-xs"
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
              <div className="rounded-2xl bg-[#ECF8F0] dark:bg-[#143323] border border-[#8AC4A0] dark:border-[#2C8454] px-4 py-3 text-sm text-[#154A2C] dark:text-[#86EFAC] shadow-xs">
                {inviteInfo}
              </div>
            )}
          </div>
        )}

        {/* Primary 2-Column Split (Desktop >= 920px: 40% Hero / 60% Action Grid) & Mobile Stack (<= 919px) */}
        <div data-testid="home-lobby-split" className="lobby-split-grid overflow-visible">
          {/* Left Column (40% Desktop) / Top Center (Mobile): Hero Branding Section */}
          <section
            data-testid="home-hero-section"
            className="relative py-2 sm:py-3 min-[920px]:py-6 flex flex-col items-center justify-center text-center"
          >
            <h1 className="sr-only">Last Donkey — Classic Card Game · Rang Vapas</h1>

            <HeroBrandingDecor />

            {/* Four Fanned Playing Cards Behind Mascot Emblem */}
            <div
              aria-hidden="true"
              data-testid="home-brand-cards"
              className="relative z-10 flex items-end justify-center -space-x-2 mb-[-26px] sm:mb-[-30px] min-[920px]:mb-[-36px] select-none pointer-events-none"
            >
              {HERO_FAN_CARDS.map((card) => (
                <div
                  key={card.rank}
                  className={`w-[46px] h-[64px] sm:w-[54px] sm:h-[76px] min-[920px]:w-[66px] min-[920px]:h-[92px] rounded-[9px] sm:rounded-[10px] bg-gradient-to-b from-[#FFFFFF] via-[#FAF4E8] to-[#EFE5D1] border border-[#D4C3A3] dark:border-[#E2D6C0] shadow-[0_6px_14px_rgba(38,29,18,0.18),inset_0_1px_0_rgba(255,255,255,0.96)] dark:shadow-[0_10px_20px_rgba(0,0,0,0.62)] flex flex-col items-start justify-start pt-1.5 pl-1.5 sm:pt-2 sm:pl-2 ${card.tilt}`}
                >
                  <span
                    className={`font-display text-[14px] sm:text-[16px] min-[920px]:text-[19px] font-bold leading-none ${
                      card.red ? 'text-[#C62828]' : 'text-[#1E1914]'
                    }`}
                  >
                    {card.rank}
                  </span>
                  <span
                    className={`text-[14px] sm:text-[16px] min-[920px]:text-[19px] leading-none mt-0.5 ${
                      card.red ? 'text-[#C62828]' : 'text-[#1E1914]'
                    }`}
                  >
                    {card.suit}
                  </span>
                </div>
              ))}
            </div>

            {/* Official Last Donkey Hexagonal Mascot Emblem */}
            <div
              data-testid="home-brand-logo"
              className="relative z-20 w-[138px] h-[138px] sm:w-[158px] sm:h-[158px] min-[920px]:w-[202px] min-[920px]:h-[202px] flex items-center justify-center select-none"
            >
              <img
                src="/logo-home.png"
                alt="Last Donkey"
                className="w-full h-full object-contain select-none drop-shadow-[0_12px_22px_rgba(40,28,14,0.34)] dark:drop-shadow-[0_14px_28px_rgba(0,0,0,0.78)]"
                draggable={false}
              />
            </div>

            {/* Curved 3D Metallic Gold Ribbon Banner */}
            <ArchedGoldRibbon />

            {/* Live Online Lobby Status Pill (Real-time room data) */}
            <div
              data-testid="home-live-status-pill"
              className="relative z-20 mt-2 sm:mt-2.5 inline-flex items-center gap-2 px-4 py-1.5 rounded-full lobby-status-pill midnight-specular-rim text-xs sm:text-[13px] font-semibold tabular-nums"
            >
              <span
                aria-hidden="true"
                className="w-2.5 h-2.5 rounded-full bg-[#22C55E] shadow-[0_0_8px_rgba(34,197,94,0.85)] turn-dot-pulse shrink-0"
              />
              <span>{liveLobbyStatusText}</span>
            </div>
          </section>

          {/* Right Column (60% Desktop) / Stacked Below Hero (Mobile): Action Cards Grid */}
          <section
            aria-label="Game modes"
            data-testid="home-action-cards"
            className="w-full max-w-xl mx-auto min-[920px]:max-w-none flex flex-col gap-3.5 sm:gap-4 overflow-visible"
          >
            {/* Card 1: Play Online (Full-Width Primary Hero Card — Opens Public Tables Browser) */}
            <button
              type="button"
              data-testid="home-play-online-btn"
              onClick={() => {
                setPublicBrowserOpen(true);
                void loadPublic({ force: true });
              }}
              className="group relative overflow-visible w-full min-h-[120px] sm:min-h-[144px] px-4 sm:px-6 py-4 sm:py-5 lobby-card-online midnight-play-online lobby-card-hover text-left flex items-center justify-between gap-3 cursor-pointer"
            >
              <CardCornerRivets />
              <MidnightSideEdgeFlares tone="emerald" />

              <div className="relative z-10 flex items-center gap-3.5 sm:gap-4 min-w-0">
                <span className="lobby-play-icon-badge w-12 h-12 sm:w-14 sm:h-14 rounded-full bg-gradient-to-b from-[#2B9A5D] to-[#114B2C] dark:from-[#34D399] dark:to-[#16A34A] border-2 border-[#E2C276] dark:border-[#86EFAC]/90 flex items-center justify-center shrink-0 shadow-[inset_0_2px_4px_rgba(255,255,255,0.35),0_4px_14px_rgba(4,28,16,0.45)]">
                  <Play
                    className="w-5 h-5 sm:w-6 sm:h-6 fill-current text-[#FFFFFF] ml-0.5"
                    aria-hidden="true"
                  />
                </span>

                <div className="min-w-0">
                  <div className="font-display text-2xl sm:text-[28px] font-bold text-[#FFFFFF] leading-tight">
                    Play Online
                  </div>
                  <div className="text-xs sm:text-sm text-[#E0F5E9] dark:text-[#D1FAE5] leading-snug mt-0.5">
                    Browse, join or host public tables
                  </div>
                  <div className="mt-2.5 flex flex-wrap items-center gap-2">
                    <span className="lobby-popular-badge font-ribbon inline-flex items-center pl-2.5 py-0.5 text-[10px] sm:text-[11px] font-extrabold uppercase tracking-[0.14em]">
                      POPULAR
                    </span>
                    {hasLoadedRooms && !roomsError && openJoinableCount > 0 && (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-black/20 border border-white/20 text-[11px] font-bold text-[#ECFDF5] tabular-nums">
                        <Globe className="w-3 h-3" aria-hidden="true" />
                        {openJoinableCount} open
                      </span>
                    )}
                  </div>
                </div>
              </div>

              <div className="relative z-10 flex items-center gap-1 sm:gap-2 shrink-0">
                <PlayOnlineCardArt />
                <ChevronRight
                  className="w-5 h-5 sm:w-6 sm:h-6 text-[#F2D99B] dark:text-[#ECFDF5] transition-transform duration-150 group-hover:translate-x-0.5 shrink-0"
                  aria-hidden="true"
                />
              </div>
            </button>

            {/* Row 2: Locked 50% / 50% Equal-Width & Equal-Height Columns on Desktop (min-width: 640px) */}
            <div className="lobby-mid-row">
              {/* Card 2: Play with Friends (Private Room Creation) */}
              <button
                type="button"
                data-testid="home-play-with-friends-btn"
                onClick={() => onOpenCreateRoom(safeName(), chosenAvatarOrUndefined, 'private')}
                className="card-friends group relative overflow-visible px-4 sm:px-4.5 py-4 sm:py-4.5 lobby-card-friends midnight-friends-btn lobby-card-hover text-left flex flex-row sm:flex-col items-center sm:items-stretch justify-between gap-3 cursor-pointer"
              >
                {/* Inner clipped decor layer for Classic warm copper-brown diagonal strip behind Aces */}
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 overflow-hidden rounded-[inherit]"
                >
                  <span className="classic-only classic-friends-diagonal-strip" />
                </span>

                <CardCornerRivets />
                <MidnightSideEdgeFlares tone="amber" />

                {/* Top/Left Icon Badge + Desktop Fanned Cards */}
                <div className="relative z-10 flex items-center sm:items-start justify-between gap-2.5 min-w-0 sm:w-full">
                  <div className="flex items-center gap-3.5 sm:block min-w-0">
                    <span className="w-11 h-11 rounded-full sm:rounded-xl bg-[#FFF6DF]/45 dark:bg-[#9E4F1B]/75 border border-[#96681C]/40 dark:border-[#FBB26C]/55 flex items-center justify-center shrink-0 shadow-inner text-[#3A240B] dark:text-[#FFE4C4]">
                      <Users className="w-5 h-5" aria-hidden="true" />
                    </span>

                    {/* Mobile Inline Copy */}
                    <div className="min-w-0 sm:hidden">
                      <div className="font-display text-xl font-bold text-[#2B2118] dark:text-[#FFFFFF] leading-tight">
                        Play with Friends
                      </div>
                      <div className="text-xs text-[#4A3720] dark:text-[#FDE8D8] leading-snug mt-0.5">
                        Create private room &amp; invite
                      </div>
                    </div>
                  </div>

                  {/* Desktop Top-Right Fanned Ace Cards */}
                  <div className="hidden sm:block -mr-1 -mt-1">
                    <PlayFriendsCardArt />
                  </div>
                </div>

                {/* Mobile Right Fanned Ace Cards + Share Icon */}
                <div className="relative z-10 flex sm:hidden items-center gap-1.5 shrink-0">
                  <PlayFriendsCardArt />
                  <ExternalLink
                    className="w-4 h-4 text-[#4A3720] dark:text-[#FDE8D8] shrink-0"
                    aria-hidden="true"
                  />
                </div>

                {/* Desktop Bottom Copy + External Share Icon */}
                <div className="relative z-10 hidden sm:flex items-end justify-between gap-2 mt-auto pt-1.5">
                  <div className="min-w-0">
                    <div className="font-display text-lg lg:text-xl font-bold text-[#2B2118] dark:text-[#FFFFFF] leading-tight">
                      Play with Friends
                    </div>
                    <div className="text-xs text-[#4A3720] dark:text-[#FDE8D8] leading-snug mt-1">
                      Create private room &amp; invite
                    </div>
                  </div>
                  <ExternalLink
                    className="w-4 h-4 text-[#4A3720] dark:text-[#FDE8D8] shrink-0 mb-0.5 transition-transform duration-150 group-hover:translate-x-0.5 group-hover:-translate-y-0.5"
                    aria-hidden="true"
                  />
                </div>
              </button>

              {/* Card 3: Join by Code — Single Horizontal Row (repeat(6, minmax(0, 1fr)) + Join Room CTA) */}
              <div
                data-testid="join-by-code-card"
                className="card-join-code relative overflow-visible lobby-card-code midnight-specular-rim px-4 sm:px-4.5 py-4 sm:py-4.5 flex flex-col justify-center"
              >
                <CardCornerRivets />
                <MidnightSideEdgeFlares tone="amber" />

                <form
                  onSubmit={handleJoinSubmit}
                  className="relative z-10 flex flex-col justify-center gap-3.5 h-full min-w-0"
                >
                  <h2 className="font-display text-lg lg:text-xl font-bold text-[#2B2118] dark:text-[#FFFFFF] flex items-center gap-2 leading-tight">
                    <Lock
                      className="w-4 h-4 sm:w-[18px] sm:h-[18px] text-[#B4842E] dark:text-[#F59442] shrink-0"
                      aria-hidden="true"
                    />
                    <span>Join by Code</span>
                  </h2>

                  {/* Single Horizontal Row: 6 Fluid Rounded-Square Slots (40px) + Join Room CTA (40px) */}
                  <div
                    data-testid="join-code-single-row"
                    className="lobby-join-row"
                  >
                    <SegmentedRoomCodeInput
                      value={roomCode}
                      onChange={handleRoomCodeChange}
                      ariaLabel="6-character room code"
                    />

                    <button
                      type="submit"
                      data-testid="join-room-submit"
                      className="lobby-join-btn font-bold text-xs cursor-pointer whitespace-nowrap"
                    >
                      Join Room
                    </button>
                  </div>

                  {joinError && (
                    <p role="alert" className="text-xs font-semibold text-[#B4281B] dark:text-[#FCA5A5]">
                      {joinError}
                    </p>
                  )}
                </form>
              </div>
            </div>

            {/* Bottom 2-Column Row — Offline Modes (50/50 Split on Both Desktop & Mobile) */}
            <div className="grid grid-cols-2 gap-3 sm:gap-4 overflow-visible">
              <button
                type="button"
                data-testid="home-practice-bots-btn"
                onClick={() => onOpenPractice(safeName(), chosenAvatarOrUndefined)}
                className="group relative overflow-visible min-h-[64px] sm:min-h-[72px] px-3 sm:px-4 py-3 lobby-card-offline lobby-card-offline-bots lobby-card-hover flex items-center justify-between gap-2 text-left cursor-pointer"
              >
                <CardCornerRivets />
                <MidnightSideEdgeFlares tone="emerald" />

                <div className="relative z-10 flex items-center gap-2.5 sm:gap-3 min-w-0">
                  <span className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-[#E7F4EC] dark:bg-[#133828] border border-[#B2D7BE] dark:border-[#34D399]/50 flex items-center justify-center shrink-0 text-[#165E3B] dark:text-[#4ADE80]">
                    <Bot className="w-4 h-4 sm:w-5 sm:h-5" aria-hidden="true" />
                  </span>
                  <span className="font-display font-bold text-[13px] sm:text-base text-[#2B2118] dark:text-[#FFFFFF] leading-tight">
                    Practice vs Bots
                  </span>
                </div>
                <span className="relative z-10 hidden xs:inline-flex sm:inline-flex text-[#165E3B] dark:text-[#6EE7B7] -mr-1.5">
                  <BotsModeWatermark />
                </span>
              </button>

              <button
                type="button"
                data-testid="home-pass-play-btn"
                onClick={() => onOpenPassAndPlay(safeName(), chosenAvatarOrUndefined)}
                className="group relative overflow-visible min-h-[64px] sm:min-h-[72px] px-3 sm:px-4 py-3 lobby-card-offline lobby-card-offline-pass lobby-card-hover flex items-center justify-between gap-2 text-left cursor-pointer"
              >
                <CardCornerRivets />
                <MidnightSideEdgeFlares tone="cyan" />

                <div className="relative z-10 flex items-center gap-2.5 sm:gap-3 min-w-0">
                  <span className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-[#E6F4F7] dark:bg-[#162945] border border-[#A7D3DE] dark:border-[#38BDF8]/50 flex items-center justify-center shrink-0 text-[#0E7490] dark:text-[#7DD3FC]">
                    <Users className="w-4 h-4 sm:w-5 sm:h-5" aria-hidden="true" />
                  </span>
                  <span className="font-display font-bold text-[13px] sm:text-base text-[#2B2118] dark:text-[#FFFFFF] leading-tight">
                    Pass &amp; Play
                  </span>
                </div>
                <span className="relative z-10 hidden xs:inline-flex sm:inline-flex text-[#0E7490] dark:text-[#7DD3FC] -mr-1.5">
                  <PassPlayModeWatermark />
                </span>
              </button>
            </div>
          </section>
        </div>
      </main>

      {/* Public Tables Browser Modal (Opened by clicking "Play Online") */}
      {publicBrowserOpen && (
        <div
          id="public-rooms-section"
          data-testid="public-rooms-modal"
          role="dialog"
          aria-modal="true"
          aria-labelledby="public-rooms-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#1B1610]/55 dark:bg-[#050811]/78 backdrop-blur-[3px] safe-modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget) setPublicBrowserOpen(false);
          }}
        >
          <SkeuoPanel
            screws
            data-testid="public-rooms-panel"
            className="w-full max-w-2xl max-h-[88dvh] flex flex-col px-5 sm:px-6 py-5 shadow-[0_22px_50px_rgba(30,22,14,0.34)] dark:shadow-[0_24px_60px_rgba(0,0,0,0.82)]"
          >
            {/* Modal Header */}
            <div className="flex items-center justify-between gap-2.5 shrink-0">
              <h2
                id="public-rooms-modal-title"
                className="font-display text-lg sm:text-xl font-bold text-[#145A38] dark:text-[#FFFFFF] flex items-center gap-2 flex-wrap leading-tight"
              >
                <Globe className="w-5 h-5 text-[#145A38] dark:text-[#4ADE80] shrink-0" aria-hidden="true" />
                <span>Public Rooms</span>
                {hasLoadedRooms && !roomsError && (
                  <span className="text-xs font-sans font-bold text-[#145A38] dark:text-[#4ADE80] tabular-nums">
                    ({openJoinableCount} open)
                  </span>
                )}
              </h2>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => loadPublic({ force: true })}
                  disabled={loadingRooms}
                  aria-label="Refresh public rooms"
                  className="skeuo-btn-silver min-h-[38px] min-w-[38px] rounded-full flex items-center justify-center text-[#2B2118] dark:text-[#E6ECF7] cursor-pointer disabled:opacity-60 shrink-0"
                >
                  <RefreshCw className={`w-4 h-4 ${loadingRooms ? 'animate-spin' : ''}`} />
                </button>
                <button
                  type="button"
                  data-testid="close-public-rooms-btn"
                  onClick={() => setPublicBrowserOpen(false)}
                  aria-label="Close public rooms browser"
                  className="skeuo-btn-silver min-h-[38px] min-w-[38px] rounded-full flex items-center justify-center text-[#2B2118] dark:text-[#E6ECF7] cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            </div>

            {/* Prominent + Create Public Room CTA */}
            <div className="mt-3.5 shrink-0">
              <button
                type="button"
                data-testid="create-public-room-btn"
                onClick={() => {
                  setPublicBrowserOpen(false);
                  onOpenCreateRoom(safeName(), chosenAvatarOrUndefined, 'public');
                }}
                className="w-full min-h-[46px] px-4 py-2 rounded-2xl skeuo-btn-emerald midnight-action-orange font-display font-bold text-sm sm:text-base inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <Plus className="w-4 h-4 sm:w-5 sm:h-5 stroke-[2.75] shrink-0" aria-hidden="true" />
                <span>Create Public Room</span>
              </button>
            </div>

            {/* Capacity & Status Filters */}
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 shrink-0">
              <div
                role="group"
                aria-label="Filter public rooms by player count"
                className="skeuo-segment-track p-1 rounded-xl inline-flex items-center gap-0.5 sm:gap-1 overflow-x-auto no-scrollbar max-w-full"
              >
                {(['all', 2, 3, 4, 5, 6] as const).map((cap) => {
                  const active = capacityFilter === cap;
                  return (
                    <button
                      key={cap}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setCapacityFilter(cap)}
                      className={`min-h-[32px] px-2.5 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer whitespace-nowrap shrink-0 inline-flex items-center gap-1 ${
                        active
                          ? 'skeuo-option-selected'
                          : 'text-[#5C4D3E] dark:text-[#94A3B8] hover:text-[#2B2118] dark:hover:text-[#FFFFFF]'
                      }`}
                    >
                      {active && <Check className="w-3 h-3 stroke-[3] shrink-0" aria-hidden="true" />}
                      <span>{cap === 'all' ? 'All' : `${cap}P`}</span>
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={() => setOpenOnlyFilter((prev) => !prev)}
                aria-pressed={openOnlyFilter}
                className={`min-h-[34px] px-3 py-1 rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 ${
                  openOnlyFilter
                    ? 'skeuo-option-selected'
                    : 'skeuo-btn-ivory text-[#3C3126] dark:text-[#CBD5E1]'
                }`}
              >
                {openOnlyFilter && <Check className="w-3.5 h-3.5 stroke-[3] shrink-0" aria-hidden="true" />}
                <span>{openOnlyFilter ? 'Open Seats Only' : 'All Status'}</span>
              </button>
            </div>

            {publicJoinError && (
              <div
                role="alert"
                className="mt-2.5 rounded-2xl bg-[#FFF0EC] dark:bg-[#3A1916] border border-[#DC8F80] dark:border-[#993B32] px-3.5 py-2.5 text-xs text-[#8E2014] dark:text-[#FCA5A5] flex items-center justify-between gap-2 shrink-0"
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

            {/* Scrollable Public Room List */}
            <div className="mt-3 flex-1 min-h-0 flex flex-col">
              {!hasLoadedRooms && loadingRooms ? (
                <div className="rounded-2xl skeuo-card-inset px-4 py-8 text-center flex-1 flex flex-col items-center justify-center">
                  <RefreshCw className="w-5 h-5 text-[#145A38] dark:text-[#4ADE80] animate-spin mx-auto" />
                  <p className="mt-2 text-sm font-semibold text-[#3C3126] dark:text-[#CBD5E1]">
                    Loading public rooms...
                  </p>
                </div>
              ) : roomsError ? (
                <div
                  role="alert"
                  className="rounded-2xl bg-[#FFF0EC] dark:bg-[#3A1916] border border-[#DC8F80] dark:border-[#993B32] px-4 py-6 text-center space-y-2 flex-1 flex flex-col items-center justify-center"
                >
                  <AlertCircle className="w-5 h-5 text-[#B4281B] dark:text-[#FCA5A5] mx-auto" />
                  <p className="text-sm font-semibold text-[#8E2014] dark:text-[#FCA5A5]">{roomsError}</p>
                  <button
                    type="button"
                    onClick={() => loadPublic({ force: true })}
                    className="min-h-[38px] px-4 py-1.5 rounded-xl skeuo-btn-emerald text-xs font-bold cursor-pointer"
                  >
                    Try Again
                  </button>
                </div>
              ) : filteredPublicRooms.length === 0 ? (
                <div className="rounded-2xl skeuo-card-inset border-dashed px-4 py-6 text-center space-y-1.5 flex-1 flex flex-col items-center justify-center">
                  {publicRooms.length === 0 && !loadingRooms && !roomsError && (
                    <img
                      src="/assets/mascot-public-rooms-donkey.png"
                      alt="Cheerful Last Donkey mascot enjoying coffee with playing cards"
                      data-testid="public-rooms-empty-mascot"
                      className="h-[96px] sm:h-[118px] w-auto mx-auto mb-1 object-contain select-none drop-shadow-[0_6px_12px_rgba(48,34,18,0.16)] dark:drop-shadow-[0_8px_18px_rgba(0,0,0,0.62)]"
                      draggable={false}
                    />
                  )}
                  <p className="text-sm font-bold text-[#2B2118] dark:text-[#FFFFFF]">
                    {publicRooms.length === 0
                      ? 'No public rooms right now'
                      : 'No public rooms match this filter'}
                  </p>
                  <p className="text-xs text-[#5C4D3E] dark:text-[#94A3B8] leading-relaxed">
                    {publicRooms.length === 0 ? (
                      <>
                        Tap <strong className="dark:text-[#FFFFFF]">+ Create Public Room</strong>{' '}
                        above to host a public table.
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
                      className="mt-1 min-h-[36px] px-3.5 py-1 rounded-xl skeuo-btn-ivory text-xs font-bold text-[#2B2118] dark:text-[#EDF2F9] cursor-pointer"
                    >
                      Show All Public Rooms
                    </button>
                  )}
                </div>
              ) : (
                <div
                  data-testid="public-rooms-list"
                  className="space-y-2.5 flex-1 min-h-0 max-h-[54dvh] overflow-y-auto overscroll-contain pr-1 -mr-1 hand-scrollbar"
                >
                  {filteredPublicRooms.map((room) => {
                    const isJoiningThis = joiningRoomCode === room.roomCode;
                    const statusLabel =
                      room.status === 'playing'
                        ? 'In Progress'
                        : room.isFull
                          ? 'Full'
                          : 'Waiting';
                    const statusColorClass =
                      room.status === 'playing'
                        ? 'text-[#7C4E07] bg-[#FFF4DC] border-[#DFC075] dark:text-[#FCD34D] dark:bg-[#342812] dark:border-[#7B5D1F]'
                        : room.isFull
                          ? 'text-[#6E6051] bg-[#EAE0CE] border-[#CFC3AE] dark:text-[#9AA7BD] dark:bg-[#1E2534] dark:border-[#344056]'
                          : 'text-[#154A2C] bg-[#ECF8F0] border-[#8EC8A3] dark:text-[#86EFAC] dark:bg-[#133322] dark:border-[#2A7C4F]';
                    const timerLabel =
                      room.turnTimerSeconds === 0 ? 'Timer Off' : `${room.turnTimerSeconds}s timer`;

                    return (
                      <div
                        key={room.roomCode}
                        className="rounded-2xl skeuo-card-inset p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div className="min-w-0 space-y-1.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-bold text-sm sm:text-base text-[#2B2118] dark:text-[#FFFFFF] truncate max-w-full">
                              {room.tableName}
                            </span>
                            <span className="font-mono text-xs text-[#145A38] dark:text-[#4ADE80] font-bold shrink-0">
                              {room.roomCode}
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded-md border text-[11px] font-bold shrink-0 ${statusColorClass}`}
                            >
                              {statusLabel}
                            </span>
                            {room.isRankedEligible ? (
                              <span
                                data-testid="public-room-ranked-badge"
                                title={room.rankedStatusReason || 'Eligible for competitive leaderboard points'}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-bold shrink-0 text-[#7A5106] bg-[#FFF5D6] border-[#DFB958] dark:text-[#FCD34D] dark:bg-[#33240C] dark:border-[#A1741E]"
                              >
                                <Trophy className="w-3 h-3 shrink-0" aria-hidden="true" />
                                Ranked
                              </span>
                            ) : (
                              <span
                                data-testid="public-room-unranked-badge"
                                title={
                                  room.rankedStatusReason ||
                                  'Unranked table — requires 2+ verified players and no bots'
                                }
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-semibold shrink-0 text-[#6A5D4F] bg-[#EFE8DA] border-[#D3C6B2] dark:text-[#94A3B8] dark:bg-[#1B2230] dark:border-[#303B50]"
                              >
                                Unranked
                              </span>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[#5C4D3E] dark:text-[#94A3B8] tabular-nums">
                            <span className="inline-flex items-center gap-1">
                              {room.aiHostActive ? (
                                <Bot className="w-3.5 h-3.5 text-[#145A38] dark:text-[#4ADE80] shrink-0" />
                              ) : (
                                <User className="w-3.5 h-3.5 text-[#6E6051] dark:text-[#8E9CB4] shrink-0" />
                              )}
                              <span className="truncate max-w-[140px]">Host: {room.hostName}</span>
                            </span>
                            <span aria-hidden="true" className="text-[#B8AA95] dark:text-[#475569]">
                              ·
                            </span>
                            <span>
                              {room.playerCount}/{room.capacity} seated
                              {room.joinable
                                ? ` (${room.availableSeats} ${room.availableSeats === 1 ? 'seat' : 'seats'} open)`
                                : ''}
                            </span>
                          </div>

                          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-[#6E6051] dark:text-[#8A98B0] tabular-nums">
                            <span className="inline-flex items-center gap-1 font-semibold">
                              <Clock className="w-3 h-3 text-[#145A38] dark:text-[#4ADE80]" />
                              {timerLabel}
                            </span>
                            <span aria-hidden="true" className="text-[#B8AA95] dark:text-[#475569]">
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
                          <span className="inline-flex items-center justify-center px-3.5 py-2 rounded-xl skeuo-recessed text-[#6E6051] dark:text-[#8E9CB4] text-xs font-semibold whitespace-nowrap shrink-0">
                            {room.status === 'playing' ? 'In Progress' : 'Room Full'}
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </SkeuoPanel>
        </div>
      )}

      {/* Player Name & Avatar Editor Modal (fallback if onOpenProfile not supplied) */}
      {profileEditorOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="profile-editor-title"
          data-testid="profile-editor-modal"
          className="fixed inset-0 z-50 flex items-center justify-center px-4 pt-[calc(env(safe-area-inset-top,0px)+1rem)] pb-[calc(env(safe-area-inset-bottom,0px)+1rem)] bg-[#1E1914]/45 dark:bg-[#05070B]/75 backdrop-blur-[2px]"
          onClick={(e) => {
            if (e.target === e.currentTarget) closeProfileEditor();
          }}
        >
          <SkeuoPanel
            screws
            className="w-full max-w-md max-h-[88dvh] overflow-y-auto px-5 sm:px-6 pt-5 pb-6 space-y-4 shadow-[0_18px_42px_rgba(30,22,14,0.3)]"
          >
            <div className="flex items-center justify-between gap-2">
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
                  <span className="w-9 h-9 rounded-full skeuo-enamel-badge flex items-center justify-center text-xs font-bold shrink-0">
                    {getInitials(greetingName)}
                  </span>
                )}
                <div className="min-w-0">
                  <h2
                    id="profile-editor-title"
                    className="font-display text-lg font-bold text-[#145A38] dark:text-[#FFFFFF] leading-tight"
                  >
                    Player Name &amp; Avatar
                  </h2>
                  <p className="text-xs text-[#5C4D3E] dark:text-[#94A3B8] truncate">
                    {selectedAvatarProfile ? selectedAvatarProfile.name : 'Auto-assigned character'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={closeProfileEditor}
                aria-label="Close player editor"
                className="skeuo-btn-silver w-9 h-9 rounded-full flex items-center justify-center text-[#2B2118] dark:text-[#E6ECF7] cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="home-nickname"
                className="block text-xs font-bold uppercase tracking-[0.08em] text-[#5C4D3E] dark:text-[#94A3B8]"
              >
                Player Name
              </label>
              <input
                id="home-nickname"
                type="text"
                maxLength={20}
                value={name}
                onChange={(e) => persistName(e.target.value)}
                placeholder="Enter your nickname"
                className="w-full min-h-[46px] px-3.5 rounded-2xl skeuo-input text-sm sm:text-base font-semibold text-[#2B2118] dark:text-[#F4F7FC] placeholder:text-[#8E7F6F] dark:placeholder:text-[#7D8BA3]"
              />
            </div>

            <div className="space-y-1.5">
              <span className="block text-xs font-bold uppercase tracking-[0.08em] text-[#5C4D3E] dark:text-[#94A3B8]">
                Character Avatar
              </span>
              <div className="rounded-2xl skeuo-card-inset p-3">
                <AvatarPicker
                  selectedAvatarId={selectedAvatarId}
                  onSelect={(id) => handleSelectAvatar(id)}
                  allowAuto
                  compact
                />
              </div>
            </div>

            <div className="flex items-center justify-between gap-2.5 pt-1">
              {onOpenProfile ? (
                <button
                  type="button"
                  onClick={() => {
                    closeProfileEditor();
                    onOpenProfile();
                  }}
                  className="min-h-[42px] px-4 py-2 rounded-xl skeuo-btn-ivory text-xs font-bold text-[#2B2118] dark:text-[#EDF2F9] inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <BarChart3 className="w-3.5 h-3.5 text-[#145A38] dark:text-[#4ADE80]" aria-hidden="true" />
                  Full Stats &amp; Profile
                </button>
              ) : (
                <span />
              )}
              <button
                type="button"
                onClick={closeProfileEditor}
                className="min-h-[42px] px-5 py-2 rounded-xl skeuo-btn-emerald midnight-action-orange text-sm font-bold cursor-pointer"
              >
                Done
              </button>
            </div>
          </SkeuoPanel>
        </div>
      )}
    </div>
  );
};
