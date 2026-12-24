import crypto from 'node:crypto';
import os from 'node:os';
import type { InStatement } from '@libsql/client';
import type { DifficultyMode, GameState } from '../engine/index.ts';
import { getBotAvatarById, pickUniqueBotAvatar } from '../lib/botAvatars.ts';
import {
  buildCustomAvatarUrl,
  sanitizeAvatarRouteUrl,
  sanitizeCustomAvatarDataUrl,
} from '../lib/customAvatar.ts';
import { processAvatarImageServerSide } from './avatarProcessor.ts';
import type { LastDonkeyDb } from './db.ts';

export type MatchMode = 'online' | 'practice_bots';
export type MatchStatus = 'ongoing' | 'completed' | 'abandoned' | 'interrupted';
export type ParticipationStatus =
  | 'playing'
  | 'finished_safe'
  | 'departed_safe'
  | 'donkey'
  | 'exited_early'
  | 'exited_forfeit'
  | 'removed'
  | 'interrupted';

export interface PlayerProfileSummary {
  playerId: string;
  nickname: string;
  avatarId: string;
  customAvatarUrl?: string | null;
  customAvatarUpdatedAt?: number | null;
  isGuest: boolean;
  authProvider: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface AvatarBinaryRecord {
  buffer: Buffer;
  mimeType: string;
  updatedAt: number;
}

export interface AvatarReportSummary {
  id: string;
  reportedPlayerId: string;
  reportedNickname: string;
  reportedAvatarId: string;
  reportedCustomAvatarUrl: string | null;
  reporterPlayerId: string;
  reporterNickname: string;
  reason: string;
  status: 'open' | 'removed' | 'dismissed';
  createdAt: number;
  resolvedAt: number | null;
  resolvedByPlayerId: string | null;
}

export interface PlayerModeStats {
  gamesPlayed: number;
  wins: number;
  losses: number;
  winPercentage: number;
}

export interface MatchStandingEntry {
  seatPlayerId: string;
  name: string;
  type: 'human' | 'bot';
  avatarId?: string;
  avatarColor?: string;
  customAvatarUrl?: string;
  finishOrder: number | null;
  isDonkey: boolean;
  removed: boolean;
  departedSafe: boolean;
  cardCount: number;
}

export interface GameHistoryEntry {
  matchId: string;
  mode: MatchMode;
  status: MatchStatus;
  roomCode: string | null;
  tableName: string | null;
  difficulty: DifficultyMode;
  playerCount: number;
  yourSeatPlayerId: string;
  yourFinishOrder: number | null;
  yourStatus: ParticipationStatus;
  outcome: 'win' | 'loss' | 'ongoing' | 'exited' | 'interrupted' | 'abandoned';
  donkeyName: string | null;
  donkeySeatPlayerId: string | null;
  endReason: string | null;
  tricksPlayed: number;
  standings: MatchStandingEntry[];
  startedAt: number;
  completedAt: number | null;
}

export interface ProfileWithHistory {
  profile: PlayerProfileSummary;
  onlineStats: PlayerModeStats;
  practiceStats: PlayerModeStats;
  ongoingGames: GameHistoryEntry[];
  completedGames: GameHistoryEntry[];
}

export interface CreatedGuestProfileResult {
  profile: PlayerProfileSummary;
  profileSecret: string;
  recoveryCode: string;
}

export interface RecoveredProfileResult {
  profile: PlayerProfileSummary;
  profileSecret: string;
}

export interface MatchParticipantSeed {
  seatPlayerId: string;
  profilePlayerId?: string | null;
  displayName: string;
  playerType: 'human' | 'bot';
  avatarId?: string | null;
  avatarColor?: string | null;
  seatIndex: number;
}

export interface RecordMatchStartedInput {
  matchId: string;
  mode: MatchMode;
  roomCode?: string | null;
  tableName?: string | null;
  difficulty: DifficultyMode;
  visibility?: 'public' | 'private' | null;
  isRanked?: boolean;
  rankedPlayerCount?: number | null;
  rankedReason?: string | null;
  participants: MatchParticipantSeed[];
  startedAt?: number;
}

export interface RecordMatchCompletedInput {
  matchId: string;
  mode: MatchMode;
  roomCode?: string | null;
  tableName?: string | null;
  difficulty: DifficultyMode;
  gameState: GameState;
  participantProfiles: ReadonlyMap<string, string>; // seatPlayerId -> profilePlayerId
  departedSafeIds?: ReadonlySet<string>;
  startedAt?: number;
  completedAt?: number;
}

export interface PracticeMatchSubmitInput {
  matchId: string;
  difficulty: DifficultyMode;
  playerCount: number;
  yourSeatPlayerId: string;
  yourDisplayName: string;
  yourAvatarId?: string | null;
  yourFinishOrder: number | null;
  yourIsDonkey: boolean;
  yourRemoved?: boolean;
  donkeySeatPlayerId: string | null;
  donkeyName: string | null;
  endReason: string | null;
  tricksPlayed: number;
  standings: MatchStandingEntry[];
  startedAt?: number;
  completedAt?: number;
}

export const DEFAULT_MATCH_LEASE_TTL_MS = 90_000;
export const DEFAULT_LEGACY_MATCH_STALE_MS = 5 * 60_000;

export interface ServerOwnershipConfig {
  /** Stable logical deployment identifier (e.g. 'render:srv-xxx', 'cloudrun:ais-dev-xxx'). */
  deploymentId: string;
  /** Unique ephemeral process identifier generated once per server boot. */
  instanceId: string;
  /** Duration (ms) a match lease remains valid without renewal (default: 90_000ms). */
  leaseTtlMs?: number;
  /** Age (ms) before pre-migration NULL-owner matches are considered stale (default: 300_000ms). */
  legacyStaleMs?: number;
  /**
   * Whether this server is the designated production deployment allowed to sweep
   * pre-migration matches where owner_deployment_id IS NULL.
   * Always false on AI Studio development and preview deployments.
   */
  canSweepLegacyRows?: boolean;
}

export interface ResolvedServerOwnership {
  readonly deploymentId: string;
  readonly instanceId: string;
  readonly leaseTtlMs: number;
  readonly legacyStaleMs: number;
  readonly canSweepLegacyRows: boolean;
}

const RECOVERY_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const UUID_OR_ID_REGEX = /^[a-zA-Z0-9_-]{8,80}$/;

function sanitizeOwnershipIdentifier(raw: string | undefined): string {
  if (!raw) return '';
  return raw
    .trim()
    .replace(/[^a-zA-Z0-9:._-]/g, '-')
    .slice(0, 120);
}

export function generateServerInstanceId(): string {
  return `inst_${crypto.randomBytes(8).toString('hex')}`;
}

/**
 * Resolves the deployment and ephemeral instance ownership identity for this server process.
 *
 * Legacy NULL-owner recovery is restricted strictly to the designated production deployment
 * (Render production by default, or an explicit non-Cloud-Run production host with
 * SERVER_DEPLOYMENT_ID + ALLOW_LEGACY_MATCH_RECOVERY=true). AI Studio development and preview
 * Cloud Run deployments are unconditionally barred from sweeping legacy rows.
 */
export function resolveServerOwnershipIdentity(
  env: Record<string, string | undefined> = process.env,
  hostnameOverride?: string
): ResolvedServerOwnership {
  const renderServiceId = sanitizeOwnershipIdentifier(env.RENDER_SERVICE_ID);
  const renderServiceName = sanitizeOwnershipIdentifier(env.RENDER_SERVICE_NAME);
  const isRender =
    env.RENDER?.trim().toLowerCase() === 'true' ||
    renderServiceId.length > 0 ||
    renderServiceName.length > 0;

  const kService = sanitizeOwnershipIdentifier(env.K_SERVICE);
  const kRevision = sanitizeOwnershipIdentifier(env.K_REVISION);
  const isAiStudioOrCloudRun = !isRender && (kService.length > 0 || kRevision.length > 0);
  const isPullRequest = env.IS_PULL_REQUEST?.trim().toLowerCase() === 'true';
  const isProductionNodeEnv = env.NODE_ENV?.trim().toLowerCase() === 'production';

  const explicitDeploymentId = sanitizeOwnershipIdentifier(env.SERVER_DEPLOYMENT_ID);
  let deploymentId: string;
  if (explicitDeploymentId.length > 0) {
    deploymentId = explicitDeploymentId;
  } else if (isRender) {
    deploymentId = `render:${renderServiceId || renderServiceName || 'production'}`;
  } else if (kService.length > 0) {
    deploymentId = `cloudrun:${kService}`;
  } else {
    const host = sanitizeOwnershipIdentifier(hostnameOverride ?? os.hostname()) || 'dev';
    deploymentId = `local:${host}`;
  }

  const legacyFlag = env.ALLOW_LEGACY_MATCH_RECOVERY?.trim().toLowerCase();
  let canSweepLegacyRows = false;
  if (isAiStudioOrCloudRun || isPullRequest) {
    // Hard guard: AI Studio dev/preview and pull-request preview deployments must NEVER
    // sweep pre-migration NULL-owner rows.
    canSweepLegacyRows = false;
  } else if (legacyFlag === 'false' || legacyFlag === '0') {
    canSweepLegacyRows = false;
  } else if (isRender && isProductionNodeEnv) {
    canSweepLegacyRows = true;
  } else if (legacyFlag === 'true' && isProductionNodeEnv && explicitDeploymentId.length > 0) {
    canSweepLegacyRows = true;
  }

  return {
    deploymentId,
    instanceId: generateServerInstanceId(),
    leaseTtlMs: DEFAULT_MATCH_LEASE_TTL_MS,
    legacyStaleMs: DEFAULT_LEGACY_MATCH_STALE_MS,
    canSweepLegacyRows,
  };
}

export function sanitizeNickname(raw: unknown, fallback = 'Player'): string {
  const cleaned = String(raw ?? '')
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 20);
  return cleaned || fallback;
}

