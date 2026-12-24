import crypto from 'node:crypto';
import type { LastDonkeyDb } from './db.ts';

export type NotificationCategory = 'announcement' | 'event' | 'reward' | 'system' | 'update';

const ALLOWED_CATEGORIES = new Set<NotificationCategory>([
  'announcement',
  'event',
  'reward',
  'system',
  'update',
]);

const MAX_TITLE_LEN = 80;
const MAX_BODY_LEN = 400;
const MAX_ACTION_URL_LEN = 240;
const MAX_TOKEN_LEN = 512;
const FCM_SCOPE = 'https://www.googleapis.com/auth/firebase.messaging';

export interface NotificationItem {
  id: string;
  title: string;
  body: string;
  category: NotificationCategory;
  isBroadcast: boolean;
  actionUrl: string | null;
  isRead: boolean;
  createdAt: number;
}

export interface NotificationListResult {
  notifications: NotificationItem[];
  unreadCount: number;
}

export interface SendNotificationInput {
  recipientPlayerId?: string | null;
  title: string;
  body: string;
  category?: string;
  actionUrl?: string | null;
  createdByPlayerId?: string | null;
  sendPush?: boolean;
}

export interface PushDispatchSummary {
  attempted: number;
  sent: number;
  failed: number;
  disabledTokens: number;
  skippedReason?: string;
}

interface FirebaseServiceAccount {
  project_id?: string;
  client_email?: string;
  private_key?: string;
  token_uri?: string;
}

interface CachedFcmToken {
  accessToken: string;
  expiresAtMs: number;
}

let cachedFcmAccessToken: CachedFcmToken | null = null;

function sanitizeText(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, ' ')
    .replace(/\r\n/g, '\n')
    .trim()
    .slice(0, maxLen);
}

export function sanitizeNotificationActionUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim().slice(0, MAX_ACTION_URL_LEN);
  if (!trimmed) return null;
  // Allow same-origin relative paths only, or strict https:// URLs (never javascript:/data:/http:)
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export function normalizeNotificationCategory(raw: unknown): NotificationCategory {
  if (typeof raw !== 'string') return 'announcement';
  const lower = raw.trim().toLowerCase() as NotificationCategory;
  return ALLOWED_CATEGORIES.has(lower) ? lower : 'announcement';
}

function parseServiceAccountFromEnv(
  env: Record<string, string | undefined> = process.env
): { projectId: string; clientEmail: string; privateKey: string; tokenUri: string } | null {
  const rawJson = env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim();
  if (!rawJson) return null;
  try {
    const parsed = JSON.parse(rawJson) as FirebaseServiceAccount;
    const projectId = (env.FIREBASE_PROJECT_ID?.trim() || parsed.project_id?.trim() || '');
    const clientEmail = parsed.client_email?.trim() || '';
    const privateKey = (parsed.private_key || '').replace(/\\n/g, '\n').trim();
    const tokenUri = parsed.token_uri?.trim() || 'https://oauth2.googleapis.com/token';
    if (!projectId || !clientEmail || !privateKey) return null;
    if (!tokenUri.startsWith('https://')) return null;
    return { projectId, clientEmail, privateKey, tokenUri };
  } catch {
    return null;
  }
}

export function isFcmPushConfigured(
  env: Record<string, string | undefined> = process.env
): boolean {
  return parseServiceAccountFromEnv(env) !== null;
}

