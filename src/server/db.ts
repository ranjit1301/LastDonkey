import fs from 'node:fs';
import path from 'node:path';
import { createClient, type Client, type InArgs, type InStatement, type ResultSet } from '@libsql/client';

export interface DatabaseConfig {
  /** Override URL (e.g., ':memory:' in tests). Defaults to TURSO_DATABASE_URL or local SQLite file. */
  url?: string;
  /** Override auth token. Defaults to TURSO_AUTH_TOKEN when TURSO_DATABASE_URL is used. */
  authToken?: string;
}

export interface DbSchemaHealth {
  connected: boolean;
  dialect: string;
  isRemote: boolean;
  schemaReady: boolean;
  tablesCount: number;
  missingTables: string[];
  indexesCount: number;
  missingIndexes: string[];
  migrationsComplete: boolean;
}

export interface LastDonkeyDb {
  readonly client: Client;
  readonly isRemote: boolean;
  readonly dialectLabel: string;
  init: () => Promise<void>;
  verifySchemaHealth: () => Promise<DbSchemaHealth>;
  execute: (sql: string, args?: InArgs) => Promise<ResultSet>;
  batchWrite: (statements: InStatement[]) => Promise<ResultSet[]>;
  close: () => void;
}

const TRANSIENT_ERROR_PATTERNS = [
  'SQLITE_BUSY',
  'SQLITE_LOCKED',
  'database is locked',
  'ETIMEDOUT',
  'ECONNRESET',
  'ECONNREFUSED',
  'EAI_AGAIN',
  'fetch failed',
  'network',
  'timeout',
  '502',
  '503',
  '504',
];

export function isTransientDbError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  const upper = msg.toUpperCase();
  return TRANSIENT_ERROR_PATTERNS.some((pattern) => upper.includes(pattern.toUpperCase()));
}

const DUPLICATE_COLUMN_PATTERNS = ['duplicate column name', 'already exists'];

export function isDuplicateColumnError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  const lower = msg.toLowerCase();
  return DUPLICATE_COLUMN_PATTERNS.some((pattern) => lower.includes(pattern));
}

const MATCHES_MIGRATION_COLUMNS: ReadonlyArray<{ name: string; definition: string }> = [
  { name: 'owner_deployment_id', definition: 'TEXT' },
  { name: 'owner_instance_id', definition: 'TEXT' },
  { name: 'lease_expires_at', definition: 'INTEGER' },
  { name: 'visibility', definition: 'TEXT' },
  { name: 'is_ranked', definition: 'INTEGER NOT NULL DEFAULT 0' },
  { name: 'ranked_player_count', definition: 'INTEGER' },
  { name: 'ranked_reason', definition: 'TEXT' },
  { name: 'ranking_processed_at', definition: 'INTEGER' },
];

const PLAYERS_MIGRATION_COLUMNS: ReadonlyArray<{ name: string; definition: string }> = [
  { name: 'account_status', definition: "TEXT NOT NULL DEFAULT 'guest'" },
  { name: 'email_normalized', definition: 'TEXT' },
  { name: 'email_masked', definition: 'TEXT' },
  { name: 'email_verified_at', definition: 'INTEGER' },
  { name: 'phone_e164', definition: 'TEXT' },
  { name: 'phone_masked', definition: 'TEXT' },
  { name: 'phone_verified_at', definition: 'INTEGER' },
  { name: 'password_hash', definition: 'TEXT' },
  { name: 'age_confirmed_18_at', definition: 'INTEGER' },
  { name: 'terms_accepted_at', definition: 'INTEGER' },
  { name: 'privacy_accepted_at', definition: 'INTEGER' },
  { name: 'deleted_at', definition: 'INTEGER' },
  { name: 'custom_avatar_url', definition: 'TEXT' },
  { name: 'custom_avatar_mime', definition: 'TEXT' },
  { name: 'custom_avatar_updated_at', definition: 'INTEGER' },
];

const NOTIFICATIONS_MIGRATION_COLUMNS: ReadonlyArray<{ name: string; definition: string }> = [
  { name: 'push_requested', definition: 'INTEGER' },
  { name: 'push_attempted', definition: 'INTEGER' },
  { name: 'push_sent', definition: 'INTEGER' },
  { name: 'push_failed', definition: 'INTEGER' },
  { name: 'push_disabled_tokens', definition: 'INTEGER' },
  { name: 'push_skipped_reason', definition: 'TEXT' },
];

