import crypto from 'node:crypto';
import type { InArgs } from '@libsql/client';
import type { LastDonkeyDb } from './db.ts';
import { isFcmPushConfigured } from './notificationService.ts';

export type AdminPlayerAccountFilter = 'all' | 'registered' | 'guest';
export type AdminActiveWindowFilter = 'all' | '24h' | '7d';
export type AdminPlayerSortField =
  | 'lastActive'
  | 'createdAt'
  | 'gamesPlayed'
  | 'rankingPoints'
  | 'wins'
  | 'nickname'
  | 'level';

export type AdminMatchSortField = 'updatedAt' | 'startedAt' | 'tricksPlayed' | 'playerCount';
export type AdminPushStatusFilter = 'enabled' | 'disabled' | 'all';
export type AdminPushPlatformFilter = 'all' | 'android' | 'web' | 'ios';
export type AdminPushSortField = 'updatedAt' | 'platform' | 'nickname' | 'enabled';

export type AdminNotificationScopeFilter = 'all' | 'broadcast' | 'targeted';
export type AdminNotificationPushFilter =
  | 'all'
  | 'accepted'
  | 'failed'
  | 'skipped'
  | 'not_requested'
  | 'untracked';
export type AdminNotificationSortField = 'createdAt' | 'readCount' | 'category' | 'title';
export type AdminSortDirection = 'asc' | 'desc';

export interface AdminOverviewStats {
  totalPlayers: number;
  registeredUsers: number;
  guestUsers: number;
  gamesPlayed: number;
  completedOnlineMatches: number;
  activeTodayUsers: number;
  activeWeekUsers: number;
  enabledPushDevices: number;
  totalNotificationsSent: number;
  fcmPushConfigured: boolean;
  difficultyBreakdown: {
    easy: number;
    medium: number;
    hard: number;
  };
}

export interface AdminPlayerRow {
  playerId: string;
  nickname: string;
  emailMasked: string | null;
  isGuest: boolean;
  accountStatus: string;
  authProvider: string | null;
  gamesPlayed: number;
  wins: number;
  losses: number;
  rankingPoints: number;
  preferredDifficulty: 'easy' | 'medium' | 'hard' | null;
  enabledPushDevices: number;
  lastActiveAt: number;
  createdAt: number;
  progression: {
    level: number;
    xp: number;
    achievementsCount: number;
    rewardsCount: number;
  };
}

export interface AdminMatchRow {
  matchId: string;
  mode: string;
  status: string;
  roomCode: string | null;
  tableName: string | null;
  difficulty: string;
  playerCount: number;
  humanParticipants: number;
  donkeyName: string | null;
  endReason: string | null;
  tricksPlayed: number;
  isRanked: boolean;
  visibility: string | null;
  startedAt: number;
  completedAt: number | null;
  updatedAt: number;
}

export interface AdminPushDeviceRow {
  deviceFingerprint: string;
  playerId: string;
  nickname: string;
  emailMasked: string | null;
  isGuest: boolean;
  platform: string;
  enabled: boolean;
  updatedAt: number;
}

export interface AdminNotificationHistoryRow {
  id: string;
  title: string;
  body: string;
  category: string;
  isBroadcast: boolean;
  recipientPlayerId: string | null;
  recipientNickname: string | null;
  createdByPlayerId: string | null;
  createdByNickname: string | null;
  actionUrl: string | null;
  readCount: number;
  createdAt: number;
  pushTrackingStatus: 'tracked' | 'untracked_legacy';
  pushRequested: boolean | null;
  pushAttempted: number | null;
  pushAccepted: number | null;
  pushFailed: number | null;
  pushDisabledTokens: number | null;
  pushSkippedReason: string | null;
  confirmedDeviceDelivery: null;
  deliveryNote: string;
}

const FCM_TRACKED_DELIVERY_NOTE =
  'FCM acceptance confirms Google FCM accepted the send request; per-device delivery confirmation is not available via the FCM HTTP v1 server API.';

const FCM_UNTRACKED_LEGACY_NOTE =
  'Sent before push dispatch tracking was enabled. No historical dispatch counts were recorded.';

