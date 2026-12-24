import crypto from 'node:crypto';
import {
  canVoluntarilyExit,
  chooseBotCard,
  chooseRandomLegalCard,
  continueAfterTrick,
  createInitialGameState,
  formatCard,
  handleMissedTurn,
  isDifficultyMode,
  markPlayerConnection,
  playCard,
  randomizeRematchSeatingOrder,
  removePlayerAndRedistribute,
  resolveRemainingBotMatch,
  type DifficultyMode,
  type GameState,
  type PlayerConfig,
} from '../engine/index.ts';
import {
  getBotAvatarById,
  pickUniqueBotAvatar,
  pickUniqueCharacterAvatar,
} from '../lib/botAvatars.ts';
import { sanitizeAvatarRouteUrl } from '../lib/customAvatar.ts';
import { DEFAULT_TURN_TIMER_SECONDS, type TurnTimerSeconds } from '../lib/settings.ts';
import { cloneTrickOutcome } from '../lib/trickHistory.ts';
import { ONLINE_GAME_TIMINGS } from '../lib/gameTimings.ts';
import { derivePlayerExpressionStates } from '../lib/facialExpressions.ts';
import { EMOJI_COOLDOWN_MS, isValidTableEmojiId } from '../lib/tableEmojis.ts';
import {
  CHAT_MAX_HISTORY,
  CHAT_REPORT_RETENTION_MS,
  evaluateChatRateLimit,
  isOnlineRoomChatAvailable,
  normalizeChatReportReason,
  sanitizeAndFilterChatMessage,
} from '../lib/chatModeration.ts';
import type {
  ClientGameStateView,
  ClientRoomState,
  FinishedGameSnapshot,
  FinishedGameStanding,
  PendingHostTransfer,
  PublicRoomSummary,
  RejoinableRoomSummary,
  RematchState,
  RoomChatMessage,
  RoomNotification,
  RoomSeat,
  RoomStatus,
  RoomVisibility,
  TableEmojiEvent,
  VoiceParticipantState,
  VoiceSignalPayload,
} from './roomTypes.ts';

const AVATAR_COLORS = [
  '#E59A00',
  '#2E6340',
  '#D95732',
  '#3A6B8A',
  '#8B5E83',
  '#B57435',
  '#0D9488',
  '#7C3AED',
  '#DB2777',
  '#4F46E5',
  '#65A30D',
  '#0284C7',
];

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export const ALLOWED_TURN_TIMER_SECONDS = [0, 10, 15, 20, 30] as const;
export const DEFAULT_WAITING_HOST_DISCONNECT_GRACE_MS = 20_000;
const MAX_EXPIRED_CODES = 1000;

export function isValidTurnTimerSeconds(value: unknown): value is TurnTimerSeconds {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    (ALLOWED_TURN_TIMER_SECONDS as readonly number[]).includes(value)
  );
}

