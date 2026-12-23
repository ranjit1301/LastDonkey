import crypto from 'node:crypto';
import type { InStatement } from '@libsql/client';
import type { GameState } from '../engine/index.ts';
import {
  ALL_TIME_PERIOD_KEY,
  RANKING_POLICY,
  calculateMatchRankingAwards,
  compareLeaderboardRows,
  getDeckModeForPlayerCount,
  getMonthlyPeriodKey,
  getPeriodKeyForFilter,
  getWeeklyPeriodKey,
  isRankedPlayerCount,
  type DeckMode,
  type LeaderboardPeriod,
  type RankedParticipantOutcomeInput,
  type RankedPlayerCount,
  type RankingPolicyConfig,
} from '../lib/rankingConfig.ts';
import { buildCustomAvatarUrl } from '../lib/customAvatar.ts';
import type { LastDonkeyDb } from './db.ts';
import type { RoomVisibility } from './roomTypes.ts';

export interface RankedEligibilityEvaluation {
  isRanked: boolean;
  playerCountCategory: RankedPlayerCount | null;
  verifiedRegisteredCount: number;
  botCount: number;
  reason: string;
}

export interface LeaderboardEntry {
  rank: number;
  playerId: string;
  displayName: string;
  avatarId: string;
  customAvatarUrl?: string;
  gamesPlayed: number;
  safeFinishes: number;
  donkeyFinishes: number;
  safePercentage: number;
  donkeyPercentage: number;
  points: number;
}

export interface LeaderboardPageResponse {
  playerCount: RankedPlayerCount;
  deckMode: DeckMode;
  period: LeaderboardPeriod;
  periodKey: string;
  page: number;
  pageSize: number;
  totalPlayers: number;
  hasMore: boolean;
  entries: LeaderboardEntry[];
  viewerEntry: LeaderboardEntry | null;
}

export interface PostGameRankingSummary {
  matchId: string;
  status: 'ranked_awarded' | 'pending' | 'unranked' | 'guest_ineligible';
  playerCountCategory: RankedPlayerCount | null;
  deckMode?: DeckMode;
  reason?: string;
  finalPositionLabel?: string;
  finishRank?: number | null;
  isSafe?: boolean;
  isDonkey?: boolean;
  isAbandonmentPenalty?: boolean;
  pointsBefore?: number;
  pointsDelta?: number;
  pointsAfter?: number;
  previousRank?: number | null;
  updatedRank?: number | null;
  rankDelta?: number | null; // Positive means moved up (e.g., #10 -> #7 = +3)
  collusionFlagged?: boolean;
}

export interface ProcessRankedMatchInput {
  matchId: string;
  visibility: RoomVisibility;
  isRankedMatch: boolean;
  rankedPlayerCount: number;
  rankedReason: string;
  gameState: GameState;
  participantProfiles: ReadonlyMap<string, string>; // seatPlayerId -> profilePlayerId
  verifiedRegisteredProfileIds: ReadonlySet<string>;
  abandonedSeatIds?: ReadonlySet<string>;
  completedAt?: number;
}

export class LeaderboardService {
  private readonly db: LastDonkeyDb;
  private readonly policy: RankingPolicyConfig;
  private readonly inFlightMatches = new Map<string, Promise<Map<string, PostGameRankingSummary>>>();

  constructor(db: LastDonkeyDb, policy: RankingPolicyConfig = RANKING_POLICY) {
    this.db = db;
    this.policy = policy;
  }

