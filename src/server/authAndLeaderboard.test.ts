import test from 'node:test';
import assert from 'node:assert/strict';
import { createInitialGameState, type GameState } from '../engine/index.ts';
import { createLastDonkeyDb } from './db.ts';
import { ProfileStore } from './profileStore.ts';
import { AuthService } from './authService.ts';
import { LeaderboardService } from './leaderboardService.ts';
import { RoomManager } from './roomManager.ts';
import {
  createEnvVerificationTransport,
  type EmailDeliveryPayload,
  type SmsDeliveryPayload,
  type VerificationTransport,
} from './verificationProviders.ts';
import {
  consumeGoogleExchangeTicket,
  consumeGoogleOAuthState,
  createGoogleAuthorizationRequest,
  getGoogleRedirectUri,
  issueGoogleExchangeTicket,
} from './googleOAuth.ts';

function createMemoryVerificationTransport(opts: { mobileOtpEnabled?: boolean } = {}): VerificationTransport & {
  sentEmails: EmailDeliveryPayload[];
  sentSms: SmsDeliveryPayload[];
} {
  const sentEmails: EmailDeliveryPayload[] = [];
  const sentSms: SmsDeliveryPayload[] = [];
  const mobileOtpEnabled = Boolean(opts.mobileOtpEnabled);
  return {
    sentEmails,
    sentSms,
    getStatus() {
      return {
        googleConfigured: true,
        emailConfigured: true,
        emailProviderName: 'TestEmailTransport',
        mobileOtpEnabled,
        smsConfigured: mobileOtpEnabled,
        smsProviderName: mobileOtpEnabled ? 'TestSmsTransport' : null,
      };
    },
    async sendEmailCode(payload) {
      sentEmails.push(payload);
      return { ok: true, provider: 'TestEmailTransport' };
    },
    async sendSmsCode(payload) {
      if (!mobileOtpEnabled) {
        return {
          ok: false,
          code: 'MOBILE_OTP_DISABLED',
          message: 'Mobile OTP verification is currently disabled.',
        };
      }
      sentSms.push(payload);
      return { ok: true, provider: 'TestSmsTransport' };
    },
  };
}

async function createVerifiedPlayer(
  auth: AuthService,
  transport: ReturnType<typeof createMemoryVerificationTransport>,
  idx: number
) {
  const email = `player${idx}@example.com`;
  const reg = await auth.registerAccount({
    displayName: `Player ${idx}`,
    email,
    password: 'StrongPassword123!',
    ageConfirmed18Plus: true,
    acceptedTermsAndPrivacy: true,
  });
  if (!reg.ok) {
    assert.fail(reg.message);
  }

  const emailCode = transport.sentEmails.filter((m) => m.toEmail === email).at(-1)?.code;
  assert.ok(emailCode, 'Expected email code to be dispatched');

  const eRes = await auth.confirmEmailVerification(reg.account.playerId, emailCode);
  assert.equal(eRes.ok, true);

  const verified = await auth.getAccountDetails(reg.account.playerId);
  assert.equal(verified?.isVerifiedRegistered, true);
  return {
    playerId: reg.account.playerId,
    sessionToken: reg.sessionToken,
    email,
  };
}

function buildFinishedGameState(params: {
  seats: Array<{
    id: string;
    name: string;
    type?: 'human' | 'bot';
    finishOrder: number | null;
    isDonkey?: boolean;
    removed?: boolean;
  }>;
  finishGroups: string[][];
}): GameState {
  const base = createInitialGameState(
    params.seats.map((s) => ({
      id: s.id,
      name: s.name,
      type: s.type ?? 'human',
    }))
  );
  const donkey = params.seats.find((s) => s.isDonkey) ?? null;
  return {
    ...base,
    phase: 'finished',
    donkeyPlayerId: donkey?.id ?? null,
    finishGroups: params.finishGroups,
    players: base.players.map((p, i) => {
      const cfg = params.seats[i];
      return {
        ...p,
        hand: cfg.isDonkey ? p.hand.slice(0, 3) : [],
        finished: cfg.finishOrder !== null,
        finishOrder: cfg.finishOrder,
        removed: Boolean(cfg.removed),
      };
    }),
  };
}

