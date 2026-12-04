import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  EMOJI_COOLDOWN_MS,
  EMOJI_DISPLAY_DURATION_MS,
  getTableEmojiById,
  isValidTableEmojiId,
  TABLE_EMOJIS,
} from './tableEmojis.ts';
import {
  computePeerAudioMuted,
  mapMicrophoneError,
  resolveEffectiveMicTransmission,
  shouldInitiateWebRtcOffer,
} from './voiceChatClient.ts';

describe('Table Emoji Communication Catalog & Helpers', () => {
  it('defines all expected entertaining table reactions with unique IDs and valid cooldowns', () => {
    assert.equal(TABLE_EMOJIS.length, 10);
    const ids = new Set(TABLE_EMOJIS.map((e) => e.id));
    assert.equal(ids.size, 10);

    for (const required of ['laugh', 'tease', 'revenge', 'cry', 'angry', 'shock', 'applause', 'donkey']) {
      assert.equal(isValidTableEmojiId(required), true, `Missing required emoji ${required}`);
      const def = getTableEmojiById(required);
      assert.ok(def && def.emoji.length > 0 && def.label.length > 0);
    }

    assert.equal(isValidTableEmojiId('invalid-emoji'), false);
    assert.equal(getTableEmojiById('invalid-emoji'), null);
    assert.equal(getTableEmojiById(null), null);
    assert.ok(EMOJI_COOLDOWN_MS >= 1500 && EMOJI_COOLDOWN_MS <= 5000);
    assert.ok(EMOJI_DISPLAY_DURATION_MS >= 2000);
  });
});

describe('WebRTC Private-Room Voice Chat Helpers', () => {
  it('picks exactly one glare-free offer initiator for every distinct pair of peers', () => {
    const pairs: Array<[string, string]> = [
      ['p-alpha', 'p-beta'],
      ['player-1', 'player-2'],
      ['seat-0', 'seat-5'],
      ['z-host', 'a-guest'],
    ];

    for (const [a, b] of pairs) {
      const aInitiates = shouldInitiateWebRtcOffer(a, b);
      const bInitiates = shouldInitiateWebRtcOffer(b, a);
      assert.notEqual(
        aInitiates,
        bInitiates,
        `Exactly one of (${a}, ${b}) must initiate WebRTC offer`
      );
    }

    assert.equal(shouldInitiateWebRtcOffer('same-id', 'same-id'), false);
    assert.equal(shouldInitiateWebRtcOffer('', 'peer-1'), false);
  });

  it('computes effective local mic transmission across Open Mic, Push-to-Talk, and muted states', () => {
    // Not joined -> never transmit
    assert.equal(
      resolveEffectiveMicTransmission({ joined: false, micMuted: false, mode: 'open', pttPressed: true }),
      false
    );
    // Open mic unmuted -> transmits
    assert.equal(
      resolveEffectiveMicTransmission({ joined: true, micMuted: false, mode: 'open', pttPressed: false }),
      true
    );
    // Open mic muted -> silent
    assert.equal(
      resolveEffectiveMicTransmission({ joined: true, micMuted: true, mode: 'open', pttPressed: true }),
      false
    );
    // Push-to-talk unpressed -> silent
    assert.equal(
      resolveEffectiveMicTransmission({ joined: true, micMuted: false, mode: 'ptt', pttPressed: false }),
      false
    );
    // Push-to-talk pressed & unmuted -> transmits
    assert.equal(
      resolveEffectiveMicTransmission({ joined: true, micMuted: false, mode: 'ptt', pttPressed: true }),
      true
    );
    // Push-to-talk pressed while mic is muted -> stays silent
    assert.equal(
      resolveEffectiveMicTransmission({ joined: true, micMuted: true, mode: 'ptt', pttPressed: true }),
      false
    );
  });

  it('computes per-peer speaker muting combining global speaker toggle and individual mute list', () => {
    const mutedSet = new Set(['peer-2']);
    assert.equal(computePeerAudioMuted({ speakerMuted: false, mutedPeerIds: mutedSet, peerId: 'peer-1' }), false);
    assert.equal(computePeerAudioMuted({ speakerMuted: false, mutedPeerIds: mutedSet, peerId: 'peer-2' }), true);
    assert.equal(computePeerAudioMuted({ speakerMuted: true, mutedPeerIds: mutedSet, peerId: 'peer-1' }), true);
    assert.equal(computePeerAudioMuted({ speakerMuted: true, mutedPeerIds: new Set(), peerId: 'peer-3' }), true);
  });

  it('maps device microphone errors to clear, actionable messages', () => {
    assert.match(mapMicrophoneError({ name: 'NotAllowedError' }), /permission/i);
    assert.match(mapMicrophoneError({ name: 'NotFoundError' }), /no microphone/i);
    assert.match(mapMicrophoneError({ name: 'NotReadableError' }), /busy/i);
    assert.match(mapMicrophoneError({ name: 'SecurityError' }), /https/i);
    assert.match(mapMicrophoneError(new Error('unknown')), /microphone/i);
  });
});