async function getFcmAccessToken(
  env: Record<string, string | undefined> = process.env,
  fetchImpl: typeof fetch = fetch
): Promise<{ projectId: string; accessToken: string } | null> {
  const creds = parseServiceAccountFromEnv(env);
  if (!creds) return null;

  const nowMs = Date.now();
  if (cachedFcmAccessToken && cachedFcmAccessToken.expiresAtMs - 60_000 > nowMs) {
    return { projectId: creds.projectId, accessToken: cachedFcmAccessToken.accessToken };
  }

  const nowSec = Math.floor(nowMs / 1000);
  const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64url');
  const claimSet = Buffer.from(
    JSON.stringify({
      iss: creds.clientEmail,
      scope: FCM_SCOPE,
      aud: creds.tokenUri,
      iat: nowSec,
      exp: nowSec + 3600,
    })
  ).toString('base64url');
  const unsigned = `${header}.${claimSet}`;
  const signature = crypto
    .sign('RSA-SHA256', Buffer.from(unsigned, 'utf8'), creds.privateKey)
    .toString('base64url');
  const assertion = `${unsigned}.${signature}`;

  const tokenRes = await fetchImpl(creds.tokenUri, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }).toString(),
  });
  if (!tokenRes.ok) {
    return null;
  }
  const tokenJson = (await tokenRes.json()) as { access_token?: string; expires_in?: number };
  if (!tokenJson.access_token) return null;
  const ttlSec = typeof tokenJson.expires_in === 'number' && tokenJson.expires_in > 0
    ? tokenJson.expires_in
    : 3600;
  cachedFcmAccessToken = {
    accessToken: tokenJson.access_token,
    expiresAtMs: nowMs + ttlSec * 1000,
  };
  return { projectId: creds.projectId, accessToken: tokenJson.access_token };
}

export class NotificationService {
  private readonly db: LastDonkeyDb;
  private readonly env: Record<string, string | undefined>;
  private readonly fetchImpl: typeof fetch;