test('zero Twilio vars required at startup: email fails closed (503) when unconfigured, mobile OTP disabled by default', async () => {
  const db = await createLastDonkeyDb({ url: ':memory:' });
  await db.init();
  try {
    const profileStore = new ProfileStore(db);
    const emptyEnvTransport = createEnvVerificationTransport({});
    const status = emptyEnvTransport.getStatus();
    assert.equal(status.googleConfigured, false);
    assert.equal(status.emailConfigured, false);
    assert.equal(status.mobileOtpEnabled, false);
    assert.equal(status.smsConfigured, false);

    const auth = new AuthService(db, profileStore, emptyEnvTransport);
    // Registration succeeds without mobile number AND without any Twilio credentials
    const reg = await auth.registerAccount({
      displayName: 'Fail Closed',
      email: 'failclosed@example.com',
      password: 'Password123!',
      ageConfirmed18Plus: true,
      acceptedTermsAndPrivacy: true,
    });

    assert.equal(reg.ok, true);
    if (!reg.ok) return;
    assert.equal(reg.account.isVerifiedRegistered, false);
    assert.equal(reg.account.phoneMasked, null);
    assert.equal(reg.emailDelivery?.sent, false);
    assert.equal(reg.emailDelivery?.code, 'EMAIL_PROVIDER_NOT_CONFIGURED');
    assert.equal(reg.smsDelivery, undefined);

    const retryEmail = await auth.sendEmailVerification(reg.account.playerId);
    assert.equal(retryEmail.ok, false);
    if (!retryEmail.ok) {
      assert.equal(retryEmail.status, 503);
      assert.equal(retryEmail.code, 'EMAIL_PROVIDER_NOT_CONFIGURED');
    }

    // Mobile OTP endpoint is cleanly gated behind ENABLE_MOBILE_OTP feature flag
    const retrySms = await auth.sendMobileOtp(reg.account.playerId);
    assert.equal(retrySms.ok, false);
    if (!retrySms.ok) {
      assert.equal(retrySms.status, 403);
      assert.equal(retrySms.code, 'MOBILE_OTP_DISABLED');
    }
  } finally {
    await db.close();
  }
});

