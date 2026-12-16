import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  CHAT_BURST_MAX_MESSAGES,
  CHAT_BURST_WINDOW_MS,
  CHAT_EMOJI_CHOICES,
  CHAT_MAX_LENGTH,
  CHAT_QUICK_MESSAGES,
  CHAT_REPORT_REASONS,
  CHAT_SPEECH_BUBBLE_DURATION_MS,
  CHAT_SUSTAINED_MAX_MESSAGES,
  CHAT_SUSTAINED_WINDOW_MS,
  evaluateChatRateLimit,
  filterChatProfanity,
  isOnlineRoomChatAvailable,
  normalizeChatReportReason,
  sanitizeAndFilterChatMessage,
} from './chatModeration';

describe('Room chat moderation & validation utilities', () => {
  it('masks common profanity without false positives on card-game vocabulary', () => {
    const filtered = filterChatProfanity('What the fuck, stop being a bitch!');
    assert.equal(filtered.filtered, true);
    assert.ok(!filtered.text.toLowerCase().includes('fuck'));
    assert.ok(!filtered.text.toLowerCase().includes('bitch'));
    assert.ok(filtered.text.includes('****'));

    // Normal Rang Vapas / Last Donkey terms must pass untouched
    for (const safePhrase of [
      'Good game everyone!',
      'Donkey card game is classic',
      'Pass the ace of spades',
      'Nice Rang Vapas cut!',
      'Assess the table carefully',
    ]) {
      const result = filterChatProfanity(safePhrase);
      assert.equal(result.filtered, false, `Unexpected profanity match on: ${safePhrase}`);
      assert.equal(result.text, safePhrase);
    }
  });

  it('enforces length limit, collapses control characters, and rejects empty messages', () => {
    const empty = sanitizeAndFilterChatMessage('   \n\t  ');
    assert.equal(empty.ok, false);

    const exact = sanitizeAndFilterChatMessage('a'.repeat(CHAT_MAX_LENGTH));
    assert.equal(exact.ok, true);

    const tooLong = sanitizeAndFilterChatMessage('a'.repeat(CHAT_MAX_LENGTH + 1));
    assert.equal(tooLong.ok, false);
    if (!tooLong.ok) {
      assert.equal(tooLong.code, 'CHAT_TOO_LONG');
    }

    const cleaned = sanitizeAndFilterChatMessage('  Hello\u0007   table\n\nfriend!  ');
    assert.equal(cleaned.ok, true);
    if (cleaned.ok) {
      assert.equal(cleaned.text, 'Hello table friend!');
    }
  });

  it('allows 6 messages per rolling 5 seconds and reports exact burst cooldown on the 7th', () => {
    assert.equal(CHAT_BURST_MAX_MESSAGES, 6);
    assert.equal(CHAT_BURST_WINDOW_MS, 5_000);

    let history: number[] = [];
    const base = 1_700_000_000_000;

    // 6 rapid messages inside 1.5s all succeed (natural fast conversation)
    for (let i = 0; i < 6; i++) {
      const t = base + i * 250;
      const res = evaluateChatRateLimit(history, t);
      assert.equal(res.allowed, true, `Message ${i + 1} should be allowed`);
      history = [...res.prunedTimestamps, t];
    }

    // 7th message at base + 1750ms is burst-limited with exact remaining ms (5000 - 1750 = 3250ms -> 4s)
    const blocked = evaluateChatRateLimit(history, base + 1_750);
    assert.equal(blocked.allowed, false);
    if (!blocked.allowed) {
      assert.equal(blocked.limitKind, 'burst');
      assert.equal(blocked.retryAfterMs, 3_250);
      assert.equal(blocked.retryAfterSeconds, 4);
    }

    // Once oldest message ages past 5,000ms, sending succeeds again
    const recovered = evaluateChatRateLimit(history, base + 5_001);
    assert.equal(recovered.allowed, true);
  });

  it('allows 30 messages per rolling minute and reports exact sustained cooldown on the 31st', () => {
    assert.equal(CHAT_SUSTAINED_MAX_MESSAGES, 30);
    assert.equal(CHAT_SUSTAINED_WINDOW_MS, 60_000);

    let history: number[] = [];
    const base = 1_700_000_100_000;

    // Send 30 messages spaced 1,500ms apart (never hits 6/5s burst since at most 4 in 5s)
    for (let i = 0; i < 30; i++) {
      const t = base + i * 1_500;
      const res = evaluateChatRateLimit(history, t);
      assert.equal(res.allowed, true, `Sustained message ${i + 1} should be allowed`);
      history = [...res.prunedTimestamps, t];
    }

    // 31st message at base + 45_000ms (15_000ms left before oldest drops out of 60s window)
    const blocked = evaluateChatRateLimit(history, base + 45_000);
    assert.equal(blocked.allowed, false);
    assert.equal(blocked.limitKind, 'sustained');
    assert.equal(blocked.retryAfterMs, 15_000);
    assert.equal(blocked.retryAfterSeconds, 15);

    // After rolling 60s window expires for oldest entry, sending succeeds again
    const recovered = evaluateChatRateLimit(history, base + 60_001);
    assert.equal(recovered.allowed, true);
  });

  it('provides required quick messages, safe Unicode emojis, and normalized report reasons', () => {
    assert.deepEqual(
      [...CHAT_QUICK_MESSAGES],
      ['Good Game', 'Nice Move', 'Well Played', 'Oops']
    );
    assert.ok(CHAT_EMOJI_CHOICES.length >= 8);
    assert.ok(CHAT_REPORT_REASONS.length >= 4);

    assert.equal(normalizeChatReportReason('Harassment or hate speech'), 'Harassment or hate speech');
    assert.equal(normalizeChatReportReason(''), CHAT_REPORT_REASONS[0]);
    assert.equal(normalizeChatReportReason('x'.repeat(200)).length, 120);
    assert.ok(
      CHAT_SPEECH_BUBBLE_DURATION_MS >= 3_000 && CHAT_SPEECH_BUBBLE_DURATION_MS <= 4_000,
      `Expected speech bubble duration in 3000..4000ms, got ${CHAT_SPEECH_BUBBLE_DURATION_MS}`
    );
  });

  it('enables Room Chat only during active gameplay and finished-player spectating with >= 2 human players', () => {
    const twoHumansPlusBotSeats = [
      { playerId: 'h1', type: 'human' as const },
      { playerId: 'h2', type: 'human' as const },
      { playerId: 'b1', type: 'bot' as const },
    ];

    // Disabled in waiting lobbies (public/private) and finished results
    assert.equal(
      isOnlineRoomChatAvailable({
        status: 'waiting',
        yourPlayerId: 'h1',
        seats: twoHumansPlusBotSeats,
      }),
      false
    );
    assert.equal(
      isOnlineRoomChatAvailable({
        status: 'finished',
        yourPlayerId: 'h1',
        seats: twoHumansPlusBotSeats,
      }),
      false
    );

    // Disabled in active gameplay when fewer than 2 human players are present (1 human + bots)
    assert.equal(
      isOnlineRoomChatAvailable({
        status: 'playing',
        yourPlayerId: 'h1',
        seats: [
          { playerId: 'h1', type: 'human' },
          { playerId: 'b1', type: 'bot' },
          { playerId: 'b2', type: 'bot' },
        ],
      }),
      false
    );

    // Enabled during active gameplay with >= 2 human players
    assert.equal(
      isOnlineRoomChatAvailable({
        status: 'playing',
        yourPlayerId: 'h1',
        seats: twoHumansPlusBotSeats,
        gamePlayers: [
          { id: 'h1', type: 'human', removed: false },
          { id: 'h2', type: 'human', removed: false },
          { id: 'b1', type: 'bot', removed: false },
        ],
      }),
      true
    );

    // Enabled for a finished human spectator while another human player is still playing
    assert.equal(
      isOnlineRoomChatAvailable({
        status: 'playing',
        yourPlayerId: 'h1',
        seats: twoHumansPlusBotSeats,
        gamePlayers: [
          { id: 'h1', type: 'human', removed: false, departedSafe: false },
          { id: 'h2', type: 'human', removed: false, departedSafe: false },
          { id: 'b1', type: 'bot', removed: false },
        ],
      }),
      true
    );

    // Disabled if second human is removed or departedSafe leaving < 2 humans present
    assert.equal(
      isOnlineRoomChatAvailable({
        status: 'playing',
        yourPlayerId: 'h2',
        seats: twoHumansPlusBotSeats,
        gamePlayers: [
          { id: 'h1', type: 'human', removed: true },
          { id: 'h2', type: 'human', removed: false },
          { id: 'b1', type: 'bot', removed: false },
        ],
      }),
      false
    );
    assert.equal(
      isOnlineRoomChatAvailable({
        status: 'playing',
        yourPlayerId: 'h2',
        seats: [
          { playerId: 'h2', type: 'human' },
          { playerId: 'b1', type: 'bot' },
        ],
        gamePlayers: [
          { id: 'h1', type: 'human', removed: false, departedSafe: true },
          { id: 'h2', type: 'human', removed: false },
          { id: 'b1', type: 'bot', removed: false },
        ],
      }),
      false
    );

    // Disabled for a viewer who was removed from an ongoing game even if 2 other humans remain
    assert.equal(
      isOnlineRoomChatAvailable({
        status: 'playing',
        yourPlayerId: 'h3',
        removedFromOngoingGame: true,
        seats: [
          { playerId: 'h1', type: 'human' },
          { playerId: 'h2', type: 'human' },
          { playerId: 'h3', type: 'human' },
        ],
      }),
      false
    );
  });
});

