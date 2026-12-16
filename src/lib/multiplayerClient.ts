import type {
  ClientMessage,
  ClientRoomState,
  FinishedGameSnapshot,
  LeaveRoomReason,
  PublicRoomSummary,
  RejoinableRoomSummary,
  RoomChatMessage,
  RoomNotification,
  RoomStatus,
  RoomVisibility,
  ServerMessage,
  TableEmojiEvent,
  VoiceParticipantState,
  VoiceSignalPayload,
} from '../server/roomTypes';
import { computeSessionFingerprint } from './multiTabSession';

const SESSION_STORAGE_KEY = 'last_donkey_online_session_v1';
const ANDROID_SESSION_BACKUP_KEY = 'last_donkey_android_session_v1';
const AWAY_ON_HOME_KEY = 'last_donkey_away_on_home_room_v1';
export const DEFAULT_CONNECT_TIMEOUT_MS = 8_000;
export const DEFAULT_RECONNECT_ACK_TIMEOUT_MS = 8_000;
export const DEFAULT_KEEPALIVE_INTERVAL_MS = 20_000;
export const DEFAULT_PONG_TIMEOUT_MS = 6_000;
export const DEFAULT_RESUME_PONG_TIMEOUT_MS = 4_000;
export const DEFAULT_ANDROID_SESSION_TTL_MS = 45 * 60 * 1000;
const RESUME_HANDSHAKE_GRACE_MS = 1_500;
const RECONNECT_BACKOFF_MS = [1200, 2000, 3200, 5000] as const;
const RECONNECT_FAILED_THRESHOLD = 3;

const NON_QUEUEABLE_IN_ROOM_ACTIONS: ReadonlySet<ClientMessage['type']> = new Set([
  'play_card',
  'add_bot',
  'remove_seat',
  'replace_seat_with_bot',
  'update_room_capacity',
  'navigate_home',
  'update_avatar',
  'start_game',
  'cancel_room',
  'regenerate_code',
  'revoke_invite',
  'update_turn_timer',
  'transfer_host_request',
  'transfer_host_respond',
  'rematch_request',
  'rematch_respond',
  'rematch_start',
  'voluntary_exit',
  'finish_game',
  'send_emoji',
  'send_chat',
  'report_chat_message',
  'voice_state',
  'voice_signal',
]);

const SILENT_DROP_WHEN_DISCONNECTED: ReadonlySet<ClientMessage['type']> = new Set([
  'voice_state',
  'voice_signal',
]);

export type ConnectionStatus =
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'failed'
  | 'superseded'
  | 'disconnected';

export interface ConnectionStatusInfo {
  status: ConnectionStatus;
  attempt: number;
  reason?: string;
}

export interface StoredOnlineSession {
  roomCode: string;
  sessionToken: string;
}

interface PersistedAndroidSession extends StoredOnlineSession {
  savedAt: number;
}

/**
 * Public-safe session metadata (never exposes the raw sessionToken).
 */
export interface StoredSessionMeta {
  roomCode: string;
  fingerprint: string;
}

export interface RoomStateUpdateMeta {
  isReconnectSnapshot: boolean;
}

export interface MultiplayerCallbacks {
  onRoomState: (room: ClientRoomState, meta?: RoomStateUpdateMeta) => void;
  onNotification: (notification: RoomNotification) => void;
  onError: (message: string, code?: string, retryAfterMs?: number) => void;
  onLeftRoom: (reason: LeaveRoomReason, message?: string) => void;
  onRoomClosed: (reason: string) => void;
  onSessionExpired: (reason: string) => void;
  onConnectionChange: (status: ConnectionStatus, info?: ConnectionStatusInfo) => void;
  onSessionEstablished?: (meta: StoredSessionMeta) => void;
  onSessionActiveElsewhere?: (info: { roomCode: string; message: string }) => void;
  onSessionSuperseded?: (info: { roomCode: string; message: string }) => void;
  onReconnected?: (roomCode: string) => void;
  onFinishGameAck?: (snapshot: FinishedGameSnapshot) => void;
  onNavigatedHome?: (info: {
    roomCode: string;
    tableName: string;
    capacity: number;
    seatCount: number;
    status: RoomStatus;
    isHost: boolean;
    rematchActive: boolean;
  }) => void;
  onEmojiReaction?: (reaction: TableEmojiEvent) => void;
  onChatHistory?: (roomCode: string, messages: RoomChatMessage[]) => void;
  onChatMessage?: (message: RoomChatMessage) => void;
  onChatReportAck?: (info: { messageId: string; reportId: string }) => void;
  onVoiceRoster?: (roomCode: string, participants: VoiceParticipantState[]) => void;
  onVoiceSignal?: (roomCode: string, fromPlayerId: string, signal: VoiceSignalPayload) => void;
}

export interface MultiplayerClientOptions {
  connectTimeoutMs?: number;
  reconnectAckTimeoutMs?: number;
  keepaliveIntervalMs?: number;
  pongTimeoutMs?: number;
  resumePongTimeoutMs?: number;
  persistSessionAcrossReloads?: boolean;
  androidSessionTtlMs?: number;
}