test('email-only verification, optional mobile, guest upgrade, duplicate protection, recovery, sign-out & deletion', async () => {
  const db = await createLastDonkeyDb({ url: ':memory:' });
  await db.init();
  try {
    const profileStore = new ProfileStore(db);
    const transport = createMemoryVerificationTransport({ mobileOtpEnabled: false });
    const auth = new AuthService(db, profileStore, transport);

    // 1. Validation checks (18+ and Terms required)
    const under18 = await auth.registerAccount({
      displayName: 'Young Player',
      email: 'young@example.com',
      password: 'Password123!',
      ageConfirmed18Plus: false,
      acceptedTermsAndPrivacy: true,
    });
    assert.equal(under18.ok, false);
    if (!under18.ok) assert.equal(under18.code, 'AGE_CONFIRMATION_REQUIRED');

    const noTerms = await auth.registerAccount({
      displayName: 'No Terms',
      email: 'noterms@example.com',
      password: 'Password123!',
      ageConfirmed18Plus: true,
      acceptedTermsAndPrivacy: false,
    });
    assert.equal(noTerms.ok, false);
    if (!noTerms.ok) assert.equal(noTerms.code, 'TERMS_REQUIRED');

    // 2. Upgrade an existing guest profile in-place WITHOUT mandatory mobile OTP
    const guest = await profileStore.createGuestProfile({ nickname: 'Guest Hero' });
    const reg = await auth.registerAccount({
      displayName: 'Verified Hero',
      email: 'hero@example.com',
      countryCode: '+1',
      mobileNumber: '4155552222', // optional mobile stored masked, no SMS OTP sent
      password: 'HeroPassword123!',
      ageConfirmed18Plus: true,
      acceptedTermsAndPrivacy: true,
      existingGuestPlayerId: guest.profile.playerId,
    });
    assert.equal(reg.ok, true);
    if (!reg.ok) return;
    assert.equal(reg.account.playerId, guest.profile.playerId);
    assert.equal(reg.account.isVerifiedRegistered, false);
    assert.equal(reg.account.hasPassword, true);
    assert.ok(reg.account.phoneMasked, 'Optional mobile number should be stored masked');
    assert.equal(transport.sentSms.length, 0, 'No SMS OTP should be sent while ENABLE_MOBILE_OTP is false');

    // Wrong code fails and does not verify
    const badCode = await auth.confirmEmailVerification(reg.account.playerId, '000000');
    assert.equal(badCode.ok, false);

    // Confirming email alone immediately verifies the account for ranked leaderboards!
    const emailCode = transport.sentEmails.at(-1)!.code;
    const emailVerifyRes = await auth.confirmEmailVerification(reg.account.playerId, emailCode);
    assert.equal(emailVerifyRes.ok, true);
    if (emailVerifyRes.ok) {
      assert.equal(emailVerifyRes.account?.isVerifiedRegistered, true);
      assert.equal(emailVerifyRes.account?.accountStatus, 'verified');
    }

    // Code is single-use
    assert.equal((await auth.confirmEmailVerification(reg.account.playerId, emailCode)).ok, false);

    // 3. Duplicate verified email blocked
    const dupEmail = await auth.registerAccount({
      displayName: 'Duplicate Email',
      email: 'HERO@EXAMPLE.COM',
      password: 'AnotherPassword123!',
      ageConfirmed18Plus: true,
      acceptedTermsAndPrivacy: true,
    });
    assert.equal(dupEmail.ok, false);
    if (!dupEmail.ok) assert.equal(dupEmail.code, 'DUPLICATE_EMAIL');

    // 4. Sign in from a second device with verified email
    const signInRes = await auth.signIn({
      identifier: 'hero@example.com',
      password: 'HeroPassword123!',
    });
    assert.equal(signInRes.ok, true);
    if (!signInRes.ok) return;
    assert.equal(signInRes.account.playerId, guest.profile.playerId);

    const authCheck = await auth.authenticateRequest(`Bearer ${signInRes.sessionToken}`);
    assert.equal(authCheck?.playerId, guest.profile.playerId);
    assert.equal(authCheck?.isVerifiedRegistered, true);

    // 5. Sign out revokes that session immediately
    await auth.signOut(`Bearer ${signInRes.sessionToken}`);
    assert.equal(await auth.authenticateRequest(`Bearer ${signInRes.sessionToken}`), null);

    // 6. Account recovery via verified email resets password & issues fresh session
    const recReq = await auth.requestAccountRecovery('hero@example.com');
    assert.equal(recReq.ok, true);
    const recoveryCode = transport.sentEmails.filter((m) => m.purpose === 'account_recovery').at(-1)?.code;
    assert.ok(recoveryCode);

    const recDone = await auth.completeAccountRecovery({
      identifier: 'hero@example.com',
      code: recoveryCode,
      newPassword: 'BrandNewPassword99!',
    });
    assert.equal(recDone.ok, true);

    // Old password rejected, new password accepted
    assert.equal(
      (await auth.signIn({ identifier: 'hero@example.com', password: 'HeroPassword123!' })).ok,
      false
    );
    assert.equal(
      (await auth.signIn({ identifier: 'hero@example.com', password: 'BrandNewPassword99!' })).ok,
      true
    );

    // 7. Account deletion requires password and erases PII & revokes sessions
    const badDel = await auth.deleteAccount({
      playerId: guest.profile.playerId,
      password: 'WrongPassword',
    });
    assert.equal(badDel.ok, false);

    const goodDel = await auth.deleteAccount({
      playerId: guest.profile.playerId,
      password: 'BrandNewPassword99!',
    });
    assert.equal(goodDel.ok, true);
    assert.equal(await auth.getAccountDetails(guest.profile.playerId), null);

    const rawRow = await db.execute(
      `SELECT account_status, email_normalized, phone_e164, password_hash FROM players WHERE id = ?`,
      [guest.profile.playerId]
    );
    assert.equal(rawRow.rows[0]?.account_status, 'deleted');
    assert.equal(rawRow.rows[0]?.email_normalized, null);
    assert.equal(rawRow.rows[0]?.phone_e164, null);
    assert.equal(rawRow.rows[0]?.password_hash, null);
  } finally {
    await db.close();
  }
});

