import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  ACE_OF_SPADES_ID,
  createInitialGameState,
  fisherYatesShuffle,
  getClockwiseOpponentsForPlayer,
  getNextClockwiseActivePlayerId,
  hasSameClockwiseSeatingOrder,
  playCard,
  randomizeRematchSeatingOrder,
  type PlayerConfig,
} from './index.ts';
import { buildDefaultPlayers, validateLocalLobbyConfig } from '../lib/settings.ts';

function makeSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x1_0000_0000;
  };
}

function makePlayers(count: number, mode: 'bots' | 'pass-and-play' = 'bots'): PlayerConfig[] {
  return buildDefaultPlayers(count, 'Aarav', mode, makeSeededRng(77 + count), 'babloo-uncle');
}

describe('Rematch Seating Randomization (Fisher-Yates & Clockwise Non-Repetition)', () => {
  it('detects cyclic rotations as identical clockwise seating arrangements', () => {
    assert.equal(hasSameClockwiseSeatingOrder(['A', 'B', 'C'], ['A', 'B', 'C']), true);
    assert.equal(hasSameClockwiseSeatingOrder(['A', 'B', 'C'], ['B', 'C', 'A']), true);
    assert.equal(hasSameClockwiseSeatingOrder(['A', 'B', 'C'], ['C', 'A', 'B']), true);

    assert.equal(hasSameClockwiseSeatingOrder(['A', 'B', 'C'], ['A', 'C', 'B']), false);
    assert.equal(hasSameClockwiseSeatingOrder(['A', 'B', 'C'], ['C', 'B', 'A']), false);
    assert.equal(hasSameClockwiseSeatingOrder(['A', 'B', 'C'], ['B', 'A', 'C']), false);

    assert.equal(
      hasSameClockwiseSeatingOrder(['P1', 'P2', 'P3', 'P4'], ['P3', 'P4', 'P1', 'P2']),
      true
    );
    assert.equal(
      hasSameClockwiseSeatingOrder(['P1', 'P2', 'P3', 'P4'], ['P1', 'P3', 'P2', 'P4']),
      false
    );
  });

  it('uses an unbiased Fisher-Yates shuffle over all valid non-repeating permutations for 3P and 4P', () => {
    // 3 players: 3! = 6 total permutations; 3 are cyclic rotations of [A,B,C];
    // 3 valid permutations remain: [A,C,B], [C,B,A], [B,A,C].
    const rng3 = makeSeededRng(20260301);
    const prev3 = ['A', 'B', 'C'];
    const counts3 = new Map<string, number>();
    const trials3 = 6000;
    for (let i = 0; i < trials3; i++) {
      const next = randomizeRematchSeatingOrder(prev3, (id) => id, prev3, rng3);
      assert.equal(hasSameClockwiseSeatingOrder(prev3, next), false);
      const key = next.join(',');
      counts3.set(key, (counts3.get(key) ?? 0) + 1);
    }
    assert.equal(counts3.size, 3);
    for (const [, count] of counts3) {
      // Expected ~2000 each; generous 15% statistical band prevents flake while catching bias
      assert.ok(count > 1700 && count < 2300, `Unexpected 3P permutation count: ${count}`);
    }

    // 4 players: 4! = 24 total permutations; 4 are cyclic rotations of [A,B,C,D];
    // 20 valid permutations remain across 5 distinct new clockwise orders.
    const rng4 = makeSeededRng(20260302);
    const prev4 = ['A', 'B', 'C', 'D'];
    const counts4 = new Map<string, number>();
    const trials4 = 12000;
    for (let i = 0; i < trials4; i++) {
      const next = randomizeRematchSeatingOrder(prev4, (id) => id, prev4, rng4);
      assert.equal(hasSameClockwiseSeatingOrder(prev4, next), false);
      const key = next.join(',');
      counts4.set(key, (counts4.get(key) ?? 0) + 1);
    }
    assert.equal(counts4.size, 20);
    for (const [, count] of counts4) {
      // Expected ~600 each
      assert.ok(count > 450 && count < 750, `Unexpected 4P permutation count: ${count}`);
    }
  });

  it('prevents repeating the previous clockwise seating order across consecutive rematches for 3–6 players (including degenerate constant RNG)', () => {
    const rng = makeSeededRng(99123);
    for (const count of [3, 4, 5, 6]) {
      let current = makePlayers(count, 'bots');
      for (let rematch = 0; rematch < 20; rematch++) {
        const prevIds = current.map((p) => p.id);
        const next = randomizeRematchSeatingOrder(current, (p) => p.id, prevIds, rng);
        const nextIds = next.map((p) => p.id);
        assert.equal(next.length, count);
        assert.deepEqual([...nextIds].sort(), [...prevIds].sort());
        assert.equal(
          hasSameClockwiseSeatingOrder(prevIds, nextIds),
          false,
          `Rematch ${rematch + 1} repeated clockwise order for ${count}P`
        );
        current = next;
      }

      // Degenerate constant RNG must still safely break clockwise repetition without hanging
      const prevIds = current.map((p) => p.id);
      const forced = randomizeRematchSeatingOrder(current, (p) => p.id, prevIds, () => 0);
      assert.equal(hasSameClockwiseSeatingOrder(prevIds, forced.map((p) => p.id)), false);
      assert.deepEqual(
        forced.map((p) => p.id).sort(),
        prevIds.sort()
      );
    }
  });

  it('handles 2-player rematches cleanly without looping or rejecting impossible relative-order changes', () => {
    const players = makePlayers(2, 'bots');
    const prevIds = players.map((p) => p.id);
    const rng = makeSeededRng(42);
    let keptOrder = 0;
    let swappedOrder = 0;

    for (let i = 0; i < 400; i++) {
      const next = randomizeRematchSeatingOrder(players, (p) => p.id, prevIds, rng);
      assert.equal(next.length, 2);
      assert.deepEqual(
        next.map((p) => p.id).sort(),
        [...prevIds].sort()
      );
      if (next[0].id === prevIds[0]) keptOrder++;
      else swappedOrder++;
    }

    assert.ok(keptOrder > 140 && swappedOrder > 140, `2P shuffle imbalanced: ${keptOrder}/${swappedOrder}`);
    // Even with a constant RNG, 2P returns cleanly
    const constRes = randomizeRematchSeatingOrder(players, (p) => p.id, prevIds, () => 0);
    assert.equal(constRes.length, 2);
  });

  it('does not mutate the input array in fisherYatesShuffle or randomizeRematchSeatingOrder', () => {
    const original = ['A', 'B', 'C', 'D'];
    const snapshot = [...original];
    fisherYatesShuffle(original, makeSeededRng(7));
    randomizeRematchSeatingOrder(original, (x) => x, original, makeSeededRng(8));
    assert.deepEqual(original, snapshot);
  });

  it('keeps deck shuffling independent of seating randomization, enforces Ace of Spades opening, and follows new clockwise turn order across 2–6 players', () => {
    for (const count of [2, 3, 4, 5, 6]) {
      const basePlayers = makePlayers(count, 'bots');
      const seatRng = makeSeededRng(1000 + count);
      const deckRng1 = makeSeededRng(5000 + count);
      const deckRng2 = makeSeededRng(9000 + count);

      const game1 = createInitialGameState(basePlayers, { rng: deckRng1, difficulty: 'medium' });
      const prevIds = game1.players.map((p) => p.id);

      const rematchPlayers = randomizeRematchSeatingOrder(basePlayers, (p) => p.id, prevIds, seatRng);
      const game2 = createInitialGameState(rematchPlayers, { rng: deckRng2, difficulty: 'medium' });

      if (count >= 3) {
        assert.equal(
          hasSameClockwiseSeatingOrder(
            prevIds,
            game2.players.map((p) => p.id)
          ),
          false
        );
      }

      // 52-card conservation
      const allCards = game2.players.flatMap((p) => p.hand.map((c) => c.id));
      assert.equal(allCards.length, 52);
      assert.equal(new Set(allCards).size, 52);

      // Independent deck distribution: hands differ from game 1
      const handMap1 = new Map(game1.players.map((p) => [p.id, p.hand.map((c) => c.id).join(',')]));
      const anyHandChanged = game2.players.some(
        (p) => handMap1.get(p.id) !== p.hand.map((c) => c.id).join(',')
      );
      assert.equal(anyHandChanged, true);

      // Ace of Spades holder opens the rematch
      const aceHolder = game2.players.find((p) => p.hand.some((c) => c.id === ACE_OF_SPADES_ID));
      assert.ok(aceHolder);
      assert.equal(game2.currentTurnPlayerId, aceHolder.id);

      // Playing Ace of Spades advances turn strictly clockwise in the NEW shuffled seating order
      const expectedNextId = getNextClockwiseActivePlayerId(game2.players, aceHolder.id);
      const aceIdx = game2.players.findIndex((p) => p.id === aceHolder.id);
      assert.equal(expectedNextId, game2.players[(aceIdx + 1) % count].id);

      const played = playCard(game2, aceHolder.id, ACE_OF_SPADES_ID);
      assert.equal(played.ok, true);
      if (played.ok) {
        assert.equal(played.state.currentTurnPlayerId, expectedNextId);
      }
    }
  });

  it('preserves Practice vs Bots and Pass & Play identities, custom bot characters, lobby seat-0 validity, and anchored clockwise opponents', () => {
    for (const mode of ['bots', 'pass-and-play'] as const) {
      const lobbyPlayers = makePlayers(4, mode);
      if (mode === 'bots') {
        lobbyPlayers[1] = {
          ...lobbyPlayers[1],
          name: 'Solar Knight',
          avatarId: 'solar-knight',
          botAvatarId: 'solar-knight',
        };
        lobbyPlayers[2] = {
          ...lobbyPlayers[2],
          name: 'Dark Empress',
          avatarId: 'dark-empress',
          botAvatarId: 'dark-empress',
        };
      }

      const validation = validateLocalLobbyConfig({
        mode,
        roomCode: 'LOCAL4',
        tableName: 'Local Practice',
        visibility: 'private',
        capacity: 4,
        difficulty: 'medium',
        players: lobbyPlayers,
      });
      assert.equal(validation.ok, true);
      if (!validation.ok) continue;

      const game1 = createInitialGameState(validation.config.players, {
        rng: makeSeededRng(301),
        difficulty: validation.config.difficulty,
      });
      const prevIds = game1.players.map((p) => p.id);

      const shuffled = randomizeRematchSeatingOrder(
        validation.config.players,
        (p) => p.id,
        prevIds,
        makeSeededRng(302)
      );
      const game2 = createInitialGameState(shuffled, {
        rng: makeSeededRng(303),
        difficulty: validation.config.difficulty,
      });

      // Lobby config stays untouched with human at index 0 for Back to Lobby editing
      assert.equal(validation.config.players[0].type, 'human');

      // New clockwise order differs from previous match
      assert.equal(
        hasSameClockwiseSeatingOrder(
          prevIds,
          game2.players.map((p) => p.id)
        ),
        false
      );

      // Every player's identity, name, type, and avatar are preserved 1:1
      for (const original of validation.config.players) {
        const matched = game2.players.find((p) => p.id === original.id);
        assert.ok(matched);
        assert.equal(matched.name, original.name);
        assert.equal(matched.type, original.type);
        assert.equal(matched.avatarId, original.avatarId);
        assert.equal(matched.botAvatarId, original.botAvatarId);
      }

      // Anchoring the local player at bottom yields opponents in the new clockwise order
      const anchorId = validation.config.players[0].id;
      const oldOpponents = getClockwiseOpponentsForPlayer(game1.players, (p) => p.id, anchorId).map(
        (p) => p.id
      );
      const newOpponents = getClockwiseOpponentsForPlayer(game2.players, (p) => p.id, anchorId).map(
        (p) => p.id
      );
      assert.equal(newOpponents.length, 3);
      assert.notDeepEqual(newOpponents, oldOpponents);
    }
  });
});
