import assert from 'node:assert/strict';
import http from 'node:http';
import { afterEach, describe, it } from 'node:test';
import { WebSocket, WebSocketServer } from 'ws';
import { ACE_OF_SPADES_ID, hasSameClockwiseSeatingOrder } from '../engine';
import {
  DEFAULT_WAITING_HOST_DISCONNECT_GRACE_MS,
  RoomManager,
  type InternalRoom,
} from './roomManager';
import { createMultiplayerRuntime } from './wsHandler';
import type { RoomNotification, ServerMessage } from './roomTypes';
import { ALL_CHARACTER_AVATARS, getBotAvatarById } from '../lib/botAvatars';
import { MultiplayerClient } from '../lib/multiplayerClient';

function createTestManager(overrides = {}) {
  const updates: InternalRoom[] = [];
  const notifications: RoomNotification[] = [];
  const closedRooms: Array<{ roomCode: string; reason: string }> = [];
  const kickedPlayers: Array<{ roomCode: string; playerId: string; reason: string }> = [];
  const manager = new RoomManager(
    {
      onRoomUpdated: (room: InternalRoom) => {
        updates.push(room);
      },
      onNotification: (_room, note) => notifications.push(note),
      onRoomClosed: (roomCode, reason) => closedRooms.push({ roomCode, reason }),
      onPlayerKicked: (roomCode, playerId, reason) =>
        kickedPlayers.push({ roomCode, playerId, reason }),
    },
    {
      publicVacancyTimeoutMs: 60,
      rematchTimeoutMs: 80,
      botDelayMs: 20,
      trickSuccessDelayMs: 20,
      trickFailDelayMs: 20,
      aiAutoStartDelayMs: 30,
      cleanupIntervalMs: 0,
      ...overrides,
    }
  );
  return { manager, updates, notifications, closedRooms, kickedPlayers };
}

let activeManager: RoomManager | null = null;
afterEach(() => {
  activeManager?.disposeAll();
  activeManager = null;
});

describe('RoomManager — Multiplayer Rooms, Invitations, Host Ownership & Rematch', () => {
  it('enforces fixed room capacities (2-12) and blocks >12 capacity or joining full room', () => {
    const { manager } = createTestManager();
    activeManager = manager;

    assert.equal(
      manager.createRoom({ playerName: 'A', capacity: 13, visibility: 'public' }).ok,
      false
    );
    assert.equal(
      manager.createRoom({ playerName: 'A', capacity: 1, visibility: 'public' }).ok,
      false
    );

    const created = manager.createRoom({ playerName: 'Host', capacity: 2, visibility: 'public' });
    assert.equal(created.ok, true);
    if (!created.ok) return;

    const j2 = manager.joinRoom({ roomCode: created.room.roomCode, playerName: 'P2' });
    assert.equal(j2.ok, true);

    const j3 = manager.joinRoom({ roomCode: created.room.roomCode, playerName: 'P3' });
    assert.equal(j3.ok, false);
    if (!j3.ok) assert.match(j3.error, /Room Full/i);
  });

  it('keeps private rooms out of public discovery, supports invite revocation and code regeneration', () => {
    const { manager } = createTestManager();
    activeManager = manager;

    const created = manager.createRoom({ playerName: 'Host', capacity: 3, visibility: 'private' });
    assert.equal(created.ok, true);
    if (!created.ok) return;

    assert.equal(manager.getPublicRooms().length, 0);

    const oldToken = created.room.inviteToken;
    const rev = manager.revokeInviteLink(created.room.roomCode, created.playerId);
    assert.equal(rev.ok, true);
    if (!rev.ok) return;

    // Old invite token must be rejected
    const badJoin = manager.joinRoom({
      roomCode: created.room.roomCode,
      playerName: 'Guest',
      inviteToken: oldToken,
    });
    assert.equal(badJoin.ok, false);
    if (!badJoin.ok) assert.match(badJoin.error, /revoked/i);

    // New invite token works
    const goodJoin = manager.joinRoom({
      roomCode: created.room.roomCode,
      playerName: 'Guest',
      inviteToken: rev.newInviteToken,
    });
    assert.equal(goodJoin.ok, true);

    // Regenerate room code
    const oldCode = created.room.roomCode;
    const regen = manager.regenerateRoomCode(oldCode, created.playerId);
    assert.equal(regen.ok, true);
    if (!regen.ok) return;

    assert.equal(manager.validateRoomAccess(oldCode).ok, false);
    assert.equal(manager.validateRoomAccess(regen.newRoomCode).ok, true);
  });

  it('handles manual host transfer with acceptance and unexpected host disconnect/restoration', () => {
    const { manager, notifications } = createTestManager({ waitingHostDisconnectGraceMs: 0 });
    activeManager = manager;

    const created = manager.createRoom({ playerName: 'Host', capacity: 3, visibility: 'private' });
    assert.equal(created.ok, true);
    if (!created.ok) return;

    const p2 = manager.joinRoom({ roomCode: created.room.roomCode, playerName: 'Ananya' });
    assert.equal(p2.ok, true);
    if (!p2.ok) return;

    // Host requests transfer -> not transferred until accepted
    const req = manager.requestHostTransfer(created.room.roomCode, created.playerId, p2.playerId);
    assert.equal(req.ok, true);
    assert.equal(created.room.hostPlayerId, created.playerId);

    // Target accepts -> ownership transfers
    const acc = manager.respondHostTransfer(created.room.roomCode, p2.playerId, true);
    assert.equal(acc.ok, true);
    assert.equal(created.room.hostPlayerId, p2.playerId);

    // Unexpected disconnect of new host -> AI Room Host takes over temporarily
    manager.handleDisconnect(created.room.roomCode, p2.playerId);
    assert.equal(created.room.aiHostActive, true);
    assert.equal(created.room.suspendedHostId, p2.playerId);

    // Host reconnects -> ownership restored with exact notification
    const rec = manager.reconnectPlayer(created.room.roomCode, p2.sessionToken);
    assert.equal(rec.ok, true);
    assert.equal(created.room.hostPlayerId, p2.playerId);
    assert.equal(created.room.aiHostActive, false);
    assert.ok(
      notifications.some((n) => n.message === "You're back! Host ownership has been restored to you.")
    );
  });

  it('closes public room automatically after vacancy timeout when no replacement joins', async () => {
    const { manager, closedRooms } = createTestManager({ publicVacancyTimeoutMs: 40 });
    activeManager = manager;

    const created = manager.createRoom({ playerName: 'Host', capacity: 3, visibility: 'public' });
    assert.equal(created.ok, true);
    if (!created.ok) return;

    const p2 = manager.joinRoom({ roomCode: created.room.roomCode, playerName: 'Bob' });
    assert.equal(p2.ok, true);
    if (!p2.ok) return;

    // Bob leaves -> vacancy timer starts
    manager.leaveRoom(created.room.roomCode, p2.playerId);
    assert.ok(created.room.vacancyExpiresAt !== null);

    await new Promise((r) => setTimeout(r, 80));
    assert.equal(closedRooms.length, 1);
    assert.equal(closedRooms[0].roomCode, created.room.roomCode);
  });

  it('sanitizes hidden opponent cards in ClientRoomState and requires host approval before changing capacity for rematch', () => {
    const { manager } = createTestManager();
    activeManager = manager;

    const created = manager.createRoom({ playerName: 'Host', capacity: 3, visibility: 'private' });
    assert.equal(created.ok, true);
    if (!created.ok) return;
    const p2 = manager.joinRoom({ roomCode: created.room.roomCode, playerName: 'P2' });
    const p3 = manager.joinRoom({ roomCode: created.room.roomCode, playerName: 'P3' });
    assert.equal(p2.ok && p3.ok, true);
    if (!p2.ok || !p3.ok) return;

    const started = manager.startGame(created.room.roomCode, created.playerId);
    assert.equal(started.ok, true);

    const viewForHost = manager.buildClientView(created.room, created.playerId);
    const hostPlayer = viewForHost.gameState!.players.find((p) => p.id === created.playerId)!;
    const oppPlayer = viewForHost.gameState!.players.find((p) => p.id === p2.playerId)!;

    assert.ok(hostPlayer.hand.length >= 17);
    assert.equal(oppPlayer.hand.length, 0); // Hidden cards strictly stripped!
    assert.ok(oppPlayer.cardCount >= 17);

    // Simulate finished game: P3 declining must NOT auto-shrink capacity or allow starting a 2P game
    created.room.status = 'finished';
    created.room.gameState!.phase = 'finished';

    const rm = manager.requestRematch(created.room.roomCode, created.playerId);
    assert.equal(rm.ok, true);
    assert.equal(manager.respondRematch(created.room.roomCode, p2.playerId, true).ok, true);
    assert.equal(manager.respondRematch(created.room.roomCode, p3.playerId, false).ok, true);

    assert.equal(manager.startAcceptedRematch(created.room.roomCode, created.playerId).ok, false);
    assert.equal(created.room.capacity, 3);

    // Only after explicit host removal + capacity change can a 2-player rematch start
    assert.equal(manager.removeSeat(created.room.roomCode, created.playerId, p3.playerId).ok, true);
    assert.equal(manager.updateRoomCapacity(created.room.roomCode, created.playerId, 2).ok, true);
    const startRm = manager.startAcceptedRematch(created.room.roomCode, created.playerId);
    assert.equal(startRm.ok, true);
    assert.equal(created.room.seats.length, 2);
    assert.equal(created.room.capacity, 2);
    assert.equal(created.room.status, 'playing');
  });

  it('stores and propagates selected difficulty mode across room summary, client state, and game state', () => {
    const { manager } = createTestManager();
    activeManager = manager;

    const created = manager.createRoom({
      playerName: 'Host',
      capacity: 3,
      visibility: 'public',
      difficulty: 'hard',
    });
    assert.equal(created.ok, true);
    if (!created.ok) return;

    assert.equal(created.room.difficulty, 'hard');
    assert.equal(manager.getPublicRooms()[0]?.difficulty, 'hard');

    const addedBot1 = manager.addBot(created.room.roomCode, created.playerId);
    const addedBot2 = manager.addBot(created.room.roomCode, created.playerId);
    assert.equal(addedBot1.ok && addedBot2.ok, true);

    const started = manager.startGame(created.room.roomCode, created.playerId);
    assert.equal(started.ok, true);

    const view = manager.buildClientView(created.room, created.playerId);
    assert.equal(view.difficulty, 'hard');
    assert.equal(view.gameState?.difficulty, 'hard');
  });
});

describe('Phase 1 — RoomManager Reliability, Validation, Cleanup & Edge Cases', () => {
  it('validates turnTimerSeconds authoritatively on createRoom and updateTurnTimer', () => {
    const { manager } = createTestManager();
    activeManager = manager;

    const invalidValues: unknown[] = [0.001, -5, 5, 12, 999, Number.NaN, '15', null, Infinity];
    for (const bad of invalidValues) {
      const res = manager.createRoom({
        playerName: 'Host',
        capacity: 2,
        visibility: 'private',
        turnTimerSeconds: bad,
      });
      assert.equal(res.ok, false, `Expected createRoom to reject ${String(bad)}`);
    }

    const validValues = [0, 10, 15, 20, 30] as const;
    const created = manager.createRoom({
      playerName: 'Host',
      capacity: 2,
      visibility: 'private',
      turnTimerSeconds: 20,
    });
    assert.equal(created.ok, true);
    if (!created.ok) return;
    assert.equal(created.room.turnTimerSeconds, 20);

    for (const bad of invalidValues) {
      const upd = manager.updateTurnTimer(created.room.roomCode, created.playerId, bad);
      assert.equal(upd.ok, false, `Expected updateTurnTimer to reject ${String(bad)}`);
    }
    for (const good of validValues) {
      const upd = manager.updateTurnTimer(created.room.roomCode, created.playerId, good);
      assert.equal(upd.ok, true);
      assert.equal(created.room.turnTimerSeconds, good);
    }
  });

  it('prevents duplicate player names (case-insensitive & whitespace-normalized) within the same room', () => {
    const { manager } = createTestManager();
    activeManager = manager;

    const created = manager.createRoom({
      playerName: '  Alex  ',
      capacity: 4,
      visibility: 'private',
    });
    assert.equal(created.ok, true);
    if (!created.ok) return;
    assert.equal(created.room.seats[0].name, 'Alex');

    const dup1 = manager.joinRoom({ roomCode: created.room.roomCode, playerName: 'alex' });
    assert.equal(dup1.ok, false);
    if (!dup1.ok) assert.match(dup1.error, /already taken/i);

    const dup2 = manager.joinRoom({ roomCode: created.room.roomCode, playerName: '  ALEX ' });
    assert.equal(dup2.ok, false);

    // Distinct name succeeds
    const ok2 = manager.joinRoom({ roomCode: created.room.roomCode, playerName: 'bot raju' });
    assert.equal(ok2.ok, true);

    // Adding a bot skips 'Bot Raju' because a human already took it case-insensitively
    const bot = manager.addBot(created.room.roomCode, created.playerId);
    assert.equal(bot.ok, true);
    const botSeat = created.room.seats.find((s) => s.type === 'bot');
    assert.ok(botSeat);
    assert.notEqual(botSeat.name.toLowerCase(), 'bot raju');

    // Blank fallback name avoids collision cleanly
    const blank = manager.joinRoom({ roomCode: created.room.roomCode, playerName: '   ' });
    assert.equal(blank.ok, true);
  });

  it('triggers AI Room Host auto-start when host disconnects from a full waiting room, and cancels if host reconnects in time', async () => {
    const { manager } = createTestManager({
      aiAutoStartDelayMs: 35,
      waitingHostDisconnectGraceMs: 0,
    });
    activeManager = manager;

    const created = manager.createRoom({ playerName: 'Host', capacity: 2, visibility: 'private' });
    assert.equal(created.ok, true);
    if (!created.ok) return;

    const p2 = manager.joinRoom({ roomCode: created.room.roomCode, playerName: 'Riya' });
    assert.equal(p2.ok, true);
    if (!p2.ok) return;

    // Host drops while room is full -> if host reconnects before delay, game does NOT auto-start
    manager.handleDisconnect(created.room.roomCode, created.playerId);
    assert.equal(created.room.aiHostActive, true);
    const restored = manager.reconnectPlayer(created.room.roomCode, created.sessionToken);
    assert.equal(restored.ok, true);
    await new Promise((r) => setTimeout(r, 60));
    assert.equal(created.room.status, 'waiting');
    assert.equal(created.room.hostPlayerId, created.playerId);

    // Now host drops again and stays disconnected -> AI Room Host auto-starts the full room!
    manager.handleDisconnect(created.room.roomCode, created.playerId);
    await new Promise((r) => setTimeout(r, 70));
    assert.equal(created.room.status, 'playing');
    assert.ok(created.room.gameState !== null);
  });

  it('does NOT auto-start a full waiting room when zero human players remain connected', async () => {
    const { manager } = createTestManager({ aiAutoStartDelayMs: 25 });
    activeManager = manager;

    const created = manager.createRoom({ playerName: 'Host', capacity: 2, visibility: 'private' });
    assert.equal(created.ok, true);
    if (!created.ok) return;
    assert.equal(manager.addBot(created.room.roomCode, created.playerId).ok, true);

    // Only human disconnects -> 0 connected humans -> should NOT start ghost game
    manager.handleDisconnect(created.room.roomCode, created.playerId);
    await new Promise((r) => setTimeout(r, 60));
    assert.equal(created.room.status, 'waiting');
  });

  it('keeps removed players out of the ongoing game on reconnect, yet makes them eligible for rematch', () => {
    const { manager } = createTestManager();
    activeManager = manager;

    const created = manager.createRoom({
      playerName: 'Host',
      capacity: 3,
      visibility: 'private',
      turnTimerSeconds: 0,
    });
    assert.equal(created.ok, true);
    if (!created.ok) return;

    const p2 = manager.joinRoom({ roomCode: created.room.roomCode, playerName: 'Kiran' });
    const p3 = manager.joinRoom({ roomCode: created.room.roomCode, playerName: 'Meera' });
    assert.equal(p2.ok && p3.ok, true);
    if (!p2.ok || !p3.ok) return;

    assert.equal(manager.startGame(created.room.roomCode, created.playerId).ok, true);

    // Force Kiran's turn to time out 3 times until removed
    const room = created.room;
    const gs = room.gameState!;
    const kiran = gs.players.find((p) => p.id === p2.playerId)!;
    // Set Kiran as current turn with 2 prior misses so next timeout removes Kiran cleanly
    gs.currentTurnPlayerId = kiran.id;
    gs.isFirstTurnOfGame = false;
    kiran.consecutiveMissedTurns = 2;

    manager.executeMissedTurnTimeout(room, kiran.id);
    assert.equal(room.removedPlayerIds.has(kiran.id), true);
    assert.equal(room.seats.find((s) => s.playerId === kiran.id)?.connected, false);

    // Kiran reconnects while game is still ongoing
    const rec = manager.reconnectPlayer(room.roomCode, p2.sessionToken);
    assert.equal(rec.ok, true);
    if (!rec.ok) return;
    assert.equal(rec.removedFromOngoingGame, true);
    // Still blocked from playing in ongoing game
    const tryPlay = manager.playCardAction(room.roomCode, kiran.id, 'S-2');
    assert.equal(tryPlay.ok, false);
    // Seat is now marked connected so Kiran is eligible for rematch!
    assert.equal(room.seats.find((s) => s.playerId === kiran.id)?.connected, true);

    // Game finishes -> Host initiates rematch -> Kiran must be 'pending' (NOT auto-declined!)
    room.status = 'finished';
    room.gameState!.phase = 'finished';
    const rm = manager.requestRematch(room.roomCode, created.playerId);
    assert.equal(rm.ok, true);
    assert.equal(room.rematch?.votes[kiran.id], 'pending');

    // Kiran and Meera both accept rematch -> all 3 seats join the next game
    assert.equal(manager.respondRematch(room.roomCode, kiran.id, true).ok, true);
    assert.equal(manager.respondRematch(room.roomCode, p3.playerId, true).ok, true);
    assert.equal(manager.startAcceptedRematch(room.roomCode, created.playerId).ok, true);
    assert.equal(room.status, 'playing');
    assert.ok(room.seats.some((s) => s.playerId === kiran.id));
    assert.equal(room.removedPlayerIds.has(kiran.id), false);
  });

  it('allows an officially finished player to exit mid-trick without affecting remaining players or game state', () => {
    const { manager } = createTestManager();
    activeManager = manager;

    const created = manager.createRoom({
      playerName: 'Host',
      capacity: 3,
      visibility: 'private',
      turnTimerSeconds: 0,
    });
    assert.equal(created.ok, true);
    if (!created.ok) return;

    const p2 = manager.joinRoom({ roomCode: created.room.roomCode, playerName: 'Dev' });
    const p3 = manager.joinRoom({ roomCode: created.room.roomCode, playerName: 'Nia' });
    assert.equal(p2.ok && p3.ok, true);
    if (!p2.ok || !p3.ok) return;

    assert.equal(manager.startGame(created.room.roomCode, created.playerId).ok, true);
    const room = created.room;
    const gs = room.gameState!;

    // Mark Host as officially finished (0 cards, finished: true, finishOrder: 1) while Dev & Nia are mid-trick
    const hostPlayer = gs.players.find((p) => p.id === created.playerId)!;
    const devPlayer = gs.players.find((p) => p.id === p2.playerId)!;
    const niaPlayer = gs.players.find((p) => p.id === p3.playerId)!;

    hostPlayer.hand = [];
    hostPlayer.finished = true;
    hostPlayer.finishOrder = 1;
    gs.finishOrder = [hostPlayer.id];
    gs.isFirstTurnOfGame = false;
    const devLedCard = devPlayer.hand.pop()!;
    gs.currentTrick = {
      trickNumber: 5,
      ledSuit: devLedCard.suit,
      expectedPlayerIds: [devPlayer.id, niaPlayer.id],
      plays: [{ playerId: devPlayer.id, card: devLedCard, order: 0 }],
    };
    gs.currentTurnPlayerId = niaPlayer.id;

    const devCountBefore = devPlayer.hand.length;
    const niaCountBefore = niaPlayer.hand.length;

    // Active player (Nia) is still blocked mid-trick
    const activeBlocked = manager.voluntaryExitInGame(room.roomCode, niaPlayer.id);
    assert.equal(activeBlocked.ok, false);

    // Officially finished Host CAN exit immediately even mid-trick
    const finishedExit = manager.voluntaryExitInGame(room.roomCode, hostPlayer.id);
    assert.equal(finishedExit.ok, true);
    if (!finishedExit.ok) return;
    assert.equal(finishedExit.reason, 'finished_exit');

    // Remaining game state is completely preserved
    assert.equal(room.status, 'playing');
    assert.equal(room.gameState!.currentTurnPlayerId, niaPlayer.id);
    assert.equal(room.gameState!.currentTrick.plays.length, 1);
    assert.equal(
      room.gameState!.players.find((p) => p.id === devPlayer.id)!.hand.length,
      devCountBefore
    );
    assert.equal(
      room.gameState!.players.find((p) => p.id === niaPlayer.id)!.hand.length,
      niaCountBefore
    );
    // Host's finishing status is preserved and AI Room Host took over room management
    const hostAfter = room.gameState!.players.find((p) => p.id === hostPlayer.id)!;
    assert.equal(hostAfter.finished, true);
    assert.equal(hostAfter.finishOrder, 1);
    assert.equal(room.aiHostActive, true);
    // Token revoked & seat detached
    assert.equal(manager.reconnectPlayer(room.roomCode, created.sessionToken).ok, false);
  });

  it('enforces maxActiveRooms and cleans up abandoned, idle, and completed rooms without ever removing active games', () => {
    const { manager } = createTestManager({
      maxActiveRooms: 3,
      abandonedWaitingTimeoutMs: 1_000,
      idleWaitingTimeoutMs: 5_000,
      finishedRoomTimeoutMs: 2_000,
    });
    activeManager = manager;

    // Room 1: Abandoned waiting room (0 connected humans)
    const r1 = manager.createRoom({ playerName: 'A', capacity: 2, visibility: 'private' });
    assert.equal(r1.ok, true);
    if (!r1.ok) return;
    manager.handleDisconnect(r1.room.roomCode, r1.playerId);

    // Room 2: Active playing game (MUST NEVER be removed by cleanup!)
    const r2 = manager.createRoom({ playerName: 'B', capacity: 2, visibility: 'private' });
    assert.equal(r2.ok, true);
    if (!r2.ok) return;
    assert.equal(manager.addBot(r2.room.roomCode, r2.playerId).ok, true);
    assert.equal(manager.startGame(r2.room.roomCode, r2.playerId).ok, true);

    // Room 3: Finished room
    const r3 = manager.createRoom({ playerName: 'C', capacity: 2, visibility: 'private' });
    assert.equal(r3.ok, true);
    if (!r3.ok) return;
    r3.room.status = 'finished';
    r3.room.finishedAt = r3.room.lastActivityAt;

    // At capacity (3/3): creating a 4th room fails before rooms expire
    const blocked = manager.createRoom({ playerName: 'D', capacity: 2, visibility: 'private' });
    assert.equal(blocked.ok, false);
    if (!blocked.ok) assert.match(blocked.error, /capacity/i);

    // Advance virtual time past all timeouts -> R1 (abandoned) and R3 (finished) cleaned up, R2 (playing) untouched!
    const future = Date.now() + 60_000;
    const cleaned = manager.cleanupStaleRooms(future);
    assert.equal(cleaned, 2);
    assert.equal(manager.getRoom(r1.room.roomCode), undefined);
    assert.equal(manager.getRoom(r3.room.roomCode), undefined);
    assert.ok(manager.getRoom(r2.room.roomCode), 'Active playing room must never be removed');
    assert.equal(manager.getRoomCount(), 1);
  });

  it('invokes onPlayerKicked and revokes session token when host kicks a player from lobby', () => {
    const { manager, kickedPlayers } = createTestManager();
    activeManager = manager;

    const created = manager.createRoom({ playerName: 'Host', capacity: 3, visibility: 'private' });
    assert.equal(created.ok, true);
    if (!created.ok) return;

    const p2 = manager.joinRoom({ roomCode: created.room.roomCode, playerName: 'Guest' });
    assert.equal(p2.ok, true);
    if (!p2.ok) return;

    const kick = manager.removeSeat(created.room.roomCode, created.playerId, p2.playerId);
    assert.equal(kick.ok, true);
    assert.equal(kickedPlayers.length, 1);
    assert.equal(kickedPlayers[0].playerId, p2.playerId);

    // Kicked player's session token is immediately invalidated
    const reconn = manager.reconnectPlayer(created.room.roomCode, p2.sessionToken);
    assert.equal(reconn.ok, false);
  });
});

// ============================================================================
// REAL WEBSOCKET INTEGRATION TESTS (Handshake, Kick Ejection, Exit Ack, Heartbeat)
// ============================================================================

interface WsTestClient {
  ws: WebSocket;
  messages: ServerMessage[];
  send: (payload: object) => void;
  waitFor: <T extends ServerMessage['type']>(
    type: T,
    predicate?: (msg: Extract<ServerMessage, { type: T }>) => boolean,
    timeoutMs?: number
  ) => Promise<Extract<ServerMessage, { type: T }>>;
  close: () => Promise<void>;
}

async function openWsClient(url: string): Promise<WsTestClient> {
  const ws = new WebSocket(url);
  const messages: ServerMessage[] = [];
  const waiters: Array<{
    type: ServerMessage['type'];
    predicate?: (msg: ServerMessage) => boolean;
    resolve: (msg: ServerMessage) => void;
  }> = [];

  ws.on('message', (data) => {
    const parsed = JSON.parse(data.toString('utf8')) as ServerMessage;
    messages.push(parsed);
    for (let i = waiters.length - 1; i >= 0; i--) {
      const w = waiters[i];
      if (w.type === parsed.type && (!w.predicate || w.predicate(parsed))) {
        waiters.splice(i, 1);
        w.resolve(parsed);
      }
    }
  });

  await new Promise<void>((resolve, reject) => {
    ws.once('open', () => resolve());
    ws.once('error', reject);
  });

  return {
    ws,
    messages,
    send: (payload) => ws.send(JSON.stringify(payload)),
    waitFor: <T extends ServerMessage['type']>(
      type: T,
      predicate?: (msg: Extract<ServerMessage, { type: T }>) => boolean,
      timeoutMs = 2000
    ) => {
      const existing = messages.find(
        (m): m is Extract<ServerMessage, { type: T }> =>
          m.type === type && (!predicate || predicate(m as Extract<ServerMessage, { type: T }>))
      );
      if (existing) return Promise.resolve(existing);
      return new Promise<Extract<ServerMessage, { type: T }>>((resolve, reject) => {
        const timer = setTimeout(
          () => reject(new Error(`Timed out waiting for WS message type "${type}"`)),
          timeoutMs
        );
        waiters.push({
          type,
          predicate: predicate as ((msg: ServerMessage) => boolean) | undefined,
          resolve: (msg) => {
            clearTimeout(timer);
            resolve(msg as Extract<ServerMessage, { type: T }>);
          },
        });
      });
    },
    close: () =>
      new Promise<void>((resolve) => {
        if (ws.readyState === WebSocket.CLOSED) return resolve();
        ws.once('close', () => resolve());
        ws.close();
      }),
  };
}

