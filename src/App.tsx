/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { App as CapacitorApp } from '@capacitor/app';
import { Clock, Home, Layers, Loader2, RefreshCw } from 'lucide-react';
import { MotionConfig } from 'motion/react';
import {
  chooseBotCard,
  chooseRandomLegalCard,
  continueAfterTrick,
  createInitialGameState,
  createUnbiasedRng,
  formatCard,
  handleMissedTurn,
  playCard,
  randomizeRematchSeatingOrder,
  resolveRemainingBotMatch,
  type GameState,
} from './engine';
import { executeLocalVoluntaryExit } from './lib/localExit';
import {
  buildTrickEventId,
  getTrickDisplayDurationMs,
  shouldAcceptRoomStateUpdate,
  TRICK_NOTIFICATION_DURATION_MS,
  TrickFeedbackGate,
} from './lib/trickLifecycle';
import { computeOverlayTurnAlert } from './lib/turnTimer';
import {
  playCardSound,
  playDealSound,
  playGameOverSound,
  playTrickFailedSound,
  playTrickSuccessSound,
  triggerRangVapasHaptic,
} from './lib/audio';
import {
  disposeBackgroundMusic,
  setBackgroundMusicDucked,
  setBackgroundMusicEnabled,
  setBackgroundMusicVolume,
} from './lib/backgroundMusic';
import {
  isCapacitorAndroidRuntime,
  MultiplayerClient,
  type ConnectionStatusInfo,
} from './lib/multiplayerClient';
import { MultiTabSessionCoordinator } from './lib/multiTabSession';
import {
  cancelAccountLink,
  completeGoogleRedirectSignIn,
  disablePushToken,
  ensureGuestProfile,
  fetchNotifications,
  getProfileAuthCredentials,
  markAllNotificationsRead,
  markNotificationRead,
  registerPushToken,
  submitPracticeMatch,
  updateMyProfile,
  type AuthenticatedAccountWithAdmin,
  type PendingAccountLinkChallenge,
  type ProfileWithAccount,
} from './lib/profileClient';
import type { NotificationItem } from './server/notificationService';
import {
  DEFAULT_REMOTE_CONFIG,
  getNativePushPermissionStatus,
  parseNativeRemoteConfigDetail,
  requestNativeFcmToken,
  requestNativePushPermission,
  requestNativeRemoteConfigFetch,
  syncFirebaseDiagnosticsPreferences,
  trackFirebaseEvent,
  type RemoteConfigState,
} from './lib/firebaseTelemetry';
import { parseInviteFromLocation } from './lib/roomInvite';
import {
  buildDefaultPlayers,
  generateRoomCode,
  getBotDelayMs,
  getTrickAutoAdvanceMs,
  loadSettings,
  sanitizeLocalLobbyConfig,
  saveSettings,
  validateLocalLobbyConfig,
  type AppSettings,
  type LocalLobbyConfig,
} from './lib/settings';
import type {
  ClientRoomState,
  FinishedGameSnapshot,
  RejoinableRoomSummary,
  RoomChatMessage,
  RoomNotification,
  TableEmojiEvent,
  VoiceParticipantState,
} from './server/roomTypes';
import {
  EMOJI_COOLDOWN_MS,
  EMOJI_DISPLAY_DURATION_MS,
  type TableEmojiId,
} from './lib/tableEmojis';
import {
  CHAT_SPEECH_BUBBLE_DURATION_MS,
  isOnlineRoomChatAvailable,
  type ChatSpeechBubble,
} from './lib/chatModeration';
import {
  VoiceChatManager,
  type VoiceClientSnapshot,
  type VoiceInputMode,
} from './lib/voiceChatClient';
import type { AccountPanelMode } from './components/AccountAuthPanel';
import { AccountLinkModal } from './components/AccountLinkModal';
import { AdminDashboardScreen } from './screens/AdminDashboardScreen';
import { CardTableScreen } from './screens/CardTableScreen';
import { CreateGameScreen, type CreateRoomMode } from './screens/CreateGameScreen';
import { DeleteAccountScreen } from './screens/DeleteAccountScreen';
import { FoxyTutorialScreen } from './screens/FoxyTutorialScreen';
import { GameLobbyScreen } from './screens/GameLobbyScreen';
import { GameResultsScreen } from './screens/GameResultsScreen';
import { HowToPlayScreen } from './screens/HowToPlayScreen';
import { LeaderboardScreen } from './screens/LeaderboardScreen';
import { PrivacyPolicyScreen } from './screens/PrivacyPolicyScreen';
import { ProfileScreen } from './screens/ProfileScreen';
import { PublicRoomsScreen } from './screens/PublicRoomsScreen';
import { SettingsScreen } from './screens/SettingsScreen';
import { OfflineIndicator } from './components/OfflineIndicator';
import { GlobalThemeBackdrop } from './components/HomeLobbyArt';
import { StartupSplashScreen } from './components/StartupSplashScreen';
import { ThemeSelectorModal } from './components/ThemeSelectorModal';
import { NotificationsModal } from './components/NotificationsModal';
import { AppUpdateModal } from './components/AppUpdateModal';
import { WelcomeScreen } from './screens/WelcomeScreen';
import { resolveAppVersionInfo, type ResolvedAppVersionInfo } from './lib/appVersion';
import {
  evaluateAndroidUpdate,
  fetchAppUpdatePolicy,
  isNativePlayUpdateBridgeSupported,
  isSafeToShowUpdatePrompt,
  markUpdateDismissed,
  openOfficialPlayStoreListing,
  readUpdateDismissRecord,
  triggerNativeFlexibleUpdateInstall,
  triggerNativePlayUpdateCheck,
  type NativePlayUpdateEvent,
  type NativeUpdateEventStatus,
  type UpdateDismissRecord,
} from './lib/appUpdate';
import type { AndroidUpdatePolicy } from './server/appUpdatePolicy';
import {
  PUBLIC_DELETE_ACCOUNT_PATH,
  PUBLIC_PRIVACY_POLICY_PATH,
  parsePublicLegalRoute,
  type PublicLegalRoute,
} from './lib/publicRoutes';
import {
  recordTutorialPromptChoice,
  shouldShowLearnToPlayPrompt,
} from './lib/foxyTutorial';
import {
  hasActiveReconnectStoredSession,
  markStartupSplashSeen,
  readStartupSplashSeen,
  shouldShowStartupSplash,
  syncBootThemeColor,
} from './lib/startupSplash';
import {
  applyThemeToDocument,
  loadSavedTheme,
  saveTheme,
  type AppTheme,
} from './lib/theme';

type AppScreen =
  | 'welcome'
  | 'public-rooms'
  | 'tutorial'
  | 'leaderboard'
  | 'create'
  | 'lobby'
  | 'table'
  | 'results'
  | 'rules'
  | 'settings'
  | 'profile'
  | 'admin';

interface MultiTabConflictState {
  mode: 'duplicate_detected' | 'superseded';
  roomCode: string;
  fingerprint: string;
  message: string;
}

