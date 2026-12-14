import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it } from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  AnalogCountdownTimer,
  MechanicalCounter,
  SkeuoPanel,
  SkeuoTopBar,
  TactileProgressBar,
  computeAnalogTimerState,
  formatMechanicalDigits,
} from '../components/SkeuoUI';
import { detectInstalledAppRuntime } from '../hooks/usePWAInstall';

describe('Skeuomorphic Design System — helpers, components & CSS tokens', () => {
  it('formats mechanical odometer digits with zero-padding and optional suffix', () => {
    assert.deepEqual(formatMechanicalDigits(0, 4), ['0', '0', '0', '0']);
    assert.deepEqual(formatMechanicalDigits(326, 4), ['0', '3', '2', '6']);
    assert.deepEqual(formatMechanicalDigits(60, 2, '%'), ['6', '0', '%']);
    assert.deepEqual(formatMechanicalDigits(100, 2, '%'), ['1', '0', '0', '%']);
    assert.deepEqual(formatMechanicalDigits(-5, 3), ['0', '0', '0']);
    assert.deepEqual(formatMechanicalDigits(Number.NaN, 2), ['0', '0']);
  });

  it('computes analog timer geometry and urgency states accurately', () => {
    const full = computeAnalogTimerState(20, 20);
    assert.equal(full.clamped, 20);
    assert.equal(full.ratio, 1);
    assert.equal(full.urgency, 'normal');

    const warning = computeAnalogTimerState(7, 20);
    assert.equal(warning.urgency, 'warning');

    const urgent = computeAnalogTimerState(4, 20);
    assert.equal(urgent.urgency, 'urgent');

    const zero = computeAnalogTimerState(-3, 20);
    assert.equal(zero.clamped, 0);
    assert.equal(zero.ratio, 0);
    assert.equal(zero.urgency, 'urgent');
  });

  it('renders SkeuoPanel with optional slotted corner screws', () => {
    const withScrews = renderToStaticMarkup(
      React.createElement(SkeuoPanel, { screws: true }, 'Inner Content')
    );
    assert.ok(withScrews.includes('skeuo-panel'));
    assert.ok(withScrews.includes('Inner Content'));
    assert.equal(withScrews.match(/skeuo-screw/g)?.length, 4);

    const withoutScrews = renderToStaticMarkup(
      React.createElement(SkeuoPanel, { screws: false }, 'Plain')
    );
    assert.ok(withoutScrews.includes('skeuo-panel'));
    assert.ok(!withoutScrews.includes('skeuo-screw'));
  });

  it('renders MechanicalCounter with accessible label and digit tiles', () => {
    const html = renderToStaticMarkup(
      React.createElement(MechanicalCounter, {
        value: 42,
        minDigits: 4,
        label: 'Games Played',
        testId: 'counter-games',
      })
    );
    assert.ok(html.includes('data-testid="counter-games"'));
    assert.ok(html.includes('aria-label="Games Played: 42"'));
    assert.ok(html.includes('skeuo-odometer-tray'));
    assert.equal(html.match(/skeuo-odometer-digit/g)?.length, 4);
  });

  it('renders AnalogCountdownTimer with readable seconds and urgency attribute', () => {
    const html = renderToStaticMarkup(
      React.createElement(AnalogCountdownTimer, {
        secondsLeft: 4,
        totalSeconds: 20,
      })
    );
    assert.ok(html.includes('role="timer"'));
    assert.ok(html.includes('aria-label="4 seconds remaining"'));
    assert.ok(html.includes('data-urgency="urgent"'));
    assert.ok(html.includes('>4s<'));
  });

  it('renders TactileProgressBar and SkeuoTopBar cleanly', () => {
    const barHtml = renderToStaticMarkup(
      React.createElement(TactileProgressBar, {
        value: 26,
        max: 52,
        tone: 'emerald',
        ariaLabel: 'Cards cleared',
      })
    );
    assert.ok(barHtml.includes('role="progressbar"'));
    assert.ok(barHtml.includes('aria-valuenow="26"'));
    assert.ok(barHtml.includes('aria-valuemax="52"'));
    assert.ok(barHtml.includes('width:50%'));

    const topBarHtml = renderToStaticMarkup(
      React.createElement(SkeuoTopBar, {
        title: 'Create Table',
        subtitle: 'Custom rules',
        onBack: () => {},
      })
    );
    assert.ok(topBarHtml.includes('skeuo-topbar'));
    assert.ok(topBarHtml.includes('Create Table'));
    assert.ok(topBarHtml.includes('Custom rules'));
  });

  it('defines all core skeuomorphic design tokens and reduced-motion rules in src/index.css', () => {
    const css = readFileSync(resolve(process.cwd(), 'src/index.css'), 'utf8');
    const requiredClasses = [
      '.skeuo-canvas',
      '.skeuo-topbar',
      '.skeuo-panel',
      '.skeuo-card-inset',
      '.skeuo-input',
      '.skeuo-recessed',
      '.skeuo-screw',
      '.skeuo-btn-emerald',
      '.skeuo-btn-ivory',
      '.skeuo-btn-silver',
      '.skeuo-btn-brass',
      '.skeuo-btn-danger',
      '.skeuo-segment-track',
      '.skeuo-segment-active-emerald',
      '.skeuo-enamel-frame',
      '.skeuo-odometer-tray',
      '.skeuo-odometer-digit',
      '.skeuo-table-well',
      'prefers-reduced-motion',
    ];
    for (const cls of requiredClasses) {
      assert.ok(css.includes(cls), `Missing CSS token/class: ${cls}`);
    }
  });

  it('keeps WelcomeScreen decluttered and free of fictional currencies, rewards, or fake mockup stats', () => {
    const welcomeSource = readFileSync(
      resolve(process.cwd(), 'src/screens/WelcomeScreen.tsx'),
      'utf8'
    );
    const profileSource = readFileSync(
      resolve(process.cwd(), 'src/screens/ProfileScreen.tsx'),
      'utf8'
    );
    assert.ok(!welcomeSource.includes('Daily Challenge'));
    assert.ok(!welcomeSource.includes('Achievements'));
    assert.ok(!welcomeSource.includes('0326'));
    assert.ok(!welcomeSource.includes('0198'));
    assert.ok(welcomeSource.includes('/logo-home.png'));
    assert.ok(welcomeSource.includes('CLASSIC CARD GAME · RANG VAPAS'));
    assert.ok(welcomeSource.includes('data-testid="home-brand-logo"'));
    assert.ok(welcomeSource.includes('/assets/mascot-public-rooms-donkey.png'));
    assert.ok(!welcomeSource.includes('skeuo-emblem-plaque'));
    assert.ok(!welcomeSource.includes('Open tables anyone can join'));
    assert.ok(!welcomeSource.includes('Private or 6-char code'));
    assert.ok(welcomeSource.includes('env(safe-area-inset-top'));
    assert.ok(welcomeSource.includes('env(safe-area-inset-bottom'));
    assert.ok(!welcomeSource.includes('MechanicalCounter'));
    assert.ok(!welcomeSource.includes('aria-label="Quick navigation"'));
    assert.ok(!welcomeSource.includes('aria-label="Create Room"'));
    assert.ok(!welcomeSource.includes('data-testid="open-tutorial-button"'));
    assert.ok(profileSource.includes('MechanicalCounter'));
    assert.ok(profileSource.includes('data-testid="overall-stats-odometer"'));
  });

  it('reliably detects installed PWA, TWA, iOS standalone, and Capacitor Android runtimes', () => {
    assert.equal(detectInstalledAppRuntime({}), false);
    assert.equal(
      detectInstalledAppRuntime({
        matchMedia: (q) => ({ matches: q === '(display-mode: standalone)' }),
      }),
      true
    );
    assert.equal(
      detectInstalledAppRuntime({
        matchMedia: (q) => ({ matches: q === '(display-mode: minimal-ui)' }),
      }),
      true
    );
    assert.equal(detectInstalledAppRuntime({ navigatorStandalone: true }), true);
    assert.equal(
      detectInstalledAppRuntime({ referrer: 'android-app://com.lastdonkey.game/' }),
      true
    );
    assert.equal(detectInstalledAppRuntime({ capacitorNative: true }), true);
    assert.equal(detectInstalledAppRuntime({ capacitorAndroidWebView: true }), true);
  });

  it('defines high-contrast selected-option and safe-area classes across Classic, Midnight, and Legacy themes', () => {
    const css = readFileSync(resolve(process.cwd(), 'src/index.css'), 'utf8');
    for (const token of [
      '.skeuo-option-selected',
      '.skeuo-card-selected',
      '.skeuo-check-badge',
      '[data-theme="midnight"] .skeuo-option-selected',
      '[data-theme="midnight"] .skeuo-card-selected',
      '[data-theme="midnight"] .skeuo-check-badge',
      '[data-theme="legacy"] .skeuo-option-selected',
      '[data-theme="legacy"] .skeuo-card-selected',
      '[data-theme="legacy"] .skeuo-check-badge',
      '.safe-px-screen',
      '.safe-pb-main',
      '.safe-pb-sticky',
      '.safe-modal-backdrop',
    ]) {
      assert.ok(css.includes(token), `Missing required theme/safe-area CSS rule: ${token}`);
    }
  });

  it('uses checkmark + high-contrast selected states consistently across selectable controls', () => {
    const filesUsingSelectedControls = [
      'src/screens/CreateGameScreen.tsx',
      'src/screens/WelcomeScreen.tsx',
      'src/screens/SettingsScreen.tsx',
      'src/screens/GameLobbyScreen.tsx',
      'src/screens/LeaderboardScreen.tsx',
      'src/screens/FoxyTutorialScreen.tsx',
      'src/screens/DeleteAccountScreen.tsx',
      'src/components/DifficultySelector.tsx',
      'src/components/AvatarPicker.tsx',
      'src/components/ThemeSelectorModal.tsx',
    ];
    for (const rel of filesUsingSelectedControls) {
      const source = readFileSync(resolve(process.cwd(), rel), 'utf8');
      assert.ok(
        source.includes('skeuo-option-selected') || source.includes('skeuo-card-selected'),
        `Expected selected-option CSS class in ${rel}`
      );
      assert.ok(
        source.includes('<Check '),
        `Expected non-color Check icon indicator in ${rel}`
      );
    }
  });

  it('simplifies room creation to entry-point headings without a redundant visibility toggle', () => {
    const createSource = readFileSync(
      resolve(process.cwd(), 'src/screens/CreateGameScreen.tsx'),
      'utf8'
    );
    assert.ok(createSource.includes("'Create Public Room'"));
    assert.ok(createSource.includes("'Create Private Room'"));
    assert.ok(createSource.includes('Create Public Room & Open Lobby'));
    assert.ok(createSource.includes('Create Private Room & Open Lobby'));
    assert.ok(createSource.includes('data-testid="room-visibility-summary"'));
    // Redundant Public/Private radio toggle must be removed
    assert.ok(!createSource.includes('setVisibility('));
    assert.ok(!createSource.includes('Room Visibility'));
  });

  it('provides + Create Public Room inside Public Rooms and scrolls Play Online directly to Public Rooms', () => {
    const welcomeSource = readFileSync(
      resolve(process.cwd(), 'src/screens/WelcomeScreen.tsx'),
      'utf8'
    );
    assert.ok(welcomeSource.includes('data-testid="create-public-room-btn"'));
    assert.ok(welcomeSource.includes('Create Public Room'));
    assert.ok(welcomeSource.includes('data-testid="home-play-online-btn"'));
    assert.ok(welcomeSource.includes('id="public-rooms-section"'));
    assert.ok(welcomeSource.includes('publicRoomsSectionRef'));
    assert.ok(welcomeSource.includes("onOpenCreateRoom(safeName(), chosenAvatarOrUndefined, 'private')"));
    assert.ok(welcomeSource.includes("onOpenCreateRoom(safeName(), chosenAvatarOrUndefined, 'public')"));
  });

  it('stretches left gameplay and right Public Rooms panels equally on desktop with bottom Join by Code and scrollable room list', () => {
    const welcomeSource = readFileSync(
      resolve(process.cwd(), 'src/screens/WelcomeScreen.tsx'),
      'utf8'
    );
    assert.ok(welcomeSource.includes('data-testid="home-main-panels-grid"'));
    assert.ok(welcomeSource.includes('grid grid-cols-1 lg:grid-cols-2 gap-3 lg:gap-5 items-start lg:items-stretch'));
    assert.ok(!welcomeSource.includes('lg:self-start'));
    assert.ok(welcomeSource.includes('data-testid="home-gameplay-panel"'));
    assert.ok(welcomeSource.includes('className="px-5 py-5 lg:flex-1 lg:flex lg:flex-col"'));
    assert.ok(welcomeSource.includes('data-testid="desktop-merged-join-by-code"'));
    assert.ok(welcomeSource.includes('lg:mt-auto'));
    assert.ok(welcomeSource.includes('data-testid="public-rooms-panel"'));
    assert.ok(welcomeSource.includes('data-testid="public-rooms-list"'));
    assert.ok(welcomeSource.includes('overflow-y-auto overscroll-contain'));
  });

  it('preserves Play with Friends button background and high-contrast text/icon/arrow across Classic, Midnight, and Legacy themes', () => {
    const css = readFileSync(resolve(process.cwd(), 'src/index.css'), 'utf8');
    const welcomeSource = readFileSync(
      resolve(process.cwd(), 'src/screens/WelcomeScreen.tsx'),
      'utf8'
    );
    assert.ok(welcomeSource.includes('data-testid="home-play-with-friends-btn"'));
    assert.ok(welcomeSource.includes('text-[#1F1914] dark:text-[#F4F7FC]'));
    assert.ok(welcomeSource.includes('text-[#4E4235] dark:text-[#CBD5E1]'));
    // Ensure .skeuo-btn-ivory never overrides .midnight-friends-btn in Midnight or Legacy
    assert.ok(css.includes('[data-theme="midnight"] .skeuo-btn-ivory:not(.midnight-friends-btn)'));
    assert.ok(css.includes('[data-theme="legacy"] .skeuo-btn-ivory:not(.midnight-friends-btn)'));
    assert.ok(!css.includes('[data-theme="legacy"] .skeuo-btn-ivory,'));
    assert.ok(!css.includes('[data-theme="midnight"] .skeuo-btn-ivory {'));
    assert.ok(css.includes('[data-theme="legacy"] .midnight-friends-btn div.text-xs'));
    assert.ok(css.includes('[data-theme="legacy"] .midnight-play-online div.text-xs'));
  });
});

