import test from 'node:test';
import assert from 'node:assert/strict';
import { createInitialGameState, type GameState } from '../engine/index.ts';
import { createLastDonkeyDb } from './db.ts';
import { ProfileStore } from './profileStore.ts';
import {
  AuthService,
  LEGACY_LINK_CHALLENGE_TTL_MS,
  MAX_LINK_CHALLENGE_ATTEMPTS,
  PLAY_REVIEWER_AUTH_PROVIDER,
  hashPassword,
  isValidScryptPasswordHash,
  type AuthenticatedAccountDetails,
} from './authService.ts';
import { isAuthorizedAdminAccount } from './adminAuth.ts';
import { LeaderboardService } from './leaderboardService.ts';
import { RoomManager } from './roomManager.ts';
import {
  PLAYER_FRIENDLY_RECOVERY_RATE_LIMIT_MESSAGE,
  PLAYER_FRIENDLY_RECOVERY_UNAVAILABLE_MESSAGE,
  buildGmailRawMessage,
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
  renderOAuthCallbackHtml,
} from './googleOAuth.ts';
import {
  buildOpenGraphMetadata,
  injectOpenGraphHtml,
} from './inviteMetadata.ts';
import { parsePublicLegalRoute } from '../lib/publicRoutes.ts';
import { shouldShowStartupSplash } from '../lib/startupSplash.ts';