  /**
   * Server-authoritative check run at match start (and used for public room/lobby badges).
   */
  evaluateEligibility(params: {
    visibility: RoomVisibility;
    mode: 'online' | 'practice_bots' | 'pass_and_play';
    totalStartingSeats: number;
    verifiedRegisteredCount: number;
    botCount: number;
  }): RankedEligibilityEvaluation {
    const { visibility, mode, totalStartingSeats, verifiedRegisteredCount, botCount } = params;

    if (mode !== 'online') {
      return {
        isRanked: false,
        playerCountCategory: null,
        verifiedRegisteredCount,
        botCount,
        reason: mode === 'practice_bots' ? 'Practice vs Bots games are unranked.' : 'Pass & Play games are unranked.',
      };
    }

    if (visibility !== 'public') {
      return {
        isRanked: false,
        playerCountCategory: null,
        verifiedRegisteredCount,
        botCount,
        reason: 'Private rooms are unranked.',
      };
    }

    if (!isRankedPlayerCount(totalStartingSeats)) {
      return {
        isRanked: false,
        playerCountCategory: null,
        verifiedRegisteredCount,
        botCount,
        reason: 'Only 2 to 12 player public tables are eligible for ranked play.',
      };
    }

    if (!this.policy.allowBotsAtRankedStart && botCount > 0) {
      return {
        isRanked: false,
        playerCountCategory: totalStartingSeats,
        verifiedRegisteredCount,
        botCount,
        reason: 'Public games with bot-filled seats at match start are unranked.',
      };
    }

    if (verifiedRegisteredCount < this.policy.minRegisteredPlayersForRanked) {
      return {
        isRanked: false,
        playerCountCategory: totalStartingSeats,
        verifiedRegisteredCount,
        botCount,
        reason: `Ranked public games require at least ${this.policy.minRegisteredPlayersForRanked} verified registered players.`,
      };
    }

    return {
      isRanked: true,
      playerCountCategory: totalStartingSeats,
      verifiedRegisteredCount,
      botCount,
      reason: `Ranked ${totalStartingSeats}P public match`,
    };
  }

  private async computeRankedRows(
    playerCount: RankedPlayerCount,
    period: LeaderboardPeriod,
    periodKey: string
  ): Promise<LeaderboardEntry[]> {
    // Strictly select ONLY public display fields — NEVER email, phone, password_hash, or secrets!
    const res = await this.db.execute(
      `SELECT
         ls.player_id,
         p.nickname,
         p.avatar_id,
         CASE WHEN p.custom_avatar_url IS NOT NULL AND length(p.custom_avatar_url) > 0 THEN 1 ELSE 0 END AS has_custom_avatar,
         p.custom_avatar_updated_at,
         ls.points,
         ls.games_played,
         ls.safe_finishes,
         ls.donkey_finishes,
         ls.updated_at
       FROM leaderboard_stats ls
       JOIN players p ON p.id = ls.player_id
       WHERE ls.player_count_category = ?
         AND ls.period_type = ?
         AND ls.period_key = ?
         AND p.deleted_at IS NULL
         AND p.is_guest = 0
         AND p.account_status = 'verified'`,
      [playerCount, period, periodKey]
    );

    const rows = res.rows.map((r) => {
      const row = r as Record<string, unknown>;
      const playerId = String(row.player_id);
      const hasCustom = Number(row.has_custom_avatar) === 1;
      const customUpdatedAt = row.custom_avatar_updated_at
        ? Number(row.custom_avatar_updated_at)
        : null;
      return {
        playerId,
        displayName: String(row.nickname),
        avatarId: String(row.avatar_id),
        customAvatarUrl: hasCustom ? buildCustomAvatarUrl(playerId, customUpdatedAt) : undefined,
        points: Number(row.points ?? 0),
        gamesPlayed: Number(row.games_played ?? 0),
        safeFinishes: Number(row.safe_finishes ?? 0),
        donkeyFinishes: Number(row.donkey_finishes ?? 0),
        updatedAt: Number(row.updated_at ?? 0),
      };
    });

    rows.sort(compareLeaderboardRows);

    return rows.map((row, idx) => ({
      rank: idx + 1,
      playerId: row.playerId,
      displayName: row.displayName,
      avatarId: row.avatarId,
      ...(row.customAvatarUrl ? { customAvatarUrl: row.customAvatarUrl } : {}),
      gamesPlayed: row.gamesPlayed,
      safeFinishes: row.safeFinishes,
      donkeyFinishes: row.donkeyFinishes,
      safePercentage:
        row.gamesPlayed > 0 ? Math.round((row.safeFinishes / row.gamesPlayed) * 1000) / 10 : 0,
      donkeyPercentage:
        row.gamesPlayed > 0 ? Math.round((row.donkeyFinishes / row.gamesPlayed) * 1000) / 10 : 0,
      points: row.points,
    }));
  }

