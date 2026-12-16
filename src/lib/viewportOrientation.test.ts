import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { computeViewportOrientationState } from './useViewportOrientation';
import {
  computeMobileTableLayout,
  estimateFlatMobileViewportBudget,
} from './tableSeatLayout';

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

    // Landscape phone -> dedicated right-docked chat + compact landscape flag
    const iphoneLandscape = computeViewportOrientationState(844, 390, 390);
    assert.equal(iphoneLandscape.orientation, 'landscape');
    assert.equal(iphoneLandscape.isLandscape, true);
    assert.equal(iphoneLandscape.isCompactLandscape, true);
    assert.equal(iphoneLandscape.chatDockMode, 'right');
    assert.ok(iphoneLandscape.dockedChatWidthPx >= 236 && iphoneLandscape.dockedChatWidthPx <= 280);

    // Tablet portrait (768x1024) & Desktop (1440x900) -> dedicated right-docked chat
    const tabletPortrait = computeViewportOrientationState(768, 1024, 1024);
    assert.equal(tabletPortrait.chatDockMode, 'right');
    assert.equal(tabletPortrait.isCompactLandscape, false);

    const desktop = computeViewportOrientationState(1440, 900, 900);
    assert.equal(desktop.isDesktop, true);
    assert.equal(desktop.chatDockMode, 'right');
    assert.equal(desktop.dockedChatWidthPx, 332);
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

      // Landscape phone with docked right chat open (844 - 276 = 568px table width)
      const chatOpenBudget = estimateFlatMobileViewportBudget({
        viewportWidth: 568,
        viewportHeight: 390,
        totalPlayers,
        playedCardsCount: Math.min(totalPlayers, 6),
        handSize: 13,
      });
      assert.equal(
        chatOpenBudget.hasHorizontalOverflow,
        false,
        `Unexpected horizontal overflow for ${totalPlayers}P with right chat open (568x390)`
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
});