function createMemoryVerificationTransport(
  opts: { emailAuthEnabled?: boolean; mobileOtpEnabled?: boolean } = {}
): VerificationTransport & {
  sentEmails: EmailDeliveryPayload[];
  sentSms: SmsDeliveryPayload[];
} {
  const sentEmails: EmailDeliveryPayload[] = [];
  const sentSms: SmsDeliveryPayload[] = [];
  const emailAuthEnabled = opts.emailAuthEnabled ?? true;
  const mobileOtpEnabled = Boolean(opts.mobileOtpEnabled);
  return {
    sentEmails,
    sentSms,
    getStatus() {
      return {
        googleConfigured: true,
        emailAuthEnabled,
        emailConfigured: emailAuthEnabled,
        emailProviderName: emailAuthEnabled ? 'TestEmailTransport' : null,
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

test('zero Twilio vars required at startup: email auth disabled by default, fails closed (503) when ENABLE_EMAIL_AUTH=true without provider, mobile OTP disabled by default', async () => {
  const db = await createLastDonkeyDb({ url: ':memory:' });
  await db.init();
  try {
    const profileStore = new ProfileStore(db);
    const emptyEnvTransport = createEnvVerificationTransport({});
    const status = emptyEnvTransport.getStatus();
    assert.equal(status.googleConfigured, false);
    assert.equal(status.emailAuthEnabled, false);
    assert.equal(status.emailConfigured, false);
    assert.equal(status.emailUsingSandboxSender, false);
    assert.equal(status.mobileOtpEnabled, false);
    assert.equal(status.smsConfigured, false);

    // When ENABLE_EMAIL_AUTH is explicitly enabled without email provider creds, it fails closed (503)
    const reactivatedUnconfigured = createEnvVerificationTransport({ ENABLE_EMAIL_AUTH: 'true' });
    assert.equal(reactivatedUnconfigured.getStatus().emailAuthEnabled, true);
    assert.equal(reactivatedUnconfigured.getStatus().emailConfigured, false);

    const auth = new AuthService(db, profileStore, reactivatedUnconfigured);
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

test('Play Reviewer Account: disabled when unset, supports scrypt hash & plaintext provisioning, reusable login without OTP/Google, ranked eligibility, rotation, and existing-account protection', async () => {
  const db = createLastDonkeyDb({ url: ':memory:' });
  await db.init();
  const profileStore = new ProfileStore(db);
  const transport = createMemoryVerificationTransport({ mobileOtpEnabled: true });
  const auth = new AuthService(db, profileStore, transport);
  const leaderboard = new LeaderboardService(db);

  try {
    // 1. Disabled cleanly when env vars are unset (no hardcoded credentials or backdoor accounts)
    const disabled = await auth.syncPlayReviewerAccountFromEnv({});
    assert.equal(disabled.status, 'disabled');
    const initialCount = await db.execute(`SELECT COUNT(*) AS cnt FROM players`);
    assert.equal(Number(initialCount.rows[0]?.cnt ?? -1), 0);

    // 2. Rejects weak passwords (< 12 chars) and malformed scrypt hashes
    const weakRes = await auth.syncPlayReviewerAccountFromEnv({
      PLAY_REVIEWER_EMAIL: 'reviewer@lastdonkey.com',
      PLAY_REVIEWER_PASSWORD: 'short123',
    });
    assert.equal(weakRes.status, 'error');
    if (weakRes.status === 'error') {
      assert.equal(weakRes.code, 'WEAK_REVIEWER_PASSWORD');
    }

    const badHashRes = await auth.syncPlayReviewerAccountFromEnv({
      PLAY_REVIEWER_EMAIL: 'reviewer@lastdonkey.com',
      PLAY_REVIEWER_PASSWORD_HASH: 'not-a-valid-scrypt-hash',
    });
    assert.equal(badHashRes.status, 'error');
    if (badHashRes.status === 'error') {
      assert.equal(badHashRes.code, 'INVALID_REVIEWER_PASSWORD_HASH');
    }
    assert.equal(isValidScryptPasswordHash('plain:password'), false);

    // 3. Provision pre-verified reviewer account via pre-computed scrypt hash (no plaintext in env!)
    const initialPassword = 'PlayReview!2026#SecurePass';
    const precomputedHash = hashPassword(initialPassword);
    assert.equal(isValidScryptPasswordHash(precomputedHash), true);

    const created = await auth.syncPlayReviewerAccountFromEnv({
      PLAY_REVIEWER_EMAIL: 'Play.Reviewer@LastDonkey.com',
      PLAY_REVIEWER_PASSWORD_HASH: precomputedHash,
      PLAY_REVIEWER_DISPLAY_NAME: 'Play Reviewer',
      PLAY_REVIEWER_AVATAR_ID: 'solar-knight',
    });
    assert.equal(created.status, 'created');
    if (created.status !== 'created') return;
    assert.equal(created.account.isVerifiedRegistered, true);
    assert.equal(created.account.accountStatus, 'verified');
    assert.equal(created.account.isGuest, false);
    assert.equal(created.account.emailVerified, true);
    assert.equal(created.account.ageConfirmed18Plus, true);
    assert.equal(created.account.termsAccepted, true);
    assert.equal(created.account.privacyAccepted, true);
    assert.equal(created.account.hasPassword, true);
    assert.equal(created.account.authProvider, PLAY_REVIEWER_AUTH_PROVIDER);
    // Zero OTP or email verification codes ever dispatched
    assert.equal(transport.sentEmails.length, 0);
    assert.equal(transport.sentSms.length, 0);

    // Stored hash in DB is scrypt (never plaintext)
    const storedRow = await db.execute(
      `SELECT password_hash, email_normalized, account_status, is_guest FROM players WHERE id = ?`,
      [created.account.playerId]
    );
    assert.equal(String(storedRow.rows[0]?.password_hash), precomputedHash);
    assert.equal(String(storedRow.rows[0]?.email_normalized), 'play.reviewer@lastdonkey.com');
    assert.equal(String(storedRow.rows[0]?.account_status), 'verified');
    assert.equal(Number(storedRow.rows[0]?.is_guest), 0);

    // 4. Wrong password is strictly rejected; correct email + password works repeatedly
    const badLogin = await auth.signIn({
      identifier: 'play.reviewer@lastdonkey.com',
      password: 'WrongPassword12345!',
    });
    assert.equal(badLogin.ok, false);
    if (!badLogin.ok) {
      assert.equal(badLogin.status, 401);
      assert.equal(badLogin.code, 'INVALID_CREDENTIALS');
    }

    const login1 = await auth.signIn({
      identifier: 'PLAY.REVIEWER@lastdonkey.com',
      password: initialPassword,
    });
    assert.equal(login1.ok, true);
    if (!login1.ok) return;
    assert.equal(login1.account.playerId, created.account.playerId);
    assert.equal(login1.account.isVerifiedRegistered, true);

    // Authenticate Bearer session, sign out, and sign back in cleanly (reusable credentials)
    const authed1 = await auth.authenticateRequest(`Bearer ${login1.sessionToken}`);
    assert.equal(authed1?.playerId, created.account.playerId);
    assert.equal(authed1?.isVerifiedRegistered, true);
    await auth.signOut(`Bearer ${login1.sessionToken}`);
    assert.equal(await auth.authenticateRequest(`Bearer ${login1.sessionToken}`), null);

    const login2 = await auth.signIn({
      identifier: 'play.reviewer@lastdonkey.com',
      password: initialPassword,
    });
    assert.equal(login2.ok, true);
    if (!login2.ok) return;
    assert.equal(
      (await auth.authenticateRequest(`Bearer ${login2.sessionToken}`))?.isVerifiedRegistered,
      true
    );

    // 5. Idempotent re-sync leaves account unchanged and active session intact
    const unchanged = await auth.syncPlayReviewerAccountFromEnv({
      PLAY_REVIEWER_EMAIL: 'play.reviewer@lastdonkey.com',
      PLAY_REVIEWER_PASSWORD: initialPassword,
      PLAY_REVIEWER_DISPLAY_NAME: 'Play Reviewer',
    });
    assert.equal(unchanged.status, 'unchanged');
    assert.equal(
      (await auth.authenticateRequest(`Bearer ${login2.sessionToken}`))?.playerId,
      created.account.playerId
    );

    // 6. Full access to ranked multiplayer & leaderboards (alongside regular Google/verified players)
    const peer = await auth.completeGoogleSignIn({
      googleSubject: 'google-sub-peer-ranked',
      email: 'peer.player@example.com',
      displayName: 'Peer Player',
    });
    assert.equal(peer.ok, true);
    if (!peer.ok) return;

    const roomManager = new RoomManager(
      {
        onRoomUpdated: () => {},
        onNotification: () => {},
        onRoomClosed: () => {},
      },
      { cleanupIntervalMs: 0 }
    );
    try {
      const hostRoom = roomManager.createRoom({
        playerName: created.account.nickname,
        tableName: 'Reviewer Ranked 2P',
        capacity: 2,
        visibility: 'public',
        profilePlayerId: created.account.playerId,
        isVerifiedRegistered: created.account.isVerifiedRegistered,
      });
      assert.equal(hostRoom.ok, true);
      if (!hostRoom.ok) return;

      const peerJoin = roomManager.joinRoom({
        roomCode: hostRoom.room.roomCode,
        playerName: peer.account.nickname,
        profilePlayerId: peer.account.playerId,
        isVerifiedRegistered: peer.account.isVerifiedRegistered,
      });
      assert.equal(peerJoin.ok, true);
      if (!peerJoin.ok) return;

      assert.equal(roomManager.startGame(hostRoom.room.roomCode, hostRoom.playerId).ok, true);
      assert.equal(hostRoom.room.matchIsRanked, true);
      assert.equal(hostRoom.room.matchVerifiedProfileIds.has(created.account.playerId), true);

      // Record ranked completion -> reviewer earns leaderboard points & rank
      const matchId = 'match-reviewer-ranked-1';
      await profileStore.recordMatchStarted({
        matchId,
        mode: 'online',
        roomCode: hostRoom.room.roomCode,
        tableName: 'Reviewer Ranked 2P',
        difficulty: 'easy',
        visibility: 'public',
        isRanked: true,
        rankedPlayerCount: 2,
        rankedReason: 'Ranked 2P public match',
        participants: [
          {
            seatPlayerId: hostRoom.playerId,
            profilePlayerId: created.account.playerId,
            displayName: created.account.nickname,
            playerType: 'human',
            seatIndex: 0,
          },
          {
            seatPlayerId: peerJoin.playerId,
            profilePlayerId: peer.account.playerId,
            displayName: peer.account.nickname,
            playerType: 'human',
            seatIndex: 1,
          },
        ],
      });
      const finishedState = buildFinishedGameState({
        seats: [
          { id: hostRoom.playerId, name: created.account.nickname, finishOrder: 1 },
          { id: peerJoin.playerId, name: peer.account.nickname, finishOrder: null, isDonkey: true },
        ],
        finishGroups: [[hostRoom.playerId]],
      });
      const awards = await leaderboard.processRankedMatchCompletion({
        matchId,
        visibility: 'public',
        isRankedMatch: true,
        rankedPlayerCount: 2,
        rankedReason: 'Ranked 2P public match',
        gameState: finishedState,
        participantProfiles: new Map([
          [hostRoom.playerId, created.account.playerId],
          [peerJoin.playerId, peer.account.playerId],
        ]),
        verifiedRegisteredProfileIds: new Set([created.account.playerId, peer.account.playerId]),
      });
      assert.ok(awards.get(created.account.playerId));
      assert.ok((awards.get(created.account.playerId)?.pointsDelta ?? 0) > 0);

      const board = await leaderboard.getLeaderboard({
        playerCount: 2,
        period: 'all_time',
        viewerPlayerId: created.account.playerId,
      });
      assert.ok(board.entries.some((e) => e.playerId === created.account.playerId));
      assert.equal(board.viewerEntry?.playerId, created.account.playerId);
      assert.equal(board.viewerEntry?.rank, 1);
      assert.equal(JSON.stringify(board).includes('play.reviewer@lastdonkey.com'), false);
    } finally {
      roomManager.disposeAll();
    }

    // 7. Password rotation updates hash, revokes prior sessions, rejects old password, accepts new
    const rotatedPassword = 'RotatedReview!2026#NewSecret';
    const rotated = await auth.syncPlayReviewerAccountFromEnv({
      PLAY_REVIEWER_EMAIL: 'play.reviewer@lastdonkey.com',
      PLAY_REVIEWER_PASSWORD: rotatedPassword,
    });
    assert.equal(rotated.status, 'updated');
    if (rotated.status === 'updated') {
      assert.equal(rotated.passwordRotated, true);
      assert.equal(rotated.account.playerId, created.account.playerId);
    }
    assert.equal(await auth.authenticateRequest(`Bearer ${login2.sessionToken}`), null);
    assert.equal(
      (await auth.signIn({ identifier: 'play.reviewer@lastdonkey.com', password: initialPassword })).ok,
      false
    );
    const loginAfterRotate = await auth.signIn({
      identifier: 'play.reviewer@lastdonkey.com',
      password: rotatedPassword,
    });
    assert.equal(loginAfterRotate.ok, true);

    // 8. Existing real player accounts can NEVER be overwritten or hijacked by PLAY_REVIEWER_EMAIL
    const conflict = await auth.syncPlayReviewerAccountFromEnv({
      PLAY_REVIEWER_EMAIL: 'peer.player@example.com',
      PLAY_REVIEWER_PASSWORD: 'AttemptedOverwrite!2026',
    });
    assert.equal(conflict.status, 'error');
    if (conflict.status === 'error') {
      assert.equal(conflict.code, 'EMAIL_BELONGS_TO_EXISTING_PLAYER');
    }
    // Existing Google player remains untouched (still google auth_provider, cannot log in with overwrite password)
    const peerAfter = await auth.getAccountDetails(peer.account.playerId);
    assert.equal(peerAfter?.authProvider, 'google');
    assert.equal(
      (await auth.signIn({ identifier: 'peer.player@example.com', password: 'AttemptedOverwrite!2026' })).ok,
      false
    );

    // 9. Guest access remains unaffected
    const guest = await profileStore.createGuestProfile({ nickname: 'GuestTester' });
    assert.equal(guest.profile.isGuest, true);
  } finally {
    db.close();
  }
});

test('Public external account deletion verifies ownership without Resend, scrubs PII, revokes sessions, and prevents enumeration', async () => {
  const db = await createLastDonkeyDb({ url: ':memory:' });
  await db.init();
  try {
    const profileStore = new ProfileStore(db);
    // Seed an existing email account created while email auth was enabled, then verify
    // permanent external deletion still works without Resend even when email auth is paused.
    let emailAuthEnabled = true;
    const failingTransport: VerificationTransport = {
      getStatus: () => ({
        googleConfigured: true,
        emailAuthEnabled,
        emailConfigured: false,
        emailProviderName: null,
        mobileOtpEnabled: false,
        smsConfigured: false,
        smsProviderName: null,
      }),
      sendEmailCode: async () => ({
        ok: false,
        code: 'EMAIL_DELIVERY_FAILED',
        message: 'Resend unavailable',
      }),
      sendSmsCode: async () => ({
        ok: false,
        code: 'MOBILE_OTP_DISABLED',
        message: 'SMS disabled',
      }),
    };
    const auth = new AuthService(db, profileStore, failingTransport);
    const leaderboard = new LeaderboardService(db);

    // 1. Create an email+password user (upgraded from a guest so it also has a legacy recovery code)
    const guestBeforeUpgrade = await profileStore.createGuestProfile({ nickname: 'PreUpgradeGuest' });
    const reg = await auth.registerAccount({
      displayName: 'DeleteMeHero',
      email: 'deleteme@example.com',
      countryCode: '+1',
      mobileNumber: '4155551212',
      password: 'DeleteMePass!2026',
      avatarId: 'tiger',
      ageConfirmed18Plus: true,
      acceptedTermsAndPrivacy: true,
      existingGuestPlayerId: guestBeforeUpgrade.profile.playerId,
      userAgent: 'TestBrowser/1.0',
    });
    assert.equal(reg.ok, true);
    if (!reg.ok) return;
    const playerId = reg.account.playerId;
    // Pause email auth now — existing email account deletion must still work cleanly
    emailAuthEnabled = false;

    // Also create a second player (Google-only) and record a shared ranked match between them
    const opponent = await auth.completeGoogleSignIn({
      googleSubject: 'google-sub-opponent-del-1',
      email: 'opponent.keep@gmail.com',
      displayName: 'OpponentKeep',
      avatarId: 'panda',
    });
    assert.equal(opponent.ok, true);
    if (!opponent.ok) return;

    // Mark email player as verified so we can record leaderboard stats & ranking transactions
    await db.execute(
      `UPDATE players SET account_status = 'verified', email_verified_at = ? WHERE id = ?`,
      [Date.now(), playerId]
    );

    const matchId = 'match_delete_audit_1';
    const baseState = createInitialGameState([
      { id: 'seat-del', name: 'DeleteMeHero', type: 'human', avatarId: 'tiger' },
      { id: 'seat-opp', name: 'OpponentKeep', type: 'human', avatarId: 'panda' },
    ]);
    const finishedState: GameState = {
      ...baseState,
      phase: 'finished',
      donkeyPlayerId: 'seat-del',
      players: baseState.players.map((p) =>
        p.id === 'seat-opp'
          ? { ...p, hand: [], finished: true, finishOrder: 1 }
          : { ...p, finished: false, finishOrder: null }
      ),
    };

    const participantProfiles = new Map<string, string>([
      ['seat-del', playerId],
      ['seat-opp', opponent.account.playerId],
    ]);

    await profileStore.recordMatchStarted({
      matchId,
      mode: 'online',
      roomCode: 'DEL123',
      tableName: 'Audit Table',
      difficulty: 'medium',
      visibility: 'public',
      isRanked: true,
      rankedPlayerCount: 2,
      rankedReason: 'Ranked 2P public match',
      participants: [
        {
          seatPlayerId: 'seat-del',
          profilePlayerId: playerId,
          displayName: 'DeleteMeHero',
          playerType: 'human',
          avatarId: 'tiger',
          seatIndex: 0,
        },
        {
          seatPlayerId: 'seat-opp',
          profilePlayerId: opponent.account.playerId,
          displayName: 'OpponentKeep',
          playerType: 'human',
          avatarId: 'panda',
          seatIndex: 1,
        },
      ],
    });
    await profileStore.recordMatchCompleted({
      matchId,
      mode: 'online',
      roomCode: 'DEL123',
      tableName: 'Audit Table',
      difficulty: 'medium',
      gameState: finishedState,
      participantProfiles,
    });
    await leaderboard.processRankedMatchCompletion({
      matchId,
      visibility: 'public',
      isRankedMatch: true,
      rankedPlayerCount: 2,
      rankedReason: 'Ranked 2P public match',
      gameState: finishedState,
      participantProfiles,
      verifiedRegisteredProfileIds: new Set([playerId, opponent.account.playerId]),
    });

    // 2. Security: confirmation text is strictly required
    const noConfirm = await auth.deleteAccountWithCredentials({
      method: 'password',
      identifier: 'deleteme@example.com',
      password: 'DeleteMePass!2026',
      confirmText: 'YES',
    });
    assert.equal(noConfirm.ok, false);
    if (!noConfirm.ok) {
      assert.equal(noConfirm.status, 400);
      assert.equal(noConfirm.code, 'CONFIRMATION_REQUIRED');
    }

    // 3. Security: anti-enumeration — wrong password, missing email, and Google-only account return identical 401
    const wrongPw = await auth.deleteAccountWithCredentials({
      method: 'password',
      identifier: 'deleteme@example.com',
      password: 'WrongPassword!1',
      confirmText: 'DELETE',
    });
    const missingEmail = await auth.deleteAccountWithCredentials({
      method: 'password',
      identifier: 'nobody@example.com',
      password: 'WrongPassword!1',
      confirmText: 'DELETE',
    });
    const googleOnlyViaPassword = await auth.deleteAccountWithCredentials({
      method: 'password',
      identifier: 'opponent.keep@gmail.com',
      password: 'AnyPassword!1',
      confirmText: 'DELETE',
    });
    assert.equal(wrongPw.ok, false);
    assert.equal(missingEmail.ok, false);
    assert.equal(googleOnlyViaPassword.ok, false);
    if (!wrongPw.ok && !missingEmail.ok && !googleOnlyViaPassword.ok) {
      assert.equal(wrongPw.status, 401);
      assert.equal(missingEmail.status, 401);
      assert.equal(googleOnlyViaPassword.status, 401);
      assert.equal(wrongPw.code, 'INVALID_CREDENTIALS');
      assert.equal(wrongPw.message, missingEmail.message);
      assert.equal(wrongPw.message, googleOnlyViaPassword.message);
    }

    // 4. Security: upgraded registered account CANNOT be deleted using its old guest recovery code
    const recoveryBypassAttempt = await auth.deleteAccountWithCredentials({
      method: 'recovery_code',
      recoveryCode: guestBeforeUpgrade.recoveryCode,
      confirmText: 'DELETE',
    });
    assert.equal(recoveryBypassAttempt.ok, false);
    if (!recoveryBypassAttempt.ok) {
      assert.equal(recoveryBypassAttempt.status, 401);
      assert.equal(recoveryBypassAttempt.code, 'INVALID_CREDENTIALS');
    }

    // 5. Valid Email + Password external deletion succeeds WITHOUT Resend
    const delRes = await auth.deleteAccountWithCredentials({
      method: 'password',
      identifier: 'DELETEME@example.com',
      password: 'DeleteMePass!2026',
      confirmText: 'delete',
    });
    assert.equal(delRes.ok, true);
    if (!delRes.ok) return;
    assert.ok(delRes.deletedAt > 0);

    // 6. Verify complete PII erasure, session revocation, leaderboard & ledger purge, and match anonymization
    assert.equal(await auth.authenticateRequest(`Bearer ${reg.sessionToken}`), null);
    assert.equal(
      await profileStore.authenticateProfile(playerId, guestBeforeUpgrade.profileSecret),
      null
    );
    assert.equal((await profileStore.recoverProfileByCode(guestBeforeUpgrade.recoveryCode)).ok, false);

    const playerRow = (
      await db.execute(
        `SELECT nickname, avatar_id, account_status, email_normalized, email_masked, phone_e164, phone_masked,
                password_hash, auth_provider, auth_subject, age_confirmed_18_at, deleted_at
         FROM players WHERE id = ?`,
        [playerId]
      )
    ).rows[0] as Record<string, unknown>;
    assert.equal(playerRow.nickname, 'Deleted Player');
    assert.equal(playerRow.account_status, 'deleted');
    assert.equal(playerRow.email_normalized, null);
    assert.equal(playerRow.email_masked, null);
    assert.equal(playerRow.phone_e164, null);
    assert.equal(playerRow.phone_masked, null);
    assert.equal(playerRow.password_hash, null);
    assert.equal(playerRow.auth_provider, null);
    assert.equal(playerRow.auth_subject, null);
    assert.equal(playerRow.age_confirmed_18_at, null);
    assert.ok(Number(playerRow.deleted_at) > 0);

    const sessions = await db.execute(
      `SELECT revoked_at, user_agent FROM auth_sessions WHERE player_id = ?`,
      [playerId]
    );
    assert.ok(sessions.rows.length > 0);
    for (const sRow of sessions.rows) {
      assert.ok((sRow as Record<string, unknown>).revoked_at !== null);
      assert.equal((sRow as Record<string, unknown>).user_agent, null);
    }

    const challenges = await db.execute(
      `SELECT COUNT(*) AS cnt FROM verification_challenges WHERE player_id = ?`,
      [playerId]
    );
    assert.equal(Number((challenges.rows[0] as Record<string, unknown>).cnt), 0);

    const lbRows = await db.execute(
      `SELECT COUNT(*) AS cnt FROM leaderboard_stats WHERE player_id = ?`,
      [playerId]
    );
    assert.equal(Number((lbRows.rows[0] as Record<string, unknown>).cnt), 0);

    const txRows = await db.execute(
      `SELECT COUNT(*) AS cnt FROM ranking_point_transactions WHERE player_id = ?`,
      [playerId]
    );
    assert.equal(Number((txRows.rows[0] as Record<string, unknown>).cnt), 0);

    // Match participant anonymized while opponent remains intact
    const mpDeleted = (
      await db.execute(
        `SELECT profile_player_id, display_name, avatar_id FROM match_participants WHERE match_id = ? AND seat_player_id = ?`,
        [matchId, 'seat-del']
      )
    ).rows[0] as Record<string, unknown>;
    assert.equal(mpDeleted.profile_player_id, null);
    assert.equal(mpDeleted.display_name, 'Deleted Player');
    assert.equal(mpDeleted.avatar_id, null);

    const mpOpponent = (
      await db.execute(
        `SELECT profile_player_id, display_name FROM match_participants WHERE match_id = ? AND seat_player_id = ?`,
        [matchId, 'seat-opp']
      )
    ).rows[0] as Record<string, unknown>;
    assert.equal(mpOpponent.profile_player_id, opponent.account.playerId);
    assert.equal(mpOpponent.display_name, 'OpponentKeep');

    // Shared match snapshot scrubbed for deleted user, preserved for opponent
    const matchRow = (
      await db.execute(`SELECT donkey_name, standings_json FROM matches WHERE id = ?`, [matchId])
    ).rows[0] as Record<string, unknown>;
    assert.equal(matchRow.donkey_name, 'Deleted Player');
    const standingsText = String(matchRow.standings_json ?? '');
    assert.equal(standingsText.includes('DeleteMeHero'), false);
    assert.equal(standingsText.includes('OpponentKeep'), true);

    // 7. Re-deleting the same credentials returns uniform 401
    const repeatDel = await auth.deleteAccountWithCredentials({
      method: 'password',
      identifier: 'deleteme@example.com',
      password: 'DeleteMePass!2026',
      confirmText: 'DELETE',
    });
    assert.equal(repeatDel.ok, false);
    if (!repeatDel.ok) {
      assert.equal(repeatDel.status, 401);
      assert.equal(repeatDel.code, 'INVALID_CREDENTIALS');
    }

    // 8. Pure guest profile CAN be deleted externally via its Recovery Code (no Resend needed)
    const pureGuest = await profileStore.createGuestProfile({ nickname: 'GuestToDelete' });
    const guestDel = await auth.deleteAccountWithCredentials({
      method: 'recovery_code',
      recoveryCode: pureGuest.recoveryCode.replace(/-/g, '').toLowerCase(),
      confirmText: 'DELETE',
    });
    assert.equal(guestDel.ok, true);
    assert.equal((await profileStore.recoverProfileByCode(pureGuest.recoveryCode)).ok, false);
    assert.equal(await profileStore.getProfileById(pureGuest.profile.playerId), null);
  } finally {
    db.close();
  }
});

test('Public /delete-account and /privacy routes resolve metadata cleanly and bypass startup splash', () => {
  assert.equal(parsePublicLegalRoute('/delete-account'), 'delete-account');
  assert.equal(parsePublicLegalRoute('/delete-account/'), 'delete-account');
  assert.equal(parsePublicLegalRoute('/DELETE-ACCOUNT'), 'delete-account');
  assert.equal(parsePublicLegalRoute('/privacy'), 'privacy');
  assert.equal(parsePublicLegalRoute('/privacy/'), 'privacy');
  assert.equal(parsePublicLegalRoute('/privacy-policy'), 'privacy');
  assert.equal(parsePublicLegalRoute('/'), null);
  assert.equal(parsePublicLegalRoute('/invite/ABC123'), null);

  const baseHtml = [
    '<!doctype html><html><head>',
    '<title>Last Donkey — Rang Vapas Card Game</title>',
    '<link rel="canonical" href="https://lastdonkey.onrender.com/" />',
    '<meta name="description" content="Default" />',
    '<meta property="og:site_name" content="Last Donkey" />',
    '<meta property="og:title" content="Default" />',
    '<meta property="og:description" content="Default" />',
    '<meta property="og:url" content="https://lastdonkey.onrender.com/" />',
    '<meta property="og:image" content="https://lastdonkey.onrender.com/og-logo.png" />',
    '<meta property="og:image:secure_url" content="https://lastdonkey.onrender.com/og-logo.png" />',
    '<meta property="og:image:alt" content="Logo" />',
    '<meta name="twitter:title" content="Default" />',
    '<meta name="twitter:description" content="Default" />',
    '<meta name="twitter:image" content="https://lastdonkey.onrender.com/og-logo.png" />',
    '</head><body></body></html>',
  ].join('');

  const deleteMeta = buildOpenGraphMetadata({
    origin: 'https://lastdonkey.onrender.com',
    pathname: '/delete-account',
  });
  const deleteHtml = injectOpenGraphHtml(baseHtml, deleteMeta);
  assert.ok(deleteHtml.includes('<title>Delete Account — Last Donkey</title>'));
  assert.ok(
    deleteHtml.includes('<link rel="canonical" href="https://lastdonkey.onrender.com/delete-account" />')
  );

  const privacyMeta = buildOpenGraphMetadata({
    origin: 'https://lastdonkey.onrender.com',
    pathname: '/privacy',
  });
  const privacyHtml = injectOpenGraphHtml(baseHtml, privacyMeta);
  assert.ok(privacyHtml.includes('<title>Privacy Policy — Last Donkey</title>'));
  assert.ok(
    privacyHtml.includes('<link rel="canonical" href="https://lastdonkey.onrender.com/privacy" />')
  );

  assert.equal(
    shouldShowStartupSplash({
      alreadyShownInSession: false,
      hasIncomingInvite: false,
      hasActiveReconnectSession: false,
      isPublicLegalRoute: true,
    }),
    false
  );
});

test('Double Deck (7P–12P) ranked leaderboards stay cleanly separate from Single Deck (2P–6P) and practice stats accept 7–12 players', async () => {
  const db = await createLastDonkeyDb({ url: ':memory:' });
  await db.init();
  try {
    const profileStore = new ProfileStore(db);
    const auth = new AuthService(db, profileStore, createMemoryVerificationTransport());
    const leaderboard = new LeaderboardService(db);

    const accounts: AuthenticatedAccountDetails[] = [];
    for (let i = 1; i <= 8; i++) {
      const res = await auth.completeGoogleSignIn({
        googleSubject: `sub-8p-${i}`,
        email: `player8p_${i}@example.com`,
        displayName: `DoubleDeckHero${i}`,
      });
      assert.equal(res.ok, true);
      if (!res.ok) return;
      accounts.push(res.account);
    }

    // Eligibility check accepts 8P public room with verified players
    const elig8 = leaderboard.evaluateEligibility({
      visibility: 'public',
      mode: 'online',
      totalStartingSeats: 8,
      verifiedRegisteredCount: 8,
      botCount: 0,
    });
    assert.equal(elig8.isRanked, true);
    assert.equal(elig8.playerCountCategory, 8);

    // Record an 8-player ranked match completion
    const players8 = accounts.map((acc, idx) => ({
      id: `s${idx + 1}`,
      name: acc.nickname,
      type: 'human' as const,
    }));
    const state8 = createInitialGameState(players8);
    const finished8: GameState = {
      ...state8,
      phase: 'finished',
      donkeyPlayerId: 's8',
      players: state8.players.map((p, idx) =>
        idx === 7
          ? { ...p, finished: false, finishOrder: null }
          : { ...p, hand: [], finished: true, finishOrder: idx + 1 }
      ),
    };
    const participantProfiles = new Map(accounts.map((acc, idx) => [`s${idx + 1}`, acc.playerId]));
    const verifiedIds = new Set(accounts.map((acc) => acc.playerId));

    await profileStore.recordMatchStarted({
      matchId: 'match-8p-ranked',
      mode: 'online',
      roomCode: 'DBL888',
      tableName: '8P Double Deck',
      difficulty: 'medium',
      visibility: 'public',
      isRanked: true,
      rankedPlayerCount: 8,
      rankedReason: 'Ranked 8P public match',
      participants: players8.map((p, idx) => ({
        seatPlayerId: p.id,
        profilePlayerId: accounts[idx].playerId,
        displayName: p.name,
        playerType: 'human',
        seatIndex: idx,
      })),
    });
    await profileStore.recordMatchCompleted({
      matchId: 'match-8p-ranked',
      mode: 'online',
      roomCode: 'DBL888',
      tableName: '8P Double Deck',
      difficulty: 'medium',
      gameState: finished8,
      participantProfiles,
    });

    const awards = await leaderboard.processRankedMatchCompletion({
      matchId: 'match-8p-ranked',
      visibility: 'public',
      isRankedMatch: true,
      rankedPlayerCount: 8,
      rankedReason: 'Ranked 8P public match',
      gameState: finished8,
      participantProfiles,
      verifiedRegisteredProfileIds: verifiedIds,
    });

    assert.equal(awards.get(accounts[0].playerId)?.deckMode, 'double');
    assert.equal(awards.get(accounts[0].playerId)?.pointsDelta, 12);
    assert.equal(awards.get(accounts[7].playerId)?.pointsDelta, -10);

    // 8P leaderboard shows the entries with deckMode === 'double'
    const board8 = await leaderboard.getLeaderboard({
      playerCount: 8,
      period: 'all_time',
      viewerPlayerId: accounts[0].playerId,
    });
    assert.equal(board8.deckMode, 'double');
    assert.equal(board8.totalPlayers, 8);
    assert.equal(board8.entries[0].playerId, accounts[0].playerId);
    assert.equal(board8.entries[0].points, 12);

    // Single Deck 4P leaderboard remains untouched / completely isolated
    const board4 = await leaderboard.getLeaderboard({
      playerCount: 4,
      period: 'all_time',
      viewerPlayerId: accounts[0].playerId,
    });
    assert.equal(board4.deckMode, 'single');
    assert.equal(board4.totalPlayers, 0);

    // Practice vs Bots 10P match saves cleanly without rejecting > 6 player counts
    const practice10 = await profileStore.recordPracticeMatchCompleted(accounts[0].playerId, {
      matchId: 'practice-10p-1',
      difficulty: 'hard',
      playerCount: 10,
      yourSeatPlayerId: 'p1',
      yourDisplayName: accounts[0].nickname,
      yourFinishOrder: 2,
      yourIsDonkey: false,
      donkeySeatPlayerId: 'p10',
      donkeyName: 'Bot 10',
      endReason: 'completed',
      tricksPlayed: 22,
      standings: Array.from({ length: 10 }, (_, idx) => ({
        seatPlayerId: `p${idx + 1}`,
        name: idx === 0 ? accounts[0].nickname : `Bot ${idx + 1}`,
        type: idx === 0 ? 'human' : 'bot',
        finishOrder: idx === 9 ? null : idx + 1,
        isDonkey: idx === 9,
        removed: false,
        departedSafe: false,
        cardCount: idx === 9 ? 4 : 0,
      })),
    });
    assert.equal(practice10.ok, true);
  } finally {
    db.close();
  }
});

test('ENABLE_EMAIL_AUTH defaults to false: blocks all email endpoints, preserves existing email accounts without auto-merge or duplicates, and keeps Google Sign-In + Guest active', async () => {
  const db = await createLastDonkeyDb({ url: ':memory:' });
  await db.init();
  try {
    const profileStore = new ProfileStore(db);
    const leaderboard = new LeaderboardService(db);

    // 1. Seed pre-existing email-only (verified), email-only (pending), and reviewer accounts
    const seedTransport = createMemoryVerificationTransport({ emailAuthEnabled: true });
    const seedAuth = new AuthService(db, profileStore, seedTransport);

    const verifiedEmailUser = await createVerifiedPlayer(seedAuth, seedTransport, 99);
    const pendingReg = await seedAuth.registerAccount({
      displayName: 'PendingEmailUser',
      email: 'pending.only@example.com',
      password: 'PendingPassword123!',
      ageConfirmed18Plus: true,
      acceptedTermsAndPrivacy: true,
    });
    assert.equal(pendingReg.ok, true);
    if (!pendingReg.ok) return;

    const reviewer = await seedAuth.syncPlayReviewerAccountFromEnv({
      PLAY_REVIEWER_EMAIL: 'reviewer.preserve@example.com',
      PLAY_REVIEWER_PASSWORD: 'ReviewerPassword!2026',
    });
    assert.equal(reviewer.status, 'created');
    if (reviewer.status !== 'created') return;

    // Record match history & ranked leaderboard entry for the existing verified email account
    const oppSeed = await seedAuth.completeGoogleSignIn({
      googleSubject: 'google-sub-seed-opp',
      email: 'seed.opp@gmail.com',
      displayName: 'SeedOpponent',
    });
    assert.equal(oppSeed.ok, true);
    if (!oppSeed.ok) return;

    const matchId = 'match-preserve-email-history';
    const baseState = createInitialGameState([
      { id: 's-email', name: 'Player 99', type: 'human' },
      { id: 's-opp', name: 'SeedOpponent', type: 'human' },
    ]);
    const finishedState: GameState = {
      ...baseState,
      phase: 'finished',
      donkeyPlayerId: 's-opp',
      players: baseState.players.map((p) =>
        p.id === 's-email'
          ? { ...p, hand: [], finished: true, finishOrder: 1 }
          : { ...p, finished: false, finishOrder: null }
      ),
    };
    const participantsMap = new Map([
      ['s-email', verifiedEmailUser.playerId],
      ['s-opp', oppSeed.account.playerId],
    ]);
    await profileStore.recordMatchStarted({
      matchId,
      mode: 'online',
      roomCode: 'PRV999',
      tableName: 'Preserved History Table',
      difficulty: 'medium',
      visibility: 'public',
      isRanked: true,
      rankedPlayerCount: 2,
      rankedReason: 'Ranked 2P public match',
      participants: [
        {
          seatPlayerId: 's-email',
          profilePlayerId: verifiedEmailUser.playerId,
          displayName: 'Player 99',
          playerType: 'human',
          seatIndex: 0,
        },
        {
          seatPlayerId: 's-opp',
          profilePlayerId: oppSeed.account.playerId,
          displayName: 'SeedOpponent',
          playerType: 'human',
          seatIndex: 1,
        },
      ],
    });
    await profileStore.recordMatchCompleted({
      matchId,
      mode: 'online',
      roomCode: 'PRV999',
      tableName: 'Preserved History Table',
      difficulty: 'medium',
      gameState: finishedState,
      participantProfiles: participantsMap,
    });
    await leaderboard.processRankedMatchCompletion({
      matchId,
      visibility: 'public',
      isRankedMatch: true,
      rankedPlayerCount: 2,
      rankedReason: 'Ranked 2P public match',
      gameState: finishedState,
      participantProfiles: participantsMap,
      verifiedRegisteredProfileIds: new Set([verifiedEmailUser.playerId, oppSeed.account.playerId]),
    });

    // 2. Verify env flag defaults strictly to disabled even when Resend env vars exist
    const disabledEnvStatus = createEnvVerificationTransport({
      RESEND_API_KEY: 're_fake_key_for_test',
      EMAIL_FROM: 'Last Donkey <onboarding@resend.dev>',
      GOOGLE_CLIENT_ID: 'fake-google-id',
      GOOGLE_CLIENT_SECRET: 'fake-google-secret',
    }).getStatus();
    assert.equal(disabledEnvStatus.googleConfigured, true);
    assert.equal(disabledEnvStatus.emailAuthEnabled, false);
    assert.equal(disabledEnvStatus.emailConfigured, false);
    assert.equal(disabledEnvStatus.emailProviderName, null);
    assert.equal(disabledEnvStatus.emailUsingSandboxSender, false);

    // 3. With ENABLE_EMAIL_AUTH disabled, EVERY email auth method returns 403 EMAIL_AUTH_DISABLED
    const pausedTransport = createMemoryVerificationTransport({ emailAuthEnabled: false });
    const pausedAuth = new AuthService(db, profileStore, pausedTransport);

    const blockedMethods = await Promise.all([
      pausedAuth.registerAccount({
        displayName: 'Blocked Email',
        email: 'blocked@example.com',
        password: 'StrongPassword123!',
        ageConfirmed18Plus: true,
        acceptedTermsAndPrivacy: true,
      }),
      pausedAuth.sendEmailVerification(pendingReg.account.playerId),
      pausedAuth.confirmEmailVerification(pendingReg.account.playerId, '123456'),
      pausedAuth.signIn({ identifier: verifiedEmailUser.email, password: 'StrongPassword123!' }),
      pausedAuth.requestAccountRecovery(verifiedEmailUser.email),
      pausedAuth.completeAccountRecovery({
        identifier: verifiedEmailUser.email,
        code: '123456',
        newPassword: 'NewPassword123!',
      }),
    ]);

    for (const res of blockedMethods) {
      assert.equal(res.ok, false);
      if (!res.ok) {
        assert.equal(res.status, 403);
        assert.equal(res.code, 'EMAIL_AUTH_DISABLED');
      }
    }
    assert.equal(pausedTransport.sentEmails.length, 0);

    // 4. Existing email-only accounts, match history, and leaderboard rankings are completely preserved
    const preservedVerified = await pausedAuth.getAccountDetails(verifiedEmailUser.playerId);
    assert.equal(preservedVerified?.playerId, verifiedEmailUser.playerId);
    assert.equal(preservedVerified?.authProvider, 'email');
    assert.equal(preservedVerified?.isVerifiedRegistered, true);
    const preservedHistory = await profileStore.getProfileWithHistory(verifiedEmailUser.playerId);
    assert.equal(preservedHistory?.completedGames.length, 1);
    const board = await leaderboard.getLeaderboard({
      playerCount: 2,
      period: 'all_time',
      viewerPlayerId: verifiedEmailUser.playerId,
    });
    assert.ok(board.entries.some((entry) => entry.playerId === verifiedEmailUser.playerId));

    // 5. Google Sign-In NEVER auto-merges or duplicates existing non-Google email accounts
    const guestAttempt = await profileStore.createGuestProfile({ nickname: 'GuestNoClobber' });
    const mergeVerifiedAttempt = await pausedAuth.completeGoogleSignIn({
      googleSubject: 'google-sub-collision-verified',
      email: verifiedEmailUser.email,
      displayName: 'Google Collision',
      existingGuestPlayerId: guestAttempt.profile.playerId,
    });
    assert.equal(mergeVerifiedAttempt.ok, false);
    if (!mergeVerifiedAttempt.ok) {
      assert.equal(mergeVerifiedAttempt.status, 409);
      assert.equal(mergeVerifiedAttempt.code, 'EMAIL_ACCOUNT_EXISTS');
    }

    const mergePendingAttempt = await pausedAuth.completeGoogleSignIn({
      googleSubject: 'google-sub-collision-pending',
      email: 'pending.only@example.com',
      displayName: 'Pending Collision',
    });
    assert.equal(mergePendingAttempt.ok, false);
    if (!mergePendingAttempt.ok) {
      assert.equal(mergePendingAttempt.status, 409);
      assert.equal(mergePendingAttempt.code, 'EMAIL_ACCOUNT_EXISTS');
    }

    const mergeReviewerAttempt = await pausedAuth.completeGoogleSignIn({
      googleSubject: 'google-sub-collision-reviewer',
      email: 'reviewer.preserve@example.com',
      displayName: 'Reviewer Collision',
    });
    assert.equal(mergeReviewerAttempt.ok, false);
    if (!mergeReviewerAttempt.ok) {
      assert.equal(mergeReviewerAttempt.status, 409);
      assert.equal(mergeReviewerAttempt.code, 'EMAIL_ACCOUNT_EXISTS');
    }

    // Confirm zero duplicates and zero provider overwrites in DB
    const verifiedCount = await db.execute(
      `SELECT COUNT(*) AS cnt, auth_provider, auth_subject FROM players WHERE email_normalized = ? AND deleted_at IS NULL`,
      [verifiedEmailUser.email]
    );
    assert.equal(Number(verifiedCount.rows[0]?.cnt), 1);
    assert.equal(String(verifiedCount.rows[0]?.auth_provider), 'email');
    assert.equal(verifiedCount.rows[0]?.auth_subject, null);

    const pendingCount = await db.execute(
      `SELECT COUNT(*) AS cnt, auth_provider, auth_subject FROM players WHERE email_normalized = ? AND deleted_at IS NULL`,
      ['pending.only@example.com']
    );
    assert.equal(Number(pendingCount.rows[0]?.cnt), 1);
    assert.equal(pendingCount.rows[0]?.auth_provider, null);
    assert.equal(pendingCount.rows[0]?.auth_subject, null);

    // 6. Fresh Google Sign-In succeeds immediately with ZERO email OTP & full ranked eligibility
    const googleUser = await pausedAuth.completeGoogleSignIn({
      googleSubject: 'google-sub-fresh-verified',
      email: 'fresh.google@gmail.com',
      displayName: 'Fresh Google Player',
    });
    assert.equal(googleUser.ok, true);
    if (!googleUser.ok) return;
    assert.equal(googleUser.account.authProvider, 'google');
    assert.equal(googleUser.account.emailVerified, true);
    assert.equal(googleUser.account.accountStatus, 'verified');
    assert.equal(googleUser.account.isVerifiedRegistered, true);
    assert.equal(pausedTransport.sentEmails.length, 0);

    // Repeat sign-in keeps exact same Google player ID
    const repeatGoogle = await pausedAuth.completeGoogleSignIn({
      googleSubject: 'google-sub-fresh-verified',
      email: 'fresh.google@gmail.com',
      displayName: 'Fresh Google Player',
    });
    assert.equal(repeatGoogle.ok, true);
    if (repeatGoogle.ok) {
      assert.equal(repeatGoogle.account.playerId, googleUser.account.playerId);
    }

    // 7. Existing Google account seeded earlier continues signing in cleanly
    const existingGoogleReturn = await pausedAuth.completeGoogleSignIn({
      googleSubject: 'google-sub-seed-opp',
      email: 'seed.opp@gmail.com',
      displayName: 'SeedOpponent',
    });
    assert.equal(existingGoogleReturn.ok, true);
    if (existingGoogleReturn.ok) {
      assert.equal(existingGoogleReturn.account.playerId, oppSeed.account.playerId);
      assert.equal(existingGoogleReturn.account.isVerifiedRegistered, true);
    }

    // 8. Guest gameplay works freely without registration
    const guest = await profileStore.createGuestProfile({ nickname: 'NoRegGuest' });
    assert.equal(guest.profile.isGuest, true);
    assert.ok(guest.profile.playerId.startsWith('ply_'));
  } finally {
    await db.close();
  }
});

test('Legacy account linking migration: password & recovery linking, data preservation, security safeguards, multi-device sessions, and paused email auth', async () => {
  const db = await createLastDonkeyDb({ url: ':memory:' });
  await db.init();
  const profileStore = new ProfileStore(db);
  const leaderboard = new LeaderboardService(db);
  const emailTransport = createMemoryVerificationTransport({ emailAuthEnabled: true });
  const legacySeedAuth = new AuthService(db, profileStore, emailTransport);

  // 1. Seed a legacy email-based account with match history, custom avatar, leaderboard ranking, and password
  const legacyEmail = 'legacy.owner@example.com';
  const legacyPassword = 'OldStrongPassword!42';
  const legacyReg = await legacySeedAuth.registerAccount({
    displayName: 'LegacyAce',
    email: legacyEmail,
    password: legacyPassword,
    avatarId: 'wifi-baba',
    ageConfirmed18Plus: true,
    acceptedTermsAndPrivacy: true,
  });
  assert.equal(legacyReg.ok, true);
  if (!legacyReg.ok) return;
  const legacyPlayerId = legacyReg.account.playerId;

  const regEmailCode = emailTransport.sentEmails[emailTransport.sentEmails.length - 1]?.code;
  assert.ok(regEmailCode);
  const verifyEmail = await legacySeedAuth.confirmEmailVerification(legacyPlayerId, regEmailCode);
  assert.equal(verifyEmail.ok, true);

  // Set custom avatar & record a ranked win so history + leaderboard position exist before migration
  await db.execute(
    `UPDATE players
     SET custom_avatar_url = ?, custom_avatar_mime = 'image/webp', custom_avatar_updated_at = ?
     WHERE id = ?`,
    [`/api/avatars/${legacyPlayerId}?v=1700000000000`, 1700000000000, legacyPlayerId]
  );
  const oppSeed = await legacySeedAuth.completeGoogleSignIn({
    googleSubject: 'google-sub-opp-seed-mig',
    email: 'opp.seed.mig@example.com',
    displayName: 'OpTwo',
  });
  assert.equal(oppSeed.ok, true);
  if (!oppSeed.ok) return;

  const baseState = createInitialGameState([
    { id: 'seat_1', name: 'LegacyAce', type: 'human', avatarId: 'wifi-baba' },
    { id: 'seat_2', name: 'OpTwo', type: 'human', avatarId: 'babloo-uncle' },
  ]);
  const finishedState: GameState = {
    ...baseState,
    phase: 'finished',
    donkeyPlayerId: 'seat_2',
    players: baseState.players.map((p) =>
      p.id === 'seat_1'
        ? { ...p, hand: [], finished: true, finishOrder: 1 }
        : { ...p, finished: false, finishOrder: null }
    ),
  };
  const participantsMap = new Map([
    ['seat_1', legacyPlayerId],
    ['seat_2', oppSeed.account.playerId],
  ]);
  await profileStore.recordMatchStarted({
    matchId: 'match_legacy_migration_1',
    mode: 'online',
    roomCode: 'MIGR01',
    tableName: 'Legacy Migration Table',
    difficulty: 'medium',
    visibility: 'public',
    isRanked: true,
    rankedPlayerCount: 2,
    rankedReason: 'Ranked 2P public match',
    participants: [
      {
        seatPlayerId: 'seat_1',
        profilePlayerId: legacyPlayerId,
        displayName: 'LegacyAce',
        playerType: 'human',
        seatIndex: 0,
      },
      {
        seatPlayerId: 'seat_2',
        profilePlayerId: oppSeed.account.playerId,
        displayName: 'OpTwo',
        playerType: 'human',
        seatIndex: 1,
      },
    ],
  });
  await profileStore.recordMatchCompleted({
    matchId: 'match_legacy_migration_1',
    mode: 'online',
    roomCode: 'MIGR01',
    tableName: 'Legacy Migration Table',
    difficulty: 'medium',
    gameState: finishedState,
    participantProfiles: participantsMap,
  });
  await leaderboard.processRankedMatchCompletion({
    matchId: 'match_legacy_migration_1',
    visibility: 'public',
    isRankedMatch: true,
    rankedPlayerCount: 2,
    rankedReason: 'Ranked 2P public match',
    gameState: finishedState,
    participantProfiles: participantsMap,
    verifiedRegisteredProfileIds: new Set([legacyPlayerId, oppSeed.account.playerId]),
  });
  const passwordHashBefore = String(
    (
      await db.execute(`SELECT password_hash FROM players WHERE id = ?`, [legacyPlayerId])
    ).rows[0]?.password_hash ?? ''
  );
  assert.ok(isValidScryptPasswordHash(passwordHashBefore));

  // Create a second legacy account for forgot-password recovery testing
  const recEmail = 'legacy.forgot@example.com';
  const recReg = await legacySeedAuth.registerAccount({
    displayName: 'ForgotLegacy',
    email: recEmail,
    password: 'ForgotPassword!99',
    avatarId: 'babloo-uncle',
    ageConfirmed18Plus: true,
    acceptedTermsAndPrivacy: true,
  });
  assert.equal(recReg.ok, true);
  if (!recReg.ok) return;
  const recPlayerId = recReg.account.playerId;

  // Create a Play Reviewer account (must NEVER be linkable via Google)
  await db.execute(
    `INSERT INTO players (
       id, secret_hash, recovery_code_hash, nickname, avatar_id, is_guest, auth_provider,
       email_normalized, email_masked, email_verified_at, password_hash, account_status,
       created_at, updated_at
     ) VALUES (?, ?, ?, 'ReviewerBot', 'babloo-uncle', 0, ?, ?, 'r***@example.com', ?, ?, 'verified', ?, ?)`,
    [
      'plr_reviewer_guard',
      'hash_guard_secret',
      'hash_guard_recovery_code',
      PLAY_REVIEWER_AUTH_PROVIDER,
      'reviewer.guard@example.com',
      Date.now(),
      await hashPassword('ReviewerSecret!123'),
      Date.now(),
      Date.now(),
    ]
  );

  // Switch to production mode: ENABLE_EMAIL_AUTH=false (email transport still available ONLY for recovery)
  const prodTransport = createMemoryVerificationTransport({ emailAuthEnabled: false });
  const recoveryCapableTransport: VerificationTransport = {
    getStatus: () => ({
      googleConfigured: true,
      emailAuthEnabled: false,
      emailConfigured: true,
      emailProviderName: 'RecoveryEmailTest',
      mobileOtpEnabled: false,
      smsConfigured: false,
      smsProviderName: null,
    }),
    sendEmailCode: prodTransport.sendEmailCode.bind(prodTransport),
    sendSmsCode: prodTransport.sendSmsCode.bind(prodTransport),
  };
  const auth = new AuthService(db, profileStore, recoveryCapableTransport);

  // Scenario 14: Normal email registration & password login remain strictly disabled
  const blockedReg = await auth.registerAccount({
    displayName: 'ShouldFail',
    email: 'blocked@example.com',
    password: 'StrongPassword!1',
    ageConfirmed18Plus: true,
    acceptedTermsAndPrivacy: true,
  });
  assert.equal(blockedReg.ok, false);
  if (!blockedReg.ok) assert.equal(blockedReg.code, 'EMAIL_AUTH_DISABLED');

  const blockedLogin = await auth.signIn({
    identifier: legacyEmail,
    password: legacyPassword,
  });
  assert.equal(blockedLogin.ok, false);
  if (!blockedLogin.ok) assert.equal(blockedLogin.code, 'EMAIL_AUTH_DISABLED');

  // Scenario 1 & 2: New Google registration & repeat Google login keep the same permanent ID
  const newGoogle = await auth.completeGoogleSignIn({
    googleSubject: 'google-sub-fresh-001',
    email: 'fresh.google@example.com',
    displayName: 'FreshGoogle',
  });
  assert.equal(newGoogle.ok, true);
  if (!newGoogle.ok) return;
  assert.equal(newGoogle.account.isVerifiedRegistered, true);

  const repeatGoogle = await auth.completeGoogleSignIn({
    googleSubject: 'google-sub-fresh-001',
    email: 'fresh.google@example.com',
    displayName: 'FreshGoogle Renamed',
  });
  assert.equal(repeatGoogle.ok, true);
  if (!repeatGoogle.ok) return;
  assert.equal(repeatGoogle.account.playerId, newGoogle.account.playerId);

  // Scenario 7a: Reviewer accounts and tampered tokens cannot be linked
  const reviewerChallenge = await auth.issueAccountLinkChallenge({
    googleSubject: 'google-sub-evil-reviewer',
    email: 'reviewer.guard@example.com',
    displayName: 'Evil',
  });
  assert.equal(reviewerChallenge, null);

  const tamperedAttempt = await auth.completeAccountLinkWithPassword({
    linkToken: 'alc_tampered_invalid_token_value_123456',
    password: legacyPassword,
  });
  assert.equal(tamperedAttempt.ok, false);

  // Scenario 7b: Google subject already linked to another account cannot issue a link challenge
  const stolenSubChallenge = await auth.issueAccountLinkChallenge({
    googleSubject: 'google-sub-fresh-001',
    email: legacyEmail,
    displayName: 'AlreadyLinked',
  });
  assert.equal(stolenSubChallenge, null);

  // Scenario 8: Cancelled migration leaves legacy account completely untouched
  const unrelatedGuest = await profileStore.createGuestProfile({ nickname: 'StayGuest' });
  const cancelledChallenge = await auth.issueAccountLinkChallenge({
    googleSubject: 'google-sub-legacy-owner',
    email: legacyEmail,
    displayName: 'Legacy Google',
  });
  assert.ok(cancelledChallenge);
  assert.equal(cancelledChallenge.hasPassword, true);
  await auth.cancelAccountLinkChallenge(cancelledChallenge.linkToken);
  const afterCancel = await auth.completeAccountLinkWithPassword({
    linkToken: cancelledChallenge.linkToken,
    password: legacyPassword,
  });
  assert.equal(afterCancel.ok, false);
  const legacyAfterCancel = await db.execute(
    `SELECT auth_provider, auth_subject FROM players WHERE id = ?`,
    [legacyPlayerId]
  );
  assert.equal(String(legacyAfterCancel.rows[0]?.auth_provider), 'email');
  assert.equal(legacyAfterCancel.rows[0]?.auth_subject, null);

  // Scenario 4: Wrong password increments attempts and locks after MAX_LINK_CHALLENGE_ATTEMPTS (5)
  const lockoutChallenge = await auth.issueAccountLinkChallenge({
    googleSubject: 'google-sub-legacy-owner',
    email: legacyEmail,
    displayName: 'Legacy Google',
  });
  assert.ok(lockoutChallenge);
  for (let i = 0; i < MAX_LINK_CHALLENGE_ATTEMPTS; i += 1) {
    const wrong = await auth.completeAccountLinkWithPassword({
      linkToken: lockoutChallenge.linkToken,
      password: 'WrongPassword!' + i,
    });
    assert.equal(wrong.ok, false);
  }
  const lockedEvenIfRight = await auth.completeAccountLinkWithPassword({
    linkToken: lockoutChallenge.linkToken,
    password: legacyPassword,
  });
  assert.equal(lockedEvenIfRight.ok, false);

  // Scenario 6a: Expired challenge is rejected
  const expiredChallenge = await auth.issueAccountLinkChallenge({
    googleSubject: 'google-sub-legacy-owner',
    email: legacyEmail,
    displayName: 'Legacy Google',
  });
  assert.ok(expiredChallenge);
  await db.execute(
    `UPDATE account_link_challenges SET expires_at = ? WHERE target_player_id = ? AND cancelled_at IS NULL`,
    [Date.now() - LEGACY_LINK_CHALLENGE_TTL_MS, legacyPlayerId]
  );
  const expiredAttempt = await auth.completeAccountLinkWithPassword({
    linkToken: expiredChallenge.linkToken,
    password: legacyPassword,
  });
  assert.equal(expiredAttempt.ok, false);

  // Scenario 15: Browser OAuth callback HTML emits OAUTH_AUTH_LINK_REQUIRED with NO token leaked
  const linkCallbackHtml = renderOAuthCallbackHtml({ ok: true, linkRequired: true });
  assert.match(linkCallbackHtml, /OAUTH_AUTH_LINK_REQUIRED/);
  assert.match(linkCallbackHtml, /google_auth=link_required/);
  assert.equal(linkCallbackHtml.includes(expiredChallenge.linkToken), false);
  assert.equal(linkCallbackHtml.includes('alc_'), false);

  // Scenario 3, 6b, 9, 10, 13: Concurrent password linking -> exactly 1 succeeds; preserves all data & admin auth
  const liveChallenge = await auth.issueAccountLinkChallenge({
    googleSubject: 'google-sub-legacy-owner',
    email: legacyEmail,
    displayName: 'Legacy Google',
  });
  assert.ok(liveChallenge);

  // Google Sign-In still refuses auto-linking before proof of ownership
  const preLinkGoogle = await auth.completeGoogleSignIn({
    googleSubject: 'google-sub-legacy-owner',
    email: legacyEmail,
    displayName: 'Legacy Google',
    existingGuestPlayerId: unrelatedGuest.profile.playerId,
  });
  assert.equal(preLinkGoogle.ok, false);
  if (!preLinkGoogle.ok) assert.equal(preLinkGoogle.code, 'EMAIL_ACCOUNT_EXISTS');

  const [attemptA, attemptB] = await Promise.all([
    auth.completeAccountLinkWithPassword({
      linkToken: liveChallenge.linkToken,
      password: legacyPassword,
      userAgent: 'Android-Device-A',
    }),
    auth.completeAccountLinkWithPassword({
      linkToken: liveChallenge.linkToken,
      password: legacyPassword,
      userAgent: 'Desktop-Browser-B',
    }),
  ]);
  const successes = [attemptA, attemptB].filter((r) => r.ok);
  const failures = [attemptA, attemptB].filter((r) => !r.ok);
  assert.equal(successes.length, 1);
  assert.equal(failures.length, 1);
  const linked = successes[0];
  assert.equal(linked.ok, true);
  if (!linked.ok) return;

  // Reused challenge is rejected
  const reused = await auth.completeAccountLinkWithPassword({
    linkToken: liveChallenge.linkToken,
    password: legacyPassword,
  });
  assert.equal(reused.ok, false);

  // Permanent ID, nickname, avatar, custom avatar, password hash, history, leaderboard & admin preserved
  assert.equal(linked.account.playerId, legacyPlayerId);
  assert.equal(linked.account.nickname, 'LegacyAce');
  assert.equal(linked.account.avatarId, 'wifi-baba');
  assert.equal(linked.account.authProvider, 'google');
  assert.equal(linked.account.isVerifiedRegistered, true);
  const preservedPlayerRow = (
    await db.execute(
      `SELECT password_hash, custom_avatar_url FROM players WHERE id = ?`,
      [legacyPlayerId]
    )
  ).rows[0] as Record<string, unknown>;
  assert.equal(String(preservedPlayerRow.password_hash), passwordHashBefore);
  assert.equal(
    String(preservedPlayerRow.custom_avatar_url),
    `/api/avatars/${legacyPlayerId}?v=1700000000000`
  );
  const preservedHistory = await profileStore.getProfileWithHistory(legacyPlayerId);
  assert.equal(preservedHistory?.completedGames.length, 1);
  const board = await leaderboard.getLeaderboard({
    playerCount: 2,
    period: 'all_time',
    viewerPlayerId: legacyPlayerId,
  });
  assert.ok(board.entries.some((entry) => entry.playerId === legacyPlayerId));
  assert.equal(
    await isAuthorizedAdminAccount(db, linked.account, { ADMIN_EMAILS: legacyEmail }),
    true
  );

  // Zero duplicate accounts & unrelated guest untouched
  const emailRowCount = await db.execute(
    `SELECT COUNT(*) AS cnt FROM players WHERE email_normalized = ? AND deleted_at IS NULL`,
    [legacyEmail]
  );
  assert.equal(Number(emailRowCount.rows[0]?.cnt), 1);
  const guestStillExists = await profileStore.getProfileWithHistory(unrelatedGuest.profile.playerId);
  assert.equal(guestStillExists?.profile.isGuest, true);

  // Scenario 3b & 11: Subsequent Google sign-in succeeds directly across multiple devices; signing out one keeps the other active
  const device2SignIn = await auth.completeGoogleSignIn({
    googleSubject: 'google-sub-legacy-owner',
    email: legacyEmail,
    displayName: 'Legacy Google',
    userAgent: 'Desktop-Browser-B',
  });
  assert.equal(device2SignIn.ok, true);
  if (!device2SignIn.ok) return;
  assert.equal(device2SignIn.account.playerId, legacyPlayerId);

  await auth.signOut(`Bearer ${linked.sessionToken}`);
  const session1Check = await auth.authenticateRequest(`Bearer ${linked.sessionToken}`);
  const session2Check = await auth.authenticateRequest(`Bearer ${device2SignIn.sessionToken}`);
  assert.equal(session1Check, null);
  assert.equal(session2Check?.playerId, legacyPlayerId);

  // Scenario 5: Forgot-password recovery code sent strictly to bound email, rejects wrong code, links valid code
  const recChallenge = await auth.issueAccountLinkChallenge({
    googleSubject: 'google-sub-forgot-owner',
    email: recEmail,
    displayName: 'Forgot Google',
  });
  assert.ok(recChallenge);
  const recSend = await auth.requestAccountLinkRecoveryCode(recChallenge.linkToken);
  assert.equal(recSend.ok, true);
  const sentTo = prodTransport.sentEmails[prodTransport.sentEmails.length - 1];
  assert.equal(sentTo?.toEmail, recEmail);
  assert.ok(sentTo?.code);

  const wrongCodeAttempt = await auth.completeAccountLinkWithRecoveryCode({
    linkToken: recChallenge.linkToken,
    code: sentTo.code === '000000' ? '111111' : '000000',
  });
  assert.equal(wrongCodeAttempt.ok, false);

  const validCodeLink = await auth.completeAccountLinkWithRecoveryCode({
    linkToken: recChallenge.linkToken,
    code: sentTo.code,
    userAgent: 'Mobile-Recovery',
  });
  assert.equal(validCodeLink.ok, true);
  if (!validCodeLink.ok) return;
  assert.equal(validCodeLink.account.playerId, recPlayerId);
  assert.equal(validCodeLink.account.nickname, 'ForgotLegacy');
  assert.equal(validCodeLink.account.authProvider, 'google');
  await db.close();
});

test('Gmail HTTPS REST API provider: OAuth refresh caching, 401 retry, revocation safety, CRLF protection, friendly errors, and paused email auth', async () => {
  const GMAIL_ENV = {
    EMAIL_PROVIDER: 'gmail',
    ENABLE_EMAIL_AUTH: 'false',
    GMAIL_CLIENT_ID: 'test-gmail-client-id.apps.googleusercontent.com',
    GMAIL_CLIENT_SECRET: 'test-gmail-client-secret-XYZ',
    GMAIL_REFRESH_TOKEN: 'test-gmail-refresh-token-SECRET',
    GMAIL_SENDER_EMAIL: 'lastdonkeygame@gmail.com',
    RESEND_API_KEY: 're_should_not_be_used',
    EMAIL_FROM: 'ignored@example.com',
  };

  // 1. MIME builder blocks header injection and encodes non-ASCII subjects safely
  assert.equal(
    buildGmailRawMessage({
      fromEmail: 'lastdonkeygame@gmail.com\r\nBcc: evil@example.com',
      toEmail: 'player@example.com',
      subject: 'Hello',
      text: 'Body',
    }),
    null
  );
  assert.equal(
    buildGmailRawMessage({
      fromEmail: 'lastdonkeygame@gmail.com',
      toEmail: 'player@example.com\nCc: evil@example.com',
      subject: 'Hello',
      text: 'Body',
    }),
    null
  );
  const rawUtf8 = buildGmailRawMessage({
    fromEmail: 'lastdonkeygame@gmail.com',
    toEmail: 'player@example.com',
    subject: 'Last Donkey — Recovery',
    text: 'Code: 123456',
  });
  assert.ok(rawUtf8);
  assert.equal(/[+/=]/.test(rawUtf8), false);
  const decodedMime = Buffer.from(rawUtf8.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString(
    'utf8'
  );
  assert.match(decodedMime, /^From: Last Donkey <lastdonkeygame@gmail\.com>\r\n/m);
  assert.match(decodedMime, /^To: player@example\.com\r\n/m);
  assert.match(decodedMime, /^Subject: =\?UTF-8\?B\?/m);

  // 2. Strict EMAIL_PROVIDER=gmail fails closed when incomplete (never falls back to Resend)
  const incompleteGmailLogs: string[] = [];
  let unexpectedFetchCalled = false;
  const incompleteGmail = createEnvVerificationTransport(
    { ...GMAIL_ENV, GMAIL_REFRESH_TOKEN: '' },
    {
      fetchImpl: async () => {
        unexpectedFetchCalled = true;
        return new Response('{}', { status: 200 });
      },
      logError: (msg) => incompleteGmailLogs.push(msg),
    }
  );
  assert.equal(incompleteGmail.getStatus().emailAuthEnabled, false);
  assert.equal(incompleteGmail.getStatus().emailConfigured, false);
  const incompleteRes = await incompleteGmail.sendEmailCode({
    toEmail: 'player@example.com',
    code: '654321',
    purpose: 'account_recovery',
    displayName: 'Player',
  });
  assert.equal(incompleteRes.ok, false);
  assert.equal(unexpectedFetchCalled, false);
  if (!incompleteRes.ok) {
    assert.equal(incompleteRes.code, 'EMAIL_PROVIDER_NOT_CONFIGURED');
    assert.equal(incompleteRes.message, PLAYER_FRIENDLY_RECOVERY_UNAVAILABLE_MESSAGE);
  }

  // 3. Explicit EMAIL_PROVIDER=sendgrid selects SendGrid even when RESEND_API_KEY is present
  const sgCalls: string[] = [];
  const sgTransport = createEnvVerificationTransport(
    {
      EMAIL_PROVIDER: 'sendgrid',
      ENABLE_EMAIL_AUTH: 'true',
      RESEND_API_KEY: 're_ignored',
      SENDGRID_API_KEY: 'sg_test_key',
      EMAIL_FROM: 'noreply@lastdonkey.example',
    },
    {
      fetchImpl: async (url) => {
        sgCalls.push(String(url));
        return new Response('', { status: 202 });
      },
    }
  );
  assert.equal(sgTransport.getStatus().emailProviderName, 'SendGrid');
  const sgRes = await sgTransport.sendEmailCode({
    toEmail: 'player@example.com',
    code: '111222',
    purpose: 'account_recovery',
    displayName: 'Player',
  });
  assert.equal(sgRes.ok, true);
  assert.deepEqual(sgCalls, ['https://api.sendgrid.com/v3/mail/send']);

  // 4. Token caching, 401 single-retry refresh, and full RFC 2822 delivery from lastdonkeygame@gmail.com
  let clockMs = 1_700_000_000_000;
  let tokenFetches = 0;
  let sendFetches = 0;
  const capturedSendBodies: Array<{ raw: string }> = [];
  const sanitizedLogs: string[] = [];

  const cachedGmail = createEnvVerificationTransport(GMAIL_ENV, {
    now: () => clockMs,
    logError: (msg) => sanitizedLogs.push(msg),
    fetchImpl: async (url, init) => {
      const target = String(url);
      if (target === 'https://oauth2.googleapis.com/token') {
        tokenFetches += 1;
        const bodyStr = String(init?.body ?? '');
        assert.match(bodyStr, /grant_type=refresh_token/);
        assert.match(bodyStr, /client_id=test-gmail-client-id/);
        assert.match(bodyStr, /client_secret=test-gmail-client-secret-XYZ/);
        assert.match(bodyStr, /refresh_token=test-gmail-refresh-token-SECRET/);
        return new Response(
          JSON.stringify({ access_token: `access_tok_${tokenFetches}`, expires_in: 3600 }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (target === 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send') {
        sendFetches += 1;
        const headers = (init?.headers ?? {}) as Record<string, string>;
        if (sendFetches === 3) {
          // Simulate early server-side token invalidation -> triggers exactly 1 refresh retry
          return new Response(JSON.stringify({ error: { code: 401, message: 'Invalid Credentials' } }), {
            status: 401,
          });
        }
        assert.equal(headers.Authorization, `Bearer access_tok_${tokenFetches}`);
        capturedSendBodies.push(JSON.parse(String(init?.body ?? '{}')) as { raw: string });
        return new Response(JSON.stringify({ id: 'gmail_msg_123' }), { status: 200 });
      }
      throw new Error(`Unexpected URL: ${target}`);
    },
  });

  // ENABLE_EMAIL_AUTH=false stays false in public status
  assert.equal(cachedGmail.getStatus().emailAuthEnabled, false);
  assert.equal(cachedGmail.getStatus().emailConfigured, false);
  assert.equal(cachedGmail.getStatus().emailProviderName, null);

  const firstSend = await cachedGmail.sendEmailCode({
    toEmail: 'legacy.user@example.com',
    code: '987654',
    purpose: 'account_recovery',
    displayName: 'Legacy\r\nPlayer',
  });
  assert.equal(firstSend.ok, true);
  if (firstSend.ok) assert.equal(firstSend.provider, 'Gmail');
  assert.equal(tokenFetches, 1);

  // Second send within expiry reuses cached access token
  clockMs += 60_000;
  const secondSend = await cachedGmail.sendEmailCode({
    toEmail: 'legacy.user@example.com',
    code: '123987',
    purpose: 'account_recovery',
    displayName: 'Legacy Player',
  });
  assert.equal(secondSend.ok, true);
  assert.equal(tokenFetches, 1);

  // Verify raw RFC 2822 message contents (sender, recipient, sanitized name, OTP code)
  const sentRaw = capturedSendBodies[0]!.raw;
  const sentMime = Buffer.from(sentRaw.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
  assert.match(sentMime, /From: Last Donkey <lastdonkeygame@gmail\.com>/);
  assert.match(sentMime, /To: legacy\.user@example\.com/);
  const mimeBodyBase64 = sentMime.split('\r\n\r\n')[1]!;
  const mimeBodyText = Buffer.from(mimeBodyBase64, 'base64').toString('utf8');
  assert.match(mimeBodyText, /987654/);
  assert.match(mimeBodyText, /10 minutes/i);
  assert.equal(mimeBodyText.includes('Legacy\r\nPlayer'), false);

  // Third send hits 401 -> refreshes token once and succeeds on retry
  const retrySend = await cachedGmail.sendEmailCode({
    toEmail: 'legacy.user@example.com',
    code: '445566',
    purpose: 'account_recovery',
    displayName: 'Legacy Player',
  });
  assert.equal(retrySend.ok, true);
  assert.equal(tokenFetches, 2);
  assert.equal(sendFetches, 4);

  // 5. Revoked/expired refresh token (invalid_grant) fails cleanly with zero leaked secrets/codes
  const revokedLogs: string[] = [];
  const revokedGmail = createEnvVerificationTransport(GMAIL_ENV, {
    logError: (msg) => revokedLogs.push(msg),
    fetchImpl: async () =>
      new Response(
        JSON.stringify({
          error: 'invalid_grant',
          error_description: 'Token has been expired or revoked.',
        }),
        { status: 400 }
      ),
  });
  const revokedRes = await revokedGmail.sendEmailCode({
    toEmail: 'legacy.user@example.com',
    code: '334455',
    purpose: 'account_recovery',
    displayName: 'Legacy Player',
  });
  assert.equal(revokedRes.ok, false);
  if (!revokedRes.ok) {
    assert.equal(revokedRes.reason, 'oauth_credentials_invalid');
    assert.equal(revokedRes.message, PLAYER_FRIENDLY_RECOVERY_UNAVAILABLE_MESSAGE);
    for (const secret of [
      GMAIL_ENV.GMAIL_CLIENT_SECRET,
      GMAIL_ENV.GMAIL_REFRESH_TOKEN,
      'invalid_grant',
      '334455',
    ]) {
      assert.equal(revokedRes.message.includes(secret), false);
      assert.equal(revokedLogs.join(' ').includes(secret), false);
    }
    assert.equal(revokedLogs.join(' ').includes('legacy.user@example.com'), false);
  }

  // 6. Rate-limit (429) & AuthService end-to-end recovery code flow keep ENABLE_EMAIL_AUTH=false
  const db = await createLastDonkeyDb({ url: ':memory:' });
  await db.init();
  try {
    const profileStore = new ProfileStore(db);
    const seedTransport = createMemoryVerificationTransport({ emailAuthEnabled: true });
    const seedAuth = new AuthService(db, profileStore, seedTransport);
    const reg = await seedAuth.registerAccount({
      displayName: 'GmailLegacyUser',
      email: 'gmail.legacy@example.com',
      password: 'LegacyPassword!10',
      avatarId: 'wifi-baba',
      ageConfirmed18Plus: true,
      acceptedTermsAndPrivacy: true,
    });
    assert.equal(reg.ok, true);
    if (!reg.ok) return;

    let gmailMode: 'ok' | 'rate_limited' | 'revoked' = 'ok';
    let lastDeliveredCode = '';
    const prodGmailTransport = createEnvVerificationTransport(GMAIL_ENV, {
      logError: () => {},
      fetchImpl: async (url, init) => {
        if (String(url) === 'https://oauth2.googleapis.com/token') {
          if (gmailMode === 'revoked') {
            return new Response(JSON.stringify({ error: 'invalid_grant' }), { status: 400 });
          }
          return new Response(JSON.stringify({ access_token: 'e2e_tok', expires_in: 3600 }), {
            status: 200,
          });
        }
        if (gmailMode === 'rate_limited') {
          return new Response(JSON.stringify({ error: { code: 429, message: 'Quota exceeded' } }), {
            status: 429,
          });
        }
        if (gmailMode === 'revoked') {
          return new Response(JSON.stringify({ error: { code: 401, message: 'Invalid Credentials' } }), {
            status: 401,
          });
        }
        const parsed = JSON.parse(String(init?.body ?? '{}')) as { raw: string };
        const mime = Buffer.from(parsed.raw.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString(
          'utf8'
        );
        const bodyText = Buffer.from(mime.split('\r\n\r\n')[1]!, 'base64').toString('utf8');
        const match = bodyText.match(/\b(\d{6})\b/);
        assert.ok(match);
        lastDeliveredCode = match[1];
        return new Response(JSON.stringify({ id: 'msg_e2e' }), { status: 200 });
      },
    });

    const prodAuth = new AuthService(db, profileStore, prodGmailTransport);

    // Normal email login remains strictly disabled
    const blockedSignIn = await prodAuth.signIn({
      identifier: 'gmail.legacy@example.com',
      password: 'LegacyPassword!10',
    });
    assert.equal(blockedSignIn.ok, false);
    if (!blockedSignIn.ok) assert.equal(blockedSignIn.code, 'EMAIL_AUTH_DISABLED');

    const challenge = await prodAuth.issueAccountLinkChallenge({
      googleSubject: 'google-sub-gmail-e2e',
      email: 'gmail.legacy@example.com',
      displayName: 'Gmail Legacy',
    });
    assert.ok(challenge);

    // Rate-limit failure surfaces friendly 429 message and creates NO verification challenge row
    gmailMode = 'rate_limited';
    const rlRes = await prodAuth.requestAccountLinkRecoveryCode(challenge.linkToken);
    assert.equal(rlRes.ok, false);
    if (!rlRes.ok) {
      assert.equal(rlRes.status, 429);
      assert.equal(rlRes.message, PLAYER_FRIENDLY_RECOVERY_RATE_LIMIT_MESSAGE);
    }

    // Revoked credentials failure surfaces friendly 502 message
    gmailMode = 'revoked';
    const revRes = await prodAuth.requestAccountLinkRecoveryCode(challenge.linkToken);
    assert.equal(revRes.ok, false);
    if (!revRes.ok) {
      assert.equal(revRes.status, 502);
      assert.equal(revRes.message, PLAYER_FRIENDLY_RECOVERY_UNAVAILABLE_MESSAGE);
    }

    // Zero pending verification challenges were persisted during failures
    const failedChallenges = await db.execute(
      `SELECT COUNT(*) AS cnt FROM verification_challenges WHERE purpose = 'account_recovery'`
    );
    assert.equal(Number(failedChallenges.rows[0]?.cnt), 0);

    // Successful Gmail delivery allows completing the account link cleanly
    gmailMode = 'ok';
    const sendOk = await prodAuth.requestAccountLinkRecoveryCode(challenge.linkToken);
    assert.equal(sendOk.ok, true);
    assert.match(lastDeliveredCode, /^\d{6}$/);

    const linked = await prodAuth.completeAccountLinkWithRecoveryCode({
      linkToken: challenge.linkToken,
      code: lastDeliveredCode,
    });
    assert.equal(linked.ok, true);
    if (linked.ok) {
      assert.equal(linked.account.playerId, reg.account.playerId);
      assert.equal(linked.account.authProvider, 'google');
    }
  } finally {
    await db.close();
  }
});

