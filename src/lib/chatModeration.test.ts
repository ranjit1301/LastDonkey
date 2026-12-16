import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  CHAT_EMOJI_CHOICES,
  CHAT_MAX_LENGTH,
  CHAT_QUICK_MESSAGES,
  CHAT_REPORT_REASONS,
  filterChatProfanity,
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
  });
});
