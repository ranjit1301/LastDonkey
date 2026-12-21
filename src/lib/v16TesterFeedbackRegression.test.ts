import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import {
  createFoxyVoiceController,
  FOXY_BUNDLED_CLIP_STATUS,
  isFoxyClipBundled,
  isFoxyLanguageAudioComplete,
  type FoxyPlaybackState,
} from './foxyVoice.ts';
import {
  computeCompactLandscapeSingleRowCardSize,
  computeMobileTableLayout,
  shouldUseSingleRowLandscapePlayedCards,
} from './tableSeatLayout.ts';

const ROOT = path.resolve(import.meta.dirname, '..', '..');
const readRepoFile = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

describe('v1.6 consolidated tester feedback regression suite', () => {
  it('1. Removes inner border strictly on Classic opponent boxes and shrinks avatar frames squarely', () => {
    const css = readRepoFile('src/index.css');
    assert.ok(
      css.includes('html:not([data-theme="midnight"]):not([data-theme="legacy"])'),
      'Inner border removal must target Classic theme only'
    );
    assert.ok(
      css.includes('[data-testid="original-opponents-row"]') &&
        css.includes('[data-player-seat-id].skeuo-panel::before'),
      'Inner border removal must scope strictly to opponent boxes, not local hand'
    );
    assert.ok(
      css.includes('.table-opp-avatar-expanded-compact [data-avatar-frame="true"]'),
      'Compact expanded avatar rule must size [data-avatar-frame="true"]'
    );
    assert.ok(
      css.includes('.table-opp-avatar-compact-landscape [data-avatar-frame="true"]'),
      'Compact landscape avatar rule must size [data-avatar-frame="true"]'
    );
    const botAvatar = readRepoFile('src/components/BotAvatar.tsx');
    assert.ok(botAvatar.includes('data-avatar-frame="true"'));
    assert.ok(botAvatar.includes('hideStatusBadges = false'));
  });

  it('2. Vertically centers the Classic Home gold ribbon text inside the ribbon band', () => {
    const homeArt = readRepoFile('src/components/HomeLobbyArt.tsx');
    assert.ok(
      homeArt.includes('<path id="archedRibbonTextPath" d="M 52 48 Q 190 23 328 48" />'),
      'Ribbon text path must be optically centered between the top and bottom rims'
    );
  });

  it('3. Tracks honest EN (complete) vs TE (incomplete) bundled Foxy audio status', () => {
    assert.equal(FOXY_BUNDLED_CLIP_STATUS.en.complete, true);
    assert.equal(FOXY_BUNDLED_CLIP_STATUS.en.bundledCount, FOXY_BUNDLED_CLIP_STATUS.en.totalCount);
    assert.equal(isFoxyLanguageAudioComplete('en'), true);
    assert.equal(isFoxyClipBundled('s1_01_welcome_intro', 'en'), true);
    assert.equal(isFoxyClipBundled('selection_intro', 'en'), true);

    assert.equal(FOXY_BUNDLED_CLIP_STATUS.te.complete, false);
    assert.equal(isFoxyLanguageAudioComplete('te'), false);
    assert.equal(isFoxyClipBundled('s1_01_welcome_intro', 'te'), true);
    assert.equal(isFoxyClipBundled('s1_02_deck_intro', 'te'), false);
  });

  it('4. Releases WebView audio decoders on stop, supports pause/resume, and unlocks autoplay-blocked audio', async () => {
    const prevWindow = (globalThis as { window?: unknown }).window;
    const prevAudio = (globalThis as { Audio?: unknown }).Audio;
    const prevDoc = (globalThis as { document?: unknown }).document;

    let removedSrcCount = 0;
    let loadCount = 0;
    let blockNextPlay = true;
    const created: Array<{
      paused: boolean;
      currentTime: number;
      src: string;
      playCalls: number;
    }> = [];
    const docListeners = new Map<string, Set<() => void>>();

    class TestAudio {
      preload = 'auto';
      muted = false;
      src = '';
      paused = true;
      currentTime = 0;
      playCalls = 0;
      onended: (() => void) | null = null;
      onerror: (() => void) | null = null;
      onplaying: (() => void) | null = null;
      onwaiting: (() => void) | null = null;
      onstalled: (() => void) | null = null;

      constructor() {
        created.push(this);
      }

      pause() {
        this.paused = true;
      }

      removeAttribute(attr: string) {
        if (attr === 'src') {
          this.src = '';
          removedSrcCount += 1;
        }
      }

      load() {
        loadCount += 1;
      }

      play() {
        this.playCalls += 1;
        if (blockNextPlay) {
          blockNextPlay = false;
          return Promise.reject(Object.assign(new Error('Autoplay blocked'), { name: 'NotAllowedError' }));
        }
        this.paused = false;
        return Promise.resolve();
      }
    }

    (globalThis as { window?: unknown }).window = {};
    (globalThis as { Audio?: unknown }).Audio = TestAudio;
    (globalThis as { document?: unknown }).document = {
      addEventListener(type: string, fn: () => void) {
        if (!docListeners.has(type)) docListeners.set(type, new Set());
        docListeners.get(type)!.add(fn);
      },
      removeEventListener(type: string, fn: () => void) {
        docListeners.get(type)?.delete(fn);
      },
    };

    try {
      const states: FoxyPlaybackState[] = [];
      const ctrl = createFoxyVoiceController({
        onPlaybackStateChange: (s) => states.push(s),
      });

      // First attempt blocked by autoplay -> transitions to blocked and arms gesture unlock
      const firstOk = await ctrl.play('s1_01_welcome_intro', { language: 'en', muted: false });
      assert.equal(firstOk, false);
      assert.equal(ctrl.getPlaybackState(), 'blocked');
      assert.ok((docListeners.get('pointerdown')?.size ?? 0) > 0);

      // First user tap unlocks and replays automatically without manual Replay
      const pointerHandlers = Array.from(docListeners.get('pointerdown') ?? []);
      pointerHandlers.forEach((fn) => fn());
      await new Promise((r) => setTimeout(r, 10));
      assert.equal(ctrl.getPlaybackState(), 'playing');

      // Pause & resume on the SAME active instance without releasing decoder
      const active = created[created.length - 1];
      const beforePauseRemoved = removedSrcCount;
      ctrl.pause();
      assert.equal(ctrl.getPlaybackState(), 'paused');
      assert.equal(active.paused, true);
      assert.equal(removedSrcCount, beforePauseRemoved, 'pause() must retain media source for resume()');

      const resumed = await ctrl.resume();
      assert.equal(resumed, true);
      assert.equal(ctrl.getPlaybackState(), 'playing');
      assert.equal(active.paused, false);

      // Stop releases WebView media decoder via removeAttribute('src') + load()
      ctrl.stop();
      assert.equal(ctrl.getPlaybackState(), 'idle');
      assert.ok(removedSrcCount > beforePauseRemoved, 'stop() must clear src to release decoder');
      assert.ok(loadCount > 0, 'stop() must invoke load() to release decoder');

      // Unbundled Telugu clip skips network fetch when forceRetry is false
      const countBeforeTe = created.length;
      const teMissing = await ctrl.play('s1_02_deck_intro', { language: 'te', muted: false });
      assert.equal(teMissing, false);
      assert.equal(ctrl.getPlaybackState(), 'missing');
      assert.equal(created.length, countBeforeTe, 'Known-unbundled TE clip must not trigger failed Audio load');

      ctrl.dispose();
    } finally {
      (globalThis as { window?: unknown }).window = prevWindow;
      (globalThis as { Audio?: unknown }).Audio = prevAudio;
      (globalThis as { document?: unknown }).document = prevDoc;
    }
  });

  it('5. Uses single horizontal row for 12P landscape played cards when width permits and 2 rows when narrow', () => {
    assert.equal(shouldUseSingleRowLandscapePlayedCards(844, 12), true);
    assert.equal(shouldUseSingleRowLandscapePlayedCards(667, 12), true);
    assert.equal(shouldUseSingleRowLandscapePlayedCards(844 - 211, 12), true);
    assert.equal(shouldUseSingleRowLandscapePlayedCards(667 - 200, 12), false);

    const dims844 = computeCompactLandscapeSingleRowCardSize(844, 12, 390);
    assert.ok(dims844.widthPx >= 46 && dims844.widthPx <= 54);
    assert.ok(dims844.heightPx >= 42 && dims844.heightPx <= 60);

    const layout844 = computeMobileTableLayout({
      viewportWidth: 844,
      viewportHeight: 390,
      totalPlayers: 12,
      playedCardsCount: 12,
      handSize: 6,
      hasMediumAssist: true,
    });
    assert.equal(layout844.isCompactLandscape, true);
    assert.equal(layout844.useHorizontalOpponentPlaque, true);
    assert.equal(layout844.allowsFallbackScroll, false);

    const layout667 = computeMobileTableLayout({
      viewportWidth: 667,
      viewportHeight: 375,
      totalPlayers: 12,
      playedCardsCount: 12,
      handSize: 6,
      hasMediumAssist: true,
    });
    assert.equal(layout667.useHorizontalOpponentPlaque, true);
  });

  it('6. Keeps opponent CUT!/+N CARDS badges bounded inside seat cards and uses compact banner spacing', () => {
    const tableSrc = readRepoFile('src/screens/CardTableScreen.tsx');
    assert.ok(tableSrc.includes('hideStatusBadges'), 'Opponent PlayerAvatar must defer badges to seat card');
    assert.ok(tableSrc.includes('data-played-layout="two-row"'));
    assert.ok(tableSrc.includes("data-played-layout={plays.length > 0 ? 'single-row' : 'empty'}"));
    assert.ok(tableSrc.includes('shouldUseSingleRowLandscapePlayedCards(measuredMainWidth, plays.length)'));

    const bannerSrc = readRepoFile('src/components/TrickOutcomeNotification.tsx');
    assert.ok(bannerSrc.includes("compact ? 'rounded-xl px-2 pt-[3px] pb-[5px]'"));
    assert.ok(bannerSrc.includes("compact ? 'h-[2px]' : 'h-[3px]'"));
  });

  it('7. Keeps FoxyTutorialScreen wired with Play/Pause toggle, visibilitychange pause, and honest TE status', () => {
    const tutSrc = readRepoFile('src/screens/FoxyTutorialScreen.tsx');
    assert.ok(tutSrc.includes('data-testid="tutorial-play-pause-toggle"'));
    assert.ok(tutSrc.includes('visibilitychange'));
    assert.ok(tutSrc.includes('controller.pause()'));
    assert.ok(tutSrc.includes('data-testid="tutorial-voice-status"'));
    assert.ok(tutSrc.includes('isFoxyClipBundled('));
  });
});
