import { WebSocket, type WebSocketServer } from 'ws';
import { RoomManager, type InternalRoom, type RoomManagerOptions } from './roomManager.ts';
import type { LastDonkeyDb } from './db.ts';
import type { ProfileStore } from './profileStore.ts';
import type { AuthService } from './authService.ts';
import type { LeaderboardService } from './leaderboardService.ts';
import type { ClientMessage, LeaveRoomReason, ServerMessage } from './roomTypes.ts';

export interface SocketMeta {
  ws: WebSocket;
  roomCode: string | null;
  playerId: string | null;
  missedPongs: number;
  createdRoomTimestamps: number[];
  authAttemptTimestamps: number[];
  messageTimestamps: number[];
  voiceSignalTimestamps: number[];
}

export interface MultiplayerRuntimeOptions {
  roomManagerOptions?: RoomManagerOptions;
  db?: LastDonkeyDb;
  profileStore?: ProfileStore;
  authService?: AuthService;
  leaderboardService?: LeaderboardService;
  heartbeatIntervalMs?: number; // Default: 25_000ms
  maxMissedPongs?: number; // Default: 2 (~50s tolerance so temporary latency never disconnects players)
  maxRoomCreatesPerMinute?: number; // Default: 6 per socket
  maxAuthAttemptsPerMinute?: number; // Default: 20 join/reconnect attempts per minute per socket
  maxMessagesPer10Seconds?: number; // Default: 80 non-ping gameplay/chat messages per 10 seconds per socket
  maxVoiceSignalsPer10Seconds?: number; // Default: 300 voice_signal relays per 10 seconds per socket (supports 12P WebRTC mesh)
}

export interface MultiplayerRuntime {
  roomManager: RoomManager;
  attach: (wss: WebSocketServer) => void;
  detachPlayer: (roomCode: string, playerId: string, reason?: string) => void;
  dispose: () => void;
}

function sendMsg(ws: WebSocket, msg: ServerMessage): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(msg));
  }
}

