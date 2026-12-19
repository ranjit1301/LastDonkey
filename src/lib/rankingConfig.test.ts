import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ALL_TIME_PERIOD_KEY,
  DOUBLE_DECK_PLAYER_COUNTS,
  RANKING_POLICY,
  SINGLE_DECK_PLAYER_COUNTS,
  calculateMatchRankingAwards,
  compareLeaderboardRows,
  getDeckModeForPlayerCount,
  getMonthlyPeriodKey,
  getPeriodKeyForFilter,
  getPointsForDonkey,
  getPointsForSafeRank,
  getWeeklyPeriodKey,
} from './rankingConfig.ts';

test('2P–6P scoring matrix matches exact competitive points specification', () => {
  // 2P: #1 +10, Donkey -10
  assert.equal(getPointsForSafeRank(2, 1), 10);
  assert.equal(getPointsForDonkey(2), -10);

  // 3P: #1 +10, #2 +5, Donkey -10
  assert.equal(getPointsForSafeRank(3, 1), 10);
  assert.equal(getPointsForSafeRank(3, 2), 5);
  assert.equal(getPointsForDonkey(3), -10);

  // 4P: #1 +10, #2 +7, #3 +4, Donkey -10
  assert.equal(getPointsForSafeRank(4, 1), 10);
  assert.equal(getPointsForSafeRank(4, 2), 7);
  assert.equal(getPointsForSafeRank(4, 3), 4);
  assert.equal(getPointsForDonkey(4), -10);

  // 5P: #1 +10, #2 +8, #3 +5, #4 +3, Donkey -10
  assert.equal(getPointsForSafeRank(5, 1), 10);
  assert.equal(getPointsForSafeRank(5, 2), 8);
  assert.equal(getPointsForSafeRank(5, 3), 5);
  assert.equal(getPointsForSafeRank(5, 4), 3);
  assert.equal(getPointsForDonkey(5), -10);

  // 6P: #1 +10, #2 +8, #3 +6, #4 +4, #5 +2, Donkey -10
  assert.equal(getPointsForSafeRank(6, 1), 10);
  assert.equal(getPointsForSafeRank(6, 2), 8);
  assert.equal(getPointsForSafeRank(6, 3), 6);
  assert.equal(getPointsForSafeRank(6, 4), 4);
  assert.equal(getPointsForSafeRank(6, 5), 2);
  assert.equal(getPointsForDonkey(6), -10);
});

test('shared safe ranks both receive full points for their rank without splitting', () => {
  const awards = calculateMatchRankingAwards({
    playerCountCategory: 4,
    participants: [
      {
        seatPlayerId: 's1',
        profilePlayerId: 'p1',
        isVerifiedRegistered: true,
        isBot: false,
        finishOrder: 1,
        isDonkey: false,
        removedForAbandonment: false,
      },
      {
        seatPlayerId: 's2',
        profilePlayerId: 'p2',
        isVerifiedRegistered: true,
        isBot: false,
        finishOrder: 1, // Simultaneous #1 safe finish
        isDonkey: false,
        removedForAbandonment: false,
      },
      {
        seatPlayerId: 's3',
        profilePlayerId: 'p3',
        isVerifiedRegistered: true,
        isBot: false,
        finishOrder: 3, // Next competition rank is #3 (+4 in 4P)
        isDonkey: false,
        removedForAbandonment: false,
      },
      {
        seatPlayerId: 's4',
        profilePlayerId: 'p4',
        isVerifiedRegistered: true,
        isBot: false,
        finishOrder: null,
        isDonkey: true,
        removedForAbandonment: false,
      },
    ],
  });

  const byId = new Map(awards.map((a) => [a.profilePlayerId, a]));
  assert.equal(byId.get('p1')?.pointsDelta, 10);
  assert.equal(byId.get('p2')?.pointsDelta, 10);
  assert.equal(byId.get('p3')?.pointsDelta, 4);
  assert.equal(byId.get('p4')?.pointsDelta, -10);
});

test('guests and bots are excluded while verified players earn points, and abandonment penalty applies cleanly', () => {
  const awards = calculateMatchRankingAwards({
    playerCountCategory: 5,
    participants: [
      {
        seatPlayerId: 's1',
        profilePlayerId: 'p1',
        isVerifiedRegistered: true,
        isBot: false,
        finishOrder: 1,
        isDonkey: false,
        removedForAbandonment: false,
      },
      {
        seatPlayerId: 's2',
        profilePlayerId: 'guest1',
        isVerifiedRegistered: false, // Guest player
        isBot: false,
        finishOrder: 2,
        isDonkey: false,
        removedForAbandonment: false,
      },
      {
        seatPlayerId: 's3',
        profilePlayerId: 'p3',
        isVerifiedRegistered: true,
        isBot: false,
        finishOrder: null,
        isDonkey: false,
        removedForAbandonment: true, // Removed for 3 missed turns
      },
      {
        seatPlayerId: 's4',
        profilePlayerId: 'p4',
        isVerifiedRegistered: true,
        isBot: false,
        finishOrder: null,
        isDonkey: true,
        removedForAbandonment: false,
      },
      {
        seatPlayerId: 's5',
        profilePlayerId: null,
        isVerifiedRegistered: false,
        isBot: true,
        finishOrder: 3,
        isDonkey: false,
        removedForAbandonment: false,
      },
    ],
  });

  assert.equal(awards.length, 3);
  const byId = new Map(awards.map((a) => [a.profilePlayerId, a]));
  assert.equal(byId.get('p1')?.pointsDelta, 10);
  assert.equal(byId.has('guest1'), false);
  assert.equal(byId.get('p3')?.pointsDelta, RANKING_POLICY.abandonmentPenaltyPoints);
  assert.equal(byId.get('p3')?.isAbandonmentPenalty, true);
  assert.equal(byId.get('p4')?.pointsDelta, -10);
});

