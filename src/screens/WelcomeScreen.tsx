import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  BarChart3,
  BookOpen,
  Bot,
  ChevronRight,
  Clock,
  Globe,
  GraduationCap,
  Lock,
  LogOut,
  Menu,
  Play,
  RefreshCw,
  RotateCcw,
  Settings,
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

  const joinByCodeForm = (
    <form onSubmit={handleJoinSubmit} className="space-y-2.5">
      <h2 className="font-display text-base sm:text-lg font-bold text-[#1B4930] flex items-center gap-1.5 leading-tight">
        <Lock className="w-4 h-4 text-[#A47A2A] shrink-0" aria-hidden="true" />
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
          className="min-w-0 flex-1 min-h-[44px] sm:min-h-[46px] px-3.5 rounded-xl skeuo-input font-mono text-sm sm:text-base font-bold tracking-[0.16em] uppercase text-[#231D17] placeholder:font-sans placeholder:font-medium placeholder:tracking-normal placeholder:normal-case placeholder:text-xs sm:placeholder:text-sm placeholder:text-[#8E7F6F]"
        />
        <button
          type="submit"
          className="min-h-[44px] sm:min-h-[46px] px-4 sm:px-5 py-2 rounded-xl skeuo-btn-emerald font-bold text-xs sm:text-sm cursor-pointer whitespace-nowrap shrink-0"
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
              className="skeuo-btn-silver w-10 h-10 sm:w-11 sm:h-11 rounded-full flex items-center justify-center text-[#2C241B] cursor-pointer shrink-0"
            >
              {menuOpen ? (
                <X className="w-4 h-4 sm:w-5 sm:h-5" aria-hidden="true" />
              ) : (
                <Menu className="w-4 h-4 sm:w-5 sm:h-5" aria-hidden="true" />
              )}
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

          {/* Right: PWA Install (when available) + Enamel Profile & Avatar Editor */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <PWAInstallButton variant="header" />

            <button
              type="button"
              data-testid="open-profile-button"
              onClick={() => {
                setMenuOpen(false);
                setProfileEditorOpen(true);
              }}
              aria-label="Edit player name and avatar"
              title="Edit Player Name & Avatar"
              className="skeuo-enamel-badge w-10 h-10 sm:w-11 sm:h-11 rounded-full flex items-center justify-center font-display font-bold text-xs sm:text-sm tracking-wide cursor-pointer shrink-0"
            >
              {getInitials(greetingName)}
            </button>
          </div>

          {/* Consolidated Navigation Menu (Tutorial, Stats, Settings + Quick Rules) */}
          {menuOpen && (
            <div
              role="menu"
              data-testid="home-nav-menu"
              aria-label="Main menu"
              className="absolute left-0 top-[calc(100%+8px)] w-64 sm:w-72 z-40"
            >
              <SkeuoPanel className="p-2 space-y-1 shadow-[0_14px_30px_rgba(38,29,18,0.22)]">
                <button
                  type="button"
                  role="menuitem"
                  data-testid="menu-tutorial-button"
                  onClick={() => {
                    setMenuOpen(false);
                    if (onOpenTutorial) {
                      onOpenTutorial();
                    } else {
                      onHowToPlay();
                    }
                  }}
                  className="w-full px-3 py-2.5 rounded-xl skeuo-btn-ivory text-left flex items-center gap-3 cursor-pointer"
                >
                  <span className="w-9 h-9 rounded-full bg-[#E6F3EA] border border-[#A7CFAF] flex items-center justify-center text-[#1B5B39] shrink-0">
                    <GraduationCap className="w-4 h-4" aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <div className="font-display text-sm font-bold text-[#1B4930] leading-tight">
                      Tutorial
                    </div>
                    <div className="text-[11px] text-[#645748] leading-tight mt-0.5">
                      Guided video &amp; practice
                    </div>
                  </div>
                </button>

                {onOpenProfile && (
                  <button
                    type="button"
                    role="menuitem"
                    data-testid="menu-stats-button"
                    onClick={() => {
                      setMenuOpen(false);
                      onOpenProfile();
                    }}
                    className="w-full px-3 py-2.5 rounded-xl skeuo-btn-ivory text-left flex items-center gap-3 cursor-pointer"
                  >
                    <span className="w-9 h-9 rounded-full bg-[#EFE5D2] border border-[#D4C4A8] flex items-center justify-center text-[#6D532B] shrink-0">
                      <BarChart3 className="w-4 h-4" aria-hidden="true" />
                    </span>
                    <div className="min-w-0">
                      <div className="font-display text-sm font-bold text-[#231D17] leading-tight">
                        Stats
                      </div>
                      <div className="text-[11px] text-[#645748] leading-tight mt-0.5">
                        Games, wins &amp; match history
                      </div>
                    </div>
                  </button>
                )}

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
                  <span className="w-9 h-9 rounded-full bg-[#EFE5D2] border border-[#D4C4A8] flex items-center justify-center text-[#6D532B] shrink-0">
                    <Settings className="w-4 h-4" aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <div className="font-display text-sm font-bold text-[#231D17] leading-tight">
                      Settings
                    </div>
                    <div className="text-[11px] text-[#645748] leading-tight mt-0.5">
                      Timer, sound &amp; controls
                    </div>
                  </div>
                </button>

                <div className="pt-1 mt-1 border-t border-[#E0D5C2]">
                  <button
                    type="button"
                    role="menuitem"
                    data-testid="menu-rules-button"
                    onClick={() => {
                      setMenuOpen(false);
                      onHowToPlay();
                    }}
                    className="w-full px-3 py-2 rounded-xl hover:bg-[#EFE7D8]/70 text-left flex items-center gap-2.5 text-xs font-semibold text-[#5A4D3F] hover:text-[#231D17] transition-colors cursor-pointer"
                  >
                    <BookOpen className="w-4 h-4 text-[#7A6B5A] shrink-0" aria-hidden="true" />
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
          className="fixed inset-0 z-50 flex items-center justify-center px-4 pt-[calc(env(safe-area-inset-top,0px)+1rem)] pb-[calc(env(safe-area-inset-bottom,0px)+1rem)] bg-[#1E1914]/45 backdrop-blur-[2px]"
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
                    className="font-display text-lg font-bold text-[#1B4930] leading-tight"
                  >
                    Player Name &amp; Avatar
                  </h2>
                  <p className="text-xs text-[#6E6051] truncate">
                    {selectedAvatarProfile ? selectedAvatarProfile.name : 'Auto-assigned character'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={closeProfileEditor}
                aria-label="Close player editor"
                className="skeuo-btn-silver w-9 h-9 rounded-full flex items-center justify-center text-[#2C241B] cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="home-nickname"
                className="block text-xs font-bold uppercase tracking-[0.08em] text-[#6E6051]"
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
                className="w-full min-h-[46px] px-3.5 rounded-2xl skeuo-input text-sm sm:text-base font-semibold text-[#231D17] placeholder:text-[#8E7F6F]"
              />
            </div>

            <div className="space-y-1.5">
              <span className="block text-xs font-bold uppercase tracking-[0.08em] text-[#6E6051]">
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
                  className="min-h-[42px] px-4 py-2 rounded-xl skeuo-btn-ivory text-xs font-bold text-[#231D17] inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <BarChart3 className="w-3.5 h-3.5 text-[#1B4930]" aria-hidden="true" />
                  Full Stats &amp; Profile
                </button>
              ) : (
                <span />
              )}
              <button
                type="button"
                onClick={closeProfileEditor}
                className="min-h-[42px] px-5 py-2 rounded-xl skeuo-btn-emerald text-sm font-bold cursor-pointer"
              >
                Done
              </button>
            </div>
          </SkeuoPanel>
        </div>
      )}

      {/* Standalone Last Donkey Brand Emblem with Fanned Cards & Gold Divider Subtitle */}
      <section className="w-full max-w-5xl mx-auto px-4 sm:px-6 pt-1 sm:pt-1.5 pb-2.5 sm:pb-3 flex flex-col items-center text-center">
        <h1 className="sr-only">Last Donkey</h1>

        {/* Four Decorative Fanned Playing Cards Behind the Logo */}
        <div
          aria-hidden="true"
          data-testid="home-brand-cards"
          className="relative z-0 flex items-end justify-center -space-x-1.5 mb-[-14px] sm:mb-[-18px] select-none pointer-events-none"
        >
          {HERO_FAN_CARDS.map((card) => (
            <div
              key={card.rank}
              className={`w-[38px] h-[54px] sm:w-[46px] sm:h-[66px] rounded-[8px] sm:rounded-[9px] bg-gradient-to-b from-[#FFFEFA] via-[#FAF4E8] to-[#EFE5D1] border border-[#CFC0A7] shadow-[0_5px_12px_rgba(38,29,18,0.16),inset_0_1px_0_rgba(255,255,255,0.95)] flex flex-col items-start justify-start pt-1 pl-1 sm:pt-1.5 sm:pl-1.5 ${card.tilt}`}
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

        {/* Standalone Last Donkey Medallion */}
        <div
          data-testid="home-brand-logo"
          className="relative z-10 w-[108px] h-[108px] sm:w-[128px] sm:h-[128px] rounded-[24px] sm:rounded-[28px] p-[4px] sm:p-[5px] skeuo-logo-medallion select-none"
        >
          <div className="relative w-full h-full rounded-[20px] sm:rounded-[23px] overflow-hidden bg-[#0F472E]">
            <img
              src="/logo-home.png"
              alt="Last Donkey"
              className="w-full h-full object-cover select-none"
              draggable={false}
            />
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 rounded-[inherit] shadow-[inset_0_2px_7px_rgba(5,24,14,0.42),inset_0_0_0_1px_rgba(249,235,182,0.28)]"
            />
          </div>
        </div>

        {/* Subtitle with Subtle Gold Divider Lines */}
        <div className="mt-2 sm:mt-2.5 flex items-center justify-center gap-2.5 sm:gap-3.5 w-full max-w-[300px] sm:max-w-[360px]">
          <span
            aria-hidden="true"
            className="h-[1px] flex-1 max-w-[54px] sm:max-w-[74px] skeuo-gold-divider-left"
          />
          <p className="text-[10.5px] sm:text-[12px] font-bold uppercase tracking-[0.2em] text-[#5C411D] leading-none whitespace-nowrap">
            CLASSIC CARD GAME
          </p>
          <span
            aria-hidden="true"
            className="h-[1px] flex-1 max-w-[54px] sm:max-w-[74px] skeuo-gold-divider-right"
          />
        </div>
      </section>

      {/* Main Responsive Content */}
      <main className="flex-1 w-full max-w-5xl mx-auto px-3 sm:px-6 pb-[calc(env(safe-area-inset-bottom,0px)+1rem)] sm:pb-[calc(env(safe-area-inset-bottom,0px)+1.25rem)]">
        {/* Rejoin Previous Room Banner */}
        {rejoinableRoom && onRejoinRoom && (
          <SkeuoPanel
            aria-label="Rejoin previous room"
            data-testid="rejoin-room-banner"
            className="max-w-xl mx-auto lg:max-w-none mb-3 sm:mb-4 p-3.5 sm:p-4 border-[#D6B159] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3"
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
          <div className="max-w-xl mx-auto lg:max-w-none mb-3 sm:mb-4 space-y-2">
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

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 lg:gap-5 items-start lg:items-stretch">
          {/* Left Column — Four Gameplay Modes (+ Join by Code merged on desktop, separate panel on mobile) */}
          <div className="lg:col-span-6 lg:self-start w-full max-w-lg mx-auto lg:max-w-none space-y-3">
            <SkeuoPanel screws className="px-5 py-5">
              <div className="space-y-2.5 lg:space-y-3">
                {/* Primary Emerald CTA — Public Online Games */}
                <button
                  type="button"
                  onClick={() => onOpenCreateRoom(safeName(), chosenAvatarOrUndefined, 'public')}
                  className="w-full min-h-[60px] sm:min-h-[64px] px-4 sm:px-5 py-2.5 rounded-[16px] sm:rounded-[18px] skeuo-btn-emerald text-left flex items-center justify-between gap-3 cursor-pointer"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="w-9 h-9 sm:w-10 sm:h-10 rounded-full bg-white/14 border border-white/25 flex items-center justify-center shrink-0 shadow-inner">
                      <Play className="w-4 h-4 sm:w-5 sm:h-5 fill-current text-[#F8FFF9] ml-0.5" aria-hidden="true" />
                    </span>
                    <div className="min-w-0">
                      <div className="font-display text-lg sm:text-xl font-bold text-[#F9FFF9] leading-tight">
                        Play Online
                      </div>
                      <div className="text-xs text-[#D5EFE0] leading-snug mt-0.5">
                        Host or join public tables
                      </div>
                    </div>
                  </div>
                  <ChevronRight className="w-5 h-5 text-[#D5EFE0] shrink-0" aria-hidden="true" />
                </button>

                {/* Secondary Warm Ivory CTA — Private Games with Friends */}
                <button
                  type="button"
                  onClick={() => onOpenCreateRoom(safeName(), chosenAvatarOrUndefined, 'private')}
                  className="w-full min-h-[56px] sm:min-h-[60px] px-4 sm:px-5 py-2.5 rounded-[16px] sm:rounded-[18px] skeuo-btn-ivory text-left flex items-center justify-between gap-3 cursor-pointer"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="w-9 h-9 sm:w-10 sm:h-10 rounded-full bg-[#EFE5D2] border border-[#D4C4A8] flex items-center justify-center shrink-0 shadow-inner text-[#6D532B]">
                      <Users className="w-4 h-4 sm:w-5 sm:h-5" aria-hidden="true" />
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

                {/* 2-Column Tactile Ivory Modes — Practice vs Bots & Pass & Play */}
                <div className="grid grid-cols-2 gap-2.5 lg:gap-3">
                  <button
                    type="button"
                    onClick={() => onOpenPractice(safeName(), chosenAvatarOrUndefined)}
                    className="min-h-[48px] sm:min-h-[52px] px-2.5 sm:px-3.5 py-2 rounded-[15px] sm:rounded-[16px] skeuo-btn-ivory font-display font-bold text-[13px] sm:text-base text-[#231D17] flex items-center justify-center gap-1.5 sm:gap-2 cursor-pointer"
                  >
                    <Bot className="w-4 h-4 sm:w-5 sm:h-5 text-[#6D532B] shrink-0" aria-hidden="true" />
                    <span className="whitespace-nowrap">Practice vs Bots</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onOpenPassAndPlay(safeName(), chosenAvatarOrUndefined)}
                    className="min-h-[48px] sm:min-h-[52px] px-2.5 sm:px-3.5 py-2 rounded-[15px] sm:rounded-[16px] skeuo-btn-ivory font-display font-bold text-[13px] sm:text-base text-[#231D17] flex items-center justify-center gap-1.5 sm:gap-2 cursor-pointer"
                  >
                    <Users className="w-4 h-4 sm:w-5 sm:h-5 text-[#6D532B] shrink-0" aria-hidden="true" />
                    <span className="whitespace-nowrap">Pass &amp; Play</span>
                  </button>
                </div>
              </div>

              {/* Desktop-only merged Join by Code section */}
              {isDesktopLayout && (
                <div
                  data-testid="desktop-merged-join-by-code"
                  className="mt-4 pt-3.5 border-t border-[#D8CBB5]/85 shadow-[inset_0_1px_0_rgba(255,255,255,0.75)]"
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
          <div className="lg:col-span-6 w-full max-w-lg mx-auto lg:max-w-none lg:flex lg:flex-col">
            <SkeuoPanel screws className="px-5 py-[18px] lg:py-5 lg:flex-1 lg:flex lg:flex-col">
              <div className="flex items-center justify-between gap-2.5">
                <h2 className="font-display text-lg sm:text-xl font-bold text-[#1B4930] flex items-center gap-2 flex-wrap leading-tight">
                  <Globe className="w-4 h-4 sm:w-5 sm:h-5 text-[#1E6B42] shrink-0" aria-hidden="true" />
                  <span>Public Rooms</span>
                  {hasLoadedRooms && !roomsError && (
                    <span className="text-xs font-sans font-bold text-[#1E6B42] tabular-nums">
                      ({openJoinableCount} open)
                    </span>
                  )}
                </h2>
                <button
                  type="button"
                  onClick={() => loadPublic({ force: true })}
                  disabled={loadingRooms}
                  aria-label="Refresh public rooms"
                  className="skeuo-btn-silver min-h-[38px] min-w-[38px] rounded-full flex items-center justify-center text-[#2C241B] cursor-pointer disabled:opacity-60 shrink-0"
                >
                  <RefreshCw className={`w-4 h-4 ${loadingRooms ? 'animate-spin' : ''}`} />
                </button>
              </div>

              {/* Room Capacity & Availability Tactile Filter Bar */}
              <div className="mt-2.5 sm:mt-3 flex flex-wrap items-center justify-between gap-2">
                <div className="skeuo-segment-track p-1 rounded-xl inline-flex items-center gap-0.5 sm:gap-1 overflow-x-auto no-scrollbar max-w-full">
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
                  className="mt-2.5 rounded-2xl bg-[#FFF0EC] border border-[#DC8F80] px-3.5 py-2.5 text-xs text-[#8E2014] flex items-center justify-between gap-2"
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
              <div className="mt-2.5 sm:mt-3 space-y-2 lg:flex-1 lg:flex lg:flex-col">
                {!hasLoadedRooms && loadingRooms ? (
                  <div className="rounded-2xl skeuo-card-inset px-4 py-5 text-center lg:flex-1 lg:flex lg:flex-col lg:items-center lg:justify-center">
                    <RefreshCw className="w-5 h-5 text-[#1E6B42] animate-spin mx-auto" />
                    <p className="mt-2 text-sm font-semibold text-[#3C3126]">
                      Loading public rooms...
                    </p>
                  </div>
                ) : roomsError ? (
                  <div
                    role="alert"
                    className="rounded-2xl bg-[#FFF0EC] border border-[#DC8F80] px-4 py-5 text-center space-y-2 lg:flex-1 lg:flex lg:flex-col lg:items-center lg:justify-center"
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
                  <div className="rounded-2xl skeuo-card-inset border-dashed px-4 py-4 sm:py-5 text-center space-y-1.5 lg:flex-1 lg:flex lg:flex-col lg:items-center lg:justify-center">
                    <p className="text-sm font-bold text-[#2D251C]">
                      {publicRooms.length === 0
                        ? 'No public rooms right now'
                        : 'No public rooms match this filter'}
                    </p>
                    <p className="text-xs text-[#6E6051] leading-relaxed">
                      {publicRooms.length === 0 ? (
                        <>
                          Tap <strong>Play Online</strong> to host a public table.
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
            </SkeuoPanel>
          </div>
        </div>
      </main>
    </div>
  );
};
