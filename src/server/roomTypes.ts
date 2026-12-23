import type { Card, DifficultyMode, GameState, PlayerType } from '../engine/index.ts';
import type { PlayerFacialState } from '../lib/facialExpressions.ts';
import type { TurnTimerSeconds } from '../lib/settings.ts';
import type { TableEmojiId } from '../lib/tableEmojis.ts';

export type RoomVisibility = 'private' | 'public';
export type RoomStatus = 'waiting' | 'playing' | 'finished' | 'closed';

export type SeatPresence = 'active' | 'away_home' | 'disconnected';

export interface RoomSeat {
  playerId: string;
  name: string;
  type: PlayerType;
  connected: boolean;
  /** Distinguishes active seat, temporary navigation to Home, and unexpected disconnection */
  presence?: SeatPresence;
  avatarColor: string;
  avatarId?: string;
  botAvatarId?: string;
  customAvatarUrl?: string;
  profilePlayerId?: string;
  /** True when the seated human player is authenticated with a verified registered account */
  isVerifiedRegistered?: boolean;
  joinedAt: number;
}

export interface PendingHostTransfer {
  fromPlayerId: string;
  fromPlayerName: string;
  toPlayerId: string;
  toPlayerName: string;
  requestedAt: number;
}

export type RematchVote = 'pending' | 'accepted' | 'declined' | 'waiting_rejoin';

export interface RematchState {
  initiatedBy: string; // playerId or 'AI_ROOM_HOST'
  expiresAt: number;
  votes: Record<string, RematchVote>; // keyed by playerId
  readyToStart: boolean;
}

export interface RejoinableRoomSummary {
  valid: true;
  roomCode: string;
  tableName: string;
  capacity: number;
  seatCount: number;
  status: RoomStatus;
  playerId: string;
  playerName: string;
  isHost: boolean;
  rematchActive: boolean;
}

export interface RoomNotification {
  id: string;
  kind: 'info' | 'success' | 'warning' | 'error';
  message: string;
  timestamp: number;
  targetPlayerId?: string; // If omitted, broadcast to entire room
}

export interface TableEmojiEvent {
  id: string;
  roomCode: string;
  senderId: string;
  senderName: string;
  targetPlayerId: string | 'all';
  targetName: string;
  emojiId: TableEmojiId;
  timestamp: number;
}

export interface VoiceParticipantState {
  playerId: string;
  name: string;
  enabled: boolean;
  micMuted: boolean;
  speaking: boolean;
}

export type VoiceSignalPayload =
  | { kind: 'offer'; sdp: string }
  | { kind: 'answer'; sdp: string }
  | {
      kind: 'ice';
      candidate: string;
      sdpMid?: string | null;
      sdpMLineIndex?: number | null;
    };

export interface PublicRoomSummary {
  roomCode: string;
  tableName: string;
  hostName: string;
  capacity: number;
  playerCount: number;
  availableSeats: number;
  isFull: boolean;
  joinable: boolean;
  status: RoomStatus;
  difficulty: DifficultyMode;
  turnTimerSeconds: TurnTimerSeconds;
  aiHostActive: boolean;
  vacancyExpiresAt: number | null;
  /** True when the public room currently satisfies or started with Ranked eligibility rules */
  isRankedEligible?: boolean;
  /** Human-readable explanation of Ranked / Unranked status */
  rankedStatusReason?: string;
  registeredPlayerCount?: number;
  hasBots?: boolean;
}

/**
 * Sanitized player object sent over the wire:
 * Other players' hidden cards are NEVER sent to clients while a game is in progress.
 */
export interface ClientPlayerView {
  id: string;
  name: string;
  type: PlayerType;
  seatIndex: number;
  cardCount: number;
  hand: Card[]; // Populated ONLY for the viewer themselves, OR for Donkey after phase === 'finished'
  finished: boolean;
  finishOrder: number | null;
  removed: boolean;
  connected: boolean;
  consecutiveMissedTurns: number;
  avatarColor: string;
  avatarId?: string;
  botAvatarId?: string;
  customAvatarUrl?: string;
  departedSafe?: boolean;
}

export interface ClientGameStateView extends Omit<GameState, 'players'> {
  players: ClientPlayerView[];
  /** Authoritative facial expressions derived from full server trickHistory (zero card-history leakage) */
  playerExpressions?: Record<string, PlayerFacialState>;
}

export interface ClientRoomState {
  roomCode: string;
  tableName: string;
  visibility: RoomVisibility;
  capacity: number;
  status: RoomStatus;
  difficulty: DifficultyMode;
  inviteToken: string | null; // Only sent to players in the room (for sharing)
  hostPlayerId: string | null;
  aiHostActive: boolean;
  suspendedHostId: string | null;
  hostGraceExpiresAt?: number | null;
  pendingHostTransfer: PendingHostTransfer | null;
  turnTimerSeconds: TurnTimerSeconds;
  turnDeadlineAt: number | null;
  /** Epoch ms when the current trick_result countdown completes (null outside trick_result) */
  trickResolutionEndsAt?: number | null;
  /** Authoritative duration (ms) of the current trick_result display window (2000ms success / 5000ms cut) */
  trickResolutionDurationMs?: number | null;
  vacancyExpiresAt: number | null;
  seats: RoomSeat[];
  gameState: ClientGameStateView | null;
  rematch: RematchState | null;
  yourPlayerId: string;
  matchId: string | null;
  /** Room instance creation timestamp (ms) so clients distinguish recreated rooms / server restarts */
  createdAt?: number;
  /** Monotonic server state sequence number incremented on every room state mutation/broadcast */
  stateVersion?: number;
  /** True when this room/match is eligible for competitive Ranked leaderboard points */
  isRankedEligible?: boolean;
  /** Locked starting player count category (2–12) for ranked scoring */
  rankedPlayerCount?: number | null;
  /** Human-readable explanation of Ranked or Unranked status */
  rankedStatusReason?: string;
  removedFromOngoingGame: boolean;
  closeReason: string | null;
}