const PLAYER_SORT_SQL: Record<AdminPlayerSortField, string> = {
  lastActive: 'last_active_at',
  createdAt: 'p.created_at',
  gamesPlayed: 'games_played',
  rankingPoints: 'ranking_points',
  wins: 'wins',
  nickname: 'LOWER(p.nickname)',
  level: 'prog_level',
};

const MATCH_SORT_SQL: Record<AdminMatchSortField, string> = {
  updatedAt: 'm.updated_at',
  startedAt: 'm.started_at',
  tricksPlayed: 'm.tricks_played',
  playerCount: 'm.player_count',
};

const PUSH_SORT_SQL: Record<AdminPushSortField, string> = {
  updatedAt: 'pt.updated_at',
  platform: 'LOWER(pt.platform)',
  nickname: 'LOWER(COALESCE(p.nickname, pt.player_id))',
  enabled: 'pt.enabled',
};

const NOTIFICATION_SORT_SQL: Record<AdminNotificationSortField, string> = {
  createdAt: 'n.created_at',
  readCount: 'read_count',
  category: 'LOWER(n.category)',
  title: 'LOWER(n.title)',
};

const ALLOWED_MATCH_MODES = new Set(['online', 'offline', 'private', 'practice', 'friends', 'code']);
const ALLOWED_MATCH_STATUSES = new Set(['waiting', 'active', 'in_progress', 'completed', 'abandoned', 'cancelled']);
const ALLOWED_DIFFICULTIES = new Set(['easy', 'medium', 'hard']);
const ALLOWED_NOTIF_CATEGORIES = new Set(['announcement', 'event', 'reward', 'system', 'update']);

function clampLimit(raw: number | undefined, fallback = 25): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return fallback;
  return Math.max(1, Math.min(100, Math.floor(raw)));
}

function clampOffset(raw: number | undefined): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return 0;
  return Math.max(0, Math.floor(raw));
}

function cleanQueryText(raw: string | undefined): string {
  if (typeof raw !== 'string') return '';
  return raw.trim().slice(0, 80);
}

function normalizeSortDir(raw: string | undefined, fallback: AdminSortDirection = 'desc'): AdminSortDirection {
  return raw === 'asc' || raw === 'desc' ? raw : fallback;
}

/**
 * Produces a non-reversible short device fingerprint so the Admin Dashboard
 * can distinguish registered devices without ever exposing raw FCM tokens.
 */
export function hashPushTokenFingerprint(rawToken: string): string {
  const digest = crypto.createHash('sha256').update(rawToken, 'utf8').digest('hex');
  return `dev_${digest.slice(0, 8)}`;
}

export class AdminService {
  private readonly db: LastDonkeyDb;

  constructor(db: LastDonkeyDb) {
    this.db = db;
  }