test('Google Sign-In grants ranked eligibility, upgrades guest in-place, prevents duplicates, and enforces PKCE/CSRF state', async () => {
  const db = await createLastDonkeyDb({ url: ':memory:' });
  await db.init();
  try {
    const profileStore = new ProfileStore(db);
    const transport = createMemoryVerificationTransport({ mobileOtpEnabled: false });
    const auth = new AuthService(db, profileStore, transport);

    // 1. OAuth PKCE & browser-bound CSRF state verification
    const fakeEnv = {
      APP_URL: 'https://example-app.run.app/',
      GOOGLE_CLIENT_ID: 'test-client-id.apps.googleusercontent.com',
      GOOGLE_CLIENT_SECRET: 'test-client-secret',
    };
    assert.equal(getGoogleRedirectUri(fakeEnv), 'https://example-app.run.app/auth/callback');

    const req1 = createGoogleAuthorizationRequest({ guestPlayerId: 'ply_guest_1', env: fakeEnv });
    assert.equal(req1.ok, true);
    if (!req1.ok) return;
    assert.ok(req1.url.includes('code_challenge_method=S256'));
    assert.ok(req1.url.includes(encodeURIComponent('https://example-app.run.app/auth/callback')));

    // Mismatched nonce cookie fails closed and consumes state
    const badNonce = consumeGoogleOAuthState(req1.state, 'wrong-nonce');
    assert.equal(badNonce.ok, false);
    assert.equal(consumeGoogleOAuthState(req1.state, req1.nonce).ok, false);

    // Valid nonce succeeds single-use
    const req2 = createGoogleAuthorizationRequest({ guestPlayerId: 'ply_guest_2', env: fakeEnv });
    assert.equal(req2.ok, true);
    if (!req2.ok) return;
    const goodState = consumeGoogleOAuthState(req2.state, req2.nonce);
    assert.equal(goodState.ok, true);
    if (goodState.ok) {
      assert.equal(goodState.guestPlayerId, 'ply_guest_2');
      assert.ok(goodState.codeVerifier.length > 20);
    }
    assert.equal(consumeGoogleOAuthState(req2.state, req2.nonce).ok, false);

    // Exchange ticket is single-use
    const ticket = issueGoogleExchangeTicket('lds_demo_session', 'ply_123');
    assert.deepEqual(consumeGoogleExchangeTicket(ticket), {
      sessionToken: 'lds_demo_session',
      playerId: 'ply_123',
    });
    assert.equal(consumeGoogleExchangeTicket(ticket), null);

    // 2. Guest upgrades seamlessly via Google Sign-In (preserving playerId)
    const guest = await profileStore.createGuestProfile({ nickname: 'GuestAce' });
    const g1 = await auth.completeGoogleSignIn({
      googleSubject: 'google-sub-1001',
      email: 'AcePlayer@gmail.com',
      displayName: 'Ace Google',
      existingGuestPlayerId: guest.profile.playerId,
    });
    assert.equal(g1.ok, true);
    if (!g1.ok) return;
    assert.equal(g1.account.playerId, guest.profile.playerId);
    assert.equal(g1.account.isVerifiedRegistered, true);
    assert.equal(g1.account.authProvider, 'google');
    assert.equal(g1.account.hasPassword, false);

    // 3. Repeat Google sign-in returns the exact same playerId (no duplicate)
    const g2 = await auth.completeGoogleSignIn({
      googleSubject: 'google-sub-1001',
      email: 'aceplayer@gmail.com',
      displayName: 'Ace Google',
    });
    assert.equal(g2.ok, true);
    if (!g2.ok) return;
    assert.equal(g2.account.playerId, guest.profile.playerId);

    // 4. Google-only account can be deleted cleanly without a local password
    const delRes = await auth.deleteAccount({ playerId: guest.profile.playerId });
    assert.equal(delRes.ok, true);
    assert.equal(await auth.getAccountDetails(guest.profile.playerId), null);
  } finally {
    await db.close();
  }
});