  async getLeaderboard(params: {
    playerCount: RankedPlayerCount;
    period: LeaderboardPeriod;
    page?: number;
    pageSize?: number;
    viewerPlayerId?: string | null;
    nowMs?: number;
  }): Promise<LeaderboardPageResponse> {
    const page = Math.max(1, Math.floor(params.page ?? 1));
    const pageSize = Math.max(1, Math.min(100, Math.floor(params.pageSize ?? 25)));
    const periodKey = getPeriodKeyForFilter(params.period, params.nowMs ?? Date.now());
    const allRanked = await this.computeRankedRows(params.playerCount, params.period, periodKey);

    const start = (page - 1) * pageSize;
    const entries = allRanked.slice(start, start + pageSize);
    const viewerEntry = params.viewerPlayerId
      ? allRanked.find((e) => e.playerId === params.viewerPlayerId) ?? null
      : null;

    return {
      playerCount: params.playerCount,
      deckMode: getDeckModeForPlayerCount(params.playerCount),
      period: params.period,
      periodKey,
      page,
      pageSize,
      totalPlayers: allRanked.length,
      hasMore: start + entries.length < allRanked.length,
      entries,
      viewerEntry,
    };
  }

  private async detectSuspiciousRepeatedPair(
    profileIds: readonly string[],
    nowMs: number
  ): Promise<boolean> {
    if (profileIds.length < 2) return false;
    const sinceMs = nowMs - this.policy.collusionWindowMs;

    for (let i = 0; i < profileIds.length; i += 1) {
      for (let j = i + 1; j < profileIds.length; j += 1) {
        const res = await this.db.execute(
          `SELECT COUNT(DISTINCT a.match_id) AS pair_matches
           FROM ranking_point_transactions a
           JOIN ranking_point_transactions b
             ON a.match_id = b.match_id
           WHERE a.player_id = ?
             AND b.player_id = ?
             AND a.created_at >= ?`,
          [profileIds[i], profileIds[j], sinceMs]
        );
        const count = Number((res.rows[0] as Record<string, unknown> | undefined)?.pair_matches ?? 0);
        if (count >= this.policy.maxRankedMatchesPerPairInWindow) {
          return true;
        }
      }
    }
    return false;
  }

  /**
   * Processes and records ranking points for a server-validated completed match.
   * Strictly idempotent (serialized in-process + UNIQUE(match_id, player_id) in DB).
   */
  async processRankedMatchCompletion(
    input: ProcessRankedMatchInput
  ): Promise<Map<string, PostGameRankingSummary>> {
    const existingPromise = this.inFlightMatches.get(input.matchId);
    if (existingPromise) return existingPromise;

    const work = this.processRankedMatchCompletionInternal(input).finally(() => {
      this.inFlightMatches.delete(input.matchId);
    });
    this.inFlightMatches.set(input.matchId, work);
    return work;
  }

