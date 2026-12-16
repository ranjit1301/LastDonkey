import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  assignOvalOpponentSeats,
  computeMobileTableLayout,
  computePortraitBottomChatHeightPx,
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

  it('fits 2P–6P gameplay in mobile portrait with collapsed and expanded bottom-docked chat without vertical page scroll', () => {
    const portraitCases = [
      { name: 'Android Compact 360×640', width: 360, height: 640 },
      { name: 'iPhone SE 375×667', width: 375, height: 667 },
      { name: 'OnePlus 13R 3.5x 361×794', width: 361, height: 794 },
      { name: 'iPhone 14 390×844', width: 390, height: 844 },
      { name: 'Pixel 7 412×915', width: 412, height: 915 },
      { name: 'OnePlus 13R 3x 421×927', width: 421, height: 927 },
      { name: 'iPhone Pro Max 430×932', width: 430, height: 932 },
    ];

    for (const vp of portraitCases) {
      for (const totalPlayers of [2, 3, 4, 5, 6]) {
        const handSize = Math.ceil(52 / totalPlayers);
        for (const chatState of ['collapsed', 'open'] as const) {
          for (const hasMediumAssist of [false, true]) {
            const budget = estimateFlatMobileViewportBudget({
              viewportWidth: vp.width,
              viewportHeight: vp.height,
              totalPlayers,
              playedCardsCount: totalPlayers,
              handSize,
              hasMediumAssist,
              bottomChatCollapsed: chatState === 'collapsed',
              bottomChatOpen: chatState === 'open',
            });
            assert.equal(
              budget.fitsWithoutVerticalScroll,
              true,
              `Portrait ${vp.name} (${totalPlayers}P, chat=${chatState}, medium=${hasMediumAssist}): ${budget.estimatedTotalHeightPx}px > ${vp.height}px`
            );
            assert.equal(
              budget.hasHorizontalOverflow,
              false,
              `Portrait ${vp.name} (${totalPlayers}P) had horizontal overflow`
            );
            assert.equal(
              budget.allowsFallbackScroll,
              false,
              `Portrait ${vp.name} (${totalPlayers}P, chat=${chatState}) unexpectedly enabled page scroll`
            );
          }
        }
      }
    }
  });

  it('fits 2P–6P gameplay in mobile landscape without vertical or horizontal overflow (chat closed and ~25% right-docked chat open)', () => {
    const landscapeCases = [
      { name: 'Small Landscape 640×360', width: 640, height: 360, chatOpenWidth: 168 },
      { name: 'iPhone SE Landscape 667×375', width: 667, height: 375, chatOpenWidth: 168 },
      { name: 'Android Landscape 740×360', width: 740, height: 360, chatOpenWidth: 185 },
      { name: 'OnePlus 13R 3.5x Landscape 794×361', width: 794, height: 361, chatOpenWidth: 199 },
      { name: 'iPhone 14 Landscape 844×390', width: 844, height: 390, chatOpenWidth: 211 },
      { name: 'Pixel 7 Landscape 915×412', width: 915, height: 412, chatOpenWidth: 229 },
      { name: 'OnePlus 13R 3x Landscape 927×421', width: 927, height: 421, chatOpenWidth: 232 },
    ];

    for (const vp of landscapeCases) {
      for (const totalPlayers of [2, 3, 4, 5, 6]) {
        const handSize = Math.ceil(52 / totalPlayers);
        for (const rightChatOpen of [false, true]) {
          const tableWidth = vp.width - (rightChatOpen ? vp.chatOpenWidth : 0);
          for (const hasMediumAssist of [false, true]) {
            const budget = estimateFlatMobileViewportBudget({
              viewportWidth: tableWidth,
              viewportHeight: vp.height,
              totalPlayers,
              playedCardsCount: totalPlayers,
              handSize,
              hasMediumAssist,
            });
            assert.equal(
              budget.fitsWithoutVerticalScroll,
              true,
              `Landscape ${vp.name} (${totalPlayers}P, chatOpen=${rightChatOpen}, medium=${hasMediumAssist}): ${budget.estimatedTotalHeightPx}px > ${vp.height}px`
            );
            assert.equal(
              budget.hasHorizontalOverflow,
              false,
              `Landscape ${vp.name} (${totalPlayers}P, chatOpen=${rightChatOpen}) overflowed horizontally (seat=${budget.opponentSeatWidthPx}px, played=${budget.playedCardsRowWidthPx}px)`
            );
            assert.equal(
              budget.allowsFallbackScroll,
              false,
              `Landscape ${vp.name} (${totalPlayers}P) unexpectedly enabled page scroll`
            );
          }
        }
      }
    }

    // Real-device Chrome landscape heights with top status + bottom URL bars visible (6P mid-hand)
    for (const chromeVp of [
      { name: 'OnePlus 13R 3.5x Chrome Bar 794×280 (chat open)', width: 794 - 199, height: 280 },
      { name: 'iPhone/Android Chrome Bar 844×290 (chat open)', width: 844 - 211, height: 290 },
    ]) {
      const budget = estimateFlatMobileViewportBudget({
        viewportWidth: chromeVp.width,
        viewportHeight: chromeVp.height,
        totalPlayers: 6,
        playedCardsCount: 6,
        handSize: 9,
        hasMediumAssist: false,
      });
      assert.equal(
        budget.fitsWithoutVerticalScroll,
        true,
        `${chromeVp.name} exceeded vertical budget: ${budget.estimatedTotalHeightPx}px > ${chromeVp.height}px`
      );
      assert.equal(budget.allowsFallbackScroll, false, `${chromeVp.name} triggered unwanted fallback scroll`);
    }

    // 6P switches cleanly between 1-row horizontal plaques (chat closed) and 2-row full-name plaques (chat open)
    const sixPlayerChatClosed = computeMobileTableLayout({
      viewportWidth: 794,
      viewportHeight: 361,
      totalPlayers: 6,
      playedCardsCount: 3,
      handSize: 9,
    });
    assert.equal(sixPlayerChatClosed.useHorizontalOpponentPlaque, true);

    const sixPlayerChatOpen = computeMobileTableLayout({
      viewportWidth: 794 - 199,
      viewportHeight: 361,
      totalPlayers: 6,
      playedCardsCount: 3,
      handSize: 9,
    });
    assert.equal(sixPlayerChatOpen.useHorizontalOpponentPlaque, false);
  });

  it('enables accessible fallback scroll on exceptionally small screens and when mobile portrait keyboard is open', () => {
    const tinyPortrait = computeMobileTableLayout({
      viewportWidth: 320,
      viewportHeight: 568,
      totalPlayers: 6,
      playedCardsCount: 6,
      handSize: 13,
      bottomChatOpen: true,
    });
    assert.equal(tinyPortrait.allowsFallbackScroll, true);

    const tinyLandscape = computeMobileTableLayout({
      viewportWidth: 480,
      viewportHeight: 250,
      totalPlayers: 6,
      playedCardsCount: 6,
      handSize: 13,
    });
    assert.equal(tinyLandscape.allowsFallbackScroll, true);

    const keyboardPortrait = computeMobileTableLayout({
      viewportWidth: 390,
      viewportHeight: 520,
      totalPlayers: 4,
      playedCardsCount: 4,
      handSize: 13,
      bottomChatOpen: true,
      keyboardOpen: true,
    });
    assert.equal(keyboardPortrait.allowsFallbackScroll, true);

    // Compact typing bar reclaims vertical gameplay space (~48px) without shrinking hand cards excessively
    const typingChatHeight = computePortraitBottomChatHeightPx(490, true, true, true);
    const fullChatKeyboardHeight = computePortraitBottomChatHeightPx(490, true, true, false);
    assert.equal(typingChatHeight, 48);
    assert.ok(typingChatHeight < fullChatKeyboardHeight);

    const portraitTypingBudget = estimateFlatMobileViewportBudget({
      viewportWidth: 390,
      viewportHeight: 490,
      totalPlayers: 6,
      playedCardsCount: 4,
      handSize: 9,
      bottomChatOpen: true,
      bottomChatTyping: true,
      keyboardOpen: true,
    });
    const portraitFullChatBudget = estimateFlatMobileViewportBudget({
      viewportWidth: 390,
      viewportHeight: 490,
      totalPlayers: 6,
      playedCardsCount: 4,
      handSize: 9,
      bottomChatOpen: true,
      bottomChatTyping: false,
      keyboardOpen: true,
    });
    assert.equal(portraitTypingBudget.reservedBottomChatHeightPx, 48);
    assert.equal(portraitTypingBudget.fitsWithoutVerticalScroll, true);
    assert.equal(portraitFullChatBudget.fitsWithoutVerticalScroll, false);

    const portraitTypingLayout = computeMobileTableLayout({
      viewportWidth: 390,
      viewportHeight: 490,
      totalPlayers: 6,
      playedCardsCount: 4,
      handSize: 9,
      bottomChatOpen: true,
      bottomChatTyping: true,
      keyboardOpen: true,
    });
    assert.equal(portraitTypingLayout.handCardSizeOverride, 'sm');
  });
});



