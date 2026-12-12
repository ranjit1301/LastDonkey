import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  canVoluntarilyExit,
  chooseBotCard,
  chooseRandomLegalCard,
  continueAfterTrick,
  createInitialGameState,
  getLegalCards,
  makeCard,
  playCard,
  removePlayerAndRedistribute,
  resolveRemainingBotMatch,
  type Card,
  type DifficultyMode,
  type FailedTrickOutcome,
  type GameState,
  type PlayerConfig,
  type Rank,
  type SuccessfulTrickOutcome,
  type Suit,
} from '../engine/index.ts';
import { shouldPlayGameAnimations } from './gameAnimations.ts';
import { DEFAULT_SETTINGS, getBotDelayMs, getTrickAutoAdvanceMs } from './settings.ts';
import { triggerRangVapasHaptic } from './audio.ts';
import {
  BOT_PLAY_DELAY_MS,
  buildTrickEventId,
  clearActiveTrickNotification,
  DEFAULT_GAME_SPEED,
  dismissTrickNotificationByToken,
  extractFailedTrickSnapshot,
  FAILED_TRICK_EFFECT_DURATION_MS,
  FAILED_TRICK_TIMELINE_MS,
  formatTrickNotificationCopy,
  GAME_SPEED_TIMINGS,
  getFailedTrickTimelineMs,
  getReliefAnimationTimelineMs,
  getTrickDisplayDurationMs,
  INITIAL_TRICK_NOTIFICATION_STATE,
  normalizeGameSpeed,
  ONLINE_GAME_SPEED,
  ONLINE_GAME_TIMINGS,
  reconcileTrickNotification,
  shouldAcceptRoomStateUpdate,
  TRICK_FAILED_DISPLAY_MS,
  TRICK_NOTIFICATION_DURATION_MS,
  TRICK_SUCCESS_DISPLAY_MS,
  TrickFeedbackGate,
  type GameSpeed,
} from './trickLifecycle.ts';
import { RoomManager, type InternalRoom } from '../server/roomManager.ts';
import type { ClientRoomState } from '../server/roomTypes.ts';

function createSeededRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (1664525 * s + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

function card(suit: Suit, rank: Rank): Card {
  return makeCard(suit, rank);
}

function mustPlay(state: GameState, playerId: string, cardId: string): GameState {
  const res = playCard(state, playerId, cardId);
  if (!res.ok) {
    assert.fail(`playCard failed: ${res.error}`);
  }
  return res.state;
}

function assertDeckConservation(state: GameState, context: string): void {
  const seen = new Set<string>();
  let total = 0;

  for (const p of state.players) {
    for (const c of p.hand) {
      assert.equal(seen.has(c.id), false, `${context}: duplicate card ${c.id} in player ${p.id}`);
      seen.add(c.id);
      total += 1;
    }
  }
  if (state.phase === 'playing') {
    for (const tp of state.currentTrick.plays) {
      assert.equal(seen.has(tp.card.id), false, `${context}: duplicate card ${tp.card.id} on table`);
      seen.add(tp.card.id);
      total += 1;
    }
  }
  for (const c of state.removedCards) {
    assert.equal(seen.has(c.id), false, `${context}: duplicate card ${c.id} in removedCards`);
    seen.add(c.id);
    total += 1;
  }

  assert.equal(total, 52, `${context}: total cards across hands + active trick + removed must equal 52`);
}

function makeFailedOutcome(
  trickNumber: number,
  ledSuit: Suit,
  cutterId: string,
  cuttingCard: Card,
  collectorId: string,
  otherPlays: Array<{ playerId: string; card: Card }>
): FailedTrickOutcome {
  const plays = [
    ...otherPlays.map((p, idx) => ({ playerId: p.playerId, card: p.card, order: idx + 1 })),
    { playerId: cutterId, card: cuttingCard, order: otherPlays.length + 1 },
  ];
  return {
    type: 'failed',
    trickNumber,
    ledSuit,
    plays,
    offSuitPlay: plays[plays.length - 1],
    collectorId,
    collectedCards: plays.map((p) => p.card),
    newlyFinishedIds: [],
    nextLeaderId: collectorId,
  };
}

function makeSuccessOutcome(
  trickNumber: number,
  ledSuit: Suit,
  winnerId: string,
  playsInput: Array<{ playerId: string; card: Card }>,
  newlyFinishedIds: string[] = []
): SuccessfulTrickOutcome {
  const plays = playsInput.map((p, idx) => ({ playerId: p.playerId, card: p.card, order: idx + 1 }));
  return {
    type: 'success',
    trickNumber,
    ledSuit,
    plays,
    highestPlay: plays[0],
    removedCards: plays.map((p) => p.card),
    newlyFinishedIds,
    nextLeaderId: winnerId,
  };
}

describe('Trick Notification Lifecycle & Stuck Banner Root-Cause Guards', () => {
  test('centralized game speed timings match Fast, Normal (default), and Relaxed specifications', () => {
    assert.equal(DEFAULT_GAME_SPEED, 'normal');
    assert.equal(DEFAULT_SETTINGS.gameSpeed, 'normal');
    assert.equal(ONLINE_GAME_SPEED, 'normal');

    // Fast: 400ms bot, 850ms success, 1500ms failed
    assert.deepEqual(GAME_SPEED_TIMINGS.fast, {
      botDelayMs: 400,
      trickSuccessMs: 850,
      trickFailedMs: 1500,
    });
    assert.equal(getBotDelayMs('fast'), 400);
    assert.equal(getTrickAutoAdvanceMs('fast', false), 850);
    assert.equal(getTrickAutoAdvanceMs('fast', true), 1500);
    assert.equal(getTrickDisplayDurationMs(false, 'fast'), 850);
    assert.equal(getTrickDisplayDurationMs(true, 'fast'), 1500);

    // Normal (default & online): 750ms bot, 1350ms success, 2500ms failed
    assert.deepEqual(GAME_SPEED_TIMINGS.normal, {
      botDelayMs: 750,
      trickSuccessMs: 1350,
      trickFailedMs: 2500,
    });
    assert.deepEqual(ONLINE_GAME_TIMINGS, GAME_SPEED_TIMINGS.normal);
    assert.equal(BOT_PLAY_DELAY_MS, 750);
    assert.equal(TRICK_SUCCESS_DISPLAY_MS, 1350);
    assert.equal(TRICK_FAILED_DISPLAY_MS, 2500);
    assert.equal(TRICK_NOTIFICATION_DURATION_MS, 1350);
    assert.equal(FAILED_TRICK_EFFECT_DURATION_MS, 2500);
    assert.equal(getBotDelayMs('normal'), 750);
    assert.equal(getTrickAutoAdvanceMs('normal', false), 1350);
    assert.equal(getTrickAutoAdvanceMs('normal', true), 2500);
    assert.equal(getTrickDisplayDurationMs(false, 'normal'), 1350);
    assert.equal(getTrickDisplayDurationMs(true, 'normal'), 2500);

    // Relaxed: 1100ms bot, 2100ms success, 3500ms failed
    assert.deepEqual(GAME_SPEED_TIMINGS.relaxed, {
      botDelayMs: 1100,
      trickSuccessMs: 2100,
      trickFailedMs: 3500,
    });
    assert.equal(getBotDelayMs('relaxed'), 1100);
    assert.equal(getTrickAutoAdvanceMs('relaxed', false), 2100);
    assert.equal(getTrickAutoAdvanceMs('relaxed', true), 3500);
    assert.equal(getTrickDisplayDurationMs(false, 'relaxed'), 2100);
    assert.equal(getTrickDisplayDurationMs(true, 'relaxed'), 3500);

    // Untrusted/unknown speed normalizes safely to default 'normal'
    assert.equal(normalizeGameSpeed(undefined), 'normal');
    assert.equal(normalizeGameSpeed('turbo'), 'normal');
    assert.equal(normalizeGameSpeed('fast'), 'fast');
    assert.equal(normalizeGameSpeed('relaxed'), 'relaxed');
  });

  test('activates notification for failed & successful tricks with unique gameId+trickId and auto-dismisses by matching token', () => {
    const failedOutcome = makeFailedOutcome(
      14,
      'clubs',
      'p-chotu',
      card('hearts', 10),
      'p-swathi',
      [
        { playerId: 'p-swathi', card: card('clubs', 14) },
        { playerId: 'p-gappu', card: card('clubs', 7) },
      ]
    );

    const r1 = reconcileTrickNotification(INITIAL_TRICK_NOTIFICATION_STATE, {
      gameId: 'match-6p-1',
      gameState: {
        phase: 'trick_result',
        currentTrick: {
          trickNumber: 14,
          ledSuit: 'clubs',
          plays: failedOutcome.plays,
          expectedPlayerIds: ['p-swathi', 'p-gappu', 'p-chotu'],
        },
        lastOutcome: failedOutcome,
      },
      nowMs: 1000,
    });

    assert.equal(r1.activatedNewNotification, true);
    assert.ok(r1.state.active);
    assert.equal(r1.state.active.gameId, 'match-6p-1');
    assert.equal(r1.state.active.trickNumber, 14);
    assert.equal(r1.state.active.durationMs, TRICK_FAILED_DISPLAY_MS);
    assert.equal(r1.state.active.durationMs, 2500);
    assert.equal(r1.state.active.trickId, buildTrickEventId('match-6p-1', failedOutcome));

    // Re-render / duplicate snapshot for same trickId must NOT reactivate or reset timer
    const rDup = reconcileTrickNotification(r1.state, {
      gameId: 'match-6p-1',
      gameState: {
        phase: 'trick_result',
        currentTrick: {
          trickNumber: 14,
          ledSuit: 'clubs',
          plays: failedOutcome.plays,
          expectedPlayerIds: ['p-swathi', 'p-gappu', 'p-chotu'],
        },
        lastOutcome: failedOutcome,
      },
      nowMs: 1400,
    });
    assert.equal(rDup.activatedNewNotification, false);
    assert.equal(rDup.state.active?.token, r1.state.active.token);

    // Firing timer with matching token dismisses notification cleanly
    const dismissed = dismissTrickNotificationByToken(r1.state, r1.state.active.token);
    assert.equal(dismissed.active, null);

    // Delayed duplicate of already-dismissed trick 14 MUST NOT resurrect it
    const rLate = reconcileTrickNotification(dismissed, {
      gameId: 'match-6p-1',
      gameState: {
        phase: 'trick_result',
        currentTrick: {
          trickNumber: 14,
          ledSuit: 'clubs',
          plays: failedOutcome.plays,
          expectedPlayerIds: ['p-swathi', 'p-gappu', 'p-chotu'],
        },
        lastOutcome: failedOutcome,
      },
      nowMs: 4200,
    });
    assert.equal(rLate.activatedNewNotification, false);
    assert.equal(rLate.state.active, null);
  });

  test('IMMEDIATELY removes previous Trick 14 notification the instant Trick 15 starts (fixes observed 6-player stuck banner bug)', () => {
    const trick14Failed = makeFailedOutcome(
      14,
      'clubs',
      'p-chotu',
      card('spades', 9),
      'p-swathi',
      [
        { playerId: 'p-swathi', card: card('clubs', 13) },
        { playerId: 'p-gappu', card: card('clubs', 4) },
      ]
    );

    const r14 = reconcileTrickNotification(INITIAL_TRICK_NOTIFICATION_STATE, {
      gameId: 'match-6p-bug',
      gameState: {
        phase: 'trick_result',
        currentTrick: {
          trickNumber: 14,
          ledSuit: 'clubs',
          plays: trick14Failed.plays,
          expectedPlayerIds: ['p-swathi', 'p-gappu', 'p-chotu'],
        },
        lastOutcome: trick14Failed,
      },
      nowMs: 1000,
    });
    assert.ok(r14.state.active);

    // Trick 15 starts with Gappu leading Diamonds BEFORE 2.5s elapsed (only 900ms later)
    const r15Start = reconcileTrickNotification(r14.state, {
      gameId: 'match-6p-bug',
      gameState: {
        phase: 'playing',
        currentTrick: {
          trickNumber: 15,
          ledSuit: 'diamonds',
          plays: [{ playerId: 'p-gappu', card: card('diamonds', 6), order: 1 }],
          expectedPlayerIds: ['p-gappu', 'p-swathi', 'p-chotu'],
        },
        lastOutcome: trick14Failed, // engine still holds lastOutcome from trick 14!
      },
      nowMs: 1900,
    });

    assert.equal(r15Start.clearedPreviousNotification, true);
    assert.equal(r15Start.activatedNewNotification, false);
    assert.equal(r15Start.state.active, null);

    // Even if a delayed network packet for Trick 14 trick_result arrives AFTER Trick 15 started, it MUST be ignored
    const rDelayed14 = reconcileTrickNotification(r15Start.state, {
      gameId: 'match-6p-bug',
      gameState: {
        phase: 'trick_result',
        currentTrick: {
          trickNumber: 14,
          ledSuit: 'clubs',
          plays: trick14Failed.plays,
          expectedPlayerIds: ['p-swathi', 'p-gappu', 'p-chotu'],
        },
        lastOutcome: trick14Failed,
      },
      nowMs: 2100,
    });
    assert.equal(rDelayed14.activatedNewNotification, false);
    assert.equal(rDelayed14.state.active, null);
  });

  test('old notification timer firing late CANNOT accidentally dismiss a newer notification', () => {
    const t1 = makeFailedOutcome(1, 'spades', 'p2', card('hearts', 5), 'p1', [
      { playerId: 'p1', card: card('spades', 14) },
    ]);
    const t2 = makeSuccessOutcome(2, 'hearts', 'p1', [
      { playerId: 'p1', card: card('hearts', 12) },
      { playerId: 'p2', card: card('hearts', 4) },
    ]);

    const s1 = reconcileTrickNotification(INITIAL_TRICK_NOTIFICATION_STATE, {
      gameId: 'game-token-test',
      gameState: {
        phase: 'trick_result',
        currentTrick: {
          trickNumber: 1,
          ledSuit: 'spades',
          plays: t1.plays,
          expectedPlayerIds: ['p1', 'p2'],
        },
        lastOutcome: t1,
      },
      nowMs: 1000,
    });
    const oldToken = s1.state.active!.token;

    // Rapid bot trick 2 resolves immediately -> activates newer notification with a newer token
    const s2 = reconcileTrickNotification(s1.state, {
      gameId: 'game-token-test',
      gameState: {
        phase: 'trick_result',
        currentTrick: {
          trickNumber: 2,
          ledSuit: 'hearts',
          plays: t2.plays,
          expectedPlayerIds: ['p1', 'p2'],
        },
        lastOutcome: t2,
      },
      nowMs: 1600,
    });
    assert.equal(s2.activatedNewNotification, true);
    assert.equal(s2.clearedPreviousNotification, true);
    const newToken = s2.state.active!.token;
    assert.notEqual(newToken, oldToken);

    // Old timer from Trick 1 fires late -> MUST NOT dismiss Trick 2's notification
    const afterStaleTimer = dismissTrickNotificationByToken(s2.state, oldToken);
    assert.ok(afterStaleTimer.active);
    assert.equal(afterStaleTimer.active.trickNumber, 2);
    assert.equal(afterStaleTimer.active.token, newToken);

    // New timer fires -> dismisses Trick 2's notification
    const afterNewTimer = dismissTrickNotificationByToken(afterStaleTimer, newToken);
    assert.equal(afterNewTimer.active, null);
  });

  test('resets transient notification state cleanly on game restart, room exit, game completion, manual continue, and reconnect', () => {
    const t1 = makeFailedOutcome(1, 'spades', 'p2', card('diamonds', 3), 'p1', [
      { playerId: 'p1', card: card('spades', 14) },
    ]);

    const active = reconcileTrickNotification(INITIAL_TRICK_NOTIFICATION_STATE, {
      gameId: 'match-A',
      gameState: {
        phase: 'trick_result',
        currentTrick: {
          trickNumber: 1,
          ledSuit: 'spades',
          plays: t1.plays,
          expectedPlayerIds: ['p1', 'p2'],
        },
        lastOutcome: t1,
      },
      nowMs: 1000,
    });
    assert.ok(active.state.active);

    // 1. Game completion clears active notification
    const onFinished = reconcileTrickNotification(active.state, {
      gameId: 'match-A',
      gameState: {
        phase: 'finished',
        currentTrick: {
          trickNumber: 1,
          ledSuit: 'spades',
          plays: [],
          expectedPlayerIds: [],
        },
        lastOutcome: t1,
      },
    });
    assert.equal(onFinished.state.active, null);
    assert.equal(onFinished.clearedPreviousNotification, true);

    // 2. Room exit (null gameId/gameState) resets completely
    const onExit = reconcileTrickNotification(active.state, {
      gameId: null,
      gameState: null,
    });
    assert.equal(onExit.state.active, null);
    assert.equal(onExit.state.gameId, null);
    assert.equal(onExit.state.seenTrickIds.length, 0);

    // 3. Game restart / rematch (new gameId 'match-B') clears old notification and allows Trick 1 of new game
    const onRestart = reconcileTrickNotification(active.state, {
      gameId: 'match-B',
      gameState: {
        phase: 'trick_result',
        currentTrick: {
          trickNumber: 1,
          ledSuit: 'spades',
          plays: t1.plays,
          expectedPlayerIds: ['p1', 'p2'],
        },
        lastOutcome: t1,
      },
    });
    assert.equal(onRestart.activatedNewNotification, true);
    assert.equal(onRestart.clearedPreviousNotification, true);
    assert.equal(onRestart.state.active?.gameId, 'match-B');

    // 4. Manual clear helper works cleanly
    const manualCleared = clearActiveTrickNotification(onRestart.state);
    assert.equal(manualCleared.active, null);

    // 5. Reconnect (suppressReplay: true) marks outcome as seen without displaying stale banner
    const onReconnect = reconcileTrickNotification(INITIAL_TRICK_NOTIFICATION_STATE, {
      gameId: 'match-C',
      gameState: {
        phase: 'trick_result',
        currentTrick: {
          trickNumber: 8,
          ledSuit: 'spades',
          plays: t1.plays,
          expectedPlayerIds: ['p1', 'p2'],
        },
        lastOutcome: { ...t1, trickNumber: 8 },
      },
      suppressReplay: true,
    });
    assert.equal(onReconnect.activatedNewNotification, false);
    assert.equal(onReconnect.state.active, null);
    assert.equal(onReconnect.state.highestTrickNumberSeen, 8);
  });
});

describe('Authoritative Cutter, Collector, Snapshot & Copy Formatting', () => {
  test('extractFailedTrickSnapshot derives cutter, cutting card, collector, and immutable card snapshot strictly from FailedTrickOutcome', () => {
    const players = [
      { id: 'human-1', name: 'Swathi' },
      { id: 'bot-2', name: 'Chotu Chaiwala' },
      { id: 'bot-3', name: 'Gappu' },
    ];
    const outcome = makeFailedOutcome(
      5,
      'clubs',
      'bot-2',
      card('hearts', 10),
      'human-1',
      [
        { playerId: 'human-1', card: card('clubs', 14) },
        { playerId: 'bot-3', card: card('clubs', 6) },
      ]
    );

    const snapshot = extractFailedTrickSnapshot('game-snap', outcome, players);
    assert.equal(snapshot.cutterId, 'bot-2');
    assert.equal(snapshot.cutterName, 'Chotu Chaiwala');
    assert.equal(snapshot.collectorId, 'human-1');
    assert.equal(snapshot.collectorName, 'Swathi');
    assert.equal(snapshot.cuttingCard.id, 'hearts-10');
    assert.equal(snapshot.collectedCount, 3);
    assert.equal(snapshot.plays.length, 3);

    // Mutating snapshot card must not mutate the underlying outcome
    snapshot.plays[0].card.rank = 2;
    assert.equal(outcome.plays[0].card.rank, 14);
  });

  test('formatTrickNotificationCopy produces exact concise copy for failed and successful tricks', () => {
    const players = [
      { id: 'p1', name: 'Swathi' },
      { id: 'p2', name: 'Chotu' },
    ];
    const failedPlural = makeFailedOutcome(3, 'clubs', 'p2', card('hearts', 10), 'p1', [
      { playerId: 'p1', card: card('clubs', 12) },
    ]);
    const copyFailed = formatTrickNotificationCopy(failedPlural, players);
    assert.equal(copyFailed.isFailed, true);
    assert.equal(copyFailed.title, 'RANG VAPAS!');
    assert.equal(copyFailed.cutterName, 'Chotu');
    assert.equal(copyFailed.cuttingCard?.id, 'hearts-10');
    assert.equal(copyFailed.collectorName, 'Swathi');
    assert.equal(copyFailed.secondaryLine, 'Swathi collects 2 cards.');

    const successCopy = formatTrickNotificationCopy(
      makeSuccessOutcome(4, 'diamonds', 'p1', [
        { playerId: 'p1', card: card('diamonds', 14) },
        { playerId: 'p2', card: card('diamonds', 9) },
      ]),
      players
    );
    assert.equal(successCopy.isFailed, false);
    assert.equal(successCopy.title, 'Successful Trick');
    assert.equal(successCopy.primaryLine, '2 cards discarded.');
    assert.equal(successCopy.secondaryLine, null);
  });

  test('supports consecutive failed tricks, failed->success, cutter finishing on cutting card, and simultaneous finishes', () => {
    const baseConfigs: PlayerConfig[] = [
      { id: 'p1', name: 'Alice', type: 'human', avatarColor: '#f00' },
      { id: 'p2', name: 'Bob', type: 'bot', avatarColor: '#0f0' },
      { id: 'p3', name: 'Chotu', type: 'bot', avatarColor: '#00f' },
    ];
    const base = createInitialGameState(baseConfigs, { rng: createSeededRng(101) });

    // Craft deterministic state where p2 cuts on their LAST card (finishing safe on cutting card)
    const keepIds = new Set(['spades-14', 'hearts-4', 'diamonds-9', 'spades-7', 'hearts-10']);
    const customState: GameState = {
      ...base,
      phase: 'playing',
      isFirstTurnOfGame: false,
      currentTurnPlayerId: 'p1',
      currentTrick: {
        trickNumber: 5,
        ledSuit: null,
        plays: [],
        expectedPlayerIds: ['p1', 'p2', 'p3'],
      },
      players: [
        {
          ...base.players[0],
          hand: [card('spades', 14), card('hearts', 4)],
          finished: false,
          finishOrder: null,
        },
        {
          ...base.players[1],
          hand: [card('diamonds', 9)], // no spades -> cuts on final card and finishes safe!
          finished: false,
          finishOrder: null,
        },
        {
          ...base.players[2],
          hand: [card('spades', 7), card('hearts', 10)],
          finished: false,
          finishOrder: null,
        },
      ],
      removedCards: base.players.flatMap((p) => p.hand).filter((c) => !keepIds.has(c.id)),
    };

    const afterP1 = mustPlay(customState, 'p1', 'spades-14');
    const afterP2Cut = mustPlay(afterP1, 'p2', 'diamonds-9');

    assert.equal(afterP2Cut.phase, 'trick_result');
    assert.equal(afterP2Cut.lastOutcome?.type, 'failed');
    if (afterP2Cut.lastOutcome?.type === 'failed') {
      assert.equal(afterP2Cut.lastOutcome.offSuitPlay.playerId, 'p2');
      assert.equal(afterP2Cut.lastOutcome.collectorId, 'p1');
      assert.deepEqual(afterP2Cut.lastOutcome.newlyFinishedIds, ['p2']);
    }
    assert.equal(afterP2Cut.players.find((p) => p.id === 'p2')?.finished, true);
    assert.equal(afterP2Cut.players.find((p) => p.id === 'p1')?.hand.length, 3);
    assertDeckConservation(afterP2Cut, 'cutter finishes on cutting card');

    // Notification lifecycle transitions: Failed (T5) -> Playing (T6 clears immediately) -> Failed (T6) -> Playing (T7 clears) -> Success (T7)
    let notifState = INITIAL_TRICK_NOTIFICATION_STATE;
    const r5 = reconcileTrickNotification(notifState, {
      gameId: 'edge-game',
      gameState: afterP2Cut,
    });
    assert.equal(r5.activatedNewNotification, true);
    assert.equal(r5.state.active?.outcome.type, 'failed');
    notifState = r5.state;

    const nextTrick6 = continueAfterTrick(afterP2Cut);
    const r6Playing = reconcileTrickNotification(notifState, {
      gameId: 'edge-game',
      gameState: nextTrick6,
    });
    assert.equal(r6Playing.clearedPreviousNotification, true);
    assert.equal(r6Playing.state.active, null);
    notifState = r6Playing.state;

    // Next trick (T6): p1 leads diamonds-9, p3 has no diamonds -> cuts with spades-7 -> consecutive failed trick!
    const t6a = mustPlay(nextTrick6, 'p1', 'diamonds-9');
    const t6b = mustPlay(t6a, 'p3', 'spades-7');
    assert.equal(t6b.phase, 'trick_result');
    assert.equal(t6b.lastOutcome?.type, 'failed');
    assertDeckConservation(t6b, 'consecutive failed trick');

    const r6Failed = reconcileTrickNotification(notifState, {
      gameId: 'edge-game',
      gameState: t6b,
    });
    assert.equal(r6Failed.activatedNewNotification, true);
    assert.notEqual(r6Failed.state.active?.trickId, r5.state.active?.trickId);
    notifState = r6Failed.state;

    // Next trick (T7): p1 leads hearts-4, p3 follows hearts-10 -> Failed -> Successful trick!
    const nextTrick7 = continueAfterTrick(t6b);
    const r7Playing = reconcileTrickNotification(notifState, {
      gameId: 'edge-game',
      gameState: nextTrick7,
    });
    assert.equal(r7Playing.state.active, null);
    notifState = r7Playing.state;

    const t7a = mustPlay(nextTrick7, 'p1', 'hearts-4');
    const t7b = mustPlay(t7a, 'p3', 'hearts-10');
    assert.equal(t7b.phase, 'finished'); // p3 finished safe, p1 is Last Donkey!
    assert.equal(t7b.lastOutcome?.type, 'success');
    assertDeckConservation(t7b, 'failed->successful match finish');
  });

  test('handles simultaneous finishes on a successful trick without corrupting notifications or rankings', () => {
    const base = createInitialGameState(
      [
        { id: 'p1', name: 'A', type: 'human', avatarColor: '#f00' },
        { id: 'p2', name: 'B', type: 'bot', avatarColor: '#0f0' },
        { id: 'p3', name: 'C', type: 'bot', avatarColor: '#00f' },
      ],
      { rng: createSeededRng(202) }
    );

    const keepIds = new Set(['hearts-14', 'hearts-9', 'hearts-4', 'clubs-2']);
    const state: GameState = {
      ...base,
      phase: 'playing',
      isFirstTurnOfGame: false,
      currentTurnPlayerId: 'p1',
      currentTrick: {
        trickNumber: 10,
        ledSuit: null,
        plays: [],
        expectedPlayerIds: ['p1', 'p2', 'p3'],
      },
      players: [
        { ...base.players[0], hand: [card('hearts', 14)] },
        { ...base.players[1], hand: [card('hearts', 9)] },
        { ...base.players[2], hand: [card('hearts', 4), card('clubs', 2)] },
      ],
      removedCards: base.players.flatMap((p) => p.hand).filter((c) => !keepIds.has(c.id)),
    };

    const s1 = mustPlay(state, 'p1', 'hearts-14');
    const s2 = mustPlay(s1, 'p2', 'hearts-9');
    const s3 = mustPlay(s2, 'p3', 'hearts-4');

    assert.equal(s3.phase, 'finished');
    assert.equal(s3.lastOutcome?.type, 'success');
    assert.deepEqual(s3.lastOutcome?.newlyFinishedIds, ['p1', 'p2']);
    assert.equal(s3.donkeyPlayerId, 'p3');
    assertDeckConservation(s3, 'simultaneous finishes');
  });
});

describe('2P, 3P, 4P, 5P, and 6P Full Match Lifecycle & Card Ownership Invariants', () => {
  for (const playerCount of [2, 3, 4, 5, 6]) {
    test(`${playerCount}-player full game preserves 52-card invariants, exact failed-trick snapshots, and zero stuck notifications`, () => {
      const configs: PlayerConfig[] = Array.from({ length: playerCount }, (_, idx) => ({
        id: `p${idx + 1}`,
        name: idx === 0 ? 'LocalPlayer' : `Bot ${idx + 1}`,
        type: idx === 0 ? 'human' : 'bot',
        avatarColor: '#446688',
      }));

      const rng = createSeededRng(1000 + playerCount * 77);
      let state = createInitialGameState(configs, { rng });
      let notifState = INITIAL_TRICK_NOTIFICATION_STATE;
      const feedbackGate = new TrickFeedbackGate();
      const gameId = `full-match-${playerCount}p`;
      let safetySteps = 0;
      let failedCount = 0;
      let successCount = 0;
      let reachedFinalTwo = false;

      while (state.phase !== 'finished' && safetySteps < 1500) {
        safetySteps += 1;

        if (state.phase === 'playing') {
          const activeCount = state.players.filter((p) => !p.finished && !p.removed).length;
          if (playerCount === 6 && activeCount === 2) {
            reachedFinalTwo = true;
          }

          // Reconciling in playing phase MUST leave zero active trick notification
          const playingCheck = reconcileTrickNotification(notifState, {
            gameId,
            gameState: state,
          });
          assert.equal(
            playingCheck.state.active,
            null,
            `${playerCount}P Trick ${state.currentTrick.trickNumber}: notification must be cleared during playing`
          );
          notifState = playingCheck.state;

          const turnId = state.currentTurnPlayerId;
          assert.ok(turnId, 'active player must exist in playing phase');
          const legal = getLegalCards(state, turnId);
          assert.ok(legal.length > 0, 'active player must have at least one legal card');

          const chosen = chooseBotCard(state, turnId) ?? chooseRandomLegalCard(state, turnId);
          assert.ok(chosen, 'card selection must never stall');
          state = mustPlay(state, turnId, chosen.id);
          assertDeckConservation(state, `${playerCount}P step ${safetySteps}`);
        } else if (state.phase === 'trick_result') {
          const outcome = state.lastOutcome;
          assert.ok(outcome, 'trick_result must have lastOutcome');

          const notifRes = reconcileTrickNotification(notifState, {
            gameId,
            gameState: state,
          });
          assert.equal(notifRes.activatedNewNotification, true);
          assert.ok(notifRes.state.active);
          notifState = notifRes.state;

          const trickId = buildTrickEventId(gameId, outcome);
          assert.equal(feedbackGate.consume(gameId, trickId), true);
          assert.equal(feedbackGate.consume(gameId, trickId), false); // never duplicates

          if (outcome.type === 'failed') {
            failedCount += 1;
            const snapshot = extractFailedTrickSnapshot(gameId, outcome, state.players);
            assert.equal(snapshot.collectedCount, outcome.plays.length);
            const collector = state.players.find((p) => p.id === snapshot.collectorId);
            assert.ok(collector);
            const collectorHandIds = new Set(collector.hand.map((c) => c.id));
            for (const play of snapshot.plays) {
              assert.equal(
                collectorHandIds.has(play.card.id),
                true,
                `${playerCount}P Trick ${outcome.trickNumber}: collector must hold collected card ${play.card.id}`
              );
            }
          } else {
            successCount += 1;
          }

          state = continueAfterTrick(state);
          assertDeckConservation(state, `${playerCount}P after advance ${safetySteps}`);

          // Advancing to next trick MUST immediately dismiss the prior trick notification
          const afterAdvanceNotif = reconcileTrickNotification(notifState, {
            gameId,
            gameState: state,
          });
          assert.equal(afterAdvanceNotif.state.active, null);
          assert.equal(afterAdvanceNotif.clearedPreviousNotification, true);
          notifState = afterAdvanceNotif.state;
        }
      }

      assert.equal(state.phase, 'finished', `${playerCount}P match must finish cleanly without stall`);
      assert.ok(state.donkeyPlayerId, `${playerCount}P match must determine a Donkey`);
      assert.ok(failedCount + successCount > 0, `${playerCount}P match must resolve tricks`);
      if (playerCount === 6) {
        assert.equal(reachedFinalTwo, true, '6P match must cleanly progress down to final 2 active players');
      }

      const finalNotif = reconcileTrickNotification(notifState, {
        gameId,
        gameState: state,
      });
      assert.equal(finalNotif.state.active, null);
    });
  }
});

describe('Multiplayer Sync, Out-of-Order Rejection & Server Timer Cleanup', () => {
  test('shouldAcceptRoomStateUpdate rejects stale, out-of-order, and duplicate packets while accepting newer versions and reconnects', () => {
    const baseRoom = {
      roomCode: 'SYNC01',
      matchId: 'match-1',
      stateVersion: 10,
      status: 'playing',
      gameState: {
        phase: 'playing',
        currentTrick: { trickNumber: 15, ledSuit: 'diamonds', plays: [], expectedPlayerIds: [] },
      },
    } as unknown as ClientRoomState;

    // Delayed packet from stateVersion 9 (Trick 14 trick_result) -> REJECTED
    assert.equal(
      shouldAcceptRoomStateUpdate(baseRoom, { ...baseRoom, stateVersion: 9 }),
      false
    );

    // Exact duplicate stateVersion 10 (non-reconnect) -> REJECTED
    assert.equal(
      shouldAcceptRoomStateUpdate(baseRoom, { ...baseRoom, stateVersion: 10 }),
      false
    );

    // Explicit reconnect snapshot with same stateVersion 10 -> ACCEPTED
    assert.equal(
      shouldAcceptRoomStateUpdate(
        baseRoom,
        { ...baseRoom, stateVersion: 10 },
        { isReconnectSnapshot: true }
      ),
      true
    );

    // Newer stateVersion 11 -> ACCEPTED
    assert.equal(
      shouldAcceptRoomStateUpdate(baseRoom, { ...baseRoom, stateVersion: 11 }),
      true
    );

    // Fallback check when stateVersion is absent: never regress Trick 15 back to Trick 14 within same matchId
    const legacyCur = {
      roomCode: 'SYNC01',
      matchId: 'match-1',
      gameState: {
        phase: 'playing',
        currentTrick: { trickNumber: 15, ledSuit: 'diamonds', plays: [], expectedPlayerIds: [] },
      },
    } as unknown as ClientRoomState;
    const legacyStale = {
      roomCode: 'SYNC01',
      matchId: 'match-1',
      gameState: {
        phase: 'trick_result',
        currentTrick: { trickNumber: 14, ledSuit: 'clubs', plays: [], expectedPlayerIds: [] },
      },
    } as unknown as ClientRoomState;
    assert.equal(shouldAcceptRoomStateUpdate(legacyCur, legacyStale), false);
  });

  test('RoomManager emits monotonic stateVersion across 6-player gameplay and cleans up timers on voluntary exit', () => {
    const versions: number[] = [];
    const manager = new RoomManager(
      {
        onRoomUpdated: (room: InternalRoom) => {
          versions.push(room.stateVersion);
        },
        onNotification: () => {},
        onRoomClosed: () => {},
        onPlayerKicked: () => {},
      },
      {
        botDelayMs: 60_000,
        trickSuccessDelayMs: 60_000,
        trickFailDelayMs: 60_000,
        cleanupIntervalMs: 0,
      }
    );

    try {
      const created = manager.createRoom({
        playerName: 'Swathi',
        capacity: 6,
        visibility: 'private',
        turnTimerSeconds: 30,
      });
      assert.equal(created.ok, true);
      if (!created.ok) return;

      const roomCode = created.room.roomCode;
      for (let i = 0; i < 5; i += 1) {
        const added = manager.addBot(roomCode, created.playerId);
        assert.equal(added.ok, true);
      }
      const started = manager.startGame(roomCode, created.playerId);
      assert.equal(started.ok, true);

      const clientViewStart = manager.buildClientView(created.room, created.playerId);
      const vStart = clientViewStart.stateVersion ?? 0;
      assert.ok(vStart >= 2, 'stateVersion must increment monotonically on lobby/start');

      // Reconnecting client gets authoritative stateVersion and does not regress
      const reconnected = manager.reconnectPlayer(roomCode, created.sessionToken);
      assert.equal(reconnected.ok, true);
      if (!reconnected.ok) return;
      const clientViewReconnect = manager.buildClientView(reconnected.room, created.playerId);
      assert.ok((clientViewReconnect.stateVersion ?? 0) >= vStart);

      // Verify stateVersions emitted to broadcast listeners are monotonically non-decreasing
      let prevV = 0;
      for (const curV of versions) {
        assert.ok(curV >= prevV, `stateVersion must never decrease (${curV} < ${prevV})`);
        prevV = curV;
      }

      // Voluntary exit between tricks (0 cards played) cleans up timers without throwing or hanging
      const exitRes = manager.voluntaryExitInGame(roomCode, created.playerId);
      assert.equal(exitRes.ok, true);
    } finally {
      manager.disposeAll();
    }
  });
});

describe('Settings, Sound/Haptic Deduplication & Reduced-Motion Guards', () => {
  test('vibrationEnabled defaults to true and TrickFeedbackGate deduplicates & suppresses reconnect replays', () => {
    assert.equal(DEFAULT_SETTINGS.vibrationEnabled, true);
    assert.equal(shouldPlayGameAnimations(false, false), false);
    assert.equal(shouldPlayGameAnimations(true, true), false);
    assert.equal(shouldPlayGameAnimations(true, false), true);

    // Safe haptic call when disabled or unsupported in Node environment
    assert.equal(triggerRangVapasHaptic(false), false);
    assert.equal(triggerRangVapasHaptic(true), false);

    const gate = new TrickFeedbackGate();
    // Live first observation plays once
    assert.equal(gate.consume('g1', 'g1:trick:3:failed'), true);
    // Duplicate re-render / packet suppressed
    assert.equal(gate.consume('g1', 'g1:trick:3:failed'), false);
    // Reconnect snapshot marks seen without playing
    assert.equal(gate.consume('g1', 'g1:trick:4:failed', true), false);
    // Subsequent live render of same reconnected trick still suppressed
    assert.equal(gate.consume('g1', 'g1:trick:4:failed', false), false);
    // New match resets gate cleanly
    assert.equal(gate.consume('g2', 'g2:trick:1:failed', false), true);
  });
});

describe('Targeted Audit Regressions (Items 1–7)', () => {
  test('Item 1 & 6: all three speed modes scale failed & relief animation timelines strictly within resolution durations', () => {
    const speeds: GameSpeed[] = ['fast', 'normal', 'relaxed'];

    for (const speed of speeds) {
      const successMs = getTrickAutoAdvanceMs(speed, false);
      const failedMs = getTrickAutoAdvanceMs(speed, true);
      const failedTimeline = getFailedTrickTimelineMs(failedMs);
      const reliefTimeline = getReliefAnimationTimelineMs(successMs);

      assert.ok(
        failedTimeline.cutHighlightEnd > 0 &&
          failedTimeline.cutHighlightEnd < failedTimeline.flightEnd &&
          failedTimeline.flightEnd < failedTimeline.effectEnd &&
          failedTimeline.effectEnd <= failedMs,
        `${speed}: failed trick timeline must finish within ${failedMs}ms`
      );

      assert.ok(
        reliefTimeline.frame1ExhaleMs < reliefTimeline.frame2SmileMs &&
          reliefTimeline.frame2SmileMs < reliefTimeline.frame3SettleMs &&
          reliefTimeline.frame3SettleMs < reliefTimeline.totalDurationMs &&
          reliefTimeline.totalDurationMs <= successMs,
        `${speed}: relief animation timeline must finish within ${successMs}ms`
      );
    }

    assert.equal(FAILED_TRICK_TIMELINE_MS.effectEnd, GAME_SPEED_TIMINGS.normal.trickFailedMs);
  });

  test('Item 2: autoAdvanceTricks defaults to true and duplicate continueAfterTrick calls are strict no-ops', () => {
    assert.equal(DEFAULT_SETTINGS.autoAdvanceTricks, true);

    const configs: PlayerConfig[] = [
      { id: 'p1', name: 'Alice', type: 'human', avatarColor: '#f00' },
      { id: 'p2', name: 'Bob', type: 'bot', avatarColor: '#0f0' },
    ];
    const base = createInitialGameState(configs, { rng: createSeededRng(77) });
    const keepIds = new Set(['spades-14', 'hearts-5', 'clubs-8', 'diamonds-9']);
    let state: GameState = {
      ...base,
      phase: 'playing',
      isFirstTurnOfGame: false,
      currentTurnPlayerId: 'p1',
      currentTrick: {
        trickNumber: 2,
        ledSuit: null,
        plays: [],
        expectedPlayerIds: ['p1', 'p2'],
      },
      players: [
        { ...base.players[0], hand: [card('spades', 14), card('clubs', 8)] },
        { ...base.players[1], hand: [card('hearts', 5), card('diamonds', 9)] },
      ],
      removedCards: base.players.flatMap((p) => p.hand).filter((c) => !keepIds.has(c.id)),
    };

    state = mustPlay(state, 'p1', 'spades-14');
    state = mustPlay(state, 'p2', 'hearts-5');
    assert.equal(state.phase, 'trick_result');

    const advancedOnce = continueAfterTrick(state);
    assert.equal(advancedOnce.phase, 'playing');
    assert.equal(advancedOnce.currentTrick.trickNumber, 3);

    // Calling continueAfterTrick a second time (e.g. duplicate manual click) is a pure identity no-op
    const advancedTwice = continueAfterTrick(advancedOnce);
    assert.equal(advancedTwice, advancedOnce);
    assert.equal(advancedTwice.currentTrick.trickNumber, 3);
  });

  test('Item 3: shouldAcceptRoomStateUpdate handles room changes, rematches, and server restarts reusing the same roomCode', () => {
    const roomA = {
      roomCode: 'ROOMAA',
      createdAt: 1_700_000_000_000,
      matchId: 'match-1',
      stateVersion: 42,
      status: 'playing',
      gameState: {
        phase: 'playing',
        currentTrick: { trickNumber: 12, ledSuit: 'clubs', plays: [], expectedPlayerIds: [] },
      },
    } as unknown as ClientRoomState;

    // 1. Different roomCode with lower stateVersion -> ACCEPTED
    const roomB = {
      ...roomA,
      roomCode: 'ROOMBB',
      createdAt: 1_700_000_005_000,
      matchId: null,
      stateVersion: 1,
      status: 'waiting',
      gameState: null,
    } as unknown as ClientRoomState;
    assert.equal(shouldAcceptRoomStateUpdate(roomA, roomB), true);

    // 2. Match restart / rematch in same room instance keeps higher monotonic stateVersion -> ACCEPTED
    const rematchRoomA = {
      ...roomA,
      matchId: 'match-2',
      stateVersion: 43,
      gameState: {
        phase: 'playing',
        currentTrick: { trickNumber: 1, ledSuit: null, plays: [], expectedPlayerIds: [] },
      },
    } as unknown as ClientRoomState;
    assert.equal(shouldAcceptRoomStateUpdate(roomA, rematchRoomA), true);

    // Delayed packet from previous matchId with older stateVersion -> REJECTED
    assert.equal(shouldAcceptRoomStateUpdate(rematchRoomA, roomA), false);

    // 3. Server restart / recreated room reusing identical roomCode with new createdAt & stateVersion: 1 -> ACCEPTED
    const recreatedSameCode = {
      ...roomA,
      createdAt: 1_700_000_099_000,
      matchId: 'match-fresh',
      stateVersion: 1,
      status: 'waiting',
      gameState: null,
    } as unknown as ClientRoomState;
    assert.equal(shouldAcceptRoomStateUpdate(roomA, recreatedSameCode), true);

    // 4. Reconnect snapshot to a new matchId even if createdAt coincided in the same ms -> ACCEPTED
    const reconnectNewMatchSameMs = {
      ...roomA,
      matchId: 'match-restarted',
      stateVersion: 2,
    } as unknown as ClientRoomState;
    assert.equal(
      shouldAcceptRoomStateUpdate(roomA, reconnectNewMatchSameMs, {
        isReconnectSnapshot: true,
      }),
      true
    );
  });

  test('Item 4: voluntary exit mid-trick remains blocked in both engine and RoomManager, allowed between tricks', () => {
    const manager = new RoomManager(
      {
        onRoomUpdated: () => {},
        onNotification: () => {},
        onRoomClosed: () => {},
        onPlayerKicked: () => {},
      },
      {
        botDelayMs: 60_000,
        trickSuccessDelayMs: 60_000,
        trickFailDelayMs: 60_000,
        cleanupIntervalMs: 0,
      }
    );

    try {
      const created = manager.createRoom({
        playerName: 'Host',
        capacity: 3,
        visibility: 'private',
        turnTimerSeconds: 30,
      });
      assert.equal(created.ok, true);
      if (!created.ok) return;

      const roomCode = created.room.roomCode;
      assert.equal(manager.addBot(roomCode, created.playerId).ok, true);
      assert.equal(manager.addBot(roomCode, created.playerId).ok, true);
      assert.equal(manager.startGame(roomCode, created.playerId).ok, true);

      const gameBeforePlay = created.room.gameState!;
      assert.equal(canVoluntarilyExit(gameBeforePlay), true);

      // Lead Ace of Spades so a trick is actively in progress (plays.length === 1)
      const leaderId = gameBeforePlay.currentTurnPlayerId!;
      const leaderCard = getLegalCards(gameBeforePlay, leaderId)[0];
      const playRes = manager.playCardAction(roomCode, leaderId, leaderCard.id);
      assert.equal(playRes.ok, true);

      const gameMidTrick = created.room.gameState!;
      assert.equal(gameMidTrick.currentTrick.plays.length, 1);
      assert.equal(canVoluntarilyExit(gameMidTrick), false);

      // Engine rejects mid-trick voluntary removal
      const engineExit = removePlayerAndRedistribute(
        gameMidTrick,
        created.playerId,
        'voluntary_exit'
      );
      assert.equal(engineExit.ok, false);

      // RoomManager rejects mid-trick voluntary exit
      const serverExit = manager.voluntaryExitInGame(roomCode, created.playerId);
      assert.equal(serverExit.ok, false);
    } finally {
      manager.disposeAll();
    }
  });

  test('Item 5: disabling animations leaves sound and vibration settings and feedback gate fully independent', () => {
    const noAnimSettings = {
      ...DEFAULT_SETTINGS,
      animationsEnabled: false,
      soundEnabled: true,
      vibrationEnabled: true,
    };

    assert.equal(shouldPlayGameAnimations(noAnimSettings.animationsEnabled, false), false);
    assert.equal(noAnimSettings.soundEnabled, true);
    assert.equal(noAnimSettings.vibrationEnabled, true);

    const gate = new TrickFeedbackGate();
    assert.equal(gate.consume('indep-game', 'indep-game:trick:1:failed', false), true);
  });

  test('Item 7: 6-player matches reduced to final 2 active players (including disjoint suits & Timer-Off online disconnect) never freeze', async () => {
    const difficulties: DifficultyMode[] = ['easy', 'medium', 'hard'];

    // Part A: Adversarial 2-active-player endgames left over from a 6-player table
    for (const difficulty of difficulties) {
      const configs: PlayerConfig[] = Array.from({ length: 6 }, (_, idx) => ({
        id: `p${idx + 1}`,
        name: `Player ${idx + 1}`,
        type: 'bot',
        avatarColor: '#446688',
      }));
      const base = createInitialGameState(configs, {
        difficulty,
        rng: createSeededRng(909),
      });

      const activeKeep = new Set([
        'clubs-14',
        'clubs-11',
        'clubs-6',
        'diamonds-13',
        'diamonds-9',
        'diamonds-4',
      ]);
      const finalTwoState: GameState = {
        ...base,
        phase: 'playing',
        isFirstTurnOfGame: false,
        currentTurnPlayerId: 'p5',
        currentTrick: {
          trickNumber: 15,
          ledSuit: null,
          plays: [],
          expectedPlayerIds: ['p5', 'p6'],
        },
        players: base.players.map((p, idx) => {
          if (idx < 4) {
            return { ...p, hand: [], finished: true, finishOrder: idx + 1 };
          }
          if (idx === 4) {
            return {
              ...p,
              hand: [card('clubs', 14), card('clubs', 11), card('clubs', 6)],
              finished: false,
              finishOrder: null,
            };
          }
          return {
            ...p,
            hand: [card('diamonds', 13), card('diamonds', 9), card('diamonds', 4)],
            finished: false,
            finishOrder: null,
          };
        }),
        removedCards: base.players.flatMap((p) => p.hand).filter((c) => !activeKeep.has(c.id)),
      };

      const resolved = resolveRemainingBotMatch(finalTwoState);
      assert.equal(
        resolved.ok,
        true,
        `6P->2P disjoint endgame must succeed cleanly on ${difficulty}`
      );
      if (!resolved.ok) return;
      assert.equal(
        resolved.state.phase,
        'finished',
        `6P->2P disjoint endgame must finish cleanly on ${difficulty}`
      );
      assertDeckConservation(resolved.state, `6P->2P disjoint endgame (${difficulty})`);
    }

    // Part B: 6-player online room with Timer Off (0s) where the lone human disconnects mid-match
    const manager = new RoomManager(
      {
        onRoomUpdated: () => {},
        onNotification: () => {},
        onRoomClosed: () => {},
        onPlayerKicked: () => {},
      },
      {
        botDelayMs: 5,
        trickSuccessDelayMs: 5,
        trickFailDelayMs: 5,
        disconnectedFallbackTimerSeconds: 0.02,
        cleanupIntervalMs: 0,
      }
    );

    try {
      const created = manager.createRoom({
        playerName: 'Swathi',
        capacity: 6,
        visibility: 'private',
        turnTimerSeconds: 0,
        difficulty: 'medium',
      });
      assert.equal(created.ok, true);
      if (!created.ok) return;

      const roomCode = created.room.roomCode;
      for (let i = 0; i < 5; i += 1) {
        assert.equal(manager.addBot(roomCode, created.playerId).ok, true);
      }
      assert.equal(manager.startGame(roomCode, created.playerId).ok, true);

      // Disconnect the human while bots are active; disconnect autopilot must finish the 6-player match without freezing
      manager.handleDisconnect(roomCode, created.playerId);

      const deadline = Date.now() + 5000;
      while (created.room.status === 'playing' && Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, 15));
      }

      assert.equal(
        created.room.status,
        'finished',
        '6-player online room with Timer-Off disconnect must finish without freezing'
      );
      assert.equal(created.room.gameState?.phase, 'finished');
    } finally {
      manager.disposeAll();
    }
  });

  test('RoomManager enforces synchronized Normal timings (1350ms success / 2500ms failed) in public & private rooms with paused turn timers', async () => {
    const visibilities = ['public', 'private'] as const;

    for (const visibility of visibilities) {
      const manager = new RoomManager(
        {
          onRoomUpdated: () => {},
          onNotification: () => {},
          onRoomClosed: () => {},
        },
        {
          cleanupIntervalMs: 0,
          rng: createSeededRng(42),
        }
      );

      try {
        const created = manager.createRoom({
          playerName: 'HostA',
          capacity: 2,
          visibility,
          turnTimerSeconds: 30,
          difficulty: 'easy',
        });
        assert.equal(created.ok, true);
        if (!created.ok) return;

        const joined = manager.joinRoom({
          roomCode: created.room.roomCode,
          playerName: 'GuestB',
        });
        assert.equal(joined.ok, true);
        if (!joined.ok) return;

        assert.equal(manager.startGame(created.room.roomCode, created.playerId).ok, true);
        const room = created.room;
        assert.ok(room.gameState);

        // 1. Successful trick -> synchronized Normal duration (1350ms) with paused turn timer
        const p0 = room.gameState.players[0];
        const p1 = room.gameState.players[1];
        room.gameState = {
          ...room.gameState,
          phase: 'playing',
          isFirstTurnOfGame: true,
          currentTurnPlayerId: p0.id,
          currentTrick: {
            trickNumber: 1,
            ledSuit: null,
            plays: [],
            expectedPlayerIds: [p0.id, p1.id],
          },
          players: [
            { ...p0, hand: [card('spades', 14), card('clubs', 12), card('clubs', 5)] },
            { ...p1, hand: [card('spades', 9), card('hearts', 7), card('diamonds', 9)] },
          ],
        };

        assert.equal(manager.playCardAction(room.roomCode, p0.id, 'spades-14').ok, true);
        assert.equal(manager.playCardAction(room.roomCode, p1.id, 'spades-9').ok, true);

        assert.equal(room.gameState.phase, 'trick_result');
        assert.equal(room.gameState.lastOutcome?.type, 'success');
        assert.equal(room.turnDeadlineAt, null);
        assert.equal(room.turnTimer, undefined);
        assert.equal(room.botTimer, undefined);
        assert.equal(room.trickResolutionDurationMs, ONLINE_GAME_TIMINGS.trickSuccessMs);
        assert.equal(room.trickResolutionDurationMs, 1350);
        assert.ok(
          typeof room.trickResolutionEndsAt === 'number' && room.trickResolutionEndsAt > Date.now()
        );
        assert.equal(manager.playCardAction(room.roomCode, p0.id, 'clubs-12').ok, false);

        // 2. Failed (cut) trick -> synchronized Normal duration (2500ms) with paused turn timer
        room.gameState = continueAfterTrick(room.gameState);
        assert.equal(room.gameState.phase, 'playing');

        assert.equal(manager.playCardAction(room.roomCode, p0.id, 'clubs-12').ok, true);
        assert.equal(manager.playCardAction(room.roomCode, p1.id, 'hearts-7').ok, true);

        assert.equal(room.gameState.phase, 'trick_result');
        assert.equal(room.gameState.lastOutcome?.type, 'failed');
        assert.equal(room.turnDeadlineAt, null);
        assert.equal(room.turnTimer, undefined);
        assert.equal(room.botTimer, undefined);
        assert.equal(room.trickResolutionDurationMs, ONLINE_GAME_TIMINGS.trickFailedMs);
        assert.equal(room.trickResolutionDurationMs, 2500);
        assert.ok(
          typeof room.trickResolutionEndsAt === 'number' && room.trickResolutionEndsAt > Date.now()
        );

        const view = manager.buildClientView(room, p0.id);
        assert.equal(view.turnDeadlineAt, null);
        assert.equal(view.trickResolutionDurationMs, 2500);
        assert.equal(view.trickResolutionEndsAt, room.trickResolutionEndsAt);

        // Playing a card during the trick_result countdown MUST be rejected cleanly
        const blockedPlay = manager.playCardAction(room.roomCode, p0.id, 'clubs-5');
        assert.equal(blockedPlay.ok, false);
      } finally {
        manager.disposeAll();
      }
    }
  });
});