  private async processRankedMatchCompletionInternal(
    input: ProcessRankedMatchInput
  ): Promise<Map<string, PostGameRankingSummary>> {
    const summaries = new Map<string, PostGameRankingSummary>();
    const now = input.completedAt ?? Date.now();

    // Validate match finished legitimately on server
    if (input.gameState.phase !== 'finished') {
      return summaries;
    }

    if (!input.isRankedMatch || !isRankedPlayerCount(input.rankedPlayerCount)) {
      await this.db.execute(
        `UPDATE matches
         SET visibility = COALESCE(visibility, ?),
             is_ranked = 0,
             ranked_reason = COALESCE(ranked_reason, ?)
         WHERE id = ?`,
        [input.visibility, input.rankedReason, input.matchId]
      );
      return summaries;
    }

    // Check if already processed (idempotency guard against duplicate submissions / retries)
    const alreadyRes = await this.db.execute(
      `SELECT * FROM ranking_point_transactions WHERE match_id = ?`,
      [input.matchId]
    );
    if (alreadyRes.rows.length > 0) {
      for (const r of alreadyRes.rows) {
        const row = r as Record<string, unknown>;
        const playerId = String(row.player_id);
        const prevRank = row.rank_before_all_time !== null ? Number(row.rank_before_all_time) : null;
        const nextRank = row.rank_after_all_time !== null ? Number(row.rank_after_all_time) : null;
        const category = Number(row.player_count_category) as RankedPlayerCount;
        summaries.set(playerId, {
          matchId: input.matchId,
          status: 'ranked_awarded',
          playerCountCategory: category,
          deckMode: getDeckModeForPlayerCount(category),
          finalPositionLabel: String(row.finish_label),
          finishRank: row.finish_rank !== null ? Number(row.finish_rank) : null,
          isSafe: Number(row.is_safe) === 1,
          isDonkey: Number(row.is_donkey) === 1,
          isAbandonmentPenalty: Number(row.is_abandonment_penalty) === 1,
          pointsBefore: Number(row.points_before_all_time),
          pointsDelta: Number(row.points_delta),
          pointsAfter: Number(row.points_after_all_time),
          previousRank: prevRank,
          updatedRank: nextRank,
          rankDelta: prevRank !== null && nextRank !== null ? prevRank - nextRank : null,
          collusionFlagged: Number(row.collusion_flagged) === 1,
        });
      }
      return summaries;
    }

    const category = input.rankedPlayerCount;
    const weeklyKey = getWeeklyPeriodKey(now);
    const monthlyKey = getMonthlyPeriodKey(now);

    // Build authoritative participant outcomes from server GameState
    const outcomes: RankedParticipantOutcomeInput[] = input.gameState.players.map((p) => {
      const profileId = input.participantProfiles.get(p.id) ?? null;
      const isVerifiedRegistered = Boolean(
        profileId && input.verifiedRegisteredProfileIds.has(profileId)
      );
      const isDonkey = input.gameState.donkeyPlayerId === p.id;
      const removedForAbandonment =
        Boolean(p.removed) || Boolean(input.abandonedSeatIds?.has(p.id));

      return {
        seatPlayerId: p.id,
        profilePlayerId: profileId,
        isVerifiedRegistered,
        isBot: p.type === 'bot',
        finishOrder: p.finishOrder,
        isDonkey,
        removedForAbandonment,
      };
    });

    const awards = calculateMatchRankingAwards({
      playerCountCategory: category,
      participants: outcomes,
      policy: this.policy,
    });

    if (awards.length === 0) {
      return summaries;
    }

    // Anti-collusion guard: check repeated identical opponent pairings over rolling window
    const collusionFlagged = await this.detectSuspiciousRepeatedPair(
      awards.map((a) => a.profilePlayerId),
      now
    );

    // Snapshot pre-match All-Time leaderboard ranks & points
    const preRows = await this.computeRankedRows(category, 'all_time', ALL_TIME_PERIOD_KEY);
    const preByPlayer = new Map(preRows.map((entry) => [entry.playerId, entry]));

    const statements: InStatement[] = [];
    const appliedAwards: Array<{
      award: (typeof awards)[number];
      pointsBefore: number;
      pointsAfter: number;
      prevRank: number | null;
      txId: string;
    }> = [];

    for (const award of awards) {
      const pre = preByPlayer.get(award.profilePlayerId);
      const pointsBefore = pre?.points ?? 0;
      const effectiveDelta = collusionFlagged ? 0 : award.pointsDelta;
      const pointsAfter = pointsBefore + effectiveDelta;
      const prevRank = pre?.rank ?? null;
      const txId = `rtx_${crypto.randomBytes(12).toString('hex')}`;

      appliedAwards.push({
        award: { ...award, pointsDelta: effectiveDelta },
        pointsBefore,
        pointsAfter,
        prevRank,
        txId,
      });

      statements.push({
        sql: `INSERT INTO ranking_point_transactions (
                id, match_id, player_id, player_count_category, finish_rank, finish_label,
                is_safe, is_donkey, is_abandonment_penalty, points_delta,
                points_before_all_time, points_after_all_time,
                rank_before_all_time, rank_after_all_time,
                weekly_period_key, monthly_period_key, collusion_flagged, created_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?)`,
        args: [
          txId,
          input.matchId,
          award.profilePlayerId,
          category,
          award.finishRank,
          award.finishLabel,
          award.isSafe ? 1 : 0,
          award.isDonkey ? 1 : 0,
          award.isAbandonmentPenalty ? 1 : 0,
          effectiveDelta,
          pointsBefore,
          pointsAfter,
          prevRank,
          weeklyKey,
          monthlyKey,
          collusionFlagged ? 1 : 0,
          now,
        ],
      });

      const periodSpecs: Array<{ type: LeaderboardPeriod; key: string }> = [
        { type: 'weekly', key: weeklyKey },
        { type: 'monthly', key: monthlyKey },
        { type: 'all_time', key: ALL_TIME_PERIOD_KEY },
      ];

      for (const spec of periodSpecs) {
        statements.push({
          sql: `INSERT INTO leaderboard_stats (
                  player_id, player_count_category, period_type, period_key,
                  points, games_played, safe_finishes, donkey_finishes, abandonment_penalties, updated_at
                ) VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?, ?)
                ON CONFLICT(player_id, player_count_category, period_type, period_key) DO UPDATE SET
                  points = leaderboard_stats.points + excluded.points,
                  games_played = leaderboard_stats.games_played + 1,
                  safe_finishes = leaderboard_stats.safe_finishes + excluded.safe_finishes,
                  donkey_finishes = leaderboard_stats.donkey_finishes + excluded.donkey_finishes,
                  abandonment_penalties = leaderboard_stats.abandonment_penalties + excluded.abandonment_penalties,
                  updated_at = excluded.updated_at`,
          args: [
            award.profilePlayerId,
            category,
            spec.type,
            spec.key,
            effectiveDelta,
            award.isSafe ? 1 : 0,
            award.isDonkey ? 1 : 0,
            award.isAbandonmentPenalty ? 1 : 0,
            now,
          ],
        });
      }
    }

    statements.push({
      sql: `UPDATE matches
            SET visibility = ?,
                is_ranked = 1,
                ranked_player_count = ?,
                ranked_reason = ?,
                ranking_processed_at = ?
            WHERE id = ?`,
      args: [input.visibility, category, input.rankedReason, now, input.matchId],
    });

    try {
      await this.db.batchWrite(statements);
    } catch (err) {
      // Handle rare concurrent duplicate match insert cleanly by reading committed ledger
      const msg = err instanceof Error ? err.message : String(err ?? '');
      if (msg.toUpperCase().includes('UNIQUE')) {
        return this.processRankedMatchCompletionInternal(input);
      }
      throw err;
    }

    // Compute updated post-match ranks & persist `rank_after_all_time` onto ledger rows
    const postRows = await this.computeRankedRows(category, 'all_time', ALL_TIME_PERIOD_KEY);
    const postByPlayer = new Map(postRows.map((entry) => [entry.playerId, entry]));

    const rankUpdates: InStatement[] = [];
    for (const item of appliedAwards) {
      const updatedRank = postByPlayer.get(item.award.profilePlayerId)?.rank ?? null;
      rankUpdates.push({
        sql: `UPDATE ranking_point_transactions SET rank_after_all_time = ? WHERE id = ?`,
        args: [updatedRank, item.txId],
      });
      summaries.set(item.award.profilePlayerId, {
        matchId: input.matchId,
        status: 'ranked_awarded',
        playerCountCategory: category,
        deckMode: getDeckModeForPlayerCount(category),
        finalPositionLabel: item.award.finishLabel,
        finishRank: item.award.finishRank,
        isSafe: item.award.isSafe,
        isDonkey: item.award.isDonkey,
        isAbandonmentPenalty: item.award.isAbandonmentPenalty,
        pointsBefore: item.pointsBefore,
        pointsDelta: item.award.pointsDelta,
        pointsAfter: item.pointsAfter,
        previousRank: item.prevRank,
        updatedRank,
        rankDelta:
          item.prevRank !== null && updatedRank !== null ? item.prevRank - updatedRank : null,
        collusionFlagged,
      });
    }

    if (rankUpdates.length > 0) {
      await this.db.batchWrite(rankUpdates);
    }

    return summaries;
  }