  async getOverview(): Promise<AdminOverviewStats> {
    const now = Date.now();
    const dayAgo = now - 24 * 60 * 60_000;
    const weekAgo = now - 7 * 24 * 60 * 60_000;

    const [
      playerCountsRes,
      matchCountsRes,
      activeCountsRes,
      difficultyRes,
      pushCountRes,
      notifCountRes,
    ] = await Promise.all([
      this.db.execute(
        `SELECT
           COUNT(*) AS total_players,
           SUM(CASE WHEN is_guest = 0 THEN 1 ELSE 0 END) AS registered_users,
           SUM(CASE WHEN is_guest = 1 THEN 1 ELSE 0 END) AS guest_users
         FROM players
         WHERE deleted_at IS NULL`
      ),
      this.db.execute(
        `SELECT
           COUNT(*) AS games_played,
           SUM(CASE WHEN mode = 'online' AND status = 'completed' THEN 1 ELSE 0 END) AS completed_online
         FROM matches`
      ),
      this.db.execute(
        `SELECT
           COUNT(DISTINCT CASE WHEN m.updated_at >= ? THEN mp.profile_player_id END) AS active_today,
           COUNT(DISTINCT CASE WHEN m.updated_at >= ? THEN mp.profile_player_id END) AS active_week
         FROM match_participants mp
         INNER JOIN matches m ON m.id = mp.match_id
         INNER JOIN players p ON p.id = mp.profile_player_id
         WHERE mp.profile_player_id IS NOT NULL
           AND p.deleted_at IS NULL`,
        [dayAgo, weekAgo]
      ),
      this.db.execute(
        `SELECT LOWER(difficulty) AS diff, COUNT(*) AS cnt
           FROM matches
          GROUP BY LOWER(difficulty)`
      ),
      this.db.execute(`SELECT COUNT(*) AS cnt FROM push_tokens WHERE enabled = 1`),
      this.db.execute(`SELECT COUNT(*) AS cnt FROM notifications`),
    ]);

    const pRow = (playerCountsRes.rows[0] ?? {}) as Record<string, unknown>;
    const mRow = (matchCountsRes.rows[0] ?? {}) as Record<string, unknown>;
    const aRow = (activeCountsRes.rows[0] ?? {}) as Record<string, unknown>;
    const pushRow = (pushCountRes.rows[0] ?? {}) as Record<string, unknown>;
    const notifRow = (notifCountRes.rows[0] ?? {}) as Record<string, unknown>;

    const difficultyBreakdown = { easy: 0, medium: 0, hard: 0 };
    for (const raw of difficultyRes.rows) {
      const row = raw as Record<string, unknown>;
      const diff = String(row.diff ?? '');
      const cnt = Number(row.cnt ?? 0);
      if (diff === 'easy' || diff === 'medium' || diff === 'hard') {
        difficultyBreakdown[diff] = cnt;
      }
    }

    return {
      totalPlayers: Number(pRow.total_players ?? 0),
      registeredUsers: Number(pRow.registered_users ?? 0),
      guestUsers: Number(pRow.guest_users ?? 0),
      gamesPlayed: Number(mRow.games_played ?? 0),
      completedOnlineMatches: Number(mRow.completed_online ?? 0),
      activeTodayUsers: Number(aRow.active_today ?? 0),
      activeWeekUsers: Number(aRow.active_week ?? 0),
      enabledPushDevices: Number(pushRow.cnt ?? 0),
      totalNotificationsSent: Number(notifRow.cnt ?? 0),
      fcmPushConfigured: isFcmPushConfigured(),
      difficultyBreakdown,
    };
  }