export function isCapacitorAndroidRuntime(): boolean {
  if (typeof window === 'undefined') return false;
  const cap = (
    window as unknown as {
      Capacitor?: { isNativePlatform?: () => boolean; getPlatform?: () => string };
    }
  ).Capacitor;
  if (cap && typeof cap.isNativePlatform === 'function' && cap.isNativePlatform()) {
    return typeof cap.getPlatform === 'function' ? cap.getPlatform() === 'android' : true;
  }
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  return /Android/i.test(ua) && /;\s*wv\)/i.test(ua);
}

function parseStoredSessionJson(raw: string | null): StoredOnlineSession | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<StoredOnlineSession>;
    if (
      typeof parsed.roomCode === 'string' &&
      parsed.roomCode.trim().length > 0 &&
      typeof parsed.sessionToken === 'string' &&
      parsed.sessionToken.trim().length > 0
    ) {
      return {
        roomCode: parsed.roomCode.trim().toUpperCase(),
        sessionToken: parsed.sessionToken.trim(),
      };
    }
    return null;
  } catch {
    return null;
  }
}

function readStoredSession(
  persistAcrossReloads: boolean,
  androidSessionTtlMs: number
): StoredOnlineSession | null {
  if (typeof window === 'undefined') return null;
  try {
    const fromSession = parseStoredSessionJson(window.sessionStorage?.getItem(SESSION_STORAGE_KEY) ?? null);
    if (fromSession) {
      return fromSession;
    }
  } catch {
    // Ignore restricted storage environments
  }

  if (!persistAcrossReloads) return null;

  try {
    const rawBackup = window.localStorage?.getItem(ANDROID_SESSION_BACKUP_KEY) ?? null;
    if (!rawBackup) return null;
    const parsed = JSON.parse(rawBackup) as Partial<PersistedAndroidSession>;
    if (
      typeof parsed.roomCode === 'string' &&
      parsed.roomCode.trim().length > 0 &&
      typeof parsed.sessionToken === 'string' &&
      parsed.sessionToken.trim().length > 0 &&
      typeof parsed.savedAt === 'number' &&
      Number.isFinite(parsed.savedAt)
    ) {
      if (Date.now() - parsed.savedAt > androidSessionTtlMs) {
        window.localStorage?.removeItem(ANDROID_SESSION_BACKUP_KEY);
        return null;
      }
      const restored: StoredOnlineSession = {
        roomCode: parsed.roomCode.trim().toUpperCase(),
        sessionToken: parsed.sessionToken.trim(),
      };
      try {
        window.sessionStorage?.setItem(SESSION_STORAGE_KEY, JSON.stringify(restored));
      } catch {
        // Ignore sessionStorage write failure
      }
      return restored;
    }
  } catch {
    // Ignore malformed or restricted localStorage
  }
  return null;
}

function writeStoredSession(
  session: StoredOnlineSession | null,
  persistAcrossReloads: boolean
): void {
  if (typeof window === 'undefined') return;
  try {
    if (!session) {
      window.sessionStorage?.removeItem(SESSION_STORAGE_KEY);
    } else {
      window.sessionStorage?.setItem(SESSION_STORAGE_KEY, JSON.stringify(session));
    }
  } catch {
    // Ignore storage failures in restricted browser environments
  }

  if (!persistAcrossReloads) return;

  try {
    if (!session) {
      window.localStorage?.removeItem(ANDROID_SESSION_BACKUP_KEY);
    } else {
      const backup: PersistedAndroidSession = {
        roomCode: session.roomCode,
        sessionToken: session.sessionToken,
        savedAt: Date.now(),
      };
      window.localStorage?.setItem(ANDROID_SESSION_BACKUP_KEY, JSON.stringify(backup));
    }
  } catch {
    // Ignore storage failures in restricted WebView environments
  }
}

export function getReconnectDelayMs(attempt: number): number {
  const idx = Math.max(0, Math.min(RECONNECT_BACKOFF_MS.length - 1, attempt - 1));
  return RECONNECT_BACKOFF_MS[idx];
}

function toFriendlySessionExpiredMessage(code: string | undefined, serverMessage: string): string {
  if (code === 'ROOM_NOT_FOUND') {
    return 'That room or match is no longer available.';
  }
  if (code === 'SESSION_INVALID') {
    return 'Your game session expired or is no longer valid.';
  }
  return serverMessage || 'Your game session is no longer available.';
}

/**
 * Real-time WebSocket client for authoritative Last Donkey multiplayer rooms.
 * In web browsers, reconnect tokens stay strictly scoped to sessionStorage so tabs stay isolated.
 * In Capacitor Android WebView (single-view app), tokens are also backed up in localStorage with
 * a bounded TTL so Android Activity recreation while sharing invites never strands the player.
 */
export class MultiplayerClient {
  private ws: WebSocket | null = null;
  private callbacks: MultiplayerCallbacks;
  private readonly connectTimeoutMs: number;
  private readonly reconnectAckTimeoutMs: number;
  private readonly keepaliveIntervalMs: number;
  private readonly pongTimeoutMs: number;
  private readonly resumePongTimeoutMs: number;
  private readonly persistAcrossReloads: boolean;
  private readonly androidSessionTtlMs: number;

