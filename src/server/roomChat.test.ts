import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { RoomManager, type RoomEventSink } from './roomManager';
import { createLastDonkeyDb } from './db';
import { CHAT_MAX_LENGTH, CHAT_RATE_LIMIT_MAX_MESSAGES } from '../lib/chatModeration';

function createNoopSink(): RoomEventSink {
  return {
    onRoomUpdated: () => {},
    onNotification: () => {},
    onRoomClosed: () => {},
  };
}

describe('Server-authoritative online room chat & moderation', () => {
  it('delivers room chat in waiting lobby and active gameplay while strictly isolating rooms and preserving timers', () => {
    const mgr = new RoomManager(createNoopSink());
    let now = 1_700_000_000_000;

    try {
      const roomA = mgr.createRoom({
        playerName: 'Alice',
        capacity: 2,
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

      const roomB = mgr.createRoom({
        playerName: 'Charlie',
        capacity: 2,
        difficulty: 'medium',
        visibility: 'private',
      });
      assert.equal(roomB.ok, true);
      if (!roomB.ok) return;

      // 1. Waiting lobby chat
      const lobbyMsg = mgr.sendChatMessage(roomA.room.roomCode, roomA.playerId, 'Good Game', {
        quickMessage: true,
        now,
      });
      assert.equal(lobbyMsg.ok, true);
      if (!lobbyMsg.ok) return;
      assert.equal(lobbyMsg.message.roomCode, roomA.room.roomCode);
      assert.equal(lobbyMsg.message.senderId, roomA.playerId);
      assert.equal(lobbyMsg.message.senderName, 'Alice');
      assert.equal(lobbyMsg.message.quickMessage, true);

      // Room B must NOT see Room A's messages
      assert.equal(mgr.getChatHistory(roomA.room.roomCode).length, 1);
      assert.equal(mgr.getChatHistory(roomB.room.roomCode).length, 0);

      // Non-member cannot send into Room A
      const spoof = mgr.sendChatMessage(roomA.room.roomCode, roomB.playerId, 'Sneaky message', {
        now,
      });
      assert.equal(spoof.ok, false);
      if (!spoof.ok) assert.equal(spoof.code, 'NOT_IN_ROOM');

      // 2. Active gameplay chat must work AND never alter turn timer deadlines
      const started = mgr.startGame(roomA.room.roomCode, roomA.playerId);
      assert.equal(started.ok, true);
      const deadlineBefore = roomA.room.turnDeadlineAt;
      now += 1000;
      const playMsg = mgr.sendChatMessage(roomA.room.roomCode, joinA.playerId, 'Nice Move', {
        quickMessage: true,
        now,
      });
      assert.equal(playMsg.ok, true);
      const deadlineAfter = roomA.room.turnDeadlineAt;
      assert.equal(deadlineAfter, deadlineBefore);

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

      // Canceling / closing the room clears chat history
      mgr.cancelRoom(roomB.room.roomCode, roomB.playerId);
      assert.equal(mgr.getChatHistory(roomB.room.roomCode).length, 0);
    } finally {
      mgr.disposeAll();
    }
  });

  it('enforces server-side rate limiting against chat flooding', () => {
    const mgr = new RoomManager(createNoopSink());
    let now = 1_700_000_000_000;

    try {
      const room = mgr.createRoom({
        playerName: 'Spammer',
        capacity: 2,
        difficulty: 'medium',
        visibility: 'public',
      });
      assert.equal(room.ok, true);
      if (!room.ok) return;

      // Immediate back-to-back burst within 750ms is blocked
      const m1 = mgr.sendChatMessage(room.room.roomCode, room.playerId, 'msg 1', { now });
      assert.equal(m1.ok, true);
      now += 100;
      const burst = mgr.sendChatMessage(room.room.roomCode, room.playerId, 'msg 2 too fast', {
        now,
      });
      assert.equal(burst.ok, false);
      if (!burst.ok) assert.equal(burst.code, 'CHAT_RATE_LIMITED');

      // Send up to window max spaced 900ms apart
      for (let i = 2; i <= CHAT_RATE_LIMIT_MAX_MESSAGES; i++) {
        now += 900;
        const res = mgr.sendChatMessage(room.room.roomCode, room.playerId, `msg ${i}`, { now });
        assert.equal(res.ok, true, `Expected message ${i} to succeed`);
      }

      // Next message within the 10s rolling window is rate-limited
      now += 900;
      const overflow = mgr.sendChatMessage(room.room.roomCode, room.playerId, 'overflow', { now });
      assert.equal(overflow.ok, false);
      if (!overflow.ok) assert.equal(overflow.code, 'CHAT_RATE_LIMITED');

      // After rolling window expires, sending succeeds again
      now += 10_500;
      const recovered = mgr.sendChatMessage(room.room.roomCode, room.playerId, 'recovered', {
        now,
      });
      assert.equal(recovered.ok, true);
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
