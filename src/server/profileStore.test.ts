import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, it } from 'node:test';
import type { InStatement } from '@libsql/client';
import {
  continueAfterTrick,
  createInitialGameState,
  makeCard,
  playCard,
  removePlayerAndRedistribute,
  resolveRemainingBotMatch,
  type GameState,
  type PlayerConfig,
} from '../engine/index.ts';
import { createLastDonkeyDb, isDuplicateColumnError, type LastDonkeyDb } from './db.ts';
import {
  DEFAULT_MATCH_LEASE_TTL_MS,
  normalizeRecoveryCode,
  ProfileStore,
  resolveServerOwnershipIdentity,
} from './profileStore.ts';
import { RoomManager } from './roomManager.ts';

let activeDb: LastDonkeyDb | null = null;

async function createMemoryStore(): Promise<{ db: LastDonkeyDb; store: ProfileStore }> {
  const db = createLastDonkeyDb({ url: ':memory:' });
  await db.init();
  activeDb = db;
  return { db, store: new ProfileStore(db) };
}

afterEach(async () => {
  if (activeDb) {
    await activeDb.close();
    activeDb = null;
  }
});

describe('ProfileStore — Guest Profiles, Recovery Codes, Match History & Stats Separation', () => {
  it('creates guest profiles with permanent IDs, authenticates securely, updates profile, and recovers via normalized recovery code', async () => {
    const { store } = await createMemoryStore();

    const created = await store.createGuestProfile({
      nickname: '  Raju Bhai  ',
      avatarId: 'babloo-uncle',
    });
    assert.match(created.profile.playerId, /^ply_[a-f0-9]{16}$/);
    assert.equal(created.profile.nickname, 'Raju Bhai');
    assert.equal(created.profile.avatarId, 'babloo-uncle');
    assert.equal(created.profile.isGuest, true);
    assert.equal(created.profile.authProvider, null);
    assert.match(created.recoveryCode, /^LD-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/);

    // Valid secret authenticates; invalid secret is rejected
    const authed = await store.authenticateProfile(created.profile.playerId, created.profileSecret);
    assert.equal(authed?.playerId, created.profile.playerId);
    assert.equal(await store.authenticateProfile(created.profile.playerId, 'wrong-secret'), null);

    // Update nickname and avatar
    const updated = await store.updateProfile(created.profile.playerId, {
      nickname: 'King Raju',
      avatarId: 'wifi-baba',
    });
    assert.equal(updated.ok, true);
    if (!updated.ok) return;
    assert.equal(updated.profile.nickname, 'King Raju');
    assert.equal(updated.profile.avatarId, 'wifi-baba');

    // Invalid avatar rejected
    const badAvatar = await store.updateProfile(created.profile.playerId, {
      avatarId: 'non-existent-avatar',
    });
    assert.equal(badAvatar.ok, false);

    // Recovery code normalization (lowercase, spaces, missing hyphens) works
    const rawCode = created.recoveryCode.toLowerCase().replace(/-/g, ' ');
    assert.equal(normalizeRecoveryCode(rawCode), created.recoveryCode);

    const recovered = await store.recoverProfileByCode(rawCode);
    assert.equal(recovered.ok, true);
    if (!recovered.ok) return;
    assert.equal(recovered.result.profile.playerId, created.profile.playerId);
    assert.equal(recovered.result.profile.nickname, 'King Raju');
    assert.notEqual(recovered.result.profileSecret, created.profileSecret);

    // Old secret is invalidated after recovery; new secret works
    assert.equal(
      await store.authenticateProfile(created.profile.playerId, created.profileSecret),
      null
    );
    assert.equal(
      (await store.authenticateProfile(created.profile.playerId, recovered.result.profileSecret))
        ?.playerId,
      created.profile.playerId
    );

    // Rotating recovery code invalidates the old code and activates the new code
    const rotated = await store.rotateRecoveryCode(created.profile.playerId);
    assert.equal(rotated.ok, true);
    if (!rotated.ok) return;
    assert.notEqual(rotated.recoveryCode, created.recoveryCode);
    assert.equal((await store.recoverProfileByCode(created.recoveryCode)).ok, false);
    assert.equal((await store.recoverProfileByCode(rotated.recoveryCode)).ok, true);
  });

  it('tracks ongoing -> departed_safe -> completed lifecycle without counting ongoing games and stays idempotent on duplicate completion writes', async () => {
    const { store } = await createMemoryStore();
    const p1Profile = await store.createGuestProfile({ nickname: 'Asha', avatarId: 'surili' });
    const p2Profile = await store.createGuestProfile({ nickname: 'Dev', avatarId: 'gappu' });
    const outsider = await store.createGuestProfile({ nickname: 'Outsider', avatarId: 'mishra-ji' });

    const matchId = 'match_safe_lifecycle_1';
    await store.recordMatchStarted({
      matchId,
      mode: 'online',
      roomCode: 'SAFE01',
      tableName: 'Evening Table',
      difficulty: 'medium',
      participants: [
        {
          seatPlayerId: 'p1',
          profilePlayerId: p1Profile.profile.playerId,
          displayName: 'Asha',
          playerType: 'human',
          avatarId: 'surili',
          seatIndex: 0,
        },
        {
          seatPlayerId: 'p2',
          profilePlayerId: p2Profile.profile.playerId,
          displayName: 'Dev',
          playerType: 'human',
          avatarId: 'gappu',
          seatIndex: 1,
        },
        {
          seatPlayerId: 'b1',
          profilePlayerId: null,
          displayName: 'Babloo Uncle',
          playerType: 'bot',
          avatarId: 'babloo-uncle',
          seatIndex: 2,
        },
      ],
    });

    // While ongoing: listed in ongoingGames, 0 completed stats
    const whileOngoing = await store.getProfileWithHistory(p1Profile.profile.playerId);
    assert.ok(whileOngoing);
    assert.equal(whileOngoing.ongoingGames.length, 1);
    assert.equal(whileOngoing.completedGames.length, 0);
    assert.equal(whileOngoing.onlineStats.gamesPlayed, 0);

    // P1 finishes #1 safely and clicks Finish Game while P2 & Bot continue
    const players: PlayerConfig[] = [
      { id: 'p1', name: 'Asha', type: 'human', avatarId: 'surili' },
      { id: 'p2', name: 'Dev', type: 'human', avatarId: 'gappu' },
      { id: 'b1', name: 'Babloo Uncle', type: 'bot', avatarId: 'babloo-uncle' },
    ];
    let gs: GameState = createInitialGameState(players, {
      difficulty: 'medium',
      customHands: [
        [makeCard('spades', 14)],
        [makeCard('spades', 10), makeCard('hearts', 9)],
        [makeCard('spades', 5), makeCard('hearts', 4), makeCard('clubs', 7)],
      ],
    });
    gs = (playCard(gs, 'p1', 'spades-14') as { ok: true; state: GameState }).state;
    gs = (playCard(gs, 'p2', 'spades-10') as { ok: true; state: GameState }).state;
    gs = (playCard(gs, 'b1', 'spades-5') as { ok: true; state: GameState }).state;
    gs = continueAfterTrick(gs);
    assert.equal(gs.players[0].finished, true);
    assert.equal(gs.players[0].finishOrder, 1);

    const departedSafeIds = new Set<string>(['p1']);
    await store.recordPlayerDepartedSafe({
      matchId,
      seatPlayerId: 'p1',
      finishOrder: 1,
      gameState: gs,
      departedSafeIds,
    });

    // Still ongoing! Must NOT count as a completed win or loss yet.
    const afterSafeDepart = await store.getProfileWithHistory(p1Profile.profile.playerId);
    assert.ok(afterSafeDepart);
    assert.equal(afterSafeDepart.ongoingGames.length, 1);
    assert.equal(afterSafeDepart.ongoingGames[0].yourStatus, 'departed_safe');
    assert.equal(afterSafeDepart.ongoingGames[0].yourFinishOrder, 1);
    assert.equal(afterSafeDepart.ongoingGames[0].outcome, 'ongoing');
    assert.equal(afterSafeDepart.onlineStats.gamesPlayed, 0);

    // Participant-scoped match lookup allows p1, denies non-participant outsider
    const p1MatchView = await store.getMatchSummaryForPlayer(matchId, p1Profile.profile.playerId);
    assert.equal(p1MatchView?.status, 'ongoing');
    assert.equal(
      await store.getMatchSummaryForPlayer(matchId, outsider.profile.playerId),
      null
    );

    // Remaining players finish the match -> b1 becomes Donkey, p2 finishes #2
    gs = (playCard(gs, 'p2', 'hearts-9') as { ok: true; state: GameState }).state;
    gs = (playCard(gs, 'b1', 'hearts-4') as { ok: true; state: GameState }).state;
    assert.equal(gs.phase, 'finished');
    assert.equal(gs.donkeyPlayerId, 'b1');

    const participantMap = new Map<string, string>([
      ['p1', p1Profile.profile.playerId],
      ['p2', p2Profile.profile.playerId],
    ]);

    // Write completion TWICE to prove idempotency
    await store.recordMatchCompleted({
      matchId,
      mode: 'online',
      roomCode: 'SAFE01',
      tableName: 'Evening Table',
      difficulty: 'medium',
      gameState: gs,
      participantProfiles: participantMap,
      departedSafeIds,
    });
    await store.recordMatchCompleted({
      matchId,
      mode: 'online',
      roomCode: 'SAFE01',
      tableName: 'Evening Table',
      difficulty: 'medium',
      gameState: gs,
      participantProfiles: participantMap,
      departedSafeIds,
    });

    const p1Final = await store.getProfileWithHistory(p1Profile.profile.playerId);
    assert.ok(p1Final);
    assert.equal(p1Final.ongoingGames.length, 0);
    assert.equal(p1Final.completedGames.length, 1);
    assert.equal(p1Final.completedGames[0].outcome, 'win');
    assert.equal(p1Final.completedGames[0].yourFinishOrder, 1);
    assert.equal(p1Final.completedGames[0].yourStatus, 'departed_safe');
    assert.equal(p1Final.completedGames[0].donkeyName, 'Babloo Uncle');
    assert.deepEqual(p1Final.onlineStats, {
      gamesPlayed: 1,
      wins: 1,
      losses: 0,
      winPercentage: 100,
    });
    assert.deepEqual(p1Final.practiceStats, {
      gamesPlayed: 0,
      wins: 0,
      losses: 0,
      winPercentage: 0,
    });

    const p2Final = await store.getProfileWithHistory(p2Profile.profile.playerId);
    assert.ok(p2Final);
    assert.equal(p2Final.completedGames[0].outcome, 'win');
    assert.equal(p2Final.completedGames[0].yourFinishOrder, 2);
  });

  it('counts 2-player opponent-exit forfeits as completed win/loss while excluding 3+ player early exits from win/loss stats', async () => {
    const { store } = await createMemoryStore();
    const alice = await store.createGuestProfile({ nickname: 'Alice', avatarId: 'surili' });
    const bob = await store.createGuestProfile({ nickname: 'Bob', avatarId: 'gappu' });
    const cara = await store.createGuestProfile({ nickname: 'Cara', avatarId: 'mishra-ji' });

    // 1. 2-player forfeit: Alice exits between tricks -> Alice loses (exited_forfeit), Bob wins!
    const gs2p = createInitialGameState(
      [
        { id: 'p1', name: 'Alice', type: 'human', avatarId: 'surili' },
        { id: 'p2', name: 'Bob', type: 'human', avatarId: 'gappu' },
      ],
      {
        customHands: [
          [makeCard('spades', 14), makeCard('hearts', 9)],
          [makeCard('spades', 10), makeCard('clubs', 7)],
        ],
      }
    );
    const exit2p = removePlayerAndRedistribute(gs2p, 'p1', 'voluntary_exit');
    assert.equal(exit2p.ok, true);
    if (!exit2p.ok) return;

    await store.recordMatchCompleted({
      matchId: 'match_2p_forfeit_1',
      mode: 'online',
      roomCode: 'TWO001',
      tableName: '1v1 Match',
      difficulty: 'easy',
      gameState: exit2p.state,
      participantProfiles: new Map([
        ['p1', alice.profile.playerId],
        ['p2', bob.profile.playerId],
      ]),
    });

    const aliceAfter2p = await store.getProfileWithHistory(alice.profile.playerId);
    const bobAfter2p = await store.getProfileWithHistory(bob.profile.playerId);
    assert.deepEqual(aliceAfter2p?.onlineStats, {
      gamesPlayed: 1,
      wins: 0,
      losses: 1,
      winPercentage: 0,
    });
    assert.equal(aliceAfter2p?.completedGames[0].yourStatus, 'exited_forfeit');
    assert.equal(aliceAfter2p?.completedGames[0].outcome, 'loss');
    assert.deepEqual(bobAfter2p?.onlineStats, {
      gamesPlayed: 1,
      wins: 1,
      losses: 0,
      winPercentage: 100,
    });

    // 2. 3-player game where Cara exits early -> Cara is recorded as exited_early (excluded from win/loss stats)
    let gs3p = createInitialGameState(
      [
        { id: 'p1', name: 'Alice', type: 'human', avatarId: 'surili' },
        { id: 'p2', name: 'Bob', type: 'human', avatarId: 'gappu' },
        { id: 'p3', name: 'Cara', type: 'human', avatarId: 'mishra-ji' },
      ],
      {
        customHands: [
          [makeCard('spades', 14), makeCard('hearts', 8)],
          [makeCard('spades', 10), makeCard('hearts', 5), makeCard('clubs', 9)],
          [makeCard('spades', 4)],
        ],
      }
    );
    const exit3p = removePlayerAndRedistribute(gs3p, 'p3', 'voluntary_exit', () => 0);
    assert.equal(exit3p.ok, true);
    if (!exit3p.ok) return;
    gs3p = exit3p.state;
    // Resolve remaining 2 players (convert temporarily to bots for quick deterministic finish)
    const botResolved = resolveRemainingBotMatch(
      {
        ...gs3p,
        players: gs3p.players.map((p) => ({ ...p, type: 'bot' })),
      },
      () => 0
    );
    assert.equal(botResolved.ok, true);
    if (!botResolved.ok) return;

    await store.recordMatchCompleted({
      matchId: 'match_3p_early_exit_1',
      mode: 'online',
      roomCode: 'THR001',
      tableName: '3P Match',
      difficulty: 'easy',
      gameState: botResolved.state,
      participantProfiles: new Map([
        ['p1', alice.profile.playerId],
        ['p2', bob.profile.playerId],
        ['p3', cara.profile.playerId],
      ]),
    });

    const caraAfter3p = await store.getProfileWithHistory(cara.profile.playerId);
    assert.ok(caraAfter3p);
    assert.equal(caraAfter3p.completedGames.length, 1);
    assert.equal(caraAfter3p.completedGames[0].yourStatus, 'exited_early');
    assert.equal(caraAfter3p.completedGames[0].outcome, 'exited');
    // Excluded from completed gamesPlayed/wins/losses
    assert.deepEqual(caraAfter3p.onlineStats, {
      gamesPlayed: 0,
      wins: 0,
      losses: 0,
      winPercentage: 0,
    });
  });

  it('keeps Practice vs Bots stats strictly separate from Online Competitive stats and marks interrupted online games safely on startup', async () => {
    const { db, store } = await createMemoryStore();
    const guest = await store.createGuestProfile({ nickname: 'Neha', avatarId: 'hasmukh-didi' });

    // Record 1 practice win and 1 practice loss (idempotently duplicated)
    const submit1 = await store.recordPracticeMatchCompleted(guest.profile.playerId, {
      matchId: 'practice_match_001',
      difficulty: 'hard',
      playerCount: 4,
      yourSeatPlayerId: 'p1',
      yourDisplayName: 'Neha',
      yourAvatarId: 'hasmukh-didi',
      yourFinishOrder: 1,
      yourIsDonkey: false,
      donkeySeatPlayerId: 'p4',
      donkeyName: 'Gappu',
      endReason: 'Gappu is the Donkey!',
      tricksPlayed: 14,
      standings: [
        {
          seatPlayerId: 'p1',
          name: 'Neha',
          type: 'human',
          avatarId: 'hasmukh-didi',
          finishOrder: 1,
          isDonkey: false,
          removed: false,
          departedSafe: false,
          cardCount: 0,
        },
        {
          seatPlayerId: 'p4',
          name: 'Gappu',
          type: 'bot',
          avatarId: 'gappu',
          finishOrder: null,
          isDonkey: true,
          removed: false,
          departedSafe: false,
          cardCount: 3,
        },
      ],
    });
    assert.equal(submit1.ok, true);

    // Duplicate practice submission with same matchId must be idempotent
    await store.recordPracticeMatchCompleted(guest.profile.playerId, {
      matchId: 'practice_match_001',
      difficulty: 'hard',
      playerCount: 4,
      yourSeatPlayerId: 'p1',
      yourDisplayName: 'Neha',
      yourAvatarId: 'hasmukh-didi',
      yourFinishOrder: 1,
      yourIsDonkey: false,
      donkeySeatPlayerId: 'p4',
      donkeyName: 'Gappu',
      endReason: 'Gappu is the Donkey!',
      tricksPlayed: 14,
      standings: [],
    });

    await store.recordPracticeMatchCompleted(guest.profile.playerId, {
      matchId: 'practice_match_002',
      difficulty: 'medium',
      playerCount: 3,
      yourSeatPlayerId: 'p1',
      yourDisplayName: 'Neha',
      yourAvatarId: 'hasmukh-didi',
      yourFinishOrder: null,
      yourIsDonkey: true,
      donkeySeatPlayerId: 'p1',
      donkeyName: 'Neha',
      endReason: 'Neha is the Donkey!',
      tricksPlayed: 11,
      standings: [],
    });

    // Also start an online match that gets interrupted after a server crash/restart
    const matchStartedAt = 1_700_000_000_000;
    await store.recordMatchStarted({
      matchId: 'online_interrupted_001',
      mode: 'online',
      roomCode: 'CRSH99',
      tableName: 'Crash Test',
      difficulty: 'medium',
      startedAt: matchStartedAt,
      participants: [
        {
          seatPlayerId: 'u1',
          profilePlayerId: guest.profile.playerId,
          displayName: 'Neha',
          playerType: 'human',
          avatarId: 'hasmukh-didi',
          seatIndex: 0,
        },
        {
          seatPlayerId: 'u2',
          profilePlayerId: null,
          displayName: 'Opponent',
          playerType: 'human',
          avatarId: 'gappu',
          seatIndex: 1,
        },
      ],
    });

    // The live owning instance must never interrupt its own active match
    assert.equal(await store.markInterruptedOngoingMatchesOnStartup(matchStartedAt + 1_000), 0);

    // After a crash and lease expiration, a restarted peer instance in the same deployment recovers it
    const restartedStore = new ProfileStore(db, {
      deploymentId: store.ownership.deploymentId,
      instanceId: 'inst_restarted_peer',
    });
    const interruptedCount = await restartedStore.markInterruptedOngoingMatchesOnStartup(
      matchStartedAt + DEFAULT_MATCH_LEASE_TTL_MS + 1
    );
    assert.equal(interruptedCount, 1);

    const summary = await restartedStore.getProfileWithHistory(guest.profile.playerId);
    assert.ok(summary);
    // Practice stats reflect 2 games (1W / 1L = 50%), Online stats remain untouched (0/0/0)!
    assert.deepEqual(summary.practiceStats, {
      gamesPlayed: 2,
      wins: 1,
      losses: 1,
      winPercentage: 50,
    });
    assert.deepEqual(summary.onlineStats, {
      gamesPlayed: 0,
      wins: 0,
      losses: 0,
      winPercentage: 0,
    });
    assert.equal(summary.ongoingGames.length, 0);
    const interruptedEntry = summary.completedGames.find(
      (g) => g.matchId === 'online_interrupted_001'
    );
    assert.ok(interruptedEntry);
    assert.equal(interruptedEntry.status, 'interrupted');
    assert.equal(interruptedEntry.outcome, 'interrupted');
    assert.equal(interruptedEntry.donkeyName, null, 'Interrupted match must never fabricate a Donkey');
  });

  it('records 4P online and Practice final-two voluntary exits as Donkey forfeit losses while preserving prior wins and excluding earlier >2 active exits', async () => {
    const { store } = await createMemoryStore();
    const p1 = await store.createGuestProfile({ nickname: 'Asha', avatarId: 'surili' });
    const p2 = await store.createGuestProfile({ nickname: 'Babloo', avatarId: 'babloo-uncle' });
    const p3 = await store.createGuestProfile({ nickname: 'Cara', avatarId: 'gappu' });
    const p4 = await store.createGuestProfile({ nickname: 'Dev', avatarId: 'rocky-raja' });

    // 4P Online match:
    // - Asha finishes #1 on Trick 1
    // - Babloo exits early while 3 active remain (Babloo, Cara, Dev) -> exited_early (excluded from win/loss)
    // - Cara exits when only Cara & Dev remain active -> Cara = Donkey (exited_forfeit loss), Dev = #2 Safe (win)
    let gs = createInitialGameState(
      [
        { id: 's1', name: 'Asha', type: 'human', avatarId: 'surili' },
        { id: 's2', name: 'Babloo', type: 'human', avatarId: 'babloo-uncle' },
        { id: 's3', name: 'Cara', type: 'human', avatarId: 'gappu' },
        { id: 's4', name: 'Dev', type: 'human', avatarId: 'rocky-raja' },
      ],
      {
        customHands: [
          [makeCard('spades', 14)],
          [makeCard('spades', 12), makeCard('hearts', 4)],
          [makeCard('spades', 10), makeCard('clubs', 7)],
          [makeCard('spades', 8), makeCard('diamonds', 9)],
        ],
      }
    );

    for (const [pid, cid] of [
      ['s1', 'spades-14'],
      ['s2', 'spades-12'],
      ['s3', 'spades-10'],
      ['s4', 'spades-8'],
    ]) {
      gs = (playCard(gs, pid, cid) as { ok: true; state: GameState }).state;
    }
    gs = continueAfterTrick(gs);

    const earlyExit = removePlayerAndRedistribute(gs, 's2', 'voluntary_exit', () => 0);
    assert.equal(earlyExit.ok, true);
    if (!earlyExit.ok) return;
    gs = earlyExit.state;

    const finalTwoExit = removePlayerAndRedistribute(gs, 's3', 'voluntary_exit', () => 0);
    assert.equal(finalTwoExit.ok, true);
    if (!finalTwoExit.ok) return;

    await store.recordMatchCompleted({
      matchId: 'match_4p_final_two_forfeit',
      mode: 'online',
      roomCode: 'F2EXIT',
      tableName: '4P Final Two Exit',
      difficulty: 'medium',
      gameState: finalTwoExit.state,
      participantProfiles: new Map([
        ['s1', p1.profile.playerId],
        ['s2', p2.profile.playerId],
        ['s3', p3.profile.playerId],
        ['s4', p4.profile.playerId],
      ]),
      departedSafeIds: new Set(['s1']),
    });

    const ashaHist = await store.getProfileWithHistory(p1.profile.playerId);
    const bablooHist = await store.getProfileWithHistory(p2.profile.playerId);
    const caraHist = await store.getProfileWithHistory(p3.profile.playerId);
    const devHist = await store.getProfileWithHistory(p4.profile.playerId);

    // Asha (#1 departed safe) -> Win
    assert.deepEqual(ashaHist?.onlineStats, { gamesPlayed: 1, wins: 1, losses: 0, winPercentage: 100 });
    assert.equal(ashaHist?.completedGames[0].yourStatus, 'departed_safe');
    assert.equal(ashaHist?.completedGames[0].yourFinishOrder, 1);

    // Babloo (exited when 3 active remained) -> exited_early (excluded from win/loss stats)
    assert.deepEqual(bablooHist?.onlineStats, { gamesPlayed: 0, wins: 0, losses: 0, winPercentage: 0 });
    assert.equal(bablooHist?.completedGames[0].yourStatus, 'exited_early');
    assert.equal(bablooHist?.completedGames[0].outcome, 'exited');

    // Cara (exited when 2 active remained) -> exited_forfeit Loss!
    assert.deepEqual(caraHist?.onlineStats, { gamesPlayed: 1, wins: 0, losses: 1, winPercentage: 0 });
    assert.equal(caraHist?.completedGames[0].yourStatus, 'exited_forfeit');
    assert.equal(caraHist?.completedGames[0].outcome, 'loss');

    // Dev (remaining active player) -> Safe #2 Win!
    assert.deepEqual(devHist?.onlineStats, { gamesPlayed: 1, wins: 1, losses: 0, winPercentage: 100 });
    assert.equal(devHist?.completedGames[0].yourStatus, 'finished_safe');
    assert.equal(devHist?.completedGames[0].yourFinishOrder, 2);

    // 4P Practice vs Bots final-two forfeit also records as a Practice loss (separate from Online)
    const practiceSubmit = await store.recordPracticeMatchCompleted(p4.profile.playerId, {
      matchId: 'practice_4p_final_two_forfeit',
      difficulty: 'easy',
      playerCount: 4,
      yourSeatPlayerId: 'human',
      yourDisplayName: 'Dev',
      yourAvatarId: 'rocky-raja',
      yourFinishOrder: null,
      yourIsDonkey: true,
      yourRemoved: true,
      donkeySeatPlayerId: 'human',
      donkeyName: 'Dev',
      endReason: 'Dev exited with 2 active players remaining and is the Donkey. Bot 3 finishes safe (#3)!',
      tricksPlayed: 5,
      standings: [
        { seatPlayerId: 'b1', name: 'Bot 1', type: 'bot', finishOrder: 1, isDonkey: false, removed: false, departedSafe: false, cardCount: 0 },
        { seatPlayerId: 'b2', name: 'Bot 2', type: 'bot', finishOrder: 2, isDonkey: false, removed: false, departedSafe: false, cardCount: 0 },
        { seatPlayerId: 'b3', name: 'Bot 3', type: 'bot', finishOrder: 3, isDonkey: false, removed: false, departedSafe: false, cardCount: 2 },
        { seatPlayerId: 'human', name: 'Dev', type: 'human', finishOrder: null, isDonkey: true, removed: true, departedSafe: false, cardCount: 0 },
      ],
    });
    assert.equal(practiceSubmit.ok, true);

    const devAfterPractice = await store.getProfileWithHistory(p4.profile.playerId);
    assert.deepEqual(devAfterPractice?.practiceStats, { gamesPlayed: 1, wins: 0, losses: 1, winPercentage: 0 });
    assert.deepEqual(devAfterPractice?.onlineStats, { gamesPlayed: 1, wins: 1, losses: 0, winPercentage: 100 });
    const practiceEntry = devAfterPractice?.completedGames.find(
      (g) => g.matchId === 'practice_4p_final_two_forfeit'
    );
    assert.equal(practiceEntry?.yourStatus, 'exited_forfeit');
    assert.equal(practiceEntry?.outcome, 'loss');
  });
});