  private sessionToken: string | null = null;
  private roomCode: string | null = null;
  private manualClose = false;
  private pausedForUnload = false;
  private superseded = false;
  private disposed = false;

  private reconnectTimer: number | null = null;
  private keepaliveTimer: number | null = null;
  private connectTimer: number | null = null;
  private reconnectAckTimer: number | null = null;
  private pongTimer: number | null = null;

  private pendingQueue: ClientMessage[] = [];
  private reconnectAttempt = 0;
  private rejectIfActiveOnNextReconnect = false;
  private awaitingReconnectConfirmation = false;
  private hasEverEstablishedRoom = false;
  private lastBackgroundedAt = 0;
  private lastConnectStartedAt = 0;

  private removeLifecycleListeners: (() => void) | null = null;

  constructor(callbacks: MultiplayerCallbacks, options: MultiplayerClientOptions = {}) {
    this.callbacks = callbacks;
    this.connectTimeoutMs = options.connectTimeoutMs ?? DEFAULT_CONNECT_TIMEOUT_MS;
    this.reconnectAckTimeoutMs = options.reconnectAckTimeoutMs ?? DEFAULT_RECONNECT_ACK_TIMEOUT_MS;
    this.keepaliveIntervalMs = options.keepaliveIntervalMs ?? DEFAULT_KEEPALIVE_INTERVAL_MS;
    this.pongTimeoutMs = options.pongTimeoutMs ?? DEFAULT_PONG_TIMEOUT_MS;
    this.resumePongTimeoutMs = options.resumePongTimeoutMs ?? DEFAULT_RESUME_PONG_TIMEOUT_MS;
    this.persistAcrossReloads =
      options.persistSessionAcrossReloads ?? isCapacitorAndroidRuntime();
    this.androidSessionTtlMs = options.androidSessionTtlMs ?? DEFAULT_ANDROID_SESSION_TTL_MS;

    this.attachLifecycleListeners();
  }