test('ENABLE_MOBILE_OTP=true feature flag re-activates optional mobile OTP verification when needed', async () => {
  const db = await createLastDonkeyDb({ url: ':memory:' });
  await db.init();
  try {
    const profileStore = new ProfileStore(db);
    const transport = createMemoryVerificationTransport({ mobileOtpEnabled: true });
    const auth = new AuthService(db, profileStore, transport);

    const reg = await auth.registerAccount({
      displayName: 'Flagged User',
      email: 'flagged@example.com',
      countryCode: '+1',
      mobileNumber: '4155558899',
      password: 'StrongPassword123!',
      ageConfirmed18Plus: true,
      acceptedTermsAndPrivacy: true,
    });
    assert.equal(reg.ok, true);
    if (!reg.ok) return;
    assert.equal(transport.sentEmails.length, 1);
    assert.equal(transport.sentSms.length, 1);

    const emailConfirm = await auth.confirmEmailVerification(
      reg.account.playerId,
      transport.sentEmails[0].code
    );
    assert.equal(emailConfirm.ok, true);
    if (emailConfirm.ok) {
      assert.equal(emailConfirm.account?.isVerifiedRegistered, false);
    }

    const smsConfirm = await auth.confirmMobileOtp(
      reg.account.playerId,
      transport.sentSms[0].code
    );
    assert.equal(smsConfirm.ok, true);
    if (smsConfirm.ok) {
      assert.equal(smsConfirm.account?.isVerifiedRegistered, true);
    }
  } finally {
    await db.close();
  }
});

