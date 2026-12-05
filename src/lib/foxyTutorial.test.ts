import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { getLegalCards } from '../engine/index.ts';
import {
  advanceGuidedPracticeRound,
  buildDeterministicPracticeHands,
  createGuidedPracticeState,
  createPracticeNarrationGuard,
  getGuidedPracticeCoaching,
  getGuidedPracticeWelcomeCoaching,
  getIllegalCardExplanation,
  playGuidedPracticeHumanCard,
  PRACTICE_BOT_CHOTU_ID,
  PRACTICE_BOT_SURILI_ID,
  PRACTICE_HUMAN_ID,
  stepGuidedPracticeBotTurn,
} from './foxyPractice.ts';
import {
  derivePlayerExpressionStates,
  getRangVapasReactionForOutcome,
} from './facialExpressions.ts';
import {
  ALL_ASCENDING_RANKS,
  clearFoxyTutorialProgress,
  DEFAULT_FOXY_TUTORIAL_PREFS,
  evaluateStage1Exercise,
  evaluateStage2Action,
  FOXY_POSE_URLS,
  hasExistingUserFootprint,
  loadFoxyTutorialPrefs,
  loadFoxyTutorialProgress,
  readTutorialPromptState,
  recordTutorialPromptChoice,
  saveFoxyTutorialPrefs,
  saveFoxyTutorialProgress,
  shouldShowLearnToPlayPrompt,
  STAGE_1_LESSONS,
  STAGE_2_LESSONS,
  tText,
} from './foxyTutorial.ts';
import {
  createFoxyVoiceController,
  FOXY_AUDIO_BASE_PATH,
  FOXY_AUDIO_CACHE_VERSION,
  FOXY_AUDIO_MANIFEST_V2,
  getFoxyAudioUrl,
  getFoxyVoiceClipV2,
} from './foxyVoice.ts';

function withMockLocalStorage(fn: (backing: Map<string, string>) => void | Promise<void>) {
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

  const restore = () => {
    (globalThis as { localStorage?: Storage }).localStorage = prevStorage;
  };

  try {
    const out = fn(backing);
    if (out && typeof (out as Promise<void>).then === 'function') {
      return (out as Promise<void>).finally(restore);
    }
    restore();
    return out;
  } catch (err) {
    restore();
    throw err;
  }
}

