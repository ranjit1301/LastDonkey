import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import {
  DEFAULT_FOXY_TUTORIAL_PREFS,
  evaluateTutorialAction,
  FOXY_POSE_URLS,
  FOXY_TUTORIAL_STEPS,
  hasSeenFoxyTutorial,
  loadFoxyTutorialPrefs,
  markFoxyTutorialSeen,
  saveFoxyTutorialPrefs,
  type TutorialRuleKey,
} from './foxyTutorial.ts';
import {
  createFoxyVoiceController,
  FOXY_VOICE_MANIFEST,
  getFoxyVoiceClip,
} from './foxyVoice.ts';

describe('Foxy Interactive Tutorial', () => {
  it('bundles all 4 optimized Foxy expression assets on disk', () => {
    const expressions = Object.keys(FOXY_POSE_URLS) as Array<keyof typeof FOXY_POSE_URLS>;
    assert.deepEqual(expressions.sort(), ['encouraging', 'happy', 'laughing', 'teaching']);

    for (const expr of expressions) {
      const rel = FOXY_POSE_URLS[expr].replace(/^\/+/, '');
      const diskPath = path.join(process.cwd(), 'public', rel);
      assert.equal(fs.existsSync(diskPath), true, `Missing Foxy pose image: ${diskPath}`);
      const sizeBytes = fs.statSync(diskPath).size;
      assert.ok(sizeBytes > 2000 && sizeBytes < 120_000, `Unexpected size for ${expr}: ${sizeBytes}`);
    }
  });

  it('covers every required Last Donkey rule in sequential interactive steps', () => {
    const requiredRules: TutorialRuleKey[] = [
      'objective',
      'opening_ace',
      'following_suit',
      'successful_trick',
      'next_player_lead',
      'cutting_trick',
      'collecting_cards',
      'finishing_safe',
      're_entry',
      'determining_donkey',
    ];

    assert.equal(FOXY_TUTORIAL_STEPS.length, 10);
    assert.deepEqual(
      FOXY_TUTORIAL_STEPS.map((s) => s.ruleKey),
      requiredRules
    );

    // Every step intro & wrong-move clip ID must exist in FOXY_VOICE_MANIFEST
    for (const step of FOXY_TUTORIAL_STEPS) {
      assert.ok(getFoxyVoiceClip(step.introVoiceClipId), `Missing clip ${step.introVoiceClipId}`);
      assert.ok(
        getFoxyVoiceClip(step.wrongMoveVoiceClipId),
        `Missing wrong clip ${step.wrongMoveVoiceClipId}`
      );
    }
    assert.ok(FOXY_VOICE_MANIFEST.length >= 20);
  });

  it('enforces exact Last Donkey rules on every interactive step with friendly wrong feedback and funny reactions', () => {
    // Step 2: Opening with A♠
    const stepAce = FOXY_TUTORIAL_STEPS.find((s) => s.id === 'opening_ace')!;
    const badAce = evaluateTutorialAction(stepAce, 'hearts-13');
    assert.equal(badAce.accepted, false);
    assert.ok(badAce.feedbackSpeech?.includes('Ace of Spades'));
    const goodAce = evaluateTutorialAction(stepAce, 'spades-14');
    assert.equal(goodAce.accepted, true);
    assert.equal(goodAce.outcome?.expression, 'laughing');
    assert.ok(getFoxyVoiceClip(goodAce.outcome!.voiceClipId));

    // Step 3: Following Suit (Hearts)
    const stepFollow = FOXY_TUTORIAL_STEPS.find((s) => s.id === 'follow_suit')!;
    assert.equal(evaluateTutorialAction(stepFollow, 'clubs-13').accepted, false);
    assert.equal(evaluateTutorialAction(stepFollow, 'hearts-9').accepted, true);
    assert.equal(evaluateTutorialAction(stepFollow, 'hearts-3').accepted, true);

    // Step 4: Successful Trick & Next-Player Selection (K♦ beats 10♦)
    const stepSuccess = FOXY_TUTORIAL_STEPS.find((s) => s.id === 'successful_trick')!;
    assert.equal(evaluateTutorialAction(stepSuccess, 'diamonds-4').accepted, false);
    const goodSuccess = evaluateTutorialAction(stepSuccess, 'diamonds-13');
    assert.equal(goodSuccess.accepted, true);
    assert.equal(goodSuccess.outcome?.bannerTone, 'success');

    // Step 5: Leading Next Trick (accepts any card in hand)
    const stepLead = FOXY_TUTORIAL_STEPS.find((s) => s.id === 'lead_next_trick')!;
    assert.equal(evaluateTutorialAction(stepLead, 'clubs-8').accepted, true);
    assert.equal(evaluateTutorialAction(stepLead, 'hearts-5').accepted, true);
    assert.equal(evaluateTutorialAction(stepLead, 'spades-11').accepted, true);

    // Step 6: Cutting a Trick (zero Clubs -> off-suit cut)
    const stepCut = FOXY_TUTORIAL_STEPS.find((s) => s.id === 'cutting_trick')!;
    const goodCut = evaluateTutorialAction(stepCut, 'diamonds-14');
    assert.equal(goodCut.accepted, true);
    assert.equal(goodCut.outcome?.bannerTone, 'failed');
    assert.equal(goodCut.outcome?.centerPlaysAfter.some((p) => p.isCut), true);

    // Step 7: Collecting Cards Quiz (only Chotu K♣ is correct)
    const stepCollect = FOXY_TUTORIAL_STEPS.find((s) => s.id === 'collecting_cards')!;
    assert.equal(evaluateTutorialAction(stepCollect, 'surili').accepted, false);
    assert.equal(evaluateTutorialAction(stepCollect, 'you').accepted, false);
    const goodCollect = evaluateTutorialAction(stepCollect, 'chotu');
    assert.equal(goodCollect.accepted, true);
    assert.equal(
      goodCollect.outcome?.seatsAfter.find((s) => s.id === 'chotu')?.penaltyDelta,
      3
    );

    // Step 8: Finishing Safe
    const stepSafe = FOXY_TUTORIAL_STEPS.find((s) => s.id === 'finishing_safe')!;
    const goodSafe = evaluateTutorialAction(stepSafe, 'spades-5');
    assert.equal(goodSafe.accepted, true);
    assert.equal(goodSafe.outcome?.playerHandAfter.length, 0);
    assert.equal(goodSafe.outcome?.seatsAfter.find((s) => s.id === 'you')?.isSafe, true);

    // Step 9: Re-Entry Rule (No last-card protection when highest led card is cut)
    const stepReentry = FOXY_TUTORIAL_STEPS.find((s) => s.id === 're_entry')!;
    const goodReentry = evaluateTutorialAction(stepReentry, 'hearts-14');
    assert.equal(goodReentry.accepted, true);
    assert.equal(goodReentry.outcome?.playerHandAfter.length, 3);
    assert.equal(
      goodReentry.outcome?.seatsAfter.find((s) => s.id === 'you')?.penaltyDelta,
      3
    );

    // Step 10: Determining the Last Donkey
    const stepDonkey = FOXY_TUTORIAL_STEPS.find((s) => s.id === 'determining_donkey')!;
    const goodDonkey = evaluateTutorialAction(stepDonkey, 'diamonds-4');
    assert.equal(goodDonkey.accepted, true);
    assert.equal(goodDonkey.outcome?.seatsAfter.find((s) => s.id === 'chotu')?.isDonkey, true);
    assert.equal(goodDonkey.outcome?.seatsAfter.find((s) => s.id === 'you')?.isSafe, true);
  });

  it('persists first-time seen status and Mute/Subtitle prefs cleanly in localStorage without touching profile or room keys', () => {
    const backing = new Map<string, string>();
    const prevStorage = (globalThis as { localStorage?: Storage }).localStorage;
    (globalThis as { localStorage?: Storage }).localStorage = {
      getItem: (k: string) => backing.get(k) ?? null,
      setItem: (k: string, v: string) => {
        backing.set(k, v);
      },
      removeItem: (k: string) => {
        backing.delete(k);
      },
      clear: () => backing.clear(),
      key: (i: number) => Array.from(backing.keys())[i] ?? null,
      get length() {
        return backing.size;
      },
    } as Storage;

    try {
      assert.equal(hasSeenFoxyTutorial(), false);
      assert.deepEqual(loadFoxyTutorialPrefs(), DEFAULT_FOXY_TUTORIAL_PREFS);

      markFoxyTutorialSeen();
      assert.equal(hasSeenFoxyTutorial(), true);

      saveFoxyTutorialPrefs({ muted: true, subtitlesEnabled: false });
      assert.deepEqual(loadFoxyTutorialPrefs(), { muted: true, subtitlesEnabled: false });

      // Ensure only tutorial-namespaced keys were written
      for (const key of backing.keys()) {
        assert.ok(key.startsWith('last_donkey_foxy_tutorial_'), `Unexpected storage key: ${key}`);
      }
    } finally {
      (globalThis as { localStorage?: Storage }).localStorage = prevStorage;
    }
  });

  it('degrades voice playback gracefully when bundled audio files are absent without throwing', async () => {
    let speaking = false;
    const ctrl = createFoxyVoiceController({
      onSpeakingChange: (s) => {
        speaking = s;
      },
    });
    const played = await ctrl.play('step_welcome_intro', { muted: false });
    assert.equal(played, false);
    assert.equal(speaking, false);
    assert.equal(ctrl.getAvailability(), 'missing');
    ctrl.dispose();
  });

  it('keeps tutorial hand cards enabled (playable) during play_card steps and keeps FoxyMascot non-blocking', () => {
    const screenSrc = fs.readFileSync(
      path.join(process.cwd(), 'src', 'screens', 'FoxyTutorialScreen.tsx'),
      'utf8'
    );
    const mascotSrc = fs.readFileSync(
      path.join(process.cwd(), 'src', 'components', 'FoxyMascot.tsx'),
      'utf8'
    );

    // Regression guard: PlayingCard defaults playable=false (disabled button) unless playable={isInteractive} is passed
    assert.match(screenSrc, /playable=\{isInteractive\}/);
    assert.match(screenSrc, /onClick=\{isInteractive \? \(\) => handleAction\(card\.id\) : undefined\}/);
    assert.match(screenSrc, /touch-manipulation/);

    // Regression guard: FoxyMascot and subtitle bar must never block card or button taps
    assert.match(mascotSrc, /className="pointer-events-none flex items-start/);
    assert.match(screenSrc, /data-testid="tutorial-subtitle-bar"\s+className="pointer-events-none/);
  });
});