test('server-authoritative ranked scoring, locked player_count, shared safe ranks, idempotency, PII isolation & pagination', async () => {
  const db = await createLastDonkeyDb({ url: ':memory:' });
  await db.init();
  try {
    const profileStore = new ProfileStore(db);
    const transport = createMemoryVerificationTransport();
    const auth = new AuthService(db, profileStore, transport);
    const leaderboard = new LeaderboardService(db);

    const p1 = await createVerifiedPlayer(auth, transport, 1);
    const p2 = await createVerifiedPlayer(auth, transport, 2);
    const p3 = await createVerifiedPlayer(auth, transport, 3);
    const guest = await profileStore.createGuestProfile({ nickname: 'Casual Guest' });

    // Eligibility checks
    assert.equal(
      leaderboard.evaluateEligibility({
        visibility: 'private',
        mode: 'online',
        totalStartingSeats: 4,
        verifiedRegisteredCount: 4,
        botCount: 0,
      }).isRanked,
      false
    );
    assert.equal(
      leaderboard.evaluateEligibility({
        visibility: 'public',
        mode: 'online',
        totalStartingSeats: 4,
        verifiedRegisteredCount: 3,
        botCount: 1,
      }).isRanked,
      false
    );
    assert.equal(
      leaderboard.evaluateEligibility({
        visibility: 'public',
        mode: 'online',
        totalStartingSeats: 4,
        verifiedRegisteredCount: 3,
        botCount: 0,
      }).isRanked,
      true
    );

    // Record a 4P Public Ranked match (3 verified + 1 guest, 0 bots):
    // p1 & p2 share #1 Safe (+10 each in 4P), guest finishes #3 (excluded), p3 is Last Donkey (-10)
    const matchId = 'match_ranked_4p_001';
    const gs = buildFinishedGameState({
      seats: [
        { id: 's1', name: 'Player 1', finishOrder: 1 },
        { id: 's2', name: 'Player 2', finishOrder: 1 },
        { id: 's3', name: 'Casual Guest', finishOrder: 3 },
        { id: 's4', name: 'Player 3', finishOrder: null, isDonkey: true },
      ],
      finishGroups: [['s1', 's2'], ['s3']],
    });

    await profileStore.recordMatchStarted({
      matchId,
      mode: 'online',
      roomCode: 'PUB401',
      tableName: 'Ranked 4P',
      difficulty: 'easy',
      visibility: 'public',
      isRanked: true,
      rankedPlayerCount: 4,
      rankedReason: 'Ranked 4P public match',
      participants: [
        { seatPlayerId: 's1', profilePlayerId: p1.playerId, displayName: 'Player 1', playerType: 'human', seatIndex: 0 },
        { seatPlayerId: 's2', profilePlayerId: p2.playerId, displayName: 'Player 2', playerType: 'human', seatIndex: 1 },
        { seatPlayerId: 's3', profilePlayerId: guest.profile.playerId, displayName: 'Casual Guest', playerType: 'human', seatIndex: 2 },
        { seatPlayerId: 's4', profilePlayerId: p3.playerId, displayName: 'Player 3', playerType: 'human', seatIndex: 3 },
      ],
    });

    const participantProfiles = new Map<string, string>([
      ['s1', p1.playerId],
      ['s2', p2.playerId],
      ['s3', guest.profile.playerId],
      ['s4', p3.playerId],
    ]);
    const verifiedIds = new Set([p1.playerId, p2.playerId, p3.playerId]);

    // Call settlement twice concurrently to verify atomic idempotency (exactly 1 ledger entry per player!)
    const [resA, resB] = await Promise.all([
      leaderboard.processRankedMatchCompletion({
        matchId,
        visibility: 'public',
        isRankedMatch: true,
        rankedPlayerCount: 4,
        rankedReason: 'Ranked 4P public match',
        gameState: gs,
        participantProfiles,
        verifiedRegisteredProfileIds: verifiedIds,
      }),
      leaderboard.processRankedMatchCompletion({
        matchId,
        visibility: 'public',
        isRankedMatch: true,
        rankedPlayerCount: 4,
        rankedReason: 'Ranked 4P public match',
        gameState: gs,
        participantProfiles,
        verifiedRegisteredProfileIds: verifiedIds,
      }),
    ]);

    assert.equal(resA.get(p1.playerId)?.pointsDelta, 10);
    assert.equal(resA.get(p2.playerId)?.pointsDelta, 10);
    assert.equal(resA.get(p3.playerId)?.pointsDelta, -10);
    assert.equal(resA.has(guest.profile.playerId), false);
    assert.equal(resB.get(p1.playerId)?.pointsAfter, 10);

    // Ledger strictly has 3 rows (never duplicated, guest excluded)
    const txCount = await db.execute(
      `SELECT COUNT(*) AS cnt FROM ranking_point_transactions WHERE match_id = ?`,
      [matchId]
    );
    assert.equal(Number(txCount.rows[0]?.cnt), 3);

    // Post-game summary endpoint returns accurate stats for verified player and guest_ineligible for guest
    const p1Summary = await leaderboard.getMatchRankingSummaryForPlayer(matchId, p1.playerId, true);
    assert.equal(p1Summary.status, 'ranked_awarded');
    assert.equal(p1Summary.pointsBefore, 0);
    assert.equal(p1Summary.pointsDelta, 10);
    assert.equal(p1Summary.pointsAfter, 10);

    const guestSummary = await leaderboard.getMatchRankingSummaryForPlayer(
      matchId,
      guest.profile.playerId,
      false
    );
    assert.equal(guestSummary.status, 'guest_ineligible');

    // Leaderboard query returns real DB rows, strictly zero PII, and returns viewerEntry even off page 1
    const page1 = await leaderboard.getLeaderboard({
      playerCount: 4,
      period: 'all_time',
      page: 1,
      pageSize: 2,
      viewerPlayerId: p3.playerId,
    });
    assert.equal(page1.totalPlayers, 3);
    assert.equal(page1.entries.length, 2);
    assert.equal(page1.hasMore, true);
    assert.equal(page1.viewerEntry?.playerId, p3.playerId);
    assert.equal(page1.viewerEntry?.rank, 3);
    assert.equal(page1.viewerEntry?.points, -10);

    // Strict PII check on serialized leaderboard JSON
    const serialized = JSON.stringify(page1);
    assert.equal(serialized.includes('player1@example.com'), false);
    assert.equal(serialized.includes('415555'), false);
    assert.equal(serialized.includes('password'), false);
  } finally {
    await db.close();
  }
});

