import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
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
import { createLastDonkeyDb, type LastDonkeyDb } from './db.ts';
import { normalizeRecoveryCode, ProfileStore } from './profileStore.ts';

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
    const { store } = await createMemoryStore();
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

    // Also start an online match that gets interrupted by a server restart
    await store.recordMatchStarted({
      matchId: 'online_interrupted_001',
      mode: 'online',
      roomCode: 'CRSH99',
      tableName: 'Crash Test',
      difficulty: 'medium',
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

    const interruptedCount = await store.markInterruptedOngoingMatchesOnStartup();
    assert.equal(interruptedCount, 1);

    const summary = await store.getProfileWithHistory(guest.profile.playerId);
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