test('UTC weekly (Monday 00:00 UTC) and monthly (1st 00:00 UTC) calendar period boundaries roll over cleanly', () => {
  // Sunday 2026-06-14 23:59:59 UTC -> Week 24
  const sundayEnd = Date.UTC(2026, 5, 14, 23, 59, 59);
  // Monday 2026-06-15 00:00:00 UTC -> Week 25
  const mondayStart = Date.UTC(2026, 5, 15, 0, 0, 0);
  assert.notEqual(getWeeklyPeriodKey(sundayEnd), getWeeklyPeriodKey(mondayStart));
  assert.equal(getWeeklyPeriodKey(sundayEnd), '2026-W24');
  assert.equal(getWeeklyPeriodKey(mondayStart), '2026-W25');

  // Monthly rollover: June 30 23:59:59 UTC vs July 1 00:00:00 UTC
  const monthEnd = Date.UTC(2026, 5, 30, 23, 59, 59);
  const nextMonthStart = Date.UTC(2026, 6, 1, 0, 0, 0);
  assert.equal(getMonthlyPeriodKey(monthEnd), '2026-06');
  assert.equal(getMonthlyPeriodKey(nextMonthStart), '2026-07');

  // All Time is unaffected by resets
  assert.equal(getPeriodKeyForFilter('all_time', sundayEnd), ALL_TIME_PERIOD_KEY);
  assert.equal(getPeriodKeyForFilter('all_time', nextMonthStart), ALL_TIME_PERIOD_KEY);
});

test('deterministic tie-breaking orders by points, safe %, fewer donkeys, games played, recent activity, then playerId', () => {
  const rows = [
    {
      playerId: 'p_later',
      points: 20,
      gamesPlayed: 4,
      safeFinishes: 3,
      donkeyFinishes: 1,
      updatedAt: 2000,
    },
    {
      playerId: 'p_high_pts',
      points: 30,
      gamesPlayed: 3,
      safeFinishes: 3,
      donkeyFinishes: 0,
      updatedAt: 5000,
    },
    {
      playerId: 'p_better_safe_pct',
      points: 20,
      gamesPlayed: 2,
      safeFinishes: 2,
      donkeyFinishes: 0,
      updatedAt: 4000,
    },
    {
      playerId: 'p_earlier',
      points: 20,
      gamesPlayed: 4,
      safeFinishes: 3,
      donkeyFinishes: 1,
      updatedAt: 1000,
    },
  ];

  const sorted = [...rows].sort(compareLeaderboardRows).map((r) => r.playerId);
  assert.deepEqual(sorted, ['p_high_pts', 'p_better_safe_pct', 'p_later', 'p_earlier']);
});

test('Double Deck (7P–12P) scoring matrix is strictly monotonic positive for safe ranks and separates deck modes', () => {
  for (const c of SINGLE_DECK_PLAYER_COUNTS) {
    assert.equal(getDeckModeForPlayerCount(c), 'single');
  }
  for (const c of DOUBLE_DECK_PLAYER_COUNTS) {
    assert.equal(getDeckModeForPlayerCount(c), 'double');
    assert.equal(getPointsForDonkey(c), -10);
    let prevPts = Infinity;
    for (let rank = 1; rank < c; rank++) {
      const pts = getPointsForSafeRank(c, rank);
      assert.ok(pts > 0, `${c}P rank #${rank} must be positive`);
      assert.ok(pts < prevPts, `${c}P rank #${rank} (${pts}) must strictly decrease from ${prevPts}`);
      prevPts = pts;
    }
  }

  const awards12 = calculateMatchRankingAwards({
    playerCountCategory: 12,
    participants: Array.from({ length: 12 }, (_, idx) => ({
      seatPlayerId: `s${idx + 1}`,
      profilePlayerId: `u${idx + 1}`,
      isVerifiedRegistered: true,
      isBot: false,
      finishOrder: idx === 11 ? null : idx < 2 ? 1 : idx + 1,
      isDonkey: idx === 11,
      removedForAbandonment: false,
    })),
  });
  assert.equal(awards12.length, 12);
  assert.equal(awards12[0].pointsDelta, awards12[1].pointsDelta);
  assert.equal(awards12[0].pointsDelta, 15);
  assert.equal(awards12[11].pointsDelta, -10);
});
