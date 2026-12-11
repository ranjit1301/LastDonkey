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
});