export default function App() {
  const [screen, setScreen] = useState<AppScreen>('welcome');
  const [returnScreen, setReturnScreen] = useState<AppScreen>('welcome');
  const [tableOverlay, setTableOverlay] = useState<'rules' | 'settings' | null>(null);
  const [localTurnDeadlineAt, setLocalTurnDeadlineAt] = useState<number | null>(null);
  const [overlayNowMs, setOverlayNowMs] = useState(() => Date.now());
  const [createInitialMode, setCreateInitialMode] = useState<CreateRoomMode>('online');
  const [createInitialVisibility, setCreateInitialVisibility] = useState<'public' | 'private'>('private');
  const [settings, setSettings] = useState<AppSettings>(() => loadSettings());
  const [theme, setTheme] = useState<AppTheme>(() => loadSavedTheme());
  const [themeModalOpen, setThemeModalOpen] = useState(false);

  useEffect(() => {
    applyThemeToDocument(theme);
  }, [theme]);

  const handleSelectTheme = useCallback((nextTheme: AppTheme) => {
    const saved = saveTheme(nextTheme);
    setTheme(saved);
    applyThemeToDocument(saved);
  }, []);

  const [publicLegalRoute, setPublicLegalRoute] = useState<PublicLegalRoute | null>(() =>
    parsePublicLegalRoute(window.location.pathname)
  );

  const screenRef = useRef<AppScreen>('welcome');
  useEffect(() => {
    screenRef.current = screen;
  }, [screen]);

  const navigateToScreen = useCallback((next: AppScreen) => {
    setScreen(next);
    if (next === 'public-rooms') {
      try {
        if (!window.history.state || window.history.state.ldScreen !== 'public-rooms') {
          window.history.pushState({ ldScreen: 'public-rooms' }, '', window.location.pathname + window.location.search);
        }
      } catch {
        // ignore history API errors in restricted frames
      }
    }
  }, []);

  useEffect(() => {
    const onPopState = () => {
      const nextRoute = parsePublicLegalRoute(window.location.pathname);
      setPublicLegalRoute(nextRoute);
      if (!nextRoute) {
        document.title = 'Last Donkey — Rang Vapas Card Game';
        if (
          screenRef.current === 'public-rooms' ||
          screenRef.current === 'create' ||
          screenRef.current === 'leaderboard' ||
          screenRef.current === 'profile' ||
          screenRef.current === 'settings' ||
          screenRef.current === 'rules' ||
          screenRef.current === 'tutorial' ||
          screenRef.current === 'admin'
        ) {
          setScreen('welcome');
        }
      }
    };
    let handledCapacitorBackAt = 0;
    const handleSecondaryScreenBack = (): boolean => {
      if (
        screenRef.current === 'public-rooms' ||
        screenRef.current === 'create' ||
        screenRef.current === 'leaderboard' ||
        screenRef.current === 'profile' ||
        screenRef.current === 'settings' ||
        screenRef.current === 'rules' ||
        screenRef.current === 'tutorial' ||
        screenRef.current === 'admin'
      ) {
        setScreen('welcome');
        return true;
      }
      return false;
    };
    const onAndroidBackButton = (event: Event) => {
      if (Date.now() - handledCapacitorBackAt < 100) {
        return;
      }
      if (handleSecondaryScreenBack()) {
        event.preventDefault();
      }
    };
    let backListenerHandle: { remove: () => Promise<void> } | null = null;
    let unmounted = false;
    if (isCapacitorAndroidRuntime()) {
      void CapacitorApp.addListener('backButton', ({ canGoBack }) => {
        handledCapacitorBackAt = Date.now();
        if (handleSecondaryScreenBack()) {
          return;
        }
        if (canGoBack) {
          window.history.back();
        }
      })
        .then((handle) => {
          if (unmounted) {
            void handle.remove();
          } else {
            backListenerHandle = handle;
          }
        })
        .catch(() => {
          // Fallback cleanly to document backbutton event when plugin is absent
        });
    }
    window.addEventListener('popstate', onPopState);
    document.addEventListener('backbutton', onAndroidBackButton);
    return () => {
      unmounted = true;
      void backListenerHandle?.remove();
      window.removeEventListener('popstate', onPopState);
      document.removeEventListener('backbutton', onAndroidBackButton);
    };
  }, []);

  const navigatePublicRoute = useCallback((targetPath: '/' | '/delete-account' | '/privacy') => {
    try {
      if (window.location.pathname !== targetPath) {
        window.history.pushState(null, '', targetPath);
      }
    } catch {
      // ignore history errors in restricted frames
    }
    const nextRoute = parsePublicLegalRoute(targetPath);
    setPublicLegalRoute(nextRoute);
    if (!nextRoute) {
      document.title = 'Last Donkey — Rang Vapas Card Game';
      setScreen('welcome');
    }
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  // Incoming URL invitation params (/?room=XXXXXX&invite=TOKEN, /join?..., or /invite/XXXXXX?...)
  const [incomingInvite, setIncomingInvite] = useState<{
    roomCode: string;
    inviteToken?: string;
  } | null>(() => parseInviteFromLocation(window.location.search, window.location.pathname));

  // Restored original emerald startup splash — plays once on fresh launch only,
  // never on internal navigation, multiplayer reconnection, deep-link joins, public legal pages, or background resume.
  const [showStartupSplash, setShowStartupSplash] = useState<boolean>(() => {
    const isPublicLegal = Boolean(parsePublicLegalRoute(window.location.pathname));
    const hasInvite = Boolean(
      parseInviteFromLocation(window.location.search, window.location.pathname)
    );
    const alreadyShown = readStartupSplashSeen();
    const hasActiveReconnect = hasActiveReconnectStoredSession({
      isAndroidCapacitor: isCapacitorAndroidRuntime(),
    });
    const shouldShow = shouldShowStartupSplash({
      alreadyShownInSession: alreadyShown,
      hasIncomingInvite: hasInvite,
      hasActiveReconnectSession: hasActiveReconnect,
      isPublicLegalRoute: isPublicLegal,
    });
    if (shouldShow) {
      markStartupSplashSeen();
    } else {
      syncBootThemeColor('home');
    }
    return shouldShow;
  });

  // Dismissible first-time "Learn to Play" prompt on Home screen (never forces tutorial redirect;
  // evaluated synchronously before async guest profile creation so existing users are never prompted)
  const [showLearnPrompt, setShowLearnPrompt] = useState<boolean>(() => {
    const hasInvite = Boolean(
      parseInviteFromLocation(window.location.search, window.location.pathname)
    );
    let hasStoredSession = false;
    try {
      hasStoredSession = Boolean(window.localStorage.getItem('last_donkey_session_v1'));
    } catch {
      hasStoredSession = false;
    }
    return shouldShowLearnToPlayPrompt({
      hasIncomingInvite: hasInvite,
      hasStoredSession,
      hasActiveOnlineRoom: false,
    });
  });

  // Local offline Practice / Pass-and-Play state
  const [localLobby, setLocalLobby] = useState<LocalLobbyConfig>(() => {
    const initial = loadSettings();
    return {
      roomCode: generateRoomCode(),
      tableName: 'Practice Table',
      mode: 'bots',
      visibility: 'private',
      capacity: 4,
      difficulty: initial.defaultDifficulty,
      players: buildDefaultPlayers(4, 'You', 'bots', Math.random, initial.selectedAvatarId || undefined),
    };
  });
  const [localGame, setLocalGame] = useState<GameState | null>(null);
  const [localTrickResolutionEndsAt, setLocalTrickResolutionEndsAt] = useState<number | null>(null);
  const [practiceEndedEarly, setPracticeEndedEarly] = useState(false);

  // Guest-first Player Profile, Registered Account & Game History state
  const [profileData, setProfileData] = useState<ProfileWithAccount | null>(null);
  const [profileRecoveryCode, setProfileRecoveryCode] = useState<string | undefined>(undefined);
  const [profileAuthMode, setProfileAuthMode] = useState<AccountPanelMode>('overview');
  const [pendingAccountLink, setPendingAccountLink] =
    useState<PendingAccountLinkChallenge | null>(null);
  const [departedSafeSnapshot, setDepartedSafeSnapshot] = useState<FinishedGameSnapshot | null>(
    null
  );

  // Notifications & Firebase Telemetry / Remote Config state
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadNotificationsCount, setUnreadNotificationsCount] = useState(0);
  const [notificationsLoading, setNotificationsLoading] = useState(false);
  const [notificationsError, setNotificationsError] = useState<string | null>(null);
  const [pushPermissionStatus, setPushPermissionStatus] = useState<
    'granted' | 'denied' | 'not_required' | 'unsupported'
  >(() => getNativePushPermissionStatus());
  const [remoteConfig, setRemoteConfig] = useState<RemoteConfigState>(DEFAULT_REMOTE_CONFIG);

  const isAdminAccount = Boolean(
    (profileData?.account as AuthenticatedAccountWithAdmin | null | undefined)?.isAdmin
  );

  // Authoritative Online Multiplayer state
  const [onlineRoom, setOnlineRoom] = useState<ClientRoomState | null>(null);
  const [connectionInfo, setConnectionInfo] = useState<ConnectionStatusInfo>({
    status: 'disconnected',
    attempt: 0,
  });
  const [restoringRoomCode, setRestoringRoomCode] = useState<string | null>(null);
  const [rejoinableRoom, setRejoinableRoom] = useState<RejoinableRoomSummary | null>(null);
  const [multiTabConflict, setMultiTabConflict] = useState<MultiTabConflictState | null>(null);
  const [toasts, setToasts] = useState<RoomNotification[]>([]);
  const [homeError, setHomeError] = useState<string | null>(null);
  const [tableEmojis, setTableEmojis] = useState<TableEmojiEvent[]>([]);
  const [emojiCooldownUntilMs, setEmojiCooldownUntilMs] = useState<number>(0);
  const [voiceRoster, setVoiceRoster] = useState<VoiceParticipantState[]>([]);
  const [voiceSnapshot, setVoiceSnapshot] = useState<VoiceClientSnapshot | null>(null);
  const [nativeVersionInfo, setNativeVersionInfo] = useState<ResolvedAppVersionInfo | null>(null);
  const [androidUpdatePolicy, setAndroidUpdatePolicy] = useState<AndroidUpdatePolicy | null>(null);
  const [nativeUpdateStatus, setNativeUpdateStatus] = useState<NativeUpdateEventStatus | null>(null);
  const [updateDismissRecord, setUpdateDismissRecord] = useState<UpdateDismissRecord>(() =>
    readUpdateDismissRecord()
  );
  const [updateCheckTick, setUpdateCheckTick] = useState<number>(0);
  const nativeUpdateAttemptedKeyRef = useRef<string | null>(null);

  // Real-time online room chat state (strictly scoped to online rooms; never enabled offline)
  const [chatMessages, setChatMessages] = useState<RoomChatMessage[]>([]);
  const [chatOpen, setChatOpen] = useState<boolean>(false);
  const [chatUnreadCount, setChatUnreadCount] = useState<number>(0);
  const [mutedChatPlayerIds, setMutedChatPlayerIds] = useState<Set<string>>(() => new Set());
  const [blockedChatPlayerIds, setBlockedChatPlayerIds] = useState<Set<string>>(() => {
    try {
      const raw = window.localStorage.getItem('last_donkey_blocked_chat_v1');
      if (!raw) return new Set();
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return new Set(parsed.filter((v): v is string => typeof v === 'string' && v.length > 0));
      }
    } catch {
      // ignore storage errors
    }
    return new Set();
  });
  const [reportedChatMessageIds, setReportedChatMessageIds] = useState<Set<string>>(
    () => new Set()
  );
  const [chatFeedback, setChatFeedback] = useState<{
    kind: 'error' | 'success';
    text: string;
  } | null>(null);
  const [chatDraft, setChatDraft] = useState<string>('');
  const [chatCooldownUntilMs, setChatCooldownUntilMs] = useState<number | null>(null);
  const [chatBubblesByPlayerId, setChatBubblesByPlayerId] = useState<
    Record<string, ChatSpeechBubble>
  >({});
  const [lastConfirmedSendSeq, setLastConfirmedSendSeq] = useState<number>(0);

  const chatOpenRef = useRef(chatOpen);
  chatOpenRef.current = chatOpen;
  const chatDraftRef = useRef(chatDraft);
  chatDraftRef.current = chatDraft;
  const pendingChatDraftRef = useRef<string | null>(null);
  const mutedChatIdsRef = useRef<Set<string>>(mutedChatPlayerIds);
  mutedChatIdsRef.current = mutedChatPlayerIds;
  const blockedChatIdsRef = useRef<Set<string>>(blockedChatPlayerIds);
  blockedChatIdsRef.current = blockedChatPlayerIds;
  const chatBubbleTimersRef = useRef<Map<string, number>>(new Map());

  const voiceManagerRef = useRef<VoiceChatManager | null>(null);
  const voiceRosterRef = useRef<VoiceParticipantState[]>([]);
  voiceRosterRef.current = voiceRoster;
  const emojiTimersRef = useRef<Map<string, number>>(new Map());

  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  const prevOnlinePhaseRef = useRef<string | null>(null);
  const prevOnlinePlaysRef = useRef<number>(0);
  const onlineRoomRef = useRef<ClientRoomState | null>(null);
  onlineRoomRef.current = onlineRoom;
  const localGameRef = useRef<GameState | null>(null);
  localGameRef.current = localGame;
  const [localGameId, setLocalGameId] = useState<string>('local-initial');
  const [suppressOnlineTrickReplay, setSuppressOnlineTrickReplay] = useState<boolean>(false);
  const trickFeedbackGateRef = useRef<TrickFeedbackGate>(new TrickFeedbackGate());
  const localMatchMetaRef = useRef<{
    matchId: string;
    startedAt: number;
    submitted: boolean;
  } | null>(null);
  const exitPendingRef = useRef<boolean>(false);
  const leaveFallbackTimerRef = useRef<number | null>(null);
  const initialInviteRef = useRef(incomingInvite);
  const lastToastRef = useRef<{ message: string; at: number } | null>(null);

  const pushToast = useCallback(
    (kind: RoomNotification['kind'], message: string) => {
      const now = Date.now();
      const prevToast = lastToastRef.current;
      // Deduplicate identical messages fired in rapid succession (e.g., during reconnect bursts)
      if (prevToast && prevToast.message === message && now - prevToast.at < 2500) {
        return;
      }
      lastToastRef.current = { message, at: now };

      const note: RoomNotification = {
        id: `${now}-${Math.random().toString(36).slice(2, 6)}`,
        kind,
        message,
        timestamp: now,
      };
      setToasts((prev) => {
        if (screenRef.current === 'table') {
          return [note];
        }
        return [...prev.slice(-1), note];
      });
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== note.id));
      }, 3600);
    },
    []
  );

  const pushTableEmoji = useCallback((reaction: TableEmojiEvent) => {
    setTableEmojis((prev) => {
      const filtered = prev.filter((item) => item.id !== reaction.id);
      return [...filtered.slice(-7), reaction];
    });
    const existingTimer = emojiTimersRef.current.get(reaction.id);
    if (existingTimer !== undefined) {
      window.clearTimeout(existingTimer);
    }
    const timer = window.setTimeout(() => {
      emojiTimersRef.current.delete(reaction.id);
      setTableEmojis((prev) => prev.filter((item) => item.id !== reaction.id));
    }, EMOJI_DISPLAY_DURATION_MS);
    emojiTimersRef.current.set(reaction.id, timer);
  }, []);

  const clearTableEmojis = useCallback(() => {
    for (const timer of emojiTimersRef.current.values()) {
      window.clearTimeout(timer);
    }
    emojiTimersRef.current.clear();
    setTableEmojis([]);
  }, []);

  const dismissChatBubbleForPlayer = useCallback((playerId: string) => {
    const existing = chatBubbleTimersRef.current.get(playerId);
    if (existing !== undefined) {
      window.clearTimeout(existing);
      chatBubbleTimersRef.current.delete(playerId);
    }
    setChatBubblesByPlayerId((prev) => {
      if (!(playerId in prev)) return prev;
      const next = { ...prev };
      delete next[playerId];
      return next;
    });
  }, []);

  const pushChatBubble = useCallback((message: RoomChatMessage) => {
    const senderId = message.senderId;
    const bubble: ChatSpeechBubble = {
      id: message.id,
      senderId,
      senderName: message.senderName,
      text: message.text,
      timestamp: message.timestamp,
    };
    setChatBubblesByPlayerId((prev) => ({
      ...prev,
      [senderId]: bubble,
    }));
    const existingTimer = chatBubbleTimersRef.current.get(senderId);
    if (existingTimer !== undefined) {
      window.clearTimeout(existingTimer);
    }
    const timer = window.setTimeout(() => {
      chatBubbleTimersRef.current.delete(senderId);
      setChatBubblesByPlayerId((prev) => {
        if (prev[senderId]?.id !== bubble.id) return prev;
        const next = { ...prev };
        delete next[senderId];
        return next;
      });
    }, CHAT_SPEECH_BUBBLE_DURATION_MS);
    chatBubbleTimersRef.current.set(senderId, timer);
  }, []);

  const clearChatBubbles = useCallback(() => {
    for (const timer of chatBubbleTimersRef.current.values()) {
      window.clearTimeout(timer);
    }
    chatBubbleTimersRef.current.clear();
    setChatBubblesByPlayerId({});
  }, []);

  // Persistent WebSocket client & cross-tab session coordinator
  const mpClientRef = useRef<MultiplayerClient | null>(null);
  const tabCoordinatorRef = useRef<MultiTabSessionCoordinator | null>(null);

  useEffect(() => {
    let cancelled = false;
    const clearLeaveFallback = () => {
      if (leaveFallbackTimerRef.current !== null) {
        window.clearTimeout(leaveFallbackTimerRef.current);
        leaveFallbackTimerRef.current = null;
      }
    };

    const coordinator = new MultiTabSessionCoordinator({
      onSuperseded: ({ fingerprint }) => {
        if (cancelled) return;
        const meta = mpClientRef.current?.getStoredSessionMeta();
        const activeCode = onlineRoomRef.current?.roomCode ?? meta?.roomCode ?? '';
        const message = 'This game session was opened in another browser tab.';
        mpClientRef.current?.markSupersededByOtherTab(message);
        setRestoringRoomCode(null);
        setTableOverlay(null);
        setMultiTabConflict({
          mode: 'superseded',
          roomCode: activeCode,
          fingerprint,
          message,
        });
      },
    });
    tabCoordinatorRef.current = coordinator;

    const client = new MultiplayerClient({
      onSessionEstablished: (meta) => {
        coordinator.claimOwnership(meta.fingerprint);
        setMultiTabConflict(null);
        setRestoringRoomCode(null);
      },
      onRoomState: (room, meta) => {
        const isReconnectSnapshot = Boolean(meta?.isReconnectSnapshot);
        // Drop delayed, stale, or out-of-order room_state frames so an old trick can never resurrect
        if (
          !shouldAcceptRoomStateUpdate(onlineRoomRef.current, room, {
            isReconnectSnapshot,
          })
        ) {
          return;
        }

        setHomeError(null);
        setRestoringRoomCode(null);
        setMultiTabConflict(null);
        setRejoinableRoom(null);
        client.clearAwayOnHome();
        setSuppressOnlineTrickReplay(isReconnectSnapshot);
        onlineRoomRef.current = room;
        setOnlineRoom(room);

        // Trigger deduplicated audio & haptic cues ONLY on fresh live state transitions (never replay on reconnect)
        const soundOn = settingsRef.current.soundEnabled;
        const vibrationOn = settingsRef.current.vibrationEnabled;
        const phase = room.gameState?.phase ?? null;
        const playsCount = room.gameState?.currentTrick.plays.length ?? 0;
        const onlineGameId = room.matchId ?? `online:${room.roomCode}`;

        if (phase === 'trick_result' && room.gameState?.lastOutcome) {
          const trickId = buildTrickEventId(onlineGameId, room.gameState.lastOutcome);
          if (trickFeedbackGateRef.current.consume(onlineGameId, trickId, isReconnectSnapshot)) {
            if (room.gameState.lastOutcome.type === 'failed') {
              playTrickFailedSound(soundOn);
              triggerRangVapasHaptic(vibrationOn);
            } else {
              playTrickSuccessSound(soundOn);
            }
          }
        } else if (phase === 'finished' && prevOnlinePhaseRef.current !== 'finished') {
          if (room.gameState?.lastOutcome) {
            trickFeedbackGateRef.current.markSeen(
              onlineGameId,
              buildTrickEventId(onlineGameId, room.gameState.lastOutcome)
            );
          }
          if (!isReconnectSnapshot) {
            playGameOverSound(soundOn);
          }
        } else if (
          !isReconnectSnapshot &&
          phase === 'playing' &&
          playsCount > prevOnlinePlaysRef.current
        ) {
          playCardSound(soundOn);
        } else if (
          !isReconnectSnapshot &&
          room.status === 'playing' &&
          prevOnlinePhaseRef.current === null
        ) {
          playDealSound(soundOn);
        }

        prevOnlinePhaseRef.current = phase;
        prevOnlinePlaysRef.current = playsCount;

        if (room.status !== 'playing') {
          setTableOverlay(null);
        }

        setScreen((curr) => {
          if (curr === 'rules' || curr === 'settings' || curr === 'profile') return curr;
          if (room.status === 'waiting') return 'lobby';
          if (room.status === 'playing') return 'table';
          if (room.status === 'finished') return 'results';
          return 'welcome';
        });
      },
      onFinishGameAck: (snapshot) => {
        exitPendingRef.current = false;
        clearLeaveFallback();
        setTableOverlay(null);
        if (snapshot.matchStatus === 'ongoing') {
          coordinator.releaseOwnership();
          onlineRoomRef.current = null;
          setOnlineRoom(null);
          prevOnlinePhaseRef.current = null;
          prevOnlinePlaysRef.current = 0;
          setDepartedSafeSnapshot(snapshot);
          setScreen('results');
          playTrickSuccessSound(settingsRef.current.soundEnabled);
        } else {
          setDepartedSafeSnapshot(null);
          setScreen('results');
        }
      },
      onReconnected: () => {
        voiceManagerRef.current?.handleSocketReconnected();
        pushToast('success', 'Reconnected! Your seat and game state are synced.');
      },
      onEmojiReaction: (reaction) => {
        pushTableEmoji(reaction);
      },
      onVoiceRoster: (roomCode, participants) => {
        if (onlineRoomRef.current && onlineRoomRef.current.roomCode !== roomCode) {
          return;
        }
        setVoiceRoster(participants);
        voiceManagerRef.current?.syncRoster(participants);
      },
      onVoiceSignal: (roomCode, fromPlayerId, signal) => {
        if (onlineRoomRef.current && onlineRoomRef.current.roomCode !== roomCode) {
          return;
        }
        void voiceManagerRef.current?.handleSignal(fromPlayerId, signal);
      },
      onChatHistory: (roomCode, messages) => {
        const curr = onlineRoomRef.current;
        if (!curr || curr.roomCode !== roomCode) {
          return;
        }
        if (
          !isOnlineRoomChatAvailable({
            status: curr.status,
            yourPlayerId: curr.yourPlayerId,
            removedFromOngoingGame: curr.removedFromOngoingGame,
            seats: curr.seats,
            gamePlayers: curr.gameState?.players ?? null,
          })
        ) {
          return;
        }
        setChatMessages(messages);
        setChatUnreadCount(0);
      },
      onChatMessage: (message) => {
        const curr = onlineRoomRef.current;
        if (!curr || curr.roomCode !== message.roomCode) {
          return;
        }
        if (
          !isOnlineRoomChatAvailable({
            status: curr.status,
            yourPlayerId: curr.yourPlayerId,
            removedFromOngoingGame: curr.removedFromOngoingGame,
            seats: curr.seats,
            gamePlayers: curr.gameState?.players ?? null,
          })
        ) {
          return;
        }
        setChatMessages((prev) => {
          if (prev.some((m) => m.id === message.id)) return prev;
          return [...prev, message].slice(-80);
        });
        const myId = curr.yourPlayerId;
        if (message.senderId === myId) {
          // Confirmed delivered — clear pending draft backup and signal auto-dismiss keyboard
          pendingChatDraftRef.current = null;
          setChatCooldownUntilMs(null);
          setLastConfirmedSendSeq((seq) => seq + 1);
        }
        const hidden =
          mutedChatIdsRef.current.has(message.senderId) ||
          blockedChatIdsRef.current.has(message.senderId);
        if (message.senderId !== myId && !hidden) {
          pushChatBubble(message);
          if (!chatOpenRef.current) {
            setChatUnreadCount((c) => c + 1);
          }
        }
      },
      onChatReportAck: ({ messageId }) => {
        setReportedChatMessageIds((prev) => {
          const next = new Set(prev);
          next.add(messageId);
          return next;
        });
        setChatFeedback({
          kind: 'success',
          text: 'Report submitted for safety review. Thank you.',
        });
      },
      onNotification: (note) => {
        pushToast(note.kind, note.message);
      },
      onError: (msg, code, retryAfterMs) => {
        if (code && code.startsWith('CHAT_')) {
          // Preserve unsent message text when server rejects (rate-limit, too long, etc.)
          if (pendingChatDraftRef.current) {
            const rejectedDraft = pendingChatDraftRef.current;
            pendingChatDraftRef.current = null;
            if (!chatDraftRef.current.trim()) {
              setChatDraft(rejectedDraft);
            }
          }
          if (code === 'CHAT_RATE_LIMITED' && typeof retryAfterMs === 'number' && retryAfterMs > 0) {
            setChatCooldownUntilMs(Date.now() + retryAfterMs);
          }
          setChatFeedback({ kind: 'error', text: msg });
          return;
        }
        exitPendingRef.current = false;
        clearLeaveFallback();
        setRestoringRoomCode(null);
        pushToast('error', msg);
        if (!onlineRoomRef.current) {
          setHomeError(msg);
        }
      },
      onSessionActiveElsewhere: ({ roomCode, message }) => {
        coordinator.releaseOwnership();
        setRestoringRoomCode(null);
        const meta = client.getStoredSessionMeta();
        setMultiTabConflict({
          mode: 'duplicate_detected',
          roomCode: roomCode || meta?.roomCode || '',
          fingerprint: meta?.fingerprint ?? '',
          message:
            message ||
            'This seat is already open in another tab or window. Choose whether to switch control here.',
        });
      },
      onSessionSuperseded: ({ roomCode, message }) => {
        coordinator.releaseOwnership();
        setRestoringRoomCode(null);
        setTableOverlay(null);
        const meta = client.getStoredSessionMeta();
        setMultiTabConflict({
          mode: 'superseded',
          roomCode: roomCode || onlineRoomRef.current?.roomCode || meta?.roomCode || '',
          fingerprint: meta?.fingerprint ?? '',
          message:
            message || 'Your seat was moved to another tab or window.',
        });
      },
      onLeftRoom: (reason, message) => {
        exitPendingRef.current = false;
        clearLeaveFallback();
        coordinator.releaseOwnership();
        setRestoringRoomCode(null);
        setMultiTabConflict(null);
        setTableOverlay(null);
        onlineRoomRef.current = null;
        setOnlineRoom(null);
        setRejoinableRoom(null);
        prevOnlinePhaseRef.current = null;
        prevOnlinePlaysRef.current = 0;
        if (reason === 'kicked') {
          const kickMsg = message ?? 'You were removed from the lobby by the host.';
          setHomeError(kickMsg);
          pushToast('warning', kickMsg);
        } else if (message) {
          pushToast('info', message);
        }
        setScreen('welcome');
      },
      onSessionExpired: (reason) => {
        exitPendingRef.current = false;
        clearLeaveFallback();
        coordinator.releaseOwnership();
        setRestoringRoomCode(null);
        setMultiTabConflict(null);
        setTableOverlay(null);
        const wasInRoom = onlineRoomRef.current !== null;
        onlineRoomRef.current = null;
        setOnlineRoom(null);
        setRejoinableRoom(null);
        prevOnlinePhaseRef.current = null;
        prevOnlinePlaysRef.current = 0;
        setHomeError(reason);
        if (wasInRoom) {
          pushToast('warning', reason);
        }
        setScreen('welcome');
      },
      onRoomClosed: (reason) => {
        exitPendingRef.current = false;
        clearLeaveFallback();
        coordinator.releaseOwnership();
        setRestoringRoomCode(null);
        setMultiTabConflict(null);
        setTableOverlay(null);
        onlineRoomRef.current = null;
        setOnlineRoom(null);
        setRejoinableRoom(null);
        prevOnlinePhaseRef.current = null;
        prevOnlinePlaysRef.current = 0;
        setHomeError(reason);
        pushToast('warning', reason);
        setScreen('welcome');
      },
      onNavigatedHome: (info) => {
        exitPendingRef.current = false;
        clearLeaveFallback();
        coordinator.releaseOwnership();
        setRestoringRoomCode(null);
        setMultiTabConflict(null);
        setTableOverlay(null);
        const currRoom = onlineRoomRef.current;
        const mySeat = currRoom?.seats.find((s) => s.playerId === currRoom.yourPlayerId);
        setRejoinableRoom({
          valid: true,
          roomCode: info.roomCode,
          tableName: info.tableName,
          capacity: info.capacity,
          seatCount: info.seatCount,
          status: info.status,
          playerId: currRoom?.yourPlayerId ?? '',
          playerName: mySeat?.name ?? settingsRef.current.playerName ?? 'Player',
          isHost: info.isHost,
          rematchActive: info.rematchActive,
        });
        onlineRoomRef.current = null;
        setOnlineRoom(null);
        prevOnlinePhaseRef.current = null;
        prevOnlinePlaysRef.current = 0;
        pushToast(
          'info',
          `Returned to Home. Your seat in Room ${info.roomCode} is reserved — tap Rejoin Room anytime.`
        );
        setScreen('welcome');
      },
      onConnectionChange: (status, info) => {
        setConnectionInfo(info ?? { status, attempt: 0 });
      },
    });

    mpClientRef.current = client;

    // Release only this tab's local ownership on refresh/close without revoking another tab's session
    const handleBeforeUnload = () => {
      coordinator.releaseOwnership();
      client.prepareForUnload();
    };
    window.addEventListener('beforeunload', handleBeforeUnload);

    // Safe multi-tab auto-restore after a browser refresh (unless opening a fresh invite link or public compliance page)
    // Normal launches ALWAYS stay on the home screen (never auto-redirect to the tutorial).
    const isOnPublicLegalPage = Boolean(parsePublicLegalRoute(window.location.pathname));
    const storedMeta =
      !initialInviteRef.current && !isOnPublicLegalPage ? client.getStoredSessionMeta() : null;
    if (storedMeta) {
      if (client.isAwayOnHomeFor(storedMeta.roomCode)) {
        // Player deliberately navigated to Home from results while reserving their seat:
        // keep them on Home and show the live Rejoin Room banner if their room is still valid.
        void client.checkStoredRejoinableRoom().then((summary) => {
          if (!cancelled) {
            setRejoinableRoom(summary);
          }
        });
      } else {
        setRestoringRoomCode(storedMeta.roomCode);
        coordinator.probeSession(storedMeta.fingerprint, 180).then((probe) => {
          if (cancelled) return;
          if (probe.activeElsewhere) {
            // Do NOT silently overwrite or disconnect the active tab — ask the user cleanly.
            setRestoringRoomCode(null);
            setMultiTabConflict({
              mode: 'duplicate_detected',
              roomCode: storedMeta.roomCode,
              fingerprint: storedMeta.fingerprint,
              message: `Room ${storedMeta.roomCode} is already active in another tab. Switching here will pause the other tab.`,
            });
            return;
          }
          coordinator.claimOwnership(storedMeta.fingerprint);
          // Desktop/mobile browsers keep rejectIfActive: true for multi-tab safety;
          // single-view Capacitor Android WebView reclaims its own half-open socket after Activity recreation.
          client.restoreSession({ rejectIfActive: !isCapacitorAndroidRuntime() });
        });
      }
    }

    return () => {
      cancelled = true;
      window.removeEventListener('beforeunload', handleBeforeUnload);
      clearLeaveFallback();
      clearTableEmojis();
      clearChatBubbles();
      coordinator.dispose();
      // Preserve stored session on unmount/reload and detach foreground lifecycle listeners cleanly
      client.dispose({ preserveStoredSession: true });
    };
  }, [pushToast, pushTableEmoji, clearTableEmojis, pushChatBubble, clearChatBubbles]);

  // Lifecycle-bound WebRTC voice chat manager: strictly active ONLY inside private online rooms
  const privateVoiceRoomKey =
    onlineRoom &&
    onlineRoom.visibility === 'private' &&
    onlineRoom.status !== 'closed'
      ? `${onlineRoom.roomCode}:${onlineRoom.yourPlayerId}`
      : null;

  useEffect(() => {
    if (!privateVoiceRoomKey) {
      voiceManagerRef.current?.dispose();
      voiceManagerRef.current = null;
      setVoiceSnapshot(null);
      setVoiceRoster([]);
      return;
    }

    const myPlayerId = privateVoiceRoomKey.split(':').slice(1).join(':');
    const manager = new VoiceChatManager({
      myPlayerId,
      sendVoiceState: (state) => {
        mpClientRef.current?.send({
          type: 'voice_state',
          enabled: state.enabled,
          micMuted: state.micMuted,
          speaking: state.speaking,
        });
      },
      sendVoiceSignal: (targetPlayerId, signal) => {
        mpClientRef.current?.send({
          type: 'voice_signal',
          targetPlayerId,
          signal,
        });
      },
      onSnapshotChange: (snapshot) => {
        setVoiceSnapshot(snapshot);
      },
    });
    voiceManagerRef.current = manager;
    if (voiceRosterRef.current.length > 0) {
      manager.syncRoster(voiceRosterRef.current);
    }

    return () => {
      manager.dispose();
      if (voiceManagerRef.current === manager) {
        voiceManagerRef.current = null;
      }
      setVoiceSnapshot(null);
      setVoiceRoster([]);
    };
  }, [privateVoiceRoomKey]);

  // Room Chat is strictly available ONLY during active online gameplay and finished-player
  // spectating when at least two non-removed, non-departed human players are present.
  const isOnlineChatEnabled = useMemo(
    () =>
      isOnlineRoomChatAvailable(
        onlineRoom
          ? {
              status: onlineRoom.status,
              yourPlayerId: onlineRoom.yourPlayerId,
              removedFromOngoingGame: onlineRoom.removedFromOngoingGame,
              seats: onlineRoom.seats,
              gamePlayers: onlineRoom.gameState?.players ?? null,
            }
          : null
      ),
    [onlineRoom]
  );

  const activeOnlineChatKey =
    onlineRoom && isOnlineChatEnabled
      ? `${onlineRoom.roomCode}:${onlineRoom.matchId ?? 'active'}`
      : null;

  useEffect(() => {
    setChatOpen(false);
    setChatUnreadCount(0);
    setChatFeedback(null);
    setChatCooldownUntilMs(null);
    setMutedChatPlayerIds(new Set());
    setReportedChatMessageIds(new Set());
    setLastConfirmedSendSeq(0);
    clearChatBubbles();
    pendingChatDraftRef.current = null;
    if (!activeOnlineChatKey) {
      setChatMessages([]);
      setChatDraft('');
    }
  }, [activeOnlineChatKey, clearChatBubbles]);

  const handleToggleChatMute = useCallback(
    (playerId: string, playerName: string) => {
      setMutedChatPlayerIds((prev) => {
        const next = new Set(prev);
        if (next.has(playerId)) {
          next.delete(playerId);
          setChatFeedback({ kind: 'success', text: `Unmuted ${playerName} for this room.` });
        } else {
          next.add(playerId);
          dismissChatBubbleForPlayer(playerId);
          setChatFeedback({ kind: 'success', text: `Muted ${playerName} for this room.` });
        }
        return next;
      });
    },
    [dismissChatBubbleForPlayer]
  );

  const handleToggleChatBlock = useCallback(
    (playerId: string, playerName: string) => {
      setBlockedChatPlayerIds((prev) => {
        const next = new Set(prev);
        if (next.has(playerId)) {
          next.delete(playerId);
          setChatFeedback({ kind: 'success', text: `Unblocked ${playerName}.` });
        } else {
          next.add(playerId);
          dismissChatBubbleForPlayer(playerId);
          setChatFeedback({
            kind: 'success',
            text: `Blocked ${playerName}. Their chat messages are hidden.`,
          });
        }
        try {
          window.localStorage.setItem(
            'last_donkey_blocked_chat_v1',
            JSON.stringify(Array.from(next).slice(-100))
          );
        } catch {
          // ignore storage errors
        }
        return next;
      });
    },
    [dismissChatBubbleForPlayer]
  );

  const activeRoomChatProps = useMemo(
    () => ({
      messages: chatMessages,
      unreadCount: chatUnreadCount,
      isOpen: chatOpen,
      onToggleOpen: () => {
        setChatOpen((prev) => {
          const next = !prev;
          if (next) {
            setChatUnreadCount(0);
          }
          return next;
        });
      },
      onClose: () => setChatOpen(false),
      draft: chatDraft,
      onDraftChange: setChatDraft,
      onSendMessage: (text: string, quickMessage?: boolean) => {
        setChatFeedback(null);
        const now = Date.now();
        if (chatCooldownUntilMs && chatCooldownUntilMs > now) {
          const waitSec = Math.max(1, Math.ceil((chatCooldownUntilMs - now) / 1000));
          setChatFeedback({
            kind: 'error',
            text: `You're sending messages too fast. Try again in ${waitSec}s.`,
          });
          return;
        }
        if (!quickMessage) {
          pendingChatDraftRef.current = text;
          setChatDraft('');
        }
        mpClientRef.current?.send({
          type: 'send_chat',
          text,
          ...(quickMessage ? { quickMessage: true } : {}),
        });
      },
      onReportMessage: (messageId: string, reason: string) => {
        setChatFeedback(null);
        mpClientRef.current?.send({
          type: 'report_chat_message',
          messageId,
          reason,
        });
      },
      mutedPlayerIds: mutedChatPlayerIds,
      blockedPlayerIds: blockedChatPlayerIds,
      reportedMessageIds: reportedChatMessageIds,
      onToggleMutePlayer: handleToggleChatMute,
      onToggleBlockPlayer: handleToggleChatBlock,
      cooldownUntilMs: chatCooldownUntilMs,
      feedback: chatFeedback,
      onDismissFeedback: () => setChatFeedback(null),
      incomingBubblesByPlayerId: chatBubblesByPlayerId,
      lastConfirmedSendSeq,
    }),
    [
      chatMessages,
      chatUnreadCount,
      chatOpen,
      chatDraft,
      chatCooldownUntilMs,
      mutedChatPlayerIds,
      blockedChatPlayerIds,
      reportedChatMessageIds,
      handleToggleChatMute,
      handleToggleChatBlock,
      chatFeedback,
      chatBubblesByPlayerId,
      lastConfirmedSendSeq,
    ]
  );

  const handleSendTableEmoji = useCallback(
    (emojiId: TableEmojiId, targetPlayerId: string | 'all') => {
      const now = Date.now();
      if (now < emojiCooldownUntilMs) return;
      setEmojiCooldownUntilMs(now + EMOJI_COOLDOWN_MS);

      const room = onlineRoomRef.current;
      if (room) {
        mpClientRef.current?.send({
          type: 'send_emoji',
          emojiId,
          targetPlayerId,
        });
        return;
      }

      const local = localGameRef.current;
      if (!local) return;
      const humanPlayers = local.players.filter((p) => p.type === 'human');
      const sender =
        (humanPlayers.length > 1
          ? local.players.find((p) => p.id === local.currentTurnPlayerId && p.type === 'human')
          : humanPlayers[0]) ??
        humanPlayers[0] ??
        local.players[0];
      if (!sender) return;
      const targetPlayer =
        targetPlayerId === 'all'
          ? null
          : local.players.find((p) => p.id === targetPlayerId) ?? null;

      pushTableEmoji({
        id: `local-emoji-${now}-${Math.random().toString(36).slice(2, 6)}`,
        roomCode: localLobby.roomCode,
        senderId: sender.id,
        senderName: sender.name,
        targetPlayerId: targetPlayer ? targetPlayer.id : 'all',
        targetName: targetPlayer ? targetPlayer.name : 'Everyone',
        emojiId,
        timestamp: now,
      });
    },
    [emojiCooldownUntilMs, localLobby.roomCode, pushTableEmoji]
  );

  const handlePushToggleEffect = useCallback((nextEnabled: boolean) => {
    if (nextEnabled) {
      const currentPerm = getNativePushPermissionStatus();
      setPushPermissionStatus(currentPerm);
      if (currentPerm === 'granted' || currentPerm === 'not_required') {
        requestNativeFcmToken();
      } else if (currentPerm === 'denied') {
        requestNativePushPermission();
      } else {
        requestNativePushPermission();
      }
    } else {
      void disablePushToken();
    }
  }, []);

  const updateSettings = useCallback(
    (next: AppSettings) => {
      const prevPush = settingsRef.current.pushNotificationsEnabled;
      setSettings(next);
      saveSettings(next);
      if (prevPush !== next.pushNotificationsEnabled) {
        handlePushToggleEffect(next.pushNotificationsEnabled);
      }
    },
    [handlePushToggleEffect]
  );

  const refreshNotifications = useCallback(async (showSpinner = false) => {
    if (showSpinner) {
      setNotificationsLoading(true);
      setNotificationsError(null);
    }
    const res = await fetchNotifications(50);
    if (res.ok) {
      setNotifications(res.notifications);
      setUnreadNotificationsCount(res.unreadCount);
      setNotificationsError(null);
    } else if (showSpinner) {
      setNotificationsError(res.error);
    }
    if (showSpinner) {
      setNotificationsLoading(false);
    }
  }, []);

  const handleOpenNotifications = useCallback(() => {
    setPushPermissionStatus(getNativePushPermissionStatus());
    setNotificationsOpen(true);
    void refreshNotifications(true);
  }, [refreshNotifications]);

  const handleMarkNotificationRead = useCallback(async (notificationId: string) => {
    setNotifications((prev) =>
      prev.map((n) => (n.id === notificationId ? { ...n, isRead: true } : n))
    );
    const updatedUnread = await markNotificationRead(notificationId);
    if (typeof updatedUnread === 'number') {
      setUnreadNotificationsCount(updatedUnread);
    } else {
      setUnreadNotificationsCount((prev) => Math.max(0, prev - 1));
    }
  }, []);

  const handleMarkAllNotificationsRead = useCallback(async () => {
    const ok = await markAllNotificationsRead();
    if (ok) {
      setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
      setUnreadNotificationsCount(0);
    }
  }, []);

  const handleTogglePushFromModal = useCallback(
    (nextEnabled: boolean) => {
      updateSettings({ ...settingsRef.current, pushNotificationsEnabled: nextEnabled });
    },
    [updateSettings]
  );

  // Sync Firebase Analytics & Crashlytics preferences whenever settings change
  useEffect(() => {
    if (publicLegalRoute !== null) return;
    syncFirebaseDiagnosticsPreferences({
      analyticsEnabled: settings.analyticsEnabled,
      crashReportsEnabled: settings.crashReportsEnabled,
    });
  }, [publicLegalRoute, settings.analyticsEnabled, settings.crashReportsEnabled]);

  // Track non-blocking Firebase Analytics screen views safely on native Android
  useEffect(() => {
    if (publicLegalRoute !== null) return;
    trackFirebaseEvent('screen_view', { screen_name: screen }, settings.analyticsEnabled);
  }, [publicLegalRoute, screen, settings.analyticsEnabled]);

  // Fetch initial notifications after profile hydration (never blocks or interrupts gameplay)
  const profilePlayerId = profileData?.profile.playerId ?? null;
  useEffect(() => {
    if (publicLegalRoute !== null || !profilePlayerId) return;
    void refreshNotifications(false);
  }, [publicLegalRoute, profilePlayerId, refreshNotifications]);

  // Native Firebase FCM token, notification permission, silent foreground alert, and Remote Config listeners
  useEffect(() => {
    if (publicLegalRoute !== null) return;
    requestNativeRemoteConfigFetch();

    const onPushPermission = (event: Event) => {
      const detail = (event as CustomEvent<{ granted?: boolean; status?: string }>).detail;
      const nextStatus =
        detail?.granted === true
          ? 'granted'
          : detail?.status === 'not_required'
            ? 'not_required'
            : 'denied';
      setPushPermissionStatus(nextStatus);
      if (detail?.granted === true && settingsRef.current.pushNotificationsEnabled) {
        requestNativeFcmToken();
      }
    };

    const onFcmToken = (event: Event) => {
      const detail = (event as CustomEvent<{ token?: string }>).detail;
      const token = typeof detail?.token === 'string' ? detail.token.trim() : '';
      if (!token || !settingsRef.current.pushNotificationsEnabled) return;
      void registerPushToken(token, 'android');
    };

    const onForegroundNotification = () => {
      // Silently refresh unread badge count; never interrupt active gameplay, timers, or chat
      void refreshNotifications(false);
    };

    const onRemoteConfig = (event: Event) => {
      const detail = (event as CustomEvent<unknown>).detail;
      setRemoteConfig(parseNativeRemoteConfigDetail(detail));
    };

    const onOpenNotifications = () => {
      // Never interrupt an active gameplay table when opening from a notification tap.
      if (screenRef.current === 'table') {
        void refreshNotifications(false);
        return;
      }
      setPushPermissionStatus(getNativePushPermissionStatus());
      setNotificationsOpen(true);
      void refreshNotifications(true);
    };

    window.addEventListener('lastdonkey:native-push-permission', onPushPermission);
    window.addEventListener('lastdonkey:native-fcm-token', onFcmToken);
    window.addEventListener('lastdonkey:native-foreground-notification', onForegroundNotification);
    window.addEventListener('lastdonkey:native-remote-config', onRemoteConfig);
    window.addEventListener('lastdonkey:native-open-notifications', onOpenNotifications);
    return () => {
      window.removeEventListener('lastdonkey:native-push-permission', onPushPermission);
      window.removeEventListener('lastdonkey:native-fcm-token', onFcmToken);
      window.removeEventListener('lastdonkey:native-foreground-notification', onForegroundNotification);
      window.removeEventListener('lastdonkey:native-remote-config', onRemoteConfig);
      window.removeEventListener('lastdonkey:native-open-notifications', onOpenNotifications);
    };
  }, [publicLegalRoute, refreshNotifications]);

  // Complete same-tab Google OAuth redirect fallback (used when Brave/Safari blocks popups or clears window.opener)
  useEffect(() => {
    let params: URLSearchParams;
    try {
      params = new URLSearchParams(window.location.search);
    } catch {
      return;
    }
    const authStatus = params.get('google_auth');
    if (!authStatus) return;

    const authError = params.get('message');
    try {
      params.delete('google_auth');
      params.delete('message');
      const remaining = params.toString();
      const nextUrl = `${window.location.pathname}${remaining ? `?${remaining}` : ''}${window.location.hash}`;
      window.history.replaceState(null, '', nextUrl);
    } catch {
      // ignore history errors
    }

    if (authStatus === 'error') {
      pushToast('error', authError || 'Google Sign-In could not be completed. Please try again.');
      return;
    }

    if (authStatus === 'complete' || authStatus === 'link_required') {
      let cancelled = false;
      void completeGoogleRedirectSignIn().then((res) => {
        if (cancelled) return;
        if (res.ok) {
          setProfileData(res.data);
          updateSettings({
            ...settingsRef.current,
            playerName: res.data.profile.nickname,
            selectedAvatarId: res.data.profile.avatarId,
            customAvatarUrl: res.data.profile.customAvatarUrl ?? settingsRef.current.customAvatarUrl,
          });
          pushToast('success', `Signed in with Google as ${res.data.profile.nickname}.`);
        } else if ('linkRequired' in res && res.linkRequired) {
          setPendingAccountLink(res.challenge);
        } else {
          pushToast(
            'error',
            res.error || 'Could not complete Google Sign-In. Please try signing in again.'
          );
        }
      });
      return () => {
        cancelled = true;
      };
    }
  }, [pushToast, updateSettings]);

  // Automatically initialize or hydrate the server-backed guest profile on mount
  // (skipped while viewing standalone public compliance pages like /delete-account or /privacy)
  useEffect(() => {
    if (publicLegalRoute !== null) return;
    let active = true;
    void ensureGuestProfile({
      nickname: settingsRef.current.playerName || undefined,
      avatarId: settingsRef.current.selectedAvatarId || undefined,
    }).then((res) => {
      if (!active || !res.ok) return;
      setProfileData(res.data);
      if (res.recoveryCode) setProfileRecoveryCode(res.recoveryCode);
      // If user has no local avatar/name yet, adopt the server-persisted profile defaults
      const curr = settingsRef.current;
      const shouldAdoptName =
        !curr.playerName.trim() &&
        Boolean(res.data.profile.nickname) &&
        res.data.profile.nickname.trim().toLowerCase() !== 'guest player';
      const shouldAdoptAvatar = !curr.selectedAvatarId && Boolean(res.data.profile.avatarId);
      const shouldAdoptCustomAvatar =
        !curr.customAvatarUrl && Boolean(res.data.profile.customAvatarUrl);
      if (shouldAdoptName || shouldAdoptAvatar || shouldAdoptCustomAvatar) {
        updateSettings({
          ...curr,
          playerName: shouldAdoptName ? res.data.profile.nickname : curr.playerName,
          selectedAvatarId: shouldAdoptAvatar ? res.data.profile.avatarId : curr.selectedAvatarId,
          customAvatarUrl: shouldAdoptCustomAvatar
            ? (res.data.profile.customAvatarUrl ?? '')
            : curr.customAvatarUrl,
        });
      }
    });
    return () => {
      active = false;
    };
  }, [publicLegalRoute, updateSettings]);

  // Listen for native Google Play In-App Update events and app resume notifications on Android.
  useEffect(() => {
    if (publicLegalRoute !== null) return;
    const onNativeUpdate = (event: Event) => {
      const detail = (event as CustomEvent<NativePlayUpdateEvent>).detail;
      if (detail && typeof detail.status === 'string') {
        setNativeUpdateStatus(detail.status);
      }
    };
    const onAppResume = () => {
      setUpdateCheckTick((prev) => prev + 1);
    };
    window.addEventListener('lastdonkey:native-update', onNativeUpdate);
    window.addEventListener('lastdonkey:app-resume', onAppResume);
    return () => {
      window.removeEventListener('lastdonkey:native-update', onNativeUpdate);
      window.removeEventListener('lastdonkey:app-resume', onAppResume);
    };
  }, [publicLegalRoute]);

  const isVoiceSessionActive = Boolean(
    voiceSnapshot && (voiceSnapshot.joined || voiceSnapshot.joining)
  );

  const updateSafetyContext = useMemo(
    () => ({
      isHomeScreen: screen === 'welcome',
      showStartupSplash,
      isRestoringSession: Boolean(restoringRoomCode),
      hasActiveOnlineRoom: Boolean(onlineRoom),
      hasActiveLocalGame: Boolean(localGame),
      hasIncomingInvite: Boolean(incomingInvite),
      hasRejoinableRoom: Boolean(rejoinableRoom),
      isVoiceActive: isVoiceSessionActive,
    }),
    [
      screen,
      showStartupSplash,
      restoringRoomCode,
      onlineRoom,
      localGame,
      incomingInvite,
      rejoinableRoom,
      isVoiceSessionActive,
    ]
  );

  // Check native Android version & server-controlled release policy ONLY when safely on Home.
  // Never runs for normal desktop/mobile web browsers and never blocks offline startup.
  useEffect(() => {
    if (publicLegalRoute !== null) return;
    if (!isSafeToShowUpdatePrompt(updateSafetyContext)) return;
    const isAndroidNative =
      isCapacitorAndroidRuntime() || isNativePlayUpdateBridgeSupported();
    if (!isAndroidNative) return;

    let cancelled = false;
    void (async () => {
      const [versionInfo, policy] = await Promise.all([
        resolveAppVersionInfo(),
        fetchAppUpdatePolicy(),
      ]);
      if (cancelled) return;
      setNativeVersionInfo(versionInfo);
      if (policy) {
        setAndroidUpdatePolicy(policy);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [publicLegalRoute, screen, showStartupSplash, updateCheckTick, updateSafetyContext]);

  const nativePlaySupported = isNativePlayUpdateBridgeSupported();
  const updateEvaluation = useMemo(
    () =>
      evaluateAndroidUpdate({
        isAndroidNative:
          nativeVersionInfo?.platform === 'android' || isNativePlayUpdateBridgeSupported(),
        installedVersionName: nativeVersionInfo?.androidVersionName ?? null,
        installedVersionCodeRaw: nativeVersionInfo?.androidVersionCode ?? null,
        policy: androidUpdatePolicy,
        safety: updateSafetyContext,
        dismissedRecord: updateDismissRecord,
        nativePlaySupported,
        nativeStatus: nativeUpdateStatus,
      }),
    [
      nativeVersionInfo,
      androidUpdatePolicy,
      updateSafetyContext,
      updateDismissRecord,
      nativePlaySupported,
      nativeUpdateStatus,
    ]
  );

  // Prefer the official Google Play In-App Updates flow on v1.6+ APKs before any web popup.
  useEffect(() => {
    if (!updateEvaluation.shouldAttemptNativePlayFlow || !androidUpdatePolicy) return;
    const attemptKey = `${androidUpdatePolicy.latestVersionCode}:${androidUpdatePolicy.minSupportedVersionCode}:${updateCheckTick}`;
    if (nativeUpdateAttemptedKeyRef.current === attemptKey) return;
    nativeUpdateAttemptedKeyRef.current = attemptKey;
    const started = triggerNativePlayUpdateCheck({
      allowImmediate: updateEvaluation.isCriticalImmediate,
      minSupportedVersionCode: androidUpdatePolicy.minSupportedVersionCode,
      latestVersionCode: androidUpdatePolicy.latestVersionCode,
    });
    if (!started) {
      setNativeUpdateStatus('unsupported');
    }
  }, [updateEvaluation, androidUpdatePolicy, updateCheckTick]);

  const handleUpdateModalPrimary = useCallback(() => {
    if (updateEvaluation.mode === 'native-downloaded') {
      const invoked = triggerNativeFlexibleUpdateInstall();
      if (!invoked) {
        openOfficialPlayStoreListing(updateEvaluation.playStoreUrl);
      }
      return;
    }
    openOfficialPlayStoreListing(updateEvaluation.playStoreUrl);
  }, [updateEvaluation]);

  const handleUpdateModalLater = useCallback(() => {
    if (updateEvaluation.availableVersionCode !== null) {
      const next = markUpdateDismissed(updateEvaluation.availableVersionCode);
      setUpdateDismissRecord(next);
    }
  }, [updateEvaluation]);

  const syncProfileIdentity = useCallback(
    (updates: { nickname?: string; avatarId?: string; customAvatarUrl?: string | null }) => {
      if (!updates.nickname && !updates.avatarId && updates.customAvatarUrl === undefined) return;
      void updateMyProfile(updates).then((res) => {
        if (res.ok) {
          setProfileData((prev) => (prev ? { ...prev, profile: res.profile } : prev));
          if (updates.customAvatarUrl !== undefined) {
            const nextUrl = res.profile.customAvatarUrl ?? '';
            if (settingsRef.current.customAvatarUrl !== nextUrl) {
              updateSettings({
                ...settingsRef.current,
                customAvatarUrl: nextUrl,
              });
            }
          }
        }
      });
    },
    [updateSettings]
  );

  // Keep background music strictly independent of SFX, timer ticks, and voice chat.
  // Plays softly during live gameplay across all 4 modes when enabled, ducks during voice chat,
  // and automatically pauses when the app goes into the background.
  useEffect(() => {
    setBackgroundMusicVolume(settings.musicVolume);
  }, [settings.musicVolume]);

  useEffect(() => {
    setBackgroundMusicDucked(isVoiceSessionActive);
  }, [isVoiceSessionActive]);

  useEffect(() => {
    setBackgroundMusicEnabled(settings.musicEnabled && screen === 'table');
  }, [settings.musicEnabled, screen]);

  useEffect(() => {
    return () => {
      disposeBackgroundMusic();
    };
  }, []);

  const openRulesFrom = (from: AppScreen) => {
    if (from === 'table') {
      setOverlayNowMs(Date.now());
      setTableOverlay('rules');
      return;
    }
    setReturnScreen(from);
    setScreen('rules');
  };

  const openSettingsFrom = (from: AppScreen) => {
    if (from === 'table') {
      setOverlayNowMs(Date.now());
      setTableOverlay('settings');
      return;
    }
    setReturnScreen(from);
    setScreen('settings');
  };

  // Live countdown ticker while Rules or Settings overlay is open above an active table
  useEffect(() => {
    if (screen !== 'table' || !tableOverlay) return;
    setOverlayNowMs(Date.now());
    const id = window.setInterval(() => setOverlayNowMs(Date.now()), 250);
    return () => window.clearInterval(id);
  }, [screen, tableOverlay]);

  // Escape key closes Rules / Settings overlay above the active table
  useEffect(() => {
    if (screen !== 'table' || !tableOverlay) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setTableOverlay(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [screen, tableOverlay]);

  // =========================================================================
  // LOCAL OFFLINE PRACTICE / PASS-AND-PLAY ACTIONS
  // =========================================================================
  const startLocalMatch = useCallback(
    (
      config: LocalLobbyConfig,
      options?: { isRematch?: boolean; previousSeatOrder?: readonly string[] }
    ) => {
      const validation = validateLocalLobbyConfig(config);
      if (!validation.ok) {
        pushToast('error', validation.error);
        return;
      }
      const safeConfig = validation.config;
      setOnlineRoom(null);
      setDepartedSafeSnapshot(null);
      setTableOverlay(null);
      setLocalTurnDeadlineAt(null);
      setPracticeEndedEarly(false);
      setLocalLobby(safeConfig);
      updateSettings({ ...settingsRef.current, defaultDifficulty: safeConfig.difficulty });
      const playersWithCustomAvatar = safeConfig.players.map((p, idx) =>
        idx === 0 && p.type === 'human' && !p.customAvatarUrl && settingsRef.current.customAvatarUrl
          ? { ...p, customAvatarUrl: settingsRef.current.customAvatarUrl }
          : p
      );
      const playersForMatch = options?.isRematch
        ? randomizeRematchSeatingOrder(
            playersWithCustomAvatar,
            (p) => p.id,
            options.previousSeatOrder,
            createUnbiasedRng()
          )
        : playersWithCustomAvatar;
      const fresh = createInitialGameState(playersForMatch, {
        difficulty: safeConfig.difficulty,
      });
      const newMatchId =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `prac_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
      localMatchMetaRef.current = {
        matchId: newMatchId,
        startedAt: Date.now(),
        submitted: false,
      };
      trickFeedbackGateRef.current.reset(newMatchId);
      setLocalGameId(newMatchId);
      setLocalGame(fresh);
      setScreen('table');
      playDealSound(settingsRef.current.soundEnabled);
      trackFirebaseEvent(
        'game_start',
        {
          mode: safeConfig.mode,
          player_count: safeConfig.players.length,
          difficulty: safeConfig.difficulty,
        },
        settingsRef.current.analyticsEnabled
      );
    },
    [pushToast, updateSettings]
  );

  const handleFinishPracticeEarly = useCallback(() => {
    if (onlineRoom || localLobby.mode !== 'bots' || !localGame) return;
    if (localGame.phase === 'finished') return;
    const humanSeat = localGame.players.find((p) => p.type === 'human');
    if (
      !humanSeat ||
      !humanSeat.finished ||
      humanSeat.finishOrder === null ||
      humanSeat.hand.length > 0
    ) {
      return;
    }

    // Auto-resolve remaining bots using real Last Donkey rules so one bot legitimately becomes Donkey
    const resolved = resolveRemainingBotMatch(localGame);
    if (resolved.ok) {
      localGameRef.current = resolved.state;
      setLocalGame(resolved.state);
      setPracticeEndedEarly(false);
      setScreen('results');
      playGameOverSound(settingsRef.current.soundEnabled);
      return;
    }

    // Fallback safety if resolution failed unexpectedly
    setPracticeEndedEarly(true);
    setScreen('results');
    playTrickSuccessSound(settingsRef.current.soundEnabled);
  }, [onlineRoom, localLobby.mode, localGame]);

  const handleLocalPlayCard = useCallback((playerId: string, cardId: string) => {
    setLocalGame((prev) => {
      if (!prev || prev.phase !== 'playing') return prev;
      const res = playCard(prev, playerId, cardId, { isAutoPlay: false });
      if (!res.ok) return prev;
      const soundOn = settingsRef.current.soundEnabled;
      const vibrationOn = settingsRef.current.vibrationEnabled;
      const gameId = localMatchMetaRef.current?.matchId ?? 'local';
      const next = res.state;
      if (next.phase === 'finished') playGameOverSound(soundOn);
      else if (next.phase === 'trick_result' && next.lastOutcome) {
        const trickId = buildTrickEventId(gameId, next.lastOutcome);
        if (trickFeedbackGateRef.current.consume(gameId, trickId)) {
          if (next.lastOutcome.type === 'success') playTrickSuccessSound(soundOn);
          else {
            playTrickFailedSound(soundOn);
            triggerRangVapasHaptic(vibrationOn);
          }
        }
      } else {
        playCardSound(soundOn);
      }
      return next;
    });
  }, []);

  const handleLocalMissedTurn = useCallback(
    (playerId: string) => {
      setLocalGame((prev) => {
        if (!prev || prev.phase !== 'playing') return prev;
        const player = prev.players.find((p) => p.id === playerId);
        const res = handleMissedTurn(prev, playerId);
        if (!res.ok) return prev;

        const soundOn = settingsRef.current.soundEnabled;
        if (res.action === 'auto_played' && res.autoPlayedCard) {
          pushToast(
            'warning',
            `Time’s up (${res.missedCount}/3) — auto-played ${formatCard(res.autoPlayedCard)} for ${player?.name ?? 'Player'}.`
          );
        } else if (res.action === 'removed_and_redistributed') {
          pushToast(
            'error',
            `${player?.name ?? 'Player'} was removed after 3 missed turns. Cards redistributed clockwise.`
          );
        }

        const next = res.state;
        const vibrationOn = settingsRef.current.vibrationEnabled;
        const gameId = localMatchMetaRef.current?.matchId ?? 'local';
        if (next.phase === 'finished') playGameOverSound(soundOn);
        else if (next.phase === 'trick_result' && next.lastOutcome) {
          const trickId = buildTrickEventId(gameId, next.lastOutcome);
          if (trickFeedbackGateRef.current.consume(gameId, trickId)) {
            if (next.lastOutcome.type === 'success') playTrickSuccessSound(soundOn);
            else {
              playTrickFailedSound(soundOn);
              triggerRangVapasHaptic(vibrationOn);
            }
          }
        } else {
          playCardSound(soundOn);
        }
        return next;
      });
    },
    [pushToast]
  );

  const handleLocalVoluntaryExit = useCallback(
    (exitingPlayerId?: string) => {
      const current = localGameRef.current;
      if (!current) {
        setScreen('lobby');
        return;
      }

      const humanCount = current.players.filter((p) => p.type === 'human').length;
      const isPassAndPlay = humanCount > 1;
      const result = executeLocalVoluntaryExit(current, exitingPlayerId, { isPassAndPlay });

      if (!result.ok) {
        pushToast('warning', result.error);
        return;
      }

      // Synchronously update ref so rapid duplicate clicks cannot re-run redistribution
      localGameRef.current = result.nextState;
      setLocalGame(result.nextState);

      if (result.shouldLeaveToLobby) {
        setTableOverlay(null);
        setLocalTurnDeadlineAt(null);
        setScreen('lobby');
      } else if (result.nextState?.phase === 'finished') {
        playGameOverSound(settingsRef.current.soundEnabled);
      }

      if (result.toast) {
        pushToast(result.toast.kind, result.toast.message);
      }
    },
    [pushToast]
  );

  const handleLocalContinueTrick = useCallback(() => {
    setLocalTrickResolutionEndsAt(null);
    setLocalGame((prev) => {
      if (!prev || prev.phase !== 'trick_result') return prev;
      return continueAfterTrick(prev);
    });
  }, []);

  // Local difficulty-aware bots automation (strictly using sanitized BotPublicObservation)
  useEffect(() => {
    if (onlineRoom || screen !== 'table' || !localGame || localGame.phase !== 'playing') return;
    const turnId = localGame.currentTurnPlayerId;
    if (!turnId) return;
    const current = localGame.players.find((p) => p.id === turnId);
    if (!current || current.type !== 'bot') return;

    const timer = window.setTimeout(() => {
      setLocalGame((prev) => {
        if (!prev || prev.phase !== 'playing' || prev.currentTurnPlayerId !== current.id) {
          return prev;
        }
        const card =
          chooseBotCard(prev, current.id, prev.difficulty) ??
          chooseRandomLegalCard(prev, current.id);
        if (!card) return prev;
        const res = playCard(prev, current.id, card.id, { isAutoPlay: true });
        if (!res.ok) return prev;
        const soundOn = settingsRef.current.soundEnabled;
        const vibrationOn = settingsRef.current.vibrationEnabled;
        const gameId = localMatchMetaRef.current?.matchId ?? 'local';
        const next = res.state;
        if (next.phase === 'finished') playGameOverSound(soundOn);
        else if (next.phase === 'trick_result' && next.lastOutcome) {
          const trickId = buildTrickEventId(gameId, next.lastOutcome);
          if (trickFeedbackGateRef.current.consume(gameId, trickId)) {
            if (next.lastOutcome.type === 'success') playTrickSuccessSound(soundOn);
            else {
              playTrickFailedSound(soundOn);
              triggerRangVapasHaptic(vibrationOn);
            }
          }
        } else {
          playCardSound(soundOn);
        }
        return next;
      });
    }, getBotDelayMs(settings.gameSpeed));

    return () => window.clearTimeout(timer);
  }, [onlineRoom, screen, localGame, localGameId, settings.gameSpeed]);

  // Local auto-advance after trick countdown (respects Fast / Normal / Relaxed game speed)
  const localTrickDurationMs = getTrickAutoAdvanceMs(
    settings.gameSpeed,
    localGame?.lastOutcome?.type === 'failed'
  );
  const localTrickNumber = localGame?.currentTrick.trickNumber ?? 0;
  const localGamePhase = localGame?.phase ?? null;

  useEffect(() => {
    if (
      onlineRoom ||
      screen !== 'table' ||
      localGamePhase !== 'trick_result' ||
      !settings.autoAdvanceTricks
    ) {
      setLocalTrickResolutionEndsAt(null);
      return;
    }
    const endsAt = Date.now() + localTrickDurationMs;
    setLocalTrickResolutionEndsAt(endsAt);
    const timer = window.setTimeout(handleLocalContinueTrick, localTrickDurationMs);
    return () => {
      window.clearTimeout(timer);
      setLocalTrickResolutionEndsAt(null);
    };
  }, [
    onlineRoom,
    screen,
    localGameId,
    localGamePhase,
    localTrickNumber,
    settings.autoAdvanceTricks,
    localTrickDurationMs,
    handleLocalContinueTrick,
  ]);

  // Persist completed Practice vs Bots matches idempotently to Profile Game History (separate from Online stats)
  useEffect(() => {
    if (onlineRoom || localLobby.mode !== 'bots' || !localGame || localGame.phase !== 'finished') {
      return;
    }
    const meta = localMatchMetaRef.current;
    if (!meta || meta.submitted) return;
    const humanSeat = localGame.players.find((p) => p.type === 'human');
    if (!humanSeat) return;
    meta.submitted = true;

    const donkey = localGame.donkeyPlayerId
      ? localGame.players.find((p) => p.id === localGame.donkeyPlayerId) ?? null
      : null;

    void submitPracticeMatch({
      matchId: meta.matchId,
      difficulty: localGame.difficulty,
      playerCount: localGame.players.length,
      yourSeatPlayerId: humanSeat.id,
      yourDisplayName: humanSeat.name,
      yourAvatarId: humanSeat.avatarId ?? humanSeat.botAvatarId ?? null,
      yourFinishOrder: humanSeat.finishOrder,
      yourIsDonkey: localGame.donkeyPlayerId === humanSeat.id,
      yourRemoved: humanSeat.removed,
      donkeySeatPlayerId: donkey ? donkey.id : null,
      donkeyName: donkey ? donkey.name : null,
      endReason: localGame.endReason,
      tricksPlayed: localGame.trickHistory.length,
      standings: localGame.players.map((p) => ({
        seatPlayerId: p.id,
        name: p.name,
        type: p.type,
        avatarId: p.avatarId ?? p.botAvatarId,
        avatarColor: p.avatarColor,
        finishOrder: p.finishOrder,
        isDonkey: localGame.donkeyPlayerId === p.id,
        removed: p.removed,
        departedSafe: false,
        cardCount: p.hand.length,
      })),
      startedAt: meta.startedAt,
      completedAt: Date.now(),
    });
    trackFirebaseEvent(
      'game_complete',
      {
        mode: 'bots',
        player_count: localGame.players.length,
        difficulty: localGame.difficulty,
        is_donkey: localGame.donkeyPlayerId === humanSeat.id,
      },
      settingsRef.current.analyticsEnabled
    );
  }, [onlineRoom, localLobby.mode, localGame]);

  // Local transition to results screen
  useEffect(() => {
    if (onlineRoom || screen !== 'table' || !localGame || localGame.phase !== 'finished') return;
    const timer = window.setTimeout(() => {
      setTableOverlay(null);
      setPracticeEndedEarly(false);
      setScreen('results');
    }, 650);
    return () => window.clearTimeout(timer);
  }, [onlineRoom, screen, localGame]);

  // =========================================================================
  // ONLINE MULTIPLAYER ACTIONS
  // =========================================================================
  const leaveOnlineCompletely = () => {
    const client = mpClientRef.current;
    setRejoinableRoom(null);
    if (!client || !client.isConnected()) {
      // Offline / already disconnected in lobby or results — clean up locally
      exitPendingRef.current = false;
      client?.disconnect();
      onlineRoomRef.current = null;
      setOnlineRoom(null);
      prevOnlinePhaseRef.current = null;
      prevOnlinePlaysRef.current = 0;
      setScreen('welcome');
      return;
    }
    if (exitPendingRef.current) return;
    exitPendingRef.current = true;
    client.send({ type: 'leave_room' });

    // Safety fallback only if server cannot reply (e.g., sudden network loss)
    if (leaveFallbackTimerRef.current !== null) {
      window.clearTimeout(leaveFallbackTimerRef.current);
    }
    leaveFallbackTimerRef.current = window.setTimeout(() => {
      if (!exitPendingRef.current) return;
      exitPendingRef.current = false;
      client.disconnect();
      onlineRoomRef.current = null;
      setOnlineRoom(null);
      prevOnlinePhaseRef.current = null;
      prevOnlinePlaysRef.current = 0;
      setScreen('welcome');
    }, 4000);
  };

  const navigateHomeFromOnlineResults = () => {
    const client = mpClientRef.current;
    const room = onlineRoomRef.current;
    if (!client || !room) {
      setScreen('welcome');
      return;
    }
    if (!client.isConnected()) {
      // Preserve stored session so the player can still tap Rejoin Room once connection returns
      client.markAwayOnHome(room.roomCode);
      client.disconnect({ preserveStoredSession: true });
      const mySeat = room.seats.find((s) => s.playerId === room.yourPlayerId);
      setRejoinableRoom({
        valid: true,
        roomCode: room.roomCode,
        tableName: room.tableName,
        capacity: room.capacity,
        seatCount: room.seats.length,
        status: room.status,
        playerId: room.yourPlayerId,
        playerName: mySeat?.name ?? settingsRef.current.playerName ?? 'Player',
        isHost: room.hostPlayerId === room.yourPlayerId || room.suspendedHostId === room.yourPlayerId,
        rematchActive: Boolean(room.rematch),
      });
      onlineRoomRef.current = null;
      setOnlineRoom(null);
      setScreen('welcome');
      return;
    }
    if (exitPendingRef.current) return;
    exitPendingRef.current = true;
    client.send({ type: 'navigate_home' });

    // Safety fallback if socket drops while waiting for navigated_home ack
    if (leaveFallbackTimerRef.current !== null) {
      window.clearTimeout(leaveFallbackTimerRef.current);
    }
    leaveFallbackTimerRef.current = window.setTimeout(() => {
      if (!exitPendingRef.current) return;
      exitPendingRef.current = false;
      const latestRoom = onlineRoomRef.current ?? room;
      client.markAwayOnHome(latestRoom.roomCode);
      client.disconnect({ preserveStoredSession: true });
      const mySeat = latestRoom.seats.find((s) => s.playerId === latestRoom.yourPlayerId);
      setRejoinableRoom({
        valid: true,
        roomCode: latestRoom.roomCode,
        tableName: latestRoom.tableName,
        capacity: latestRoom.capacity,
        seatCount: latestRoom.seats.length,
        status: latestRoom.status,
        playerId: latestRoom.yourPlayerId,
        playerName: mySeat?.name ?? settingsRef.current.playerName ?? 'Player',
        isHost:
          latestRoom.hostPlayerId === latestRoom.yourPlayerId ||
          latestRoom.suspendedHostId === latestRoom.yourPlayerId,
        rematchActive: Boolean(latestRoom.rematch),
      });
      onlineRoomRef.current = null;
      setOnlineRoom(null);
      setScreen('welcome');
    }, 3500);
  };

  const handleRejoinPreviousRoom = () => {
    const client = mpClientRef.current;
    if (!client) return;
    const code = rejoinableRoom?.roomCode ?? client.getStoredSessionMeta()?.roomCode ?? '';
    client.clearAwayOnHome();
    setRejoinableRoom(null);
    if (code) {
      setRestoringRoomCode(code);
    }
    const meta = client.getStoredSessionMeta();
    if (meta && tabCoordinatorRef.current) {
      tabCoordinatorRef.current.claimOwnership(meta.fingerprint);
    }
    const started = client.restoreSession({ rejectIfActive: false });
    if (!started) {
      setRestoringRoomCode(null);
      setHomeError('Your previous room session is no longer available.');
    }
  };

  const handleLeaveRejoinableRoom = async () => {
    const client = mpClientRef.current;
    const code = rejoinableRoom?.roomCode;
    setRejoinableRoom(null);
    if (client) {
      await client.leaveStoredSessionPermanently();
    }
    if (code) {
      pushToast('info', `You permanently left Room ${code}.`);
    }
  };

  const requestOnlineVoluntaryExit = () => {
    const client = mpClientRef.current;
    if (!client || !client.isConnected()) {
      pushToast('warning', 'Reconnecting to server — please wait before exiting.');
      return;
    }
    if (exitPendingRef.current) return;
    exitPendingRef.current = true;
    // Wait strictly for server acknowledgement ('left_room') before disconnecting or navigating away
    client.send({ type: 'voluntary_exit' });
  };

  const requestOnlineFinishGame = () => {
    const client = mpClientRef.current;
    if (!client || !client.isConnected()) {
      pushToast('warning', 'Reconnecting to server — please wait before finishing.');
      return;
    }
    if (exitPendingRef.current) return;
    exitPendingRef.current = true;
    client.send({ type: 'finish_game' });
  };

  const handleTakeOverInThisTab = () => {
    const client = mpClientRef.current;
    const coordinator = tabCoordinatorRef.current;
    if (!client) return;
    const meta = client.getStoredSessionMeta();
    const fp = multiTabConflict?.fingerprint || meta?.fingerprint;
    const code = multiTabConflict?.roomCode || meta?.roomCode || '';
    if (fp && coordinator) {
      coordinator.claimOwnership(fp);
    }
    setMultiTabConflict(null);
    if (code) setRestoringRoomCode(code);
    const started = client.restoreSession({ rejectIfActive: false });
    if (!started) {
      setRestoringRoomCode(null);
      setHomeError('Your saved session is no longer available.');
      setScreen('welcome');
    }
  };

  const handleKeepSessionInOtherTab = () => {
    // Detach ONLY this tab locally without sending leave_room or revoking the other tab's session
    tabCoordinatorRef.current?.releaseOwnership();
    mpClientRef.current?.clearStoredSessionLocally();
    setMultiTabConflict(null);
    setRestoringRoomCode(null);
    setTableOverlay(null);
    onlineRoomRef.current = null;
    setOnlineRoom(null);
    prevOnlinePhaseRef.current = null;
    prevOnlinePlaysRef.current = 0;
    setScreen('welcome');
  };

  const handleRetryReconnect = () => {
    mpClientRef.current?.retryReconnectNow();
  };

  const handleReturnHomeFromDisconnect = () => {
    tabCoordinatorRef.current?.releaseOwnership();
    mpClientRef.current?.clearStoredSessionLocally();
    setRestoringRoomCode(null);
    setMultiTabConflict(null);
    setTableOverlay(null);
    onlineRoomRef.current = null;
    setOnlineRoom(null);
    prevOnlinePhaseRef.current = null;
    prevOnlinePlaysRef.current = 0;
    setScreen('welcome');
  };

  // Cancel any in-flight background auto-restore before starting a fresh local or online room
  const cancelPendingRestore = () => {
    if (!onlineRoomRef.current && (restoringRoomCode || mpClientRef.current?.hasStoredSession())) {
      tabCoordinatorRef.current?.releaseOwnership();
      mpClientRef.current?.clearStoredSessionLocally();
      setRestoringRoomCode(null);
      setMultiTabConflict(null);
      setRejoinableRoom(null);
    }
  };

  // Clear invite URL params once used
  const clearInviteParams = () => {
    setIncomingInvite(null);
    if (window.location.search || window.location.pathname !== '/') {
      window.history.replaceState({}, '', '/');
    }
  };

  // Global compact toast notifications + Multi-Tab Session Conflict Modal + PWA Offline Indicator
  const globalOverlays = (
    <>
      <OfflineIndicator />

      {/* Initial session restore bar on Welcome screen */}
      {screen === 'welcome' && restoringRoomCode && !multiTabConflict && (
        <div
          role="status"
          aria-live="polite"
          className="fixed inset-x-0 top-3 z-40 flex justify-center px-4 pointer-events-none"
        >
          <div className="pointer-events-auto max-w-md w-full skeuo-panel px-4 py-2.5 flex items-center justify-between gap-3 text-xs sm:text-sm font-semibold text-[#231D17] dark:text-[#F4F7FC]">
            <div className="flex items-center gap-2 min-w-0">
              <Loader2 className="w-4 h-4 text-[#165E3B] dark:text-[#34D399] animate-spin shrink-0" aria-hidden="true" />
              <span className="truncate">
                Reconnecting to room <span className="font-mono font-bold text-[#165E3B] dark:text-[#4ADE80]">{restoringRoomCode}</span>...
              </span>
            </div>
            <button
              type="button"
              onClick={handleKeepSessionInOtherTab}
              className="skeuo-btn-silver px-3 py-1 rounded-full text-xs font-bold text-[#231D17] dark:text-[#E6ECF7] shrink-0 cursor-pointer"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Multi-Tab Duplicate / Superseded Session Modal */}
      {multiTabConflict && (
        <div
          className="fixed inset-0 z-[60] bg-[#1A140E]/60 dark:bg-[#050811]/78 backdrop-blur-[3px] flex items-center justify-center safe-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="multitab-conflict-title"
        >
          <div className="w-full max-w-md max-h-[90dvh] overflow-y-auto skeuo-panel text-[#231D17] dark:text-[#F4F7FC] p-6">
            <div className="w-12 h-12 rounded-2xl skeuo-btn-brass flex items-center justify-center text-[#3A280A]">
              <Layers className="w-6 h-6" aria-hidden="true" />
            </div>
            <h2
              id="multitab-conflict-title"
              className="mt-4 font-display text-xl sm:text-2xl font-bold text-[#1B4930] dark:text-[#F4F7FC]"
            >
              {multiTabConflict.mode === 'duplicate_detected'
                ? 'Game Already Open in Another Tab'
                : 'Session Moved to Another Tab'}
            </h2>
            <p className="mt-2 text-sm text-[#5A4D3F] dark:text-[#A9B5C9] leading-relaxed">
              {multiTabConflict.message}
            </p>
            {multiTabConflict.roomCode && (
              <p className="mt-2 text-xs font-mono font-bold text-[#1E6B42] dark:text-[#4ADE80]">
                Room: {multiTabConflict.roomCode}
              </p>
            )}
            <p className="mt-2 text-xs text-[#6E6051] dark:text-[#8E9CB4] leading-relaxed">
              {multiTabConflict.mode === 'duplicate_detected'
                ? 'Leaving it open in the other tab will keep that game uninterrupted so you can start or join a different table here.'
                : 'Returning home will not affect your active seat in the other tab.'}
            </p>
            <div className="mt-6 flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={handleKeepSessionInOtherTab}
                className="min-h-[44px] px-4 py-2 rounded-xl skeuo-btn-ivory text-[#231D17] dark:text-[#EDF2F9] text-sm font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Home className="w-4 h-4" aria-hidden="true" />
                {multiTabConflict.mode === 'duplicate_detected'
                  ? 'Keep Active in Other Tab'
                  : 'Return Home'}
              </button>
              <button
                type="button"
                onClick={handleTakeOverInThisTab}
                className="min-h-[44px] px-5 py-2 rounded-xl skeuo-btn-emerald text-sm font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <RefreshCw className="w-4 h-4" aria-hidden="true" />
                {multiTabConflict.mode === 'duplicate_detected'
                  ? 'Switch to This Tab'
                  : 'Switch Back Here'}
              </button>
            </div>
          </div>
        </div>
      )}

      <ThemeSelectorModal
        open={themeModalOpen}
        activeTheme={theme}
        onSelectTheme={handleSelectTheme}
        onClose={() => setThemeModalOpen(false)}
      />

      <NotificationsModal
        open={notificationsOpen && screen !== 'table'}
        notifications={notifications}
        unreadCount={unreadNotificationsCount}
        loading={notificationsLoading}
        error={notificationsError}
        pushEnabled={settings.pushNotificationsEnabled}
        pushPermissionStatus={pushPermissionStatus}
        onTogglePush={handleTogglePushFromModal}
        onMarkRead={(id) => {
          void handleMarkNotificationRead(id);
        }}
        onMarkAllRead={() => {
          void handleMarkAllNotificationsRead();
        }}
        onClose={() => setNotificationsOpen(false)}
      />

      {pendingAccountLink && (
        <AccountLinkModal
          challenge={pendingAccountLink}
          onLinked={({ account, data }) => {
            setPendingAccountLink(null);
            setProfileData(data);
            updateSettings({
              ...settingsRef.current,
              playerName: data.profile.nickname,
              selectedAvatarId: data.profile.avatarId,
              customAvatarUrl: data.profile.customAvatarUrl ?? '',
            });
            void refreshNotifications();
            pushToast(
              'success',
              `Linked your existing account! Signed in as ${account.nickname}.`
            );
          }}
          onCancel={() => {
            const token = pendingAccountLink.linkChallenge;
            setPendingAccountLink(null);
            void cancelAccountLink(token);
          }}
          onContinueAsGuest={() => {
            const token = pendingAccountLink.linkChallenge;
            setPendingAccountLink(null);
            void cancelAccountLink(token);
            if (screen === 'profile') {
              setProfileAuthMode('overview');
              setScreen('welcome');
            }
          }}
        />
      )}

      {updateEvaluation.shouldShowModal &&
        updateEvaluation.mode !== 'none' &&
        updateEvaluation.installedVersionLabel &&
        updateEvaluation.availableVersionLabel && (
          <AppUpdateModal
            mode={updateEvaluation.mode}
            installedVersionLabel={updateEvaluation.installedVersionLabel}
            availableVersionLabel={updateEvaluation.availableVersionLabel}
            releaseNotes={updateEvaluation.releaseNotes}
            onUpdateNow={handleUpdateModalPrimary}
            onLater={handleUpdateModalLater}
          />
        )}

      {toasts.length > 0 && (
        <div
          aria-live="polite"
          data-testid="global-toast-region"
          className={
            screen === 'table'
              ? 'pointer-events-none fixed inset-x-0 bottom-[calc(env(safe-area-inset-bottom,0px)+8px)] sm:bottom-auto sm:top-[calc(env(safe-area-inset-top,0px)+6px)] z-50 flex justify-start pl-3 pr-24 sm:justify-center sm:px-40'
              : 'pointer-events-none fixed inset-x-0 top-14 sm:top-16 z-50 flex flex-col items-center gap-2 px-4'
          }
        >
          {(screen === 'table' ? toasts.slice(-1) : toasts).map((t) => (
            <div
              key={t.id}
              role={t.kind === 'error' ? 'alert' : 'status'}
              className={`${
                screen === 'table'
                  ? 'max-w-full sm:max-w-md rounded-full px-3 py-1 text-[10.5px] sm:text-xs truncate whitespace-nowrap'
                  : 'max-w-md rounded-2xl px-4 py-2.5 text-xs sm:text-sm'
              } font-semibold shadow-lg border ${
                t.kind === 'error'
                  ? 'bg-[#FFF0EC] text-[#8E2014] border-[#DC8F80] dark:bg-[#3A1916] dark:text-[#FCA5A5] dark:border-[#993B32]'
                  : t.kind === 'warning'
                    ? 'bg-[#FFF6DF] text-[#6B4306] border-[#DDB862] dark:bg-[#332712] dark:text-[#FCD34D] dark:border-[#966E23]'
                    : t.kind === 'success'
                      ? 'bg-[#ECF8F0] text-[#154A2C] border-[#86C59E] dark:bg-[#143223] dark:text-[#86EFAC] dark:border-[#2C8454]'
                      : 'bg-[#FAF5EB] text-[#231D17] border-[#CFC3AE] dark:bg-[#1D2330] dark:text-[#F2F5FA] dark:border-[#344056]'
              }`}
            >
              {t.message}
            </div>
          ))}
        </div>
      )}
    </>
  );

  // =========================================================================
  // SCREEN ROUTING (wrapped in MotionConfig to respect prefers-reduced-motion)
  // =========================================================================
  const renderCurrentScreen = () => {
    if (screen === 'welcome') {
      return (
        <WelcomeScreen
          initialPlayerName={settings.playerName}
          initialAvatarId={settings.selectedAvatarId}
          initialCustomAvatarUrl={settings.customAvatarUrl}
          incomingInvite={incomingInvite}
          onClearIncomingInvite={clearInviteParams}
          onSavePlayerName={(playerName) => updateSettings({ ...settings, playerName })}
          onCommitPlayerName={(playerName) => {
            const trimmed = playerName.trim();
            if (trimmed) syncProfileIdentity({ nickname: trimmed });
          }}
          onSaveAvatarId={(selectedAvatarId) => {
            updateSettings({ ...settings, selectedAvatarId, customAvatarUrl: '' });
            if (selectedAvatarId) {
              syncProfileIdentity({ avatarId: selectedAvatarId, customAvatarUrl: null });
            }
          }}
          onSaveCustomAvatarUrl={(customAvatarUrl) => {
            updateSettings({ ...settings, customAvatarUrl });
            syncProfileIdentity({ customAvatarUrl: customAvatarUrl || null });
          }}
          onOpenPublicRooms={(playerName, avatarId) => {
            updateSettings({
              ...settings,
              playerName,
              selectedAvatarId: avatarId ?? settings.selectedAvatarId,
            });
            syncProfileIdentity({
              nickname: playerName,
              avatarId: avatarId || undefined,
            });
            navigateToScreen('public-rooms');
          }}
          onOpenCreateRoom={(playerName, avatarId, visibility) => {
            updateSettings({
              ...settings,
              playerName,
              selectedAvatarId: avatarId ?? settings.selectedAvatarId,
            });
            syncProfileIdentity({
              nickname: playerName,
              avatarId: avatarId || undefined,
            });
            setCreateInitialMode('online');
            setCreateInitialVisibility(visibility ?? 'private');
            setScreen('create');
          }}
          onOpenPractice={(playerName, avatarId) => {
            cancelPendingRestore();
            const chosenAvatarId = avatarId ?? settings.selectedAvatarId;
            updateSettings({ ...settings, playerName, selectedAvatarId: chosenAvatarId });
            syncProfileIdentity({
              nickname: playerName,
              avatarId: chosenAvatarId || undefined,
            });
            const cfg: LocalLobbyConfig = sanitizeLocalLobbyConfig({
              roomCode: generateRoomCode(),
              tableName: 'Practice vs Bots',
              mode: 'bots',
              visibility: 'private',
              capacity: 4,
              difficulty: settings.defaultDifficulty,
              players: buildDefaultPlayers(4, playerName, 'bots', Math.random, chosenAvatarId || undefined),
            });
            setOnlineRoom(null);
            setDepartedSafeSnapshot(null);
            setLocalLobby(cfg);
            setScreen('lobby');
          }}
          onOpenPassAndPlay={(playerName, avatarId) => {
            updateSettings({
              ...settings,
              playerName,
              selectedAvatarId: avatarId ?? settings.selectedAvatarId,
            });
            setCreateInitialMode('pass-and-play');
            setScreen('create');
          }}
          onJoinOnlineRoom={({ roomCode, playerName, inviteToken, avatarId }) => {
            cancelPendingRestore();
            const chosenAvatarId = avatarId ?? settings.selectedAvatarId;
            updateSettings({ ...settings, playerName, selectedAvatarId: chosenAvatarId });
            syncProfileIdentity({
              nickname: playerName,
              avatarId: chosenAvatarId || undefined,
            });
            setLocalGame(null);
            setDepartedSafeSnapshot(null);
            const profileCreds = getProfileAuthCredentials();
            mpClientRef.current?.clearAwayOnHome();
            setRejoinableRoom(null);
            mpClientRef.current?.send({
              type: 'join_room',
              roomCode,
              playerName,
              inviteToken,
              ...(chosenAvatarId ? { avatarId: chosenAvatarId } : {}),
              ...(profileCreds ?? {}),
            });
          }}
          rejoinableRoom={!incomingInvite && !restoringRoomCode ? rejoinableRoom : null}
          onRejoinRoom={handleRejoinPreviousRoom}
          onLeaveRejoinableRoom={() => {
            void handleLeaveRejoinableRoom();
          }}
          onHowToPlay={() => openRulesFrom('welcome')}
          onOpenTutorial={() => {
            if (showLearnPrompt) {
              recordTutorialPromptChoice('accepted');
              setShowLearnPrompt(false);
            }
            setScreen('tutorial');
          }}
          onOpenThemes={() => setThemeModalOpen(true)}
          onOpenLeaderboard={() => setScreen('leaderboard')}
          showLearnToPlayPrompt={
            showLearnPrompt && !incomingInvite && !restoringRoomCode && !onlineRoom && !rejoinableRoom
          }
          onAcceptLearnToPlay={() => {
            recordTutorialPromptChoice('accepted');
            setShowLearnPrompt(false);
            setScreen('tutorial');
          }}
          onSkipLearnToPlay={() => {
            recordTutorialPromptChoice('skipped');
            setShowLearnPrompt(false);
          }}
          onSettings={() => openSettingsFrom('welcome')}
          onOpenProfile={() => {
            setProfileAuthMode('overview');
            setReturnScreen('welcome');
            setScreen('profile');
          }}
          unreadNotificationsCount={unreadNotificationsCount}
          onOpenNotifications={handleOpenNotifications}
          isAdmin={isAdminAccount}
          onOpenAdminDashboard={() => setScreen('admin')}
          externalError={homeError ?? (remoteConfig.maintenanceMode ? remoteConfig.announcementBanner || 'Maintenance in progress. Please check back shortly.' : null)}
          onDismissError={() => setHomeError(null)}
        />
      );
    }

    if (screen === 'public-rooms') {
      return (
        <PublicRoomsScreen
          playerName={settings.playerName}
          avatarId={settings.selectedAvatarId || undefined}
          onBack={() => setScreen('welcome')}
          onCreatePublicRoom={() => {
            setCreateInitialMode('online');
            setCreateInitialVisibility('public');
            setScreen('create');
          }}
          onJoinPublicRoom={({ roomCode, playerName, avatarId }) => {
            cancelPendingRestore();
            const chosenAvatarId = avatarId ?? settings.selectedAvatarId;
            updateSettings({ ...settings, playerName, selectedAvatarId: chosenAvatarId });
            syncProfileIdentity({
              nickname: playerName,
              avatarId: chosenAvatarId || undefined,
            });
            setLocalGame(null);
            setDepartedSafeSnapshot(null);
            const profileCreds = getProfileAuthCredentials();
            mpClientRef.current?.clearAwayOnHome();
            setRejoinableRoom(null);
            mpClientRef.current?.send({
              type: 'join_room',
              roomCode,
              playerName,
              ...(chosenAvatarId ? { avatarId: chosenAvatarId } : {}),
              ...(profileCreds ?? {}),
            });
          }}
          externalError={homeError}
          onDismissError={() => setHomeError(null)}
        />
      );
    }

    if (screen === 'tutorial') {
      return (
        <FoxyTutorialScreen
          playerAvatarId={settings.selectedAvatarId}
          animationsEnabled={settings.animationsEnabled}
          onExit={() => setScreen('welcome')}
        />
      );
    }

    if (screen === 'leaderboard') {
      return (
        <LeaderboardScreen
          account={profileData?.account ?? null}
          onOpenRegistration={() => {
            setProfileAuthMode('overview');
            setReturnScreen('leaderboard');
            setScreen('profile');
          }}
          onBack={() => setScreen('welcome')}
        />
      );
    }

    if (screen === 'profile') {
      return (
        <ProfileScreen
          initialData={profileData}
          initialRecoveryCode={profileRecoveryCode}
          initialAuthMode={profileAuthMode}
          onProfileSynced={(nextData, nextRecoveryCode) => {
            setProfileData(nextData);
            if (nextRecoveryCode) setProfileRecoveryCode(nextRecoveryCode);
            updateSettings({
              ...settingsRef.current,
              playerName: nextData.profile.nickname,
              selectedAvatarId: nextData.profile.avatarId,
              customAvatarUrl: nextData.profile.customAvatarUrl ?? '',
            });
          }}
          onAccountLinkRequired={(challenge) => setPendingAccountLink(challenge)}
          onBack={() => {
            setProfileAuthMode('overview');
            setScreen(returnScreen === 'leaderboard' || returnScreen === 'results' ? returnScreen : 'welcome');
          }}
        />
      );
    }

    if (screen === 'create') {
      return (
        <CreateGameScreen
          initialMode={createInitialMode}
          initialVisibility={createInitialVisibility}
          initialPlayerName={settings.playerName}
          initialAvatarId={settings.selectedAvatarId}
          defaultTurnTimer={settings.turnTimerSeconds}
          defaultDifficulty={settings.defaultDifficulty}
          onBack={() => setScreen('welcome')}
          onCreateOnlineRoom={(params) => {
            cancelPendingRestore();
            const chosenAvatarId = params.avatarId ?? settings.selectedAvatarId;
            updateSettings({
              ...settings,
              playerName: params.playerName,
              selectedAvatarId: chosenAvatarId,
              defaultDifficulty: params.difficulty,
            });
            syncProfileIdentity({
              nickname: params.playerName,
              avatarId: chosenAvatarId || undefined,
            });
            setLocalGame(null);
            setDepartedSafeSnapshot(null);
            const profileCreds = getProfileAuthCredentials();
            mpClientRef.current?.send({
              type: 'create_room',
              playerName: params.playerName,
              tableName: params.tableName,
              capacity: params.capacity,
              visibility: params.visibility,
              turnTimerSeconds: params.turnTimerSeconds,
              difficulty: params.difficulty,
              ...(chosenAvatarId ? { avatarId: chosenAvatarId } : {}),
              ...(profileCreds ?? {}),
            });
          }}
          onCreateLocalLobby={(cfg) => {
            cancelPendingRestore();
            const safe = sanitizeLocalLobbyConfig(cfg);
            const hostAvatarId = safe.players[0]?.avatarId ?? settings.selectedAvatarId;
            updateSettings({
              ...settings,
              defaultDifficulty: safe.difficulty,
              selectedAvatarId: hostAvatarId,
            });
            setOnlineRoom(null);
            setDepartedSafeSnapshot(null);
            setLocalLobby(safe);
            setScreen('lobby');
          }}
        />
      );
    }

    if (screen === 'lobby') {
      return (
        <GameLobbyScreen
          onlineRoom={onlineRoom}
          localConfig={onlineRoom ? null : localLobby}
          onUpdateLocalConfig={(next) => {
            const safe = sanitizeLocalLobbyConfig(next);
            setLocalLobby(safe);
            const hostSeat = safe.players[0];
            const hostAvatarId = hostSeat?.avatarId;
            const hostCustomAvatarUrl = hostSeat?.customAvatarUrl ?? '';
            if (
              (hostAvatarId && hostAvatarId !== settings.selectedAvatarId) ||
              hostCustomAvatarUrl !== settings.customAvatarUrl
            ) {
              updateSettings({
                ...settings,
                ...(hostAvatarId ? { selectedAvatarId: hostAvatarId } : {}),
                customAvatarUrl: hostCustomAvatarUrl,
              });
              syncProfileIdentity({
                ...(hostAvatarId && hostAvatarId !== settings.selectedAvatarId
                  ? { avatarId: hostAvatarId }
                  : {}),
                ...(hostCustomAvatarUrl !== settings.customAvatarUrl
                  ? { customAvatarUrl: hostCustomAvatarUrl || null }
                  : {}),
              });
            }
          }}
          onStartLocalGame={(config) => startLocalMatch(config)}
          onLeave={() => {
            if (onlineRoom) {
              leaveOnlineCompletely();
            } else {
              setScreen('welcome');
            }
          }}
          onOnlineAddBot={() => mpClientRef.current?.send({ type: 'add_bot' })}
          onOnlineRemoveSeat={(targetPlayerId) =>
            mpClientRef.current?.send({ type: 'remove_seat', targetPlayerId })
          }
          onOnlineUpdateAvatar={(avatarId) => {
            updateSettings({ ...settings, selectedAvatarId: avatarId });
            mpClientRef.current?.send({ type: 'update_avatar', avatarId });
          }}
          onOnlineUpdateBotCharacter={(targetPlayerId, avatarId) => {
            mpClientRef.current?.send({
              type: 'update_bot_character',
              targetPlayerId,
              avatarId,
            });
          }}
          onOnlineStartGame={() => mpClientRef.current?.send({ type: 'start_game' })}
          onOnlineCancelRoom={() => mpClientRef.current?.send({ type: 'cancel_room' })}
          onOnlineRevokeInvite={() => mpClientRef.current?.send({ type: 'revoke_invite' })}
          onOnlineRegenerateCode={() => mpClientRef.current?.send({ type: 'regenerate_code' })}
          onOnlineUpdateTurnTimer={(turnTimerSeconds) =>
            mpClientRef.current?.send({ type: 'update_turn_timer', turnTimerSeconds })
          }
          onOnlineTransferHost={(targetPlayerId) =>
            mpClientRef.current?.send({ type: 'transfer_host', targetPlayerId })
          }
          onOnlineRequestHostTransfer={(targetPlayerId) =>
            mpClientRef.current?.send({ type: 'transfer_host_request', targetPlayerId })
          }
          onOnlineRespondHostTransfer={(accept) =>
            mpClientRef.current?.send({ type: 'transfer_host_respond', accept })
          }
          connectionInfo={connectionInfo}
          onRetryReconnect={handleRetryReconnect}
          onReturnHome={handleReturnHomeFromDisconnect}
        />
      );
    }

    if (screen === 'table') {
      const activeGameState = onlineRoom?.gameState ?? localGame;
      if (activeGameState) {
        const overlayTurnAlert = tableOverlay
          ? computeOverlayTurnAlert({
              isOnline: Boolean(onlineRoom),
              onlineRoom,
              localGame,
              localDeadlineAt: localTurnDeadlineAt,
              nowMs: overlayNowMs,
            })
          : null;

        return (
          <>
            <CardTableScreen
              gameId={
                onlineRoom
                  ? onlineRoom.matchId ?? `online:${onlineRoom.roomCode}`
                  : localGameId
              }
              suppressTrickReplay={Boolean(onlineRoom && suppressOnlineTrickReplay)}
              gameState={activeGameState}
              settings={settings}
              roomCode={onlineRoom ? onlineRoom.roomCode : localLobby.roomCode}
              isOnline={Boolean(onlineRoom)}
              onlineRoom={onlineRoom}
              connectionInfo={connectionInfo}
              onRetryReconnect={handleRetryReconnect}
              onReturnHome={handleReturnHomeFromDisconnect}
              trickNotificationDurationMs={
                onlineRoom
                  ? (onlineRoom.trickResolutionDurationMs ??
                    (activeGameState.lastOutcome
                      ? getTrickDisplayDurationMs(activeGameState.lastOutcome.type === 'failed')
                      : TRICK_NOTIFICATION_DURATION_MS))
                  : activeGameState.lastOutcome
                    ? getTrickAutoAdvanceMs(
                        settings.gameSpeed,
                        activeGameState.lastOutcome.type === 'failed'
                      )
                    : TRICK_NOTIFICATION_DURATION_MS
              }
              trickResolutionEndsAt={
                onlineRoom
                  ? (onlineRoom.trickResolutionEndsAt ?? null)
                  : localTrickResolutionEndsAt
              }
              onPlayCard={(playerId, cardId) => {
                if (onlineRoom) {
                  mpClientRef.current?.send({ type: 'play_card', cardId });
                } else {
                  handleLocalPlayCard(playerId, cardId);
                }
              }}
              onLocalMissedTurn={handleLocalMissedTurn}
              onLocalTurnDeadlineChange={setLocalTurnDeadlineAt}
              onContinueTrick={handleLocalContinueTrick}
              onToggleSound={() =>
                updateSettings({ ...settings, soundEnabled: !settings.soundEnabled })
              }
              onToggleMusic={() =>
                updateSettings({ ...settings, musicEnabled: !settings.musicEnabled })
              }
              onToggleOpenHands={() =>
                updateSettings({ ...settings, openHandsTesting: !settings.openHandsTesting })
              }
              onOpenRules={() => openRulesFrom('table')}
              onOpenSettings={() => openSettingsFrom('table')}
              onVoluntaryExit={(exitingPlayerId) => {
                if (onlineRoom) {
                  requestOnlineVoluntaryExit();
                } else {
                  handleLocalVoluntaryExit(exitingPlayerId);
                }
              }}
              isPracticeVsBots={!onlineRoom && localLobby.mode === 'bots'}
              onFinishPracticeEarly={handleFinishPracticeEarly}
              onOnlineFinishGame={requestOnlineFinishGame}
              onOnlineRespondHostTransfer={(accept) =>
                mpClientRef.current?.send({ type: 'transfer_host_respond', accept })
              }
              tableEmojis={tableEmojis}
              emojiCooldownUntilMs={emojiCooldownUntilMs}
              onSendEmoji={handleSendTableEmoji}
              voiceEnabled={Boolean(onlineRoom && onlineRoom.visibility === 'private')}
              voiceSnapshot={voiceSnapshot}
              voiceRoster={voiceRoster}
              onJoinVoice={() => {
                void voiceManagerRef.current?.join();
              }}
              onLeaveVoice={() => voiceManagerRef.current?.leave()}
              onToggleVoiceMic={() => voiceManagerRef.current?.toggleMicMuted()}
              onToggleVoiceSpeaker={() => voiceManagerRef.current?.toggleSpeakerMuted()}
              onSetVoiceMode={(mode: VoiceInputMode) => voiceManagerRef.current?.setMode(mode)}
              onVoicePttChange={(pressed) => voiceManagerRef.current?.setPttPressed(pressed)}
              onToggleVoicePeerMuted={(peerId) => voiceManagerRef.current?.togglePeerMuted(peerId)}
              onDismissVoiceError={() => voiceManagerRef.current?.clearError()}
              roomChat={isOnlineChatEnabled ? activeRoomChatProps : undefined}
            />

            {/* Rules / Settings Overlay above active CardTableScreen so timers never unmount or reset */}
            {tableOverlay && (
              <div
                className="fixed inset-0 z-[45] overflow-y-auto cream-surface"
                role="dialog"
                aria-modal="true"
                aria-label={tableOverlay === 'rules' ? 'How to Play' : 'Settings'}
              >
                {overlayTurnAlert && (
                  <div
                    role={overlayTurnAlert.isYourTurn ? 'alert' : 'status'}
                    aria-live="polite"
                    className={`sticky top-0 z-10 px-3.5 sm:px-4 pt-[calc(env(safe-area-inset-top,0px)+0.625rem)] pb-2.5 border-b flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 sm:gap-3 shadow-sm ${
                      overlayTurnAlert.isYourTurn
                        ? overlayTurnAlert.urgent
                          ? 'bg-[#B4281B] text-white border-[#F2A39A]/50'
                          : 'bg-[#DFB95E] text-[#2B1F06] border-[#B48A2D]/50'
                        : 'bg-[#1D5736] text-[#F4FBF6] border-white/15'
                    }`}
                  >
                    <div className="flex items-center gap-2 text-xs sm:text-sm font-bold min-w-0">
                      <Clock className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span className="leading-snug">
                        {overlayTurnAlert.isYourTurn
                          ? overlayTurnAlert.remainingSeconds !== null
                            ? `${
                                overlayTurnAlert.isOnline
                                  ? 'Your turn!'
                                  : `${overlayTurnAlert.activePlayerName}’s turn!`
                              } Timer running · ${overlayTurnAlert.remainingSeconds}s left`
                            : `${
                                overlayTurnAlert.isOnline
                                  ? 'Your turn!'
                                  : `${overlayTurnAlert.activePlayerName}’s turn!`
                              } (Timer Off)`
                          : `Active match · Waiting for ${overlayTurnAlert.activePlayerName}...`}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setTableOverlay(null)}
                      className={`shrink-0 min-h-[34px] px-3.5 py-1.5 rounded-full text-xs font-bold cursor-pointer transition-colors ${
                        overlayTurnAlert.isYourTurn
                          ? overlayTurnAlert.urgent
                            ? 'bg-white text-[#991B1B] hover:bg-[#FEE2E2]'
                            : 'bg-[#231D17] text-[#FAF5EB] hover:bg-black'
                          : 'skeuo-btn-ivory text-[#231D17]'
                      }`}
                    >
                      Return to Table
                    </button>
                  </div>
                )}

                {tableOverlay === 'rules' ? (
                  <HowToPlayScreen
                    onBack={() => setTableOverlay(null)}
                    backLabel="Return to Table"
                  />
                ) : (
                  <SettingsScreen
                    settings={settings}
                    onUpdate={updateSettings}
                    onBack={() => setTableOverlay(null)}
                    backLabel="Return to Table"
                  />
                )}
              </div>
            )}
          </>
        );
      }
    }

    if (screen === 'results') {
      const activeGameState = onlineRoom?.gameState ?? localGame;
      if (activeGameState || departedSafeSnapshot) {
        return (
          <GameResultsScreen
            gameState={activeGameState}
            onlineRoom={onlineRoom}
            departedSafeSnapshot={activeGameState ? null : departedSafeSnapshot}
            practiceEndedEarly={!onlineRoom && practiceEndedEarly}
            animationsEnabled={settings.animationsEnabled}
            onLocalPlayAgain={() =>
              startLocalMatch(localLobby, {
                isRematch: true,
                previousSeatOrder: localGame?.players.map((p) => p.id),
              })
            }
            onBackToLobby={() => {
              setPracticeEndedEarly(false);
              setDepartedSafeSnapshot(null);
              setLocalGame(null);
              setScreen('lobby');
            }}
            onViewProfile={() => {
              setPracticeEndedEarly(false);
              setDepartedSafeSnapshot(null);
              setProfileAuthMode('overview');
              if (onlineRoom) {
                // Keep the player seated in the finished room while checking Profile & History
                setReturnScreen('results');
                setScreen('profile');
              } else {
                setLocalGame(null);
                setReturnScreen('welcome');
                setScreen('profile');
              }
            }}
            onOpenLeaderboard={() => {
              setPracticeEndedEarly(false);
              setDepartedSafeSnapshot(null);
              if (!onlineRoom) {
                setLocalGame(null);
              }
              setScreen('leaderboard');
            }}
            onMainMenu={() => {
              setPracticeEndedEarly(false);
              setDepartedSafeSnapshot(null);
              if (onlineRoom) {
                navigateHomeFromOnlineResults();
              } else {
                setLocalGame(null);
                setScreen('welcome');
              }
            }}
            onOnlineNavigateHome={navigateHomeFromOnlineResults}
            onOnlineLeaveRoomPermanently={leaveOnlineCompletely}
            onOnlineRequestRematch={() => mpClientRef.current?.send({ type: 'rematch_request' })}
            onOnlineRespondRematch={(accept) =>
              mpClientRef.current?.send({ type: 'rematch_respond', accept })
            }
            onOnlineStartRematch={() => mpClientRef.current?.send({ type: 'rematch_start' })}
            onOnlineTransferHost={(targetPlayerId) =>
              mpClientRef.current?.send({ type: 'transfer_host', targetPlayerId })
            }
            onOnlineRemoveSeat={(targetPlayerId) =>
              mpClientRef.current?.send({ type: 'remove_seat', targetPlayerId })
            }
            onOnlineReplaceSeatWithBot={(targetPlayerId) =>
              mpClientRef.current?.send({ type: 'replace_seat_with_bot', targetPlayerId })
            }
            onOnlineAddBot={() => mpClientRef.current?.send({ type: 'add_bot' })}
            onOnlineUpdateCapacity={(capacity) =>
              mpClientRef.current?.send({ type: 'update_room_capacity', capacity })
            }
            connectionInfo={connectionInfo}
            onRetryReconnect={handleRetryReconnect}
          />
        );
      }
    }

    if (screen === 'rules') {
      return (
        <HowToPlayScreen
          onBack={() => setScreen(returnScreen)}
          backLabel={returnScreen === 'table' ? 'Return to Table' : 'Back'}
        />
      );
    }

    if (screen === 'admin' && isAdminAccount) {
      return <AdminDashboardScreen onBack={() => setScreen('welcome')} />;
    }

    return (
      <SettingsScreen
        settings={settings}
        onUpdate={updateSettings}
        onBack={() => setScreen(returnScreen)}
        backLabel={returnScreen === 'table' ? 'Return to Table' : 'Back'}
      />
    );
  };

  if (publicLegalRoute === 'delete-account') {
    return (
      <MotionConfig reducedMotion="user">
        <GlobalThemeBackdrop />
        <DeleteAccountScreen
          onNavigateHome={() => navigatePublicRoute('/')}
          onNavigatePrivacy={() => navigatePublicRoute(PUBLIC_PRIVACY_POLICY_PATH)}
        />
      </MotionConfig>
    );
  }

  if (publicLegalRoute === 'privacy') {
    return (
      <MotionConfig reducedMotion="user">
        <GlobalThemeBackdrop />
        <PrivacyPolicyScreen
          onNavigateHome={() => navigatePublicRoute('/')}
          onNavigateDeleteAccount={() => navigatePublicRoute(PUBLIC_DELETE_ACCOUNT_PATH)}
        />
      </MotionConfig>
    );
  }

  return (
    <MotionConfig reducedMotion="user">
      {screen !== 'welcome' && (
        <GlobalThemeBackdrop showClassicFrame={screen !== 'table'} />
      )}
      {renderCurrentScreen()}
      {globalOverlays}
      {showStartupSplash && (
        <StartupSplashScreen onComplete={() => setShowStartupSplash(false)} />
      )}
    </MotionConfig>
  );
}
