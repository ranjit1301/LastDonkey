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
    assert.ok(welcomeSource.includes('<ArchedGoldRibbon />'));
    assert.ok(welcomeSource.includes('data-testid="home-brand-logo"'));
    const publicRoomsSource = readFileSync(
      resolve(process.cwd(), 'src/screens/PublicRoomsScreen.tsx'),
      'utf8'
    );
    assert.ok(publicRoomsSource.includes('/assets/mascot-public-rooms-donkey.png'));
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
      'src/screens/PublicRoomsScreen.tsx',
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

  it('routes Play Online to the standalone PublicRoomsScreen with + Create Public Room and clean Home layout', () => {
    const welcomeSource = readFileSync(
      resolve(process.cwd(), 'src/screens/WelcomeScreen.tsx'),
      'utf8'
    );
    const publicRoomsSource = readFileSync(
      resolve(process.cwd(), 'src/screens/PublicRoomsScreen.tsx'),
      'utf8'
    );
    const lobbySource = readFileSync(
      resolve(process.cwd(), 'src/screens/GameLobbyScreen.tsx'),
      'utf8'
    );
    const skeuoUiSource = readFileSync(
      resolve(process.cwd(), 'src/components/SkeuoUI.tsx'),
      'utf8'
    );
    const cssSource = readFileSync(resolve(process.cwd(), 'src/index.css'), 'utf8');

    assert.ok(welcomeSource.includes('data-testid="home-play-online-btn"'));
    assert.ok(welcomeSource.includes('onOpenPublicRooms(safeName(), chosenAvatarOrUndefined)'));
    assert.ok(!welcomeSource.includes('data-testid="public-rooms-modal"'));
    assert.ok(welcomeSource.includes("onOpenCreateRoom(safeName(), chosenAvatarOrUndefined, 'private')"));

    // Standalone Public Rooms screen uses uniform SkeuoTopBar + SkeuoPanel and exposes Create Public Room CTA
    assert.ok(publicRoomsSource.includes('data-testid="public-rooms-screen"'));
    assert.ok(publicRoomsSource.includes('data-testid="create-public-room-btn"'));
    assert.ok(publicRoomsSource.includes('Create Public Room'));
    assert.ok(publicRoomsSource.includes('id="public-rooms-section"'));
    assert.ok(publicRoomsSource.includes('data-testid="public-rooms-list"'));
    assert.ok(publicRoomsSource.includes('overflow-y-auto overscroll-contain'));
    assert.ok(publicRoomsSource.includes('<SkeuoTopBar'));

    // Exact mode-specific lobby headings
    assert.ok(lobbySource.includes("'Public Room Lobby'"));
    assert.ok(lobbySource.includes("'Private Room Lobby'"));
    assert.ok(lobbySource.includes("'Practice vs Bots Lobby'"));
    assert.ok(lobbySource.includes("'Pass & Play Lobby'"));

    // Uniform active-window header highlighting across Classic, Midnight, and Legacy themes
    assert.ok(skeuoUiSource.includes('skeuo-topbar-active'));
    assert.ok(skeuoUiSource.includes('skeuo-topbar-back-btn'));
    assert.ok(cssSource.includes('.skeuo-topbar-active'));
    assert.ok(cssSource.includes('[data-theme="midnight"] .skeuo-topbar-active'));
    assert.ok(cssSource.includes('[data-theme="legacy"] .skeuo-topbar-active'));
  });

  it('implements the clean floating header, 920px 40/60 desktop split, equal 50/50 Row 2, single-row 6-slot Join by Code, arched gold ribbon, and 3D beveled poker chips', () => {
    const welcomeSource = readFileSync(
      resolve(process.cwd(), 'src/screens/WelcomeScreen.tsx'),
      'utf8'
    );
    const artSource = readFileSync(
      resolve(process.cwd(), 'src/components/HomeLobbyArt.tsx'),
      'utf8'
    );
    const htmlSource = readFileSync(resolve(process.cwd(), 'index.html'), 'utf8');
    assert.ok(htmlSource.includes('Lora:wght@600;700'));
    assert.ok(htmlSource.includes('Montserrat:wght@700;800'));
    assert.ok(htmlSource.includes('Inter:wght@400;500;600;700;800'));

    assert.ok(welcomeSource.includes('data-testid="home-top-navbar"'));
    assert.ok(welcomeSource.includes('maxInlineItems: 0'));
    // Strictly omit inline nav pills and Get Android App from the top bar on both Desktop and Mobile
    assert.ok(!welcomeSource.includes('data-testid="home-header-nav"'));
    assert.ok(!welcomeSource.includes('data-testid="desktop-install-cta-wrap"'));
    assert.ok(!welcomeSource.includes('<PWAInstallButton'));

    assert.ok(welcomeSource.includes('<ClassicViewportFrame />'));
    assert.ok(welcomeSource.includes('data-testid="midnight-ambient-orbs"'));
    assert.ok(welcomeSource.includes('data-testid="home-lobby-split"'));
    assert.ok(welcomeSource.includes('className="lobby-split-grid overflow-visible"'));
    assert.ok(welcomeSource.includes('data-testid="home-hero-section"'));
    assert.ok(welcomeSource.includes('<ArchedGoldRibbon />'));
    assert.ok(welcomeSource.includes('data-testid="home-live-status-pill"'));
    assert.ok(welcomeSource.includes('data-testid="home-action-cards"'));
    assert.ok(welcomeSource.includes('card-friends'));
    assert.ok(welcomeSource.includes('card-join-code'));
    assert.ok(welcomeSource.includes('data-testid="join-by-code-card"'));
    assert.ok(welcomeSource.includes('data-testid="join-code-single-row"'));
    assert.ok(welcomeSource.includes('lobby-join-row'));
    assert.ok(welcomeSource.includes('<SegmentedRoomCodeInput'));
    assert.ok(welcomeSource.includes('data-testid="join-room-submit"'));
    // Single horizontal row only: no duplicate desktop "ENTER CODE" text box
    assert.ok(!welcomeSource.includes('placeholder="ENTER CODE"'));
    assert.ok(welcomeSource.includes('data-testid="home-practice-bots-btn"'));
    assert.ok(welcomeSource.includes('data-testid="home-pass-play-btn"'));
    // Never hardcode fake online player stats
    assert.ok(!welcomeSource.includes('1,240'));

    // Arched 3D gold SVG ribbon, Midnight translucent card art & multi-layered beveled 3D poker chips
    assert.ok(artSource.includes('export const ArchedGoldRibbon'));
    assert.ok(artSource.includes('export const MidnightSideEdgeFlares'));
    assert.ok(artSource.includes('data-testid="home-gold-ribbon"'));
    assert.ok(artSource.includes('CLASSIC CARD GAME · RANG VAPAS'));
    assert.ok(artSource.includes('<textPath'));
    assert.ok(artSource.includes('BeveledPokerChip'));
    assert.ok(artSource.includes('strokeDasharray'));
    assert.ok(artSource.includes('chipDropShadow'));
    assert.ok(artSource.includes('chipMidnightGlow'));
    assert.ok(artSource.includes('midnightOnlineCardFace'));
    assert.ok(artSource.includes('midnightFriendsCardFront'));
    assert.ok(artSource.includes('data-testid="midnight-hero-golden-halo"'));
    assert.ok(welcomeSource.includes('lobby-home-root'));
    assert.ok(welcomeSource.includes('lobby-home-menu-btn'));
    assert.ok(welcomeSource.includes('lobby-home-avatar-badge'));
    assert.ok(welcomeSource.includes('lobby-offline-icon-bots'));
    assert.ok(welcomeSource.includes('lobby-offline-icon-pass'));
    assert.ok(welcomeSource.includes('lobby-friends-portrait-layout'));
    assert.ok(welcomeSource.includes('lobby-friends-split-layout'));
    assert.ok(welcomeSource.includes('lobby-hero-mascot'));
  });

  it('sanitizes and renders the 6-character SegmentedRoomCodeInput and ArchedGoldRibbon cleanly', async () => {
    const { ArchedGoldRibbon, SegmentedRoomCodeInput, sanitizeRoomCode } = await import(
      '../components/HomeLobbyArt'
    );
    assert.equal(sanitizeRoomCode('ab-12!cd99'), 'AB12CD');
    assert.equal(sanitizeRoomCode('ses8yj'), 'SES8YJ');
    const html = renderToStaticMarkup(
      React.createElement(SegmentedRoomCodeInput, {
        value: 'AB3',
        onChange: () => {},
      })
    );
    assert.ok(html.includes('data-testid="segmented-room-code-input"'));
    for (let i = 0; i < 6; i++) {
      assert.ok(html.includes(`data-testid="room-code-slot-${i}"`));
    }
    assert.ok(html.includes('value="A"'));
    assert.ok(html.includes('value="B"'));
    assert.ok(html.includes('value="3"'));

    const ribbonHtml = renderToStaticMarkup(React.createElement(ArchedGoldRibbon));
    assert.ok(ribbonHtml.includes('data-testid="home-gold-ribbon"'));
    assert.ok(ribbonHtml.includes('CLASSIC CARD GAME · RANG VAPAS'));
    assert.ok(ribbonHtml.includes('archedRibbonTextPath'));
  });

  it('defines Classic parchment-gold double frames, Home-scoped Midnight sans-serif & translucent glass panels, responsive portrait/landscape splits, and Legacy isolation tokens', () => {
    const css = readFileSync(resolve(process.cwd(), 'src/index.css'), 'utf8');
    const welcomeSource = readFileSync(
      resolve(process.cwd(), 'src/screens/WelcomeScreen.tsx'),
      'utf8'
    );
    assert.ok(welcomeSource.includes('data-testid="home-play-with-friends-btn"'));
    assert.ok(welcomeSource.includes('text-[#2B2118] dark:text-[#FFFFFF]'));
    assert.ok(welcomeSource.includes('text-[#4A3720] dark:text-[#FDE8D8]'));
    assert.ok(welcomeSource.includes('classic-friends-diagonal-strip'));
    assert.ok(welcomeSource.includes('lobby-play-icon-badge'));
    assert.ok(welcomeSource.includes('overflow-visible'));
    assert.ok(welcomeSource.includes('Players Online'));

    const appSource = readFileSync(resolve(process.cwd(), 'src/App.tsx'), 'utf8');
    assert.ok(appSource.includes('<GlobalThemeBackdrop'));

    const drawerSource = readFileSync(
      resolve(process.cwd(), 'src/components/DiscardedCardTracker.tsx'),
      'utf8'
    );
    assert.ok(drawerSource.includes('skeuo-drawer'));

    // Midnight Home sans-serif override stays strictly scoped to .lobby-home-root (never global)
    assert.ok(css.includes('[data-theme="midnight"] .lobby-home-root .font-display'));
    assert.ok(!css.includes('[data-theme="midnight"] .font-display {'));

    // Classic, Midnight, and Legacy typography, double-gold frames, controlled glass lighting, teal & sapphire panels, and responsive landscape splits
    for (const token of [
      '--font-display: "Lora", Georgia, serif;',
      '--font-ribbon: "Montserrat", system-ui, -apple-system, sans-serif;',
      '--font-sans: "Inter", system-ui, -apple-system, sans-serif;',
      '[data-theme="midnight"] {',
      '@media (min-width: 640px)',
      '@media (min-width: 920px), (orientation: landscape) and (min-width: 560px)',
      '@media (orientation: landscape) and (max-height: 540px) and (min-width: 560px)',
      '.lobby-split-grid',
      '.lobby-mid-row',
      '.lobby-friends-portrait-layout',
      '.lobby-friends-split-layout',
      'grid-template-columns: repeat(2, minmax(0, 1fr));',
      'align-items: stretch;',
      '.card-friends,',
      '.card-join-code {',
      'min-height: 158px;',
      '.lobby-join-row',
      '.lobby-code-grid',
      'grid-template-columns: repeat(6, minmax(0, 1fr));',
      'gap: 4px;',
      '.lobby-code-slot',
      'height: 40px;',
      'border-radius: 7px;',
      '.lobby-join-btn',
      'padding: 0 12px;',
      'flex-shrink: 0;',
      '.classic-viewport-frame',
      'border: 1.5px solid rgba(184, 139, 58, 0.78);',
      '.classic-corner-filigree',
      'color: #c79f53;',
      '.classic-hero-sunburst',
      '.classic-friends-diagonal-strip',
      'border-radius: 999px;',
      'border: 2px solid #b88b3a;',
      'border: 1px solid #dfc07a;',
      'border-radius: 10px;',
      '#165e3b',
      '#0c3c24',
      '#e8ba62',
      '#c7872b',
      '.skeuo-drawer',
      '.lobby-card-rivet',
      '.lobby-card-hover',
      '.lobby-card-online',
      '.lobby-card-friends',
      '.lobby-card-code',
      '.lobby-card-offline',
      '.lobby-offline-icon-bots',
      '.lobby-offline-icon-pass',
      '.lobby-status-pill',
      '.lobby-popular-badge',
      '.midnight-ambient-orbs',
      'linear-gradient(145deg, #070b14 0%, #0d1424 52%, #080d18 100%)',
      'rgba(232, 128, 38, 0.2)',
      'rgba(18, 25, 38, 0.86)',
      'border: 1.5px solid rgba(255, 255, 255, 0.16) !important;',
      'border-radius: 20px !important;',
      'border-radius: 14px !important;',
      '[data-theme="midnight"] .lobby-home-root .lobby-home-menu-btn',
      '[data-theme="midnight"] .lobby-home-root .lobby-home-avatar-badge',
      '[data-theme="midnight"] .midnight-specular-rim::before',
      'backdrop-filter: blur(14px)',
      'overflow: visible !important;',
      '[data-theme="midnight"] .lobby-card-online::before',
      '[data-theme="midnight"] .lobby-card-online::after',
      'border: 1.5px solid rgba(74, 210, 146, 0.52) !important;',
      'border: 1.5px solid rgba(242, 154, 74, 0.5) !important;',
      'border: 1.5px solid rgba(255, 255, 255, 0.18) !important;',
      'border: 1.5px solid rgba(45, 212, 191, 0.44) !important;',
      'border: 1.5px solid rgba(96, 165, 250, 0.46) !important;',
      '[data-theme="midnight"] .skeuo-panel::before',
      '[data-theme="midnight"] .skeuo-drawer',
      '[data-theme="midnight"] .skeuo-btn-ivory:not(.midnight-friends-btn)',
      '[data-theme="legacy"] .skeuo-btn-ivory:not(.midnight-friends-btn)',
      '[data-theme="legacy"] .lobby-card-online',
      '[data-theme="legacy"] .lobby-card-friends',
      '[data-theme="legacy"] .lobby-offline-icon-bots',
      '[data-theme="legacy"] .lobby-offline-icon-pass',
      '[data-theme="legacy"] .midnight-friends-btn div.text-xs',
      '[data-theme="legacy"] .midnight-play-online div.text-xs',
    ]) {
      assert.ok(css.includes(token), `Missing expected CSS token: ${token}`);
    }
    assert.ok(!css.includes('[data-theme="legacy"] .skeuo-btn-ivory,'));
    assert.ok(!css.includes('[data-theme="midnight"] .skeuo-btn-ivory {'));
  });

  it('adds mobile-only Home adaptive viewport sizing with safe-area units and small/keyboard fallback scrolling without altering Desktop or themes', () => {
    const css = readFileSync(resolve(process.cwd(), 'src/index.css'), 'utf8');
    const welcomeSource = readFileSync(
      resolve(process.cwd(), 'src/screens/WelcomeScreen.tsx'),
      'utf8'
    );

    for (const token of [
      '-webkit-text-size-adjust: 100%;',
      'text-size-adjust: 100%;',
      '--home-safe-v: calc(min(100dvh, var(--home-viewport-h, 100dvh)) - env(safe-area-inset-top, 0px) - env(safe-area-inset-bottom, 0px));',
      '--home-safe-w: calc(min(100vw, var(--home-viewport-w, 100vw)) - env(safe-area-inset-left, 0px) - env(safe-area-inset-right, 0px));',
      'min-height: min(100dvh, var(--home-viewport-h, 100dvh));',
      '@media (max-width: 919px) and (orientation: portrait)',
      '.lobby-home-root:not([data-keyboard-open="true"]) .lobby-hero-mascot',
      '.lobby-home-root:not([data-keyboard-open="true"]):not([data-keyboard-locked-portrait="true"]) .lobby-split-grid',
      '.lobby-home-root[data-keyboard-open="true"]',
      '.lobby-home-root[data-keyboard-locked-portrait="true"] .lobby-split-grid',
      '@media (max-width: 919px) and (orientation: portrait) and (max-height: 589px)',
    ]) {
      assert.ok(css.includes(token), `Missing expected mobile adaptive Home CSS token: ${token}`);
    }

    assert.ok(welcomeSource.includes('useViewportOrientation()'));
    assert.ok(welcomeSource.includes('data-has-banner={hasTopHomeBanner'));
  });
});
