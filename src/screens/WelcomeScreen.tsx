import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  BarChart3,
  Bell,
  BookOpen,
  Bot,
  ChevronRight,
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
  RotateCcw,
  Settings,
  ShieldCheck,
  ShoppingBag,
  Trophy,
  Users,
  X,
} from 'lucide-react';
import { AvatarPicker } from '../components/AvatarPicker';
import { PlayerAvatar } from '../components/BotAvatar';
import { isSafeAvatarImageSrc } from '../lib/customAvatar';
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
import { getBotAvatarById } from '../lib/botAvatars';
import {
  partitionHomeNavItems,
  type HomeNavIconKey,
  type HomeNavItemConfig,
  type HomeNavItemId,
} from '../lib/homeNavigation';
import { fetchPublicRoomsResult, validateRoomInvite } from '../lib/multiplayerClient';
import { useViewportOrientation } from '../lib/useViewportOrientation';
import type { PublicRoomSummary, RejoinableRoomSummary, RoomVisibility } from '../server/roomTypes';

interface WelcomeScreenProps {
  initialPlayerName: string;
  initialAvatarId: string;
  initialCustomAvatarUrl?: string;
  incomingInvite: { roomCode: string; inviteToken?: string } | null;
  onClearIncomingInvite: () => void;
  onSavePlayerName: (name: string) => void;
  onCommitPlayerName?: (name: string) => void;
  onSaveAvatarId: (avatarId: string) => void;
  onSaveCustomAvatarUrl?: (customAvatarUrl: string) => void;
  onOpenPublicRooms: (playerName: string, avatarId?: string) => void;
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
  unreadNotificationsCount?: number;
  onOpenNotifications?: () => void;
  isAdmin?: boolean;
  onOpenAdminDashboard?: () => void;
  externalError?: string | null;
  onDismissError?: () => void;
}

