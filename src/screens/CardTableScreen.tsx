import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowUp,
  BookOpen,
  Eye,
  EyeOff,
  Flag,
  Layers,
  LogOut,
  Music,
  Settings,
  Sparkles,
  Trash2,
  Volume2,
  VolumeX,
  WifiOff,
} from 'lucide-react';
import {
  canFinishPracticeSessionEarly,
  DIFFICULTY_META,
  formatCard,
  getDeckCountForPlayerCount,
  getMediumStrategicHint,
  getTotalCardCountForPlayerCount,
  isRedSuit,
  sortHand,
  SUIT_NAMES,
  SUIT_SYMBOLS,
  TRACKER_SUIT_ORDER,
  type Card,
  type DifficultyMode,
  type GameState,
} from '../engine';
import { ActivePlayerCountdownBorder } from '../components/ActivePlayerCountdownBorder';
import { PlayerAvatar } from '../components/BotAvatar';
import { ConfettiBurst } from '../components/CelebrationEffects';
import { ConnectionBanner } from '../components/ConnectionBanner';
import { DiscardedCardTracker } from '../components/DiscardedCardTracker';
import {
  FailedTrickAnimationOverlay,
  type FlyingCardTrajectory,
} from '../components/FailedTrickAnimationOverlay';
import { MediumAssistBar } from '../components/MediumAssistBar';
import { PlayerHandTray, type PlayerHandTrayHandle } from '../components/PlayerHandTray';
import { PlayingCard } from '../components/PlayingCard';
import { LiveAnalogCountdownTimer } from '../components/SkeuoUI';
import { TrickOutcomeNotification } from '../components/TrickOutcomeNotification';
import { playCountdownRedTickSound } from '../lib/audio';
import {
  computeCountdownSnapshot,
  shouldPlayRedCountdownTick,
} from '../lib/turnCountdown';
import {
  CALM_FACIAL_STATE,
  derivePlayerExpressionStates,
  getRangVapasReactionForOutcome,
  getReliefEligiblePlayerIds,
  type PlayerFacialState,
} from '../lib/facialExpressions';
import {
  EmojiReactionBubble,
  TableEmojiPickerButton,
} from '../components/TableEmojiBar';
import {
  ChatSpeechBubble,
  RoomChatPanel,
  RoomChatToggleButton,
  type RoomChatStateProps,
} from '../components/RoomChatPanel';
import { VoiceChatControls } from '../components/VoiceChatControls';
import { isOnlineRoomChatAvailable } from '../lib/chatModeration';
import { useViewportOrientation } from '../lib/useViewportOrientation';
import type { TableEmojiId } from '../lib/tableEmojis';
import type { VoiceClientSnapshot, VoiceInputMode } from '../lib/voiceChatClient';
import {
  buildSuccessTrickEventKey,
  shouldPlayGameAnimations,
  type ReliefAnimationFrame,
} from '../lib/gameAnimations';
import {
  clearActiveTrickNotification,
  dismissTrickNotificationByToken,
  extractFailedTrickSnapshot,
  getFailedTrickTimelineMs,
  getReliefAnimationTimelineMs,
  getTrickDisplayDurationMs,
  INITIAL_TRICK_NOTIFICATION_STATE,
  ONLINE_GAME_SPEED,
  reconcileTrickNotification,
  TRICK_NOTIFICATION_DURATION_MS,
  type ActiveTrickNotification,
  type FailedTrickVisualSnapshot,
  type FailedTrickVisualStage,
  type TrickNotificationControllerState,
} from '../lib/trickLifecycle';
import {
  resolvePassAndPlayPerspectivePlayer,
  shouldHidePassAndPlayHand,
  shouldShowPassAndPlayPrivacyCurtain,
} from '../lib/localExit';
import {
  computeCompactLandscapeSingleRowCardSize,
  computeMobileTableLayout,
  computePortraitBottomChatHeightPx,
  getOpponentBadgeAlignment,
  shouldUseSingleRowLandscapePlayedCards,
} from '../lib/tableSeatLayout';
import { deriveTableTurnState } from '../lib/tableTurnState';
import {
  buildTurnKey,
  EMPTY_LOCAL_TURN_TIMER,
  isTimerExpired,
  syncLocalTurnTimer,
  type LocalTurnTimerState,
} from '../lib/turnTimer';
import type { ConnectionStatusInfo } from '../lib/multiplayerClient';
import { DEFAULT_TURN_TIMER_SECONDS, type AppSettings } from '../lib/settings';
import type {
  ClientGameStateView,
  ClientPlayerView,
  ClientRoomState,
  TableEmojiEvent,
  VoiceParticipantState,
} from '../server/roomTypes';

type UnifiedGameState = GameState | ClientGameStateView;

interface UnifiedPlayer {
  id: string;
  name: string;
  type: 'human' | 'bot';
  seatIndex: number;
  cardCount: number;
  hand: Card[];
  finished: boolean;
  finishOrder: number | null;
  removed: boolean;
  connected: boolean;
  consecutiveMissedTurns: number;
  avatarColor: string;
  avatarId?: string;
  botAvatarId?: string;
  customAvatarUrl?: string;
}

function normalizePlayers(gameState: UnifiedGameState): UnifiedPlayer[] {
  return gameState.players.map((p) => {
    const maybeClient = p as ClientPlayerView;
    const count =
      typeof maybeClient.cardCount === 'number' ? maybeClient.cardCount : p.hand.length;
    return {
      ...p,
      cardCount: count,
    };
  });
}

interface CardTableScreenProps {
  gameState: UnifiedGameState;
  settings: AppSettings;
  roomCode: string;
  gameId?: string;
  suppressTrickReplay?: boolean;
  isOnline: boolean;
  onlineRoom?: ClientRoomState | null;
  connectionInfo?: ConnectionStatusInfo;
  onRetryReconnect?: () => void;
  onReturnHome?: () => void;
  trickNotificationDurationMs: number;
  trickResolutionEndsAt?: number | null;
  onPlayCard: (playerId: string, cardId: string) => void;
  onLocalMissedTurn?: (playerId: string) => void;
  onLocalTurnDeadlineChange?: (deadlineAt: number | null) => void;
  onContinueTrick: () => void;
  onToggleSound: () => void;
  onToggleMusic: () => void;
  onToggleOpenHands: () => void;
  onOpenRules: () => void;
  onOpenSettings: () => void;
  onVoluntaryExit: (exitingPlayerId?: string) => void;
  isPracticeVsBots?: boolean;
  onFinishPracticeEarly?: () => void;
  onOnlineFinishGame?: () => void;
  onOnlineRespondHostTransfer?: (accept: boolean) => void;
  tableEmojis?: TableEmojiEvent[];
  emojiCooldownUntilMs?: number;
  onSendEmoji?: (emojiId: TableEmojiId, targetPlayerId: string | 'all') => void;
  voiceEnabled?: boolean;
  voiceSnapshot?: VoiceClientSnapshot | null;
  voiceRoster?: VoiceParticipantState[];
  onJoinVoice?: () => void;
  onLeaveVoice?: () => void;
  onToggleVoiceMic?: () => void;
  onToggleVoiceSpeaker?: () => void;
  onSetVoiceMode?: (mode: VoiceInputMode) => void;
  onVoicePttChange?: (pressed: boolean) => void;
  onToggleVoicePeerMuted?: (peerId: string) => void;
  onDismissVoiceError?: () => void;
  roomChat?: RoomChatStateProps;
}

