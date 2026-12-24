import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import {
  continueAfterTrick,
  createInitialGameState,
  getDeckCountForPlayerCount,
  getLegalCards,
  getMediumStrategicHint,
  getPublicCardTrackerSummary,
  getPublicDiscardedSuitCounts,
  getPublicRemainingSuitCounts,
  makeCard,
  playCard,
  TRACKER_RANK_ORDER,
  TRACKER_SUIT_ORDER,
  type GameState,
  type Suit,
} from '../engine';
import { isOnlineRoomChatAvailable } from './chatModeration';
import { computeEmojiPopoverCoords } from '../components/TableEmojiBar';
import { resolveVoiceControlVisualState } from '../components/VoiceChatControls';
import { computeViewportOrientationState } from './useViewportOrientation';
import { estimateFlatMobileViewportBudget } from './tableSeatLayout';

const ROOT_DIR = path.resolve(import.meta.dirname, '..', '..');

function makeBotMatchPlayers(totalPlayers: number, humanCount = 1) {
  return Array.from({ length: totalPlayers }, (_, i) => ({
    id: `p-${i}`,
    name: i === 0 ? 'You' : `Player ${i + 1}`,
    type: (i < humanCount ? 'human' : 'bot') as 'human' | 'bot',
  }));
}

function advanceRealTrickStep(state: GameState): GameState {
  if (state.phase === 'finished') return state;
  if (state.phase === 'trick_result') {
    return continueAfterTrick(state);
  }
  const activeId = state.currentTurnPlayerId;
  assert.ok(activeId, 'Active player must exist while playing');
  const active = state.players.find((p) => p.id === activeId);
  assert.ok(active);
  const legal = getLegalCards(state, active.id);
  assert.ok(legal.length > 0, 'Active player must have at least one legal card');
  const res = playCard(state, active.id, legal[0].id);
  if (!res.ok) {
    assert.fail(res.error);
  }
  return res.state;
}

