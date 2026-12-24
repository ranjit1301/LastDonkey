import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { createLastDonkeyDb } from './db.ts';
import { AdminService, hashPushTokenFingerprint } from './adminService.ts';
import { NotificationService } from './notificationService.ts';

const ROOT = process.cwd();

function generateTestServiceAccountEnv(): Record<string, string> {
  const { privateKey } = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    publicKeyEncoding: { type: 'spki', format: 'pem' },
  });
  return {
    FIREBASE_PROJECT_ID: 'directed-sonar-517419-p8',
    FIREBASE_SERVICE_ACCOUNT_JSON: JSON.stringify({
      project_id: 'directed-sonar-517419-p8',
      client_email: 'fcm-test@directed-sonar-517419-p8.iam.gserviceaccount.com',
      private_key: privateKey,
      token_uri: 'https://oauth2.googleapis.com/token',
    }),
  };
}

describe('Admin Dashboard clickable metric detail views', () => {
  it('guarantees exact count parity between getOverview() and all six detail queries', async () => {
    const db = createLastDonkeyDb({ url: ':memory:' });
    await db.init();
    const now = Date.now();
    const twoDaysAgo = now - 48 * 60 * 60_000;

    // 2 registered (active), 1 guest (active), 1 soft-deleted registered
    await db.execute(
      `INSERT INTO players (
         id, secret_hash, recovery_code_hash, nickname, avatar_id, is_guest, account_status,
         auth_provider, email_normalized, email_masked, email_verified_at, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ['plr_reg_1', 's1', 'r1', 'Alpha', 'owl', 0, 'verified', 'google', 'alpha@example.com', 'a***@example.com', now, now - 9000, now]
    );
    await db.execute(
      `INSERT INTO players (
         id, secret_hash, recovery_code_hash, nickname, avatar_id, is_guest, account_status,
         auth_provider, email_normalized, email_masked, email_verified_at, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ['plr_reg_2', 's2', 'r2', 'Bravo', 'fox', 0, 'verified', 'google', 'bravo@example.com', 'b***@example.com', now, now - 8000, now]
    );
    await db.execute(
      `INSERT INTO players (
         id, secret_hash, recovery_code_hash, nickname, avatar_id, is_guest, account_status,
         created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ['plr_guest_1', 's3', 'r3', 'GuestFox', 'fox', 1, 'guest', now - 7000, now]
    );
    await db.execute(
      `INSERT INTO players (
         id, secret_hash, recovery_code_hash, nickname, avatar_id, is_guest, account_status,
         email_normalized, email_masked, deleted_at, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ['plr_deleted', 's4', 'r4', 'DeletedOne', 'owl', 0, 'deleted', 'del@example.com', 'd***@example.com', now, now - 10000, now]
    );

    // 3 matches: 2 recent (<=24h), 1 older (48h ago). Soft-deleted player in recent match must NOT inflate active count.
    await db.execute(
      `INSERT INTO matches (id, mode, status, room_code, table_name, difficulty, player_count, donkey_name, tricks_played, is_ranked, started_at, completed_at, updated_at)
       VALUES ('m_recent_1', 'online', 'completed', 'AB12', 'Alpha Table', 'hard', 4, 'GuestFox', 15, 1, ?, ?, ?)`,
      [now - 5000, now - 1000, now - 1000]
    );
    await db.execute(
      `INSERT INTO matches (id, mode, status, room_code, table_name, difficulty, player_count, donkey_name, tricks_played, is_ranked, started_at, completed_at, updated_at)
       VALUES ('m_recent_2', 'private', 'active', 'CD34', 'Night Table', 'medium', 2, NULL, 4, 0, ?, NULL, ?)`,
      [now - 4000, now - 500]
    );
    await db.execute(
      `INSERT INTO matches (id, mode, status, room_code, table_name, difficulty, player_count, donkey_name, tricks_played, is_ranked, started_at, completed_at, updated_at)
       VALUES ('m_old', 'offline', 'completed', NULL, NULL, 'easy', 3, 'Bravo', 10, 0, ?, ?, ?)`,
      [twoDaysAgo - 2000, twoDaysAgo, twoDaysAgo]
    );

    await db.execute(
      `INSERT INTO match_participants (match_id, seat_player_id, profile_player_id, display_name, player_type, seat_index, participation_status, is_win, is_loss)
       VALUES
         ('m_recent_1', 's1', 'plr_reg_1', 'Alpha', 'human', 0, 'finished', 1, 0),
         ('m_recent_1', 's2', 'plr_guest_1', 'GuestFox', 'human', 1, 'finished', 0, 1),
         ('m_recent_1', 's3', 'plr_deleted', 'DeletedOne', 'human', 2, 'finished', 0, 0),
         ('m_recent_2', 's1', 'plr_reg_1', 'Alpha', 'human', 0, 'active', NULL, NULL),
         ('m_old', 's1', 'plr_reg_2', 'Bravo', 'human', 0, 'finished', 0, 1)`
    );

    // 2 enabled push tokens, 1 disabled
    const rawTok1 = 'fcm_secret_token_alpha_android_1234567890';
    const rawTok2 = 'fcm_secret_token_bravo_web_0987654321';
    const rawTok3 = 'fcm_secret_token_disabled_ios_5555555555';
    await db.execute(
      `INSERT INTO push_tokens (token, player_id, platform, enabled, updated_at) VALUES
         (?, 'plr_reg_1', 'android', 1, ?),
         (?, 'plr_reg_2', 'web', 1, ?),
         (?, 'plr_guest_1', 'ios', 0, ?)`,
      [rawTok1, now - 100, rawTok2, now - 200, rawTok3, now - 300]
    );

    // 1 legacy untracked notification
    await db.execute(
      `INSERT INTO notifications (id, recipient_player_id, title, body, category, created_by_player_id, created_at)
       VALUES ('ntf_legacy_1', NULL, 'Legacy Welcome', 'Sent before tracking', 'announcement', 'plr_reg_1', ?)`,
      [twoDaysAgo]
    );

    const adminSvc = new AdminService(db);
    const overview = await adminSvc.getOverview();

    const [registered, guests, active24h, matches, pushEnabled, notifications] = await Promise.all([
      adminSvc.listPlayers({ accountType: 'registered' }),
      adminSvc.listPlayers({ accountType: 'guest' }),
      adminSvc.listPlayers({ activeWindow: '24h' }),
      adminSvc.listMatches({}),
      adminSvc.listPushDevices({ status: 'enabled' }),
      adminSvc.listNotificationsHistory({}),
    ]);

    assert.equal(overview.registeredUsers, 2);
    assert.equal(registered.total, overview.registeredUsers);

    assert.equal(overview.guestUsers, 1);
    assert.equal(guests.total, overview.guestUsers);

    assert.equal(overview.activeTodayUsers, 2); // plr_reg_1 and plr_guest_1 only (excludes plr_deleted and m_old)
    assert.equal(active24h.total, overview.activeTodayUsers);

    assert.equal(overview.gamesPlayed, 3);
    assert.equal(matches.total, overview.gamesPlayed);

    assert.equal(overview.enabledPushDevices, 2);
    assert.equal(pushEnabled.total, overview.enabledPushDevices);
    assert.equal(pushEnabled.enabledCount, 2);
    assert.equal(pushEnabled.disabledCount, 1);

    assert.equal(overview.totalNotificationsSent, 1);
    assert.equal(notifications.total, overview.totalNotificationsSent);

    // Strict zero-secret-leak checks
    const pushJson = JSON.stringify(pushEnabled);
    assert.equal(pushJson.includes(rawTok1), false);
    assert.equal(pushJson.includes(rawTok2), false);
    assert.equal(pushJson.includes(rawTok3), false);
    assert.equal(pushJson.includes('alpha@example.com'), false);
    assert.equal(pushJson.includes('bravo@example.com'), false);
    assert.equal(pushEnabled.devices[0].deviceFingerprint, hashPushTokenFingerprint(rawTok1));
    assert.match(pushEnabled.devices[0].deviceFingerprint, /^dev_[0-9a-f]{8}$/);

    const playersJson = JSON.stringify(registered);
    assert.equal(playersJson.includes('alpha@example.com'), false);
    assert.equal(playersJson.includes('bravo@example.com'), false);
    assert.equal(playersJson.includes('s1'), false);
    assert.equal(playersJson.includes('password_hash'), false);
    assert.equal(playersJson.includes('secret_hash'), false);
    assert.equal(playersJson.includes('recovery_code_hash'), false);
    assert.equal(registered.players[0].emailMasked, 'a***@example.com');
    assert.equal(registered.players[0].enabledPushDevices, 1);

    // Search, filters, sorting & pagination
    const filteredMatches = await adminSvc.listMatches({ mode: 'online', difficulty: 'hard' });
    assert.equal(filteredMatches.total, 1);
    assert.equal(filteredMatches.matches[0].roomCode, 'AB12');
    assert.equal(filteredMatches.matches[0].humanParticipants, 3);

    const pagedMatches = await adminSvc.listMatches({
      sortBy: 'tricksPlayed',
      sortDir: 'desc',
      limit: 1,
      offset: 1,
    });
    assert.equal(pagedMatches.total, 3);
    assert.equal(pagedMatches.matches.length, 1);
    assert.equal(pagedMatches.matches[0].matchId, 'm_old');

    // SQL injection / unknown sort field safely ignored
    const safeSort = await adminSvc.listPlayers({
      sortBy: 'DROP TABLE players' as never,
      sortDir: 'SIDEWAYS' as never,
    });
    assert.equal(safeSort.total, 3);

    const pushSearch = await adminSvc.listPushDevices({ status: 'all', platform: 'ios' });
    assert.equal(pushSearch.total, 1);
    assert.equal(pushSearch.devices[0].enabled, false);
    assert.equal(pushSearch.devices[0].deviceFingerprint, hashPushTokenFingerprint(rawTok3));

    db.close();
  });

  it('tracks real FCM acceptance on new sends and keeps legacy rows honestly untracked', async () => {
    const db = createLastDonkeyDb({ url: ':memory:' });
    await db.init();
    const now = Date.now();

    await db.execute(
      `INSERT INTO players (id, secret_hash, recovery_code_hash, nickname, avatar_id, is_guest, account_status, email_masked, created_at, updated_at)
       VALUES ('plr_admin', 'sa', 'ra', 'Owner', 'owl', 0, 'verified', 'o***@example.com', ?, ?),
              ('plr_target', 'st', 'rt', 'TargetOne', 'fox', 0, 'verified', 't***@example.com', ?, ?)`,
      [now, now, now, now]
    );
    await db.execute(
      `INSERT INTO push_tokens (token, player_id, platform, enabled, updated_at) VALUES
         ('valid_token_1234567890_aaa', 'plr_target', 'android', 1, ?),
         ('stale_token_1234567890_bbb', 'plr_target', 'android', 1, ?)`,
      [now, now]
    );

    // Pre-tracking legacy notification
    await db.execute(
      `INSERT INTO notifications (id, recipient_player_id, title, body, category, created_by_player_id, created_at)
       VALUES ('ntf_old', NULL, 'Old Broadcast', 'Legacy message', 'announcement', 'plr_admin', ?)`,
      [now - 60_000]
    );

    const mockFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      if (url.includes('oauth2.googleapis.com/token')) {
        return new Response(JSON.stringify({ access_token: 'mock_fcm_access', expires_in: 3600 }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      const payload = JSON.parse(String(init?.body ?? '{}')) as { message?: { token?: string } };
      if (payload.message?.token === 'stale_token_1234567890_bbb') {
        return new Response(JSON.stringify({ error: { status: 'UNREGISTERED' } }), { status: 404 });
      }
      return new Response(JSON.stringify({ name: 'projects/directed-sonar-517419-p8/messages/123' }), {
        status: 200,
      });
    };

    const notifSvc = new NotificationService(db, {
      env: generateTestServiceAccountEnv(),
      fetchImpl: mockFetch,
    });

    const sentTargeted = await notifSvc.sendNotification({
      recipientPlayerId: 'plr_target',
      title: 'Personal Reward',
      body: 'Thanks for playing!',
      category: 'reward',
      createdByPlayerId: 'plr_admin',
      sendPush: true,
    });
    assert.equal(sentTargeted.ok, true);
    if (!sentTargeted.ok) return;
    assert.equal(sentTargeted.push.attempted, 2);
    assert.equal(sentTargeted.push.sent, 1);
    assert.equal(sentTargeted.push.failed, 1);
    assert.equal(sentTargeted.push.disabledTokens, 1);

    await notifSvc.markRead('plr_target', sentTargeted.notification.id);

    const sentInAppOnly = await notifSvc.sendNotification({
      recipientPlayerId: null,
      title: 'In-App Note',
      body: 'No push requested',
      category: 'update',
      createdByPlayerId: 'plr_admin',
      sendPush: false,
    });
    assert.equal(sentInAppOnly.ok, true);

    const adminSvc = new AdminService(db);
    const history = await adminSvc.listNotificationsHistory({});
    assert.equal(history.total, 3);
    assert.match(history.deliveryReceiptNotice, /per-device delivery confirmation is not available/i);

    const byId = new Map(history.notifications.map((n) => [n.id, n]));

    // Legacy row: honestly untracked, zero fabricated counts
    const oldRow = byId.get('ntf_legacy_1') ?? byId.get('ntf_old');
    assert.ok(oldRow);
    assert.equal(oldRow.pushTrackingStatus, 'untracked_legacy');
    assert.equal(oldRow.pushRequested, null);
    assert.equal(oldRow.pushAttempted, null);
    assert.equal(oldRow.pushAccepted, null);
    assert.equal(oldRow.confirmedDeviceDelivery, null);

    // Tracked targeted row: real FCM acceptance + read count
    const targetedRow = byId.get(sentTargeted.notification.id);
    assert.ok(targetedRow);
    assert.equal(targetedRow.pushTrackingStatus, 'tracked');
    assert.equal(targetedRow.pushRequested, true);
    assert.equal(targetedRow.pushAttempted, 2);
    assert.equal(targetedRow.pushAccepted, 1);
    assert.equal(targetedRow.pushFailed, 1);
    assert.equal(targetedRow.pushDisabledTokens, 1);
    assert.equal(targetedRow.confirmedDeviceDelivery, null);
    assert.equal(targetedRow.readCount, 1);
    assert.equal(targetedRow.recipientNickname, 'TargetOne');
    assert.equal(targetedRow.createdByNickname, 'Owner');

    // Filters
    const untrackedOnly = await adminSvc.listNotificationsHistory({ pushStatus: 'untracked' });
    assert.equal(untrackedOnly.total, 1);
    assert.equal(untrackedOnly.notifications[0].id, 'ntf_old');

    const notRequestedOnly = await adminSvc.listNotificationsHistory({ pushStatus: 'not_requested' });
    assert.equal(notRequestedOnly.total, 1);
    assert.equal(notRequestedOnly.notifications[0].title, 'In-App Note');

    const acceptedOnly = await adminSvc.listNotificationsHistory({ scope: 'targeted', pushStatus: 'accepted' });
    assert.equal(acceptedOnly.total, 1);
    assert.equal(acceptedOnly.notifications[0].id, sentTargeted.notification.id);

    // Ensure no secret leaked
    const histJson = JSON.stringify(history);
    assert.equal(histJson.includes('mock_fcm_access'), false);
    assert.equal(histJson.includes('valid_token_1234567890_aaa'), false);

    db.close();
  });

  it('migrates legacy notifications table without losing rows or fabricating tracking data', async () => {
    const db = createLastDonkeyDb({ url: ':memory:' });
    // Simulate pre-v1.9 notifications table missing push_* columns
    await db.execute(
      `CREATE TABLE notifications (
        id TEXT PRIMARY KEY,
        recipient_player_id TEXT,
        title TEXT NOT NULL,
        body TEXT NOT NULL,
        category TEXT NOT NULL DEFAULT 'announcement',
        action_url TEXT,
        created_by_player_id TEXT,
        created_at INTEGER NOT NULL
      )`
    );
    await db.execute(
      `INSERT INTO notifications (id, title, body, category, created_at)
       VALUES ('ntf_pre_migration', 'Pre-Migration', 'Existing record', 'announcement', 1700000000000)`
    );

    await db.init();
    const health = await db.verifySchemaHealth();
    assert.equal(health.schemaReady, true);
    assert.equal(health.migrationsComplete, true);

    const adminSvc = new AdminService(db);
    const res = await adminSvc.listNotificationsHistory({});
    assert.equal(res.total, 1);
    assert.equal(res.notifications[0].id, 'ntf_pre_migration');
    assert.equal(res.notifications[0].pushTrackingStatus, 'untracked_legacy');
    assert.equal(res.notifications[0].pushAccepted, null);

    db.close();
  });

  it('enforces RBAC, no-store headers, zero polling, and wires all six clickable KPI cards', () => {
    const serverSrc = fs.readFileSync(path.join(ROOT, 'server.ts'), 'utf8');
    for (const route of [
      "/api/admin/overview",
      "/api/admin/players",
      "/api/admin/matches",
      "/api/admin/push-devices",
      "/api/admin/notifications",
    ]) {
      const idx = serverSrc.indexOf(`app.get('${route}'`);
      assert.ok(idx !== -1, `Missing route ${route}`);
      const slice = serverSrc.slice(idx, idx + 450);
      assert.ok(slice.includes("res.setHeader('Cache-Control', 'no-store')"), `${route} missing no-store`);
      assert.ok(slice.includes('requireAdminAccount(req, res)'), `${route} missing requireAdminAccount`);
    }

    const screenSrc = fs.readFileSync(path.join(ROOT, 'src/screens/AdminDashboardScreen.tsx'), 'utf8');
    for (const key of ['registered', 'guests', 'games', 'active24h', 'pushDevices', 'alertsSent']) {
      assert.ok(screenSrc.includes(`key: '${key}'`), `Missing clickable KPI card ${key}`);
    }
    assert.ok(screenSrc.includes('AdminMetricDetailPanel'));
    assert.ok(screenSrc.includes('key={activeMetric}'));
    assert.equal(screenSrc.includes('setInterval'), false);

    const panelSrc = fs.readFileSync(path.join(ROOT, 'src/components/AdminMetricDetailPanel.tsx'), 'utf8');
    assert.equal(panelSrc.includes('setInterval'), false);
    assert.ok(panelSrc.includes('admin-targeted-composer'));
    assert.ok(panelSrc.includes('admin-fcm-honesty-banner'));
    assert.ok(panelSrc.includes('Untracked (legacy)'));
    assert.ok(panelSrc.includes('Not available'));
  });
});
