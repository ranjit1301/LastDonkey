import crypto from 'node:crypto';
import type { InStatement } from '@libsql/client';
import type { DifficultyMode, GameState } from '../engine/index.ts';
import { getBotAvatarById, pickUniqueBotAvatar } from '../lib/botAvatars.ts';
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
  isGuest: boolean;
  authProvider: string | null;
  createdAt: number;
  updatedAt: number;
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

const RECOVERY_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const UUID_OR_ID_REGEX = /^[a-zA-Z0-9_-]{8,80}$/;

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

  constructor(db: LastDonkeyDb) {
    this.db = db;
  }

  /**
   * On server startup, transition any leftover 'ongoing' online matches from a prior
   * crashed or restarted server process into 'interrupted' without fabricating results
   * or mutating player win/loss statistics.
   */
  public async markInterruptedOngoingMatchesOnStartup(now = Date.now()): Promise<number> {
    const existing = await this.db.execute(
      `SELECT id FROM matches WHERE mode = 'online' AND status = 'ongoing'`
    );
    if (existing.rows.length === 0) return 0;

    await this.db.batchWrite([
      {
        sql: `UPDATE match_participants
              SET participation_status = CASE
                WHEN participation_status IN ('playing') THEN 'interrupted'
                ELSE participation_status
              END,
              is_win = NULL,
              is_loss = NULL
              WHERE match_id IN (SELECT id FROM matches WHERE mode = 'online' AND status = 'ongoing')`,
        args: [],
      },
      {
        sql: `UPDATE matches
              SET status = 'interrupted',
                  end_reason = COALESCE(end_reason, 'Match was interrupted by a server restart.'),
                  completed_at = ?,
                  updated_at = ?
              WHERE mode = 'online' AND status = 'ongoing'`,
        args: [now, now],
      },
    ]);

    return existing.rows.length;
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
      `SELECT id, secret_hash, nickname, avatar_id, is_guest, auth_provider, created_at, updated_at
       FROM players WHERE id = ?`,
      [playerId]
    );
    const row = res.rows[0];
    if (!row) return null;

    const expectedHash = String(row.secret_hash ?? '');
    const suppliedHash = sha256Hex(profileSecret);
    if (!safeHashEqual(expectedHash, suppliedHash)) {
      return null;
    }

    return {
      playerId: String(row.id),
      nickname: String(row.nickname),
      avatarId: String(row.avatar_id),
      isGuest: Number(row.is_guest) !== 0,
      authProvider: row.auth_provider ? String(row.auth_provider) : null,
      createdAt: Number(row.created_at),
      updatedAt: Number(row.updated_at),
    };
  }

  public async getProfileById(playerId: string): Promise<PlayerProfileSummary | null> {
    const res = await this.db.execute(
      `SELECT id, nickname, avatar_id, is_guest, auth_provider, created_at, updated_at
       FROM players WHERE id = ?`,
      [playerId]
    );
    const row = res.rows[0];
    if (!row) return null;

    return {
      playerId: String(row.id),
      nickname: String(row.nickname),
      avatarId: String(row.avatar_id),
      isGuest: Number(row.is_guest) !== 0,
      authProvider: row.auth_provider ? String(row.auth_provider) : null,
      createdAt: Number(row.created_at),
      updatedAt: Number(row.updated_at),
    };
  }

  public async updateProfile(
    playerId: string,
    updates: { nickname?: string; avatarId?: string }
  ): Promise<{ ok: true; profile: PlayerProfileSummary } | { ok: false; error: string }> {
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
      `SELECT id, nickname, avatar_id, is_guest, auth_provider, created_at, updated_at
       FROM players WHERE recovery_code_hash = ?`,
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

    return {
      ok: true,
      result: {
        profile: {
          playerId: String(row.id),
          nickname: String(row.nickname),
          avatarId: String(row.avatar_id),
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
    const statements: InStatement[] = [
      {
        sql: `INSERT INTO matches (
          id, mode, status, room_code, table_name, difficulty, player_count,
          donkey_seat_player_id, donkey_name, end_reason, tricks_played,
          standings_json, finish_groups_json, started_at, completed_at, updated_at
        ) VALUES (?, ?, 'ongoing', ?, ?, ?, ?, NULL, NULL, NULL, 0, ?, '[]', ?, NULL, ?)
        ON CONFLICT(id) DO NOTHING`,
        args: [
          input.matchId,
          input.mode,
          input.roomCode ?? null,
          input.tableName ?? null,
          input.difficulty,
          input.participants.length,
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
                  updated_at = ?
              WHERE id = ? AND status = 'ongoing'`,
        args: [
          JSON.stringify(standings),
          input.gameState.trickHistory.length,
          now,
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

    const statements: InStatement[] = [
      {
        sql: `INSERT INTO matches (
          id, mode, status, room_code, table_name, difficulty, player_count,
          donkey_seat_player_id, donkey_name, end_reason, tricks_played,
          standings_json, finish_groups_json, started_at, completed_at, updated_at
        ) VALUES (?, ?, 'completed', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          status = 'completed',
          donkey_seat_player_id = excluded.donkey_seat_player_id,
          donkey_name = excluded.donkey_name,
          end_reason = excluded.end_reason,
          tricks_played = excluded.tricks_played,
          standings_json = excluded.standings_json,
          finish_groups_json = excluded.finish_groups_json,
          completed_at = COALESCE(matches.completed_at, excluded.completed_at),
          updated_at = excluded.updated_at`,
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
        ],
      },
    ];

    for (const p of gs.players) {
      let status: ParticipationStatus;
      let isWin: number | null;
      let isLoss: number | null;
      let finishOrder: number | null = p.finishOrder;

      if (isFinalTwoForfeit && p.id === gs.donkeyPlayerId) {
        // Consistent final-two-player exit rule (2P–6P): exiting as one of the final 2 active players counts as a Donkey forfeit loss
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
                  updated_at = ?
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
    if (!Number.isInteger(input.playerCount) || input.playerCount < 2 || input.playerCount > 6) {
      return { ok: false, error: 'Invalid player count.' };
    }
    if (!Number.isInteger(input.tricksPlayed) || input.tricksPlayed < 0 || input.tricksPlayed > 500) {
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

    const sanitizedStandings: MatchStandingEntry[] = input.standings.slice(0, 6).map((s) => ({
      seatPlayerId: String(s.seatPlayerId ?? '').slice(0, 64),
      name: sanitizeNickname(s.name, 'Player'),
      type: s.type === 'bot' ? 'bot' : 'human',
      avatarId: getBotAvatarById(s.avatarId)?.id,
      avatarColor: typeof s.avatarColor === 'string' ? s.avatarColor.slice(0, 20) : undefined,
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
