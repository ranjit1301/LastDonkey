import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { createLastDonkeyDb } from './db.ts';
import { isAuthorizedAdminAccount } from './adminAuth.ts';
import { AdminService } from './adminService.ts';
import {
  NotificationService,
  sanitizeNotificationActionUrl,
} from './notificationService.ts';
import {
  getFirebaseProjectId,
  isFirebaseAuthConfigured,
  verifyFirebaseIdToken,
} from './googleOAuth.ts';
import { resolveAndroidUpdatePolicy } from './appUpdatePolicy.ts';
import { DEFAULT_SETTINGS } from '../lib/settings.ts';
import { parseNativeRemoteConfigDetail } from '../lib/firebaseTelemetry.ts';
import type { AuthenticatedAccountDetails } from './authService.ts';

const ROOT = process.cwd();
const TEST_PROJECT_ID = 'gen-lang-client-test';

function generateRsaKeyPair(kid: string) {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
  });
  const exported = publicKey.export({ format: 'jwk' }) as { n: string; e: string };
  return {
    privateKey,
    jwk: {
      kty: 'RSA',
      kid,
      alg: 'RS256',
      use: 'sig',
      n: exported.n,
      e: exported.e,
    },
  };
}

function signRs256Jwt(
  header: Record<string, unknown>,
  payload: Record<string, unknown>,
  privateKey: crypto.KeyObject
): string {
  const encH = Buffer.from(JSON.stringify(header)).toString('base64url');
  const encP = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const input = `${encH}.${encP}`;
  const sig = crypto.sign('RSA-SHA256', Buffer.from(input, 'utf8'), privateKey).toString('base64url');
  return `${input}.${sig}`;
}

function makeAccount(overrides: Partial<AuthenticatedAccountDetails> = {}): AuthenticatedAccountDetails {
  return {
    playerId: 'plr_admin_test',
    nickname: 'Owner',
    avatarId: 'owl',
    isGuest: false,
    accountStatus: 'verified',
    isVerifiedRegistered: true,
    emailMasked: 'a***@example.com',
    emailVerified: true,
    phoneMasked: null,
    phoneVerified: false,
    ageConfirmed18Plus: true,
    termsAccepted: true,
    privacyAccepted: true,
    authProvider: 'google',
    hasPassword: false,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    ...overrides,
  };
}