  private getWsUrl(): string {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${window.location.host}/ws`;
  }

  private emitConnection(status: ConnectionStatus, attempt = 0, reason?: string): void {
    this.callbacks.onConnectionChange(status, { status, attempt, reason });
  }

  private clearKeepalive(): void {
    if (this.keepaliveTimer !== null) {
      window.clearInterval(this.keepaliveTimer);
      this.keepaliveTimer = null;
    }
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private clearConnectTimer(): void {
    if (this.connectTimer !== null) {
      window.clearTimeout(this.connectTimer);
      this.connectTimer = null;
    }
  }

  private clearReconnectAckTimer(): void {
    if (this.reconnectAckTimer !== null) {
      window.clearTimeout(this.reconnectAckTimer);
      this.reconnectAckTimer = null;
    }
  }

  private clearPongTimer(): void {
    if (this.pongTimer !== null) {
      window.clearTimeout(this.pongTimer);
      this.pongTimer = null;
    }
  }

  private clearAllSocketTimers(): void {
    this.clearKeepalive();
    this.clearConnectTimer();
    this.clearReconnectAckTimer();
    this.clearPongTimer();
  }

  private attachLifecycleListeners(): void {
    const cleanups: Array<() => void> = [];

    const markBackgrounded = () => {
      this.lastBackgroundedAt = Date.now();
    };
    const onVisibilityChange = () => {
      if (typeof document === 'undefined') return;
      if (document.visibilityState === 'hidden') {
        markBackgrounded();
      } else if (document.visibilityState === 'visible') {
        this.handleForegroundResume();
      }
    };
    const onCapacitorPause = () => {
      markBackgrounded();
    };
    const onCapacitorResume = () => {
      this.handleForegroundResume();
    };
    const onOnline = () => {
      this.handleForegroundResume();
    };
    const onFocus = () => {
      this.handleForegroundResume();
    };
    const onPageShow = (event?: Event) => {
      // Only trigger recovery on actual bfcache restoration, not initial page load
      if ((event as PageTransitionEvent | undefined)?.persisted) {
        this.handleForegroundResume();
      }
    };

    if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
      document.addEventListener('visibilitychange', onVisibilityChange);
      document.addEventListener('pause', onCapacitorPause);
      document.addEventListener('resume', onCapacitorResume);
      cleanups.push(() => {
        document.removeEventListener('visibilitychange', onVisibilityChange);
        document.removeEventListener('pause', onCapacitorPause);
        document.removeEventListener('resume', onCapacitorResume);
      });
    }

    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('online', onOnline);
      window.addEventListener('focus', onFocus);
      window.addEventListener('pageshow', onPageShow);
      window.addEventListener('lastdonkey:app-resume', onCapacitorResume);
      cleanups.push(() => {
        window.removeEventListener('online', onOnline);
        window.removeEventListener('focus', onFocus);
        window.removeEventListener('pageshow', onPageShow);
        window.removeEventListener('lastdonkey:app-resume', onCapacitorResume);
      });
    }

    this.removeLifecycleListeners = () => {
      for (const cleanup of cleanups) {
        cleanup();
      }
    };
  }

  private startKeepalive(): void {
    this.clearKeepalive();
    if (this.keepaliveIntervalMs <= 0) return;
    this.keepaliveTimer = window.setInterval(() => {
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        this.sendPingWithWatchdog(this.pongTimeoutMs);
      }
    }, this.keepaliveIntervalMs);
  }

  private sendPingWithWatchdog(timeoutMs: number): void {
    const socket = this.ws;
    if (!socket || socket.readyState !== WebSocket.OPEN) return;

    if (!this.sendImmediate({ type: 'ping' })) {
      return;
    }

    if (timeoutMs <= 0) return;
    // Do not duplicate an already-armed shorter watchdog timer
    if (this.pongTimer !== null) return;

    this.pongTimer = window.setTimeout(() => {
      this.pongTimer = null;
      if (this.ws !== socket || this.manualClose || this.superseded || this.disposed) return;
      this.abortCurrentSocketForReconnect();
      this.handleUnexpectedSocketDrop({ immediate: true });
    }, timeoutMs);
  }

  private abortCurrentSocketForReconnect(): void {
    this.clearAllSocketTimers();
    if (this.ws) {
      const stale = this.ws;
      this.ws = null;
      stale.onopen = null;
      stale.onmessage = null;
      stale.onclose = null;
      stale.onerror = null;
      try {
        stale.close();
      } catch {
        // ignore close errors on already-dead sockets
      }
    }
  }

  private handleUnexpectedSocketDrop(options: { immediate?: boolean } = {}): void {
    this.clearAllSocketTimers();
    // Never retain queued in-room mutations across socket drops to prevent stale or duplicate actions
    this.pendingQueue = this.pendingQueue.filter(
      (m) => !NON_QUEUEABLE_IN_ROOM_ACTIONS.has(m.type)
    );

    if (this.superseded || this.disposed) {
      return;
    }

    if (this.manualClose) {
      this.emitConnection('disconnected', 0);
      return;
    }

    if (this.sessionToken && this.roomCode) {
      this.reconnectAttempt += 1;
      this.awaitingReconnectConfirmation = true;
      const delayMs = options.immediate ? 0 : getReconnectDelayMs(this.reconnectAttempt);
      if (this.reconnectAttempt > RECONNECT_FAILED_THRESHOLD) {
        this.emitConnection(
          'failed',
          this.reconnectAttempt,
          'Could not reach the game server. Retrying automatically or tap Retry Now.'
        );
      } else {
        this.emitConnection(
          'reconnecting',
          this.reconnectAttempt,
          this.hasEverEstablishedRoom
            ? 'Connection lost — reconnecting to your table...'
            : 'Connecting to your saved seat...'
        );
      }
      this.clearReconnectTimer();
      if (delayMs === 0) {
        this.connect({ forceReset: true });
      } else {
        this.reconnectTimer = window.setTimeout(() => {
          this.reconnectTimer = null;
          this.connect({ forceReset: true });
        }, delayMs);
      }
    } else {
      this.emitConnection('disconnected', 0);
    }
  }

  private clearSessionState(): void {
    this.sessionToken = null;
    this.roomCode = null;
    this.pendingQueue = [];
    this.reconnectAttempt = 0;
    this.rejectIfActiveOnNextReconnect = false;
    this.awaitingReconnectConfirmation = false;
    this.hasEverEstablishedRoom = false;
    this.superseded = false;
    writeStoredSession(null, this.persistAcrossReloads);
  }

  public hasStoredSession(): boolean {
    return readStoredSession(this.persistAcrossReloads, this.androidSessionTtlMs) !== null;
  }

  /**
   * Returns safe metadata (roomCode + non-reversible fingerprint) for the stored session,
   * never exposing the raw sessionToken.
   */
  public getStoredSessionMeta(): StoredSessionMeta | null {
    const stored = readStoredSession(this.persistAcrossReloads, this.androidSessionTtlMs);
    if (!stored) return null;
    return {
      roomCode: stored.roomCode,
      fingerprint: computeSessionFingerprint(stored.sessionToken),
    };
  }

  public clearStoredSession(): void {
    this.clearSessionState();
  }

  /**
   * Clears ONLY this tab's local storage & client session references without
   * sending leave_room to the server (used when stepping aside for another active tab).
   */
  public clearStoredSessionLocally(): void {
    this.clearSessionState();
    this.closeSocketCleanly();
  }

  public isConnected(): boolean {
    return this.ws !== null && this.ws.readyState === WebSocket.OPEN;
  }

  /**
   * Called automatically when the Android app or browser tab returns to the foreground
   * or regains network connectivity. Probes open sockets for half-open zombie drops and
   * forcibly resets stalled/closed sockets without waiting for backoff timers.
   */
  public handleForegroundResume(): void {
    if (this.superseded || this.disposed) return;
    if (this.manualClose && !this.pausedForUnload) return;

    // Only recover sessions already owned/restored by this client instance so a
    // duplicated browser tab waiting on multi-tab coordination never hijacks another tab.
    if (!this.roomCode || !this.sessionToken) return;

    const wasPausedForUnload = this.pausedForUnload;
    if (wasPausedForUnload) {
      this.pausedForUnload = false;
      this.manualClose = false;
    }

    const socket = this.ws;
    if (socket && socket.readyState === WebSocket.OPEN && !this.awaitingReconnectConfirmation) {
      // Verify the connection is still genuinely alive on the server
      this.sendPingWithWatchdog(this.resumePongTimeoutMs);
      return;
    }

    // Android/OEM WebViews frequently emit resume + visibilitychange + focus + online within
    // a few milliseconds of returning from WhatsApp. Do NOT abort a brand-new in-flight
    // handshake that was already started after returning from the background.
    const now = Date.now();
    const isFreshForegroundHandshake =
      !wasPausedForUnload &&
      socket !== null &&
      (socket.readyState === WebSocket.CONNECTING ||
        (socket.readyState === WebSocket.OPEN && this.awaitingReconnectConfirmation)) &&
      this.lastConnectStartedAt >= this.lastBackgroundedAt &&
      now - this.lastConnectStartedAt < RESUME_HANDSHAKE_GRACE_MS;

    if (isFreshForegroundHandshake) {
      return;
    }

    // Socket is absent, closed/closing, started before backgrounding, or stalled in CONNECTING /
    // awaiting reconnect ack: tear it down and reconnect immediately with a fresh handshake.
    this.clearReconnectTimer();
    this.reconnectAttempt = Math.max(1, this.reconnectAttempt);
    this.awaitingReconnectConfirmation = true;
    this.emitConnection(
      'reconnecting',
      this.reconnectAttempt,
      'Reconnecting to your table...'
    );
    this.connect({ forceReset: true });
  }

  /**
   * Restores an active session after a page refresh, Android WebView Activity recreation,
   * or explicit tab takeover.
   */
  public restoreSession(options: { rejectIfActive?: boolean } = {}): boolean {
    if (this.disposed) return false;
    const stored = readStoredSession(this.persistAcrossReloads, this.androidSessionTtlMs);
    if (!stored) return false;
    this.clearReconnectTimer();
    this.roomCode = stored.roomCode;
    this.sessionToken = stored.sessionToken;
    this.pendingQueue = [];
    this.superseded = false;
    this.manualClose = false;
    this.reconnectAttempt = 1;
    this.rejectIfActiveOnNextReconnect = Boolean(options.rejectIfActive);
    this.awaitingReconnectConfirmation = true;
    this.emitConnection('reconnecting', 1, 'Restoring your seat...');
    this.connect({ forceReset: true });
    return true;
  }

  /**
   * Immediately retries reconnecting when in a reconnecting or failed state,
   * forcibly replacing any stalled CONNECTING or half-open socket.
   */
  public retryReconnectNow(): void {
    if (this.disposed) return;
    if (!this.roomCode || !this.sessionToken) {
      const stored = readStoredSession(this.persistAcrossReloads, this.androidSessionTtlMs);
      if (!stored) return;
      this.roomCode = stored.roomCode;
      this.sessionToken = stored.sessionToken;
    }
    this.clearReconnectTimer();
    this.superseded = false;
    this.manualClose = false;
    this.reconnectAttempt = Math.max(1, this.reconnectAttempt);
    this.awaitingReconnectConfirmation = true;
    this.emitConnection('reconnecting', this.reconnectAttempt, 'Retrying connection...');
    this.connect({ forceReset: true });
  }

  /**
   * Marks this client as paused/superseded by another tab (triggered via cross-tab coordination)
   * without sending leave_room or clearing sessionStorage.
   */
  public markSupersededByOtherTab(reason = 'This game session was opened in another tab.'): void {
    if (this.superseded) return;
    const roomCode =
      this.roomCode ??
      readStoredSession(this.persistAcrossReloads, this.androidSessionTtlMs)?.roomCode ??
      '';
    this.superseded = true;
    this.pendingQueue = [];
    this.clearReconnectTimer();
    this.closeSocketInternal(false);
    this.emitConnection('superseded', 0, reason);
    this.callbacks.onSessionSuperseded?.({ roomCode, message: reason });
  }

  public connect(options: { forceReset?: boolean } = {}): void {
    if (this.disposed) return;

    if (options.forceReset) {
      this.abortCurrentSocketForReconnect();
    } else if (
      this.ws &&
      (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)
    ) {
      return;
    }

    this.manualClose = false;
    this.pausedForUnload = false;
    this.superseded = false;

    if (!this.roomCode && !this.sessionToken) {
      this.emitConnection('connecting', 0, 'Connecting to game server...');
    }

    this.lastConnectStartedAt = Date.now();
    const ws = new WebSocket(this.getWsUrl());
    this.ws = ws;

    // 8-second connection/handshake timeout prevents stalled CONNECTING sockets on mobile/WebView
    this.clearConnectTimer();
    if (this.connectTimeoutMs > 0) {
      this.connectTimer = window.setTimeout(() => {
        this.connectTimer = null;
        if (this.ws !== ws || ws.readyState !== WebSocket.CONNECTING) return;
        this.abortCurrentSocketForReconnect();
        this.handleUnexpectedSocketDrop();
      }, this.connectTimeoutMs);
    }

    ws.onopen = () => {
      if (this.ws !== ws) return;
      this.clearConnectTimer();
      this.startKeepalive();

      // If we already have an active room session, automatically re-sync with the server
      if (this.roomCode && this.sessionToken) {
        const rejectIfActive = this.rejectIfActiveOnNextReconnect;
        this.rejectIfActiveOnNextReconnect = false;
        this.awaitingReconnectConfirmation = true;
        this.sendImmediate({
          type: 'reconnect',
          roomCode: this.roomCode,
          sessionToken: this.sessionToken,
          ...(rejectIfActive ? { rejectIfActive: true } : {}),
        });

        // Guard against a silent/half-open socket that opens but never delivers reconnect confirmation
        this.clearReconnectAckTimer();
        if (this.reconnectAckTimeoutMs > 0) {
          this.reconnectAckTimer = window.setTimeout(() => {
            this.reconnectAckTimer = null;
            if (this.ws !== ws || !this.awaitingReconnectConfirmation) return;
            this.abortCurrentSocketForReconnect();
            this.handleUnexpectedSocketDrop();
          }, this.reconnectAckTimeoutMs);
        }
      } else {
        this.reconnectAttempt = 0;
        this.emitConnection('connected', 0);
      }

      // Flush any queued messages (excluding stale in-room actions)
      while (this.pendingQueue.length > 0) {
        const msg = this.pendingQueue.shift()!;
        if (NON_QUEUEABLE_IN_ROOM_ACTIONS.has(msg.type)) continue;
        this.sendImmediate(msg);
      }
    };

    ws.onmessage = (event) => {
      if (this.ws !== ws) return;
      // Any inbound message proves the socket is alive and cancels any pending pong watchdog
      this.clearPongTimer();

      let msg: ServerMessage;
      try {
        msg = JSON.parse(String(event.data)) as ServerMessage;
      } catch {
        return;
      }

      switch (msg.type) {
        case 'pong':
          break;
        case 'session_established':
          this.clearReconnectAckTimer();
          this.reconnectAttempt = 0;
          this.sessionToken = msg.sessionToken;
          this.roomCode = msg.roomCode;
          this.hasEverEstablishedRoom = true;
          this.awaitingReconnectConfirmation = false;
          writeStoredSession(
            { roomCode: msg.roomCode, sessionToken: msg.sessionToken },
            this.persistAcrossReloads
          );
          this.emitConnection('connected', 0);
          this.callbacks.onSessionEstablished?.({
            roomCode: msg.roomCode,
            fingerprint: computeSessionFingerprint(msg.sessionToken),
          });
          break;
        case 'room_state': {
          this.clearReconnectAckTimer();
          this.reconnectAttempt = 0;
          this.roomCode = msg.room.roomCode;
          if (this.sessionToken) {
            writeStoredSession(
              { roomCode: msg.room.roomCode, sessionToken: this.sessionToken },
              this.persistAcrossReloads
            );
          }
          const shouldConfirmReconnect = this.awaitingReconnectConfirmation;
          this.awaitingReconnectConfirmation = false;
          this.hasEverEstablishedRoom = true;
          this.emitConnection('connected', 0);
          this.callbacks.onRoomState(msg.room, {
            isReconnectSnapshot: shouldConfirmReconnect,
          });
          if (shouldConfirmReconnect) {
            this.callbacks.onReconnected?.(msg.room.roomCode);
          }
          break;
        }
        case 'notification':
          this.callbacks.onNotification(msg.notification);
          break;
        case 'session_superseded': {
          this.clearReconnectAckTimer();
          this.superseded = true;
          this.pendingQueue = [];
          this.clearReconnectTimer();
          this.closeSocketInternal(false);
          this.emitConnection('superseded', 0, msg.message);
          this.callbacks.onSessionSuperseded?.({
            roomCode: msg.roomCode,
            message: msg.message,
          });
          break;
        }
        case 'left_room':
          this.clearReconnectAckTimer();
          this.clearSessionState();
          this.closeSocketCleanly();
          this.callbacks.onLeftRoom(msg.reason, msg.message);
          break;
        case 'error':
          this.clearReconnectAckTimer();
          if (msg.code === 'SESSION_ACTIVE_ELSEWHERE') {
            const activeCode =
              this.roomCode ??
              readStoredSession(this.persistAcrossReloads, this.androidSessionTtlMs)?.roomCode ??
              '';
            this.awaitingReconnectConfirmation = false;
            this.closeSocketInternal(false);
            this.emitConnection('superseded', 0, msg.message);
            this.callbacks.onSessionActiveElsewhere?.({
              roomCode: activeCode,
              message: msg.message,
            });
            break;
          }
          if (msg.code === 'ROOM_NOT_FOUND' || msg.code === 'SESSION_INVALID') {
            const friendly = toFriendlySessionExpiredMessage(msg.code, msg.message);
            this.clearSessionState();
            this.closeSocketCleanly();
            this.callbacks.onSessionExpired(friendly);
            break;
          }
          this.callbacks.onError(msg.message, msg.code, msg.retryAfterMs);
          break;
        case 'room_closed':
          this.clearReconnectAckTimer();
          this.clearSessionState();
          this.closeSocketCleanly();
          this.callbacks.onRoomClosed(msg.reason);
          break;
        case 'finish_game_ack':
          if (msg.snapshot.matchStatus === 'ongoing') {
            this.clearSessionState();
            this.closeSocketCleanly();
          }
          this.callbacks.onFinishGameAck?.(msg.snapshot);
          break;
        case 'navigated_home':
          this.clearReconnectAckTimer();
          this.pendingQueue = [];
          this.markAwayOnHome(msg.roomCode);
          // Close socket cleanly WITHOUT wiping stored sessionToken so player can Rejoin Room!
          this.closeSocketCleanly();
          this.callbacks.onNavigatedHome?.({
            roomCode: msg.roomCode,
            tableName: msg.tableName,
            capacity: msg.capacity,
            seatCount: msg.seatCount,
            status: msg.status,
            isHost: msg.isHost,
            rematchActive: msg.rematchActive,
          });
          break;
        case 'emoji_reaction':
          this.callbacks.onEmojiReaction?.(msg.reaction);
          break;
        case 'chat_history':
          this.callbacks.onChatHistory?.(msg.roomCode, msg.messages);
          break;
        case 'chat_message':
          this.callbacks.onChatMessage?.(msg.message);
          break;
        case 'chat_report_ack':
          this.callbacks.onChatReportAck?.({
            messageId: msg.messageId,
            reportId: msg.reportId,
          });
          break;
        case 'voice_roster':
          this.callbacks.onVoiceRoster?.(msg.roomCode, msg.participants);
          break;
        case 'voice_signal':
          this.callbacks.onVoiceSignal?.(msg.roomCode, msg.fromPlayerId, msg.signal);
          break;
      }
    };

    ws.onclose = (event) => {
      if (this.ws !== ws) return;
      this.ws = null;
      this.clearAllSocketTimers();

      if (this.superseded) {
        return;
      }

      // Code 4001 indicates this socket was intentionally superseded by a newer connection
      if (event.code === 4001) {
        const roomCode =
          this.roomCode ??
          readStoredSession(this.persistAcrossReloads, this.androidSessionTtlMs)?.roomCode ??
          '';
        const reason = 'This game session was opened in another tab or window.';
        this.superseded = true;
        this.clearReconnectTimer();
        this.emitConnection('superseded', 0, reason);
        this.callbacks.onSessionSuperseded?.({ roomCode, message: reason });
        return;
      }

      this.handleUnexpectedSocketDrop();
    };

    ws.onerror = () => {
      // Handled gracefully by onclose / connectTimeout auto-reconnect
    };
  }

  private closeSocketInternal(emitDisconnected: boolean): void {
    this.manualClose = true;
    this.clearAllSocketTimers();
    this.clearReconnectTimer();
    if (this.ws) {
      const socket = this.ws;
      this.ws = null;
      socket.onopen = null;
      socket.onmessage = null;
      socket.onclose = null;
      socket.onerror = null;
      try {
        socket.close();
      } catch {
        // ignore close errors
      }
    }
    if (emitDisconnected) {
      this.emitConnection('disconnected', 0);
    }
  }

  private closeSocketCleanly(): void {
    this.closeSocketInternal(true);
  }

  private sendImmediate(msg: ClientMessage): boolean {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      try {
        this.ws.send(JSON.stringify(msg));
        return true;
      } catch {
        // On Android WebView, sending on a half-open socket reclaimed during OEM backgrounding
        // can throw synchronously; abort and reconnect immediately rather than stalling.
        this.abortCurrentSocketForReconnect();
        this.handleUnexpectedSocketDrop({ immediate: true });
        return false;
      }
    }
    return false;
  }

  public send(msg: ClientMessage): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      if (this.sendImmediate(msg)) {
        return;
      }
      if (msg.type === 'play_card') {
        this.callbacks.onError('Reconnecting to server — please play your card once connected.');
        return;
      }
      if (SILENT_DROP_WHEN_DISCONNECTED.has(msg.type)) {
        return;
      }
      if (NON_QUEUEABLE_IN_ROOM_ACTIONS.has(msg.type)) {
        this.callbacks.onError('Reconnecting to server — please try again once connected.');
        return;
      }
      this.pendingQueue.push(msg);
      return;
    }
    if (this.superseded) {
      if (SILENT_DROP_WHEN_DISCONNECTED.has(msg.type)) return;
      this.callbacks.onError('This session is active in another tab. Switch back to play here.');
      return;
    }
    if (SILENT_DROP_WHEN_DISCONNECTED.has(msg.type)) {
      return;
    }
    // Never buffer in-room mutations across a disconnected socket so reconnect cannot duplicate or apply stale actions
    if (msg.type === 'play_card') {
      this.callbacks.onError('Reconnecting to server — please play your card once connected.');
      this.connect();
      return;
    }
    if (NON_QUEUEABLE_IN_ROOM_ACTIONS.has(msg.type)) {
      this.callbacks.onError('Reconnecting to server — please try again once connected.');
      this.connect();
      return;
    }
    // Deduplicate pending create_room / join_room actions so rapid taps never send duplicates
    if (msg.type === 'create_room' || msg.type === 'join_room') {
      this.pendingQueue = this.pendingQueue.filter(
        (m) => m.type !== 'create_room' && m.type !== 'join_room'
      );
    }
    this.pendingQueue.push(msg);
    this.connect();
  }

  /**
   * Called on window beforeunload: closes the socket cleanly so a real browser refresh
   * releases the server slot immediately, while still permitting automatic foreground
   * recovery if the page was NOT actually unloaded (e.g., Android WebView intercepting
   * an external WhatsApp/SMS intent).
   */
  public prepareForUnload(): void {
    this.pendingQueue = [];
    this.pausedForUnload = true;
    this.closeSocketCleanly();
  }

  public markAwayOnHome(roomCode: string): void {
    if (typeof window === 'undefined') return;
    try {
      window.sessionStorage?.setItem(AWAY_ON_HOME_KEY, roomCode.trim().toUpperCase());
    } catch {
      // ignore storage errors
    }
  }

  public clearAwayOnHome(): void {
    if (typeof window === 'undefined') return;
    try {
      window.sessionStorage?.removeItem(AWAY_ON_HOME_KEY);
    } catch {
      // ignore storage errors
    }
  }

  public isAwayOnHomeFor(roomCode: string): boolean {
    if (typeof window === 'undefined') return false;
    try {
      const saved = window.sessionStorage?.getItem(AWAY_ON_HOME_KEY);
      return Boolean(saved && saved === roomCode.trim().toUpperCase());
    } catch {
      return false;
    }
  }

  public async checkStoredRejoinableRoom(): Promise<RejoinableRoomSummary | null> {
    const stored = readStoredSession(this.persistAcrossReloads, this.androidSessionTtlMs);
    if (!stored) return null;
    try {
      const res = await fetch('/api/rooms/session-status', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        cache: 'no-store',
        body: JSON.stringify({
          roomCode: stored.roomCode,
          sessionToken: stored.sessionToken,
        }),
      });
      if (!res.ok) return null;
      const data = (await res.json()) as RejoinableRoomSummary | { valid: false };
      if (data && data.valid === true) {
        return data;
      }
      this.clearAwayOnHome();
      this.clearSessionState();
      return null;
    } catch {
      return null;
    }
  }

  public async leaveStoredSessionPermanently(): Promise<boolean> {
    const stored = readStoredSession(this.persistAcrossReloads, this.androidSessionTtlMs);
    this.clearAwayOnHome();
    this.clearSessionState();
    this.closeSocketCleanly();
    if (!stored) return true;
    try {
      const res = await fetch('/api/rooms/leave-session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        cache: 'no-store',
        body: JSON.stringify({
          roomCode: stored.roomCode,
          sessionToken: stored.sessionToken,
        }),
      });
      return res.ok;
    } catch {
      return false;
    }
  }

  public disconnect(options: { preserveStoredSession?: boolean } = {}): void {
    this.pausedForUnload = false;
    if (!options.preserveStoredSession) {
      this.clearAwayOnHome();
      this.clearSessionState();
    } else {
      this.pendingQueue = [];
    }
    this.closeSocketCleanly();
  }

  /**
   * Full lifecycle teardown (removes window/document foreground listeners and closes socket).
   */
  public dispose(options: { preserveStoredSession?: boolean } = {}): void {
    this.disposed = true;
    this.removeLifecycleListeners?.();
    this.removeLifecycleListeners = null;
    this.disconnect(options);
  }
}

export async function fetchPublicRoomsResult(
  signal?: AbortSignal
): Promise<{ ok: true; rooms: PublicRoomSummary[] } | { ok: false; error: string }> {
  try {
    const res = await fetch('/api/rooms/public', { cache: 'no-store', signal });
    if (!res.ok) {
      return { ok: false, error: 'Could not load public rooms from the server.' };
    }
    const data = (await res.json()) as { rooms?: PublicRoomSummary[] };
    return { ok: true, rooms: Array.isArray(data.rooms) ? data.rooms : [] };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return { ok: false, error: '' };
    }
    return { ok: false, error: 'Unable to reach game server right now.' };
  }
}

export async function fetchPublicRooms(): Promise<PublicRoomSummary[]> {
  const res = await fetchPublicRoomsResult();
  return res.ok ? res.rooms : [];
}

export async function validateRoomInvite(
  code: string,
  invite?: string
): Promise<
  | { ok: true; room: PublicRoomSummary; visibility: RoomVisibility }
  | { ok: false; error: string }
> {
  try {
    const params = new URLSearchParams({ code: code.trim().toUpperCase() });
    if (invite) params.set('invite', invite);
    const res = await fetch(`/api/rooms/validate?${params.toString()}`, { cache: 'no-store' });
    const data = (await res.json()) as
      | { ok: true; room: PublicRoomSummary; visibility: RoomVisibility }
      | { ok: false; error: string };
    return data;
  } catch {
    return { ok: false, error: 'Unable to reach game server right now.' };
  }
}
