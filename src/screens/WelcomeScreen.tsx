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
import { PWAInstallButton } from '../components/PWAInstallButton';
import { SkeuoPanel } from '../components/SkeuoUI';
import { DIFFICULTY_META } from '../engine';
import { getBotAvatarById } from '../lib/botAvatars';
import {
  getInlineNavCapacity,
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
  { rank: 'A', suit: '♠', red: false, tilt: '-rotate-[20deg] translate-y-2 sm:translate-y-2.5' },
  { rank: 'K', suit: '♥', red: true, tilt: '-rotate-[7deg] translate-y-0.5' },
  { rank: 'Q', suit: '♣', red: false, tilt: 'rotate-[7deg] translate-y-0.5' },
  { rank: 'J', suit: '♦', red: true, tilt: 'rotate-[20deg] translate-y-2 sm:translate-y-2.5' },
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
  const [isDesktopLayout, setIsDesktopLayout] = useState<boolean>(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
    return window.matchMedia('(min-width: 1024px)').matches;
  });
  const [inlineNavCapacity, setInlineNavCapacity] = useState<number>(() => {
    if (typeof window === 'undefined') return 0;
    return getInlineNavCapacity(window.innerWidth);
  });

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(min-width: 1024px)');
    const update = () => setIsDesktopLayout(mq.matches);
    update();
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', update);
      return () => mq.removeEventListener('change', update);
    }
    mq.addListener(update);
    return () => mq.removeListener(update);
  }, []);

  const selectedAvatarProfile = getBotAvatarById(selectedAvatarId);
  const chosenAvatarOrUndefined = selectedAvatarProfile?.id;

  const menuContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const updateNavCapacity = () => {
      const headerWidth = menuContainerRef.current?.getBoundingClientRect().width;
      setInlineNavCapacity(getInlineNavCapacity(window.innerWidth, headerWidth));
    };
    updateNavCapacity();
    window.addEventListener('resize', updateNavCapacity);
    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined' && menuContainerRef.current) {
      observer = new ResizeObserver(updateNavCapacity);
      observer.observe(menuContainerRef.current);
    }
    return () => {
      window.removeEventListener('resize', updateNavCapacity);
      observer?.disconnect();
    };
  }, []);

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
    if (!menuOpen && !profileEditorOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (menuOpen) setMenuOpen(false);
        if (profileEditorOpen) closeProfileEditor();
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
  }, [menuOpen, profileEditorOpen, closeProfileEditor]);

  const handleSelectAvatar = (nextAvatarId: string) => {
    setSelectedAvatarId(nextAvatarId);
    onSaveAvatarId(nextAvatarId);
  };

  const inFlightRef = useRef(false);
  const mountedRef = useRef(true);
  const publicRoomsSectionRef = useRef<HTMLDivElement | null>(null);
  const highlightTimerRef = useRef<number | null>(null);
  const [highlightPublicRooms, setHighlightPublicRooms] = useState(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (highlightTimerRef.current !== null) {
        window.clearTimeout(highlightTimerRef.current);
      }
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

  const navHandlers: Partial<Record<HomeNavItemId, (() => void) | undefined>> = {
    tutorial: onOpenTutorial ?? onHowToPlay,
    themes: onOpenThemes,
    leaderboard: onOpenLeaderboard,
    rewards: onOpenRewards,
    shop: onOpenShop,
    premium: onOpenPremium,
  };

  const { inlineItems: inlineNavItems, overflowItems: overflowNavItems } = partitionHomeNavItems({
    availableHandlers: navHandlers,
    maxInlineItems: inlineNavCapacity,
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
          'bg-[#E6F3EA] border-[#A7CFAF] text-[#1B5B39] dark:bg-[#143726] dark:border-[#2C7F54] dark:text-[#4ADE80]',
        title: 'text-[#1B4930] dark:text-[#ECF5F0]',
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
      title: 'text-[#231D17] dark:text-[#F2F5FA]',
    };
  };

  const getInlineToneClasses = (tone: HomeNavItemConfig['tone']) => {
    if (tone === 'emerald') {
      return {
        icon: 'text-[#1B5B39] dark:text-[#4ADE80]',
        label: 'text-[#1B4930] dark:text-[#EBF3EE]',
      };
    }
    if (tone === 'gold') {
      return {
        icon: 'text-[#9A6E1C] dark:text-[#F59A42]',
        label: 'text-[#3B2609] dark:text-[#F4E7CF]',
      };
    }
    return {
      icon: 'text-[#6D532B] dark:text-[#B2C0D6]',
      label: 'text-[#231D17] dark:text-[#EDF2F9]',
    };
  };

  const joinByCodeForm = (
    <form onSubmit={handleJoinSubmit} className="space-y-2.5">
      <h2 className="font-display text-base sm:text-lg font-bold text-[#1B4930] dark:text-[#F2F5FA] flex items-center gap-1.5 leading-tight">
        <Lock className="w-4 h-4 text-[#A47A2A] dark:text-[#F38A35] shrink-0" aria-hidden="true" />
        Join by Code
      </h2>

      <div className="flex flex-row max-[319px]:flex-col items-stretch gap-2">
        <input
          type="text"
          maxLength={6}
          value={roomCode}
          onChange={(e) => {
            setRoomCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''));
            if (joinError) setJoinError(null);
          }}
          placeholder="Enter 6-char code"
          aria-label="6-character room code"
          className="min-w-0 flex-1 min-h-[44px] sm:min-h-[46px] px-3.5 rounded-xl skeuo-input font-mono text-sm sm:text-base font-bold tracking-[0.16em] uppercase text-[#231D17] dark:text-[#F4F7FC] placeholder:font-sans placeholder:font-medium placeholder:tracking-normal placeholder:normal-case placeholder:text-xs sm:placeholder:text-sm placeholder:text-[#8E7F6F] dark:placeholder:text-[#7D8BA3]"
        />
        <button
          type="submit"
          className="min-h-[44px] sm:min-h-[46px] px-4 sm:px-5 py-2 rounded-xl skeuo-btn-emerald midnight-action-orange font-bold text-xs sm:text-sm cursor-pointer whitespace-nowrap shrink-0"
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
  );

  return (
    <div className="min-h-dvh skeuo-canvas overflow-x-hidden flex flex-col pl-[env(safe-area-inset-left,0px)] pr-[env(safe-area-inset-right,0px)]">
      {/* Sample 1 Brushed Silver-Linen Top Bar */}
      <header className="w-full max-w-5xl mx-auto px-3 sm:px-6 pt-[calc(env(safe-area-inset-top,0px)+0.5rem)] sm:pt-[calc(env(safe-area-inset-top,0px)+0.75rem)] pb-0.5 relative z-30">
        <div
          ref={menuContainerRef}
          className="skeuo-topbar rounded-[20px] sm:rounded-[22px] px-2.5 sm:px-4 py-1.5 sm:py-2 flex items-center justify-between gap-2 relative"
        >
          {/* Left: Brushed silver hamburger menu button + Personal Greeting */}
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <button
              type="button"
              data-testid="home-menu-button"
              onClick={() => setMenuOpen((prev) => !prev)}
              aria-label="Open menu"
              aria-expanded={menuOpen}
              aria-haspopup="menu"
              title="Menu"
              className="skeuo-btn-silver w-10 h-10 sm:w-11 sm:h-11 rounded-full flex items-center justify-center text-[#2C241B] dark:text-[#E6ECF7] cursor-pointer shrink-0"
            >
              {menuOpen ? (
                <X className="w-4 h-4 sm:w-5 sm:h-5" aria-hidden="true" />
              ) : (
                <Menu className="w-4 h-4 sm:w-5 sm:h-5" aria-hidden="true" />
              )}
            </button>
            <div className="min-w-0">
              <div className="font-display text-base sm:text-xl font-bold text-[#231D17] dark:text-[#F4F7FC] leading-tight truncate">
                Hi, {greetingName}
              </div>
              <div className="flex items-center gap-1.5 text-[11px] sm:text-xs font-medium text-[#645748] dark:text-[#9AA7BD] leading-tight">
                <span
                  aria-hidden="true"
                  className="w-2 h-2 rounded-full bg-[#2E9E5B] dark:bg-[#34D399] shadow-[0_0_5px_rgba(46,158,91,0.55)] dark:shadow-[0_0_7px_rgba(52,211,153,0.75)] shrink-0"
                />
                <span className="truncate">
                  {openJoinableCount > 0 ? `${openJoinableCount} open tables` : 'Ready to play'}
                </span>
              </div>
            </div>
          </div>

          {/* Center: Responsive Inline Header Navigation (rendered only when active items fit on tablet/desktop) */}
          {inlineNavItems.length > 0 && (
            <nav
              aria-label="Home navigation"
              data-testid="home-header-nav"
              className="flex-1 min-w-0 flex items-center justify-center gap-1.5 px-2"
            >
              {inlineNavItems.map((item) => {
                const toneClasses = getInlineToneClasses(item.tone);
                return (
                  <button
                    key={item.id}
                    type="button"
                    data-testid={`header-nav-${item.id}`}
                    onClick={() => {
                      setMenuOpen(false);
                      navHandlers[item.id]?.();
                    }}
                    title={item.menuLabel}
                    className="skeuo-btn-ivory min-h-[36px] px-3.5 py-1.5 rounded-full inline-flex items-center gap-1.5 text-xs font-bold whitespace-nowrap cursor-pointer shrink-0"
                  >
                    {renderNavIcon(item.icon, `w-3.5 h-3.5 shrink-0 ${toneClasses.icon}`)}
                    <span className={toneClasses.label}>{item.shortLabel}</span>
                  </button>
                );
              })}
            </nav>
          )}

          {/* Right: PWA Install (when available) + Enamel Profile & Avatar Editor */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <PWAInstallButton variant="header" />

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
          </div>

          {/* Consolidated Navigation Menu (Overflow Nav Items + Settings & Quick Rules) */}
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
                        <div className="text-[11px] text-[#645748] dark:text-[#9AA7BD] leading-tight mt-0.5">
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
                    <div className="font-display text-sm font-bold text-[#231D17] dark:text-[#F2F5FA] leading-tight">
                      Settings
                    </div>
                    <div className="text-[11px] text-[#645748] dark:text-[#9AA7BD] leading-tight mt-0.5">
                      Timer, sound &amp; controls
                    </div>
                  </div>
                </button>

                <div className="pt-1 mt-1 border-t border-[#E0D5C2] dark:border-[#2B3447]">
                  <button
                    type="button"
                    role="menuitem"
                    data-testid="menu-rules-button"
                    onClick={() => {
                      setMenuOpen(false);
                      onHowToPlay();
                    }}
                    className="w-full px-3 py-2 rounded-xl hover:bg-[#EFE7D8]/70 dark:hover:bg-[#242D3D] text-left flex items-center gap-2.5 text-xs font-semibold text-[#5A4D3F] dark:text-[#A9B5C9] hover:text-[#231D17] dark:hover:text-[#F2F5FA] transition-colors cursor-pointer"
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

      {/* Player Name & Avatar Editor Modal (opened from header profile button) */}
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
                    className="font-display text-lg font-bold text-[#1B4930] dark:text-[#F4F7FC] leading-tight"
                  >
                    Player Name &amp; Avatar
                  </h2>
                  <p className="text-xs text-[#6E6051] dark:text-[#9AA7BD] truncate">
                    {selectedAvatarProfile ? selectedAvatarProfile.name : 'Auto-assigned character'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={closeProfileEditor}
                aria-label="Close player editor"
                className="skeuo-btn-silver w-9 h-9 rounded-full flex items-center justify-center text-[#2C241B] dark:text-[#E6ECF7] cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="home-nickname"
                className="block text-xs font-bold uppercase tracking-[0.08em] text-[#6E6051] dark:text-[#9AA7BD]"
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
                className="w-full min-h-[46px] px-3.5 rounded-2xl skeuo-input text-sm sm:text-base font-semibold text-[#231D17] dark:text-[#F4F7FC] placeholder:text-[#8E7F6F] dark:placeholder:text-[#7D8BA3]"
              />
            </div>

            <div className="space-y-1.5">
              <span className="block text-xs font-bold uppercase tracking-[0.08em] text-[#6E6051] dark:text-[#9AA7BD]">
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
                  className="min-h-[42px] px-4 py-2 rounded-xl skeuo-btn-ivory text-xs font-bold text-[#231D17] dark:text-[#EDF2F9] inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <BarChart3 className="w-3.5 h-3.5 text-[#1B4930] dark:text-[#4ADE80]" aria-hidden="true" />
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

      {/* Standalone Last Donkey Shield Emblem with Fanned Cards & Brushed-Gold Ribbon */}
      <section className="w-full max-w-5xl mx-auto px-4 sm:px-6 pt-1 sm:pt-1.5 pb-2.5 sm:pb-3 flex flex-col items-center text-center">
        <h1 className="sr-only">Last Donkey</h1>

        {/* Four Decorative Fanned Playing Cards Behind the Logo */}
        <div
          aria-hidden="true"
          data-testid="home-brand-cards"
          className="relative z-0 flex items-end justify-center -space-x-1.5 mb-[-18px] sm:mb-[-22px] select-none pointer-events-none"
        >
          {HERO_FAN_CARDS.map((card) => (
            <div
              key={card.rank}
              className={`w-[38px] h-[54px] sm:w-[46px] sm:h-[66px] rounded-[8px] sm:rounded-[9px] bg-gradient-to-b from-[#FFFEFA] via-[#FAF4E8] to-[#EFE5D1] border border-[#CFC0A7] dark:border-[#D4C5AE] shadow-[0_5px_12px_rgba(38,29,18,0.16),inset_0_1px_0_rgba(255,255,255,0.95)] dark:shadow-[0_8px_18px_rgba(0,0,0,0.58)] flex flex-col items-start justify-start pt-1 pl-1 sm:pt-1.5 sm:pl-1.5 ${card.tilt}`}
            >
              <span
                className={`font-display text-[13px] sm:text-[15px] font-bold leading-none ${
                  card.red ? 'text-[#C62828]' : 'text-[#211C16]'
                }`}
              >
                {card.rank}
              </span>
              <span
                className={`text-[13px] sm:text-[15px] leading-none mt-0.5 ${
                  card.red ? 'text-[#C62828]' : 'text-[#211C16]'
                }`}
              >
                {card.suit}
              </span>
            </div>
          ))}
        </div>

        {/* Standalone Transparent Official Last Donkey Shield Logo */}
        <div
          data-testid="home-brand-logo"
          className="relative z-10 w-[114px] h-[114px] sm:w-[136px] sm:h-[136px] flex items-center justify-center select-none"
        >
          <img
            src="/logo-home.png"
            alt="Last Donkey"
            className="w-full h-full object-contain select-none drop-shadow-[0_10px_18px_rgba(40,28,14,0.32)] dark:drop-shadow-[0_12px_24px_rgba(0,0,0,0.72)]"
            draggable={false}
          />
        </div>

        {/* Brushed-Gold Swallowtail Ribbon Banner Beneath the Logo */}
        <div
          data-testid="home-gold-ribbon"
          className="relative z-20 -mt-1 sm:-mt-1.5 inline-flex items-center justify-center max-w-full select-none"
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 26 24"
            className="w-[20px] h-[19px] sm:w-[25px] sm:h-[23px] -mr-[5px] translate-y-[2.5px] drop-shadow-[0_2px_3px_rgba(58,40,14,0.24)] dark:drop-shadow-[0_3px_5px_rgba(0,0,0,0.65)] shrink-0"
          >
            <defs>
              <linearGradient id="homeGoldRibbonLeft" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="#dfb960" />
                <stop offset="55%" stopColor="#bd9137" />
                <stop offset="100%" stopColor="#8d661c" />
              </linearGradient>
            </defs>
            <path
              d="M25 2H2L9.5 12L2 22H25V2Z"
              fill="url(#homeGoldRibbonLeft)"
              stroke="#8B651D"
              strokeWidth="1"
              strokeLinejoin="round"
            />
            <path d="M25 2L19 5.5V22H25V2Z" fill="rgba(72,48,10,0.34)" />
          </svg>

          <div className="relative z-10 skeuo-gold-ribbon px-3 sm:px-4.5 h-[22px] sm:h-[25px] rounded-[5px] flex items-center justify-center">
            <p className="text-[9.5px] sm:text-[11px] font-extrabold uppercase tracking-[0.13em] sm:tracking-[0.17em] text-[#3B2609] leading-none whitespace-nowrap [text-shadow:0_1px_0_rgba(255,248,220,0.68)]">
              CLASSIC CARD GAME · RANG VAPAS
            </p>
          </div>

          <svg
            aria-hidden="true"
            viewBox="0 0 26 24"
            className="w-[20px] h-[19px] sm:w-[25px] sm:h-[23px] -ml-[5px] translate-y-[2.5px] drop-shadow-[0_2px_3px_rgba(58,40,14,0.24)] dark:drop-shadow-[0_3px_5px_rgba(0,0,0,0.65)] shrink-0"
          >
            <defs>
              <linearGradient id="homeGoldRibbonRight" x1="1" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#dfb960" />
                <stop offset="55%" stopColor="#bd9137" />
                <stop offset="100%" stopColor="#8d661c" />
              </linearGradient>
            </defs>
            <path
              d="M1 2H24L16.5 12L24 22H1V2Z"
              fill="url(#homeGoldRibbonRight)"
              stroke="#8B651D"
              strokeWidth="1"
              strokeLinejoin="round"
            />
            <path d="M1 2L7 5.5V22H1V2Z" fill="rgba(72,48,10,0.34)" />
          </svg>
        </div>
      </section>

      {/* Main Responsive Content */}
      <main className="flex-1 w-full max-w-5xl mx-auto px-3 sm:px-6 pb-[calc(env(safe-area-inset-bottom,0px)+1rem)] sm:pb-[calc(env(safe-area-inset-bottom,0px)+1.25rem)]">
        {/* Rejoin Previous Room Banner */}
        {rejoinableRoom && onRejoinRoom && (
          <SkeuoPanel
            aria-label="Rejoin previous room"
            data-testid="rejoin-room-banner"
            className="max-w-xl mx-auto lg:max-w-none mb-3 sm:mb-4 p-3.5 sm:p-4 border-[#D6B159] dark:border-[#9B7228] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3"
          >
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1 rounded-full bg-[#1E6B42] text-[#F4FBF6] px-2.5 py-0.5 text-[11px] font-bold shadow-xs">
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
              <h2 className="font-display text-base sm:text-lg font-bold text-[#231D17] dark:text-[#F4F7FC] leading-snug">
                Return to {rejoinableRoom.tableName}
              </h2>
              <p className="text-xs sm:text-sm text-[#5C4F41] dark:text-[#A6B3C8] tabular-nums">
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
                    className="min-h-[44px] px-3 py-2 rounded-xl skeuo-btn-ivory text-[#231D17] dark:text-[#EDF2F9] text-xs font-semibold cursor-pointer whitespace-nowrap"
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
            className="max-w-xl mx-auto lg:max-w-none mb-3 sm:mb-4 p-3.5 sm:p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3"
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
                <h2 className="font-display text-base sm:text-lg font-bold text-[#1B4930] dark:text-[#F4F7FC] leading-snug">
                  New to Last Donkey?
                </h2>
                <p className="mt-0.5 text-xs sm:text-sm text-[#5A4D3F] dark:text-[#A6B3C8] leading-relaxed">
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
          <div className="max-w-xl mx-auto lg:max-w-none mb-3 sm:mb-4 space-y-2">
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

        <div
          data-testid="home-main-panels-grid"
          className="grid grid-cols-1 lg:grid-cols-2 gap-3 lg:gap-5 items-start lg:items-stretch"
        >
          {/* Left Column — Four Gameplay Modes (+ Join by Code merged at bottom on desktop, separate panel on mobile) */}
          <div
            data-testid="home-gameplay-column"
            className="w-full max-w-lg mx-auto lg:max-w-none min-w-0 flex flex-col gap-3"
          >
            <SkeuoPanel
              screws
              data-testid="home-gameplay-panel"
              className="px-5 py-5 lg:flex-1 lg:flex lg:flex-col"
            >
              <div className="space-y-2.5 lg:space-y-3">
                {/* Primary Emerald CTA — Scrolls directly to Public Rooms */}
                <button
                  type="button"
                  data-testid="home-play-online-btn"
                  onClick={() => {
                    publicRoomsSectionRef.current?.scrollIntoView({
                      behavior: 'smooth',
                      block: 'start',
                    });
                    setHighlightPublicRooms(true);
                    if (highlightTimerRef.current !== null) {
                      window.clearTimeout(highlightTimerRef.current);
                    }
                    highlightTimerRef.current = window.setTimeout(() => {
                      setHighlightPublicRooms(false);
                    }, 1200);
                    void loadPublic();
                  }}
                  className="w-full min-h-[60px] sm:min-h-[64px] px-4 sm:px-5 py-2.5 rounded-[16px] sm:rounded-[18px] skeuo-btn-emerald midnight-play-online text-left flex items-center justify-between gap-3 cursor-pointer"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="w-9 h-9 sm:w-10 sm:h-10 rounded-full bg-white/14 dark:bg-[#22C55E] border border-white/25 dark:border-[#86EFAC]/55 flex items-center justify-center shrink-0 shadow-inner dark:shadow-[0_0_14px_rgba(34,197,94,0.55)]">
                      <Play className="w-4 h-4 sm:w-5 sm:h-5 fill-current text-[#F8FFF9] ml-0.5" aria-hidden="true" />
                    </span>
                    <div className="min-w-0">
                      <div className="font-display text-lg sm:text-xl font-bold text-[#F9FFF9] leading-tight">
                        Play Online
                      </div>
                      <div className="text-xs text-[#E2F6EA] dark:text-[#C8F3DC] leading-snug mt-0.5">
                        Browse, join or host public tables
                      </div>
                    </div>
                  </div>
                  <ChevronRight className="w-5 h-5 text-[#E2F6EA] dark:text-[#86EFAC] shrink-0" aria-hidden="true" />
                </button>

                {/* Secondary CTA — Private Games with Friends (Classic Ivory / Midnight Warm-Bronze / Legacy Forest-Green) */}
                <button
                  type="button"
                  data-testid="home-play-with-friends-btn"
                  onClick={() => onOpenCreateRoom(safeName(), chosenAvatarOrUndefined, 'private')}
                  className="w-full min-h-[56px] sm:min-h-[60px] px-4 sm:px-5 py-2.5 rounded-[16px] sm:rounded-[18px] skeuo-btn-ivory midnight-friends-btn text-left flex items-center justify-between gap-3 cursor-pointer"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="w-9 h-9 sm:w-10 sm:h-10 rounded-full bg-[#E8DBC5] dark:bg-[#492D19] border border-[#BFA988] dark:border-[#945B2D] flex items-center justify-center shrink-0 shadow-inner text-[#4A3416] dark:text-[#F5923E]">
                      <Users className="w-4 h-4 sm:w-5 sm:h-5" aria-hidden="true" />
                    </span>
                    <div className="min-w-0">
                      <div className="font-display text-lg sm:text-xl font-bold text-[#1F1914] dark:text-[#F4F7FC] leading-tight">
                        Play with Friends
                      </div>
                      <div className="text-xs text-[#4E4235] dark:text-[#CBD5E1] leading-snug mt-0.5">
                        Create a private room and invite
                      </div>
                    </div>
                  </div>
                  <ChevronRight className="w-5 h-5 text-[#4E4235] dark:text-[#CBD5E1] shrink-0" aria-hidden="true" />
                </button>

                {/* 2-Column Tactile Modes — Practice vs Bots & Pass & Play */}
                <div className="grid grid-cols-2 gap-2.5 lg:gap-3">
                  <button
                    type="button"
                    onClick={() => onOpenPractice(safeName(), chosenAvatarOrUndefined)}
                    className="min-h-[48px] sm:min-h-[52px] px-2.5 sm:px-3.5 py-2 rounded-[15px] sm:rounded-[16px] skeuo-btn-ivory font-display font-bold text-[13px] sm:text-base text-[#231D17] dark:text-[#EDF2F9] flex items-center justify-center gap-1.5 sm:gap-2 cursor-pointer"
                  >
                    <Bot className="w-4 h-4 sm:w-5 sm:h-5 text-[#5A421E] dark:text-[#4ADE80] shrink-0" aria-hidden="true" />
                    <span className="whitespace-nowrap">Practice vs Bots</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onOpenPassAndPlay(safeName(), chosenAvatarOrUndefined)}
                    className="min-h-[48px] sm:min-h-[52px] px-2.5 sm:px-3.5 py-2 rounded-[15px] sm:rounded-[16px] skeuo-btn-ivory font-display font-bold text-[13px] sm:text-base text-[#231D17] dark:text-[#EDF2F9] flex items-center justify-center gap-1.5 sm:gap-2 cursor-pointer"
                  >
                    <Users className="w-4 h-4 sm:w-5 sm:h-5 text-[#5A421E] dark:text-[#9EB0CA] shrink-0" aria-hidden="true" />
                    <span className="whitespace-nowrap">Pass &amp; Play</span>
                  </button>
                </div>
              </div>

              {/* Desktop-only merged Join by Code section anchored toward the bottom */}
              {isDesktopLayout && (
                <div
                  data-testid="desktop-merged-join-by-code"
                  className="mt-4 lg:mt-auto pt-4 border-t border-[#D8CBB5]/85 dark:border-[#2B3548] shadow-[inset_0_1px_0_rgba(255,255,255,0.75)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]"
                >
                  {joinByCodeForm}
                </div>
              )}
            </SkeuoPanel>

            {/* Mobile-only separate Join by Room Code Panel */}
            {!isDesktopLayout && (
              <SkeuoPanel screws className="px-5 py-[18px]">
                {joinByCodeForm}
              </SkeuoPanel>
            )}
          </div>

          {/* Right Column — Public Rooms Discovery */}
          <div
            id="public-rooms-section"
            ref={publicRoomsSectionRef}
            data-testid="public-rooms-section"
            className="w-full max-w-lg mx-auto lg:max-w-none min-w-0 flex flex-col scroll-mt-4"
          >
            <SkeuoPanel
              screws
              data-testid="public-rooms-panel"
              className={`px-5 py-[18px] lg:py-5 lg:flex-1 lg:flex lg:flex-col min-h-0 transition-shadow duration-300 ${
                highlightPublicRooms
                  ? 'ring-2 ring-[#1E6B42] dark:ring-[#34D399] shadow-[0_0_0_4px_rgba(30,107,66,0.18)] dark:shadow-[0_0_0_4px_rgba(52,211,153,0.22)]'
                  : ''
              }`}
            >
              <div className="flex items-center justify-between gap-2.5">
                <h2 className="font-display text-lg sm:text-xl font-bold text-[#1B4930] dark:text-[#F4F7FC] flex items-center gap-2 flex-wrap leading-tight">
                  <Globe className="w-4 h-4 sm:w-5 sm:h-5 text-[#1E6B42] dark:text-[#F38A35] shrink-0" aria-hidden="true" />
                  <span>Public Rooms</span>
                  {hasLoadedRooms && !roomsError && (
                    <span className="text-xs font-sans font-bold text-[#1E6B42] dark:text-[#4ADE80] tabular-nums">
                      ({openJoinableCount} open)
                    </span>
                  )}
                </h2>
                <button
                  type="button"
                  onClick={() => loadPublic({ force: true })}
                  disabled={loadingRooms}
                  aria-label="Refresh public rooms"
                  className="skeuo-btn-silver min-h-[38px] min-w-[38px] rounded-full flex items-center justify-center text-[#2C241B] dark:text-[#E6ECF7] cursor-pointer disabled:opacity-60 shrink-0"
                >
                  <RefreshCw className={`w-4 h-4 ${loadingRooms ? 'animate-spin' : ''}`} />
                </button>
              </div>

              {/* Prominent + Create Public Room CTA — always accessible even when no rooms exist */}
              <div className="mt-3">
                <button
                  type="button"
                  data-testid="create-public-room-btn"
                  onClick={() => onOpenCreateRoom(safeName(), chosenAvatarOrUndefined, 'public')}
                  className="w-full min-h-[46px] px-4 py-2 rounded-2xl skeuo-btn-emerald midnight-action-orange font-display font-bold text-sm sm:text-base inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Plus className="w-4 h-4 sm:w-5 sm:h-5 stroke-[2.75] shrink-0" aria-hidden="true" />
                  <span>Create Public Room</span>
                </button>
              </div>

              {/* Room Capacity & Availability Tactile Filter Bar */}
              <div className="mt-2.5 sm:mt-3 flex flex-wrap items-center justify-between gap-2">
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
                            : 'text-[#5A4D3F] dark:text-[#98A6BD] hover:text-[#231D17] dark:hover:text-[#F2F5FA]'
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
                  className="mt-2.5 rounded-2xl bg-[#FFF0EC] dark:bg-[#3A1916] border border-[#DC8F80] dark:border-[#993B32] px-3.5 py-2.5 text-xs text-[#8E2014] dark:text-[#FCA5A5] flex items-center justify-between gap-2"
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
              <div className="mt-2.5 sm:mt-3 lg:flex-1 lg:flex lg:flex-col min-h-0">
                {!hasLoadedRooms && loadingRooms ? (
                  <div className="rounded-2xl skeuo-card-inset px-4 py-5 text-center lg:flex-1 lg:flex lg:flex-col lg:items-center lg:justify-center">
                    <RefreshCw className="w-5 h-5 text-[#1E6B42] dark:text-[#4ADE80] animate-spin mx-auto" />
                    <p className="mt-2 text-sm font-semibold text-[#3C3126] dark:text-[#CBD5E1]">
                      Loading public rooms...
                    </p>
                  </div>
                ) : roomsError ? (
                  <div
                    role="alert"
                    className="rounded-2xl bg-[#FFF0EC] dark:bg-[#3A1916] border border-[#DC8F80] dark:border-[#993B32] px-4 py-5 text-center space-y-2 lg:flex-1 lg:flex lg:flex-col lg:items-center lg:justify-center"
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
                  <div className="rounded-2xl skeuo-card-inset border-dashed px-4 py-4 sm:py-5 text-center space-y-1.5 lg:flex-1 lg:flex lg:flex-col lg:items-center lg:justify-center">
                    {publicRooms.length === 0 && !loadingRooms && !roomsError && (
                      <img
                        src="/assets/mascot-public-rooms-donkey.png"
                        alt="Cheerful Last Donkey mascot enjoying coffee with playing cards"
                        data-testid="public-rooms-empty-mascot"
                        className="h-[82px] sm:h-[112px] w-auto mx-auto mb-1 object-contain select-none drop-shadow-[0_6px_12px_rgba(48,34,18,0.16)] dark:drop-shadow-[0_8px_18px_rgba(0,0,0,0.62)]"
                        draggable={false}
                      />
                    )}
                    <p className="text-sm font-bold text-[#2D251C] dark:text-[#F2F5FA]">
                      {publicRooms.length === 0
                        ? 'No public rooms right now'
                        : 'No public rooms match this filter'}
                    </p>
                    <p className="text-xs text-[#6E6051] dark:text-[#9AA7BD] leading-relaxed">
                      {publicRooms.length === 0 ? (
                        <>
                          Tap <strong className="dark:text-[#F2F5FA]">+ Create Public Room</strong>{' '}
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
                        className="mt-1 min-h-[36px] px-3.5 py-1 rounded-xl skeuo-btn-ivory text-xs font-bold text-[#231D17] dark:text-[#EDF2F9] cursor-pointer"
                      >
                        Show All Public Rooms
                      </button>
                    )}
                  </div>
                ) : (
                  <div
                    data-testid="public-rooms-list"
                    className="space-y-2 lg:flex-1 lg:min-h-0 max-h-[60dvh] lg:max-h-[clamp(15rem,36dvh,22rem)] overflow-y-auto overscroll-contain pr-1 -mr-1"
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
                            <span className="font-bold text-sm sm:text-base text-[#231D17] dark:text-[#F4F7FC] truncate max-w-full">
                              {room.tableName}
                            </span>
                            <span className="font-mono text-xs text-[#1B5B39] dark:text-[#4ADE80] font-bold shrink-0">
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
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-semibold shrink-0 text-[#6A5D4F] bg-[#EFE8DA] border-[#D3C6B2] dark:text-[#9AA7BD] dark:bg-[#1B2230] dark:border-[#303B50]"
                              >
                                Unranked
                              </span>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[#5A4D3F] dark:text-[#A4B1C6] tabular-nums">
                            <span className="inline-flex items-center gap-1">
                              {room.aiHostActive ? (
                                <Bot className="w-3.5 h-3.5 text-[#1E6B42] dark:text-[#4ADE80] shrink-0" />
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
                              <Clock className="w-3 h-3 text-[#1E6B42] dark:text-[#4ADE80]" />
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
        </div>
      </main>
    </div>
  );
};