describe('Last Donkey v1.8 — Firebase Auth, Notifications, Admin RBAC & Telemetry', () => {
  it('verifies Firebase ID tokens strictly with RS256 JWKS, Google sub extraction, freshness, and replay prevention', async () => {
    const nowMs = Date.now();
    const nowSec = Math.floor(nowMs / 1000);
    const { privateKey, jwk } = generateRsaKeyPair('fb-kid-1');
    const env = { FIREBASE_PROJECT_ID: TEST_PROJECT_ID };

    assert.equal(getFirebaseProjectId(env), TEST_PROJECT_ID);
    assert.equal(isFirebaseAuthConfigured(env), true);
    assert.equal(isFirebaseAuthConfigured({}), false);

    // Fails closed when project ID is unset
    const unconfigured = await verifyFirebaseIdToken({
      idToken: 'a.b.c',
      env: {},
      nowMs,
      getJwks: async () => [jwk],
    });
    assert.equal(unconfigured.ok, false);
    if (!unconfigured.ok) {
      assert.equal(unconfigured.code, 'FIREBASE_AUTH_NOT_CONFIGURED');
    }

    const basePayload = {
      iss: `https://securetoken.google.com/${TEST_PROJECT_ID}`,
      aud: TEST_PROJECT_ID,
      exp: nowSec + 3600,
      iat: nowSec - 10,
      auth_time: nowSec - 10,
      sub: 'firebase-uid-999',
      email: 'Player@Example.com',
      email_verified: true,
      name: 'Test Player',
      firebase: {
        identities: {
          'google.com': ['112233445566778899'],
        },
      },
    };

    const validToken = signRs256Jwt({ alg: 'RS256', kid: 'fb-kid-1', typ: 'JWT' }, basePayload, privateKey);
    const okRes = await verifyFirebaseIdToken({
      idToken: validToken,
      env,
      nowMs,
      getJwks: async () => [jwk],
    });
    assert.equal(okRes.ok, true);
    if (okRes.ok) {
      // Must preserve underlying Google subject ID so existing player IDs do not change
      assert.equal(okRes.profile.sub, '112233445566778899');
      assert.equal(okRes.profile.email, 'player@example.com');
      assert.equal(okRes.profile.emailVerified, true);
      assert.equal(okRes.profile.name, 'Test Player');
    }

    // Replay of same token must fail
    const replayRes = await verifyFirebaseIdToken({
      idToken: validToken,
      env,
      nowMs,
      getJwks: async () => [jwk],
    });
    assert.equal(replayRes.ok, false);
    if (!replayRes.ok) {
      assert.equal(replayRes.code, 'TOKEN_REPLAYED');
    }

    // Reject wrong issuer
    const wrongIss = signRs256Jwt(
      { alg: 'RS256', kid: 'fb-kid-1' },
      { ...basePayload, iss: 'https://securetoken.google.com/wrong-project' },
      privateKey
    );
    const issRes = await verifyFirebaseIdToken({
      idToken: wrongIss,
      env,
      nowMs,
      skipReplayStore: true,
      getJwks: async () => [jwk],
    });
    assert.equal(issRes.ok, false);

    // Reject wrong audience
    const wrongAud = signRs256Jwt(
      { alg: 'RS256', kid: 'fb-kid-1' },
      { ...basePayload, aud: 'other-project' },
      privateKey
    );
    const audRes = await verifyFirebaseIdToken({
      idToken: wrongAud,
      env,
      nowMs,
      skipReplayStore: true,
      getJwks: async () => [jwk],
    });
    assert.equal(audRes.ok, false);

    // Reject expired token
    const expired = signRs256Jwt(
      { alg: 'RS256', kid: 'fb-kid-1' },
      { ...basePayload, exp: nowSec - 120 },
      privateKey
    );
    const expRes = await verifyFirebaseIdToken({
      idToken: expired,
      env,
      nowMs,
      skipReplayStore: true,
      getJwks: async () => [jwk],
    });
    assert.equal(expRes.ok, false);

    // Reject stale auth_time (> 5 minutes)
    const staleAuth = signRs256Jwt(
      { alg: 'RS256', kid: 'fb-kid-1' },
      { ...basePayload, auth_time: nowSec - 600 },
      privateKey
    );
    const staleRes = await verifyFirebaseIdToken({
      idToken: staleAuth,
      env,
      nowMs,
      skipReplayStore: true,
      getJwks: async () => [jwk],
    });
    assert.equal(staleRes.ok, false);
    if (!staleRes.ok) {
      assert.equal(staleRes.code, 'STALE_AUTH_TOKEN');
    }

    // Reject unverified email
    const unverifiedEmail = signRs256Jwt(
      { alg: 'RS256', kid: 'fb-kid-1' },
      { ...basePayload, email_verified: false },
      privateKey
    );
    const unverifiedRes = await verifyFirebaseIdToken({
      idToken: unverifiedEmail,
      env,
      nowMs,
      skipReplayStore: true,
      getJwks: async () => [jwk],
    });
    assert.equal(unverifiedRes.ok, false);
  });

  it('supports isolated individual & broadcast notifications, URL sanitization, FCM graceful fallback & UNREGISTERED token cleanup', async () => {
    const db = createLastDonkeyDb({ url: ':memory:' });
    await db.init();
    const now = Date.now();

    await db.execute(
      `INSERT INTO players (id, secret_hash, recovery_code_hash, nickname, avatar_id, is_guest, account_status, created_at, updated_at)
       VALUES (?, 's1', 'r1', ?, ?, 1, 'guest', ?, ?), (?, 's2', 'r2', ?, ?, 0, 'verified', ?, ?)`,
      ['plr_one', 'One', 'fox', now, now, 'plr_two', 'Two', 'owl', now, now]
    );

    assert.equal(sanitizeNotificationActionUrl('javascript:alert(1)'), null);
    assert.equal(sanitizeNotificationActionUrl('data:text/html,hi'), null);
    assert.equal(sanitizeNotificationActionUrl('http://insecure.example.com'), null);
    assert.equal(sanitizeNotificationActionUrl('//evil.example.com'), null);
    assert.equal(sanitizeNotificationActionUrl('/leaderboard'), '/leaderboard');
    assert.equal(sanitizeNotificationActionUrl('https://lastdonkey.onrender.com/rules'), 'https://lastdonkey.onrender.com/rules');

    const svcNoFcm = new NotificationService(db, { env: {} });
    const bcast = await svcNoFcm.sendNotification({
      title: 'Tournament Tonight',
      body: 'Join the table at 8 PM.',
      category: 'event',
      actionUrl: 'javascript:alert(1)',
      sendPush: true,
    });
    assert.equal(bcast.ok, true);
    if (bcast.ok) {
      assert.equal(bcast.notification.isBroadcast, true);
      assert.equal(bcast.notification.actionUrl, null);
      assert.equal(bcast.push.skippedReason, 'FCM_NOT_CONFIGURED');
    }

    const targeted = await svcNoFcm.sendNotification({
      recipientPlayerId: 'plr_two',
      title: 'Welcome Reward',
      body: 'Thanks for verifying your account.',
      category: 'reward',
      sendPush: false,
    });
    assert.equal(targeted.ok, true);

    // Player One sees broadcast only; Player Two sees both
    const list1 = await svcNoFcm.listForPlayer('plr_one');
    const list2 = await svcNoFcm.listForPlayer('plr_two');
    assert.equal(list1.notifications.length, 1);
    assert.equal(list1.unreadCount, 1);
    assert.equal(list2.notifications.length, 2);
    assert.equal(list2.unreadCount, 2);

    // Player One cannot mark Player Two's private notification as read
    if (targeted.ok) {
      const spoofRead = await svcNoFcm.markRead('plr_one', targeted.notification.id);
      assert.equal(spoofRead.unreadCount, 1);
    }

    // Mark All as Read works per-player
    await svcNoFcm.markAllRead('plr_two');
    const list2After = await svcNoFcm.listForPlayer('plr_two');
    assert.equal(list2After.unreadCount, 0);
    const list1StillUnread = await svcNoFcm.listForPlayer('plr_one');
    assert.equal(list1StillUnread.unreadCount, 1);

    // Test FCM HTTP v1 push dispatch + auto-disabling UNREGISTERED tokens
    const badToken = 'fcm_token_unregistered_1234567890';
    const reg = await svcNoFcm.upsertPushToken({
      playerId: 'plr_one',
      token: badToken,
      platform: 'android',
      enabled: true,
    });
    assert.equal(reg.ok, true);

    const { privateKey: svcPriv } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
    const fakeServiceAccount = JSON.stringify({
      project_id: 'fb-mock-project',
      client_email: 'fcm@fb-mock-project.iam.gserviceaccount.com',
      private_key: svcPriv.export({ format: 'pem', type: 'pkcs8' }).toString(),
      token_uri: 'https://oauth2.example.invalid/token',
    });

    const svcWithFcm = new NotificationService(db, {
      env: { FIREBASE_SERVICE_ACCOUNT_JSON: fakeServiceAccount },
      fetchImpl: async (url) => {
        if (String(url).includes('oauth2.example.invalid')) {
          return new Response(JSON.stringify({ access_token: 'mock-access', expires_in: 3600 }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response(JSON.stringify({ error: { status: 'NOT_FOUND', message: 'UNREGISTERED' } }), {
          status: 404,
          headers: { 'Content-Type': 'application/json' },
        });
      },
    });

    const pushRes = await svcWithFcm.sendNotification({
      recipientPlayerId: 'plr_one',
      title: 'Push Check',
      body: 'Testing unregistered cleanup.',
      sendPush: true,
    });
    assert.equal(pushRes.ok, true);
    if (pushRes.ok) {
      assert.equal(pushRes.push.attempted, 1);
      assert.equal(pushRes.push.failed, 1);
      assert.equal(pushRes.push.disabledTokens, 1);
    }

    const tokRow = await db.execute(`SELECT enabled FROM push_tokens WHERE token = ?`, [badToken]);
    assert.equal(Number((tokRow.rows[0] as Record<string, unknown>).enabled), 0);

    db.close();
  });

  it('enforces fail-closed Admin RBAC and returns sanitized overview/player analytics without leaking secrets', async () => {
    const db = createLastDonkeyDb({ url: ':memory:' });
    await db.init();
    const now = Date.now();

    await db.execute(
      `INSERT INTO players (
         id, secret_hash, recovery_code_hash, nickname, avatar_id, is_guest, account_status, auth_provider,
         email_normalized, email_masked, email_verified_at, created_at, updated_at
       ) VALUES (?, 's_admin', 'r_admin', ?, ?, 0, 'verified', 'google', ?, ?, ?, ?, ?)`,
      ['plr_admin', 'Owner', 'owl', 'owner@example.com', 'o***@example.com', now, now, now]
    );
    await db.execute(
      `INSERT INTO players (id, secret_hash, recovery_code_hash, nickname, avatar_id, is_guest, account_status, created_at, updated_at)
       VALUES (?, 's_guest', 'r_guest', ?, ?, 1, 'guest', ?, ?)`,
      ['plr_guest', 'Guesty', 'fox', now, now]
    );
    await db.execute(
      `INSERT INTO matches (id, mode, status, player_count, difficulty, tricks_played, started_at, completed_at, updated_at)
       VALUES ('m_1', 'online', 'completed', 4, 'medium', 12, ?, ?, ?)`,
      [now - 5000, now, now]
    );
    await db.execute(
      `INSERT INTO match_participants (match_id, seat_player_id, profile_player_id, display_name, player_type, seat_index, participation_status, finish_order, is_win, is_loss)
       VALUES ('m_1', 's1', 'plr_admin', 'Owner', 'human', 0, 'finished', 1, 1, 0)`
    );
    await db.execute(
      `INSERT INTO leaderboard_stats (player_id, player_count_category, period_type, period_key, points, games_played, updated_at)
       VALUES ('plr_admin', 4, 'all_time', 'all_time', 150, 1, ?)`,
      [now]
    );

    const adminAccount = makeAccount({ playerId: 'plr_admin', emailVerified: true });
    const guestAccount = makeAccount({
      playerId: 'plr_guest',
      isGuest: true,
      isVerifiedRegistered: false,
      emailVerified: false,
    });

    // Empty env fails closed
    assert.equal(await isAuthorizedAdminAccount(db, adminAccount, {}), false);
    // Guest always denied even if ID listed
    assert.equal(
      await isAuthorizedAdminAccount(db, guestAccount, { ADMIN_PLAYER_IDS: 'plr_guest' }),
      false
    );
    // Non-listed verified user denied
    assert.equal(
      await isAuthorizedAdminAccount(db, adminAccount, { ADMIN_EMAILS: 'someoneelse@example.com' }),
      false
    );
    // Allowlisted email or playerId granted
    assert.equal(
      await isAuthorizedAdminAccount(db, adminAccount, { ADMIN_EMAILS: 'OWNER@EXAMPLE.COM' }),
      true
    );
    assert.equal(
      await isAuthorizedAdminAccount(db, adminAccount, { ADMIN_PLAYER_IDS: 'plr_admin' }),
      true
    );

    const adminSvc = new AdminService(db);
    const overview = await adminSvc.getOverview();
    assert.equal(overview.totalPlayers, 2);
    assert.equal(overview.registeredUsers, 1);
    assert.equal(overview.guestUsers, 1);
    assert.equal(overview.gamesPlayed, 1);
    assert.equal(overview.completedOnlineMatches, 1);
    assert.equal(overview.difficultyBreakdown.medium, 1);

    const playersPage = await adminSvc.listPlayers({ search: 'Owner' });
    assert.equal(playersPage.total, 1);
    const row = playersPage.players[0];
    assert.equal(row.rankingPoints, 150);
    assert.equal(row.wins, 1);
    assert.equal(row.preferredDifficulty, 'medium');
    assert.equal(row.progression.level, 1);
    assert.equal(row.progression.xp, 0);
    assert.equal('email_normalized' in row, false);
    assert.equal('password_hash' in row, false);

    db.close();
  });

  it('defaults update policy to v1.10 (code 11), settings diagnostics safely, and wires Android Firebase bridge + Remote Config', () => {
    const policy = resolveAndroidUpdatePolicy({});
    assert.equal(policy.latestVersionName, '1.10');
    assert.equal(policy.latestVersionCode, 11);

    assert.equal(DEFAULT_SETTINGS.pushNotificationsEnabled, false);
    assert.equal(DEFAULT_SETTINGS.analyticsEnabled, true);
    assert.equal(DEFAULT_SETTINGS.crashReportsEnabled, true);

    const rc = parseNativeRemoteConfigDetail({
      announcementBanner: '  Welcome to v1.8  ',
      maintenanceMode: false,
      featureFlagsJson: '{"doubleXp":true,"bad":[]}',
    });
    assert.equal(rc.announcementBanner, 'Welcome to v1.8');
    assert.equal(rc.maintenanceMode, false);
    assert.deepEqual(rc.featureFlags, { doubleXp: true });

    const manifest = fs.readFileSync(path.join(ROOT, 'android/app/src/main/AndroidManifest.xml'), 'utf8');
    assert.ok(manifest.includes('android.permission.POST_NOTIFICATIONS'));
    assert.ok(manifest.includes('LastDonkeyFirebaseMessagingService'));

    const mainJava = fs.readFileSync(
      path.join(ROOT, 'android/app/src/main/java/com/lastdonkey/game/MainActivity.java'),
      'utf8'
    );
    assert.ok(mainJava.includes('LastDonkeyNativeTelemetry'));
    assert.ok(mainJava.includes('GoogleAuthProvider.getCredential'));
    assert.ok(mainJava.includes('firebaseSignOut'));
    assert.ok(mainJava.includes('initFirebaseRemoteConfigDefaults'));

    const fcmJava = fs.readFileSync(
      path.join(ROOT, 'android/app/src/main/java/com/lastdonkey/game/LastDonkeyFirebaseMessagingService.java'),
      'utf8'
    );
    assert.ok(fcmJava.includes('last_donkey_announcements'));
    assert.ok(fcmJava.includes('POST_NOTIFICATIONS'));

    const welcomeSrc = fs.readFileSync(path.join(ROOT, 'src/screens/WelcomeScreen.tsx'), 'utf8');
    assert.ok(welcomeSrc.includes('open-notifications-button'));
    assert.ok(welcomeSrc.includes('home-notifications-badge'));
    assert.ok(welcomeSrc.includes('Admin Dashboard'));

    // Ensure previous Gemini-provisioned Firebase project config is completely removed
    assert.equal(fs.existsSync(path.join(ROOT, 'firebase-applet-config.json')), false);
    const serverSrc = fs.readFileSync(path.join(ROOT, 'server.ts'), 'utf8');
    const envExample = fs.readFileSync(path.join(ROOT, '.env.example'), 'utf8');
    const appGradle = fs.readFileSync(path.join(ROOT, 'android/app/build.gradle'), 'utf8');
    const rootGradle = fs.readFileSync(path.join(ROOT, 'android/build.gradle'), 'utf8');

    for (const content of [serverSrc, envExample, appGradle, rootGradle, mainJava, fcmJava]) {
      assert.equal(content.includes('gen-lang-client-0336755246'), false);
      assert.equal(content.includes('726503208748'), false);
    }

    assert.ok(rootGradle.includes('firebase-crashlytics-gradle'));
    assert.ok(rootGradle.includes('perf-plugin'));
    assert.ok(appGradle.includes('firebase-analytics'));
    assert.ok(appGradle.includes('firebase-crashlytics'));
    assert.ok(appGradle.includes('firebase-perf'));
    assert.ok(appGradle.includes('firebase-messaging'));
    assert.ok(appGradle.includes('firebase-auth'));
    assert.ok(appGradle.includes('versionCode 11'));
    assert.ok(appGradle.includes('versionName "1.10"'));
    assert.ok(mainJava.includes('handleOpenNotificationsIntent'));
    assert.ok(serverSrc.includes("app.get('/api/admin/overview'"));
    assert.ok(serverSrc.includes("app.get('/api/admin/players'"));
    assert.ok(serverSrc.includes("app.post('/api/admin/notifications/send'"));
    assert.ok(envExample.includes('FIREBASE_PROJECT_ID='));
    assert.ok(envExample.includes('FIREBASE_SERVICE_ACCOUNT_JSON='));
    assert.ok(envExample.includes('ADMIN_EMAILS='));
  });
});