export function createMultiplayerRuntime(
  options: MultiplayerRuntimeOptions = {}
): MultiplayerRuntime {
  const heartbeatIntervalMs = options.heartbeatIntervalMs ?? 25_000;
  const maxMissedPongs = options.maxMissedPongs ?? 2;
  const maxRoomCreatesPerMinute = options.maxRoomCreatesPerMinute ?? 6;
  const maxAuthAttemptsPerMinute = options.maxAuthAttemptsPerMinute ?? 20;
  const maxMessagesPer10Seconds = options.maxMessagesPer10Seconds ?? 80;
  const maxVoiceSignalsPer10Seconds = options.maxVoiceSignalsPer10Seconds ?? 300;

  const socketsByPlayer = new Map<string, SocketMeta>();
  const metaBySocket = new WeakMap<WebSocket, SocketMeta>();
  const heartbeatTimers = new Set<ReturnType<typeof setInterval>>();

  const roomManager = new RoomManager(
    {
      onRoomUpdated(room: InternalRoom) {
        // Only broadcast room_state to current seats in the room (removed-after-3-missed-turns
        // players remain in room.seats so they can watch and join rematch; kicked/exited players are detached).
        for (const seat of room.seats) {
          const meta = socketsByPlayer.get(seat.playerId);
          if (meta && meta.roomCode === room.roomCode) {
            sendMsg(meta.ws, {
              type: 'room_state',
              room: roomManager.buildClientView(room, seat.playerId),
            });
          }
        }
      },
      onNotification(room, notification) {
        if (notification.targetPlayerId) {
          const target = socketsByPlayer.get(notification.targetPlayerId);
          if (target && target.roomCode === room.roomCode) {
            sendMsg(target.ws, { type: 'notification', notification });
          }
          return;
        }
        for (const seat of room.seats) {
          const meta = socketsByPlayer.get(seat.playerId);
          if (meta && meta.roomCode === room.roomCode) {
            sendMsg(meta.ws, { type: 'notification', notification });
          }
        }
      },
      onPlayerKicked(roomCode, playerId, reason) {
        const meta = socketsByPlayer.get(playerId);
        if (meta && meta.roomCode === roomCode) {
          socketsByPlayer.delete(playerId);
          meta.roomCode = null;
          meta.playerId = null;
          sendMsg(meta.ws, {
            type: 'left_room',
            roomCode,
            reason: 'kicked',
            message: reason,
          });
        }
      },
      onRoomCodeChanged(oldCode, newCode) {
        for (const sock of socketsByPlayer.values()) {
          if (sock.roomCode === oldCode) {
            sock.roomCode = newCode;
          }
        }
      },
      onPlayerDetached(roomCode, playerId, reason) {
        detachPlayer(roomCode, playerId, reason);
      },
      onRoomClosed(roomCode, reason, memberPlayerIds) {
        for (const pid of memberPlayerIds) {
          const meta = socketsByPlayer.get(pid);
          if (meta && meta.roomCode === roomCode) {
            socketsByPlayer.delete(pid);
            meta.roomCode = null;
            meta.playerId = null;
            sendMsg(meta.ws, { type: 'room_closed', roomCode, reason });
          }
        }
      },
      onMatchStarted(room) {
        if (!options.profileStore || !room.matchId || !room.gameState) return;
        const matchId = room.matchId;
        const participants = room.gameState.players.map((p) => ({
          seatPlayerId: p.id,
          profilePlayerId: room.matchParticipantProfiles.get(p.id) ?? null,
          displayName: p.name,
          playerType: p.type,
          avatarId: p.avatarId ?? p.botAvatarId ?? null,
          avatarColor: p.avatarColor,
          seatIndex: p.seatIndex,
        }));
        void options.profileStore
          .recordMatchStarted({
            matchId,
            mode: 'online',
            roomCode: room.roomCode,
            tableName: room.tableName,
            difficulty: room.difficulty,
            visibility: room.visibility,
            isRanked: room.matchIsRanked,
            rankedPlayerCount: room.matchRankedPlayerCount,
            rankedReason: room.matchRankedReason,
            participants,
            startedAt: room.matchStartedAt ?? Date.now(),
          })
          .catch((err) => {
            console.error(
              '[profileStore] Failed to record match start:',
              err instanceof Error ? err.message : err
            );
          });
      },
      onPlayerDepartedSafe(room, playerId, finishOrder) {
        if (!options.profileStore || !room.matchId) return;
        void options.profileStore
          .recordPlayerDepartedSafe({
            matchId: room.matchId,
            seatPlayerId: playerId,
            finishOrder,
            gameState: room.gameState ?? undefined,
            departedSafeIds: new Set(room.departedSafePlayerIds),
          })
          .catch((err) => {
            console.error(
              '[profileStore] Failed to record safe departure:',
              err instanceof Error ? err.message : err
            );
          });
      },
      onMatchCompleted(room) {
        if (!room.matchId || !room.gameState) return;
        const matchId = room.matchId;
        const gameState = room.gameState;
        const participantProfiles = new Map(room.matchParticipantProfiles);
        const verifiedProfiles = new Set(room.matchVerifiedProfileIds);
        const departedSafeIds = new Set(room.departedSafePlayerIds);
        const abandonedSeatIds = new Set(room.removedPlayerIds);
        const completedAt = room.finishedAt ?? Date.now();
        const isRankedMatch = room.matchIsRanked;
        const rankedPlayerCount = room.matchRankedPlayerCount ?? gameState.players.length;
        const rankedReason = room.matchRankedReason;
        const visibility = room.visibility;

        const recordAndRank = async () => {
          if (options.profileStore) {
            await options.profileStore.recordMatchCompleted({
              matchId,
              mode: 'online',
              roomCode: room.roomCode,
              tableName: room.tableName,
              difficulty: room.difficulty,
              gameState,
              participantProfiles,
              departedSafeIds,
              startedAt: room.matchStartedAt ?? undefined,
              completedAt,
            });
          }
          if (options.leaderboardService) {
            await options.leaderboardService.processRankedMatchCompletion({
              matchId,
              visibility,
              isRankedMatch,
              rankedPlayerCount,
              rankedReason,
              gameState,
              participantProfiles,
              verifiedRegisteredProfileIds: verifiedProfiles,
              abandonedSeatIds,
              completedAt,
            });
          }
        };

        void recordAndRank().catch((err) => {
          console.error(
            '[profileStore/leaderboard] Failed to record match completion:',
            err instanceof Error ? err.message : err
          );
        });
      },
      onMatchAbandoned(room, reason) {
        if (!options.profileStore || !room.matchId) return;
        void options.profileStore
          .recordMatchAbandoned(room.matchId, reason)
          .catch((err) => {
            console.error(
              '[profileStore] Failed to record match abandonment:',
              err instanceof Error ? err.message : err
            );
          });
      },
      onEmojiReaction(room, reaction) {
        for (const seat of room.seats) {
          const meta = socketsByPlayer.get(seat.playerId);
          if (meta && meta.roomCode === room.roomCode) {
            sendMsg(meta.ws, { type: 'emoji_reaction', reaction });
          }
        }
      },
      onChatMessage(room, message) {
        if (!roomManager.isChatAvailable(room)) return;
        for (const seat of room.seats) {
          if (!roomManager.isChatAvailable(room, seat.playerId)) continue;
          const meta = socketsByPlayer.get(seat.playerId);
          if (meta && meta.roomCode === room.roomCode) {
            sendMsg(meta.ws, { type: 'chat_message', message });
          }
        }
      },
      onVoiceRosterUpdated(room, participants) {
        if (room.visibility !== 'private') return;
        for (const seat of room.seats) {
          const meta = socketsByPlayer.get(seat.playerId);
          if (meta && meta.roomCode === room.roomCode) {
            sendMsg(meta.ws, {
              type: 'voice_roster',
              roomCode: room.roomCode,
              participants,
            });
          }
        }
      },
      onVoiceSignal(room, fromPlayerId, targetPlayerId, signal) {
        if (room.visibility !== 'private') return;
        const target = socketsByPlayer.get(targetPlayerId);
        if (target && target.roomCode === room.roomCode) {
          sendMsg(target.ws, {
            type: 'voice_signal',
            roomCode: room.roomCode,
            fromPlayerId,
            signal,
          });
        }
      },
    },
    options.roomManagerOptions
  );

  function attach(wss: WebSocketServer): void {
    let heartbeatTimer: ReturnType<typeof setInterval> | null = null;
    if (heartbeatIntervalMs > 0) {
      heartbeatTimer = setInterval(() => {
        for (const clientWs of wss.clients) {
          const clientMeta = metaBySocket.get(clientWs);
          if (!clientMeta || clientWs.readyState !== WebSocket.OPEN) continue;

          if (clientMeta.missedPongs >= maxMissedPongs) {
            clientWs.terminate();
            continue;
          }

          clientMeta.missedPongs += 1;
          try {
            clientWs.ping();
          } catch {
            clientWs.terminate();
          }
        }
      }, heartbeatIntervalMs);

      if (typeof heartbeatTimer.unref === 'function') {
        heartbeatTimer.unref();
      }
      heartbeatTimers.add(heartbeatTimer);
    }

    wss.on('close', () => {
      if (heartbeatTimer) {
        clearInterval(heartbeatTimer);
        heartbeatTimers.delete(heartbeatTimer);
        heartbeatTimer = null;
      }
    });

    wss.on('error', (err) => {
      console.error('[ws] WebSocketServer error:', err.message);
    });

    wss.on('connection', (ws) => {
      const meta: SocketMeta = {
        ws,
        roomCode: null,
        playerId: null,
        missedPongs: 0,
        createdRoomTimestamps: [],
        authAttemptTimestamps: [],
        messageTimestamps: [],
        voiceSignalTimestamps: [],
      };
      metaBySocket.set(ws, meta);

      ws.on('error', () => {
        // Prevent malformed frames or abrupt mobile resets from crashing the process;
        // 'close' will follow and run normal disconnect cleanup.
      });

      ws.on('pong', () => {
        meta.missedPongs = 0;
      });

      ws.on('message', async (raw) => {
        // Any inbound message proves the connection is alive
        meta.missedPongs = 0;

        let msg: ClientMessage;
        try {
          const text = typeof raw === 'string' ? raw : raw.toString('utf8');
          if (text.length > 24_576) {
            sendMsg(ws, { type: 'error', message: 'Message too large.' });
            return;
          }
          msg = JSON.parse(text) as ClientMessage;
        } catch {
          sendMsg(ws, { type: 'error', message: 'Invalid message format.' });
          return;
        }

        if (!msg || typeof msg.type !== 'string') {
          sendMsg(ws, { type: 'error', message: 'Missing message type.' });
          return;
        }

        const fail = (error: string, code?: string, retryAfterMs?: number) =>
          sendMsg(ws, {
            type: 'error',
            message: error,
            code,
            ...(typeof retryAfterMs === 'number' && retryAfterMs > 0 ? { retryAfterMs } : {}),
          });

        // Per-socket sliding-window message flood protection:
        // isolate WebRTC voice_signal relays in a dedicated burst bucket so 12-player ICE/SDP storms
        // never starve card plays or chat messages.
        if (msg.type === 'voice_signal') {
          if (maxVoiceSignalsPer10Seconds > 0) {
            const now = Date.now();
            meta.voiceSignalTimestamps = meta.voiceSignalTimestamps.filter(
              (ts) => now - ts < 10_000
            );
            if (meta.voiceSignalTimestamps.length >= maxVoiceSignalsPer10Seconds) {
              return fail('Voice signaling burst limit exceeded. Please wait a moment.', 'RATE_LIMITED');
            }
            meta.voiceSignalTimestamps.push(now);
          }
        } else if (msg.type !== 'ping' && maxMessagesPer10Seconds > 0) {
          const now = Date.now();
          meta.messageTimestamps = meta.messageTimestamps.filter((ts) => now - ts < 10_000);
          if (meta.messageTimestamps.length >= maxMessagesPer10Seconds) {
            return fail('Too many requests in a short time. Please slow down.', 'RATE_LIMITED');
          }
          meta.messageTimestamps.push(now);
        }

        const consumeAuthAttempt = (): boolean => {
          if (maxAuthAttemptsPerMinute <= 0) return true;
          const now = Date.now();
          meta.authAttemptTimestamps = meta.authAttemptTimestamps.filter((ts) => now - ts < 60_000);
          if (meta.authAttemptTimestamps.length >= maxAuthAttemptsPerMinute) {
            fail('Too many join or reconnect attempts. Please wait a moment.', 'RATE_LIMITED');
            return false;
          }
          meta.authAttemptTimestamps.push(now);
          return true;
        };

        switch (msg.type) {
          case 'ping': {
            sendMsg(ws, { type: 'pong' });
            break;
          }

          case 'create_room': {
            if (meta.roomCode && meta.playerId) {
              return fail('Please leave your current room before creating a new one.');
            }
            const now = Date.now();
            meta.createdRoomTimestamps = meta.createdRoomTimestamps.filter(
              (ts) => now - ts < 60_000
            );
            if (meta.createdRoomTimestamps.length >= maxRoomCreatesPerMinute) {
              return fail('Too many rooms created recently. Please wait a moment.');
            }

            let verifiedProfileId: string | undefined;
            let isVerifiedRegistered = false;
            try {
              if (options.authService && msg.authSessionToken) {
                const account = await options.authService.authenticateRequest(
                  `Bearer ${String(msg.authSessionToken)}`
                );
                if (account) {
                  verifiedProfileId = account.playerId;
                  isVerifiedRegistered = account.isVerifiedRegistered;
                }
              } else if (options.authService && msg.profilePlayerId && msg.profileSecret) {
                const account = await options.authService.authenticateRequest(
                  `Bearer ${String(msg.profilePlayerId)}:${String(msg.profileSecret)}`
                );
                if (account) {
                  verifiedProfileId = account.playerId;
                  isVerifiedRegistered = account.isVerifiedRegistered;
                }
              } else if (options.profileStore && msg.profilePlayerId && msg.profileSecret) {
                const profile = await options.profileStore.authenticateProfile(
                  String(msg.profilePlayerId),
                  String(msg.profileSecret)
                );
                if (profile) verifiedProfileId = profile.playerId;
              }
            } catch {
              // Continue gracefully as guest if DB lookup temporarily fails
            }

            let verifiedCustomAvatarUrl: string | undefined;
            if (verifiedProfileId && options.profileStore) {
              try {
                const profile = await options.profileStore.getProfileById(verifiedProfileId);
                verifiedCustomAvatarUrl = profile?.customAvatarUrl ?? undefined;
              } catch {
                // ignore optional avatar lookup errors
              }
            }

            if (ws.readyState !== WebSocket.OPEN || (meta.roomCode && meta.playerId)) {
              return;
            }

            const res = roomManager.createRoom({
              playerName: String(msg.playerName ?? ''),
              tableName: msg.tableName ? String(msg.tableName) : undefined,
              capacity: Number(msg.capacity),
              visibility: msg.visibility === 'public' ? 'public' : 'private',
              turnTimerSeconds: msg.turnTimerSeconds,
              difficulty: msg.difficulty,
              avatarId: msg.avatarId ? String(msg.avatarId) : undefined,
              savedAvatarId: msg.savedAvatarId ? String(msg.savedAvatarId) : undefined,
              customAvatarUrl: verifiedCustomAvatarUrl,
              profilePlayerId: verifiedProfileId,
              isVerifiedRegistered,
            });
            if (!res.ok) return fail(res.error);

            meta.createdRoomTimestamps.push(now);
            meta.roomCode = res.room.roomCode;
            meta.playerId = res.playerId;
            socketsByPlayer.set(res.playerId, meta);

            sendMsg(ws, {
              type: 'session_established',
              playerId: res.playerId,
              sessionToken: res.sessionToken,
              roomCode: res.room.roomCode,
            });
            sendMsg(ws, {
              type: 'room_state',
              room: roomManager.buildClientView(res.room, res.playerId),
            });
            break;
          }

          case 'join_room': {
            if (meta.roomCode && meta.playerId) {
              return fail('Please leave your current room before joining another.');
            }
            if (!consumeAuthAttempt()) return;

            let verifiedProfileId: string | undefined;
            let isVerifiedRegistered = false;
            try {
              if (options.authService && msg.authSessionToken) {
                const account = await options.authService.authenticateRequest(
                  `Bearer ${String(msg.authSessionToken)}`
                );
                if (account) {
                  verifiedProfileId = account.playerId;
                  isVerifiedRegistered = account.isVerifiedRegistered;
                }
              } else if (options.authService && msg.profilePlayerId && msg.profileSecret) {
                const account = await options.authService.authenticateRequest(
                  `Bearer ${String(msg.profilePlayerId)}:${String(msg.profileSecret)}`
                );
                if (account) {
                  verifiedProfileId = account.playerId;
                  isVerifiedRegistered = account.isVerifiedRegistered;
                }
              } else if (options.profileStore && msg.profilePlayerId && msg.profileSecret) {
                const profile = await options.profileStore.authenticateProfile(
                  String(msg.profilePlayerId),
                  String(msg.profileSecret)
                );
                if (profile) verifiedProfileId = profile.playerId;
              }
            } catch {
              // Continue gracefully if DB lookup temporarily fails
            }

            let verifiedCustomAvatarUrl: string | undefined;
            if (verifiedProfileId && options.profileStore) {
              try {
                const profile = await options.profileStore.getProfileById(verifiedProfileId);
                verifiedCustomAvatarUrl = profile?.customAvatarUrl ?? undefined;
              } catch {
                // ignore optional avatar lookup errors
              }
            }

            if (ws.readyState !== WebSocket.OPEN || (meta.roomCode && meta.playerId)) {
              return;
            }

            const res = roomManager.joinRoom({
              roomCode: String(msg.roomCode ?? ''),
              playerName: String(msg.playerName ?? ''),
              inviteToken: msg.inviteToken ? String(msg.inviteToken) : undefined,
              avatarId: msg.avatarId ? String(msg.avatarId) : undefined,
              savedAvatarId: msg.savedAvatarId ? String(msg.savedAvatarId) : undefined,
              customAvatarUrl: verifiedCustomAvatarUrl,
              profilePlayerId: verifiedProfileId,
              isVerifiedRegistered,
            });
            if (!res.ok) return fail(res.error);

            meta.roomCode = res.room.roomCode;
            meta.playerId = res.playerId;
            socketsByPlayer.set(res.playerId, meta);

            sendMsg(ws, {
              type: 'session_established',
              playerId: res.playerId,
              sessionToken: res.sessionToken,
              roomCode: res.room.roomCode,
            });
            sendMsg(ws, {
              type: 'room_state',
              room: roomManager.buildClientView(res.room, res.playerId),
            });
            if (roomManager.isChatAvailable(res.room, res.playerId)) {
              sendMsg(ws, {
                type: 'chat_history',
                roomCode: res.room.roomCode,
                messages: roomManager.getChatHistory(res.room.roomCode, res.playerId),
              });
            }
            if (res.room.visibility === 'private') {
              sendMsg(ws, {
                type: 'voice_roster',
                roomCode: res.room.roomCode,
                participants: roomManager.getVoiceRoster(res.room.roomCode),
              });
            }
            break;
          }

          case 'reconnect': {
            if (!consumeAuthAttempt()) return;
            const roomCodeStr = String(msg.roomCode ?? '');
            const tokenStr = String(msg.sessionToken ?? '');

            const preCheck = roomManager.validateSessionToken(roomCodeStr, tokenStr);
            if (!preCheck.ok) return fail(preCheck.error, preCheck.code);

            // Prevent an already-bound socket from silently rebinding onto another player's seat
            if (meta.roomCode && meta.playerId && meta.playerId !== preCheck.playerId) {
              return fail('Please leave your current room before switching to another session.');
            }

            if (msg.rejectIfActive) {
              const activeExisting = socketsByPlayer.get(preCheck.playerId);
              if (
                activeExisting &&
                activeExisting.ws !== ws &&
                activeExisting.ws.readyState === WebSocket.OPEN
              ) {
                return fail(
                  'This seat is already active in another tab or window.',
                  'SESSION_ACTIVE_ELSEWHERE'
                );
              }
            }

            const res = roomManager.reconnectPlayer(roomCodeStr, tokenStr);
            if (!res.ok) return fail(res.error, res.code);

            // Replace any previous socket for the same playerId cleanly and notify it before closing
            const existing = socketsByPlayer.get(res.playerId);
            if (existing && existing.ws !== ws) {
              existing.roomCode = null;
              existing.playerId = null;
              try {
                sendMsg(existing.ws, {
                  type: 'session_superseded',
                  roomCode: res.room.roomCode,
                  message: 'This game session was opened in another tab or window.',
                });
                existing.ws.close(4001, 'Session resumed on a newer connection');
              } catch {
                // ignore already-closing socket
              }
            }

            meta.roomCode = res.room.roomCode;
            meta.playerId = res.playerId;
            socketsByPlayer.set(res.playerId, meta);

            sendMsg(ws, {
              type: 'room_state',
              room: roomManager.buildClientView(res.room, res.playerId),
            });
            if (roomManager.isChatAvailable(res.room, res.playerId)) {
              sendMsg(ws, {
                type: 'chat_history',
                roomCode: res.room.roomCode,
                messages: roomManager.getChatHistory(res.room.roomCode, res.playerId),
              });
            }
            if (res.room.visibility === 'private') {
              sendMsg(ws, {
                type: 'voice_roster',
                roomCode: res.room.roomCode,
                participants: roomManager.getVoiceRoster(res.room.roomCode),
              });
            }
            if (res.removedFromOngoingGame) {
              sendMsg(ws, {
                type: 'notification',
                notification: {
                  id: `rem-${Date.now()}`,
                  kind: 'warning',
                  message:
                    'You were removed after 3 missed turns and cannot rejoin this ongoing game. You may join the next game.',
                  timestamp: Date.now(),
                },
              });
            }
            break;
          }

          case 'leave_room': {
            if (!meta.roomCode || !meta.playerId) {
              sendMsg(ws, { type: 'left_room', roomCode: '', reason: 'left' });
              return;
            }
            const leavingCode = meta.roomCode;
            const leavingPlayerId = meta.playerId;
            const res = roomManager.leaveRoom(leavingCode, leavingPlayerId);
            if (!res.ok) return fail(res.error);

            const reason: LeaveRoomReason = res.reason ?? 'left';
            const message = res.message;

            socketsByPlayer.delete(leavingPlayerId);
            meta.roomCode = null;
            meta.playerId = null;
            sendMsg(ws, {
              type: 'left_room',
              roomCode: leavingCode,
              reason,
              message,
            });
            break;
          }

          case 'navigate_home': {
            if (!meta.roomCode || !meta.playerId) return fail('Not in a room.');
            const navCode = meta.roomCode;
            const navPlayerId = meta.playerId;
            const res = roomManager.navigateHomeFromResults(navCode, navPlayerId);
            if (!res.ok) return fail(res.error);

            // Detach live socket cleanly WITHOUT revoking sessionToken so the player can rejoin!
            socketsByPlayer.delete(navPlayerId);
            meta.roomCode = null;
            meta.playerId = null;
            sendMsg(ws, {
              type: 'navigated_home',
              roomCode: res.roomCode,
              tableName: res.tableName,
              capacity: res.capacity,
              seatCount: res.seatCount,
              status: res.status,
              isHost: res.isHost,
              rematchActive: res.rematchActive,
            });
            break;
          }

          case 'add_bot': {
            if (!meta.roomCode || !meta.playerId) return fail('Not in a room.');
            const res = roomManager.addBot(meta.roomCode, meta.playerId);
            if (!res.ok) return fail(res.error);
            break;
          }

          case 'remove_seat': {
            if (!meta.roomCode || !meta.playerId) return fail('Not in a room.');
            const res = roomManager.removeSeat(
              meta.roomCode,
              meta.playerId,
              String(msg.targetPlayerId ?? '')
            );
            if (!res.ok) return fail(res.error);
            break;
          }

          case 'replace_seat_with_bot': {
            if (!meta.roomCode || !meta.playerId) return fail('Not in a room.');
            const res = roomManager.replaceSeatWithBot(
              meta.roomCode,
              meta.playerId,
              String(msg.targetPlayerId ?? '')
            );
            if (!res.ok) return fail(res.error);
            break;
          }

          case 'update_room_capacity': {
            if (!meta.roomCode || !meta.playerId) return fail('Not in a room.');
            const res = roomManager.updateRoomCapacity(
              meta.roomCode,
              meta.playerId,
              Number(msg.capacity)
            );
            if (!res.ok) return fail(res.error);
            break;
          }

          case 'update_avatar': {
            if (!meta.roomCode || !meta.playerId) return fail('Not in a room.');
            const res = roomManager.updateSeatAvatar(
              meta.roomCode,
              meta.playerId,
              String(msg.avatarId ?? '')
            );
            if (!res.ok) return fail(res.error);
            break;
          }

          case 'update_bot_character': {
            if (!meta.roomCode || !meta.playerId) return fail('Not in a room.');
            const res = roomManager.updateBotCharacter(
              meta.roomCode,
              meta.playerId,
              String(msg.targetPlayerId ?? ''),
              String(msg.avatarId ?? '')
            );
            if (!res.ok) return fail(res.error);
            break;
          }

          case 'start_game': {
            if (!meta.roomCode || !meta.playerId) return fail('Not in a room.');
            const res = roomManager.startGame(meta.roomCode, meta.playerId);
            if (!res.ok) return fail(res.error);
            break;
          }

          case 'cancel_room': {
            if (!meta.roomCode || !meta.playerId) return fail('Not in a room.');
            const res = roomManager.cancelRoom(meta.roomCode, meta.playerId);
            if (!res.ok) return fail(res.error);
            break;
          }

          case 'play_card': {
            if (!meta.roomCode || !meta.playerId) return fail('Not in a room.');
            const res = roomManager.playCardAction(
              meta.roomCode,
              meta.playerId,
              String(msg.cardId ?? '')
            );
            if (!res.ok) return fail(res.error);
            break;
          }

          case 'voluntary_exit': {
            if (!meta.roomCode || !meta.playerId) return fail('Not in a room.');
            const exitingCode = meta.roomCode;
            const exitingPlayerId = meta.playerId;
            const res = roomManager.voluntaryExitInGame(exitingCode, exitingPlayerId);
            if (!res.ok) return fail(res.error);

            socketsByPlayer.delete(exitingPlayerId);
            meta.roomCode = null;
            meta.playerId = null;
            sendMsg(ws, {
              type: 'left_room',
              roomCode: exitingCode,
              reason: res.reason,
              message: res.message,
            });
            break;
          }

          case 'finish_game': {
            if (!meta.roomCode || !meta.playerId) return fail('Not in a room.');
            const finishingCode = meta.roomCode;
            const finishingPlayerId = meta.playerId;
            const res = roomManager.finishGameForSafePlayer(finishingCode, finishingPlayerId);
            if (!res.ok) return fail(res.error);

            if (res.mode === 'in_progress') {
              // Detach socket cleanly without emitting left_room so client stays on Results ("Game in Progress")
              socketsByPlayer.delete(finishingPlayerId);
              meta.roomCode = null;
              meta.playerId = null;
            }

            sendMsg(ws, {
              type: 'finish_game_ack',
              snapshot: res.snapshot,
            });
            break;
          }

          case 'transfer_host': {
            if (!meta.roomCode || !meta.playerId) return fail('Not in a room.');
            const res = roomManager.transferHost(
              meta.roomCode,
              meta.playerId,
              String(msg.targetPlayerId ?? '')
            );
            if (!res.ok) return fail(res.error);
            break;
          }

          case 'transfer_host_request': {
            if (!meta.roomCode || !meta.playerId) return fail('Not in a room.');
            const res = roomManager.requestHostTransfer(
              meta.roomCode,
              meta.playerId,
              String(msg.targetPlayerId ?? '')
            );
            if (!res.ok) return fail(res.error);
            break;
          }

          case 'transfer_host_respond': {
            if (!meta.roomCode || !meta.playerId) return fail('Not in a room.');
            const res = roomManager.respondHostTransfer(
              meta.roomCode,
              meta.playerId,
              Boolean(msg.accept)
            );
            if (!res.ok) return fail(res.error);
            break;
          }

          case 'revoke_invite': {
            if (!meta.roomCode || !meta.playerId) return fail('Not in a room.');
            const res = roomManager.revokeInviteLink(meta.roomCode, meta.playerId);
            if (!res.ok) return fail(res.error);
            break;
          }

          case 'regenerate_code': {
            if (!meta.roomCode || !meta.playerId) return fail('Not in a room.');
            const res = roomManager.regenerateRoomCode(meta.roomCode, meta.playerId);
            if (!res.ok) return fail(res.error);
            break;
          }

          case 'update_turn_timer': {
            if (!meta.roomCode || !meta.playerId) return fail('Not in a room.');
            const res = roomManager.updateTurnTimer(
              meta.roomCode,
              meta.playerId,
              msg.turnTimerSeconds
            );
            if (!res.ok) return fail(res.error);
            break;
          }

          case 'rematch_request': {
            if (!meta.roomCode || !meta.playerId) return fail('Not in a room.');
            const res = roomManager.requestRematch(meta.roomCode, meta.playerId);
            if (!res.ok) return fail(res.error);
            break;
          }

          case 'rematch_respond': {
            if (!meta.roomCode || !meta.playerId) return fail('Not in a room.');
            const res = roomManager.respondRematch(
              meta.roomCode,
              meta.playerId,
              Boolean(msg.accept)
            );
            if (!res.ok) return fail(res.error);
            break;
          }

          case 'rematch_start': {
            if (!meta.roomCode || !meta.playerId) return fail('Not in a room.');
            const res = roomManager.startAcceptedRematch(meta.roomCode, meta.playerId);
            if (!res.ok) return fail(res.error);
            break;
          }

          case 'send_emoji': {
            if (!meta.roomCode || !meta.playerId) return fail('Not in a room.');
            const res = roomManager.sendTableEmoji(
              meta.roomCode,
              meta.playerId,
              String(msg.emojiId ?? ''),
              String(msg.targetPlayerId ?? 'all')
            );
            if (!res.ok) return fail(res.error, res.code);
            break;
          }

          case 'send_chat': {
            if (!meta.roomCode || !meta.playerId) return fail('Not in a room.');
            const res = roomManager.sendChatMessage(meta.roomCode, meta.playerId, msg.text, {
              quickMessage: Boolean(msg.quickMessage),
            });
            if (!res.ok) return fail(res.error, res.code, res.retryAfterMs);
            break;
          }

          case 'report_chat_message': {
            if (!meta.roomCode || !meta.playerId) return fail('Not in a room.');
            const res = roomManager.prepareChatReport(
              meta.roomCode,
              meta.playerId,
              String(msg.messageId ?? ''),
              msg.reason
            );
            if (!res.ok) return fail(res.error, res.code);
            const report = res.report;
            if (options.db) {
              try {
                await options.db.execute(
                  `INSERT INTO chat_reports (
                    id, room_code, match_id, message_id,
                    reporter_player_id, reporter_profile_id,
                    reported_player_id, reported_profile_id,
                    reported_sender_name, message_text, reason,
                    created_at, retain_until
                  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                  [
                    report.id,
                    report.roomCode,
                    report.matchId,
                    report.messageId,
                    report.reporterPlayerId,
                    report.reporterProfileId,
                    report.reportedPlayerId,
                    report.reportedProfileId,
                    report.reportedSenderName,
                    report.messageText,
                    report.reason,
                    report.createdAt,
                    report.retainUntil,
                  ]
                );
              } catch (err) {
                console.error(
                  '[ChatReport] Failed to persist chat report:',
                  err instanceof Error ? err.message : err
                );
              }
            }
            sendMsg(ws, {
              type: 'chat_report_ack',
              messageId: report.messageId,
              reportId: report.id,
              ok: true,
            });
            break;
          }

          case 'voice_state': {
            if (!meta.roomCode || !meta.playerId) return fail('Not in a room.');
            const res = roomManager.updateVoiceState(meta.roomCode, meta.playerId, {
              enabled: Boolean(msg.enabled),
              micMuted: Boolean(msg.micMuted),
              speaking: Boolean(msg.speaking),
            });
            if (!res.ok) return fail(res.error, res.code);
            break;
          }

          case 'voice_signal': {
            if (!meta.roomCode || !meta.playerId) return fail('Not in a room.');
            const res = roomManager.relayVoiceSignal(
              meta.roomCode,
              meta.playerId,
              String(msg.targetPlayerId ?? ''),
              msg.signal
            );
            if (!res.ok) return fail(res.error, res.code);
            break;
          }

          default: {
            fail('Unsupported message type.');
            break;
          }
        }
      });

      ws.on('close', () => {
        if (meta.playerId && meta.roomCode) {
          const current = socketsByPlayer.get(meta.playerId);
          if (current?.ws === ws) {
            const closingRoomCode = meta.roomCode;
            const closingPlayerId = meta.playerId;
            socketsByPlayer.delete(closingPlayerId);
            meta.roomCode = null;
            meta.playerId = null;
            roomManager.handleDisconnect(closingRoomCode, closingPlayerId);
          }
        }
      });
    });
  }

  function detachPlayer(roomCode: string, playerId: string, reason?: string): void {
    const meta = socketsByPlayer.get(playerId);
    if (meta && meta.roomCode === roomCode) {
      socketsByPlayer.delete(playerId);
      meta.roomCode = null;
      meta.playerId = null;
      sendMsg(meta.ws, {
        type: 'left_room',
        roomCode,
        reason: 'left',
        message: reason,
      });
    }
  }

  function dispose(): void {
    for (const timer of heartbeatTimers) {
      clearInterval(timer);
    }
    heartbeatTimers.clear();
    socketsByPlayer.clear();
    roomManager.disposeAll();
  }

  return { roomManager, attach, detachPlayer, dispose };
}