const HERO_FAN_CARDS = [
  { rank: 'A', suit: '♠', red: false, tilt: '-rotate-[21deg] translate-y-2.5 sm:translate-y-3' },
  { rank: 'K', suit: '♥', red: true, tilt: '-rotate-[7deg] translate-y-0.5' },
  { rank: 'Q', suit: '♣', red: false, tilt: 'rotate-[7deg] translate-y-0.5' },
  { rank: 'J', suit: '♦', red: true, tilt: 'rotate-[21deg] translate-y-2.5 sm:translate-y-3' },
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
  initialCustomAvatarUrl = '',
  incomingInvite,
  onClearIncomingInvite,
  onSavePlayerName,
  onCommitPlayerName,
  onSaveAvatarId,
  onSaveCustomAvatarUrl,
  onOpenPublicRooms,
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
  unreadNotificationsCount = 0,
  onOpenNotifications,
  isAdmin = false,
  onOpenAdminDashboard,
  externalError,
  onDismissError,
}) => {
  const normalizeEditablePlayerName = (raw: string): string =>
    raw.trim().toLowerCase() === 'guest player' ? '' : raw;
  const hasEditedNameRef = useRef(false);
  const [name, setName] = useState(() => normalizeEditablePlayerName(initialPlayerName));
  const [selectedAvatarId, setSelectedAvatarId] = useState(initialAvatarId);
  const [customAvatarUrl, setCustomAvatarUrl] = useState(initialCustomAvatarUrl);
  const [menuOpen, setMenuOpen] = useState(false);
  const [profileEditorOpen, setProfileEditorOpen] = useState(false);
  const [roomCode, setRoomCode] = useState(incomingInvite?.roomCode ?? '');
  const [joinError, setJoinError] = useState<string | null>(null);
  const [inviteInfo, setInviteInfo] = useState<string | null>(null);
  const [publicRooms, setPublicRooms] = useState<PublicRoomSummary[]>([]);
  const [hasLoadedRooms, setHasLoadedRooms] = useState(false);
  const [roomsError, setRoomsError] = useState<string | null>(null);
  const [confirmLeaveRejoin, setConfirmLeaveRejoin] = useState(false);
  const [isMobileInputFocused, setIsMobileInputFocused] = useState(false);
  const [keyboardLockedPortrait, setKeyboardLockedPortrait] = useState(false);

  const viewport = useViewportOrientation();
  const selectedAvatarProfile = getBotAvatarById(selectedAvatarId);
  const chosenAvatarOrUndefined = selectedAvatarProfile?.id;

  const homeRootRef = useRef<HTMLDivElement | null>(null);
  const menuContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setSelectedAvatarId(initialAvatarId);
  }, [initialAvatarId]);

  useEffect(() => {
    setCustomAvatarUrl(initialCustomAvatarUrl);
  }, [initialCustomAvatarUrl]);

  useEffect(() => {
    if (!hasEditedNameRef.current && !name) {
      const candidate = normalizeEditablePlayerName(initialPlayerName);
      if (candidate) setName(candidate);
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

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    const rootEl = homeRootRef.current;
    if (!rootEl) return;

    let focusOutTimer: number | null = null;

    const isEditableTarget = (target: EventTarget | null): boolean =>
      target instanceof HTMLInputElement ||
      target instanceof HTMLTextAreaElement ||
      target instanceof HTMLSelectElement;

    const handleFocusIn = (e: FocusEvent) => {
      if (focusOutTimer !== null) {
        window.clearTimeout(focusOutTimer);
        focusOutTimer = null;
      }
      if (viewport.isDesktop || !isEditableTarget(e.target)) return;
      if (!viewport.isLandscape) {
        setKeyboardLockedPortrait(true);
      }
      setIsMobileInputFocused(true);
    };

    const handleFocusOut = () => {
      if (focusOutTimer !== null) {
        window.clearTimeout(focusOutTimer);
      }
      focusOutTimer = window.setTimeout(() => {
        const active = document.activeElement;
        const stillFocused =
          Boolean(rootEl.contains(active)) && isEditableTarget(active);
        if (!stillFocused) {
          setIsMobileInputFocused(false);
        }
      }, 90);
    };

    rootEl.addEventListener('focusin', handleFocusIn);
    rootEl.addEventListener('focusout', handleFocusOut);
    return () => {
      if (focusOutTimer !== null) {
        window.clearTimeout(focusOutTimer);
      }
      rootEl.removeEventListener('focusin', handleFocusIn);
      rootEl.removeEventListener('focusout', handleFocusOut);
    };
  }, [viewport.isDesktop, viewport.isLandscape]);

  const homeKeyboardOpen =
    viewport.keyboardOpen || (!viewport.isDesktop && isMobileInputFocused);

  useEffect(() => {
    if (!homeKeyboardOpen && keyboardLockedPortrait) {
      setKeyboardLockedPortrait(false);
    }
  }, [homeKeyboardOpen, keyboardLockedPortrait]);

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
    const result = await fetchPublicRoomsResult();
    inFlightRef.current = false;
    if (!mountedRef.current) return;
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
    hasEditedNameRef.current = true;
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

  const openJoinableCount = publicRooms.filter((r) => r.joinable).length;
  const liveSeatedPlayers = publicRooms.reduce((sum, room) => sum + (room.playerCount || 0), 0);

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

  const hasTopHomeBanner = Boolean(
    (rejoinableRoom && onRejoinRoom) ||
      (showLearnToPlayPrompt && !incomingInvite && onAcceptLearnToPlay && onSkipLearnToPlay) ||
      externalError ||
      inviteInfo
  );

  return (
    <div
      ref={homeRootRef}
      data-keyboard-open={homeKeyboardOpen ? 'true' : 'false'}
      data-keyboard-locked-portrait={homeKeyboardOpen && keyboardLockedPortrait ? 'true' : 'false'}
      data-has-banner={hasTopHomeBanner ? 'true' : 'false'}
      className="lobby-home-root relative min-h-dvh skeuo-canvas overflow-x-hidden flex flex-col pl-[env(safe-area-inset-left,0px)] pr-[env(safe-area-inset-right,0px)]"
    >
      {/* Classic 1px Double-Line Gold Viewport Frame with Vintage Corner Flourishes */}
      <ClassicViewportFrame />

      {/* Midnight Multi-Layered Ambient Radial Light Orbs (z-index: 0, pointer-events: none) */}
      <div
        aria-hidden="true"
        data-testid="midnight-ambient-orbs"
        className="midnight-only midnight-ambient-orbs"
      />

      {/* Clean Floating Pill Top Navigation Bar (Desktop & Mobile) */}
      <header className="lobby-home-header w-full max-w-[1280px] mx-auto px-4 sm:px-7 pt-[calc(env(safe-area-inset-top,0px)+0.8rem)] sm:pt-[calc(env(safe-area-inset-top,0px)+1.15rem)] pb-1 relative z-30">
        <div
          ref={menuContainerRef}
          data-testid="home-top-navbar"
          className="skeuo-topbar midnight-specular-rim px-3.5 sm:px-5 py-2 sm:py-2.5 flex items-center justify-between gap-3 relative"
        >
          {/* Left: Hamburger Button + Greeting + Live Ready Status */}
          <div className="flex items-center gap-3 sm:gap-3.5 min-w-0">
            <button
              type="button"
              data-testid="home-menu-button"
              onClick={() => setMenuOpen((prev) => !prev)}
              aria-label="Open menu"
              aria-expanded={menuOpen}
              aria-haspopup="menu"
              title="Menu"
              className="lobby-home-menu-btn skeuo-btn-silver w-10 h-10 sm:w-11 sm:h-11 rounded-full flex items-center justify-center text-[#2B2118] dark:text-[#E6ECF7] cursor-pointer shrink-0"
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

          {/* Right: Notification Bell beside Circular Gold-Rimmed Profile Avatar Badge */}
          <div className="flex items-center gap-2 shrink-0">
            {onOpenNotifications && (
              <button
                type="button"
                data-testid="open-notifications-button"
                onClick={() => {
                  setMenuOpen(false);
                  onOpenNotifications();
                }}
                aria-label={
                  unreadNotificationsCount > 0
                    ? `Notifications (${unreadNotificationsCount} unread)`
                    : 'Notifications'
                }
                title="Notifications"
                className="relative skeuo-btn-silver w-10 h-10 sm:w-11 sm:h-11 rounded-full flex items-center justify-center text-[#2B2118] dark:text-[#E6ECF7] cursor-pointer shrink-0"
              >
                <Bell className="w-4 h-4 sm:w-[19px] sm:h-[19px]" aria-hidden="true" />
                {unreadNotificationsCount > 0 && (
                  <span
                    data-testid="home-notifications-badge"
                    className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-[#C83226] text-[#FFFFFF] border border-[#FFFFFF] dark:border-[#0F172A] text-[10px] font-extrabold leading-none flex items-center justify-center tabular-nums shadow-xs"
                  >
                    {unreadNotificationsCount > 99 ? '99+' : unreadNotificationsCount}
                  </span>
                )}
              </button>
            )}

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
              className="lobby-home-avatar-badge skeuo-enamel-badge w-10 h-10 sm:w-11 sm:h-11 rounded-full flex items-center justify-center font-display font-bold text-xs sm:text-sm tracking-wide cursor-pointer shrink-0 overflow-hidden"
            >
              {isSafeAvatarImageSrc(customAvatarUrl) ? (
                <img
                  src={customAvatarUrl}
                  alt="Your avatar"
                  className="w-full h-full object-cover object-center"
                />
              ) : (
                getInitials(greetingName)
              )}
            </button>
          </div>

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

                {isAdmin && onOpenAdminDashboard && (
                  <button
                    type="button"
                    role="menuitem"
                    data-testid="menu-admin-dashboard-button"
                    onClick={() => {
                      setMenuOpen(false);
                      onOpenAdminDashboard();
                    }}
                    className="w-full px-3 py-2.5 rounded-xl skeuo-btn-ivory text-left flex items-center gap-3 cursor-pointer"
                  >
                    <span className="w-9 h-9 rounded-full bg-[#E6F3EA] dark:bg-[#143726] border border-[#A7CFAF] dark:border-[#2C7F54] flex items-center justify-center text-[#17613D] dark:text-[#4ADE80] shrink-0">
                      <ShieldCheck className="w-4 h-4" aria-hidden="true" />
                    </span>
                    <div className="min-w-0">
                      <div className="font-display text-sm font-bold text-[#17613D] dark:text-[#ECF5F0] leading-tight">
                        Admin Dashboard
                      </div>
                      <div className="text-[11px] text-[#5C4D3E] dark:text-[#94A3B8] leading-tight mt-0.5">
                        Metrics &amp; announcements
                      </div>
                    </div>
                  </button>
                )}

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

      {/* Main Responsive Home Lobby — Desktop & Mobile Landscape 2-Col Split, Mobile Portrait Stack */}
      <main className="lobby-home-main relative z-10 flex-1 w-full max-w-[1280px] mx-auto px-4 sm:px-7 pt-1 sm:pt-2 min-[920px]:py-4 pb-[calc(env(safe-area-inset-bottom,0px)+1rem)] flex flex-col justify-center overflow-visible">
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

        {/* Primary 2-Column Split (Desktop >= 920px & Mobile Landscape: Hero Left / Actions Right) & Mobile Portrait Stack */}
        <div data-testid="home-lobby-split" className="lobby-split-grid overflow-visible">
          {/* Left Column (Desktop & Mobile Landscape) / Top Center (Mobile Portrait): Hero Branding Section */}
          <section
            data-testid="home-hero-section"
            className="lobby-hero-section relative py-0.5 sm:py-1 min-[920px]:py-2 flex flex-col items-center justify-center text-center"
          >
            <h1 className="sr-only">Last Donkey — Classic Card Game · Rang Vapas</h1>

            <HeroBrandingDecor />

            {/* Four Fanned Playing Cards Behind Mascot Emblem */}
            <div
              aria-hidden="true"
              data-testid="home-brand-cards"
              className="lobby-hero-cards relative z-10 flex items-end justify-center -space-x-3 mb-[-34px] sm:mb-[-38px] min-[920px]:mb-[-46px] select-none pointer-events-none"
            >
              {HERO_FAN_CARDS.map((card) => (
                <div
                  key={card.rank}
                  className={`lobby-hero-card relative overflow-hidden w-[62px] h-[86px] sm:w-[70px] sm:h-[98px] min-[920px]:w-[82px] min-[920px]:h-[114px] xl:w-[90px] xl:h-[124px] rounded-[9px] sm:rounded-[11px] bg-gradient-to-b from-[#FFFFFF] via-[#FAF4E8] to-[#EFE5D1] border border-[#D4C3A3] dark:border-[#E5D7BC] shadow-[0_8px_16px_rgba(38,29,18,0.22),inset_0_1px_0_rgba(255,255,255,0.96)] dark:shadow-[0_12px_24px_rgba(0,0,0,0.68),0_0_14px_rgba(246,190,82,0.14)] flex flex-col items-start justify-start pt-1.5 pl-1.5 sm:pt-2 sm:pl-2 ${card.tilt}`}
                >
                  <span
                    className={`font-display text-[16px] sm:text-[18px] min-[920px]:text-[22px] font-bold leading-none ${
                      card.red ? 'text-[#C62828]' : 'text-[#1E1914]'
                    }`}
                  >
                    {card.rank}
                  </span>
                  <span
                    className={`text-[15px] sm:text-[17px] min-[920px]:text-[21px] leading-none mt-0.5 ${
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
              className="lobby-hero-mascot relative z-20 w-[184px] h-[184px] sm:w-[202px] sm:h-[202px] min-[920px]:w-[244px] min-[920px]:h-[244px] xl:w-[264px] xl:h-[264px] flex items-center justify-center select-none"
            >
              <img
                src="/logo-home.png"
                alt="Last Donkey"
                className="w-full h-full object-contain select-none drop-shadow-[0_14px_24px_rgba(40,28,14,0.36)] dark:drop-shadow-[0_16px_30px_rgba(0,0,0,0.82)]"
                draggable={false}
              />
            </div>

            {/* Curved 3D Metallic Gold Ribbon Banner */}
            <ArchedGoldRibbon />

            {/* Live Online Lobby Status Pill / Classic Tucked Tab (Real-time room data) */}
            <div
              data-testid="home-live-status-pill"
              className="relative z-20 -mt-1 sm:-mt-1.5 min-[920px]:-mt-2 inline-flex items-center gap-2 px-4 py-1.5 lobby-status-pill midnight-specular-rim text-xs sm:text-[13px] font-semibold tabular-nums"
            >
              <span
                aria-hidden="true"
                className="w-2.5 h-2.5 rounded-full bg-[#22C55E] shadow-[0_0_8px_rgba(34,197,94,0.85)] turn-dot-pulse shrink-0"
              />
              <span>{liveLobbyStatusText}</span>
            </div>
          </section>

          {/* Right Column (Desktop & Mobile Landscape) / Stacked Below Hero (Mobile Portrait): Action Cards Grid */}
          <section
            aria-label="Game modes"
            data-testid="home-action-cards"
            className="lobby-actions-stack w-full max-w-xl mx-auto min-[920px]:max-w-none flex flex-col gap-3 sm:gap-3.5 min-[920px]:gap-3.5 overflow-visible"
          >
            {/* Card 1: Play Online (Full-Width Primary Hero Card — Opens Standalone Public Rooms Screen) */}
            <button
              type="button"
              data-testid="home-play-online-btn"
              onClick={() => onOpenPublicRooms(safeName(), chosenAvatarOrUndefined)}
              className="group relative overflow-visible w-full min-h-[120px] sm:min-h-[138px] min-[920px]:min-h-[156px] px-4 sm:px-6 py-3.5 sm:py-4.5 lobby-card-online midnight-play-online lobby-card-hover text-left flex items-center justify-between gap-3 cursor-pointer"
            >
              <CardCornerRivets />
              <MidnightSideEdgeFlares tone="emerald" />

              <div className="relative z-10 flex items-center gap-3.5 sm:gap-4 min-w-0">
                <span className="lobby-play-icon-badge w-12 h-12 sm:w-14 sm:h-14 rounded-full bg-gradient-to-b from-[#2B9A5D] to-[#114B2C] dark:from-[#2ECC85] dark:to-[#137C49] border-2 border-[#E2C276] dark:border-[#86EFAC]/80 flex items-center justify-center shrink-0 shadow-[inset_0_2px_4px_rgba(255,255,255,0.35),0_4px_14px_rgba(4,28,16,0.45)]">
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
                  <div className="mt-2 sm:mt-2.5 flex flex-wrap items-center gap-2">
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

            {/* Row 2: Full-width vertical stack on Mobile Portrait; 50% / 50% Equal Columns on Desktop & Mobile Landscape */}
            <div className="lobby-mid-row">
              {/* Card 2: Play with Friends (Private Room Creation) */}
              <button
                type="button"
                data-testid="home-play-with-friends-btn"
                onClick={() => onOpenCreateRoom(safeName(), chosenAvatarOrUndefined, 'private')}
                className="card-friends lobby-card-friends-root group relative overflow-visible px-4 sm:px-4.5 py-3.5 sm:py-4.5 lobby-card-friends midnight-friends-btn lobby-card-hover text-left flex flex-row items-center justify-between gap-3 cursor-pointer"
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

                {/* Top/Left Icon Badge + Split-View Fanned Cards */}
                <div className="relative z-10 flex items-center justify-between gap-2.5 min-w-0 w-full">
                  <div className="flex items-center gap-3.5 min-w-0">
                    <span className="w-11 h-11 rounded-full dark:rounded-xl bg-[#FFF6DF]/45 dark:bg-[#9E4F1B]/75 border border-[#96681C]/40 dark:border-[#FBB26C]/55 flex items-center justify-center shrink-0 shadow-inner text-[#3A240B] dark:text-[#FFE4C4]">
                      <Users className="w-5 h-5" aria-hidden="true" />
                    </span>

                    {/* Mobile Portrait Inline Copy */}
                    <div className="lobby-friends-portrait-layout flex-col min-w-0">
                      <div className="font-display text-xl font-bold text-[#2B2118] dark:text-[#FFFFFF] leading-tight">
                        Play with Friends
                      </div>
                      <div className="text-xs text-[#4A3720] dark:text-[#FDE8D8] leading-snug mt-0.5">
                        Create private room &amp; invite
                      </div>
                    </div>
                  </div>

                  {/* Desktop & Mobile Landscape Top-Right Fanned Ace Cards */}
                  <div className="lobby-friends-split-layout -mr-1 -mt-1">
                    <PlayFriendsCardArt />
                  </div>
                </div>

                {/* Mobile Portrait Right Fanned Ace Cards + Share Icon */}
                <div className="lobby-friends-portrait-layout relative z-10 items-center gap-1.5 shrink-0">
                  <PlayFriendsCardArt />
                  <ExternalLink
                    className="w-4 h-4 text-[#4A3720] dark:text-[#FDE8D8] shrink-0"
                    aria-hidden="true"
                  />
                </div>

                {/* Desktop & Mobile Landscape Bottom Copy + External Share Icon */}
                <div className="lobby-friends-split-layout relative z-10 items-end justify-between gap-2 mt-auto pt-1.5 w-full">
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
                className="card-join-code relative overflow-visible lobby-card-code midnight-specular-rim px-4 sm:px-4.5 py-3.5 sm:py-4.5 flex flex-col justify-center"
              >
                <CardCornerRivets />
                <MidnightSideEdgeFlares tone="amber" />

                <form
                  onSubmit={handleJoinSubmit}
                  className="relative z-10 flex flex-col justify-center gap-3 h-full min-w-0"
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

            {/* Bottom 2-Column Row — Offline Modes (50/50 Split on Mobile Portrait, Mobile Landscape & Desktop) */}
            <div className="lobby-offline-row grid grid-cols-2 gap-3 sm:gap-4 overflow-visible">
              <button
                type="button"
                data-testid="home-practice-bots-btn"
                onClick={() => onOpenPractice(safeName(), chosenAvatarOrUndefined)}
                className="group relative overflow-visible min-h-[64px] sm:min-h-[74px] px-3.5 sm:px-4.5 py-2.5 lobby-card-offline lobby-card-offline-bots lobby-card-hover flex items-center justify-between gap-2 text-left cursor-pointer"
              >
                <CardCornerRivets />
                <MidnightSideEdgeFlares tone="teal" />

                <div className="relative z-10 flex items-center gap-2.5 sm:gap-3 min-w-0">
                  <span className="lobby-offline-icon-bots w-9 h-9 sm:w-10 sm:h-10 rounded-xl flex items-center justify-center shrink-0">
                    <Bot className="w-5 h-5 sm:w-[22px] sm:h-[22px]" aria-hidden="true" />
                  </span>
                  <span className="font-display font-bold text-[13.5px] sm:text-base text-[#2B2118] dark:text-[#FFFFFF] leading-tight">
                    Practice vs Bots
                  </span>
                </div>
                <span className="relative z-10 hidden xs:inline-flex sm:inline-flex text-[#5EEAD4] -mr-1.5">
                  <BotsModeWatermark />
                </span>
              </button>

              <button
                type="button"
                data-testid="home-pass-play-btn"
                onClick={() => onOpenPassAndPlay(safeName(), chosenAvatarOrUndefined)}
                className="group relative overflow-visible min-h-[64px] sm:min-h-[74px] px-3.5 sm:px-4.5 py-2.5 lobby-card-offline lobby-card-offline-pass lobby-card-hover flex items-center justify-between gap-2 text-left cursor-pointer"
              >
                <CardCornerRivets />
                <MidnightSideEdgeFlares tone="sapphire" />

                <div className="relative z-10 flex items-center gap-2.5 sm:gap-3 min-w-0">
                  <span className="lobby-offline-icon-pass w-9 h-9 sm:w-10 sm:h-10 rounded-xl flex items-center justify-center shrink-0">
                    <Users className="w-5 h-5 sm:w-[22px] sm:h-[22px]" aria-hidden="true" />
                  </span>
                  <span className="font-display font-bold text-[13.5px] sm:text-base text-[#2B2118] dark:text-[#FFFFFF] leading-tight">
                    Pass &amp; Play
                  </span>
                </div>
                <span className="relative z-10 hidden xs:inline-flex sm:inline-flex text-[#93C5FD] -mr-1.5">
                  <PassPlayModeWatermark />
                </span>
              </button>
            </div>
          </section>
        </div>
      </main>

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
                {customAvatarUrl ? (
                  <PlayerAvatar
                    name={greetingName}
                    type="human"
                    avatarColor={selectedAvatarProfile?.accentColor ?? '#1F5C3B'}
                    avatarId={selectedAvatarProfile?.id}
                    customAvatarUrl={customAvatarUrl}
                    size="sm"
                    animated={false}
                  />
                ) : selectedAvatarProfile ? (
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
                    {customAvatarUrl
                      ? 'Custom photo'
                      : selectedAvatarProfile
                        ? selectedAvatarProfile.name
                        : 'Auto-assigned character'}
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
                placeholder="Guest Player"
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
                  customAvatarUrl={customAvatarUrl}
                  allowUploadPhoto={Boolean(onSaveCustomAvatarUrl)}
                  onSelect={(id) => {
                    if (customAvatarUrl && onSaveCustomAvatarUrl) {
                      setCustomAvatarUrl('');
                      onSaveCustomAvatarUrl('');
                    }
                    handleSelectAvatar(id);
                  }}
                  onUploadPhoto={(dataUrl) => {
                    setCustomAvatarUrl(dataUrl);
                    onSaveCustomAvatarUrl?.(dataUrl);
                  }}
                  onRemovePhoto={() => {
                    setCustomAvatarUrl('');
                    onSaveCustomAvatarUrl?.('');
                  }}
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