function sanitizeDisplayText(raw: string, maxLen: number): string {
  // Strip control characters and collapse repeated whitespace
  return raw
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

export interface InternalRoom {
  roomCode: string;
  tableName: string;
  visibility: RoomVisibility;
  capacity: number;
  status: RoomStatus;
  difficulty: DifficultyMode;
  inviteToken: string;
  revokedTokens: Set<string>;
  hostPlayerId: string | null;
  aiHostActive: boolean;
  suspendedHostId: string | null;
  pendingHostTransfer: PendingHostTransfer | null;
  turnTimerSeconds: TurnTimerSeconds;
  turnDeadlineAt: number | null;
  trickResolutionEndsAt: number | null;
  trickResolutionDurationMs: number | null;
  vacancyExpiresAt: number | null;
  hostGraceExpiresAt: number | null;
  seats: RoomSeat[];
  sessionTokens: Map<string, string>; // sessionToken -> playerId
  seatProfileIds: Map<string, string>; // seatPlayerId -> permanent profilePlayerId
  seatVerifiedRegistered: Map<string, boolean>; // seatPlayerId -> verified registered account flag
  matchId: string | null;
  matchStartedAt: number | null;
  matchParticipantProfiles: Map<string, string>; // snapshotted at match start
  matchVerifiedProfileIds: Set<string>; // snapshotted at match start
  matchIsRanked: boolean;
  matchRankedPlayerCount: number | null;
  matchRankedReason: string;
  departedSafePlayerIds: Set<string>;
  removedPlayerIds: Set<string>;
  gameState: GameState | null;
  rematch: RematchState | null;
  emojiCooldownByPlayer: Map<string, number>;
  chatMessages: RoomChatMessage[];
  chatTimestampsByPlayer: Map<string, number[]>;
  chatReportedKeys: Set<string>;
  voiceStates: Map<string, { enabled: boolean; micMuted: boolean; speaking: boolean }>;
  closeReason: string | null;
  createdAt: number;
  lastActivityAt: number;
  finishedAt: number | null;
  /** Monotonic state version incremented on every mutation/broadcast so clients drop delayed/out-of-order frames */
  stateVersion: number;
  // Server timers
  turnTimer?: ReturnType<typeof setTimeout>;
  botTimer?: ReturnType<typeof setTimeout>;
  trickTimer?: ReturnType<typeof setTimeout>;
  vacancyTimer?: ReturnType<typeof setTimeout>;
  rematchTimer?: ReturnType<typeof setTimeout>;
  aiStartTimer?: ReturnType<typeof setTimeout>;
  hostGraceTimer?: ReturnType<typeof setTimeout>;
}

export interface RoomEventSink {
  onRoomUpdated: (room: InternalRoom) => void;
  onNotification: (room: InternalRoom, notification: RoomNotification) => void;
  onRoomClosed: (roomCode: string, reason: string, memberPlayerIds: string[]) => void;
  onPlayerKicked?: (roomCode: string, playerId: string, reason: string) => void;
  onRoomCodeChanged?: (oldCode: string, newCode: string, room: InternalRoom) => void;
  onPlayerDetached?: (roomCode: string, playerId: string, reason: string) => void;
  onMatchStarted?: (room: InternalRoom) => void;
  onPlayerDepartedSafe?: (room: InternalRoom, playerId: string, finishOrder: number) => void;
  onMatchCompleted?: (room: InternalRoom) => void;
  onMatchAbandoned?: (room: InternalRoom, reason: string) => void;
  onEmojiReaction?: (room: InternalRoom, reaction: TableEmojiEvent) => void;
  onChatMessage?: (room: InternalRoom, message: RoomChatMessage) => void;
  onVoiceRosterUpdated?: (room: InternalRoom, participants: VoiceParticipantState[]) => void;
  onVoiceSignal?: (
    room: InternalRoom,
    fromPlayerId: string,
    targetPlayerId: string,
    signal: VoiceSignalPayload
  ) => void;
}

export interface RoomManagerOptions {
  publicVacancyTimeoutMs?: number; // Default: 120_000 (2 minutes per Section 18)
  rematchTimeoutMs?: number; // Default: 30_000 (30 seconds per Section 20)
  botDelayMs?: number; // Default: 1500ms
  trickSuccessDelayMs?: number; // Default: 2000ms
  trickFailDelayMs?: number; // Default: 5000ms
  aiAutoStartDelayMs?: number; // Default: 1200ms
  waitingHostDisconnectGraceMs?: number; // Default: 20_000ms (20s waiting-lobby grace before AI Room Host takeover)
  disconnectedFallbackTimerSeconds?: number; // Default: 15s fallback when turnTimerSeconds === 0
  maxActiveRooms?: number; // Default: 200
  idleWaitingTimeoutMs?: number; // Default: 30 minutes
  abandonedWaitingTimeoutMs?: number; // Default: 5 minutes (0 connected humans in waiting room)
  finishedRoomTimeoutMs?: number; // Default: 15 minutes
  cleanupIntervalMs?: number; // Default: 60s (0 disables background sweeper)
  rng?: () => number;
  seatShuffleRng?: () => number;
}

export class RoomManager {
  private rooms = new Map<string, InternalRoom>();
  private expiredRoomCodes = new Set<string>();
  private sink: RoomEventSink;
  private opts: Required<Omit<RoomManagerOptions, 'seatShuffleRng'>>;
  private readonly hasCustomRng: boolean;
  private readonly customSeatShuffleRng?: () => number;
  private cleanupTimer?: ReturnType<typeof setInterval>;

  constructor(sink: RoomEventSink, options: RoomManagerOptions = {}) {
    this.sink = sink;
    this.hasCustomRng = typeof options.rng === 'function';
    this.customSeatShuffleRng = options.seatShuffleRng;
    this.opts = {
      publicVacancyTimeoutMs: options.publicVacancyTimeoutMs ?? 120_000,
      rematchTimeoutMs: options.rematchTimeoutMs ?? 30_000,
      botDelayMs: options.botDelayMs ?? ONLINE_GAME_TIMINGS.botDelayMs,
      trickSuccessDelayMs: options.trickSuccessDelayMs ?? ONLINE_GAME_TIMINGS.trickSuccessMs,
      trickFailDelayMs: options.trickFailDelayMs ?? ONLINE_GAME_TIMINGS.trickFailedMs,
      aiAutoStartDelayMs: options.aiAutoStartDelayMs ?? 1200,
      waitingHostDisconnectGraceMs:
        options.waitingHostDisconnectGraceMs ?? DEFAULT_WAITING_HOST_DISCONNECT_GRACE_MS,
      disconnectedFallbackTimerSeconds: options.disconnectedFallbackTimerSeconds ?? 15,
      maxActiveRooms: options.maxActiveRooms ?? 200,
      idleWaitingTimeoutMs: options.idleWaitingTimeoutMs ?? 30 * 60 * 1000,
      abandonedWaitingTimeoutMs: options.abandonedWaitingTimeoutMs ?? 5 * 60 * 1000,
      finishedRoomTimeoutMs: options.finishedRoomTimeoutMs ?? 15 * 60 * 1000,
      cleanupIntervalMs: options.cleanupIntervalMs ?? 60_000,
      rng: options.rng ?? Math.random,
    };

    if (this.opts.cleanupIntervalMs > 0) {
      this.cleanupTimer = setInterval(() => {
        this.cleanupStaleRooms();
      }, this.opts.cleanupIntervalMs);
      if (typeof this.cleanupTimer.unref === 'function') {
        this.cleanupTimer.unref();
      }
    }
  }

  private getSeatShuffleRng(): () => number {
    if (this.customSeatShuffleRng) {
      return this.customSeatShuffleRng;
    }
    if (this.hasCustomRng) {
      return this.opts.rng;
    }
    return () => crypto.randomInt(0, 0x1_0000_0000) / 0x1_0000_0000;
  }

  private generateCode(): string {
    for (let attempt = 0; attempt < 50; attempt++) {
      let code = '';
      for (let i = 0; i < 6; i++) {
        const idx = this.hasCustomRng
          ? Math.floor(this.opts.rng() * CODE_CHARS.length)
          : crypto.randomInt(CODE_CHARS.length);
        code += CODE_CHARS[idx];
      }
      if (!this.rooms.has(code) && !this.expiredRoomCodes.has(code)) return code;
    }
    return crypto.randomBytes(3).toString('hex').toUpperCase();
  }

  private generateToken(): string {
    return crypto.randomBytes(18).toString('hex');
  }

  private emitNote(
    room: InternalRoom,
    kind: RoomNotification['kind'],
    message: string,
    targetPlayerId?: string
  ): void {
    this.sink.onNotification(room, {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      kind,
      message,
      timestamp: Date.now(),
      targetPlayerId,
    });
  }

  private clearAllTimers(room: InternalRoom): void {
    if (room.turnTimer) clearTimeout(room.turnTimer);
    if (room.botTimer) clearTimeout(room.botTimer);
    if (room.trickTimer) clearTimeout(room.trickTimer);
    if (room.vacancyTimer) clearTimeout(room.vacancyTimer);
    if (room.rematchTimer) clearTimeout(room.rematchTimer);
    if (room.aiStartTimer) clearTimeout(room.aiStartTimer);
    if (room.hostGraceTimer) clearTimeout(room.hostGraceTimer);
    room.turnTimer = undefined;
    room.botTimer = undefined;
    room.trickTimer = undefined;
    room.vacancyTimer = undefined;
    room.rematchTimer = undefined;
    room.aiStartTimer = undefined;
    room.hostGraceTimer = undefined;
    room.turnDeadlineAt = null;
    room.trickResolutionEndsAt = null;
    room.trickResolutionDurationMs = null;
    room.hostGraceExpiresAt = null;
  }

  private recordExpiredCode(code: string): void {
    this.expiredRoomCodes.add(code);
    if (this.expiredRoomCodes.size > MAX_EXPIRED_CODES) {
      const oldest = this.expiredRoomCodes.values().next().value;
      if (oldest) this.expiredRoomCodes.delete(oldest);
    }
  }

  private touchRoom(room: InternalRoom): void {
    room.lastActivityAt = Date.now();
    room.stateVersion += 1;
  }

  private revokePlayerTokens(room: InternalRoom, playerId: string): void {
    for (const [tok, pid] of room.sessionTokens.entries()) {
      if (pid === playerId) room.sessionTokens.delete(tok);
    }
  }

  private cancelAiStartTimer(room: InternalRoom): void {
    if (room.aiStartTimer) {
      clearTimeout(room.aiStartTimer);
      room.aiStartTimer = undefined;
    }
  }

  private cancelHostGraceTimer(room: InternalRoom): void {
    if (room.hostGraceTimer) {
      clearTimeout(room.hostGraceTimer);
      room.hostGraceTimer = undefined;
    }
    room.hostGraceExpiresAt = null;
  }

  private isConnectedHost(room: InternalRoom, playerId: string): boolean {
    if (room.hostPlayerId !== playerId) return false;
    return room.seats.some((s) => s.playerId === playerId && s.type === 'human' && s.connected);
  }

  private evaluateRoomRankedStatus(
    room: InternalRoom,
    seatsOverride?: readonly RoomSeat[]
  ): {
    isRankedEligible: boolean;
    rankedPlayerCount: number | null;
    registeredPlayerCount: number;
    hasBots: boolean;
    reason: string;
  } {
    const seats = seatsOverride ?? room.seats;
    const hasBots = seats.some((s) => s.type === 'bot');
    const registeredPlayerCount = seats.filter(
      (s) => s.type === 'human' && room.seatVerifiedRegistered.get(s.playerId) === true
    ).length;

    if (room.visibility !== 'public') {
      return {
        isRankedEligible: false,
        rankedPlayerCount: null,
        registeredPlayerCount,
        hasBots,
        reason: 'Private rooms are unranked.',
      };
    }

    if (hasBots) {
      return {
        isRankedEligible: false,
        rankedPlayerCount: seats.length >= 2 && seats.length <= 12 ? seats.length : null,
        registeredPlayerCount,
        hasBots,
        reason: 'Unranked — bot-filled seats are not eligible for ranked play.',
      };
    }

    if (room.status === 'waiting') {
      // While waiting in lobby: a public table with no bots is Ranked-eligible once >=2 verified registered players start (or currently seated)
      if (registeredPlayerCount >= 2) {
        return {
          isRankedEligible: true,
          rankedPlayerCount: room.capacity,
          registeredPlayerCount,
          hasBots: false,
          reason: `Ranked ${room.capacity}P Public Match (${registeredPlayerCount} verified players)`,
        };
      }
      if (seats.length < 2 && registeredPlayerCount >= 1) {
        return {
          isRankedEligible: true,
          rankedPlayerCount: room.capacity,
          registeredPlayerCount,
          hasBots: false,
          reason: 'Ranked eligible — starts Ranked once at least 2 verified players join with no bots.',
        };
      }
      return {
        isRankedEligible: false,
        rankedPlayerCount: room.capacity,
        registeredPlayerCount,
        hasBots: false,
        reason: 'Unranked — requires at least 2 verified registered players and no bots to count toward leaderboards.',
      };
    }

    // Once playing or finished, preserve the exact locked match-start determination
    return {
      isRankedEligible: room.matchIsRanked,
      rankedPlayerCount: room.matchRankedPlayerCount,
      registeredPlayerCount,
      hasBots,
      reason: room.matchRankedReason,
    };
  }

  private buildPublicRoomSummary(room: InternalRoom): PublicRoomSummary {
    const hostSeat = room.hostPlayerId
      ? room.seats.find((s) => s.playerId === room.hostPlayerId)
      : null;
    const hostName = hostSeat
      ? hostSeat.name
      : room.aiHostActive
        ? 'AI Room Host'
        : room.seats.find((s) => s.type === 'human')?.name ?? 'Host';
    const availableSeats = Math.max(0, room.capacity - room.seats.length);
    const isFull = room.seats.length >= room.capacity;
    const joinable = room.status === 'waiting' && !isFull;
    const rankedInfo = this.evaluateRoomRankedStatus(room);

    return {
      roomCode: room.roomCode,
      tableName: room.tableName,
      hostName,
      capacity: room.capacity,
      playerCount: room.seats.length,
      availableSeats,
      isFull,
      joinable,
      status: room.status,
      difficulty: room.difficulty,
      turnTimerSeconds: room.turnTimerSeconds,
      aiHostActive: room.aiHostActive,
      vacancyExpiresAt: room.vacancyExpiresAt,
      isRankedEligible: rankedInfo.isRankedEligible,
      rankedStatusReason: rankedInfo.reason,
      registeredPlayerCount: rankedInfo.registeredPlayerCount,
      hasBots: rankedInfo.hasBots,
    };
  }

  public getRoomCount(): number {
    return this.rooms.size;
  }

  /**
   * Returns matchIds for all currently active in-memory online matches so the
   * server process can periodically renew their database ownership leases.
   */
  public getActiveOnlineMatchIds(): string[] {
    const activeIds: string[] = [];
    for (const room of this.rooms.values()) {
      if (room.status === 'playing' && room.matchId) {
        activeIds.push(room.matchId);
      }
    }
    return activeIds;
  }

  /**
   * Cleans up abandoned waiting rooms, idle waiting rooms, and completed finished rooms.
   * NEVER removes an active game in 'playing' status.
   */
  public cleanupStaleRooms(now = Date.now()): number {
    const toClose: Array<{ room: InternalRoom; reason: string }> = [];

    for (const room of this.rooms.values()) {
      // Safety invariant: NEVER clean up active games while playing!
      if (room.status === 'playing') continue;

      if (room.status === 'waiting') {
        const connectedHumans = room.seats.filter((s) => s.type === 'human' && s.connected).length;
        const idleMs = now - room.lastActivityAt;
        if (connectedHumans === 0 && idleMs >= this.opts.abandonedWaitingTimeoutMs) {
          toClose.push({
            room,
            reason: 'Room closed automatically because all players disconnected.',
          });
        } else if (idleMs >= this.opts.idleWaitingTimeoutMs) {
          toClose.push({
            room,
            reason: 'Room closed automatically due to inactivity.',
          });
        }
      } else if (room.status === 'finished') {
        const refTime = Math.max(room.lastActivityAt, room.finishedAt ?? room.lastActivityAt);
        const elapsedMs = now - refTime;
        const hasActiveRematch = room.rematch !== null && room.rematch.expiresAt > now;
        if (!hasActiveRematch && elapsedMs >= this.opts.finishedRoomTimeoutMs) {
          toClose.push({
            room,
            reason: 'Completed room expired after inactivity.',
          });
        }
      }
    }

    for (const entry of toClose) {
      this.closeRoom(entry.room, entry.reason);
    }
    return toClose.length;
  }

  public disposeAll(): void {
    if (this.cleanupTimer) {
      clearInterval(this.cleanupTimer);
      this.cleanupTimer = undefined;
    }
    for (const room of this.rooms.values()) {
      this.clearAllTimers(room);
    }
    this.rooms.clear();
  }

  public getRoom(roomCode: string): InternalRoom | undefined {
    return this.rooms.get(roomCode.trim().toUpperCase());
  }

  public getPublicRooms(): PublicRoomSummary[] {
    // Reclaim any expired waiting/finished rooms so stale rooms never appear in discovery
    this.cleanupStaleRooms();

    const list: Array<{ summary: PublicRoomSummary; createdAt: number }> = [];
    for (const room of this.rooms.values()) {
      if (room.visibility !== 'public') continue;
      if (room.status !== 'waiting' && room.status !== 'playing') continue;
      list.push({
        summary: this.buildPublicRoomSummary(room),
        createdAt: room.createdAt,
      });
    }

    const rank = (s: PublicRoomSummary): number => {
      if (s.joinable) return 0; // Open waiting rooms first
      if (s.status === 'waiting') return 1; // Full waiting rooms next
      return 2; // In-progress public rooms last
    };

    return list
      .sort((a, b) => {
        const diff = rank(a.summary) - rank(b.summary);
        if (diff !== 0) return diff;
        return b.createdAt - a.createdAt;
      })
      .map((entry) => entry.summary);
  }

  public validateRoomAccess(
    roomCode: string,
    inviteToken?: string
  ): { ok: true; room: PublicRoomSummary; visibility: RoomVisibility } | { ok: false; error: string } {
    const code = roomCode.trim().toUpperCase();
    const room = this.rooms.get(code);
    if (!room) {
      if (this.expiredRoomCodes.has(code)) {
        return { ok: false, error: 'This room code has expired or been replaced.' };
      }
      return { ok: false, error: 'Room not found. Double-check the 6-character code.' };
    }
    if (room.status === 'closed') {
      return { ok: false, error: room.closeReason ?? 'This room has been closed.' };
    }
    if (room.status !== 'waiting') {
      return { ok: false, error: 'This game has already started.' };
    }
    if (inviteToken) {
      if (room.revokedTokens.has(inviteToken)) {
        return { ok: false, error: 'This invitation link has been revoked by the host.' };
      }
      if (inviteToken !== room.inviteToken) {
        return { ok: false, error: 'This invitation link is invalid or expired.' };
      }
    }
    if (room.seats.length >= room.capacity) {
      return { ok: false, error: 'Room Full — all seats are taken.' };
    }
    return {
      ok: true,
      visibility: room.visibility,
      room: this.buildPublicRoomSummary(room),
    };
  }

  /**
   * Builds a strictly sanitized ClientRoomState for a specific viewer so opponent hands are NEVER leaked.
   */
  public buildClientView(room: InternalRoom, viewerPlayerId: string): ClientRoomState {
    let sanitizedGame: ClientGameStateView | null = null;

    if (room.gameState) {
      const isFinished = room.gameState.phase === 'finished';
      // Expose the complete chronological trick history safely once the match finishes.
      // During active gameplay, never send full historical tricks over the wire
      // (Medium mode hints only need the single most recent outcome; Hard mode receives none).
      const safeTrickHistory = isFinished
        ? room.gameState.trickHistory.map(cloneTrickOutcome)
        : room.difficulty === 'hard'
          ? []
          : room.gameState.lastOutcome
            ? [cloneTrickOutcome(room.gameState.lastOutcome)]
            : [];

      const playerExpressions = derivePlayerExpressionStates({
        playerIds: room.gameState.players.map((p) => p.id),
        trickHistory: room.gameState.trickHistory,
        lastOutcome: room.gameState.lastOutcome,
        phase: room.gameState.phase,
        donkeyPlayerId: room.gameState.donkeyPlayerId,
        finishedPlayerIds: room.gameState.players
          .filter((p) => p.finished)
          .map((p) => p.id),
      });

      sanitizedGame = {
        ...room.gameState,
        lastOutcome: room.gameState.lastOutcome
          ? cloneTrickOutcome(room.gameState.lastOutcome)
          : null,
        trickHistory: safeTrickHistory,
        playerExpressions,
        players: room.gameState.players.map((p) => {
          const revealHand =
            p.id === viewerPlayerId ||
            (isFinished && p.id === room.gameState?.donkeyPlayerId);
          return {
            id: p.id,
            name: p.name,
            type: p.type,
            seatIndex: p.seatIndex,
            cardCount: p.hand.length,
            hand: revealHand ? [...p.hand] : [],
            finished: p.finished,
            finishOrder: p.finishOrder,
            removed: p.removed,
            connected: p.connected,
            consecutiveMissedTurns: p.consecutiveMissedTurns,
            avatarColor: p.avatarColor,
            departedSafe: room.departedSafePlayerIds.has(p.id),
            ...((p.avatarId ?? p.botAvatarId)
              ? {
                  avatarId: p.avatarId ?? p.botAvatarId,
                  botAvatarId: p.avatarId ?? p.botAvatarId,
                }
              : {}),
            ...(p.type === 'human' && sanitizeAvatarRouteUrl(p.customAvatarUrl)
              ? { customAvatarUrl: sanitizeAvatarRouteUrl(p.customAvatarUrl) }
              : {}),
          };
        }),
      };
    }

    return {
      roomCode: room.roomCode,
      tableName: room.tableName,
      visibility: room.visibility,
      capacity: room.capacity,
      status: room.status,
      difficulty: room.difficulty,
      inviteToken: room.inviteToken,
      hostPlayerId: room.hostPlayerId,
      aiHostActive: room.aiHostActive,
      suspendedHostId: room.suspendedHostId,
      pendingHostTransfer: room.pendingHostTransfer,
      turnTimerSeconds: room.turnTimerSeconds,
      turnDeadlineAt: room.turnDeadlineAt,
      trickResolutionEndsAt: room.trickResolutionEndsAt,
      trickResolutionDurationMs: room.trickResolutionDurationMs,
      vacancyExpiresAt: room.vacancyExpiresAt,
      hostGraceExpiresAt: room.hostGraceExpiresAt,
      seats: room.seats.map((s) => ({
        ...s,
        customAvatarUrl:
          s.type === 'human' ? sanitizeAvatarRouteUrl(s.customAvatarUrl) : undefined,
        profilePlayerId: room.seatProfileIds.get(s.playerId),
        isVerifiedRegistered: room.seatVerifiedRegistered.get(s.playerId) === true,
      })),
      gameState: sanitizedGame,
      rematch: room.rematch ? { ...room.rematch, votes: { ...room.rematch.votes } } : null,
      yourPlayerId: viewerPlayerId,
      matchId: room.matchId,
      createdAt: room.createdAt,
      stateVersion: room.stateVersion,
      isRankedEligible: this.evaluateRoomRankedStatus(room).isRankedEligible,
      rankedPlayerCount: this.evaluateRoomRankedStatus(room).rankedPlayerCount,
      rankedStatusReason: this.evaluateRoomRankedStatus(room).reason,
      removedFromOngoingGame: room.removedPlayerIds.has(viewerPlayerId),
      closeReason: room.closeReason,
    };
  }

  public createRoom(params: {
    playerName: string;
    tableName?: string;
    capacity: number;
    visibility: RoomVisibility;
    turnTimerSeconds?: unknown;
    difficulty?: DifficultyMode;
    avatarId?: string;
    savedAvatarId?: string;
    customAvatarUrl?: string;
    profilePlayerId?: string;
    isVerifiedRegistered?: boolean;
  }):
    | { ok: true; room: InternalRoom; playerId: string; sessionToken: string }
    | { ok: false; error: string } {
    if (!Number.isInteger(params.capacity) || params.capacity < 2 || params.capacity > 12) {
      return { ok: false, error: 'Room capacity must be between 2 and 12 players.' };
    }

    // Validate turnTimerSeconds authoritatively on room creation
    let turnTimerSeconds: TurnTimerSeconds = DEFAULT_TURN_TIMER_SECONDS;
    if (params.turnTimerSeconds !== undefined) {
      if (!isValidTurnTimerSeconds(params.turnTimerSeconds)) {
        return {
          ok: false,
          error: 'Invalid turn timer option. Allowed values: Off (0s), 10s, 15s, 20s, or 30s.',
        };
      }
      turnTimerSeconds = params.turnTimerSeconds;
    }

    // Reclaim stale waiting/completed rooms before checking capacity limit
    if (this.rooms.size >= this.opts.maxActiveRooms) {
      this.cleanupStaleRooms();
      if (this.rooms.size >= this.opts.maxActiveRooms) {
        return {
          ok: false,
          error: 'Server is currently at room capacity. Please try again in a moment.',
        };
      }
    }

    const cleanName = sanitizeDisplayText(params.playerName, 20) || 'Player 1';
    const cleanTable =
      sanitizeDisplayText(params.tableName ?? '', 28) || `${cleanName}’s Room`;
    const difficulty: DifficultyMode = isDifficultyMode(params.difficulty)
      ? params.difficulty
      : 'easy';

    const roomCode = this.generateCode();
    const playerId = `u_${crypto.randomBytes(6).toString('hex')}`;
    const sessionToken = this.generateToken();
    const now = Date.now();

    const { profile: hostAvatar } = pickUniqueCharacterAvatar({
      savedAvatarId: params.savedAvatarId,
      preferredAvatarId: params.avatarId,
      usedAvatarIds: [],
      rng: this.opts.rng,
    });

    const seat: RoomSeat = {
      playerId,
      name: cleanName,
      type: 'human',
      connected: true,
      presence: 'active',
      avatarColor: hostAvatar.accentColor,
      avatarId: hostAvatar.id,
      botAvatarId: hostAvatar.id,
      ...(sanitizeAvatarRouteUrl(params.customAvatarUrl)
        ? { customAvatarUrl: sanitizeAvatarRouteUrl(params.customAvatarUrl) }
        : {}),
      joinedAt: now,
    };

    const room: InternalRoom = {
      roomCode,
      tableName: cleanTable,
      visibility: params.visibility,
      capacity: params.capacity,
      status: 'waiting',
      difficulty,
      inviteToken: this.generateToken(),
      revokedTokens: new Set(),
      hostPlayerId: playerId,
      aiHostActive: false,
      suspendedHostId: null,
      pendingHostTransfer: null,
      turnTimerSeconds,
      turnDeadlineAt: null,
      trickResolutionEndsAt: null,
      trickResolutionDurationMs: null,
      vacancyExpiresAt: null,
      hostGraceExpiresAt: null,
      seats: [seat],
      sessionTokens: new Map([[sessionToken, playerId]]),
      seatProfileIds: params.profilePlayerId
        ? new Map([[playerId, params.profilePlayerId]])
        : new Map(),
      seatVerifiedRegistered: new Map([[playerId, Boolean(params.isVerifiedRegistered)]]),
      matchId: null,
      matchStartedAt: null,
      matchParticipantProfiles: new Map(),
      matchVerifiedProfileIds: new Set(),
      matchIsRanked: false,
      matchRankedPlayerCount: null,
      matchRankedReason: params.visibility === 'public' ? 'Waiting for players...' : 'Private rooms are unranked.',
      departedSafePlayerIds: new Set(),
      removedPlayerIds: new Set(),
      gameState: null,
      rematch: null,
      emojiCooldownByPlayer: new Map(),
      chatMessages: [],
      chatTimestampsByPlayer: new Map(),
      chatReportedKeys: new Set(),
      voiceStates: new Map(),
      closeReason: null,
      createdAt: now,
      lastActivityAt: now,
      finishedAt: null,
      stateVersion: 1,
    };

    this.rooms.set(roomCode, room);
    this.emitNote(
      room,
      'success',
      `Room ${roomCode} created (${params.capacity}-player ${params.visibility} room).`
    );
    this.sink.onRoomUpdated(room);

    return { ok: true, room, playerId, sessionToken };
  }

  public joinRoom(params: {
    roomCode: string;
    playerName: string;
    inviteToken?: string;
    avatarId?: string;
    savedAvatarId?: string;
    customAvatarUrl?: string;
    profilePlayerId?: string;
    isVerifiedRegistered?: boolean;
  }):
    | { ok: true; room: InternalRoom; playerId: string; sessionToken: string }
    | { ok: false; error: string } {
    const check = this.validateRoomAccess(params.roomCode, params.inviteToken);
    if (!check.ok) return check;

    const room = this.rooms.get(params.roomCode.trim().toUpperCase())!;
    if (params.profilePlayerId) {
      const normalizedPid = params.profilePlayerId.trim();
      for (const existingPid of room.seatProfileIds.values()) {
        if (existingPid === normalizedPid) {
          return {
            ok: false,
            error: 'This account is already in this room from another device or tab.',
          };
        }
      }
    }
    const existingNamesLower = new Set(room.seats.map((s) => s.name.trim().toLowerCase()));
    const requestedName = sanitizeDisplayText(params.playerName, 20);

    const defaultGuestBase = 'Guest Player';
    const isDefaultGuest =
      !requestedName || requestedName.toLowerCase() === defaultGuestBase.toLowerCase();

    let cleanName: string;
    let renamedFromDefaultGuest = false;
    if (requestedName && !isDefaultGuest) {
      if (existingNamesLower.has(requestedName.toLowerCase())) {
        return {
          ok: false,
          error: 'That player name is already taken in this room. Please choose a different name.',
        };
      }
      cleanName = requestedName;
    } else if (isDefaultGuest && requestedName && !existingNamesLower.has(defaultGuestBase.toLowerCase())) {
      cleanName = defaultGuestBase;
    } else {
      const base = requestedName ? defaultGuestBase : 'Player';
      let num = requestedName ? 2 : room.seats.length + 1;
      while (existingNamesLower.has(`${base.toLowerCase()} ${num}`)) {
        num += 1;
      }
      cleanName = `${base} ${num}`;
      renamedFromDefaultGuest = Boolean(requestedName);
    }

    const playerId = `u_${crypto.randomBytes(6).toString('hex')}`;
    const sessionToken = this.generateToken();

    const usedAvatarIds = room.seats.map((s) => s.avatarId ?? s.botAvatarId);
    const { profile: assignedAvatar, wasReassigned } = pickUniqueCharacterAvatar({
      savedAvatarId: params.savedAvatarId,
      preferredAvatarId: params.avatarId,
      usedAvatarIds,
      rng: this.opts.rng,
    });

    const seat: RoomSeat = {
      playerId,
      name: cleanName,
      type: 'human',
      connected: true,
      presence: 'active',
      avatarColor: assignedAvatar.accentColor,
      avatarId: assignedAvatar.id,
      botAvatarId: assignedAvatar.id,
      ...(sanitizeAvatarRouteUrl(params.customAvatarUrl)
        ? { customAvatarUrl: sanitizeAvatarRouteUrl(params.customAvatarUrl) }
        : {}),
      joinedAt: Date.now(),
    };

    room.seats.push(seat);
    room.sessionTokens.set(sessionToken, playerId);
    if (params.profilePlayerId) {
      room.seatProfileIds.set(playerId, params.profilePlayerId);
    }
    room.seatVerifiedRegistered.set(playerId, Boolean(params.isVerifiedRegistered));
    this.touchRoom(room);

    // Clear public vacancy timeout if a replacement joined!
    if (room.vacancyTimer) {
      clearTimeout(room.vacancyTimer);
      room.vacancyTimer = undefined;
      room.vacancyExpiresAt = null;
    }

    if (renamedFromDefaultGuest) {
      this.emitNote(
        room,
        'info',
        `"Guest Player" was already taken in this room — joined as ${cleanName}.`,
        playerId
      );
    }

    if (wasReassigned) {
      this.emitNote(
        room,
        'info',
        `Your chosen character was already taken in this room — assigned ${assignedAvatar.name}.`,
        playerId
      );
    }

    this.emitNote(room, 'info', `${cleanName} joined the room (${room.seats.length}/${room.capacity}).`);
    this.sink.onRoomUpdated(room);

    // If AI Room Host manages this room and capacity is now met, AI Room Host starts the game!
    this.maybeTriggerAiHostAutoStart(room);

    return { ok: true, room, playerId, sessionToken };
  }

  public updateSeatAvatar(
    roomCode: string,
    playerId: string,
    avatarId: string
  ): { ok: true } | { ok: false; error: string } {
    const room = this.rooms.get(roomCode);
    if (!room || room.status !== 'waiting') {
      return { ok: false, error: 'Avatars can only be changed while waiting in the lobby.' };
    }
    const seat = room.seats.find((s) => s.playerId === playerId && s.type === 'human');
    if (!seat) {
      return { ok: false, error: 'Player seat not found in this room.' };
    }
    const profile = getBotAvatarById(avatarId);
    if (!profile) {
      return { ok: false, error: 'Invalid character avatar selected.' };
    }
    const takenByOther = room.seats.some(
      (s) => s.playerId !== playerId && (s.avatarId ?? s.botAvatarId) === profile.id
    );
    if (takenByOther) {
      return {
        ok: false,
        error: `${profile.name} is already taken by another player in this room.`,
      };
    }

    seat.avatarId = profile.id;
    seat.botAvatarId = profile.id;
    seat.avatarColor = profile.accentColor;
    this.touchRoom(room);
    this.sink.onRoomUpdated(room);
    return { ok: true };
  }

  /**
   * Allows the connected room host (in public or private waiting lobbies) to replace
   * any individual bot opponent's character before the game starts, while enforcing
   * host-only authorization, non-AI-host ownership, and room-wide uniqueness across
   * both human and bot seats.
   */
  public updateBotCharacter(
    roomCode: string,
    requesterId: string,
    targetPlayerId: string,
    avatarId: string
  ): { ok: true } | { ok: false; error: string } {
    const room = this.rooms.get(roomCode);
    if (!room || room.status !== 'waiting') {
      return { ok: false, error: 'Bot characters can only be changed before the game starts.' };
    }
    if (room.aiHostActive || !this.isConnectedHost(room, requesterId)) {
      return { ok: false, error: 'Only the room host can change bot characters.' };
    }

    const seat = room.seats.find((s) => s.playerId === targetPlayerId);
    if (!seat || seat.type !== 'bot') {
      return { ok: false, error: 'Selected seat is not a bot.' };
    }

    const profile = getBotAvatarById(avatarId);
    if (!profile) {
      return { ok: false, error: 'Invalid bot character selected.' };
    }

    const takenByOther = room.seats.some(
      (s) => s.playerId !== targetPlayerId && (s.avatarId ?? s.botAvatarId) === profile.id
    );
    if (takenByOther) {
      return {
        ok: false,
        error: `${profile.name} is already taken by another player in this room.`,
      };
    }

    const usedNamesLower = new Set(
      room.seats
        .filter((s) => s.playerId !== targetPlayerId)
        .map((s) => s.name.trim().toLowerCase())
    );
    let botName = profile.name;
    if (usedNamesLower.has(botName.toLowerCase())) {
      let suffix = 2;
      while (usedNamesLower.has(`${profile.name.toLowerCase()} ${suffix}`)) {
        suffix += 1;
      }
      botName = `${profile.name} ${suffix}`;
    }

    seat.name = botName;
    seat.avatarId = profile.id;
    seat.botAvatarId = profile.id;
    seat.avatarColor = profile.accentColor;
    this.touchRoom(room);
    this.sink.onRoomUpdated(room);
    return { ok: true };
  }

  /**
   * Read-only session token check used before accepting a reconnect (e.g., to reject duplicate
   * active-tab reconnect attempts without mutating room state or emitting notifications).
   */
  public validateSessionToken(
    roomCode: string,
    sessionToken: string
  ):
    | { ok: true; roomCode: string; playerId: string }
    | { ok: false; error: string; code: 'ROOM_NOT_FOUND' | 'SESSION_INVALID' } {
    const room = this.rooms.get(roomCode.trim().toUpperCase());
    if (!room || room.status === 'closed') {
      return { ok: false, error: 'Room no longer exists.', code: 'ROOM_NOT_FOUND' };
    }
    const playerId = room.sessionTokens.get(sessionToken);
    if (!playerId || !room.seats.some((s) => s.playerId === playerId)) {
      return { ok: false, error: 'Session is invalid or expired.', code: 'SESSION_INVALID' };
    }
    return { ok: true, roomCode: room.roomCode, playerId };
  }

  /**
   * Read-only authenticated check for the Home screen "Rejoin Room" prompt.
   * Verifies that a stored sessionToken still owns a live seat in an active/finished room.
   */
  public getRejoinableRoomSummary(
    roomCode: string,
    sessionToken: string
  ): RejoinableRoomSummary | { valid: false } {
    const cleanCode = roomCode.trim().toUpperCase();
    if (!cleanCode || !sessionToken) return { valid: false };
    const room = this.rooms.get(cleanCode);
    if (!room || room.status === 'closed') return { valid: false };
    const playerId = room.sessionTokens.get(sessionToken);
    if (!playerId) return { valid: false };
    const seat = room.seats.find((s) => s.playerId === playerId);
    if (!seat) return { valid: false };
    return {
      valid: true,
      roomCode: room.roomCode,
      tableName: room.tableName,
      capacity: room.capacity,
      seatCount: room.seats.length,
      status: room.status,
      playerId,
      playerName: seat.name,
      isHost: room.hostPlayerId === playerId || room.suspendedHostId === playerId,
      rematchActive: Boolean(room.rematch),
    };
  }

  public reconnectPlayer(
    roomCode: string,
    sessionToken: string
  ):
    | { ok: true; room: InternalRoom; playerId: string; removedFromOngoingGame: boolean }
    | { ok: false; error: string; code: 'ROOM_NOT_FOUND' | 'SESSION_INVALID' } {
    const room = this.rooms.get(roomCode.trim().toUpperCase());
    if (!room || room.status === 'closed') {
      return { ok: false, error: 'Room no longer exists.', code: 'ROOM_NOT_FOUND' };
    }

    const playerId = room.sessionTokens.get(sessionToken);
    if (!playerId) {
      return { ok: false, error: 'Session is invalid or expired.', code: 'SESSION_INVALID' };
    }

    const seat = room.seats.find((s) => s.playerId === playerId);
    if (!seat) {
      return { ok: false, error: 'Session is invalid or expired.', code: 'SESSION_INVALID' };
    }

    this.touchRoom(room);

    // Section 13: If player was removed after 3 missed turns, they cannot rejoin the ongoing game,
    // but we STILL restore seat.connected = true so they receive state updates and are eligible for rematch!
    if (room.removedPlayerIds.has(playerId) && room.status === 'playing') {
      seat.connected = true;
      seat.presence = 'active';
      this.sink.onRoomUpdated(room);
      return { ok: true, room, playerId, removedFromOngoingGame: true };
    }

    seat.connected = true;
    seat.presence = 'active';

    if (room.gameState) {
      room.gameState = markPlayerConnection(room.gameState, playerId, true);
    }

    // AUD-002: If a Timer-Off room scheduled the 15s disconnected fallback for this player's turn,
    // cancel it cleanly upon reconnection so Timer-Off behavior is restored without a surprise timeout.
    if (
      room.status === 'playing' &&
      room.gameState?.phase === 'playing' &&
      room.gameState.currentTurnPlayerId === playerId &&
      room.turnTimerSeconds === 0 &&
      room.turnTimer
    ) {
      clearTimeout(room.turnTimer);
      room.turnTimer = undefined;
      room.turnDeadlineAt = null;
    }

    // Section 19: If original host reconnects before removal, restore host ownership!
    if (room.suspendedHostId === playerId && room.aiHostActive) {
      this.cancelHostGraceTimer(room);
      room.hostPlayerId = playerId;
      room.suspendedHostId = null;
      room.aiHostActive = false;
      this.cancelAiStartTimer(room);
      this.emitNote(
        room,
        'success',
        "You're back! Host ownership has been restored to you.",
        playerId
      );
      this.emitNote(
        room,
        'info',
        `${seat.name} reconnected and resumed host ownership.`
      );
    } else if (
      room.hostPlayerId === playerId &&
      (room.hostGraceTimer || room.hostGraceExpiresAt !== null)
    ) {
      // Original authenticated host returned inside the waiting-lobby grace window:
      // cancel pending AI Room Host takeover immediately and preserve ownership seamlessly.
      this.cancelHostGraceTimer(room);
      this.emitNote(
        room,
        'success',
        "You're back! Your host seat stayed active.",
        playerId
      );
      this.emitNote(room, 'info', `${seat.name} reconnected.`);
    } else {
      this.emitNote(room, 'info', `${seat.name} reconnected.`);
    }

    // Restore returning player's rematch vote from waiting_rejoin / declined to pending
    // so they can confirm readiness after reclaiming their seat.
    if (room.status === 'finished' && room.rematch && Date.now() <= room.rematch.expiresAt) {
      if (
        !(playerId in room.rematch.votes) ||
        room.rematch.votes[playerId] === 'waiting_rejoin' ||
        room.rematch.votes[playerId] === 'declined'
      ) {
        room.rematch.votes[playerId] = 'pending';
      }
      this.syncRematchVotesWithSeats(room);
    }

    this.sink.onRoomUpdated(room);

    // AUD-012: If a guest reconnects to an already-full waiting room managed by AI Room Host
    // (e.g. after all humans had briefly disconnected), resume AI Room Host auto-start cleanly.
    if (room.status === 'waiting' && room.aiHostActive && room.seats.length === room.capacity) {
      this.maybeTriggerAiHostAutoStart(room);
    }

    return { ok: true, room, playerId, removedFromOngoingGame: false };
  }

  /**
   * Handles an unexpected socket drop (Section 13 & Section 19).
   * Never pauses the game!
   */
  public handleDisconnect(roomCode: string, playerId: string): void {
    const room = this.rooms.get(roomCode);
    if (!room || room.status === 'closed') return;

    const seat = room.seats.find((s) => s.playerId === playerId);
    if (!seat || !seat.connected) return;

    seat.connected = false;
    seat.presence = 'disconnected';
    this.removeVoiceParticipant(room, playerId);
    this.touchRoom(room);

    // If player was already removed from ongoing game and was only spectating/waiting for rematch
    if (room.removedPlayerIds.has(playerId) && room.status === 'playing') {
      this.sink.onRoomUpdated(room);
      return;
    }

    if (room.gameState) {
      room.gameState = markPlayerConnection(room.gameState, playerId, false);
    }

    // Cancel pending host transfer involving disconnected player
    if (
      room.pendingHostTransfer &&
      (room.pendingHostTransfer.fromPlayerId === playerId ||
        room.pendingHostTransfer.toPlayerId === playerId)
    ) {
      room.pendingHostTransfer = null;
    }

    // Section 19: Unexpected host disconnection -> AI Room Host temporarily takes over.
    // For waiting lobbies, grant a short grace window (default 20s) so mobile/Android app
    // switches (e.g. sharing an invite link) do not trigger false AI Room Host takeover
    // or premature auto-start while the original host is reconnecting.
    if (room.hostPlayerId === playerId) {
      if (room.status === 'waiting' && this.opts.waitingHostDisconnectGraceMs > 0) {
        this.cancelHostGraceTimer(room);
        const graceMs = this.opts.waitingHostDisconnectGraceMs;
        room.hostGraceExpiresAt = Date.now() + graceMs;
        this.emitNote(room, 'info', `Host ${seat.name} is reconnecting...`);
        room.hostGraceTimer = setTimeout(() => {
          room.hostGraceTimer = undefined;
          room.hostGraceExpiresAt = null;
          if (this.rooms.get(room.roomCode) !== room) return;
          if (room.status !== 'waiting' || room.hostPlayerId !== playerId || room.aiHostActive) {
            return;
          }
          const hostSeat = room.seats.find(
            (s) => s.playerId === playerId && s.type === 'human'
          );
          if (!hostSeat || hostSeat.connected) return;

          room.suspendedHostId = playerId;
          room.hostPlayerId = null;
          room.aiHostActive = true;
          this.touchRoom(room);
          this.emitNote(
            room,
            'warning',
            `Host ${hostSeat.name} disconnected. AI Room Host has temporarily taken over room management.`
          );
          this.sink.onRoomUpdated(room);

          if (room.seats.length === room.capacity) {
            this.maybeTriggerAiHostAutoStart(room);
          }
        }, graceMs);
      } else {
        this.cancelHostGraceTimer(room);
        room.suspendedHostId = playerId;
        room.hostPlayerId = null;
        room.aiHostActive = true;
        this.emitNote(
          room,
          'warning',
          room.status === 'finished'
            ? `Host ${seat.name} disconnected. Seat reserved — waiting to rejoin.`
            : `Host ${seat.name} disconnected. AI Room Host has temporarily taken over room management.`
        );
      }
    } else if (room.status === 'waiting') {
      this.emitNote(room, 'warning', `${seat.name} disconnected from the lobby.`);
    } else if (room.status === 'playing') {
      this.emitNote(room, 'warning', `${seat.name} disconnected. Game continues without pausing.`);
    } else {
      this.emitNote(room, 'warning', `${seat.name} disconnected. Seat reserved — waiting to rejoin.`);
    }

    // AUD-012: If zero connected humans remain in a waiting room, cancel any pending AI auto-start immediately
    if (
      room.status === 'waiting' &&
      !room.seats.some((s) => s.type === 'human' && s.connected)
    ) {
      this.cancelAiStartTimer(room);
    }

    // Results/Rematch protection: keep seat and room capacity intact, mark waiting_rejoin,
    // and NEVER auto-start a smaller game when a player disconnects.
    if (room.status === 'finished' && room.rematch) {
      room.rematch.votes[playerId] = 'waiting_rejoin';
      this.syncRematchVotesWithSeats(room);
      if (Date.now() > room.rematch.expiresAt && !room.rematch.readyToStart) {
        room.rematch = null;
      }
    }

    this.sink.onRoomUpdated(room);

    // AUD-002: In Timer-Off rooms, schedule the 15s disconnected fallback immediately if the active
    // turn player disconnects mid-turn so the game can never stall indefinitely.
    if (
      room.status === 'playing' &&
      room.gameState?.phase === 'playing' &&
      room.gameState.currentTurnPlayerId === playerId &&
      room.turnTimerSeconds === 0 &&
      !room.turnTimer
    ) {
      this.scheduleDisconnectedFallbackTurnTimer(room, playerId);
    }

    // If host dropped from an already-full waiting room, let AI Room Host auto-start it!
    if (room.status === 'waiting' && room.aiHostActive && room.seats.length === room.capacity) {
      this.maybeTriggerAiHostAutoStart(room);
    }
  }

  /**
   * Temporary navigation to the Home screen from the finished/results phase.
   * Preserves the player's seat, authenticated session token, room capacity, room code,
   * and other players' rematch readiness so the player can seamlessly rejoin.
   */
  public navigateHomeFromResults(
    roomCode: string,
    playerId: string
  ):
    | {
        ok: true;
        roomCode: string;
        tableName: string;
        capacity: number;
        seatCount: number;
        status: RoomStatus;
        isHost: boolean;
        rematchActive: boolean;
      }
    | { ok: false; error: string } {
    const room = this.rooms.get(roomCode);
    if (!room || room.status === 'closed') {
      return { ok: false, error: 'Room not found.' };
    }
    if (room.status !== 'finished') {
      return {
        ok: false,
        error: 'Temporary Home navigation is only available from the results screen.',
      };
    }

    const seat = room.seats.find((s) => s.playerId === playerId && s.type === 'human');
    if (!seat) {
      return { ok: false, error: 'Seat not found in room.' };
    }

    seat.connected = false;
    seat.presence = 'away_home';
    this.removeVoiceParticipant(room, playerId);
    this.touchRoom(room);

    if (room.gameState) {
      room.gameState = markPlayerConnection(room.gameState, playerId, false);
    }

    if (
      room.pendingHostTransfer &&
      (room.pendingHostTransfer.fromPlayerId === playerId ||
        room.pendingHostTransfer.toPlayerId === playerId)
    ) {
      room.pendingHostTransfer = null;
    }

    const wasHost = room.hostPlayerId === playerId || room.suspendedHostId === playerId;
    if (room.hostPlayerId === playerId) {
      this.cancelHostGraceTimer(room);
      room.suspendedHostId = playerId;
      room.hostPlayerId = null;
      room.aiHostActive = true;
      this.emitNote(
        room,
        'info',
        `Host ${seat.name} returned to Home. Seat reserved — waiting to rejoin.`
      );
    } else {
      this.emitNote(
        room,
        'info',
        `${seat.name} returned to Home. Seat reserved — waiting to rejoin.`
      );
    }

    if (room.rematch) {
      room.rematch.votes[playerId] = 'waiting_rejoin';
      this.syncRematchVotesWithSeats(room);
    }

    this.sink.onRoomUpdated(room);

    return {
      ok: true,
      roomCode: room.roomCode,
      tableName: room.tableName,
      capacity: room.capacity,
      seatCount: room.seats.length,
      status: room.status,
      isHost: wasHost,
      rematchActive: Boolean(room.rematch),
    };
  }

  /**
   * Intentional permanent departure before game starts (or after game finishes).
   * During an active game, use voluntaryExitInGame() instead!
   */
  public leaveRoom(
    roomCode: string,
    playerId: string
  ):
    | { ok: true; reason?: 'left' | 'voluntary_exit' | 'finished_exit'; message?: string }
    | { ok: false; error: string } {
    const room = this.rooms.get(roomCode);
    if (!room || room.status === 'closed') {
      return { ok: false, error: 'Room not found.' };
    }

    if (room.status === 'playing') {
      return this.voluntaryExitInGame(roomCode, playerId);
    }

    const idx = room.seats.findIndex((s) => s.playerId === playerId);
    if (idx === -1) return { ok: true };

    const [leaving] = room.seats.splice(idx, 1);
    this.removeVoiceParticipant(room, playerId);
    room.emojiCooldownByPlayer.delete(playerId);
    room.seatProfileIds.delete(playerId);

    // Cancel pending transfer if leaving player was involved
    if (
      room.pendingHostTransfer &&
      (room.pendingHostTransfer.fromPlayerId === playerId ||
        room.pendingHostTransfer.toPlayerId === playerId)
    ) {
      room.pendingHostTransfer = null;
    }

    // Remove session token for leaving player
    this.revokePlayerTokens(room, playerId);
    this.touchRoom(room);

    const remainingHumans = room.seats.filter((s) => s.type === 'human');

    // If zero human players remain, close the room cleanly
    if (remainingHumans.length === 0) {
      this.closeRoom(room, 'All players left the room.');
      return { ok: true };
    }

    // Section 18 & 19: Voluntary host departure -> AI Room Host permanently manages room
    if (room.hostPlayerId === playerId || room.suspendedHostId === playerId) {
      this.cancelHostGraceTimer(room);
      room.hostPlayerId = null;
      room.suspendedHostId = null;
      room.aiHostActive = true;
      this.emitNote(
        room,
        'info',
        `Host ${leaving.name} left. AI Room Host is now managing the room.`
      );
    } else {
      this.emitNote(room, 'info', `${leaving.name} left the room.`);
    }

    // Remove permanently departed player's vote from active rematch WITHOUT shrinking room capacity.
    if (room.status === 'finished' && room.rematch) {
      delete room.rematch.votes[playerId];
      this.syncRematchVotesWithSeats(room);
      if (room.seats.length < 2) {
        if (room.rematchTimer) {
          clearTimeout(room.rematchTimer);
          room.rematchTimer = undefined;
        }
        room.rematch = null;
      } else if (room.aiHostActive && !this.hasPendingRematchVotes(room)) {
        this.finalizeRematchWindow(room);
        return { ok: true };
      } else if (Date.now() > room.rematch.expiresAt && !room.rematch.readyToStart) {
        room.rematch = null;
      }
    }

    // AUD-012: Leaving a waiting room invalidates any pending AI auto-start countdown
    if (room.status === 'waiting') {
      this.cancelAiStartTimer(room);
    }

    // Section 18: Public room vacancy -> wait 2 minutes for replacement before closing
    if (room.status === 'waiting' && room.visibility === 'public' && room.seats.length < room.capacity) {
      this.startPublicVacancyTimer(room);
    }

    this.sink.onRoomUpdated(room);
    return { ok: true };
  }

  private startPublicVacancyTimer(room: InternalRoom): void {
    if (room.vacancyTimer) clearTimeout(room.vacancyTimer);
    room.vacancyExpiresAt = Date.now() + this.opts.publicVacancyTimeoutMs;
    this.emitNote(
      room,
      'warning',
      'Waiting up to 2 minutes for a replacement player to join this public room.'
    );
    room.vacancyTimer = setTimeout(() => {
      room.vacancyTimer = undefined;
      room.vacancyExpiresAt = null;
      if (this.rooms.get(room.roomCode) !== room) return;
      if (room.status === 'waiting' && room.seats.length < room.capacity) {
        this.closeRoom(
          room,
          'Public room closed automatically after 2 minutes without a replacement player.'
        );
      }
    }, this.opts.publicVacancyTimeoutMs);
  }

  public addBot(roomCode: string, requesterId: string): { ok: true } | { ok: false; error: string } {
    const room = this.rooms.get(roomCode);
    if (!room || (room.status !== 'waiting' && room.status !== 'finished')) {
      return { ok: false, error: 'Bots can only be added in the lobby or between games.' };
    }
    if (!this.isConnectedHost(room, requesterId)) {
      return { ok: false, error: 'Only the host can add bots.' };
    }
    if (room.seats.length >= room.capacity) {
      return { ok: false, error: 'Room Full — cannot add more players.' };
    }

    const usedAvatarIds = room.seats
      .map((s) => s.avatarId ?? s.botAvatarId)
      .filter((id): id is string => Boolean(id));
    const usedNamesLower = new Set(room.seats.map((s) => s.name.trim().toLowerCase()));
    const pickedAvatar = pickUniqueBotAvatar({
      usedAvatarIds,
      usedNames: usedNamesLower,
      rng: this.opts.rng,
    });

    let botName = pickedAvatar.name;
    if (usedNamesLower.has(botName.toLowerCase())) {
      let idx = room.seats.length + 1;
      while (usedNamesLower.has(`${pickedAvatar.name.toLowerCase()} ${idx}`)) idx += 1;
      botName = `${pickedAvatar.name} ${idx}`;
    }
    const botId = `bot_${crypto.randomBytes(4).toString('hex')}`;

    room.seats.push({
      playerId: botId,
      name: botName,
      type: 'bot',
      connected: true,
      presence: 'active',
      avatarColor: pickedAvatar.accentColor,
      avatarId: pickedAvatar.id,
      botAvatarId: pickedAvatar.id,
      joinedAt: Date.now(),
    });
    this.touchRoom(room);

    if (room.vacancyTimer && room.seats.length >= room.capacity) {
      clearTimeout(room.vacancyTimer);
      room.vacancyTimer = undefined;
      room.vacancyExpiresAt = null;
    }

    if (room.status === 'finished' && room.rematch) {
      room.rematch.votes[botId] = 'accepted';
      this.syncRematchVotesWithSeats(room);
    }

    this.emitNote(
      room,
      'info',
      room.status === 'finished'
        ? `${botName} (Bot) joined the room for the rematch.`
        : `${botName} joined the lobby.`
    );
    this.sink.onRoomUpdated(room);
    return { ok: true };
  }

  public removeSeat(
    roomCode: string,
    requesterId: string,
    targetPlayerId: string
  ): { ok: true; kickedPlayerId: string; wasHuman: boolean } | { ok: false; error: string } {
    const room = this.rooms.get(roomCode);
    if (!room || (room.status !== 'waiting' && room.status !== 'finished')) {
      return { ok: false, error: 'Players can only be removed in the lobby or between games.' };
    }
    if (!this.isConnectedHost(room, requesterId)) {
      return { ok: false, error: 'Only the host can remove players from the room.' };
    }
    if (targetPlayerId === requesterId) {
      return { ok: false, error: 'Use Leave Room to exit yourself.' };
    }

    const idx = room.seats.findIndex((s) => s.playerId === targetPlayerId);
    if (idx === -1) return { ok: false, error: 'Player not found in room.' };

    const [removed] = room.seats.splice(idx, 1);
    this.removeVoiceParticipant(room, targetPlayerId);
    room.emojiCooldownByPlayer.delete(targetPlayerId);
    room.seatProfileIds.delete(targetPlayerId);
    this.revokePlayerTokens(room, targetPlayerId);
    this.cancelAiStartTimer(room);
    this.touchRoom(room);

    if (
      room.pendingHostTransfer &&
      (room.pendingHostTransfer.fromPlayerId === targetPlayerId ||
        room.pendingHostTransfer.toPlayerId === targetPlayerId)
    ) {
      room.pendingHostTransfer = null;
    }

    if (room.status === 'finished' && room.rematch) {
      delete room.rematch.votes[targetPlayerId];
      this.syncRematchVotesWithSeats(room);
      if (room.seats.length < 2) {
        if (room.rematchTimer) {
          clearTimeout(room.rematchTimer);
          room.rematchTimer = undefined;
        }
        room.rematch = null;
      }
    }

    if (removed.type === 'human') {
      this.sink.onPlayerKicked?.(
        room.roomCode,
        targetPlayerId,
        room.status === 'finished'
          ? 'You were removed from the room by the host.'
          : 'You were removed from the lobby by the host.'
      );
    }

    this.emitNote(
      room,
      'info',
      room.status === 'finished'
        ? `${removed.name} was removed from the room by the host.`
        : `${removed.name} was removed from the lobby.`
    );
    this.sink.onRoomUpdated(room);
    return { ok: true, kickedPlayerId: targetPlayerId, wasHuman: removed.type === 'human' };
  }

  /**
   * Host-only explicit replacement of a human seat (typically away/disconnected on results)
   * with an AI bot while preserving original room capacity and seat order.
   */
  public replaceSeatWithBot(
    roomCode: string,
    requesterId: string,
    targetPlayerId: string
  ): { ok: true; botId: string; replacedPlayerId: string } | { ok: false; error: string } {
    const room = this.rooms.get(roomCode);
    if (!room || (room.status !== 'waiting' && room.status !== 'finished')) {
      return {
        ok: false,
        error: 'Seats can only be replaced with bots in the lobby or between games.',
      };
    }
    if (!this.isConnectedHost(room, requesterId)) {
      return { ok: false, error: 'Only the host can replace a player with a bot.' };
    }
    if (targetPlayerId === requesterId) {
      return { ok: false, error: 'You cannot replace yourself with a bot.' };
    }

    const idx = room.seats.findIndex((s) => s.playerId === targetPlayerId);
    if (idx === -1) return { ok: false, error: 'Player not found in room.' };
    const target = room.seats[idx];
    if (target.type === 'bot') {
      return { ok: false, error: 'That seat is already a bot.' };
    }

    const usedAvatarIds = room.seats
      .filter((s) => s.playerId !== targetPlayerId)
      .map((s) => s.avatarId ?? s.botAvatarId)
      .filter((id): id is string => Boolean(id));
    const usedNamesLower = new Set(
      room.seats
        .filter((s) => s.playerId !== targetPlayerId)
        .map((s) => s.name.trim().toLowerCase())
    );
    const pickedAvatar = pickUniqueBotAvatar({
      usedAvatarIds,
      usedNames: usedNamesLower,
      rng: this.opts.rng,
    });

    let botName = pickedAvatar.name;
    if (usedNamesLower.has(botName.toLowerCase())) {
      let suffix = idx + 1;
      while (usedNamesLower.has(`${pickedAvatar.name.toLowerCase()} ${suffix}`)) suffix += 1;
      botName = `${pickedAvatar.name} ${suffix}`;
    }

    const botId = `bot_${crypto.randomBytes(4).toString('hex')}`;
    room.seats[idx] = {
      playerId: botId,
      name: botName,
      type: 'bot',
      connected: true,
      presence: 'active',
      avatarColor: pickedAvatar.accentColor,
      avatarId: pickedAvatar.id,
      botAvatarId: pickedAvatar.id,
      joinedAt: Date.now(),
    };

    this.removeVoiceParticipant(room, targetPlayerId);
    room.emojiCooldownByPlayer.delete(targetPlayerId);
    room.seatProfileIds.delete(targetPlayerId);
    this.revokePlayerTokens(room, targetPlayerId);
    this.cancelAiStartTimer(room);
    if (
      room.pendingHostTransfer &&
      (room.pendingHostTransfer.fromPlayerId === targetPlayerId ||
        room.pendingHostTransfer.toPlayerId === targetPlayerId)
    ) {
      room.pendingHostTransfer = null;
    }

    if (room.status === 'finished' && room.rematch) {
      delete room.rematch.votes[targetPlayerId];
      room.rematch.votes[botId] = 'accepted';
      this.syncRematchVotesWithSeats(room);
    }

    this.touchRoom(room);

    this.sink.onPlayerKicked?.(
      room.roomCode,
      targetPlayerId,
      `You were replaced by ${botName} (Bot) by the host.`
    );
    this.emitNote(
      room,
      'info',
      `Host replaced ${target.name} with ${botName} (Bot). Room capacity remains ${room.capacity}.`
    );
    this.sink.onRoomUpdated(room);
    return { ok: true, botId, replacedPlayerId: targetPlayerId };
  }

  /**
   * Host-only explicit room capacity change (2–12 players).
   * Room capacity is NEVER reduced automatically; only the host may explicitly update it.
   */
  public updateRoomCapacity(
    roomCode: string,
    requesterId: string,
    newCapacity: number
  ): { ok: true; capacity: number } | { ok: false; error: string } {
    const room = this.rooms.get(roomCode);
    if (!room || (room.status !== 'waiting' && room.status !== 'finished')) {
      return {
        ok: false,
        error: 'Room player count can only be changed in the lobby or between games.',
      };
    }
    if (!this.isConnectedHost(room, requesterId)) {
      return { ok: false, error: 'Only the host can change the room player count.' };
    }
    if (!Number.isInteger(newCapacity) || newCapacity < 2 || newCapacity > 12) {
      return { ok: false, error: 'Room capacity must be between 2 and 12 players.' };
    }
    if (newCapacity < room.seats.length) {
      return {
        ok: false,
        error: `Remove a player before lowering room capacity below ${room.seats.length}.`,
      };
    }
    if (newCapacity === room.capacity) {
      return { ok: true, capacity: room.capacity };
    }

    room.capacity = newCapacity;
    this.cancelAiStartTimer(room);
    if (room.vacancyTimer && room.seats.length >= room.capacity) {
      clearTimeout(room.vacancyTimer);
      room.vacancyTimer = undefined;
      room.vacancyExpiresAt = null;
    }
    if (room.status === 'finished' && room.rematch) {
      this.syncRematchVotesWithSeats(room);
    }
    this.touchRoom(room);

    this.emitNote(room, 'info', `Host changed room size to ${newCapacity} players.`);
    this.sink.onRoomUpdated(room);
    return { ok: true, capacity: newCapacity };
  }

  public updateTurnTimer(
    roomCode: string,
    requesterId: string,
    turnTimerSeconds: unknown
  ): { ok: true } | { ok: false; error: string } {
    const room = this.rooms.get(roomCode);
    if (!room || room.status === 'closed') return { ok: false, error: 'Room not found.' };
    if (room.status !== 'waiting') {
      return {
        ok: false,
        error: 'Turn timer can only be changed while waiting in the lobby.',
      };
    }
    const authorized =
      this.isConnectedHost(room, requesterId) ||
      (requesterId === 'AI_ROOM_HOST' && room.aiHostActive);
    if (!authorized) {
      return { ok: false, error: 'Only the host can change the room timer.' };
    }
    if (!isValidTurnTimerSeconds(turnTimerSeconds)) {
      return {
        ok: false,
        error: 'Invalid turn timer option. Allowed values: Off (0s), 10s, 15s, 20s, or 30s.',
      };
    }
    if (room.turnTimerSeconds === turnTimerSeconds) {
      return { ok: true };
    }
    room.turnTimerSeconds = turnTimerSeconds;
    this.touchRoom(room);
    const label = turnTimerSeconds === 0 ? 'Off' : `${turnTimerSeconds}s`;
    this.emitNote(room, 'info', `Turn timer updated to ${label}.`);
    this.sink.onRoomUpdated(room);
    return { ok: true };
  }

  /**
   * Section 17 & 21: Revoke invitation link and issue a fresh replacement token.
   */
  public revokeInviteLink(
    roomCode: string,
    requesterId: string
  ): { ok: true; newInviteToken: string } | { ok: false; error: string } {
    const room = this.rooms.get(roomCode);
    if (!room || room.status === 'closed') return { ok: false, error: 'Room not found.' };
    if (room.status !== 'waiting') {
      return { ok: false, error: 'Invitation links can only be changed while waiting in the lobby.' };
    }
    if (!this.isConnectedHost(room, requesterId)) {
      return { ok: false, error: 'Only the host can revoke invitation links.' };
    }

    room.revokedTokens.add(room.inviteToken);
    room.inviteToken = this.generateToken();
    this.touchRoom(room);

    this.emitNote(
      room,
      'info',
      'Previous invitation link revoked. A new invitation link is now active.',
      requesterId
    );
    this.sink.onRoomUpdated(room);
    return { ok: true, newInviteToken: room.inviteToken };
  }

  /**
   * Section 21: Regenerate unique 6-character room code.
   */
  public regenerateRoomCode(
    roomCode: string,
    requesterId: string
  ): { ok: true; newRoomCode: string } | { ok: false; error: string } {
    const room = this.rooms.get(roomCode);
    if (!room || room.status !== 'waiting') {
      return { ok: false, error: 'Room code can only be changed before the game starts.' };
    }
    if (!this.isConnectedHost(room, requesterId)) {
      return { ok: false, error: 'Only the host can regenerate the room code.' };
    }

    const oldCode = room.roomCode;
    const newCode = this.generateCode();
    this.rooms.delete(oldCode);
    this.recordExpiredCode(oldCode);
    room.roomCode = newCode;
    this.rooms.set(newCode, room);
    this.touchRoom(room);

    // AUD-001: Synchronize connected socket roomCode metadata BEFORE emitting notifications/room_state
    this.sink.onRoomCodeChanged?.(oldCode, newCode, room);

    this.emitNote(room, 'info', `Room code updated to ${newCode}.`);
    this.sink.onRoomUpdated(room);
    return { ok: true, newRoomCode: newCode };
  }

  /**
   * Direct host transfer ("Make Host"): immediately transfers host ownership from the
   * current connected host to another connected human player in real time.
   * The previous host becomes a normal player; automatic takeover and reconnect logic
   * continue to track the new host cleanly.
   */
  public transferHost(
    roomCode: string,
    requesterId: string,
    targetPlayerId: string
  ):
    | { ok: true; newHostPlayerId: string; previousHostPlayerId: string }
    | { ok: false; error: string } {
    const room = this.rooms.get(roomCode);
    if (!room || room.status === 'closed') return { ok: false, error: 'Room not found.' };
    if (!this.isConnectedHost(room, requesterId)) {
      return { ok: false, error: 'Only the current connected host can transfer ownership.' };
    }
    if (targetPlayerId === requesterId) {
      return { ok: false, error: 'You are already the host.' };
    }

    const fromSeat = room.seats.find((s) => s.playerId === requesterId);
    const toSeat = room.seats.find((s) => s.playerId === targetPlayerId);
    if (!fromSeat || !toSeat || toSeat.type !== 'human' || !toSeat.connected) {
      return { ok: false, error: 'Target must be a connected human player.' };
    }

    this.cancelHostGraceTimer(room);
    this.cancelAiStartTimer(room);
    room.pendingHostTransfer = null;
    room.hostPlayerId = toSeat.playerId;
    room.aiHostActive = false;
    room.suspendedHostId = null;
    this.touchRoom(room);

    this.emitNote(room, 'success', `${toSeat.name} is now the room host.`);
    this.sink.onRoomUpdated(room);
    return {
      ok: true,
      newHostPlayerId: toSeat.playerId,
      previousHostPlayerId: fromSeat.playerId,
    };
  }

  /**
   * Section 19: Manual host transfer request -> requires acceptance by selected connected player.
   */
  public requestHostTransfer(
    roomCode: string,
    requesterId: string,
    targetPlayerId: string
  ): { ok: true } | { ok: false; error: string } {
    const room = this.rooms.get(roomCode);
    if (!room || room.status === 'closed') return { ok: false, error: 'Room not found.' };
    if (!this.isConnectedHost(room, requesterId)) {
      return { ok: false, error: 'Only the current connected host can transfer ownership.' };
    }
    if (targetPlayerId === requesterId) {
      return { ok: false, error: 'You are already the host.' };
    }

    const fromSeat = room.seats.find((s) => s.playerId === requesterId);
    const toSeat = room.seats.find((s) => s.playerId === targetPlayerId);
    if (!fromSeat || !toSeat || toSeat.type !== 'human' || !toSeat.connected) {
      return { ok: false, error: 'Target must be a connected human player.' };
    }
    if (
      room.pendingHostTransfer &&
      room.pendingHostTransfer.toPlayerId === targetPlayerId &&
      room.pendingHostTransfer.fromPlayerId === requesterId
    ) {
      return { ok: false, error: `A host transfer request to ${toSeat.name} is already pending.` };
    }

    room.pendingHostTransfer = {
      fromPlayerId: fromSeat.playerId,
      fromPlayerName: fromSeat.name,
      toPlayerId: toSeat.playerId,
      toPlayerName: toSeat.name,
      requestedAt: Date.now(),
    };
    this.touchRoom(room);

    this.emitNote(
      room,
      'info',
      `${fromSeat.name} wants to transfer Host ownership to you.`,
      toSeat.playerId
    );
    this.sink.onRoomUpdated(room);
    return { ok: true };
  }

  public respondHostTransfer(
    roomCode: string,
    responderId: string,
    accept: boolean
  ): { ok: true } | { ok: false; error: string } {
    const room = this.rooms.get(roomCode);
    if (!room || room.status === 'closed' || !room.pendingHostTransfer) {
      return { ok: false, error: 'No pending host transfer request.' };
    }
    if (room.pendingHostTransfer.toPlayerId !== responderId) {
      return { ok: false, error: 'This transfer request is not addressed to you.' };
    }
    const responderSeat = room.seats.find((s) => s.playerId === responderId);
    if (!responderSeat || responderSeat.type !== 'human' || !responderSeat.connected) {
      room.pendingHostTransfer = null;
      return { ok: false, error: 'You must be connected in this room to respond.' };
    }

    const req = room.pendingHostTransfer;
    room.pendingHostTransfer = null;
    this.touchRoom(room);

    if (accept) {
      this.cancelHostGraceTimer(room);
      room.hostPlayerId = responderId;
      room.aiHostActive = false;
      room.suspendedHostId = null;
      this.cancelAiStartTimer(room);
      this.emitNote(room, 'success', `Host ownership transferred to ${req.toPlayerName}.`);
    } else {
      this.emitNote(
        room,
        'info',
        `${req.toPlayerName} declined the host transfer request.`,
        req.fromPlayerId
      );
    }

    this.sink.onRoomUpdated(room);
    return { ok: true };
  }

  public cancelRoom(
    roomCode: string,
    requesterId: string
  ): { ok: true } | { ok: false; error: string } {
    const room = this.rooms.get(roomCode);
    if (!room || room.status === 'closed') return { ok: false, error: 'Room not found.' };
    if (!this.isConnectedHost(room, requesterId)) {
      return { ok: false, error: 'Only the host can cancel this room.' };
    }
    if (room.status === 'playing') {
      return { ok: false, error: 'Cannot cancel a game already in progress.' };
    }
    this.closeRoom(room, 'The host cancelled the room.');
    return { ok: true };
  }

  private closeRoom(room: InternalRoom, reason: string): void {
    const wasPlayingMatch = room.status === 'playing' && Boolean(room.matchId);
    this.clearAllTimers(room);
    room.status = 'closed';
    room.closeReason = reason;
    if (wasPlayingMatch) {
      this.sink.onMatchAbandoned?.(room, reason);
    }
    const memberIds = room.seats.map((s) => s.playerId);
    room.voiceStates.clear();
    room.emojiCooldownByPlayer.clear();
    room.chatMessages = [];
    room.chatTimestampsByPlayer.clear();
    room.chatReportedKeys.clear();
    this.rooms.delete(room.roomCode);
    this.recordExpiredCode(room.roomCode);
    this.sink.onRoomClosed(room.roomCode, reason, memberIds);
  }

  private maybeTriggerAiHostAutoStart(room: InternalRoom): void {
    if (!room.aiHostActive || room.status !== 'waiting') return;
    if (room.seats.length !== room.capacity) return;
    // Do not auto-start an empty room with zero connected human players
    if (!room.seats.some((s) => s.type === 'human' && s.connected)) return;
    // AUD-012: Guard against duplicate auto-start timers & duplicate notifications
    if (room.aiStartTimer) return;

    this.emitNote(room, 'info', 'Room is full! AI Room Host is starting the game...');
    room.aiStartTimer = setTimeout(() => {
      room.aiStartTimer = undefined;
      if (
        room.aiHostActive &&
        room.status === 'waiting' &&
        room.seats.length === room.capacity &&
        room.seats.some((s) => s.type === 'human' && s.connected)
      ) {
        this.startGameInternal(room);
      }
    }, this.opts.aiAutoStartDelayMs);
  }

  public startGame(
    roomCode: string,
    requesterId: string
  ): { ok: true } | { ok: false; error: string } {
    const room = this.rooms.get(roomCode);
    if (!room || room.status !== 'waiting') {
      return { ok: false, error: 'Room is not ready to start.' };
    }
    if (!this.isConnectedHost(room, requesterId)) {
      return { ok: false, error: 'Only the host can start the game.' };
    }
    // Section 16: Room starts only when its required number of players is present
    if (room.seats.length !== room.capacity) {
      return {
        ok: false,
        error: `Waiting for ${room.capacity - room.seats.length} more player(s) (${room.seats.length}/${room.capacity}).`,
      };
    }

    this.startGameInternal(room);
    return { ok: true };
  }

  private startGameInternal(
    room: InternalRoom,
    activeSeats?: RoomSeat[],
    options?: { isRematch?: boolean }
  ): void {
    this.cancelAiStartTimer(room);
    this.cancelHostGraceTimer(room);
    if (room.vacancyTimer) {
      clearTimeout(room.vacancyTimer);
      room.vacancyTimer = undefined;
      room.vacancyExpiresAt = null;
    }
    if (room.rematchTimer) {
      clearTimeout(room.rematchTimer);
      room.rematchTimer = undefined;
    }

    let seatsToPlay = activeSeats ? [...activeSeats] : [...room.seats];
    if (options?.isRematch) {
      const previousOrderIds =
        room.gameState?.players.map((p) => p.id) ?? seatsToPlay.map((s) => s.playerId);
      seatsToPlay = randomizeRematchSeatingOrder(
        seatsToPlay,
        (s) => s.playerId,
        previousOrderIds,
        this.getSeatShuffleRng()
      );
    }

    // Never automatically reduce room.capacity or detach seated players on game start.
    room.seats = seatsToPlay;
    room.removedPlayerIds.clear();
    room.departedSafePlayerIds.clear();
    room.chatMessages = [];
    room.chatReportedKeys.clear();
    room.rematch = null;
    room.status = 'playing';
    room.finishedAt = null;
    room.matchId = crypto.randomUUID();
    room.matchStartedAt = Date.now();
    room.matchParticipantProfiles = new Map();
    room.matchVerifiedProfileIds = new Set();
    let verifiedCountAtStart = 0;
    let botCountAtStart = 0;
    for (const s of seatsToPlay) {
      if (s.type === 'bot') {
        botCountAtStart += 1;
        continue;
      }
      const pid = room.seatProfileIds.get(s.playerId);
      if (pid) {
        room.matchParticipantProfiles.set(s.playerId, pid);
        if (room.seatVerifiedRegistered.get(s.playerId) === true) {
          room.matchVerifiedProfileIds.add(pid);
          verifiedCountAtStart += 1;
        }
      }
    }

    // Server-authoritative ranked eligibility locked at match start;
    // preserves original starting player_count category even if players disconnect or are removed later.
    const startingSeatCount = seatsToPlay.length;
    if (room.visibility !== 'public') {
      room.matchIsRanked = false;
      room.matchRankedPlayerCount = null;
      room.matchRankedReason = 'Private rooms are unranked.';
    } else if (botCountAtStart > 0) {
      room.matchIsRanked = false;
      room.matchRankedPlayerCount = startingSeatCount;
      room.matchRankedReason = 'Unranked — public match started with bot-filled seats.';
    } else if (verifiedCountAtStart < 2 || startingSeatCount < 2 || startingSeatCount > 12) {
      room.matchIsRanked = false;
      room.matchRankedPlayerCount = startingSeatCount;
      room.matchRankedReason =
        'Unranked — ranked public matches require at least 2 verified registered players and no bots.';
    } else {
      room.matchIsRanked = true;
      room.matchRankedPlayerCount = startingSeatCount;
      room.matchRankedReason = `Ranked ${startingSeatCount}P public match`;
    }

    this.touchRoom(room);

    const playerConfigs: PlayerConfig[] = seatsToPlay.map((s) => {
      const resolvedAvatarId = s.avatarId ?? s.botAvatarId;
      return {
        id: s.playerId,
        name: s.name,
        type: s.type,
        avatarColor: s.avatarColor,
        ...(resolvedAvatarId
          ? { avatarId: resolvedAvatarId, botAvatarId: resolvedAvatarId }
          : {}),
        ...(s.type === 'human' && sanitizeAvatarRouteUrl(s.customAvatarUrl)
          ? { customAvatarUrl: sanitizeAvatarRouteUrl(s.customAvatarUrl) }
          : {}),
      };
    });

    room.gameState = createInitialGameState(playerConfigs, {
      rng: this.opts.rng,
      difficulty: room.difficulty,
    });
    // Sync connection status into fresh GameState
    for (const s of seatsToPlay) {
      if (!s.connected) {
        room.gameState = markPlayerConnection(room.gameState, s.playerId, false);
      }
    }

    this.sink.onMatchStarted?.(room);
    this.emitNote(room, 'success', 'Cards dealt! Game started — Ace of Spades leads.');
    this.sink.onRoomUpdated(room);
    this.scheduleNextServerStep(room);
  }

  public playCardAction(
    roomCode: string,
    playerId: string,
    cardId: string
  ): { ok: true } | { ok: false; error: string } {
    const room = this.rooms.get(roomCode);
    if (!room || room.status !== 'playing' || !room.gameState) {
      return { ok: false, error: 'No active game in this room.' };
    }
    if (room.removedPlayerIds.has(playerId)) {
      return { ok: false, error: 'You were removed from this game after 3 missed turns.' };
    }
    if (room.gameState.phase !== 'playing') {
      return { ok: false, error: 'Please wait until the current trick finishes.' };
    }

    const res = playCard(room.gameState, playerId, cardId, { isAutoPlay: false });
    if (!res.ok) return res;

    this.clearTurnAndBotTimers(room);
    room.gameState = res.state;
    this.touchRoom(room);
    this.handlePostStateTransition(room);
    return { ok: true };
  }

  /**
   * Section 10: Voluntary Exit between tricks for active players,
   * OR immediate clean exit for officially finished (or already removed) players without altering game state.
   */
  public voluntaryExitInGame(
    roomCode: string,
    playerId: string
  ):
    | { ok: true; reason: 'voluntary_exit' | 'finished_exit'; message: string }
    | { ok: false; error: string } {
    const room = this.rooms.get(roomCode);
    if (!room || room.status !== 'playing' || !room.gameState) {
      return { ok: false, error: 'No active game.' };
    }

    const gamePlayer = room.gameState.players.find((p) => p.id === playerId);
    const seatIdx = room.seats.findIndex((s) => s.playerId === playerId);
    const seat = seatIdx >= 0 ? room.seats[seatIdx] : undefined;

    // Officially finished players (or players already removed after 3 missed turns)
    // may leave at any time without affecting remaining players, cards, or game state.
    if (
      gamePlayer &&
      ((gamePlayer.finished && gamePlayer.hand.length === 0 && !gamePlayer.removed) ||
        gamePlayer.removed)
    ) {
      const wasFinished = gamePlayer.finished && !gamePlayer.removed;
      const playerName = seat?.name ?? gamePlayer.name;

      // Detach their seat and revoke session token so they don't linger in rematch/reconnect
      if (seatIdx >= 0) {
        room.seats.splice(seatIdx, 1);
      }
      this.removeVoiceParticipant(room, playerId);
      room.emojiCooldownByPlayer.delete(playerId);
      room.seatProfileIds.delete(playerId);
      this.revokePlayerTokens(room, playerId);
      this.touchRoom(room);

      if (
        room.pendingHostTransfer &&
        (room.pendingHostTransfer.fromPlayerId === playerId ||
          room.pendingHostTransfer.toPlayerId === playerId)
      ) {
        room.pendingHostTransfer = null;
      }

      // Mark connection false in gameState without altering finished/finishOrder/cards/trick/turn
      room.gameState = markPlayerConnection(room.gameState, playerId, false);

      // AUD-013: Close ghost bot-only rooms if zero human seats remain (disconnected humans still keep room alive)
      const remainingHumans = room.seats.filter((s) => s.type === 'human');
      if (remainingHumans.length === 0) {
        this.closeRoom(room, 'All human players left the game.');
        return {
          ok: true,
          reason: 'finished_exit',
          message: wasFinished
            ? 'You left the table. Your finishing position is preserved.'
            : 'You left the room.',
        };
      }

      if (room.hostPlayerId === playerId || room.suspendedHostId === playerId) {
        room.hostPlayerId = null;
        room.suspendedHostId = null;
        room.aiHostActive = true;
        this.emitNote(
          room,
          'info',
          `${playerName} left the table. AI Room Host now manages the room.`
        );
      } else {
        this.emitNote(
          room,
          'info',
          wasFinished
            ? `${playerName} finished and left the table. The game continues.`
            : `${playerName} left the room.`
        );
      }

      this.sink.onRoomUpdated(room);
      return {
        ok: true,
        reason: 'finished_exit',
        message: wasFinished
          ? 'You left the table. Your finishing position is preserved while remaining players finish.'
          : 'You left the room.',
      };
    }

    if (!canVoluntarilyExit(room.gameState)) {
      return {
        ok: false,
        error: 'Exit is disabled mid-trick. Please wait until the current trick finishes.',
      };
    }

    const res = removePlayerAndRedistribute(
      room.gameState,
      playerId,
      'voluntary_exit',
      this.opts.rng
    );
    if (!res.ok) return res;

    this.clearTurnAndBotTimers(room);
    room.gameState = res.state;
    room.removedPlayerIds.add(playerId);
    this.revokePlayerTokens(room, playerId);
    this.touchRoom(room);

    if (seatIdx >= 0) {
      room.seats.splice(seatIdx, 1);
    }
    this.removeVoiceParticipant(room, playerId);
    room.emojiCooldownByPlayer.delete(playerId);
    room.seatProfileIds.delete(playerId);

    if (
      room.pendingHostTransfer &&
      (room.pendingHostTransfer.fromPlayerId === playerId ||
        room.pendingHostTransfer.toPlayerId === playerId)
    ) {
      room.pendingHostTransfer = null;
    }

    // AUD-013: Close ghost bot-only rooms if zero human seats remain (disconnected humans still keep room alive)
    const isFinalTwoForfeitFinish =
      res.state.phase === 'finished' && res.state.donkeyPlayerId === playerId;
    const remainingHumans = room.seats.filter((s) => s.type === 'human');
    if (remainingHumans.length === 0) {
      // If a final-two forfeit (or final exit) legitimately completed the match, persist it as Completed
      // before closing the empty room so forfeit losses & preserved ranks are recorded accurately!
      if (room.gameState.phase === 'finished') {
        room.status = 'finished';
        room.finishedAt = Date.now();
        this.sink.onMatchCompleted?.(room);
      }
      this.closeRoom(room, 'All human players left the game.');
      return {
        ok: true,
        reason: 'voluntary_exit',
        message: isFinalTwoForfeitFinish
          ? (res.state.endReason ?? 'Exited game between tricks.')
          : 'Exited game between tricks.',
      };
    }

    // Voluntary host departure -> AI Room Host takes over permanently
    if (room.hostPlayerId === playerId || room.suspendedHostId === playerId) {
      room.hostPlayerId = null;
      room.suspendedHostId = null;
      room.aiHostActive = true;
      this.emitNote(
        room,
        'info',
        `${seat?.name ?? 'Host'} left between tricks. AI Room Host now manages the room.`
      );
    }

    const redist = res.state.lastRedistribution;

    if (isFinalTwoForfeitFinish) {
      this.emitNote(
        room,
        'warning',
        res.state.endReason ?? `${redist?.removedPlayerName ?? 'Player'} exited the game.`
      );
    } else if (redist) {
      this.emitNote(
        room,
        'warning',
        `${redist.removedPlayerName} exited between tricks. ${redist.cardsDistributedCount} cards redistributed clockwise.`
      );
    }

    this.handlePostStateTransition(room);
    return {
      ok: true,
      reason: 'voluntary_exit',
      message: isFinalTwoForfeitFinish
        ? (res.state.endReason ?? 'Exited game between tricks.')
        : redist
          ? `Exited between tricks. ${redist.cardsDistributedCount} cards redistributed clockwise.`
          : 'Exited game between tricks.',
    };
  }

  private buildFinishedGameStandings(room: InternalRoom): FinishedGameStanding[] {
    if (!room.gameState) return [];
    const gs = room.gameState;
    return gs.players
      .map((p) => ({
        seatPlayerId: p.id,
        profilePlayerId: room.matchParticipantProfiles.get(p.id) ?? room.seatProfileIds.get(p.id),
        name: p.name,
        type: p.type,
        avatarId: p.avatarId ?? p.botAvatarId,
        avatarColor: p.avatarColor,
        ...(p.type === 'human' && sanitizeAvatarRouteUrl(p.customAvatarUrl)
          ? { customAvatarUrl: sanitizeAvatarRouteUrl(p.customAvatarUrl) }
          : {}),
        finishOrder: p.finishOrder,
        isDonkey: gs.donkeyPlayerId === p.id,
        removed: p.removed,
        departedSafe: room.departedSafePlayerIds.has(p.id),
        cardCount: p.hand.length,
      }))
      .sort((a, b) => {
        const rankWeight = (entry: FinishedGameStanding): number => {
          if (entry.finishOrder !== null) return entry.finishOrder;
          if (entry.isDonkey && !entry.removed) return 100;
          if (entry.isDonkey && entry.removed) return 101;
          if (entry.removed) return 102;
          return 50;
        };
        const diff = rankWeight(a) - rankWeight(b);
        if (diff !== 0) return diff;
        return a.name.localeCompare(b.name);
      });
  }

  /**
   * Graceful Finish Game action strictly for players who have ALREADY secured a safe finishing position:
   * - Locks their achieved finishOrder.
   * - Never treats them as abandoned or lost.
   * - If only bots remain active, auto-resolves the remaining game using existing rules so one bot becomes Donkey.
   * - If other human players remain active, detaches this player cleanly without "Player Left" / "User Exited" / "Left in Middle" messaging,
   *   and lets the remaining humans continue playing normally until final completion.
   */
  public finishGameForSafePlayer(
    roomCode: string,
    playerId: string
  ):
    | { ok: true; mode: 'completed' | 'in_progress'; snapshot: FinishedGameSnapshot }
    | { ok: false; error: string } {
    const room = this.rooms.get(roomCode);
    if (!room || room.status !== 'playing' || !room.gameState) {
      return { ok: false, error: 'No active game in progress.' };
    }

    const gamePlayer = room.gameState.players.find((p) => p.id === playerId);
    if (
      !gamePlayer ||
      !gamePlayer.finished ||
      gamePlayer.hand.length > 0 ||
      gamePlayer.removed ||
      gamePlayer.finishOrder === null
    ) {
      return {
        ok: false,
        error: 'Finish Game is only available after you have secured a safe finishing position.',
      };
    }

    const lockedFinishOrder = gamePlayer.finishOrder;
    const remainingActiveHumans = room.gameState.players.filter(
      (p) => p.type === 'human' && p.id !== playerId && !p.finished && !p.removed
    );

    // Case 1: Only bots remain actively playing — auto-resolve immediately using real Last Donkey rules!
    if (remainingActiveHumans.length === 0) {
      const resolved = resolveRemainingBotMatch(room.gameState, this.opts.rng);
      if (!resolved.ok) return resolved;

      this.clearTurnAndBotTimers(room);
      if (room.trickTimer) {
        clearTimeout(room.trickTimer);
        room.trickTimer = undefined;
      }

      room.gameState = resolved.state;
      room.status = 'finished';
      room.finishedAt = Date.now();
      this.touchRoom(room);

      const donkey = room.gameState.players.find(
        (p) => p.id === room.gameState?.donkeyPlayerId
      );
      this.sink.onMatchCompleted?.(room);
      this.emitNote(
        room,
        'info',
        donkey
          ? `Game Over! ${donkey.name} is the Last Donkey.`
          : 'Game Over! All remaining players finished simultaneously.'
      );
      this.sink.onRoomUpdated(room);

      const viewerState = this.buildClientView(room, playerId);
      const snapshot: FinishedGameSnapshot = {
        matchId: room.matchId,
        roomCode: room.roomCode,
        tableName: room.tableName,
        difficulty: room.difficulty,
        matchStatus: 'completed',
        yourSeatPlayerId: playerId,
        yourName: gamePlayer.name,
        yourAvatarId: gamePlayer.avatarId ?? gamePlayer.botAvatarId,
        yourFinishOrder: lockedFinishOrder,
        donkeySeatPlayerId: donkey ? donkey.id : null,
        donkeyName: donkey ? donkey.name : null,
        endReason: room.gameState.endReason,
        tricksPlayed: room.gameState.trickHistory.length,
        standings: this.buildFinishedGameStandings(room),
        gameState: viewerState.gameState,
      };
      return { ok: true, mode: 'completed', snapshot };
    }

    // Case 2: Other human players are still actively playing — detach gracefully & keep match ongoing!
    room.departedSafePlayerIds.add(playerId);
    const seatIdx = room.seats.findIndex((s) => s.playerId === playerId);
    if (seatIdx >= 0) {
      room.seats.splice(seatIdx, 1);
    }
    this.removeVoiceParticipant(room, playerId);
    room.emojiCooldownByPlayer.delete(playerId);
    room.seatProfileIds.delete(playerId);
    this.revokePlayerTokens(room, playerId);
    this.touchRoom(room);

    if (
      room.pendingHostTransfer &&
      (room.pendingHostTransfer.fromPlayerId === playerId ||
        room.pendingHostTransfer.toPlayerId === playerId)
    ) {
      room.pendingHostTransfer = null;
    }

    // Preserve finished & finishOrder untouched; mark socket connection false without flagging removed
    room.gameState = markPlayerConnection(room.gameState, playerId, false);

    // If the safe-finishing player was the room host, hand room controls smoothly to AI Room Host
    // without using "Player Left" / "User Exited" / "Left in Middle" language.
    if (room.hostPlayerId === playerId || room.suspendedHostId === playerId) {
      room.hostPlayerId = null;
      room.suspendedHostId = null;
      room.aiHostActive = true;
      this.emitNote(room, 'info', 'AI Room Host is now managing the room.');
    }

    this.sink.onPlayerDepartedSafe?.(room, playerId, lockedFinishOrder);
    this.sink.onRoomUpdated(room);

    const snapshot: FinishedGameSnapshot = {
      matchId: room.matchId,
      roomCode: room.roomCode,
      tableName: room.tableName,
      difficulty: room.difficulty,
      matchStatus: 'ongoing',
      yourSeatPlayerId: playerId,
      yourName: gamePlayer.name,
      yourAvatarId: gamePlayer.avatarId ?? gamePlayer.botAvatarId,
      yourFinishOrder: lockedFinishOrder,
      donkeySeatPlayerId: null,
      donkeyName: null,
      endReason: null,
      tricksPlayed: room.gameState.trickHistory.length,
      standings: this.buildFinishedGameStandings(room),
      gameState: null,
    };

    return { ok: true, mode: 'in_progress', snapshot };
  }

  private clearTurnAndBotTimers(room: InternalRoom): void {
    if (room.turnTimer) clearTimeout(room.turnTimer);
    if (room.botTimer) clearTimeout(room.botTimer);
    if (room.trickTimer) clearTimeout(room.trickTimer);
    room.turnTimer = undefined;
    room.botTimer = undefined;
    room.trickTimer = undefined;
    room.turnDeadlineAt = null;
    room.trickResolutionEndsAt = null;
    room.trickResolutionDurationMs = null;
  }

  private handlePostStateTransition(room: InternalRoom): void {
    if (!room.gameState) return;
    this.touchRoom(room);

    if (room.gameState.phase === 'finished') {
      this.clearTurnAndBotTimers(room);
      room.status = 'finished';
      room.finishedAt = Date.now();
      this.sink.onMatchCompleted?.(room);
      const donkey = room.gameState.players.find((p) => p.id === room.gameState?.donkeyPlayerId);
      this.emitNote(
        room,
        'info',
        donkey
          ? `Game Over! ${donkey.name} is the Last Donkey.`
          : 'Game Over! All remaining players finished simultaneously.'
      );
      this.sink.onRoomUpdated(room);
      return;
    }

    if (room.gameState.phase === 'trick_result') {
      this.clearTurnAndBotTimers(room);
      const isFailed = room.gameState.lastOutcome?.type === 'failed';
      const delay = isFailed ? this.opts.trickFailDelayMs : this.opts.trickSuccessDelayMs;
      room.trickResolutionDurationMs = delay;
      room.trickResolutionEndsAt = Date.now() + delay;
      this.sink.onRoomUpdated(room);
      this.scheduleTrickResolutionTimer(room, delay);
      return;
    }

    this.sink.onRoomUpdated(room);
    this.scheduleNextServerStep(room);
  }

  private scheduleTrickResolutionTimer(room: InternalRoom, delay: number): void {
    if (!room.gameState || room.status !== 'playing' || room.gameState.phase !== 'trick_result') {
      return;
    }
    const expectedMatchId = room.matchId;
    const expectedTrickNumber = room.gameState.currentTrick.trickNumber;
    room.trickTimer = setTimeout(() => {
      room.trickTimer = undefined;
      if (
        room.status !== 'playing' ||
        !room.gameState ||
        room.matchId !== expectedMatchId ||
        room.gameState.phase !== 'trick_result' ||
        room.gameState.currentTrick.trickNumber !== expectedTrickNumber
      ) {
        return;
      }
      room.trickResolutionEndsAt = null;
      room.trickResolutionDurationMs = null;
      room.gameState = continueAfterTrick(room.gameState);
      this.handlePostStateTransition(room);
    }, delay);
  }

  private scheduleNextServerStep(room: InternalRoom): void {
    if (!room.gameState || room.status !== 'playing') return;

    this.clearTurnAndBotTimers(room);

    // Phase: trick_result -> pause player turn timers & bot actions until countdown completes
    if (room.gameState.phase === 'trick_result') {
      const isFailed = room.gameState.lastOutcome?.type === 'failed';
      const delay = isFailed ? this.opts.trickFailDelayMs : this.opts.trickSuccessDelayMs;
      room.trickResolutionDurationMs = delay;
      room.trickResolutionEndsAt = Date.now() + delay;
      this.touchRoom(room);
      this.sink.onRoomUpdated(room);
      this.scheduleTrickResolutionTimer(room, delay);
      return;
    }

    // Phase: playing
    const turnId = room.gameState.currentTurnPlayerId;
    if (!turnId) return;

    const currentPlayer = room.gameState.players.find((p) => p.id === turnId);
    if (!currentPlayer) return;

    // Bot turn -> routes strictly through sanitized BotPublicObservation for room.difficulty
    if (currentPlayer.type === 'bot') {
      const expectedMatchId = room.matchId;
      const expectedTrickNumber = room.gameState.currentTrick.trickNumber;
      const expectedPlayCount = room.gameState.currentTrick.plays.length;
      room.botTimer = setTimeout(() => {
        room.botTimer = undefined;
        if (
          room.status !== 'playing' ||
          !room.gameState ||
          room.matchId !== expectedMatchId ||
          room.gameState.phase !== 'playing' ||
          room.gameState.currentTurnPlayerId !== currentPlayer.id ||
          room.gameState.currentTrick.trickNumber !== expectedTrickNumber ||
          room.gameState.currentTrick.plays.length !== expectedPlayCount
        ) {
          return;
        }
        const card =
          chooseBotCard(
            room.gameState,
            currentPlayer.id,
            room.difficulty,
            this.opts.rng
          ) ?? chooseRandomLegalCard(room.gameState, currentPlayer.id, this.opts.rng);
        if (!card) return;
        const res = playCard(room.gameState, currentPlayer.id, card.id, { isAutoPlay: true });
        if (res.ok) {
          room.gameState = res.state;
          this.handlePostStateTransition(room);
        }
      }, this.opts.botDelayMs);
      return;
    }

    // Human turn -> server authoritative turn timer (Section 12 & 13)
    // If player is disconnected and timer is Off, still use 15s fallback so game NEVER stalls!
    const effectiveSeconds =
      room.turnTimerSeconds > 0
        ? room.turnTimerSeconds
        : !currentPlayer.connected
          ? this.opts.disconnectedFallbackTimerSeconds
          : 0;

    if (effectiveSeconds > 0) {
      room.turnDeadlineAt = Date.now() + effectiveSeconds * 1000;
      this.touchRoom(room);
      this.sink.onRoomUpdated(room);

      room.turnTimer = setTimeout(() => {
        this.executeMissedTurnTimeout(room, currentPlayer.id);
      }, effectiveSeconds * 1000);
    }
  }

  private scheduleDisconnectedFallbackTurnTimer(room: InternalRoom, playerId: string): void {
    // Guard against duplicate fallback timers
    if (room.turnTimer) return;
    const fallbackSeconds = this.opts.disconnectedFallbackTimerSeconds;
    if (fallbackSeconds <= 0) return;

    room.turnDeadlineAt = Date.now() + fallbackSeconds * 1000;
    this.touchRoom(room);
    this.sink.onRoomUpdated(room);

    room.turnTimer = setTimeout(() => {
      this.executeMissedTurnTimeout(room, playerId);
    }, fallbackSeconds * 1000);
  }

  public executeMissedTurnTimeout(room: InternalRoom, playerId: string): void {
    room.turnTimer = undefined;
    room.turnDeadlineAt = null;
    if (!room.gameState || room.gameState.phase !== 'playing') return;
    if (room.gameState.currentTurnPlayerId !== playerId) return;

    const player = room.gameState.players.find((p) => p.id === playerId);
    const res = handleMissedTurn(room.gameState, playerId, this.opts.rng);
    if (!res.ok) return;

    room.gameState = res.state;

    if (res.action === 'auto_played' && res.autoPlayedCard) {
      this.emitNote(
        room,
        'warning',
        `${player?.name ?? 'Player'} missed turn (${res.missedCount}/3) — auto-played ${formatCard(res.autoPlayedCard)}.`
      );
    } else if (res.action === 'removed_and_redistributed') {
      room.removedPlayerIds.add(playerId);
      const seat = room.seats.find((s) => s.playerId === playerId);
      if (seat) {
        seat.connected = false;
        seat.presence = 'disconnected';
      }
      this.removeVoiceParticipant(room, playerId);
      if (
        room.pendingHostTransfer &&
        (room.pendingHostTransfer.fromPlayerId === playerId ||
          room.pendingHostTransfer.toPlayerId === playerId)
      ) {
        room.pendingHostTransfer = null;
      }
      // If removed player was the suspended/current host, AI Room Host permanently manages
      if (room.hostPlayerId === playerId || room.suspendedHostId === playerId) {
        room.hostPlayerId = null;
        room.suspendedHostId = null;
        room.aiHostActive = true;
      }
      const isFinalTwoForfeitFinish =
        res.state.phase === 'finished' && res.state.donkeyPlayerId === playerId;
      this.emitNote(
        room,
        'error',
        isFinalTwoForfeitFinish
          ? (res.state.endReason ??
              `${player?.name ?? 'Player'} was removed after 3 consecutive missed turns and loses.`)
          : `${player?.name ?? 'Player'} was removed after 3 consecutive missed turns. Their ${res.redistribution?.cardsDistributedCount ?? 0} cards were redistributed clockwise.`
      );
    }

    this.handlePostStateTransition(room);
  }

  // =========================================================================
  // SECTION 20: REMATCH SYSTEM (CAPACITY-PRESERVING & REJOIN-SAFE)
  // =========================================================================

  private getAcceptedEligibleRematchSeats(room: InternalRoom): RoomSeat[] {
    if (!room.rematch) return [];
    return room.seats.filter(
      (s) => (s.type === 'bot' || s.connected) && room.rematch?.votes[s.playerId] === 'accepted'
    );
  }

  private getMissingHumanSeats(room: InternalRoom): RoomSeat[] {
    return room.seats.filter((s) => s.type === 'human' && !s.connected);
  }

  /**
   * Rematch is strictly ready ONLY when all `room.capacity` required seats exist,
   * every human seat is connected (no one away on Home or disconnected),
   * and every seat has accepted. Never auto-reduces capacity.
   */
  private areAllRequiredSeatsReadyForRematch(room: InternalRoom): boolean {
    if (!room.rematch) return false;
    if (room.seats.length !== room.capacity) return false;
    if (this.getMissingHumanSeats(room).length > 0) return false;
    return room.seats.every((s) => room.rematch?.votes[s.playerId] === 'accepted');
  }

  private syncRematchVotesWithSeats(room: InternalRoom): void {
    if (!room.rematch) return;
    const currentSeatIds = new Set(room.seats.map((s) => s.playerId));
    for (const pid of Object.keys(room.rematch.votes)) {
      if (!currentSeatIds.has(pid)) {
        delete room.rematch.votes[pid];
      }
    }
    for (const seat of room.seats) {
      if (seat.type === 'bot') {
        room.rematch.votes[seat.playerId] = 'accepted';
      } else if (!seat.connected) {
        room.rematch.votes[seat.playerId] = 'waiting_rejoin';
      } else if (!(seat.playerId in room.rematch.votes)) {
        room.rematch.votes[seat.playerId] = 'pending';
      }
    }
    room.rematch.readyToStart = this.areAllRequiredSeatsReadyForRematch(room);
  }

  private hasPendingRematchVotes(room: InternalRoom): boolean {
    if (!room.rematch) return false;
    return room.seats.some(
      (s) => s.type === 'human' && s.connected && room.rematch?.votes[s.playerId] === 'pending'
    );
  }

  public requestRematch(
    roomCode: string,
    requesterId: string
  ): { ok: true } | { ok: false; error: string } {
    const room = this.rooms.get(roomCode);
    if (!room || room.status !== 'finished') {
      return { ok: false, error: 'Rematch is only available after a game ends.' };
    }
    const requesterSeat = room.seats.find((s) => s.playerId === requesterId);
    const isAuthorized =
      this.isConnectedHost(room, requesterId) ||
      (room.aiHostActive && Boolean(requesterSeat && requesterSeat.connected));
    if (!isAuthorized) {
      return { ok: false, error: 'Only the host can start a rematch.' };
    }

    // Prevent overlapping active rematch windows
    if (room.rematch && room.rematch.expiresAt > Date.now()) {
      return { ok: false, error: 'A rematch vote is already in progress.' };
    }

    // Require at least 2 seated players before initiating a rematch
    if (room.seats.length < 2) {
      return { ok: false, error: 'At least 2 eligible players are required to start a rematch.' };
    }

    const votes: Record<string, RematchState['votes'][string]> = {};
    for (const seat of room.seats) {
      if (seat.type === 'bot') {
        votes[seat.playerId] = 'accepted';
      } else if (seat.playerId === requesterId) {
        votes[seat.playerId] = 'accepted';
      } else if (!seat.connected) {
        votes[seat.playerId] = 'waiting_rejoin';
      } else {
        votes[seat.playerId] = 'pending';
      }
    }

    room.rematch = {
      initiatedBy: room.aiHostActive ? 'AI_ROOM_HOST' : requesterId,
      expiresAt: Date.now() + this.opts.rematchTimeoutMs,
      votes,
      readyToStart: false,
    };
    this.syncRematchVotesWithSeats(room);
    this.touchRoom(room);

    this.emitNote(
      room,
      'info',
      `Rematch requested! Waiting for all ${room.capacity} seats to be ready.`
    );
    this.sink.onRoomUpdated(room);

    if (room.rematchTimer) clearTimeout(room.rematchTimer);
    room.rematchTimer = setTimeout(() => {
      this.finalizeRematchWindow(room);
    }, this.opts.rematchTimeoutMs);

    // Only auto-finalize under AI Host when ALL required seats are present, connected, and accepted
    if (room.aiHostActive && this.areAllRequiredSeatsReadyForRematch(room)) {
      this.finalizeRematchWindow(room);
    }

    return { ok: true };
  }

  public respondRematch(
    roomCode: string,
    playerId: string,
    accept: boolean
  ): { ok: true } | { ok: false; error: string } {
    const room = this.rooms.get(roomCode);
    if (!room || room.status !== 'finished' || !room.rematch) {
      return { ok: false, error: 'No active rematch invitation.' };
    }
    if (Date.now() > room.rematch.expiresAt) {
      return { ok: false, error: 'The rematch response window has expired.' };
    }
    const seat = room.seats.find((s) => s.playerId === playerId);
    if (!seat || !(playerId in room.rematch.votes)) {
      return { ok: false, error: 'You are not part of this rematch.' };
    }
    if (seat.type === 'human' && !seat.connected) {
      return { ok: false, error: 'Reconnect to respond to the rematch invitation.' };
    }

    room.rematch.votes[playerId] = accept ? 'accepted' : 'declined';
    this.syncRematchVotesWithSeats(room);
    this.touchRoom(room);

    this.emitNote(
      room,
      accept ? 'success' : 'info',
      `${seat.name} ${accept ? 'accepted' : 'declined'} the rematch.`
    );
    this.sink.onRoomUpdated(room);

    // Under AI Host, ONLY auto-start when ALL required seats (full room.capacity) are ready!
    if (room.aiHostActive && this.areAllRequiredSeatsReadyForRematch(room)) {
      this.finalizeRematchWindow(room);
    }

    return { ok: true };
  }

  public startAcceptedRematch(
    roomCode: string,
    requesterId: string
  ): { ok: true } | { ok: false; error: string } {
    const room = this.rooms.get(roomCode);
    if (!room || room.status !== 'finished' || !room.rematch) {
      return { ok: false, error: 'No rematch in progress.' };
    }
    if (!room.aiHostActive && !this.isConnectedHost(room, requesterId)) {
      return { ok: false, error: 'Only the host can start the rematch.' };
    }
    if (
      room.aiHostActive &&
      !room.seats.some((s) => s.playerId === requesterId && s.connected)
    ) {
      return { ok: false, error: 'You must be connected in this room to start the rematch.' };
    }

    this.syncRematchVotesWithSeats(room);

    const missingSeats = this.getMissingHumanSeats(room);
    if (missingSeats.length > 0) {
      const names = missingSeats.map((s) => s.name).join(', ');
      return {
        ok: false,
        error: `Waiting for ${names} to rejoin before starting the rematch.`,
      };
    }

    if (room.seats.length !== room.capacity) {
      return {
        ok: false,
        error: `Waiting for all ${room.capacity} seats to be filled (${room.seats.length}/${room.capacity}).`,
      };
    }

    const acceptedSeats = this.getAcceptedEligibleRematchSeats(room);
    if (acceptedSeats.length !== room.capacity) {
      return {
        ok: false,
        error: `Waiting for all ${room.capacity} players to accept the rematch (${acceptedSeats.length}/${room.capacity} ready).`,
      };
    }

    this.startGameInternal(room, room.seats, { isRematch: true });
    return { ok: true };
  }

  private finalizeRematchWindow(room: InternalRoom): void {
    if (!room.rematch) return;
    if (room.rematchTimer) {
      clearTimeout(room.rematchTimer);
      room.rematchTimer = undefined;
    }

    // Reconcile votes with current seats (never detach/kick waiting players or shrink room capacity!)
    this.syncRematchVotesWithSeats(room);

    if (!this.areAllRequiredSeatsReadyForRematch(room)) {
      const missing = this.getMissingHumanSeats(room);
      room.rematch = null;
      this.emitNote(
        room,
        'warning',
        missing.length > 0
          ? `Rematch paused while waiting for ${missing.map((s) => s.name).join(', ')} to rejoin. Room capacity (${room.capacity}) preserved.`
          : `Not all ${room.capacity} seats were ready for the rematch. Room capacity (${room.capacity}) preserved — request a rematch when ready.`
      );
      this.sink.onRoomUpdated(room);
      return;
    }

    if (room.aiHostActive) {
      this.emitNote(
        room,
        'success',
        `AI Room Host starting ${room.capacity}-player rematch.`
      );
      this.startGameInternal(room, room.seats, { isRematch: true });
    } else {
      room.rematch.readyToStart = true;
      this.emitNote(
        room,
        'info',
        `All ${room.capacity} players are ready! Host may start the rematch now.`
      );
      this.sink.onRoomUpdated(room);
    }
  }

  // =========================================================================
  // IN-GAME EMOJI COMMUNICATION (Authoritative validation + spam cooldown)
  // =========================================================================

  public sendTableEmoji(
    roomCode: string,
    senderId: string,
    emojiId: string,
    targetPlayerId: string | 'all',
    now = Date.now()
  ): { ok: true; reaction: TableEmojiEvent } | { ok: false; error: string; code?: string } {
    const room = this.rooms.get(roomCode);
    if (!room || room.status === 'closed') {
      return { ok: false, error: 'Room not found.' };
    }
    const senderSeat = room.seats.find(
      (s) => s.playerId === senderId && s.type === 'human' && s.connected
    );
    if (!senderSeat) {
      return { ok: false, error: 'You must be connected in the room to send reactions.' };
    }
    if (!isValidTableEmojiId(emojiId)) {
      return { ok: false, error: 'Unsupported emoji reaction.', code: 'INVALID_EMOJI' };
    }

    let resolvedTargetId: string | 'all' = 'all';
    let targetName = 'Everyone';
    if (targetPlayerId !== 'all') {
      if (targetPlayerId === senderId) {
        return { ok: false, error: 'Choose another player or Everyone as the target.' };
      }
      const targetSeat = room.seats.find((s) => s.playerId === targetPlayerId);
      if (!targetSeat) {
        return { ok: false, error: 'Target player is not in this room.', code: 'INVALID_TARGET' };
      }
      resolvedTargetId = targetSeat.playerId;
      targetName = targetSeat.name;
    }

    const lastSentAt = room.emojiCooldownByPlayer.get(senderId) ?? 0;
    const elapsed = now - lastSentAt;
    if (lastSentAt > 0 && elapsed < EMOJI_COOLDOWN_MS) {
      const waitSec = Math.max(1, Math.ceil((EMOJI_COOLDOWN_MS - elapsed) / 1000));
      return {
        ok: false,
        error: `Please wait ${waitSec}s before sending another emoji.`,
        code: 'EMOJI_COOLDOWN',
      };
    }

    room.emojiCooldownByPlayer.set(senderId, now);
    const reaction: TableEmojiEvent = {
      id: `emj_${now}_${crypto.randomBytes(4).toString('hex')}`,
      roomCode: room.roomCode,
      senderId: senderSeat.playerId,
      senderName: senderSeat.name,
      targetPlayerId: resolvedTargetId,
      targetName,
      emojiId,
      timestamp: now,
    };

    this.sink.onEmojiReaction?.(room, reaction);
    return { ok: true, reaction };
  }

  // =========================================================================
  // REAL-TIME ROOM TEXT CHAT & SAFETY MODERATION (Online Public & Private Rooms)
  // =========================================================================

  public isChatAvailable(
    roomCodeOrRoom: string | InternalRoom,
    viewerPlayerId?: string
  ): boolean {
    const room =
      typeof roomCodeOrRoom === 'string' ? this.rooms.get(roomCodeOrRoom) : roomCodeOrRoom;
    if (!room || room.status === 'closed') return false;
    return isOnlineRoomChatAvailable({
      status: room.status,
      yourPlayerId: viewerPlayerId,
      removedFromOngoingGame: viewerPlayerId
        ? room.removedPlayerIds.has(viewerPlayerId)
        : false,
      seats: room.seats.map((s) => ({
        playerId: s.playerId,
        type: s.type,
        removed: room.removedPlayerIds.has(s.playerId),
        departedSafe: room.departedSafePlayerIds.has(s.playerId),
      })),
      gamePlayers: room.gameState?.players ?? null,
    });
  }

  public getChatHistory(roomCode: string, viewerPlayerId?: string): RoomChatMessage[] {
    const room = this.rooms.get(roomCode);
    if (!room || !this.isChatAvailable(room, viewerPlayerId)) return [];
    return [...room.chatMessages];
  }

  public sendChatMessage(
    roomCode: string,
    senderId: string,
    rawText: unknown,
    options: { quickMessage?: boolean; now?: number } = {}
  ):
    | { ok: true; message: RoomChatMessage }
    | { ok: false; error: string; code?: string; retryAfterMs?: number } {
    const now = options.now ?? Date.now();
    const room = this.rooms.get(roomCode);
    if (!room || room.status === 'closed') {
      return { ok: false, error: 'Room not found.', code: 'ROOM_NOT_FOUND' };
    }

    // Strict server-side membership & human-only check (prevents impersonation & bot chat)
    const senderSeat = room.seats.find(
      (s) => s.playerId === senderId && s.type === 'human' && s.connected
    );
    if (!senderSeat) {
      return {
        ok: false,
        error: 'You must be connected in this room to send chat messages.',
        code: 'NOT_IN_ROOM',
      };
    }

    if (!this.isChatAvailable(room, senderId)) {
      return {
        ok: false,
        error: 'Room chat is only available during active gameplay with at least two human players.',
        code: 'CHAT_UNAVAILABLE',
      };
    }

    const sanitized = sanitizeAndFilterChatMessage(rawText);
    if (!sanitized.ok) {
      return sanitized;
    }

    // Dual rolling-window spam protection (6 / 5s burst, 30 / 60s sustained)
    const rateCheck = evaluateChatRateLimit(
      room.chatTimestampsByPlayer.get(senderId) ?? [],
      now
    );
    if (!rateCheck.allowed) {
      return {
        ok: false,
        error: rateCheck.error,
        code: 'CHAT_RATE_LIMITED',
        retryAfterMs: rateCheck.retryAfterMs,
      };
    }

    const updatedTimestamps = [...rateCheck.prunedTimestamps, now];
    room.chatTimestampsByPlayer.set(senderId, updatedTimestamps);
    room.lastActivityAt = now;

    const message: RoomChatMessage = {
      id: `chat_${now}_${crypto.randomBytes(4).toString('hex')}`,
      roomCode: room.roomCode,
      senderId: senderSeat.playerId,
      senderName: senderSeat.name,
      senderAvatarId: senderSeat.avatarId,
      senderAvatarColor: senderSeat.avatarColor,
      text: sanitized.text,
      timestamp: now,
      filtered: sanitized.filtered || undefined,
      quickMessage: options.quickMessage ? true : undefined,
    };

    room.chatMessages.push(message);
    if (room.chatMessages.length > CHAT_MAX_HISTORY) {
      room.chatMessages.splice(0, room.chatMessages.length - CHAT_MAX_HISTORY);
    }

    this.sink.onChatMessage?.(room, message);
    return { ok: true, message };
  }

  public prepareChatReport(
    roomCode: string,
    reporterId: string,
    messageId: string,
    rawReason: unknown,
    now = Date.now()
  ):
    | {
        ok: true;
        report: {
          id: string;
          roomCode: string;
          matchId: string | null;
          messageId: string;
          reporterPlayerId: string;
          reporterProfileId: string | null;
          reportedPlayerId: string;
          reportedProfileId: string | null;
          reportedSenderName: string;
          messageText: string;
          reason: string;
          createdAt: number;
          retainUntil: number;
        };
      }
    | { ok: false; error: string; code?: string } {
    const room = this.rooms.get(roomCode);
    if (!room || room.status === 'closed') {
      return { ok: false, error: 'Room not found.', code: 'ROOM_NOT_FOUND' };
    }
    const reporterSeat = room.seats.find(
      (s) => s.playerId === reporterId && s.type === 'human' && s.connected
    );
    if (!reporterSeat) {
      return { ok: false, error: 'You must be connected in this room to report messages.' };
    }

    const cleanMessageId = String(messageId ?? '').trim();
    const targetMsg = room.chatMessages.find((m) => m.id === cleanMessageId);
    if (!targetMsg) {
      return { ok: false, error: 'That chat message is no longer available to report.', code: 'CHAT_MESSAGE_NOT_FOUND' };
    }
    if (targetMsg.senderId === reporterId) {
      return { ok: false, error: 'You cannot report your own message.', code: 'CHAT_SELF_REPORT' };
    }

    const dedupeKey = `${reporterId}:${targetMsg.id}`;
    if (room.chatReportedKeys.has(dedupeKey)) {
      return { ok: false, error: 'You have already reported this message.', code: 'CHAT_ALREADY_REPORTED' };
    }
    room.chatReportedKeys.add(dedupeKey);

    return {
      ok: true,
      report: {
        id: `crep_${now}_${crypto.randomBytes(5).toString('hex')}`,
        roomCode: room.roomCode,
        matchId: room.matchId,
        messageId: targetMsg.id,
        reporterPlayerId: reporterSeat.playerId,
        reporterProfileId: room.seatProfileIds.get(reporterSeat.playerId) ?? null,
        reportedPlayerId: targetMsg.senderId,
        reportedProfileId: room.seatProfileIds.get(targetMsg.senderId) ?? null,
        reportedSenderName: targetMsg.senderName,
        messageText: targetMsg.text,
        reason: normalizeChatReportReason(rawReason),
        createdAt: now,
        retainUntil: now + CHAT_REPORT_RETENTION_MS,
      },
    };
  }

  // =========================================================================
  // LIVE MULTIPLAYER VOICE CHAT SIGNALING & ROSTER (Private Rooms Only)
  // =========================================================================

  private buildVoiceRoster(room: InternalRoom): VoiceParticipantState[] {
    if (room.visibility !== 'private') return [];
    const list: VoiceParticipantState[] = [];
    for (const seat of room.seats) {
      if (seat.type !== 'human' || !seat.connected) continue;
      const state = room.voiceStates.get(seat.playerId);
      if (!state || !state.enabled) continue;
      list.push({
        playerId: seat.playerId,
        name: seat.name,
        enabled: true,
        micMuted: state.micMuted,
        speaking: state.speaking && !state.micMuted,
      });
    }
    return list;
  }

  private removeVoiceParticipant(room: InternalRoom, playerId: string): void {
    if (!room.voiceStates.has(playerId)) return;
    room.voiceStates.delete(playerId);
    if (room.visibility === 'private') {
      this.sink.onVoiceRosterUpdated?.(room, this.buildVoiceRoster(room));
    }
  }

  public getVoiceRoster(roomCode: string): VoiceParticipantState[] {
    const room = this.rooms.get(roomCode);
    if (!room || room.status === 'closed' || room.visibility !== 'private') {
      return [];
    }
    return this.buildVoiceRoster(room);
  }

  public updateVoiceState(
    roomCode: string,
    playerId: string,
    state: { enabled: boolean; micMuted: boolean; speaking: boolean }
  ):
    | { ok: true; participants: VoiceParticipantState[] }
    | { ok: false; error: string; code?: string } {
    const room = this.rooms.get(roomCode);
    if (!room || room.status === 'closed') {
      return { ok: false, error: 'Room not found.' };
    }
    if (room.visibility !== 'private') {
      return {
        ok: false,
        error: 'Voice chat is currently available in private rooms only.',
        code: 'VOICE_PRIVATE_ONLY',
      };
    }
    const seat = room.seats.find(
      (s) => s.playerId === playerId && s.type === 'human' && s.connected
    );
    if (!seat) {
      return { ok: false, error: 'You must be connected in this room to use voice chat.' };
    }

    if (!state.enabled) {
      room.voiceStates.delete(playerId);
    } else {
      const micMuted = Boolean(state.micMuted);
      room.voiceStates.set(playerId, {
        enabled: true,
        micMuted,
        speaking: Boolean(state.speaking && !micMuted),
      });
    }

    const participants = this.buildVoiceRoster(room);
    this.sink.onVoiceRosterUpdated?.(room, participants);
    return { ok: true, participants };
  }

  public relayVoiceSignal(
    roomCode: string,
    fromPlayerId: string,
    targetPlayerId: string,
    signal: VoiceSignalPayload
  ): { ok: true } | { ok: false; error: string; code?: string } {
    const room = this.rooms.get(roomCode);
    if (!room || room.status === 'closed') {
      return { ok: false, error: 'Room not found.' };
    }
    if (room.visibility !== 'private') {
      return {
        ok: false,
        error: 'Voice chat is currently available in private rooms only.',
        code: 'VOICE_PRIVATE_ONLY',
      };
    }
    if (!targetPlayerId || targetPlayerId === fromPlayerId) {
      return { ok: false, error: 'Invalid voice peer target.' };
    }

    const fromSeat = room.seats.find(
      (s) => s.playerId === fromPlayerId && s.type === 'human' && s.connected
    );
    const targetSeat = room.seats.find(
      (s) => s.playerId === targetPlayerId && s.type === 'human' && s.connected
    );
    if (!fromSeat || !targetSeat) {
      return { ok: false, error: 'Both voice peers must be connected in the same private room.' };
    }
    if (!room.voiceStates.get(fromPlayerId)?.enabled || !room.voiceStates.get(targetPlayerId)?.enabled) {
      return { ok: false, error: 'Target peer does not have voice chat enabled.' };
    }

    // Strict signaling payload validation to prevent malformed or oversized SDP/ICE floods
    let sanitized: VoiceSignalPayload;
    if (signal && (signal.kind === 'offer' || signal.kind === 'answer')) {
      if (typeof signal.sdp !== 'string' || signal.sdp.length === 0 || signal.sdp.length > 16_384) {
        return { ok: false, error: 'Invalid WebRTC session description.' };
      }
      sanitized = { kind: signal.kind, sdp: signal.sdp };
    } else if (signal && signal.kind === 'ice') {
      if (typeof signal.candidate !== 'string' || signal.candidate.length > 2_048) {
        return { ok: false, error: 'Invalid WebRTC ICE candidate.' };
      }
      sanitized = {
        kind: 'ice',
        candidate: signal.candidate,
        sdpMid: typeof signal.sdpMid === 'string' ? signal.sdpMid.slice(0, 64) : null,
        sdpMLineIndex:
          typeof signal.sdpMLineIndex === 'number' &&
          Number.isInteger(signal.sdpMLineIndex) &&
          signal.sdpMLineIndex >= 0 &&
          signal.sdpMLineIndex <= 32
            ? signal.sdpMLineIndex
            : null,
      };
    } else {
      return { ok: false, error: 'Unsupported WebRTC signal payload.' };
    }

    this.sink.onVoiceSignal?.(room, fromPlayerId, targetPlayerId, sanitized);
    return { ok: true };
  }
}