export const CardTableScreen: React.FC<CardTableScreenProps> = ({
  gameState,
  settings,
  roomCode,
  gameId,
  suppressTrickReplay = false,
  isOnline,
  onlineRoom,
  connectionInfo = { status: 'connected', attempt: 0 },
  onRetryReconnect,
  onReturnHome,
  trickNotificationDurationMs,
  trickResolutionEndsAt = null,
  onPlayCard,
  onLocalMissedTurn,
  onLocalTurnDeadlineChange,
  onContinueTrick,
  onToggleSound,
  onToggleMusic,
  onToggleOpenHands,
  onOpenRules,
  onOpenSettings,
  onVoluntaryExit,
  isPracticeVsBots = false,
  onFinishPracticeEarly,
  onOnlineFinishGame,
  onOnlineRespondHostTransfer,
  tableEmojis = [],
  emojiCooldownUntilMs = 0,
  onSendEmoji,
  voiceEnabled = false,
  voiceSnapshot = null,
  voiceRoster = [],
  onJoinVoice,
  onLeaveVoice,
  onToggleVoiceMic,
  onToggleVoiceSpeaker,
  onSetVoiceMode,
  onVoicePttChange,
  onToggleVoicePeerMuted,
  onDismissVoiceError,
  roomChat,
}) => {
  const [selectedCardId, setSelectedCardId] = useState<string | null>(null);
  const [revealedPlayerId, setRevealedPlayerId] = useState<string | null>(null);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [confirmFinishPractice, setConfirmFinishPractice] = useState(false);
  const [discardDrawerOpen, setDiscardDrawerOpen] = useState(false);
  const [ruleNotice, setRuleNotice] = useState<string | null>(null);
  const [localTimerState, setLocalTimerState] =
    useState<LocalTurnTimerState>(EMPTY_LOCAL_TURN_TIMER);
  const firedTimeoutTurnKeyRef = useRef<string | null>(null);
  const handTrayRef = useRef<PlayerHandTrayHandle | null>(null);
  const [selectedJumpSuit, setSelectedJumpSuit] = useState<keyof typeof SUIT_SYMBOLS | null>(null);
  const [pendingPlayCardId, setPendingPlayCardId] = useState<string | null>(null);
  const pendingPlayTimerRef = useRef<number | null>(null);

  // Track OS prefers-reduced-motion live so animations automatically disable when requested
  const [prefersReducedMotion, setPrefersReducedMotion] = useState<boolean>(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const handler = (e: MediaQueryListEvent) => setPrefersReducedMotion(e.matches);
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, []);

  const animationsActive = shouldPlayGameAnimations(
    settings.animationsEnabled,
    prefersReducedMotion
  );

  const effectiveGameId = gameId ?? onlineRoom?.matchId ?? roomCode;

  // Deterministic, token-guarded Trick Result Notification controller (2.5s auto-dismiss + instant clear on new trick)
  const notificationStateRef = useRef<TrickNotificationControllerState>(
    INITIAL_TRICK_NOTIFICATION_STATE
  );
  const notificationTimerRef = useRef<number | null>(null);
  const [activeTrickNotification, setActiveTrickNotification] =
    useState<ActiveTrickNotification | null>(null);

  // Authoritative Failed Trick (Rang Vapas) visual snapshot & 4-phase animation state (purely visual & non-blocking)
  const [activeFailedSnapshot, setActiveFailedSnapshot] =
    useState<FailedTrickVisualSnapshot | null>(null);
  const [failedVisualStage, setFailedVisualStage] = useState<FailedTrickVisualStage>('idle');
  const [failedTrajectories, setFailedTrajectories] = useState<FlyingCardTrajectory[]>([]);
  const failedVisualTimersRef = useRef<number[]>([]);
  const seenFailedTrickIdsRef = useRef<Set<string>>(new Set());
  const failedVisualGameIdRef = useRef<string>(effectiveGameId);

  // Server-authoritative 4-frame Sigh of Relief animation state on successful tricks (1.68s)
  const [reliefAnimState, setReliefAnimState] = useState<{
    frame: ReliefAnimationFrame;
    eligibleIds: ReadonlySet<string>;
  }>({ frame: 'idle', eligibleIds: new Set() });
  const lastAnimatedSuccessKeyRef = useRef<string | null>(null);
  const reliefTimersRef = useRef<number[]>([]);

  // Lightweight safe-finish / last-card celebration burst
  const [celebrationLabel, setCelebrationLabel] = useState<string | null>(null);
  const lastCelebratedKeyRef = useRef<string | null>(null);
  const [isChatTyping, setIsChatTyping] = useState(false);
  const centerFeltRef = useRef<HTMLElement | null>(null);
  const tableViewportRef = useRef<HTMLDivElement | null>(null);
  const tableMainRef = useRef<HTMLElement | null>(null);
  const [measuredContainerSize, setMeasuredContainerSize] = useState<{
    mainWidth: number;
    viewportWidth: number;
    viewportHeight: number;
  } | null>(null);

  const difficulty: DifficultyMode = gameState.difficulty ?? 'easy';
  const players = useMemo(() => normalizePlayers(gameState), [gameState]);
  const deckCount = getDeckCountForPlayerCount(players.length);
  const totalDeckCards = getTotalCardCountForPlayerCount(players.length);
  const uniqueDiscardedCount = useMemo(
    () => Math.min(totalDeckCards, new Set(gameState.removedCards.map((c) => c.id)).size),
    [gameState.removedCards, totalDeckCards]
  );
  const totalRemainingCards = Math.max(0, totalDeckCards - uniqueDiscardedCount);
  const humanPlayers = useMemo(() => players.filter((p) => p.type === 'human'), [players]);
  const isPassAndPlay = !isOnline && humanPlayers.length > 1;

  const activeTurnPlayer = useMemo(
    () => players.find((p) => p.id === gameState.currentTurnPlayerId) ?? null,
    [players, gameState.currentTurnPlayerId]
  );

  // Perspective player displayed at bottom of table
  const perspectivePlayer: UnifiedPlayer = useMemo(() => {
    if (isOnline && onlineRoom) {
      return players.find((p) => p.id === onlineRoom.yourPlayerId) ?? players[0];
    }
    if (isPassAndPlay) {
      return resolvePassAndPlayPerspectivePlayer({
        phase: gameState.phase,
        activeTurnPlayer,
        nextLeaderId: gameState.lastOutcome?.nextLeaderId ?? null,
        players,
        revealedPlayerId,
      });
    }
    return humanPlayers[0] ?? players[0];
  }, [
    isOnline,
    onlineRoom,
    isPassAndPlay,
    gameState.phase,
    gameState.lastOutcome?.nextLeaderId,
    activeTurnPlayer,
    players,
    revealedPlayerId,
    humanPlayers,
  ]);

  // Clear selection and any inline rule reminder whenever turn or trick changes
  useEffect(() => {
    setSelectedCardId(null);
    setRuleNotice(null);
  }, [gameState.currentTurnPlayerId, gameState.currentTrick.trickNumber, gameState.phase]);

  // Pass-and-play privacy curtain & reset whenever revealed player exits/finishes or another human is up
  useEffect(() => {
    if (!isPassAndPlay || settings.openHandsTesting) {
      setRevealedPlayerId(null);
      return;
    }
    if (revealedPlayerId) {
      const revealedSeat = players.find((p) => p.id === revealedPlayerId);
      if (!revealedSeat || revealedSeat.removed || revealedSeat.finished) {
        setRevealedPlayerId(null);
        return;
      }
    }
    if (activeTurnPlayer?.type === 'human' && revealedPlayerId !== activeTurnPlayer.id) {
      setRevealedPlayerId(null);
    }
  }, [
    activeTurnPlayer?.id,
    activeTurnPlayer?.type,
    isPassAndPlay,
    players,
    settings.openHandsTesting,
    revealedPlayerId,
  ]);

  const needsPrivacyCurtain = shouldShowPassAndPlayPrivacyCurtain({
    isPassAndPlay,
    openHandsTesting: settings.openHandsTesting,
    phase: gameState.phase,
    activeTurnPlayer,
    revealedPlayerId,
  });

  const hidePassAndPlayHand = shouldHidePassAndPlayHand({
    isPassAndPlay,
    openHandsTesting: settings.openHandsTesting,
    phase: gameState.phase,
    activeTurnPlayer,
    perspectivePlayer,
    revealedPlayerId,
  });

  // Opponents in clockwise order after perspectivePlayer
  const opponents = useMemo(() => {
    const startIdx = players.findIndex((p) => p.id === perspectivePlayer.id);
    const ordered: UnifiedPlayer[] = [];
    for (let offset = 1; offset < players.length; offset++) {
      ordered.push(players[(startIdx + offset) % players.length]);
    }
    return ordered;
  }, [players, perspectivePlayer.id]);

  // Reactive orientation & viewport tracker (tracks resize, orientationchange, and visualViewport without remounting)
  const viewport = useViewportOrientation();
  const hasOnlineChat = Boolean(
    isOnline &&
      onlineRoom &&
      roomChat &&
      isOnlineRoomChatAvailable({
        status: onlineRoom.status,
        yourPlayerId: onlineRoom.yourPlayerId,
        removedFromOngoingGame: onlineRoom.removedFromOngoingGame,
        seats: onlineRoom.seats,
        gamePlayers: players,
      })
  );
  const isChatRightDocked = hasOnlineChat && viewport.chatDockMode === 'right';
  const isChatBottomDocked = hasOnlineChat && viewport.chatDockMode === 'bottom';

  // Auto-resize effective game table area whenever docked chat opens/closes or device rotates
  const effectiveTableWidth = Math.max(
    320,
    viewport.width - (isChatRightDocked && roomChat?.isOpen ? viewport.dockedChatWidthPx : 0)
  );
  const bottomChatOpen = Boolean(isChatBottomDocked && roomChat?.isOpen);
  const bottomChatCollapsed = Boolean(isChatBottomDocked && !roomChat?.isOpen);
  const effectiveChatTyping = isChatTyping && Boolean(hasOnlineChat && roomChat?.isOpen);

  useEffect(() => {
    if (!hasOnlineChat || !roomChat?.isOpen) {
      setIsChatTyping(false);
    }
  }, [hasOnlineChat, roomChat?.isOpen]);

  useEffect(() => {
    if (!effectiveChatTyping) return;
    const raf = window.requestAnimationFrame(() => {
      centerFeltRef.current?.scrollIntoView({ block: 'nearest' });
    });
    return () => window.cancelAnimationFrame(raf);
  }, [effectiveChatTyping]);

  const effectiveTableHeight = Math.max(
    240,
    viewport.visualHeight -
      (bottomChatOpen
        ? computePortraitBottomChatHeightPx(
            viewport.visualHeight,
            true,
            viewport.keyboardOpen,
            effectiveChatTyping
          )
        : bottomChatCollapsed
          ? 44
          : 0)
  );

  useEffect(() => {
    if (typeof window === 'undefined' || typeof ResizeObserver === 'undefined') return;
    const viewportEl = tableViewportRef.current;
    const mainEl = tableMainRef.current;
    if (!viewportEl && !mainEl) return;

    const updateMeasurement = () => {
      const vpW = Math.round(viewportEl?.clientWidth ?? 0);
      const vpH = Math.round(viewportEl?.clientHeight ?? 0);
      const mainW = Math.round(mainEl?.clientWidth ?? 0);
      if (vpH < 200 || (vpW < 200 && mainW < 200)) return;
      setMeasuredContainerSize((prev) => {
        if (
          prev &&
          prev.mainWidth === mainW &&
          prev.viewportWidth === vpW &&
          prev.viewportHeight === vpH
        ) {
          return prev;
        }
        return { mainWidth: mainW, viewportWidth: vpW, viewportHeight: vpH };
      });
    };

    updateMeasurement();
    const observer = new ResizeObserver(updateMeasurement);
    if (viewportEl) observer.observe(viewportEl);
    if (mainEl && mainEl !== viewportEl) observer.observe(mainEl);
    return () => observer.disconnect();
  }, [hasOnlineChat, isChatRightDocked, roomChat?.isOpen, difficulty]);

  const isExpandedTable = players.length >= 7;
  const fallbackLayoutWidth =
    isExpandedTable && difficulty === 'easy' && viewport.width >= 1024
      ? Math.max(320, effectiveTableWidth - 288)
      : effectiveTableWidth;
  const measuredMainWidth =
    measuredContainerSize && measuredContainerSize.mainWidth >= 240
      ? measuredContainerSize.mainWidth
      : fallbackLayoutWidth;
  const measuredViewportHeight =
    measuredContainerSize && measuredContainerSize.viewportHeight >= 220
      ? measuredContainerSize.viewportHeight
      : viewport.visualHeight;

  const mobileLayout = useMemo(
    () =>
      computeMobileTableLayout({
        viewportWidth: measuredMainWidth,
        viewportHeight: measuredViewportHeight,
        totalPlayers: players.length,
        playedCardsCount: gameState.currentTrick.plays.length,
        handSize: perspectivePlayer.hand.length,
        hasMediumAssist: difficulty === 'medium',
        bottomChatOpen,
        bottomChatCollapsed,
        bottomChatTyping: effectiveChatTyping,
        keyboardOpen: viewport.keyboardOpen,
      }),
    [
      measuredMainWidth,
      measuredViewportHeight,
      players.length,
      gameState.currentTrick.plays.length,
      perspectivePlayer.hand.length,
      difficulty,
      bottomChatOpen,
      bottomChatCollapsed,
      effectiveChatTyping,
      viewport.keyboardOpen,
    ]
  );
  const useCompactSize = mobileLayout.isCompactLandscape || mobileLayout.isCompactPortrait;

  // Single authoritative turn & card-selection state (matches server-side getLegalCards rules)
  const turnState = useMemo(
    () =>
      deriveTableTurnState({
        gameState,
        perspectivePlayer,
        activeTurnPlayer,
        selectedCardId,
        isOnline,
        onlineRoom,
        connectionStatus: connectionInfo.status,
        needsPrivacyCurtain,
      }),
    [
      gameState,
      perspectivePlayer,
      activeTurnPlayer,
      selectedCardId,
      isOnline,
      onlineRoom,
      connectionInfo.status,
      needsPrivacyCurtain,
    ]
  );

  // Clear stale or invalid selection immediately on turn/trick/suit/phase/connection changes
  useEffect(() => {
    if (!turnState.canActNow) {
      setSelectedCardId(null);
      setRuleNotice(null);
      return;
    }
    if (selectedCardId !== null && !turnState.legalCardIds.has(selectedCardId)) {
      setSelectedCardId(null);
    }
  }, [
    turnState.canActNow,
    turnState.legalCardIds,
    selectedCardId,
    gameState.currentTurnPlayerId,
    gameState.currentTrick.trickNumber,
    gameState.currentTrick.ledSuit,
    gameState.phase,
  ]);

  // Section 10: Exit Game is DISABLED mid-trick for active players;
  // officially finished (or already removed) online players can exit anytime without affecting the game.
  const isFinishedOnlineExit =
    isOnline && (perspectivePlayer.finished || perspectivePlayer.removed);
  const canActivePassAndPlayExit =
    !isPassAndPlay ||
    (perspectivePlayer.type === 'human' && !perspectivePlayer.finished && !perspectivePlayer.removed);
  const exitAllowedNow =
    isFinishedOnlineExit ||
    (canActivePassAndPlayExit &&
      (gameState.phase === 'finished' ||
        gameState.phase === 'trick_result' ||
        gameState.currentTrick.plays.length === 0));

  // Practice vs Bots: allow Finish Game after securing a safe position (auto-resolves bots)
  const canFinishPracticeEarly = useMemo(
    () =>
      !isOnline &&
      !isPassAndPlay &&
      Boolean(onFinishPracticeEarly) &&
      canFinishPracticeSessionEarly(
        { phase: gameState.phase, players },
        perspectivePlayer.id,
        isPracticeVsBots
      ),
    [
      isOnline,
      isPassAndPlay,
      onFinishPracticeEarly,
      gameState.phase,
      players,
      perspectivePlayer.id,
      isPracticeVsBots,
    ]
  );

  // Online games: allow Finish Game once the player has officially secured a safe finishing position
  const canFinishSafeOnline =
    isOnline &&
    Boolean(onOnlineFinishGame) &&
    gameState.phase !== 'finished' &&
    perspectivePlayer.finished &&
    !perspectivePlayer.removed &&
    perspectivePlayer.finishOrder !== null &&
    perspectivePlayer.cardCount === 0;

  const canFinishGameNow = canFinishPracticeEarly || canFinishSafeOnline;
  const otherActiveHumansCount = players.filter(
    (p) => p.type === 'human' && p.id !== perspectivePlayer.id && !p.finished && !p.removed
  ).length;
  const isTwoPlayerMatch = players.length === 2;
  const activePlayersCount = players.filter((p) => !p.finished && !p.removed).length;
  const isFinalTwoActiveExit =
    !perspectivePlayer.finished && !perspectivePlayer.removed && activePlayersCount === 2;

  // Close the Finish Game dialog automatically if the match ends naturally
  useEffect(() => {
    if (!canFinishGameNow) {
      setConfirmFinishPractice(false);
    }
  }, [canFinishGameNow]);

  // Escape key dismisses active confirmation modals cleanly for keyboard users
  useEffect(() => {
    if (!confirmLeave && !confirmFinishPractice) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setConfirmLeave(false);
        setConfirmFinishPractice(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [confirmLeave, confirmFinishPractice]);

  // Deadline-based local turn timer (preserves exact remaining time across Rules/Settings overlays)
  const localTurnKey = !isOnline ? buildTurnKey(gameState) : null;
  const localTimerEligible = !isOnline && turnState.canActNow;

  useEffect(() => {
    if (isOnline) {
      setLocalTimerState(EMPTY_LOCAL_TURN_TIMER);
      return;
    }
    const now = Date.now();
    setLocalTimerState((prev) =>
      syncLocalTurnTimer(prev, {
        turnKey: localTurnKey,
        playerId: perspectivePlayer.id,
        timerEligible: localTimerEligible,
        turnTimerSeconds: settings.turnTimerSeconds,
        nowMs: now,
      })
    );
  }, [
    isOnline,
    localTurnKey,
    perspectivePlayer.id,
    localTimerEligible,
    settings.turnTimerSeconds,
  ]);

  useEffect(() => {
    onLocalTurnDeadlineChange?.(isOnline ? null : localTimerState.deadlineAt);
  }, [isOnline, localTimerState.deadlineAt, onLocalTurnDeadlineChange]);

  useEffect(() => {
    firedTimeoutTurnKeyRef.current = null;
  }, [localTimerState.turnKey]);

  // Single deadline setTimeout instead of polling setNowMs 4x/sec (cuts full-table re-renders to 0/sec)
  useEffect(() => {
    if (isOnline || !localTimerState.deadlineAt || !localTimerState.turnKey || !localTimerState.playerId) {
      return;
    }

    const fireIfExpired = () => {
      const now = Date.now();
      if (
        isTimerExpired(localTimerState.deadlineAt, now) &&
        firedTimeoutTurnKeyRef.current !== localTimerState.turnKey
      ) {
        firedTimeoutTurnKeyRef.current = localTimerState.turnKey;
        onLocalMissedTurn?.(localTimerState.playerId!);
      }
    };

    const remainingMs = Math.max(0, localTimerState.deadlineAt - Date.now());
    if (remainingMs === 0) {
      fireIfExpired();
      return;
    }
    const id = window.setTimeout(fireIfExpired, remainingMs + 10);
    return () => window.clearTimeout(id);
  }, [
    isOnline,
    localTimerState.deadlineAt,
    localTimerState.turnKey,
    localTimerState.playerId,
    onLocalMissedTurn,
  ]);

  const activeTimerDeadlineForDisplay: number | null =
    gameState.phase !== 'playing'
      ? null
      : isOnline
        ? onlineRoom?.turnDeadlineAt ?? null
        : localTimerState.deadlineAt;

  const sortedHand = useMemo(
    () => sortHand(perspectivePlayer.hand, settings.sortOrder),
    [perspectivePlayer.hand, settings.sortOrder]
  );

  const highestLedPlay = useMemo(() => {
    const { ledSuit, plays } = gameState.currentTrick;
    if (!ledSuit || plays.length === 0) return null;
    return (
      plays
        .filter((tp) => tp.card.suit === ledSuit)
        .sort((a, b) => b.card.rank - a.card.rank || a.order - b.order)[0] ?? null
    );
  }, [gameState.currentTrick]);

  const mediumHint = useMemo(
    () =>
      difficulty === 'medium' ? getMediumStrategicHint(gameState, perspectivePlayer.id) : null,
    [difficulty, gameState, perspectivePlayer.id]
  );

  // Clear in-flight play guard whenever card leaves hand, turn changes, or socket disconnects
  const clearPendingPlay = useCallback(() => {
    if (pendingPlayTimerRef.current !== null) {
      window.clearTimeout(pendingPlayTimerRef.current);
      pendingPlayTimerRef.current = null;
    }
    setPendingPlayCardId(null);
  }, []);

  useEffect(() => {
    if (!pendingPlayCardId) return;
    const stillInHand = sortedHand.some((c) => c.id === pendingPlayCardId);
    if (
      !stillInHand ||
      !turnState.canActNow ||
      gameState.phase !== 'playing' ||
      (isOnline && connectionInfo.status !== 'connected')
    ) {
      clearPendingPlay();
    }
  }, [
    pendingPlayCardId,
    sortedHand,
    turnState.canActNow,
    gameState.phase,
    isOnline,
    connectionInfo.status,
    clearPendingPlay,
  ]);

  useEffect(() => {
    return () => {
      if (pendingPlayTimerRef.current !== null) {
        window.clearTimeout(pendingPlayTimerRef.current);
      }
    };
  }, []);

  const submitPlayCard = useCallback(
    (cardId: string) => {
      if (pendingPlayCardId !== null) return;
      if (isOnline) {
        setPendingPlayCardId(cardId);
        if (pendingPlayTimerRef.current !== null) {
          window.clearTimeout(pendingPlayTimerRef.current);
        }
        // Gracefully recover if server rejects or drops a response without closing socket
        pendingPlayTimerRef.current = window.setTimeout(() => {
          pendingPlayTimerRef.current = null;
          setPendingPlayCardId(null);
        }, 4000);
      }
      onPlayCard(perspectivePlayer.id, cardId);
    },
    [pendingPlayCardId, isOnline, onPlayCard, perspectivePlayer.id]
  );

  const handleCardTap = useCallback(
    (card: Card) => {
      if (!turnState.canActNow || pendingPlayCardId !== null) return;
      if (!turnState.legalCardIds.has(card.id)) {
        if (gameState.isFirstTurnOfGame) {
          setRuleNotice('Play the Ace of Spades (A♠) to start the game.');
        } else if (gameState.currentTrick.ledSuit) {
          setRuleNotice(
            `You must follow ${SUIT_NAMES[gameState.currentTrick.ledSuit]} (${SUIT_SYMBOLS[gameState.currentTrick.ledSuit]}).`
          );
        }
        return;
      }
      setRuleNotice(null);
      if (settings.playTapMode === 'single-tap') {
        submitPlayCard(card.id);
        return;
      }
      if (turnState.validSelectedCard?.id === card.id) {
        submitPlayCard(card.id);
        setSelectedCardId(null);
      } else {
        setSelectedCardId(card.id);
      }
    },
    [
      turnState.canActNow,
      turnState.legalCardIds,
      turnState.validSelectedCard?.id,
      pendingPlayCardId,
      gameState.isFirstTurnOfGame,
      gameState.currentTrick.ledSuit,
      settings.playTapMode,
      submitPlayCard,
    ]
  );

  const handleConfirmPlay = useCallback(() => {
    if (!turnState.canPlaySelectedCard || !turnState.validSelectedCard || pendingPlayCardId !== null) {
      return;
    }
    setRuleNotice(null);
    submitPlayCard(turnState.validSelectedCard.id);
    setSelectedCardId(null);
  }, [turnState.canPlaySelectedCard, turnState.validSelectedCard, pendingPlayCardId, submitPlayCard]);

  const ledSuit = gameState.currentTrick.ledSuit;

  const lastOutcomeRef = useRef(gameState.lastOutcome);
  lastOutcomeRef.current = gameState.lastOutcome;
  const playersRef = useRef(players);
  playersRef.current = players;

  const clearNotificationTimer = () => {
    if (notificationTimerRef.current !== null) {
      window.clearTimeout(notificationTimerRef.current);
      notificationTimerRef.current = null;
    }
  };

  const clearFailedVisualTimers = () => {
    for (const id of failedVisualTimersRef.current) {
      window.clearTimeout(id);
    }
    failedVisualTimersRef.current = [];
  };

  const resetFailedVisuals = () => {
    clearFailedVisualTimers();
    setActiveFailedSnapshot(null);
    setFailedVisualStage('idle');
    setFailedTrajectories([]);
  };

  // Strict timer cleanup on unmount so no orphaned callback ever fires after leaving the table
  useEffect(() => {
    return () => {
      clearNotificationTimer();
      clearFailedVisualTimers();
    };
  }, []);

  const lastOutcomeSignature = gameState.lastOutcome
    ? `${gameState.lastOutcome.trickNumber}:${gameState.lastOutcome.type}:${gameState.lastOutcome.plays.length}:${gameState.lastOutcome.plays[gameState.lastOutcome.plays.length - 1]?.card.id ?? 'none'}`
    : 'none';

  const effectiveGameSpeed = isOnline ? ONLINE_GAME_SPEED : settings.gameSpeed;

  // Authoritative Trick Result Notification lifecycle:
  // - Scoped by (effectiveGameId + trickId)
  // - Auto-dismisses after the active speed/server duration (token-guarded so old timers can never dismiss newer notifications)
  // - Immediately removes any prior trick notification the moment a new trick starts, game finishes, or match restarts
  // - Rejects delayed/duplicate/outdated trick outcomes and suppresses replay on reconnect
  useEffect(() => {
    const resolvedOutcomeDurationMs =
      isOnline && typeof onlineRoom?.trickResolutionDurationMs === 'number'
        ? onlineRoom.trickResolutionDurationMs
        : lastOutcomeRef.current
          ? getTrickDisplayDurationMs(
              lastOutcomeRef.current.type === 'failed',
              effectiveGameSpeed
            )
          : trickNotificationDurationMs || TRICK_NOTIFICATION_DURATION_MS;

    const result = reconcileTrickNotification(notificationStateRef.current, {
      gameId: effectiveGameId,
      gameState: {
        phase: gameState.phase,
        currentTrick: gameState.currentTrick,
        lastOutcome: lastOutcomeRef.current,
      },
      nowMs: Date.now(),
      suppressReplay: suppressTrickReplay,
      durationMs: resolvedOutcomeDurationMs,
    });

    notificationStateRef.current = result.state;
    setActiveTrickNotification(result.state.active);

    if (result.clearedPreviousNotification || !result.state.active) {
      clearNotificationTimer();
    }

    if (result.activatedNewNotification && result.state.active) {
      clearNotificationTimer();
      const activeToken = result.state.active.token;
      const autoDismissMs = Math.max(250, result.state.active.durationMs);
      notificationTimerRef.current = window.setTimeout(() => {
        notificationTimerRef.current = null;
        const nextState = dismissTrickNotificationByToken(
          notificationStateRef.current,
          activeToken
        );
        if (nextState !== notificationStateRef.current) {
          notificationStateRef.current = nextState;
          setActiveTrickNotification(nextState.active);
        }
      }, autoDismissMs);
    }
  }, [
    effectiveGameId,
    gameState.phase,
    gameState.currentTrick.trickNumber,
    gameState.currentTrick.plays.length,
    isOnline,
    effectiveGameSpeed,
    onlineRoom?.trickResolutionDurationMs,
    lastOutcomeSignature,
    suppressTrickReplay,
    trickNotificationDurationMs,
  ]);

  const lastContinuedTrickKeyRef = useRef<string | null>(null);

  useEffect(() => {
    if (gameState.phase !== 'trick_result') {
      lastContinuedTrickKeyRef.current = null;
    }
  }, [effectiveGameId, gameState.phase, gameState.currentTrick.trickNumber]);

  const handleContinueTrick = () => {
    if (gameState.phase !== 'trick_result') return;
    const trickKey = `${effectiveGameId}:${gameState.currentTrick.trickNumber}`;
    if (lastContinuedTrickKeyRef.current === trickKey) return;
    lastContinuedTrickKeyRef.current = trickKey;
    clearNotificationTimer();
    notificationStateRef.current = clearActiveTrickNotification(notificationStateRef.current);
    setActiveTrickNotification(null);
    resetFailedVisuals();
    onContinueTrick();
  };

  // Authoritative Failed Trick (Rang Vapas) visual snapshot & 4-phase collection animation:
  // - Derived strictly from engine/server FailedTrickOutcome (never seat or turn order)
  // - Uses an immutable snapshot of ONLY the cards played in the failed trick
  // - Immediately cancelled & cleared when a new trick starts, match restarts, or game finishes
  const failedOutcome =
    gameState.phase === 'trick_result' && gameState.lastOutcome?.type === 'failed'
      ? gameState.lastOutcome
      : null;
  const failedOutcomeRef = useRef(failedOutcome);
  failedOutcomeRef.current = failedOutcome;

  useEffect(() => {
    if (failedVisualGameIdRef.current !== effectiveGameId) {
      failedVisualGameIdRef.current = effectiveGameId;
      seenFailedTrickIdsRef.current.clear();
      resetFailedVisuals();
    }

    // Immediate cancellation whenever a new trick starts or the match finishes
    if (gameState.phase === 'playing' || gameState.phase === 'finished') {
      resetFailedVisuals();
      return;
    }

    const activeFailedOutcome = failedOutcomeRef.current;
    if (!activeFailedOutcome) {
      return;
    }

    const snapshot = extractFailedTrickSnapshot(
      effectiveGameId,
      activeFailedOutcome,
      playersRef.current
    );

    if (seenFailedTrickIdsRef.current.has(snapshot.trickId)) {
      return;
    }
    seenFailedTrickIdsRef.current.add(snapshot.trickId);

    if (suppressTrickReplay) {
      return;
    }

    clearFailedVisualTimers();
    setActiveFailedSnapshot(snapshot);

    const activeFailedDurationMs =
      isOnline && typeof onlineRoom?.trickResolutionDurationMs === 'number'
        ? onlineRoom.trickResolutionDurationMs
        : getTrickDisplayDurationMs(true, effectiveGameSpeed);
    const failedTimeline = getFailedTrickTimelineMs(activeFailedDurationMs);

    // Keep all played cards visible on the table throughout the active cut resolution window.
    // Brief initial cut highlight pulse transitions to sustained collector "+N" impact indicator.
    setFailedTrajectories([]);

    if (!animationsActive) {
      setFailedVisualStage('collect_impact');
      const tClear = window.setTimeout(() => {
        resetFailedVisuals();
      }, failedTimeline.effectEnd);
      failedVisualTimersRef.current = [tClear];
      return;
    }

    setFailedVisualStage('cut_highlight');

    const tImpact = window.setTimeout(() => {
      setFailedVisualStage('collect_impact');
    }, failedTimeline.cutHighlightEnd);

    const tClear = window.setTimeout(() => {
      resetFailedVisuals();
    }, failedTimeline.effectEnd);

    failedVisualTimersRef.current = [tImpact, tClear];
  }, [
    effectiveGameId,
    effectiveGameSpeed,
    isOnline,
    onlineRoom?.trickResolutionDurationMs,
    gameState.phase,
    lastOutcomeSignature,
    suppressTrickReplay,
    animationsActive,
    perspectivePlayer.id,
  ]);

  // Trigger synchronized 4-frame Sigh of Relief ONLY from server/engine-confirmed successful tricks
  const successOutcome =
    gameState.phase === 'trick_result' && gameState.lastOutcome?.type === 'success'
      ? gameState.lastOutcome
      : null;
  const successEventKey = buildSuccessTrickEventKey(successOutcome);

  const successOutcomeRef = useRef(successOutcome);
  successOutcomeRef.current = successOutcome;

  const clearReliefTimers = () => {
    for (const id of reliefTimersRef.current) {
      window.clearTimeout(id);
    }
    reliefTimersRef.current = [];
  };

  // Clear timers strictly on unmount
  useEffect(() => () => clearReliefTimers(), []);

  // Immediately cancel any running relief animation if animations turn off or a failed trick starts
  useEffect(() => {
    if (!animationsActive || activeFailedSnapshot !== null) {
      clearReliefTimers();
      setReliefAnimState((prev) =>
        prev.frame === 'idle' ? prev : { frame: 'idle', eligibleIds: new Set() }
      );
    }
  }, [animationsActive, activeFailedSnapshot]);

  // Synchronized Sigh of Relief sequence scaled strictly within the active successful-trick resolution window
  useEffect(() => {
    const activeSuccess = successOutcomeRef.current;
    if (!activeSuccess || !successEventKey || !animationsActive) {
      return;
    }
    if (lastAnimatedSuccessKeyRef.current === successEventKey) {
      return;
    }
    lastAnimatedSuccessKeyRef.current = successEventKey;

    const eligibleIds = new Set(
      getReliefEligiblePlayerIds(playersRef.current, activeSuccess)
    );
    if (eligibleIds.size === 0) {
      return;
    }

    const activeSuccessDurationMs =
      isOnline && typeof onlineRoom?.trickResolutionDurationMs === 'number'
        ? onlineRoom.trickResolutionDurationMs
        : getTrickDisplayDurationMs(false, effectiveGameSpeed);
    const reliefTimeline = getReliefAnimationTimelineMs(activeSuccessDurationMs);

    clearReliefTimers();
    setReliefAnimState({ frame: 'hold', eligibleIds });

    const tExhale = window.setTimeout(() => {
      setReliefAnimState({ frame: 'exhale', eligibleIds });
    }, reliefTimeline.frame1ExhaleMs);

    const tSmile = window.setTimeout(() => {
      setReliefAnimState({ frame: 'smile', eligibleIds });
    }, reliefTimeline.frame2SmileMs);

    const tSettle = window.setTimeout(() => {
      setReliefAnimState({ frame: 'settle', eligibleIds });
    }, reliefTimeline.frame3SettleMs);

    const tDone = window.setTimeout(() => {
      setReliefAnimState({ frame: 'idle', eligibleIds: new Set() });
      reliefTimersRef.current = [];
    }, reliefTimeline.totalDurationMs);

    reliefTimersRef.current = [tExhale, tSmile, tSettle, tDone];
  }, [
    successEventKey,
    animationsActive,
    isOnline,
    onlineRoom?.trickResolutionDurationMs,
    effectiveGameSpeed,
  ]);

  // Reset trick animation dedup keys when starting a fresh match (gameId change or trick 1)
  useEffect(() => {
    if (gameState.currentTrick.trickNumber === 1 && gameState.phase === 'playing') {
      seenFailedTrickIdsRef.current.clear();
      lastAnimatedSuccessKeyRef.current = null;
      lastCelebratedKeyRef.current = null;
      clearReliefTimers();
      setReliefAnimState({ frame: 'idle', eligibleIds: new Set() });
    }
  }, [effectiveGameId, gameState.currentTrick.trickNumber, gameState.phase]);

  // Optional lightweight celebration when a player finishes safe on a trick
  useEffect(() => {
    if (!animationsActive) {
      setCelebrationLabel(null);
      return;
    }
    const outcome = gameState.lastOutcome;
    if (
      (gameState.phase === 'trick_result' || gameState.phase === 'finished') &&
      outcome &&
      outcome.newlyFinishedIds.length > 0
    ) {
      const key = `finish:${outcome.trickNumber}:${outcome.newlyFinishedIds.join(',')}`;
      if (lastCelebratedKeyRef.current === key) return;
      lastCelebratedKeyRef.current = key;
      const names = outcome.newlyFinishedIds
        .map((id) => players.find((p) => p.id === id)?.name ?? 'Player')
        .join(' & ');
      setCelebrationLabel(`${names} Finished Safe!`);
      const resolutionWindowMs = getTrickDisplayDurationMs(
        outcome.type === 'failed',
        effectiveGameSpeed
      );
      const hideMs = Math.min(1400, Math.max(600, resolutionWindowMs - 50));
      const timer = window.setTimeout(() => setCelebrationLabel(null), hideMs);
      return () => window.clearTimeout(timer);
    }
  }, [animationsActive, effectiveGameSpeed, gameState.phase, gameState.lastOutcome, players]);

  // Authoritative facial expressions (server-computed in online mode, trickHistory-derived locally)
  const playerExpressions = useMemo<Record<string, PlayerFacialState>>(() => {
    const maybeClientGame = gameState as ClientGameStateView;
    if (maybeClientGame.playerExpressions) {
      return maybeClientGame.playerExpressions;
    }
    return derivePlayerExpressionStates({
      playerIds: players.map((p) => p.id),
      trickHistory: gameState.trickHistory,
      lastOutcome: gameState.lastOutcome,
      phase: gameState.phase,
      donkeyPlayerId: gameState.donkeyPlayerId,
      finishedPlayerIds: players.filter((p) => p.finished).map((p) => p.id),
    });
  }, [gameState, players]);

  const getPlayerFacialState = (player: UnifiedPlayer): PlayerFacialState => {
    const state = playerExpressions[player.id];
    if (state) return state;
    if (player.finished) {
      return {
        ...CALM_FACIAL_STATE,
        expression: 'happy',
        label: 'Finished Safe',
      };
    }
    return CALM_FACIAL_STATE;
  };

  const getPlayerReliefFrame = (player: UnifiedPlayer): ReliefAnimationFrame => {
    if (!animationsActive || player.finished || player.removed) {
      return 'idle';
    }
    if (reliefAnimState.frame !== 'idle' && reliefAnimState.eligibleIds.has(player.id)) {
      return reliefAnimState.frame;
    }
    return 'idle';
  };

  const isCollectorImpactActive =
    activeFailedSnapshot !== null && failedVisualStage === 'collect_impact';

  const isCollectorHighlightFor = (playerId: string): boolean =>
    activeFailedSnapshot !== null &&
    activeFailedSnapshot.collectorId === playerId &&
    failedVisualStage !== 'idle';

  const isCutterHighlightFor = (playerId: string): boolean =>
    activeFailedSnapshot !== null &&
    activeFailedSnapshot.cutterId === playerId &&
    failedVisualStage !== 'idle';

  const getPlayerPenaltyDelta = (playerId: string): number | null => {
    if (isCollectorImpactActive && activeFailedSnapshot.collectorId === playerId) {
      return activeFailedSnapshot.collectedCount;
    }
    return null;
  };

  const isSuccessSweepActive =
    animationsActive &&
    gameState.phase === 'trick_result' &&
    gameState.lastOutcome?.type === 'success';

  const isFailedShakeActive =
    animationsActive &&
    activeFailedSnapshot !== null &&
    failedVisualStage === 'cut_highlight';

  // All played cards must stay visible on the table until the trick countdown finishes
  const isFailedCardsHiddenInFlight = false;

  // Synchronized Rang Vapas cutter facial animation (identical across all multiplayer clients)
  const activeRangVapasReaction = useMemo(() => {
    if (!activeFailedSnapshot || failedVisualStage === 'idle') return null;
    return getRangVapasReactionForOutcome(activeFailedSnapshot.outcome, gameState.trickHistory);
  }, [activeFailedSnapshot, failedVisualStage, gameState.trickHistory]);

  // Live voice speaking player IDs (private rooms only)
  const speakingPlayerIds = useMemo(() => {
    const ids = new Set<string>();
    if (!voiceEnabled) return ids;
    for (const p of voiceRoster) {
      if (p.enabled && p.speaking) {
        ids.add(p.playerId);
      }
    }
    if (voiceSnapshot?.joined && voiceSnapshot.speaking && onlineRoom?.yourPlayerId) {
      ids.add(onlineRoom.yourPlayerId);
    }
    return ids;
  }, [voiceEnabled, voiceRoster, voiceSnapshot?.joined, voiceSnapshot?.speaking, onlineRoom?.yourPlayerId]);

  // Map each active emoji reaction to its avatar anchor (recipient for targeted reactions, sender for Everyone)
  const activeEmojiBySeatId = useMemo(() => {
    const map = new Map<string, TableEmojiEvent>();
    for (const reaction of tableEmojis) {
      const anchorId =
        reaction.targetPlayerId !== 'all' ? reaction.targetPlayerId : reaction.senderId;
      map.set(anchorId, reaction);
    }
    return map;
  }, [tableEmojis]);

  const emojiTargetOptions = useMemo(
    () => opponents.map((opp) => ({ id: opp.id, name: opp.name })),
    [opponents]
  );

  const effectiveTurnTotalSeconds = isOnline
    ? onlineRoom?.turnTimerSeconds || DEFAULT_TURN_TIMER_SECONDS
    : settings.turnTimerSeconds || DEFAULT_TURN_TIMER_SECONDS;

  const configuredTurnTimerSeconds = isOnline
    ? onlineRoom?.turnTimerSeconds ?? DEFAULT_TURN_TIMER_SECONDS
    : settings.turnTimerSeconds;

  const activeTurnDeadlineAt = isOnline
    ? onlineRoom?.turnDeadlineAt ?? null
    : localTimerState.deadlineAt;

  const isCountdownPaused =
    gameState.phase !== 'playing' ||
    needsPrivacyCurtain ||
    (activeFailedSnapshot !== null && failedVisualStage !== 'idle') ||
    (isOnline && connectionInfo.status !== 'connected');

  const redTickTurnKey = `${gameState.currentTrick.trickNumber}:${gameState.currentTurnPlayerId ?? 'none'}:${activeTurnDeadlineAt ?? 'untimed'}`;
  const lastRedTickRef = useRef<{ turnKey: string; second: number | null }>({
    turnKey: '',
    second: null,
  });

  // Reset red-tick dedupe tracker whenever the turn changes or stops being actionable
  useEffect(() => {
    lastRedTickRef.current = { turnKey: redTickTurnKey, second: null };
  }, [redTickTurnKey, turnState.canActNow, settings.soundEnabled, isCountdownPaused]);

  // Subtle 1Hz ticking cue ONLY during the local player's own actionable turn in the final 20% red phase
  useEffect(() => {
    if (
      !turnState.canActNow ||
      !settings.soundEnabled ||
      configuredTurnTimerSeconds <= 0 ||
      activeTurnDeadlineAt === null ||
      isCountdownPaused
    ) {
      return;
    }

    const evaluateRedTick = () => {
      const snap = computeCountdownSnapshot({
        totalSeconds: configuredTurnTimerSeconds,
        deadlineAt: activeTurnDeadlineAt,
        nowMs: Date.now(),
        isTimerEnabled: configuredTurnTimerSeconds > 0,
      });

      const lastSecond =
        lastRedTickRef.current.turnKey === redTickTurnKey ? lastRedTickRef.current.second : null;

      if (
        shouldPlayRedCountdownTick({
          isLocalActionableTurn: turnState.canActNow,
          soundEnabled: settings.soundEnabled,
          isTimed: snap.isTimed,
          isPaused: isCountdownPaused,
          phase: snap.phase,
          remainingSeconds: snap.remainingSeconds,
          lastTickedSecond: lastSecond,
        })
      ) {
        lastRedTickRef.current = { turnKey: redTickTurnKey, second: snap.remainingSeconds };
        playCountdownRedTickSound(true);
      }
    };

    evaluateRedTick();
    const intervalId = window.setInterval(evaluateRedTick, 120);
    return () => window.clearInterval(intervalId);
  }, [
    turnState.canActNow,
    settings.soundEnabled,
    configuredTurnTimerSeconds,
    activeTurnDeadlineAt,
    isCountdownPaused,
    redTickTurnKey,
  ]);

  return (
    <div
      ref={tableViewportRef}
      data-testid="card-table-viewport"
      data-game-speed={effectiveGameSpeed}
      data-expanded-table={isExpandedTable ? 'true' : 'false'}
      data-compact-landscape={mobileLayout.isCompactLandscape ? 'true' : 'false'}
      data-compact-portrait={mobileLayout.isCompactPortrait ? 'true' : 'false'}
      data-tight-expanded-portrait={mobileLayout.isTightExpandedPortrait ? 'true' : 'false'}
      data-compact-desktop={mobileLayout.isCompactDesktop ? 'true' : 'false'}
      data-measured-table-width={measuredMainWidth}
      data-measured-table-height={measuredViewportHeight}
      className="h-[min(100dvh,var(--table-viewport-h,100dvh))] max-h-[min(100dvh,var(--table-viewport-h,100dvh))] flex flex-col skeuo-canvas overflow-hidden overscroll-none safe-px-screen"
    >
      {/* Top Brushed Silver-Linen Header Bar */}
      <header
        className={`shrink-0 walnut-rail px-2 sm:px-5 ${
          mobileLayout.isCompactLandscape
            ? 'pt-[max(env(safe-area-inset-top,0px),0.0625rem)] pb-[2px]'
            : mobileLayout.isExpandedTable && mobileLayout.isMobile
              ? 'pt-[calc(env(safe-area-inset-top,0px)+0.15rem)] pb-0.5'
              : mobileLayout.isCompactDesktop
                ? 'pt-[calc(env(safe-area-inset-top,0px)+0.25rem)] pb-1'
                : mobileLayout.isCompactPortrait
                  ? 'pt-[calc(env(safe-area-inset-top,0px)+0.2rem)] pb-1'
                  : `pt-[calc(env(safe-area-inset-top,0px)+0.35rem)] ${
                      mobileLayout.density === 'ultra' ? 'pb-1' : 'pb-1.5'
                    } sm:pt-[calc(env(safe-area-inset-top,0px)+0.375rem)] sm:pb-1.5`
        } flex items-center justify-between gap-1.5 sm:gap-2 z-30`}
      >
        {/* Left: Exit Button (Disabled Mid-Trick) + Room Code Plaque + Difficulty Badge */}
        <div className="flex items-center gap-1 sm:gap-2 min-w-0">
          <button
            type="button"
            disabled={!exitAllowedNow}
            onClick={() => setConfirmLeave(true)}
            aria-label={exitAllowedNow ? 'Exit game' : 'Exit disabled during trick'}
            title={
              exitAllowedNow
                ? 'Exit game between tricks'
                : 'Wait for the current trick to finish before exiting'
            }
            className={`w-8 h-8 sm:w-9 sm:h-9 rounded-full flex items-center justify-center shrink-0 ${
              exitAllowedNow
                ? 'skeuo-btn-silver text-[#2B231B] dark:text-[#E6ECF7] cursor-pointer'
                : 'skeuo-recessed text-[#9A8C7B] dark:text-[#667389] opacity-60 cursor-not-allowed'
            }`}
          >
            <LogOut className="w-3.5 h-3.5 sm:w-4 sm:h-4" aria-hidden="true" />
          </button>

          <span className="px-1.5 sm:px-2.5 py-0.5 sm:py-1 rounded-full skeuo-recessed font-mono font-bold tracking-[0.06em] sm:tracking-[0.12em] text-[10.5px] sm:text-xs text-[#1B4930] dark:text-[#DCE6F5] whitespace-nowrap shrink-0">
            {roomCode}
          </span>

          <span
            data-testid="gameplay-difficulty-badge"
            className={`inline-flex items-center px-1.5 sm:px-2 py-0.5 rounded-full text-[10px] sm:text-[11px] font-bold tracking-wide border whitespace-nowrap shrink-0 ${
              difficulty === 'easy'
                ? 'bg-[#ECF8F0] text-[#154A2C] border-[#8EC8A3] dark:bg-[#132C21] dark:text-[#6EE7B7] dark:border-[#267A50]'
                : difficulty === 'medium'
                  ? 'bg-[#FFF5DF] text-[#7D4F09] border-[#DFBC69] dark:bg-[#2A2013] dark:text-[#FCD34D] dark:border-[#926B22]'
                  : 'bg-[#FFF0EC] text-[#8E2014] border-[#DC8F80] dark:bg-[#2D1719] dark:text-[#FCA5A5] dark:border-[#9B342E]'
            }`}
          >
            {DIFFICULTY_META[difficulty].label}
          </span>
        </div>

        {/* Center/Right: Easy Mobile Discards Toggle + Easy Desktop Out Pill + Brushed Silver Utility Icons */}
        <div className="flex items-center gap-1 sm:gap-1.5 min-w-0 overflow-x-auto sm:overflow-visible overflow-y-visible py-1 -my-1 no-scrollbar">
          {difficulty === 'easy' && (
            <button
              type="button"
              onClick={() => setDiscardDrawerOpen(true)}
              aria-label={`Open card tracker (${totalRemainingCards} in game, ${uniqueDiscardedCount} discarded)`}
              className="lg:hidden min-h-[32px] px-2 sm:px-2.5 py-0.5 sm:py-1 rounded-full skeuo-btn-ivory text-[10.5px] sm:text-[11px] font-bold text-[#231D17] dark:text-[#E6EEF9] inline-flex items-center gap-1 cursor-pointer tabular-nums whitespace-nowrap shrink-0"
            >
              <Layers className="w-3.5 h-3.5 text-[#1E6B42] dark:text-[#4ADE80] shrink-0" aria-hidden="true" />
              <span className="hidden min-[400px]:inline">Out:</span>
              <span>{uniqueDiscardedCount}</span>
            </button>
          )}

          {difficulty === 'easy' && (
            <div
              data-testid="header-out-count-pill"
              title={`Still in game: ${totalRemainingCards} · Permanently discarded: ${uniqueDiscardedCount}`}
              className="hidden lg:inline-flex px-2.5 py-0.5 sm:py-1 rounded-full skeuo-recessed text-[11px] sm:text-xs font-bold text-[#2D251C] dark:text-[#DCE6F5] items-center gap-1.5 tabular-nums whitespace-nowrap"
            >
              <Trash2 className="w-3.5 h-3.5 text-[#8E6520] dark:text-[#F59E0B]" aria-hidden="true" />
              <span>Out: {uniqueDiscardedCount}</span>
            </div>
          )}

          {isPassAndPlay && (
            <button
              type="button"
              onClick={onToggleOpenHands}
              aria-label="Toggle open hands testing"
              aria-pressed={settings.openHandsTesting}
              className={`w-9 h-9 rounded-full flex items-center justify-center cursor-pointer ${
                settings.openHandsTesting
                  ? 'skeuo-btn-brass text-[#3A280A] dark:text-[#FFF2D4]'
                  : 'skeuo-btn-silver text-[#2B231B] dark:text-[#E6ECF7]'
              }`}
            >
              {settings.openHandsTesting ? (
                <Eye className="w-4 h-4" aria-hidden="true" />
              ) : (
                <EyeOff className="w-4 h-4" aria-hidden="true" />
              )}
            </button>
          )}

          {voiceEnabled &&
            voiceSnapshot &&
            onlineRoom &&
            onJoinVoice &&
            onLeaveVoice &&
            onDismissVoiceError && (
              <VoiceChatControls
                snapshot={voiceSnapshot}
                onJoinVoice={onJoinVoice}
                onLeaveVoice={onLeaveVoice}
                onToggleMic={onToggleVoiceMic}
                onDismissError={onDismissVoiceError}
              />
            )}

          <button
            type="button"
            onClick={onToggleMusic}
            data-testid="gameplay-music-toggle"
            aria-label={settings.musicEnabled ? 'Mute background music' : 'Play background music'}
            aria-pressed={settings.musicEnabled}
            title={settings.musicEnabled ? 'Music ON' : 'Music OFF'}
            className="relative w-8 h-8 sm:w-9 sm:h-9 rounded-full skeuo-btn-silver text-[#2B231B] dark:text-[#E6ECF7] flex items-center justify-center cursor-pointer shrink-0"
          >
            <Music
              className={`w-3.5 h-3.5 sm:w-4 sm:h-4 ${settings.musicEnabled ? '' : 'opacity-50'}`}
              aria-hidden="true"
            />
            {!settings.musicEnabled && (
              <span
                aria-hidden="true"
                className="pointer-events-none absolute w-[18px] h-[1.75px] rounded-full bg-current opacity-85 -rotate-45"
              />
            )}
          </button>

          <button
            type="button"
            onClick={onToggleSound}
            aria-label={settings.soundEnabled ? 'Mute sound' : 'Unmute sound'}
            aria-pressed={settings.soundEnabled}
            className="w-8 h-8 sm:w-9 sm:h-9 rounded-full skeuo-btn-silver text-[#2B231B] dark:text-[#E6ECF7] flex items-center justify-center cursor-pointer shrink-0"
          >
            {settings.soundEnabled ? (
              <Volume2 className="w-3.5 h-3.5 sm:w-4 sm:h-4" aria-hidden="true" />
            ) : (
              <VolumeX className="w-3.5 h-3.5 sm:w-4 sm:h-4 opacity-55" aria-hidden="true" />
            )}
          </button>

          <button
            type="button"
            onClick={onOpenRules}
            aria-label="How to play"
            className="w-8 h-8 sm:w-9 sm:h-9 rounded-full skeuo-btn-silver text-[#2B231B] dark:text-[#E6ECF7] flex items-center justify-center cursor-pointer shrink-0"
          >
            <BookOpen className="w-3.5 h-3.5 sm:w-4 sm:h-4" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={onOpenSettings}
            aria-label="Settings"
            className="w-8 h-8 sm:w-9 sm:h-9 rounded-full skeuo-btn-silver text-[#2B231B] dark:text-[#E6ECF7] flex items-center justify-center cursor-pointer shrink-0"
          >
            <Settings className="w-3.5 h-3.5 sm:w-4 sm:h-4" aria-hidden="true" />
          </button>
        </div>
      </header>

      {/* Connection Status Banner */}
      {isOnline && connectionInfo.status !== 'connected' && (
        <ConnectionBanner
          connectionInfo={connectionInfo}
          variant="table"
          onRetryNow={onRetryReconnect}
          onReturnHome={onReturnHome}
        />
      )}

      {/* Pending Host Transfer Request in-game */}
      {onlineRoom?.pendingHostTransfer &&
        onlineRoom.pendingHostTransfer.toPlayerId === onlineRoom.yourPlayerId && (
          <div className="bg-[#FFF4DA] dark:bg-[#2A2013] border-b border-[#D8B256] dark:border-[#926B22] text-[#3A280A] dark:text-[#FDE68A] px-4 py-1.5 text-xs sm:text-sm font-semibold flex flex-wrap items-center justify-center gap-3 z-20 shadow-xs">
            <span>
              <strong>{onlineRoom.pendingHostTransfer.fromPlayerName}</strong> wants to transfer
              Host ownership to you.
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onOnlineRespondHostTransfer?.(true)}
                className="px-3 py-1 rounded-lg skeuo-btn-emerald text-xs font-bold cursor-pointer"
              >
                Accept
              </button>
              <button
                type="button"
                onClick={() => onOnlineRespondHostTransfer?.(false)}
                className="px-3 py-1 rounded-lg skeuo-btn-ivory text-[#231D17] dark:text-[#F2F5FA] text-xs font-bold cursor-pointer"
              >
                Decline
              </button>
            </div>
          </div>
        )}

      {/* Body Wrapper: Game Column (with Portrait Bottom-Docked Chat) + Desktop Easy Sidebar + Landscape/Desktop Right-Docked Chat */}
      <div className="relative z-10 flex-1 min-h-0 flex overflow-hidden">
        <div className="flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden">
        {/* Main Table Body */}
        <main
          ref={tableMainRef}
          data-testid="card-table-main"
          className={`flex-1 min-w-0 min-h-0 relative flex flex-col justify-center overflow-x-hidden ${
            mobileLayout.allowsFallbackScroll ? 'overflow-y-auto' : 'overflow-y-hidden'
          } ${
            mobileLayout.isCompactLandscape
              ? isExpandedTable
                ? 'gap-[2px] px-2.5 py-[2px]'
                : 'gap-[3px] px-2.5 py-[2px]'
              : mobileLayout.isTightExpandedPortrait
                ? `gap-1 px-2.5 pt-1 ${isChatBottomDocked ? 'pb-1' : 'pb-[calc(env(safe-area-inset-bottom,0px)+0.25rem)]'}`
                : mobileLayout.isCompactPortrait
                  ? `gap-1.5 px-2.5 pt-1 ${isChatBottomDocked ? 'pb-1' : 'pb-[calc(env(safe-area-inset-bottom,0px)+0.3rem)]'}`
                  : mobileLayout.isCompactDesktop
                    ? 'gap-1.5 px-3 sm:px-5 pt-1.5 pb-1.5'
                    : `gap-2 sm:gap-2.5 px-2.5 sm:px-5 pt-2 sm:pt-2.5 ${
                        isChatBottomDocked
                          ? 'pb-1.5'
                          : 'pb-[calc(env(safe-area-inset-bottom,0px)+0.45rem)] sm:pb-[calc(env(safe-area-inset-bottom,0px)+0.55rem)]'
                      }`
          }`}
        >
          {/* MEDIUM MODE ONLY: Exact Remaining Suit Counts + Occasional Unobtrusive Hint */}
          {difficulty === 'medium' && (
            <MediumAssistBar
              removedCards={gameState.removedCards}
              hint={mediumHint}
              compact={useCompactSize || mobileLayout.isCompactDesktop}
              deckCount={deckCount}
            />
          )}

          {/* TOP OPPONENTS ROW: Compact Beveled Seat Plaques with Enamel Avatar Frames */}
          <section
            aria-label="Opponents"
            data-testid="original-opponents-row"
            className="relative z-20 shrink-0 w-full max-w-5xl mx-auto"
          >
            {(() => {
              const badgeGridCols = mobileLayout.isExpandedTable
                ? mobileLayout.opponentGridCols
                : undefined;

              const renderOpponentSeatCard = (
                opp: UnifiedPlayer,
                oppIdx: number,
                isExpandedTopRow: boolean,
                extraWidthClass = ''
              ) => {
                const isTurn =
                  gameState.phase === 'playing' && gameState.currentTurnPlayerId === opp.id;
                const hasPlayedThisTrick = gameState.currentTrick.plays.some(
                  (tp) => tp.playerId === opp.id
                );
                const facialState = getPlayerFacialState(opp);
                const penaltyDelta = getPlayerPenaltyDelta(opp.id);
                const isCutterHighlight = isCutterHighlightFor(opp.id);
                const isCollectorHighlight = isCollectorHighlightFor(opp.id);
                const oppTrickRole: 'cutter' | 'collector' | null = isCutterHighlight
                  ? 'cutter'
                  : isCollectorHighlight
                    ? 'collector'
                    : null;
                const isCutterTaunt = activeRangVapasReaction?.cutterId === opp.id;
                const oppEmojiReaction = activeEmojiBySeatId.get(opp.id) ?? null;
                const oppChatBubble = roomChat?.incomingBubblesByPlayerId?.[opp.id] ?? null;

                // Use compact horizontal seat plaques on desktop (2P–6P and wide 7–12P) and whenever mobile/landscape width allows;
                // use full-width-name 2-row plaques in narrow landscape seats or compact 7–12P grids so names stay readable.
                const isHorizontalOnMobile = mobileLayout.useHorizontalOpponentPlaque;
                const useTwoRowCompactSeat =
                  !isHorizontalOnMobile &&
                  (mobileLayout.isCompactLandscape || mobileLayout.isExpandedTable);
                const seatDirectionClass = useTwoRowCompactSeat
                  ? mobileLayout.isExpandedTable
                    ? mobileLayout.isCompactLandscape
                      ? 'flex-col items-stretch text-left gap-[1px] px-1 pt-[1.5px] pb-[2px]'
                      : 'flex-col items-stretch text-left gap-[1.5px] px-1 pt-[2px] pb-[3px]'
                    : 'flex-col items-stretch text-left gap-[1px] px-1.5 py-[2px]'
                  : isHorizontalOnMobile
                    ? mobileLayout.isCompactLandscape
                      ? 'flex-row items-center text-left gap-1 px-1.5 py-[2px]'
                      : mobileLayout.isExpandedTable
                        ? 'flex-row items-center text-left gap-1.5 px-2 py-1'
                        : mobileLayout.isCompactPortrait
                          ? 'flex-row items-center text-left gap-1.5 px-2 py-1'
                          : 'flex-row items-center text-left gap-2 sm:gap-2.5 px-2.5 py-1.5'
                    : mobileLayout.isDenseMobileOpponents
                      ? useCompactSize
                        ? 'flex-col sm:flex-row items-center text-center sm:text-left gap-0.5 sm:gap-1.5 px-1 py-0.5 sm:px-1.5 sm:py-0.5'
                        : 'flex-col sm:flex-row items-center text-center sm:text-left gap-1 sm:gap-2 px-1 py-1 sm:px-2.5 sm:py-1.5'
                      : useCompactSize
                        ? 'flex-col sm:flex-row items-center text-center sm:text-left gap-0.5 sm:gap-1.5 px-1.5 py-1 sm:px-2 sm:py-0.5'
                        : 'flex-col sm:flex-row items-center text-center sm:text-left gap-1 sm:gap-2.5 px-1.5 py-1.5 sm:px-2.5 sm:py-1.5';

                const renderOppAvatar = () => (
                  <div
                    data-player-avatar-target={opp.id}
                    className={`shrink-0 ${
                      mobileLayout.isExpandedTable && useTwoRowCompactSeat
                        ? 'table-opp-avatar-expanded-compact'
                        : mobileLayout.isCompactLandscape
                          ? 'table-opp-avatar-compact-landscape'
                          : ''
                    }`}
                  >
                    <PlayerAvatar
                      name={opp.name}
                      type={opp.type}
                      avatarColor={opp.avatarColor}
                      avatarId={opp.avatarId ?? opp.botAvatarId}
                      botAvatarId={opp.botAvatarId}
                      customAvatarUrl={opp.type === 'human' ? opp.customAvatarUrl : undefined}
                      playerId={opp.id}
                      size={
                        mobileLayout.isMobile ||
                        mobileLayout.isCompactLandscape ||
                        mobileLayout.isExpandedTable
                          ? mobileLayout.opponentAvatarSize
                          : 'sm'
                      }
                      expression={facialState.expression}
                      expressionIntensity={facialState.intensity}
                      failStreak={facialState.consecutiveFailStreak}
                      reliefFrame={getPlayerReliefFrame(opp)}
                      tauntVariant={isCutterTaunt ? activeRangVapasReaction?.variant ?? null : null}
                      tauntCaption={isCutterTaunt ? activeRangVapasReaction?.caption ?? null : null}
                      isSpeaking={speakingPlayerIds.has(opp.id)}
                      showHumanFace
                      activeTurn={isTurn}
                      trickRole={oppTrickRole}
                      disconnected={!opp.connected && opp.type === 'human' && !opp.finished}
                      penaltyDelta={penaltyDelta}
                      badgeAlign={
                        useTwoRowCompactSeat
                          ? (typeof badgeGridCols === 'number' && badgeGridCols > 1
                              ? oppIdx % badgeGridCols === badgeGridCols - 1 ||
                                oppIdx === opponents.length - 1
                              : oppIdx === opponents.length - 1)
                            ? 'right'
                            : 'left'
                          : getOpponentBadgeAlignment(oppIdx, opponents.length, badgeGridCols)
                      }
                      hideStatusBadges
                      animated={animationsActive}
                    />
                  </div>
                );

                const renderOppStatusRow = (alignLeft: boolean) => (
                  <div
                    className={`${
                      useCompactSize || mobileLayout.isExpandedTable ? 'mt-0' : 'mt-0.5'
                    } ${
                      alignLeft
                        ? 'justify-start'
                        : isHorizontalOnMobile
                          ? 'justify-start'
                          : mobileLayout.isCompactLandscape || useTwoRowCompactSeat
                            ? 'justify-end'
                            : 'justify-center sm:justify-start'
                    } ${
                      useTwoRowCompactSeat ? 'text-[9.5px]' : 'text-[10px] sm:text-[11px]'
                    } text-[#5A4D3F] dark:text-[#9AA8BE] tabular-nums leading-tight flex items-center gap-1 max-w-full overflow-hidden`}
                  >
                    {opp.removed ? (
                      <span className="text-[#B4281B] dark:text-[#F87171] font-bold truncate">Removed</span>
                    ) : opp.finished ? (
                      <span className="text-[#1B6B3F] dark:text-[#4ADE80] font-bold truncate">
                        Safe #{opp.finishOrder}
                      </span>
                    ) : (
                      <>
                        <span
                          className={`${
                            mobileLayout.isExpandedTable ? 'px-[3px] py-0' : 'px-1 py-[0.5px]'
                          } rounded skeuo-recessed font-mono font-bold whitespace-nowrap shrink-0 ${
                            isTurn
                              ? 'text-[#231D17] dark:text-[#4ADE80] dark:border-[#2E9E66]/65'
                              : 'text-[#231D17] dark:text-[#DCE6F5]'
                          }`}
                        >
                          <span className={useTwoRowCompactSeat || mobileLayout.isExpandedTable ? 'inline' : 'sm:hidden'}>
                            {opp.cardCount}c
                          </span>
                          {!useTwoRowCompactSeat && !mobileLayout.isExpandedTable && (
                            <span className="hidden sm:inline">
                              {opp.cardCount} {opp.cardCount === 1 ? 'card' : 'cards'}
                            </span>
                          )}
                        </span>
                        {!opp.connected && opp.type === 'human' ? (
                          <span className="inline-flex items-center gap-0.5 text-[#B4281B] dark:text-[#F87171] font-bold whitespace-nowrap truncate">
                            <WifiOff className="w-3 h-3 shrink-0" aria-hidden="true" />
                            <span className="hidden sm:inline">Off</span>
                          </span>
                        ) : mobileLayout.isExpandedTable ? null : isTurn ? (
                          <span
                            className={`text-[#17683C] dark:text-[#4ADE80] font-extrabold whitespace-nowrap truncate ${
                              mobileLayout.isDenseMobileOpponents && !mobileLayout.isCompactLandscape
                                ? 'hidden sm:inline'
                                : ''
                            }`}
                          >
                            · Turn
                          </span>
                        ) : hasPlayedThisTrick ? (
                          <span
                            className={`text-[#1E6B42] dark:text-[#6EE7B7] font-bold whitespace-nowrap truncate ${
                              mobileLayout.isDenseMobileOpponents && !mobileLayout.isCompactLandscape
                                ? 'hidden sm:inline'
                                : ''
                            }`}
                          >
                            {useTwoRowCompactSeat ? '· P' : '· Played'}
                          </span>
                        ) : null}
                      </>
                    )}
                  </div>
                );

                // In 7-12P 2-row grids, Row 1 bubbles/reactions dock neatly inside the open top felt corners (never obscuring Row 2 opponents).
                const attachInlineOnSeat = !mobileLayout.isExpandedTable || !isExpandedTopRow;
                const seatAlign = getOpponentBadgeAlignment(oppIdx, opponents.length, badgeGridCols);

                return (
                  <div
                    key={opp.id}
                    data-player-seat-id={opp.id}
                    data-active-seat={isTurn ? 'true' : 'false'}
                    data-trick-role={oppTrickRole ?? 'none'}
                    data-seat-layout={useTwoRowCompactSeat ? 'two-row-full-name' : 'standard'}
                    className={`relative ${
                      oppEmojiReaction ||
                      oppChatBubble ||
                      isCutterHighlight ||
                      isCollectorHighlight ||
                      (penaltyDelta !== null && penaltyDelta > 0)
                        ? 'z-30'
                        : ''
                    } ${
                      mobileLayout.isCompactLandscape ? 'rounded-xl' : 'rounded-xl sm:rounded-2xl'
                    } ${seatDirectionClass} flex transition-all border ${
                      extraWidthClass || mobileLayout.opponentCardClass
                    } ${
                      isCutterHighlight
                        ? 'cutter-tile-glow'
                        : isCollectorHighlight
                          ? 'collector-tile-glow'
                          : isTurn
                            ? 'active-turn-seat'
                            : opp.finished
                              ? 'bg-[#EDF8F1] border-[#96CCA9] dark:bg-[#132C21] dark:border-[#2C885B] opacity-90'
                              : opp.removed
                                ? 'bg-[#F3ECE4] border-[#D5C9BA] dark:bg-[#1B202C] dark:border-[#323C4F] opacity-65'
                                : 'skeuo-panel'
                    }`}
                  >
                    <ActivePlayerCountdownBorder
                      active={isTurn}
                      totalSeconds={configuredTurnTimerSeconds}
                      deadlineAt={opp.type === 'human' ? activeTurnDeadlineAt : null}
                      paused={isCountdownPaused || isCutterHighlight || isCollectorHighlight}
                      borderRadius={mobileLayout.isCompactLandscape ? 12 : 16}
                      strokeWidth={3.5}
                      testId={`opponent-countdown-border-${opp.id}`}
                    />
                    {attachInlineOnSeat && (
                      <>
                        <AnimatePresence>
                          {oppEmojiReaction && (
                            <EmojiReactionBubble
                              key={oppEmojiReaction.id}
                              reaction={oppEmojiReaction}
                              placement="bottom"
                              align={seatAlign}
                              compact={mobileLayout.isCompactLandscape || mobileLayout.isExpandedTable}
                              animated={animationsActive}
                            />
                          )}
                        </AnimatePresence>
                        <AnimatePresence>
                          {oppChatBubble && (
                            <ChatSpeechBubble
                              key={oppChatBubble.id}
                              bubble={oppChatBubble}
                              align={seatAlign}
                              sideOfSeat={opponents.length === 1}
                              compact={mobileLayout.isCompactLandscape || mobileLayout.isExpandedTable}
                              animated={animationsActive}
                            />
                          )}
                        </AnimatePresence>
                      </>
                    )}

                    {useTwoRowCompactSeat ? (
                      <>
                        <div
                          className={`flex items-center justify-between ${
                            mobileLayout.isExpandedTable ? 'gap-0.5' : 'gap-1'
                          } w-full min-w-0`}
                        >
                          {renderOppAvatar()}
                          <div className="min-w-0 flex-1 flex justify-end">
                            {renderOppStatusRow(false)}
                          </div>
                        </div>
                        <div
                          className={`table-seat-player-name w-full ${
                            mobileLayout.isExpandedTable
                              ? mobileLayout.isCompactLandscape
                                ? 'font-sans text-[9px] leading-[10.5px] tracking-[-0.02em] line-clamp-2 break-words pb-[1px]'
                                : 'font-sans text-[9.5px] sm:text-[11.5px] leading-[11.5px] sm:leading-[13px] tracking-[-0.015em] line-clamp-2 break-words min-h-[23px] sm:min-h-[26px] pb-[1px]'
                              : 'font-display text-[10px] leading-[12px] truncate'
                          } font-bold text-[#231D17] dark:text-[#F4F7FC]`}
                          title={opp.name}
                        >
                          {opp.name}
                        </div>
                      </>
                    ) : (
                      <>
                        {renderOppAvatar()}

                        <div className="min-w-0 flex-1 w-full">
                          <div
                            className={`table-seat-player-name ${
                              mobileLayout.isExpandedTable
                                ? mobileLayout.isCompactLandscape
                                  ? 'font-sans text-[9.5px] min-[740px]:text-[10.5px] leading-[10.5px] tracking-[-0.02em] line-clamp-2 break-words'
                                  : 'font-sans text-[11px] sm:text-[12px] tracking-[-0.015em] truncate'
                                : mobileLayout.isCompactLandscape
                                  ? 'font-display text-[10.5px] line-clamp-2 break-words leading-[11px]'
                                  : mobileLayout.isDenseMobileOpponents
                                    ? 'font-display text-[9.5px] sm:text-[13px] leading-[11px] sm:leading-tight line-clamp-2 break-words'
                                    : 'font-display text-[11px] sm:text-[13px] truncate'
                            } font-bold text-[#231D17] dark:text-[#F4F7FC] leading-tight`}
                            title={opp.name}
                          >
                            {opp.name}
                          </div>

                          {renderOppStatusRow(false)}
                        </div>
                      </>
                    )}

                    {/* Seat-bounded temporary CUT! / taunt / +N CARDS badges (never bleed into neighboring player boxes) */}
                    {(isCutterHighlight ||
                      (isCutterTaunt && activeRangVapasReaction?.caption) ||
                      (penaltyDelta !== null && penaltyDelta > 0)) && (
                      <div className="pointer-events-none absolute inset-x-0.5 -bottom-[9px] z-40 flex items-center justify-center overflow-visible">
                        {isCutterHighlight ? (
                          <span
                            role="status"
                            aria-live="polite"
                            data-testid="cutter-badge"
                            data-badge-align="center"
                            className={`[--badge-shift-x:0%] max-w-full whitespace-nowrap rounded-full bg-gradient-to-r from-[#DC2626] via-[#EA580C] to-[#DC2626] border border-[#FED7AA] text-white font-display font-black tracking-wider uppercase shadow-[0_3px_10px_rgba(220,38,38,0.55)] ${
                              mobileLayout.isExpandedTable
                                ? 'text-[7.5px] leading-[11px] px-1.5 py-0'
                                : 'text-[9px] leading-[13px] px-1.5 py-0'
                            } ${animationsActive ? 'trick-badge-pop' : ''}`}
                          >
                            CUT!
                          </span>
                        ) : isCutterTaunt && activeRangVapasReaction?.caption ? (
                          <span
                            role="status"
                            aria-live="polite"
                            data-testid="rang-vapas-taunt-badge"
                            data-badge-align="center"
                            className={`max-w-full truncate whitespace-nowrap rounded-full bg-[#7C2D12] border border-[#FDBA74] text-[#FFEDD5] font-display font-extrabold shadow-[0_3px_10px_rgba(0,0,0,0.45)] ${
                              mobileLayout.isExpandedTable
                                ? 'text-[7px] leading-[11px] px-1 py-0'
                                : 'text-[8.5px] leading-[12px] px-1.5 py-0'
                            }`}
                          >
                            {activeRangVapasReaction.caption}
                          </span>
                        ) : penaltyDelta !== null && penaltyDelta > 0 ? (
                          <span
                            role="status"
                            aria-live="polite"
                            data-testid="penalty-cards-delta"
                            data-collector-cards={penaltyDelta}
                            data-badge-align="center"
                            className={`[--badge-shift-x:0%] max-w-full whitespace-nowrap truncate rounded-full bg-gradient-to-r from-[#B45309] via-[#D97706] to-[#CA8A04] border border-[#FEF08A] text-white font-mono font-extrabold uppercase tracking-tight shadow-[0_3px_10px_rgba(217,119,6,0.55)] tabular-nums ${
                              mobileLayout.isExpandedTable
                                ? 'text-[7px] leading-[11px] px-1 py-0'
                                : 'text-[9px] leading-[13px] px-1.5 py-0'
                            } ${animationsActive ? 'trick-badge-pop' : ''}`}
                          >
                            +{penaltyDelta} {penaltyDelta === 1 ? 'CARD' : 'CARDS'}
                          </span>
                        ) : null}
                      </div>
                    )}
                  </div>
                );
              };

              if (!mobileLayout.isExpandedTable) {
                return (
                  <div className={mobileLayout.opponentContainerClass}>
                    {opponents.map((opp, oppIdx) =>
                      renderOpponentSeatCard(opp, oppIdx, false)
                    )}
                  </div>
                );
              }

              const cols = mobileLayout.opponentGridCols;
              const topRowOpps = opponents.slice(0, cols);
              const bottomRowOpps = opponents.slice(cols);
              const bottomMatchesTopCount = bottomRowOpps.length === cols;
              const centeredRow2SeatWidthClass = mobileLayout.isCompactLandscape
                ? cols === 4
                  ? 'w-[calc((100%-12px)/4)] shrink-0'
                  : cols === 5
                    ? 'w-[calc((100%-16px)/5)] shrink-0'
                    : 'w-[calc((100%-20px)/6)] shrink-0'
                : cols === 4
                  ? 'w-[calc((100%-12px)/4)] sm:w-[calc((100%-24px)/4)] shrink-0'
                  : cols === 5
                    ? 'w-[calc((100%-16px)/5)] sm:w-[calc((100%-32px)/5)] shrink-0'
                    : 'w-[calc((100%-20px)/6)] sm:w-[calc((100%-40px)/6)] shrink-0';

              return (
                <div
                  data-testid="expanded-opponents-grid"
                  data-row1-count={topRowOpps.length}
                  data-row2-count={bottomRowOpps.length}
                  className={mobileLayout.isCompactLandscape ? 'space-y-[2px]' : 'space-y-1'}
                >
                  <div data-testid="opponents-row-1" className={mobileLayout.opponentContainerClass}>
                    {topRowOpps.map((opp, idx) => renderOpponentSeatCard(opp, idx, true))}
                  </div>
                  {bottomRowOpps.length > 0 && (
                    <div
                      data-testid="opponents-row-2"
                      className={
                        bottomMatchesTopCount
                          ? mobileLayout.opponentContainerClass
                          : `flex items-stretch justify-center ${
                              mobileLayout.isCompactLandscape ? 'gap-1' : 'gap-1 sm:gap-2'
                            }${cols === 3 ? ' max-w-[540px] mx-auto' : ''}`
                      }
                    >
                      {bottomRowOpps.map((opp, idx) =>
                        renderOpponentSeatCard(
                          opp,
                          cols + idx,
                          false,
                          bottomMatchesTopCount ? '' : centeredRow2SeatWidthClass
                        )
                      )}
                    </div>
                  )}
                </div>
              );
            })()}
          </section>

          {/* CENTRAL FRAMED EMERALD PLAYING SURFACE — Spacious 3-Zone Parlor Layout */}
          <section
            ref={centerFeltRef}
            aria-label="Current trick"
            data-testid="original-center-felt"
            className={`${
              mobileLayout.isCompactLandscape
                ? isExpandedTable
                  ? 'flex-1 min-h-0 max-h-[205px] overflow-hidden rounded-[16px] gap-0.5 px-2 py-0.5'
                  : 'flex-1 min-h-0 max-h-[214px] overflow-x-clip rounded-[16px] gap-1 px-2 py-1'
                : mobileLayout.isTightExpandedPortrait
                  ? 'flex-1 min-h-[120px] max-h-[380px] overflow-hidden rounded-[18px] gap-1 px-2 py-1.5'
                  : mobileLayout.isCompactPortrait || effectiveChatTyping || viewport.keyboardOpen
                    ? `${
                        effectiveChatTyping || viewport.keyboardOpen
                          ? 'flex-1 min-h-fit overflow-x-clip'
                          : 'flex-1 min-h-[140px] max-h-[460px] overflow-hidden'
                      } rounded-[20px] gap-1.5 px-2.5 py-2`
                    : mobileLayout.isExpandedTable
                      ? 'flex-1 min-h-fit max-h-[460px] overflow-hidden rounded-[22px] sm:rounded-[24px] gap-1.5 px-2.5 sm:px-5 py-2 sm:py-2.5'
                      : 'flex-1 min-h-[176px] max-h-[480px] sm:min-h-[220px] sm:max-h-[480px] overflow-hidden rounded-[22px] sm:rounded-[28px] gap-1.5 sm:gap-2.5 px-2.5 sm:px-6 py-2 sm:py-3'
            } w-full max-w-5xl mx-auto skeuo-table-well flex flex-col items-center justify-between relative z-10`}
          >
            {/* Clipped decorative border/filigree wrapper so center felt never slices Zone 3 banners or CUT badges */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 rounded-[inherit] overflow-hidden"
            >
              {/* Subtle inlaid champagne/gold parlor court hairline for realistic table depth */}
              <div className="absolute inset-2 sm:inset-3 rounded-[14px] sm:rounded-[22px] border border-[#F3E2B4]/14 dark:border-[#C9A858]/24" />
              {/* Midnight-only muted-gold corner suit filigree */}
              <span className="hidden dark:block select-none absolute top-3.5 left-4 sm:top-4 sm:left-5 text-base sm:text-xl text-[#C9A858]/32 leading-none">
                ♠
              </span>
              <span className="hidden dark:block select-none absolute top-3.5 right-4 sm:top-4 sm:right-5 text-base sm:text-xl text-[#C9A858]/32 leading-none">
                ♣
              </span>
            </div>

            {/* Zone 1 (Top): Led Suit Plaque + Non-Obscuring Row 1 Detached Speech/Emoji Callouts in 7–12P */}
            {(() => {
              const suitPillNode = ledSuit ? (
                <div
                  className={`inline-flex items-center gap-1 rounded-full skeuo-emblem-plaque dark:bg-none dark:bg-[#17202C]/90 dark:border dark:border-[#394860] dark:shadow-[0_4px_14px_rgba(0,0,0,0.45)] text-[#231D17] dark:text-[#EBF2FC] shrink-0 ${
                    mobileLayout.isCompactLandscape
                      ? 'px-2.5 py-0 text-[10px] leading-[16px]'
                      : mobileLayout.isTightExpandedPortrait
                        ? 'px-2.5 py-0 text-[11px]'
                        : 'px-3 sm:px-4 py-0.5 sm:py-1 text-xs sm:text-sm'
                  } font-bold`}
                >
                  <span className="text-[#645748] dark:text-[#A4B3C8] font-semibold">Suit:</span>
                  <span
                    className={`${
                      mobileLayout.isCompactLandscape ? 'text-xs' : 'text-sm sm:text-base'
                    } leading-none ${
                      isRedSuit(ledSuit)
                        ? 'text-[#C62828] dark:text-[#F87171]'
                        : 'text-[#1A1A1A] dark:text-[#F4F7FC]'
                    }`}
                  >
                    {SUIT_SYMBOLS[ledSuit]}
                  </span>
                  <span
                    className={`${
                      mobileLayout.isCompactLandscape ? 'text-[10px]' : 'text-xs'
                    } font-bold text-[#231D17] dark:text-[#5EEAD4]`}
                  >
                    {SUIT_NAMES[ledSuit]}
                  </span>
                </div>
              ) : (
                <div
                  className={`inline-flex items-center gap-1.5 rounded-full bg-[#0F3522]/75 dark:bg-[#15212A]/88 border border-white/15 dark:border-[#394860] shrink-0 ${
                    mobileLayout.isCompactLandscape
                      ? 'px-2.5 py-0 text-[10px] leading-[16px]'
                      : mobileLayout.isTightExpandedPortrait
                        ? 'px-2.5 py-0 text-[11px]'
                        : 'px-3 sm:px-3.5 py-0.5 sm:py-1 text-[11px] sm:text-xs'
                  } font-semibold text-[#EAF6EE] tabular-nums shadow-xs`}
                >
                  <Sparkles className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-[#ECCB72] shrink-0" aria-hidden="true" />
                  <span>
                    {gameState.isFirstTurnOfGame
                      ? 'Trick 1 · Play A♠ to lead'
                      : `Trick ${gameState.currentTrick.trickNumber} · ${
                          activeTurnPlayer ? `${activeTurnPlayer.name} leads` : 'Open lead'
                        }`}
                  </span>
                </div>
              );

              if (!mobileLayout.isExpandedTable) {
                return (
                  <div className="relative z-20 w-full flex items-center justify-center gap-2 shrink-0">
                    {suitPillNode}
                  </div>
                );
              }

              const topRowOpps = opponents.slice(0, mobileLayout.opponentGridCols);
              const leftFlankItems: React.ReactNode[] = [];
              const rightFlankItems: React.ReactNode[] = [];
              topRowOpps.forEach((opp, colIdx) => {
                const isLeft = colIdx < mobileLayout.opponentGridCols / 2;
                const targetBucket = isLeft ? leftFlankItems : rightFlankItems;
                const emoji = activeEmojiBySeatId.get(opp.id);
                const bubble = roomChat?.incomingBubblesByPlayerId?.[opp.id];
                if (emoji) {
                  targetBucket.push(
                    <EmojiReactionBubble
                      key={`row1-emoji-${emoji.id}`}
                      reaction={emoji}
                      detachedInFelt
                      compact
                      animated={animationsActive}
                    />
                  );
                }
                if (bubble) {
                  targetBucket.push(
                    <ChatSpeechBubble
                      key={`row1-bubble-${bubble.id}`}
                      bubble={bubble}
                      detachedInFelt
                      compact
                      animated={animationsActive}
                    />
                  );
                }
              });

              return (
                <div className="relative z-20 w-full flex flex-wrap items-center justify-center gap-x-2 gap-y-1 shrink-0">
                  {leftFlankItems.length > 0 && (
                    <div
                      data-testid="row1-felt-callout-left"
                      className="pointer-events-none flex flex-wrap items-center justify-start gap-1 max-w-full"
                    >
                      {leftFlankItems}
                    </div>
                  )}
                  {suitPillNode}
                  {rightFlankItems.length > 0 && (
                    <div
                      data-testid="row1-felt-callout-right"
                      className="pointer-events-none flex flex-wrap items-center justify-end gap-1 max-w-full"
                    >
                      {rightFlankItems}
                    </div>
                  )}
                </div>
              );
            })()}

            {/* Zone 2 (Center): Open Emerald Arena for Played Trick Cards (Single row in wide landscape; 2 balanced rows <= 6 when narrow/portrait) */}
            {(() => {
              const plays = gameState.currentTrick.plays;
              const authoritativeCuttingCardId =
                gameState.phase === 'trick_result' && gameState.lastOutcome?.type === 'failed'
                  ? gameState.lastOutcome.offSuitPlay.card.id
                  : activeFailedSnapshot?.cuttingCard.id ?? null;
              const isFailedCard =
                (gameState.phase === 'trick_result' && gameState.lastOutcome?.type === 'failed') ||
                activeFailedSnapshot !== null;
              const useSingleRowLandscapePlays =
                mobileLayout.isCompactLandscape &&
                plays.length > 0 &&
                shouldUseSingleRowLandscapePlayedCards(measuredMainWidth, plays.length);
              const singleRowCardDims =
                useSingleRowLandscapePlays && mobileLayout.isExpandedTable
                  ? computeCompactLandscapeSingleRowCardSize(
                      measuredMainWidth,
                      plays.length,
                      measuredViewportHeight
                    )
                  : null;
              const singleRowArenaStyle = singleRowCardDims
                ? ({
                    '--landscape-card-w': `${singleRowCardDims.widthPx}px`,
                    '--landscape-card-h': `${singleRowCardDims.heightPx}px`,
                    gap: `${singleRowCardDims.gapPx}px`,
                  } as React.CSSProperties)
                : undefined;

              const renderPlayedCardItem = (play: (typeof plays)[number]) => {
                const owner = players.find((p) => p.id === play.playerId);
                const isHighest = highestLedPlay?.card.id === play.card.id;
                const isOffSuitCut =
                  authoritativeCuttingCardId !== null && authoritativeCuttingCardId === play.card.id;

                const playedCardClassName = mobileLayout.isCompactLandscape
                  ? mobileLayout.isMicroPlayedCards
                    ? useSingleRowLandscapePlays
                      ? 'table-played-card-expanded-landscape table-played-card-expanded-landscape-single'
                      : 'table-played-card-expanded-landscape'
                    : 'table-played-card-compact-landscape'
                  : mobileLayout.isMicroPlayedCards
                    ? 'table-played-card-expanded-portrait'
                    : mobileLayout.isExpandedTable
                      ? 'table-played-card-expanded-desktop'
                      : '';

                return (
                  <motion.div
                    key={`${effectiveGameId}-${gameState.currentTrick.trickNumber}-${play.card.id}`}
                    data-trick-card-id={play.card.id}
                    data-cutting-card={isOffSuitCut ? 'true' : 'false'}
                    initial={animationsActive ? { opacity: 0, y: 12, scale: 0.92 } : false}
                    animate={{
                      opacity: isFailedCardsHiddenInFlight ? 0 : 1,
                      y: 0,
                      scale: isFailedCardsHiddenInFlight ? 0.85 : 1,
                    }}
                    transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                    className={`flex flex-col items-center ${
                      mobileLayout.isCompactLandscape
                        ? 'gap-[1px]'
                        : mobileLayout.isExpandedTable
                          ? 'gap-0.5'
                          : 'gap-1'
                    } min-w-0 shrink-0 ${
                      isFailedShakeActive
                        ? 'failed-trick-card-shake'
                        : isSuccessSweepActive
                          ? 'trick-sweep-success'
                          : ''
                    }`}
                  >
                    <div
                      className={`relative rounded-xl transition-shadow ${
                        isOffSuitCut
                          ? 'border-[3px] border-[#DC2626] dark:border-[#EF4444] cutting-card-glow'
                          : isFailedCard
                            ? 'ring-2 ring-[#F5B731]/90 shadow-[0_0_14px_rgba(245,183,49,0.5)]'
                            : 'midnight-table-card-glow'
                      }`}
                    >
                      {isOffSuitCut && (
                        <span
                          data-testid="cutting-card-badge"
                          className="pointer-events-none absolute -top-2.5 left-1/2 -translate-x-1/2 z-20 px-1.5 py-[1px] rounded-full bg-[#DC2626] text-white text-[9px] sm:text-[10px] font-extrabold uppercase tracking-wider leading-tight shadow-sm whitespace-nowrap"
                        >
                          CUT
                        </span>
                      )}
                      <PlayingCard
                        card={play.card}
                        size={mobileLayout.playedCardSize}
                        highlighted={!isFailedCard && isHighest}
                        className={playedCardClassName}
                      />
                    </div>
                    <span
                      data-testid={`played-card-owner-${play.card.id}`}
                      style={
                        singleRowCardDims
                          ? { maxWidth: `${Math.max(40, singleRowCardDims.widthPx + 4)}px` }
                          : undefined
                      }
                      className={`${
                        mobileLayout.isExpandedTable
                          ? mobileLayout.isCompactLandscape
                            ? 'max-w-[52px] px-0.5 py-[0.5px] text-[7.5px] leading-[9px]'
                            : mobileLayout.isMobile
                              ? 'max-w-[60px] px-1 py-[1px] text-[8.5px] leading-[10px]'
                              : mobileLayout.isCompactDesktop
                                ? 'max-w-[68px] px-1 py-[1px] text-[9.5px] leading-[11px]'
                                : 'max-w-[84px] px-1.5 py-[1.5px] text-[10.5px] leading-[12px]'
                          : `${
                              mobileLayout.playedCardSize === 'xs'
                                ? 'text-[9.5px] sm:text-[11.5px] max-w-[68px] sm:max-w-[104px]'
                                : 'text-[10.5px] sm:text-[11.5px] max-w-[84px] sm:max-w-[108px]'
                            } ${
                              mobileLayout.isCompactLandscape
                                ? 'px-1 py-[1px] text-[9px] leading-[10.5px]'
                                : useCompactSize
                                  ? 'px-1 py-[1px] text-[9.5px] sm:text-[10.5px] leading-[11px]'
                                  : 'px-1.5 py-[2px] leading-[12px]'
                            }`
                      } rounded-md ${
                        isOffSuitCut
                          ? 'bg-[#991B1B]/90 border border-[#FCA5A5]/65 text-white'
                          : 'bg-[#0B2A1A]/85 dark:bg-[#0F1722]/90 border border-white/18 dark:border-[#475569]/65 text-[#F6FCF8]'
                      } font-semibold line-clamp-2 break-words text-center`}
                      title={owner?.name ?? 'Player'}
                    >
                      {owner?.name ?? 'Player'}
                    </span>
                  </motion.div>
                );
              };

              if (mobileLayout.playedCardsWrap && plays.length > 6 && !useSingleRowLandscapePlays) {
                const splitIdx = Math.ceil(plays.length / 2);
                const row1 = plays.slice(0, splitIdx);
                const row2 = plays.slice(splitIdx);

                return (
                  <div
                    data-testid="played-cards-arena"
                    data-played-layout="two-row"
                    data-played-row1={row1.length}
                    data-played-row2={row2.length}
                    className={`relative z-10 flex-1 min-h-0 w-full flex flex-col items-center justify-center px-0.5 ${
                      mobileLayout.isCompactLandscape
                        ? 'gap-0.5 pt-1 pb-0'
                        : mobileLayout.isTightExpandedPortrait
                          ? 'gap-1 pt-2 pb-0'
                          : mobileLayout.isMobile
                            ? 'gap-1.5 pt-2.5 pb-0.5'
                            : 'gap-2 sm:gap-2.5 pt-2.5 pb-0.5'
                    }`}
                  >
                    <div
                      data-testid="played-cards-row-1"
                      className={`flex items-start justify-center flex-nowrap ${
                        mobileLayout.isCompactLandscape ||
                        mobileLayout.isMobile ||
                        mobileLayout.isCompactDesktop
                          ? 'gap-1'
                          : 'gap-1.5 sm:gap-2'
                      }`}
                    >
                      {row1.map(renderPlayedCardItem)}
                    </div>
                    <div
                      data-testid="played-cards-row-2"
                      className={`flex items-start justify-center flex-nowrap ${
                        mobileLayout.isCompactLandscape ||
                        mobileLayout.isMobile ||
                        mobileLayout.isCompactDesktop
                          ? 'gap-1'
                          : 'gap-1.5 sm:gap-2'
                      }`}
                    >
                      {row2.map(renderPlayedCardItem)}
                    </div>
                  </div>
                );
              }

              return (
                <div
                  data-testid="played-cards-arena"
                  data-played-layout={plays.length > 0 ? 'single-row' : 'empty'}
                  style={singleRowArenaStyle}
                  className={
                    mobileLayout.playedCardsWrap
                      ? `relative z-10 flex-1 min-h-0 w-full flex ${
                          mobileLayout.isCompactLandscape
                            ? `${singleRowCardDims ? '' : 'gap-1 '}items-start justify-center pt-0.5 pb-0`
                            : mobileLayout.isMobile
                              ? 'items-center justify-center gap-1 pt-2.5 pb-0.5'
                              : 'items-center justify-center gap-1.5 sm:gap-2 pt-2.5 pb-0.5'
                        } flex-nowrap px-0.5`
                      : `relative z-10 flex-1 min-h-0 w-full max-w-4xl flex items-center justify-center ${
                          mobileLayout.playedCardSize === 'xs'
                            ? 'gap-1.5 sm:gap-3'
                            : 'gap-2 sm:gap-4'
                        } flex-nowrap sm:flex-wrap px-1 ${
                          mobileLayout.isCompactLandscape
                            ? plays.length > 0
                              ? 'pt-2 pb-0'
                              : 'py-0.5'
                            : useCompactSize
                              ? 'py-0.5'
                              : 'py-1'
                        }`
                  }
                >
                  {plays.length === 0 ? (
                    <div
                      className={`rounded-2xl border border-dashed border-[#F3E2B4]/22 bg-[#0E331F]/34 ${
                        mobileLayout.isCompactLandscape
                          ? 'px-3.5 py-1.5 text-[11px]'
                          : 'px-4 sm:px-6 py-2.5 sm:py-3.5 text-xs sm:text-sm'
                      } text-[#DCF0E3] text-center`}
                    >
                      {gameState.isFirstTurnOfGame
                        ? 'Waiting for the Ace of Spades (A♠) to start the match'
                        : 'Waiting for the first card of this trick'}
                    </div>
                  ) : (
                    plays.map(renderPlayedCardItem)
                  )}
                </div>
              );
            })()}

            {/* Zone 3 (Bottom): Dedicated Turn / Trick Outcome Bar (No AnimatePresence exit locks) */}
            <div className="relative z-10 w-full flex justify-center px-0.5 shrink-0">
              {activeTrickNotification ? (
                <TrickOutcomeNotification
                  key={activeTrickNotification.trickId}
                  trickId={activeTrickNotification.trickId}
                  outcome={activeTrickNotification.outcome}
                  players={players}
                  autoAdvance={isOnline ? true : settings.autoAdvanceTricks}
                  durationMs={activeTrickNotification.durationMs}
                  resolutionEndsAt={trickResolutionEndsAt}
                  isServerControlled={isOnline}
                  animated={animationsActive}
                  compact={useCompactSize || mobileLayout.isCompactLandscape}
                  onContinue={isOnline ? undefined : handleContinueTrick}
                />
              ) : !isOnline && !settings.autoAdvanceTricks && gameState.phase === 'trick_result' ? (
                <button
                  type="button"
                  data-testid="manual-next-trick-button"
                  onClick={handleContinueTrick}
                  className={`${
                    useCompactSize ? 'min-h-[32px] px-4 py-1 text-xs' : 'min-h-[38px] px-5 py-1.5 text-xs sm:text-sm'
                  } rounded-full skeuo-btn-emerald font-display font-bold cursor-pointer shadow-md`}
                >
                  Next Trick
                </button>
              ) : turnState.turnBanner.showYourTurnHighlight ? (
                <div
                  key="your-turn-banner"
                  role="status"
                  aria-live="polite"
                  data-testid="your-turn-banner"
                  className={`w-full max-w-lg ${
                    mobileLayout.isCompactLandscape
                      ? 'rounded-xl px-2.5 py-[2px] min-h-[28px]'
                      : useCompactSize
                        ? 'rounded-xl px-2.5 py-0.5'
                        : 'rounded-2xl px-3 sm:px-4 py-1.5'
                  } skeuo-panel border-[#248F54] dark:bg-none dark:bg-[#141F24]/88 dark:border-[#34D399]/65 text-[#231D17] dark:text-[#F4F7FC] shrink-0 shadow-[0_4px_14px_rgba(24,126,71,0.18)] dark:shadow-[0_8px_22px_rgba(0,0,0,0.48)]`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
                        <span
                          aria-hidden="true"
                          className="turn-dot-pulse w-2 h-2 sm:w-2.5 sm:h-2.5 rounded-full bg-[#1F9B58] dark:bg-[#34D399] ring-2 ring-[#9FE0B9] dark:ring-[#34D399]/35 shrink-0"
                        />
                        <span
                          className={`font-display font-extrabold ${
                            mobileLayout.isCompactLandscape ? 'text-[11px]' : 'text-xs sm:text-sm'
                          } tracking-wide uppercase text-[#145B35] dark:text-[#4ADE80] shrink-0`}
                        >
                          {turnState.turnBanner.headline}
                        </span>
                        <span
                          className={`hidden sm:inline ${
                            mobileLayout.isCompactLandscape ? 'text-[10.5px]' : 'text-[10.5px] sm:text-xs'
                          } font-semibold text-[#5A4D3F] dark:text-[#A4B2C7] leading-snug`}
                        >
                          · {turnState.turnBanner.subtext}
                        </span>
                      </div>
                      {!mobileLayout.isCompactLandscape ? (
                        <p className="sm:hidden text-[10.5px] font-semibold mt-0.5 leading-tight text-[#5A4D3F] dark:text-[#A4B2C7] break-words">
                          {turnState.turnBanner.subtext}
                        </p>
                      ) : (
                        <span className="sm:hidden block text-[10px] font-semibold leading-tight text-[#5A4D3F] dark:text-[#A4B2C7] break-words">
                          {turnState.turnBanner.subtext}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {perspectivePlayer.consecutiveMissedTurns > 0 && (
                        <span className="text-[10px] font-bold bg-[#FFF0EC] dark:bg-[#2F181A] border border-[#DC8F80] dark:border-[#9B342E] text-[#8E2014] dark:text-[#FCA5A5] px-1.5 py-0.5 rounded-md whitespace-nowrap">
                          Missed {perspectivePlayer.consecutiveMissedTurns}/3
                        </span>
                      )}
                      {activeTimerDeadlineForDisplay !== null && (
                        <LiveAnalogCountdownTimer
                          deadlineAt={activeTimerDeadlineForDisplay}
                          totalSeconds={effectiveTurnTotalSeconds}
                          size={
                            mobileLayout.isCompactLandscape
                              ? '2xs'
                              : useCompactSize
                                ? 'xs'
                                : 'sm'
                          }
                        />
                      )}
                    </div>
                  </div>
                </div>
              ) : turnState.turnBanner.mode === 'reconnecting_your_turn' ? (
                <div
                  key="reconnecting-banner"
                  role="status"
                  aria-live="polite"
                  className={`w-full max-w-md ${
                    useCompactSize ? 'px-3 py-1 rounded-xl' : 'px-4 py-1.5 rounded-2xl'
                  } skeuo-panel border-[#D8B256] dark:bg-none dark:bg-[#282013]/90 dark:border-[#D97706]/65 text-[#3A280A] dark:text-[#FDE68A] text-center shrink-0`}
                >
                  <div className="text-xs sm:text-sm font-bold">{turnState.turnBanner.headline}</div>
                  {!mobileLayout.isCompactLandscape && (
                    <p className="text-[11px] text-[#6B4A10] dark:text-[#FCD34D]">{turnState.turnBanner.subtext}</p>
                  )}
                </div>
              ) : turnState.turnBanner.mode === 'other_turn' ? (
                <div
                  key="other-turn-banner"
                  role="status"
                  aria-live="polite"
                  data-testid="other-turn-banner"
                  className={`w-full max-w-md ${
                    mobileLayout.isCompactLandscape
                      ? 'px-2.5 py-[2px] min-h-[28px] rounded-xl'
                      : useCompactSize
                        ? 'px-2.5 py-0.5 rounded-xl'
                        : 'px-3.5 py-1.5 rounded-2xl'
                  } bg-[#FAF6ED]/96 dark:bg-[#141E25]/84 border border-[#D4C7B2] dark:border-[#344858] text-[#231D17] dark:text-[#F4F7FC] shadow-md dark:shadow-[0_8px_20px_rgba(0,0,0,0.45)] shrink-0`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
                        <span
                          aria-hidden="true"
                          className="turn-dot-pulse w-2 h-2 rounded-full bg-[#1F9B58] dark:bg-[#34D399] shrink-0"
                        />
                        <span
                          className={`font-display font-bold ${
                            mobileLayout.isCompactLandscape ? 'text-[11px]' : 'text-xs sm:text-sm'
                          } text-[#1B4930] dark:text-[#4ADE80] truncate`}
                        >
                          {turnState.turnBanner.headline}
                        </span>
                        <span
                          className={`hidden sm:inline ${
                            mobileLayout.isCompactLandscape ? 'text-[10.5px]' : 'text-[10.5px] sm:text-xs'
                          } text-[#645748] dark:text-[#A0AEBF] leading-snug`}
                        >
                          · {turnState.turnBanner.subtext}
                        </span>
                      </div>
                      {!mobileLayout.isCompactLandscape ? (
                        <p className="sm:hidden text-[10.5px] text-[#645748] dark:text-[#A0AEBF] mt-0.5 leading-tight break-words">
                          {turnState.turnBanner.subtext}
                        </p>
                      ) : (
                        <span className="sm:hidden block text-[10px] text-[#645748] dark:text-[#A0AEBF] leading-tight break-words">
                          {turnState.turnBanner.subtext}
                        </span>
                      )}
                    </div>
                    {activeTimerDeadlineForDisplay !== null && activeTurnPlayer?.type === 'human' && (
                      <LiveAnalogCountdownTimer
                        deadlineAt={activeTimerDeadlineForDisplay}
                        totalSeconds={effectiveTurnTotalSeconds}
                        size={
                          mobileLayout.isCompactLandscape
                            ? '2xs'
                            : useCompactSize
                              ? 'xs'
                              : 'sm'
                        }
                      />
                    )}
                  </div>
                </div>
              ) : (
                <div
                  key="fallback-status"
                  role="status"
                  aria-live="polite"
                  className={`${
                    useCompactSize ? 'px-3 py-1 text-xs' : 'px-4 py-1.5 text-xs sm:text-sm'
                  } rounded-xl bg-[#FAF6ED]/94 dark:bg-[#141E25]/86 border border-[#D4C7B2] dark:border-[#344858] font-semibold text-[#231D17] dark:text-[#F4F7FC] text-center max-w-md shrink-0 shadow-xs`}
                >
                  {turnState.turnBanner.headline}
                </div>
              )}
            </div>
          </section>

          {/* LOCAL PLAYER ZONE — Compact Warm Ivory Beveled Hand Tray + Raised Emerald Play Button */}
          <section
            aria-label="Your hand"
            data-player-seat-id={perspectivePlayer.id}
            className="relative z-20 shrink-0 w-full max-w-5xl mx-auto"
          >
            {perspectivePlayer.removed ? (
              <div className="rounded-2xl bg-[#FFF0EC] dark:bg-[#2C1719] border border-[#DC8F80] dark:border-[#9B342E] p-3.5 text-center text-sm font-medium text-[#8E2014] dark:text-[#FCA5A5] shadow-xs flex flex-col sm:flex-row items-center justify-between gap-2.5">
                <span>
                  You were removed from this ongoing game after 3 consecutive missed turns. You can
                  join the next game once this round finishes.
                </span>
                {(onSendEmoji || (isChatRightDocked && onlineRoom && roomChat)) && (
                  <div data-testid="bottom-comm-controls" className="flex items-center gap-1.5 shrink-0">
                    {onSendEmoji && (
                      <TableEmojiPickerButton
                        targets={emojiTargetOptions}
                        onSendEmoji={onSendEmoji}
                        cooldownUntilMs={emojiCooldownUntilMs}
                        disabled={isOnline && connectionInfo.status !== 'connected'}
                        placement="up"
                        compact={mobileLayout.isCompactLandscape}
                        tightPortrait={mobileLayout.isTightExpandedPortrait}
                      />
                    )}
                    {isChatRightDocked && onlineRoom && roomChat && (
                      <RoomChatToggleButton
                        unreadCount={roomChat.unreadCount}
                        isOpen={roomChat.isOpen}
                        onToggle={roomChat.onToggleOpen}
                        compact={!mobileLayout.isCompactLandscape}
                        ultraCompact={mobileLayout.isCompactLandscape}
                      />
                    )}
                  </div>
                )}
              </div>
            ) : perspectivePlayer.finished ? (
              <div className="rounded-2xl skeuo-panel border-[#8EC8A3] dark:border-[#2C885B] p-3.5 text-center text-sm text-[#231D17] dark:text-[#E6EEF9] flex flex-col sm:flex-row items-center justify-between gap-3">
                <div className="text-center sm:text-left">
                  You finished safe in{' '}
                  <strong className="text-[#1B5B39] dark:text-[#4ADE80]">#{perspectivePlayer.finishOrder}</strong>{' '}
                  place!{' '}
                  {canFinishGameNow
                    ? otherActiveHumansCount === 0
                      ? 'Click Finish Game to resolve the bots now, or keep watching.'
                      : 'Your rank is locked — click Finish Game to view results while others finish.'
                    : 'Watching the remaining players finish.'}
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {(onSendEmoji || (isChatRightDocked && onlineRoom && roomChat)) && (
                    <div data-testid="bottom-comm-controls" className="flex items-center gap-1.5 shrink-0">
                      {onSendEmoji && (
                        <TableEmojiPickerButton
                          targets={emojiTargetOptions}
                          onSendEmoji={onSendEmoji}
                          cooldownUntilMs={emojiCooldownUntilMs}
                          disabled={isOnline && connectionInfo.status !== 'connected'}
                          placement="up"
                          compact={mobileLayout.isCompactLandscape}
                          tightPortrait={mobileLayout.isTightExpandedPortrait}
                        />
                      )}
                      {isChatRightDocked && onlineRoom && roomChat && (
                        <RoomChatToggleButton
                          unreadCount={roomChat.unreadCount}
                          isOpen={roomChat.isOpen}
                          onToggle={roomChat.onToggleOpen}
                          compact={!mobileLayout.isCompactLandscape}
                          ultraCompact={mobileLayout.isCompactLandscape}
                        />
                      )}
                    </div>
                  )}
                  {canFinishGameNow && (
                    <button
                      type="button"
                      data-testid="finish-game-button"
                      onClick={() => setConfirmFinishPractice(true)}
                      className="shrink-0 min-h-[44px] px-5 py-2 rounded-full skeuo-btn-emerald font-display font-bold text-sm inline-flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <Flag className="w-4 h-4" />
                      Finish Game
                    </button>
                  )}
                </div>
              </div>
            ) : hidePassAndPlayHand ? (
              <div className="rounded-2xl skeuo-panel p-3.5 text-center text-sm font-medium text-[#5A4D3F] dark:text-[#A4B2C7] flex flex-col sm:flex-row items-center justify-between gap-2.5">
                <span className="flex-1">
                  {gameState.phase === 'trick_result'
                    ? 'Trick resolved — cards stay hidden until the next player takes the device.'
                    : activeTurnPlayer?.type === 'bot'
                      ? `Cards hidden while ${activeTurnPlayer.name} plays.`
                      : 'Pass the device to the next player to view their hand.'}
                </span>
                {onSendEmoji && (
                  <div data-testid="bottom-comm-controls" className="flex items-center gap-1.5 shrink-0">
                    <TableEmojiPickerButton
                      targets={emojiTargetOptions}
                      onSendEmoji={onSendEmoji}
                      cooldownUntilMs={emojiCooldownUntilMs}
                      disabled={isOnline && connectionInfo.status !== 'connected'}
                      placement="up"
                      compact={mobileLayout.isCompactLandscape}
                      tightPortrait={mobileLayout.isTightExpandedPortrait}
                    />
                  </div>
                )}
              </div>
            ) : (
              (() => {
                const isLocalCutterHighlight = isCutterHighlightFor(perspectivePlayer.id);
                const isLocalCollectorHighlight = isCollectorHighlightFor(perspectivePlayer.id);
                const localTrickRole: 'cutter' | 'collector' | null = isLocalCutterHighlight
                  ? 'cutter'
                  : isLocalCollectorHighlight
                    ? 'collector'
                    : null;
                return (
                  <div
                    data-active-turn={turnState.canActNow ? 'true' : 'false'}
                    data-trick-role={localTrickRole ?? 'none'}
                    className={`relative border transition-all ${
                      mobileLayout.isCompactLandscape
                        ? 'rounded-[14px] px-1.5 pt-0.5 pb-0.5'
                        : mobileLayout.isCompactPortrait
                          ? 'rounded-[18px] px-2 pt-0.5 pb-1'
                          : 'rounded-[20px] sm:rounded-[24px] px-2 sm:px-3 pt-1 pb-1.5 sm:pt-1.5 sm:pb-2'
                    } ${
                      isLocalCutterHighlight
                        ? 'cutter-tile-glow'
                        : isLocalCollectorHighlight
                          ? 'collector-tile-glow'
                          : turnState.canActNow
                            ? 'turn-area-active'
                            : 'skeuo-panel'
                    }`}
                  >
                    <ActivePlayerCountdownBorder
                      active={
                        gameState.phase === 'playing' &&
                        gameState.currentTurnPlayerId === perspectivePlayer.id
                      }
                      totalSeconds={configuredTurnTimerSeconds}
                      deadlineAt={activeTurnDeadlineAt}
                      paused={
                        isCountdownPaused ||
                        isLocalCutterHighlight ||
                        isLocalCollectorHighlight
                      }
                      borderRadius={mobileLayout.isCompactLandscape ? 14 : 22}
                      strokeWidth={3.5}
                      testId="local-player-countdown-border"
                    />
                    {ruleNotice && (
                      <p
                        role="alert"
                        className="text-center text-xs font-bold text-[#B4281B] dark:text-[#FCA5A5] mb-0.5"
                      >
                        {ruleNotice}
                      </p>
                    )}

                    {/* Progressive Large-Hand Tray with Scroll Controls & Auto-Scroll (suit counts unified in footer) */}
                    <PlayerHandTray
                      ref={handTrayRef}
                      sortedHand={sortedHand}
                      ledSuit={ledSuit}
                      canActNow={turnState.canActNow}
                      isFirstTurnOfGame={gameState.isFirstTurnOfGame}
                      turnContextKey={`${gameState.currentTrick.trickNumber}:${gameState.currentTurnPlayerId ?? 'none'}:${gameState.phase}`}
                      legalCardIds={turnState.legalCardIds}
                      selectedCardId={turnState.validSelectedCard?.id ?? null}
                      getCardSelectionState={turnState.getCardSelectionState}
                      onCardTap={handleCardTap}
                      mobileCardSizeOverride={mobileLayout.handCardSizeOverride}
                      compactMobile={mobileLayout.compactMobileHand}
                      compactLandscape={mobileLayout.isCompactLandscape}
                      compactPortrait={mobileLayout.isCompactPortrait}
                      isExpandedTable={mobileLayout.isExpandedTable}
                      compactDesktop={mobileLayout.isCompactDesktop}
                      onJumpToSuit={(suit) => setSelectedJumpSuit(suit)}
                    />

                    {/* Compact Bottom Footer Bar: Local Avatar, Card Count & Raised Emerald Play Button */}
                    <div
                      data-testid="local-player-footer"
                      className={`${
                        mobileLayout.isCompactLandscape
                          ? 'mt-0 min-h-[28px]'
                          : useCompactSize || mobileLayout.isCompactDesktop
                            ? 'mt-0.5 min-h-[36px]'
                            : 'mt-0.5 sm:mt-1 min-h-[46px]'
                      } flex items-center justify-between gap-1.5 sm:gap-3 px-0.5 sm:px-1`}
                    >
                      <div className="min-w-0 flex-1 flex items-center gap-1 sm:gap-2">
                        <div
                          data-testid="local-player-avatar"
                          data-player-avatar-target={perspectivePlayer.id}
                          className={`relative shrink-0 ${
                            mobileLayout.isCompactLandscape ? 'table-local-avatar-compact-landscape' : ''
                          }`}
                        >
                          {(() => {
                            const localFacial = getPlayerFacialState(perspectivePlayer);
                            const isLocalCutterTaunt =
                              activeRangVapasReaction?.cutterId === perspectivePlayer.id;
                            const localEmojiReaction =
                              activeEmojiBySeatId.get(perspectivePlayer.id) ?? null;
                            return (
                              <>
                                <AnimatePresence>
                                  {localEmojiReaction && (
                                    <EmojiReactionBubble
                                      key={localEmojiReaction.id}
                                      reaction={localEmojiReaction}
                                      placement="top"
                                      align="left"
                                      compact={mobileLayout.isCompactLandscape || mobileLayout.isExpandedTable}
                                      animated={animationsActive}
                                    />
                                  )}
                                </AnimatePresence>
                                <PlayerAvatar
                                  name={perspectivePlayer.name}
                                  type={perspectivePlayer.type}
                                  avatarColor={perspectivePlayer.avatarColor}
                                  avatarId={
                                    perspectivePlayer.avatarId ?? perspectivePlayer.botAvatarId
                                  }
                                  botAvatarId={perspectivePlayer.botAvatarId}
                                  customAvatarUrl={
                                    perspectivePlayer.type === 'human'
                                      ? perspectivePlayer.customAvatarUrl
                                      : undefined
                                  }
                                  playerId={perspectivePlayer.id}
                                  size={useCompactSize ? 'xs' : 'sm'}
                                  expression={localFacial.expression}
                                  expressionIntensity={localFacial.intensity}
                                  failStreak={localFacial.consecutiveFailStreak}
                                  reliefFrame={getPlayerReliefFrame(perspectivePlayer)}
                                  tauntVariant={
                                    isLocalCutterTaunt
                                      ? activeRangVapasReaction?.variant ?? null
                                      : null
                                  }
                                  tauntCaption={
                                    isLocalCutterTaunt
                                      ? activeRangVapasReaction?.caption ?? null
                                      : null
                                  }
                                  isSpeaking={speakingPlayerIds.has(perspectivePlayer.id)}
                                  showHumanFace
                                  activeTurn={turnState.canActNow}
                                  trickRole={localTrickRole}
                                  penaltyDelta={getPlayerPenaltyDelta(perspectivePlayer.id)}
                                  badgeAlign="left"
                                  badgePlacement="top"
                                  animated={animationsActive}
                                />
                              </>
                            );
                          })()}
                        </div>
                        <div className="min-w-0 flex-1">
                          {(() => {
                            const localSuitCounts: Record<keyof typeof SUIT_SYMBOLS, number> = {
                              spades: 0,
                              hearts: 0,
                              clubs: 0,
                              diamonds: 0,
                            };
                            for (const card of sortedHand) {
                              localSuitCounts[card.suit] += 1;
                            }
                            const renderLocalSuitCounts = (inline = false) => (
                              <div
                                role="group"
                                data-testid="local-hand-suit-counts"
                                aria-label={`Your hand suits (tap a suit to jump): ${TRACKER_SUIT_ORDER.map(
                                  (suit) => `${localSuitCounts[suit]} ${SUIT_NAMES[suit]}`
                                ).join(', ')}`}
                                className={`${
                                  inline ? 'inline-flex ml-1.5' : 'flex sm:inline-flex mt-0.5 sm:mt-0 sm:ml-1.5'
                                } flex-nowrap items-center gap-[2px] sm:gap-[3px] font-mono font-bold text-[9.5px] min-[390px]:text-[10px] sm:text-[10.5px] leading-tight tabular-nums shrink-0`}
                              >
                                {TRACKER_SUIT_ORDER.map((suit) => {
                                  const count = localSuitCounts[suit];
                                  const isDisabled = count === 0;
                                  const isLedActive = turnState.canActNow && ledSuit === suit && count > 0;
                                  const isSelectedSuit = selectedJumpSuit === suit && count > 0;
                                  const isActive = isLedActive || isSelectedSuit;
                                  return (
                                    <button
                                      key={suit}
                                      type="button"
                                      disabled={isDisabled}
                                      data-testid={`local-hand-suit-count-${suit}`}
                                      aria-pressed={isActive}
                                      aria-label={
                                        isDisabled
                                          ? `${SUIT_NAMES[suit]}: 0 cards`
                                          : `Jump to ${SUIT_NAMES[suit]} (${count} ${count === 1 ? 'card' : 'cards'}${isLedActive ? ', active suit' : ''})`
                                      }
                                      onClick={() => {
                                        if (isDisabled) return;
                                        handTrayRef.current?.jumpToSuit(suit);
                                        setSelectedJumpSuit(suit);
                                      }}
                                      className={`inline-flex items-center gap-[1.5px] sm:gap-[2px] px-1 min-[412px]:px-1.5 py-[2px] sm:py-[1px] rounded-md border transition-all whitespace-nowrap shrink-0 ${
                                        isDisabled
                                          ? 'bg-[#EFE7D8]/55 dark:bg-[#1A2232]/60 border-[#D4C7B2]/55 dark:border-[#2E384C] opacity-55 cursor-not-allowed'
                                          : isLedActive
                                            ? 'bg-[#FDE68A]/90 dark:bg-[#1F3A2C] border-[#C79A3F] dark:border-[#34D399] ring-1 ring-[#C79A3F]/60 dark:ring-[#34D399]/50 cursor-pointer active:scale-95'
                                            : isSelectedSuit
                                              ? 'bg-[#E5F2E9] dark:bg-[#1B3136] border-[#2C885B] dark:border-[#38BDF8] cursor-pointer active:scale-95'
                                              : 'bg-[#EFE7D8]/95 dark:bg-[#1E2738] border-[#D4C7B2]/90 dark:border-[#3A465C] hover:border-[#C79A3F] dark:hover:border-[#4ADE80]/70 cursor-pointer active:scale-95'
                                      }`}
                                    >
                                      <span
                                        aria-hidden="true"
                                        className={
                                          isRedSuit(suit)
                                            ? 'text-[#C62828] dark:text-[#F87171]'
                                            : 'text-[#1A1A1A] dark:text-[#F4F7FC]'
                                        }
                                      >
                                        {SUIT_SYMBOLS[suit]}
                                      </span>
                                      <span className="text-[#231D17] dark:text-[#DCE6F5]">
                                        {count}
                                      </span>
                                    </button>
                                  );
                                })}
                              </div>
                            );

                            return mobileLayout.isCompactLandscape ? (
                              <div className="flex items-center gap-1.5 min-w-0 truncate leading-tight">
                                <span
                                  className="table-seat-player-name font-display text-[11px] font-bold text-[#231D17] dark:text-[#F4F7FC] truncate"
                                  title={perspectivePlayer.name}
                                >
                                  {perspectivePlayer.name}
                                </span>
                                <span className="text-[10.5px] text-[#645748] dark:text-[#9AA8BE] tabular-nums shrink-0">
                                  ·{' '}
                                  <span className="font-mono font-bold text-[#231D17] dark:text-[#DCE6F5]">
                                    {perspectivePlayer.cardCount}{' '}
                                    {perspectivePlayer.cardCount === 1 ? 'card' : 'cards'}
                                  </span>
                                  {turnState.canActNow && (
                                    <span className="ml-1 text-[#14683A] dark:text-[#4ADE80] font-bold">
                                      · {turnState.legalCards.length} playable
                                    </span>
                                  )}
                                </span>
                                {renderLocalSuitCounts(true)}
                              </div>
                            ) : (
                              <>
                                <div className="flex items-center gap-1.5 min-w-0">
                                  <span
                                    className="table-seat-player-name font-display text-xs sm:text-sm font-bold text-[#231D17] dark:text-[#F4F7FC] truncate"
                                    title={perspectivePlayer.name}
                                  >
                                    {perspectivePlayer.name}
                                  </span>
                                  {turnState.canActNow && (
                                    <span className="hidden sm:inline-flex items-center gap-1 text-[11px] font-bold text-[#14683A] dark:text-[#4ADE80] shrink-0">
                                      · Your Turn
                                    </span>
                                  )}
                                </div>
                                <div className="flex flex-col sm:flex-row sm:items-center text-[10.5px] sm:text-[11px] text-[#645748] dark:text-[#9AA8BE] tabular-nums leading-tight">
                                  <div className="flex items-center whitespace-nowrap">
                                    <span className="font-mono font-bold text-[#231D17] dark:text-[#DCE6F5] shrink-0">
                                      {perspectivePlayer.cardCount}{' '}
                                      {perspectivePlayer.cardCount === 1 ? 'card' : 'cards'}
                                    </span>
                                    {turnState.canActNow && (
                                      <span className="ml-1 text-[#14683A] dark:text-[#4ADE80] font-bold shrink-0">
                                        · {turnState.legalCards.length} playable
                                      </span>
                                    )}
                                  </div>
                                  {renderLocalSuitCounts(false)}
                                </div>
                              </>
                            );
                          })()}
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                        {(onSendEmoji || (isChatRightDocked && onlineRoom && roomChat)) && (
                          <div
                            data-testid="bottom-comm-controls"
                            className="flex items-center gap-1.5 shrink-0"
                          >
                            {onSendEmoji && (
                              <TableEmojiPickerButton
                                targets={emojiTargetOptions}
                                onSendEmoji={onSendEmoji}
                                cooldownUntilMs={emojiCooldownUntilMs}
                                disabled={isOnline && connectionInfo.status !== 'connected'}
                                placement="up"
                                compact={mobileLayout.isCompactLandscape}
                                tightPortrait={mobileLayout.isTightExpandedPortrait}
                              />
                            )}
                            {isChatRightDocked && onlineRoom && roomChat && (
                              <RoomChatToggleButton
                                unreadCount={roomChat.unreadCount}
                                isOpen={roomChat.isOpen}
                                onToggle={roomChat.onToggleOpen}
                                compact={!mobileLayout.isCompactLandscape}
                                ultraCompact={mobileLayout.isCompactLandscape}
                              />
                            )}
                          </div>
                        )}

                        <button
                          type="button"
                          disabled={!turnState.canPlaySelectedCard || pendingPlayCardId !== null}
                          onClick={handleConfirmPlay}
                          data-pending-play={pendingPlayCardId !== null ? 'true' : 'false'}
                          className={`${
                            mobileLayout.isCompactLandscape
                              ? 'min-h-[25px] min-w-[100px] px-2.5 py-0 text-[11px] gap-1'
                              : mobileLayout.isTightExpandedPortrait
                                ? 'min-h-[28px] min-w-[96px] px-2 py-0 text-[11px] gap-1'
                                : mobileLayout.isCompactPortrait
                                  ? 'min-h-[34px] min-w-[100px] px-2.5 py-1 text-xs sm:text-sm gap-1'
                                  : mobileLayout.isCompactDesktop
                                    ? 'min-h-[38px] min-w-[144px] px-4 py-1 text-sm gap-1.5'
                                    : 'min-h-[42px] sm:min-h-[44px] min-w-[102px] min-[412px]:min-w-[126px] sm:min-w-[176px] px-2.5 min-[412px]:px-3.5 sm:px-5 py-1.5 text-xs min-[412px]:text-sm sm:text-base gap-1 sm:gap-2'
                          } rounded-full font-display font-bold flex items-center justify-center transition-all shrink-0 whitespace-nowrap ${
                            pendingPlayCardId !== null
                              ? 'skeuo-recessed text-[#5A4D3F] dark:text-[#CBD5E1] cursor-wait opacity-85'
                              : turnState.canPlaySelectedCard
                                ? 'skeuo-btn-emerald midnight-action-orange ring-2 ring-[#22A358]/55 dark:ring-[#FB923C]/55 cursor-pointer'
                                : turnState.canActNow
                                  ? 'skeuo-btn-ivory border-[#248F54] text-[#145B35] dark:border-[#F97316]/65 dark:text-[#FDBA74] cursor-not-allowed'
                                  : 'skeuo-recessed text-[#8A7D6D] dark:text-[#8E9BB2] cursor-not-allowed'
                          }`}
                        >
                          <span
                            className={`${
                              mobileLayout.isCompactLandscape
                                ? 'w-4 h-4'
                                : useCompactSize
                                  ? 'w-5 h-5'
                                  : 'w-6 h-6'
                            } rounded-full flex items-center justify-center shrink-0 ${
                              pendingPlayCardId !== null
                                ? 'bg-[#D4C7B2]/60 text-[#5A4D3F] dark:bg-[#2E384C] dark:text-[#CBD5E1]'
                                : turnState.canPlaySelectedCard
                                  ? 'bg-white/20 text-white'
                                  : turnState.canActNow
                                    ? 'bg-[#E5F4EB] text-[#145B35] dark:bg-[#F97316]/18 dark:text-[#FB923C]'
                                    : 'bg-[#DDD3C1] text-[#8A7D6D] dark:bg-[#232B3A] dark:text-[#8E9BB2]'
                            }`}
                          >
                            <ArrowUp className={useCompactSize ? 'w-3 h-3 sm:w-3.5 sm:h-3.5' : 'w-4 h-4'} aria-hidden="true" />
                          </span>
                          {pendingPlayCardId !== null
                            ? 'Sending...'
                            : turnState.validSelectedCard
                              ? `Play ${formatCard(turnState.validSelectedCard)}`
                              : turnState.canActNow
                                ? (
                                  <>
                                    <span>Select</span>
                                    <span className="hidden min-[412px]:inline">&nbsp;a Card</span>
                                  </>
                                )
                                : 'Play'}
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })()
            )}
          </section>
        </main>

        {/* Portrait Mobile Online Chat: docked in-flow below player's cards (collapsed bar at bottom right) */}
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
            lastConfirmedSendSeq={roomChat.lastConfirmedSendSeq}
            disabled={connectionInfo.status !== 'connected'}
            dockMode="bottom"
            compact={viewport.isCompactLandscape}
            keyboardOpen={viewport.keyboardOpen}
            isDesktop={viewport.isDesktop}
            onTypingModeChange={setIsChatTyping}
          />
        )}
        </div>

        {/* EASY MODE ONLY: Desktop Permanent Discarded-Card Sidebar */}
        {difficulty === 'easy' && (
          <DiscardedCardTracker
            removedCards={gameState.removedCards}
            variant="sidebar"
            deckCount={deckCount}
          />
        )}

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
            lastConfirmedSendSeq={roomChat.lastConfirmedSendSeq}
            disabled={connectionInfo.status !== 'connected'}
            dockMode="right"
            rightWidthPx={viewport.dockedChatWidthPx}
            compact={viewport.isCompactLandscape || viewport.dockedChatWidthPx < 240}
            keyboardOpen={viewport.keyboardOpen}
            isDesktop={viewport.isDesktop}
            onTypingModeChange={setIsChatTyping}
          />
        )}
      </div>

      {/* EASY MODE ONLY: Mobile Collapsible Discarded-Card Drawer */}
      {difficulty === 'easy' && (
        <DiscardedCardTracker
          removedCards={gameState.removedCards}
          variant="drawer"
          open={discardDrawerOpen}
          onClose={() => setDiscardDrawerOpen(false)}
          deckCount={deckCount}
        />
      )}

      {/* Pass-and-Play Privacy Handoff Curtain */}
      {needsPrivacyCurtain && activeTurnPlayer && (
        <div
          className="fixed inset-0 z-30 skeuo-canvas/95 backdrop-blur-xs flex items-center justify-center safe-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="privacy-curtain-title"
        >
          <div className="w-full max-w-sm max-h-[90dvh] overflow-y-auto rounded-[26px] skeuo-panel text-[#231D17] dark:text-[#F4F7FC] p-6 sm:p-7 text-center">
            <div
              className="w-14 h-14 mx-auto rounded-full skeuo-enamel-frame flex items-center justify-center font-display text-xl font-bold text-[#231D17]"
              style={{ backgroundColor: activeTurnPlayer.avatarColor }}
            >
              {activeTurnPlayer.name.slice(0, 1).toUpperCase()}
            </div>
            <h2 id="privacy-curtain-title" className="mt-4 font-display text-2xl font-bold text-[#1B4930] dark:text-[#F4F7FC]">
              Pass Device to {activeTurnPlayer.name}
            </h2>
            <p className="mt-2 text-sm text-[#5A4D3F] dark:text-[#A4B2C7]">
              Turn timer is paused until you tap below.
            </p>
            <button
              type="button"
              onClick={() => setRevealedPlayerId(activeTurnPlayer.id)}
              className="mt-6 w-full min-h-[50px] px-5 py-3 rounded-[16px] skeuo-btn-emerald font-display font-bold text-base cursor-pointer"
            >
              Show {activeTurnPlayer.name}’s Hand
            </button>
            <button
              type="button"
              onClick={onToggleOpenHands}
              className="mt-3 w-full py-2 text-xs font-bold text-[#5A4D3F] dark:text-[#A4B2C7] hover:text-[#1E6B42] dark:hover:text-[#4ADE80] cursor-pointer"
            >
              Switch to Open Hands (Testing Mode)
            </button>
          </div>
        </div>
      )}

      {/* Voluntary Exit Confirmation Modal */}
      {confirmLeave && (
        <div
          className="fixed inset-0 z-50 bg-[#1A140E]/60 dark:bg-black/72 backdrop-blur-[3px] flex items-center justify-center safe-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-exit-title"
          onClick={() => setConfirmLeave(false)}
        >
          <div
            className="w-full max-w-sm max-h-[90dvh] overflow-y-auto rounded-[26px] skeuo-panel text-[#231D17] dark:text-[#F4F7FC] p-6"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 id="confirm-exit-title" className="font-display text-xl font-bold text-[#1B4930] dark:text-[#F4F7FC]">
              {isFinishedOnlineExit
                ? 'Leave Ongoing Table?'
                : isPassAndPlay
                  ? `Exit Game as ${perspectivePlayer.name}?`
                  : 'Exit Game Between Tricks?'}
            </h2>
            <p className="mt-2 text-sm text-[#5A4D3F] dark:text-[#A4B2C7] leading-relaxed">
              {isFinishedOnlineExit
                ? perspectivePlayer.finished
                  ? 'You have already secured a safe finishing position. Use Finish Game to view results without affecting remaining players, or leave the table now.'
                  : 'You are no longer active in this round. Leaving now will return you to the Welcome screen.'
                : isFinalTwoActiveExit
                  ? isTwoPlayerMatch
                    ? 'In a 2-player game, exiting before finishing counts as a forfeit loss and your opponent wins immediately.'
                    : 'Only 2 active players remain. Exiting now declares you the Donkey (loser) and awards Safe victory to the remaining active player immediately.'
                  : isPassAndPlay
                    ? `${perspectivePlayer.name}’s remaining cards will be shuffled and distributed clockwise among the remaining active players, and the match will continue for everyone else.`
                    : 'Your remaining cards will be shuffled and distributed clockwise among the remaining active players so the game can continue fairly.'}
            </p>
            <div className="mt-6 flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setConfirmLeave(false)}
                className="min-h-[44px] px-4 py-2 rounded-xl skeuo-btn-ivory text-[#231D17] dark:text-[#F2F5FA] text-sm font-semibold cursor-pointer"
              >
                {isFinishedOnlineExit ? 'Continue Watching' : 'Keep Playing'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmLeave(false);
                  onVoluntaryExit(perspectivePlayer.id);
                }}
                className="min-h-[44px] px-4 py-2 rounded-xl skeuo-btn-danger text-sm font-bold cursor-pointer"
              >
                {isFinishedOnlineExit
                  ? 'Leave Table'
                  : isPassAndPlay
                    ? `Exit as ${perspectivePlayer.name}`
                    : 'Exit Game'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Safe-Finished Player: Finish Game Confirmation Dialog */}
      {confirmFinishPractice && canFinishGameNow && (
        <div
          className="fixed inset-0 z-50 bg-[#1A140E]/60 dark:bg-black/72 backdrop-blur-[3px] flex items-center justify-center safe-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="finish-practice-title"
          onClick={() => setConfirmFinishPractice(false)}
        >
          <div
            className="w-full max-w-sm max-h-[90dvh] overflow-y-auto rounded-[26px] skeuo-panel text-[#231D17] dark:text-[#F4F7FC] p-6"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 id="finish-practice-title" className="font-display text-xl font-bold text-[#1B4930] dark:text-[#F4F7FC]">
              Finish Game?
            </h2>
            <p className="mt-2 text-sm text-[#5A4D3F] dark:text-[#A4B2C7] leading-relaxed">
              {otherActiveHumansCount === 0
                ? `Your safe #${perspectivePlayer.finishOrder ?? 1} position is locked. The remaining bots will finish automatically under standard rules to determine the Last Donkey.`
                : `Your safe #${perspectivePlayer.finishOrder ?? 1} position is locked. You will go to the Results page while the remaining players continue playing — your stats and history will update automatically once the match ends.`}
            </p>
            <div className="mt-6 flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setConfirmFinishPractice(false)}
                className="min-h-[44px] px-4 py-2 rounded-xl skeuo-btn-ivory text-[#231D17] dark:text-[#F2F5FA] text-sm font-semibold cursor-pointer"
              >
                Continue Watching
              </button>
              <button
                type="button"
                data-testid="confirm-finish-game-button"
                onClick={() => {
                  setConfirmFinishPractice(false);
                  if (canFinishSafeOnline) {
                    onOnlineFinishGame?.();
                  } else {
                    onFinishPracticeEarly?.();
                  }
                }}
                className="min-h-[44px] px-5 py-2 rounded-xl skeuo-btn-emerald text-sm font-bold cursor-pointer"
              >
                Finish Game
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Non-Blocking 4-Stage Failed Trick Animation Overlay */}
      {animationsActive && (
        <FailedTrickAnimationOverlay
          snapshot={activeFailedSnapshot}
          stage={failedVisualStage}
          trajectories={failedTrajectories}
        />
      )}

      {/* Lightweight Safe-Finish Celebration Confetti */}
      <ConfettiBurst active={Boolean(animationsActive && celebrationLabel)} label={celebrationLabel} />
    </div>
  );
};