describe('Phase 1 — End-to-End WebSocket Reliability (Reconnect, Kick, Exit Ack, Heartbeat)', () => {
  it('restores seat via reconnect without duplicating seats, exposes zero tokens to peers, and ejects kicked lobby players', async () => {
    const runtime = createMultiplayerRuntime({
      roomManagerOptions: { cleanupIntervalMs: 0 },
      heartbeatIntervalMs: 0,
    });
    const server = http.createServer();
    const wss = new WebSocketServer({ server, path: '/ws' });
    runtime.attach(wss);

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address();
    assert.ok(addr && typeof addr !== 'string');
    const wsUrl = `ws://127.0.0.1:${addr.port}/ws`;

    const c1 = await openWsClient(wsUrl);
    const c2 = await openWsClient(wsUrl);
    let c1Refreshed: WsTestClient | null = null;

    try {
      // Host creates room
      c1.send({
        type: 'create_room',
        playerName: 'Host',
        capacity: 3,
        visibility: 'private',
        turnTimerSeconds: 15,
      });
      const sess1 = await c1.waitFor('session_established');
      await c1.waitFor('room_state');

      // Peer joins room
      c2.send({ type: 'join_room', roomCode: sess1.roomCode, playerName: 'Guest' });
      const sess2 = await c2.waitFor('session_established');
      const peerState = await c2.waitFor('room_state');

      // Security check: Host's sessionToken is NEVER leaked to peer's ClientRoomState
      assert.equal(JSON.stringify(peerState.room).includes(sess1.sessionToken), false);

      // Simulate browser refresh for Host on a brand-new WebSocket using stored roomCode + sessionToken
      c1Refreshed = await openWsClient(wsUrl);
      c1Refreshed.send({
        type: 'reconnect',
        roomCode: sess1.roomCode,
        sessionToken: sess1.sessionToken,
      });
      const restored = await c1Refreshed.waitFor('room_state');
      assert.equal(restored.room.yourPlayerId, sess1.playerId);
      assert.equal(restored.room.seats.length, 2); // No duplicate seat!
      assert.equal(restored.room.hostPlayerId, sess1.playerId);

      // Host kicks Guest from lobby -> Guest must immediately receive left_room (reason: 'kicked')
      c1Refreshed.send({ type: 'remove_seat', targetPlayerId: sess2.playerId });
      const kickedMsg = await c2.waitFor('left_room');
      assert.equal(kickedMsg.reason, 'kicked');

      // Guest is detached and receives NO further room_state updates when host adds a bot
      const countBefore = c2.messages.filter((m) => m.type === 'room_state').length;
      c1Refreshed.send({ type: 'add_bot' });
      await c1Refreshed.waitFor('room_state', (m) => m.room.seats.some((s) => s.type === 'bot'));
      await new Promise((r) => setTimeout(r, 30));
      const countAfter = c2.messages.filter((m) => m.type === 'room_state').length;
      assert.equal(countAfter, countBefore);
    } finally {
      await c1.close();
      await c2.close();
      if (c1Refreshed) await c1Refreshed.close();
      runtime.dispose();
      wss.close();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('requires server acknowledgement for voluntary_exit: rejects mid-trick without disconnecting, acknowledges between tricks', async () => {
    const runtime = createMultiplayerRuntime({
      roomManagerOptions: { cleanupIntervalMs: 0, botDelayMs: 5000 },
      heartbeatIntervalMs: 0,
    });
    const server = http.createServer();
    const wss = new WebSocketServer({ server, path: '/ws' });
    runtime.attach(wss);

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address();
    assert.ok(addr && typeof addr !== 'string');
    const wsUrl = `ws://127.0.0.1:${addr.port}/ws`;

    const c1 = await openWsClient(wsUrl);
    const c2 = await openWsClient(wsUrl);

    try {
      c1.send({
        type: 'create_room',
        playerName: 'Host',
        capacity: 2,
        visibility: 'private',
        turnTimerSeconds: 0,
      });
      const sess1 = await c1.waitFor('session_established');
      await c1.waitFor('room_state');

      c2.send({ type: 'join_room', roomCode: sess1.roomCode, playerName: 'Peer' });
      const sess2 = await c2.waitFor('session_established');
      await c2.waitFor('room_state');

      c1.send({ type: 'start_game' });
      const state1 = await c1.waitFor('room_state', (m) => m.room.status === 'playing');
      const leaderId = state1.room.gameState!.currentTurnPlayerId!;
      const leaderClient = leaderId === sess1.playerId ? c1 : c2;
      const otherClient = leaderId === sess1.playerId ? c2 : c1;

      // Leader plays A♠ so we are now mid-trick
      leaderClient.send({ type: 'play_card', cardId: ACE_OF_SPADES_ID });
      await otherClient.waitFor(
        'room_state',
        (m) => (m.room.gameState?.currentTrick.plays.length ?? 0) === 1
      );

      // Mid-trick voluntary_exit MUST be rejected with error and MUST NOT emit left_room
      otherClient.send({ type: 'voluntary_exit' });
      const errMsg = await otherClient.waitFor('error');
      assert.match(errMsg.message, /mid-trick/i);
      assert.equal(otherClient.messages.some((m) => m.type === 'left_room'), false);

      // Simulate between-tricks state and send voluntary_exit -> receives left_room ack!
      const internalRoom = runtime.roomManager.getRoom(sess1.roomCode)!;
      internalRoom.gameState!.currentTrick.plays = [];
      otherClient.send({ type: 'voluntary_exit' });
      const ack = await otherClient.waitFor('left_room');
      assert.equal(ack.reason, 'voluntary_exit');
    } finally {
      await c1.close();
      await c2.close();
      runtime.dispose();
      wss.close();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('maintains healthy sockets with ping/pong heartbeat and terminates stale sockets only after missing 2 consecutive pongs', async () => {
    const runtime = createMultiplayerRuntime({
      roomManagerOptions: { cleanupIntervalMs: 0 },
      heartbeatIntervalMs: 40,
      maxMissedPongs: 2,
    });
    const server = http.createServer();
    const wss = new WebSocketServer({ server, path: '/ws' });
    runtime.attach(wss);

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address();
    assert.ok(addr && typeof addr !== 'string');
    const wsUrl = `ws://127.0.0.1:${addr.port}/ws`;

    const healthy = await openWsClient(wsUrl);
    // Stale client that suppresses automatic pong frames to simulate dead mobile TCP connection
    const stale = new WebSocket(wsUrl, { autoPong: false });
    await new Promise<void>((resolve) => stale.once('open', () => resolve()));

    try {
      // App-level ping/pong works too
      healthy.send({ type: 'ping' });
      await healthy.waitFor('pong');

      // Track when stale socket closes: must NOT close on the very first missed ping (40ms),
      // and MUST terminate after missing 2 consecutive pongs (~120ms-200ms).
      const start = Date.now();
      let staleClosedAt = 0;
      const staleClosePromise = new Promise<void>((resolve) => {
        stale.once('close', () => {
          staleClosedAt = Date.now() - start;
          resolve();
        });
      });

      await staleClosePromise;
      assert.ok(staleClosedAt >= 75, `Stale socket closed too early (${staleClosedAt}ms)`);
      assert.equal(healthy.ws.readyState, WebSocket.OPEN);
    } finally {
      await healthy.close();
      stale.terminate();
      runtime.dispose();
      wss.close();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('MultiplayerClient persists session in sessionStorage for refresh recovery and never queues stale play_card across disconnect', () => {
    const storageMap = new Map<string, string>();
    const sentFrames: string[] = [];

    class FakeWebSocket {
      static CONNECTING = 0;
      static OPEN = 1;
      static CLOSING = 2;
      static CLOSED = 3;
      readyState = FakeWebSocket.OPEN;
      onopen: (() => void) | null = null;
      onmessage: ((ev: { data: string }) => void) | null = null;
      onclose: ((ev: { code: number }) => void) | null = null;
      onerror: (() => void) | null = null;
      constructor(_url: string) {
        FakeWebSocket.instances.push(this);
      }
      send(data: string) {
        sentFrames.push(data);
      }
      close() {
        this.readyState = FakeWebSocket.CLOSED;
        this.onclose?.({ code: 1000 });
      }
      static instances: FakeWebSocket[] = [];
    }

    const prevWindow = (globalThis as Record<string, unknown>).window;
    const prevWS = (globalThis as Record<string, unknown>).WebSocket;
    (globalThis as Record<string, unknown>).WebSocket = FakeWebSocket;
    (globalThis as Record<string, unknown>).window = {
      location: { protocol: 'http:', host: 'localhost:3000' },
      sessionStorage: {
        getItem: (k: string) => storageMap.get(k) ?? null,
        setItem: (k: string, v: string) => storageMap.set(k, v),
        removeItem: (k: string) => storageMap.delete(k),
      },
      setTimeout,
      clearTimeout,
      setInterval,
      clearInterval,
    };

    try {
      const errors: string[] = [];
      const leftReasons: string[] = [];
      const client1 = new MultiplayerClient({
        onRoomState: () => {},
        onNotification: () => {},
        onError: (m) => errors.push(m),
        onLeftRoom: (r) => leftReasons.push(r),
        onRoomClosed: () => {},
        onSessionExpired: () => {},
        onConnectionChange: () => {},
      });

      client1.connect();
      const ws1 = FakeWebSocket.instances[0];
      ws1.onopen?.();
      ws1.onmessage?.({
        data: JSON.stringify({
          type: 'session_established',
          playerId: 'u_1',
          sessionToken: 'tok_secret_123',
          roomCode: 'ABC123',
        }),
      });

      assert.equal(client1.hasStoredSession(), true);
      // Simulate page refresh unmount preserving sessionStorage
      client1.disconnect({ preserveStoredSession: true });
      assert.equal(client1.hasStoredSession(), true);

      // New client after refresh restores session automatically
      const client2 = new MultiplayerClient({
        onRoomState: () => {},
        onNotification: () => {},
        onError: (m) => errors.push(m),
        onLeftRoom: (r) => leftReasons.push(r),
        onRoomClosed: () => {},
        onSessionExpired: () => {},
        onConnectionChange: () => {},
      });
      assert.equal(client2.restoreSession(), true);
      const ws2 = FakeWebSocket.instances[1];
      ws2.readyState = FakeWebSocket.CONNECTING;

      // Attempting play_card while connecting/disconnected must NOT be queued
      client2.send({ type: 'play_card', cardId: 'S-14' });
      assert.ok(errors.some((e) => /Reconnecting/i.test(e)));

      ws2.readyState = FakeWebSocket.OPEN;
      ws2.onopen?.();
      const parsedSent = sentFrames.map((f) => JSON.parse(f) as { type: string; roomCode?: string });
      assert.equal(
        parsedSent.some((m) => m.type === 'reconnect' && m.roomCode === 'ABC123'),
        true
      );
      assert.equal(
        parsedSent.some((m) => m.type === 'play_card'),
        false
      );

      // Receiving left_room clears sessionStorage completely
      ws2.onmessage?.({
        data: JSON.stringify({ type: 'left_room', roomCode: 'ABC123', reason: 'kicked' }),
      });
      assert.equal(client2.hasStoredSession(), false);
      assert.deepEqual(leftReasons, ['kicked']);
    } finally {
      (globalThis as Record<string, unknown>).window = prevWindow;
      (globalThis as Record<string, unknown>).WebSocket = prevWS;
    }
  });
});

// ============================================================================
// PHASE 3 BATCH 1 — CRITICAL SERVER LIFECYCLE & REMATCH FIXES
// (AUD-001, AUD-002, AUD-003, AUD-004, AUD-005, AUD-013)
// ============================================================================

describe('Phase 3 Batch 1 — AUD-001: Room Code Regeneration Broadcast & Session Recovery', () => {
  it('synchronizes socket metadata before broadcast so host & guest receive new room_state, notification, and reconnect works', async () => {
    const runtime = createMultiplayerRuntime({
      roomManagerOptions: { cleanupIntervalMs: 0 },
      heartbeatIntervalMs: 0,
    });
    const server = http.createServer();
    const wss = new WebSocketServer({ server, path: '/ws' });
    runtime.attach(wss);

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address();
    assert.ok(addr && typeof addr !== 'string');
    const wsUrl = `ws://127.0.0.1:${addr.port}/ws`;

    const hostWs = await openWsClient(wsUrl);
    const guestWs = await openWsClient(wsUrl);
    let guestReconnected: WsTestClient | null = null;

    try {
      hostWs.send({
        type: 'create_room',
        playerName: 'Host',
        capacity: 3,
        visibility: 'private',
        turnTimerSeconds: 15,
      });
      const hostSess = await hostWs.waitFor('session_established');
      await hostWs.waitFor('room_state');
      const oldCode = hostSess.roomCode;

      guestWs.send({ type: 'join_room', roomCode: oldCode, playerName: 'Guest' });
      const guestSess = await guestWs.waitFor('session_established');
      await guestWs.waitFor('room_state');

      // Host regenerates room code
      hostWs.send({ type: 'regenerate_code' });

      const hostUpdated = await hostWs.waitFor(
        'room_state',
        (m) => m.room.roomCode !== oldCode
      );
      const newCode = hostUpdated.room.roomCode;
      assert.notEqual(newCode, oldCode);

      // Both host and guest MUST receive updated room_state and notification with newCode
      const guestUpdated = await guestWs.waitFor(
        'room_state',
        (m) => m.room.roomCode === newCode
      );
      assert.equal(guestUpdated.room.roomCode, newCode);

      const hostNote = await hostWs.waitFor(
        'notification',
        (m) => m.notification.message.includes(newCode)
      );
      const guestNote = await guestWs.waitFor(
        'notification',
        (m) => m.notification.message.includes(newCode)
      );
      assert.ok(hostNote.notification.message.includes(newCode));
      assert.ok(guestNote.notification.message.includes(newCode));

      // Old room code is no longer valid
      assert.equal(runtime.roomManager.validateRoomAccess(oldCode).ok, false);
      assert.equal(runtime.roomManager.validateRoomAccess(newCode).ok, true);

      // Post-regeneration actions use synchronized socket metadata seamlessly
      hostWs.send({ type: 'add_bot' });
      const guestBotUpdate = await guestWs.waitFor(
        'room_state',
        (m) => m.room.roomCode === newCode && m.room.seats.some((s) => s.type === 'bot')
      );
      assert.equal(guestBotUpdate.room.seats.length, 3);

      // Reconnecting after refresh with newCode + original sessionToken restores guest's seat
      guestReconnected = await openWsClient(wsUrl);
      guestReconnected.send({
        type: 'reconnect',
        roomCode: newCode,
        sessionToken: guestSess.sessionToken,
      });
      const restored = await guestReconnected.waitFor(
        'room_state',
        (m) => m.room.roomCode === newCode
      );
      assert.equal(restored.room.yourPlayerId, guestSess.playerId);
      assert.equal(restored.room.seats.length, 3);

      // Reconnecting with the old room code is rejected
      const staleCheck = runtime.roomManager.reconnectPlayer(oldCode, guestSess.sessionToken);
      assert.equal(staleCheck.ok, false);
    } finally {
      await hostWs.close();
      await guestWs.close();
      if (guestReconnected) await guestReconnected.close();
      runtime.dispose();
      wss.close();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('MultiplayerClient updates sessionStorage to the regenerated room code upon receiving room_state', () => {
    const storageMap = new Map<string, string>();
    const sentFrames: string[] = [];

    class FakeWS {
      static CONNECTING = 0;
      static OPEN = 1;
      static CLOSING = 2;
      static CLOSED = 3;
      readyState = FakeWS.OPEN;
      onopen: (() => void) | null = null;
      onmessage: ((ev: { data: string }) => void) | null = null;
      onclose: ((ev: { code: number }) => void) | null = null;
      onerror: (() => void) | null = null;
      constructor(_url: string) {
        FakeWS.instances.push(this);
      }
      send(data: string) {
        sentFrames.push(data);
      }
      close() {
        this.readyState = FakeWS.CLOSED;
        this.onclose?.({ code: 1000 });
      }
      static instances: FakeWS[] = [];
    }

    const prevWindow = (globalThis as Record<string, unknown>).window;
    const prevWS = (globalThis as Record<string, unknown>).WebSocket;
    (globalThis as Record<string, unknown>).WebSocket = FakeWS;
    (globalThis as Record<string, unknown>).window = {
      location: { protocol: 'http:', host: 'localhost:3000' },
      sessionStorage: {
        getItem: (k: string) => storageMap.get(k) ?? null,
        setItem: (k: string, v: string) => storageMap.set(k, v),
        removeItem: (k: string) => storageMap.delete(k),
      },
      setTimeout,
      clearTimeout,
      setInterval,
      clearInterval,
    };

    try {
      const client = new MultiplayerClient({
        onRoomState: () => {},
        onNotification: () => {},
        onError: () => {},
        onLeftRoom: () => {},
        onRoomClosed: () => {},
        onSessionExpired: () => {},
        onConnectionChange: () => {},
      });

      client.connect();
      const ws1 = FakeWS.instances[0];
      ws1.onopen?.();
      ws1.onmessage?.({
        data: JSON.stringify({
          type: 'session_established',
          playerId: 'u_host',
          sessionToken: 'tok_regen_1',
          roomCode: 'OLD111',
        }),
      });

      // Server broadcasts regenerated room code
      ws1.onmessage?.({
        data: JSON.stringify({
          type: 'room_state',
          room: { roomCode: 'NEW999' },
        }),
      });

      client.disconnect({ preserveStoredSession: true });

      // Refresh recovery client should reconnect using NEW999, not OLD111
      const refreshedClient = new MultiplayerClient({
        onRoomState: () => {},
        onNotification: () => {},
        onError: () => {},
        onLeftRoom: () => {},
        onRoomClosed: () => {},
        onSessionExpired: () => {},
        onConnectionChange: () => {},
      });
      assert.equal(refreshedClient.restoreSession(), true);
      const ws2 = FakeWS.instances[1];
      ws2.onopen?.();

      const parsed = sentFrames.map((f) => JSON.parse(f) as { type: string; roomCode?: string });
      assert.equal(
        parsed.some((m) => m.type === 'reconnect' && m.roomCode === 'NEW999'),
        true
      );
      assert.equal(
        parsed.some((m) => m.type === 'reconnect' && m.roomCode === 'OLD111'),
        false
      );
      refreshedClient.disconnect();
    } finally {
      (globalThis as Record<string, unknown>).window = prevWindow;
      (globalThis as Record<string, unknown>).WebSocket = prevWS;
    }
  });
});

describe('Phase 3 Batch 1 — AUD-002: Timer-Off Mid-Turn Disconnect Deadlock Fix', () => {
  it('schedules fallback timer on mid-turn disconnect in Timer-Off room, cancels cleanly on reconnect, and auto-plays if still disconnected', async () => {
    const { manager, updates } = createTestManager({
      disconnectedFallbackTimerSeconds: 0.06, // 60ms for deterministic test
      botDelayMs: 5000,
    });

    const created = manager.createRoom({
      playerName: 'Host',
      capacity: 2,
      visibility: 'private',
      turnTimerSeconds: 0, // Timer Off
    });
    assert.equal(created.ok, true);
    if (!created.ok) return;

    const p2 = manager.joinRoom({ roomCode: created.room.roomCode, playerName: 'Guest' });
    assert.equal(p2.ok, true);
    if (!p2.ok) return;

    assert.equal(manager.startGame(created.room.roomCode, created.playerId).ok, true);
    const room = manager.getRoom(created.room.roomCode)!;
    const activeTurnId = room.gameState!.currentTurnPlayerId!;
    const activeToken =
      activeTurnId === created.playerId ? created.sessionToken : p2.sessionToken;

    // While connected in Timer-Off mode, no turn timer or deadline is active
    assert.equal(room.turnDeadlineAt, null);
    assert.equal(room.turnTimer, undefined);

    // Active player disconnects mid-turn -> fallback timer scheduled & deadline broadcast
    const updatesBefore = updates.length;
    manager.handleDisconnect(room.roomCode, activeTurnId);
    assert.notEqual(room.turnDeadlineAt, null);
    assert.notEqual(room.turnTimer, undefined);
    assert.ok(updates.length > updatesBefore);

    // Duplicate disconnect call must not overwrite or duplicate the active fallback timer
    const existingTimer = room.turnTimer;
    manager.handleDisconnect(room.roomCode, activeTurnId);
    assert.equal(room.turnTimer, existingTimer);

    // Reconnect BEFORE fallback expires -> fallback timer cancelled & no missed turn fires
    const reconn = manager.reconnectPlayer(room.roomCode, activeToken);
    assert.equal(reconn.ok, true);
    assert.equal(room.turnDeadlineAt, null);
    assert.equal(room.turnTimer, undefined);

    await new Promise((r) => setTimeout(r, 100));
    const playerAfterReconn = room.gameState!.players.find((p) => p.id === activeTurnId)!;
    assert.equal(playerAfterReconn.consecutiveMissedTurns, 0);
    assert.equal(room.gameState!.currentTurnPlayerId, activeTurnId);

    // Disconnect again and stay disconnected -> fallback fires, auto-plays a legal card, advances turn
    manager.handleDisconnect(room.roomCode, activeTurnId);
    assert.notEqual(room.turnTimer, undefined);

    await new Promise((r) => setTimeout(r, 110));
    const playerAfterTimeout = room.gameState!.players.find((p) => p.id === activeTurnId)!;
    assert.equal(playerAfterTimeout.consecutiveMissedTurns, 1);
    assert.notEqual(room.gameState!.currentTurnPlayerId, activeTurnId);
    assert.equal(room.gameState!.currentTrick.plays.length, 1);

    manager.disposeAll();
  });

  it('does NOT cancel a configured turn timer (>0s) when the active player disconnects and reconnects', () => {
    const { manager } = createTestManager();
    const created = manager.createRoom({
      playerName: 'Host',
      capacity: 2,
      visibility: 'private',
      turnTimerSeconds: 20,
    });
    assert.equal(created.ok, true);
    if (!created.ok) return;

    const p2 = manager.joinRoom({ roomCode: created.room.roomCode, playerName: 'Guest' });
    assert.equal(p2.ok, true);
    if (!p2.ok) return;

    assert.equal(manager.startGame(created.room.roomCode, created.playerId).ok, true);
    const room = manager.getRoom(created.room.roomCode)!;
    const activeTurnId = room.gameState!.currentTurnPlayerId!;
    const activeToken =
      activeTurnId === created.playerId ? created.sessionToken : p2.sessionToken;

    const initialTimer = room.turnTimer;
    const initialDeadline = room.turnDeadlineAt;
    assert.notEqual(initialTimer, undefined);
    assert.notEqual(initialDeadline, null);

    manager.handleDisconnect(room.roomCode, activeTurnId);
    assert.equal(room.turnTimer, initialTimer);

    const reconn = manager.reconnectPlayer(room.roomCode, activeToken);
    assert.equal(reconn.ok, true);
    // Configured timer stays intact!
    assert.equal(room.turnTimer, initialTimer);
    assert.equal(room.turnDeadlineAt, initialDeadline);

    manager.disposeAll();
  });
});

describe('Phase 3 Batch 1 — AUD-003: Host-Approved Seat Removal & Capacity Change Before Rematch', () => {
  it('blocks automatic smaller rematch when P3 declines, and only starts a 2-player rematch after explicit host removal + capacity update (revoking P3 token cleanly)', async () => {
    const runtime = createMultiplayerRuntime({
      roomManagerOptions: { cleanupIntervalMs: 0, botDelayMs: 5000 },
      heartbeatIntervalMs: 0,
    });
    const server = http.createServer();
    const wss = new WebSocketServer({ server, path: '/ws' });
    runtime.attach(wss);

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address();
    assert.ok(addr && typeof addr !== 'string');
    const wsUrl = `ws://127.0.0.1:${addr.port}/ws`;

    const c1 = await openWsClient(wsUrl);
    const c2 = await openWsClient(wsUrl);
    const c3 = await openWsClient(wsUrl);
    let c3ReconnectAttempt: WsTestClient | null = null;

    try {
      c1.send({
        type: 'create_room',
        playerName: 'Host',
        capacity: 3,
        visibility: 'private',
        turnTimerSeconds: 0,
      });
      const sess1 = await c1.waitFor('session_established');
      await c1.waitFor('room_state');

      c2.send({ type: 'join_room', roomCode: sess1.roomCode, playerName: 'Player2' });
      const sess2 = await c2.waitFor('session_established');
      await c2.waitFor('room_state');

      c3.send({ type: 'join_room', roomCode: sess1.roomCode, playerName: 'Player3' });
      const sess3 = await c3.waitFor('session_established');
      await c3.waitFor('room_state');

      // Start game and transition to finished
      c1.send({ type: 'start_game' });
      await c1.waitFor('room_state', (m) => m.room.status === 'playing');
      const internalRoom = runtime.roomManager.getRoom(sess1.roomCode)!;
      internalRoom.status = 'finished';
      internalRoom.gameState!.phase = 'finished';

      // Host initiates rematch -> P2 accepts, P3 declines -> rematch_start MUST be blocked (no silent shrink!)
      c1.send({ type: 'rematch_request' });
      await c2.waitFor('room_state', (m) => Boolean(m.room.rematch));
      c2.send({ type: 'rematch_respond', accept: true });
      c3.send({ type: 'rematch_respond', accept: false });
      const beforeBlock = await c1.waitFor(
        'room_state',
        (m) =>
          m.room.rematch?.votes[sess2.playerId] === 'accepted' &&
          m.room.rematch?.votes[sess3.playerId] === 'declined'
      );
      assert.equal(beforeBlock.room.capacity, 3);
      assert.equal(beforeBlock.room.rematch?.readyToStart, false);

      c1.send({ type: 'rematch_start' });
      const blockedErr = await c1.waitFor('error');
      assert.match(blockedErr.message, /waiting for all 3 players/i);
      assert.equal(internalRoom.capacity, 3);
      assert.equal(internalRoom.seats.length, 3);

      // Host explicitly removes P3 -> P3 receives left_room ('kicked'), capacity STILL stays 3 until host changes it!
      c1.send({ type: 'remove_seat', targetPlayerId: sess3.playerId });
      const detachedMsg = await c3.waitFor('left_room');
      assert.equal(detachedMsg.reason, 'kicked');
      const c3RoomStatesAfterDetach = c3.messages.filter((m) => m.type === 'room_state').length;

      const afterRemove = await c1.waitFor(
        'room_state',
        (m) => m.room.status === 'finished' && m.room.seats.length === 2
      );
      assert.equal(afterRemove.room.capacity, 3);
      assert.equal(afterRemove.room.rematch?.readyToStart, false);

      // Host explicitly reduces room capacity to 2 -> NOW all 2 required seats are accepted and ready!
      c1.send({ type: 'update_room_capacity', capacity: 2 });
      const afterResize = await c1.waitFor(
        'room_state',
        (m) => m.room.capacity === 2 && m.room.rematch?.readyToStart === true
      );
      assert.equal(afterResize.room.capacity, 2);

      // Host starts the 2-player rematch
      c1.send({ type: 'rematch_start' });

      const hostNewGame = await c1.waitFor(
        'room_state',
        (m) => m.room.status === 'playing' && m.room.seats.length === 2
      );
      const p2NewGame = await c2.waitFor(
        'room_state',
        (m) => m.room.status === 'playing' && m.room.seats.length === 2
      );
      assert.equal(hostNewGame.room.seats.some((s) => s.playerId === sess3.playerId), false);
      assert.equal(p2NewGame.room.seats.length, 2);

      // P3 receives zero further updates when Host/P2 play a card in the new game
      const leaderId = hostNewGame.room.gameState!.currentTurnPlayerId!;
      const leaderWs = leaderId === sess1.playerId ? c1 : c2;
      leaderWs.send({ type: 'play_card', cardId: ACE_OF_SPADES_ID });
      await c1.waitFor(
        'room_state',
        (m) =>
          m.room.seats.length === 2 && (m.room.gameState?.currentTrick.plays.length ?? 0) === 1
      );
      await new Promise((r) => setTimeout(r, 30));
      assert.equal(
        c3.messages.some(
          (m) => m.type === 'room_state' && m.room.status === 'playing' && m.room.seats.length === 2
        ),
        false
      );
      assert.equal(
        c3.messages.filter((m) => m.type === 'room_state').length,
        c3RoomStatesAfterDetach
      );

      // P3's old sessionToken is revoked and rejected on reconnect
      c3ReconnectAttempt = await openWsClient(wsUrl);
      c3ReconnectAttempt.send({
        type: 'reconnect',
        roomCode: sess1.roomCode,
        sessionToken: sess3.sessionToken,
      });
      const reconnErr = await c3ReconnectAttempt.waitFor('error');
      assert.equal(reconnErr.code, 'SESSION_INVALID');

      // P3's original socket is cleanly detached and can immediately create a new room
      c3.send({
        type: 'create_room',
        playerName: 'Player3',
        capacity: 2,
        visibility: 'private',
        turnTimerSeconds: 15,
      });
      const newSess = await c3.waitFor(
        'session_established',
        (m) => m.roomCode !== sess1.roomCode
      );
      assert.notEqual(newSess.roomCode, sess1.roomCode);
    } finally {
      await c1.close();
      await c2.close();
      await c3.close();
      if (c3ReconnectAttempt) await c3ReconnectAttempt.close();
      runtime.dispose();
      wss.close();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});

describe('Phase 3 Batch 1 — AUD-004: Rematch State, Vote Lifecycle & Retry Guards', () => {
  it('resets room.rematch to null on <2 accepted timeout for human host and allows immediate retry', async () => {
    const { manager } = createTestManager({ rematchTimeoutMs: 50 });
    const created = manager.createRoom({
      playerName: 'Host',
      capacity: 2,
      visibility: 'private',
      turnTimerSeconds: 0,
    });
    assert.equal(created.ok, true);
    if (!created.ok) return;

    const p2 = manager.joinRoom({ roomCode: created.room.roomCode, playerName: 'Guest' });
    assert.equal(p2.ok, true);
    if (!p2.ok) return;

    const room = manager.getRoom(created.room.roomCode)!;
    room.status = 'finished';

    // First rematch request -> Guest does not respond -> timeout with <2 accepted
    assert.equal(manager.requestRematch(room.roomCode, created.playerId).ok, true);
    assert.notEqual(room.rematch, null);

    // Duplicate/overlapping rematch request during active window MUST be rejected
    const dup = manager.requestRematch(room.roomCode, created.playerId);
    assert.equal(dup.ok, false);

    await new Promise((r) => setTimeout(r, 90));
    assert.equal(room.rematch, null);

    // Host can immediately initiate a second rematch cleanly!
    const retry = manager.requestRematch(room.roomCode, created.playerId);
    assert.equal(retry.ok, true);
    assert.notEqual(room.rematch, null);

    manager.disposeAll();
  });

  it('rejects rematch with <2 eligible seats, rejects late votes after expiresAt, and cleans votes on leaveRoom', () => {
    const { manager } = createTestManager({ rematchTimeoutMs: 5000 });
    const created = manager.createRoom({
      playerName: 'Host',
      capacity: 3,
      visibility: 'private',
      turnTimerSeconds: 0,
    });
    assert.equal(created.ok, true);
    if (!created.ok) return;

    const p2 = manager.joinRoom({ roomCode: created.room.roomCode, playerName: 'P2' });
    const p3 = manager.joinRoom({ roomCode: created.room.roomCode, playerName: 'P3' });
    assert.equal(p2.ok && p3.ok, true);
    if (!p2.ok || !p3.ok) return;

    const room = manager.getRoom(created.room.roomCode)!;
    room.status = 'finished';

    // Request rematch, P2 accepts -> readyToStart MUST remain false while P3 has not accepted!
    assert.equal(manager.requestRematch(room.roomCode, created.playerId).ok, true);
    assert.equal(manager.respondRematch(room.roomCode, p2.playerId, true).ok, true);
    assert.equal(room.rematch!.readyToStart, false);

    // P3 leaves permanently -> P3's vote is removed cleanly, capacity stays 3, readyToStart stays false!
    assert.equal(manager.leaveRoom(room.roomCode, p3.playerId).ok, true);
    assert.equal(p3.playerId in room.rematch!.votes, false);
    assert.equal(room.capacity, 3);
    assert.equal(room.rematch!.readyToStart, false);

    // Late vote after expiresAt MUST be rejected
    room.rematch!.expiresAt = Date.now() - 10;
    const lateVote = manager.respondRematch(room.roomCode, p2.playerId, false);
    assert.equal(lateVote.ok, false);
    assert.match(lateVote.error, /expired/i);

    // Now P2 also leaves -> only 1 eligible seat remains -> rematch cleared & new request rejected
    assert.equal(manager.leaveRoom(room.roomCode, p2.playerId).ok, true);
    assert.equal(room.rematch, null);
    const soloRematch = manager.requestRematch(room.roomCode, created.playerId);
    assert.equal(soloRematch.ok, false);
    assert.match(soloRematch.error, /at least 2/i);

    manager.disposeAll();
  });

  it('triggers immediate AI Room Host finalization when departing player leaves zero pending votes', () => {
    const { manager } = createTestManager({ rematchTimeoutMs: 10_000 });
    const created = manager.createRoom({
      playerName: 'Host',
      capacity: 3,
      visibility: 'private',
      turnTimerSeconds: 0,
    });
    assert.equal(created.ok, true);
    if (!created.ok) return;

    const p2 = manager.joinRoom({ roomCode: created.room.roomCode, playerName: 'P2' });
    const p3 = manager.joinRoom({ roomCode: created.room.roomCode, playerName: 'P3' });
    assert.equal(p2.ok && p3.ok, true);
    if (!p2.ok || !p3.ok) return;

    const room = manager.getRoom(created.room.roomCode)!;
    room.status = 'finished';

    // Host requests rematch -> P2 accepts -> Host leaves (AI Host takes over) -> P3 is only pending
    assert.equal(manager.requestRematch(room.roomCode, created.playerId).ok, true);
    assert.equal(manager.respondRematch(room.roomCode, p2.playerId, true).ok, true);
    assert.equal(manager.leaveRoom(room.roomCode, created.playerId).ok, true);
    assert.equal(room.aiHostActive, true);
    assert.equal(created.playerId in room.rematch!.votes, false);

    // P3 leaves -> zero pending votes remain and only P2 accepted (<2) -> AI Host finalizes immediately & resets rematch to null
    assert.equal(manager.leaveRoom(room.roomCode, p3.playerId).ok, true);
    assert.equal(room.rematch, null);

    manager.disposeAll();
  });
});

describe('Phase 3 Batch 1 — AUD-005: Host & Player Disconnect During Active Rematch', () => {
  it('preserves disconnected host seat as waiting_rejoin and prevents AI Host from starting a smaller 2-player rematch', () => {
    const detached: Array<{ roomCode: string; playerId: string; reason: string }> = [];
    const manager = new RoomManager(
      {
        onRoomUpdated: () => {},
        onNotification: () => {},
        onRoomClosed: () => {},
        onPlayerDetached: (roomCode, playerId, reason) =>
          detached.push({ roomCode, playerId, reason }),
      },
      { rematchTimeoutMs: 10_000, cleanupIntervalMs: 0, botDelayMs: 5000 }
    );

    const created = manager.createRoom({
      playerName: 'Host',
      capacity: 3,
      visibility: 'private',
      turnTimerSeconds: 0,
    });
    assert.equal(created.ok, true);
    if (!created.ok) return;

    const p2 = manager.joinRoom({ roomCode: created.room.roomCode, playerName: 'P2' });
    const p3 = manager.joinRoom({ roomCode: created.room.roomCode, playerName: 'P3' });
    assert.equal(p2.ok && p3.ok, true);
    if (!p2.ok || !p3.ok) return;

    const room = manager.getRoom(created.room.roomCode)!;
    room.status = 'finished';

    // Host requests rematch, P2 accepts, P3 still pending -> Host disconnects
    assert.equal(manager.requestRematch(room.roomCode, created.playerId).ok, true);
    assert.equal(manager.respondRematch(room.roomCode, p2.playerId, true).ok, true);

    manager.handleDisconnect(room.roomCode, created.playerId);
    assert.equal(room.aiHostActive, true);
    assert.equal(room.suspendedHostId, created.playerId);
    assert.equal(room.capacity, 3);
    assert.equal(room.rematch!.votes[created.playerId], 'waiting_rejoin');
    assert.equal(room.rematch!.readyToStart, false);

    // P3 accepts -> AI Host MUST NOT start a 2-player game or detach the host!
    assert.equal(manager.respondRematch(room.roomCode, p3.playerId, true).ok, true);
    assert.equal(room.status, 'finished');
    assert.equal(room.capacity, 3);
    assert.equal(room.seats.length, 3);
    assert.equal(room.seats.some((s) => s.playerId === created.playerId), true);
    assert.equal(detached.length, 0);

    // Host reconnects -> reclaims host seat & accepts -> full 3-player rematch starts!
    const reconn = manager.reconnectPlayer(room.roomCode, created.sessionToken);
    assert.equal(reconn.ok, true);
    assert.equal(room.hostPlayerId, created.playerId);
    assert.equal(room.aiHostActive, false);
    assert.equal(room.rematch!.votes[created.playerId], 'pending');
    assert.equal(manager.respondRematch(room.roomCode, created.playerId, true).ok, true);
    assert.equal(room.rematch!.readyToStart, true);
    assert.equal(manager.startAcceptedRematch(room.roomCode, created.playerId).ok, true);
    assert.equal(room.status, 'playing');
    assert.equal(room.seats.length, 3);
    assert.equal(room.capacity, 3);

    manager.disposeAll();
  });

  it('keeps rematch waiting (rather than shrinking or discarding) when host disconnects in a 2-player room', () => {
    const { manager } = createTestManager({ rematchTimeoutMs: 10_000 });
    const created = manager.createRoom({
      playerName: 'Host',
      capacity: 2,
      visibility: 'private',
      turnTimerSeconds: 0,
    });
    assert.equal(created.ok, true);
    if (!created.ok) return;

    const p2 = manager.joinRoom({ roomCode: created.room.roomCode, playerName: 'P2' });
    assert.equal(p2.ok, true);
    if (!p2.ok) return;

    const room = manager.getRoom(created.room.roomCode)!;
    room.status = 'finished';

    assert.equal(manager.requestRematch(room.roomCode, created.playerId).ok, true);
    assert.equal(manager.respondRematch(room.roomCode, p2.playerId, true).ok, true);
    assert.equal(room.rematch!.readyToStart, true);

    // Host disconnects -> seat & room preserved, host marked waiting_rejoin, rematch blocked until rejoin
    manager.handleDisconnect(room.roomCode, created.playerId);
    assert.equal(room.status, 'finished');
    assert.equal(room.capacity, 2);
    assert.equal(room.seats.length, 2);
    assert.notEqual(room.rematch, null);
    assert.equal(room.rematch!.votes[created.playerId], 'waiting_rejoin');
    assert.equal(room.rematch!.votes[p2.playerId], 'accepted');
    assert.equal(room.rematch!.readyToStart, false);

    manager.disposeAll();
  });

  it('restores reconnected host vote to pending before rematch expires so host can accept cleanly', () => {
    const { manager } = createTestManager({ rematchTimeoutMs: 10_000 });
    const created = manager.createRoom({
      playerName: 'Host',
      capacity: 3,
      visibility: 'private',
      turnTimerSeconds: 0,
    });
    assert.equal(created.ok, true);
    if (!created.ok) return;

    const p2 = manager.joinRoom({ roomCode: created.room.roomCode, playerName: 'P2' });
    const p3 = manager.joinRoom({ roomCode: created.room.roomCode, playerName: 'P3' });
    assert.equal(p2.ok && p3.ok, true);
    if (!p2.ok || !p3.ok) return;

    const room = manager.getRoom(created.room.roomCode)!;
    room.status = 'finished';

    assert.equal(manager.requestRematch(room.roomCode, created.playerId).ok, true);
    manager.handleDisconnect(room.roomCode, created.playerId);
    assert.equal(room.rematch!.votes[created.playerId], 'waiting_rejoin');

    // Host reconnects before expiration -> ownership restored & vote set to pending
    const reconn = manager.reconnectPlayer(room.roomCode, created.sessionToken);
    assert.equal(reconn.ok, true);
    assert.equal(room.hostPlayerId, created.playerId);
    assert.equal(room.aiHostActive, false);
    assert.equal(room.rematch!.votes[created.playerId], 'pending');

    // Host can now accept cleanly
    assert.equal(manager.respondRematch(room.roomCode, created.playerId, true).ok, true);
    assert.equal(room.rematch!.votes[created.playerId], 'accepted');

    manager.disposeAll();
  });
});

describe('Phase 3 Batch 1 — AUD-013: Ghost Bot-Only Online Game Cleanup', () => {
  it('closes room and clears all timers immediately when the last human voluntarily exits an active game with bots', () => {
    const { manager, closedRooms } = createTestManager({ botDelayMs: 5000 });
    const created = manager.createRoom({
      playerName: 'SoloHuman',
      capacity: 3,
      visibility: 'private',
      turnTimerSeconds: 15,
    });
    assert.equal(created.ok, true);
    if (!created.ok) return;

    assert.equal(manager.addBot(created.room.roomCode, created.playerId).ok, true);
    assert.equal(manager.addBot(created.room.roomCode, created.playerId).ok, true);
    assert.equal(manager.startGame(created.room.roomCode, created.playerId).ok, true);

    const room = manager.getRoom(created.room.roomCode)!;
    // Between tricks: currentTrick.plays is empty at start of first trick
    const exitRes = manager.voluntaryExitInGame(room.roomCode, created.playerId);
    assert.equal(exitRes.ok, true);

    // Room must be closed, removed from active map, and have zero lingering timers
    assert.equal(room.status, 'closed');
    assert.equal(manager.getRoom(room.roomCode), undefined);
    assert.equal(room.turnTimer, undefined);
    assert.equal(room.botTimer, undefined);
    assert.equal(room.trickTimer, undefined);
    assert.equal(closedRooms.some((c) => c.roomCode === room.roomCode), true);

    manager.disposeAll();
  });

  it('closes room immediately when the last human finishes officially and exits a game with bots', () => {
    const { manager, closedRooms } = createTestManager({ botDelayMs: 5000 });
    const created = manager.createRoom({
      playerName: 'FastFinisher',
      capacity: 3,
      visibility: 'private',
      turnTimerSeconds: 0,
    });
    assert.equal(created.ok, true);
    if (!created.ok) return;

    assert.equal(manager.addBot(created.room.roomCode, created.playerId).ok, true);
    assert.equal(manager.addBot(created.room.roomCode, created.playerId).ok, true);
    assert.equal(manager.startGame(created.room.roomCode, created.playerId).ok, true);

    const room = manager.getRoom(created.room.roomCode)!;
    const gp = room.gameState!.players.find((p) => p.id === created.playerId)!;
    gp.finished = true;
    gp.hand = [];
    gp.finishOrder = 1;

    const exitRes = manager.voluntaryExitInGame(room.roomCode, created.playerId);
    assert.equal(exitRes.ok, true);
    if (exitRes.ok) {
      assert.equal(exitRes.reason, 'finished_exit');
    }

    assert.equal(room.status, 'closed');
    assert.equal(manager.getRoom(room.roomCode), undefined);
    assert.equal(room.botTimer, undefined);
    assert.equal(closedRooms.some((c) => c.roomCode === room.roomCode), true);

    manager.disposeAll();
  });

  it('keeps room alive when one human exits while another human is temporarily disconnected and eligible to reconnect', () => {
    const { manager, closedRooms } = createTestManager({ botDelayMs: 5000 });
    const created = manager.createRoom({
      playerName: 'Human1',
      capacity: 3,
      visibility: 'private',
      turnTimerSeconds: 0,
    });
    assert.equal(created.ok, true);
    if (!created.ok) return;

    const p2 = manager.joinRoom({ roomCode: created.room.roomCode, playerName: 'Human2' });
    assert.equal(p2.ok, true);
    if (!p2.ok) return;
    assert.equal(manager.addBot(created.room.roomCode, created.playerId).ok, true);
    assert.equal(manager.startGame(created.room.roomCode, created.playerId).ok, true);

    const room = manager.getRoom(created.room.roomCode)!;
    // Human2 temporarily disconnects (still in room.seats and eligible to reconnect)
    manager.handleDisconnect(room.roomCode, p2.playerId);

    // Human1 exits voluntarily between tricks -> room MUST stay open for Human2!
    const exitRes = manager.voluntaryExitInGame(room.roomCode, created.playerId);
    assert.equal(exitRes.ok, true);

    assert.equal(room.status, 'playing');
    assert.notEqual(manager.getRoom(room.roomCode), undefined);
    assert.equal(closedRooms.length, 0);
    assert.equal(room.seats.some((s) => s.playerId === p2.playerId && s.type === 'human'), true);

    // Human2 can still reconnect cleanly
    const reconn = manager.reconnectPlayer(room.roomCode, p2.sessionToken);
    assert.equal(reconn.ok, true);

    manager.disposeAll();
  });
});

// ============================================================================
// PHASE 3 BATCH 2 — WAITING LOBBY (AUD-012), ONLINE TIMER CONFIG & PUBLIC BROWSER
// ============================================================================

describe('Phase 3 Batch 2 — AUD-012: Waiting Lobby Lifecycle & Reliability', () => {
  it('cancels aiStartTimer when all humans disconnect and resumes auto-start when a guest reconnects to a full AI-host waiting room', async () => {
    const { manager, notifications } = createTestManager({
      aiAutoStartDelayMs: 40,
      waitingHostDisconnectGraceMs: 0,
    });
    activeManager = manager;

    const created = manager.createRoom({
      playerName: 'Host',
      capacity: 2,
      visibility: 'private',
      turnTimerSeconds: 15,
    });
    assert.equal(created.ok, true);
    if (!created.ok) return;

    const p2 = manager.joinRoom({ roomCode: created.room.roomCode, playerName: 'Guest' });
    assert.equal(p2.ok, true);
    if (!p2.ok) return;

    const room = created.room;

    // Host disconnects from full waiting room -> AI Host takes over and schedules aiStartTimer
    manager.handleDisconnect(room.roomCode, created.playerId);
    assert.equal(room.aiHostActive, true);
    assert.notEqual(room.aiStartTimer, undefined);

    // Guest ALSO disconnects before auto-start -> 0 connected humans -> aiStartTimer immediately cancelled
    manager.handleDisconnect(room.roomCode, p2.playerId);
    assert.equal(room.aiStartTimer, undefined);
    assert.ok(
      notifications.some((n) => /Guest disconnected from the lobby/i.test(n.message)),
      'Waiting-lobby guest disconnect should emit lobby-specific message'
    );

    // Wait past auto-start delay -> room MUST NOT start with 0 connected humans
    await new Promise((r) => setTimeout(r, 70));
    assert.equal(room.status, 'waiting');

    // Guest reconnects -> AI Room Host MUST resume auto-start instead of deadlocking forever!
    const reconn = manager.reconnectPlayer(room.roomCode, p2.sessionToken);
    assert.equal(reconn.ok, true);
    assert.notEqual(room.aiStartTimer, undefined);

    await new Promise((r) => setTimeout(r, 75));
    assert.equal(room.status, 'playing');
    assert.ok(room.gameState !== null);
  });

  it('cancels pending aiStartTimer when a seat leaves a full waiting room and prevents duplicate auto-start timers', async () => {
    const { manager, notifications } = createTestManager({
      aiAutoStartDelayMs: 50,
      waitingHostDisconnectGraceMs: 0,
    });
    activeManager = manager;

    const created = manager.createRoom({
      playerName: 'Host',
      capacity: 3,
      visibility: 'private',
    });
    assert.equal(created.ok, true);
    if (!created.ok) return;

    const p2 = manager.joinRoom({ roomCode: created.room.roomCode, playerName: 'P2' });
    const p3 = manager.joinRoom({ roomCode: created.room.roomCode, playerName: 'P3' });
    assert.equal(p2.ok && p3.ok, true);
    if (!p2.ok || !p3.ok) return;

    const room = created.room;
    manager.handleDisconnect(room.roomCode, created.playerId);
    assert.notEqual(room.aiStartTimer, undefined);

    // Calling handleDisconnect again (duplicate event) must not duplicate timer or notification
    const startNotesBefore = notifications.filter((n) =>
      /AI Room Host is starting the game/i.test(n.message)
    ).length;
    manager.handleDisconnect(room.roomCode, created.playerId);
    const startNotesAfter = notifications.filter((n) =>
      /AI Room Host is starting the game/i.test(n.message)
    ).length;
    assert.equal(startNotesAfter, startNotesBefore);

    // P3 leaves before auto-start fires -> aiStartTimer immediately cancelled & room stays waiting
    assert.equal(manager.leaveRoom(room.roomCode, p3.playerId).ok, true);
    assert.equal(room.aiStartTimer, undefined);

    await new Promise((r) => setTimeout(r, 80));
    assert.equal(room.status, 'waiting');
  });

  it('rejects stale lobby mutations from a disconnected host and restores authority upon reconnect', () => {
    const { manager } = createTestManager();
    activeManager = manager;

    const created = manager.createRoom({
      playerName: 'Host',
      capacity: 3,
      visibility: 'private',
      turnTimerSeconds: 15,
    });
    assert.equal(created.ok, true);
    if (!created.ok) return;

    const p2 = manager.joinRoom({ roomCode: created.room.roomCode, playerName: 'P2' });
    assert.equal(p2.ok, true);
    if (!p2.ok) return;

    const code = created.room.roomCode;
    manager.handleDisconnect(code, created.playerId);

    // Disconnected host cannot perform any host-only waiting-lobby mutations
    assert.equal(manager.addBot(code, created.playerId).ok, false);
    assert.equal(manager.removeSeat(code, created.playerId, p2.playerId).ok, false);
    assert.equal(manager.updateTurnTimer(code, created.playerId, 30).ok, false);
    assert.equal(manager.regenerateRoomCode(code, created.playerId).ok, false);
    assert.equal(manager.revokeInviteLink(code, created.playerId).ok, false);
    assert.equal(manager.cancelRoom(code, created.playerId).ok, false);

    // Host reconnects -> authority restored cleanly
    assert.equal(manager.reconnectPlayer(code, created.sessionToken).ok, true);
    assert.equal(manager.updateTurnTimer(code, created.playerId, 30).ok, true);
    assert.equal(created.room.turnTimerSeconds, 30);
    assert.equal(manager.addBot(code, created.playerId).ok, true);
    assert.equal(created.room.seats.length, 3);
  });

  it('MultiplayerClient never buffers stale lobby mutations across disconnect and deduplicates rapid join_room clicks', () => {
    const storageMap = new Map<string, string>();
    const sentFrames: string[] = [];

    class FakeWS {
      static CONNECTING = 0;
      static OPEN = 1;
      static CLOSING = 2;
      static CLOSED = 3;
      readyState = FakeWS.CONNECTING;
      onopen: (() => void) | null = null;
      onmessage: ((ev: { data: string }) => void) | null = null;
      onclose: ((ev: { code: number }) => void) | null = null;
      onerror: (() => void) | null = null;
      constructor(_url: string) {
        FakeWS.instances.push(this);
      }
      send(data: string) {
        sentFrames.push(data);
      }
      close() {
        this.readyState = FakeWS.CLOSED;
        this.onclose?.({ code: 1000 });
      }
      static instances: FakeWS[] = [];
    }

    const prevWindow = (globalThis as Record<string, unknown>).window;
    const prevWS = (globalThis as Record<string, unknown>).WebSocket;
    (globalThis as Record<string, unknown>).WebSocket = FakeWS;
    (globalThis as Record<string, unknown>).window = {
      location: { protocol: 'http:', host: 'localhost:3000' },
      sessionStorage: {
        getItem: (k: string) => storageMap.get(k) ?? null,
        setItem: (k: string, v: string) => storageMap.set(k, v),
        removeItem: (k: string) => storageMap.delete(k),
      },
      setTimeout,
      clearTimeout,
      setInterval,
      clearInterval,
    };

    let client: MultiplayerClient | null = null;
    try {
      const errors: string[] = [];
      client = new MultiplayerClient({
        onRoomState: () => {},
        onNotification: () => {},
        onError: (m) => errors.push(m),
        onLeftRoom: () => {},
        onRoomClosed: () => {},
        onSessionExpired: () => {},
        onConnectionChange: () => {},
      });

      // Rapid double join_room while connecting -> deduplicated to a single join_room frame
      client.send({ type: 'join_room', roomCode: 'AAA111', playerName: 'Guest' });
      client.send({ type: 'join_room', roomCode: 'BBB222', playerName: 'Guest' });

      // Stale in-room lobby mutations while disconnected MUST be rejected, never queued
      client.send({ type: 'add_bot' });
      client.send({ type: 'update_turn_timer', turnTimerSeconds: 20 });
      client.send({ type: 'start_game' });
      assert.equal(errors.length, 3);

      const ws = FakeWS.instances[0];
      ws.readyState = FakeWS.OPEN;
      ws.onopen?.();

      const parsed = sentFrames.map((f) => JSON.parse(f) as { type: string; roomCode?: string });
      const joins = parsed.filter((m) => m.type === 'join_room');
      assert.equal(joins.length, 1);
      assert.equal(joins[0].roomCode, 'BBB222');
      assert.equal(parsed.some((m) => m.type === 'add_bot'), false);
      assert.equal(parsed.some((m) => m.type === 'update_turn_timer'), false);
      assert.equal(parsed.some((m) => m.type === 'start_game'), false);
    } finally {
      client?.disconnect();
      (globalThis as Record<string, unknown>).window = prevWindow;
      (globalThis as Record<string, unknown>).WebSocket = prevWS;
    }
  });
});

describe('Phase 3 Batch 2 — Online Lobby Turn Timer Configuration', () => {
  it('synchronizes waiting-lobby timer changes over WS, enforces host-only & waiting-only rules, and carries setting into game start', async () => {
    const runtime = createMultiplayerRuntime({
      roomManagerOptions: { cleanupIntervalMs: 0, botDelayMs: 5000 },
      heartbeatIntervalMs: 0,
    });
    const server = http.createServer();
    const wss = new WebSocketServer({ server, path: '/ws' });
    runtime.attach(wss);

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address();
    assert.ok(addr && typeof addr !== 'string');
    const wsUrl = `ws://127.0.0.1:${addr.port}/ws`;

    const hostWs = await openWsClient(wsUrl);
    const guestWs = await openWsClient(wsUrl);

    try {
      hostWs.send({
        type: 'create_room',
        playerName: 'Host',
        capacity: 2,
        visibility: 'public',
        turnTimerSeconds: 15,
      });
      const hostSess = await hostWs.waitFor('session_established');
      await hostWs.waitFor('room_state');

      guestWs.send({ type: 'join_room', roomCode: hostSess.roomCode, playerName: 'Guest' });
      const guestSess = await guestWs.waitFor('session_established');
      const guestInit = await guestWs.waitFor('room_state');
      assert.equal(guestInit.room.turnTimerSeconds, 15);

      // Guest attempting to change timer MUST be rejected
      guestWs.send({ type: 'update_turn_timer', turnTimerSeconds: 30 });
      const guestErr = await guestWs.waitFor('error');
      assert.match(guestErr.message, /only the host/i);

      // Host attempting invalid timer value MUST be rejected
      hostWs.send({ type: 'update_turn_timer', turnTimerSeconds: 25 as unknown as 20 });
      const invalidErr = await hostWs.waitFor('error');
      assert.match(invalidErr.message, /invalid turn timer/i);

      // Host updates timer to 20s -> BOTH host & guest receive synced room_state & notification
      hostWs.send({ type: 'update_turn_timer', turnTimerSeconds: 20 });
      const guestSynced = await guestWs.waitFor(
        'room_state',
        (m) => m.room.turnTimerSeconds === 20
      );
      assert.equal(guestSynced.room.turnTimerSeconds, 20);
      const timerNote = await guestWs.waitFor(
        'notification',
        (m) => /Turn timer updated to 20s/i.test(m.notification.message)
      );
      assert.ok(timerNote);

      // Transfer host to Guest -> former Host is rejected, new Host (Guest) can update to 10s
      hostWs.send({ type: 'transfer_host_request', targetPlayerId: guestSess.playerId });
      await guestWs.waitFor(
        'room_state',
        (m) => m.room.pendingHostTransfer?.toPlayerId === guestSess.playerId
      );
      guestWs.send({ type: 'transfer_host_respond', accept: true });
      await hostWs.waitFor('room_state', (m) => m.room.hostPlayerId === guestSess.playerId);

      // Former host can no longer update timer
      hostWs.send({ type: 'update_turn_timer', turnTimerSeconds: 30 });
      const formerHostErr = await hostWs.waitFor(
        'error',
        (m) => /only the host/i.test(m.message)
      );
      assert.ok(formerHostErr);

      // New host updates timer to 10s -> synced to former host
      guestWs.send({ type: 'update_turn_timer', turnTimerSeconds: 10 });
      const hostSynced = await hostWs.waitFor(
        'room_state',
        (m) => m.room.turnTimerSeconds === 10
      );
      assert.equal(hostSynced.room.turnTimerSeconds, 10);

      // Start game -> 10s timer is carried into the active game (turnDeadlineAt ~10s ahead)
      guestWs.send({ type: 'start_game' });
      const playingState = await guestWs.waitFor(
        'room_state',
        (m) => m.room.status === 'playing' && m.room.turnDeadlineAt !== null
      );
      const remainingMs = playingState.room.turnDeadlineAt! - Date.now();
      assert.ok(remainingMs > 5000 && remainingMs <= 10_500, `Expected ~10s deadline, got ${remainingMs}ms`);

      // Once game has started, lobby timer changes MUST be rejected and must NOT alter active game!
      guestWs.send({ type: 'update_turn_timer', turnTimerSeconds: 30 });
      const inGameErr = await guestWs.waitFor(
        'error',
        (m) => /waiting in the lobby/i.test(m.message)
      );
      assert.ok(inGameErr);
      assert.equal(runtime.roomManager.getRoom(hostSess.roomCode)!.turnTimerSeconds, 10);
    } finally {
      await hostWs.close();
      await guestWs.close();
      runtime.dispose();
      wss.close();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('carries Timer Off (0s) configured in waiting lobby into game start while preserving disconnected-player fallback', async () => {
    const { manager } = createTestManager({
      disconnectedFallbackTimerSeconds: 0.06,
      botDelayMs: 5000,
    });
    activeManager = manager;

    const created = manager.createRoom({
      playerName: 'Host',
      capacity: 2,
      visibility: 'private',
      turnTimerSeconds: 15,
    });
    assert.equal(created.ok, true);
    if (!created.ok) return;

    const p2 = manager.joinRoom({ roomCode: created.room.roomCode, playerName: 'Guest' });
    assert.equal(p2.ok, true);
    if (!p2.ok) return;

    // Host switches lobby timer from 15s to Off (0s) before starting
    assert.equal(manager.updateTurnTimer(created.room.roomCode, created.playerId, 0).ok, true);
    assert.equal(manager.startGame(created.room.roomCode, created.playerId).ok, true);

    const room = created.room;
    assert.equal(room.turnTimerSeconds, 0);
    assert.equal(room.turnDeadlineAt, null);

    // Active turn player disconnects mid-turn -> fallback timer activates & auto-plays cleanly
    const activeTurnId = room.gameState!.currentTurnPlayerId!;
    manager.handleDisconnect(room.roomCode, activeTurnId);
    assert.notEqual(room.turnDeadlineAt, null);

    await new Promise((r) => setTimeout(r, 100));
    assert.notEqual(room.gameState!.currentTurnPlayerId, activeTurnId);
  });

  it('allows AI_ROOM_HOST internal timer change when aiHostActive while blocking human guests', () => {
    const { manager } = createTestManager({ waitingHostDisconnectGraceMs: 0 });
    activeManager = manager;

    const created = manager.createRoom({
      playerName: 'Host',
      capacity: 3,
      visibility: 'private',
      turnTimerSeconds: 15,
    });
    assert.equal(created.ok, true);
    if (!created.ok) return;

    const p2 = manager.joinRoom({ roomCode: created.room.roomCode, playerName: 'Guest' });
    assert.equal(p2.ok, true);
    if (!p2.ok) return;

    manager.handleDisconnect(created.room.roomCode, created.playerId);
    assert.equal(created.room.aiHostActive, true);

    assert.equal(manager.updateTurnTimer(created.room.roomCode, p2.playerId, 20).ok, false);
    assert.equal(manager.updateTurnTimer(created.room.roomCode, 'AI_ROOM_HOST', 20).ok, true);
    assert.equal(created.room.turnTimerSeconds, 20);
  });
});

describe('Phase 3 Batch 2 — Public Room Browser Discovery & Join Guards', () => {
  it('exposes accurate public metadata, separates open/full/in-progress rooms, and never leaks private or closed rooms', () => {
    const { manager } = createTestManager({
      botDelayMs: 5000,
      waitingHostDisconnectGraceMs: 0,
    });
    activeManager = manager;

    // Private room must NEVER appear
    const priv = manager.createRoom({
      playerName: 'SecretHost',
      tableName: 'Private Club',
      capacity: 4,
      visibility: 'private',
      turnTimerSeconds: 30,
      difficulty: 'hard',
    });
    assert.equal(priv.ok, true);

    // Public room 1: In-progress (playing)
    const pubPlaying = manager.createRoom({
      playerName: 'Alice',
      tableName: 'Active Match',
      capacity: 2,
      visibility: 'public',
      turnTimerSeconds: 10,
      difficulty: 'medium',
    });
    assert.equal(pubPlaying.ok, true);
    if (!pubPlaying.ok) return;
    assert.equal(manager.addBot(pubPlaying.room.roomCode, pubPlaying.playerId).ok, true);
    assert.equal(manager.startGame(pubPlaying.room.roomCode, pubPlaying.playerId).ok, true);

    // Public room 2: Full waiting room
    const pubFull = manager.createRoom({
      playerName: 'Bob',
      tableName: 'Full Waiting',
      capacity: 2,
      visibility: 'public',
      turnTimerSeconds: 0,
      difficulty: 'hard',
    });
    assert.equal(pubFull.ok, true);
    if (!pubFull.ok) return;
    assert.equal(manager.addBot(pubFull.room.roomCode, pubFull.playerId).ok, true);

    // Public room 3: Open waiting room (joinable)
    const pubOpen = manager.createRoom({
      playerName: 'Cara',
      tableName: 'Open Evening Table',
      capacity: 4,
      visibility: 'public',
      turnTimerSeconds: 20,
      difficulty: 'easy',
    });
    assert.equal(pubOpen.ok, true);
    if (!pubOpen.ok) return;

    const list = manager.getPublicRooms();
    assert.equal(list.length, 3);
    assert.equal(list.some((r) => r.tableName === 'Private Club'), false);
    // Ensure no secret tokens exist anywhere in public room summaries
    assert.equal(JSON.stringify(list).includes(pubOpen.sessionToken), false);
    assert.equal(JSON.stringify(list).includes(pubOpen.room.inviteToken), false);

    // Ordering: Open waiting -> Full waiting -> In-progress
    assert.equal(list[0].roomCode, pubOpen.room.roomCode);
    assert.equal(list[0].hostName, 'Cara');
    assert.equal(list[0].playerCount, 1);
    assert.equal(list[0].availableSeats, 3);
    assert.equal(list[0].joinable, true);
    assert.equal(list[0].isFull, false);
    assert.equal(list[0].status, 'waiting');
    assert.equal(list[0].turnTimerSeconds, 20);
    assert.equal(list[0].difficulty, 'easy');

    assert.equal(list[1].roomCode, pubFull.room.roomCode);
    assert.equal(list[1].hostName, 'Bob');
    assert.equal(list[1].availableSeats, 0);
    assert.equal(list[1].isFull, true);
    assert.equal(list[1].joinable, false);
    assert.equal(list[1].turnTimerSeconds, 0);

    assert.equal(list[2].roomCode, pubPlaying.room.roomCode);
    assert.equal(list[2].status, 'playing');
    assert.equal(list[2].joinable, false);
    assert.equal(list[2].turnTimerSeconds, 10);

    // Live timer update & AI Host takeover reflect immediately in getPublicRooms()
    assert.equal(manager.updateTurnTimer(pubOpen.room.roomCode, pubOpen.playerId, 30).ok, true);
    manager.handleDisconnect(pubOpen.room.roomCode, pubOpen.playerId);
    const refreshed = manager.getPublicRooms();
    const updatedOpen = refreshed.find((r) => r.roomCode === pubOpen.room.roomCode)!;
    assert.equal(updatedOpen.turnTimerSeconds, 30);
    assert.equal(updatedOpen.hostName, 'AI Room Host');
    assert.equal(updatedOpen.aiHostActive, true);
  });

  it('rejects joining full, in-progress, cancelled, or stale disappeared public rooms and sweeps stale rooms on refresh', () => {
    const { manager } = createTestManager({
      abandonedWaitingTimeoutMs: 50,
      botDelayMs: 5000,
    });
    activeManager = manager;

    // 1. Room that becomes full between listing and join
    const fullRoom = manager.createRoom({
      playerName: 'Host1',
      capacity: 2,
      visibility: 'public',
    });
    assert.equal(fullRoom.ok, true);
    if (!fullRoom.ok) return;
    assert.equal(manager.addBot(fullRoom.room.roomCode, fullRoom.playerId).ok, true);
    const joinFull = manager.joinRoom({ roomCode: fullRoom.room.roomCode, playerName: 'Late' });
    assert.equal(joinFull.ok, false);
    if (!joinFull.ok) assert.match(joinFull.error, /full/i);

    // 2. Room that starts between listing and join
    assert.equal(manager.startGame(fullRoom.room.roomCode, fullRoom.playerId).ok, true);
    const validateStarted = manager.validateRoomAccess(fullRoom.room.roomCode);
    assert.equal(validateStarted.ok, false);
    if (!validateStarted.ok) assert.match(validateStarted.error, /already started/i);

    // 3. Room that is cancelled/disappears between listing and join
    const vanished = manager.createRoom({
      playerName: 'Host2',
      capacity: 3,
      visibility: 'public',
    });
    assert.equal(vanished.ok, true);
    if (!vanished.ok) return;
    const vanishedCode = vanished.room.roomCode;
    assert.equal(manager.cancelRoom(vanishedCode, vanished.playerId).ok, true);
    assert.equal(manager.getPublicRooms().some((r) => r.roomCode === vanishedCode), false);
    const joinVanished = manager.joinRoom({ roomCode: vanishedCode, playerName: 'Guest' });
    assert.equal(joinVanished.ok, false);
    if (!joinVanished.ok) assert.match(joinVanished.error, /expired|not found/i);

    // 4. Stale abandoned public waiting room is swept automatically on getPublicRooms() refresh
    const stale = manager.createRoom({
      playerName: 'GhostHost',
      capacity: 4,
      visibility: 'public',
    });
    assert.equal(stale.ok, true);
    if (!stale.ok) return;
    manager.handleDisconnect(stale.room.roomCode, stale.playerId);
    stale.room.lastActivityAt = Date.now() - 200; // Past 50ms abandoned timeout
    const afterSweep = manager.getPublicRooms();
    assert.equal(afterSweep.some((r) => r.roomCode === stale.room.roomCode), false);
    assert.equal(manager.validateRoomAccess(stale.room.roomCode).ok, false);
  });
});

// ============================================================================
// PHASE 3 BATCH 3 — MULTI-TAB SERVER COORDINATION & SESSION RECOVERY OVER WS
// ============================================================================

describe('Phase 3 Batch 3 — Multi-Tab Session Safety & Recovery Over WebSocket', () => {
  it('rejects duplicate-tab reconnect with rejectIfActive: true without disconnecting or disturbing the active tab', async () => {
    const runtime = createMultiplayerRuntime({
      roomManagerOptions: { cleanupIntervalMs: 0, botDelayMs: 5000 },
      heartbeatIntervalMs: 0,
    });
    const server = http.createServer();
    const wss = new WebSocketServer({ server, path: '/ws' });
    runtime.attach(wss);

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address();
    assert.ok(addr && typeof addr !== 'string');
    const wsUrl = `ws://127.0.0.1:${addr.port}/ws`;

    const tabA = await openWsClient(wsUrl);
    const tabB = await openWsClient(wsUrl);

    try {
      tabA.send({
        type: 'create_room',
        playerName: 'Host',
        capacity: 2,
        visibility: 'private',
      });
      const hostSess = await tabA.waitFor('session_established');
      await tabA.waitFor('room_state');

      // Duplicate tab probes with rejectIfActive: true while Tab A is live
      tabB.send({
        type: 'reconnect',
        roomCode: hostSess.roomCode,
        sessionToken: hostSess.sessionToken,
        rejectIfActive: true,
      });
      const dupErr = await tabB.waitFor('error');
      assert.equal(dupErr.code, 'SESSION_ACTIVE_ELSEWHERE');

      // Tab A MUST remain open and completely functional (able to add a bot)
      assert.equal(tabA.ws.readyState, WebSocket.OPEN);
      tabA.send({ type: 'add_bot' });
      const updated = await tabA.waitFor('room_state', (m) => m.room.seats.length === 2);
      assert.equal(updated.room.seats.length, 2);
    } finally {
      await tabA.close();
      await tabB.close();
      runtime.dispose();
      wss.close();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('notifies displaced tab with session_superseded + close 4001 on deliberate takeover while preserving game state', async () => {
    const runtime = createMultiplayerRuntime({
      roomManagerOptions: { cleanupIntervalMs: 0, botDelayMs: 5000 },
      heartbeatIntervalMs: 0,
    });
    const server = http.createServer();
    const wss = new WebSocketServer({ server, path: '/ws' });
    runtime.attach(wss);

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address();
    assert.ok(addr && typeof addr !== 'string');
    const wsUrl = `ws://127.0.0.1:${addr.port}/ws`;

    const tabA = await openWsClient(wsUrl);
    const tabB = await openWsClient(wsUrl);

    try {
      tabA.send({
        type: 'create_room',
        playerName: 'Host',
        capacity: 2,
        visibility: 'private',
      });
      const hostSess = await tabA.waitFor('session_established');
      await tabA.waitFor('room_state');
      tabA.send({ type: 'add_bot' });
      await tabA.waitFor('room_state', (m) => m.room.seats.length === 2);
      tabA.send({ type: 'start_game' });
      const playingA = await tabA.waitFor('room_state', (m) => m.room.status === 'playing');

      const tabAClosePromise = new Promise<number>((resolve) => {
        tabA.ws.once('close', (code) => resolve(code));
      });

      // Tab B intentionally takes over (rejectIfActive omitted/false)
      tabB.send({
        type: 'reconnect',
        roomCode: hostSess.roomCode,
        sessionToken: hostSess.sessionToken,
      });

      const supersededMsg = await tabA.waitFor('session_superseded');
      assert.equal(supersededMsg.roomCode, hostSess.roomCode);
      const closeCode = await tabAClosePromise;
      assert.equal(closeCode, 4001);

      // Tab B receives exact preserved seat & game state
      const playingB = await tabB.waitFor('room_state', (m) => m.room.status === 'playing');
      assert.equal(playingB.room.yourPlayerId, hostSess.playerId);
      assert.equal(playingB.room.seats.length, 2);
      assert.equal(
        playingB.room.gameState?.players.find((p) => p.id === hostSess.playerId)?.cardCount,
        playingA.room.gameState?.players.find((p) => p.id === hostSess.playerId)?.cardCount
      );
    } finally {
      await tabA.close();
      await tabB.close();
      runtime.dispose();
      wss.close();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('allows deliberate page refresh with rejectIfActive: true after old socket closes and keeps unrelated rooms isolated', async () => {
    const runtime = createMultiplayerRuntime({
      roomManagerOptions: { cleanupIntervalMs: 0, botDelayMs: 5000 },
      heartbeatIntervalMs: 0,
    });
    const server = http.createServer();
    const wss = new WebSocketServer({ server, path: '/ws' });
    runtime.attach(wss);

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address();
    assert.ok(addr && typeof addr !== 'string');
    const wsUrl = `ws://127.0.0.1:${addr.port}/ws`;

    const room1Tab = await openWsClient(wsUrl);
    const room2Tab = await openWsClient(wsUrl);
    let room1Refreshed: Awaited<ReturnType<typeof openWsClient>> | null = null;

    try {
      // Tab 1 creates Room 1, Tab 2 creates Room 2 concurrently
      room1Tab.send({
        type: 'create_room',
        playerName: 'Alice',
        capacity: 2,
        visibility: 'private',
      });
      const sess1 = await room1Tab.waitFor('session_established');
      await room1Tab.waitFor('room_state');

      room2Tab.send({
        type: 'create_room',
        playerName: 'Bob',
        capacity: 2,
        visibility: 'private',
      });
      const sess2 = await room2Tab.waitFor('session_established');
      await room2Tab.waitFor('room_state');
      assert.notEqual(sess1.roomCode, sess2.roomCode);

      // Simulate page refresh on Room 1: old socket closes cleanly, new socket reconnects with rejectIfActive: true
      await room1Tab.close();
      await new Promise((r) => setTimeout(r, 30));

      room1Refreshed = await openWsClient(wsUrl);
      room1Refreshed.send({
        type: 'reconnect',
        roomCode: sess1.roomCode,
        sessionToken: sess1.sessionToken,
        rejectIfActive: true,
      });
      const restored1 = await room1Refreshed.waitFor('room_state');
      assert.equal(restored1.room.roomCode, sess1.roomCode);
      assert.equal(restored1.room.yourPlayerId, sess1.playerId);
      assert.equal(restored1.room.seats.length, 1);

      // Room 2 remains completely unaffected and active
      room2Tab.send({ type: 'add_bot' });
      const room2Updated = await room2Tab.waitFor('room_state', (m) => m.room.seats.length === 2);
      assert.equal(room2Updated.room.roomCode, sess2.roomCode);
    } finally {
      await room1Tab.close();
      await room1Refreshed?.close();
      await room2Tab.close();
      runtime.dispose();
      wss.close();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});

describe('Final Release Readiness Audit — Security, Socket Lifecycle & Full Match Verification', () => {
  it('blocks cross-player socket rebinding on reconnect and cleans up closed socket references', async () => {
    const runtime = createMultiplayerRuntime({
      roomManagerOptions: { cleanupIntervalMs: 0, botDelayMs: 5000 },
      heartbeatIntervalMs: 0,
    });
    const server = http.createServer();
    const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 16 * 1024 });
    runtime.attach(wss);

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address();
    assert.ok(addr && typeof addr !== 'string');
    const wsUrl = `ws://127.0.0.1:${addr.port}/ws`;

    const hostWs = await openWsClient(wsUrl);
    const guestWs = await openWsClient(wsUrl);
    let guestReconnectedWs: Awaited<ReturnType<typeof openWsClient>> | null = null;

    try {
      hostWs.send({
        type: 'create_room',
        playerName: 'Host',
        capacity: 2,
        visibility: 'private',
      });
      const hostSess = await hostWs.waitFor('session_established');
      await hostWs.waitFor('room_state');

      guestWs.send({
        type: 'join_room',
        roomCode: hostSess.roomCode,
        playerName: 'Guest',
      });
      const guestSess = await guestWs.waitFor('session_established');
      await guestWs.waitFor('room_state');
      await hostWs.waitFor('room_state', (m) => m.room.seats.length === 2);

      // Guest attempts to hijack/rebind their already-bound socket onto Host's session
      guestWs.send({
        type: 'reconnect',
        roomCode: hostSess.roomCode,
        sessionToken: hostSess.sessionToken,
      });
      const rebindErr = await guestWs.waitFor('error');
      assert.match(rebindErr.message, /leave your current room/i);

      // Host's socket must remain OPEN and Host must still own the seat
      assert.equal(hostWs.ws.readyState, WebSocket.OPEN);

      // Guest disconnects -> server marks disconnected cleanly and releases socket entry
      await guestWs.close();
      const afterDisc = await hostWs.waitFor(
        'room_state',
        (m) => m.room.seats.find((s) => s.playerId === guestSess.playerId)?.connected === false
      );
      assert.equal(
        afterDisc.room.seats.find((s) => s.playerId === guestSess.playerId)?.connected,
        false
      );

      // Guest reconnects cleanly on a fresh socket with rejectIfActive: true
      guestReconnectedWs = await openWsClient(wsUrl);
      guestReconnectedWs.send({
        type: 'reconnect',
        roomCode: hostSess.roomCode,
        sessionToken: guestSess.sessionToken,
        rejectIfActive: true,
      });
      const guestRestored = await guestReconnectedWs.waitFor('room_state');
      assert.equal(guestRestored.room.yourPlayerId, guestSess.playerId);
      assert.equal(
        guestRestored.room.seats.find((s) => s.playerId === guestSess.playerId)?.connected,
        true
      );
    } finally {
      await hostWs.close();
      await guestWs.close();
      await guestReconnectedWs?.close();
      runtime.dispose();
      wss.close();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('enforces WebSocket auth rate limiting, message flood protection, and rejects unsupported message types', async () => {
    const runtime = createMultiplayerRuntime({
      roomManagerOptions: { cleanupIntervalMs: 0 },
      heartbeatIntervalMs: 0,
      maxAuthAttemptsPerMinute: 3,
      maxMessagesPer10Seconds: 5,
    });
    const server = http.createServer();
    const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 16 * 1024 });
    runtime.attach(wss);

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address();
    assert.ok(addr && typeof addr !== 'string');
    const wsUrl = `ws://127.0.0.1:${addr.port}/ws`;

    const clientA = await openWsClient(wsUrl);
    const clientB = await openWsClient(wsUrl);

    try {
      // 1. Unsupported message type returns explicit error
      clientA.messages.length = 0;
      clientA.ws.send(JSON.stringify({ type: 'unsupported_op' }));
      const unsupportedErr = await clientA.waitFor('error');
      assert.match(unsupportedErr.message, /unsupported message type/i);

      // 2. Auth brute-force attempts exceed maxAuthAttemptsPerMinute (3)
      for (let i = 0; i < 3; i++) {
        clientA.messages.length = 0;
        clientA.send({ type: 'join_room', roomCode: `FAKE0${i}`, playerName: 'Tester' });
        const err = await clientA.waitFor('error');
        assert.notEqual(err.code, 'RATE_LIMITED');
      }
      clientA.messages.length = 0;
      clientA.send({ type: 'join_room', roomCode: 'FAKE99', playerName: 'Tester' });
      const authLimitErr = await clientA.waitFor('error');
      assert.equal(authLimitErr.code, 'RATE_LIMITED');

      // 3. Per-socket message flood limit triggers on 6th non-ping message while ping stays exempt
      for (let i = 0; i < 5; i++) {
        clientB.messages.length = 0;
        clientB.send({ type: 'start_game' });
        const err = await clientB.waitFor('error');
        assert.notEqual(err.code, 'RATE_LIMITED');
      }
      // Ping is still answered even right at the limit
      clientB.messages.length = 0;
      clientB.send({ type: 'ping' });
      await clientB.waitFor('pong');

      clientB.messages.length = 0;
      clientB.send({ type: 'start_game' });
      const floodErr = await clientB.waitFor('error');
      assert.equal(floodErr.code, 'RATE_LIMITED');
    } finally {
      await clientA.close();
      await clientB.close();
      runtime.dispose();
      wss.close();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('prevents disconnected host from initiating/starting rematch and never reuses expired room codes', () => {
    // Deterministic RNG that first generates AAAAAA, then BBBBBB
    let step = 0;
    const seq = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1];
    const { manager } = createTestManager({
      rng: () => (seq[step++] ?? 2) / 32,
    });

    const first = manager.createRoom({
      playerName: 'Host',
      capacity: 2,
      visibility: 'private',
      turnTimerSeconds: 0,
    });
    assert.equal(first.ok, true);
    if (!first.ok) return;
    const firstCode = first.room.roomCode;

    // Close the room so its code enters expiredRoomCodes
    assert.equal(manager.cancelRoom(firstCode, first.playerId).ok, true);

    // Next room tries to generate the same code first (seq 6..11), must skip it and pick BBBBBB!
    const second = manager.createRoom({
      playerName: 'Host2',
      capacity: 2,
      visibility: 'private',
      turnTimerSeconds: 0,
    });
    assert.equal(second.ok, true);
    if (!second.ok) return;
    assert.notEqual(second.room.roomCode, firstCode);

    const guest = manager.joinRoom({ roomCode: second.room.roomCode, playerName: 'Guest2' });
    assert.equal(guest.ok, true);
    if (!guest.ok) return;

    const room = manager.getRoom(second.room.roomCode)!;
    room.status = 'finished';

    // Simulate a disconnected host without AI takeover -> requestRematch MUST be rejected
    const hostSeat = room.seats.find((s) => s.playerId === second.playerId)!;
    hostSeat.connected = false;
    const reqErr = manager.requestRematch(room.roomCode, second.playerId);
    assert.equal(reqErr.ok, false);

    // Reconnect host, start rematch, guest accepts, then disconnect host -> startAcceptedRematch rejected
    hostSeat.connected = true;
    assert.equal(manager.requestRematch(room.roomCode, second.playerId).ok, true);
    assert.equal(manager.respondRematch(room.roomCode, guest.playerId, true).ok, true);
    hostSeat.connected = false;
    const startErr = manager.startAcceptedRematch(room.roomCode, second.playerId);
    assert.equal(startErr.ok, false);

    manager.disposeAll();
  });

  it('completes a full 2-player online match + rematch over WebSockets with strict hand redaction and 52-card conservation', async () => {
    const runtime = createMultiplayerRuntime({
      roomManagerOptions: {
        cleanupIntervalMs: 0,
        trickSuccessDelayMs: 5,
        trickFailDelayMs: 5,
        rematchTimeoutMs: 5000,
      },
      heartbeatIntervalMs: 0,
      maxMessagesPer10Seconds: 500, // Full 52-card game runs rapidly in tests
    });
    const server = http.createServer();
    const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 16 * 1024 });
    runtime.attach(wss);

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address();
    assert.ok(addr && typeof addr !== 'string');
    const wsUrl = `ws://127.0.0.1:${addr.port}/ws`;

    const hostWs = await openWsClient(wsUrl);
    const guestWs = await openWsClient(wsUrl);

    try {
      hostWs.send({
        type: 'create_room',
        playerName: 'Alice',
        capacity: 2,
        visibility: 'public',
        turnTimerSeconds: 0,
      });
      const hostSess = await hostWs.waitFor('session_established');
      await hostWs.waitFor('room_state');

      // Verify public room discovery lists the waiting room
      const pubRooms = runtime.roomManager.getPublicRooms();
      assert.equal(pubRooms.length, 1);
      assert.equal(pubRooms[0].roomCode, hostSess.roomCode);

      guestWs.send({
        type: 'join_room',
        roomCode: hostSess.roomCode,
        playerName: 'Bob',
      });
      const guestSess = await guestWs.waitFor('session_established');
      await guestWs.waitFor('room_state');
      await hostWs.waitFor('room_state', (m) => m.room.seats.length === 2);

      hostWs.messages.length = 0;
      guestWs.messages.length = 0;
      hostWs.send({ type: 'start_game' });
      let hostRoom = (await hostWs.waitFor('room_state', (m) => m.room.status === 'playing')).room;
      let guestRoom = (await guestWs.waitFor('room_state', (m) => m.room.status === 'playing')).room;

      const assertViewInvariants = (
        view: typeof hostRoom,
        ownId: string,
        otherId: string
      ) => {
        const gs = view.gameState;
        assert.ok(gs);
        const self = gs!.players.find((p) => p.id === ownId)!;
        const other = gs!.players.find((p) => p.id === otherId)!;
        assert.equal(self.hand.length, self.cardCount);
        if (gs!.phase !== 'finished') {
          // Strict security invariant: opponent's cards MUST NEVER be leaked mid-game
          assert.equal(other.hand.length, 0);
        }
        const inFlightPlays = gs!.phase === 'playing' ? gs!.currentTrick.plays.length : 0;
        const totalCards =
          gs!.players.reduce((sum, p) => sum + p.cardCount, 0) +
          inFlightPlays +
          gs!.removedCards.length;
        assert.equal(totalCards, 52);
      };

      assertViewInvariants(hostRoom, hostSess.playerId, guestSess.playerId);
      assertViewInvariants(guestRoom, guestSess.playerId, hostSess.playerId);

      // Drive the entire game to completion via legal WebSocket play_card messages
      let safetySteps = 0;
      while (hostRoom.status === 'playing' && safetySteps < 200) {
        safetySteps++;
        const gs = hostRoom.gameState!;
        if (gs.phase === 'trick_result') {
          const trickNo = gs.currentTrick.trickNumber;
          hostRoom = (
            await hostWs.waitFor(
              'room_state',
              (m) =>
                m.room.status === 'finished' ||
                (m.room.gameState?.phase === 'playing' &&
                  m.room.gameState.currentTrick.trickNumber > trickNo)
            )
          ).room;
          guestRoom = (
            await guestWs.waitFor(
              'room_state',
              (m) =>
                m.room.status === 'finished' ||
                (m.room.gameState?.phase === 'playing' &&
                  m.room.gameState.currentTrick.trickNumber > trickNo)
            )
          ).room;
          assertViewInvariants(hostRoom, hostSess.playerId, guestSess.playerId);
          assertViewInvariants(guestRoom, guestSess.playerId, hostSess.playerId);
          continue;
        }

        const turnId = gs.currentTurnPlayerId!;
        const isHostTurn = turnId === hostSess.playerId;
        const activeView = isHostTurn ? hostRoom : guestRoom;
        const activeWs = isHostTurn ? hostWs : guestWs;
        const activePlayer = activeView.gameState!.players.find((p) => p.id === turnId)!;

        // Pick a strictly legal card
        let card = activePlayer.hand[0];
        if (activeView.gameState!.isFirstTurnOfGame) {
          card = activePlayer.hand.find((c) => c.id === 'spades-14') ?? card;
        } else if (activeView.gameState!.currentTrick.ledSuit) {
          const sameSuit = activePlayer.hand.find(
            (c) => c.suit === activeView.gameState!.currentTrick.ledSuit
          );
          if (sameSuit) card = sameSuit;
        }

        hostWs.messages.length = 0;
        guestWs.messages.length = 0;
        activeWs.send({ type: 'play_card', cardId: card.id });

        hostRoom = (await hostWs.waitFor('room_state')).room;
        guestRoom = (await guestWs.waitFor('room_state')).room;
        assertViewInvariants(hostRoom, hostSess.playerId, guestSess.playerId);
        assertViewInvariants(guestRoom, guestSess.playerId, hostSess.playerId);
      }

      assert.equal(hostRoom.status, 'finished');
      assert.equal(guestRoom.status, 'finished');
      assert.equal(hostRoom.gameState?.phase, 'finished');

      // Run a full online rematch flow
      hostWs.messages.length = 0;
      guestWs.messages.length = 0;
      hostWs.send({ type: 'rematch_request' });
      await guestWs.waitFor('room_state', (m) => m.room.rematch !== null);

      hostWs.messages.length = 0;
      guestWs.messages.length = 0;
      guestWs.send({ type: 'rematch_respond', accept: true });
      await hostWs.waitFor('room_state', (m) => m.room.rematch?.readyToStart === true);

      hostWs.messages.length = 0;
      guestWs.messages.length = 0;
      hostWs.send({ type: 'rematch_start' });
      const rematchHost = (await hostWs.waitFor('room_state', (m) => m.room.status === 'playing'))
        .room;
      const rematchGuest = (await guestWs.waitFor('room_state', (m) => m.room.status === 'playing'))
        .room;
      assertViewInvariants(rematchHost, hostSess.playerId, guestSess.playerId);
      assertViewInvariants(rematchGuest, guestSess.playerId, hostSess.playerId);
    } finally {
      await hostWs.close();
      await guestWs.close();
      runtime.dispose();
      wss.close();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});

describe('2-Player Online Exit / Removal & Guest Character Avatars', () => {
  it('in a 2-player online match, voluntary exit makes the exiting player lose and the remaining player win with zero card redistribution', () => {
    const { manager, notifications } = createTestManager({ botDelayMs: 5000 });
    try {
      const host = manager.createRoom({
        playerName: 'Alice',
        capacity: 2,
        visibility: 'private',
        turnTimerSeconds: 0,
        avatarId: 'surili',
      });
      assert.equal(host.ok, true);
      if (!host.ok) return;

      const guest = manager.joinRoom({
        roomCode: host.room.roomCode,
        playerName: 'Bob',
        avatarId: 'babloo-uncle',
      });
      assert.equal(guest.ok, true);
      if (!guest.ok) return;

      assert.equal(manager.startGame(host.room.roomCode, host.playerId).ok, true);
      const room = manager.getRoom(host.room.roomCode)!;
      const bobCardsBefore = room.gameState!.players.find((p) => p.id === guest.playerId)!.hand.length;

      // Between tricks (start of trick 1, 0 plays on table) -> Alice exits voluntarily
      const exitRes = manager.voluntaryExitInGame(room.roomCode, host.playerId);
      assert.equal(exitRes.ok, true);

      assert.equal(room.status, 'finished');
      assert.equal(room.gameState?.phase, 'finished');
      assert.equal(room.gameState?.donkeyPlayerId, host.playerId);
      assert.deepEqual(room.gameState?.finishOrder, [guest.playerId]);

      const bobView = manager.buildClientView(room, guest.playerId);
      const aliceState = bobView.gameState!.players.find((p) => p.id === host.playerId)!;
      const bobState = bobView.gameState!.players.find((p) => p.id === guest.playerId)!;
      assert.equal(aliceState.removed, true);
      assert.equal(aliceState.finished, false);
      assert.equal(bobState.finished, true);
      assert.equal(bobState.finishOrder, 1);
      assert.equal(bobState.cardCount, bobCardsBefore);
      assert.equal(bobView.gameState?.lastRedistribution?.cardsDistributedCount, 0);
      assert.ok(
        notifications.some((n) => /Alice exited the game and loses\. Bob wins!/i.test(n.message))
      );
      assert.equal(
        notifications.some((n) => /redistributed clockwise/i.test(n.message)),
        false
      );
    } finally {
      manager.disposeAll();
    }
  });

  it('in a 2-player online match, removal after 3 missed turns awards the win to the remaining player', () => {
    const { manager, notifications } = createTestManager();
    try {
      const host = manager.createRoom({
        playerName: 'Alice',
        capacity: 2,
        visibility: 'private',
        turnTimerSeconds: 10,
      });
      assert.equal(host.ok, true);
      if (!host.ok) return;

      const guest = manager.joinRoom({
        roomCode: host.room.roomCode,
        playerName: 'Bob',
      });
      assert.equal(guest.ok, true);
      if (!guest.ok) return;

      assert.equal(manager.startGame(host.room.roomCode, host.playerId).ok, true);
      const room = manager.getRoom(host.room.roomCode)!;
      const leaderId = room.gameState!.currentTurnPlayerId!;
      const otherId = leaderId === host.playerId ? guest.playerId : host.playerId;

      // Simulate leader already having 2 consecutive missed turns, then timing out on the 3rd
      const leaderPlayer = room.gameState!.players.find((p) => p.id === leaderId)!;
      leaderPlayer.consecutiveMissedTurns = 2;
      const otherCardsBefore = room.gameState!.players.find((p) => p.id === otherId)!.hand.length;

      manager.executeMissedTurnTimeout(room, leaderId);

      assert.equal(room.status, 'finished');
      assert.equal(room.gameState?.phase, 'finished');
      assert.equal(room.gameState?.donkeyPlayerId, leaderId);
      assert.deepEqual(room.gameState?.finishOrder, [otherId]);
      assert.equal(room.gameState?.players.find((p) => p.id === otherId)?.hand.length, otherCardsBefore);
      assert.equal(
        notifications.some((n) => /redistributed clockwise/i.test(n.message)),
        false
      );
    } finally {
      manager.disposeAll();
    }
  });

  it('assigns unique character avatars to hosts, guests, and bots, handles collisions, supports waiting-lobby updates, and preserves avatars across reconnect', () => {
    const { manager, notifications } = createTestManager();
    try {
      const host = manager.createRoom({
        playerName: 'HostOne',
        capacity: 4,
        visibility: 'private',
        avatarId: 'babloo-uncle',
      });
      assert.equal(host.ok, true);
      if (!host.ok) return;
      assert.equal(host.room.seats[0].avatarId, 'babloo-uncle');
      assert.equal(host.room.seats[0].botAvatarId, 'babloo-uncle');

      // Guest requests the exact same avatar -> auto-assigned an unused character + targeted notice
      const guestCollision = manager.joinRoom({
        roomCode: host.room.roomCode,
        playerName: 'GuestTwo',
        avatarId: 'babloo-uncle',
      });
      assert.equal(guestCollision.ok, true);
      if (!guestCollision.ok) return;
      const guest2Seat = host.room.seats.find((s) => s.playerId === guestCollision.playerId)!;
      assert.ok(guest2Seat.avatarId);
      assert.notEqual(guest2Seat.avatarId, 'babloo-uncle');
      assert.ok(
        notifications.some(
          (n) =>
            n.targetPlayerId === guestCollision.playerId && /already taken/i.test(n.message)
        )
      );

      // Guest with registered savedAvatarId takes precedence over guest avatarId
      const desiredSavedAvatar = guest2Seat.avatarId === 'wifi-baba' ? 'mishra-ji' : 'wifi-baba';
      const fallbackGuestAvatar = guest2Seat.avatarId === 'gappu' ? 'surili' : 'gappu';
      const guestSaved = manager.joinRoom({
        roomCode: host.room.roomCode,
        playerName: 'GuestThree',
        avatarId: fallbackGuestAvatar,
        savedAvatarId: desiredSavedAvatar,
      });
      assert.equal(guestSaved.ok, true);
      if (!guestSaved.ok) return;
      const guest3Seat = host.room.seats.find((s) => s.playerId === guestSaved.playerId)!;
      assert.equal(guest3Seat.avatarId, desiredSavedAvatar);

      // Add bot -> must not duplicate any human seat's character avatar
      assert.equal(manager.addBot(host.room.roomCode, host.playerId).ok, true);
      const allSeatAvatars = host.room.seats.map((s) => s.avatarId);
      assert.equal(new Set(allSeatAvatars).size, 4);

      // Waiting-lobby avatar update rejects taken avatar and succeeds on unused avatar
      const rejectTaken = manager.updateSeatAvatar(
        host.room.roomCode,
        guestCollision.playerId,
        'babloo-uncle'
      );
      assert.equal(rejectTaken.ok, false);

      const unusedCandidate = ['surili', 'chotu-chaiwala', 'rocky-raja', 'hasmukh-didi'].find(
        (id) => !allSeatAvatars.includes(id)
      )!;
      const updateOk = manager.updateSeatAvatar(
        host.room.roomCode,
        guestCollision.playerId,
        unusedCandidate
      );
      assert.equal(updateOk.ok, true);
      assert.equal(guest2Seat.avatarId, unusedCandidate);

      // Start game -> update_avatar is rejected mid-game and disconnect/reconnect preserves human avatars
      assert.equal(manager.startGame(host.room.roomCode, host.playerId).ok, true);
      assert.equal(
        manager.updateSeatAvatar(host.room.roomCode, guestCollision.playerId, 'mishra-ji').ok,
        false
      );

      manager.handleDisconnect(host.room.roomCode, guestCollision.playerId);
      const recon = manager.reconnectPlayer(host.room.roomCode, guestCollision.sessionToken);
      assert.equal(recon.ok, true);
      const viewAfter = manager.buildClientView(host.room, guestCollision.playerId);
      const guestPlayerAfter = viewAfter.gameState!.players.find(
        (p) => p.id === guestCollision.playerId
      )!;
      assert.equal(guestPlayerAfter.avatarId, unusedCandidate);
      assert.equal(guestPlayerAfter.botAvatarId, unusedCandidate);
      assert.equal(
        new Set(viewAfter.gameState!.players.map((p) => p.avatarId)).size,
        4,
        'All 4 players in active game retain distinct character avatars'
      );
    } finally {
      manager.disposeAll();
    }
  });
});

describe('Finish Game Behaviour for Safe Finishers & Private Room Protections', () => {
  it('auto-resolves remaining bots and completes the match when a safe-finished human clicks Finish Game with only bots left', () => {
    const completedRooms: string[] = [];
    const notifications: RoomNotification[] = [];
    const manager = new RoomManager(
      {
        onRoomUpdated: () => {},
        onNotification: (_room, note) => notifications.push(note),
        onRoomClosed: () => {},
        onMatchCompleted: (room) => completedRooms.push(room.roomCode),
      },
      { cleanupIntervalMs: 0, botDelayMs: 5000, trickSuccessDelayMs: 5000, trickFailDelayMs: 5000 }
    );

    try {
      const host = manager.createRoom({
        playerName: 'Asha',
        capacity: 3,
        visibility: 'private',
        turnTimerSeconds: 0,
      });
      assert.equal(host.ok, true);
      if (!host.ok) return;

      // Private room must NEVER appear in public room directory
      assert.equal(
        manager.getPublicRooms().some((r) => r.roomCode === host.room.roomCode),
        false
      );

      assert.equal(manager.addBot(host.room.roomCode, host.playerId).ok, true);
      assert.equal(manager.addBot(host.room.roomCode, host.playerId).ok, true);
      assert.equal(manager.startGame(host.room.roomCode, host.playerId).ok, true);

      const room = manager.getRoom(host.room.roomCode)!;
      const gs = room.gameState!;

      // Before securing a safe position, Finish Game MUST be rejected
      const blocked = manager.finishGameForSafePlayer(room.roomCode, host.playerId);
      assert.equal(blocked.ok, false);

      // Simulate Host having officially finished #1 safely with 0 cards while 2 bots remain active
      const hostPlayer = gs.players.find((p) => p.id === host.playerId)!;
      const bots = gs.players.filter((p) => p.type === 'bot');
      bots[0].hand.push(...hostPlayer.hand);
      hostPlayer.hand = [];
      hostPlayer.finished = true;
      hostPlayer.finishOrder = 1;
      gs.finishOrder = [host.playerId];
      gs.finishGroups = [[host.playerId]];
      gs.isFirstTurnOfGame = false;
      gs.currentTurnPlayerId = bots[0].id;
      gs.currentTrick = {
        trickNumber: 2,
        ledSuit: null,
        plays: [],
        expectedPlayerIds: bots.map((b) => b.id),
      };

      const finishRes = manager.finishGameForSafePlayer(room.roomCode, host.playerId);
      assert.equal(finishRes.ok, true, finishRes.ok ? '' : finishRes.error);
      if (!finishRes.ok) return;

      assert.equal(finishRes.mode, 'completed');
      assert.equal(finishRes.snapshot.matchStatus, 'completed');
      assert.equal(finishRes.snapshot.yourFinishOrder, 1);
      assert.ok(
        finishRes.snapshot.donkeySeatPlayerId &&
          finishRes.snapshot.donkeySeatPlayerId !== host.playerId,
        'One of the remaining bots must be declared Donkey'
      );
      assert.equal(room.status, 'finished');
      assert.equal(completedRooms.includes(room.roomCode), true);
    } finally {
      manager.disposeAll();
    }
  });

  it('detaches a safe-finished player gracefully when other humans remain, locks rank #1, emits zero abandonment wording, and lets remaining humans continue', () => {
    const departedSafeEvents: Array<{ roomCode: string; playerId: string; finishOrder: number }> =
      [];
    const notifications: RoomNotification[] = [];
    const manager = new RoomManager(
      {
        onRoomUpdated: () => {},
        onNotification: (_room, note) => notifications.push(note),
        onRoomClosed: () => {},
        onPlayerDepartedSafe: (room, playerId, finishOrder) =>
          departedSafeEvents.push({ roomCode: room.roomCode, playerId, finishOrder }),
      },
      { cleanupIntervalMs: 0, botDelayMs: 5000, trickSuccessDelayMs: 5000, trickFailDelayMs: 5000 }
    );

    try {
      const p1 = manager.createRoom({
        playerName: 'Asha',
        capacity: 3,
        visibility: 'private',
        turnTimerSeconds: 0,
      });
      assert.equal(p1.ok, true);
      if (!p1.ok) return;

      const p2 = manager.joinRoom({ roomCode: p1.room.roomCode, playerName: 'Dev' });
      const p3 = manager.joinRoom({ roomCode: p1.room.roomCode, playerName: 'Maya' });
      assert.equal(p2.ok && p3.ok, true);
      if (!p2.ok || !p3.ok) return;

      assert.equal(manager.startGame(p1.room.roomCode, p1.playerId).ok, true);
      const room = manager.getRoom(p1.room.roomCode)!;
      const gs = room.gameState!;

      // Mark P1 officially finished #1 safely while P2 & P3 continue
      const p1Game = gs.players.find((p) => p.id === p1.playerId)!;
      const p2Game = gs.players.find((p) => p.id === p2.playerId)!;
      p2Game.hand.push(...p1Game.hand);
      p1Game.hand = [];
      p1Game.finished = true;
      p1Game.finishOrder = 1;
      gs.finishOrder = [p1.playerId];
      gs.finishGroups = [[p1.playerId]];
      gs.isFirstTurnOfGame = false;
      gs.currentTurnPlayerId = p2.playerId;
      gs.currentTrick = {
        trickNumber: 2,
        ledSuit: null,
        plays: [],
        expectedPlayerIds: [p2.playerId, p3.playerId],
      };

      const notesBefore = notifications.length;
      const res = manager.finishGameForSafePlayer(room.roomCode, p1.playerId);
      assert.equal(res.ok, true, res.ok ? '' : res.error);
      if (!res.ok) return;

      assert.equal(res.mode, 'in_progress');
      assert.equal(res.snapshot.matchStatus, 'ongoing');
      assert.equal(res.snapshot.yourFinishOrder, 1);
      assert.equal(room.status, 'playing');
      assert.equal(room.departedSafePlayerIds.has(p1.playerId), true);
      assert.equal(departedSafeEvents.length, 1);
      assert.equal(departedSafeEvents[0].finishOrder, 1);

      // Must NEVER emit "Player Left", "User Exited", or "Left in Middle" messages
      const newNotes = notifications.slice(notesBefore);
      for (const n of newNotes) {
        assert.equal(/player left|user exited|left in middle|abandoned/i.test(n.message), false);
      }

      // Remaining players see P1 as finished #1 and departedSafe, NOT removed
      const p2View = manager.buildClientView(room, p2.playerId);
      const p1InView = p2View.gameState!.players.find((p) => p.id === p1.playerId)!;
      assert.equal(p1InView.finished, true);
      assert.equal(p1InView.finishOrder, 1);
      assert.equal(p1InView.removed, false);
      assert.equal(p1InView.departedSafe, true);

      // Remaining humans can continue playing their legal cards normally
      const p2Self = p2View.gameState!.players.find((p) => p.id === p2.playerId)!;
      const legalCard = p2Self.hand?.[0];
      assert.ok(legalCard);
      const playRes = manager.playCardAction(room.roomCode, p2.playerId, legalCard.id);
      assert.equal(playRes.ok, true);
    } finally {
      manager.disposeAll();
    }
  });

  it('ends a 4P online match immediately on final-two voluntary exit without confusing it with a prior safe Finish Game', () => {
    const completedMatches: Array<{
      roomCode: string;
      donkeyId: string | null;
      finishOrder: string[];
    }> = [];
    const manager = new RoomManager(
      {
        onRoomUpdated: () => {},
        onNotification: () => {},
        onRoomClosed: () => {},
        onMatchCompleted: (room) => {
          completedMatches.push({
            roomCode: room.roomCode,
            donkeyId: room.gameState?.donkeyPlayerId ?? null,
            finishOrder: [...(room.gameState?.finishOrder ?? [])],
          });
        },
      },
      { cleanupIntervalMs: 0, botDelayMs: 5000, trickSuccessDelayMs: 5000, trickFailDelayMs: 5000 }
    );

    try {
      const p1 = manager.createRoom({
        playerName: 'Asha',
        capacity: 4,
        visibility: 'private',
        turnTimerSeconds: 0,
      });
      assert.equal(p1.ok, true);
      if (!p1.ok) return;

      const p2 = manager.joinRoom({ roomCode: p1.room.roomCode, playerName: 'Dev' });
      const p3 = manager.joinRoom({ roomCode: p1.room.roomCode, playerName: 'Maya' });
      assert.equal(p2.ok && p3.ok, true);
      if (!p2.ok || !p3.ok) return;

      // Fill remaining seat with 1 AI bot and start 4P game (3 humans + 1 AI bot)
      assert.equal(manager.addBot(p1.room.roomCode, p1.playerId).ok, true);
      assert.equal(manager.startGame(p1.room.roomCode, p1.playerId).ok, true);
      const room = manager.getRoom(p1.room.roomCode)!;
      const gs = room.gameState!;
      const botPlayer = gs.players.find((p) => p.type === 'bot')!;
      assert.ok(botPlayer);

      // P1 finishes safely (#1) and clicks Finish Game -> must NOT end the game or forfeit
      const p1Game = gs.players.find((p) => p.id === p1.playerId)!;
      const p2Game = gs.players.find((p) => p.id === p2.playerId)!;
      const p3Game = gs.players.find((p) => p.id === p3.playerId)!;
      gs.removedCards.push(...p1Game.hand, ...botPlayer.hand);
      p1Game.hand = [];
      p1Game.finished = true;
      p1Game.finishOrder = 1;

      // Bot also finishes safely (#2), leaving exactly 2 active humans: P2 and P3
      botPlayer.hand = [];
      botPlayer.finished = true;
      botPlayer.finishOrder = 2;

      gs.finishOrder = [p1.playerId, botPlayer.id];
      gs.finishGroups = [[p1.playerId], [botPlayer.id]];
      gs.isFirstTurnOfGame = false;
      gs.currentTurnPlayerId = p2.playerId;
      gs.currentTrick = {
        trickNumber: 6,
        ledSuit: null,
        plays: [],
        expectedPlayerIds: [p2.playerId, p3.playerId],
      };

      const safeFinish = manager.finishGameForSafePlayer(room.roomCode, p1.playerId);
      assert.equal(safeFinish.ok, true);
      if (!safeFinish.ok) return;
      assert.equal(safeFinish.mode, 'in_progress');
      assert.equal(room.status, 'playing');
      assert.equal(completedMatches.length, 0);

      // Now P2 voluntarily exits while competing as one of the final 2 active players
      const exitRes = manager.voluntaryExitInGame(room.roomCode, p2.playerId);
      assert.equal(exitRes.ok, true);
      if (!exitRes.ok) return;

      assert.equal(room.status, 'finished');
      const finalGs = room.gameState!;
      assert.equal(finalGs.phase, 'finished');
      assert.equal(finalGs.donkeyPlayerId, p2.playerId);
      const p1Final = finalGs.players.find((p) => p.id === p1.playerId)!;
      const botFinal = finalGs.players.find((p) => p.id === botPlayer.id)!;
      const p2Final = finalGs.players.find((p) => p.id === p2.playerId)!;
      const p3Final = finalGs.players.find((p) => p.id === p3.playerId)!;
      assert.equal(p1Final.finishOrder, 1);
      assert.equal(p1Final.removed, false);
      assert.equal(botFinal.finishOrder, 2);
      assert.equal(p3Final.finished, true);
      assert.equal(p3Final.finishOrder, 3);
      assert.equal(p2Final.removed, true);
      assert.equal(p2Final.finishOrder, null);

      assert.equal(completedMatches.length, 1);
      assert.equal(completedMatches[0].donkeyId, p2.playerId);
      assert.deepEqual(completedMatches[0].finishOrder, [p1.playerId, botPlayer.id, p3.playerId]);

      // Multiplayer view for remaining human P3 reflects synchronized finished state and ranks
      const p3View = manager.buildClientView(room, p3.playerId);
      assert.equal(p3View.status, 'finished');
      assert.equal(p3View.gameState?.phase, 'finished');
      assert.equal(p3View.gameState?.donkeyPlayerId, p2.playerId);
      const p3InView = p3View.gameState!.players.find((p) => p.id === p3.playerId)!;
      const p1InView = p3View.gameState!.players.find((p) => p.id === p1.playerId)!;
      const p2InView = p3View.gameState!.players.find((p) => p.id === p2.playerId)!;
      assert.equal(p1InView.finishOrder, 1);
      assert.equal(p1InView.departedSafe, true);
      assert.equal(p3InView.finishOrder, 3);
      assert.equal(p2InView.removed, true);
      assert.equal(p2InView.finishOrder, null);
    } finally {
      manager.disposeAll();
    }
  });

  it('completes and records a 3P human-vs-bots online match when the sole human exits with 1 bot remaining', () => {
    const completedMatches: Array<{
      roomCode: string;
      donkeyId: string | null;
      finishOrder: string[];
    }> = [];
    const closedRooms: Array<{ roomCode: string; reason: string }> = [];
    const manager = new RoomManager(
      {
        onRoomUpdated: () => {},
        onNotification: () => {},
        onRoomClosed: (roomCode, reason) => closedRooms.push({ roomCode, reason }),
        onMatchCompleted: (room) => {
          completedMatches.push({
            roomCode: room.roomCode,
            donkeyId: room.gameState?.donkeyPlayerId ?? null,
            finishOrder: [...(room.gameState?.finishOrder ?? [])],
          });
        },
      },
      { cleanupIntervalMs: 0, botDelayMs: 5000, trickSuccessDelayMs: 5000, trickFailDelayMs: 5000 }
    );

    try {
      const host = manager.createRoom({
        playerName: 'SoloHuman',
        capacity: 3,
        visibility: 'private',
        turnTimerSeconds: 0,
      });
      assert.equal(host.ok, true);
      if (!host.ok) return;

      assert.equal(manager.addBot(host.room.roomCode, host.playerId).ok, true);
      assert.equal(manager.addBot(host.room.roomCode, host.playerId).ok, true);
      assert.equal(manager.startGame(host.room.roomCode, host.playerId).ok, true);
      const room = manager.getRoom(host.room.roomCode)!;
      const gs = room.gameState!;
      const bots = gs.players.filter((p) => p.type === 'bot');
      assert.equal(bots.length, 2);

      // Bot 1 finished #1 safely; SoloHuman and Bot 2 remain active
      gs.removedCards.push(...bots[0].hand);
      bots[0].hand = [];
      bots[0].finished = true;
      bots[0].finishOrder = 1;
      gs.finishOrder = [bots[0].id];
      gs.finishGroups = [[bots[0].id]];
      gs.isFirstTurnOfGame = false;
      gs.currentTurnPlayerId = host.playerId;
      gs.currentTrick = {
        trickNumber: 4,
        ledSuit: null,
        plays: [],
        expectedPlayerIds: [host.playerId, bots[1].id],
      };

      const exitRes = manager.voluntaryExitInGame(room.roomCode, host.playerId);
      assert.equal(exitRes.ok, true);

      assert.equal(completedMatches.length, 1, 'Match completion must be recorded before closing room');
      assert.equal(completedMatches[0].donkeyId, host.playerId);
      assert.deepEqual(completedMatches[0].finishOrder, [bots[0].id, bots[1].id]);
      assert.equal(closedRooms.length, 1);
    } finally {
      manager.disposeAll();
    }
  });
});

// ============================================================================
// ANDROID WAITING-LOBBY HOST-DISCONNECT GRACE PERIOD (20s DEFAULT)
// ============================================================================

describe('Android Waiting-Lobby Host-Disconnect Grace Period', () => {
  it('defaults to 20 seconds and prevents AI Room Host takeover and auto-start while host is within the grace window', async () => {
    assert.equal(DEFAULT_WAITING_HOST_DISCONNECT_GRACE_MS, 20_000);

    const { manager, notifications } = createTestManager({
      waitingHostDisconnectGraceMs: 100,
      aiAutoStartDelayMs: 25,
    });
    activeManager = manager;

    const host = manager.createRoom({
      playerName: 'AndroidHost',
      capacity: 2,
      visibility: 'private',
    });
    assert.equal(host.ok, true);
    if (!host.ok) return;

    // Host temporarily disconnects (e.g., backgrounded app while sharing private invite link)
    manager.handleDisconnect(host.room.roomCode, host.playerId);

    assert.equal(host.room.aiHostActive, false, 'AI Room Host must NOT activate during grace window');
    assert.equal(host.room.hostPlayerId, host.playerId, 'Original host stays assigned during grace window');
    assert.equal(host.room.suspendedHostId, null);
    assert.ok(host.room.hostGraceExpiresAt !== null && host.room.hostGraceExpiresAt > Date.now());
    assert.notEqual(host.room.hostGraceTimer, undefined);
    assert.ok(
      notifications.some((n) => /Host AndroidHost is reconnecting/i.test(n.message)),
      'Should emit reconnecting status rather than immediate host-disconnected takeover'
    );

    // Invited friend joins and fills all seats while host is still inside the grace period
    const guest = manager.joinRoom({
      roomCode: host.room.roomCode,
      playerName: 'InvitedFriend',
      inviteToken: host.room.inviteToken,
    });
    assert.equal(guest.ok, true);
    if (!guest.ok) return;

    const guestView = manager.buildClientView(host.room, guest.playerId);
    assert.equal(guestView.aiHostActive, false);
    assert.equal(guestView.hostPlayerId, host.playerId);
    assert.ok(guestView.hostGraceExpiresAt !== null);

    // Wait longer than aiAutoStartDelayMs (25ms), still inside grace (100ms) -> MUST NOT auto-start
    await new Promise((r) => setTimeout(r, 50));
    assert.equal(host.room.status, 'waiting');
    assert.equal(host.room.aiHostActive, false);
    assert.equal(host.room.aiStartTimer, undefined);
  });

  it('cancels the grace period immediately when the original authenticated host reconnects and never triggers delayed AI takeover', async () => {
    const { manager, notifications } = createTestManager({
      waitingHostDisconnectGraceMs: 70,
      aiAutoStartDelayMs: 25,
    });
    activeManager = manager;

    const host = manager.createRoom({
      playerName: 'Host',
      capacity: 2,
      visibility: 'private',
    });
    assert.equal(host.ok, true);
    if (!host.ok) return;

    const guest = manager.joinRoom({
      roomCode: host.room.roomCode,
      playerName: 'Guest',
      inviteToken: host.room.inviteToken,
    });
    assert.equal(guest.ok, true);
    if (!guest.ok) return;

    manager.handleDisconnect(host.room.roomCode, host.playerId);
    assert.notEqual(host.room.hostGraceTimer, undefined);
    assert.ok(host.room.hostGraceExpiresAt !== null);

    // Original host reconnects with valid authenticated sessionToken before grace expires
    const rec = manager.reconnectPlayer(host.room.roomCode, host.sessionToken);
    assert.equal(rec.ok, true);
    assert.equal(host.room.hostGraceTimer, undefined);
    assert.equal(host.room.hostGraceExpiresAt, null);
    assert.equal(host.room.hostPlayerId, host.playerId);
    assert.equal(host.room.aiHostActive, false);
    assert.ok(
      notifications.some((n) => /Your host seat stayed active/i.test(n.message))
    );

    // Wait well past both original grace window and aiAutoStartDelayMs -> room stays waiting under human host
    await new Promise((r) => setTimeout(r, 120));
    assert.equal(host.room.status, 'waiting');
    assert.equal(host.room.hostPlayerId, host.playerId);
    assert.equal(host.room.aiHostActive, false);
  });

  it('ensures only the original authenticated host can cancel grace or reclaim ownership and blocks host mutations while disconnected', async () => {
    const { manager } = createTestManager({
      waitingHostDisconnectGraceMs: 90,
      aiAutoStartDelayMs: 30,
    });
    activeManager = manager;

    const host = manager.createRoom({
      playerName: 'RealHost',
      capacity: 3,
      visibility: 'private',
    });
    assert.equal(host.ok, true);
    if (!host.ok) return;

    const guest = manager.joinRoom({
      roomCode: host.room.roomCode,
      playerName: 'Guest',
      inviteToken: host.room.inviteToken,
    });
    assert.equal(guest.ok, true);
    if (!guest.ok) return;

    const code = host.room.roomCode;
    manager.handleDisconnect(code, host.playerId);
    const initialGraceExpiresAt = host.room.hostGraceExpiresAt;
    assert.ok(initialGraceExpiresAt !== null);

    // 1) Guest disconnecting and reconnecting MUST NOT cancel host's grace timer or claim host ownership
    manager.handleDisconnect(code, guest.playerId);
    const guestRec = manager.reconnectPlayer(code, guest.sessionToken);
    assert.equal(guestRec.ok, true);
    assert.equal(host.room.hostPlayerId, host.playerId);
    assert.equal(host.room.hostGraceExpiresAt, initialGraceExpiresAt);
    assert.notEqual(host.room.hostGraceTimer, undefined);

    // 2) Invalid session token MUST NOT cancel grace or authenticate as host
    const forged = manager.reconnectPlayer(code, 'forged_token_invalid');
    assert.equal(forged.ok, false);
    assert.equal(host.room.hostGraceExpiresAt, initialGraceExpiresAt);

    // 3) Neither guest nor disconnected host can mutate the lobby during grace
    assert.equal(manager.addBot(code, guest.playerId).ok, false);
    assert.equal(manager.updateTurnTimer(code, guest.playerId, 30).ok, false);
    assert.equal(manager.addBot(code, host.playerId).ok, false);
    assert.equal(manager.cancelRoom(code, host.playerId).ok, false);

    // 4) After grace expires with host still gone, AI Room Host takes over cleanly
    await new Promise((r) => setTimeout(r, 120));
    assert.equal(host.room.aiHostActive, true);
    assert.equal(host.room.hostPlayerId, null);
    assert.equal(host.room.suspendedHostId, host.playerId);
    assert.equal(host.room.hostGraceExpiresAt, null);

    // Guest reconnecting after expiry STILL cannot claim host ownership
    manager.handleDisconnect(code, guest.playerId);
    assert.equal(manager.reconnectPlayer(code, guest.sessionToken).ok, true);
    assert.equal(host.room.aiHostActive, true);
    assert.equal(host.room.hostPlayerId, null);
  });

  it('handles rapid disconnect/reconnect flaps and duplicate disconnects safely without duplicate timers or premature takeover', async () => {
    const { manager } = createTestManager({
      waitingHostDisconnectGraceMs: 80,
      aiAutoStartDelayMs: 30,
    });
    activeManager = manager;

    const host = manager.createRoom({
      playerName: 'FlappyHost',
      capacity: 2,
      visibility: 'private',
    });
    assert.equal(host.ok, true);
    if (!host.ok) return;

    const guest = manager.joinRoom({
      roomCode: host.room.roomCode,
      playerName: 'Buddy',
      inviteToken: host.room.inviteToken,
    });
    assert.equal(guest.ok, true);
    if (!guest.ok) return;

    const code = host.room.roomCode;

    // Flap 1 + duplicate disconnect call
    manager.handleDisconnect(code, host.playerId);
    const timer1 = host.room.hostGraceTimer;
    manager.handleDisconnect(code, host.playerId); // Already disconnected -> no-op
    assert.equal(host.room.hostGraceTimer, timer1);

    await new Promise((r) => setTimeout(r, 45));
    // Reconnect before timer1 expires -> cancels timer1
    assert.equal(manager.reconnectPlayer(code, host.sessionToken).ok, true);
    assert.equal(host.room.hostGraceTimer, undefined);

    // Flap 2 starts a fresh 80ms timer; wait 55ms (past timer1's original expiry, inside timer2)
    manager.handleDisconnect(code, host.playerId);
    await new Promise((r) => setTimeout(r, 55));
    assert.equal(
      host.room.aiHostActive,
      false,
      'Stale timer from first disconnect must never prematurely trigger AI takeover'
    );
    assert.equal(host.room.hostPlayerId, host.playerId);

    // Reconnect before timer2 expires -> room stays completely under human host
    assert.equal(manager.reconnectPlayer(code, host.sessionToken).ok, true);
    await new Promise((r) => setTimeout(r, 60));
    assert.equal(host.room.aiHostActive, false);
    assert.equal(host.room.hostPlayerId, host.playerId);
    assert.equal(host.room.status, 'waiting');
  });

  it('transitions abandoned waiting rooms to AI Room Host after grace expires and auto-starts when full with connected humans', async () => {
    const { manager } = createTestManager({
      waitingHostDisconnectGraceMs: 55,
      aiAutoStartDelayMs: 35,
    });
    activeManager = manager;

    const host = manager.createRoom({
      playerName: 'AbandonedHost',
      capacity: 2,
      visibility: 'private',
    });
    assert.equal(host.ok, true);
    if (!host.ok) return;

    const guest = manager.joinRoom({
      roomCode: host.room.roomCode,
      playerName: 'WaitingGuest',
      inviteToken: host.room.inviteToken,
    });
    assert.equal(guest.ok, true);
    if (!guest.ok) return;

    // Host drops and never returns
    manager.handleDisconnect(host.room.roomCode, host.playerId);
    assert.equal(host.room.aiHostActive, false);

    // Wait just past grace (55ms) but before auto-start finishes (+35ms) -> AI Room Host active & auto-start armed
    await new Promise((r) => setTimeout(r, 70));
    assert.equal(host.room.aiHostActive, true);
    assert.equal(host.room.suspendedHostId, host.playerId);
    assert.equal(host.room.hostPlayerId, null);
    assert.equal(host.room.hostGraceExpiresAt, null);

    // Wait past auto-start delay -> abandoned full room starts cleanly!
    await new Promise((r) => setTimeout(r, 55));
    assert.equal(host.room.status, 'playing');
    assert.ok(host.room.gameState !== null);
  });

  it('keeps voluntary host leave, in-game disconnect, and finished-room host disconnect immediate without grace delay', () => {
    const { manager } = createTestManager({
      waitingHostDisconnectGraceMs: 20_000,
      botDelayMs: 5000,
    });
    activeManager = manager;

    // 1) Voluntary leaveRoom during waiting lobby immediately hands over to AI Room Host (even if grace was active)
    const waitingRoom = manager.createRoom({
      playerName: 'LeavingHost',
      capacity: 2,
      visibility: 'private',
    });
    assert.equal(waitingRoom.ok, true);
    if (!waitingRoom.ok) return;
    assert.equal(
      manager.joinRoom({
        roomCode: waitingRoom.room.roomCode,
        playerName: 'Stayer',
        inviteToken: waitingRoom.room.inviteToken,
      }).ok,
      true
    );
    manager.handleDisconnect(waitingRoom.room.roomCode, waitingRoom.playerId);
    assert.notEqual(waitingRoom.room.hostGraceTimer, undefined);
    assert.equal(manager.leaveRoom(waitingRoom.room.roomCode, waitingRoom.playerId).ok, true);
    assert.equal(waitingRoom.room.hostGraceTimer, undefined);
    assert.equal(waitingRoom.room.hostGraceExpiresAt, null);
    assert.equal(waitingRoom.room.aiHostActive, true);
    assert.equal(waitingRoom.room.suspendedHostId, null);

    // 2) In-game (playing) host disconnect remains immediate (unchanged behavior)
    const playingRoom = manager.createRoom({
      playerName: 'GameHost',
      capacity: 2,
      visibility: 'private',
    });
    assert.equal(playingRoom.ok, true);
    if (!playingRoom.ok) return;
    assert.equal(manager.addBot(playingRoom.room.roomCode, playingRoom.playerId).ok, true);
    assert.equal(manager.startGame(playingRoom.room.roomCode, playingRoom.playerId).ok, true);
    manager.handleDisconnect(playingRoom.room.roomCode, playingRoom.playerId);
    assert.equal(playingRoom.room.aiHostActive, true);
    assert.equal(playingRoom.room.hostGraceTimer, undefined);

    // 3) Completed-game (finished) host disconnect remains immediate (unchanged behavior)
    const finishedRoom = manager.createRoom({
      playerName: 'FinishedHost',
      capacity: 2,
      visibility: 'private',
    });
    assert.equal(finishedRoom.ok, true);
    if (!finishedRoom.ok) return;
    assert.equal(
      manager.joinRoom({
        roomCode: finishedRoom.room.roomCode,
        playerName: 'FinishedGuest',
        inviteToken: finishedRoom.room.inviteToken,
      }).ok,
      true
    );
    assert.equal(manager.startGame(finishedRoom.room.roomCode, finishedRoom.playerId).ok, true);
    finishedRoom.room.status = 'finished';
    finishedRoom.room.gameState!.phase = 'finished';
    manager.handleDisconnect(finishedRoom.room.roomCode, finishedRoom.playerId);
    assert.equal(finishedRoom.room.aiHostActive, true);
    assert.equal(finishedRoom.room.hostGraceTimer, undefined);
  });
});

describe('Direct "Make Host" Immediate Ownership Transfer & Real-Time Permissions', () => {
  let activeManager: RoomManager | null = null;

  afterEach(() => {
    activeManager?.disposeAll();
    activeManager = null;
  });

  it('transfers host immediately to a connected human player, strips previous host permissions, and enforces host-only authorization', () => {
    const { manager, notifications } = createTestManager();
    activeManager = manager;

    const created = manager.createRoom({
      playerName: 'HostA',
      capacity: 4,
      visibility: 'private',
    });
    assert.equal(created.ok, true);
    if (!created.ok) return;
    const code = created.room.roomCode;

    const p2 = manager.joinRoom({
      roomCode: code,
      playerName: 'PlayerB',
      inviteToken: created.room.inviteToken,
    });
    assert.equal(p2.ok, true);
    if (!p2.ok) return;

    const p3 = manager.joinRoom({
      roomCode: code,
      playerName: 'PlayerC',
      inviteToken: created.room.inviteToken,
    });
    assert.equal(p3.ok, true);
    if (!p3.ok) return;

    const botAdded = manager.addBot(code, created.playerId);
    assert.equal(botAdded.ok, true);
    const botSeat = created.room.seats.find((s) => s.type === 'bot');
    assert.ok(botSeat);

    // Non-host cannot use Make Host
    const nonHostAttempt = manager.transferHost(code, p2.playerId, p3.playerId);
    assert.equal(nonHostAttempt.ok, false);

    // Host cannot transfer to self or bot
    assert.equal(manager.transferHost(code, created.playerId, created.playerId).ok, false);
    assert.equal(manager.transferHost(code, created.playerId, botSeat!.playerId).ok, false);

    // Host cannot transfer to a disconnected human player
    manager.handleDisconnect(code, p3.playerId);
    assert.equal(manager.transferHost(code, created.playerId, p3.playerId).ok, false);

    // Host transfers ownership immediately to connected PlayerB
    const transferred = manager.transferHost(code, created.playerId, p2.playerId);
    assert.equal(transferred.ok, true);
    if (!transferred.ok) return;
    assert.equal(transferred.newHostPlayerId, p2.playerId);
    assert.equal(transferred.previousHostPlayerId, created.playerId);
    assert.equal(created.room.hostPlayerId, p2.playerId);
    assert.equal(created.room.aiHostActive, false);
    assert.equal(created.room.suspendedHostId, null);
    assert.equal(created.room.pendingHostTransfer, null);
    assert.ok(notifications.some((n) => n.message === 'PlayerB is now the room host.'));

    // Previous host is now a normal player and blocked from host-only actions
    assert.equal(manager.updateTurnTimer(code, created.playerId, 10).ok, false);
    assert.equal(manager.transferHost(code, created.playerId, p2.playerId).ok, false);
    assert.equal(manager.cancelRoom(code, created.playerId).ok, false);

    // New host (PlayerB) immediately holds full host permissions
    assert.equal(manager.updateTurnTimer(code, p2.playerId, 10).ok, true);
    assert.equal(created.room.turnTimerSeconds, 10);

    // New host can also transfer ownership back to HostA
    const transferredBack = manager.transferHost(code, p2.playerId, created.playerId);
    assert.equal(transferredBack.ok, true);
    assert.equal(created.room.hostPlayerId, created.playerId);
  });

  it('preserves waiting-lobby grace period, automatic AI takeover, and reconnect restoration for the new host while keeping previous host a normal player', async () => {
    const { manager, notifications } = createTestManager({
      waitingHostDisconnectGraceMs: 70,
    });
    activeManager = manager;

    const created = manager.createRoom({
      playerName: 'OriginalHost',
      capacity: 3,
      visibility: 'private',
    });
    assert.equal(created.ok, true);
    if (!created.ok) return;
    const code = created.room.roomCode;

    const p2 = manager.joinRoom({
      roomCode: code,
      playerName: 'NewHost',
      inviteToken: created.room.inviteToken,
    });
    assert.equal(p2.ok, true);
    if (!p2.ok) return;

    // Transfer host immediately to Player 2
    assert.equal(manager.transferHost(code, created.playerId, p2.playerId).ok, true);
    assert.equal(created.room.hostPlayerId, p2.playerId);

    // Previous host disconnects & reconnects -> stays a normal player, never triggers grace or AI takeover
    manager.handleDisconnect(code, created.playerId);
    assert.equal(created.room.hostPlayerId, p2.playerId);
    assert.equal(created.room.aiHostActive, false);
    assert.equal(created.room.hostGraceTimer, undefined);
    assert.equal(manager.reconnectPlayer(code, created.sessionToken).ok, true);
    assert.equal(created.room.hostPlayerId, p2.playerId);

    // New host disconnects unexpectedly -> existing grace period protects them first
    manager.handleDisconnect(code, p2.playerId);
    assert.equal(created.room.aiHostActive, false);
    assert.equal(created.room.hostPlayerId, p2.playerId);
    assert.notEqual(created.room.hostGraceTimer, undefined);

    // After grace expires -> automatic AI Room Host takes over and suspends NewHost
    await new Promise((r) => setTimeout(r, 110));
    assert.equal(created.room.aiHostActive, true);
    assert.equal(created.room.hostPlayerId, null);
    assert.equal(created.room.suspendedHostId, p2.playerId);

    // NewHost cannot transfer while disconnected; once reconnected, NewHost automatically reclaims host
    const reconnected = manager.reconnectPlayer(code, p2.sessionToken);
    assert.equal(reconnected.ok, true);
    assert.equal(created.room.hostPlayerId, p2.playerId);
    assert.equal(created.room.aiHostActive, false);
    assert.equal(created.room.suspendedHostId, null);
    assert.ok(
      notifications.some((n) => n.message === "You're back! Host ownership has been restored to you.")
    );
  });

  it('broadcasts immediate transfer_host over WebSockets to all clients and updates live lobby and rematch host controls in real time', async () => {
    const runtime = createMultiplayerRuntime({
      roomManagerOptions: { cleanupIntervalMs: 0, botDelayMs: 5000 },
      heartbeatIntervalMs: 0,
    });
    const server = http.createServer();
    const wss = new WebSocketServer({ server, path: '/ws' });
    runtime.attach(wss);

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address();
    assert.ok(addr && typeof addr !== 'string');
    const wsUrl = `ws://127.0.0.1:${addr.port}/ws`;

    const hostWs = await openWsClient(wsUrl);
    const p2Ws = await openWsClient(wsUrl);
    const p3Ws = await openWsClient(wsUrl);
    try {
      hostWs.send({
        type: 'create_room',
        playerName: 'HostA',
        capacity: 3,
        visibility: 'private',
      });
      const hostSess = await hostWs.waitFor('session_established');
      const initialState = await hostWs.waitFor('room_state');
      const code = hostSess.roomCode;
      const inviteToken = initialState.room.inviteToken ?? undefined;

      p2Ws.send({ type: 'join_room', roomCode: code, playerName: 'PlayerB', inviteToken });
      const p2Sess = await p2Ws.waitFor('session_established');
      await p2Ws.waitFor('room_state');

      p3Ws.send({ type: 'join_room', roomCode: code, playerName: 'PlayerC', inviteToken });
      const p3Sess = await p3Ws.waitFor('session_established');
      await p3Ws.waitFor('room_state');

      // Non-host attempt over WebSocket is rejected cleanly
      p2Ws.send({ type: 'transfer_host', targetPlayerId: p3Sess.playerId });
      const denied = await p2Ws.waitFor('error', (m) =>
        /only the current connected host/i.test(m.message)
      );
      assert.ok(denied);

      // Host transfers ownership immediately to PlayerB over WebSocket
      hostWs.send({ type: 'transfer_host', targetPlayerId: p2Sess.playerId });

      // All three clients receive updated room_state with PlayerB as host immediately
      const [hostView, p2View, p3View] = await Promise.all([
        hostWs.waitFor('room_state', (m) => m.room.hostPlayerId === p2Sess.playerId),
        p2Ws.waitFor('room_state', (m) => m.room.hostPlayerId === p2Sess.playerId),
        p3Ws.waitFor('room_state', (m) => m.room.hostPlayerId === p2Sess.playerId),
      ]);
      assert.equal(hostView.room.hostPlayerId, p2Sess.playerId);
      assert.equal(p2View.room.hostPlayerId, p2Sess.playerId);
      assert.equal(p3View.room.hostPlayerId, p2Sess.playerId);

      // Former host is rejected on host-only action; new host succeeds immediately
      hostWs.send({ type: 'update_turn_timer', turnTimerSeconds: 30 });
      const formerErr = await hostWs.waitFor('error', (m) => /only the host/i.test(m.message));
      assert.ok(formerErr);

      p2Ws.send({ type: 'update_turn_timer', turnTimerSeconds: 15 });
      const syncedTimer = await p3Ws.waitFor(
        'room_state',
        (m) => m.room.turnTimerSeconds === 15 && m.room.hostPlayerId === p2Sess.playerId
      );
      assert.equal(syncedTimer.room.turnTimerSeconds, 15);

      // New host starts game, finishes it, then transfers host to PlayerC on results screen -> PlayerC initiates rematch
      p2Ws.send({ type: 'start_game' });
      await p2Ws.waitFor('room_state', (m) => m.room.status === 'playing');
      const liveRoom = runtime.roomManager.getRoom(code)!;
      liveRoom.status = 'finished';
      liveRoom.gameState!.phase = 'finished';

      p2Ws.send({ type: 'transfer_host', targetPlayerId: p3Sess.playerId });
      await p3Ws.waitFor('room_state', (m) => m.room.hostPlayerId === p3Sess.playerId);

      p3Ws.send({ type: 'rematch_request' });
      const rematchView = await hostWs.waitFor(
        'room_state',
        (m) => m.room.rematch?.initiatedBy === p3Sess.playerId
      );
      assert.equal(rematchView.room.rematch?.initiatedBy, p3Sess.playerId);
    } finally {
      hostWs.close();
      p2Ws.close();
      p3Ws.close();
      runtime.dispose();
      wss.close();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});

describe('Rematch Seat Preservation, Home Navigation & Rejoin (2–6 Players)', () => {
  it('3-player rematch: one player clicks Home on results, seat & capacity are preserved, rematch is blocked until they return and reclaim their exact seat', async () => {
    const runtime = createMultiplayerRuntime({
      roomManagerOptions: { cleanupIntervalMs: 0, botDelayMs: 5000, rematchTimeoutMs: 15_000 },
      heartbeatIntervalMs: 0,
    });
    const server = http.createServer();
    const wss = new WebSocketServer({ server, path: '/ws' });
    runtime.attach(wss);

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address();
    assert.ok(addr && typeof addr !== 'string');
    const wsUrl = `ws://127.0.0.1:${addr.port}/ws`;

    const c1 = await openWsClient(wsUrl);
    const c2 = await openWsClient(wsUrl);
    const c3 = await openWsClient(wsUrl);
    let c3Return: WsTestClient | null = null;

    try {
      c1.send({
        type: 'create_room',
        playerName: 'HostA',
        capacity: 3,
        visibility: 'private',
        turnTimerSeconds: 0,
      });
      const s1 = await c1.waitFor('session_established');
      await c1.waitFor('room_state');

      c2.send({ type: 'join_room', roomCode: s1.roomCode, playerName: 'PlayerB' });
      const s2 = await c2.waitFor('session_established');
      await c2.waitFor('room_state');

      c3.send({ type: 'join_room', roomCode: s1.roomCode, playerName: 'PlayerC' });
      const s3 = await c3.waitFor('session_established');
      await c3.waitFor('room_state');

      c1.send({ type: 'start_game' });
      await c1.waitFor('room_state', (m) => m.room.status === 'playing');
      const liveRoom = runtime.roomManager.getRoom(s1.roomCode)!;
      liveRoom.status = 'finished';
      liveRoom.gameState!.phase = 'finished';

      // Host initiates rematch and PlayerB accepts
      c1.send({ type: 'rematch_request' });
      await c2.waitFor('room_state', (m) => Boolean(m.room.rematch));
      c2.send({ type: 'rematch_respond', accept: true });
      await c1.waitFor('room_state', (m) => m.room.rematch?.votes[s2.playerId] === 'accepted');

      // PlayerC accidentally clicks Home (sends navigate_home)
      c3.send({ type: 'navigate_home' });
      const navAck = await c3.waitFor('navigated_home');
      assert.equal(navAck.roomCode, s1.roomCode);
      assert.equal(navAck.capacity, 3);
      assert.equal(navAck.seatCount, 3);
      assert.equal(navAck.rematchActive, true);

      // Host & PlayerB see capacity preserved at 3, PlayerC marked away_home / waiting_rejoin, and their own votes preserved
      const awayView = await c1.waitFor(
        'room_state',
        (m) =>
          m.room.seats.find((s) => s.playerId === s3.playerId)?.presence === 'away_home' &&
          m.room.rematch?.votes[s3.playerId] === 'waiting_rejoin'
      );
      assert.equal(awayView.room.capacity, 3);
      assert.equal(awayView.room.seats.length, 3);
      assert.equal(awayView.room.rematch?.votes[s1.playerId], 'accepted');
      assert.equal(awayView.room.rematch?.votes[s2.playerId], 'accepted');
      assert.equal(awayView.room.rematch?.readyToStart, false);

      // Server rejects rematch_start while PlayerC is away
      c1.send({ type: 'rematch_start' });
      const blocked = await c1.waitFor('error');
      assert.match(blocked.message, /waiting for playerc to rejoin/i);
      assert.equal(liveRoom.status, 'finished');
      assert.equal(liveRoom.capacity, 3);

      // Home screen Rejoin Room lookup confirms valid seat for PlayerC via sessionToken
      const rejoinSummary = runtime.roomManager.getRejoinableRoomSummary(s1.roomCode, s3.sessionToken);
      assert.equal(rejoinSummary.valid, true);
      if (!rejoinSummary.valid) return;
      assert.equal(rejoinSummary.roomCode, s1.roomCode);
      assert.equal(rejoinSummary.capacity, 3);
      assert.equal(rejoinSummary.seatCount, 3);
      assert.equal(rejoinSummary.playerId, s3.playerId);

      // PlayerC clicks Rejoin Room using existing authenticated sessionToken
      c3Return = await openWsClient(wsUrl);
      c3Return.send({
        type: 'reconnect',
        roomCode: s1.roomCode,
        sessionToken: s3.sessionToken,
      });
      const rejoinedState = await c3Return.waitFor(
        'room_state',
        (m) => m.room.seats.find((s) => s.playerId === s3.playerId)?.presence === 'active'
      );
      assert.equal(rejoinedState.room.seats[2].playerId, s3.playerId);
      assert.equal(rejoinedState.room.capacity, 3);
      assert.equal(rejoinedState.room.rematch?.votes[s3.playerId], 'pending');
      assert.equal(rejoinedState.room.rematch?.votes[s1.playerId], 'accepted');
      assert.equal(rejoinedState.room.rematch?.votes[s2.playerId], 'accepted');

      // PlayerC accepts rematch -> all 3 seats ready -> Host starts full 3-player rematch!
      c3Return.send({ type: 'rematch_respond', accept: true });
      const readyState = await c1.waitFor('room_state', (m) => m.room.rematch?.readyToStart === true);
      const preRematchVersion = readyState.room.stateVersion ?? 0;

      c1.send({ type: 'rematch_start' });
      const [hGame, p2Game, p3Game] = await Promise.all([
        c1.waitFor(
          'room_state',
          (m) => m.room.status === 'playing' && (m.room.stateVersion ?? 0) > preRematchVersion
        ),
        c2.waitFor(
          'room_state',
          (m) => m.room.status === 'playing' && (m.room.stateVersion ?? 0) > preRematchVersion
        ),
        c3Return.waitFor(
          'room_state',
          (m) => m.room.status === 'playing' && (m.room.stateVersion ?? 0) > preRematchVersion
        ),
      ]);
      assert.equal(hGame.room.capacity, 3);
      assert.equal(hGame.room.seats.length, 3);
      assert.equal(p2Game.room.seats.length, 3);
      assert.equal(p3Game.room.seats.length, 3);
      assert.ok(p3Game.room.seats.some((s) => s.playerId === s3.playerId));
      assert.deepEqual(
        hGame.room.seats.map((s) => s.playerId),
        p3Game.room.seats.map((s) => s.playerId)
      );
    } finally {
      await c1.close();
      await c2.close();
      await c3.close();
      if (c3Return) await c3Return.close();
      runtime.dispose();
      wss.close();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('host navigating Home from results suspends host cleanly, blocks smaller rematch, and restores host ownership on return', () => {
    const { manager } = createTestManager({ rematchTimeoutMs: 10_000 });
    const host = manager.createRoom({
      playerName: 'HostQueen',
      capacity: 3,
      visibility: 'private',
      turnTimerSeconds: 0,
    });
    assert.equal(host.ok, true);
    if (!host.ok) return;

    const p2 = manager.joinRoom({ roomCode: host.room.roomCode, playerName: 'Guest2' });
    const p3 = manager.joinRoom({ roomCode: host.room.roomCode, playerName: 'Guest3' });
    assert.equal(p2.ok && p3.ok, true);
    if (!p2.ok || !p3.ok) return;

    const room = manager.getRoom(host.room.roomCode)!;
    room.status = 'finished';
    assert.equal(manager.requestRematch(room.roomCode, host.playerId).ok, true);
    assert.equal(manager.respondRematch(room.roomCode, p2.playerId, true).ok, true);

    // Host navigates Home temporarily
    const navRes = manager.navigateHomeFromResults(room.roomCode, host.playerId);
    assert.equal(navRes.ok, true);
    assert.equal(room.capacity, 3);
    assert.equal(room.seats.length, 3);
    assert.equal(room.seats[0].presence, 'away_home');
    assert.equal(room.seats[0].connected, false);
    assert.equal(room.aiHostActive, true);
    assert.equal(room.suspendedHostId, host.playerId);
    assert.equal(room.rematch!.votes[host.playerId], 'waiting_rejoin');

    // Guest3 accepts -> MUST NOT auto-start a 2-player game while host is away!
    assert.equal(manager.respondRematch(room.roomCode, p3.playerId, true).ok, true);
    assert.equal(room.status, 'finished');
    assert.equal(room.capacity, 3);
    assert.equal(room.rematch!.readyToStart, false);

    // Rejoin summary confirms host status
    const summary = manager.getRejoinableRoomSummary(room.roomCode, host.sessionToken);
    assert.equal(summary.valid, true);
    if (!summary.valid) return;
    assert.equal(summary.isHost, true);

    // Host returns -> reclaims original seat 0 AND host role
    const reconn = manager.reconnectPlayer(room.roomCode, host.sessionToken);
    assert.equal(reconn.ok, true);
    assert.equal(room.hostPlayerId, host.playerId);
    assert.equal(room.aiHostActive, false);
    assert.equal(room.suspendedHostId, null);
    assert.equal(room.seats[0].playerId, host.playerId);
    assert.equal(room.seats[0].presence, 'active');
    assert.equal(room.rematch!.votes[host.playerId], 'pending');

    // Host accepts & starts 3-player rematch
    assert.equal(manager.respondRematch(room.roomCode, host.playerId, true).ok, true);
    assert.equal(room.rematch!.readyToStart, true);
    assert.equal(manager.startAcceptedRematch(room.roomCode, host.playerId).ok, true);
    assert.equal(room.status, 'playing');
    assert.equal(room.seats.length, 3);
    assert.equal(room.capacity, 3);

    manager.disposeAll();
  });

  it('multiple players (including all 3 of 3) can temporarily navigate Home from results and return without closing the room or losing seats', () => {
    const { manager, closedRooms } = createTestManager({ rematchTimeoutMs: 15_000 });
    const p1 = manager.createRoom({
      playerName: 'Alpha',
      capacity: 3,
      visibility: 'private',
      turnTimerSeconds: 0,
    });
    assert.equal(p1.ok, true);
    if (!p1.ok) return;

    const p2 = manager.joinRoom({ roomCode: p1.room.roomCode, playerName: 'Beta' });
    const p3 = manager.joinRoom({ roomCode: p1.room.roomCode, playerName: 'Gamma' });
    assert.equal(p2.ok && p3.ok, true);
    if (!p2.ok || !p3.ok) return;

    const room = manager.getRoom(p1.room.roomCode)!;
    room.status = 'finished';

    // All three players navigate Home from the results screen
    assert.equal(manager.navigateHomeFromResults(room.roomCode, p2.playerId).ok, true);
    assert.equal(manager.navigateHomeFromResults(room.roomCode, p3.playerId).ok, true);
    assert.equal(manager.navigateHomeFromResults(room.roomCode, p1.playerId).ok, true);

    // Room must remain open with all 3 seats and capacity 3 preserved!
    assert.equal(closedRooms.length, 0);
    assert.ok(manager.getRoom(room.roomCode));
    assert.equal(room.capacity, 3);
    assert.equal(room.seats.length, 3);
    assert.ok(room.seats.every((s) => s.presence === 'away_home' && !s.connected));

    // All three players verify rejoinable summary and reclaim their exact seats in any order
    assert.ok(manager.getRejoinableRoomSummary(room.roomCode, p3.sessionToken)?.valid);
    assert.ok(manager.getRejoinableRoomSummary(room.roomCode, p1.sessionToken)?.valid);
    assert.ok(manager.getRejoinableRoomSummary(room.roomCode, p2.sessionToken)?.valid);

    assert.equal(manager.reconnectPlayer(room.roomCode, p3.sessionToken).ok, true);
    assert.equal(manager.reconnectPlayer(room.roomCode, p1.sessionToken).ok, true);
    assert.equal(manager.reconnectPlayer(room.roomCode, p2.sessionToken).ok, true);

    assert.deepEqual(
      room.seats.map((s) => s.playerId),
      [p1.playerId, p2.playerId, p3.playerId]
    );
    assert.equal(room.hostPlayerId, p1.playerId);
    assert.equal(room.aiHostActive, false);
    assert.ok(room.seats.every((s) => s.presence === 'active' && s.connected));

    // Now start rematch smoothly
    assert.equal(manager.requestRematch(room.roomCode, p1.playerId).ok, true);
    assert.equal(manager.respondRematch(room.roomCode, p2.playerId, true).ok, true);
    assert.equal(manager.respondRematch(room.roomCode, p3.playerId, true).ok, true);
    assert.equal(room.rematch!.readyToStart, true);
    assert.equal(manager.startAcceptedRematch(room.roomCode, p1.playerId).ok, true);
    assert.equal(room.status, 'playing');
    assert.equal(room.seats.length, 3);

    manager.disposeAll();
  });

  it('app closure / sudden disconnect during rematch preserves seat, never auto-starts a smaller game on timeout, and allows clean reconnection', async () => {
    const { manager } = createTestManager({ rematchTimeoutMs: 60 });
    const p1 = manager.createRoom({
      playerName: 'HostOne',
      capacity: 3,
      visibility: 'private',
      turnTimerSeconds: 0,
    });
    assert.equal(p1.ok, true);
    if (!p1.ok) return;

    const p2 = manager.joinRoom({ roomCode: p1.room.roomCode, playerName: 'Two' });
    const p3 = manager.joinRoom({ roomCode: p1.room.roomCode, playerName: 'Three' });
    assert.equal(p2.ok && p3.ok, true);
    if (!p2.ok || !p3.ok) return;

    const room = manager.getRoom(p1.room.roomCode)!;
    room.status = 'finished';

    assert.equal(manager.requestRematch(room.roomCode, p1.playerId).ok, true);
    assert.equal(manager.respondRematch(room.roomCode, p2.playerId, true).ok, true);

    // Player3's app closes suddenly -> socket disconnects
    manager.handleDisconnect(room.roomCode, p3.playerId);
    assert.equal(room.seats[2].presence, 'disconnected');
    assert.equal(room.rematch!.votes[p3.playerId], 'waiting_rejoin');
    assert.equal(room.rematch!.readyToStart, false);

    // Wait past rematchTimeoutMs -> MUST reset rematch to null without shrinking capacity or starting a 2-player game!
    await new Promise((r) => setTimeout(r, 100));
    assert.equal(room.status, 'finished');
    assert.equal(room.capacity, 3);
    assert.equal(room.seats.length, 3);
    assert.equal(room.rematch, null);

    // Player3 reopens app and reconnects with existing sessionToken
    const reconn = manager.reconnectPlayer(room.roomCode, p3.sessionToken);
    assert.equal(reconn.ok, true);
    assert.equal(room.seats[2].playerId, p3.playerId);
    assert.equal(room.seats[2].presence, 'active');

    // Host requests a fresh rematch -> all 3 accept -> full 3-player game starts!
    assert.equal(manager.requestRematch(room.roomCode, p1.playerId).ok, true);
    assert.equal(manager.respondRematch(room.roomCode, p2.playerId, true).ok, true);
    assert.equal(manager.respondRematch(room.roomCode, p3.playerId, true).ok, true);
    assert.equal(manager.startAcceptedRematch(room.roomCode, p1.playerId).ok, true);
    assert.equal(room.status, 'playing');
    assert.equal(room.seats.length, 3);

    manager.disposeAll();
  });

  it('enforces host-only explicit seat removal, bot replacement, and capacity changes, and rejects all non-host attempts', () => {
    const kicked: Array<{ playerId: string; reason?: string }> = [];
    const manager = new RoomManager(
      {
        onRoomUpdated: () => {},
        onNotification: () => {},
        onRoomClosed: () => {},
        onPlayerKicked: (_code, playerId, reason) => kicked.push({ playerId, reason }),
      },
      { rematchTimeoutMs: 10_000, cleanupIntervalMs: 0, botDelayMs: 5000 }
    );

    const host = manager.createRoom({
      playerName: 'Host',
      capacity: 4,
      visibility: 'private',
      turnTimerSeconds: 0,
    });
    assert.equal(host.ok, true);
    if (!host.ok) return;

    const p2 = manager.joinRoom({ roomCode: host.room.roomCode, playerName: 'P2' });
    const p3 = manager.joinRoom({ roomCode: host.room.roomCode, playerName: 'P3' });
    const p4 = manager.joinRoom({ roomCode: host.room.roomCode, playerName: 'P4' });
    assert.equal(p2.ok && p3.ok && p4.ok, true);
    if (!p2.ok || !p3.ok || !p4.ok) return;

    const room = manager.getRoom(host.room.roomCode)!;
    room.status = 'finished';

    // P3 & P4 navigate Home
    assert.equal(manager.navigateHomeFromResults(room.roomCode, p3.playerId).ok, true);
    assert.equal(manager.navigateHomeFromResults(room.roomCode, p4.playerId).ok, true);

    assert.equal(manager.requestRematch(room.roomCode, host.playerId).ok, true);
    assert.equal(manager.respondRematch(room.roomCode, p2.playerId, true).ok, true);

    // Non-host P2 MUST be rejected on every seat/capacity management action
    assert.equal(manager.removeSeat(room.roomCode, p2.playerId, p3.playerId).ok, false);
    assert.equal(manager.replaceSeatWithBot(room.roomCode, p2.playerId, p3.playerId).ok, false);
    assert.equal(manager.updateRoomCapacity(room.roomCode, p2.playerId, 3).ok, false);

    // Capacity cannot be reduced below current seated count (4) or outside 2..12
    const tooSmall = manager.updateRoomCapacity(room.roomCode, host.playerId, 3);
    assert.equal(tooSmall.ok, false);
    assert.equal(manager.updateRoomCapacity(room.roomCode, host.playerId, 1).ok, false);
    assert.equal(manager.updateRoomCapacity(room.roomCode, host.playerId, 13).ok, false);

    // Host replaces missing P3 with a bot -> preserves seat slot & capacity 4, revokes P3 token, bot auto-accepts!
    const repRes = manager.replaceSeatWithBot(room.roomCode, host.playerId, p3.playerId);
    assert.equal(repRes.ok, true);
    assert.equal(room.capacity, 4);
    assert.equal(room.seats.length, 4);
    assert.equal(room.seats[2].type, 'bot');
    assert.equal(room.rematch!.votes[room.seats[2].playerId], 'accepted');
    assert.equal(kicked.some((d) => d.playerId === p3.playerId), true);
    assert.equal(manager.reconnectPlayer(room.roomCode, p3.sessionToken).ok, false);
    assert.equal(room.rematch!.readyToStart, false); // P4 is still away!

    // Host explicitly removes missing P4 -> capacity STILL stays 4 (blocks start) until host explicitly resizes to 3
    assert.equal(manager.removeSeat(room.roomCode, host.playerId, p4.playerId).ok, true);
    assert.equal(room.capacity, 4);
    assert.equal(room.seats.length, 3);
    assert.equal(room.rematch!.readyToStart, false);
    assert.equal(manager.startAcceptedRematch(room.roomCode, host.playerId).ok, false);

    // Host explicitly changes room capacity to 3 -> now 3/3 seats (Host, P2, Bot) are ready!
    assert.equal(manager.updateRoomCapacity(room.roomCode, host.playerId, 3).ok, true);
    assert.equal(room.capacity, 3);
    assert.equal(room.rematch!.readyToStart, true);

    assert.equal(manager.startAcceptedRematch(room.roomCode, host.playerId).ok, true);
    assert.equal(room.status, 'playing');
    assert.equal(room.seats.length, 3);
    assert.equal(room.capacity, 3);

    manager.disposeAll();
  });

  it('preserves room capacity, blocks auto-shrink, and supports Home/Rejoin rematch across all multiplayer room sizes (2 to 6 players)', () => {
    for (const capacity of [2, 3, 4, 5, 6] as const) {
      const { manager } = createTestManager({ rematchTimeoutMs: 15_000 });
      const host = manager.createRoom({
        playerName: `Host${capacity}`,
        capacity,
        visibility: 'private',
        turnTimerSeconds: 0,
      });
      assert.equal(host.ok, true, `Create room failed for size ${capacity}`);
      if (!host.ok) continue;

      const guests: Array<{ playerId: string; sessionToken: string }> = [];
      for (let i = 2; i <= capacity; i++) {
        const joined = manager.joinRoom({
          roomCode: host.room.roomCode,
          playerName: `Player${i}`,
        });
        assert.equal(joined.ok, true, `Join ${i}/${capacity} failed`);
        if (joined.ok) {
          guests.push({ playerId: joined.playerId, sessionToken: joined.sessionToken });
        }
      }

      assert.equal(manager.startGame(host.room.roomCode, host.playerId).ok, true);
      const room = manager.getRoom(host.room.roomCode)!;
      room.status = 'finished';
      room.gameState!.phase = 'finished';

      // Initiate rematch; all guests except the last accept, while the last guest navigates Home
      assert.equal(manager.requestRematch(room.roomCode, host.playerId).ok, true);
      for (let i = 0; i < guests.length - 1; i++) {
        assert.equal(manager.respondRematch(room.roomCode, guests[i].playerId, true).ok, true);
      }

      const awayGuest = guests[guests.length - 1];
      assert.equal(manager.navigateHomeFromResults(room.roomCode, awayGuest.playerId).ok, true);

      // Capacity & seat count stay at exact N; rematch start is strictly blocked
      assert.equal(room.capacity, capacity);
      assert.equal(room.seats.length, capacity);
      assert.equal(room.seats[capacity - 1].presence, 'away_home');
      assert.equal(room.rematch!.votes[awayGuest.playerId], 'waiting_rejoin');
      assert.equal(room.rematch!.readyToStart, false);
      assert.equal(manager.startAcceptedRematch(room.roomCode, host.playerId).ok, false);

      // Away guest returns to original seat index and accepts
      const reconn = manager.reconnectPlayer(room.roomCode, awayGuest.sessionToken);
      assert.equal(reconn.ok, true, `Reconnect failed for size ${capacity}`);
      assert.equal(room.seats[capacity - 1].playerId, awayGuest.playerId);
      assert.equal(room.seats[capacity - 1].presence, 'active');
      assert.equal(manager.respondRematch(room.roomCode, awayGuest.playerId, true).ok, true);
      assert.equal(room.rematch!.readyToStart, true);

      // Full N-player rematch starts with exact 52-card conservation!
      const startRes = manager.startAcceptedRematch(room.roomCode, host.playerId);
      assert.equal(startRes.ok, true, `Rematch start failed for size ${capacity}`);
      assert.equal(room.status, 'playing');
      assert.equal(room.capacity, capacity);
      assert.equal(room.seats.length, capacity);
      const totalCards = room.gameState!.players.reduce((sum, p) => sum + p.hand.length, 0);
      assert.equal(totalCards, 52, `52-card conservation failed for size ${capacity}`);

      manager.disposeAll();
    }
  });
});

describe('In-Game Table Emoji Communication & Anti-Spam Cooldown', () => {
  it('delivers targeted and broadcast emojis with sender/recipient metadata, enforces cooldown, and rejects invalid inputs', () => {
    const reactions: Array<{ roomCode: string; senderId: string; targetPlayerId: string; targetName: string; emojiId: string }> = [];
    const manager = new RoomManager(
      {
        onRoomUpdated: () => {},
        onNotification: () => {},
        onRoomClosed: () => {},
        onEmojiReaction: (room, reaction) => {
          reactions.push({
            roomCode: room.roomCode,
            senderId: reaction.senderId,
            targetPlayerId: reaction.targetPlayerId,
            targetName: reaction.targetName,
            emojiId: reaction.emojiId,
          });
        },
      },
      { cleanupIntervalMs: 0 }
    );

    try {
      const host = manager.createRoom({ playerName: 'Aarav', capacity: 3, visibility: 'private' });
      assert.equal(host.ok, true);
      if (!host.ok) return;
      const guest = manager.joinRoom({ roomCode: host.room.roomCode, playerName: 'Meera' });
      assert.equal(guest.ok, true);
      if (!guest.ok) return;

      // 1. Targeted emoji succeeds and records exact sender -> recipient identity
      const res1 = manager.sendTableEmoji(host.room.roomCode, host.playerId, 'revenge', guest.playerId);
      assert.equal(res1.ok, true);
      assert.equal(reactions.length, 1);
      assert.equal(reactions[0].senderId, host.playerId);
      assert.equal(reactions[0].targetPlayerId, guest.playerId);
      assert.equal(reactions[0].targetName, 'Meera');
      assert.equal(reactions[0].emojiId, 'revenge');

      // 2. Immediate spam from same player is rejected by cooldown
      const spam = manager.sendTableEmoji(host.room.roomCode, host.playerId, 'laugh', 'all');
      assert.equal(spam.ok, false);
      assert.equal(spam.code, 'EMOJI_COOLDOWN');
      assert.equal(reactions.length, 1);

      // 3. Another player can still send independently to Everyone ('all')
      const res2 = manager.sendTableEmoji(host.room.roomCode, guest.playerId, 'donkey', 'all');
      assert.equal(res2.ok, true);
      assert.equal(reactions.length, 2);
      assert.equal(reactions[1].targetPlayerId, 'all');
      assert.equal(reactions[1].targetName, 'Everyone');

      // 4. Invalid emoji ID and nonexistent target seat are rejected cleanly
      const badEmoji = manager.sendTableEmoji(host.room.roomCode, guest.playerId, 'unknown-emoji', 'all');
      assert.equal(badEmoji.ok, false);
      const room = manager.getRoom(host.room.roomCode)!;
      room.emojiCooldownByPlayer.clear();
      const badTarget = manager.sendTableEmoji(host.room.roomCode, host.playerId, 'laugh', 'no-such-seat');
      assert.equal(badTarget.ok, false);
    } finally {
      manager.disposeAll();
    }
  });
});

describe('Live Multiplayer Voice Chat (Private Rooms Only, Isolated Signaling)', () => {
  it('strictly restricts voice chat to private rooms, relays WebRTC signals only between voice-enabled peers, and cleans up on disconnect/leave without affecting timers or gameplay', () => {
    const rosters: Array<{ roomCode: string; count: number; speakingIds: string[] }> = [];
    const relayed: Array<{ roomCode: string; from: string; to: string; kind: string }> = [];

    const manager = new RoomManager(
      {
        onRoomUpdated: () => {},
        onNotification: () => {},
        onRoomClosed: () => {},
        onVoiceRosterUpdated: (room, participants) => {
          rosters.push({
            roomCode: room.roomCode,
            count: participants.length,
            speakingIds: participants.filter((p) => p.speaking).map((p) => p.playerId),
          });
        },
        onVoiceSignal: (room, fromPlayerId, targetPlayerId, signal) => {
          relayed.push({ roomCode: room.roomCode, from: fromPlayerId, to: targetPlayerId, kind: signal.kind });
        },
      },
      { cleanupIntervalMs: 0, botDelayMs: 5000 }
    );

    try {
      // 1. Public rooms must reject voice chat state and WebRTC signaling
      const pub = manager.createRoom({ playerName: 'PubHost', capacity: 2, visibility: 'public' });
      assert.equal(pub.ok, true);
      if (!pub.ok) return;
      const pubVoice = manager.updateVoiceState(pub.room.roomCode, pub.playerId, {
        enabled: true,
        micMuted: false,
        speaking: false,
      });
      assert.equal(pubVoice.ok, false);
      assert.equal(pubVoice.code, 'VOICE_PRIVATE_ONLY');

      // 2. Private rooms support voice join, mic/speaking updates, and peer signaling
      const priv = manager.createRoom({
        playerName: 'PrivHost',
        capacity: 3,
        visibility: 'private',
        turnTimerSeconds: 20,
      });
      assert.equal(priv.ok, true);
      if (!priv.ok) return;
      const p2 = manager.joinRoom({ roomCode: priv.room.roomCode, playerName: 'Guest2' });
      const p3 = manager.joinRoom({ roomCode: priv.room.roomCode, playerName: 'Guest3' });
      assert.equal(p2.ok && p3.ok, true);
      if (!p2.ok || !p3.ok) return;

      assert.equal(manager.startGame(priv.room.roomCode, priv.playerId).ok, true);
      const room = manager.getRoom(priv.room.roomCode)!;
      const turnDeadlineBeforeVoice = room.turnDeadlineAt;
      const currentTurnBeforeVoice = room.gameState!.currentTurnPlayerId;

      // Host joins voice (speaking = true)
      assert.equal(
        manager.updateVoiceState(priv.room.roomCode, priv.playerId, {
          enabled: true,
          micMuted: false,
          speaking: true,
        }).ok,
        true
      );
      assert.equal(manager.getVoiceRoster(priv.room.roomCode).length, 1);
      assert.equal(manager.getVoiceRoster(priv.room.roomCode)[0].speaking, true);

      // Signaling to a peer who hasn't joined voice yet must be rejected
      const sigBeforeJoin = manager.relayVoiceSignal(priv.room.roomCode, priv.playerId, p2.playerId, {
        kind: 'offer',
        sdp: 'v=0\r\no=- 1 1 IN IP4 127.0.0.1\r\n',
      });
      assert.equal(sigBeforeJoin.ok, false);

      // Guest2 joins voice -> SDP offer + ICE relay succeed
      assert.equal(
        manager.updateVoiceState(priv.room.roomCode, p2.playerId, {
          enabled: true,
          micMuted: false,
          speaking: false,
        }).ok,
        true
      );
      assert.equal(manager.getVoiceRoster(priv.room.roomCode).length, 2);

      const sigOffer = manager.relayVoiceSignal(priv.room.roomCode, priv.playerId, p2.playerId, {
        kind: 'offer',
        sdp: 'v=0\r\no=- 1 1 IN IP4 127.0.0.1\r\n',
      });
      assert.equal(sigOffer.ok, true);
      const sigIce = manager.relayVoiceSignal(priv.room.roomCode, p2.playerId, priv.playerId, {
        kind: 'ice',
        candidate: 'candidate:1 1 UDP 2122252543 192.0.2.1 54400 typ host',
        sdpMid: '0',
        sdpMLineIndex: 0,
      });
      assert.equal(sigIce.ok, true);
      assert.equal(relayed.length, 2);
      assert.equal(relayed[0].kind, 'offer');
      assert.equal(relayed[1].kind, 'ice');

      // Oversized SDP payload is rejected safely
      const hugeSdp = manager.relayVoiceSignal(priv.room.roomCode, priv.playerId, p2.playerId, {
        kind: 'offer',
        sdp: 'x'.repeat(20_000),
      });
      assert.equal(hugeSdp.ok, false);

      // Voice activity must NEVER disturb active turn timers or current turn
      assert.equal(room.turnDeadlineAt, turnDeadlineBeforeVoice);
      assert.equal(room.gameState!.currentTurnPlayerId, currentTurnBeforeVoice);

      // Disconnecting Guest2 automatically removes them from the voice roster
      manager.handleDisconnect(priv.room.roomCode, p2.playerId);
      assert.equal(manager.getVoiceRoster(priv.room.roomCode).length, 1);
      assert.equal(manager.getVoiceRoster(priv.room.roomCode)[0].playerId, priv.playerId);

      // Reconnecting Guest2 restores their seat cleanly while voice remains opt-in
      assert.equal(manager.reconnectPlayer(priv.room.roomCode, p2.sessionToken).ok, true);
      assert.equal(room.seats.find((s) => s.playerId === p2.playerId)?.connected, true);

      // Muting mic forces speaking = false in roster
      assert.equal(
        manager.updateVoiceState(priv.room.roomCode, priv.playerId, {
          enabled: true,
          micMuted: true,
          speaking: true,
        }).ok,
        true
      );
      assert.equal(manager.getVoiceRoster(priv.room.roomCode)[0].micMuted, true);
      assert.equal(manager.getVoiceRoster(priv.room.roomCode)[0].speaking, false);
      assert.ok(rosters.length > 0);
    } finally {
      manager.disposeAll();
    }
  });

  it('routes send_emoji and private-room voice_state/voice_signal over WebSocket end-to-end', async () => {
    const runtime = createMultiplayerRuntime({
      roomManagerOptions: { cleanupIntervalMs: 0, botDelayMs: 5000 },
      heartbeatIntervalMs: 0,
    });
    const server = http.createServer();
    const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 32 * 1024 });
    runtime.attach(wss);

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address();
    assert.ok(addr && typeof addr !== 'string');
    const wsUrl = `ws://127.0.0.1:${addr.port}/ws`;

    const c1 = await openWsClient(wsUrl);
    const c2 = await openWsClient(wsUrl);

    try {
      c1.send({
        type: 'create_room',
        playerName: 'HostOne',
        capacity: 2,
        visibility: 'private',
        turnTimerSeconds: 0,
      });
      const s1 = await c1.waitFor('session_established');
      await c1.waitFor('room_state');

      c2.send({ type: 'join_room', roomCode: s1.roomCode, playerName: 'GuestTwo' });
      const s2 = await c2.waitFor('session_established');
      await c2.waitFor('room_state');

      // 1. Send targeted emoji from HostOne -> GuestTwo
      c1.send({ type: 'send_emoji', emojiId: 'laugh', targetPlayerId: s2.playerId });
      const emojiOnC2 = await c2.waitFor('emoji_reaction');
      assert.equal(emojiOnC2.reaction.senderId, s1.playerId);
      assert.equal(emojiOnC2.reaction.targetPlayerId, s2.playerId);
      assert.equal(emojiOnC2.reaction.emojiId, 'laugh');

      // 2. Both join private-room voice and relay an SDP offer
      c1.send({ type: 'voice_state', enabled: true, micMuted: false, speaking: false });
      await c2.waitFor('voice_roster', (m) => m.participants.length === 1);

      c2.send({ type: 'voice_state', enabled: true, micMuted: false, speaking: false });
      await c1.waitFor('voice_roster', (m) => m.participants.length === 2);

      c1.send({
        type: 'voice_signal',
        targetPlayerId: s2.playerId,
        signal: { kind: 'offer', sdp: 'v=0\r\no=- 42 2 IN IP4 127.0.0.1\r\n' },
      });
      const sigOnC2 = await c2.waitFor('voice_signal');
      assert.equal(sigOnC2.fromPlayerId, s1.playerId);
      assert.equal(sigOnC2.signal.kind, 'offer');
    } finally {
      await c1.close();
      await c2.close();
      runtime.dispose();
      wss.close();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});

describe('P1 Audit — Room Cleanup, Stale Seats, Socket Resilience & Timer Validation', () => {
  let activeManager: RoomManager | null = null;

  afterEach(() => {
    activeManager?.disposeAll();
    activeManager = null;
  });

  it('clears public room vacancy timer and vacancyExpiresAt when host lowers capacity to match seated players', () => {
    const { manager } = createTestManager({ publicVacancyTimeoutMs: 60_000 });
    activeManager = manager;

    const host = manager.createRoom({
      playerName: 'Host',
      capacity: 4,
      visibility: 'public',
      turnTimerSeconds: 15,
    });
    assert.equal(host.ok, true);
    if (!host.ok) return;

    const p2 = manager.joinRoom({ roomCode: host.room.roomCode, playerName: 'Guest2' });
    const p3 = manager.joinRoom({ roomCode: host.room.roomCode, playerName: 'Guest3' });
    assert.equal(p2.ok, true);
    assert.equal(p3.ok, true);
    if (!p2.ok || !p3.ok) return;

    // Guest3 leaves -> 2/4 seats -> public vacancy timer starts
    const leave = manager.leaveRoom(host.room.roomCode, p3.playerId);
    assert.equal(leave.ok, true);
    assert.ok(host.room.vacancyTimer !== undefined);
    assert.ok(host.room.vacancyExpiresAt !== null);

    // Host lowers capacity from 4 -> 2 -> room is now full (2/2), so vacancy timer & expiry MUST clear
    const resized = manager.updateRoomCapacity(host.room.roomCode, host.playerId, 2);
    assert.equal(resized.ok, true);
    assert.equal(host.room.vacancyTimer, undefined);
    assert.equal(host.room.vacancyExpiresAt, null);
  });

  it('cleans up voice roster, emoji cooldown, and profile mapping when replacing a seat with a bot or safe-detaching', () => {
    const rosterUpdates: Array<Array<{ playerId: string }>> = [];
    const manager = new RoomManager(
      {
        onRoomUpdated: () => {},
        onNotification: () => {},
        onRoomClosed: () => {},
        onVoiceRosterUpdated: (_room, participants) => {
          rosterUpdates.push(participants.map((p) => ({ playerId: p.playerId })));
        },
      },
      { cleanupIntervalMs: 0, botDelayMs: 60_000, trickSuccessDelayMs: 60_000, trickFailDelayMs: 60_000 }
    );
    activeManager = manager;

    const host = manager.createRoom({
      playerName: 'Host',
      capacity: 3,
      visibility: 'private',
      turnTimerSeconds: 0,
      profilePlayerId: 'prof_host',
    });
    assert.equal(host.ok, true);
    if (!host.ok) return;

    const p2 = manager.joinRoom({
      roomCode: host.room.roomCode,
      playerName: 'Guest2',
      profilePlayerId: 'prof_p2',
    });
    const p3 = manager.joinRoom({
      roomCode: host.room.roomCode,
      playerName: 'Guest3',
      profilePlayerId: 'prof_p3',
    });
    assert.equal(p2.ok, true);
    assert.equal(p3.ok, true);
    if (!p2.ok || !p3.ok) return;

    // Enable voice & send an emoji for Guest2
    assert.equal(
      manager.updateVoiceState(host.room.roomCode, p2.playerId, {
        enabled: true,
        micMuted: false,
        speaking: false,
      }).ok,
      true
    );
    assert.equal(manager.sendTableEmoji(host.room.roomCode, p2.playerId, 'laugh', 'all').ok, true);
    assert.equal(host.room.voiceStates.has(p2.playerId), true);
    assert.equal(host.room.emojiCooldownByPlayer.has(p2.playerId), true);
    assert.equal(host.room.seatProfileIds.has(p2.playerId), true);

    // Replace Guest2 with a bot -> voice state, emoji cooldown, and profile map MUST be cleaned up
    const replaced = manager.replaceSeatWithBot(host.room.roomCode, host.playerId, p2.playerId);
    assert.equal(replaced.ok, true);
    assert.equal(host.room.voiceStates.has(p2.playerId), false);
    assert.equal(host.room.emojiCooldownByPlayer.has(p2.playerId), false);
    assert.equal(host.room.seatProfileIds.has(p2.playerId), false);
    assert.deepEqual(manager.getVoiceRoster(host.room.roomCode), []);
    assert.ok(rosterUpdates.length >= 2);
    assert.deepEqual(rosterUpdates[rosterUpdates.length - 1], []);

    // Start game, enable voice for Host & Guest3, mark Host safely finished, then detach Host via finishGameForSafePlayer
    assert.equal(manager.startGame(host.room.roomCode, host.playerId).ok, true);
    assert.equal(
      manager.updateVoiceState(host.room.roomCode, host.playerId, {
        enabled: true,
        micMuted: false,
        speaking: false,
      }).ok,
      true
    );
    assert.equal(
      manager.updateVoiceState(host.room.roomCode, p3.playerId, {
        enabled: true,
        micMuted: false,
        speaking: false,
      }).ok,
      true
    );
    assert.equal(manager.sendTableEmoji(host.room.roomCode, host.playerId, 'laugh', 'all').ok, true);

    const hostGamePlayer = host.room.gameState!.players.find((p) => p.id === host.playerId)!;
    hostGamePlayer.hand = [];
    hostGamePlayer.finished = true;
    hostGamePlayer.finishOrder = 1;

    const safeFinish = manager.finishGameForSafePlayer(host.room.roomCode, host.playerId);
    assert.equal(safeFinish.ok, true);
    if (!safeFinish.ok) return;
    assert.equal(safeFinish.mode, 'in_progress');
    assert.equal(host.room.voiceStates.has(host.playerId), false);
    assert.equal(host.room.emojiCooldownByPlayer.has(host.playerId), false);
    assert.equal(host.room.seatProfileIds.has(host.playerId), false);
    assert.deepEqual(
      manager.getVoiceRoster(host.room.roomCode).map((p) => p.playerId),
      [p3.playerId]
    );
  });

  it('clears voice state and pending host transfer when a player is removed after 3 consecutive missed turns', () => {
    const { manager } = createTestManager();
    activeManager = manager;

    const host = manager.createRoom({
      playerName: 'Host',
      capacity: 3,
      visibility: 'private',
      turnTimerSeconds: 10,
    });
    assert.equal(host.ok, true);
    if (!host.ok) return;
    const p2 = manager.joinRoom({ roomCode: host.room.roomCode, playerName: 'Guest2' });
    const p3 = manager.joinRoom({ roomCode: host.room.roomCode, playerName: 'Guest3' });
    assert.equal(p2.ok, true);
    assert.equal(p3.ok, true);
    if (!p2.ok || !p3.ok) return;

    assert.equal(manager.startGame(host.room.roomCode, host.playerId).ok, true);
    const turnId = host.room.gameState!.currentTurnPlayerId!;

    // Enable voice for active turn player and open a pending host transfer involving them
    assert.equal(
      manager.updateVoiceState(host.room.roomCode, turnId, {
        enabled: true,
        micMuted: false,
        speaking: false,
      }).ok,
      true
    );
    const otherHuman = [host.playerId, p2.playerId, p3.playerId].find((id) => id !== turnId)!;
    if (turnId === host.playerId) {
      assert.equal(manager.requestHostTransfer(host.room.roomCode, host.playerId, otherHuman).ok, true);
    } else {
      assert.equal(manager.requestHostTransfer(host.room.roomCode, host.playerId, turnId).ok, true);
    }
    assert.ok(host.room.pendingHostTransfer !== null);

    // Pre-set 2 missed turns so the next timeout triggers 3rd-miss removal
    const turnPlayer = host.room.gameState!.players.find((p) => p.id === turnId)!;
    turnPlayer.consecutiveMissedTurns = 2;

    manager.executeMissedTurnTimeout(host.room, turnId);

    assert.equal(host.room.removedPlayerIds.has(turnId), true);
    assert.equal(host.room.voiceStates.has(turnId), false);
    assert.equal(host.room.pendingHostTransfer, null);
    const removedSeat = host.room.seats.find((s) => s.playerId === turnId)!;
    assert.equal(removedSeat.connected, false);
    assert.equal(removedSeat.presence, 'disconnected');
  });

  it('rejects all malformed turnTimerSeconds values on createRoom and updateTurnTimer', () => {
    const { manager } = createTestManager();
    activeManager = manager;

    const invalidValues: unknown[] = [-10, -1, 5, 12, 15.5, 25, 45, 60, NaN, Infinity, null, '15', true, {}];
    for (const bad of invalidValues) {
      const res = manager.createRoom({
        playerName: 'Host',
        capacity: 2,
        visibility: 'private',
        turnTimerSeconds: bad,
      });
      assert.equal(res.ok, false, `Expected createRoom to reject turnTimerSeconds=${String(bad)}`);
    }

    const valid = manager.createRoom({
      playerName: 'Host',
      capacity: 2,
      visibility: 'private',
      turnTimerSeconds: 30,
    });
    assert.equal(valid.ok, true);
    if (!valid.ok) return;

    for (const bad of invalidValues) {
      const res = manager.updateTurnTimer(valid.room.roomCode, valid.playerId, bad);
      assert.equal(res.ok, false, `Expected updateTurnTimer to reject turnTimerSeconds=${String(bad)}`);
    }
    assert.equal(valid.room.turnTimerSeconds, 30);
  });

  it('detaches lingering sockets via runtime.detachPlayer and survives client socket error events without crashing', async () => {
    const runtime = createMultiplayerRuntime({
      roomManagerOptions: { cleanupIntervalMs: 0 },
      heartbeatIntervalMs: 0,
    });
    const server = http.createServer();
    const wss = new WebSocketServer({ server, path: '/ws' });
    runtime.attach(wss);

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address();
    assert.ok(addr && typeof addr !== 'string');
    const wsUrl = `ws://127.0.0.1:${addr.port}/ws`;

    const c1 = await openWsClient(wsUrl);
    const c2 = await openWsClient(wsUrl);

    try {
      c1.send({
        type: 'create_room',
        playerName: 'Host',
        capacity: 2,
        visibility: 'private',
        turnTimerSeconds: 0,
      });
      const s1 = await c1.waitFor('session_established');
      await c1.waitFor('room_state');

      c2.send({ type: 'join_room', roomCode: s1.roomCode, playerName: 'Guest' });
      const s2 = await c2.waitFor('session_established');
      await c2.waitFor('room_state');

      // Simulate HTTP /api/rooms/leave-session leaving Guest's seat while Guest still has a live socket
      const leaveRes = runtime.roomManager.leaveRoom(s1.roomCode, s2.playerId);
      assert.equal(leaveRes.ok, true);
      runtime.detachPlayer(s1.roomCode, s2.playerId, 'You left the room.');

      const leftMsg = await c2.waitFor('left_room');
      assert.equal(leftMsg.roomCode, s1.roomCode);
      assert.equal(leftMsg.reason, 'left');

      // Detached socket must no longer be treated as inside the old room
      c2.send({ type: 'send_emoji', emojiId: 'laugh', targetPlayerId: 'all' });
      const errMsg = await c2.waitFor('error');
      assert.match(errMsg.message, /not in a room/i);

      // Server-side client socket 'error' event must be handled safely without throwing uncaughtException
      const serverSockets = Array.from(wss.clients);
      assert.ok(serverSockets.length >= 1);
      assert.doesNotThrow(() => {
        serverSockets[0].emit('error', new Error('Simulated ECONNRESET'));
      });
    } finally {
      await c1.close();
      await c2.close();
      runtime.dispose();
      wss.close();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});

describe('Online Multiplayer Bot Character Selection (Public & Private Lobbies)', () => {
  it('allows the host to select individual bot characters in public and private rooms, prevents duplicates with humans/bots, blocks mid-game changes, preserves across reconnect, and keeps ranked eligibility unchanged', () => {
    const visibilities = ['public', 'private'] as const;

    for (const visibility of visibilities) {
      const manager = new RoomManager(
        {
          onRoomUpdated: () => {},
          onNotification: () => {},
          onRoomClosed: () => {},
        },
        {
          cleanupIntervalMs: 0,
          botDelayMs: 60_000,
          trickSuccessDelayMs: 60_000,
          trickFailDelayMs: 60_000,
        }
      );

      try {
        const host = manager.createRoom({
          playerName: 'HostPlayer',
          capacity: 4,
          visibility,
          turnTimerSeconds: 30,
          avatarId: 'babloo-uncle',
          profilePlayerId: 'prof-host',
          isVerifiedRegistered: true,
        });
        assert.equal(host.ok, true);
        if (!host.ok) return;

        const guest = manager.joinRoom({
          roomCode: host.room.roomCode,
          playerName: 'GuestPlayer',
          avatarId: 'wifi-baba',
          profilePlayerId: 'prof-guest',
          isVerifiedRegistered: true,
        });
        assert.equal(guest.ok, true);
        if (!guest.ok) return;

        assert.equal(manager.addBot(host.room.roomCode, host.playerId).ok, true);
        assert.equal(manager.addBot(host.room.roomCode, host.playerId).ok, true);

        const botSeats = host.room.seats.filter((s) => s.type === 'bot');
        assert.equal(botSeats.length, 2);
        const [bot1, bot2] = botSeats;

        // Host selects specific unused characters for Bot 1 and Bot 2 from the authoritative catalog
        const takenBeforePick = new Set(
          host.room.seats.map((s) => s.avatarId ?? s.botAvatarId).filter(Boolean)
        );
        const candidatePool = ALL_CHARACTER_AVATARS.map((avatar) => avatar.id).filter(
          (id) => !takenBeforePick.has(id)
        );
        assert.ok(candidatePool.length >= 3);
        const [char1, char2, unusedChar3] = candidatePool;

        const pickBot1 = manager.updateBotCharacter(
          host.room.roomCode,
          host.playerId,
          bot1.playerId,
          char1
        );
        assert.equal(pickBot1.ok, true);
        assert.equal(bot1.avatarId, char1);
        assert.equal(bot1.botAvatarId, char1);

        const pickBot2 = manager.updateBotCharacter(
          host.room.roomCode,
          host.playerId,
          bot2.playerId,
          char2
        );
        assert.equal(pickBot2.ok, true);
        assert.equal(bot2.avatarId, char2);
        assert.equal(bot2.botAvatarId, char2);

        // Duplicate prevention: cannot assign host human's avatar, guest human's avatar, or another bot's avatar
        const dupHost = manager.updateBotCharacter(
          host.room.roomCode,
          host.playerId,
          bot1.playerId,
          'babloo-uncle'
        );
        assert.equal(dupHost.ok, false);

        const dupGuest = manager.updateBotCharacter(
          host.room.roomCode,
          host.playerId,
          bot1.playerId,
          'wifi-baba'
        );
        assert.equal(dupGuest.ok, false);

        const dupOtherBot = manager.updateBotCharacter(
          host.room.roomCode,
          host.playerId,
          bot2.playerId,
          char1
        );
        assert.equal(dupOtherBot.ok, false);

        // Rejects invalid character ID and human target seat
        assert.equal(
          manager.updateBotCharacter(
            host.room.roomCode,
            host.playerId,
            bot1.playerId,
            'non-existent-hero'
          ).ok,
          false
        );
        assert.equal(
          manager.updateBotCharacter(
            host.room.roomCode,
            host.playerId,
            guest.playerId,
            unusedChar3
          ).ok,
          false
        );

        // Leaderboard eligibility remains unchanged (rooms containing bots stay unranked)
        const preStartView = manager.buildClientView(host.room, host.playerId);
        assert.equal(preStartView.isRankedEligible, false);

        const char1Name = getBotAvatarById(char1)!.name;
        const char2Name = getBotAvatarById(char2)!.name;

        // Start game -> selected bot characters persist into gameplay
        assert.equal(manager.startGame(host.room.roomCode, host.playerId).ok, true);
        const inGameBot1 = host.room.gameState!.players.find((p) => p.id === bot1.playerId)!;
        const inGameBot2 = host.room.gameState!.players.find((p) => p.id === bot2.playerId)!;
        assert.equal(inGameBot1.name, char1Name);
        assert.equal(inGameBot1.avatarId, char1);
        assert.equal(inGameBot1.botAvatarId, char1);
        assert.equal(inGameBot2.name, char2Name);
        assert.equal(inGameBot2.avatarId, char2);
        assert.equal(inGameBot2.botAvatarId, char2);

        // Bot character selection is strictly rejected after the game starts
        const midGameAttempt = manager.updateBotCharacter(
          host.room.roomCode,
          host.playerId,
          bot1.playerId,
          unusedChar3
        );
        assert.equal(midGameAttempt.ok, false);

        // Disconnect & reconnect preserves selected bot names and avatars in client snapshot
        manager.handleDisconnect(host.room.roomCode, guest.playerId);
        const reconnected = manager.reconnectPlayer(host.room.roomCode, guest.sessionToken);
        assert.equal(reconnected.ok, true);
        const afterReconView = manager.buildClientView(host.room, guest.playerId);
        const reconBot1 = afterReconView.gameState!.players.find((p) => p.id === bot1.playerId)!;
        const reconBot2 = afterReconView.gameState!.players.find((p) => p.id === bot2.playerId)!;
        assert.equal(reconBot1.name, char1Name);
        assert.equal(reconBot1.avatarId, char1);
        assert.equal(reconBot2.name, char2Name);
        assert.equal(reconBot2.avatarId, char2);
        assert.equal(afterReconView.isRankedEligible, false);
      } finally {
        manager.disposeAll();
      }
    }
  });

  it('enforces server-side host-only permissions, respects host transfer, and blocks manual bot selection in AI-hosted public rooms', async () => {
    const manager = new RoomManager(
      {
        onRoomUpdated: () => {},
        onNotification: () => {},
        onRoomClosed: () => {},
      },
      {
        cleanupIntervalMs: 0,
        waitingHostDisconnectGraceMs: 40,
        aiAutoStartDelayMs: 60_000,
      }
    );

    try {
      const host = manager.createRoom({
        playerName: 'HostOne',
        capacity: 4,
        visibility: 'public',
        turnTimerSeconds: 30,
        avatarId: 'babloo-uncle',
      });
      assert.equal(host.ok, true);
      if (!host.ok) return;

      const guest = manager.joinRoom({
        roomCode: host.room.roomCode,
        playerName: 'GuestTwo',
        avatarId: 'wifi-baba',
      });
      assert.equal(guest.ok, true);
      if (!guest.ok) return;

      assert.equal(manager.addBot(host.room.roomCode, host.playerId).ok, true);
      const botSeat = host.room.seats.find((s) => s.type === 'bot')!;

      // Non-host guest MUST be rejected
      const nonHostAttempt = manager.updateBotCharacter(
        host.room.roomCode,
        guest.playerId,
        botSeat.playerId,
        'solar-knight'
      );
      assert.equal(nonHostAttempt.ok, false);

      // Transfer host to GuestTwo -> old host is rejected, new host succeeds
      assert.equal(manager.transferHost(host.room.roomCode, host.playerId, guest.playerId).ok, true);
      assert.equal(
        manager.updateBotCharacter(
          host.room.roomCode,
          host.playerId,
          botSeat.playerId,
          'solar-knight'
        ).ok,
        false
      );
      assert.equal(
        manager.updateBotCharacter(
          host.room.roomCode,
          guest.playerId,
          botSeat.playerId,
          'solar-knight'
        ).ok,
        true
      );
      assert.equal(botSeat.name, 'Solar Knight');

      // In an AI-hosted public room, no human can manually edit bot characters
      host.room.aiHostActive = true;
      host.room.hostPlayerId = null;
      assert.equal(
        manager.updateBotCharacter(
          host.room.roomCode,
          guest.playerId,
          botSeat.playerId,
          'dark-empress'
        ).ok,
        false
      );
      assert.equal(botSeat.name, 'Solar Knight');
    } finally {
      manager.disposeAll();
    }
  });

  it('synchronizes update_bot_character across connected WebSocket clients in real time for public & private rooms and rejects unauthorized or duplicate WS requests', async () => {
    for (const visibility of ['public', 'private'] as const) {
      const runtime = createMultiplayerRuntime({
        roomManagerOptions: {
          cleanupIntervalMs: 0,
          botDelayMs: 60_000,
          trickSuccessDelayMs: 60_000,
          trickFailDelayMs: 60_000,
        },
        heartbeatIntervalMs: 0,
      });
      const server = http.createServer();
      const wss = new WebSocketServer({ server, path: '/ws' });
      runtime.attach(wss);

      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
      const addr = server.address();
      assert.ok(addr && typeof addr !== 'string');
      const wsUrl = `ws://127.0.0.1:${addr.port}/ws`;

      const cHost = await openWsClient(wsUrl);
      const cGuest = await openWsClient(wsUrl);

      try {
        cHost.send({
          type: 'create_room',
          playerName: 'WsHost',
          capacity: 3,
          visibility,
          turnTimerSeconds: 30,
          avatarId: 'babloo-uncle',
        });
        const hostSession = await cHost.waitFor('session_established');
        await cHost.waitFor('room_state', (m) => m.room.seats.length === 1);

        cGuest.send({
          type: 'join_room',
          roomCode: hostSession.roomCode,
          playerName: 'WsGuest',
          avatarId: 'wifi-baba',
        });
        await cGuest.waitFor('session_established');
        await Promise.all([
          cGuest.waitFor('room_state', (m) => m.room.seats.length === 2),
          cHost.waitFor('room_state', (m) => m.room.seats.length === 2),
        ]);

        // Host adds a bot
        cHost.send({ type: 'add_bot' });
        const [hostStateWithBot] = await Promise.all([
          cHost.waitFor('room_state', (m) => m.room.seats.some((s) => s.type === 'bot')),
          cGuest.waitFor('room_state', (m) => m.room.seats.some((s) => s.type === 'bot')),
        ]);
        const botSeat = hostStateWithBot.room.seats.find((s) => s.type === 'bot');
        assert.ok(botSeat);

        // Host changes bot character to Solar Knight -> BOTH host & guest receive synchronized update
        cHost.send({
          type: 'update_bot_character',
          targetPlayerId: botSeat.playerId,
          avatarId: 'solar-knight',
        });
        const [hostUpdated, guestUpdated] = await Promise.all([
          cHost.waitFor('room_state', (m) =>
            m.room.seats.some((s) => s.playerId === botSeat.playerId && s.avatarId === 'solar-knight')
          ),
          cGuest.waitFor('room_state', (m) =>
            m.room.seats.some((s) => s.playerId === botSeat.playerId && s.avatarId === 'solar-knight')
          ),
        ]);

        const hostBotAfter = hostUpdated.room.seats.find((s) => s.playerId === botSeat.playerId);
        const guestBotAfter = guestUpdated.room.seats.find((s) => s.playerId === botSeat.playerId);
        assert.ok(hostBotAfter);
        assert.ok(guestBotAfter);
        assert.equal(hostBotAfter.name, 'Solar Knight');
        assert.equal(hostBotAfter.avatarId, 'solar-knight');
        assert.equal(guestBotAfter.name, 'Solar Knight');
        assert.equal(guestBotAfter.avatarId, 'solar-knight');

        // Non-host guest attempting update_bot_character receives server error
        cGuest.send({
          type: 'update_bot_character',
          targetPlayerId: botSeat.playerId,
          avatarId: 'dark-empress',
        });
        const permErr = await cGuest.waitFor('error');
        assert.match(permErr.message, /host/i);

        // Host attempting to assign Guest's avatar receives duplicate error
        cHost.send({
          type: 'update_bot_character',
          targetPlayerId: botSeat.playerId,
          avatarId: 'wifi-baba',
        });
        const dupErr = await cHost.waitFor('error');
        assert.match(dupErr.message, /already taken/i);
      } finally {
        await cHost.close();
        await cGuest.close();
        runtime.dispose();
        wss.close();
        await new Promise<void>((resolve) => server.close(() => resolve()));
      }
    }
  });
});

describe('Rematch Seating Randomization (Online 2–6 Players, Public & Private, Sync & Reconnect)', () => {
  it('randomizes clockwise seating across 2–6 players in public and private rematches, preserving host ownership, profiles, bot identities, Ace of Spades lead, and clockwise turn order', () => {
    for (const visibility of ['public', 'private'] as const) {
      for (const capacity of [2, 3, 4, 5, 6] as const) {
        const { manager } = createTestManager({
          rematchTimeoutMs: 15_000,
          botDelayMs: 60_000,
          trickSuccessDelayMs: 60_000,
          trickFailDelayMs: 60_000,
        });

        try {
          const host = manager.createRoom({
            playerName: `Host_${visibility}_${capacity}`,
            capacity,
            visibility,
            turnTimerSeconds: 0,
            avatarId: 'babloo-uncle',
            profilePlayerId: `prof-host-${visibility}-${capacity}`,
            isVerifiedRegistered: true,
          });
          assert.equal(host.ok, true);
          if (!host.ok) continue;

          const humanIds: string[] = [host.playerId];
          const expectedProfileBySeat = new Map<string, string>([
            [host.playerId, `prof-host-${visibility}-${capacity}`],
          ]);

          // Fill up to capacity - 1 with verified humans; add 1 custom bot when capacity >= 3
          const guestAvatars = ['wifi-baba', 'chotu-chaiwala', 'surili', 'gappu', 'mishra-ji'];
          const botCount = capacity >= 3 ? 1 : 0;
          const extraHumans = capacity - 1 - botCount;
          for (let i = 0; i < extraHumans; i++) {
            const joined = manager.joinRoom({
              roomCode: host.room.roomCode,
              playerName: `Guest_${i + 2}`,
              avatarId: guestAvatars[i],
              profilePlayerId: `prof-guest-${visibility}-${capacity}-${i}`,
              isVerifiedRegistered: true,
            });
            assert.equal(joined.ok, true);
            if (joined.ok) {
              humanIds.push(joined.playerId);
              expectedProfileBySeat.set(
                joined.playerId,
                `prof-guest-${visibility}-${capacity}-${i}`
              );
            }
          }

          let botId: string | null = null;
          if (botCount === 1) {
            const added = manager.addBot(host.room.roomCode, host.playerId);
            assert.equal(added.ok, true);
            const roomBefore = manager.getRoom(host.room.roomCode)!;
            const botSeat = roomBefore.seats.find((s) => s.type === 'bot');
            assert.ok(botSeat);
            botId = botSeat.playerId;
            const customBot = manager.updateBotCharacter(
              host.room.roomCode,
              host.playerId,
              botSeat.playerId,
              'solar-knight'
            );
            assert.equal(customBot.ok, true);
          }

          // Start initial match
          assert.equal(manager.startGame(host.room.roomCode, host.playerId).ok, true);
          const room = manager.getRoom(host.room.roomCode)!;

          // Run 3 consecutive rematches to verify non-repetition on every rematch
          for (let round = 1; round <= 3; round++) {
            const prevSeatOrder = room.seats.map((s) => s.playerId);
            const prevGameOrder = room.gameState!.players.map((p) => p.id);
            assert.deepEqual(prevSeatOrder, prevGameOrder);

            // Snapshot prior hands to verify deck is independently reshuffled
            const prevHands = new Map(
              room.gameState!.players.map((p) => [p.id, p.hand.map((c) => c.id).join(',')])
            );

            // Finish match cleanly and run rematch acceptance
            room.status = 'finished';
            room.gameState!.phase = 'finished';
            assert.equal(manager.requestRematch(room.roomCode, host.playerId).ok, true);
            for (const hid of humanIds) {
              if (hid === host.playerId) continue;
              assert.equal(manager.respondRematch(room.roomCode, hid, true).ok, true);
            }

            const started = manager.startAcceptedRematch(room.roomCode, host.playerId);
            assert.equal(
              started.ok,
              true,
              `Rematch round ${round} failed for ${visibility} ${capacity}P`
            );

            const nextSeatOrder = room.seats.map((s) => s.playerId);
            const nextGameOrder = room.gameState!.players.map((p) => p.id);
            assert.deepEqual(nextSeatOrder, nextGameOrder);
            assert.deepEqual([...nextSeatOrder].sort(), [...prevSeatOrder].sort());

            if (capacity >= 3) {
              assert.equal(
                hasSameClockwiseSeatingOrder(prevSeatOrder, nextSeatOrder),
                false,
                `Rematch round ${round} repeated clockwise order in ${visibility} ${capacity}P`
              );
            } else {
              assert.equal(nextSeatOrder.length, 2);
            }

            // Host ownership, registered profiles, and selected bot character are preserved
            assert.equal(room.hostPlayerId, host.playerId);
            for (const [seatId, profileId] of expectedProfileBySeat.entries()) {
              assert.equal(room.seatProfileIds.get(seatId), profileId);
              assert.equal(room.matchParticipantProfiles.get(seatId), profileId);
              assert.equal(room.matchVerifiedProfileIds.has(profileId), true);
            }
            if (botId) {
              const botSeatAfter = room.seats.find((s) => s.playerId === botId);
              const botGameAfter = room.gameState!.players.find((p) => p.id === botId);
              assert.ok(botSeatAfter && botGameAfter);
              assert.equal(botSeatAfter.name, 'Solar Knight');
              assert.equal(botSeatAfter.avatarId, 'solar-knight');
              assert.equal(botGameAfter.name, 'Solar Knight');
              assert.equal(botGameAfter.avatarId, 'solar-knight');
            }

            // 52-card conservation + Ace of Spades holder leads + clockwise turn advances in new order
            const allCards = room.gameState!.players.flatMap((p) => p.hand.map((c) => c.id));
            assert.equal(allCards.length, 52);
            assert.equal(new Set(allCards).size, 52);
            const anyHandChanged = room.gameState!.players.some(
              (p) => prevHands.get(p.id) !== p.hand.map((c) => c.id).join(',')
            );
            assert.equal(anyHandChanged, true);

            const aceIdx = room.gameState!.players.findIndex((p) =>
              p.hand.some((c) => c.id === ACE_OF_SPADES_ID)
            );
            assert.ok(aceIdx >= 0);
            const acePlayer = room.gameState!.players[aceIdx];
            assert.equal(room.gameState!.currentTurnPlayerId, acePlayer.id);

            // Play A♠ (if human, via playCardAction; verifies clockwise turn matches new shuffled seat order)
            if (acePlayer.type === 'human') {
              const playRes = manager.playCardAction(room.roomCode, acePlayer.id, ACE_OF_SPADES_ID);
              assert.equal(playRes.ok, true);
              const expectedNext = room.gameState!.players[(aceIdx + 1) % capacity].id;
              assert.equal(room.gameState!.currentTurnPlayerId, expectedNext);
            }
          }
        } finally {
          manager.disposeAll();
        }
      }
    }
  });

  it('randomizes clockwise seating when AI Room Host starts a rematch automatically', () => {
    const { manager } = createTestManager({
      rematchTimeoutMs: 15_000,
      botDelayMs: 60_000,
      trickSuccessDelayMs: 60_000,
      trickFailDelayMs: 60_000,
    });

    try {
      const host = manager.createRoom({
        playerName: 'AiRematchP1',
        capacity: 4,
        visibility: 'public',
        turnTimerSeconds: 0,
      });
      assert.equal(host.ok, true);
      if (!host.ok) return;

      const p2 = manager.joinRoom({ roomCode: host.room.roomCode, playerName: 'AiRematchP2' });
      const p3 = manager.joinRoom({ roomCode: host.room.roomCode, playerName: 'AiRematchP3' });
      const p4 = manager.joinRoom({ roomCode: host.room.roomCode, playerName: 'AiRematchP4' });
      assert.equal(p2.ok && p3.ok && p4.ok, true);
      if (!p2.ok || !p3.ok || !p4.ok) return;

      assert.equal(manager.startGame(host.room.roomCode, host.playerId).ok, true);
      const room = manager.getRoom(host.room.roomCode)!;
      const prevOrder = room.seats.map((s) => s.playerId);

      // Enable AI host mode and finish match
      room.aiHostActive = true;
      room.hostPlayerId = null;
      room.status = 'finished';
      room.gameState!.phase = 'finished';

      // All players vote yes -> AI host auto-starts rematch via finalizeRematchWindow
      assert.equal(manager.requestRematch(room.roomCode, host.playerId).ok, true);
      assert.equal(manager.respondRematch(room.roomCode, p2.playerId, true).ok, true);
      assert.equal(manager.respondRematch(room.roomCode, p3.playerId, true).ok, true);
      assert.equal(manager.respondRematch(room.roomCode, p4.playerId, true).ok, true);

      assert.equal(room.status, 'playing');
      const nextOrder = room.seats.map((s) => s.playerId);
      assert.equal(hasSameClockwiseSeatingOrder(prevOrder, nextOrder), false);
      assert.deepEqual(
        nextOrder,
        room.gameState!.players.map((p) => p.id)
      );
    } finally {
      manager.disposeAll();
    }
  });

  it('synchronizes the authoritative shuffled rematch seating order across all WebSocket clients and reconnecting players in public and private rooms', async () => {
    for (const visibility of ['public', 'private'] as const) {
      const runtime = createMultiplayerRuntime({
        roomManagerOptions: {
          cleanupIntervalMs: 0,
          botDelayMs: 60_000,
          trickSuccessDelayMs: 60_000,
          trickFailDelayMs: 60_000,
        },
        heartbeatIntervalMs: 0,
      });
      const server = http.createServer();
      const wss = new WebSocketServer({ server, path: '/ws' });
      runtime.attach(wss);

      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
      const addr = server.address();
      assert.ok(addr && typeof addr !== 'string');
      const wsUrl = `ws://127.0.0.1:${addr.port}/ws`;

      const c1 = await openWsClient(wsUrl);
      const c2 = await openWsClient(wsUrl);
      const c3 = await openWsClient(wsUrl);
      let c2Reconn: Awaited<ReturnType<typeof openWsClient>> | null = null;

      try {
        c1.send({
          type: 'create_room',
          playerName: 'SyncHost',
          capacity: 4,
          visibility,
          turnTimerSeconds: 30,
          avatarId: 'babloo-uncle',
        });
        const s1 = await c1.waitFor('session_established');
        await c1.waitFor('room_state', (m) => m.room.seats.length === 1);

        c2.send({
          type: 'join_room',
          roomCode: s1.roomCode,
          playerName: 'SyncGuest2',
          avatarId: 'wifi-baba',
        });
        const s2 = await c2.waitFor('session_established');
        await Promise.all([
          c1.waitFor('room_state', (m) => m.room.seats.length === 2),
          c2.waitFor('room_state', (m) => m.room.seats.length === 2),
        ]);

        c3.send({
          type: 'join_room',
          roomCode: s1.roomCode,
          playerName: 'SyncGuest3',
          avatarId: 'chotu-chaiwala',
        });
        await c3.waitFor('session_established');
        await Promise.all([
          c1.waitFor('room_state', (m) => m.room.seats.length === 3),
          c2.waitFor('room_state', (m) => m.room.seats.length === 3),
          c3.waitFor('room_state', (m) => m.room.seats.length === 3),
        ]);

        // Host adds a custom bot to fill the 4th seat
        c1.send({ type: 'add_bot' });
        const [stWithBot] = await Promise.all([
          c1.waitFor('room_state', (m) => m.room.seats.length === 4),
          c2.waitFor('room_state', (m) => m.room.seats.length === 4),
          c3.waitFor('room_state', (m) => m.room.seats.length === 4),
        ]);
        const botSeat = stWithBot.room.seats.find((s) => s.type === 'bot')!;
        c1.send({
          type: 'update_bot_character',
          targetPlayerId: botSeat.playerId,
          avatarId: 'dark-empress',
        });
        await Promise.all([
          c1.waitFor('room_state', (m) =>
            m.room.seats.some((s) => s.playerId === botSeat.playerId && s.avatarId === 'dark-empress')
          ),
          c2.waitFor('room_state', (m) =>
            m.room.seats.some((s) => s.playerId === botSeat.playerId && s.avatarId === 'dark-empress')
          ),
          c3.waitFor('room_state', (m) =>
            m.room.seats.some((s) => s.playerId === botSeat.playerId && s.avatarId === 'dark-empress')
          ),
        ]);

        // Start game 1
        c1.send({ type: 'start_game' });
        const [g1c1] = await Promise.all([
          c1.waitFor('room_state', (m) => m.room.status === 'playing'),
          c2.waitFor('room_state', (m) => m.room.status === 'playing'),
          c3.waitFor('room_state', (m) => m.room.status === 'playing'),
        ]);
        const prevOrder = g1c1.room.seats.map((s) => s.playerId);
        const firstMatchId = runtime.roomManager.getRoom(s1.roomCode)!.matchId;

        // Finish game 1 on authoritative server, then run full WebSocket rematch flow
        const serverRoom = runtime.roomManager.getRoom(s1.roomCode)!;
        serverRoom.status = 'finished';
        serverRoom.gameState!.phase = 'finished';

        c1.send({ type: 'rematch_request' });
        await Promise.all([
          c1.waitFor('room_state', (m) => m.room.rematch !== null),
          c2.waitFor('room_state', (m) => m.room.rematch !== null),
          c3.waitFor('room_state', (m) => m.room.rematch !== null),
        ]);

        c2.send({ type: 'rematch_respond', accept: true });
        c3.send({ type: 'rematch_respond', accept: true });
        const readyForRematch = await c1.waitFor(
          'room_state',
          (m) => m.room.rematch?.readyToStart === true
        );
        const preRematchVersion = readyForRematch.room.stateVersion ?? 0;

        c1.send({ type: 'rematch_start' });
        const [rm1, rm2, rm3] = await Promise.all([
          c1.waitFor(
            'room_state',
            (m) =>
              m.room.status === 'playing' &&
              m.room.rematch === null &&
              (m.room.stateVersion ?? 0) > preRematchVersion
          ),
          c2.waitFor(
            'room_state',
            (m) =>
              m.room.status === 'playing' &&
              m.room.rematch === null &&
              (m.room.stateVersion ?? 0) > preRematchVersion
          ),
          c3.waitFor(
            'room_state',
            (m) =>
              m.room.status === 'playing' &&
              m.room.rematch === null &&
              (m.room.stateVersion ?? 0) > preRematchVersion
          ),
        ]);

        assert.notEqual(runtime.roomManager.getRoom(s1.roomCode)!.matchId, firstMatchId);

        const order1 = rm1.room.seats.map((s) => s.playerId);
        const order2 = rm2.room.seats.map((s) => s.playerId);
        const order3 = rm3.room.seats.map((s) => s.playerId);

        // Every connected client receives the exact same authoritative shuffled seating order
        assert.deepEqual(order1, order2);
        assert.deepEqual(order1, order3);
        assert.deepEqual(
          order1,
          rm1.room.gameState!.players.map((p) => p.id)
        );
        assert.equal(hasSameClockwiseSeatingOrder(prevOrder, order1), false);

        // Host ownership and custom bot character preserved across all clients
        assert.equal(rm1.room.hostPlayerId, s1.playerId);
        assert.equal(rm2.room.hostPlayerId, s1.playerId);
        assert.equal(rm3.room.hostPlayerId, s1.playerId);
        const syncedBot = rm2.room.seats.find((s) => s.playerId === botSeat.playerId)!;
        assert.equal(syncedBot.name, 'Dark Empress');
        assert.equal(syncedBot.avatarId, 'dark-empress');

        // Guest 2 disconnects mid-rematch and reconnects -> receives the exact shuffled seating order
        await c2.close();
        await c1.waitFor('room_state', (m) =>
          m.room.seats.some((s) => s.playerId === s2.playerId && s.connected === false)
        );

        c2Reconn = await openWsClient(wsUrl);
        c2Reconn.send({
          type: 'reconnect',
          roomCode: s1.roomCode,
          sessionToken: s2.sessionToken,
        });
        const reconnState = await c2Reconn.waitFor(
          'room_state',
          (m) =>
            m.room.status === 'playing' &&
            m.room.seats.some((s) => s.playerId === s2.playerId && s.connected === true)
        );

        assert.deepEqual(
          reconnState.room.seats.map((s) => s.playerId),
          order1
        );
        assert.deepEqual(
          reconnState.room.gameState!.players.map((p) => p.id),
          order1
        );
        assert.equal(reconnState.room.yourPlayerId, s2.playerId);
      } finally {
        await c1.close();
        await c2.close();
        await c3.close();
        if (c2Reconn) await c2Reconn.close();
        runtime.dispose();
        wss.close();
        await new Promise<void>((resolve) => server.close(() => resolve()));
      }
    }
  });
});

describe('Phase 3 — 12-Player Double-Deck Room Sync & Voice Signaling Isolation', () => {
  it('supports full 12-player room creation, bot fill, double-deck 104-card sync, hidden-hand isolation, and high-rate voice signaling bursts without starving gameplay', async () => {
    const runtime = createMultiplayerRuntime({
      roomManagerOptions: {
        cleanupIntervalMs: 0,
        botDelayMs: 60_000,
        trickSuccessDelayMs: 60_000,
        trickFailDelayMs: 60_000,
      },
      heartbeatIntervalMs: 0,
      maxMessagesPer10Seconds: 20,
      maxVoiceSignalsPer10Seconds: 250,
    });
    const server = http.createServer();
    const wss = new WebSocketServer({ server, path: '/ws' });
    runtime.attach(wss);

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address();
    assert.ok(addr && typeof addr !== 'string');
    const wsUrl = `ws://127.0.0.1:${addr.port}/ws`;

    const c1 = await openWsClient(wsUrl);
    const c2 = await openWsClient(wsUrl);

    try {
      // Host creates 8-seat private room and resizes cleanly to 12 seats
      c1.send({
        type: 'create_room',
        playerName: 'TwelveHost',
        capacity: 8,
        visibility: 'private',
        turnTimerSeconds: 30,
      });
      const s1 = await c1.waitFor('session_established');
      await c1.waitFor('room_state', (m) => m.room.capacity === 8);

      c1.send({ type: 'update_room_capacity', capacity: 12 });
      await c1.waitFor('room_state', (m) => m.room.capacity === 12);

      // P2 joins over WS
      c2.send({
        type: 'join_room',
        roomCode: s1.roomCode,
        playerName: 'TwelvePeer',
      });
      const s2 = await c2.waitFor('session_established');
      await Promise.all([
        c1.waitFor('room_state', (m) => m.room.seats.length === 2),
        c2.waitFor('room_state', (m) => m.room.seats.length === 2),
      ]);

      // Fill remaining 10 seats with bots (total 12 seats)
      for (let i = 0; i < 10; i++) {
        const res = runtime.roomManager.addBot(s1.roomCode, s1.playerId);
        assert.equal(res.ok, true);
      }

      const preStartState = await c1.waitFor('room_state', (m) => m.room.seats.length === 12);
      const uniqueAvatars = new Set(preStartState.room.seats.map((s) => s.avatarId ?? s.botAvatarId));
      assert.equal(uniqueAvatars.size, 12);

      // Voice signaling burst: P1 & P2 enable voice, then P1 sends 90 rapid voice_signal frames (> maxMessagesPer10Seconds=20!)
      c1.send({ type: 'voice_state', enabled: true, micMuted: false, speaking: false });
      c2.send({ type: 'voice_state', enabled: true, micMuted: false, speaking: false });
      await c2.waitFor('voice_roster', (m) => m.participants.filter((p) => p.enabled).length === 2);

      for (let i = 0; i < 90; i++) {
        c1.send({
          type: 'voice_signal',
          targetPlayerId: s2.playerId,
          signal: { kind: 'ice', candidate: `cand-${i}`, sdpMid: '0', sdpMLineIndex: 0 },
        });
      }
      await c2.waitFor(
        'voice_signal',
        (m) => m.signal.kind === 'ice' && m.signal.candidate === 'cand-89'
      );

      // Gameplay start_game & chat right after voice burst MUST NOT be rate-limited!
      c1.send({ type: 'start_game' });
      const [g1, g2] = await Promise.all([
        c1.waitFor('room_state', (m) => m.room.status === 'playing' && m.room.gameState !== null),
        c2.waitFor('room_state', (m) => m.room.status === 'playing' && m.room.gameState !== null),
      ]);

      assert.equal(g1.room.gameState!.players.length, 12);
      const totalDealt = g1.room.gameState!.players.reduce((sum, p) => sum + p.cardCount, 0);
      assert.equal(totalDealt, 104);

      // Zero hidden-hand leakage: opponents have 0 hand array items over the wire
      const p2ViewOfHost = g2.room.gameState!.players.find((p) => p.id === s1.playerId)!;
      assert.equal(p2ViewOfHost.hand.length, 0);
      assert.ok(p2ViewOfHost.cardCount === 8 || p2ViewOfHost.cardCount === 9);
    } finally {
      await c1.close();
      await c2.close();
      runtime.dispose();
      wss.close();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});

describe('Multi-Device Duplicate Participation Prevention', () => {
  it('prevents the same profilePlayerId from joining the same multiplayer room from a second device or tab', () => {
    const { manager } = createTestManager();
    try {
      const host = manager.createRoom({
        playerName: 'AccountOne',
        capacity: 4,
        visibility: 'private',
        turnTimerSeconds: 30,
        avatarId: 'babloo-uncle',
        profilePlayerId: 'plr_same_account_123',
        isVerifiedRegistered: true,
      });
      assert.equal(host.ok, true);
      if (!host.ok) return;

      const duplicateJoin = manager.joinRoom({
        roomCode: host.room.roomCode,
        playerName: 'AccountOne-SecondDevice',
        avatarId: 'wifi-baba',
        profilePlayerId: 'plr_same_account_123',
        isVerifiedRegistered: true,
      });
      assert.equal(duplicateJoin.ok, false);
      if (!duplicateJoin.ok) {
        assert.match(duplicateJoin.error, /already in this room/i);
      }
      assert.equal(host.room.seats.length, 1);

      const distinctJoin = manager.joinRoom({
        roomCode: host.room.roomCode,
        playerName: 'AccountTwo',
        avatarId: 'wifi-baba',
        profilePlayerId: 'plr_other_account_456',
        isVerifiedRegistered: true,
      });
      assert.equal(distinctJoin.ok, true);
      assert.equal(host.room.seats.length, 2);
    } finally {
      manager.disposeAll();
    }
  });
});