  constructor(
    db: LastDonkeyDb,
    options: {
      env?: Record<string, string | undefined>;
      fetchImpl?: typeof fetch;
    } = {}
  ) {
    this.db = db;
    this.env = options.env ?? process.env;
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  async listForPlayer(playerId: string, limit = 50): Promise<NotificationListResult> {
    const safeLimit = Math.max(1, Math.min(100, Math.floor(limit)));
    const [listRes, countRes] = await Promise.all([
      this.db.execute(
        `SELECT n.id, n.recipient_player_id, n.title, n.body, n.category, n.action_url, n.created_at,
                CASE WHEN nr.read_at IS NOT NULL THEN 1 ELSE 0 END AS is_read
           FROM notifications n
           LEFT JOIN notification_reads nr
             ON nr.notification_id = n.id AND nr.player_id = ?
          WHERE n.recipient_player_id IS NULL OR n.recipient_player_id = ?
          ORDER BY n.created_at DESC
          LIMIT ?`,
        [playerId, playerId, safeLimit]
      ),
      this.db.execute(
        `SELECT COUNT(*) AS unread_count
           FROM notifications n
           LEFT JOIN notification_reads nr
             ON nr.notification_id = n.id AND nr.player_id = ?
          WHERE (n.recipient_player_id IS NULL OR n.recipient_player_id = ?)
            AND nr.read_at IS NULL`,
        [playerId, playerId]
      ),
    ]);

    const notifications: NotificationItem[] = listRes.rows.map((raw) => {
      const row = raw as Record<string, unknown>;
      return {
        id: String(row.id ?? ''),
        title: String(row.title ?? ''),
        body: String(row.body ?? ''),
        category: normalizeNotificationCategory(row.category),
        isBroadcast: row.recipient_player_id == null,
        actionUrl: typeof row.action_url === 'string' && row.action_url.trim() ? row.action_url : null,
        isRead: Number(row.is_read ?? 0) === 1,
        createdAt: Number(row.created_at ?? 0),
      };
    });

    const unreadCount = Number((countRes.rows[0] as Record<string, unknown> | undefined)?.unread_count ?? 0);
    return { notifications, unreadCount };
  }

  async markRead(playerId: string, notificationId: string): Promise<{ ok: true; unreadCount: number }> {
    const cleanId = typeof notificationId === 'string' ? notificationId.trim() : '';
    if (cleanId) {
      // Only allow marking notifications visible to this player (broadcast or directly addressed).
      const checkRes = await this.db.execute(
        `SELECT id FROM notifications WHERE id = ? AND (recipient_player_id IS NULL OR recipient_player_id = ?) LIMIT 1`,
        [cleanId, playerId]
      );
      if (checkRes.rows.length > 0) {
        await this.db.execute(
          `INSERT OR IGNORE INTO notification_reads (notification_id, player_id, read_at) VALUES (?, ?, ?)`,
          [cleanId, playerId, Date.now()]
        );
      }
    }
    const countRes = await this.db.execute(
      `SELECT COUNT(*) AS unread_count
         FROM notifications n
         LEFT JOIN notification_reads nr
           ON nr.notification_id = n.id AND nr.player_id = ?
        WHERE (n.recipient_player_id IS NULL OR n.recipient_player_id = ?)
          AND nr.read_at IS NULL`,
      [playerId, playerId]
    );
    return {
      ok: true,
      unreadCount: Number((countRes.rows[0] as Record<string, unknown> | undefined)?.unread_count ?? 0),
    };
  }

  async markAllRead(playerId: string): Promise<{ ok: true; unreadCount: number }> {
    await this.db.execute(
      `INSERT OR IGNORE INTO notification_reads (notification_id, player_id, read_at)
       SELECT n.id, ?, ?
         FROM notifications n
         LEFT JOIN notification_reads nr
           ON nr.notification_id = n.id AND nr.player_id = ?
        WHERE (n.recipient_player_id IS NULL OR n.recipient_player_id = ?)
          AND nr.read_at IS NULL`,
      [playerId, Date.now(), playerId, playerId]
    );
    return { ok: true, unreadCount: 0 };
  }

  async upsertPushToken(params: {
    playerId: string;
    token: string;
    platform?: string;
    enabled?: boolean;
  }): Promise<{ ok: boolean; error?: string }> {
    const token = typeof params.token === 'string' ? params.token.trim() : '';
    if (!token || token.length < 16 || token.length > MAX_TOKEN_LEN || /\s/.test(token)) {
      return { ok: false, error: 'Invalid push notification token.' };
    }
    const platform = params.platform === 'web' || params.platform === 'ios' ? params.platform : 'android';
    const enabled = params.enabled === false ? 0 : 1;
    await this.db.execute(
      `INSERT INTO push_tokens (token, player_id, platform, enabled, updated_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(token) DO UPDATE SET
         player_id = excluded.player_id,
         platform = excluded.platform,
         enabled = excluded.enabled,
         updated_at = excluded.updated_at`,
      [token, params.playerId, platform, enabled, Date.now()]
    );
    return { ok: true };
  }

  async disablePushTokensForPlayer(playerId: string, token?: string): Promise<void> {
    const cleanToken = typeof token === 'string' ? token.trim() : '';
    if (cleanToken) {
      await this.db.execute(
        `UPDATE push_tokens SET enabled = 0, updated_at = ? WHERE player_id = ? AND token = ?`,
        [Date.now(), playerId, cleanToken]
      );
      return;
    }
    await this.db.execute(
      `UPDATE push_tokens SET enabled = 0, updated_at = ? WHERE player_id = ?`,
      [Date.now(), playerId]
    );
  }

  async sendNotification(input: SendNotificationInput): Promise<
    | { ok: true; notification: NotificationItem; push: PushDispatchSummary }
    | { ok: false; status: number; error: string }
  > {
    const title = sanitizeText(input.title, MAX_TITLE_LEN);
    const body = sanitizeText(input.body, MAX_BODY_LEN);
    if (!title || title.length < 2) {
      return { ok: false, status: 400, error: 'Notification title is required (2–80 characters).' };
    }
    if (!body || body.length < 2) {
      return { ok: false, status: 400, error: 'Notification message is required (2–400 characters).' };
    }

    const recipientPlayerId =
      typeof input.recipientPlayerId === 'string' && input.recipientPlayerId.trim()
        ? input.recipientPlayerId.trim()
        : null;

    if (recipientPlayerId) {
      const targetRes = await this.db.execute(
        `SELECT id FROM players WHERE id = ? AND deleted_at IS NULL LIMIT 1`,
        [recipientPlayerId]
      );
      if (targetRes.rows.length === 0) {
        return { ok: false, status: 404, error: 'Target player was not found.' };
      }
    }

    const category = normalizeNotificationCategory(input.category);
    const actionUrl = sanitizeNotificationActionUrl(input.actionUrl);
    const id = `ntf_${crypto.randomBytes(10).toString('base64url')}`;
    const createdAt = Date.now();

    await this.db.execute(
      `INSERT INTO notifications (id, recipient_player_id, title, body, category, action_url, created_by_player_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, recipientPlayerId, title, body, category, actionUrl, input.createdByPlayerId ?? null, createdAt]
    );

    const notification: NotificationItem = {
      id,
      title,
      body,
      category,
      isBroadcast: recipientPlayerId === null,
      actionUrl,
      isRead: false,
      createdAt,
    };

    const pushRequested = input.sendPush === true;
    const push = pushRequested
      ? await this.dispatchFcmPush({ recipientPlayerId, notification })
      : { attempted: 0, sent: 0, failed: 0, disabledTokens: 0, skippedReason: 'PUSH_NOT_REQUESTED' };

    await this.db.execute(
      `UPDATE notifications
          SET push_requested = ?,
              push_attempted = ?,
              push_sent = ?,
              push_failed = ?,
              push_disabled_tokens = ?,
              push_skipped_reason = ?
        WHERE id = ?`,
      [
        pushRequested ? 1 : 0,
        push.attempted,
        push.sent,
        push.failed,
        push.disabledTokens,
        push.skippedReason ?? null,
        id,
      ]
    );

    return { ok: true, notification, push };
  }

  private async dispatchFcmPush(params: {
    recipientPlayerId: string | null;
    notification: NotificationItem;
  }): Promise<PushDispatchSummary> {
    if (!isFcmPushConfigured(this.env)) {
      return { attempted: 0, sent: 0, failed: 0, disabledTokens: 0, skippedReason: 'FCM_NOT_CONFIGURED' };
    }

    const tokensRes = params.recipientPlayerId
      ? await this.db.execute(
          `SELECT token FROM push_tokens WHERE player_id = ? AND enabled = 1 LIMIT 20`,
          [params.recipientPlayerId]
        )
      : await this.db.execute(
          `SELECT token FROM push_tokens WHERE enabled = 1 LIMIT 500`
        );

    const tokens = tokensRes.rows
      .map((r) => String((r as Record<string, unknown>).token ?? '').trim())
      .filter((t) => t.length >= 16);

    if (tokens.length === 0) {
      return { attempted: 0, sent: 0, failed: 0, disabledTokens: 0, skippedReason: 'NO_ACTIVE_DEVICES' };
    }

    let authInfo: { projectId: string; accessToken: string } | null = null;
    try {
      authInfo = await getFcmAccessToken(this.env, this.fetchImpl);
    } catch {
      authInfo = null;
    }
    if (!authInfo) {
      return { attempted: tokens.length, sent: 0, failed: tokens.length, disabledTokens: 0, skippedReason: 'FCM_AUTH_FAILED' };
    }

    const endpoint = `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(authInfo.projectId)}/messages:send`;
    let sent = 0;
    let failed = 0;
    let disabledTokens = 0;

    for (const token of tokens) {
      try {
        const res = await this.fetchImpl(endpoint, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${authInfo.accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            message: {
              token,
              notification: {
                title: params.notification.title,
                body: params.notification.body,
              },
              data: {
                notificationId: params.notification.id,
                category: params.notification.category,
                ...(params.notification.actionUrl ? { actionUrl: params.notification.actionUrl } : {}),
              },
              android: {
                priority: 'normal',
                notification: {
                  channel_id: 'last_donkey_announcements',
                },
              },
            },
          }),
        });
        if (res.ok) {
          sent += 1;
        } else {
          failed += 1;
          const errText = await res.text().catch(() => '');
          if (res.status === 404 || errText.includes('UNREGISTERED')) {
            await this.db.execute(
              `UPDATE push_tokens SET enabled = 0, updated_at = ? WHERE token = ?`,
              [Date.now(), token]
            );
            disabledTokens += 1;
          }
        }
      } catch {
        failed += 1;
      }
    }

    return { attempted: tokens.length, sent, failed, disabledTokens };
  }
}