  async listPlayers(options: {
    search?: string;
    accountType?: AdminPlayerAccountFilter;
    activeWindow?: AdminActiveWindowFilter;
    sortBy?: AdminPlayerSortField;
    sortDir?: AdminSortDirection;
    limit?: number;
    offset?: number;
  } = {}): Promise<{
    players: AdminPlayerRow[];
    total: number;
    limit: number;
    offset: number;
  }> {
    const safeLimit = clampLimit(options.limit, 50);
    const safeOffset = clampOffset(options.offset);
    const cleanSearch = cleanQueryText(options.search);
    const searchLike = `%${cleanSearch}%`;

    const conditions: string[] = ['p.deleted_at IS NULL'];
    const whereArgs: InArgs = [];

    if (options.accountType === 'registered') {
      conditions.push('p.is_guest = 0');
    } else if (options.accountType === 'guest') {
      conditions.push('p.is_guest = 1');
    }

    if (options.activeWindow === '24h' || options.activeWindow === '7d') {
      const windowMs = options.activeWindow === '24h' ? 24 * 60 * 60_000 : 7 * 24 * 60 * 60_000;
      const since = Date.now() - windowMs;
      conditions.push(
        `EXISTS (
           SELECT 1
             FROM match_participants mp_act
             INNER JOIN matches m_act ON m_act.id = mp_act.match_id
            WHERE mp_act.profile_player_id = p.id
              AND m_act.updated_at >= ?
         )`
      );
      whereArgs.push(since);
    }

    if (cleanSearch) {
      conditions.push(`(p.nickname LIKE ? OR p.id LIKE ? OR COALESCE(p.email_masked, '') LIKE ?)`);
      whereArgs.push(searchLike, searchLike, searchLike);
    }

    const whereClause = `WHERE ${conditions.join(' AND ')}`;
    const sortKey: AdminPlayerSortField =
      options.sortBy && options.sortBy in PLAYER_SORT_SQL ? options.sortBy : 'lastActive';
    const sortSql = PLAYER_SORT_SQL[sortKey];
    const sortDirSql = normalizeSortDir(options.sortDir, 'desc') === 'asc' ? 'ASC' : 'DESC';

    const [totalRes, rowsRes] = await Promise.all([
      this.db.execute(`SELECT COUNT(*) AS cnt FROM players p ${whereClause}`, whereArgs),
      this.db.execute(
        `SELECT
           p.id,
           p.nickname,
           p.email_masked,
           p.is_guest,
           p.account_status,
           p.auth_provider,
           p.created_at,
           p.updated_at,
           COALESCE(ms.games_played, 0) AS games_played,
           COALESCE(ms.wins, 0) AS wins,
           COALESCE(ms.losses, 0) AS losses,
           COALESCE(ms.last_match_at, p.updated_at) AS last_active_at,
           COALESCE(ls.total_points, 0) AS ranking_points,
           COALESCE(ptc.enabled_devices, 0) AS enabled_push_devices,
           (
             SELECT LOWER(m2.difficulty)
               FROM match_participants mp2
               INNER JOIN matches m2 ON m2.id = mp2.match_id
              WHERE mp2.profile_player_id = p.id
              GROUP BY LOWER(m2.difficulty)
              ORDER BY COUNT(*) DESC
              LIMIT 1
           ) AS preferred_difficulty,
           COALESCE(pp.level, 1) AS prog_level,
           COALESCE(pp.xp, 0) AS prog_xp,
           COALESCE(pp.achievements_json, '[]') AS prog_achievements,
           COALESCE(pp.rewards_json, '[]') AS prog_rewards
         FROM players p
         LEFT JOIN (
           SELECT
             mp.profile_player_id AS player_id,
             COUNT(*) AS games_played,
             SUM(CASE WHEN mp.is_win = 1 THEN 1 ELSE 0 END) AS wins,
             SUM(CASE WHEN mp.is_loss = 1 THEN 1 ELSE 0 END) AS losses,
             MAX(m.updated_at) AS last_match_at
           FROM match_participants mp
           INNER JOIN matches m ON m.id = mp.match_id
           WHERE mp.profile_player_id IS NOT NULL
           GROUP BY mp.profile_player_id
         ) ms ON ms.player_id = p.id
         LEFT JOIN (
           SELECT player_id, SUM(points) AS total_points
           FROM leaderboard_stats
           WHERE period_type = 'all_time'
           GROUP BY player_id
         ) ls ON ls.player_id = p.id
         LEFT JOIN (
           SELECT player_id, COUNT(*) AS enabled_devices
           FROM push_tokens
           WHERE enabled = 1
           GROUP BY player_id
         ) ptc ON ptc.player_id = p.id
         LEFT JOIN player_progression pp ON pp.player_id = p.id
         ${whereClause}
         ORDER BY ${sortSql} ${sortDirSql}, p.id ASC
         LIMIT ? OFFSET ?`,
        [...whereArgs, safeLimit, safeOffset]
      ),
    ]);

    const safeJsonArrayLen = (raw: unknown): number => {
      if (typeof raw !== 'string') return 0;
      try {
        const parsed = JSON.parse(raw) as unknown;
        return Array.isArray(parsed) ? parsed.length : 0;
      } catch {
        return 0;
      }
    };

    const players: AdminPlayerRow[] = rowsRes.rows.map((raw) => {
      const row = raw as Record<string, unknown>;
      const rawDiff = typeof row.preferred_difficulty === 'string' ? row.preferred_difficulty : null;
      const preferredDifficulty =
        rawDiff === 'easy' || rawDiff === 'medium' || rawDiff === 'hard' ? rawDiff : null;
      return {
        playerId: String(row.id ?? ''),
        nickname: String(row.nickname ?? ''),
        emailMasked: typeof row.email_masked === 'string' ? row.email_masked : null,
        isGuest: Number(row.is_guest ?? 1) === 1,
        accountStatus: String(row.account_status ?? 'guest'),
        authProvider: typeof row.auth_provider === 'string' ? row.auth_provider : null,
        gamesPlayed: Number(row.games_played ?? 0),
        wins: Number(row.wins ?? 0),
        losses: Number(row.losses ?? 0),
        rankingPoints: Number(row.ranking_points ?? 0),
        preferredDifficulty,
        enabledPushDevices: Number(row.enabled_push_devices ?? 0),
        lastActiveAt: Number(row.last_active_at ?? row.updated_at ?? 0),
        createdAt: Number(row.created_at ?? 0),
        progression: {
          level: Number(row.prog_level ?? 1),
          xp: Number(row.prog_xp ?? 0),
          achievementsCount: safeJsonArrayLen(row.prog_achievements),
          rewardsCount: safeJsonArrayLen(row.prog_rewards),
        },
      };
    });

    const total = Number((totalRes.rows[0] as Record<string, unknown> | undefined)?.cnt ?? 0);
    return { players, total, limit: safeLimit, offset: safeOffset };
  }

