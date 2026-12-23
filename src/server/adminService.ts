import type { LastDonkeyDb } from './db.ts';
import { isFcmPushConfigured } from './notificationService.ts';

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
  lastActiveAt: number;
  createdAt: number;
  progression: {
    level: number;
    xp: number;
    achievementsCount: number;
    rewardsCount: number;
  };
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
         WHERE mp.profile_player_id IS NOT NULL`,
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

  async listPlayers(options: { search?: string; limit?: number; offset?: number } = {}): Promise<{
    players: AdminPlayerRow[];
    total: number;
  }> {
    const safeLimit = Math.max(1, Math.min(100, Math.floor(options.limit ?? 50)));
    const safeOffset = Math.max(0, Math.floor(options.offset ?? 0));
    const cleanSearch = typeof options.search === 'string' ? options.search.trim().slice(0, 80) : '';
    const searchLike = `%${cleanSearch}%`;

    const whereClause = cleanSearch
      ? `WHERE p.deleted_at IS NULL AND (p.nickname LIKE ? OR p.id LIKE ? OR COALESCE(p.email_masked, '') LIKE ?)`
      : `WHERE p.deleted_at IS NULL`;
    const whereArgs = cleanSearch ? [searchLike, searchLike, searchLike] : [];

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
         LEFT JOIN player_progression pp ON pp.player_id = p.id
         ${whereClause}
         ORDER BY last_active_at DESC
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
    return { players, total };
  }
}
