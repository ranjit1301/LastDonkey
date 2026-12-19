import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  ACE_OF_SPADES_ID,
  SECOND_ACE_OF_SPADES_ID,
  buildBotObservation,
  buildPublicMemory,
  canFinishPracticeSessionEarly,
  canVoluntarilyExit,
  chooseBotCard,
  chooseRandomLegalCard,
  continueAfterTrick,
  createDeck,
  createDeckForPlayerCount,
  createInitialGameState,
  dealCards,
  getDiscardedCardsBySuit,
  getLegalCards,
  getMediumStrategicHint,
  getPublicRemainingSuitCounts,
  handleMissedTurn,
  makeCard,
  markPlayerConnection,
  playCard,
  removePlayerAndRedistribute,
  resolveRemainingBotMatch,
  shuffleDeck,
  type DifficultyMode,
  type GameState,
  type PlayerConfig,
} from './index';
import { buildTrickHistoryView } from '../lib/trickHistory';

function makePlayers(count: number): PlayerConfig[] {
  return Array.from({ length: count }, (_, idx) => ({
    id: `p${idx + 1}`,
    name: `Player ${idx + 1}`,
    type: 'human',
  }));
}

function createSeededRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (1664525 * s + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

describe('1. Deck & Exact Card Distribution (2 to 6 Players)', () => {
  it('creates a 52-card deck with no jokers or duplicates', () => {
    const deck = createDeck();
    assert.equal(deck.length, 52);
    assert.equal(new Set(deck.map((c) => c.id)).size, 52);
  });

  it('distributes exact counts for 2, 3, 4, 5, and 6 players', () => {
    const deck = createDeck();
    const expected: Record<number, number[]> = {
      2: [26, 26],
      3: [18, 17, 17],
      4: [13, 13, 13, 13],
      5: [11, 11, 10, 10, 10],
      6: [9, 9, 9, 9, 8, 8],
    };

    for (const [countStr, expectedCounts] of Object.entries(expected)) {
      const hands = dealCards(deck, Number(countStr));
      assert.deepEqual(
        hands.map((h) => h.length),
        expectedCounts
      );
      assert.equal(new Set(hands.flat().map((c) => c.id)).size, 52);
    }
  });
});

describe('2. Starting Player, A♠ Rule & Follow-Suit Enforcement', () => {
  it('requires A♠ holder to start with A♠ and enforces following suit on every trick', () => {
    const initial = createInitialGameState(makePlayers(3), {
      customHands: [
        [makeCard('hearts', 10), makeCard('clubs', 4)],
        [makeCard('spades', 14), makeCard('diamonds', 9)],
        [makeCard('spades', 7), makeCard('hearts', 3)],
      ],
    });

    assert.equal(initial.currentTurnPlayerId, 'p2');
    assert.deepEqual(
      getLegalCards(initial, 'p2').map((c) => c.id),
      [ACE_OF_SPADES_ID]
    );
    assert.equal(playCard(initial, 'p2', 'diamonds-9').ok, false);

    const r1 = playCard(initial, 'p2', 'spades-14');
    assert.equal(r1.ok, true);
    if (!r1.ok) return;

    // p3 has 7♠ so MUST follow Spades
    assert.equal(playCard(r1.state, 'p3', 'hearts-3').ok, false);
    const r2 = playCard(r1.state, 'p3', 'spades-7');
    assert.equal(r2.ok, true);
    if (!r2.ok) return;

    // p1 is void in Spades -> may play any card (will cut immediately)
    assert.equal(getLegalCards(r2.state, 'p1').length, 2);
  });
});

describe('3. Successful Tricks & Simultaneous Finishers (Section 7)', () => {
  it('finishes players ONLY after trick resolves, records simultaneous finishers, and picks next-highest active leader', () => {
    // Exact example from Section 7:
    // A plays 5♠ (last card), B plays K♠ (last card), C plays 9♠, D plays 3♠.
    const initial = createInitialGameState(makePlayers(4), {
      customHands: [
        [makeCard('spades', 5)],
        [makeCard('spades', 13)],
        [makeCard('spades', 9), makeCard('hearts', 2)],
        [makeCard('spades', 3), makeCard('clubs', 6)],
      ],
    });

    let s = initial;
    // A plays last card -> NOT finished yet mid-trick!
    s = (playCard(s, 'p1', 'spades-5') as { ok: true; state: GameState }).state;
    assert.equal(s.players[0].finished, false);

    // B plays last card -> NOT finished yet mid-trick!
    s = (playCard(s, 'p2', 'spades-13') as { ok: true; state: GameState }).state;
    assert.equal(s.players[1].finished, false);

    s = (playCard(s, 'p3', 'spades-9') as { ok: true; state: GameState }).state;
    s = (playCard(s, 'p4', 'spades-3') as { ok: true; state: GameState }).state;

    // Trick succeeds! All 4 cards permanently removed.
    assert.equal(s.phase, 'trick_result');
    assert.equal(s.lastOutcome?.type, 'success');
    assert.equal(s.removedCards.length, 4);

    // A and B finished simultaneously with shared rank #1!
    assert.equal(s.players[0].finished, true);
    assert.equal(s.players[1].finished, true);
    assert.equal(s.players[0].finishOrder, 1);
    assert.equal(s.players[1].finishOrder, 1);
    assert.deepEqual(s.finishGroups, [['p1', 'p2']]);

    // Highest card was B (K♠), who finished -> next-highest active player is C (9♠)!
    assert.equal(s.lastOutcome?.nextLeaderId, 'p3');

    const next = continueAfterTrick(s);
    assert.equal(next.currentTurnPlayerId, 'p3');
    assert.deepEqual(next.currentTrick.expectedPlayerIds, ['p3', 'p4']);
  });
});

describe('4. Failed Tricks, No Last-Card Protection & 2-Player Endgame (Sections 8 & 9)', () => {
  it('stops trick immediately on cut and gives all played cards to highest led-suit player', () => {
    // Section 8 Example 1: A plays 8♠, B plays 4♠, C plays 7♥ and cuts, D does not play.
    const initial = createInitialGameState(makePlayers(4), {
      customHands: [
        [makeCard('spades', 8), makeCard('clubs', 2)],
        [makeCard('spades', 4), makeCard('diamonds', 3)],
        [makeCard('hearts', 7), makeCard('clubs', 9)],
        [makeCard('spades', 13), makeCard('diamonds', 5)],
      ],
    });

    let s = initial;
    s = (playCard(s, 'p1', 'spades-8') as { ok: true; state: GameState }).state;
    s = (playCard(s, 'p2', 'spades-4') as { ok: true; state: GameState }).state;
    s = (playCard(s, 'p3', 'hearts-7') as { ok: true; state: GameState }).state;

    assert.equal(s.phase, 'trick_result');
    assert.equal(s.lastOutcome?.type, 'failed');
    if (s.lastOutcome?.type === 'failed') {
      assert.equal(s.lastOutcome.collectorId, 'p1');
      assert.equal(s.lastOutcome.collectedCards.length, 3);
      assert.equal(s.lastOutcome.nextLeaderId, 'p1');
    }
    assert.equal(s.players[0].hand.length, 4); // 2♣ + 8♠, 4♠, 7♥
    assert.equal(s.players[3].hand.length, 2); // D never played!
  });

  it('never ends prematurely in a 2-player endgame when a failed trick reverses the last card (Section 8 & 9)', () => {
    // Only A and B remain: A has 8♠ (1 card!), B has 5♥ and 9♣.
    // A plays 8♠ (0 cards temporarily), B cuts with 5♥ -> A collects BOTH cards and game CONTINUES!
    const initial = createInitialGameState(makePlayers(2), {
      customHands: [
        [makeCard('spades', 8)],
        [makeCard('hearts', 5), makeCard('clubs', 9)],
      ],
    });

    const r1 = playCard(initial, 'p1', 'spades-8');
    assert.equal(r1.ok, true);
    if (!r1.ok) return;

    // Must NOT finish or end game yet!
    assert.equal(r1.state.phase, 'playing');
    assert.equal(r1.state.players[0].finished, false);
    assert.equal(r1.state.currentTurnPlayerId, 'p2');

    const r2 = playCard(r1.state, 'p2', 'hearts-5');
    assert.equal(r2.ok, true);
    if (!r2.ok) return;

    // Failed trick: A collects 8♠ + 5♥ -> A has 2 cards, B has 1 card -> game continues!
    assert.equal(r2.state.phase, 'trick_result');
    assert.equal(r2.state.players[0].finished, false);
    assert.equal(r2.state.players[0].hand.length, 2);
    assert.equal(r2.state.players[1].hand.length, 1);
    assert.equal(r2.state.donkeyPlayerId, null);
    assert.equal(r2.state.lastOutcome?.nextLeaderId, 'p1');
  });

  it('declares Donkey only after trick resolves and only 1 active player retains cards', () => {
    // 2 players: A has 8♠ (last card), B has 5♥ (last card).
    // A leads 8♠, B cuts with 5♥ -> A collects both (2 cards), B has 0 -> B finishes -> A is Donkey!
    const initial = createInitialGameState(makePlayers(2), {
      customHands: [[makeCard('spades', 8)], [makeCard('hearts', 5)]],
    });

    const r1 = playCard(initial, 'p1', 'spades-8');
    assert.equal(r1.ok, true);
    if (!r1.ok) return;
    assert.equal(r1.state.phase, 'playing');

    const r2 = playCard(r1.state, 'p2', 'hearts-5');
    assert.equal(r2.ok, true);
    if (!r2.ok) return;

    assert.equal(r2.state.phase, 'finished');
    assert.equal(r2.state.donkeyPlayerId, 'p1');
    assert.equal(r2.state.players[0].hand.length, 2); // Donkey retains remaining cards
    assert.deepEqual(r2.state.finishOrder, ['p2']);
  });
});

describe('5. Voluntary Exit Between Tricks (Section 10)', () => {
  it('blocks voluntary exit mid-trick and redistributes cards clockwise between tricks', () => {
    const initial = createInitialGameState(makePlayers(4), {
      customHands: [
        [makeCard('spades', 14), makeCard('hearts', 10), makeCard('clubs', 7)],
        [makeCard('spades', 9), makeCard('diamonds', 4)],
        [makeCard('spades', 6), makeCard('clubs', 3)],
        [makeCard('spades', 2), makeCard('hearts', 8)],
      ],
    });

    assert.equal(canVoluntarilyExit(initial), true);

    // Mid-trick: exit must be blocked!
    const mid = (playCard(initial, 'p1', 'spades-14') as { ok: true; state: GameState }).state;
    assert.equal(canVoluntarilyExit(mid), false);
    assert.equal(removePlayerAndRedistribute(mid, 'p2', 'voluntary_exit').ok, false);

    // Between tricks (start of trick 1): p1 exits -> p1's 3 cards distributed clockwise to p2, p3, p4 (1 each)
    const exited = removePlayerAndRedistribute(
      initial,
      'p1',
      'voluntary_exit',
      createSeededRng(42)
    );
    assert.equal(exited.ok, true);
    if (!exited.ok) return;

    assert.equal(exited.state.players[0].removed, true);
    assert.equal(exited.state.players[0].hand.length, 0);
    assert.equal(exited.state.players[1].hand.length, 3);
    assert.equal(exited.state.players[2].hand.length, 3);
    assert.equal(exited.state.players[3].hand.length, 3);
  });
});

describe('6. Missed Turns, Removal & Reconnection (Section 13)', () => {
  it('auto-plays on 1st and 2nd miss, resets on reconnect, and removes + redistributes on 3rd consecutive miss', () => {
    const rng = createSeededRng(99);
    const initial = createInitialGameState(makePlayers(3), {
      customHands: [
        [
          makeCard('spades', 14),
          makeCard('spades', 10),
          makeCard('hearts', 8),
          makeCard('clubs', 5),
          makeCard('diamonds', 3),
        ],
        [
          makeCard('spades', 9),
          makeCard('spades', 4),
          makeCard('hearts', 7),
          makeCard('clubs', 6),
        ],
        [
          makeCard('spades', 6),
          makeCard('spades', 2),
          makeCard('hearts', 4),
          makeCard('diamonds', 9),
        ],
      ],
    });

    // Miss #1 for p1 -> auto-plays A♠ (the only legal card)
    const m1 = handleMissedTurn(initial, 'p1', rng);
    assert.equal(m1.ok, true);
    if (!m1.ok) return;
    assert.equal(m1.action, 'auto_played');
    assert.equal(m1.missedCount, 1);
    assert.equal(m1.autoPlayedCard?.id, ACE_OF_SPADES_ID);

    // Finish trick 1 normally with p2 and p3
    let s = m1.state;
    s = (playCard(s, 'p2', 'spades-9') as { ok: true; state: GameState }).state;
    s = (playCard(s, 'p3', 'spades-6') as { ok: true; state: GameState }).state;
    s = continueAfterTrick(s);
    assert.equal(s.currentTurnPlayerId, 'p1');

    // Miss #2 for p1 -> auto-plays random legal card
    const m2 = handleMissedTurn(s, 'p1', rng);
    assert.equal(m2.ok, true);
    if (!m2.ok) return;
    assert.equal(m2.action, 'auto_played');
    assert.equal(m2.missedCount, 2);

    // Test reconnection reset check on a branched copy
    const reconnected = markPlayerConnection(m2.state, 'p1', true);
    assert.equal(reconnected.players[0].consecutiveMissedTurns, 0);

    // Continue from m2 without reconnecting -> finish trick 2 so p1 gets turn again (or force turn to p1)
    let s2 = m2.state;
    // Play remaining players of trick 2
    while (s2.phase === 'playing' && s2.currentTurnPlayerId !== 'p1') {
      const c = chooseRandomLegalCard(s2, s2.currentTurnPlayerId!, rng)!;
      s2 = (playCard(s2, s2.currentTurnPlayerId!, c.id) as { ok: true; state: GameState }).state;
    }
    if (s2.phase === 'trick_result') {
      s2 = continueAfterTrick(s2);
    }
    while (s2.phase === 'playing' && s2.currentTurnPlayerId !== 'p1') {
      const c = chooseRandomLegalCard(s2, s2.currentTurnPlayerId!, rng)!;
      s2 = (playCard(s2, s2.currentTurnPlayerId!, c.id) as { ok: true; state: GameState }).state;
    }

    assert.equal(s2.currentTurnPlayerId, 'p1');
    const p1CardsBeforeRemoval = s2.players[0].hand.length;
    const totalHandsBefore = s2.players.reduce((sum, p) => sum + p.hand.length, 0);

    // Miss #3 for p1 -> removed & cards redistributed clockwise to p2 & p3!
    const m3 = handleMissedTurn(s2, 'p1', rng);
    assert.equal(m3.ok, true);
    if (!m3.ok) return;
    assert.equal(m3.action, 'removed_and_redistributed');
    assert.equal(m3.missedCount, 3);
    assert.equal(m3.state.players[0].removed, true);
    assert.equal(m3.state.players[0].hand.length, 0);
    assert.equal(m3.redistribution?.cardsDistributedCount, p1CardsBeforeRemoval);

    // Total cards in hands (plus table if trick still open) conserved!
    const totalHandsAfter = m3.state.players.reduce((sum, p) => sum + p.hand.length, 0);
    assert.equal(totalHandsAfter, totalHandsBefore);
  });
});

describe('7. Full Automated Match Simulations (2 to 6 Players, Random Bots)', () => {
  for (const playerCount of [2, 3, 4, 5, 6]) {
    it(`completes a full valid ${playerCount}-player Rang Vapas game with 52-card conservation`, () => {
      const rng = createSeededRng(2026 + playerCount * 97);
      let state = createInitialGameState(makePlayers(playerCount), { rng });

      let steps = 0;
      const MAX_STEPS = 8000;

      while (state.phase !== 'finished' && steps < MAX_STEPS) {
        steps++;
        if (state.phase === 'trick_result') {
          state = continueAfterTrick(state);
          continue;
        }

        const turnId = state.currentTurnPlayerId;
        assert.ok(turnId, 'Active game must have a currentTurnPlayerId');

        const chosen = chooseRandomLegalCard(state, turnId, rng);
        assert.ok(chosen, 'Active player must have at least one legal card');

        const res = playCard(state, turnId, chosen.id);
        assert.equal(res.ok, true, res.ok ? '' : res.error);
        if (res.ok) state = res.state;

        const cardsInHands = state.players.reduce((sum, p) => sum + p.hand.length, 0);
        const cardsOnTable = state.phase === 'playing' ? state.currentTrick.plays.length : 0;
        assert.equal(
          cardsInHands + cardsOnTable + state.removedCards.length,
          52,
          `Card conservation violated at step ${steps}`
        );
      }

      assert.equal(state.phase, 'finished', `Game did not finish within ${MAX_STEPS} steps`);
      if (state.donkeyPlayerId) {
        const donkey = state.players.find((p) => p.id === state.donkeyPlayerId)!;
        assert.equal(donkey.finished, false);
        assert.ok(donkey.hand.length >= 1);
      }
    });
  }
});

describe('8. Easy Discarded-Card Tracker & Medium Remaining Suit Counts', () => {
  it('tracks successful-trick discards grouped by suit and excludes failed-trick returned cards', () => {
    const initial = createInitialGameState(makePlayers(3), {
      difficulty: 'easy',
      customHands: [
        [makeCard('spades', 14), makeCard('hearts', 10), makeCard('clubs', 5)],
        [makeCard('spades', 9), makeCard('diamonds', 12), makeCard('clubs', 4)],
        [makeCard('spades', 4), makeCard('hearts', 8), makeCard('clubs', 2)],
      ],
    });

    // Trick 1 (successful Spades trick): A♠, 9♠, 4♠ -> permanently discarded
    let s = (playCard(initial, 'p1', 'spades-14') as { ok: true; state: GameState }).state;
    s = (playCard(s, 'p2', 'spades-9') as { ok: true; state: GameState }).state;
    s = (playCard(s, 'p3', 'spades-4') as { ok: true; state: GameState }).state;

    const discardedAfterSuccess = getDiscardedCardsBySuit(s.removedCards);
    assert.deepEqual(
      discardedAfterSuccess.spades.map((c) => c.id),
      ['spades-14', 'spades-9', 'spades-4']
    );
    assert.equal(discardedAfterSuccess.hearts.length, 0);
    assert.equal(discardedAfterSuccess.clubs.length, 0);
    assert.equal(discardedAfterSuccess.diamonds.length, 0);

    const remainingAfterSuccess = getPublicRemainingSuitCounts(s.removedCards);
    assert.deepEqual(remainingAfterSuccess, {
      spades: 10,
      hearts: 13,
      clubs: 13,
      diamonds: 13,
    });

    // Trick 2 (failed Hearts trick): p1 leads 10♥, p2 cuts with Q♦ -> cards return to p1, NOT discarded!
    s = continueAfterTrick(s);
    s = (playCard(s, 'p1', 'hearts-10') as { ok: true; state: GameState }).state;
    s = (playCard(s, 'p2', 'diamonds-12') as { ok: true; state: GameState }).state;

    assert.equal(s.lastOutcome?.type, 'failed');
    const discardedAfterFail = getDiscardedCardsBySuit(s.removedCards);
    assert.equal(discardedAfterFail.spades.length, 3);
    assert.equal(discardedAfterFail.hearts.length, 0);
    assert.equal(discardedAfterFail.diamonds.length, 0);

    // Remaining counts MUST stay exact (returned 10♥ and Q♦ remain counted in play)
    const remainingAfterFail = getPublicRemainingSuitCounts(s.removedCards);
    assert.deepEqual(remainingAfterFail, {
      spades: 10,
      hearts: 13,
      clubs: 13,
      diamonds: 13,
    });
  });
});

describe('9. Medium Mode Strategic Hints & Strict Mode Gating', () => {
  it('never produces hints in Easy or Hard mode and never names specific cards in Medium mode', () => {
    const baseHands = [
      [makeCard('spades', 14), makeCard('hearts', 12), makeCard('clubs', 6)],
      [makeCard('spades', 8), makeCard('diamonds', 13), makeCard('clubs', 3)],
      [makeCard('spades', 5), makeCard('hearts', 4), makeCard('clubs', 2)],
    ];

    for (const mode of ['easy', 'medium', 'hard'] as const) {
      let s = createInitialGameState(makePlayers(3), {
        difficulty: mode,
        customHands: baseHands.map((h) => [...h]),
      });

      // Resolve Trick 1 so we are past the forced A♠ turn
      s = (playCard(s, 'p1', 'spades-14') as { ok: true; state: GameState }).state;
      s = (playCard(s, 'p2', 'spades-8') as { ok: true; state: GameState }).state;
      s = (playCard(s, 'p3', 'spades-5') as { ok: true; state: GameState }).state;
      s = continueAfterTrick(s);

      // p1 leads 12♥, now it is p2's turn and p2 has NO Hearts (off-suit cut moment)
      s = (playCard(s, 'p1', 'hearts-12') as { ok: true; state: GameState }).state;
      const hint = getMediumStrategicHint(s, 'p2');

      if (mode === 'medium') {
        assert.ok(hint, 'Medium mode should provide an informative hint on off-suit cut opportunity');
        // Ensure hint never recommends or names any specific card rank/suit symbol
        assert.doesNotMatch(hint, /[♠♥♦♣]|\b(A|K|Q|J|10|[2-9])\b/);
      } else {
        assert.equal(hint, null, `${mode} mode must never show Medium hints`);
      }
    }
  });
});

describe('10. Strict Bot Fairness — Zero Opponent Hand Inspection', () => {
  it('never reads any element or iterates any opponent hand across Easy, Medium, and Hard modes', () => {
    const baseState = createInitialGameState(makePlayers(4), {
      difficulty: 'hard',
      rng: createSeededRng(777),
    });

    // Advance past A♠ opening so leading, following, and cutting can all be tested
    const leadId = baseState.currentTurnPlayerId!;
    const afterAce = (playCard(baseState, leadId, ACE_OF_SPADES_ID) as { ok: true; state: GameState })
      .state;

    const testBotId = afterAce.currentTurnPlayerId!;

    // Wrap every opponent's hand array in a Proxy that ONLY permits `.length` (public card count)
    // and throws immediately on ANY card index access or iteration/method call!
    const guardedState: GameState = {
      ...afterAce,
      players: afterAce.players.map((p) => {
        if (p.id === testBotId) return p;
        const guardedHand = new Proxy(p.hand, {
          get(target, prop, receiver) {
            if (prop === 'length') return target.length;
            throw new Error(
              `Bot fairness violation: attempted to access opponent ${p.id} hand property "${String(prop)}"`
            );
          },
        });
        return { ...p, hand: guardedHand };
      }),
    };

    const obs = buildBotObservation(guardedState, testBotId);
    assert.equal(obs.botId, testBotId);
    assert.equal(obs.players.length, 4);

    for (const mode of ['easy', 'medium', 'hard'] as const) {
      const chosen = chooseBotCard(guardedState, testBotId, mode, createSeededRng(1234));
      assert.ok(chosen, `${mode} bot must return a legal card without peeking`);
      const legalIds = new Set(getLegalCards(afterAce, testBotId).map((c) => c.id));
      assert.ok(legalIds.has(chosen.id), `${mode} bot chose an illegal card`);
    }
  });
});

describe('11. Strategic Bot Behavior & Full Simulations Across Easy, Medium, and Hard', () => {
  it('Medium and Hard bots dump high off-suit cards when cutting instead of tiny low cards', () => {
    const initial = createInitialGameState(makePlayers(3), {
      difficulty: 'hard',
      customHands: [
        [makeCard('spades', 14), makeCard('hearts', 10), makeCard('clubs', 5)],
        [makeCard('spades', 7), makeCard('diamonds', 13), makeCard('clubs', 2), makeCard('clubs', 3)],
        [makeCard('spades', 4), makeCard('hearts', 6), makeCard('diamonds', 8)],
      ],
    });

    // Trick 1 resolves Spades
    let s = (playCard(initial, 'p1', 'spades-14') as { ok: true; state: GameState }).state;
    s = (playCard(s, 'p2', 'spades-7') as { ok: true; state: GameState }).state;
    s = (playCard(s, 'p3', 'spades-4') as { ok: true; state: GameState }).state;
    s = continueAfterTrick(s);

    // Trick 2: p1 leads 10♥; p2 is void in Hearts and holds K♦ (singleton high) vs 2♣, 3♣
    s = (playCard(s, 'p1', 'hearts-10') as { ok: true; state: GameState }).state;

    // Deterministic RNG (0.5 avoids Medium's 10% random variance)
    const midRng = () => 0.5;
    const medChoice = chooseBotCard(s, 'p2', 'medium', midRng);
    const hardChoice = chooseBotCard(s, 'p2', 'hard', midRng);

    assert.equal(medChoice?.id, 'diamonds-13');
    assert.equal(hardChoice?.id, 'diamonds-13');
  });

  it('Hard bot avoids leading a suit an opponent is publicly known void in when a safe suit exists', () => {
    const initial = createInitialGameState(makePlayers(3), {
      difficulty: 'hard',
      customHands: [
        [makeCard('spades', 14), makeCard('hearts', 10), makeCard('clubs', 5), makeCard('diamonds', 4)],
        [makeCard('spades', 7), makeCard('diamonds', 13), makeCard('clubs', 8), makeCard('clubs', 3)],
        [makeCard('spades', 4), makeCard('hearts', 6), makeCard('clubs', 9), makeCard('diamonds', 6)],
      ],
    });

    // Trick 1: Spades succeed
    let s = (playCard(initial, 'p1', 'spades-14') as { ok: true; state: GameState }).state;
    s = (playCard(s, 'p2', 'spades-7') as { ok: true; state: GameState }).state;
    s = (playCard(s, 'p3', 'spades-4') as { ok: true; state: GameState }).state;
    s = continueAfterTrick(s);

    // Trick 2: p1 leads 10♥, p2 publicly proves void in Hearts by cutting with K♦ -> p1 collects 10♥ & K♦ and leads next!
    s = (playCard(s, 'p1', 'hearts-10') as { ok: true; state: GameState }).state;
    s = (playCard(s, 'p2', 'diamonds-13') as { ok: true; state: GameState }).state;
    s = continueAfterTrick(s);

    // p1 now holds 10♥ (known void by p2!), K♦, 4♦, 5♣. Hard bot must NOT lead Hearts!
    const hardLead = chooseBotCard(s, 'p1', 'hard', () => 0.5);
    assert.ok(hardLead);
    assert.notEqual(hardLead.suit, 'hearts');
  });

  const difficulties: DifficultyMode[] = ['easy', 'medium', 'hard'];
  for (const mode of difficulties) {
    for (const playerCount of [2, 3, 4, 5, 6]) {
      it(`completes a valid ${playerCount}-player game in ${mode.toUpperCase()} mode with exact 52-card conservation`, () => {
        const rng = createSeededRng(5000 + playerCount * 131 + mode.length * 17);
        let state = createInitialGameState(makePlayers(playerCount), {
          difficulty: mode,
          rng,
        });

        let steps = 0;
        const MAX_STEPS = 8000;

        while (state.phase !== 'finished' && steps < MAX_STEPS) {
          steps++;
          if (state.phase === 'trick_result') {
            state = continueAfterTrick(state);
            continue;
          }

          const turnId = state.currentTurnPlayerId;
          assert.ok(turnId);

          const chosen = chooseBotCard(state, turnId, mode, rng);
          assert.ok(chosen);

          const res = playCard(state, turnId, chosen.id);
          assert.equal(res.ok, true, res.ok ? '' : res.error);
          if (res.ok) state = res.state;

          const cardsInHands = state.players.reduce((sum, p) => sum + p.hand.length, 0);
          const cardsOnTable = state.phase === 'playing' ? state.currentTrick.plays.length : 0;
          assert.equal(
            cardsInHands + cardsOnTable + state.removedCards.length,
            52,
            `Card conservation violated in ${mode} mode (${playerCount}P) at step ${steps}`
          );

          // Medium remaining suit counts must always equal total undiscarded cards across all hands + table
          const counts = getPublicRemainingSuitCounts(state.removedCards);
          const sumRemaining = counts.spades + counts.hearts + counts.clubs + counts.diamonds;
          assert.equal(sumRemaining, 52 - state.removedCards.length);
        }

        assert.equal(
          state.phase,
          'finished',
          `${mode} mode ${playerCount}P game did not finish within ${MAX_STEPS} steps`
        );
        if (state.donkeyPlayerId) {
          const donkey = state.players.find((p) => p.id === state.donkeyPlayerId)!;
          assert.equal(donkey.finished, false);
          assert.ok(donkey.hand.length >= 1);
        }
      });
    }
  }
});

describe('12. Hard Bot Suit Awareness & Strategic Decision-Making (Mandatory Tests A–E)', () => {
  it('Test A: Bot has no Diamonds — must NEVER lead a Diamond', () => {
    const initial = createInitialGameState(makePlayers(4), {
      difficulty: 'hard',
      customHands: [
        [makeCard('spades', 14), makeCard('hearts', 9), makeCard('clubs', 6)],
        [makeCard('spades', 10), makeCard('diamonds', 8), makeCard('hearts', 5)],
        [makeCard('spades', 6), makeCard('diamonds', 4), makeCard('clubs', 7)],
        [makeCard('spades', 2), makeCard('diamonds', 12), makeCard('hearts', 3)],
      ],
    });

    // Resolve Trick 1 so p1 (who holds 0 Diamonds) leads Trick 2
    let s = (playCard(initial, 'p1', 'spades-14') as { ok: true; state: GameState }).state;
    s = (playCard(s, 'p2', 'spades-10') as { ok: true; state: GameState }).state;
    s = (playCard(s, 'p3', 'spades-6') as { ok: true; state: GameState }).state;
    s = (playCard(s, 'p4', 'spades-2') as { ok: true; state: GameState }).state;
    s = continueAfterTrick(s);

    assert.equal(s.currentTurnPlayerId, 'p1');
    assert.equal(
      s.players[0].hand.some((c) => c.suit === 'diamonds'),
      false
    );

    const rng = createSeededRng(101);
    for (let i = 0; i < 20; i++) {
      const lead = chooseBotCard(s, 'p1', 'hard', rng);
      assert.ok(lead);
      assert.notEqual(lead.suit, 'diamonds');
      assert.ok(s.players[0].hand.some((c) => c.id === lead.id));
    }
  });

  it('Test B: Diamond trick cut with a Spade fails immediately, A collects all 3 cards, D does not play', () => {
    const initial = createInitialGameState(makePlayers(4), {
      difficulty: 'hard',
      customHands: [
        [makeCard('spades', 14), makeCard('diamonds', 8), makeCard('clubs', 4)],
        [makeCard('spades', 10), makeCard('diamonds', 5), makeCard('hearts', 6)],
        [makeCard('spades', 6), makeCard('spades', 13), makeCard('clubs', 9)],
        [makeCard('spades', 2), makeCard('diamonds', 12), makeCard('hearts', 7)],
      ],
    });

    // Trick 1: Spades succeed, A (p1) leads Trick 2
    let s = (playCard(initial, 'p1', 'spades-14') as { ok: true; state: GameState }).state;
    s = (playCard(s, 'p2', 'spades-10') as { ok: true; state: GameState }).state;
    s = (playCard(s, 'p3', 'spades-6') as { ok: true; state: GameState }).state;
    s = (playCard(s, 'p4', 'spades-2') as { ok: true; state: GameState }).state;
    s = continueAfterTrick(s);

    // Trick 2: A leads 8♦, B plays 5♦, C cuts with K♠ (no Diamonds)
    s = (playCard(s, 'p1', 'diamonds-8') as { ok: true; state: GameState }).state;
    s = (playCard(s, 'p2', 'diamonds-5') as { ok: true; state: GameState }).state;
    s = (playCard(s, 'p3', 'spades-13') as { ok: true; state: GameState }).state;

    assert.equal(s.phase, 'trick_result');
    assert.equal(s.lastOutcome?.type, 'failed');
    if (s.lastOutcome?.type === 'failed') {
      assert.equal(s.lastOutcome.collectorId, 'p1');
      assert.deepEqual(
        s.lastOutcome.collectedCards.map((c) => c.id),
        ['diamonds-8', 'diamonds-5', 'spades-13']
      );
      assert.equal(s.lastOutcome.nextLeaderId, 'p1');
    }
    // D (p4) did NOT play — still holds all 2 remaining cards (12♦, 7♥)
    assert.equal(s.players[3].hand.length, 2);
    // Playing as D must be rejected since the trick already failed
    assert.equal(playCard(s, 'p4', 'diamonds-12').ok, false);
  });

  it('Test C: Bot collects a failed trick, updates hand & available suits, and switches off cut suit', () => {
    const initial = createInitialGameState(makePlayers(4), {
      difficulty: 'hard',
      customHands: [
        // p1 holds ONLY Diamonds (after A♠) before Trick 2 — ZERO Spades!
        [makeCard('spades', 14), makeCard('diamonds', 8), makeCard('diamonds', 2)],
        [makeCard('spades', 10), makeCard('diamonds', 5), makeCard('hearts', 6)],
        [makeCard('spades', 6), makeCard('spades', 13), makeCard('clubs', 9)],
        [makeCard('spades', 2), makeCard('diamonds', 12), makeCard('hearts', 7)],
      ],
    });

    // Trick 1: Spades succeed
    let s = (playCard(initial, 'p1', 'spades-14') as { ok: true; state: GameState }).state;
    s = (playCard(s, 'p2', 'spades-10') as { ok: true; state: GameState }).state;
    s = (playCard(s, 'p3', 'spades-6') as { ok: true; state: GameState }).state;
    s = (playCard(s, 'p4', 'spades-2') as { ok: true; state: GameState }).state;
    s = continueAfterTrick(s);

    // Before Trick 2, p1 has ONLY Diamonds (8♦, 2♦)
    assert.deepEqual(
      Array.from(new Set(s.players[0].hand.map((c) => c.suit))),
      ['diamonds']
    );

    // Trick 2: p1 leads 8♦, p2 plays 5♦, p3 cuts with K♠ -> p1 collects 8♦, 5♦, K♠!
    s = (playCard(s, 'p1', 'diamonds-8') as { ok: true; state: GameState }).state;
    s = (playCard(s, 'p2', 'diamonds-5') as { ok: true; state: GameState }).state;
    s = (playCard(s, 'p3', 'spades-13') as { ok: true; state: GameState }).state;
    s = continueAfterTrick(s);

    // Returned cards MUST appear in p1's hand and include Spades now!
    const p1Ids = s.players[0].hand.map((c) => c.id);
    assert.ok(p1Ids.includes('diamonds-8'));
    assert.ok(p1Ids.includes('diamonds-5'));
    assert.ok(p1Ids.includes('spades-13'));
    assert.ok(p1Ids.includes('diamonds-2'));

    const obs = buildBotObservation(s, 'p1');
    const availableSuits = new Set(obs.ownHand.map((c) => c.suit));
    assert.equal(availableSuits.has('diamonds'), true);
    assert.equal(availableSuits.has('spades'), true);

    // Hard bot MUST recalculate available suits and switch to K♠ instead of repeating Diamonds into p3's known void!
    const nextLead = chooseBotCard(s, 'p1', 'hard', () => 0.5);
    assert.equal(nextLead?.id, 'spades-13');
  });

  it('Test D: Bot with low Diamonds and high Spades after a Diamond cut evaluates both suits and does NOT blindly repeat Diamonds', () => {
    // Exact scenario that previously triggered the rank-penalty bug:
    // Several Spades already discarded (so Spades has moderate unseen count),
    // Human (p2 or p3) just cut Diamonds with a Spade, Bot (p1) holds low 2♦, 5♦, 8♦ and high Q♠!
    const initial = createInitialGameState(makePlayers(4), {
      difficulty: 'hard',
      customHands: [
        [makeCard('spades', 14), makeCard('spades', 11), makeCard('diamonds', 8), makeCard('diamonds', 2)],
        [makeCard('spades', 10), makeCard('spades', 9), makeCard('spades', 12), makeCard('hearts', 5)],
        [makeCard('spades', 6), makeCard('spades', 5), makeCard('diamonds', 4), makeCard('clubs', 7)],
        [makeCard('spades', 3), makeCard('spades', 2), makeCard('diamonds', 9), makeCard('clubs', 4)],
      ],
    });

    // Trick 1 & Trick 2: 8 Spades permanently discarded!
    let s = (playCard(initial, 'p1', 'spades-14') as { ok: true; state: GameState }).state;
    s = (playCard(s, 'p2', 'spades-10') as { ok: true; state: GameState }).state;
    s = (playCard(s, 'p3', 'spades-6') as { ok: true; state: GameState }).state;
    s = (playCard(s, 'p4', 'spades-3') as { ok: true; state: GameState }).state;
    s = continueAfterTrick(s);

    s = (playCard(s, 'p1', 'spades-11') as { ok: true; state: GameState }).state;
    s = (playCard(s, 'p2', 'spades-9') as { ok: true; state: GameState }).state;
    s = (playCard(s, 'p3', 'spades-5') as { ok: true; state: GameState }).state;
    s = (playCard(s, 'p4', 'spades-2') as { ok: true; state: GameState }).state;
    s = continueAfterTrick(s);

    // Trick 3: p1 leads 8♦ -> p2 (human, void in Diamonds!) immediately cuts with Q♠ -> p1 collects 8♦ & Q♠!
    s = (playCard(s, 'p1', 'diamonds-8') as { ok: true; state: GameState }).state;
    s = (playCard(s, 'p2', 'spades-12') as { ok: true; state: GameState }).state;
    s = continueAfterTrick(s);

    // p1 now holds 2♦, 8♦, Q♠. Even though 2♦ is tiny and 8 Spades are gone, p2 is KNOWN VOID in Diamonds!
    // Hard bot MUST NOT blindly repeat 2♦ or 8♦ — it must lead Q♠!
    const rng = createSeededRng(404);
    for (let i = 0; i < 15; i++) {
      const lead = chooseBotCard(s, 'p1', 'hard', rng);
      assert.equal(lead?.suit, 'spades', 'Hard bot must switch to Spades instead of repeating cut Diamonds');
    }
  });

  it('Test E: Repeated failed tricks — bot updates hand & suit counts after EVERY collection and adapts across suits', () => {
    const initial = createInitialGameState(makePlayers(4), {
      difficulty: 'hard',
      customHands: [
        // p1 starts with A♠ + Diamonds only
        [makeCard('spades', 14), makeCard('diamonds', 9), makeCard('diamonds', 3)],
        // p2 has NO Diamonds, has K♠
        [makeCard('spades', 10), makeCard('spades', 13), makeCard('hearts', 4)],
        // p3 has NO Spades after Trick 1, has Q♥
        [makeCard('spades', 6), makeCard('hearts', 12), makeCard('clubs', 7)],
        // p4 has Hearts, Diamonds, Clubs
        [makeCard('spades', 2), makeCard('hearts', 8), makeCard('diamonds', 6)],
      ],
    });

    // Trick 1: Spades succeed -> p1 leads Trick 2
    let s = (playCard(initial, 'p1', 'spades-14') as { ok: true; state: GameState }).state;
    s = (playCard(s, 'p2', 'spades-10') as { ok: true; state: GameState }).state;
    s = (playCard(s, 'p3', 'spades-6') as { ok: true; state: GameState }).state;
    s = (playCard(s, 'p4', 'spades-2') as { ok: true; state: GameState }).state;
    s = continueAfterTrick(s);

    // Failed Trick #1 (Trick 2): p1 leads 9♦, p2 cuts with K♠ -> p1 collects 9♦ & K♠
    s = (playCard(s, 'p1', 'diamonds-9') as { ok: true; state: GameState }).state;
    s = (playCard(s, 'p2', 'spades-13') as { ok: true; state: GameState }).state;
    s = continueAfterTrick(s);

    assert.equal(s.players[0].hand.length, 3); // 3♦, 9♦, K♠
    const leadAfterFail1 = chooseBotCard(s, 'p1', 'hard', () => 0.5);
    assert.equal(leadAfterFail1?.id, 'spades-13', 'After Diamond cut, bot must switch to Spades');

    // Failed Trick #2 (Trick 3): p1 leads K♠, p2 cuts with 4♥! -> p1 collects K♠ & 4♥!
    s = (playCard(s, 'p1', 'spades-13') as { ok: true; state: GameState }).state;
    s = (playCard(s, 'p2', 'hearts-4') as { ok: true; state: GameState }).state;
    s = continueAfterTrick(s);

    // Hand now contains 3♦, 9♦, K♠, 4♥ (4 cards across 3 suits!)
    assert.equal(s.players[0].hand.length, 4);
    assert.ok(s.players[0].hand.some((c) => c.id === 'hearts-4'));

    // Both Diamonds AND Spades are now known-void for p2 — bot MUST detect its newly collected Hearts suit and lead 4♥!
    const leadAfterFail2 = chooseBotCard(s, 'p1', 'hard', () => 0.5);
    assert.equal(
      leadAfterFail2?.id,
      'hearts-4',
      'After collecting 4♥ from second failed trick, bot must adapt and lead Hearts'
    );
  });
});

describe('13. Practice vs Bots — Early Finish Game Option Gating', () => {
  const practicePlayers: PlayerConfig[] = [
    { id: 'human', name: 'You', type: 'human' },
    { id: 'b1', name: 'Bot Raju', type: 'bot' },
    { id: 'b2', name: 'Bot Pinky', type: 'bot' },
  ];

  it('does NOT allow Finish Game mid-trick on last card or after a failed trick returns cards, and ONLY allows it after official finish confirmation in Practice vs Bots', () => {
    // Case 1: Human plays last card (8♠), Bot 1 plays 5♠, Bot 2 cuts with 7♥ -> cards return to Human!
    const failCase = createInitialGameState(practicePlayers, {
      difficulty: 'medium',
      customHands: [
        [makeCard('spades', 8)],
        [makeCard('spades', 5), makeCard('clubs', 9)],
        [makeCard('hearts', 7), makeCard('diamonds', 4)],
      ],
    });

    // Human plays last card -> hand is 0 mid-trick, NOT officially finished yet!
    const midFail = (playCard(failCase, 'human', 'spades-8') as { ok: true; state: GameState }).state;
    assert.equal(midFail.players[0].hand.length, 0);
    assert.equal(midFail.players[0].finished, false);
    assert.equal(canFinishPracticeSessionEarly(midFail, 'human', true), false);

    // Bot 1 plays 5♠, Bot 2 cuts with 7♥ -> trick fails and cards return to Human!
    let afterFail = (playCard(midFail, 'b1', 'spades-5') as { ok: true; state: GameState }).state;
    afterFail = (playCard(afterFail, 'b2', 'hearts-7') as { ok: true; state: GameState }).state;
    assert.equal(afterFail.players[0].hand.length, 3);
    assert.equal(afterFail.players[0].finished, false);
    assert.equal(canFinishPracticeSessionEarly(afterFail, 'human', true), false);

    // Case 2: Successful trick resolves and confirms Human finished #1 while 2 bots remain active!
    const successCase = createInitialGameState(practicePlayers, {
      difficulty: 'medium',
      customHands: [
        [makeCard('spades', 8)],
        [makeCard('spades', 5), makeCard('clubs', 9)],
        [makeCard('spades', 3), makeCard('diamonds', 4)],
      ],
    });

    // Human plays last card mid-trick -> still FALSE before trick resolves!
    const midSuccess = (playCard(successCase, 'human', 'spades-8') as { ok: true; state: GameState })
      .state;
    assert.equal(canFinishPracticeSessionEarly(midSuccess, 'human', true), false);

    let resolved = (playCard(midSuccess, 'b1', 'spades-5') as { ok: true; state: GameState }).state;
    assert.equal(canFinishPracticeSessionEarly(resolved, 'human', true), false);

    resolved = (playCard(resolved, 'b2', 'spades-3') as { ok: true; state: GameState }).state;
    // Now trick resolved successfully: Human is officially #1, 2 bots still playing, NO Donkey yet!
    assert.equal(resolved.phase, 'trick_result');
    assert.equal(resolved.players[0].finished, true);
    assert.equal(resolved.players[0].finishOrder, 1);
    assert.equal(resolved.donkeyPlayerId, null);

    // Allowed ONLY in Practice vs Bots (true), NEVER in multiplayer (false)!
    assert.equal(canFinishPracticeSessionEarly(resolved, 'human', true), true);
    assert.equal(canFinishPracticeSessionEarly(resolved, 'human', false), false);

    // Still allowed while continuing to watch bots play subsequent tricks
    const watching = continueAfterTrick(resolved);
    assert.equal(watching.phase, 'playing');
    assert.equal(canFinishPracticeSessionEarly(watching, 'human', true), true);
    assert.equal(watching.donkeyPlayerId, null);
  });
});

describe('14. Bot Memory Persistence & Selective Invalidation After Player Removal', () => {
  it('Medium and Hard bots preserve void-suit and returned-card memory across multiple tricks', () => {
    const initial = createInitialGameState(makePlayers(4), {
      difficulty: 'hard',
      customHands: [
        // p1 leads Spades (T1), then Diamonds (T2 cut by p2), then Hearts (T3 succeeds), then chooses T4 lead
        [makeCard('spades', 14), makeCard('diamonds', 8), makeCard('diamonds', 3), makeCard('hearts', 10), makeCard('clubs', 5)],
        [makeCard('spades', 10), makeCard('clubs', 12), makeCard('hearts', 6), makeCard('clubs', 7), makeCard('spades', 4)],
        [makeCard('spades', 6), makeCard('diamonds', 5), makeCard('hearts', 4), makeCard('clubs', 9), makeCard('hearts', 2)],
        [makeCard('spades', 2), makeCard('diamonds', 11), makeCard('hearts', 3), makeCard('clubs', 4), makeCard('diamonds', 7)],
      ],
    });

    // Trick 1: Spades succeed -> p1 leads Trick 2
    let s = (playCard(initial, 'p1', 'spades-14') as { ok: true; state: GameState }).state;
    s = (playCard(s, 'p2', 'spades-10') as { ok: true; state: GameState }).state;
    s = (playCard(s, 'p3', 'spades-6') as { ok: true; state: GameState }).state;
    s = (playCard(s, 'p4', 'spades-2') as { ok: true; state: GameState }).state;
    s = continueAfterTrick(s);

    // Trick 2: p1 leads 8♦, p2 (void in Diamonds!) cuts with Q♣ -> p1 collects 8♦ & Q♣
    s = (playCard(s, 'p1', 'diamonds-8') as { ok: true; state: GameState }).state;
    s = (playCard(s, 'p2', 'clubs-12') as { ok: true; state: GameState }).state;
    s = continueAfterTrick(s);

    // Trick 3: Hearts succeed -> p1 leads Trick 4
    s = (playCard(s, 'p1', 'hearts-10') as { ok: true; state: GameState }).state;
    s = (playCard(s, 'p2', 'hearts-6') as { ok: true; state: GameState }).state;
    s = (playCard(s, 'p3', 'hearts-4') as { ok: true; state: GameState }).state;
    s = (playCard(s, 'p4', 'hearts-3') as { ok: true; state: GameState }).state;
    s = continueAfterTrick(s);

    // Verify public memory persisted across Trick 3
    const memForP1 = buildPublicMemory(buildBotObservation(s, 'p1'));
    assert.equal(memForP1.knownVoidSuits.get('p2')?.has('diamonds'), true);
    assert.equal(memForP1.knownReturnedCardIds.get('p1')?.has('diamonds-8'), true);
    assert.equal(memForP1.knownReturnedCardIds.get('p1')?.has('clubs-12'), true);

    // Both Medium and Hard bots must remember p2 is void in Diamonds and lead Clubs instead
    const medLead = chooseBotCard(s, 'p1', 'medium', () => 0.5);
    const hardLead = chooseBotCard(s, 'p1', 'hard', () => 0.5);
    assert.equal(medLead?.suit, 'clubs', 'Medium bot must remember p2 is void in Diamonds across tricks');
    assert.equal(hardLead?.suit, 'clubs', 'Hard bot must remember p2 is void in Diamonds across tricks');
  });

  it('selectively invalidates ONLY unreliable memory on player removal while preserving unaffected voids and returned cards', () => {
    // 5-player game:
    // - Trick 1 (Spades): succeeds -> p1 leads
    // - Trick 2 (Clubs): p1 leads 10♣, p2 cuts with 9♥ (p2 void in clubs), p1 collects [10♣, 9♥]
    // - Trick 3 (Clubs): p1 leads 10♣, p2 plays 8♥? Wait: p2 is void in clubs so let p1 lead Diamonds instead!
    // Let's craft a crystal-clear 5-player sequence:
    //   T1 (Spades): all follow -> p1 leads T2
    //   T2 (Clubs): p1 leads 6♣, p2 plays 4♣, p3 plays 3♣, p4 plays 12♣, p5 cuts with 11♥ -> p4 collects [6♣, 4♣, 3♣, 12♣, 11♥], p5 known void in Clubs!
    //   T3 (Clubs): p4 leads 12♣, p5 plays? Wait: let p4 lead Hearts next? Better: p4 leads 11♥ -> p5 plays 7♥, p1 plays 8♥, p2 plays 9♥, p3 cuts with 2♦ -> p4 collects [11♥, 7♥, 8♥, 9♥, 2♦], p3 known void in Hearts!
    //   T4 (Diamonds): p4 leads 2♦, p5 plays 5♦, p1 plays 6♦, p2 cuts with 4♥ -> p1 collects [2♦, 5♦, 6♦, 4♥], p2 known void in Diamonds!
    //   T5 (Clubs): p1 leads 7♣, p2 cuts with 10♥ -> p1 collects [7♣, 10♥], p2 NOW ALSO known void in Clubs!
    // Now p5 has ONLY 2 cards left ([3♠, 8♦]). When p5 is removed clockwise after p5:
    //   Active players clockwise after p5 (seat 4) are: p1 (seat 0, +1), p2 (seat 1, +1), p3 (seat 2, +0), p4 (seat 3, +0).
    // Expected after p5 is removed:
    //   1. p5's own voids & returned entries are removed.
    //   2. p2 received +1 card from p5:
    //      - p2's void in Diamonds MUST be invalidated (p5 was NOT known void in Diamonds, so p5 could have given p2 a Diamond!).
    //      - p2's void in Clubs MUST be PRESERVED (p5 was ALSO publicly known void in Clubs, so p5 had 0 Clubs to give!).
    //   3. p3 received 0 cards from p5:
    //      - p3's void in Hearts MUST be PRESERVED!
    //   4. p4's previously collected returned cards (6♣, 4♣, 3♣, 12♣, 7♥, 8♥, 9♥) MUST be PRESERVED!
    const initial = createInitialGameState(makePlayers(5), {
      difficulty: 'hard',
      customHands: [
        [makeCard('spades', 14), makeCard('clubs', 6), makeCard('hearts', 8), makeCard('diamonds', 6), makeCard('clubs', 7)],
        [makeCard('spades', 10), makeCard('clubs', 4), makeCard('hearts', 9), makeCard('hearts', 4), makeCard('hearts', 10), makeCard('hearts', 2)],
        [makeCard('spades', 8), makeCard('clubs', 3), makeCard('diamonds', 2), makeCard('diamonds', 9), makeCard('clubs', 9)],
        [makeCard('spades', 5), makeCard('clubs', 12), makeCard('diamonds', 11), makeCard('hearts', 5), makeCard('clubs', 5)],
        [makeCard('spades', 2), makeCard('hearts', 11), makeCard('hearts', 7), makeCard('diamonds', 5), makeCard('spades', 3), makeCard('diamonds', 8)],
      ],
    });

    // T1: Spades succeed -> p1 leads
    let s = (playCard(initial, 'p1', 'spades-14') as { ok: true; state: GameState }).state;
    s = (playCard(s, 'p2', 'spades-10') as { ok: true; state: GameState }).state;
    s = (playCard(s, 'p3', 'spades-8') as { ok: true; state: GameState }).state;
    s = (playCard(s, 'p4', 'spades-5') as { ok: true; state: GameState }).state;
    s = (playCard(s, 'p5', 'spades-2') as { ok: true; state: GameState }).state;
    s = continueAfterTrick(s);

    // T2: Clubs -> p5 cuts with J♥ -> p4 collects [6♣, 4♣, 3♣, Q♣, J♥], p5 void in Clubs
    s = (playCard(s, 'p1', 'clubs-6') as { ok: true; state: GameState }).state;
    s = (playCard(s, 'p2', 'clubs-4') as { ok: true; state: GameState }).state;
    s = (playCard(s, 'p3', 'clubs-3') as { ok: true; state: GameState }).state;
    s = (playCard(s, 'p4', 'clubs-12') as { ok: true; state: GameState }).state;
    s = (playCard(s, 'p5', 'hearts-11') as { ok: true; state: GameState }).state;
    s = continueAfterTrick(s);

    // T3: p4 leads J♥ -> p5 plays 7♥, p1 plays 8♥, p2 plays 9♥, p3 cuts with 2♦ -> p4 collects, p3 void in Hearts
    s = (playCard(s, 'p4', 'hearts-11') as { ok: true; state: GameState }).state;
    s = (playCard(s, 'p5', 'hearts-7') as { ok: true; state: GameState }).state;
    s = (playCard(s, 'p1', 'hearts-8') as { ok: true; state: GameState }).state;
    s = (playCard(s, 'p2', 'hearts-9') as { ok: true; state: GameState }).state;
    s = (playCard(s, 'p3', 'diamonds-2') as { ok: true; state: GameState }).state;
    s = continueAfterTrick(s);

    // T4: p4 leads 2♦ -> p5 plays 5♦, p1 plays 6♦, p2 cuts with 4♥ -> p1 collects, p2 void in Diamonds
    s = (playCard(s, 'p4', 'diamonds-2') as { ok: true; state: GameState }).state;
    s = (playCard(s, 'p5', 'diamonds-5') as { ok: true; state: GameState }).state;
    s = (playCard(s, 'p1', 'diamonds-6') as { ok: true; state: GameState }).state;
    s = (playCard(s, 'p2', 'hearts-4') as { ok: true; state: GameState }).state;
    s = continueAfterTrick(s);

    // T5: p1 leads 7♣ -> p2 cuts with 10♥ -> p1 collects, p2 void in Clubs (in addition to Diamonds!)
    s = (playCard(s, 'p1', 'clubs-7') as { ok: true; state: GameState }).state;
    s = (playCard(s, 'p2', 'hearts-10') as { ok: true; state: GameState }).state;
    s = continueAfterTrick(s);

    // Sanity check pre-removal memory
    const memBefore = buildPublicMemory(buildBotObservation(s, 'p1'));
    assert.equal(memBefore.knownVoidSuits.get('p5')?.has('clubs'), true);
    assert.equal(memBefore.knownVoidSuits.get('p2')?.has('diamonds'), true);
    assert.equal(memBefore.knownVoidSuits.get('p2')?.has('clubs'), true);
    assert.equal(memBefore.knownVoidSuits.get('p3')?.has('hearts'), true);
    assert.equal(memBefore.knownReturnedCardIds.get('p4')?.has('clubs-12'), true);

    // Remove p5 (holds 2 cards: 3♠ and 8♦ -> distributed clockwise to p1 (+1) and p2 (+1); p3 & p4 get 0)
    const removedRes = removePlayerAndRedistribute(s, 'p5', 'voluntary_exit', createSeededRng(77));
    assert.equal(removedRes.ok, true);
    if (!removedRes.ok) return;
    s = removedRes.state;

    assert.equal(s.lastRedistribution?.cardsDistributedCount, 2);
    assert.equal(s.lastRedistribution?.recipientCounts['p1'], 1);
    assert.equal(s.lastRedistribution?.recipientCounts['p2'], 1);
    assert.equal(s.lastRedistribution?.recipientCounts['p3'] ?? 0, 0);
    assert.equal(s.lastRedistribution?.recipientCounts['p4'] ?? 0, 0);
    assert.equal(s.lastRedistribution?.afterTrickCount, 5);

    const memAfter = buildPublicMemory(buildBotObservation(s, 'p1'));
    // Removed player's entries cleared
    assert.equal(memAfter.knownVoidSuits.has('p5'), false);
    assert.equal(memAfter.knownReturnedCardIds.has('p5'), false);

    // p2 received 1 card from p5:
    // - Diamonds void MUST be invalidated (p5 could have held Diamonds!)
    assert.equal(memAfter.knownVoidSuits.get('p2')?.has('diamonds') ?? false, false);
    // - Clubs void MUST be PRESERVED (p5 was also publicly known void in Clubs!)
    assert.equal(memAfter.knownVoidSuits.get('p2')?.has('clubs'), true);

    // p3 received 0 cards -> prior Hearts void MUST be PRESERVED!
    assert.equal(memAfter.knownVoidSuits.get('p3')?.has('hearts'), true);

    // p4's previously collected returned cards MUST be PRESERVED!
    assert.equal(memAfter.knownReturnedCardIds.get('p4')?.has('clubs-12'), true);
    assert.equal(memAfter.knownReturnedCardIds.get('p4')?.has('clubs-6'), true);
    assert.equal(memAfter.knownReturnedCardIds.get('p4')?.has('hearts-9'), true);
  });

  it('Medium and Hard bots learn and retain NEW void-suit and returned-card knowledge observed AFTER a player removal', () => {
    const initial = createInitialGameState(makePlayers(4), {
      difficulty: 'hard',
      customHands: [
        [makeCard('spades', 14), makeCard('diamonds', 8), makeCard('diamonds', 3), makeCard('clubs', 6)],
        [makeCard('spades', 10), makeCard('hearts', 12), makeCard('clubs', 9), makeCard('hearts', 5)],
        [makeCard('spades', 6), makeCard('diamonds', 4), makeCard('clubs', 8), makeCard('hearts', 7)],
        [makeCard('spades', 2), makeCard('hearts', 3)],
      ],
    });

    // Trick 1: Spades succeed -> p1 leads
    let s = (playCard(initial, 'p1', 'spades-14') as { ok: true; state: GameState }).state;
    s = (playCard(s, 'p2', 'spades-10') as { ok: true; state: GameState }).state;
    s = (playCard(s, 'p3', 'spades-6') as { ok: true; state: GameState }).state;
    s = (playCard(s, 'p4', 'spades-2') as { ok: true; state: GameState }).state;
    s = continueAfterTrick(s);

    // Remove p4 (1 card: 3♥ -> goes to p1 clockwise)
    const removed = removePlayerAndRedistribute(s, 'p4', 'voluntary_exit', createSeededRng(11));
    assert.equal(removed.ok, true);
    if (!removed.ok) return;
    s = removed.state;

    // Trick 2 (AFTER removal): p1 leads 8♦, p2 (void in Diamonds!) cuts with Q♥ -> p1 collects [8♦, Q♥]
    s = (playCard(s, 'p1', 'diamonds-8') as { ok: true; state: GameState }).state;
    s = (playCard(s, 'p2', 'hearts-12') as { ok: true; state: GameState }).state;
    s = continueAfterTrick(s);

    // Memory MUST retain p2's new Diamond void AND p1's newly collected cards (NOT wiped because p4 was removed earlier!)
    const mem = buildPublicMemory(buildBotObservation(s, 'p1'));
    assert.equal(mem.anyPlayerRemoved, true);
    assert.equal(mem.knownVoidSuits.get('p2')?.has('diamonds'), true);
    assert.equal(mem.knownReturnedCardIds.get('p1')?.has('diamonds-8'), true);
    assert.equal(mem.knownReturnedCardIds.get('p1')?.has('hearts-12'), true);

    // Both Medium and Hard bots MUST avoid leading Diamonds into p2's post-removal void!
    const medCard = chooseBotCard(s, 'p1', 'medium', () => 0.5);
    const hardCard = chooseBotCard(s, 'p1', 'hard', () => 0.5);
    assert.notEqual(medCard?.suit, 'diamonds', 'Medium bot must not repeat cut suit after player removal');
    assert.notEqual(hardCard?.suit, 'diamonds', 'Hard bot must not repeat cut suit after player removal');

    // Structural fairness check: zero hidden opponent hand access even with redistributionHistory present!
    let leaked = false;
    const guardedState: GameState = {
      ...s,
      players: s.players.map((p) => {
        if (p.id === 'p1') return p;
        const guardedHand = new Proxy(p.hand, {
          get(target, prop, receiver) {
            if (prop !== 'length') leaked = true;
            return Reflect.get(target, prop, receiver);
          },
        });
        return { ...p, hand: guardedHand };
      }),
    };
    for (const diff of ['easy', 'medium', 'hard'] as DifficultyMode[]) {
      const picked = chooseBotCard(guardedState, 'p1', diff, () => 0.5);
      assert.ok(picked !== null);
    }
    assert.equal(leaked, false, 'Bots must never inspect hidden opponent hands after redistribution');
  });

  it('Easy bot remains random and rule-compliant after player removal', () => {
    const initial = createInitialGameState(makePlayers(4), {
      difficulty: 'easy',
      customHands: [
        [makeCard('spades', 14), makeCard('diamonds', 8), makeCard('diamonds', 3), makeCard('clubs', 6)],
        [makeCard('spades', 10), makeCard('hearts', 12), makeCard('clubs', 9), makeCard('hearts', 5)],
        [makeCard('spades', 6), makeCard('diamonds', 4), makeCard('clubs', 8), makeCard('hearts', 7)],
        [makeCard('spades', 2), makeCard('hearts', 3)],
      ],
    });

    let s = (playCard(initial, 'p1', 'spades-14') as { ok: true; state: GameState }).state;
    s = (playCard(s, 'p2', 'spades-10') as { ok: true; state: GameState }).state;
    s = (playCard(s, 'p3', 'spades-6') as { ok: true; state: GameState }).state;
    s = (playCard(s, 'p4', 'spades-2') as { ok: true; state: GameState }).state;
    s = continueAfterTrick(s);

    const removed = removePlayerAndRedistribute(s, 'p4', 'voluntary_exit', createSeededRng(11));
    assert.equal(removed.ok, true);
    if (!removed.ok) return;
    s = removed.state;

    // p2 cuts Diamonds with Q♥ -> p1 now holds 3♦, 8♦, 6♣, 3♥, Q♥ (5 legal cards)
    s = (playCard(s, 'p1', 'diamonds-8') as { ok: true; state: GameState }).state;
    s = (playCard(s, 'p2', 'hearts-12') as { ok: true; state: GameState }).state;
    s = continueAfterTrick(s);

    const legalIds = new Set(getLegalCards(s, 'p1').map((c) => c.id));
    const seenIds = new Set<string>();
    const rng = createSeededRng(999);
    for (let i = 0; i < 60; i++) {
      const picked = chooseBotCard(s, 'p1', 'easy', rng);
      assert.ok(picked !== null && legalIds.has(picked.id));
      seenIds.add(picked.id);
    }
    // Easy bot still chooses across ALL legal cards (including Diamonds) randomly without strategic bias
    assert.equal(seenIds.size, legalIds.size);
  });
});

describe('2-Player Shuffle Fairness & 2-Player Exit / Removal Rules', () => {
  it('verifies Fisher–Yates 2-player shuffle fairness across 10,000 simulated deals', () => {
    const TRIALS = 10_000;
    const rng = createSeededRng(20261128);
    const cardToP0 = new Map<string, number>();
    let totalSuitCards = 0;
    let totalSuitSlots = 0;
    let rawAdjSameSuitPairs = 0;
    let totalRawAdjSlots = 0;

    for (let t = 0; t < TRIALS; t++) {
      const deck = shuffleDeck(createDeck(), rng);
      const hands = dealCards(deck, 2);
      assert.equal(hands[0].length, 26);
      assert.equal(hands[1].length, 26);

      const seen = new Set<string>();
      for (const c of hands[0]) {
        seen.add(c.id);
        cardToP0.set(c.id, (cardToP0.get(c.id) ?? 0) + 1);
      }
      for (const c of hands[1]) {
        seen.add(c.id);
      }
      assert.equal(seen.size, 52, 'Every 2-player deal must contain all 52 unique cards');

      for (const hand of hands) {
        const sc: Record<string, number> = { spades: 0, hearts: 0, clubs: 0, diamonds: 0 };
        for (const c of hand) sc[c.suit]++;
        for (const count of Object.values(sc)) {
          totalSuitCards += count;
          totalSuitSlots++;
        }
        for (let i = 0; i < hand.length - 1; i++) {
          totalRawAdjSlots++;
          if (hand[i].suit === hand[i + 1].suit) {
            rawAdjSameSuitPairs++;
          }
        }
      }
    }

    assert.equal(cardToP0.size, 52);
    const expectedP0 = TRIALS / 2;
    const stdDev = Math.sqrt(TRIALS * 0.25);
    for (const [cardId, count] of cardToP0.entries()) {
      const z = Math.abs(count - expectedP0) / stdDev;
      assert.ok(
        z < 4.5,
        `Card ${cardId} deal rate deviated unexpectedly (${count}/${TRIALS}, z=${z.toFixed(2)})`
      );
    }

    const meanCardsPerSuit = totalSuitCards / totalSuitSlots;
    assert.ok(
      meanCardsPerSuit > 6.45 && meanCardsPerSuit < 6.55,
      `Expected ~6.50 cards/suit, got ${meanCardsPerSuit.toFixed(4)}`
    );

    // Raw dealt order adjacent same-suit probability should match exact theory: 12/51 ≈ 0.2353
    const adjSameSuitRate = rawAdjSameSuitPairs / totalRawAdjSlots;
    assert.ok(
      adjSameSuitRate > 0.225 && adjSameSuitRate < 0.245,
      `Expected raw adjacent same-suit rate ~0.2353, got ${adjSameSuitRate.toFixed(4)}`
    );
  });

  it('in a 2-player game, voluntary exit between tricks makes the exiting player lose and the remaining player win with zero card redistribution', () => {
    const initial = createInitialGameState(makePlayers(2), {
      customHands: [
        [makeCard('spades', 14), makeCard('hearts', 9), makeCard('clubs', 7)],
        [makeCard('spades', 10), makeCard('diamonds', 8), makeCard('hearts', 4)],
      ],
    });

    // Mid-trick voluntary exit remains strictly blocked in 2-player games
    const mid = (playCard(initial, 'p1', 'spades-14') as { ok: true; state: GameState }).state;
    const midExit = removePlayerAndRedistribute(mid, 'p1', 'voluntary_exit');
    assert.equal(midExit.ok, false);

    // Complete trick 1 -> between tricks
    let between = (playCard(mid, 'p2', 'spades-10') as { ok: true; state: GameState }).state;
    between = continueAfterTrick(between);

    const exited = removePlayerAndRedistribute(between, 'p1', 'voluntary_exit');
    assert.equal(exited.ok, true);
    if (!exited.ok) return;

    assert.equal(exited.state.phase, 'finished');
    assert.equal(exited.state.currentTurnPlayerId, null);
    assert.equal(exited.state.donkeyPlayerId, 'p1', 'Exiting player must be marked as the loser');
    assert.deepEqual(exited.state.finishOrder, ['p2']);
    assert.deepEqual(exited.state.finishGroups, [['p2']]);

    const p1 = exited.state.players.find((p) => p.id === 'p1')!;
    const p2 = exited.state.players.find((p) => p.id === 'p2')!;
    assert.equal(p1.removed, true);
    assert.equal(p1.finished, false);
    assert.equal(p1.hand.length, 0);
    assert.equal(p2.finished, true);
    assert.equal(p2.finishOrder, 1);
    assert.equal(p2.removed, false);
    assert.equal(p2.hand.length, 2, 'Remaining player must NOT receive redistributed cards');
    assert.equal(exited.state.lastRedistribution?.cardsDistributedCount, 0);
    assert.match(exited.state.endReason ?? '', /Player 1 exited the game and loses\. Player 2 wins!/i);
  });

  it('in a 2-player game, removal after 3 missed turns makes the removed player lose and the remaining player win without redistributing cards', () => {
    const initial = createInitialGameState(makePlayers(2), {
      customHands: [
        [makeCard('spades', 14), makeCard('hearts', 9), makeCard('clubs', 7)],
        [makeCard('spades', 10), makeCard('diamonds', 8), makeCard('hearts', 4)],
      ],
    });

    const removed = removePlayerAndRedistribute(initial, 'p1', 'missed_turns');
    assert.equal(removed.ok, true);
    if (!removed.ok) return;

    assert.equal(removed.state.phase, 'finished');
    assert.equal(removed.state.donkeyPlayerId, 'p1');
    assert.deepEqual(removed.state.finishOrder, ['p2']);
    assert.equal(removed.state.lastRedistribution?.cardsDistributedCount, 0);
    assert.equal(removed.state.players[1].finished, true);
    assert.equal(removed.state.players[1].hand.length, 3);
    assert.match(removed.state.endReason ?? '', /3 consecutive missed turns and loses\. Player 2 wins!/i);
  });
});

describe('15. Safe-Finisher Bot-Only Auto-Resolution (resolveRemainingBotMatch)', () => {
  it('auto-resolves remaining bot players using authentic Last Donkey rules, locks human finishOrder, conserves 52 cards, and names a bot Donkey', () => {
    const rng = createSeededRng(424242);
    const players: PlayerConfig[] = [
      { id: 'human', name: 'You', type: 'human' },
      { id: 'b1', name: 'Babloo Uncle', type: 'bot' },
      { id: 'b2', name: 'Gappu', type: 'bot' },
      { id: 'b3', name: 'Surili', type: 'bot' },
    ];

    // Deal a full 52-card game and let bots play until the human finishes safely (#1/#2) while >=2 bots remain
    // For determinism, craft a 52-card deal where human holds only A♠ so human finishes #1 on Trick 1!
    const fullDeck = shuffleDeck(createDeck(), rng).filter((c) => c.id !== ACE_OF_SPADES_ID);
    const b1Hand = fullDeck.slice(0, 17);
    const b2Hand = fullDeck.slice(17, 34);
    const b3Hand = fullDeck.slice(34, 51);

    let gs = createInitialGameState(players, {
      difficulty: 'medium',
      customHands: [[makeCard('spades', 14)], b1Hand, b2Hand, b3Hand],
    });

    // While human is still active, resolveRemainingBotMatch MUST reject
    const premature = resolveRemainingBotMatch(gs, rng);
    assert.equal(premature.ok, false);

    // Play Trick 1 until human finishes safely (or pick custom safe Trick 1 with Spades in every bot hand)
    const spadeIds = fullDeck.filter((c) => c.suit === 'spades');
    const nonSpades = fullDeck.filter((c) => c.suit !== 'spades');
    gs = createInitialGameState(players, {
      difficulty: 'medium',
      customHands: [
        [makeCard('spades', 14)],
        [spadeIds[0], ...nonSpades.slice(0, 16)],
        [spadeIds[1], ...nonSpades.slice(16, 32)],
        [...spadeIds.slice(2), ...nonSpades.slice(32)],
      ],
    });

    gs = (playCard(gs, 'human', ACE_OF_SPADES_ID) as { ok: true; state: GameState }).state;
    gs = (playCard(gs, 'b1', spadeIds[0].id) as { ok: true; state: GameState }).state;
    gs = (playCard(gs, 'b2', spadeIds[1].id) as { ok: true; state: GameState }).state;
    gs = (playCard(gs, 'b3', spadeIds[2].id) as { ok: true; state: GameState }).state;

    assert.equal(gs.phase, 'trick_result');
    assert.equal(gs.players[0].finished, true);
    assert.equal(gs.players[0].finishOrder, 1);

    // Auto-resolve all remaining bots!
    const resolved = resolveRemainingBotMatch(gs, rng);
    assert.equal(resolved.ok, true);
    if (!resolved.ok) return;

    const finalState = resolved.state;
    assert.equal(finalState.phase, 'finished');
    assert.equal(finalState.players[0].finished, true);
    assert.equal(finalState.players[0].finishOrder, 1, 'Human locked rank #1 must be preserved');
    assert.ok(
      finalState.donkeyPlayerId && finalState.donkeyPlayerId !== 'human',
      'One remaining bot must become Donkey'
    );

    const donkey = finalState.players.find((p) => p.id === finalState.donkeyPlayerId)!;
    assert.equal(donkey.type, 'bot');
    assert.ok(donkey.hand.length >= 1);

    // Exact 52-card conservation
    const totalCards =
      finalState.players.reduce((sum, p) => sum + p.hand.length, 0) +
      finalState.removedCards.length;
    assert.equal(totalCards, 52);
  });
});

describe('16. Consistent Final-Two-Player Voluntary Exit Rule (2P–6P, Human & Bot)', () => {
  for (const totalPlayers of [2, 3, 4, 5, 6]) {
    it(`declares the exiting player Donkey and remaining active player Safe in a ${totalPlayers}-player game when 2 active players remain`, () => {
      const configs: PlayerConfig[] = Array.from({ length: totalPlayers }, (_, idx) => ({
        id: `p${idx + 1}`,
        name: `Player ${idx + 1}`,
        // Mix human and bot seats so both human-vs-human and human-vs-bot final-two states are covered
        type: idx === totalPlayers - 1 && totalPlayers % 2 === 1 ? 'bot' : 'human',
      }));

      const state = createInitialGameState(configs, {
        rng: createSeededRng(1600 + totalPlayers),
      });
      state.isFirstTurnOfGame = false;
      state.currentTrick = {
        trickNumber: 4,
        ledSuit: null,
        plays: [],
        expectedPlayerIds: [configs[totalPlayers - 2].id, configs[totalPlayers - 1].id],
      };

      // Mark the first (totalPlayers - 2) players as already safely finished with ranks #1..#(N-2)
      const priorIds: string[] = [];
      for (let i = 0; i < totalPlayers - 2; i += 1) {
        const p = state.players[i];
        state.removedCards.push(...p.hand);
        p.hand = [];
        p.finished = true;
        p.finishOrder = i + 1;
        priorIds.push(p.id);
      }
      state.finishOrder = [...priorIds];
      state.finishGroups = priorIds.map((id) => [id]);

      const exitingPlayer = state.players[totalPlayers - 2];
      const remainingPlayer = state.players[totalPlayers - 1];
      const remainingHandBefore = remainingPlayer.hand.map((c) => c.id);
      state.currentTurnPlayerId = exitingPlayer.id;

      assert.equal(canVoluntarilyExit(state), true);

      const res = removePlayerAndRedistribute(state, exitingPlayer.id, 'voluntary_exit');
      assert.equal(res.ok, true);
      if (!res.ok) return;

      assert.equal(
        res.state.lastRedistribution?.cardsDistributedCount,
        0,
        'No cards should be redistributed on final-two exit'
      );
      assert.equal(res.state.phase, 'finished');
      assert.equal(res.state.currentTurnPlayerId, null);
      assert.equal(res.state.donkeyPlayerId, exitingPlayer.id);

      const updatedExiting = res.state.players.find((p) => p.id === exitingPlayer.id)!;
      assert.equal(updatedExiting.removed, true);
      assert.equal(updatedExiting.connected, false);
      assert.equal(updatedExiting.finished, false);
      assert.equal(updatedExiting.finishOrder, null);
      assert.equal(updatedExiting.hand.length, 0);

      const updatedRemaining = res.state.players.find((p) => p.id === remainingPlayer.id)!;
      assert.equal(updatedRemaining.finished, true);
      assert.equal(updatedRemaining.removed, false);
      assert.equal(updatedRemaining.finishOrder, totalPlayers - 1);
      assert.deepEqual(
        updatedRemaining.hand.map((c) => c.id),
        remainingHandBefore,
        'Remaining player hand should not receive redistributed cards'
      );

      // All previously secured ranks must be preserved verbatim
      for (let i = 0; i < totalPlayers - 2; i += 1) {
        const prior: GameState['players'][number] = res.state.players[i];
        assert.equal(prior.finished, true);
        assert.equal(prior.removed, false);
        assert.equal(prior.finishOrder, i + 1);
      }

      assert.deepEqual(res.state.finishOrder, [...priorIds, remainingPlayer.id]);
    });
  }

  it('preserves competition tie ranks when exiting during trick_result with 2 active players left (4P)', () => {
    const configs: PlayerConfig[] = [
      { id: 'p1', name: 'Ava', type: 'human' },
      { id: 'p2', name: 'Ben', type: 'bot' },
      { id: 'p3', name: 'Cara', type: 'human' },
      { id: 'p4', name: 'Bot 4', type: 'bot' },
    ];
    const state = createInitialGameState(configs, { rng: createSeededRng(1644) });
    state.isFirstTurnOfGame = false;
    state.phase = 'trick_result';

    // p1 and p2 tied for #1
    state.removedCards.push(...state.players[0].hand, ...state.players[1].hand);
    state.players[0].hand = [];
    state.players[0].finished = true;
    state.players[0].finishOrder = 1;
    state.players[1].hand = [];
    state.players[1].finished = true;
    state.players[1].finishOrder = 1;
    state.finishOrder = ['p1', 'p2'];
    state.finishGroups = [['p1', 'p2']];

    assert.equal(canVoluntarilyExit(state), true);
    const res = removePlayerAndRedistribute(state, 'p3', 'voluntary_exit');
    assert.equal(res.ok, true);
    if (!res.ok) return;

    assert.equal(res.state.phase, 'finished');
    assert.equal(res.state.donkeyPlayerId, 'p3');
    assert.equal(res.state.players[0].finishOrder, 1);
    assert.equal(res.state.players[1].finishOrder, 1);
    assert.equal(res.state.players[2].removed, true);
    assert.equal(res.state.players[2].finishOrder, null);
    assert.equal(res.state.players[3].finished, true);
    assert.equal(res.state.players[3].finishOrder, 3);
    assert.deepEqual(res.state.finishOrder, ['p1', 'p2', 'p4']);
  });

  it('preserves >2 active exit redistribution in a 5P game before applying the final-two exit rule', () => {
    const configs: PlayerConfig[] = [
      { id: 'p1', name: 'Safe 1', type: 'human' },
      { id: 'p2', name: 'Safe 2', type: 'bot' },
      { id: 'p3', name: 'Early Exit', type: 'human' },
      { id: 'p4', name: 'Final Bot', type: 'bot' },
      { id: 'p5', name: 'Final Human', type: 'human' },
    ];
    const state = createInitialGameState(configs, { rng: createSeededRng(1655) });
    state.isFirstTurnOfGame = false;
    state.removedCards.push(...state.players[0].hand, ...state.players[1].hand);
    state.players[0].hand = [];
    state.players[0].finished = true;
    state.players[0].finishOrder = 1;
    state.players[1].hand = [];
    state.players[1].finished = true;
    state.players[1].finishOrder = 2;
    state.finishOrder = ['p1', 'p2'];
    state.finishGroups = [['p1'], ['p2']];
    state.currentTurnPlayerId = 'p3';
    state.currentTrick = {
      trickNumber: 5,
      ledSuit: null,
      plays: [],
      expectedPlayerIds: ['p3', 'p4', 'p5'],
    };

    // Step 1: 3 active players remain (p3, p4, p5) -> p3 exits -> clockwise redistribution, match continues
    const firstExit = removePlayerAndRedistribute(state, 'p3', 'voluntary_exit');
    assert.equal(firstExit.ok, true);
    if (!firstExit.ok) return;

    assert.ok(
      (firstExit.state.lastRedistribution?.cardsDistributedCount ?? 0) > 0,
      '3-active exit must still redistribute cards'
    );
    assert.equal(firstExit.state.phase, 'playing');
    assert.equal(firstExit.state.donkeyPlayerId, null);
    assert.equal(firstExit.state.players[2].removed, true);

    // Step 2: Now exactly 2 active players remain (p4 bot, p5 human) -> p5 exits -> p5 is Donkey, p4 is Safe #3
    const secondExit = removePlayerAndRedistribute(firstExit.state, 'p5', 'voluntary_exit');
    assert.equal(secondExit.ok, true);
    if (!secondExit.ok) return;

    assert.equal(secondExit.state.lastRedistribution?.cardsDistributedCount, 0);
    assert.equal(secondExit.state.phase, 'finished');
    assert.equal(secondExit.state.donkeyPlayerId, 'p5');
    assert.equal(secondExit.state.players[0].finishOrder, 1);
    assert.equal(secondExit.state.players[1].finishOrder, 2);
    assert.equal(secondExit.state.players[2].removed, true);
    assert.equal(secondExit.state.players[2].finishOrder, null);
    assert.equal(secondExit.state.players[3].finished, true);
    assert.equal(secondExit.state.players[3].finishOrder, 3);
    assert.equal(secondExit.state.players[4].removed, true);
    assert.equal(secondExit.state.players[4].finishOrder, null);
    assert.deepEqual(secondExit.state.finishOrder, ['p1', 'p2', 'p4']);
  });
});

describe('17. P1 Audit — Hard Bot Cut-Risk, Returned-Card Deduction, Endgame & Rules Edge Cases', () => {
  it('Hard bot ducks underneath currentHigh when following suit with a known-void opponent behind', () => {
    const initial = createInitialGameState(makePlayers(3), {
      difficulty: 'hard',
      customHands: [
        [makeCard('spades', 14), makeCard('diamonds', 10), makeCard('hearts', 10), makeCard('clubs', 5)],
        [makeCard('spades', 10), makeCard('diamonds', 6), makeCard('hearts', 14), makeCard('hearts', 4)],
        [makeCard('spades', 5), makeCard('clubs', 12), makeCard('clubs', 8), makeCard('diamonds', 3)],
      ],
    });

    // T1: Spades succeed -> p1 leads T2
    let s = (playCard(initial, 'p1', 'spades-14') as { ok: true; state: GameState }).state;
    s = (playCard(s, 'p2', 'spades-10') as { ok: true; state: GameState }).state;
    s = (playCard(s, 'p3', 'spades-5') as { ok: true; state: GameState }).state;
    s = continueAfterTrick(s);

    // T2: p1 leads 10♥, p2 follows 4♥, p3 (void in Hearts!) cuts with Q♣ -> p1 collects [10♥, 4♥, Q♣], p3 known void in Hearts
    s = (playCard(s, 'p1', 'hearts-10') as { ok: true; state: GameState }).state;
    s = (playCard(s, 'p2', 'hearts-4') as { ok: true; state: GameState }).state;
    s = (playCard(s, 'p3', 'clubs-12') as { ok: true; state: GameState }).state;
    s = continueAfterTrick(s);

    // Give p2 both A♥ (overtakes 10♥ -> exposed to p3's guaranteed cut!) and 3♥ (ducks safely under 10♥!)
    s.players[1].hand = [makeCard('hearts', 14), makeCard('hearts', 3), makeCard('diamonds', 6)];

    // T3: p1 leads 10♥ again; now it is p2's turn with p3 (known void in Hearts!) acting behind
    s = (playCard(s, 'p1', 'hearts-10') as { ok: true; state: GameState }).state;
    const hardChoice = chooseBotCard(s, 'p2', 'hard', () => 0.5);
    assert.equal(
      hardChoice?.id,
      'hearts-3',
      'Hard bot must duck underneath 10♥ instead of overtaking with A♥ into a known-void cutter behind'
    );
  });

  it('Hard bot exploits publicly known returned cards in 2-player endgame to lead a confirmed-safe suit', () => {
    const initial = createInitialGameState(makePlayers(2), {
      difficulty: 'hard',
      customHands: [
        [makeCard('spades', 14), makeCard('hearts', 9), makeCard('clubs', 13), makeCard('diamonds', 7), makeCard('clubs', 4)],
        [makeCard('spades', 10), makeCard('hearts', 12), makeCard('clubs', 11), makeCard('hearts', 3), makeCard('spades', 2)],
      ],
    });

    // T1: Spades succeed -> p1 leads
    let s = (playCard(initial, 'p1', 'spades-14') as { ok: true; state: GameState }).state;
    s = (playCard(s, 'p2', 'spades-10') as { ok: true; state: GameState }).state;
    s = continueAfterTrick(s);

    // T2: p1 leads 9♥, p2 follows Q♥ -> succeeds, p2 leads T3
    s = (playCard(s, 'p1', 'hearts-9') as { ok: true; state: GameState }).state;
    s = (playCard(s, 'p2', 'hearts-12') as { ok: true; state: GameState }).state;
    s = continueAfterTrick(s);

    // T3: p2 leads 3♥, p1 (void in Hearts) cuts with 4♣ -> p2 publicly collects [3♥, 4♣] and leads T4
    s = (playCard(s, 'p2', 'hearts-3') as { ok: true; state: GameState }).state;
    s = (playCard(s, 'p1', 'clubs-4') as { ok: true; state: GameState }).state;
    s = continueAfterTrick(s);

    // T4: p2 leads 11♣, p1 plays 13♣ -> succeeds (p2 STILL publicly holds returned 4♣!), p1 leads T5!
    s = (playCard(s, 'p2', 'clubs-11') as { ok: true; state: GameState }).state;
    s = (playCard(s, 'p1', 'clubs-13') as { ok: true; state: GameState }).state;
    s = continueAfterTrick(s);

    // Give p1 a Club (guaranteed safe because p2 still holds returned 4♣) and a Diamond (uncertain/risky)
    s.players[0].hand = [makeCard('clubs', 12), makeCard('diamonds', 7)];
    const mem = buildPublicMemory(buildBotObservation(s, 'p1'));
    assert.equal(mem.knownReturnedSuits.get('p2')?.clubs, 1);

    const hardLead = chooseBotCard(s, 'p1', 'hard', () => 0.5);
    assert.equal(
      hardLead?.suit,
      'clubs',
      'Hard bot in 2P endgame should lead Clubs when opponent is publicly known to still hold a returned Club'
    );
  });

  it('Hard bot deduces an opponent is void when all unseen cards of a suit are accounted for in another opponent’s returned cards', () => {
    const initial = createInitialGameState(makePlayers(3), {
      difficulty: 'hard',
      customHands: [
        [makeCard('spades', 14), makeCard('hearts', 9), makeCard('hearts', 5), makeCard('clubs', 7), makeCard('clubs', 4)],
        [makeCard('spades', 10), makeCard('hearts', 12), makeCard('clubs', 9), makeCard('diamonds', 6), makeCard('spades', 3)],
        [makeCard('spades', 6), makeCard('diamonds', 11), makeCard('clubs', 8), makeCard('diamonds', 4), makeCard('spades', 2)],
      ],
    });

    // Discard all remaining Hearts (2,3,4,6,7,8,10,11,13,14) so the ONLY Hearts in play are 9♥, 5♥ (p1) and Q♥ (p2)
    for (const rank of [2, 3, 4, 6, 7, 8, 10, 11, 13, 14] as const) {
      initial.removedCards.push(makeCard('hearts', rank));
    }

    // T1: Spades succeed -> p1 leads
    let s = (playCard(initial, 'p1', 'spades-14') as { ok: true; state: GameState }).state;
    s = (playCard(s, 'p2', 'spades-10') as { ok: true; state: GameState }).state;
    s = (playCard(s, 'p3', 'spades-6') as { ok: true; state: GameState }).state;
    s = continueAfterTrick(s);

    // T2: p1 leads 9♥, p2 plays Q♥, p3 cuts with J♦ -> p2 collects [9♥, Q♥, J♦] (p3 known void in Hearts too).
    // Now test pure returned-card deduction WITHOUT p3 ever cutting: reset trickHistory with a failed Diamonds trick where p2 collected Q♥ as a cut card!
    const synthetic = createInitialGameState(makePlayers(3), {
      difficulty: 'hard',
      customHands: [
        [makeCard('hearts', 5), makeCard('clubs', 7), makeCard('clubs', 4)],
        [makeCard('hearts', 12), makeCard('diamonds', 10), makeCard('clubs', 9)],
        [makeCard('diamonds', 4), makeCard('clubs', 8), makeCard('spades', 3)],
      ],
    });
    synthetic.isFirstTurnOfGame = false;
    // Remove all Hearts except 5♥ (p1) and Q♥ (p2)
    for (const rank of [2, 3, 4, 6, 7, 8, 9, 10, 11, 13, 14] as const) {
      synthetic.removedCards.push(makeCard('hearts', rank));
    }
    // Public history: p2 collected Q♥ (cut by p1 earlier) -> p2 is known to hold Q♥, leaving 0 unassigned Hearts for p3!
    synthetic.trickHistory.push({
      type: 'failed',
      trickNumber: 1,
      ledSuit: 'diamonds',
      plays: [
        { playerId: 'p2', card: makeCard('diamonds', 10), order: 0 },
        { playerId: 'p1', card: makeCard('hearts', 12), order: 1 },
      ],
      offSuitPlay: { playerId: 'p1', card: makeCard('hearts', 12), order: 1 },
      collectorId: 'p2',
      collectedCards: [makeCard('diamonds', 10), makeCard('hearts', 12)],
      nextLeaderId: 'p2',
      newlyFinishedIds: [],
    });
    synthetic.currentTurnPlayerId = 'p1';
    synthetic.currentTrick = {
      trickNumber: 2,
      ledSuit: null,
      plays: [],
      expectedPlayerIds: ['p1', 'p2', 'p3'],
    };

    // Because Q♥ is publicly in p2's returned cards and all other Hearts are accounted for, p3 MUST hold 0 Hearts!
    // Hard bot p1 should avoid leading 5♥ and lead Clubs instead.
    const hardLead = chooseBotCard(synthetic, 'p1', 'hard', () => 0.5);
    assert.equal(
      hardLead?.suit,
      'clubs',
      'Hard bot must deduce p3 has 0 Hearts when the only unseen Heart is known returned to p2'
    );
  });

  it('Rules edge case: no last-card protection for collector while a non-collector playing last card finishes safely on a failed trick', () => {
    const state = createInitialGameState(makePlayers(3), {
      customHands: [
        [makeCard('spades', 14)], // p1 leads final card A♠
        [makeCard('spades', 5)], // p2 follows with final card 5♠ (NOT highest led suit!)
        [makeCard('hearts', 2), makeCard('clubs', 9)], // p3 cuts with 2♥
      ],
    });

    let s = (playCard(state, 'p1', 'spades-14') as { ok: true; state: GameState }).state;
    assert.equal(s.players[0].finished, false, 'p1 must NOT finish mid-trick');

    s = (playCard(s, 'p2', 'spades-5') as { ok: true; state: GameState }).state;
    assert.equal(s.players[1].finished, false, 'p2 must NOT finish mid-trick');

    s = (playCard(s, 'p3', 'hearts-2') as { ok: true; state: GameState }).state;
    // Trick fails: p1 (highest led suit A♠) collects all 3 cards (no last-card protection!),
    // while p2 (0 cards, non-collector) finishes safely #1!
    assert.equal(s.phase, 'trick_result');
    assert.equal(s.lastOutcome?.type, 'failed');
    if (s.lastOutcome?.type === 'failed') {
      assert.equal(s.lastOutcome.collectorId, 'p1');
      assert.deepEqual(s.lastOutcome.newlyFinishedIds, ['p2']);
    }
    assert.equal(s.players[0].finished, false);
    assert.equal(s.players[0].hand.length, 3);
    assert.equal(s.players[1].finished, true);
    assert.equal(s.players[1].finishOrder, 1);
    assert.equal(s.players[2].finished, false);
  });

  it('Rules edge case: simultaneous final-card finish ends with donkeyPlayerId = null and shared finishOrder rank', () => {
    const state = createInitialGameState(makePlayers(2), {
      customHands: [[makeCard('spades', 14)], [makeCard('spades', 2)]],
    });

    let s = (playCard(state, 'p1', 'spades-14') as { ok: true; state: GameState }).state;
    assert.equal(s.phase, 'playing', 'Game must not end mid-trick before p2 plays');

    s = (playCard(s, 'p2', 'spades-2') as { ok: true; state: GameState }).state;
    assert.equal(s.phase, 'finished');
    assert.equal(s.donkeyPlayerId, null);
    assert.equal(s.players[0].finished, true);
    assert.equal(s.players[1].finished, true);
    assert.equal(s.players[0].finishOrder, 1);
    assert.equal(s.players[1].finishOrder, 1);
    assert.deepEqual(s.finishGroups, [['p1', 'p2']]);
  });

  it('Rules edge case: Turn-1 removal of A♠ holder transfers A♠ opening requirement to the new A♠ holder', () => {
    const state = createInitialGameState(makePlayers(4), {
      rng: createSeededRng(404),
    });
    const originalStarterId = state.currentTurnPlayerId!;
    assert.equal(state.isFirstTurnOfGame, true);

    const res = removePlayerAndRedistribute(state, originalStarterId, 'voluntary_exit', createSeededRng(405));
    assert.equal(res.ok, true);
    if (!res.ok) return;

    assert.equal(res.state.isFirstTurnOfGame, true);
    const newStarter = res.state.players.find((p) => p.id === res.state.currentTurnPlayerId)!;
    assert.ok(newStarter && newStarter.id !== originalStarterId);
    assert.ok(newStarter.hand.some((c) => c.id === 'spades-14'));
    assert.deepEqual(
      getLegalCards(res.state, newStarter.id).map((c) => c.id),
      ['spades-14']
    );
    const totalCards =
      res.state.removedCards.length + res.state.players.reduce((sum, p) => sum + p.hand.length, 0);
    assert.equal(totalCards, 52);
  });

  it('Rules edge case: mid-trick 3rd missed turn of the last expected player resolves the trick and conserves all 52 cards', () => {
    const state = createInitialGameState(makePlayers(3), {
      rng: createSeededRng(505),
    });
    // Play 2 on-suit cards (leader plays A♠, 2nd player follows if holding Spades)
    const leaderId = state.currentTurnPlayerId!;
    let s = (playCard(state, leaderId, 'spades-14') as { ok: true; state: GameState }).state;
    const secondId = s.currentTurnPlayerId!;
    const secondSpade = getLegalCards(s, secondId).find((c) => c.suit === 'spades');
    assert.ok(secondSpade, 'Seeded 3P deal must give 2nd player a Spade for this scenario');
    s = (playCard(s, secondId, secondSpade!.id) as { ok: true; state: GameState }).state;

    // Now it is the 3rd (last expected) player's turn mid-trick; trigger 3rd consecutive missed turn
    const thirdId = s.currentTurnPlayerId!;
    s = {
      ...s,
      players: s.players.map((p) => (p.id === thirdId ? { ...p, consecutiveMissedTurns: 2 } : p)),
    };
    const missRes = handleMissedTurn(s, thirdId, createSeededRng(506));
    assert.equal(missRes.ok, true);
    if (!missRes.ok) return;

    assert.equal(missRes.action, 'removed_and_redistributed');
    assert.equal(missRes.state.phase, 'trick_result');
    assert.equal(missRes.state.lastOutcome?.type, 'success');
    assert.equal(missRes.state.removedCards.length, 2);
    const totalCards =
      missRes.state.removedCards.length +
      missRes.state.players.reduce((sum, p) => sum + p.hand.length, 0);
    assert.equal(totalCards, 52);
  });
});

describe('15. Double-Deck 7 to 12 Player Rules, Tie-Breaking & Bot Memory', () => {
  it('deals 104 unique physical cards evenly across 7–12 players with expected counts', () => {
    const expectedCounts: Record<number, number[]> = {
      7: [15, 15, 15, 15, 15, 15, 14],
      8: [13, 13, 13, 13, 13, 13, 13, 13],
      9: [12, 12, 12, 12, 12, 11, 11, 11, 11],
      10: [11, 11, 11, 11, 10, 10, 10, 10, 10, 10],
      11: [10, 10, 10, 10, 10, 9, 9, 9, 9, 9, 9],
      12: [9, 9, 9, 9, 9, 9, 9, 9, 8, 8, 8, 8],
    };

    for (const playerCount of [7, 8, 9, 10, 11, 12] as const) {
      const state = createInitialGameState(makePlayers(playerCount), {
        rng: createSeededRng(700 + playerCount),
      });
      const counts = state.players.map((p) => p.hand.length);
      assert.deepEqual(counts, expectedCounts[playerCount]);

      const allIds = state.players.flatMap((p) => p.hand.map((c) => c.id));
      assert.equal(allIds.length, 104);
      assert.equal(new Set(allIds).size, 104);

      const d2Count = allIds.filter((id) => id.startsWith('d2-')).length;
      assert.equal(d2Count, 52);

      // Starter must hold designated deck-1 Ace of Spades
      const starter = state.players.find((p) => p.id === state.currentTurnPlayerId)!;
      assert.ok(starter.hand.some((c) => c.id === ACE_OF_SPADES_ID));
    }

    const deck6 = createDeckForPlayerCount(6);
    const deck7 = createDeckForPlayerCount(7);
    assert.equal(deck6.length, 52);
    assert.equal(deck7.length, 104);
  });

  it('allows opening with either A♠ when starter holds both, and rejects non-A♠ opening plays', () => {
    const state = createInitialGameState(makePlayers(7), {
      customHands: [
        [
          makeCard('spades', 14, 1),
          makeCard('spades', 14, 2),
          makeCard('hearts', 10, 1),
        ],
        [makeCard('spades', 9, 1), makeCard('hearts', 4, 1)],
        [makeCard('spades', 8, 1)],
        [makeCard('spades', 7, 1)],
        [makeCard('spades', 6, 1)],
        [makeCard('spades', 5, 1)],
        [makeCard('spades', 4, 1)],
      ],
    });

    assert.equal(state.currentTurnPlayerId, 'p1');
    const legalIds = getLegalCards(state, 'p1').map((c) => c.id);
    assert.deepEqual(legalIds.sort(), [ACE_OF_SPADES_ID, SECOND_ACE_OF_SPADES_ID].sort());

    const rejectNonAce = playCard(state, 'p1', 'hearts-10');
    assert.equal(rejectNonAce.ok, false);

    // Starter may open with second deck's A♠ when holding both
    const openSecondAce = playCard(state, 'p1', SECOND_ACE_OF_SPADES_ID);
    assert.equal(openSecondAce.ok, true);
    if (openSecondAce.ok) {
      assert.equal(openSecondAce.state.isFirstTurnOfGame, false);
      assert.equal(openSecondAce.state.currentTrick.ledSuit, 'spades');
    }
  });

  it('breaks identical highest-card ties in favor of first played card on successful tricks, failed CUT tricks, and history display', () => {
    // Case A: Successful trick tie -> p1 plays K♠ (deck 1), p2 plays K♠ (deck 2), p3 plays 3♠ -> p1 wins tie!
    const successTie = createInitialGameState(makePlayers(3), {
      customHands: [
        [makeCard('spades', 13, 1), makeCard('hearts', 2, 1)],
        [makeCard('spades', 13, 2), makeCard('hearts', 3, 1)],
        [makeCard('spades', 3, 1), makeCard('hearts', 4, 1)],
      ],
    });
    successTie.isFirstTurnOfGame = false;
    successTie.currentTurnPlayerId = 'p1';
    successTie.currentTrick = {
      trickNumber: 2,
      ledSuit: null,
      plays: [],
      expectedPlayerIds: ['p1', 'p2', 'p3'],
    };

    let s = (playCard(successTie, 'p1', 'spades-13') as { ok: true; state: GameState }).state;
    s = (playCard(s, 'p2', 'd2-spades-13') as { ok: true; state: GameState }).state;
    s = (playCard(s, 'p3', 'spades-3') as { ok: true; state: GameState }).state;
    assert.equal(s.lastOutcome?.type, 'success');
    if (s.lastOutcome?.type === 'success') {
      assert.equal(s.lastOutcome.highestPlay.playerId, 'p1');
      assert.equal(s.lastOutcome.highestPlay.card.id, 'spades-13');
      assert.equal(s.lastOutcome.nextLeaderId, 'p1');
    }

    // Case B: Failed CUT trick tie -> p1 leads K♦ (deck 2), p2 plays K♦ (deck 1), p3 cuts with 2♣ -> p1 collects!
    const failTie = createInitialGameState(makePlayers(3), {
      customHands: [
        [makeCard('diamonds', 13, 2), makeCard('hearts', 2, 1)],
        [makeCard('diamonds', 13, 1), makeCard('hearts', 3, 1)],
        [makeCard('clubs', 2, 1), makeCard('hearts', 4, 1)],
      ],
    });
    failTie.isFirstTurnOfGame = false;
    failTie.currentTurnPlayerId = 'p1';
    failTie.currentTrick = {
      trickNumber: 2,
      ledSuit: null,
      plays: [],
      expectedPlayerIds: ['p1', 'p2', 'p3'],
    };

    let f = (playCard(failTie, 'p1', 'd2-diamonds-13') as { ok: true; state: GameState }).state;
    f = (playCard(f, 'p2', 'diamonds-13') as { ok: true; state: GameState }).state;
    f = (playCard(f, 'p3', 'clubs-2') as { ok: true; state: GameState }).state;
    assert.equal(f.lastOutcome?.type, 'failed');
    if (f.lastOutcome?.type === 'failed') {
      assert.equal(f.lastOutcome.collectorId, 'p1');
      assert.equal(f.lastOutcome.nextLeaderId, 'p1');
      assert.equal(f.players[0].hand.length, 4); // kept 2♥ + collected 3 cards
      assert.equal(f.players[1].hand.length, 1);
    }

    // TrickHistory view must highlight ONLY the first-played winning tied card (p1's d2-diamonds-13)
    const historyView = buildTrickHistoryView(f.trickHistory, f.players);
    const plays = historyView.entries[0].plays;
    assert.equal(plays[0].card.id, 'd2-diamonds-13');
    assert.equal(plays[0].isHighestLed, true);
    assert.equal(plays[1].card.id, 'diamonds-13');
    assert.equal(plays[1].isHighestLed, false);
  });

  it('tracks 2-deck remaining suit counts (26 per suit) and completes full 7–12 player games across Easy/Medium/Hard with 104-card conservation', () => {
    const state12 = createInitialGameState(makePlayers(12), {
      difficulty: 'medium',
      rng: createSeededRng(1201),
    });
    const fullCounts = getPublicRemainingSuitCounts(state12.removedCards, 2);
    assert.deepEqual(fullCounts, { spades: 26, hearts: 26, diamonds: 26, clubs: 26 });

    const obs12 = buildBotObservation(state12, 'p1');
    const mem12 = buildPublicMemory(obs12);
    assert.equal(mem12.totalUnseenCards, 104 - state12.players[0].hand.length);

    // Non-first-turn Medium hint with a valid off-suit cut situation
    const hintState: GameState = {
      ...state12,
      isFirstTurnOfGame: false,
      currentTurnPlayerId: 'p1',
      currentTrick: {
        trickNumber: 2,
        ledSuit: 'clubs',
        plays: [{ playerId: 'p2', card: makeCard('clubs', 10), order: 0 }],
        expectedPlayerIds: state12.players.map((p) => p.id),
      },
      players: state12.players.map((p, idx) =>
        idx === 0
          ? { ...p, hand: [makeCard('hearts', 4), makeCard('spades', 5)] }
          : p
      ),
    };
    const hint = getMediumStrategicHint(hintState, 'p1');
    assert.equal(hint, 'An off-suit play will end this trick.');

    for (const count of [7, 8, 9, 10, 11, 12] as const) {
      for (const diff of ['easy', 'medium', 'hard'] as const) {
        const players: PlayerConfig[] = Array.from({ length: count }, (_, i) => ({
          id: `b${i + 1}`,
          name: `Bot ${i + 1}`,
          type: 'bot',
        }));
        const rng = createSeededRng(count * 100 + diff.length);
        const init = createInitialGameState(players, { difficulty: diff, rng });
        const res = resolveRemainingBotMatch(init, rng);
        assert.equal(res.ok, true, `${count}P ${diff} match must resolve cleanly`);
        if (!res.ok) continue;
        const finalState = res.state;
        assert.equal(finalState.phase, 'finished', `${count}P ${diff} match must finish cleanly`);
        const total =
          finalState.removedCards.length +
          finalState.players.reduce((sum, p) => sum + p.hand.length, 0);
        assert.equal(total, 104, `${count}P ${diff} must conserve all 104 cards`);
      }
    }
  });
});





