import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  assignOvalOpponentSeats,
  computeMobileTableLayout,
  estimateFlatMobileViewportBudget,
  estimateOpponentBadgeBounds,
  estimateOvalViewportBudget,
  getOpponentBadgeAlignment,
} from './tableSeatLayout.ts';

describe('Oval Card-Table Dynamic Opponent Arrangement (2 to 6 Players)', () => {
  it('places 2-player opponent at top-center', () => {
    const map = assignOvalOpponentSeats(['Opp1']);
    assert.equal(map.mode, '2p');
    assert.deepEqual(map.topRow, [{ opponent: 'Opp1', slot: 'top-center' }]);
    assert.equal(map.leftSeat, null);
    assert.equal(map.rightSeat, null);
  });

  it('places 3-player opponents at upper-left and upper-right in clockwise order', () => {
    const map = assignOvalOpponentSeats(['Opp1', 'Opp2']);
    assert.equal(map.mode, '3p');
    assert.deepEqual(map.topRow, [
      { opponent: 'Opp1', slot: 'upper-left' },
      { opponent: 'Opp2', slot: 'upper-right' },
    ]);
    assert.equal(map.leftSeat, null);
    assert.equal(map.rightSeat, null);
  });

  it('places 4-player opponents clockwise at left (#1), top-center (#2), and right (#3)', () => {
    const map = assignOvalOpponentSeats(['Opp1', 'Opp2', 'Opp3']);
    assert.equal(map.mode, '4p');
    assert.deepEqual(map.leftSeat, { opponent: 'Opp1', slot: 'left' });
    assert.deepEqual(map.topRow, [{ opponent: 'Opp2', slot: 'top-center' }]);
    assert.deepEqual(map.rightSeat, { opponent: 'Opp3', slot: 'right' });
  });

  it('places 5-player opponents clockwise at left, top-left, top-right, and right', () => {
    const map = assignOvalOpponentSeats(['Opp1', 'Opp2', 'Opp3', 'Opp4']);
    assert.equal(map.mode, '5p');
    assert.deepEqual(map.leftSeat, { opponent: 'Opp1', slot: 'left' });
    assert.deepEqual(map.topRow, [
      { opponent: 'Opp2', slot: 'top-left' },
      { opponent: 'Opp3', slot: 'top-right' },
    ]);
    assert.deepEqual(map.rightSeat, { opponent: 'Opp4', slot: 'right' });
  });

  it('places 6-player opponents clockwise around left, top-left, top-center, top-right, and right', () => {
    const map = assignOvalOpponentSeats(['Opp1', 'Opp2', 'Opp3', 'Opp4', 'Opp5']);
    assert.equal(map.mode, '6p');
    assert.deepEqual(map.leftSeat, { opponent: 'Opp1', slot: 'left' });
    assert.deepEqual(map.topRow, [
      { opponent: 'Opp2', slot: 'top-left' },
      { opponent: 'Opp3', slot: 'top-center' },
      { opponent: 'Opp4', slot: 'top-right' },
    ]);
    assert.deepEqual(map.rightSeat, { opponent: 'Opp5', slot: 'right' });
  });
});

describe('Oval Card-Table Responsive Viewport Verification (360×800 → 430×932 + Landscape + 30+ Cards)', () => {
  const portraitViewports = [
    { name: '360×800', widthPx: 360, heightPx: 800 },
    { name: '375×812', widthPx: 375, heightPx: 812 },
    { name: '390×844', widthPx: 390, heightPx: 844 },
    { name: '412×915', widthPx: 412, heightPx: 915 },
    { name: '430×932', widthPx: 430, heightPx: 932 },
  ];

  it('fits 2, 3, 4, 5, and 6 players without horizontal overflow or portrait scrolling across all 5 mobile viewports (even with 30+ card hands)', () => {
    for (const vp of portraitViewports) {
      for (const totalPlayers of [2, 3, 4, 5, 6]) {
        for (const handSize of [10, 26, 35, 51]) {
          const budget = estimateOvalViewportBudget({
            widthPx: vp.widthPx,
            heightPx: vp.heightPx,
            totalPlayers,
            handSize,
            hasMediumAssist: true,
          });
          assert.equal(
            budget.hasHorizontalOverflow,
            false,
            `Expected no horizontal overflow at ${vp.name} (${totalPlayers}p, ${handSize} cards)`
          );
          assert.equal(
            budget.fitsWithoutPortraitScroll,
            true,
            `Expected no portrait scroll at ${vp.name} (${totalPlayers}p, ${handSize} cards; estimated ${budget.estimatedTotalHeightPx}px > ${vp.heightPx}px)`
          );
          assert.ok(
            budget.ovalCenterWidthPx >= 320,
            `Expected generous oval playing area width at ${vp.name} (got ${budget.ovalCenterWidthPx}px)`
          );
        }
      }
    }
  });

  it('maintains zero horizontal overflow and generous central felt width in mobile landscape and desktop viewports', () => {
    const wideViewports = [
      { name: 'Landscape 800×360', widthPx: 800, heightPx: 360 },
      { name: 'Landscape 844×390', widthPx: 844, heightPx: 390 },
      { name: 'Desktop 1024×768', widthPx: 1024, heightPx: 768 },
      { name: 'Desktop 1280×800', widthPx: 1280, heightPx: 800 },
    ];

    for (const vp of wideViewports) {
      for (const totalPlayers of [2, 3, 4, 6]) {
        const budget = estimateOvalViewportBudget({
          widthPx: vp.widthPx,
          heightPx: vp.heightPx,
          totalPlayers,
          handSize: 32,
        });
        assert.equal(
          budget.hasHorizontalOverflow,
          false,
          `Expected no horizontal overflow at ${vp.name} (${totalPlayers}p)`
        );
        assert.ok(
          budget.ovalCenterWidthPx >= 360,
          `Expected >= 360px oval center width at ${vp.name} (${totalPlayers}p; got ${budget.ovalCenterWidthPx}px)`
        );
      }
    }
  });
});