export interface FinishedGameStanding {
  seatPlayerId: string;
  profilePlayerId?: string;
  name: string;
  type: PlayerType;
  avatarId?: string;
  avatarColor?: string;
  customAvatarUrl?: string;
  finishOrder: number | null;
  isDonkey: boolean;
  removed: boolean;
  departedSafe: boolean;
  cardCount: number;
}

export interface FinishedGameSnapshot {
  matchId: string | null;
  roomCode: string;
  tableName: string;
  difficulty: DifficultyMode;
  matchStatus: 'ongoing' | 'completed';
  yourSeatPlayerId: string;
  yourName: string;
  yourAvatarId?: string;
  yourFinishOrder: number;
  donkeySeatPlayerId: string | null;
  donkeyName: string | null;
  endReason: string | null;
  tricksPlayed: number;
  standings: FinishedGameStanding[];
  gameState?: ClientGameStateView | null;
}

export interface RoomChatMessage {
  id: string;
  roomCode: string;
  senderId: string;
  senderName: string;
  senderAvatarId?: string;
  senderAvatarColor: string;
  text: string;
  timestamp: number;
  filtered?: boolean;
  quickMessage?: boolean;
}

// Client -> Server WebSocket Messages
export type ClientMessage =
  | {
      type: 'create_room';
      playerName: string;
      tableName?: string;
      capacity: number;
      visibility: RoomVisibility;
      turnTimerSeconds?: TurnTimerSeconds;
      difficulty?: DifficultyMode;
      avatarId?: string;
      savedAvatarId?: string;
      profilePlayerId?: string;
      profileSecret?: string;
      authSessionToken?: string;
    }
  | {
      type: 'join_room';
      roomCode: string;
      playerName: string;
      inviteToken?: string;
      avatarId?: string;
      savedAvatarId?: string;
      profilePlayerId?: string;
      profileSecret?: string;
      authSessionToken?: string;
    }
  | {
      type: 'reconnect';
      roomCode: string;
      sessionToken: string;
      rejectIfActive?: boolean;
    }
  | { type: 'leave_room' }
  | { type: 'navigate_home' }
  | { type: 'add_bot' }
  | { type: 'remove_seat'; targetPlayerId: string }
  | { type: 'replace_seat_with_bot'; targetPlayerId: string }
  | { type: 'update_room_capacity'; capacity: number }
  | { type: 'update_avatar'; avatarId: string }
  | { type: 'update_bot_character'; targetPlayerId: string; avatarId: string }
  | { type: 'start_game' }
  | { type: 'cancel_room' }
  | { type: 'play_card'; cardId: string }
  | { type: 'voluntary_exit' }
  | { type: 'finish_game' }
  | { type: 'transfer_host'; targetPlayerId: string }
  | { type: 'transfer_host_request'; targetPlayerId: string }
  | { type: 'transfer_host_respond'; accept: boolean }
  | { type: 'revoke_invite' }
  | { type: 'regenerate_code' }
  | { type: 'update_turn_timer'; turnTimerSeconds: TurnTimerSeconds }
  | { type: 'rematch_request' }
  | { type: 'rematch_respond'; accept: boolean }
  | { type: 'rematch_start' }
  | { type: 'send_emoji'; emojiId: string; targetPlayerId: string | 'all' }
  | { type: 'send_chat'; text: string; quickMessage?: boolean }
  | { type: 'report_chat_message'; messageId: string; reason: string }
  | { type: 'voice_state'; enabled: boolean; micMuted: boolean; speaking: boolean }
  | { type: 'voice_signal'; targetPlayerId: string; signal: VoiceSignalPayload }
  | { type: 'ping' };

export type LeaveRoomReason = 'left' | 'voluntary_exit' | 'finished_exit' | 'kicked';

// Server -> Client WebSocket Messages
export type ServerMessage =
  | {
      type: 'session_established';
      playerId: string;
      sessionToken: string;
      roomCode: string;
    }
  | {
      type: 'room_state';
      room: ClientRoomState;
    }
  | {
      type: 'notification';
      notification: RoomNotification;
    }
  | {
      type: 'error';
      message: string;
      code?: string;
      retryAfterMs?: number;
    }
  | {
      type: 'left_room';
      roomCode: string;
      reason: LeaveRoomReason;
      message?: string;
    }
  | {
      type: 'room_closed';
      roomCode: string;
      reason: string;
    }
  | {
      type: 'session_superseded';
      roomCode: string;
      message: string;
    }
  | {
      type: 'finish_game_ack';
      snapshot: FinishedGameSnapshot;
    }
  | {
      type: 'navigated_home';
      roomCode: string;
      tableName: string;
      capacity: number;
      seatCount: number;
      status: RoomStatus;
      isHost: boolean;
      rematchActive: boolean;
    }
  | {
      type: 'emoji_reaction';
      reaction: TableEmojiEvent;
    }
  | {
      type: 'chat_history';
      roomCode: string;
      messages: RoomChatMessage[];
    }
  | {
      type: 'chat_message';
      message: RoomChatMessage;
    }
  | {
      type: 'chat_report_ack';
      messageId: string;
      reportId: string;
      ok: true;
    }
  | {
      type: 'voice_roster';
      roomCode: string;
      participants: VoiceParticipantState[];
    }
  | {
      type: 'voice_signal';
      roomCode: string;
      fromPlayerId: string;
      signal: VoiceSignalPayload;
    }
  | {
      type: 'pong';
    };
