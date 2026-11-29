import fs from 'node:fs';
import path from 'node:path';
import { createClient, type Client, type InArgs, type InStatement, type ResultSet } from '@libsql/client';

export interface DatabaseConfig {
  /** Override URL (e.g., ':memory:' in tests). Defaults to TURSO_DATABASE_URL or local SQLite file. */
  url?: string;
  /** Override auth token. Defaults to TURSO_AUTH_TOKEN when TURSO_DATABASE_URL is used. */
  authToken?: string;
}

export interface LastDonkeyDb {
  readonly client: Client;
  readonly isRemote: boolean;
  readonly dialectLabel: string;
  init: () => Promise<void>;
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

const MATCHES_OWNERSHIP_COLUMNS: ReadonlyArray<{ name: string; definition: string }> = [
  { name: 'owner_deployment_id', definition: 'TEXT' },
  { name: 'owner_instance_id', definition: 'TEXT' },
  { name: 'lease_expires_at', definition: 'INTEGER' },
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
        lease_expires_at INTEGER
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
      `CREATE INDEX IF NOT EXISTS idx_players_recovery_hash ON players(recovery_code_hash)`,
      `CREATE INDEX IF NOT EXISTS idx_matches_status_updated ON matches(status, updated_at DESC)`,
      `CREATE INDEX IF NOT EXISTS idx_participants_profile ON match_participants(profile_player_id, match_id)`,
    ];

    await batchWrite(ddl);

    // Idempotent, concurrency-safe migration for existing databases created before
    // server-instance ownership & lease columns were added.
    const tableInfo = await execute(`PRAGMA table_info(matches)`);
    const existingColumns = new Set(
      tableInfo.rows.map((row) => String((row as Record<string, unknown>).name ?? ''))
    );

    for (const column of MATCHES_OWNERSHIP_COLUMNS) {
      if (existingColumns.has(column.name)) continue;
      try {
        await execute(`ALTER TABLE matches ADD COLUMN ${column.name} ${column.definition}`);
      } catch (err) {
        // Safe under concurrent server startup: another booting instance added the column first.
        if (!isDuplicateColumnError(err)) {
          throw err;
        }
      }
    }

    await execute(
      `CREATE INDEX IF NOT EXISTS idx_matches_owner_lease ON matches(mode, status, owner_deployment_id, lease_expires_at)`
    );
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
    execute,
    batchWrite,
    close,
  };
}