describe('Flat Mobile Card-Table Shared Viewport Layout (2P–6P)', () => {
  const mobileViewports = [
    { name: '360×740', width: 360, height: 740 },
    { name: '375×812', width: 375, height: 812 },
    { name: '390×844', width: 390, height: 844 },
    // Simulate real mobile browsers with expanded address/bottom bars
    { name: '360×640 (browser chrome)', width: 360, height: 640 },
    { name: '375×680 (browser chrome)', width: 375, height: 680 },
    { name: '390×700 (browser chrome)', width: 390, height: 700 },
  ];

  it('keeps all avatars (opponents + local player) inside viewport without vertical or horizontal overflow for 2P–6P', () => {
    for (const vp of mobileViewports) {
      for (const totalPlayers of [2, 3, 4, 5, 6]) {
        const handSize = Math.ceil(52 / totalPlayers);
        for (const hasMediumAssist of [false, true]) {
          const budget = estimateFlatMobileViewportBudget({
            viewportWidth: vp.width,
            viewportHeight: vp.height,
            totalPlayers,
            playedCardsCount: totalPlayers,
            handSize,
            hasMediumAssist,
          });
          assert.equal(
            budget.fitsWithoutVerticalScroll,
            true,
            `Expected zero vertical overflow at ${vp.name} (${totalPlayers}P, medium=${hasMediumAssist}): estimated ${budget.estimatedTotalHeightPx}px > ${vp.height}px`
          );
          assert.equal(
            budget.hasHorizontalOverflow,
            false,
            `Expected zero horizontal overflow at ${vp.name} (${totalPlayers}P): seat=${budget.opponentSeatWidthPx}px, playedRow=${budget.playedCardsRowWidthPx}px`
          );
        }
      }
    }
  });

  it('keeps all opponent seats on a single flat horizontal grid row on mobile for 3P–6P', () => {
    assert.match(
      computeMobileTableLayout({
        viewportWidth: 360,
        viewportHeight: 740,
        totalPlayers: 3,
        playedCardsCount: 2,
        handSize: 17,
      }).opponentContainerClass,
      /\bgrid-cols-2\b/
    );
    assert.match(
      computeMobileTableLayout({
        viewportWidth: 360,
        viewportHeight: 740,
        totalPlayers: 4,
        playedCardsCount: 3,
        handSize: 13,
      }).opponentContainerClass,
      /\bgrid-cols-3\b/
    );
    assert.match(
      computeMobileTableLayout({
        viewportWidth: 360,
        viewportHeight: 740,
        totalPlayers: 5,
        playedCardsCount: 4,
        handSize: 11,
      }).opponentContainerClass,
      /\bgrid-cols-4\b/
    );
    const sixPlayer = computeMobileTableLayout({
      viewportWidth: 360,
      viewportHeight: 740,
      totalPlayers: 6,
      playedCardsCount: 6,
      handSize: 9,
    });
    assert.match(sixPlayer.opponentContainerClass, /\bgrid-cols-5\b/);
    assert.equal(sixPlayer.opponentAvatarSize, 'xs');
    assert.equal(sixPlayer.playedCardSize, 'xs');
    assert.equal(sixPlayer.isDenseMobileOpponents, true);
  });

  it('leaves desktop (>= 640px) layout completely unchanged', () => {
    for (const totalPlayers of [2, 4, 6]) {
      const desktop = computeMobileTableLayout({
        viewportWidth: 1280,
        viewportHeight: 800,
        totalPlayers,
        playedCardsCount: totalPlayers,
        handSize: 13,
      });
      assert.equal(desktop.isMobile, false);
      assert.equal(desktop.density, 'normal');
      assert.equal(desktop.playedCardSize, 'sm');
      assert.equal(desktop.handCardSizeOverride, undefined);
      assert.equal(desktop.compactMobileHand, false);
      assert.equal(desktop.opponentAvatarSize, totalPlayers - 1 >= 4 ? 'sm' : 'md');
    }
  });

  it('aligns collection and CUT badges inward on edge seats so zero clipping occurs in 2P–6P mobile and desktop', () => {
    assert.equal(getOpponentBadgeAlignment(0, 1), 'center');
    assert.equal(getOpponentBadgeAlignment(0, 5), 'left');
    assert.equal(getOpponentBadgeAlignment(1, 5), 'center');
    assert.equal(getOpponentBadgeAlignment(2, 5), 'center');
    assert.equal(getOpponentBadgeAlignment(3, 5), 'center');
    assert.equal(getOpponentBadgeAlignment(4, 5), 'right');

    const viewports = [360, 375, 390, 412, 768, 1280];
    const badgeWidths = [42, 64, 78]; // CUT!, +5 CARDS, +14 CARDS
    for (const viewportWidth of viewports) {
      for (const totalPlayers of [2, 3, 4, 5, 6]) {
        const opponentCount = totalPlayers - 1;
        for (let seatIndex = 0; seatIndex < opponentCount; seatIndex += 1) {
          for (const badgeWidthPx of badgeWidths) {
            const bounds = estimateOpponentBadgeBounds({
              viewportWidth,
              opponentCount,
              seatIndex,
              badgeWidthPx,
            });
            assert.equal(
              bounds.withinViewport,
              true,
              `Badge clipped at ${viewportWidth}px (${totalPlayers}P, seat ${seatIndex}, width=${badgeWidthPx}px): left=${bounds.badgeLeftPx}, right=${bounds.badgeRightPx}`
            );
          }
        }
      }
    }
  });
});