describe('Foxy Redesigned 3-Stage Tutorial', () => {
  it('bundles all 4 optimized Foxy mascot expression images on disk', () => {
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

  it('handles first-time launch, existing user launch, skipping, restart after skip, and invite/reconnect bypass', () => {
    // 1. First-time user on normal launch sees dismissible prompt (and App never auto-redirects)
    withMockLocalStorage(() => {
      assert.equal(hasExistingUserFootprint(), false);
      assert.equal(
        shouldShowLearnToPlayPrompt({
          hasIncomingInvite: false,
          hasStoredSession: false,
        }),
        true
      );
    });

    // 2. Existing user with saved settings, guest profile, or legacy seen key is NOT prompted
    for (const existingKey of [
      'last_donkey_settings_v2',
      'last_donkey_profile_v1',
      'last_donkey_foxy_tutorial_seen_v1',
    ]) {
      withMockLocalStorage((store) => {
        store.set(existingKey, existingKey.endsWith('_v1') ? '1' : '{"playerName":"Ranjit"}');
        assert.equal(hasExistingUserFootprint(), true, `Should detect existing user via ${existingKey}`);
        assert.equal(
          shouldShowLearnToPlayPrompt({
            hasIncomingInvite: false,
            hasStoredSession: false,
          }),
          false
        );
      });
    }

    // 3 & 4. Skipping the tutorial persists across app restarts and updates
    withMockLocalStorage((store) => {
      assert.equal(
        shouldShowLearnToPlayPrompt({ hasIncomingInvite: false, hasStoredSession: false }),
        true
      );
      recordTutorialPromptChoice('skipped');
      assert.equal(readTutorialPromptState()?.choice, 'skipped');
      assert.equal(store.get('last_donkey_foxy_tutorial_seen_v1'), '1');
      // Simulate fresh launch / restart reading same localStorage
      assert.equal(
        shouldShowLearnToPlayPrompt({ hasIncomingInvite: false, hasStoredSession: false }),
        false
      );
    });

    // 5. Invitation links, deep links, and session reconnects ALWAYS bypass tutorial prompts
    withMockLocalStorage(() => {
      assert.equal(
        shouldShowLearnToPlayPrompt({ hasIncomingInvite: true, hasStoredSession: false }),
        false
      );
      assert.equal(
        shouldShowLearnToPlayPrompt({ hasIncomingInvite: false, hasStoredSession: true }),
        false
      );
      assert.equal(
        shouldShowLearnToPlayPrompt({
          hasIncomingInvite: false,
          hasStoredSession: false,
          hasActiveOnlineRoom: true,
        }),
        false
      );
    });

    // Regression check: App.tsx must NEVER auto-redirect to tutorial screen on mount
    const appSrc = fs.readFileSync(path.join(process.cwd(), 'src', 'App.tsx'), 'utf8');
    assert.doesNotMatch(appSrc, /if\s*\([^)]*!hasSeenFoxyTutorial\(\)\)\s*\{\s*setScreen\('tutorial'\)/);
  });

  it('implements Stage 1 (Know Your Cards) in exact required order with interactive exercises and unlimited retries', () => {
    assert.equal(STAGE_1_LESSONS.length, 7);
    assert.deepEqual(
      STAGE_1_LESSONS.map((l) => l.id),
      [
        's1_01_welcome',
        's1_02_deck',
        's1_03_suits',
        's1_04_card_names',
        's1_05_card_strength',
        's1_06_suit_exercise',
        's1_07_strength_exercise',
      ]
    );

    // Exact beginner welcome, deck, suits, names, and strength order
    assert.equal(
      STAGE_1_LESSONS[0].instruction.en,
      "Hi! I'm Foxy. Never played cards before? Don't worry, I'll teach you!"
    );
    assert.equal(
      STAGE_1_LESSONS[1].instruction.en,
      "A deck contains 52 cards. We don't use Jokers in this game."
    );
    assert.equal(
      STAGE_1_LESSONS[2].instruction.en,
      'There are four suits: Spades, Hearts, Clubs and Diamonds. Each suit has 13 cards.'
    );
    assert.equal(
      STAGE_1_LESSONS[3].instruction.en,
      'J means Jack, Q means Queen, K means King and A means Ace.'
    );
    assert.deepEqual(ALL_ASCENDING_RANKS, [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14]);

    // Lesson 6: Suit identification exercise (wrong retries allowed, then right)
    const suitLesson = STAGE_1_LESSONS[5];
    assert.equal(evaluateStage1Exercise(suitLesson, 0, 'spades-8').accepted, false);
    assert.equal(evaluateStage1Exercise(suitLesson, 0, 'clubs-5').accepted, false);
    assert.equal(evaluateStage1Exercise(suitLesson, 0, 'hearts-12').accepted, true);
    assert.equal(evaluateStage1Exercise(suitLesson, 1, 'diamonds-6').accepted, false);
    assert.equal(evaluateStage1Exercise(suitLesson, 1, 'spades-14').accepted, true);

    // Lesson 7: Card strength comparison exercise
    const strengthLesson = STAGE_1_LESSONS[6];
    assert.equal(evaluateStage1Exercise(strengthLesson, 0, 'hearts-7').accepted, false);
    assert.equal(evaluateStage1Exercise(strengthLesson, 0, 'hearts-13').accepted, true);
    assert.equal(evaluateStage1Exercise(strengthLesson, 1, 'spades-12').accepted, false);
    assert.equal(evaluateStage1Exercise(strengthLesson, 1, 'spades-14').accepted, true);
  });

  it('implements Stage 2 (Learn Last Donkey) with all 13 rules individually in exact required order', () => {
    assert.equal(STAGE_2_LESSONS.length, 13);
    assert.deepEqual(
      STAGE_2_LESSONS.map((l) => l.ruleKey),
      [
        'objective',
        'distribution',
        'starting',
        'playing_order',
        'following_suit',
        'completed_round',
        'next_leader',
        'rang_vapas',
        'collecting_cards',
        'starting_again',
        'finishing_safe',
        're_entry',
        'last_donkey',
      ]
    );

    // Lesson 3: Starting with A♠
    const l3 = STAGE_2_LESSONS[2];
    assert.equal(evaluateStage2Action(l3, 'hearts-13').accepted, false);
    assert.equal(evaluateStage2Action(l3, 'spades-14').accepted, true);

    // Lesson 5: Following suit
    const l5 = STAGE_2_LESSONS[4];
    assert.equal(evaluateStage2Action(l5, 'clubs-13').accepted, false);
    assert.equal(evaluateStage2Action(l5, 'hearts-9').accepted, true);
    assert.equal(evaluateStage2Action(l5, 'hearts-3').accepted, true);

    // Lesson 6: Completed round (cards vanish permanently)
    const l6 = STAGE_2_LESSONS[5];
    assert.equal(evaluateStage2Action(l6, 'clubs-8').accepted, false);
    const l6Ok = evaluateStage2Action(l6, 'diamonds-13');
    assert.equal(l6Ok.accepted, true);
    assert.equal(l6Ok.outcome?.cardsVanished, true);

    // Lesson 7: Next leader (any card accepted)
    const l7 = STAGE_2_LESSONS[6];
    assert.equal(evaluateStage2Action(l7, 'clubs-8').accepted, true);

    // Lesson 8: Rang Vapas cut
    const l8 = STAGE_2_LESSONS[7];
    const l8Ok = evaluateStage2Action(l8, 'diamonds-14');
    assert.equal(l8Ok.accepted, true);
    assert.equal(l8Ok.outcome?.centerPlaysAfter.some((p) => p.isCut), true);

    // Lesson 9: Collecting cards quiz
    const l9 = STAGE_2_LESSONS[8];
    assert.equal(evaluateStage2Action(l9, 'surili').accepted, false);
    assert.equal(evaluateStage2Action(l9, 'you').accepted, false);
    const l9Ok = evaluateStage2Action(l9, 'chotu');
    assert.equal(l9Ok.accepted, true);
    assert.equal(l9Ok.outcome?.seatsAfter.find((s) => s.id === 'chotu')?.penaltyDelta, 3);

    // Lesson 10: Collector starts again
    const l10 = STAGE_2_LESSONS[9];
    assert.equal(evaluateStage2Action(l10, 'chotu-leads').accepted, true);

    // Lesson 11: Finishing safely
    const l11 = STAGE_2_LESSONS[10];
    const l11Ok = evaluateStage2Action(l11, 'spades-5');
    assert.equal(l11Ok.accepted, true);
    assert.equal(l11Ok.outcome?.playerHandAfter.length, 0);
    assert.equal(l11Ok.outcome?.seatsAfter.find((s) => s.id === 'you')?.isSafe, true);

    // Lesson 12: Re-entry
    const l12 = STAGE_2_LESSONS[11];
    const l12Ok = evaluateStage2Action(l12, 'hearts-14');
    assert.equal(l12Ok.accepted, true);
    assert.equal(l12Ok.outcome?.playerHandAfter.length, 3);

    // Lesson 13: Last Donkey
    const l13 = STAGE_2_LESSONS[12];
    const l13Ok = evaluateStage2Action(l13, 'diamonds-4');
    assert.equal(l13Ok.accepted, true);
    assert.equal(l13Ok.outcome?.seatsAfter.find((s) => s.id === 'chotu')?.isDonkey, true);
  });

  it('persists tutorial language preferences and stage progress cleanly for resume/restart', () => {
    withMockLocalStorage((store) => {
      assert.deepEqual(loadFoxyTutorialPrefs(), DEFAULT_FOXY_TUTORIAL_PREFS);
      saveFoxyTutorialPrefs({ muted: true, subtitlesEnabled: false, language: 'te' });
      assert.deepEqual(loadFoxyTutorialPrefs(), {
        muted: true,
        subtitlesEnabled: false,
        language: 'te',
      });

      assert.equal(loadFoxyTutorialProgress(), null);
      saveFoxyTutorialProgress({
        stage: 'stage2',
        stepIndex: 7,
        completedStages: ['stage1'],
        updatedAt: 123456,
      });
      const loaded = loadFoxyTutorialProgress();
      assert.equal(loaded?.stage, 'stage2');
      assert.equal(loaded?.stepIndex, 7);
      assert.deepEqual(loaded?.completedStages, ['stage1']);

      clearFoxyTutorialProgress();
      assert.equal(loadFoxyTutorialProgress(), null);

      // Ensure only tutorial-namespaced keys were touched
      for (const key of store.keys()) {
        assert.ok(key.startsWith('last_donkey_foxy_tutorial_'), `Unexpected key: ${key}`);
      }
    });
  });

  it('runs Stage 3 Guided Practice on the real engine with deterministic setup, bilingual coaching, and strict stats isolation', () => {
    const hands = buildDeterministicPracticeHands();
    assert.equal(hands.length, 3);
    // Player holds A♠ and zero Clubs (for Rang Vapas demonstration)
    assert.equal(hands[0].some((c) => c.id === 'spades-14'), true);
    assert.equal(hands[0].some((c) => c.suit === 'clubs'), false);

    let state = createGuidedPracticeState('solar-knight', 'deterministic');
    assert.equal(state.phase, 'playing');
    assert.equal(state.currentTurnPlayerId, PRACTICE_HUMAN_ID);

    // First turn strictly requires A♠
    const legal1 = getLegalCards(state, PRACTICE_HUMAN_ID);
    assert.deepEqual(legal1.map((c) => c.id), ['spades-14']);

    // Illegal card explanation in both English and Telugu
    const wrongCard = state.players[0].hand.find((c) => c.id !== 'spades-14')!;
    const enExplain = getIllegalCardExplanation(state, wrongCard, 'en');
    const teExplain = getIllegalCardExplanation(state, wrongCard, 'te');
    assert.ok(enExplain.speech.includes('Ace of Spades'));
    assert.ok(teExplain.speech.includes('A♠'));

    // Play A♠ and let both bots follow suit using real engine
    const played = playGuidedPracticeHumanCard(state, 'spades-14');
    assert.equal(played.ok, true);
    if (!played.ok) return;
    state = played.state;
    state = stepGuidedPracticeBotTurn(state);
    state = stepGuidedPracticeBotTurn(state);

    assert.equal(state.phase, 'trick_result');
    assert.equal(state.lastOutcome?.type, 'success');

    const enAfter = getGuidedPracticeCoaching(state, 'en');
    const teAfter = getGuidedPracticeCoaching(state, 'te');
    assert.ok(enAfter.speech.includes('vanished'));
    assert.ok(teAfter.speech.length > 10);

    // Continue to next round
    state = advanceGuidedPracticeRound(state);
    assert.equal(state.phase, 'playing');
    assert.equal(state.currentTurnPlayerId, PRACTICE_HUMAN_ID);

    // Complete entire practice game safely to verify engine termination
    let safety = 0;
    while (state.phase !== 'finished' && safety < 80) {
      safety++;
      if (state.phase === 'trick_result') {
        state = advanceGuidedPracticeRound(state);
      } else if (state.currentTurnPlayerId === PRACTICE_HUMAN_ID) {
        const legal = getLegalCards(state, PRACTICE_HUMAN_ID);
        assert.ok(legal.length > 0);
        const res = playGuidedPracticeHumanCard(state, legal[0].id);
        assert.equal(res.ok, true);
        if (res.ok) state = res.state;
      } else {
        state = stepGuidedPracticeBotTurn(state);
      }
    }
    assert.equal(state.phase, 'finished');
    assert.ok(state.donkeyPlayerId !== null);

    // Strict isolation guard: Guided Practice never submits stats or touches multiplayer client
    const practiceLibSrc = fs.readFileSync(
      path.join(process.cwd(), 'src', 'lib', 'foxyPractice.ts'),
      'utf8'
    );
    const practiceUiSrc = fs.readFileSync(
      path.join(process.cwd(), 'src', 'components', 'FoxyGuidedPractice.tsx'),
      'utf8'
    );
    for (const src of [practiceLibSrc, practiceUiSrc]) {
      assert.doesNotMatch(src, /submitPracticeMatch|profileClient|MultiplayerClient/);
    }
  });

  it('disables outdated V1 audio clips, validates complete EN/TE V2 manifest, and falls back gracefully to subtitles', async () => {
    // Outdated V1 clip IDs must return null
    assert.equal(getFoxyVoiceClipV2('step_welcome_intro', 'en'), null);
    assert.equal(getFoxyVoiceClipV2('step_opening_ace_intro', 'en'), null);

    // Every Stage 1 & Stage 2 lesson intro clip must exist in both English and Telugu
    for (const l of STAGE_1_LESSONS) {
      assert.ok(getFoxyVoiceClipV2(l.introClipId, 'en'), `Missing EN clip ${l.introClipId}`);
      assert.ok(getFoxyVoiceClipV2(l.introClipId, 'te'), `Missing TE clip ${l.introClipId}`);
      assert.ok(tText(l.instruction, 'te').length > 4);
    }
    for (const l of STAGE_2_LESSONS) {
      assert.ok(getFoxyVoiceClipV2(l.introClipId, 'en'), `Missing EN clip ${l.introClipId}`);
      assert.ok(getFoxyVoiceClipV2(l.introClipId, 'te'), `Missing TE clip ${l.introClipId}`);
      assert.ok(tText(l.introSpeech, 'te').length > 4);
    }

    // All manifest paths use V2 folder only
    assert.ok(FOXY_AUDIO_MANIFEST_V2.length >= 60);
    for (const entry of FOXY_AUDIO_MANIFEST_V2) {
      assert.ok(entry.path.startsWith(`${FOXY_AUDIO_BASE_PATH}/${entry.language}/`));
      assert.ok(entry.filename.endsWith('.mp3'));
      assert.ok(entry.dialogue.trim().length > 0);
    }

    // Missing audio degrades silently to subtitles without throwing
    let speaking = false;
    const ctrl = createFoxyVoiceController({
      onSpeakingChange: (s) => {
        speaking = s;
      },
    });
    const playedEn = await ctrl.play('s1_01_welcome_intro', { language: 'en', muted: false });
    const playedTe = await ctrl.play('s1_01_welcome_intro', { language: 'te', muted: false });
    assert.equal(playedEn, false);
    assert.equal(playedTe, false);
    assert.equal(speaking, false);
    assert.equal(ctrl.getAvailability('en'), 'missing');
    assert.equal(ctrl.getAvailability('te'), 'missing');
    ctrl.dispose();
  });

  it('keeps interactive tutorial cards tappable and ensures FoxyMascot and subtitles never block pointer events', () => {
    const screenSrc = fs.readFileSync(
      path.join(process.cwd(), 'src', 'screens', 'FoxyTutorialScreen.tsx'),
      'utf8'
    );
    const practiceSrc = fs.readFileSync(
      path.join(process.cwd(), 'src', 'components', 'FoxyGuidedPractice.tsx'),
      'utf8'
    );
    const mascotSrc = fs.readFileSync(
      path.join(process.cwd(), 'src', 'components', 'FoxyMascot.tsx'),
      'utf8'
    );

    assert.match(screenSrc, /playable=\{isInteractive\}/);
    assert.match(screenSrc, /playable=\{!s1RoundSolved\}/);
    assert.match(practiceSrc, /playable=\{gameState\.phase === 'playing'\}/);
    assert.match(mascotSrc, /className="pointer-events-none flex items-start/);
    assert.match(screenSrc, /data-testid="tutorial-subtitle-bar"\s+className="pointer-events-none/);
  });

  it('keeps corrected rule dialogues synchronized across EN/TE code and exported V2 JSON manifest', () => {
    const manifestPath = path.join(process.cwd(), 'public', 'audio', 'foxy', 'v2', 'manifest.json');
    assert.equal(fs.existsSync(manifestPath), true, 'Exported manifest.json should exist');

    const exported = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as Array<{
      language: string;
      dialogue: string;
      filename: string;
    }>;
    assert.equal(exported.length, FOXY_AUDIO_MANIFEST_V2.length);
    for (let i = 0; i < FOXY_AUDIO_MANIFEST_V2.length; i++) {
      const expected = FOXY_AUDIO_MANIFEST_V2[i];
      const actual = exported[i];
      assert.deepEqual(Object.keys(actual).sort(), ['dialogue', 'filename', 'language']);
      assert.equal(actual.language, expected.language);
      assert.equal(actual.dialogue, expected.dialogue);
      assert.equal(actual.filename, expected.filename);
    }

    // Rule 1: Players do not need to finish first to become Safe
    const objLesson = STAGE_2_LESSONS.find((l) => l.id === 's2_01_objective')!;
    assert.equal(objLesson.introSpeech.en, getFoxyVoiceClipV2('s2_01_objective_intro', 'en')?.dialogue);
    assert.equal(objLesson.introSpeech.te, getFoxyVoiceClipV2('s2_01_objective_intro', 'te')?.dialogue);
    assert.match(objLesson.introSpeech.en, /don't need to finish first/i);
    assert.doesNotMatch(objLesson.introSpeech.en, /Get rid of all your cards first/i);
    assert.match(objLesson.introSpeech.te, /ముందుగా అయిపోవాల్సిన అవసరం లేదు/);

    // Rule 2: Follow starting suit only if holding cards of that suit
    const followLesson = STAGE_2_LESSONS.find((l) => l.id === 's2_05_following_suit')!;
    assert.equal(followLesson.introSpeech.en, getFoxyVoiceClipV2('s2_05_following_suit_intro', 'en')?.dialogue);
    assert.equal(followLesson.introSpeech.te, getFoxyVoiceClipV2('s2_05_following_suit_intro', 'te')?.dialogue);
    assert.match(followLesson.introSpeech.en, /only if you have cards of that suit/i);
    assert.match(followLesson.introSpeech.te, /మొదటి సూట్ కార్డ్స్ మీ దగ్గర ఉన్నప్పుడే/);

    const nextLeaderLesson = STAGE_2_LESSONS.find((l) => l.id === 's2_07_next_leader')!;
    const nextLeaderOut = nextLeaderLesson.buildOutcome?.('clubs-8');
    assert.equal(nextLeaderOut?.speech.en, getFoxyVoiceClipV2('s2_07_next_leader_correct', 'en')?.dialogue);
    assert.equal(nextLeaderOut?.speech.te, getFoxyVoiceClipV2('s2_07_next_leader_correct', 'te')?.dialogue);
    assert.match(nextLeaderOut?.speech.en ?? '', /if they hold cards of that suit/i);

    // Rule 3: Finish Safe even when someone cuts the round, provided player doesn't collect cards
    const safeLesson = STAGE_2_LESSONS.find((l) => l.id === 's2_11_finishing_safe')!;
    const safeOut = safeLesson.buildOutcome?.('spades-5');
    assert.equal(safeOut?.speech.en, getFoxyVoiceClipV2('s2_11_finishing_safe_correct', 'en')?.dialogue);
    assert.equal(safeOut?.speech.te, getFoxyVoiceClipV2('s2_11_finishing_safe_correct', 'te')?.dialogue);
    assert.match(safeOut?.speech.en ?? '', /even if someone cuts the round, as long as you don't collect the cards/i);

    const reentryLesson = STAGE_2_LESSONS.find((l) => l.id === 's2_12_reentry')!;
    assert.equal(reentryLesson.introSpeech.en, getFoxyVoiceClipV2('s2_12_reentry_intro', 'en')?.dialogue);
    assert.equal(reentryLesson.introSpeech.te, getFoxyVoiceClipV2('s2_12_reentry_intro', 'te')?.dialogue);
    assert.match(reentryLesson.introSpeech.en, /as long as you don't collect the cards/i);

    // Stage 3 last-card coaching synchronized with manifest
    const lastCardState = createGuidedPracticeState('solar-knight', 'deterministic');
    const oneCardState = {
      ...lastCardState,
      isFirstTurnOfGame: false,
      players: lastCardState.players.map((p) =>
        p.id === PRACTICE_HUMAN_ID ? { ...p, hand: [p.hand[0]] } : p
      ),
    };
    const enLast = getGuidedPracticeCoaching(oneCardState, 'en');
    const teLast = getGuidedPracticeCoaching(oneCardState, 'te');
    assert.equal(enLast.speech, getFoxyVoiceClipV2('s3_turn_last_card', 'en')?.dialogue);
    assert.equal(teLast.speech, getFoxyVoiceClipV2('s3_turn_last_card', 'te')?.dialogue);
    assert.doesNotMatch(enLast.speech, /hope nobody cuts/i);
    assert.match(enLast.speech, /Even if someone cuts the round, you finish Safe as long as you don't collect the cards/i);
  });

  it('bundles valid EN & TE welcome MP3 files, versions audio URLs automatically, and prevents missing selection_intro from blocking EN/TE playback, replay, mute/unmute, and language switching', async () => {
    // 1. Verify both bundled Lesson 1 MP3 files exist and have valid MP3/ID3 headers
    for (const lang of ['en', 'te'] as const) {
      const clip = getFoxyVoiceClipV2('s1_01_welcome_intro', lang);
      assert.ok(clip, `Manifest entry missing for s1_01_welcome_intro (${lang})`);
      const diskPath = path.join(process.cwd(), 'public', clip.path.replace(/^\/+/, ''));
      assert.equal(fs.existsSync(diskPath), true, `Missing MP3 on disk: ${diskPath}`);
      const buf = fs.readFileSync(diskPath);
      assert.ok(buf.length > 10_000, `MP3 file appears empty/truncated: ${diskPath}`);
      const isId3 = buf[0] === 0x49 && buf[1] === 0x44 && buf[2] === 0x33; // "ID3"
      const isMpegFrame = buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0;
      assert.equal(isId3 || isMpegFrame, true, `File does not start with valid MP3 header: ${diskPath}`);

      const versionedUrl = getFoxyAudioUrl(clip.path);
      assert.equal(
        versionedUrl,
        `${clip.path}?v=${encodeURIComponent(FOXY_AUDIO_CACHE_VERSION)}`
      );
    }

    // 2. Simulate browser Audio environment where ONLY s1_01_welcome_intro.mp3 exists for EN & TE
    const prevWindow = (globalThis as { window?: unknown }).window;
    const prevAudio = (globalThis as { Audio?: unknown }).Audio;
    const playLog: Array<{ src: string; paused: boolean }> = [];
    let simulateNextErrorName: string | null = null;

    class MockAudio {
      src = '';
      preload = 'none';
      muted = false;
      currentTime = 0;
      paused = false;
      onended: (() => void) | null = null;
      onerror: (() => void) | null = null;

      pause() {
        this.paused = true;
      }

      play() {
        const entry = { src: this.src, paused: false };
        playLog.push(entry);
        const origPause = this.pause.bind(this);
        this.pause = () => {
          origPause();
          entry.paused = true;
        };

        if (simulateNextErrorName) {
          const errName = simulateNextErrorName;
          simulateNextErrorName = null;
          const err = Object.assign(new Error(errName), { name: errName });
          return Promise.reject(err);
        }

        const existsOnDisk =
          this.src.startsWith('/audio/foxy/v2/en/s1_01_welcome_intro.mp3?v=') ||
          this.src.startsWith('/audio/foxy/v2/te/s1_01_welcome_intro.mp3?v=');
        if (!existsOnDisk) {
          queueMicrotask(() => {
            this.onerror?.();
          });
          return Promise.reject(Object.assign(new Error('404 Not Found'), { name: 'NotSupportedError' }));
        }
        return Promise.resolve();
      }
    }

    (globalThis as { window?: unknown }).window = {};
    (globalThis as { Audio?: unknown }).Audio = MockAudio;

    try {
      const speakingStates: boolean[] = [];
      const ctrl = createFoxyVoiceController({
        onSpeakingChange: (s) => speakingStates.push(s),
      });

      // Step A: Tutorial opens on Selection Screen in English -> selection_intro.mp3 is missing (404)
      const selOk = await ctrl.play('selection_intro', { language: 'en', muted: false });
      assert.equal(selOk, false);
      assert.equal(speakingStates[speakingStates.length - 1], false);

      // Step B: User taps "I'm Completely New" -> Stage 1 Lesson 1 MUST play English narration!
      const enOk = await ctrl.play('s1_01_welcome_intro', { language: 'en', muted: false });
      assert.equal(enOk, true, 'Missing selection_intro must NOT block EN s1_01_welcome_intro');
      assert.equal(ctrl.getAvailability('en'), 'available');
      assert.equal(speakingStates[speakingStates.length - 1], true);
      assert.match(playLog[playLog.length - 1].src, /^\/audio\/foxy\/v2\/en\/s1_01_welcome_intro\.mp3\?v=/);

      // Step C: Replay stops previous audio and replays English cleanly
      const prevEnInstance = playLog[playLog.length - 1];
      const replayOk = await ctrl.play('s1_01_welcome_intro', {
        language: 'en',
        muted: false,
        forceRetry: true,
      });
      assert.equal(replayOk, true);
      assert.equal(prevEnInstance.paused, true);
      assert.match(playLog[playLog.length - 1].src, /^\/audio\/foxy\/v2\/en\/s1_01_welcome_intro\.mp3\?v=/);

      // Step D: Language switch EN -> TE stops English and plays Telugu cleanly
      const enBeforeTe = playLog[playLog.length - 1];
      const teOk = await ctrl.play('s1_01_welcome_intro', {
        language: 'te',
        muted: false,
        forceRetry: true,
      });
      assert.equal(teOk, true);
      assert.equal(enBeforeTe.paused, true);
      assert.equal(ctrl.getAvailability('te'), 'available');
      assert.match(playLog[playLog.length - 1].src, /^\/audio\/foxy\/v2\/te\/s1_01_welcome_intro\.mp3\?v=/);

      // Step E: Language switch TE -> EN stops Telugu and plays English again cleanly
      const teBeforeEn = playLog[playLog.length - 1];
      const backToEnOk = await ctrl.play('s1_01_welcome_intro', {
        language: 'en',
        muted: false,
        forceRetry: true,
      });
      assert.equal(backToEnOk, true);
      assert.equal(teBeforeEn.paused, true);
      assert.match(playLog[playLog.length - 1].src, /^\/audio\/foxy\/v2\/en\/s1_01_welcome_intro\.mp3\?v=/);

      // Step F: Mute stops active audio and blocks playback; Unmute replays cleanly
      const playingBeforeMute = playLog[playLog.length - 1];
      ctrl.stop();
      assert.equal(playingBeforeMute.paused, true);
      assert.equal(speakingStates[speakingStates.length - 1], false);

      const countBeforeMuted = playLog.length;
      const mutedPlay = await ctrl.play('s1_01_welcome_intro', { language: 'en', muted: true });
      assert.equal(mutedPlay, false);
      assert.equal(playLog.length, countBeforeMuted);

      const unmutedPlay = await ctrl.play('s1_01_welcome_intro', {
        language: 'en',
        muted: false,
        forceRetry: true,
      });
      assert.equal(unmutedPlay, true);
      assert.equal(speakingStates[speakingStates.length - 1], true);

      // Step G: Transient AbortError / NotAllowedError must NEVER blacklist a valid clip
      simulateNextErrorName = 'NotAllowedError';
      assert.equal(await ctrl.play('s1_01_welcome_intro', { language: 'en', muted: false }), false);
      simulateNextErrorName = 'AbortError';
      assert.equal(await ctrl.play('s1_01_welcome_intro', { language: 'en', muted: false }), false);
      // Subsequent normal play (even without forceRetry) must still succeed!
      assert.equal(await ctrl.play('s1_01_welcome_intro', { language: 'en', muted: false }), true);

      ctrl.dispose();
    } finally {
      (globalThis as { window?: unknown }).window = prevWindow;
      (globalThis as { Audio?: unknown }).Audio = prevAudio;
    }
  });

  it('plays Stage 3 welcome strictly once per match, silences bot turns, prevents duplicate narration on re-renders, and preserves EN/TE contextual coaching + Chotu/Surili facial reactions', async () => {
    for (const lang of ['en', 'te'] as const) {
      const guard = createPracticeNarrationGuard(1);
      const playedClips: string[] = [];

      // 1. Practice match starts: welcome plays exactly once and matches V2 manifest
      const welcome = getGuidedPracticeWelcomeCoaching(lang);
      assert.equal(welcome.clipId, 's3_practice_start');
      assert.equal(welcome.speech, getFoxyVoiceClipV2('s3_practice_start', lang)?.dialogue);

      assert.equal(
        guard.consume({
          matchId: 1,
          eventKey: welcome.eventKey,
          clipId: welcome.clipId,
          language: lang,
          isWelcomePhase: true,
        }),
        true
      );
      playedClips.push(welcome.clipId!);

      // Repeated re-renders during welcome must NOT re-trigger welcome audio
      assert.equal(
        guard.consume({
          matchId: 1,
          eventKey: welcome.eventKey,
          clipId: welcome.clipId,
          language: lang,
          isWelcomePhase: true,
        }),
        false
      );

      // Once match leaves welcome phase, s3_practice_start can NEVER fire again in the same match
      assert.equal(
        guard.consume({
          matchId: 1,
          eventKey: 'any_later_event',
          clipId: 's3_practice_start',
          language: lang,
          isWelcomePhase: false,
        }),
        false
      );

      // 2. Play through a complete deterministic Stage 3 practice match and verify every narration event
      let state = createGuidedPracticeState('solar-knight', 'deterministic');
      let sawRoundVanished = false;
      let sawRangVapasCollected = false;
      let sawBotTurn = false;
      let sawRangVapasExpression = false;

      const recordCoachingForState = (s: typeof state) => {
        const coaching = getGuidedPracticeCoaching(s, lang);
        const isBotTurn = s.phase === 'playing' && s.currentTurnPlayerId !== PRACTICE_HUMAN_ID;

        if (isBotTurn) {
          sawBotTurn = true;
          // Bot turns must NEVER trigger welcome, game-over, or any audio clip
          assert.equal(coaching.clipId, null, `Bot turn must be silent (${lang})`);
          assert.equal(coaching.animateReaction, false);
          assert.doesNotMatch(coaching.speech, /welcome|got it|playing a card now|స్వాగతం/i);
        }

        // Verify duplicate React re-renders with identical state never double-fire audio
        const firstTrigger = guard.consume({
          matchId: 1,
          eventKey: coaching.eventKey,
          clipId: coaching.clipId,
          language: lang,
          isWelcomePhase: false,
        });
        const duplicateRenderTrigger = guard.consume({
          matchId: 1,
          eventKey: coaching.eventKey,
          clipId: coaching.clipId,
          language: lang,
          isWelcomePhase: false,
        });
        assert.equal(duplicateRenderTrigger, false, 'Re-render must never duplicate audio');

        if (firstTrigger && coaching.clipId) {
          playedClips.push(coaching.clipId);
        }

        if (s.phase === 'trick_result' && s.lastOutcome) {
          if (s.lastOutcome.type === 'success') {
            sawRoundVanished = true;
            assert.equal(coaching.clipId, 's3_round_vanished');
          } else {
            sawRangVapasCollected = true;
            assert.equal(coaching.clipId, 's3_round_collected');
            const expressions = derivePlayerExpressionStates({
              playerIds: s.players.map((p) => p.id),
              trickHistory: s.trickHistory,
              lastOutcome: s.lastOutcome,
              phase: s.phase,
              donkeyPlayerId: s.donkeyPlayerId,
              finishedPlayerIds: s.players.filter((p) => p.finished).map((p) => p.id),
            });
            const collectorExpr = expressions[s.lastOutcome.collectorId];
            assert.notEqual(
              collectorExpr.expression,
              'normal',
              'Collector must retain penalty facial expression on Rang Vapas'
            );
            const rv = getRangVapasReactionForOutcome(s.lastOutcome, s.trickHistory);
            if (rv) {
              sawRangVapasExpression = true;
              assert.ok(rv.variant.length > 0);
            }
          }
        }
      };

      recordCoachingForState(state);

      // Tapping a card during a bot turn must never play s3_practice_start or illegal suit audio
      let checkedBotTap = false;
      let safety = 0;
      while (state.phase !== 'finished' && safety < 100) {
        safety++;
        if (state.phase === 'trick_result') {
          state = advanceGuidedPracticeRound(state);
        } else if (state.currentTurnPlayerId === PRACTICE_HUMAN_ID) {
          const legal = getLegalCards(state, PRACTICE_HUMAN_ID);
          const res = playGuidedPracticeHumanCard(state, legal[0].id);
          assert.equal(res.ok, true);
          if (res.ok) state = res.state;
        } else {
          if (!checkedBotTap) {
            checkedBotTap = true;
            const humanCard = state.players.find((p) => p.id === PRACTICE_HUMAN_ID)?.hand[0];
            if (humanCard) {
              const nonTurnExplain = getIllegalCardExplanation(state, humanCard, lang);
              assert.equal(
                nonTurnExplain.clipId,
                null,
                'Tapping a card on a bot turn must never trigger welcome or audio'
              );
            }
          }
          state = stepGuidedPracticeBotTurn(state);
        }
        recordCoachingForState(state);
      }

      assert.equal(state.phase, 'finished');
      assert.equal(sawBotTurn, true);
      assert.equal(sawRoundVanished, true);
      assert.equal(sawRangVapasCollected, true);
      assert.equal(sawRangVapasExpression, true);

      // Welcome must have played STRICTLY ONCE across the entire match
      const welcomeCount = playedClips.filter((c) => c === 's3_practice_start').length;
      assert.equal(welcomeCount, 1, `Expected s3_practice_start once in ${lang}, got ${welcomeCount}`);

      // Game-over clip must have played STRICTLY ONCE at match end (never during earlier bot turns)
      const gameOverClips = playedClips.filter(
        (c) => c === 's3_game_over_safe' || c === 's3_game_over_donkey'
      );
      assert.equal(
        gameOverClips.length,
        1,
        `Expected exactly 1 game-over clip in ${lang}, got ${gameOverClips.length}`
      );

      // Opening Ace guidance played once on turn 1
      assert.equal(playedClips.filter((c) => c === 's3_turn_open_ace').length, 1);

      // Starting a brand-new practice match (matchId: 2) resets welcome cleanly once
      guard.reset(2);
      assert.equal(
        guard.consume({
          matchId: 2,
          eventKey: welcome.eventKey,
          clipId: welcome.clipId,
          language: lang,
          isWelcomePhase: true,
        }),
        true
      );
      assert.equal(
        guard.consume({
          matchId: 2,
          eventKey: welcome.eventKey,
          clipId: welcome.clipId,
          language: lang,
          isWelcomePhase: true,
        }),
        false
      );
    }

    // 3. Static UI regressions: Stage 3 suppresses avatar speech captions (only Foxy narrates)
    //    and FoxyTutorialScreen passes stable callbacks without double-playing on language switch.
    const practiceUiSrc = fs.readFileSync(
      path.join(process.cwd(), 'src', 'components', 'FoxyGuidedPractice.tsx'),
      'utf8'
    );
    const screenSrc = fs.readFileSync(
      path.join(process.cwd(), 'src', 'screens', 'FoxyTutorialScreen.tsx'),
      'utf8'
    );
    assert.match(practiceUiSrc, /hideTauntCaption=\{true\}/);
    assert.match(practiceUiSrc, /derivePlayerExpressionStates/);
    assert.match(practiceUiSrc, /getRangVapasReactionForOutcome/);
    assert.doesNotMatch(screenSrc, /onPlayVoice=\{\(clipId\)\s*=>\s*playVoiceClip\(clipId\)\}/);
    assert.match(screenSrc, /onPlayVoice=\{playVoiceClip\}/);
    assert.match(screenSrc, /onStopVoice=\{stopVoiceClip\}/);

    // Verify Chotu and Surili IDs remain preserved in Stage 3
    const init = createGuidedPracticeState('solar-knight', 'deterministic');
    assert.deepEqual(
      init.players.map((p) => p.id),
      [PRACTICE_HUMAN_ID, PRACTICE_BOT_CHOTU_ID, PRACTICE_BOT_SURILI_ID]
    );
  });
});