describe('Final UI Fixes & Regression Checks (Items 1–7)', () => {
  it('Item 1: replaces horizontal 2P–12P strip on Public Rooms with All Player Counts dropdown while keeping All Status & Create Public Room', () => {
    const publicRoomsSrc = fs.readFileSync(
      path.join(ROOT_DIR, 'src/screens/PublicRoomsScreen.tsx'),
      'utf8'
    );
    const createGameSrc = fs.readFileSync(
      path.join(ROOT_DIR, 'src/screens/CreateGameScreen.tsx'),
      'utf8'
    );

    assert.equal(
      publicRoomsSrc.includes('aria-label="Filter public rooms by player count"'),
      false,
      'Horizontal 2P–12P button strip must be removed from Public Rooms'
    );
    assert.ok(publicRoomsSrc.includes('data-testid="public-rooms-capacity-select"'));
    assert.ok(publicRoomsSrc.includes('aria-label="All Player Counts"'));
    assert.ok(publicRoomsSrc.includes('All Player Counts'));
    assert.ok(publicRoomsSrc.includes('{cap} Players'));
    assert.ok(publicRoomsSrc.includes('[2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]'));
    assert.ok(publicRoomsSrc.includes('data-testid="public-rooms-status-filter-btn"'));
    assert.ok(publicRoomsSrc.includes("openOnlyFilter ? 'Open Seats Only' : 'All Status'"));
    assert.ok(publicRoomsSrc.includes('data-testid="create-public-room-btn"'));
    assert.ok(publicRoomsSrc.includes('Create Public Room'));

    // Create Public Room form retains 2P–12P selection buttons
    assert.ok(createGameSrc.includes('const PLAYER_COUNTS = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]'));
    assert.ok(createGameSrc.includes('aria-label="Room capacity"'));
  });

  it('Item 2: verifies exact Medium suit counts (13/suit for 2–6P, 26/suit for 7–12P), duplicate & CUT conservation, Hard hiding, and visibility when Chat is open', () => {
    for (const totalPlayers of [2, 6, 7, 12]) {
      const deckCount = getDeckCountForPlayerCount(totalPlayers);
      const expectedPerSuit = deckCount === 2 ? 26 : 13;

      const med = createInitialGameState(makeBotMatchPlayers(totalPlayers, 1), { difficulty: 'medium' });
      const initialCounts = getPublicRemainingSuitCounts(med.removedCards, deckCount);
      assert.deepEqual(initialCounts, {
        spades: expectedPerSuit,
        hearts: expectedPerSuit,
        clubs: expectedPerSuit,
        diamonds: expectedPerSuit,
      });

      // Run real tricks until at least 1 successful discard AND verify conservation after CUT / discards
      let sim = med;
      let sawSuccess = false;
      let sawCut = false;
      for (let step = 0; step < 120 && sim.phase !== 'finished'; step += 1) {
        sim = advanceRealTrickStep(sim);
        if (sim.phase === 'trick_result' && sim.lastOutcome) {
          if (sim.lastOutcome.type === 'success') sawSuccess = true;
          if (sim.lastOutcome.type === 'failed') sawCut = true;
          const publicCounts = getPublicRemainingSuitCounts(sim.removedCards, deckCount);
          const actualInHandsBySuit: Record<Suit, number> = {
            spades: 0,
            hearts: 0,
            clubs: 0,
            diamonds: 0,
          };
          for (const p of sim.players) {
            for (const c of p.hand) {
              actualInHandsBySuit[c.suit] += 1;
            }
          }
          assert.deepEqual(
            publicCounts,
            actualInHandsBySuit,
            `${totalPlayers}P (${sim.lastOutcome.type}): public remaining suit counts must exactly match cards still in hands without peeking`
          );
          if (sawSuccess && sawCut) break;
        }
      }

      // Hard mode produces null strategic hints
      const hard = createInitialGameState(makeBotMatchPlayers(totalPlayers, 1), { difficulty: 'hard' });
      assert.equal(getMediumStrategicHint(hard, hard.players[0].id), null);
    }

    const medBarSrc = fs.readFileSync(
      path.join(ROOT_DIR, 'src/components/MediumAssistBar.tsx'),
      'utf8'
    );
    const tableSrc = fs.readFileSync(
      path.join(ROOT_DIR, 'src/screens/CardTableScreen.tsx'),
      'utf8'
    );
    assert.ok(medBarSrc.includes('getPublicRemainingSuitCounts(removedCards, deckCount)'));
    assert.ok(medBarSrc.includes('data-testid="medium-assist-bar"'));
    assert.ok(medBarSrc.includes('data-testid={`medium-suit-count-${suit}`}'));
    assert.ok(tableSrc.includes("difficulty === 'medium' && ("));
    assert.ok(tableSrc.includes('<MediumAssistBar'));

    // Fits cleanly with Chat expanded and Medium bar visible across Portrait, Landscape, and Desktop
    const portraitWithChatAndMed = estimateFlatMobileViewportBudget({
      viewportWidth: 360,
      viewportHeight: 640,
      totalPlayers: 12,
      playedCardsCount: 12,
      handSize: 15,
      hasMediumAssist: true,
      bottomChatOpen: true,
    });
    assert.equal(portraitWithChatAndMed.fitsWithoutVerticalScroll, true);
    assert.equal(portraitWithChatAndMed.hasHorizontalOverflow, false);
  });

  it('Item 3: enforces ~25% right-side chat on desktop/laptop/landscape, portrait bottom chat, and hiding Chat when 1 human + bots', () => {
    const viewports = [
      { width: 640, height: 360, label: 'Mobile Landscape 640×360' },
      { width: 844, height: 390, label: 'Mobile Landscape 844×390' },
      { width: 768, height: 1024, label: 'Tablet 768×1024' },
      { width: 1024, height: 640, label: 'Laptop 1024×640' },
      { width: 1280, height: 800, label: 'Desktop 1280×800' },
      { width: 1440, height: 900, label: 'Desktop 1440×900' },
    ];
    for (const vp of viewports) {
      const state = computeViewportOrientationState(vp.width, vp.height, vp.height);
      assert.equal(state.chatDockMode, 'right', vp.label);
      const ratio = state.dockedChatWidthPx / vp.width;
      assert.ok(
        ratio >= 0.23 && ratio <= 0.27,
        `${vp.label}: expected ~25% width, got ${state.dockedChatWidthPx}/${vp.width} (${(ratio * 100).toFixed(1)}%)`
      );
    }

    const portraitPhone = computeViewportOrientationState(390, 844, 844);
    assert.equal(portraitPhone.chatDockMode, 'bottom');

    // 1 human + bots -> chat hidden; 2+ humans -> chat visible
    assert.equal(
      isOnlineRoomChatAvailable({
        status: 'playing',
        yourPlayerId: 'h1',
        seats: [
          { playerId: 'h1', type: 'human' },
          { playerId: 'b1', type: 'bot' },
          { playerId: 'b2', type: 'bot' },
        ],
      }),
      false
    );
    assert.equal(
      isOnlineRoomChatAvailable({
        status: 'playing',
        yourPlayerId: 'h1',
        seats: [
          { playerId: 'h1', type: 'human' },
          { playerId: 'h2', type: 'human' },
          { playerId: 'b1', type: 'bot' },
        ],
      }),
      true
    );
  });

  it('Item 4: opens Table Reactions popover above smiley button within viewport bounds for all 11 opponents and removes smileys from header & chat', () => {
    const tableSrc = fs.readFileSync(
      path.join(ROOT_DIR, 'src/screens/CardTableScreen.tsx'),
      'utf8'
    );
    const chatSrc = fs.readFileSync(
      path.join(ROOT_DIR, 'src/components/RoomChatPanel.tsx'),
      'utf8'
    );

    const headerSlice = tableSrc.slice(
      tableSrc.indexOf('<header'),
      tableSrc.indexOf('</header>')
    );
    assert.equal(headerSlice.includes('TableEmojiPickerButton'), false, 'No smiley in header');
    assert.equal(chatSrc.includes('TableEmojiPickerButton'), false, 'No smiley in RoomChatPanel');
    assert.equal(chatSrc.includes('Smile'), false, 'No Smile icon in RoomChatPanel');

    // Verify upward placement & strict viewport clamping across Portrait, Landscape, Laptop, Desktop
    const placementCases = [
      {
        label: 'Portrait 360×640 bottom-right trigger',
        triggerRect: { top: 556, bottom: 584, left: 190, right: 218 },
        viewportWidth: 360,
        viewportHeight: 640,
        expectedDirection: 'up' as const,
      },
      {
        label: 'Landscape 640×360 bottom trigger',
        triggerRect: { top: 320, bottom: 344, left: 420, right: 444 },
        viewportWidth: 640,
        viewportHeight: 360,
        expectedDirection: 'up' as const,
      },
      {
        label: 'Laptop 1024×640 bottom-right trigger with chat',
        triggerRect: { top: 580, bottom: 616, left: 530, right: 566 },
        viewportWidth: 1024,
        viewportHeight: 640,
        expectedDirection: 'up' as const,
      },
      {
        label: 'Right-edge trigger near x=vw-4 clamps left cleanly',
        triggerRect: { top: 760, bottom: 796, left: 1240, right: 1276 },
        viewportWidth: 1280,
        viewportHeight: 800,
        expectedDirection: 'up' as const,
      },
      {
        label: 'Left-edge trigger clamps >= 8px from left',
        triggerRect: { top: 550, bottom: 586, left: 12, right: 48 },
        viewportWidth: 360,
        viewportHeight: 640,
        expectedDirection: 'up' as const,
      },
      {
        label: 'Near top of screen automatically flips down',
        triggerRect: { top: 20, bottom: 56, left: 300, right: 336 },
        viewportWidth: 390,
        viewportHeight: 844,
        expectedDirection: 'down' as const,
      },
    ];

    for (const c of placementCases) {
      const coords = computeEmojiPopoverCoords({
        triggerRect: c.triggerRect,
        viewportWidth: c.viewportWidth,
        viewportHeight: c.viewportHeight,
        preferredPlacement: 'up',
      });
      assert.equal(coords.direction, c.expectedDirection, c.label);
      assert.ok(coords.left >= 8, `${c.label}: left=${coords.left} < 8`);
      assert.ok(
        coords.left + coords.width <= c.viewportWidth - 8,
        `${c.label}: right=${coords.left + coords.width} > ${c.viewportWidth - 8}`
      );
      if (coords.direction === 'up') {
        assert.ok(typeof coords.bottom === 'number' && coords.bottom >= 8);
        const topEdge = c.viewportHeight - (coords.bottom ?? 0) - coords.maxHeight;
        assert.ok(topEdge >= 8, `${c.label}: topEdge=${topEdge} < 8`);
      } else {
        assert.ok(typeof coords.top === 'number' && coords.top >= 8);
        assert.ok((coords.top ?? 0) + coords.maxHeight <= c.viewportHeight - 8);
      }
    }
  });

  it('Item 5: distinguishes mic enabled, disabled, connecting, and unsupported states and disconnects cleanly on second tap', () => {
    assert.equal(
      resolveVoiceControlVisualState({
        supported: false,
        joining: false,
        joined: false,
        micMuted: false,
      }),
      'unsupported'
    );
    assert.equal(
      resolveVoiceControlVisualState({
        supported: true,
        joining: true,
        joined: false,
        micMuted: false,
      }),
      'connecting'
    );
    assert.equal(
      resolveVoiceControlVisualState({
        supported: true,
        joining: false,
        joined: false,
        micMuted: false,
      }),
      'disabled'
    );
    assert.equal(
      resolveVoiceControlVisualState({
        supported: true,
        joining: false,
        joined: true,
        micMuted: false,
      }),
      'enabled'
    );

    const voiceSrc = fs.readFileSync(
      path.join(ROOT_DIR, 'src/components/VoiceChatControls.tsx'),
      'utf8'
    );
    const tableSrc = fs.readFileSync(
      path.join(ROOT_DIR, 'src/screens/CardTableScreen.tsx'),
      'utf8'
    );
    assert.ok(voiceSrc.includes('if (!snapshot.joined) {\n      onJoinVoice();\n      return;\n    }\n    onLeaveVoice();'));
    assert.ok(voiceSrc.includes('Loader2'));
    assert.ok(voiceSrc.includes('data-voice-state={visualState}'));
    assert.ok(tableSrc.includes('onLeaveVoice={onLeaveVoice}'));
  });

  it('Item 6: preserves Android v1.10 (versionCode 11) and production safety', () => {
    const gradleSrc = fs.readFileSync(
      path.join(ROOT_DIR, 'android/app/build.gradle'),
      'utf8'
    );
    assert.ok(gradleSrc.includes('versionCode 11'));
    assert.ok(gradleSrc.includes('versionName "1.10"'));
  });

  it('Item 7: enhances Easy tracker with all 4 suits, 13 ranks, discarded/remaining counts & 0/1/2 double-deck copies, limits Medium to suit/total counts, hides global tracking in Hard, and keeps local hand suit counts across all modes', () => {
    // 1. Initial 1-deck (52) and 2-deck (104) tracker summaries
    const init1 = getPublicCardTrackerSummary([], 1);
    assert.equal(init1.deckCount, 1);
    assert.equal(init1.totalDeckCards, 52);
    assert.equal(init1.perSuitTotal, 13);
    assert.equal(init1.totalDiscarded, 0);
    assert.equal(init1.totalRemaining, 52);
    for (const suit of TRACKER_SUIT_ORDER) {
      assert.equal(init1.suits[suit].discardedCount, 0);
      assert.equal(init1.suits[suit].remainingCount, 13);
      assert.deepEqual(
        init1.suits[suit].ranks.map((r) => r.rank),
        [...TRACKER_RANK_ORDER]
      );
      for (const entry of init1.suits[suit].ranks) {
        assert.equal(entry.status, 'in_game');
        assert.equal(entry.remainingCount, 1);
        assert.equal(entry.discardedCount, 0);
      }
    }

    const init2 = getPublicCardTrackerSummary([], 2);
    assert.equal(init2.deckCount, 2);
    assert.equal(init2.totalDeckCards, 104);
    assert.equal(init2.perSuitTotal, 26);
    assert.equal(init2.totalDiscarded, 0);
    assert.equal(init2.totalRemaining, 104);
    for (const suit of TRACKER_SUIT_ORDER) {
      assert.equal(init2.suits[suit].discardedCount, 0);
      assert.equal(init2.suits[suit].remainingCount, 26);
      for (const entry of init2.suits[suit].ranks) {
        assert.equal(entry.status, 'in_game');
        assert.equal(entry.remainingCount, 2);
        assert.equal(entry.discardedCount, 0);
      }
    }

    // 2. Double-deck 2 -> 1 (partial) -> 0 (discarded) transitions & duplicate ID deduplication
    const oneSpadeKing = { ...makeCard('spades', 13), id: 'spades-13' };
    const twoSpadeKing = { ...makeCard('spades', 13), id: 'd2-spades-13' };
    const afterOneCopy = getPublicCardTrackerSummary([oneSpadeKing, oneSpadeKing], 2);
    assert.equal(afterOneCopy.totalDiscarded, 1);
    assert.equal(afterOneCopy.totalRemaining, 103);
    assert.equal(afterOneCopy.suits.spades.discardedCount, 1);
    assert.equal(afterOneCopy.suits.spades.remainingCount, 25);
    const kPartial = afterOneCopy.suits.spades.ranks.find((r) => r.rank === 13)!;
    assert.equal(kPartial.status, 'partial');
    assert.equal(kPartial.remainingCount, 1);
    assert.equal(kPartial.discardedCount, 1);

    const afterTwoCopies = getPublicCardTrackerSummary([oneSpadeKing, twoSpadeKing], 2);
    assert.equal(afterTwoCopies.totalDiscarded, 2);
    assert.equal(afterTwoCopies.totalRemaining, 102);
    assert.equal(afterTwoCopies.suits.spades.discardedCount, 2);
    assert.equal(afterTwoCopies.suits.spades.remainingCount, 24);
    const kOut = afterTwoCopies.suits.spades.ranks.find((r) => r.rank === 13)!;
    assert.equal(kOut.status, 'discarded');
    assert.equal(kOut.remainingCount, 0);
    assert.equal(kOut.discardedCount, 2);

    assert.deepEqual(getPublicDiscardedSuitCounts([oneSpadeKing, twoSpadeKing, oneSpadeKing], 2), {
      spades: 2,
      hearts: 0,
      clubs: 0,
      diamonds: 0,
    });

    // 3. Explicit CUT exclusion test (failed trick cards MUST stay in_game)
    const cutStateInit = createInitialGameState(
      [
        { id: 'c1', name: 'One', type: 'human' },
        { id: 'c2', name: 'Two', type: 'human' },
        { id: 'c3', name: 'Three', type: 'human' },
      ],
      {
        difficulty: 'easy',
        customHands: [
          [makeCard('spades', 14), makeCard('hearts', 10)],
          [makeCard('spades', 9), makeCard('diamonds', 12)],
          [makeCard('spades', 4), makeCard('hearts', 8)],
        ],
      }
    );
    let cutSim = (playCard(cutStateInit, 'c1', 'spades-14') as { ok: true; state: GameState }).state;
    cutSim = (playCard(cutSim, 'c2', 'spades-9') as { ok: true; state: GameState }).state;
    cutSim = (playCard(cutSim, 'c3', 'spades-4') as { ok: true; state: GameState }).state;
    const afterSuccessTrick = getPublicCardTrackerSummary(cutSim.removedCards, 1);
    assert.equal(afterSuccessTrick.totalDiscarded, 3);
    assert.equal(afterSuccessTrick.totalRemaining, 49);
    assert.equal(afterSuccessTrick.suits.spades.ranks.find((r) => r.rank === 14)?.status, 'discarded');

    cutSim = continueAfterTrick(cutSim);
    cutSim = (playCard(cutSim, 'c1', 'hearts-10') as { ok: true; state: GameState }).state;
    cutSim = (playCard(cutSim, 'c2', 'diamonds-12') as { ok: true; state: GameState }).state;
    assert.equal(cutSim.lastOutcome?.type, 'failed');
    const afterCutTrick = getPublicCardTrackerSummary(cutSim.removedCards, 1);
    assert.equal(afterCutTrick.totalDiscarded, 3, 'CUT cards must NOT be marked discarded');
    assert.equal(afterCutTrick.totalRemaining, 49);
    assert.equal(afterCutTrick.suits.hearts.ranks.find((r) => r.rank === 10)?.status, 'in_game');
    assert.equal(afterCutTrick.suits.diamonds.ranks.find((r) => r.rank === 12)?.status, 'in_game');

    // 4. Multi-trick conservation on 1-deck (4P) and 2-deck (12P) matches
    for (const totalPlayers of [4, 12]) {
      const deckCount = getDeckCountForPlayerCount(totalPlayers);
      const expectedTotal = 52 * deckCount;
      let sim = createInitialGameState(makeBotMatchPlayers(totalPlayers, 1), {
        difficulty: 'easy',
      });
      let prevDiscarded = 0;

      for (let step = 0; step < 180 && sim.phase !== 'finished'; step += 1) {
        sim = advanceRealTrickStep(sim);
        if (sim.phase === 'trick_result' && sim.lastOutcome) {
          const summary = getPublicCardTrackerSummary(sim.removedCards, deckCount);
          assert.equal(summary.totalDiscarded + summary.totalRemaining, expectedTotal);

          if (sim.lastOutcome.type === 'failed') {
            assert.equal(
              summary.totalDiscarded,
              prevDiscarded,
              `${totalPlayers}P: CUT must not increase totalDiscarded`
            );
          } else {
            assert.ok(
              summary.totalDiscarded > prevDiscarded,
              `${totalPlayers}P: successful trick must increase totalDiscarded`
            );
          }
          prevDiscarded = summary.totalDiscarded;

          const liveSuitCounts: Record<Suit, number> = {
            spades: 0,
            hearts: 0,
            clubs: 0,
            diamonds: 0,
          };
          for (const p of sim.players) {
            for (const c of p.hand) {
              liveSuitCounts[c.suit] += 1;
            }
          }

          let liveTotal = 0;
          for (const suit of TRACKER_SUIT_ORDER) {
            const ss = summary.suits[suit];
            assert.equal(ss.discardedCount + ss.remainingCount, 13 * deckCount);
            assert.equal(ss.remainingCount, liveSuitCounts[suit]);
            liveTotal += liveSuitCounts[suit];
          }
          assert.equal(summary.totalRemaining, liveTotal);
        }
      }
    }

    // 5. UI Contract & Mode-Gating Verification
    const easySrc = fs.readFileSync(
      path.join(ROOT_DIR, 'src/components/DiscardedCardTracker.tsx'),
      'utf8'
    );
    const medSrc = fs.readFileSync(
      path.join(ROOT_DIR, 'src/components/MediumAssistBar.tsx'),
      'utf8'
    );
    const tableSrc = fs.readFileSync(
      path.join(ROOT_DIR, 'src/screens/CardTableScreen.tsx'),
      'utf8'
    );
    const handTraySrc = fs.readFileSync(
      path.join(ROOT_DIR, 'src/components/PlayerHandTray.tsx'),
      'utf8'
    );

    // Easy tracker: all 4 suits, 13 ranks, per-suit & total in/out, 2/1/0 double-deck badges, public inputs only
    assert.ok(easySrc.includes('getPublicCardTrackerSummary(removedCards, deckCount)'));
    assert.ok(easySrc.includes('data-testid="easy-tracker-totals"'));
    assert.ok(easySrc.includes('data-testid="easy-total-remaining"'));
    assert.ok(easySrc.includes('data-testid="easy-total-discarded"'));
    assert.ok(easySrc.includes('data-testid={`easy-tracker-suit-${suit}`}'));
    assert.ok(easySrc.includes('data-testid={`easy-tracker-rank-${suit}-${entry.rank}`}'));
    assert.ok(easySrc.includes('data-testid={`easy-tracker-qty-${suit}-${entry.rank}`}'));
    assert.ok(easySrc.includes('w-72'));
    assert.ok(easySrc.includes('skeuo-drawer'));
    assert.equal(easySrc.includes('players'), false, 'Easy tracker must not receive player hands');

    // Medium bar: suit & total counts ONLY — no individual card identities
    assert.ok(medSrc.includes('getPublicRemainingSuitCounts(removedCards, deckCount)'));
    assert.ok(medSrc.includes('getPublicDiscardedSuitCounts(removedCards, deckCount)'));
    assert.ok(medSrc.includes('data-testid="medium-total-counts"'));
    assert.ok(medSrc.includes('data-testid="medium-total-remaining"'));
    assert.ok(medSrc.includes('data-testid="medium-total-discarded"'));
    assert.ok(medSrc.includes('data-testid={`medium-suit-discarded-${suit}`}'));
    assert.equal(medSrc.includes('getPublicCardTrackerSummary'), false);
    assert.equal(medSrc.includes('TRACKER_RANK_ORDER'), false);
    assert.equal(medSrc.includes('formatRank'), false);

    // Hard mode hides ALL global tracking; Easy shows header Out pill on desktop only (not duplicated in Medium)
    assert.ok(tableSrc.includes('data-testid="header-out-count-pill"'));
    assert.equal(tableSrc.includes("difficulty !== 'hard' && ("), false);
    assert.ok(tableSrc.includes("difficulty === 'easy' && ("));
    assert.ok(tableSrc.includes("difficulty === 'medium' && ("));
    assert.ok(tableSrc.includes("difficulty === 'medium' ? getMediumStrategicHint("));
    assert.ok(tableSrc.includes('deckCount={deckCount}'));

    // Local player's own hand suit counts are NOT gated by difficulty, show all 4 suits including 0, stay visible on mobile, and are unified inside the local footer (no duplicate strip inside PlayerHandTray)
    assert.equal(handTraySrc.includes('difficulty'), false);
    assert.equal(handTraySrc.includes('aria-label="Hand navigation controls"'), false);
    assert.ok(handTraySrc.includes('useImperativeHandle(ref, () => ({ jumpToSuit })'));
    assert.ok(tableSrc.includes('data-testid="local-hand-suit-counts"'));
    assert.ok(tableSrc.includes('data-testid={`local-hand-suit-count-${suit}`}'));
    assert.ok(tableSrc.includes('TRACKER_SUIT_ORDER.map((suit) => {'));
    assert.equal(
      tableSrc.includes('hidden sm:inline-flex items-center gap-1 ml-1.5 font-mono font-bold'),
      false,
      'Local hand suit counts must remain visible on mobile portrait (<sm)'
    );
  });

  it('8. Mobile gameplay, Guest Player inputs, Medium clarity, and email 403 diagnostics regressions', async () => {
    const {
      classifyEmailProviderHttpFailure,
      createEnvVerificationTransport,
    } = await import('../server/verificationProviders');

    // A. Email auth defaults to disabled (even when provider vars are present)
    const defaultDisabledStatus = createEnvVerificationTransport({
      RESEND_API_KEY: 're_test_secret_123',
      EMAIL_FROM: 'Last Donkey <onboarding@resend.dev>',
    }).getStatus();
    assert.equal(defaultDisabledStatus.emailAuthEnabled, false);
    assert.equal(defaultDisabledStatus.emailConfigured, false);
    assert.equal(defaultDisabledStatus.emailProviderName, null);
    assert.equal(defaultDisabledStatus.emailUsingSandboxSender, false);

    // When ENABLE_EMAIL_AUTH="true", provider 403/401/429 classification is actionable and never exposes secrets
    const sandboxStatus = createEnvVerificationTransport({
      ENABLE_EMAIL_AUTH: 'true',
      RESEND_API_KEY: 're_test_secret_123',
      EMAIL_FROM: 'Last Donkey <onboarding@resend.dev>',
    }).getStatus();
    assert.equal(sandboxStatus.emailAuthEnabled, true);
    assert.equal(sandboxStatus.emailConfigured, true);
    assert.equal(sandboxStatus.emailProviderName, 'Resend');
    assert.equal(sandboxStatus.emailUsingSandboxSender, true);

    const verifiedStatus = createEnvVerificationTransport({
      ENABLE_EMAIL_AUTH: 'true',
      RESEND_API_KEY: 're_test_secret_456',
      EMAIL_FROM: 'noreply@lastdonkey.example',
    }).getStatus();
    assert.equal(verifiedStatus.emailUsingSandboxSender, false);

    const sandbox403 = classifyEmailProviderHttpFailure({
      provider: 'Resend',
      status: 403,
      errorHint: 'you can only send testing emails to your own email address',
      isSandboxSender: true,
    });
    assert.equal(sandbox403.reason, 'sandbox_recipient_restricted');
    assert.ok(sandbox403.message.includes('403'));
    assert.ok(sandbox403.message.includes('Google Sign-In'));
    assert.equal(sandbox403.message.includes('re_test_secret'), false);

    const unverifiedDomain403 = classifyEmailProviderHttpFailure({
      provider: 'Resend',
      status: 403,
      errorHint: 'the example.com domain is not verified',
      isSandboxSender: false,
    });
    assert.equal(unverifiedDomain403.reason, 'sender_not_verified');
    assert.ok(unverifiedDomain403.message.includes('EMAIL_FROM'));

    const restrictedKey403 = classifyEmailProviderHttpFailure({
      provider: 'Resend',
      status: 403,
      errorHint: 'this api key is restricted to only send emails',
      isSandboxSender: false,
    });
    assert.equal(restrictedKey403.reason, 'api_key_forbidden');

    const invalidKey401 = classifyEmailProviderHttpFailure({
      provider: 'SendGrid',
      status: 401,
      errorHint: 'authorization required',
      isSandboxSender: false,
    });
    assert.equal(invalidKey401.reason, 'api_key_invalid');

    const rateLimit429 = classifyEmailProviderHttpFailure({
      provider: 'Postmark',
      status: 429,
      errorHint: 'too many requests',
      isSandboxSender: false,
    });
    assert.equal(rateLimit429.reason, 'rate_limited');

    // B. Guest Player name inputs allow clearing completely and never auto-restore default value
    const welcomeSrc = fs.readFileSync(path.join(ROOT_DIR, 'src/screens/WelcomeScreen.tsx'), 'utf8');
    const authPanelSrc = fs.readFileSync(path.join(ROOT_DIR, 'src/components/AccountAuthPanel.tsx'), 'utf8');
    const profileSrc = fs.readFileSync(path.join(ROOT_DIR, 'src/screens/ProfileScreen.tsx'), 'utf8');
    const createSrc = fs.readFileSync(path.join(ROOT_DIR, 'src/screens/CreateGameScreen.tsx'), 'utf8');
    const appSrc = fs.readFileSync(path.join(ROOT_DIR, 'src/App.tsx'), 'utf8');

    assert.ok(welcomeSrc.includes('hasEditedNameRef'));
    assert.ok(welcomeSrc.includes('placeholder="Guest Player"'));
    assert.ok(authPanelSrc.includes('regNameTouchedRef'));
    assert.ok(authPanelSrc.includes('emailResendCooldownSec'));
    assert.ok(authPanelSrc.includes('emailUsingSandboxSender'));
    assert.ok(profileSrc.includes('nicknameDirtyRef'));
    assert.ok(profileSrc.includes('nicknameFocusedRef'));
    assert.ok(profileSrc.includes('placeholder="Guest Player"'));
    assert.equal(createSrc.includes('create-host-name'), false);
    assert.equal(createSrc.includes('create-avatar-trigger'), false);
    assert.ok(createSrc.includes("initialPlayerName.trim() || 'Guest Player'"));
    assert.ok(appSrc.includes("res.data.profile.nickname.trim().toLowerCase() !== 'guest player'"));

    // C. Gameplay header difficulty badge, opponent 2-line wrapping, turn instructions wrapping, Medium In/Out clarity
    const tableSrc = fs.readFileSync(path.join(ROOT_DIR, 'src/screens/CardTableScreen.tsx'), 'utf8');
    const medSrc = fs.readFileSync(path.join(ROOT_DIR, 'src/components/MediumAssistBar.tsx'), 'utf8');

    assert.ok(tableSrc.includes('data-testid="gameplay-difficulty-badge"'));
    assert.equal(
      tableSrc.includes('data-testid="gameplay-difficulty-badge"\n            className={`hidden sm:inline-flex'),
      false,
      'Difficulty badge must be visible on mobile screens'
    );
    assert.ok(tableSrc.includes('line-clamp-2 break-words'));
    assert.ok(tableSrc.includes('break-words'));
    assert.equal(
      tableSrc.includes('text-[11px] font-semibold mt-0.5 leading-snug text-[#5A4D3F] dark:text-[#A4B2C7] truncate'),
      false,
      'Mobile YOUR TURN instructions must wrap instead of truncating'
    );
    assert.equal(medSrc.includes('<span className="hidden sm:inline"> out</span>'), false);
    assert.ok(medSrc.includes('>in</span>'));
    assert.ok(medSrc.includes('>out</span>'));

    // D. Preview-only code remains completely removed
    assert.equal(fs.existsSync(path.join(ROOT_DIR, 'src/screens/MultiplayerPreviewScreen.tsx')), false);
    assert.equal(fs.existsSync(path.join(ROOT_DIR, 'src/lib/preview12PlayerMock.ts')), false);
  });

  it('9. Temporarily disabled email auth hides UI & Resend warnings and gates all server endpoints', () => {
    const authPanelSrc = fs.readFileSync(path.join(ROOT_DIR, 'src/components/AccountAuthPanel.tsx'), 'utf8');
    const serverSrc = fs.readFileSync(path.join(ROOT_DIR, 'server.ts'), 'utf8');
    const appSrc = fs.readFileSync(path.join(ROOT_DIR, 'src/App.tsx'), 'utf8');
    const leaderboardSrc = fs.readFileSync(path.join(ROOT_DIR, 'src/screens/LeaderboardScreen.tsx'), 'utf8');
    const resultsSrc = fs.readFileSync(path.join(ROOT_DIR, 'src/screens/GameResultsScreen.tsx'), 'utf8');
    const envExampleSrc = fs.readFileSync(path.join(ROOT_DIR, '.env.example'), 'utf8');

    // UI hides email auth controls, verification inputs, and Resend warning unless emailAuthEnabled is true
    assert.ok(authPanelSrc.includes('const emailAuthEnabled = Boolean(providers?.emailAuthEnabled);'));
    assert.ok(authPanelSrc.includes('{emailAuthEnabled && effectiveMode === \'register\' && ('));
    assert.ok(authPanelSrc.includes('{emailAuthEnabled && effectiveMode === \'signin\' && ('));
    assert.ok(authPanelSrc.includes('{emailAuthEnabled && effectiveMode === \'recovery\' && ('));
    assert.ok(authPanelSrc.includes('data-testid="email-auth-paused-notice"'));
    assert.ok(authPanelSrc.includes('data-testid="auth-google-signin-button"'));
    assert.ok(authPanelSrc.includes('data-testid="auth-continue-guest-button"'));

    // Resend warning notice lives strictly inside the emailAuthEnabled-gated register form
    const registerIdx = authPanelSrc.indexOf("{emailAuthEnabled && effectiveMode === 'register' && (");
    const noticeIdx = authPanelSrc.indexOf('data-testid="provider-config-notice"');
    assert.ok(registerIdx > 0 && noticeIdx > registerIdx);

    // Server enforces EMAIL_AUTH_DISABLED across every email auth endpoint
    assert.ok(serverSrc.includes('const EMAIL_AUTH_DISABLED_PAYLOAD ='));
    const disabledChecks = serverSrc.match(/if \(!authService\.isEmailAuthEnabled\(\)\)/g) ?? [];
    assert.equal(disabledChecks.length, 6, 'All 6 email auth routes must enforce ENABLE_EMAIL_AUTH');

    // Leaderboard/Results CTAs open overview with Google Sign-In rather than email register mode
    assert.equal(appSrc.includes("setProfileAuthMode('register')"), false);
    assert.ok(leaderboardSrc.includes('Sign in with Google'));
    assert.equal(resultsSrc.includes('Create Profile'), false);

    // .env.example documents ENABLE_EMAIL_AUTH defaulted to false
    assert.ok(envExampleSrc.includes('ENABLE_EMAIL_AUTH="false"'));
  });

  it('10. Server reachability retries, /healthz workflow, unified suit counts, inward badges, played-card labels, table space & setup cleanup', async () => {
    const {
      evaluateServerProbeOutcome,
      isRetryableServerStatus,
      parseRetryAfterMs,
    } = await import('./serverReachability');

    // A. Retryable HTTP classification + Retry-After parsing + offline distinction
    assert.equal(isRetryableServerStatus(429), true);
    assert.equal(isRetryableServerStatus(502), true);
    assert.equal(isRetryableServerStatus(503), true);
    assert.equal(isRetryableServerStatus(504), true);
    assert.equal(isRetryableServerStatus(404), false);

    assert.equal(parseRetryAfterMs('12'), 12000);
    assert.equal(parseRetryAfterMs('999'), 30000); // safely capped
    assert.equal(parseRetryAfterMs('invalid'), null);

    const offlineDecision = evaluateServerProbeOutcome({ attempt: 1, isOnline: false, status: null });
    assert.equal(offlineDecision.kind, 'offline');
    assert.equal(offlineDecision.shouldRetry, false);

    const coldStart503 = evaluateServerProbeOutcome({ attempt: 1, isOnline: true, status: 503 });
    assert.equal(coldStart503.kind, 'cold_start');
    assert.equal(coldStart503.shouldRetry, true);
    assert.equal(coldStart503.message, 'Server is starting. Please wait…');

    const rate429 = evaluateServerProbeOutcome({
      attempt: 1,
      isOnline: true,
      status: 429,
      retryAfterHeader: '7',
    });
    assert.equal(rate429.kind, 'rate_limited');
    assert.equal(rate429.shouldRetry, true);
    assert.equal(rate429.delayMs, 7000);

    const exhausted = evaluateServerProbeOutcome({ attempt: 5, maxAttempts: 5, isOnline: true, status: 502 });
    assert.equal(exhausted.shouldRetry, false);

    // B. Health check workflow hits /healthz, keeps 10m cron, max 2 retries, logs code & latency, never treats 429 as success
    const workflowSrc = fs.readFileSync(
      path.join(ROOT_DIR, '.github/workflows/server-health-check.yml'),
      'utf8'
    );
    assert.ok(workflowSrc.includes('https://lastdonkey.onrender.com/healthz'));
    assert.ok(workflowSrc.includes("cron: '3,13,23,33,43,53 * * * *'"));
    assert.ok(workflowSrc.includes('workflow_dispatch:'));
    assert.ok(workflowSrc.includes("MAX_RETRIES: '2'"));
    assert.ok(workflowSrc.includes('retry-after:'));
    assert.ok(workflowSrc.includes("if [[ \"$status_code\" =~ ^2[0-9][0-9]$ ]]"));
    assert.ok(workflowSrc.includes('exit 1'));

    // C. Android recovery shell uses /healthz CORS, 3-minute bounded auto-retries, inline local logo, JSON validation, resume handlers, and safe diagnostics
    const serverSrc = fs.readFileSync(path.join(ROOT_DIR, 'server.ts'), 'utf8');
    const offlineHtml = fs.readFileSync(path.join(ROOT_DIR, 'android-shell/offline.html'), 'utf8');
    assert.ok(serverSrc.includes("res.setHeader('Access-Control-Expose-Headers', 'Retry-After');"));
    assert.ok(serverSrc.includes("res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');"));
    assert.ok(serverSrc.includes("app.options('/healthz'"));
    assert.ok(serverSrc.includes("app.head('/healthz'"));
    assert.ok(offlineHtml.includes('Connecting to server…'));
    assert.ok(offlineHtml.includes('Server is starting. Please wait…'));
    assert.ok(offlineHtml.includes('MAX_AUTO_ATTEMPTS = 12'));
    assert.ok(offlineHtml.includes('MAX_RECOVERY_WINDOW_MS = 180000'));
    assert.ok(offlineHtml.includes('data:image/webp;base64,'));
    assert.ok(offlineHtml.includes('isHealthyJsonResponse'));
    assert.ok(offlineHtml.includes('lastdonkey:app-resume'));
    assert.ok(offlineHtml.includes('visibilitychange'));
    assert.ok(offlineHtml.includes('navigator.onLine === false'));
    assert.ok(offlineHtml.includes('https://lastdonkey.onrender.com/healthz') || offlineHtml.includes("ALLOWED_ORIGIN + '/healthz'"));

    // D. Gameplay table space cap, unified interactive suit buttons, 2-line played-card labels, inward badge anchoring
    const tableSrc = fs.readFileSync(path.join(ROOT_DIR, 'src/screens/CardTableScreen.tsx'), 'utf8');
    const botAvatarSrc = fs.readFileSync(path.join(ROOT_DIR, 'src/components/BotAvatar.tsx'), 'utf8');
    const createSrc = fs.readFileSync(path.join(ROOT_DIR, 'src/screens/CreateGameScreen.tsx'), 'utf8');
    const handTraySrc = fs.readFileSync(path.join(ROOT_DIR, 'src/components/PlayerHandTray.tsx'), 'utf8');

    assert.ok(tableSrc.includes('max-h-[460px]'));
    assert.ok(tableSrc.includes('justify-between relative z-10'));
    assert.ok(tableSrc.includes('data-testid={`played-card-owner-${play.card.id}`}'));
    assert.ok(tableSrc.includes('line-clamp-2 break-words text-center'));
    assert.ok(tableSrc.includes('handTrayRef.current?.jumpToSuit(suit)'));
    assert.ok(tableSrc.includes('disabled={isDisabled}'));
    assert.equal(botAvatarSrc.includes("'-left-1'"), false);
    assert.equal(botAvatarSrc.includes("'-right-1'"), false);
    assert.ok(handTraySrc.includes("'-space-x-[12px] sm:-space-x-[27px]'"));

    // E. Setup screens remove redundant Your Name & Your Avatar controls
    assert.equal(createSrc.includes('Your Name'), false);
    assert.equal(createSrc.includes('Your Avatar'), false);
    assert.equal(createSrc.includes('Change Avatar'), false);
  });
});