describe('ProfileStore — Server-Instance Ownership, Leases & Multi-Instance Crash Recovery', () => {
  it('resolves ownership identities safely and bars AI Studio dev/preview from sweeping legacy NULL-owner rows', () => {
    const renderProd = resolveServerOwnershipIdentity({
      RENDER: 'true',
      RENDER_SERVICE_ID: 'srv-lastdonkey-prod',
      NODE_ENV: 'production',
    });
    assert.equal(renderProd.deploymentId, 'render:srv-lastdonkey-prod');
    assert.match(renderProd.instanceId, /^inst_[a-f0-9]{16}$/);
    assert.equal(renderProd.canSweepLegacyRows, true);

    const renderStagingOptOut = resolveServerOwnershipIdentity({
      RENDER: 'true',
      RENDER_SERVICE_ID: 'srv-lastdonkey-stage',
      NODE_ENV: 'production',
      ALLOW_LEGACY_MATCH_RECOVERY: 'false',
    });
    assert.equal(renderStagingOptOut.deploymentId, 'render:srv-lastdonkey-stage');
    assert.equal(renderStagingOptOut.canSweepLegacyRows, false);

    // Render Pull Request preview MUST NEVER sweep legacy NULL-owner matches even with NODE_ENV=production & flag
    const renderPrPreview = resolveServerOwnershipIdentity({
      RENDER: 'true',
      RENDER_SERVICE_ID: 'srv-lastdonkey-pr-42',
      NODE_ENV: 'production',
      IS_PULL_REQUEST: 'true',
      ALLOW_LEGACY_MATCH_RECOVERY: 'true',
    });
    assert.equal(renderPrPreview.deploymentId, 'render:srv-lastdonkey-pr-42');
    assert.equal(renderPrPreview.canSweepLegacyRows, false);

    // AI Studio dev MUST NEVER sweep legacy NULL-owner matches
    const aiStudioDev = resolveServerOwnershipIdentity({
      K_SERVICE: 'ais-dev-abc123',
      NODE_ENV: 'development',
      ALLOW_LEGACY_MATCH_RECOVERY: 'true',
    });
    assert.equal(aiStudioDev.deploymentId, 'cloudrun:ais-dev-abc123');
    assert.equal(aiStudioDev.canSweepLegacyRows, false);

    // AI Studio preview MUST NEVER sweep legacy NULL-owner matches even with NODE_ENV=production & flag
    const aiStudioPreview = resolveServerOwnershipIdentity({
      K_SERVICE: 'ais-pre-abc123',
      NODE_ENV: 'production',
      SERVER_DEPLOYMENT_ID: 'preview-custom',
      ALLOW_LEGACY_MATCH_RECOVERY: 'true',
    });
    assert.equal(aiStudioPreview.deploymentId, 'preview-custom');
    assert.equal(aiStudioPreview.canSweepLegacyRows, false);

    // Local developer machine defaults to legacy sweep disabled
    const localDev = resolveServerOwnershipIdentity(
      { NODE_ENV: 'development' },
      'dev-workstation'
    );
    assert.equal(localDev.deploymentId, 'local:dev-workstation');
    assert.equal(localDev.canSweepLegacyRows, false);

    // Explicit non-Cloud-Run designated production host can opt in
    const explicitProd = resolveServerOwnershipIdentity({
      NODE_ENV: 'production',
      SERVER_DEPLOYMENT_ID: 'prod-primary',
      ALLOW_LEGACY_MATCH_RECOVERY: 'true',
    });
    assert.equal(explicitProd.deploymentId, 'prod-primary');
    assert.equal(explicitProd.canSweepLegacyRows, true);
  });

  it('prevents cross-deployment interference between two instances sharing one database (Render vs AI Studio)', async () => {
    const db = createLastDonkeyDb({ url: ':memory:' });
    await db.init();
    activeDb = db;

    const renderProd = new ProfileStore(db, {
      deploymentId: 'render:srv-lastdonkey-prod',
      instanceId: 'inst_render_1',
      leaseTtlMs: 90_000,
      canSweepLegacyRows: true,
    });
    const aiStudioPreview = new ProfileStore(db, {
      deploymentId: 'cloudrun:ais-pre-xyz',
      instanceId: 'inst_aistudio_1',
      leaseTtlMs: 90_000,
      canSweepLegacyRows: false,
    });

    const p1 = await renderProd.createGuestProfile({ nickname: 'Asha', avatarId: 'surili' });
    const p2 = await renderProd.createGuestProfile({ nickname: 'Dev', avatarId: 'gappu' });

    const t0 = 1_700_100_000_000;
    await renderProd.recordMatchStarted({
      matchId: 'render_live_match_1',
      mode: 'online',
      roomCode: 'RND001',
      tableName: 'Production Table',
      difficulty: 'medium',
      startedAt: t0,
      participants: [
        { seatPlayerId: 's1', profilePlayerId: p1.profile.playerId, displayName: 'Asha', playerType: 'human', seatIndex: 0 },
        { seatPlayerId: 's2', profilePlayerId: p2.profile.playerId, displayName: 'Dev', playerType: 'human', seatIndex: 1 },
      ],
    });

    await aiStudioPreview.recordMatchStarted({
      matchId: 'aistudio_preview_match_1',
      mode: 'online',
      roomCode: 'PRE001',
      tableName: 'Preview Table',
      difficulty: 'easy',
      startedAt: t0,
      participants: [
        { seatPlayerId: 's1', profilePlayerId: p1.profile.playerId, displayName: 'Asha', playerType: 'human', seatIndex: 0 },
        { seatPlayerId: 's2', profilePlayerId: p2.profile.playerId, displayName: 'Dev', playerType: 'human', seatIndex: 1 },
      ],
    });

    // Even long after lease expiry, AI Studio preview booting/reconciling NEVER touches Render's match
    assert.equal(await aiStudioPreview.reconcileStaleOngoingMatches(t0 + 600_000), 0);
    // And Render reconciling NEVER touches AI Studio's match
    assert.equal(await renderProd.reconcileStaleOngoingMatches(t0 + 600_000), 0);

    const renderMatch = await renderProd.getMatchSummaryForPlayer('render_live_match_1', p1.profile.playerId);
    const previewMatch = await aiStudioPreview.getMatchSummaryForPlayer('aistudio_preview_match_1', p1.profile.playerId);
    assert.equal(renderMatch?.status, 'ongoing');
    assert.equal(previewMatch?.status, 'ongoing');
  });

  it('handles three-instance rolling deployment and scoped graceful shutdown without corrupting peer matches or safe finishers', async () => {
    const db = createLastDonkeyDb({ url: ':memory:' });
    await db.init();
    activeDb = db;

    // 3 instances sharing one DB: Render Old (A), Render New rolling deploy (B), AI Studio Preview (C)
    const renderOldA = new ProfileStore(db, {
      deploymentId: 'render:srv-prod',
      instanceId: 'inst_render_old_a',
      leaseTtlMs: 90_000,
      canSweepLegacyRows: true,
    });
    const renderNewB = new ProfileStore(db, {
      deploymentId: 'render:srv-prod',
      instanceId: 'inst_render_new_b',
      leaseTtlMs: 90_000,
      canSweepLegacyRows: true,
    });
    const aiStudioC = new ProfileStore(db, {
      deploymentId: 'cloudrun:ais-pre-1',
      instanceId: 'inst_aistudio_c',
      leaseTtlMs: 90_000,
      canSweepLegacyRows: false,
    });

    const p1 = await renderOldA.createGuestProfile({ nickname: 'Asha', avatarId: 'surili' });
    const p2 = await renderOldA.createGuestProfile({ nickname: 'Babloo', avatarId: 'babloo-uncle' });
    const p3 = await renderOldA.createGuestProfile({ nickname: 'Cara', avatarId: 'gappu' });

    const t0 = 1_700_200_000_000;

    // Old Render Instance A hosts Match A where Asha finishes #1 safe and clicks Finish Game
    await renderOldA.recordMatchStarted({
      matchId: 'match_render_old_a',
      mode: 'online',
      roomCode: 'OLDA01',
      tableName: 'Old Instance Table',
      difficulty: 'medium',
      startedAt: t0,
      participants: [
        { seatPlayerId: 's1', profilePlayerId: p1.profile.playerId, displayName: 'Asha', playerType: 'human', seatIndex: 0 },
        { seatPlayerId: 's2', profilePlayerId: p2.profile.playerId, displayName: 'Babloo', playerType: 'human', seatIndex: 1 },
        { seatPlayerId: 's3', profilePlayerId: p3.profile.playerId, displayName: 'Cara', playerType: 'human', seatIndex: 2 },
      ],
    });
    await renderOldA.recordPlayerDepartedSafe({
      matchId: 'match_render_old_a',
      seatPlayerId: 's1',
      finishOrder: 1,
      departedAt: t0 + 10_000,
    });

    // AI Studio Preview Instance C hosts its own match
    await aiStudioC.recordMatchStarted({
      matchId: 'match_aistudio_c',
      mode: 'online',
      roomCode: 'PREV01',
      tableName: 'Preview Table',
      difficulty: 'easy',
      startedAt: t0,
      participants: [
        { seatPlayerId: 's1', profilePlayerId: p1.profile.playerId, displayName: 'Asha', playerType: 'human', seatIndex: 0 },
        { seatPlayerId: 's2', profilePlayerId: p2.profile.playerId, displayName: 'Babloo', playerType: 'human', seatIndex: 1 },
      ],
    });

    // Rolling deploy: New Render Instance B boots while Instance A's lease is fresh
    assert.equal(await renderNewB.reconcileStaleOngoingMatches(t0 + 20_000), 0);

    // New Render Instance B begins accepting traffic and starts Match B
    await renderNewB.recordMatchStarted({
      matchId: 'match_render_new_b',
      mode: 'online',
      roomCode: 'NEWB01',
      tableName: 'New Instance Table',
      difficulty: 'hard',
      startedAt: t0 + 25_000,
      participants: [
        { seatPlayerId: 's2', profilePlayerId: p2.profile.playerId, displayName: 'Babloo', playerType: 'human', seatIndex: 0 },
        { seatPlayerId: 's3', profilePlayerId: p3.profile.playerId, displayName: 'Cara', playerType: 'human', seatIndex: 1 },
      ],
    });

    // Render sends SIGTERM to Old Instance A: its in-memory games do NOT survive process shutdown,
    // so Instance A marks ONLY its own ongoing match interrupted — never touching Instance B or C!
    const shutdownMarked = await renderOldA.markOwnOngoingMatchesInterrupted(t0 + 30_000);
    assert.equal(shutdownMarked, 1);

    // Verify Match A is interrupted, Asha's departed_safe rank #1 is preserved, Babloo is interrupted,
    // and ZERO wins/losses/Donkey were fabricated.
    const ashaMatchA = await renderNewB.getMatchSummaryForPlayer('match_render_old_a', p1.profile.playerId);
    const bablooMatchA = await renderNewB.getMatchSummaryForPlayer('match_render_old_a', p2.profile.playerId);
    assert.equal(ashaMatchA?.status, 'interrupted');
    assert.equal(ashaMatchA?.yourStatus, 'departed_safe');
    assert.equal(ashaMatchA?.yourFinishOrder, 1);
    assert.equal(ashaMatchA?.donkeyName, null);
    assert.equal(bablooMatchA?.status, 'interrupted');
    assert.equal(bablooMatchA?.yourStatus, 'interrupted');
    assert.equal(bablooMatchA?.donkeyName, null);

    // Instance B's match and Instance C's match are completely unaffected!
    assert.equal(
      (await renderNewB.getMatchSummaryForPlayer('match_render_new_b', p2.profile.playerId))?.status,
      'ongoing'
    );
    assert.equal(
      (await aiStudioC.getMatchSummaryForPlayer('match_aistudio_c', p1.profile.playerId))?.status,
      'ongoing'
    );

    // Verify no fabricated stats for Asha, Babloo, or Cara
    const ashaHist = await renderNewB.getProfileWithHistory(p1.profile.playerId);
    assert.deepEqual(ashaHist?.onlineStats, { gamesPlayed: 0, wins: 0, losses: 0, winPercentage: 0 });

    // Match B completes normally on Instance B and clears its lease
    const gs2p = createInitialGameState(
      [
        { id: 's2', name: 'Babloo', type: 'human', avatarId: 'babloo-uncle' },
        { id: 's3', name: 'Cara', type: 'human', avatarId: 'gappu' },
      ],
      {
        customHands: [
          [makeCard('spades', 14)],
          [makeCard('spades', 10), makeCard('hearts', 4)],
        ],
      }
    );
    const afterPlay1 = (playCard(gs2p, 's2', 'spades-14') as { ok: true; state: GameState }).state;
    const afterPlay2 = (playCard(afterPlay1, 's3', 'spades-10') as { ok: true; state: GameState }).state;
    assert.equal(afterPlay2.phase, 'finished');

    await renderNewB.recordMatchCompleted({
      matchId: 'match_render_new_b',
      mode: 'online',
      roomCode: 'NEWB01',
      tableName: 'New Instance Table',
      difficulty: 'hard',
      gameState: afterPlay2,
      participantProfiles: new Map([
        ['s2', p2.profile.playerId],
        ['s3', p3.profile.playerId],
      ]),
      startedAt: t0 + 25_000,
      completedAt: t0 + 40_000,
    });

    const matchBRow = await db.execute(
      `SELECT status, lease_expires_at FROM matches WHERE id = ?`,
      ['match_render_new_b']
    );
    assert.equal(matchBRow.rows[0].status, 'completed');
    assert.equal(matchBRow.rows[0].lease_expires_at, null);

    const bablooHist = await renderNewB.getProfileWithHistory(p2.profile.playerId);
    assert.deepEqual(bablooHist?.onlineStats, { gamesPlayed: 1, wins: 1, losses: 0, winPercentage: 100 });
  });

  it('keeps long-running matches alive via lease renewal and recovers genuinely hard-crashed matches after lease expiry', async () => {
    const db = createLastDonkeyDb({ url: ':memory:' });
    await db.init();
    activeDb = db;

    const instanceA = new ProfileStore(db, {
      deploymentId: 'render:srv-prod',
      instanceId: 'inst_a',
      leaseTtlMs: 90_000,
      canSweepLegacyRows: true,
    });
    const instanceB = new ProfileStore(db, {
      deploymentId: 'render:srv-prod',
      instanceId: 'inst_b',
      leaseTtlMs: 90_000,
      canSweepLegacyRows: true,
    });

    const p1 = await instanceA.createGuestProfile({ nickname: 'Asha', avatarId: 'surili' });
    const p2 = await instanceA.createGuestProfile({ nickname: 'Dev', avatarId: 'gappu' });

    const t0 = 1_700_300_000_000;
    await instanceA.recordMatchStarted({
      matchId: 'long_running_match_1',
      mode: 'online',
      roomCode: 'LONG01',
      tableName: 'Long Table',
      difficulty: 'medium',
      startedAt: t0,
      participants: [
        { seatPlayerId: 's1', profilePlayerId: p1.profile.playerId, displayName: 'Asha', playerType: 'human', seatIndex: 0 },
        { seatPlayerId: 's2', profilePlayerId: p2.profile.playerId, displayName: 'Dev', playerType: 'human', seatIndex: 1 },
      ],
    });

    // Idle call with empty array does zero work
    assert.equal(await instanceA.renewMatchLeases([], t0 + 10_000), 0);

    // Instance A renews at +30s and +60s -> lease pushed to t0 + 150s
    assert.equal(await instanceA.renewMatchLeases(['long_running_match_1'], t0 + 30_000), 1);
    assert.equal(await instanceA.renewMatchLeases(['long_running_match_1'], t0 + 60_000), 1);

    // Instance B cannot renew Instance A's match
    assert.equal(await instanceB.renewMatchLeases(['long_running_match_1'], t0 + 70_000), 0);

    // At t0 + 149s (still within renewed lease), Instance B must NOT interrupt it
    assert.equal(await instanceB.reconcileStaleOngoingMatches(t0 + 149_000), 0);

    // Instance A hard-crashes (SIGKILL/OOM) without graceful shutdown; once lease expires at t0 + 150s,
    // Instance B recovers it cleanly without fabricating results.
    await instanceA.recordPlayerDepartedSafe({
      matchId: 'long_running_match_1',
      seatPlayerId: 's1',
      finishOrder: 1,
      departedAt: t0 + 55_000,
    });
    assert.equal(await instanceB.reconcileStaleOngoingMatches(t0 + 150_001), 1);

    const p1Summary = await instanceB.getMatchSummaryForPlayer('long_running_match_1', p1.profile.playerId);
    const p2Summary = await instanceB.getMatchSummaryForPlayer('long_running_match_1', p2.profile.playerId);
    assert.equal(p1Summary?.status, 'interrupted');
    assert.equal(p1Summary?.yourStatus, 'departed_safe');
    assert.equal(p1Summary?.yourFinishOrder, 1);
    assert.equal(p1Summary?.donkeyName, null);
    assert.equal(p2Summary?.status, 'interrupted');
    assert.equal(p2Summary?.yourStatus, 'interrupted');
    assert.deepEqual((await instanceB.getProfileWithHistory(p1.profile.playerId))?.onlineStats, {
      gamesPlayed: 0,
      wins: 0,
      losses: 0,
      winPercentage: 0,
    });
  });

  it('is race-safe when a match lease is renewed or the match completes concurrently during stale-match recovery', async () => {
    const db = createLastDonkeyDb({ url: ':memory:' });
    await db.init();
    activeDb = db;

    const ownerA = new ProfileStore(db, {
      deploymentId: 'render:srv-prod',
      instanceId: 'inst_owner_a',
      leaseTtlMs: 90_000,
      canSweepLegacyRows: true,
    });

    const p1 = await ownerA.createGuestProfile({ nickname: 'Asha', avatarId: 'surili' });
    const p2 = await ownerA.createGuestProfile({ nickname: 'Dev', avatarId: 'gappu' });

    const t0 = 1_700_400_000_000;
    const expireAt = t0 + 95_000; // slightly past initial 90s lease

    // Case 1: Lease is renewed right after sweeper's SELECT and right BEFORE sweeper's batchWrite
    await ownerA.recordMatchStarted({
      matchId: 'match_race_renew_1',
      mode: 'online',
      roomCode: 'RACE01',
      tableName: 'Race Renewal Table',
      difficulty: 'easy',
      startedAt: t0,
      participants: [
        { seatPlayerId: 's1', profilePlayerId: p1.profile.playerId, displayName: 'Asha', playerType: 'human', seatIndex: 0 },
        { seatPlayerId: 's2', profilePlayerId: p2.profile.playerId, displayName: 'Dev', playerType: 'human', seatIndex: 1 },
      ],
    });

    let interceptedRenew = false;
    const racingDbForRenew: LastDonkeyDb = {
      ...db,
      batchWrite: async (statements) => {
        if (!interceptedRenew) {
          interceptedRenew = true;
          // Owner A renews lease concurrently right before Sweeper B executes its conditional UPDATE!
          const renewed = await ownerA.renewMatchLeases(['match_race_renew_1'], expireAt + 10);
          assert.equal(renewed, 1);
        }
        return db.batchWrite(statements);
      },
    };
    const sweeperB1 = new ProfileStore(racingDbForRenew, {
      deploymentId: 'render:srv-prod',
      instanceId: 'inst_sweeper_b1',
      leaseTtlMs: 90_000,
      canSweepLegacyRows: true,
    });

    const affectedAfterRenew = await sweeperB1.reconcileStaleOngoingMatches(expireAt);
    assert.equal(interceptedRenew, true);
    assert.equal(affectedAfterRenew, 0, 'Concurrently renewed match must NOT be interrupted');

    const renewMatchRow = await db.execute(
      `SELECT status, lease_expires_at FROM matches WHERE id = ?`,
      ['match_race_renew_1']
    );
    assert.equal(renewMatchRow.rows[0].status, 'ongoing');
    assert.equal(Number(renewMatchRow.rows[0].lease_expires_at), expireAt + 10 + 90_000);
    const renewParticipants = await db.execute(
      `SELECT participation_status FROM match_participants WHERE match_id = ?`,
      ['match_race_renew_1']
    );
    for (const row of renewParticipants.rows) {
      assert.equal(row.participation_status, 'playing');
    }

    // Case 2: Match completes normally right after sweeper's SELECT and right BEFORE sweeper's batchWrite
    await ownerA.recordMatchStarted({
      matchId: 'match_race_complete_1',
      mode: 'online',
      roomCode: 'RACE02',
      tableName: 'Race Complete Table',
      difficulty: 'easy',
      startedAt: t0,
      participants: [
        { seatPlayerId: 's1', profilePlayerId: p1.profile.playerId, displayName: 'Asha', playerType: 'human', seatIndex: 0 },
        { seatPlayerId: 's2', profilePlayerId: p2.profile.playerId, displayName: 'Dev', playerType: 'human', seatIndex: 1 },
      ],
    });

    const gs2p = createInitialGameState(
      [
        { id: 's1', name: 'Asha', type: 'human', avatarId: 'surili' },
        { id: 's2', name: 'Dev', type: 'human', avatarId: 'gappu' },
      ],
      {
        customHands: [
          [makeCard('spades', 14)],
          [makeCard('spades', 10), makeCard('hearts', 4)],
        ],
      }
    );
    const gsAfter1 = (playCard(gs2p, 's1', 'spades-14') as { ok: true; state: GameState }).state;
    const gsDone = (playCard(gsAfter1, 's2', 'spades-10') as { ok: true; state: GameState }).state;

    let interceptedComplete = false;
    const racingDbForComplete: LastDonkeyDb = {
      ...db,
      batchWrite: async (statements) => {
        if (!interceptedComplete) {
          interceptedComplete = true;
          await ownerA.recordMatchCompleted({
            matchId: 'match_race_complete_1',
            mode: 'online',
            roomCode: 'RACE02',
            tableName: 'Race Complete Table',
            difficulty: 'easy',
            gameState: gsDone,
            participantProfiles: new Map([
              ['s1', p1.profile.playerId],
              ['s2', p2.profile.playerId],
            ]),
            startedAt: t0,
            completedAt: expireAt + 10,
          });
        }
        return db.batchWrite(statements);
      },
    };
    const sweeperB2 = new ProfileStore(racingDbForComplete, {
      deploymentId: 'render:srv-prod',
      instanceId: 'inst_sweeper_b2',
      leaseTtlMs: 90_000,
      canSweepLegacyRows: true,
    });

    const affectedAfterComplete = await sweeperB2.reconcileStaleOngoingMatches(expireAt);
    assert.equal(interceptedComplete, true);
    assert.equal(affectedAfterComplete, 0, 'Concurrently completed match must NOT be interrupted');

    const p1DoneSummary = await ownerA.getMatchSummaryForPlayer('match_race_complete_1', p1.profile.playerId);
    assert.equal(p1DoneSummary?.status, 'completed');
    assert.equal(p1DoneSummary?.outcome, 'win');
    assert.equal(p1DoneSummary?.donkeyName, 'Dev');
  });

  it('restricts legacy NULL-owner row recovery strictly to designated production deployment after legacyStaleMs', async () => {
    const db = createLastDonkeyDb({ url: ':memory:' });
    await db.init();
    activeDb = db;

    const aiStudioDev = new ProfileStore(db, {
      deploymentId: 'cloudrun:ais-dev-1',
      instanceId: 'inst_ais_dev',
      canSweepLegacyRows: false,
    });
    const aiStudioPreview = new ProfileStore(db, {
      deploymentId: 'cloudrun:ais-pre-1',
      instanceId: 'inst_ais_pre',
      canSweepLegacyRows: false,
    });
    const renderProd = new ProfileStore(db, {
      deploymentId: 'render:srv-prod',
      instanceId: 'inst_render_prod',
      legacyStaleMs: 300_000,
      canSweepLegacyRows: true,
    });

    const p1 = await renderProd.createGuestProfile({ nickname: 'Asha', avatarId: 'surili' });
    const t0 = 1_700_500_000_000;

    // Seed a pre-migration row with NULL ownership & lease columns
    await db.batchWrite([
      {
        sql: `INSERT INTO matches (
          id, mode, status, room_code, table_name, difficulty, player_count,
          tricks_played, standings_json, finish_groups_json, started_at, completed_at, updated_at,
          owner_deployment_id, owner_instance_id, lease_expires_at
        ) VALUES ('legacy_match_001', 'online', 'ongoing', 'LEG001', 'Legacy Table', 'easy', 2, 0, '[]', '[]', ?, NULL, ?, NULL, NULL, NULL)`,
        args: [t0, t0],
      },
      {
        sql: `INSERT INTO match_participants (
          match_id, seat_player_id, profile_player_id, display_name, player_type,
          seat_index, participation_status, finish_order, is_win, is_loss, departed_at
        ) VALUES ('legacy_match_001', 's1', ?, 'Asha', 'human', 0, 'playing', NULL, NULL, NULL, NULL)`,
        args: [p1.profile.playerId],
      },
    ]);

    // AI Studio dev & preview MUST NEVER sweep legacy NULL-owner rows even hours later
    assert.equal(await aiStudioDev.reconcileStaleOngoingMatches(t0 + 3_600_000), 0);
    assert.equal(await aiStudioPreview.reconcileStaleOngoingMatches(t0 + 3_600_000), 0);

    // Render production respects legacyStaleMs (does not prematurely interrupt a recently-updated legacy row)
    assert.equal(await renderProd.reconcileStaleOngoingMatches(t0 + 120_000), 0);

    // Once older than legacyStaleMs, Render production cleanly recovers the legacy row
    assert.equal(await renderProd.reconcileStaleOngoingMatches(t0 + 300_001), 1);

    const legacyAfter = await renderProd.getMatchSummaryForPlayer('legacy_match_001', p1.profile.playerId);
    assert.equal(legacyAfter?.status, 'interrupted');
    assert.equal(legacyAfter?.yourStatus, 'interrupted');
    assert.equal(legacyAfter?.donkeyName, null);
  });

  it('migrates legacy schema safely under concurrent multi-instance initialization and repeated init() calls', async () => {
    assert.equal(
      isDuplicateColumnError(new Error('SQLITE_ERROR: duplicate column name: owner_deployment_id')),
      true
    );
    assert.equal(isDuplicateColumnError(new Error('SQLITE_CONSTRAINT: UNIQUE constraint failed')), false);

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lastdonkey-mig-'));
    const dbPath = path.join(tmpDir, 'shared.db');
    const url = `file:${dbPath}`;

    const seedDb = createLastDonkeyDb({ url });
    const db1 = createLastDonkeyDb({ url });
    const db2 = createLastDonkeyDb({ url });
    const db3 = createLastDonkeyDb({ url });

    try {
      // Create legacy matches table WITHOUT the 3 ownership/lease columns
      await seedDb.batchWrite([
        `CREATE TABLE players (
          id TEXT PRIMARY KEY,
          secret_hash TEXT NOT NULL,
          recovery_code_hash TEXT NOT NULL UNIQUE,
          nickname TEXT NOT NULL,
          avatar_id TEXT NOT NULL,
          is_guest INTEGER NOT NULL DEFAULT 1,
          auth_provider TEXT,
          auth_subject TEXT,
          linked_at INTEGER,
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        )`,
        `CREATE TABLE matches (
          id TEXT PRIMARY KEY,
          mode TEXT NOT NULL,
          status TEXT NOT NULL,
          room_code TEXT,
          table_name TEXT,
          difficulty TEXT NOT NULL,
          player_count INTEGER NOT NULL,
          donkey_seat_player_id TEXT,
          donkey_name TEXT,
          end_reason TEXT,
          tricks_played INTEGER NOT NULL DEFAULT 0,
          standings_json TEXT,
          finish_groups_json TEXT,
          started_at INTEGER NOT NULL,
          completed_at INTEGER,
          updated_at INTEGER NOT NULL
        )`,
        `CREATE TABLE match_participants (
          match_id TEXT NOT NULL,
          seat_player_id TEXT NOT NULL,
          profile_player_id TEXT,
          display_name TEXT NOT NULL,
          player_type TEXT NOT NULL,
          avatar_id TEXT,
          avatar_color TEXT,
          seat_index INTEGER NOT NULL,
          participation_status TEXT NOT NULL,
          finish_order INTEGER,
          is_win INTEGER,
          is_loss INTEGER,
          departed_at INTEGER,
          PRIMARY KEY (match_id, seat_player_id)
        )`,
      ]);

      // Three server instances initialize concurrently against the same legacy DB
      await Promise.all([db1.init(), db2.init(), db3.init()]);

      // Repeated initialization after migration remains completely idempotent
      await db1.init();
      await db2.init();

      const cols = await db1.execute(`PRAGMA table_info(matches)`);
      const colNames = new Set(cols.rows.map((r) => String(r.name)));
      assert.equal(colNames.has('owner_deployment_id'), true);
      assert.equal(colNames.has('owner_instance_id'), true);
      assert.equal(colNames.has('lease_expires_at'), true);

      const idx = await db1.execute(
        `SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'idx_matches_owner_lease'`
      );
      assert.equal(idx.rows.length, 1);

      // Explicitly simulate a duplicate-column race during ALTER TABLE (as can occur on remote libSQL
      // when two instances read PRAGMA table_info before either commits ALTER TABLE)
      const raceDb = createLastDonkeyDb({ url });
      try {
        const origExecute = raceDb.client.execute.bind(raceDb.client);
        let fakedStalePragma = false;
        (raceDb.client as unknown as { execute: (stmt: InStatement) => ReturnType<typeof origExecute> }).execute = async (
          stmt: InStatement
        ) => {
          const sqlText = typeof stmt === 'string' ? stmt : stmt.sql;
          if (!fakedStalePragma && sqlText.includes('PRAGMA table_info(matches)')) {
            fakedStalePragma = true;
            const realInfo = await origExecute(stmt);
            return {
              ...realInfo,
              rows: realInfo.rows.filter(
                (r) =>
                  r.name !== 'owner_deployment_id' &&
                  r.name !== 'owner_instance_id' &&
                  r.name !== 'lease_expires_at'
              ),
            };
          }
          return origExecute(stmt);
        };
        // This forces ALTER TABLE ADD COLUMN on already-migrated columns, triggering real SQLite
        // "duplicate column name" errors which db.init() must gracefully tolerate.
        await raceDb.init();
      } finally {
        raceDb.close();
      }
    } finally {
      seedDb.close();
      db1.close();
      db2.close();
      db3.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('tracks active online match IDs on RoomManager only while rooms are playing', () => {
    const manager = new RoomManager(
      {
        onRoomUpdated: () => {},
        onNotification: () => {},
        onRoomClosed: () => {},
      },
      { cleanupIntervalMs: 0, botDelayMs: 60_000, trickSuccessDelayMs: 60_000, trickFailDelayMs: 60_000 }
    );

    try {
      assert.deepEqual(manager.getActiveOnlineMatchIds(), []);
      const created = manager.createRoom({
        playerName: 'Asha',
        tableName: 'Lease Room',
        visibility: 'private',
        capacity: 2,
        difficulty: 'easy',
      });
      assert.equal(created.ok, true);
      if (!created.ok) return;

      // Waiting room has no active match ID
      assert.deepEqual(manager.getActiveOnlineMatchIds(), []);

      const botRes = manager.addBot(created.room.roomCode, created.playerId);
      assert.equal(botRes.ok, true);
      const startRes = manager.startGame(created.room.roomCode, created.playerId);
      assert.equal(startRes.ok, true);

      const activeIds = manager.getActiveOnlineMatchIds();
      assert.equal(activeIds.length, 1);
      assert.equal(typeof activeIds[0], 'string');
      assert.ok(activeIds[0].length >= 8);

      // Exiting a 2P game ends it immediately -> room moves to 'finished' -> no longer active
      const exitRes = manager.voluntaryExitInGame(created.room.roomCode, created.playerId);
      assert.equal(exitRes.ok, true);
      assert.deepEqual(manager.getActiveOnlineMatchIds(), []);
    } finally {
      manager.disposeAll();
    }
  });

  it('maintains atomic match/participant consistency under parallel multi-connection renewal vs recovery', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lastdonkey-race-'));
    const dbPath = path.join(tmpDir, 'shared-race.db');
    const url = `file:${dbPath}`;

    const dbA = createLastDonkeyDb({ url });
    const dbB = createLastDonkeyDb({ url });

    try {
      await dbA.init();
      await dbB.init();

      const storeA = new ProfileStore(dbA, {
        deploymentId: 'render:srv-prod',
        instanceId: 'inst_parallel_a',
        leaseTtlMs: 90_000,
        canSweepLegacyRows: true,
      });
      const storeB = new ProfileStore(dbB, {
        deploymentId: 'render:srv-prod',
        instanceId: 'inst_parallel_b',
        leaseTtlMs: 90_000,
        canSweepLegacyRows: true,
      });

      const p1 = await storeA.createGuestProfile({ nickname: 'Asha', avatarId: 'surili' });
      const p2 = await storeA.createGuestProfile({ nickname: 'Dev', avatarId: 'gappu' });

      const t0 = 1_700_600_000_000;
      const expireAt = t0 + 95_000;

      await storeA.recordMatchStarted({
        matchId: 'parallel_match_001',
        mode: 'online',
        roomCode: 'PAR001',
        tableName: 'Parallel Table',
        difficulty: 'medium',
        startedAt: t0,
        participants: [
          { seatPlayerId: 's1', profilePlayerId: p1.profile.playerId, displayName: 'Asha', playerType: 'human', seatIndex: 0 },
          { seatPlayerId: 's2', profilePlayerId: p2.profile.playerId, displayName: 'Dev', playerType: 'human', seatIndex: 1 },
        ],
      });

      // Run renewal and stale-match recovery concurrently across two separate DB connections
      const [renewed, recovered] = await Promise.all([
        storeA.renewMatchLeases(['parallel_match_001'], expireAt + 50),
        storeB.reconcileStaleOngoingMatches(expireAt),
      ]);

      // Exactly one operation must win cleanly; match and participant statuses must never diverge
      assert.equal(renewed + recovered, 1);

      const matchRow = await dbA.execute(
        `SELECT status, lease_expires_at FROM matches WHERE id = ?`,
        ['parallel_match_001']
      );
      const partRows = await dbA.execute(
        `SELECT participation_status FROM match_participants WHERE match_id = ?`,
        ['parallel_match_001']
      );

      if (matchRow.rows[0].status === 'ongoing') {
        assert.equal(renewed, 1);
        assert.equal(recovered, 0);
        assert.equal(Number(matchRow.rows[0].lease_expires_at), expireAt + 50 + 90_000);
        for (const r of partRows.rows) {
          assert.equal(r.participation_status, 'playing');
        }
      } else {
        assert.equal(matchRow.rows[0].status, 'interrupted');
        assert.equal(recovered, 1);
        assert.equal(renewed, 0);
        assert.equal(matchRow.rows[0].lease_expires_at, null);
        for (const r of partRows.rows) {
          assert.equal(r.participation_status, 'interrupted');
        }
      }
    } finally {
      dbA.close();
      dbB.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('prevents unhandled rejections when shutdown persistence times out right before db.close()', async () => {
    const db = createLastDonkeyDb({ url: ':memory:' });
    await db.init();
    activeDb = db;

    let releaseDelayedWrite!: () => void;
    const delayedDb: LastDonkeyDb = {
      ...db,
      batchWrite: async (statements) => {
        await new Promise<void>((resolve) => {
          releaseDelayedWrite = resolve;
        });
        return db.batchWrite(statements);
      },
    };

    const store = new ProfileStore(delayedDb, {
      deploymentId: 'render:srv-prod',
      instanceId: 'inst_shutdown_timeout',
    });
    const p1 = await store.createGuestProfile({ nickname: 'Asha', avatarId: 'surili' });
    await db.batchWrite([
      {
        sql: `INSERT INTO matches (
          id, mode, status, room_code, table_name, difficulty, player_count,
          tricks_played, standings_json, finish_groups_json, started_at, completed_at, updated_at,
          owner_deployment_id, owner_instance_id, lease_expires_at
        ) VALUES ('shutdown_race_1', 'online', 'ongoing', 'SHT001', 'Shutdown Table', 'easy', 2, 0, '[]', '[]', 1000, NULL, 1000, 'render:srv-prod', 'inst_shutdown_timeout', 91000)`,
        args: [],
      },
      {
        sql: `INSERT INTO match_participants (
          match_id, seat_player_id, profile_player_id, display_name, player_type,
          seat_index, participation_status, finish_order, is_win, is_loss, departed_at
        ) VALUES ('shutdown_race_1', 's1', ?, 'Asha', 'human', 0, 'playing', NULL, NULL, NULL, NULL)`,
        args: [p1.profile.playerId],
      },
    ]);

    let unhandledCount = 0;
    const onUnhandled = () => {
      unhandledCount += 1;
    };
    process.on('unhandledRejection', onUnhandled);

    try {
      // Mirrors server.ts gracefulShutdown pattern: attach .catch() before Promise.race
      const persistPromise = store.markOwnOngoingMatchesInterrupted().catch(() => -2);
      const raceResult = await Promise.race<number>([
        persistPromise,
        new Promise<number>((resolve) => setTimeout(() => resolve(-1), 15)),
      ]);
      assert.equal(raceResult, -1);

      // Close DB while delayed batchWrite is still pending, then release it so it rejects
      db.close();
      activeDb = null;
      releaseDelayedWrite();

      const settled = await persistPromise;
      assert.equal(settled, -2);
      await new Promise((resolve) => setTimeout(resolve, 10));
      assert.equal(unhandledCount, 0);
    } finally {
      process.off('unhandledRejection', onUnhandled);
    }
  });
});