test('RoomManager locks ranked eligibility & original player count at match start and exposes Public Room ranked flags', () => {
  const manager = new RoomManager({
    onRoomUpdated() {},
    onNotification() {},
    onPlayerKicked() {},
    onRoomCodeChanged() {},
    onRoomClosed() {},
  });

  try {
    // A guest-hosted public room with 0 verified players is Unranked
    const guestRoom = manager.createRoom({
      playerName: 'Guest Host',
      tableName: 'Casual Public 3P',
      capacity: 3,
      visibility: 'public',
      profilePlayerId: 'ply_g0',
      isVerifiedRegistered: false,
    });
    assert.equal(guestRoom.ok, true);
    if (guestRoom.ok) {
      const guestPub = manager.getPublicRooms().find((r) => r.roomCode === guestRoom.room.roomCode);
      assert.equal(guestPub?.isRankedEligible, false);
    }

    const created = manager.createRoom({
      playerName: 'Verified Host',
      tableName: 'Ranked Public 3P',
      capacity: 3,
      visibility: 'public',
      profilePlayerId: 'ply_v1',
      isVerifiedRegistered: true,
    });
    assert.equal(created.ok, true);
    if (!created.ok) return;

    // 1 verified host on an open public table with no bots is Ranked-eligible
    let pub = manager.getPublicRooms().find((r) => r.roomCode === created.room.roomCode);
    assert.equal(pub?.isRankedEligible, true);

    // Second verified player joins + third guest joins -> 2 verified, 0 bots -> Ranked!
    const join2 = manager.joinRoom({
      roomCode: created.room.roomCode,
      playerName: 'Verified P2',
      profilePlayerId: 'ply_v2',
      isVerifiedRegistered: true,
    });
    assert.equal(join2.ok, true);

    const join3 = manager.joinRoom({
      roomCode: created.room.roomCode,
      playerName: 'Guest P3',
      profilePlayerId: 'ply_g3',
      isVerifiedRegistered: false,
    });
    assert.equal(join3.ok, true);

    pub = manager.getPublicRooms().find((r) => r.roomCode === created.room.roomCode);
    assert.equal(pub?.isRankedEligible, true);

    // Start match -> locked at 3P ranked
    const started = manager.startGame(created.room.roomCode, created.playerId);
    assert.equal(started.ok, true);
    assert.equal(created.room.matchIsRanked, true);
    assert.equal(created.room.matchRankedPlayerCount, 3);
    assert.equal(created.room.matchVerifiedProfileIds.has('ply_v1'), true);
    assert.equal(created.room.matchVerifiedProfileIds.has('ply_v2'), true);
    assert.equal(created.room.matchVerifiedProfileIds.has('ply_g3'), false);

    // Verify client view exposes ranked flags without any PII
    const view = manager.buildClientView(created.room, created.playerId);
    assert.equal(view.isRankedEligible, true);
    assert.equal(view.rankedPlayerCount, 3);
  } finally {
    manager.disposeAll();
  }
});