  async getMatchRankingSummaryForPlayer(
    matchId: string,
    playerId: string,
    isVerifiedRegistered: boolean
  ): Promise<PostGameRankingSummary> {
    const txRes = await this.db.execute(
      `SELECT * FROM ranking_point_transactions WHERE match_id = ? AND player_id = ? LIMIT 1`,
      [matchId, playerId]
    );
    if (txRes.rows.length > 0) {
      const row = txRes.rows[0] as Record<string, unknown>;
      const prevRank = row.rank_before_all_time !== null ? Number(row.rank_before_all_time) : null;
      const nextRank = row.rank_after_all_time !== null ? Number(row.rank_after_all_time) : null;
      const cat = Number(row.player_count_category) as RankedPlayerCount;
      return {
        matchId,
        status: 'ranked_awarded',
        playerCountCategory: cat,
        deckMode: getDeckModeForPlayerCount(cat),
        finalPositionLabel: String(row.finish_label),
        finishRank: row.finish_rank !== null ? Number(row.finish_rank) : null,
        isSafe: Number(row.is_safe) === 1,
        isDonkey: Number(row.is_donkey) === 1,
        isAbandonmentPenalty: Number(row.is_abandonment_penalty) === 1,
        pointsBefore: Number(row.points_before_all_time),
        pointsDelta: Number(row.points_delta),
        pointsAfter: Number(row.points_after_all_time),
        previousRank: prevRank,
        updatedRank: nextRank,
        rankDelta: prevRank !== null && nextRank !== null ? prevRank - nextRank : null,
        collusionFlagged: Number(row.collusion_flagged) === 1,
      };
    }

    const matchRes = await this.db.execute(
      `SELECT mode, status, visibility, is_ranked, ranked_player_count, ranked_reason, ranking_processed_at
       FROM matches WHERE id = ? LIMIT 1`,
      [matchId]
    );
    if (matchRes.rows.length === 0) {
      return {
        matchId,
        status: 'unranked',
        playerCountCategory: null,
        reason: 'This match does not affect competitive leaderboard rankings.',
      };
    }

    const match = matchRes.rows[0] as Record<string, unknown>;
    const isRanked = Number(match.is_ranked ?? 0) === 1;
    const matchStatus = String(match.status ?? '');
    const cat =
      match.ranked_player_count !== null && isRankedPlayerCount(Number(match.ranked_player_count))
        ? (Number(match.ranked_player_count) as RankedPlayerCount)
        : null;

    if (!isRanked) {
      return {
        matchId,
        status: 'unranked',
        playerCountCategory: cat,
        reason:
          match.ranked_reason
            ? String(match.ranked_reason)
            : 'Unranked match — does not affect competitive leaderboard rankings.',
      };
    }

    if (!isVerifiedRegistered) {
      return {
        matchId,
        status: 'guest_ineligible',
        playerCountCategory: cat,
        reason:
          'Guest players cannot earn ranking points. Create and verify a profile to compete on global leaderboards.',
      };
    }

    if (matchStatus === 'completed' && !match.ranking_processed_at) {
      return {
        matchId,
        status: 'pending',
        playerCountCategory: cat,
        reason: 'Finalizing ranking points...',
      };
    }

    return {
      matchId,
      status: 'unranked',
      playerCountCategory: cat,
      reason: 'This match did not complete as an eligible ranked game.',
    };
  }
}
