import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { RoomManager, type RoomEventSink } from './roomManager';
import { createLastDonkeyDb } from './db';
import {
  CHAT_BURST_MAX_MESSAGES,
  CHAT_MAX_LENGTH,
  CHAT_SUSTAINED_MAX_MESSAGES,
} from '../lib/chatModeration';

function createNoopSink(): RoomEventSink {
  return {
    onRoomUpdated: () => {},
    onNotification: () => {},
    onRoomClosed: () => {},
  };
}

describe('Server-authoritative online room chat & moderation', () => {
  it('blocks chat in public/private lobbies and single-human bot games, while delivering active gameplay & finished-spectator chat with >= 2 humans', () => {
    const mgr = new RoomManager(createNoopSink());
    let now = 1_700_000_000_000;

    try {
      const roomA = mgr.createRoom({
        playerName: 'Alice',
        capacity: 3,
        difficulty: 'medium',
        visibility: 'public',
        turnTimerSeconds: 20,
      });
      assert.equal(roomA.ok, true);
      if (!roomA.ok) return;

      const joinA = mgr.joinRoom({
        roomCode: roomA.room.roomCode,
        playerName: 'Bob',
      });
      assert.equal(joinA.ok, true);
      if (!joinA.ok) return;

      const addBotA = mgr.addBot(roomA.room.roomCode, roomA.playerId);
      assert.equal(addBotA.ok, true);

      const roomB = mgr.createRoom({
        playerName: 'Charlie',
        capacity: 2,
        difficulty: 'medium',
        visibility: 'private',
      });
      assert.equal(roomB.ok, true);
      if (!roomB.ok) return;

      const joinB = mgr.joinRoom({
        roomCode: roomB.room.roomCode,
        playerName: 'Dana',
        inviteToken: roomB.room.inviteToken ?? undefined,
      });
      assert.equal(joinB.ok, true);
      if (!joinB.ok) return;

      // 1. Public AND private waiting lobbies must reject chat completely
      assert.equal(mgr.isChatAvailable(roomA.room.roomCode, roomA.playerId), false);
      assert.equal(mgr.isChatAvailable(roomB.room.roomCode, roomB.playerId), false);

      const publicLobbyMsg = mgr.sendChatMessage(roomA.room.roomCode, roomA.playerId, 'Good Game', {
        quickMessage: true,
        now,
      });
      assert.equal(publicLobbyMsg.ok, false);
      if (!publicLobbyMsg.ok) assert.equal(publicLobbyMsg.code, 'CHAT_UNAVAILABLE');

      const privateLobbyMsg = mgr.sendChatMessage(roomB.room.roomCode, roomB.playerId, 'Hello?', {
        now,
      });
      assert.equal(privateLobbyMsg.ok, false);
      if (!privateLobbyMsg.ok) assert.equal(privateLobbyMsg.code, 'CHAT_UNAVAILABLE');
      assert.equal(mgr.getChatHistory(roomA.room.roomCode, roomA.playerId).length, 0);
      assert.equal(mgr.getChatHistory(roomB.room.roomCode, roomB.playerId).length, 0);

      // 2. Single-human + bots online match must ALSO block chat (< 2 human players)
      const soloOnline = mgr.createRoom({
        playerName: 'SoloPlayer',
        capacity: 2,
        difficulty: 'easy',
        visibility: 'private',
      });
      assert.equal(soloOnline.ok, true);
      if (!soloOnline.ok) return;
      assert.equal(mgr.addBot(soloOnline.room.roomCode, soloOnline.playerId).ok, true);
      assert.equal(mgr.startGame(soloOnline.room.roomCode, soloOnline.playerId).ok, true);
      assert.equal(mgr.isChatAvailable(soloOnline.room.roomCode, soloOnline.playerId), false);
      const soloBlocked = mgr.sendChatMessage(soloOnline.room.roomCode, soloOnline.playerId, 'Hi bot', {
        now,
      });
      assert.equal(soloBlocked.ok, false);
      if (!soloBlocked.ok) assert.equal(soloBlocked.code, 'CHAT_UNAVAILABLE');

      // 3. Non-member cannot send into Room A even once started
      const started = mgr.startGame(roomA.room.roomCode, roomA.playerId);
      assert.equal(started.ok, true);
      const spoof = mgr.sendChatMessage(roomA.room.roomCode, roomB.playerId, 'Sneaky message', {
        now,
      });
      assert.equal(spoof.ok, false);
      if (!spoof.ok) assert.equal(spoof.code, 'NOT_IN_ROOM');

      // 4. Active gameplay chat works with >= 2 humans AND never alters turn timer deadlines
      assert.equal(mgr.isChatAvailable(roomA.room.roomCode, roomA.playerId), true);
      assert.equal(mgr.isChatAvailable(roomA.room.roomCode, joinA.playerId), true);
      const deadlineBefore = roomA.room.turnDeadlineAt;
      now += 1000;
      const playMsg = mgr.sendChatMessage(roomA.room.roomCode, joinA.playerId, 'Nice Move', {
        quickMessage: true,
        now,
      });
      assert.equal(playMsg.ok, true);
      assert.equal(roomA.room.turnDeadlineAt, deadlineBefore);
      assert.equal(mgr.getChatHistory(roomA.room.roomCode, roomA.playerId).length, 1);
      assert.equal(mgr.getChatHistory(roomB.room.roomCode, roomB.playerId).length, 0);

      // Profanity filtering & length enforcement
      now += 1000;
      const profane = mgr.sendChatMessage(roomA.room.roomCode, roomA.playerId, 'Oh shit nice cut!', {
        now,
      });
      assert.equal(profane.ok, true);
      if (profane.ok) {
        assert.equal(profane.message.filtered, true);
        assert.ok(!profane.message.text.toLowerCase().includes('shit'));
      }

      now += 1000;
      const tooLong = mgr.sendChatMessage(
        roomA.room.roomCode,
        roomA.playerId,
        'x'.repeat(CHAT_MAX_LENGTH + 5),
        { now }
      );
      assert.equal(tooLong.ok, false);
      if (!tooLong.ok) assert.equal(tooLong.code, 'CHAT_TOO_LONG');

      // 5. Finished human player spectating on table STILL sees & can use Room Chat while >= 2 humans are present
      if (roomA.room.gameState) {
        roomA.room.gameState = {
          ...roomA.room.gameState,
          players: roomA.room.gameState.players.map((p) =>
            p.id === roomA.playerId
              ? { ...p, hand: [], cardCount: 0, finished: true, finishOrder: 1 }
              : p
          ),
        };
      }
      assert.equal(mgr.isChatAvailable(roomA.room.roomCode, roomA.playerId), true);
      now += 1000;
      const spectatorMsg = mgr.sendChatMessage(
        roomA.room.roomCode,
        roomA.playerId,
        'Good luck finishing!',
        { now }
      );
      assert.equal(spectatorMsg.ok, true);

      // Once that finished player clicks Finish Game (leaving only Bob + Bot = 1 human), chat closes
      const finishedSafe = mgr.finishGameForSafePlayer(roomA.room.roomCode, roomA.playerId);
      assert.equal(finishedSafe.ok, true);
      assert.equal(mgr.isChatAvailable(roomA.room.roomCode, joinA.playerId), false);
      now += 1000;
      const afterDepart = mgr.sendChatMessage(roomA.room.roomCode, joinA.playerId, 'Anyone left?', {
        now,
      });
      assert.equal(afterDepart.ok, false);
      if (!afterDepart.ok) assert.equal(afterDepart.code, 'CHAT_UNAVAILABLE');

      // Canceling / closing a room keeps chat history empty
      mgr.cancelRoom(roomB.room.roomCode, roomB.playerId);
      assert.equal(mgr.getChatHistory(roomB.room.roomCode, roomB.playerId).length, 0);
    } finally {
      mgr.disposeAll();
    }
  });

  it('enforces relaxed 6/5s burst and 30/60s sustained rate limits with exact cooldowns', () => {
    const mgr = new RoomManager(createNoopSink());
    let now = 1_700_000_000_000;

    try {
      const room = mgr.createRoom({
        playerName: 'Chatter',
        capacity: 2,
        difficulty: 'medium',
        visibility: 'public',
      });
      assert.equal(room.ok, true);
      if (!room.ok) return;
      assert.equal(mgr.joinRoom({ roomCode: room.room.roomCode, playerName: 'Partner' }).ok, true);
      assert.equal(mgr.startGame(room.room.roomCode, room.playerId).ok, true);

      // 1. Burst window: 6 rapid messages within 5s must ALL succeed
      for (let i = 1; i <= CHAT_BURST_MAX_MESSAGES; i++) {
        const res = mgr.sendChatMessage(room.room.roomCode, room.playerId, `burst ${i}`, { now });
        assert.equal(res.ok, true, `Expected burst message ${i} to succeed`);
        now += 200;
      }

      // 7th message inside the rolling 5s window is rejected with exact retryAfterMs
      const burstBlocked = mgr.sendChatMessage(room.room.roomCode, room.playerId, 'burst 7', {
        now,
      });
      assert.equal(burstBlocked.ok, false);
      if (!burstBlocked.ok) {
        assert.equal(burstBlocked.code, 'CHAT_RATE_LIMITED');
        assert.ok(
          typeof burstBlocked.retryAfterMs === 'number' && burstBlocked.retryAfterMs > 0,
          'Expected positive retryAfterMs on burst limit'
        );
        assert.ok(burstBlocked.error.includes('s'), 'Expected cooldown seconds in error message');
      }

      // Advance past the 5s burst window and verify sending resumes
      now += 5_200;
      const resumed = mgr.sendChatMessage(room.room.roomCode, room.playerId, 'resumed', { now });
      assert.equal(resumed.ok, true);

      // 2. Sustained window: create fresh 2-human room and send 30 messages spaced 1.5s apart (45s total)
      const room2 = mgr.createRoom({
        playerName: 'SustainedUser',
        capacity: 2,
        difficulty: 'medium',
        visibility: 'public',
      });
      assert.equal(room2.ok, true);
      if (!room2.ok) return;
      assert.equal(mgr.joinRoom({ roomCode: room2.room.roomCode, playerName: 'Listener' }).ok, true);
      assert.equal(mgr.startGame(room2.room.roomCode, room2.playerId).ok, true);

      let sustainedNow = 1_700_000_500_000;
      for (let i = 1; i <= CHAT_SUSTAINED_MAX_MESSAGES; i++) {
        const res = mgr.sendChatMessage(room2.room.roomCode, room2.playerId, `steady ${i}`, {
          now: sustainedNow,
        });
        assert.equal(res.ok, true, `Expected sustained message ${i} to succeed`);
        sustainedNow += 1_500;
      }

      // 31st message within the rolling 60s window is rejected with exact remaining cooldown
      const sustainedBlocked = mgr.sendChatMessage(
        room2.room.roomCode,
        room2.playerId,
        'steady 31',
        { now: sustainedNow }
      );
      assert.equal(sustainedBlocked.ok, false);
      if (!sustainedBlocked.ok) {
        assert.equal(sustainedBlocked.code, 'CHAT_RATE_LIMITED');
        assert.equal(sustainedBlocked.retryAfterMs, 15_000);
        assert.ok(sustainedBlocked.error.includes('15s'));
      }

      // After remaining 15s passes, sending succeeds again
      sustainedNow += 15_050;
      const sustainedRecovered = mgr.sendChatMessage(
        room2.room.roomCode,
        room2.playerId,
        'recovered after minute',
        { now: sustainedNow }
      );
      assert.equal(sustainedRecovered.ok, true);
    } finally {
      mgr.disposeAll();
    }
  });

  it('validates chat reports and persists them into the additive chat_reports SQL table', async () => {
    const mgr = new RoomManager(createNoopSink());
    const db = createLastDonkeyDb({ url: ':memory:' });
    const now = 1_700_000_000_000;

    try {
      await db.init();
      const health = await db.verifySchemaHealth();
      assert.equal(health.schemaReady, true);
      assert.equal(health.missingTables.length, 0);
      assert.equal(health.missingIndexes.length, 0);

      const room = mgr.createRoom({
        playerName: 'Alice',
        capacity: 2,
        difficulty: 'medium',
        visibility: 'public',
      });
      assert.equal(room.ok, true);
      if (!room.ok) return;

      const join = mgr.joinRoom({ roomCode: room.room.roomCode, playerName: 'Bob' });
      assert.equal(join.ok, true);
      if (!join.ok) return;
      assert.equal(mgr.startGame(room.room.roomCode, room.playerId).ok, true);

      const msg = mgr.sendChatMessage(room.room.roomCode, join.playerId, 'Rude comment', { now });
      assert.equal(msg.ok, true);
      if (!msg.ok) return;

      // Self-report blocked
      const selfReport = mgr.prepareChatReport(
        room.room.roomCode,
        join.playerId,
        msg.message.id,
        'Spam',
        now
      );
      assert.equal(selfReport.ok, false);

      // Valid report from Alice
      const report = mgr.prepareChatReport(
        room.room.roomCode,
        room.playerId,
        msg.message.id,
        'Harassment or hate speech',
        now
      );
      assert.equal(report.ok, true);
      if (!report.ok) return;
      assert.equal(report.report.reportedPlayerId, join.playerId);
      assert.equal(report.report.reporterPlayerId, room.playerId);
      assert.ok(report.report.retainUntil > report.report.createdAt);

      // Duplicate report by same reporter on same message is rejected
      const dup = mgr.prepareChatReport(
        room.room.roomCode,
        room.playerId,
        msg.message.id,
        'Harassment or hate speech',
        now
      );
      assert.equal(dup.ok, false);

      // Persist using parameterized insert into chat_reports
      await db.execute(
        `INSERT INTO chat_reports (
          id, room_code, match_id, message_id, reporter_player_id, reporter_profile_id,
          reported_player_id, reported_profile_id, reported_sender_name, message_text,
          reason, created_at, retain_until
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          report.report.id,
          report.report.roomCode,
          report.report.matchId,
          report.report.messageId,
          report.report.reporterPlayerId,
          report.report.reporterProfileId,
          report.report.reportedPlayerId,
          report.report.reportedProfileId,
          report.report.reportedSenderName,
          report.report.messageText,
          report.report.reason,
          report.report.createdAt,
          report.report.retainUntil,
        ]
      );

      const res = await db.execute(
        'SELECT room_code, message_text, reason FROM chat_reports WHERE id = ?',
        [report.report.id]
      );
      assert.equal(res.rows.length, 1);
      assert.equal(res.rows[0].room_code, room.room.roomCode);
      assert.equal(res.rows[0].message_text, 'Rude comment');
      assert.equal(res.rows[0].reason, 'Harassment or hate speech');
    } finally {
      mgr.disposeAll();
      db.close();
    }
  });
});
