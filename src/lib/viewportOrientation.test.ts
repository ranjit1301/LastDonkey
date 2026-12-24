import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { computeViewportOrientationState } from './useViewportOrientation';
import {
  computeMobileTableLayout,
  estimateFlatMobileViewportBudget,
} from './tableSeatLayout';
import { evaluateMobileHomeFitBudget } from './mobileHomeLayout';

const ROOT_DIR = path.resolve(import.meta.dirname, '..', '..');

describe('Portrait & landscape orientation geometry + non-blocking docked chat layout', () => {
  it('maps portrait mobile to bottom-docked chat and landscape/desktop to right-docked chat', () => {
    // Portrait phones -> bottom-docked chat below player cards
    const iphonePortrait = computeViewportOrientationState(390, 844, 844);
    assert.equal(iphonePortrait.orientation, 'portrait');
    assert.equal(iphonePortrait.isLandscape, false);
    assert.equal(iphonePortrait.isCompactLandscape, false);
    assert.equal(iphonePortrait.chatDockMode, 'bottom');
    assert.equal(iphonePortrait.dockedChatWidthPx, 0);
    assert.equal(iphonePortrait.keyboardOpen, false);

    const androidPortrait = computeViewportOrientationState(360, 740, 740);
    assert.equal(androidPortrait.chatDockMode, 'bottom');

    // Portrait phone with mobile software keyboard open -> keyboardOpen detected
    const portraitKeyboard = computeViewportOrientationState(390, 844, 520);
    assert.equal(portraitKeyboard.keyboardOpen, true);
    assert.equal(portraitKeyboard.chatDockMode, 'bottom');

    // Landscape phone -> dedicated right-docked ~25% chat + compact landscape flag
    const iphoneLandscape = computeViewportOrientationState(844, 390, 390);
    assert.equal(iphoneLandscape.orientation, 'landscape');
    assert.equal(iphoneLandscape.isLandscape, true);
    assert.equal(iphoneLandscape.isCompactLandscape, true);
    assert.equal(iphoneLandscape.chatDockMode, 'right');
    assert.equal(iphoneLandscape.dockedChatWidthPx, 211);

    // Wide landscape phones (e.g. OnePlus 13R 927x421) also stay at ~25% rather than jumping to 300px
    const onePlusLandscape = computeViewportOrientationState(927, 421, 421);
    assert.equal(onePlusLandscape.isCompactLandscape, true);
    assert.equal(onePlusLandscape.dockedChatWidthPx, 232);

    // Tablet portrait (768x1024), Laptop (1024x768) & Desktop (1440x900) -> ~25% right-docked chat
    const tabletPortrait = computeViewportOrientationState(768, 1024, 1024);
    assert.equal(tabletPortrait.chatDockMode, 'right');
    assert.equal(tabletPortrait.isCompactLandscape, false);
    assert.equal(tabletPortrait.dockedChatWidthPx, 192);

    const laptop = computeViewportOrientationState(1024, 640, 640);
    assert.equal(laptop.isDesktop, true);
    assert.equal(laptop.chatDockMode, 'right');
    assert.equal(laptop.dockedChatWidthPx, 256);

    const desktop = computeViewportOrientationState(1440, 900, 900);
    assert.equal(desktop.isDesktop, true);
    assert.equal(desktop.chatDockMode, 'right');
    assert.equal(desktop.dockedChatWidthPx, 360);
  });

  it('keeps 2–6 player card table geometry free of horizontal overflow in mobile landscape (with and without docked chat)', () => {
    for (const totalPlayers of [2, 3, 4, 5, 6]) {
      // Full landscape phone (844x390)
      const fullLandscape = computeMobileTableLayout({
        viewportWidth: 844,
        viewportHeight: 390,
        totalPlayers,
        playedCardsCount: Math.min(totalPlayers, 6),
        handSize: 13,
      });
      assert.equal(fullLandscape.isCompactLandscape, true);
      assert.equal(fullLandscape.density, 'ultra');
      assert.equal(fullLandscape.opponentAvatarSize, 'xs');
      assert.equal(fullLandscape.handCardSizeOverride, 'sm');

      const fullBudget = estimateFlatMobileViewportBudget({
        viewportWidth: 844,
        viewportHeight: 390,
        totalPlayers,
        playedCardsCount: Math.min(totalPlayers, 6),
        handSize: 13,
      });
      assert.equal(
        fullBudget.hasHorizontalOverflow,
        false,
        `Unexpected horizontal overflow for ${totalPlayers}P at 844x390`
      );

      // Landscape phone with ~25% docked right chat open (844 - 211 = 633px table width)
      const chatOpenBudget = estimateFlatMobileViewportBudget({
        viewportWidth: 633,
        viewportHeight: 390,
        totalPlayers,
        playedCardsCount: Math.min(totalPlayers, 6),
        handSize: 13,
      });
      assert.equal(
        chatOpenBudget.hasHorizontalOverflow,
        false,
        `Unexpected horizontal overflow for ${totalPlayers}P with right chat open (633x390)`
      );
    }
  });

  it('removes modal overlay, backdrop blur, dimming, and floating positioning from RoomChatPanel', () => {
    const chatSrc = fs.readFileSync(
      path.join(ROOT_DIR, 'src/components/RoomChatPanel.tsx'),
      'utf8'
    );
    assert.equal(chatSrc.includes('fixed inset-0'), false, 'RoomChatPanel must not use fixed inset-0 overlay');
    assert.equal(chatSrc.includes('backdrop-blur'), false, 'RoomChatPanel must not blur the game table');
    assert.equal(chatSrc.includes('aria-modal="true"'), false, 'RoomChatPanel must not be a blocking modal dialog');
    assert.ok(chatSrc.includes('data-testid="room-chat-collapsed-bar"'));
    assert.ok(chatSrc.includes('testId="portrait-chat-collapsed-btn"'));
    assert.ok(chatSrc.includes('room-chat-cooldown-banner'));
    assert.ok(chatSrc.includes('data-dock-mode={dockMode}'));
  });

  it('configures PWA manifest orientation to any so browsers & PWAs respect auto-rotate', () => {
    const viteSrc = fs.readFileSync(path.join(ROOT_DIR, 'vite.config.ts'), 'utf8');
    assert.ok(
      viteSrc.includes("orientation: 'any'"),
      'Expected PWA manifest in vite.config.ts to use orientation: any'
    );
    assert.equal(
      viteSrc.includes("orientation: 'portrait'"),
      false,
      'PWA manifest must not lock orientation to portrait'
    );
  });

  it('removes Room Chat and unused chat layout space completely from GameLobbyScreen while gating table chat on isOnlineRoomChatAvailable', () => {
    const lobbySrc = fs.readFileSync(
      path.join(ROOT_DIR, 'src/screens/GameLobbyScreen.tsx'),
      'utf8'
    );
    const tableSrc = fs.readFileSync(
      path.join(ROOT_DIR, 'src/screens/CardTableScreen.tsx'),
      'utf8'
    );
    const appSrc = fs.readFileSync(path.join(ROOT_DIR, 'src/App.tsx'), 'utf8');

    assert.equal(lobbySrc.includes('RoomChatPanel'), false);
    assert.equal(lobbySrc.includes('RoomChatToggleButton'), false);
    assert.equal(lobbySrc.includes('RoomChatStateProps'), false);
    assert.equal(lobbySrc.includes('roomChat'), false);
    assert.equal(lobbySrc.includes('dockedChatWidthPx'), false);
    assert.equal(lobbySrc.includes('chatDockMode'), false);

    assert.ok(tableSrc.includes('isOnlineRoomChatAvailable'));
    assert.ok(appSrc.includes('isOnlineRoomChatAvailable'));
  });

  it('activates 2-column split with side-by-side Row 2 on Desktop and Mobile Landscape while keeping Mobile Portrait vertical stack', () => {
    const cssSrc = fs.readFileSync(path.join(ROOT_DIR, 'src/index.css'), 'utf8');
    const welcomeSrc = fs.readFileSync(
      path.join(ROOT_DIR, 'src/screens/WelcomeScreen.tsx'),
      'utf8'
    );

    assert.ok(
      cssSrc.includes('@media (min-width: 920px), (orientation: landscape) and (min-width: 560px)')
    );
    assert.ok(
      cssSrc.includes('@media (orientation: landscape) and (max-height: 540px) and (min-width: 560px)')
    );
    assert.ok(
      cssSrc.includes('@media (max-width: 919px) and (orientation: portrait)')
    );
    assert.ok(welcomeSrc.includes('lobby-home-header'));
    assert.ok(welcomeSrc.includes('lobby-home-main'));
    assert.ok(welcomeSrc.includes('lobby-friends-portrait-layout'));
    assert.ok(welcomeSrc.includes('lobby-friends-split-layout'));
    assert.ok(welcomeSrc.includes('data-keyboard-open={homeKeyboardOpen'));
    assert.ok(welcomeSrc.includes('data-keyboard-locked-portrait={homeKeyboardOpen && keyboardLockedPortrait'));
  });

  it('fits Home screen controls without scrolling across common mobile portrait and landscape viewports while allowing fallback scrolling on tiny screens and open keyboard', () => {
    const portraitPhones = [
      { label: 'Android Compact 360x640', viewportWidth: 360, viewportHeight: 640 },
      { label: 'iPhone SE 375x667', viewportWidth: 375, viewportHeight: 667 },
      { label: 'Android Standard 360x740', viewportWidth: 360, viewportHeight: 740 },
      { label: 'iPhone Mini/X Notched 375x812', viewportWidth: 375, viewportHeight: 812, safeAreaTopPx: 44, safeAreaBottomPx: 34 },
      { label: 'iPhone 14 Notched 390x844', viewportWidth: 390, viewportHeight: 844, safeAreaTopPx: 47, safeAreaBottomPx: 34 },
      { label: 'Pixel 7 412x915', viewportWidth: 412, viewportHeight: 915, safeAreaTopPx: 24, safeAreaBottomPx: 16 },
      { label: 'iPhone Pro Max Notched 430x932', viewportWidth: 430, viewportHeight: 932, safeAreaTopPx: 59, safeAreaBottomPx: 34 },
    ];

    for (const phone of portraitPhones) {
      const m = evaluateMobileHomeFitBudget(phone);
      assert.equal(m.mode, 'mobile-portrait', phone.label);
      assert.equal(
        m.fitsWithoutScroll,
        true,
        `${phone.label} required ${m.totalRequiredHeightPx}px > ${phone.viewportHeight}px`
      );
      assert.ok(m.navControlSizePx >= 40, `${phone.label} nav touch target too small`);
      assert.ok(m.minInteractiveTouchPx >= 38, `${phone.label} interactive touch target too small`);
      assert.ok(m.offlineCardMinHeightPx >= 46, `${phone.label} offline button too short`);
    }

    const landscapePhones = [
      { label: 'Small Landscape 640x360', viewportWidth: 640, viewportHeight: 360 },
      { label: 'iPhone SE Landscape 667x375', viewportWidth: 667, viewportHeight: 375 },
      { label: 'Android Landscape 740x360', viewportWidth: 740, viewportHeight: 360 },
      { label: 'iPhone X Landscape 812x375', viewportWidth: 812, viewportHeight: 375, safeAreaLeftPx: 44, safeAreaRightPx: 44, safeAreaBottomPx: 21 },
      { label: 'iPhone 14 Landscape 844x390', viewportWidth: 844, viewportHeight: 390, safeAreaLeftPx: 47, safeAreaRightPx: 47, safeAreaBottomPx: 21 },
      { label: 'Pixel 7 Landscape 915x412', viewportWidth: 915, viewportHeight: 412, safeAreaLeftPx: 24, safeAreaBottomPx: 16 },
      { label: 'iPhone Pro Max Landscape 932x430', viewportWidth: 932, viewportHeight: 430, safeAreaLeftPx: 59, safeAreaRightPx: 59, safeAreaBottomPx: 21 },
    ];

    for (const phone of landscapePhones) {
      const m = evaluateMobileHomeFitBudget(phone);
      assert.equal(m.mode, 'mobile-landscape', phone.label);
      assert.equal(
        m.fitsWithoutScroll,
        true,
        `${phone.label} required ${m.totalRequiredHeightPx}px > ${phone.viewportHeight}px`
      );
      assert.ok(m.minInteractiveTouchPx >= 34, `${phone.label} control too short`);
      assert.ok(m.offlineCardMinHeightPx >= 44, `${phone.label} offline mode card too short`);
    }

    // Exceptionally small screens & open software keyboard enable fallback scrolling
    for (const edge of [
      { viewportWidth: 320, viewportHeight: 568 },
      { viewportWidth: 568, viewportHeight: 320 },
      { viewportWidth: 480, viewportHeight: 320 },
      { viewportWidth: 390, viewportHeight: 844, visualHeight: 490 },
      { viewportWidth: 844, viewportHeight: 390, keyboardOpen: true },
    ]) {
      const m = evaluateMobileHomeFitBudget(edge);
      assert.equal(m.mode, 'mobile-small-fallback');
      assert.equal(m.allowsFallbackScroll, true);
    }

    // Desktop viewports remain untouched
    for (const desk of [
      { viewportWidth: 1024, viewportHeight: 768 },
      { viewportWidth: 1280, viewportHeight: 720 },
      { viewportWidth: 1440, viewportHeight: 900 },
    ]) {
      const m = evaluateMobileHomeFitBudget(desk);
      assert.equal(m.mode, 'desktop');
    }

    // OnePlus 13R CSS dimensions (3.0x DPR 421x927 / 927x421; 3.5x DPR 361x794 / 794x361)
    for (const onePlus of [
      { label: 'OnePlus 13R 3x Portrait', viewportWidth: 421, viewportHeight: 927, safeAreaTopPx: 36, safeAreaBottomPx: 16, mode: 'mobile-portrait' as const },
      { label: 'OnePlus 13R 3.5x Portrait', viewportWidth: 361, viewportHeight: 794, safeAreaTopPx: 32, safeAreaBottomPx: 16, mode: 'mobile-portrait' as const },
      { label: 'OnePlus 13R 3x Landscape', viewportWidth: 927, viewportHeight: 421, safeAreaLeftPx: 36, safeAreaBottomPx: 16, mode: 'mobile-landscape' as const },
      { label: 'OnePlus 13R 3.5x Landscape', viewportWidth: 794, viewportHeight: 361, safeAreaLeftPx: 32, safeAreaBottomPx: 16, mode: 'mobile-landscape' as const },
    ]) {
      const m = evaluateMobileHomeFitBudget(onePlus);
      assert.equal(m.mode, onePlus.mode, onePlus.label);
      assert.equal(
        m.fitsWithoutScroll,
        true,
        `${onePlus.label} required ${m.totalRequiredHeightPx}px > ${onePlus.viewportHeight}px`
      );
    }
  });

  it('configures orientation: any, triggers SW updates on resume/visibility, and syncs measured WebView viewport vars', () => {
    const viteSrc = fs.readFileSync(path.join(ROOT_DIR, 'vite.config.ts'), 'utf8');
    const mainSrc = fs.readFileSync(path.join(ROOT_DIR, 'src/main.tsx'), 'utf8');
    const hookSrc = fs.readFileSync(
      path.join(ROOT_DIR, 'src/lib/useViewportOrientation.ts'),
      'utf8'
    );
    const htmlSrc = fs.readFileSync(path.join(ROOT_DIR, 'index.html'), 'utf8');

    assert.ok(viteSrc.includes("orientation: 'any'"));

    assert.ok(mainSrc.includes('controllerchange'));
    assert.ok(mainSrc.includes('lastdonkey:app-resume'));
    assert.ok(mainSrc.includes('activeRegistration.update()'));

    assert.ok(hookSrc.includes('--home-viewport-w'));
    assert.ok(hookSrc.includes('--home-viewport-h'));
    assert.ok(hookSrc.includes('--table-viewport-h'));
    assert.ok(hookSrc.includes('lastdonkey:app-resume'));
    assert.ok(htmlSrc.includes('--home-viewport-h'));
  });

  it('wires non-scrolling CardTableScreen viewport sizing, compact landscape/portrait CSS, chat-history-only scroll, and Android v1.5', () => {
    const tableSrc = fs.readFileSync(
      path.join(ROOT_DIR, 'src/screens/CardTableScreen.tsx'),
      'utf8'
    );
    const chatSrc = fs.readFileSync(
      path.join(ROOT_DIR, 'src/components/RoomChatPanel.tsx'),
      'utf8'
    );
    const cssSrc = fs.readFileSync(path.join(ROOT_DIR, 'src/index.css'), 'utf8');
    const gradleSrc = fs.readFileSync(
      path.join(ROOT_DIR, 'android/app/build.gradle'),
      'utf8'
    );

    assert.ok(tableSrc.includes('--table-viewport-h'));
    assert.ok(tableSrc.includes('data-compact-landscape='));
    assert.ok(tableSrc.includes('data-compact-portrait='));
    assert.ok(tableSrc.includes("mobileLayout.allowsFallbackScroll ? 'overflow-y-auto' : 'overflow-y-hidden'"));
    assert.ok(tableSrc.includes('computePortraitBottomChatHeightPx'));

    assert.ok(chatSrc.includes('data-testid="room-chat-messages"'));
    assert.ok(chatSrc.includes('overflow-y-auto overscroll-contain'));

    assert.ok(cssSrc.includes('.table-played-card-compact-landscape'));
    assert.ok(cssSrc.includes('.table-hand-card-compact-landscape'));
    assert.ok(cssSrc.includes('.table-hand-card-compact-portrait'));
    assert.ok(cssSrc.includes('[data-testid="room-chat-panel"][data-dock-mode="right"]'));
    assert.ok(cssSrc.includes('[data-testid="room-chat-panel"][data-dock-mode="bottom"]'));

    assert.ok(gradleSrc.includes('versionCode 11'));
    assert.ok(gradleSrc.includes('versionName "1.10"'));
  });

  it('prevents landscape felt/timer clipping, keeps hand lift within track padding, supports two-row full-name seats, and scrolls quick chat horizontally', () => {
    const tableSrc = fs.readFileSync(
      path.join(ROOT_DIR, 'src/screens/CardTableScreen.tsx'),
      'utf8'
    );
    const handSrc = fs.readFileSync(
      path.join(ROOT_DIR, 'src/components/PlayerHandTray.tsx'),
      'utf8'
    );
    const cardSrc = fs.readFileSync(
      path.join(ROOT_DIR, 'src/components/PlayingCard.tsx'),
      'utf8'
    );
    const chatSrc = fs.readFileSync(
      path.join(ROOT_DIR, 'src/components/RoomChatPanel.tsx'),
      'utf8'
    );
    const cssSrc = fs.readFileSync(path.join(ROOT_DIR, 'src/index.css'), 'utf8');

    // Center felt must never slice Zone 3 turn banner/timer vertically in compact landscape
    assert.ok(tableSrc.includes('min-h-fit overflow-x-clip'));
    assert.ok(tableSrc.includes('<LiveAnalogCountdownTimer'));
    assert.ok(tableSrc.includes("? '2xs'"));
    assert.ok(tableSrc.includes('data-seat-layout={'));
    assert.ok(tableSrc.includes("'two-row-full-name'"));
    assert.ok(tableSrc.includes('pt-2.5 pb-0'));

    // Hand tray padding (10px top / 4px bottom) bounds compactLandscape card lift (-8px) and dim (+2px) so scrollHeight <= clientHeight
    assert.ok(handSrc.includes("'pt-2.5 pb-1'"));
    assert.ok(handSrc.includes('compactLandscape={compactLandscape}'));
    assert.ok(cardSrc.includes('compactLandscape = false'));
    assert.ok(cardSrc.includes("'-translate-y-2"));
    assert.ok(cardSrc.includes("'translate-y-[2px]'"));

    // Quick chat horizontal scrolling + 25% compact right dock
    assert.ok(chatSrc.includes('data-testid="room-chat-quick-replies"'));
    assert.ok(chatSrc.includes('overflow-x-auto overflow-y-hidden touch-pan-x overscroll-x-contain chat-quick-scrollbar'));
    assert.ok(chatSrc.includes('onWheel={handleQuickRepliesWheel}'));
    assert.ok(cssSrc.includes('.chat-quick-scrollbar'));
    assert.ok(cssSrc.includes('.table-opp-avatar-compact-landscape'));
    assert.ok(cssSrc.includes('width: 48px;'));
    assert.ok(cssSrc.includes('height: 60px;'));
  });

  it('provides gameplay-first chat UX: collapsed default with unread badge, 3.5s seat bubbles, zero-keyboard quick replies/emojis, minimal typing mode, autofill off, and auto-dismiss', () => {
    const appSrc = fs.readFileSync(path.join(ROOT_DIR, 'src/App.tsx'), 'utf8');
    const chatSrc = fs.readFileSync(
      path.join(ROOT_DIR, 'src/components/RoomChatPanel.tsx'),
      'utf8'
    );
    const tableSrc = fs.readFileSync(
      path.join(ROOT_DIR, 'src/screens/CardTableScreen.tsx'),
      'utf8'
    );
    const emojiBarSrc = fs.readFileSync(
      path.join(ROOT_DIR, 'src/components/TableEmojiBar.tsx'),
      'utf8'
    );
    const cssSrc = fs.readFileSync(path.join(ROOT_DIR, 'src/index.css'), 'utf8');

    // 1. Chat collapsed by default + unread badge + temporary speech bubbles ONLY for incoming live messages
    assert.ok(appSrc.includes('setChatOpen(false)'));
    assert.ok(appSrc.includes('CHAT_SPEECH_BUBBLE_DURATION_MS'));
    assert.ok(appSrc.includes('pushChatBubble(message)'));
    assert.ok(appSrc.includes('lastConfirmedSendSeq'));
    assert.ok(chatSrc.includes('data-testid="room-chat-unread-badge"'));
    assert.ok(chatSrc.includes('data-testid="chat-speech-bubble"'));
    assert.ok(tableSrc.includes('<ChatSpeechBubble'));
    assert.ok(tableSrc.includes('sideOfSeat={opponents.length === 1}'));

    // 2. Consolidated bottom emoji next to Chat (no duplicate header smiley; no permanently visible quick replies on gameplay screen; quick replies retained in expanded chat)
    const voiceSrc = fs.readFileSync(
      path.join(ROOT_DIR, 'src/components/VoiceChatControls.tsx'),
      'utf8'
    );
    const headerSlice = tableSrc.slice(
      tableSrc.indexOf('<header'),
      tableSrc.indexOf('</header>')
    );
    assert.equal(headerSlice.includes('<TableEmojiPickerButton'), false, 'Duplicate header smiley must be removed');
    assert.equal(headerSlice.includes('<RoomChatToggleButton'), false, 'Chat toggle moves to bottom next to consolidated smiley');
    assert.ok(headerSlice.includes('<VoiceChatControls'));

    assert.equal(chatSrc.includes('room-chat-quick-bar-collapsed'), false, 'Permanently visible quick replies bar must be removed');
    assert.equal(chatSrc.includes('collapsed-chat-emoji-btn'), false, 'Duplicate collapsed emoji button must be consolidated');
    assert.equal(chatSrc.includes('collapsed-chat-emoji-tray'), false);
    assert.equal(chatSrc.includes('collapsedLeadingControl'), false, 'Smiley icon must not render inside RoomChatPanel or its header');
    assert.ok(chatSrc.includes('data-testid="room-chat-quick-replies"'), 'Predefined quick replies must remain inside expanded chat');
    assert.equal(
      chatSrc.includes('inputRef.current?.focus()'),
      false,
      'Tapping emojis must not force the software keyboard open'
    );
    assert.ok(tableSrc.includes('data-testid="bottom-comm-controls"'));
    assert.ok(emojiBarSrc.includes("position: 'fixed'"));
    assert.ok(emojiBarSrc.includes('computeEmojiPopoverCoords'));
    assert.ok(emojiBarSrc.includes('data-testid="table-emoji-recipients"'));

    // Single Mic ON/OFF toggle with no separate voice chat window and private-room restriction preserved
    assert.ok(voiceSrc.includes('data-testid="voice-mic-toggle"'));
    assert.equal(voiceSrc.includes('voice-chat-popover'), false, 'Separate voice chat window must be removed');
    assert.equal(voiceSrc.includes('Headphones'), false, 'Headphone icon must be replaced with mic toggle');
    assert.equal(voiceSrc.includes('HeadphoneOff'), false);
    assert.ok(voiceSrc.includes('onJoinVoice'));
    assert.ok(voiceSrc.includes('onLeaveVoice'));
    assert.ok(appSrc.includes("onlineRoom.visibility === 'private'"));

    // 3. Minimal typing mode above keyboard + autofill suppression + auto-dismiss on confirmed send + easy dismissal
    assert.ok(chatSrc.includes('data-typing-mode={isTypingMode'));
    assert.ok(chatSrc.includes("'room-chat-typing-bar'"));
    assert.ok(chatSrc.includes('data-testid="room-chat-dismiss-keyboard-btn"'));
    assert.ok(chatSrc.includes('autoComplete="off"'));
    assert.ok(chatSrc.includes('autoCorrect="off"'));
    assert.ok(chatSrc.includes('spellCheck={false}'));
    assert.ok(chatSrc.includes('enterKeyHint="send"'));
    assert.ok(chatSrc.includes('prevConfirmedSendSeqRef'));
    assert.ok(chatSrc.includes('prevKeyboardOpenRef'));
    assert.ok(tableSrc.includes('bottomChatTyping: effectiveChatTyping'));
    assert.ok(tableSrc.includes('centerFeltRef.current?.scrollIntoView'));
    assert.ok(cssSrc.includes('[data-testid="room-chat-panel"][data-dock-mode="right"][data-typing-mode="true"]'));

    // 4. Consolidated single smiley: NO emoji button/picker inside chat composer or header
    assert.equal(chatSrc.includes('room-chat-emoji-toggle-btn'), false, 'Chat composer must not contain a duplicate smiley icon');
    assert.equal(chatSrc.includes('room-chat-emoji-picker'), false, 'Chat composer must not contain a duplicate emoji picker');
    assert.equal(chatSrc.includes('TableEmojiPickerButton'), false, 'Chat panel must never render a smiley icon');

    // 5. 12P balanced 6+5 opponents, 6+6 played cards, and non-obscuring Row 1 detached callouts
    assert.ok(tableSrc.includes('data-testid="opponents-row-1"'));
    assert.ok(tableSrc.includes('data-testid="opponents-row-2"'));
    assert.ok(tableSrc.includes('data-testid="played-cards-row-1"'));
    assert.ok(tableSrc.includes('data-testid="played-cards-row-2"'));
    assert.ok(tableSrc.includes('data-testid="row1-felt-callout-left"'));
    assert.ok(tableSrc.includes('data-testid="row1-felt-callout-right"'));
    assert.ok(tableSrc.includes('detachedInFelt'));
    assert.ok(tableSrc.includes('mobileLayout.isExpandedTable ? null'));

    // 6. Measured container sizing, Legacy white player names, compactPortrait lift clearance, and preview removal
    assert.ok(tableSrc.includes('new ResizeObserver(updateMeasurement)'));
    assert.ok(tableSrc.includes('data-measured-table-width={measuredMainWidth}'));
    assert.equal(tableSrc.includes('fillContainer'), false);
    assert.ok(tableSrc.includes('table-seat-player-name'));
    assert.ok(
      cssSrc.includes('[data-theme="legacy"] [data-testid="original-opponents-row"] [data-player-seat-id] .table-seat-player-name')
    );
    assert.ok(
      cssSrc.includes('[data-theme="legacy"] [data-testid="local-player-footer"] .table-seat-player-name')
    );
    const playingCardSrc = fs.readFileSync(
      path.join(ROOT_DIR, 'src/components/PlayingCard.tsx'),
      'utf8'
    );
    const handTraySrc = fs.readFileSync(
      path.join(ROOT_DIR, 'src/components/PlayerHandTray.tsx'),
      'utf8'
    );
    assert.ok(playingCardSrc.includes('compactPortrait = false'));
    assert.ok(handTraySrc.includes("'pt-2.5 pb-0.5'"));

    const welcomeSrc = fs.readFileSync(path.join(ROOT_DIR, 'src/screens/WelcomeScreen.tsx'), 'utf8');
    assert.equal(appSrc.includes('MultiplayerPreviewScreen'), false);
    assert.equal(appSrc.includes('preview12PlayerMock'), false);
    assert.equal(appSrc.includes('preview-12p'), false);
    assert.ok(appSrc.includes("useState<AppScreen>('welcome')"));
    assert.equal(welcomeSrc.includes('menu-preview-12p-button'), false);
    assert.equal(welcomeSrc.includes('onOpenExpandedPreview'), false);
  });
});