export function normalizeRecoveryCode(raw: unknown): string {
  const stripped = String(raw ?? '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
  if (stripped.startsWith('LD') && stripped.length === 14) {
    return `LD-${stripped.slice(2, 6)}-${stripped.slice(6, 10)}-${stripped.slice(10, 14)}`;
  }
  return stripped;
}

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

function safeHashEqual(aHex: string, bHex: string): boolean {
  const a = Buffer.from(aHex, 'utf8');
  const b = Buffer.from(bHex, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function generateRecoveryCode(): string {
  const groups: string[] = [];
  for (let g = 0; g < 3; g++) {
    let chunk = '';
    for (let i = 0; i < 4; i++) {
      chunk += RECOVERY_ALPHABET[crypto.randomInt(RECOVERY_ALPHABET.length)];
    }
    groups.push(chunk);
  }
  return `LD-${groups.join('-')}`;
}

function generatePlayerId(): string {
  return `ply_${crypto.randomBytes(8).toString('hex')}`;
}

function generateProfileSecret(): string {
  return crypto.randomBytes(32).toString('hex');
}

export function buildStandingsFromGameState(
  gameState: GameState,
  departedSafeIds: ReadonlySet<string> = new Set()
): MatchStandingEntry[] {
  const list: MatchStandingEntry[] = gameState.players.map((p) => ({
    seatPlayerId: p.id,
    name: p.name,
    type: p.type,
    avatarId: p.avatarId ?? p.botAvatarId,
    avatarColor: p.avatarColor,
    ...(p.type === 'human' && sanitizeAvatarRouteUrl(p.customAvatarUrl)
      ? { customAvatarUrl: sanitizeAvatarRouteUrl(p.customAvatarUrl)! }
      : {}),
    finishOrder: p.finishOrder,
    isDonkey: gameState.donkeyPlayerId === p.id,
    removed: p.removed,
    departedSafe: departedSafeIds.has(p.id),
    cardCount: p.hand.length,
  }));

  return list.sort((a, b) => {
    const rankWeight = (entry: MatchStandingEntry): number => {
      if (entry.finishOrder !== null) return entry.finishOrder;
      if (entry.isDonkey && !entry.removed) return 100;
      if (entry.isDonkey && entry.removed) return 101;
      if (entry.removed) return 102;
      return 50;
    };
    const diff = rankWeight(a) - rankWeight(b);
    if (diff !== 0) return diff;
    return a.name.localeCompare(b.name);
  });
}

function parseStandingsJson(raw: unknown): MatchStandingEntry[] {
  if (typeof raw !== 'string' || !raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as MatchStandingEntry[]) : [];
  } catch {
    return [];
  }
}

function computeStats(rows: Array<{ isWin: number | null; isLoss: number | null }>): PlayerModeStats {
  let gamesPlayed = 0;
  let wins = 0;
  let losses = 0;
  for (const row of rows) {
    if (row.isWin === null || row.isLoss === null) continue;
    gamesPlayed += 1;
    if (row.isWin === 1) wins += 1;
    if (row.isLoss === 1) losses += 1;
  }
  const winPercentage = gamesPlayed > 0 ? Math.round((wins / gamesPlayed) * 100) : 0;
  return { gamesPlayed, wins, losses, winPercentage };
}

function mapHistoryOutcome(
  matchStatus: MatchStatus,
  participationStatus: ParticipationStatus,
  isWin: number | null,
  isLoss: number | null
): GameHistoryEntry['outcome'] {
  if (matchStatus === 'ongoing') return 'ongoing';
  if (matchStatus === 'interrupted') return 'interrupted';
  if (matchStatus === 'abandoned') return 'abandoned';
  if (isWin === 1) return 'win';
  if (isLoss === 1) return 'loss';
  if (participationStatus === 'exited_early' || participationStatus === 'removed') return 'exited';
  return 'abandoned';
}

export class ProfileStore {
  private readonly db: LastDonkeyDb;
  public readonly ownership: ResolvedServerOwnership;

  constructor(db: LastDonkeyDb, ownership: Partial<ServerOwnershipConfig> = {}) {
    this.db = db;
    const deploymentId = sanitizeOwnershipIdentifier(ownership.deploymentId) || 'default';
    const instanceId =
      sanitizeOwnershipIdentifier(ownership.instanceId) || generateServerInstanceId();
    const leaseTtlMs =
      typeof ownership.leaseTtlMs === 'number' &&
      Number.isFinite(ownership.leaseTtlMs) &&
      ownership.leaseTtlMs > 0
        ? Math.floor(ownership.leaseTtlMs)
        : DEFAULT_MATCH_LEASE_TTL_MS;
    const legacyStaleMs =
      typeof ownership.legacyStaleMs === 'number' &&
      Number.isFinite(ownership.legacyStaleMs) &&
      ownership.legacyStaleMs >= 0
        ? Math.floor(ownership.legacyStaleMs)
        : DEFAULT_LEGACY_MATCH_STALE_MS;

    this.ownership = {
      deploymentId,
      instanceId,
      leaseTtlMs,
      legacyStaleMs,
      canSweepLegacyRows: Boolean(ownership.canSweepLegacyRows),
    };
  }

  private buildStaleOngoingWhereClause(now: number): { sql: string; args: (string | number)[] } {
    const ownedStaleClause = `(
      mode = 'online'
      AND status = 'ongoing'
      AND owner_deployment_id = ?
      AND owner_instance_id IS NOT NULL
      AND owner_instance_id != ?
      AND lease_expires_at IS NOT NULL
      AND lease_expires_at <= ?
    )`;
    const args: (string | number)[] = [
      this.ownership.deploymentId,
      this.ownership.instanceId,
      now,
    ];

    if (!this.ownership.canSweepLegacyRows) {
      return { sql: ownedStaleClause, args };
    }

    const legacyCutoff = now - this.ownership.legacyStaleMs;
    const legacyClause = `(
      mode = 'online'
      AND status = 'ongoing'
      AND owner_deployment_id IS NULL
      AND owner_instance_id IS NULL
      AND updated_at <= ?
    )`;
    args.push(legacyCutoff);

    return {
      sql: `(${ownedStaleClause} OR ${legacyClause})`,
      args,
    };
  }

  /**
   * Renews ownership leases for currently active in-memory online matches owned by this
   * server instance. Performs zero database calls when matchIds is empty.
   */
  public async renewMatchLeases(
    matchIds: readonly string[],
    now = Date.now()
  ): Promise<number> {
    const uniqueIds = Array.from(new Set(matchIds.filter((id) => id.length > 0)));
    if (uniqueIds.length === 0) return 0;

    const nextLeaseExpiresAt = now + this.ownership.leaseTtlMs;
    let totalRenewed = 0;
    const chunkSize = 100;

    for (let i = 0; i < uniqueIds.length; i += chunkSize) {
      const chunk = uniqueIds.slice(i, i + chunkSize);
      const placeholders = chunk.map(() => '?').join(', ');
      const res = await this.db.execute(
        `UPDATE matches
         SET lease_expires_at = CASE
               WHEN lease_expires_at IS NULL OR lease_expires_at < ? THEN ?
               ELSE lease_expires_at
             END,
             updated_at = CASE
               WHEN updated_at < ? THEN ?
               ELSE updated_at
             END
         WHERE mode = 'online'
           AND status = 'ongoing'
           AND owner_deployment_id = ?
           AND owner_instance_id = ?
           AND id IN (${placeholders})`,
        [
          nextLeaseExpiresAt,
          nextLeaseExpiresAt,
          now,
          now,
          this.ownership.deploymentId,
          this.ownership.instanceId,
          ...chunk,
        ]
      );
      totalRenewed += Number(res.rowsAffected ?? 0);
    }

    return totalRenewed;
  }

  /**
   * During graceful process shutdown (SIGTERM/SIGINT), marks ONLY ongoing online matches
   * owned by this specific server instance as 'interrupted' without touching matches owned
   * by any other instance or deployment. Preserves safe-finished participant records and
   * never fabricates wins, losses, or Donkey outcomes.
   */
  public async markOwnOngoingMatchesInterrupted(
    now = Date.now(),
    reason = 'Match was interrupted by a server restart.'
  ): Promise<number> {
    const owned = await this.db.execute(
      `SELECT id FROM matches
       WHERE mode = 'online'
         AND status = 'ongoing'
         AND owner_deployment_id = ?
         AND owner_instance_id = ?`,
      [this.ownership.deploymentId, this.ownership.instanceId]
    );
    if (owned.rows.length === 0) return 0;

    const results = await this.db.batchWrite([
      {
        sql: `UPDATE match_participants
              SET participation_status = CASE
                WHEN participation_status = 'playing' THEN 'interrupted'
                ELSE participation_status
              END,
              is_win = NULL,
              is_loss = NULL
              WHERE match_id IN (
                SELECT id FROM matches
                WHERE mode = 'online'
                  AND status = 'ongoing'
                  AND owner_deployment_id = ?
                  AND owner_instance_id = ?
              )`,
        args: [this.ownership.deploymentId, this.ownership.instanceId],
      },
      {
        sql: `UPDATE matches
              SET status = 'interrupted',
                  end_reason = COALESCE(end_reason, ?),
                  completed_at = ?,
                  updated_at = ?,
                  lease_expires_at = NULL
              WHERE mode = 'online'
                AND status = 'ongoing'
                AND owner_deployment_id = ?
                AND owner_instance_id = ?`,
        args: [reason, now, now, this.ownership.deploymentId, this.ownership.instanceId],
      },
    ]);

    return Number(results[1]?.rowsAffected ?? 0);
  }

  /**
   * Race-safely transitions genuinely stale ongoing online matches (whose owning instance
   * in THIS SAME deployment stopped renewing its lease past lease_expires_at, or — strictly
   * on the designated production deployment — pre-migration NULL-owner rows older than
   * legacyStaleMs) into 'interrupted'.
   *
   * Both statements inside the atomic write batch recheck status = 'ongoing', ownership,
   * and lease_expires_at <= now so a match concurrently renewed or completed by its owner
   * can NEVER be interrupted.
   */
  public async reconcileStaleOngoingMatches(now = Date.now()): Promise<number> {
    const predicate = this.buildStaleOngoingWhereClause(now);

    const candidates = await this.db.execute(
      `SELECT id FROM matches WHERE ${predicate.sql}`,
      predicate.args
    );
    if (candidates.rows.length === 0) return 0;

    const results = await this.db.batchWrite([
      {
        sql: `UPDATE match_participants
              SET participation_status = CASE
                WHEN participation_status = 'playing' THEN 'interrupted'
                ELSE participation_status
              END,
              is_win = NULL,
              is_loss = NULL
              WHERE match_id IN (
                SELECT id FROM matches WHERE ${predicate.sql}
              )`,
        args: [...predicate.args],
      },
      {
        sql: `UPDATE matches
              SET status = 'interrupted',
                  end_reason = COALESCE(end_reason, 'Match was interrupted by a server restart.'),
                  completed_at = ?,
                  updated_at = ?,
                  lease_expires_at = NULL
              WHERE ${predicate.sql}`,
        args: [now, now, ...predicate.args],
      },
    ]);

    return Number(results[1]?.rowsAffected ?? 0);
  }

  /**
   * Startup recovery entry point; delegates to ownership- and lease-scoped reconciliation
   * so booting one server instance never interrupts active matches on another instance or
   * deployment.
   */
  public async markInterruptedOngoingMatchesOnStartup(now = Date.now()): Promise<number> {
    return this.reconcileStaleOngoingMatches(now);
  }

  public async createGuestProfile(input: {
    nickname?: string;
    avatarId?: string;
  } = {}): Promise<CreatedGuestProfileResult> {
    const now = Date.now();
    const playerId = generatePlayerId();
    const profileSecret = generateProfileSecret();
    const recoveryCode = generateRecoveryCode();

    const nickname = sanitizeNickname(input.nickname, 'Guest Player');
    const validAvatar = getBotAvatarById(input.avatarId) ?? pickUniqueBotAvatar();

    await this.db.execute(
      `INSERT INTO players (
        id, secret_hash, recovery_code_hash, nickname, avatar_id,
        is_guest, auth_provider, auth_subject, linked_at, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, 1, NULL, NULL, NULL, ?, ?)`,
      [
        playerId,
        sha256Hex(profileSecret),
        sha256Hex(recoveryCode),
        nickname,
        validAvatar.id,
        now,
        now,
      ]
    );

    return {
      profile: {
        playerId,
        nickname,
        avatarId: validAvatar.id,
        isGuest: true,
        authProvider: null,
        createdAt: now,
        updatedAt: now,
      },
      profileSecret,
      recoveryCode,
    };
  }

  public async authenticateProfile(
    playerId: string,
    profileSecret: string
  ): Promise<PlayerProfileSummary | null> {
    if (!playerId || !profileSecret || playerId.length > 80 || profileSecret.length > 200) {
      return null;
    }

    const res = await this.db.execute(
      `SELECT id, secret_hash, nickname, avatar_id,
              CASE WHEN custom_avatar_url IS NOT NULL AND length(custom_avatar_url) > 0 THEN 1 ELSE 0 END AS has_custom_avatar,
              custom_avatar_updated_at, is_guest, auth_provider, created_at, updated_at
       FROM players WHERE id = ? AND deleted_at IS NULL`,
      [playerId]
    );
    const row = res.rows[0];
    if (!row) return null;

    const expectedHash = String(row.secret_hash ?? '');
    const suppliedHash = sha256Hex(profileSecret);
    if (!safeHashEqual(expectedHash, suppliedHash)) {
      return null;
    }

    const hasCustom = Number(row.has_custom_avatar) === 1;
    const avatarUpdatedAt = hasCustom
      ? Number(row.custom_avatar_updated_at ?? row.updated_at ?? 0)
      : null;

    return {
      playerId: String(row.id),
      nickname: String(row.nickname),
      avatarId: String(row.avatar_id),
      customAvatarUrl: hasCustom ? buildCustomAvatarUrl(String(row.id), avatarUpdatedAt) : undefined,
      customAvatarUpdatedAt: avatarUpdatedAt,
      isGuest: Number(row.is_guest) !== 0,
      authProvider: row.auth_provider ? String(row.auth_provider) : null,
      createdAt: Number(row.created_at),
      updatedAt: Number(row.updated_at),
    };
  }

  public async getProfileById(playerId: string): Promise<PlayerProfileSummary | null> {
    const res = await this.db.execute(
      `SELECT id, nickname, avatar_id,
              CASE WHEN custom_avatar_url IS NOT NULL AND length(custom_avatar_url) > 0 THEN 1 ELSE 0 END AS has_custom_avatar,
              custom_avatar_updated_at, is_guest, auth_provider, created_at, updated_at
       FROM players WHERE id = ? AND deleted_at IS NULL`,
      [playerId]
    );
    const row = res.rows[0];
    if (!row) return null;

    const hasCustom = Number(row.has_custom_avatar) === 1;
    const avatarUpdatedAt = hasCustom
      ? Number(row.custom_avatar_updated_at ?? row.updated_at ?? 0)
      : null;

    return {
      playerId: String(row.id),
      nickname: String(row.nickname),
      avatarId: String(row.avatar_id),
      customAvatarUrl: hasCustom ? buildCustomAvatarUrl(String(row.id), avatarUpdatedAt) : undefined,
      customAvatarUpdatedAt: avatarUpdatedAt,
      isGuest: Number(row.is_guest) !== 0,
      authProvider: row.auth_provider ? String(row.auth_provider) : null,
      createdAt: Number(row.created_at),
      updatedAt: Number(row.updated_at),
    };
  }

  public async getCustomAvatarBinary(playerId: string): Promise<AvatarBinaryRecord | null> {
    if (!UUID_OR_ID_REGEX.test(playerId)) return null;
    const res = await this.db.execute(
      `SELECT custom_avatar_url, custom_avatar_mime, custom_avatar_updated_at, updated_at
       FROM players
       WHERE id = ? AND deleted_at IS NULL`,
      [playerId]
    );
    const row = res.rows[0];
    if (!row || typeof row.custom_avatar_url !== 'string' || !row.custom_avatar_url) {
      return null;
    }
    const sanitized = sanitizeCustomAvatarDataUrl(row.custom_avatar_url);
    if (!sanitized) return null;
    const commaIdx = sanitized.indexOf(',');
    if (commaIdx <= 0) return null;
    const header = sanitized.slice(0, commaIdx);
    const base64 = sanitized.slice(commaIdx + 1);
    const mimeMatch = /^data:(image\/(?:webp|png|jpeg));base64$/.exec(header);
    const mimeType = mimeMatch ? mimeMatch[1] : String(row.custom_avatar_mime || 'image/webp');
    try {
      const buffer = Buffer.from(base64, 'base64');
      if (buffer.length === 0) return null;
      return {
        buffer,
        mimeType,
        updatedAt: Number(row.custom_avatar_updated_at ?? row.updated_at ?? 0),
      };
    } catch {
      return null;
    }
  }

  public async updateProfile(
    playerId: string,
    updates: { nickname?: string; avatarId?: string; customAvatarUrl?: string | null }
  ): Promise<
    | { ok: true; profile: PlayerProfileSummary }
    | { ok: false; error: string; code?: string }
  > {
    const current = await this.getProfileById(playerId);
    if (!current) {
      return { ok: false, error: 'Profile not found.' };
    }

    const nextNickname =
      updates.nickname !== undefined
        ? sanitizeNickname(updates.nickname, current.nickname)
        : current.nickname;

    let nextAvatarId = current.avatarId;
    if (updates.avatarId !== undefined) {
      const valid = getBotAvatarById(updates.avatarId);
      if (!valid) {
        return { ok: false, error: 'Invalid avatar selected.' };
      }
      nextAvatarId = valid.id;
    }

    const now = Date.now();
    let avatarAction: 'keep' | 'clear' | 'replace' = 'keep';
    let processedDataUrl: string | null = null;
    let processedMime: string | null = null;

    if (updates.customAvatarUrl !== undefined) {
      if (updates.customAvatarUrl === null || updates.customAvatarUrl === '') {
        avatarAction = 'clear';
      } else if (
        current.customAvatarUrl &&
        updates.customAvatarUrl.trim() === current.customAvatarUrl
      ) {
        avatarAction = 'keep';
      } else {
        const processed = await processAvatarImageServerSide(updates.customAvatarUrl);
        if (!processed.ok) {
          return {
            ok: false,
            error: processed.error,
            ...(processed.code ? { code: processed.code } : {}),
          };
        }
        avatarAction = 'replace';
        processedDataUrl = processed.dataUrl;
        processedMime = processed.mimeType;
      }
    }

    if (avatarAction === 'clear') {
      await this.db.execute(
        `UPDATE players
         SET nickname = ?, avatar_id = ?, custom_avatar_url = NULL, custom_avatar_mime = NULL, custom_avatar_updated_at = NULL, updated_at = ?
         WHERE id = ?`,
        [nextNickname, nextAvatarId, now, playerId]
      );
      return {
        ok: true,
        profile: {
          ...current,
          nickname: nextNickname,
          avatarId: nextAvatarId,
          customAvatarUrl: null,
          customAvatarUpdatedAt: null,
          updatedAt: now,
        },
      };
    }

    if (avatarAction === 'replace' && processedDataUrl && processedMime) {
      await this.db.execute(
        `UPDATE players
         SET nickname = ?, avatar_id = ?, custom_avatar_url = ?, custom_avatar_mime = ?, custom_avatar_updated_at = ?, updated_at = ?
         WHERE id = ?`,
        [nextNickname, nextAvatarId, processedDataUrl, processedMime, now, now, playerId]
      );
      return {
        ok: true,
        profile: {
          ...current,
          nickname: nextNickname,
          avatarId: nextAvatarId,
          customAvatarUrl: buildCustomAvatarUrl(playerId, now),
          customAvatarUpdatedAt: now,
          updatedAt: now,
        },
      };
    }

    await this.db.execute(
      `UPDATE players SET nickname = ?, avatar_id = ?, updated_at = ? WHERE id = ?`,
      [nextNickname, nextAvatarId, now, playerId]
    );

    return {
      ok: true,
      profile: {
        ...current,
        nickname: nextNickname,
        avatarId: nextAvatarId,
        updatedAt: now,
      },
    };
  }

  public async clearCustomAvatar(
    playerId: string
  ): Promise<{ ok: true; profile: PlayerProfileSummary } | { ok: false; error: string }> {
    return this.updateProfile(playerId, { customAvatarUrl: null });
  }

  public async createAvatarReport(input: {
    reportedPlayerId: string;
    reporterPlayerId: string;
    reason: string;
  }): Promise<{ ok: true; reportId: string } | { ok: false; status: number; error: string }> {
    if (!UUID_OR_ID_REGEX.test(input.reportedPlayerId)) {
      return { ok: false, status: 400, error: 'Invalid player ID.' };
    }
    if (input.reportedPlayerId === input.reporterPlayerId) {
      return { ok: false, status: 400, error: 'You cannot report your own profile photo.' };
    }

    const cleanReason = String(input.reason ?? '')
      .replace(/[\u0000-\u001F\u007F]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 300);
    if (cleanReason.length < 3) {
      return { ok: false, status: 400, error: 'Please briefly describe the issue with this photo.' };
    }

    const targetRes = await this.db.execute(
      `SELECT id, CASE WHEN custom_avatar_url IS NOT NULL AND length(custom_avatar_url) > 0 THEN 1 ELSE 0 END AS has_custom_avatar
       FROM players WHERE id = ? AND deleted_at IS NULL`,
      [input.reportedPlayerId]
    );
    const targetRow = targetRes.rows[0];
    if (!targetRow) {
      return { ok: false, status: 404, error: 'Player not found.' };
    }
    if (Number(targetRow.has_custom_avatar) !== 1) {
      return { ok: false, status: 400, error: 'This player is not currently using a custom photo.' };
    }

    const existing = await this.db.execute(
      `SELECT id FROM avatar_reports
       WHERE reported_player_id = ? AND reporter_player_id = ? AND status = 'open'
       LIMIT 1`,
      [input.reportedPlayerId, input.reporterPlayerId]
    );
    if (existing.rows[0]) {
      return { ok: true, reportId: String(existing.rows[0].id) };
    }

    const reportId = `avr_${crypto.randomBytes(8).toString('hex')}`;
    const now = Date.now();
    await this.db.execute(
      `INSERT INTO avatar_reports (id, reported_player_id, reporter_player_id, reason, status, created_at)
       VALUES (?, ?, ?, ?, 'open', ?)`,
      [reportId, input.reportedPlayerId, input.reporterPlayerId, cleanReason, now]
    );

    return { ok: true, reportId };
  }

  public async listAvatarReports(options: {
    status?: 'open' | 'removed' | 'dismissed' | 'all';
    limit?: number;
  } = {}): Promise<AvatarReportSummary[]> {
    const limit = Math.max(1, Math.min(100, Math.floor(options.limit ?? 50)));
    const status = options.status ?? 'open';
    const hasFilter = status !== 'all';

    const res = await this.db.execute(
      `SELECT
         r.id,
         r.reported_player_id,
         r.reporter_player_id,
         r.reason,
         r.status,
         r.created_at,
         r.resolved_at,
         r.resolved_by_player_id,
         tp.nickname AS reported_nickname,
         tp.avatar_id AS reported_avatar_id,
         CASE WHEN tp.custom_avatar_url IS NOT NULL AND length(tp.custom_avatar_url) > 0 THEN 1 ELSE 0 END AS reported_has_custom_avatar,
         tp.custom_avatar_updated_at AS reported_avatar_updated_at,
         rp.nickname AS reporter_nickname
       FROM avatar_reports r
       LEFT JOIN players tp ON tp.id = r.reported_player_id
       LEFT JOIN players rp ON rp.id = r.reporter_player_id
       ${hasFilter ? 'WHERE r.status = ?' : ''}
       ORDER BY r.created_at DESC
       LIMIT ?`,
      hasFilter ? [status, limit] : [limit]
    );

    return res.rows.map((raw) => {
      const row = raw as Record<string, unknown>;
      const reportedId = String(row.reported_player_id);
      const hasCustom = Number(row.reported_has_custom_avatar) === 1;
      const updatedAt = row.reported_avatar_updated_at ? Number(row.reported_avatar_updated_at) : null;
      return {
        id: String(row.id),
        reportedPlayerId: reportedId,
        reportedNickname: String(row.reported_nickname ?? 'Deleted player'),
        reportedAvatarId: String(row.reported_avatar_id ?? 'chotu-chaiwala'),
        reportedCustomAvatarUrl: hasCustom ? buildCustomAvatarUrl(reportedId, updatedAt) : null,
        reporterPlayerId: String(row.reporter_player_id),
        reporterNickname: String(row.reporter_nickname ?? 'Player'),
        reason: String(row.reason ?? ''),
        status: (String(row.status) as AvatarReportSummary['status']) || 'open',
        createdAt: Number(row.created_at ?? 0),
        resolvedAt: row.resolved_at ? Number(row.resolved_at) : null,
        resolvedByPlayerId: row.resolved_by_player_id ? String(row.resolved_by_player_id) : null,
      };
    });
  }

  public async adminRemoveCustomAvatar(
    targetPlayerId: string,
    adminPlayerId: string
  ): Promise<{ ok: true } | { ok: false; error: string }> {
    if (!UUID_OR_ID_REGEX.test(targetPlayerId)) {
      return { ok: false, error: 'Invalid player ID.' };
    }
    const now = Date.now();
    await this.db.batchWrite([
      {
        sql: `UPDATE players
              SET custom_avatar_url = NULL, custom_avatar_mime = NULL, custom_avatar_updated_at = NULL, updated_at = ?
              WHERE id = ?`,
        args: [now, targetPlayerId],
      },
      {
        sql: `UPDATE avatar_reports
              SET status = 'removed', resolved_at = ?, resolved_by_player_id = ?
              WHERE reported_player_id = ? AND status = 'open'`,
        args: [now, adminPlayerId, targetPlayerId],
      },
    ]);
    return { ok: true };
  }

  public async adminDismissAvatarReport(
    reportId: string,
    adminPlayerId: string
  ): Promise<{ ok: true } | { ok: false; error: string }> {
    if (!UUID_OR_ID_REGEX.test(reportId)) {
      return { ok: false, error: 'Invalid report ID.' };
    }
    const now = Date.now();
    await this.db.execute(
      `UPDATE avatar_reports
       SET status = 'dismissed', resolved_at = ?, resolved_by_player_id = ?
       WHERE id = ? AND status = 'open'`,
      [now, adminPlayerId, reportId]
    );
    return { ok: true };
  }

  public async rotateRecoveryCode(
    playerId: string
  ): Promise<{ ok: true; recoveryCode: string } | { ok: false; error: string }> {
    const current = await this.getProfileById(playerId);
    if (!current) return { ok: false, error: 'Profile not found.' };

    const nextCode = generateRecoveryCode();
    const now = Date.now();
    await this.db.execute(
      `UPDATE players SET recovery_code_hash = ?, updated_at = ? WHERE id = ?`,
      [sha256Hex(nextCode), now, playerId]
    );
    return { ok: true, recoveryCode: nextCode };
  }

  public async recoverProfileByCode(
    rawRecoveryCode: string
  ): Promise<{ ok: true; result: RecoveredProfileResult } | { ok: false; error: string }> {
    const normalized = normalizeRecoveryCode(rawRecoveryCode);
    if (!/^LD-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(normalized)) {
      return { ok: false, error: 'Invalid recovery code format. Expected LD-XXXX-XXXX-XXXX.' };
    }

    const hash = sha256Hex(normalized);
    const res = await this.db.execute(
      `SELECT id, nickname, avatar_id,
              CASE WHEN custom_avatar_url IS NOT NULL AND length(custom_avatar_url) > 0 THEN 1 ELSE 0 END AS has_custom_avatar,
              custom_avatar_updated_at, is_guest, auth_provider, created_at, updated_at
       FROM players WHERE recovery_code_hash = ? AND deleted_at IS NULL`,
      [hash]
    );
    const row = res.rows[0];
    if (!row) {
      return { ok: false, error: 'Recovery code not recognized.' };
    }

    const newSecret = generateProfileSecret();
    const now = Date.now();
    await this.db.execute(
      `UPDATE players SET secret_hash = ?, updated_at = ? WHERE id = ?`,
      [sha256Hex(newSecret), now, String(row.id)]
    );

    const hasCustom = Number(row.has_custom_avatar) === 1;
    const avatarUpdatedAt = hasCustom
      ? Number(row.custom_avatar_updated_at ?? row.updated_at ?? 0)
      : null;

    return {
      ok: true,
      result: {
        profile: {
          playerId: String(row.id),
          nickname: String(row.nickname),
          avatarId: String(row.avatar_id),
          customAvatarUrl: hasCustom ? buildCustomAvatarUrl(String(row.id), avatarUpdatedAt) : undefined,
          customAvatarUpdatedAt: avatarUpdatedAt,
          isGuest: Number(row.is_guest) !== 0,
          authProvider: row.auth_provider ? String(row.auth_provider) : null,
          createdAt: Number(row.created_at),
          updatedAt: now,
        },
        profileSecret: newSecret,
      },
    };
  }

  public async recordMatchStarted(input: RecordMatchStartedInput): Promise<void> {
    const startedAt = input.startedAt ?? Date.now();
    const isOnline = input.mode === 'online';
    const ownerDeploymentId = isOnline ? this.ownership.deploymentId : null;
    const ownerInstanceId = isOnline ? this.ownership.instanceId : null;
    const leaseExpiresAt = isOnline ? startedAt + this.ownership.leaseTtlMs : null;

    const statements: InStatement[] = [
      {
        sql: `INSERT INTO matches (
          id, mode, status, room_code, table_name, difficulty, player_count,
          visibility, is_ranked, ranked_player_count, ranked_reason,
          donkey_seat_player_id, donkey_name, end_reason, tricks_played,
          standings_json, finish_groups_json, started_at, completed_at, updated_at,
          owner_deployment_id, owner_instance_id, lease_expires_at
        ) VALUES (?, ?, 'ongoing', ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, NULL, 0, ?, '[]', ?, NULL, ?, ?, ?, ?)
        ON CONFLICT(id) DO NOTHING`,
        args: [
          input.matchId,
          input.mode,
          input.roomCode ?? null,
          input.tableName ?? null,
          input.difficulty,
          input.participants.length,
          input.visibility ?? (isOnline ? 'private' : 'private'),
          input.isRanked ? 1 : 0,
          input.rankedPlayerCount ?? null,
          input.rankedReason ?? null,
          JSON.stringify(
            input.participants.map((p) => ({
              seatPlayerId: p.seatPlayerId,
              name: p.displayName,
              type: p.playerType,
              avatarId: p.avatarId ?? undefined,
              avatarColor: p.avatarColor ?? undefined,
              finishOrder: null,
              isDonkey: false,
              removed: false,
              departedSafe: false,
              cardCount: 0,
            }))
          ),
          startedAt,
          startedAt,
          ownerDeploymentId,
          ownerInstanceId,
          leaseExpiresAt,
        ],
      },
    ];

    for (const p of input.participants) {
      statements.push({
        sql: `INSERT INTO match_participants (
          match_id, seat_player_id, profile_player_id, display_name, player_type,
          avatar_id, avatar_color, seat_index, participation_status,
          finish_order, is_win, is_loss, departed_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'playing', NULL, NULL, NULL, NULL)
        ON CONFLICT(match_id, seat_player_id) DO NOTHING`,
        args: [
          input.matchId,
          p.seatPlayerId,
          p.profilePlayerId ?? null,
          p.displayName,
          p.playerType,
          p.avatarId ?? null,
          p.avatarColor ?? null,
          p.seatIndex,
        ],
      });
    }

    await this.db.batchWrite(statements);
  }

  public async recordPlayerDepartedSafe(input: {
    matchId: string;
    seatPlayerId: string;
    finishOrder: number;
    gameState?: GameState;
    departedSafeIds?: ReadonlySet<string>;
    departedAt?: number;
  }): Promise<void> {
    const now = input.departedAt ?? Date.now();
    const nextLeaseExpiresAt = now + this.ownership.leaseTtlMs;
    const statements: InStatement[] = [
      {
        sql: `UPDATE match_participants
              SET participation_status = 'departed_safe',
                  finish_order = ?,
                  is_win = NULL,
                  is_loss = NULL,
                  departed_at = ?
              WHERE match_id = ? AND seat_player_id = ?`,
        args: [input.finishOrder, now, input.matchId, input.seatPlayerId],
      },
    ];

    if (input.gameState) {
      const standings = buildStandingsFromGameState(input.gameState, input.departedSafeIds);
      statements.push({
        sql: `UPDATE matches
              SET standings_json = ?,
                  tricks_played = ?,
                  updated_at = ?,
                  lease_expires_at = CASE
                    WHEN mode = 'online'
                      AND owner_deployment_id = ?
                      AND owner_instance_id = ?
                      AND (lease_expires_at IS NULL OR lease_expires_at < ?)
                    THEN ?
                    ELSE lease_expires_at
                  END
              WHERE id = ? AND status = 'ongoing'`,
        args: [
          JSON.stringify(standings),
          input.gameState.trickHistory.length,
          now,
          this.ownership.deploymentId,
          this.ownership.instanceId,
          nextLeaseExpiresAt,
          nextLeaseExpiresAt,
          input.matchId,
        ],
      });
    }

    await this.db.batchWrite(statements);
  }

  /**
   * Durably and idempotently records a completed match and computes final per-participant
   * outcomes and win/loss flags in a single atomic write batch.
   */
  public async recordMatchCompleted(input: RecordMatchCompletedInput): Promise<void> {
    const completedAt = input.completedAt ?? Date.now();
    const startedAt = input.startedAt ?? completedAt;
    const gs = input.gameState;
    const departedSafeIds = input.departedSafeIds ?? new Set<string>();
    const standings = buildStandingsFromGameState(gs, departedSafeIds);
    const donkeyPlayer = gs.donkeyPlayerId
      ? gs.players.find((p) => p.id === gs.donkeyPlayerId) ?? null
      : null;
    const isFinalTwoForfeit = Boolean(donkeyPlayer && donkeyPlayer.removed);

    const isOnline = input.mode === 'online';
    const ownerDeploymentId = isOnline ? this.ownership.deploymentId : null;
    const ownerInstanceId = isOnline ? this.ownership.instanceId : null;

    const statements: InStatement[] = [
      {
        sql: `INSERT INTO matches (
          id, mode, status, room_code, table_name, difficulty, player_count,
          donkey_seat_player_id, donkey_name, end_reason, tricks_played,
          standings_json, finish_groups_json, started_at, completed_at, updated_at,
          owner_deployment_id, owner_instance_id, lease_expires_at
        ) VALUES (?, ?, 'completed', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)
        ON CONFLICT(id) DO UPDATE SET
          status = 'completed',
          donkey_seat_player_id = excluded.donkey_seat_player_id,
          donkey_name = excluded.donkey_name,
          end_reason = excluded.end_reason,
          tricks_played = excluded.tricks_played,
          standings_json = excluded.standings_json,
          finish_groups_json = excluded.finish_groups_json,
          completed_at = COALESCE(matches.completed_at, excluded.completed_at),
          updated_at = excluded.updated_at,
          owner_deployment_id = COALESCE(matches.owner_deployment_id, excluded.owner_deployment_id),
          owner_instance_id = COALESCE(matches.owner_instance_id, excluded.owner_instance_id),
          lease_expires_at = NULL`,
        args: [
          input.matchId,
          input.mode,
          input.roomCode ?? null,
          input.tableName ?? null,
          input.difficulty,
          gs.players.length,
          donkeyPlayer ? donkeyPlayer.id : null,
          donkeyPlayer ? donkeyPlayer.name : null,
          gs.endReason ?? null,
          gs.trickHistory.length,
          JSON.stringify(standings),
          JSON.stringify(gs.finishGroups),
          startedAt,
          completedAt,
          completedAt,
          ownerDeploymentId,
          ownerInstanceId,
        ],
      },
    ];

    for (const p of gs.players) {
      let status: ParticipationStatus;
      let isWin: number | null;
      let isLoss: number | null;
      let finishOrder: number | null = p.finishOrder;

      if (isFinalTwoForfeit && p.id === gs.donkeyPlayerId) {
        // Consistent final-two-player exit rule (2P–12P): exiting as one of the final 2 active players counts as a Donkey forfeit loss
        status = 'exited_forfeit';
        finishOrder = null;
        isWin = 0;
        isLoss = 1;
      } else if (p.removed) {
        // Earlier exit/removal when >2 active players remained: abandoned, NOT counted as completed win or loss
        status = 'exited_early';
        finishOrder = null;
        isWin = null;
        isLoss = null;
      } else if (gs.donkeyPlayerId === p.id) {
        status = 'donkey';
        finishOrder = null;
        isWin = 0;
        isLoss = 1;
      } else if (departedSafeIds.has(p.id)) {
        status = 'departed_safe';
        isWin = 1;
        isLoss = 0;
      } else if (p.finished) {
        status = 'finished_safe';
        isWin = 1;
        isLoss = 0;
      } else {
        // Fallback safety if a non-removed player somehow had neither flag
        status = 'finished_safe';
        isWin = 1;
        isLoss = 0;
      }

      const profilePlayerId = input.participantProfiles.get(p.id) ?? null;

      statements.push({
        sql: `INSERT INTO match_participants (
          match_id, seat_player_id, profile_player_id, display_name, player_type,
          avatar_id, avatar_color, seat_index, participation_status,
          finish_order, is_win, is_loss, departed_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)
        ON CONFLICT(match_id, seat_player_id) DO UPDATE SET
          profile_player_id = COALESCE(match_participants.profile_player_id, excluded.profile_player_id),
          display_name = excluded.display_name,
          avatar_id = COALESCE(excluded.avatar_id, match_participants.avatar_id),
          avatar_color = COALESCE(excluded.avatar_color, match_participants.avatar_color),
          participation_status = excluded.participation_status,
          finish_order = excluded.finish_order,
          is_win = excluded.is_win,
          is_loss = excluded.is_loss`,
        args: [
          input.matchId,
          p.id,
          profilePlayerId,
          p.name,
          p.type,
          p.avatarId ?? p.botAvatarId ?? null,
          p.avatarColor ?? null,
          p.seatIndex,
          status,
          finishOrder,
          isWin,
          isLoss,
        ],
      });
    }

    await this.db.batchWrite(statements);
  }

  public async recordMatchAbandoned(matchId: string, reason: string, now = Date.now()): Promise<void> {
    await this.db.batchWrite([
      {
        sql: `UPDATE match_participants
              SET is_win = NULL,
                  is_loss = NULL
              WHERE match_id = ?
                AND match_id IN (SELECT id FROM matches WHERE id = ? AND status = 'ongoing')`,
        args: [matchId, matchId],
      },
      {
        sql: `UPDATE matches
              SET status = 'abandoned',
                  end_reason = COALESCE(end_reason, ?),
                  completed_at = ?,
                  updated_at = ?,
                  lease_expires_at = NULL
              WHERE id = ? AND status = 'ongoing'`,
        args: [reason, now, now, matchId],
      },
    ]);
  }

  public async recordPracticeMatchCompleted(
    profilePlayerId: string,
    input: PracticeMatchSubmitInput
  ): Promise<{ ok: true } | { ok: false; error: string }> {
    if (!UUID_OR_ID_REGEX.test(input.matchId)) {
      return { ok: false, error: 'Invalid match ID.' };
    }
    if (!Number.isInteger(input.playerCount) || input.playerCount < 2 || input.playerCount > 12) {
      return { ok: false, error: 'Invalid player count.' };
    }
    if (!Number.isInteger(input.tricksPlayed) || input.tricksPlayed < 0 || input.tricksPlayed > 2000) {
      return { ok: false, error: 'Invalid trick count.' };
    }

    const completedAt = input.completedAt ?? Date.now();
    const startedAt = input.startedAt ?? completedAt;
    const isFinalTwoForfeit = Boolean(input.yourRemoved && input.yourIsDonkey);

    let participationStatus: ParticipationStatus;
    let isWin: number | null;
    let isLoss: number | null;

    if (isFinalTwoForfeit) {
      participationStatus = 'exited_forfeit';
      isWin = 0;
      isLoss = 1;
    } else if (input.yourRemoved) {
      participationStatus = 'exited_early';
      isWin = null;
      isLoss = null;
    } else if (input.yourIsDonkey) {
      participationStatus = 'donkey';
      isWin = 0;
      isLoss = 1;
    } else {
      participationStatus = 'finished_safe';
      isWin = 1;
      isLoss = 0;
    }

    const sanitizedStandings: MatchStandingEntry[] = input.standings.slice(0, 12).map((s) => ({
      seatPlayerId: String(s.seatPlayerId ?? '').slice(0, 64),
      name: sanitizeNickname(s.name, 'Player'),
      type: s.type === 'bot' ? 'bot' : 'human',
      avatarId: getBotAvatarById(s.avatarId)?.id,
      avatarColor: typeof s.avatarColor === 'string' ? s.avatarColor.slice(0, 20) : undefined,
      ...(s.type !== 'bot' && sanitizeAvatarRouteUrl(s.customAvatarUrl)
        ? { customAvatarUrl: sanitizeAvatarRouteUrl(s.customAvatarUrl)! }
        : {}),
      finishOrder:
        typeof s.finishOrder === 'number' && Number.isInteger(s.finishOrder) && s.finishOrder > 0
          ? s.finishOrder
          : null,
      isDonkey: Boolean(s.isDonkey),
      removed: Boolean(s.removed),
      departedSafe: Boolean(s.departedSafe),
      cardCount:
        typeof s.cardCount === 'number' && Number.isInteger(s.cardCount) && s.cardCount >= 0
          ? s.cardCount
          : 0,
    }));

    const statements: InStatement[] = [
      {
        sql: `INSERT INTO matches (
          id, mode, status, room_code, table_name, difficulty, player_count,
          donkey_seat_player_id, donkey_name, end_reason, tricks_played,
          standings_json, finish_groups_json, started_at, completed_at, updated_at
        ) VALUES (?, 'practice_bots', 'completed', NULL, 'Practice vs Bots', ?, ?, ?, ?, ?, ?, ?, '[]', ?, ?, ?)
        ON CONFLICT(id) DO NOTHING`,
        args: [
          input.matchId,
          input.difficulty,
          input.playerCount,
          input.donkeySeatPlayerId ? String(input.donkeySeatPlayerId).slice(0, 64) : null,
          input.donkeyName ? sanitizeNickname(input.donkeyName, 'Bot') : null,
          input.endReason ? String(input.endReason).slice(0, 200) : null,
          input.tricksPlayed,
          JSON.stringify(sanitizedStandings),
          startedAt,
          completedAt,
          completedAt,
        ],
      },
      {
        sql: `INSERT INTO match_participants (
          match_id, seat_player_id, profile_player_id, display_name, player_type,
          avatar_id, avatar_color, seat_index, participation_status,
          finish_order, is_win, is_loss, departed_at
        ) VALUES (?, ?, ?, ?, 'human', ?, NULL, 0, ?, ?, ?, ?, NULL)
        ON CONFLICT(match_id, seat_player_id) DO NOTHING`,
        args: [
          input.matchId,
          String(input.yourSeatPlayerId || 'p1').slice(0, 64),
          profilePlayerId,
          sanitizeNickname(input.yourDisplayName, 'Player'),
          getBotAvatarById(input.yourAvatarId)?.id ?? null,
          participationStatus,
          input.yourFinishOrder,
          isWin,
          isLoss,
        ],
      },
    ];

    await this.db.batchWrite(statements);
    return { ok: true };
  }

  public async getProfileWithHistory(
    playerId: string,
    historyLimit = 50
  ): Promise<ProfileWithHistory | null> {
    const profile = await this.getProfileById(playerId);
    if (!profile) return null;

    const statsRows = await this.db.execute(
      `SELECT m.mode, mp.is_win, mp.is_loss
       FROM match_participants mp
       INNER JOIN matches m ON m.id = mp.match_id
       WHERE mp.profile_player_id = ?
         AND m.status = 'completed'
         AND mp.is_win IS NOT NULL
         AND mp.is_loss IS NOT NULL`,
      [playerId]
    );

    const onlineStatRows: Array<{ isWin: number | null; isLoss: number | null }> = [];
    const practiceStatRows: Array<{ isWin: number | null; isLoss: number | null }> = [];

    for (const row of statsRows.rows) {
      const pair = {
        isWin: row.is_win === null ? null : Number(row.is_win),
        isLoss: row.is_loss === null ? null : Number(row.is_loss),
      };
      if (String(row.mode) === 'practice_bots') {
        practiceStatRows.push(pair);
      } else {
        onlineStatRows.push(pair);
      }
    }

    const ongoingRes = await this.db.execute(
      `SELECT
        m.id AS match_id, m.mode, m.status, m.room_code, m.table_name, m.difficulty,
        m.player_count, m.donkey_seat_player_id, m.donkey_name, m.end_reason,
        m.tricks_played, m.standings_json, m.started_at, m.completed_at,
        mp.seat_player_id, mp.finish_order, mp.participation_status, mp.is_win, mp.is_loss
       FROM match_participants mp
       INNER JOIN matches m ON m.id = mp.match_id
       WHERE mp.profile_player_id = ? AND m.status = 'ongoing'
       ORDER BY m.started_at DESC
       LIMIT ?`,
      [playerId, historyLimit]
    );

    const completedRes = await this.db.execute(
      `SELECT
        m.id AS match_id, m.mode, m.status, m.room_code, m.table_name, m.difficulty,
        m.player_count, m.donkey_seat_player_id, m.donkey_name, m.end_reason,
        m.tricks_played, m.standings_json, m.started_at, m.completed_at,
        mp.seat_player_id, mp.finish_order, mp.participation_status, mp.is_win, mp.is_loss
       FROM match_participants mp
       INNER JOIN matches m ON m.id = mp.match_id
       WHERE mp.profile_player_id = ? AND m.status != 'ongoing'
       ORDER BY COALESCE(m.completed_at, m.updated_at) DESC
       LIMIT ?`,
      [playerId, historyLimit]
    );

    const mapRow = (row: Record<string, unknown>): GameHistoryEntry => {
      const status = String(row.status) as MatchStatus;
      const participationStatus = String(row.participation_status) as ParticipationStatus;
      const isWin = row.is_win === null || row.is_win === undefined ? null : Number(row.is_win);
      const isLoss = row.is_loss === null || row.is_loss === undefined ? null : Number(row.is_loss);
      return {
        matchId: String(row.match_id),
        mode: String(row.mode) === 'practice_bots' ? 'practice_bots' : 'online',
        status,
        roomCode: row.room_code ? String(row.room_code) : null,
        tableName: row.table_name ? String(row.table_name) : null,
        difficulty: (String(row.difficulty) as DifficultyMode) || 'easy',
        playerCount: Number(row.player_count),
        yourSeatPlayerId: String(row.seat_player_id),
        yourFinishOrder:
          row.finish_order === null || row.finish_order === undefined
            ? null
            : Number(row.finish_order),
        yourStatus: participationStatus,
        outcome: mapHistoryOutcome(status, participationStatus, isWin, isLoss),
        donkeyName: row.donkey_name ? String(row.donkey_name) : null,
        donkeySeatPlayerId: row.donkey_seat_player_id ? String(row.donkey_seat_player_id) : null,
        endReason: row.end_reason ? String(row.end_reason) : null,
        tricksPlayed: Number(row.tricks_played ?? 0),
        standings: parseStandingsJson(row.standings_json),
        startedAt: Number(row.started_at),
        completedAt:
          row.completed_at === null || row.completed_at === undefined
            ? null
            : Number(row.completed_at),
      };
    };

    return {
      profile,
      onlineStats: computeStats(onlineStatRows),
      practiceStats: computeStats(practiceStatRows),
      ongoingGames: ongoingRes.rows.map((r) => mapRow(r as unknown as Record<string, unknown>)),
      completedGames: completedRes.rows.map((r) => mapRow(r as unknown as Record<string, unknown>)),
    };
  }

  /**
   * Participant-scoped live match status lookup used by the "Game in Progress" Results page
   * to transition automatically to Completed once remaining human players conclude the match.
   */
  public async getMatchSummaryForPlayer(
    matchId: string,
    profilePlayerId: string
  ): Promise<GameHistoryEntry | null> {
    if (!UUID_OR_ID_REGEX.test(matchId)) return null;

    const res = await this.db.execute(
      `SELECT
        m.id AS match_id, m.mode, m.status, m.room_code, m.table_name, m.difficulty,
        m.player_count, m.donkey_seat_player_id, m.donkey_name, m.end_reason,
        m.tricks_played, m.standings_json, m.started_at, m.completed_at,
        mp.seat_player_id, mp.finish_order, mp.participation_status, mp.is_win, mp.is_loss
       FROM match_participants mp
       INNER JOIN matches m ON m.id = mp.match_id
       WHERE m.id = ? AND mp.profile_player_id = ?
       LIMIT 1`,
      [matchId, profilePlayerId]
    );
    const row = res.rows[0] as unknown as Record<string, unknown> | undefined;
    if (!row) return null;

    const status = String(row.status) as MatchStatus;
    const participationStatus = String(row.participation_status) as ParticipationStatus;
    const isWin = row.is_win === null || row.is_win === undefined ? null : Number(row.is_win);
    const isLoss = row.is_loss === null || row.is_loss === undefined ? null : Number(row.is_loss);

    return {
      matchId: String(row.match_id),
      mode: String(row.mode) === 'practice_bots' ? 'practice_bots' : 'online',
      status,
      roomCode: row.room_code ? String(row.room_code) : null,
      tableName: row.table_name ? String(row.table_name) : null,
      difficulty: (String(row.difficulty) as DifficultyMode) || 'easy',
      playerCount: Number(row.player_count),
      yourSeatPlayerId: String(row.seat_player_id),
      yourFinishOrder:
        row.finish_order === null || row.finish_order === undefined
          ? null
          : Number(row.finish_order),
      yourStatus: participationStatus,
      outcome: mapHistoryOutcome(status, participationStatus, isWin, isLoss),
      donkeyName: row.donkey_name ? String(row.donkey_name) : null,
      donkeySeatPlayerId: row.donkey_seat_player_id ? String(row.donkey_seat_player_id) : null,
      endReason: row.end_reason ? String(row.end_reason) : null,
      tricksPlayed: Number(row.tricks_played ?? 0),
      standings: parseStandingsJson(row.standings_json),
      startedAt: Number(row.started_at),
      completedAt:
        row.completed_at === null || row.completed_at === undefined
          ? null
          : Number(row.completed_at),
    };
  }
}