export async function withDbRetry<T>(
  operation: () => Promise<T>,
  options: { maxAttempts?: number; baseDelayMs?: number } = {}
): Promise<T> {
  const maxAttempts = options.maxAttempts ?? 4;
  const baseDelayMs = options.baseDelayMs ?? 120;
  let lastError: unknown;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await operation();
    } catch (err) {
      lastError = err;
      if (attempt >= maxAttempts || !isTransientDbError(err)) {
        throw err;
      }
      const jitter = Math.floor(Math.random() * 60);
      const waitMs = baseDelayMs * Math.pow(2, attempt - 1) + jitter;
      await new Promise((resolve) => setTimeout(resolve, waitMs));
    }
  }

  throw lastError;
}

function resolveDefaultLocalDbUrl(): string {
  const dataDir = path.resolve(process.cwd(), 'data');
  fs.mkdirSync(dataDir, { recursive: true });
  return `file:${path.join(dataDir, 'last-donkey.db')}`;
}

export function createLastDonkeyDb(config: DatabaseConfig = {}): LastDonkeyDb {
  const envUrl = process.env.TURSO_DATABASE_URL?.trim();
  const envToken = process.env.TURSO_AUTH_TOKEN?.trim();

  const resolvedUrl = config.url ?? (envUrl && envUrl.length > 0 ? envUrl : resolveDefaultLocalDbUrl());
  const isRemote =
    resolvedUrl.startsWith('libsql://') ||
    resolvedUrl.startsWith('https://') ||
    resolvedUrl.startsWith('http://') ||
    resolvedUrl.startsWith('ws://') ||
    resolvedUrl.startsWith('wss://');
  const resolvedToken = config.authToken ?? (isRemote ? envToken : undefined);

  if (resolvedUrl.startsWith('file:')) {
    const filePath = resolvedUrl.slice('file:'.length);
    if (filePath && filePath !== ':memory:') {
      const parentDir = path.dirname(path.resolve(filePath));
      fs.mkdirSync(parentDir, { recursive: true });
    }
  }

  const client = createClient(
    resolvedToken ? { url: resolvedUrl, authToken: resolvedToken } : { url: resolvedUrl }
  );

  const dialectLabel = isRemote
    ? 'turso-libsql'
    : resolvedUrl === ':memory:'
      ? 'sqlite-memory'
      : 'sqlite-file';

  const execute = async (sql: string, args?: InArgs): Promise<ResultSet> => {
    return withDbRetry(() => (args !== undefined ? client.execute({ sql, args }) : client.execute(sql)));
  };

  const batchWrite = async (statements: InStatement[]): Promise<ResultSet[]> => {
    return withDbRetry(() => client.batch(statements, 'write'));
  };

  const migrateTableColumns = async (
    tableName: 'matches' | 'players' | 'notifications',
    columns: ReadonlyArray<{ name: string; definition: string }>
  ): Promise<void> => {
    const tableInfo = await execute(`PRAGMA table_info(${tableName})`);
    const existingColumns = new Set(
      tableInfo.rows.map((row) => String((row as Record<string, unknown>).name ?? ''))
    );

    for (const column of columns) {
      if (existingColumns.has(column.name)) continue;
      try {
        await execute(`ALTER TABLE ${tableName} ADD COLUMN ${column.name} ${column.definition}`);
      } catch (err) {
        if (!isDuplicateColumnError(err)) {
          throw err;
        }
      }
    }
  };

  const init = async (): Promise<void> => {
    const ddl: InStatement[] = [
      `CREATE TABLE IF NOT EXISTS players (
        id TEXT PRIMARY KEY,
        secret_hash TEXT NOT NULL,
        recovery_code_hash TEXT NOT NULL UNIQUE,
        nickname TEXT NOT NULL,
        avatar_id TEXT NOT NULL,
        is_guest INTEGER NOT NULL DEFAULT 1,
        auth_provider TEXT,
        auth_subject TEXT,
        linked_at INTEGER,
        account_status TEXT NOT NULL DEFAULT 'guest',
        email_normalized TEXT,
        email_masked TEXT,
        email_verified_at INTEGER,
        phone_e164 TEXT,
        phone_masked TEXT,
        phone_verified_at INTEGER,
        password_hash TEXT,
        age_confirmed_18_at INTEGER,
        terms_accepted_at INTEGER,
        privacy_accepted_at INTEGER,
        deleted_at INTEGER,
        custom_avatar_url TEXT,
        custom_avatar_mime TEXT,
        custom_avatar_updated_at INTEGER,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS matches (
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
        updated_at INTEGER NOT NULL,
        owner_deployment_id TEXT,
        owner_instance_id TEXT,
        lease_expires_at INTEGER,
        visibility TEXT,
        is_ranked INTEGER NOT NULL DEFAULT 0,
        ranked_player_count INTEGER,
        ranked_reason TEXT,
        ranking_processed_at INTEGER
      )`,
      `CREATE TABLE IF NOT EXISTS match_participants (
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
      `CREATE TABLE IF NOT EXISTS auth_sessions (
        token_hash TEXT PRIMARY KEY,
        player_id TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        expires_at INTEGER NOT NULL,
        revoked_at INTEGER,
        user_agent TEXT
      )`,
      `CREATE TABLE IF NOT EXISTS verification_challenges (
        id TEXT PRIMARY KEY,
        player_id TEXT,
        purpose TEXT NOT NULL,
        channel TEXT NOT NULL,
        target_value TEXT NOT NULL,
        code_hash TEXT NOT NULL,
        expires_at INTEGER NOT NULL,
        attempts INTEGER NOT NULL DEFAULT 0,
        max_attempts INTEGER NOT NULL DEFAULT 5,
        consumed_at INTEGER,
        created_at INTEGER NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS ranking_point_transactions (
        id TEXT PRIMARY KEY,
        match_id TEXT NOT NULL,
        player_id TEXT NOT NULL,
        player_count_category INTEGER NOT NULL,
        finish_rank INTEGER,
        finish_label TEXT NOT NULL,
        is_safe INTEGER NOT NULL,
        is_donkey INTEGER NOT NULL,
        is_abandonment_penalty INTEGER NOT NULL DEFAULT 0,
        points_delta INTEGER NOT NULL,
        points_before_all_time INTEGER NOT NULL,
        points_after_all_time INTEGER NOT NULL,
        rank_before_all_time INTEGER,
        rank_after_all_time INTEGER,
        weekly_period_key TEXT NOT NULL,
        monthly_period_key TEXT NOT NULL,
        collusion_flagged INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        UNIQUE(match_id, player_id)
      )`,
      `CREATE TABLE IF NOT EXISTS leaderboard_stats (
        player_id TEXT NOT NULL,
        player_count_category INTEGER NOT NULL,
        period_type TEXT NOT NULL,
        period_key TEXT NOT NULL,
        points INTEGER NOT NULL DEFAULT 0,
        games_played INTEGER NOT NULL DEFAULT 0,
        safe_finishes INTEGER NOT NULL DEFAULT 0,
        donkey_finishes INTEGER NOT NULL DEFAULT 0,
        abandonment_penalties INTEGER NOT NULL DEFAULT 0,
        updated_at INTEGER NOT NULL,
        PRIMARY KEY (player_id, player_count_category, period_type, period_key)
      )`,
      `CREATE INDEX IF NOT EXISTS idx_players_recovery_hash ON players(recovery_code_hash)`,
      `CREATE INDEX IF NOT EXISTS idx_matches_status_updated ON matches(status, updated_at DESC)`,
      `CREATE INDEX IF NOT EXISTS idx_participants_profile ON match_participants(profile_player_id, match_id)`,
      `CREATE INDEX IF NOT EXISTS idx_auth_sessions_player ON auth_sessions(player_id, revoked_at)`,
      `CREATE TABLE IF NOT EXISTS chat_reports (
        id TEXT PRIMARY KEY,
        room_code TEXT NOT NULL,
        match_id TEXT,
        message_id TEXT NOT NULL,
        reporter_player_id TEXT NOT NULL,
        reporter_profile_id TEXT,
        reported_player_id TEXT NOT NULL,
        reported_profile_id TEXT,
        reported_sender_name TEXT NOT NULL,
        message_text TEXT NOT NULL,
        reason TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        retain_until INTEGER NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS notifications (
        id TEXT PRIMARY KEY,
        recipient_player_id TEXT,
        title TEXT NOT NULL,
        body TEXT NOT NULL,
        category TEXT NOT NULL DEFAULT 'announcement',
        action_url TEXT,
        created_by_player_id TEXT,
        created_at INTEGER NOT NULL,
        push_requested INTEGER,
        push_attempted INTEGER,
        push_sent INTEGER,
        push_failed INTEGER,
        push_disabled_tokens INTEGER,
        push_skipped_reason TEXT
      )`,
      `CREATE TABLE IF NOT EXISTS notification_reads (
        notification_id TEXT NOT NULL,
        player_id TEXT NOT NULL,
        read_at INTEGER NOT NULL,
        PRIMARY KEY (notification_id, player_id)
      )`,
      `CREATE TABLE IF NOT EXISTS push_tokens (
        token TEXT PRIMARY KEY,
        player_id TEXT NOT NULL,
        platform TEXT NOT NULL DEFAULT 'android',
        enabled INTEGER NOT NULL DEFAULT 1,
        updated_at INTEGER NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS player_progression (
        player_id TEXT PRIMARY KEY,
        level INTEGER NOT NULL DEFAULT 1,
        xp INTEGER NOT NULL DEFAULT 0,
        achievements_json TEXT NOT NULL DEFAULT '[]',
        rewards_json TEXT NOT NULL DEFAULT '[]',
        updated_at INTEGER NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS avatar_reports (
        id TEXT PRIMARY KEY,
        reported_player_id TEXT NOT NULL,
        reporter_player_id TEXT NOT NULL,
        reason TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'open',
        created_at INTEGER NOT NULL,
        resolved_at INTEGER,
        resolved_by_player_id TEXT
      )`,
      `CREATE TABLE IF NOT EXISTS account_link_challenges (
        token_hash TEXT PRIMARY KEY,
        target_player_id TEXT NOT NULL,
        google_subject TEXT NOT NULL,
        email_normalized TEXT NOT NULL,
        email_masked TEXT NOT NULL,
        display_name TEXT,
        expires_at INTEGER NOT NULL,
        attempts INTEGER NOT NULL DEFAULT 0,
        max_attempts INTEGER NOT NULL DEFAULT 5,
        consumed_at INTEGER,
        cancelled_at INTEGER,
        created_at INTEGER NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_verification_lookup ON verification_challenges(player_id, purpose, channel, created_at DESC)`,
      `CREATE INDEX IF NOT EXISTS idx_ranking_tx_player ON ranking_point_transactions(player_id, player_count_category, created_at DESC)`,
      `CREATE INDEX IF NOT EXISTS idx_ranking_tx_match ON ranking_point_transactions(match_id)`,
      `CREATE INDEX IF NOT EXISTS idx_leaderboard_rank_lookup ON leaderboard_stats(player_count_category, period_type, period_key, points DESC)`,
      `CREATE INDEX IF NOT EXISTS idx_chat_reports_created ON chat_reports(created_at DESC)`,
      `CREATE INDEX IF NOT EXISTS idx_notifications_recipient_created ON notifications(recipient_player_id, created_at DESC)`,
      `CREATE INDEX IF NOT EXISTS idx_notification_reads_player ON notification_reads(player_id, read_at DESC)`,
      `CREATE INDEX IF NOT EXISTS idx_push_tokens_player ON push_tokens(player_id, enabled)`,
      `CREATE INDEX IF NOT EXISTS idx_avatar_reports_status_created ON avatar_reports(status, created_at DESC)`,
      `CREATE INDEX IF NOT EXISTS idx_account_link_challenges_target ON account_link_challenges(target_player_id, created_at DESC)`,
    ];

    await batchWrite(ddl);

    // Idempotent, concurrency-safe column migrations for existing databases.
    await migrateTableColumns('matches', MATCHES_MIGRATION_COLUMNS);
    await migrateTableColumns('players', PLAYERS_MIGRATION_COLUMNS);
    await migrateTableColumns('notifications', NOTIFICATIONS_MIGRATION_COLUMNS);

    await batchWrite([
      `CREATE INDEX IF NOT EXISTS idx_matches_owner_lease ON matches(mode, status, owner_deployment_id, lease_expires_at)`,
      `CREATE UNIQUE INDEX IF NOT EXISTS idx_players_verified_email ON players(email_normalized) WHERE email_normalized IS NOT NULL AND email_verified_at IS NOT NULL AND deleted_at IS NULL`,
      `CREATE UNIQUE INDEX IF NOT EXISTS idx_players_verified_phone ON players(phone_e164) WHERE phone_e164 IS NOT NULL AND phone_verified_at IS NOT NULL AND deleted_at IS NULL`,
      `CREATE UNIQUE INDEX IF NOT EXISTS idx_players_auth_subject ON players(auth_provider, auth_subject) WHERE auth_provider IS NOT NULL AND auth_subject IS NOT NULL AND deleted_at IS NULL`,
    ]);
  };

  const EXPECTED_TABLES = [
    'players',
    'matches',
    'match_participants',
    'auth_sessions',
    'verification_challenges',
    'ranking_point_transactions',
    'leaderboard_stats',
    'chat_reports',
    'notifications',
    'notification_reads',
    'push_tokens',
    'player_progression',
    'avatar_reports',
    'account_link_challenges',
  ] as const;

  const EXPECTED_INDEXES = [
    'idx_players_recovery_hash',
    'idx_matches_status_updated',
    'idx_participants_profile',
    'idx_auth_sessions_player',
    'idx_verification_lookup',
    'idx_ranking_tx_player',
    'idx_ranking_tx_match',
    'idx_leaderboard_rank_lookup',
    'idx_chat_reports_created',
    'idx_notifications_recipient_created',
    'idx_notification_reads_player',
    'idx_push_tokens_player',
    'idx_avatar_reports_status_created',
    'idx_account_link_challenges_target',
    'idx_matches_owner_lease',
    'idx_players_verified_email',
    'idx_players_verified_phone',
    'idx_players_auth_subject',
  ] as const;

  const verifySchemaHealth = async (): Promise<DbSchemaHealth> => {
    try {
      await execute('SELECT 1 AS ok');
      const [tablesRes, indexesRes, matchesInfo, playersInfo, notificationsInfo] = await Promise.all([
        execute(`SELECT name FROM sqlite_master WHERE type = 'table'`),
        execute(`SELECT name FROM sqlite_master WHERE type = 'index'`),
        execute(`PRAGMA table_info(matches)`),
        execute(`PRAGMA table_info(players)`),
        execute(`PRAGMA table_info(notifications)`),
      ]);

      const tableNames = new Set(
        tablesRes.rows.map((r) => String((r as Record<string, unknown>).name ?? ''))
      );
      const indexNames = new Set(
        indexesRes.rows.map((r) => String((r as Record<string, unknown>).name ?? ''))
      );
      const matchCols = new Set(
        matchesInfo.rows.map((r) => String((r as Record<string, unknown>).name ?? ''))
      );
      const playerCols = new Set(
        playersInfo.rows.map((r) => String((r as Record<string, unknown>).name ?? ''))
      );
      const notificationCols = new Set(
        notificationsInfo.rows.map((r) => String((r as Record<string, unknown>).name ?? ''))
      );

      const missingTables = EXPECTED_TABLES.filter((t) => !tableNames.has(t));
      const missingIndexes = EXPECTED_INDEXES.filter((idx) => !indexNames.has(idx));
      const migrationsComplete =
        MATCHES_MIGRATION_COLUMNS.every((c) => matchCols.has(c.name)) &&
        PLAYERS_MIGRATION_COLUMNS.every((c) => playerCols.has(c.name)) &&
        NOTIFICATIONS_MIGRATION_COLUMNS.every((c) => notificationCols.has(c.name));

      const tablesCount = EXPECTED_TABLES.length - missingTables.length;
      const indexesCount = EXPECTED_INDEXES.length - missingIndexes.length;

      return {
        connected: true,
        dialect: dialectLabel,
        isRemote,
        schemaReady:
          missingTables.length === 0 && missingIndexes.length === 0 && migrationsComplete,
        tablesCount,
        missingTables,
        indexesCount,
        missingIndexes,
        migrationsComplete,
      };
    } catch {
      return {
        connected: false,
        dialect: dialectLabel,
        isRemote,
        schemaReady: false,
        tablesCount: 0,
        missingTables: [...EXPECTED_TABLES],
        indexesCount: 0,
        missingIndexes: [...EXPECTED_INDEXES],
        migrationsComplete: false,
      };
    }
  };

  const close = (): void => {
    try {
      client.close();
    } catch {
      // ignore close errors during shutdown
    }
  };

  return {
    client,
    isRemote,
    dialectLabel,
    init,
    verifySchemaHealth,
    execute,
    batchWrite,
    close,
  };
}

