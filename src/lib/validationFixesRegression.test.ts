import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { RoomManager } from '../server/roomManager.ts';
import { createDoubleDeck, sortHand } from '../engine/deck.ts';
import { PlayerHandTray } from '../components/PlayerHandTray.tsx';

const ROOT = path.resolve(import.meta.dirname, '..', '..');

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

describe('Validation fixes regression suite', () => {
  it('1. Keeps local suit-count chips on a single row with stable footer height', () => {
    const cardTable = readRepoFile('src/screens/CardTableScreen.tsx');
    const suitCountBlockStart = cardTable.indexOf('data-testid="local-hand-suit-counts"');
    assert.ok(suitCountBlockStart > -1);
    const suitCountBlock = cardTable.slice(suitCountBlockStart, suitCountBlockStart + 700);
    assert.ok(suitCountBlock.includes('flex-nowrap'), 'Suit-count chips must stay single-row');
    assert.ok(!suitCountBlock.includes('flex-wrap'), 'Suit-count chips must not wrap');
    assert.equal(
      (cardTable.match(/data-testid="local-hand-suit-counts"/g) ?? []).length,
      1,
      'Must render exactly one local suit-count group'
    );
    const footerStart = cardTable.indexOf('data-testid="local-player-footer"');
    const footerBlock = cardTable.slice(footerStart, footerStart + 420);
    assert.ok(footerBlock.includes('min-h-[36px]'), 'Compact portrait footer must lock min-height');
    assert.ok(footerBlock.includes('min-h-[46px]'), 'Standard mobile footer must lock min-height');
  });

  it('2. Preserves edge alignment for CUT! and +N CARDS badges during pop animation', () => {
    const css = readRepoFile('src/index.css');
    const keyframeStart = css.indexOf('@keyframes trick-badge-pop');
    assert.ok(keyframeStart > -1);
    const keyframeBlock = css.slice(keyframeStart, keyframeStart + 420);
    assert.ok(
      keyframeBlock.includes('var(--badge-shift-x, -50%)'),
      'trick-badge-pop must honor --badge-shift-x so left/right badges do not shift off-screen'
    );

    const avatarSrc = readRepoFile('src/components/BotAvatar.tsx');
    assert.ok(avatarSrc.includes("left-0 [--badge-shift-x:0%]"));
    assert.ok(avatarSrc.includes("right-0 [--badge-shift-x:0%]"));
    assert.ok(avatarSrc.includes("left-1/2 -translate-x-1/2 [--badge-shift-x:-50%]"));
    assert.ok(
      avatarSrc.includes("badgePlacement === 'top' ? '-top-[26px]' : '-bottom-2.5'"),
      'Top-placed local avatar badges must clear the local player name and suit-count chips'
    );

    const cardTableSrc = readRepoFile('src/screens/CardTableScreen.tsx');
    assert.ok(
      cardTableSrc.includes('useTwoRowCompactSeat') && cardTableSrc.includes("? 'right'\n                            : 'left'"),
      'Compact 7-12P opponent seats must anchor CUT!/+N CARDS inside the seat (left except right edge)'
    );
  });

  it('3. Prevents 844x390 12P full-trick vertical overflow', () => {
    const css = readRepoFile('src/index.css');
    const landscapeCardRule = css.slice(
      css.indexOf('.table-played-card-expanded-landscape {'),
      css.indexOf('.table-played-card-expanded-landscape {') + 180
    );
    assert.ok(landscapeCardRule.includes('height: 46px;'));

    const cardTable = readRepoFile('src/screens/CardTableScreen.tsx');
    assert.ok(cardTable.includes('max-h-[205px] overflow-hidden rounded-[16px] gap-0.5 px-2 py-0.5'));
    assert.ok(cardTable.includes('compact={useCompactSize || mobileLayout.isCompactLandscape}'));
  });

  it('4. Handles guest profile initialization race safely without discarding edits', () => {
    const profileSrc = readRepoFile('src/screens/ProfileScreen.tsx');
    assert.ok(profileSrc.includes('const [loading, setLoading] = useState(true);'));
    assert.ok(profileSrc.includes('pendingNicknameSaveRef'));
    assert.ok(profileSrc.includes('pendingAvatarIdRef'));
    assert.ok(profileSrc.includes('res.status === 401'));
    assert.ok(profileSrc.includes('await ensureGuestProfile({})'));
    assert.ok(profileSrc.includes('data-testid="profile-loading-banner"'));
    assert.ok(profileSrc.includes('Finishing profile setup — your nickname will save automatically.'));
    assert.ok(profileSrc.includes("Guest · Sign in with Google for Ranked"));
  });

  it('5. Consolidates table notifications and prevents opponent overlap', () => {
    const appSrc = readRepoFile('src/App.tsx');
    assert.ok(appSrc.includes("if (screenRef.current === 'table')"));
    assert.ok(appSrc.includes('data-testid="global-toast-region"'));
    assert.ok(appSrc.includes("screen === 'table' ? toasts.slice(-1) : toasts"));
    assert.ok(appSrc.includes('sm:top-[calc(env(safe-area-inset-top,0px)+6px)]'));
  });

  it('6. Auto-suffixes duplicate untouched default Guest Player names while keeping custom name uniqueness', () => {
    const manager = new RoomManager({
      onRoomUpdated: () => {},
      onNotification: () => {},
      onRoomClosed: () => {},
    });
    const created = manager.createRoom({
      playerName: 'Guest Player',
      capacity: 4,
      visibility: 'private',
      difficulty: 'easy',
      turnTimerSeconds: 20,
    });
    assert.equal(created.ok, true);
    if (!created.ok) return;

    const join2 = manager.joinRoom({
      roomCode: created.room.roomCode,
      playerName: 'Guest Player',
    });
    assert.equal(join2.ok, true);
    if (join2.ok) {
      assert.equal(join2.room.seats[1].name, 'Guest Player 2');
    }

    const join3 = manager.joinRoom({
      roomCode: created.room.roomCode,
      playerName: 'guest player',
    });
    assert.equal(join3.ok, true);
    if (join3.ok) {
      assert.equal(join3.room.seats[2].name, 'Guest Player 3');
    }

    const custom1 = manager.joinRoom({
      roomCode: created.room.roomCode,
      playerName: 'Ranjit',
    });
    assert.equal(custom1.ok, true);

    const created2 = manager.createRoom({
      playerName: 'Ranjit',
      capacity: 3,
      visibility: 'private',
      difficulty: 'easy',
      turnTimerSeconds: 20,
    });
    assert.equal(created2.ok, true);
    if (!created2.ok) return;

    const dupCustom = manager.joinRoom({
      roomCode: created2.room.roomCode,
      playerName: 'Ranjit',
    });
    assert.equal(dupCustom.ok, false);
    if (!dupCustom.ok) {
      assert.equal(
        dupCustom.error,
        'That player name is already taken in this room. Please choose a different name.'
      );
    }
  });

  it('7. Minor readability corrections: ribbon text fit, Bots title, landscape chat quick replies wrap', () => {
    const ribbonSrc = readRepoFile('src/components/HomeLobbyArt.tsx');
    assert.ok(ribbonSrc.includes('textLength="256"'));
    assert.ok(ribbonSrc.includes('lengthAdjust="spacingAndGlyphs"'));
    assert.ok(ribbonSrc.includes('CLASSIC CARD GAME · RANG VAPAS'));

    const lobbySrc = readRepoFile('src/screens/GameLobbyScreen.tsx');
    assert.ok(lobbySrc.includes(": 'Practice vs Bots';"));

    const chatSrc = readRepoFile('src/components/RoomChatPanel.tsx');
    assert.ok(chatSrc.includes("'px-1.5 py-1 flex flex-wrap items-center gap-1'"));
  });

  it('8. Validates 52+ accumulated double-deck hand rendering, suit counts, collection, and play updates', () => {
    const countBySuit = (hand: { suit: string }[]) => {
      const counts: Record<string, number> = { spades: 0, hearts: 0, clubs: 0, diamonds: 0 };
      for (const c of hand) counts[c.suit] += 1;
      return counts;
    };

    const renderTray = (hand: ReturnType<typeof sortHand>, ledSuit: 'spades' | 'hearts' | null) => {
      const legalCardIds = new Set<string>(
        (ledSuit ? hand.filter((c) => c.suit === ledSuit) : hand).map((c) => c.id)
      );
      return renderToStaticMarkup(
        React.createElement(PlayerHandTray, {
          sortedHand: hand,
          ledSuit,
          canActNow: true,
          isFirstTurnOfGame: false,
          turnContextKey: `test-${hand.length}-cards`,
          legalCardIds,
          selectedCardId: null,
          getCardSelectionState: (id: string) => ({
            isLegal: legalCardIds.has(id),
            isSelectable: legalCardIds.has(id),
            isVisuallyDisabled: !legalCardIds.has(id),
            isWaitingMuted: false,
          }),
          onCardTap: () => {},
          compactPortrait: true,
          isExpandedTable: true,
        })
      );
    };

    const deck = createDoubleDeck();
    const countCards = (html: string) =>
      (html.match(/aria-label="[^"]*(?:Spades|Hearts|Clubs|Diamonds)[^"]*"/g) ?? []).length;

    // 56-card accumulated hand
    const hand56 = sortHand(deck.slice(0, 56));
    assert.equal(hand56.length, 56);
    const counts56 = countBySuit(hand56);
    assert.equal(counts56.spades + counts56.hearts + counts56.clubs + counts56.diamonds, 56);
    assert.ok(counts56.spades > 0 && counts56.hearts > 0 && counts56.clubs > 0 && counts56.diamonds > 0);
    assert.equal(countCards(renderTray(hand56, 'spades')), 56, 'All 56 accumulated cards must render');

    // Simulate CUT collecting +12 cards (68 total)
    const hand68 = sortHand(deck.slice(0, 68));
    const counts68 = countBySuit(hand68);
    assert.equal(counts68.spades + counts68.hearts + counts68.clubs + counts68.diamonds, 68);
    assert.equal(countCards(renderTray(hand68, null)), 68, 'All 68 cards after CUT collection must render');

    // Simulate playing 1 spade card (67 remaining)
    const playedIdx = hand68.findIndex((c) => c.suit === 'spades');
    assert.ok(playedIdx >= 0);
    const hand67 = hand68.filter((_, i) => i !== playedIdx);
    const counts67 = countBySuit(hand67);
    assert.equal(counts67.spades, counts68.spades - 1);
    assert.equal(counts67.spades + counts67.hearts + counts67.clubs + counts67.diamonds, 67);
    assert.equal(countCards(renderTray(hand67, 'hearts')), 67, 'All 67 cards after playing 1 must render');

    // Single-suit extreme hand (all 26 spades from double deck => 3 zero-count suits)
    const onlySpades = sortHand(deck.filter((c) => c.suit === 'spades'));
    assert.equal(onlySpades.length, 26);
    const zeroCounts = countBySuit(onlySpades);
    assert.deepEqual(zeroCounts, { spades: 26, hearts: 0, clubs: 0, diamonds: 0 });
    assert.equal(countCards(renderTray(onlySpades, 'spades')), 26);
  });
});