  async listMatches(options: {
    search?: string;
    mode?: string;
    status?: string;
    difficulty?: string;
    sortBy?: AdminMatchSortField;
    sortDir?: AdminSortDirection;
    limit?: number;
    offset?: number;
  } = {}): Promise<{
    matches: AdminMatchRow[];
    total: number;
    limit: number;
    offset: number;
  }> {
    const safeLimit = clampLimit(options.limit, 25);
    const safeOffset = clampOffset(options.offset);
    const cleanSearch = cleanQueryText(options.search);
    const searchLike = `%${cleanSearch}%`;

    const conditions: string[] = [];
    const whereArgs: InArgs = [];

    const cleanMode = typeof options.mode === 'string' ? options.mode.trim().toLowerCase() : '';
    if (cleanMode && cleanMode !== 'all' && ALLOWED_MATCH_MODES.has(cleanMode)) {
      conditions.push('LOWER(m.mode) = ?');
      whereArgs.push(cleanMode);
    }

    const cleanStatus = typeof options.status === 'string' ? options.status.trim().toLowerCase() : '';
    if (cleanStatus && cleanStatus !== 'all' && ALLOWED_MATCH_STATUSES.has(cleanStatus)) {
      conditions.push('LOWER(m.status) = ?');
      whereArgs.push(cleanStatus);
    }

    const cleanDiff =
      typeof options.difficulty === 'string' ? options.difficulty.trim().toLowerCase() : '';
    if (cleanDiff && cleanDiff !== 'all' && ALLOWED_DIFFICULTIES.has(cleanDiff)) {
      conditions.push('LOWER(m.difficulty) = ?');
      whereArgs.push(cleanDiff);
    }

    if (cleanSearch) {
      conditions.push(
        `(m.id LIKE ? OR COALESCE(m.room_code, '') LIKE ? OR COALESCE(m.table_name, '') LIKE ? OR COALESCE(m.donkey_name, '') LIKE ?)`
      );
      whereArgs.push(searchLike, searchLike, searchLike, searchLike);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const sortKey: AdminMatchSortField =
      options.sortBy && options.sortBy in MATCH_SORT_SQL ? options.sortBy : 'updatedAt';
    const sortSql = MATCH_SORT_SQL[sortKey];
    const sortDirSql = normalizeSortDir(options.sortDir, 'desc') === 'asc' ? 'ASC' : 'DESC';

    const [totalRes, rowsRes] = await Promise.all([
      this.db.execute(`SELECT COUNT(*) AS cnt FROM matches m ${whereClause}`, whereArgs),
      this.db.execute(
        `SELECT
           m.id,
           m.mode,
           m.status,
           m.room_code,
           m.table_name,
           m.difficulty,
           m.player_count,
           m.donkey_name,
           m.end_reason,
           m.tricks_played,
           m.is_ranked,
           m.visibility,
           m.started_at,
           m.completed_at,
           m.updated_at,
           COALESCE(mp_cnt.human_count, 0) AS human_participants
         FROM matches m
         LEFT JOIN (
           SELECT match_id, SUM(CASE WHEN player_type = 'human' THEN 1 ELSE 0 END) AS human_count
           FROM match_participants
           GROUP BY match_id
         ) mp_cnt ON mp_cnt.match_id = m.id
         ${whereClause}
         ORDER BY ${sortSql} ${sortDirSql}, m.id ASC
         LIMIT ? OFFSET ?`,
        [...whereArgs, safeLimit, safeOffset]
      ),
    ]);

    const matches: AdminMatchRow[] = rowsRes.rows.map((raw) => {
      const row = raw as Record<string, unknown>;
      return {
        matchId: String(row.id ?? ''),
        mode: String(row.mode ?? ''),
        status: String(row.status ?? ''),
        roomCode: typeof row.room_code === 'string' && row.room_code ? row.room_code : null,
        tableName: typeof row.table_name === 'string' && row.table_name ? row.table_name : null,
        difficulty: String(row.difficulty ?? ''),
        playerCount: Number(row.player_count ?? 0),
        humanParticipants: Number(row.human_participants ?? 0),
        donkeyName: typeof row.donkey_name === 'string' && row.donkey_name ? row.donkey_name : null,
        endReason: typeof row.end_reason === 'string' && row.end_reason ? row.end_reason : null,
        tricksPlayed: Number(row.tricks_played ?? 0),
        isRanked: Number(row.is_ranked ?? 0) === 1,
        visibility: typeof row.visibility === 'string' && row.visibility ? row.visibility : null,
        startedAt: Number(row.started_at ?? 0),
        completedAt: row.completed_at != null ? Number(row.completed_at) : null,
        updatedAt: Number(row.updated_at ?? 0),
      };
    });

    const total = Number((totalRes.rows[0] as Record<string, unknown> | undefined)?.cnt ?? 0);
    return { matches, total, limit: safeLimit, offset: safeOffset };
  }

  async listPushDevices(options: {
    search?: string;
    status?: AdminPushStatusFilter;
    platform?: AdminPushPlatformFilter;
    sortBy?: AdminPushSortField;
    sortDir?: AdminSortDirection;
    limit?: number;
    offset?: number;
  } = {}): Promise<{
    devices: AdminPushDeviceRow[];
    total: number;
    enabledCount: number;
    disabledCount: number;
    limit: number;
    offset: number;
  }> {
    const safeLimit = clampLimit(options.limit, 25);
    const safeOffset = clampOffset(options.offset);
    const cleanSearch = cleanQueryText(options.search);
    const searchLike = `%${cleanSearch}%`;

    const status: AdminPushStatusFilter =
      options.status === 'disabled' || options.status === 'all' ? options.status : 'enabled';
    const platform: AdminPushPlatformFilter =
      options.platform === 'android' || options.platform === 'web' || options.platform === 'ios'
        ? options.platform
        : 'all';

    const conditions: string[] = [];
    const whereArgs: InArgs = [];

    if (status === 'enabled') {
      conditions.push('pt.enabled = 1');
    } else if (status === 'disabled') {
      conditions.push('pt.enabled = 0');
    }

    if (platform !== 'all') {
      conditions.push('LOWER(pt.platform) = ?');
      whereArgs.push(platform);
    }

    if (cleanSearch) {
      conditions.push(
        `(COALESCE(p.nickname, '') LIKE ? OR pt.player_id LIKE ? OR COALESCE(p.email_masked, '') LIKE ?)`
      );
      whereArgs.push(searchLike, searchLike, searchLike);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const sortKey: AdminPushSortField =
      options.sortBy && options.sortBy in PUSH_SORT_SQL ? options.sortBy : 'updatedAt';
    const sortSql = PUSH_SORT_SQL[sortKey];
    const sortDirSql = normalizeSortDir(options.sortDir, 'desc') === 'asc' ? 'ASC' : 'DESC';

    const [countsRes, totalRes, rowsRes] = await Promise.all([
      this.db.execute(
        `SELECT
           SUM(CASE WHEN enabled = 1 THEN 1 ELSE 0 END) AS enabled_cnt,
           SUM(CASE WHEN enabled = 0 THEN 1 ELSE 0 END) AS disabled_cnt
         FROM push_tokens`
      ),
      this.db.execute(
        `SELECT COUNT(*) AS cnt
           FROM push_tokens pt
           LEFT JOIN players p ON p.id = pt.player_id
           ${whereClause}`,
        whereArgs
      ),
      // Note: pt.token is selected strictly in-memory to compute a non-reversible SHA-256 fingerprint.
      // It is NEVER returned to callers or clients.
      this.db.execute(
        `SELECT
           pt.token,
           pt.player_id,
           pt.platform,
           pt.enabled,
           pt.updated_at,
           p.nickname,
           p.email_masked,
           p.is_guest
         FROM push_tokens pt
         LEFT JOIN players p ON p.id = pt.player_id
         ${whereClause}
         ORDER BY ${sortSql} ${sortDirSql}, pt.player_id ASC
         LIMIT ? OFFSET ?`,
        [...whereArgs, safeLimit, safeOffset]
      ),
    ]);

    const devices: AdminPushDeviceRow[] = rowsRes.rows.map((raw) => {
      const row = raw as Record<string, unknown>;
      const rawToken = String(row.token ?? '');
      return {
        deviceFingerprint: hashPushTokenFingerprint(rawToken),
        playerId: String(row.player_id ?? ''),
        nickname:
          typeof row.nickname === 'string' && row.nickname.trim()
            ? row.nickname
            : String(row.player_id ?? 'Unknown'),
        emailMasked: typeof row.email_masked === 'string' ? row.email_masked : null,
        isGuest: Number(row.is_guest ?? 1) === 1,
        platform: String(row.platform ?? 'android'),
        enabled: Number(row.enabled ?? 0) === 1,
        updatedAt: Number(row.updated_at ?? 0),
      };
    });

    const countRow = (countsRes.rows[0] ?? {}) as Record<string, unknown>;
    const total = Number((totalRes.rows[0] as Record<string, unknown> | undefined)?.cnt ?? 0);
    return {
      devices,
      total,
      enabledCount: Number(countRow.enabled_cnt ?? 0),
      disabledCount: Number(countRow.disabled_cnt ?? 0),
      limit: safeLimit,
      offset: safeOffset,
    };
  }

  async listNotificationsHistory(options: {
    search?: string;
    scope?: AdminNotificationScopeFilter;
    category?: string;
    pushStatus?: AdminNotificationPushFilter;
    sortBy?: AdminNotificationSortField;
    sortDir?: AdminSortDirection;
    limit?: number;
    offset?: number;
  } = {}): Promise<{
    notifications: AdminNotificationHistoryRow[];
    total: number;
    limit: number;
    offset: number;
    deliveryReceiptNotice: string;
  }> {
    const safeLimit = clampLimit(options.limit, 25);
    const safeOffset = clampOffset(options.offset);
    const cleanSearch = cleanQueryText(options.search);
    const searchLike = `%${cleanSearch}%`;

    const conditions: string[] = [];
    const whereArgs: InArgs = [];

    if (options.scope === 'broadcast') {
      conditions.push('n.recipient_player_id IS NULL');
    } else if (options.scope === 'targeted') {
      conditions.push('n.recipient_player_id IS NOT NULL');
    }

    const cleanCategory =
      typeof options.category === 'string' ? options.category.trim().toLowerCase() : '';
    if (cleanCategory && cleanCategory !== 'all' && ALLOWED_NOTIF_CATEGORIES.has(cleanCategory)) {
      conditions.push('LOWER(n.category) = ?');
      whereArgs.push(cleanCategory);
    }

    switch (options.pushStatus) {
      case 'accepted':
        conditions.push('n.push_requested = 1 AND COALESCE(n.push_sent, 0) > 0');
        break;
      case 'failed':
        conditions.push('n.push_requested = 1 AND COALESCE(n.push_failed, 0) > 0');
        break;
      case 'skipped':
        conditions.push(
          "n.push_requested = 1 AND COALESCE(n.push_attempted, 0) = 0 AND n.push_skipped_reason IS NOT NULL"
        );
        break;
      case 'not_requested':
        conditions.push('n.push_requested = 0');
        break;
      case 'untracked':
        conditions.push('n.push_requested IS NULL');
        break;
      default:
        break;
    }

    if (cleanSearch) {
      conditions.push(
        `(n.id LIKE ? OR n.title LIKE ? OR n.body LIKE ? OR COALESCE(n.recipient_player_id, '') LIKE ? OR COALESCE(rp.nickname, '') LIKE ?)`
      );
      whereArgs.push(searchLike, searchLike, searchLike, searchLike, searchLike);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const sortKey: AdminNotificationSortField =
      options.sortBy && options.sortBy in NOTIFICATION_SORT_SQL ? options.sortBy : 'createdAt';
    const sortSql = NOTIFICATION_SORT_SQL[sortKey];
    const sortDirSql = normalizeSortDir(options.sortDir, 'desc') === 'asc' ? 'ASC' : 'DESC';

    const [totalRes, rowsRes] = await Promise.all([
      this.db.execute(
        `SELECT COUNT(*) AS cnt
           FROM notifications n
           LEFT JOIN players rp ON rp.id = n.recipient_player_id
           ${whereClause}`,
        whereArgs
      ),
      this.db.execute(
        `SELECT
           n.id,
           n.title,
           n.body,
           n.category,
           n.recipient_player_id,
           n.created_by_player_id,
           n.action_url,
           n.created_at,
           n.push_requested,
           n.push_attempted,
           n.push_sent,
           n.push_failed,
           n.push_disabled_tokens,
           n.push_skipped_reason,
           rp.nickname AS recipient_nickname,
           cp.nickname AS creator_nickname,
           COALESCE(rc.read_count, 0) AS read_count
         FROM notifications n
         LEFT JOIN players rp ON rp.id = n.recipient_player_id
         LEFT JOIN players cp ON cp.id = n.created_by_player_id
         LEFT JOIN (
           SELECT notification_id, COUNT(*) AS read_count
           FROM notification_reads
           GROUP BY notification_id
         ) rc ON rc.notification_id = n.id
         ${whereClause}
         ORDER BY ${sortSql} ${sortDirSql}, n.id ASC
         LIMIT ? OFFSET ?`,
        [...whereArgs, safeLimit, safeOffset]
      ),
    ]);

    const notifications: AdminNotificationHistoryRow[] = rowsRes.rows.map((raw) => {
      const row = raw as Record<string, unknown>;
      const isTracked = row.push_requested !== null && row.push_requested !== undefined;
      return {
        id: String(row.id ?? ''),
        title: String(row.title ?? ''),
        body: String(row.body ?? ''),
        category: String(row.category ?? 'announcement'),
        isBroadcast: row.recipient_player_id == null,
        recipientPlayerId:
          typeof row.recipient_player_id === 'string' && row.recipient_player_id
            ? row.recipient_player_id
            : null,
        recipientNickname:
          typeof row.recipient_nickname === 'string' && row.recipient_nickname
            ? row.recipient_nickname
            : null,
        createdByPlayerId:
          typeof row.created_by_player_id === 'string' && row.created_by_player_id
            ? row.created_by_player_id
            : null,
        createdByNickname:
          typeof row.creator_nickname === 'string' && row.creator_nickname
            ? row.creator_nickname
            : null,
        actionUrl:
          typeof row.action_url === 'string' && row.action_url.trim() ? row.action_url : null,
        readCount: Number(row.read_count ?? 0),
        createdAt: Number(row.created_at ?? 0),
        pushTrackingStatus: isTracked ? 'tracked' : 'untracked_legacy',
        pushRequested: isTracked ? Number(row.push_requested) === 1 : null,
        pushAttempted: isTracked ? Number(row.push_attempted ?? 0) : null,
        pushAccepted: isTracked ? Number(row.push_sent ?? 0) : null,
        pushFailed: isTracked ? Number(row.push_failed ?? 0) : null,
        pushDisabledTokens: isTracked ? Number(row.push_disabled_tokens ?? 0) : null,
        pushSkippedReason:
          isTracked && typeof row.push_skipped_reason === 'string' && row.push_skipped_reason
            ? row.push_skipped_reason
            : null,
        confirmedDeviceDelivery: null,
        deliveryNote: isTracked ? FCM_TRACKED_DELIVERY_NOTE : FCM_UNTRACKED_LEGACY_NOTE,
      };
    });

    const total = Number((totalRes.rows[0] as Record<string, unknown> | undefined)?.cnt ?? 0);
    return {
      notifications,
      total,
      limit: safeLimit,
      offset: safeOffset,
      deliveryReceiptNotice: FCM_TRACKED_DELIVERY_NOTE,
    };
  }
}
