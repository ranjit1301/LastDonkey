import React, { useEffect, useState } from 'react';
import {
  Bot,
  Check,
  Clock,
  Crown,
  Home,
  Info,
  Loader2,
  LogOut,
  Minus,
  Play,
  RefreshCw,
  RotateCcw,
  TrendingDown,
  TrendingUp,
  Trophy,
  User,
  UserMinus,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { PlayerAvatar } from '../components/BotAvatar';
import { ConfettiBurst } from '../components/CelebrationEffects';
import { ConnectionBanner } from '../components/ConnectionBanner';
import { DonkeyEmblem } from '../components/DonkeyEmblem';
import { MakeHostConfirmModal } from '../components/MakeHostConfirmModal';
import { PlayingCard } from '../components/PlayingCard';
import {
  MechanicalCounter,
  SkeuoPanel,
  TactileProgressBar,
} from '../components/SkeuoUI';
import { TrickHistorySection } from '../components/TrickHistorySection';
import { DIFFICULTY_META, sortHand, type GameState } from '../engine';
import { shouldPlayGameAnimations } from '../lib/gameAnimations';
import { shouldUseCompactResultsHand } from '../lib/handLayout';
import type { ConnectionStatusInfo } from '../lib/multiplayerClient';
import { fetchMatchRankingSummary, fetchMatchStatus } from '../lib/profileClient';
import type { PostGameRankingSummary } from '../server/leaderboardService';
import type { GameHistoryEntry } from '../server/profileStore';
import type {
  ClientGameStateView,
  ClientRoomState,
  FinishedGameSnapshot,
  RoomSeat,
} from '../server/roomTypes';

interface GameResultsScreenProps {
  gameState: GameState | ClientGameStateView | null;
  onlineRoom?: ClientRoomState | null;
  departedSafeSnapshot?: FinishedGameSnapshot | null;
  practiceEndedEarly?: boolean;
  animationsEnabled?: boolean;
  onLocalPlayAgain?: () => void;
  onBackToLobby?: () => void;
  onMainMenu: () => void;
  onViewProfile?: () => void;
  onOpenLeaderboard?: () => void;
  // Online rematch, temporary Home navigation & host-only room management actions
  onOnlineNavigateHome?: () => void;
  onOnlineLeaveRoomPermanently?: () => void;
  onOnlineRequestRematch?: () => void;
  onOnlineRespondRematch?: (accept: boolean) => void;
  onOnlineStartRematch?: () => void;
  onOnlineTransferHost?: (targetPlayerId: string) => void;
  onOnlineRemoveSeat?: (targetPlayerId: string) => void;
  onOnlineReplaceSeatWithBot?: (targetPlayerId: string) => void;
  onOnlineAddBot?: () => void;
  onOnlineUpdateCapacity?: (capacity: number) => void;
  connectionInfo?: ConnectionStatusInfo;
  onRetryReconnect?: () => void;
}

const PostGameRankingCard: React.FC<{
  isOnline: boolean;
  summary: PostGameRankingSummary | null;
  loading: boolean;
  localReason?: string;
  onViewProfile?: () => void;
  onOpenLeaderboard?: () => void;
}> = ({ isOnline, summary, loading, localReason, onViewProfile, onOpenLeaderboard }) => {
  if (!isOnline) {
    return (
      <div
        data-testid="post-game-ranking-summary"
        data-ranking-status="unranked"
        className="rounded-2xl skeuo-card-inset px-4 py-2.5 flex items-center gap-2.5 text-xs text-[#635648] dark:text-[#9AA7BD]"
      >
        <Info className="w-4 h-4 text-[#8C7D6B] dark:text-[#7E8CA4] shrink-0" aria-hidden="true" />
        <span>
          <strong className="text-[#3A3025] dark:text-[#DCE6F5]">Unranked Match</strong> ·{' '}
          {localReason || 'Practice vs Bots and Pass & Play games do not affect global leaderboard rankings.'}
        </span>
      </div>
    );
  }

  if (loading && !summary) {
    return (
      <div
        data-testid="post-game-ranking-summary"
        data-ranking-status="pending"
        className="rounded-2xl skeuo-card-inset px-4 py-3 flex items-center gap-2.5 text-xs text-[#635648] dark:text-[#9AA7BD]"
      >
        <Loader2 className="w-4 h-4 animate-spin text-[#A97822] dark:text-[#FBBF24] shrink-0" aria-hidden="true" />
        <span>Calculating competitive ranking update...</span>
      </div>
    );
  }

  if (!summary) {
    return null;
  }

  if (summary.status === 'pending') {
    return (
      <div
        data-testid="post-game-ranking-summary"
        data-ranking-status="pending"
        className="rounded-2xl skeuo-card-inset px-4 py-3 flex items-center gap-2.5 text-xs text-[#635648] dark:text-[#9AA7BD]"
      >
        <Loader2 className="w-4 h-4 animate-spin text-[#A97822] dark:text-[#FBBF24] shrink-0" aria-hidden="true" />
        <span>Finalizing server-verified ranking points...</span>
      </div>
    );
  }

  if (summary.status === 'guest_ineligible') {
    return (
      <div
        data-testid="post-game-ranking-summary"
        data-ranking-status="guest_ineligible"
        className="rounded-2xl skeuo-card-inset px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs text-[#5E5143] dark:text-[#A4B2C7]"
      >
        <div className="flex items-start gap-2.5">
          <Trophy className="w-4 h-4 text-[#A97822] dark:text-[#FBBF24] shrink-0 mt-0.5" aria-hidden="true" />
          <span>
            <strong className="text-[#282119] dark:text-[#F4F6FA]">Guest Match (Unranked for You)</strong> ·{' '}
            {summary.reason ||
              'Guest players can join any table, but only verified registered accounts earn leaderboard points.'}
          </span>
        </div>
        {onViewProfile && (
          <button
            type="button"
            onClick={onViewProfile}
            className="self-start sm:self-center shrink-0 min-h-[34px] px-3 py-1 rounded-xl skeuo-btn-emerald text-[11px] font-bold cursor-pointer"
          >
            Sign In
          </button>
        )}
      </div>
    );
  }

  if (summary.status === 'unranked') {
    return (
      <div
        data-testid="post-game-ranking-summary"
        data-ranking-status="unranked"
        className="rounded-2xl skeuo-card-inset px-4 py-2.5 flex items-center gap-2.5 text-xs text-[#635648] dark:text-[#9AA7BD]"
      >
        <Info className="w-4 h-4 text-[#8C7D6B] dark:text-[#7E8CA4] shrink-0" aria-hidden="true" />
        <span>
          <strong className="text-[#3A3025] dark:text-[#DCE6F5]">Unranked Match</strong> ·{' '}
          {summary.reason || 'This match did not affect global leaderboard rankings.'}
        </span>
      </div>
    );
  }

  const delta = summary.pointsDelta ?? 0;
  const deltaText = delta > 0 ? `+${delta}` : `${delta}`;
  const deltaClass =
    delta > 0
      ? 'text-[#15623A] dark:text-[#4ADE80]'
      : delta < 0
        ? 'text-[#B52F21] dark:text-[#FCA5A5]'
        : 'text-[#635648] dark:text-[#9AA7BD]';

  const prevRank = summary.previousRank;
  const nextRank = summary.updatedRank;
  const rankDelta = summary.rankDelta;

  return (
    <SkeuoPanel
      screws
      data-testid="post-game-ranking-summary"
      data-ranking-status="ranked_awarded"
      className="p-4 sm:p-5 space-y-3.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <span className="w-9 h-9 rounded-full skeuo-btn-brass inline-flex items-center justify-center shrink-0">
            <Trophy className="w-4 h-4 text-[#3A2706]" aria-hidden="true" />
          </span>
          <div>
            <h2 className="font-display text-base sm:text-lg font-bold text-[#282119] dark:text-[#F4F6FA] leading-tight">
              Competitive Ranking Update
            </h2>
            <p className="text-[11px] font-semibold text-[#6E6051] dark:text-[#9AA7BD]">
              {summary.playerCountCategory
                ? `${summary.playerCountCategory}P ${summary.playerCountCategory >= 7 ? 'Double Deck' : 'Single Deck'} Ranked`
                : 'Public Ranked'}{' '}
              · All Time Standing
            </p>
          </div>
        </div>

        {onOpenLeaderboard && (
          <button
            type="button"
            onClick={onOpenLeaderboard}
            className="min-h-[36px] px-3.5 py-1 rounded-xl skeuo-btn-ivory text-xs font-bold text-[#1B4930] dark:text-[#6EE7B7] inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Trophy className="w-3.5 h-3.5" aria-hidden="true" />
            Leaderboard
          </button>
        )}
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        <div className="rounded-xl skeuo-card-inset px-3 py-2.5 text-center">
          <div className="text-[10px] font-bold uppercase tracking-wider text-[#6E6051] dark:text-[#9AA7BD]">
            Final Position
          </div>
          <div className="mt-1 font-display text-sm sm:text-base font-bold text-[#282119] dark:text-[#F4F6FA] truncate">
            {summary.finalPositionLabel || (summary.isDonkey ? 'Last Donkey' : 'Safe')}
          </div>
        </div>

        <div className="rounded-xl skeuo-card-inset px-3 py-2.5 text-center">
          <div className="text-[10px] font-bold uppercase tracking-wider text-[#6E6051] dark:text-[#9AA7BD]">
            Previous Pts
          </div>
          <div className="mt-1 font-mono text-base font-bold text-[#4A3E32] dark:text-[#CBD5E1] tabular-nums">
            {summary.pointsBefore ?? 0}
          </div>
        </div>

        <div className="rounded-xl skeuo-card-inset px-3 py-2.5 text-center">
          <div className="text-[10px] font-bold uppercase tracking-wider text-[#6E6051] dark:text-[#9AA7BD]">
            Points Change
          </div>
          <div
            data-testid="ranking-points-delta"
            className={`mt-1 font-mono text-base font-extrabold tabular-nums ${deltaClass}`}
          >
            {deltaText}
          </div>
        </div>

        <div className="rounded-xl skeuo-card-inset px-3 py-2.5 text-center">
          <div className="text-[10px] font-bold uppercase tracking-wider text-[#6E6051] dark:text-[#9AA7BD]">
            Updated Pts
          </div>
          <div
            data-testid="ranking-points-after"
            className="mt-1 font-mono text-base font-extrabold text-[#1B4930] dark:text-[#F4F6FA] tabular-nums"
          >
            {summary.pointsAfter ?? 0}
          </div>
        </div>
      </div>

      {/* Rank Movement Row */}
      <div className="rounded-xl skeuo-recessed px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2 font-semibold text-[#4A3E32] dark:text-[#DCE6F5] tabular-nums">
          <span className="text-[#6E6051] dark:text-[#9AA7BD]">Leaderboard Rank:</span>
          <span>{prevRank ? `#${prevRank}` : 'Unranked'}</span>
          <span aria-hidden="true" className="text-[#9B8C79] dark:text-[#64748B]">→</span>
          <span className="font-mono font-extrabold text-[#1B4930] dark:text-[#F4F6FA]">
            {nextRank ? `#${nextRank}` : '—'}
          </span>
        </div>

        <div className="inline-flex items-center gap-1 font-bold tabular-nums">
          {rankDelta !== null && rankDelta !== undefined && rankDelta > 0 ? (
            <span className="inline-flex items-center gap-1 text-[#15623A] dark:text-[#4ADE80]">
              <TrendingUp className="w-3.5 h-3.5" aria-hidden="true" />
              Moved up {rankDelta}
            </span>
          ) : rankDelta !== null && rankDelta !== undefined && rankDelta < 0 ? (
            <span className="inline-flex items-center gap-1 text-[#B52F21] dark:text-[#FCA5A5]">
              <TrendingDown className="w-3.5 h-3.5" aria-hidden="true" />
              Dropped {Math.abs(rankDelta)}
            </span>
          ) : prevRank === null && nextRank ? (
            <span className="inline-flex items-center gap-1 text-[#15623A] dark:text-[#4ADE80]">
              <TrendingUp className="w-3.5 h-3.5" aria-hidden="true" />
              Ranked #{nextRank}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 text-[#6E6051] dark:text-[#9AA7BD]">
              <Minus className="w-3.5 h-3.5" aria-hidden="true" />
              No change
            </span>
          )}
        </div>
      </div>

      {summary.isAbandonmentPenalty && (
        <p className="text-[11px] font-medium text-[#96281B] dark:text-[#FCA5A5]">
          Abandonment penalty applied due to repeated missed turns or match forfeit.
        </p>
      )}
    </SkeuoPanel>
  );
};

const RankMedal: React.FC<{ rank: number | 'last' | 'lost' | 'dash' }> = ({ rank }) => {
  if (rank === 1) {
    return (
      <span
        className="w-8 h-8 rounded-full inline-flex items-center justify-center font-mono text-xs font-extrabold text-[#3E2A06] shrink-0 tabular-nums"
        style={{
          background: 'radial-gradient(circle at 32% 28%, #F8E39A 0%, #CFA349 62%, #A67B26 100%)',
          border: '1px solid #966E21',
          boxShadow: 'inset 0 1px 1px rgba(255,255,255,0.75), 0 2px 5px rgba(58,41,14,0.22)',
        }}
      >
        #1
      </span>
    );
  }
  if (rank === 2) {
    return (
      <span
        className="w-8 h-8 rounded-full inline-flex items-center justify-center font-mono text-xs font-extrabold text-[#2B2620] shrink-0 tabular-nums"
        style={{
          background: 'radial-gradient(circle at 32% 28%, #FCFBF8 0%, #D9D2C4 62%, #B2A998 100%)',
          border: '1px solid #9E9584',
          boxShadow: 'inset 0 1px 1px rgba(255,255,255,0.85), 0 2px 5px rgba(42,32,18,0.18)',
        }}
      >
        #2
      </span>
    );
  }
  if (rank === 3) {
    return (
      <span
        className="w-8 h-8 rounded-full inline-flex items-center justify-center font-mono text-xs font-extrabold text-[#3B1E0D] shrink-0 tabular-nums"
        style={{
          background: 'radial-gradient(circle at 32% 28%, #ECC09B 0%, #BD7B4C 64%, #91552B 100%)',
          border: '1px solid #7E4822',
          boxShadow: 'inset 0 1px 1px rgba(255,255,255,0.6), 0 2px 5px rgba(58,31,14,0.22)',
        }}
      >
        #3
      </span>
    );
  }
  if (rank === 'last' || rank === 'lost') {
    return (
      <span
        className="w-9 h-8 rounded-full inline-flex items-center justify-center font-mono text-[11px] font-extrabold text-white shrink-0"
        style={{
          background: 'linear-gradient(180deg, #CF4A3B 0%, #9E2619 100%)',
          border: '1px solid #7F1D13',
          boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.3), 0 2px 5px rgba(96,20,12,0.25)',
        }}
      >
        {rank === 'lost' ? 'Lost' : 'Last'}
      </span>
    );
  }
  if (rank === 'dash') {
    return (
      <span className="w-8 h-8 rounded-full inline-flex items-center justify-center font-mono text-xs font-bold text-[#7A6B5C] dark:text-[#9AA5B8] skeuo-recessed shrink-0">
        —
      </span>
    );
  }
  return (
    <span className="w-8 h-8 rounded-full inline-flex items-center justify-center font-mono text-xs font-bold text-[#2F4F3B] dark:text-[#6EE7B7] skeuo-card-inset shrink-0 tabular-nums">
      #{rank}
    </span>
  );
};

export const GameResultsScreen: React.FC<GameResultsScreenProps> = ({
  gameState,
  onlineRoom,
  departedSafeSnapshot = null,
  practiceEndedEarly = false,
  animationsEnabled = true,
  onLocalPlayAgain,
  onBackToLobby,
  onMainMenu,
  onViewProfile,
  onOpenLeaderboard,
  onOnlineNavigateHome,
  onOnlineLeaveRoomPermanently,
  onOnlineRequestRematch,
  onOnlineRespondRematch,
  onOnlineStartRematch,
  onOnlineTransferHost,
  onOnlineRemoveSeat,
  onOnlineReplaceSeatWithBot,
  onOnlineAddBot,
  onOnlineUpdateCapacity,
  connectionInfo,
  onRetryReconnect,
}) => {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [showWinConfetti, setShowWinConfetti] = useState(false);
  const [polledMatch, setPolledMatch] = useState<GameHistoryEntry | null>(null);
  const [pollingStatus, setPollingStatus] = useState(false);
  const [rankingSummary, setRankingSummary] = useState<PostGameRankingSummary | null>(null);
  const [rankingLoading, setRankingLoading] = useState(false);
  const [confirmHostTargetId, setConfirmHostTargetId] = useState<string | null>(null);
  const [showHomeConfirmModal, setShowHomeConfirmModal] = useState(false);
  const [confirmHostAction, setConfirmHostAction] = useState<
    | { kind: 'remove'; seat: RoomSeat }
    | { kind: 'replace_bot'; seat: RoomSeat }
    | { kind: 'change_capacity'; targetCapacity: number }
    | null
  >(null);

  const [prefersReducedMotion, setPrefersReducedMotion] = useState<boolean>(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const handler = (e: MediaQueryListEvent) => setPrefersReducedMotion(e.matches);
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, []);

  const animationsActive = shouldPlayGameAnimations(animationsEnabled, prefersReducedMotion);

  // Poll backend match status while showing a departed-safe "Game in Progress" snapshot
  useEffect(() => {
    if (!departedSafeSnapshot?.matchId || gameState) return;
    if (polledMatch && polledMatch.status !== 'ongoing') return;

    let cancelled = false;
    const pollOnce = async () => {
      const res = await fetchMatchStatus(departedSafeSnapshot.matchId!);
      if (!cancelled && res.ok) {
        setPolledMatch(res.match);
      }
    };

    void pollOnce();
    const id = window.setInterval(() => {
      void pollOnce();
    }, 5000);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [departedSafeSnapshot?.matchId, gameState, polledMatch]);

  // Fetch server-authoritative competitive ranking summary for finished online matches
  const rankingMatchId =
    onlineRoom && gameState?.phase === 'finished'
      ? onlineRoom.matchId
      : !gameState && departedSafeSnapshot && (polledMatch?.status ?? departedSafeSnapshot.matchStatus) !== 'ongoing'
        ? departedSafeSnapshot.matchId
        : null;

  useEffect(() => {
    if (!rankingMatchId) {
      setRankingSummary(null);
      setRankingLoading(false);
      return;
    }

    let cancelled = false;
    let attempts = 0;
    let retryTimer: number | null = null;
    setRankingLoading(true);

    const loadSummary = async () => {
      attempts += 1;
      const res = await fetchMatchRankingSummary(rankingMatchId);
      if (cancelled) return;
      if (res.ok) {
        setRankingSummary(res.summary);
        if (res.summary.status === 'pending' && attempts < 6) {
          retryTimer = window.setTimeout(() => {
            void loadSummary();
          }, 700);
          return;
        }
      }
      setRankingLoading(false);
    };

    void loadSummary();

    return () => {
      cancelled = true;
      if (retryTimer !== null) {
        window.clearTimeout(retryTimer);
      }
    };
  }, [rankingMatchId]);

  useEffect(() => {
    if (!onlineRoom?.rematch) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 500);
    return () => window.clearInterval(id);
  }, [onlineRoom?.rematch]);

  useEffect(() => {
    if (!confirmHostTargetId) return;
    const valid =
      Boolean(onlineRoom) &&
      !onlineRoom!.aiHostActive &&
      onlineRoom!.hostPlayerId === onlineRoom!.yourPlayerId &&
      onlineRoom!.seats.some(
        (s) =>
          s.playerId === confirmHostTargetId &&
          s.playerId !== onlineRoom!.yourPlayerId &&
          s.type === 'human' &&
          s.connected
      );
    if (!valid) {
      setConfirmHostTargetId(null);
    }
  }, [confirmHostTargetId, onlineRoom]);

  const viewerFinishedSafe = gameState
    ? (() => {
        const humanPlayer = gameState.players.find((p) => p.type === 'human') ?? null;
        const viewerPlayer = onlineRoom
          ? gameState.players.find((p) => p.id === onlineRoom.yourPlayerId) ?? null
          : humanPlayer;
        return Boolean(viewerPlayer?.finished) && viewerPlayer?.id !== gameState.donkeyPlayerId;
      })()
    : Boolean(departedSafeSnapshot);

  useEffect(() => {
    if (!animationsActive || !viewerFinishedSafe) {
      setShowWinConfetti(false);
      return;
    }
    setShowWinConfetti(true);
    const timer = window.setTimeout(() => setShowWinConfetti(false), 1500);
    return () => window.clearTimeout(timer);
  }, [animationsActive, viewerFinishedSafe]);

  // Dedicated Results view for a safe-finished player who left while other humans continue playing
  if (!gameState && departedSafeSnapshot) {
    const liveStatus = polledMatch?.status ?? departedSafeSnapshot.matchStatus;
    const isStillOngoing = liveStatus === 'ongoing';
    const liveStandings =
      polledMatch && polledMatch.standings.length > 0
        ? polledMatch.standings
        : departedSafeSnapshot.standings;
    const liveDonkeyName = polledMatch?.donkeyName ?? departedSafeSnapshot.donkeyName;
    const liveTricks = polledMatch?.tricksPlayed ?? departedSafeSnapshot.tricksPlayed;
    const liveEndReason = polledMatch?.endReason ?? departedSafeSnapshot.endReason;

    const handleManualRefresh = async () => {
      if (!departedSafeSnapshot.matchId || pollingStatus) return;
      setPollingStatus(true);
      const res = await fetchMatchStatus(departedSafeSnapshot.matchId);
      setPollingStatus(false);
      if (res.ok) setPolledMatch(res.match);
    };

    return (
      <div className="min-h-dvh skeuo-canvas overflow-x-hidden flex flex-col safe-px-screen">
        <header className="w-full max-w-3xl mx-auto px-3 sm:px-6 pt-[calc(env(safe-area-inset-top,0px)+0.75rem)] sm:pt-[calc(env(safe-area-inset-top,0px)+1rem)] pb-2">
          <div className="skeuo-topbar rounded-[22px] px-4 py-2.5 flex items-center justify-between gap-2">
            <span className="font-display text-xl font-bold text-[#1B4930] dark:text-[#F4F6FA]">Last Donkey</span>
            <span className="text-xs font-semibold text-[#5E5244] dark:text-[#9AA5B8]">
              {DIFFICULTY_META[departedSafeSnapshot.difficulty ?? 'easy'].shortTag} ·{' '}
              {isStillOngoing ? 'Game in Progress' : 'Match Complete'}
            </span>
          </div>
        </header>

        <main className="flex-1 w-full max-w-3xl mx-auto px-3 sm:px-6 safe-pb-main pt-2 space-y-5">
          <section
            data-testid="departed-safe-results-hero"
            className="rounded-[28px] skeuo-table-well p-6 sm:p-8 text-center flex flex-col items-center"
          >
            <div className="w-20 h-20 rounded-full skeuo-enamel-frame flex items-center justify-center bg-[#184B30]">
              <Trophy className="w-10 h-10 text-[#F4D27A]" />
            </div>

            <span
              data-testid="match-progress-badge"
              className={`mt-4 inline-flex items-center gap-1.5 rounded-full px-3.5 py-1 text-xs font-extrabold uppercase tracking-wider border ${
                isStillOngoing
                  ? 'bg-[#3D2B08]/90 border-[#E9C46A]/65 text-[#FEF3C7]'
                  : 'bg-[#123D26]/90 border-[#86EFAC]/55 text-[#ECFDF3]'
              }`}
            >
              {isStillOngoing ? (
                <>
                  <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                  Game in Progress
                </>
              ) : liveStatus === 'completed' ? (
                <>
                  <Check className="w-3.5 h-3.5" aria-hidden="true" />
                  Match Completed
                </>
              ) : (
                'Match Ended'
              )}
            </span>

            <h1 className="mt-2 font-display text-3xl sm:text-5xl font-bold text-[#FAF6EE]">
              You Finished #{departedSafeSnapshot.yourFinishOrder}
            </h1>

            <p className="mt-2.5 text-sm text-[#D6E8DC] max-w-md leading-relaxed">
              {isStillOngoing
                ? `Your safe #${departedSafeSnapshot.yourFinishOrder} position is locked. Remaining players are still finishing the round — your stats and Game History will update automatically once the Last Donkey is decided.`
                : liveDonkeyName
                  ? `Final result recorded! ${liveDonkeyName} finished as the Last Donkey. Your safe #${departedSafeSnapshot.yourFinishOrder} win has been added to your Profile & Game History.`
                  : liveEndReason || 'The match has concluded and your Game History is updated.'}
            </p>

            {isStillOngoing && departedSafeSnapshot.matchId && (
              <button
                type="button"
                onClick={() => void handleManualRefresh()}
                disabled={pollingStatus}
                className="mt-4 min-h-[40px] px-4 py-1.5 rounded-full skeuo-btn-ivory text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${pollingStatus ? 'animate-spin' : ''}`} />
                {pollingStatus ? 'Checking...' : 'Refresh Status'}
              </button>
            )}
          </section>

          {!isStillOngoing && (
            <PostGameRankingCard
              isOnline={true}
              summary={rankingSummary}
              loading={rankingLoading}
              onViewProfile={onViewProfile}
              onOpenLeaderboard={onOpenLeaderboard}
            />
          )}

          <SkeuoPanel screws className="p-5 sm:p-6">
            <div className="flex items-center justify-between gap-2 mb-3">
              <div className="flex items-center gap-2">
                <Trophy className="w-4 h-4 text-[#A97822] dark:text-[#F59E0B]" />
                <h2 className="font-display text-lg font-bold text-[#282119] dark:text-[#F4F6FA]">
                  {isStillOngoing ? 'Current Standings' : 'Final Standings'}
                </h2>
              </div>
              <span className="text-xs font-mono text-[#635648] dark:text-[#9AA5B8] tabular-nums">
                Room {departedSafeSnapshot.roomCode} · {liveTricks} tricks
              </span>
            </div>

            <div className="divide-y divide-[#E3D8C5] dark:divide-white/10">
              {liveStandings.map((entry) => (
                <div
                  key={entry.seatPlayerId}
                  className="py-2.5 flex items-center justify-between gap-3 text-sm"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <RankMedal
                      rank={
                        entry.finishOrder !== null
                          ? entry.finishOrder
                          : entry.isDonkey && !isStillOngoing
                            ? 'last'
                            : 'dash'
                      }
                    />
                    <PlayerAvatar
                      name={entry.name}
                      type={entry.type}
                      avatarColor={entry.avatarColor ?? '#1F5C3B'}
                      avatarId={entry.avatarId}
                      botAvatarId={entry.avatarId}
                      customAvatarUrl={entry.type === 'human' ? entry.customAvatarUrl : undefined}
                      playerId={entry.seatPlayerId}
                      size="xs"
                      animated={false}
                    />
                    <span className="font-semibold text-[#282119] dark:text-[#F1F5F9] truncate">
                      {entry.name}
                      {entry.seatPlayerId === departedSafeSnapshot.yourSeatPlayerId ? ' (You)' : ''}
                    </span>
                  </div>
                  <span
                    className={`text-xs font-semibold shrink-0 tabular-nums ${
                      entry.finishOrder !== null
                        ? 'text-[#1E5B3A] dark:text-[#6EE7B7]'
                        : entry.isDonkey && !isStillOngoing
                          ? 'text-[#B52F21] dark:text-[#FCA5A5] font-bold'
                          : 'text-[#635648] dark:text-[#9AA5B8]'
                    }`}
                  >
                    {entry.finishOrder !== null
                      ? 'Safe'
                      : entry.isDonkey && !isStillOngoing
                        ? 'Last Donkey'
                        : entry.removed
                          ? 'Exited'
                          : isStillOngoing
                            ? 'Playing'
                            : '—'}
                  </span>
                </div>
              ))}
            </div>
          </SkeuoPanel>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-3 pt-1">
            {onViewProfile && (
              <button
                type="button"
                onClick={onViewProfile}
                className="min-h-[52px] px-6 py-3 rounded-full skeuo-btn-emerald font-bold text-base inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <User className="w-4 h-4" />
                View Profile &amp; History
              </button>
            )}
            <button
              type="button"
              onClick={onMainMenu}
              className="min-h-[52px] px-6 py-3 rounded-full skeuo-btn-ivory font-bold text-base inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <Home className="w-4 h-4" />
              Home
            </button>
          </div>
        </main>
        <ConfettiBurst active={showWinConfetti} />
      </div>
    );
  }

  if (!gameState) {
    return null;
  }

  const donkeyPlayer =
    gameState.players.find((p) => p.id === gameState.donkeyPlayerId) ?? null;

  const successfulTricks = gameState.trickHistory.filter((t) => t.type === 'success').length;
  const failedTricks = gameState.trickHistory.filter((t) => t.type === 'failed').length;

  const isOnline = Boolean(onlineRoom);
  const isOnlineDisconnected =
    isOnline && Boolean(connectionInfo && connectionInfo.status !== 'connected');
  const isEarlyPracticeFinish = !isOnline && practiceEndedEarly && gameState.phase !== 'finished';
  const humanPlayer =
    gameState.players.find((p) => p.type === 'human') ?? null;
  const stillPlayingPlayers = isEarlyPracticeFinish
    ? gameState.players.filter((p) => !p.finished && !p.removed)
    : [];

  const isHumanHost = Boolean(
    onlineRoom && !onlineRoom.aiHostActive && onlineRoom.hostPlayerId === onlineRoom.yourPlayerId
  );
  const isHost = onlineRoom
    ? onlineRoom.hostPlayerId === onlineRoom.yourPlayerId || onlineRoom.aiHostActive
    : true;
  const rematch = onlineRoom?.rematch ?? null;

  const confirmHostTargetSeat =
    onlineRoom && isHumanHost && !isOnlineDisconnected && confirmHostTargetId
      ? onlineRoom.seats.find(
          (s) =>
            s.playerId === confirmHostTargetId &&
            s.playerId !== onlineRoom.yourPlayerId &&
            s.type === 'human' &&
            s.connected
        ) ?? null
      : null;

  const getTransferableSeat = (playerId: string) => {
    if (!onlineRoom || !isHumanHost || !onOnlineTransferHost) return null;
    if (playerId === onlineRoom.yourPlayerId) return null;
    return (
      onlineRoom.seats.find(
        (s) => s.playerId === playerId && s.type === 'human' && s.connected
      ) ?? null
    );
  };

  const rematchSecondsLeft = rematch
    ? Math.max(0, Math.ceil((rematch.expiresAt - nowMs) / 1000))
    : null;

  const myVote =
    rematch && onlineRoom ? rematch.votes[onlineRoom.yourPlayerId] ?? 'pending' : null;
  const missingHumanSeats = onlineRoom
    ? onlineRoom.seats.filter((s) => s.type === 'human' && !s.connected)
    : [];
  const openSeatCount = onlineRoom ? Math.max(0, onlineRoom.capacity - onlineRoom.seats.length) : 0;
  const canRequestRematch = Boolean(onlineRoom && onlineRoom.seats.length >= 2);
  const acceptedCount =
    rematch && onlineRoom
      ? onlineRoom.seats.filter(
          (s) => (s.type === 'bot' || s.connected) && rematch.votes[s.playerId] === 'accepted'
        ).length
      : 0;
  const allSeatsReadyForRematch = Boolean(
    onlineRoom &&
      rematch &&
      rematch.readyToStart &&
      onlineRoom.seats.length === onlineRoom.capacity &&
      missingHumanSeats.length === 0 &&
      acceptedCount === onlineRoom.capacity
  );
  const isRematchWindowOpen = rematchSecondsLeft !== null && rematchSecondsLeft > 0;

  const isRemovedLoser = Boolean(donkeyPlayer?.removed);
  const twoPlayerForfeitWinner =
    gameState.players.length === 2 && isRemovedLoser
      ? gameState.players.find((p) => p.finished && p.id !== donkeyPlayer?.id) ?? null
      : null;

  return (
    <div className="min-h-dvh skeuo-canvas overflow-x-hidden flex flex-col safe-px-screen">
      <header className="w-full max-w-3xl mx-auto px-3 sm:px-6 pt-[calc(env(safe-area-inset-top,0px)+0.75rem)] sm:pt-[calc(env(safe-area-inset-top,0px)+1rem)] pb-2">
        <div className="skeuo-topbar rounded-[22px] px-4 py-2.5 flex items-center justify-between gap-2">
          <span className="font-display text-xl font-bold text-[#1B4930] dark:text-[#F4F6FA]">Last Donkey</span>
          <span className="text-xs font-semibold text-[#5E5244] dark:text-[#9AA5B8]">
            {DIFFICULTY_META[gameState.difficulty ?? 'easy'].shortTag} ·{' '}
            {isEarlyPracticeFinish ? 'Practice Complete' : 'Match Complete'}
          </span>
        </div>
      </header>

      <main className="flex-1 w-full max-w-3xl mx-auto px-3 sm:px-6 safe-pb-main pt-2 space-y-5">
        {isOnline && connectionInfo && connectionInfo.status !== 'connected' && (
          <ConnectionBanner
            connectionInfo={connectionInfo}
            variant="lobby"
            onRetryNow={onRetryReconnect}
            onReturnHome={onMainMenu}
          />
        )}
        {/* Hero Result Card */}
        {isEarlyPracticeFinish && humanPlayer ? (
          <section className="rounded-[28px] skeuo-table-well p-6 sm:p-8 text-center flex flex-col items-center">
            <div className="w-20 h-20 rounded-full skeuo-enamel-frame flex items-center justify-center bg-[#184B30]">
              <Trophy className="w-10 h-10 text-[#F4D27A]" />
            </div>

            <p className="mt-4 text-xs sm:text-sm font-semibold text-[#F4D27A]">
              Practice Game Complete · Safe Finish
            </p>
            <h1 className="mt-1 font-display text-3xl sm:text-5xl font-bold text-[#FAF6EE]">
              You Finished #{humanPlayer.finishOrder ?? 1}
            </h1>
            <p className="mt-2.5 text-sm text-[#D6E8DC] max-w-md leading-relaxed">
              {humanPlayer.name} cleared all cards safely and ended this practice session early.{' '}
              {stillPlayingPlayers.length} bots were still playing, so no Donkey was declared.
            </p>
          </section>
        ) : (
          <section className="rounded-[28px] skeuo-table-well p-6 sm:p-8 text-center flex flex-col items-center">
            {donkeyPlayer && isRemovedLoser ? (
              <div
                className="mt-2 flex flex-col items-center"
                data-donkey-ears-suppressed="true"
              >
                <PlayerAvatar
                  name={donkeyPlayer.name}
                  type={donkeyPlayer.type}
                  avatarColor={donkeyPlayer.avatarColor}
                  avatarId={donkeyPlayer.avatarId ?? donkeyPlayer.botAvatarId}
                  botAvatarId={donkeyPlayer.botAvatarId}
                  customAvatarUrl={donkeyPlayer.type === 'human' ? donkeyPlayer.customAvatarUrl : undefined}
                  playerId={donkeyPlayer.id}
                  size="xl"
                  expression="sad"
                  expressionIntensity={1}
                  disconnected
                  showHumanFace
                  animated={animationsActive}
                />
                <span className="mt-2.5 inline-flex items-center gap-1 rounded-full bg-[#3A1414]/90 border border-[#F87171]/60 px-3 py-0.5 text-[11px] font-extrabold uppercase tracking-wider text-[#FECACA] shadow-sm">
                  {twoPlayerForfeitWinner ? 'Exited · Lost' : 'Donkey · Exited'}
                </span>
              </div>
            ) : donkeyPlayer ? (
              <div className="mt-2 flex flex-col items-center">
                <PlayerAvatar
                  name={donkeyPlayer.name}
                  type={donkeyPlayer.type}
                  avatarColor={donkeyPlayer.avatarColor}
                  avatarId={donkeyPlayer.avatarId ?? donkeyPlayer.botAvatarId}
                  botAvatarId={donkeyPlayer.botAvatarId}
                  customAvatarUrl={donkeyPlayer.type === 'human' ? donkeyPlayer.customAvatarUrl : undefined}
                  playerId={donkeyPlayer.id}
                  size="xl"
                  expression="donkey"
                  expressionIntensity={3}
                  showHumanFace
                  animated={animationsActive}
                />
                <span className="mt-2.5 inline-flex items-center gap-1 rounded-full bg-[#3A1414]/90 border border-[#F87171]/60 px-3 py-0.5 text-[11px] font-extrabold uppercase tracking-wider text-[#FECACA] shadow-sm">
                  Last Donkey
                </span>
              </div>
            ) : (
              <DonkeyEmblem size={96} className="drop-shadow-[0_10px_18px_rgba(0,0,0,0.4)]" />
            )}

            <p className="mt-3 text-xs sm:text-sm font-semibold text-[#F4D27A]">
              {donkeyPlayer && isRemovedLoser
                ? twoPlayerForfeitWinner
                  ? 'Match Won by Opponent Exit'
                  : 'Final-Two Exit · Last Donkey'
                : donkeyPlayer
                  ? 'The Last Donkey Is'
                  : 'Simultaneous Finish'}
            </p>
            <h1 className="mt-1 font-display text-3xl sm:text-5xl font-bold text-[#FAF6EE]">
              {donkeyPlayer && isRemovedLoser
                ? twoPlayerForfeitWinner
                  ? `${twoPlayerForfeitWinner.name} Wins!`
                  : donkeyPlayer.name
                : donkeyPlayer
                  ? donkeyPlayer.name
                  : 'No Donkey This Round'}
            </h1>
            {gameState.endReason && (
              <p className="mt-2 text-sm text-[#D6E8DC] max-w-md">{gameState.endReason}</p>
            )}

            {donkeyPlayer && donkeyPlayer.hand.length > 0 && (
              <div className="mt-5 w-full">
                <p className="text-xs text-[#CBE2D2] mb-2.5 tabular-nums">
                  Remaining cards left in {donkeyPlayer.name}’s hand ({donkeyPlayer.hand.length})
                </p>
                {shouldUseCompactResultsHand(donkeyPlayer.hand.length) ? (
                  <div
                    aria-label="Remaining cards in Donkey hand"
                    data-compact-donkey-hand="true"
                    className="max-h-[210px] sm:max-h-[228px] overflow-y-auto hand-scrollbar rounded-2xl bg-black/22 border border-white/14 p-2.5 shadow-inner"
                  >
                    <div className="flex flex-wrap items-center justify-center gap-1">
                      {sortHand(donkeyPlayer.hand, 'desc').map((card) => (
                        <PlayingCard key={card.id} card={card} size="xs" />
                      ))}
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    {sortHand(donkeyPlayer.hand, 'desc').map((card) => (
                      <PlayingCard key={card.id} card={card} size="sm" />
                    ))}
                  </div>
                )}
              </div>
            )}
          </section>
        )}

        {/* Competitive Ranking Summary / Unranked Match Notice */}
        <PostGameRankingCard
          isOnline={isOnline}
          summary={rankingSummary}
          loading={rankingLoading}
          localReason={
            isEarlyPracticeFinish
              ? 'Practice sessions are unranked and do not affect global leaderboard standings.'
              : 'Practice vs Bots and Pass & Play matches are unranked.'
          }
          onViewProfile={onViewProfile}
          onOpenLeaderboard={onOpenLeaderboard}
        />

        {/* Online Room Seats & Capacity-Preserving Rematch Panel */}
        {isOnline && onlineRoom && (
          <SkeuoPanel
            screws
            aria-label="Room seats and rematch status"
            data-testid="online-rematch-panel"
            className={`p-5 sm:p-6 space-y-4 ${rematch ? 'ring-2 ring-[#C59B43]/55' : ''}`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <h2 className="font-display text-lg font-bold text-[#282119] dark:text-[#F4F6FA]">
                  {rematch ? 'Rematch Invitation' : 'Room Seats & Rematch'}
                </h2>
                <p className="text-xs text-[#635648] dark:text-[#9AA5B8] tabular-nums">
                  Room <span className="font-mono font-bold text-[#1B4930] dark:text-[#6EE7B7]">{onlineRoom.roomCode}</span>
                  {' · '}
                  {onlineRoom.seats.length}/{onlineRoom.capacity} Seats
                  {missingHumanSeats.length > 0 && (
                    <span className="text-[#8E5810] dark:text-[#FCD34D] font-semibold">
                      {' · '}
                      {missingHumanSeats.length} waiting to rejoin
                    </span>
                  )}
                </p>
              </div>
              {rematch && rematchSecondsLeft !== null && (
                <span
                  role="status"
                  aria-live="polite"
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full skeuo-recessed text-xs font-mono font-bold text-[#8E5810] dark:text-[#FCD34D] tabular-nums"
                >
                  <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                  {rematchSecondsLeft}s left
                </span>
              )}
            </div>

            {/* Seated players + Waiting to Rejoin status + Host-only explicit controls */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {onlineRoom.seats.map((seat) => {
                const isWaitingRejoin = seat.type === 'human' && !seat.connected;
                const vote = rematch
                  ? isWaitingRejoin
                    ? 'waiting_rejoin'
                    : rematch.votes[seat.playerId] ?? 'pending'
                  : null;
                const isSeatHost =
                  onlineRoom.hostPlayerId === seat.playerId ||
                  onlineRoom.suspendedHostId === seat.playerId;
                const canHostManageSeat =
                  isHumanHost && seat.playerId !== onlineRoom.yourPlayerId;

                return (
                  <div
                    key={seat.playerId}
                    data-testid={`results-seat-${seat.playerId}`}
                    data-seat-status={isWaitingRejoin ? 'waiting_rejoin' : vote ?? 'connected'}
                    className={`min-w-0 rounded-2xl px-3 py-2.5 flex flex-col gap-2 text-xs ${
                      isWaitingRejoin
                        ? 'bg-[#FDF4DF] border border-[#D4AA4F] dark:bg-[#2A2010] dark:border-[#F59E0B]/45'
                        : 'skeuo-card-inset'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <PlayerAvatar
                          name={seat.name}
                          type={seat.type}
                          avatarColor={seat.avatarColor}
                          avatarId={seat.avatarId ?? seat.botAvatarId}
                          botAvatarId={seat.botAvatarId}
                          customAvatarUrl={seat.type === 'human' ? seat.customAvatarUrl : undefined}
                          playerId={seat.playerId}
                          size="xs"
                          disconnected={isWaitingRejoin}
                          animated={false}
                        />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className="font-bold text-[#282119] dark:text-[#F4F6FA] truncate">{seat.name}</span>
                            {seat.playerId === onlineRoom.yourPlayerId && (
                              <span className="text-[10px] font-bold text-[#1E5B3A] dark:text-[#6EE7B7] shrink-0">
                                (You)
                              </span>
                            )}
                            {isSeatHost && (
                              <span className="text-[10px] font-bold text-[#9C6C16] dark:text-[#F59E0B] shrink-0">
                                Host
                              </span>
                            )}
                            {seat.type === 'bot' && (
                              <span className="text-[10px] font-semibold text-[#635648] dark:text-[#9AA5B8] shrink-0">
                                Bot
                              </span>
                            )}
                          </div>
                          {isWaitingRejoin && (
                            <p className="text-[11px] text-[#8E5810] dark:text-[#FCD34D] font-medium">
                              {seat.presence === 'away_home'
                                ? 'On Home screen · Seat reserved'
                                : 'Disconnected · Seat reserved'}
                            </p>
                          )}
                        </div>
                      </div>

                      <span
                        className={`font-bold shrink-0 inline-flex items-center gap-1 ${
                          isWaitingRejoin
                            ? 'text-[#8E5810] dark:text-[#FCD34D]'
                            : vote === 'accepted'
                              ? 'text-[#1E5B3A] dark:text-[#6EE7B7]'
                              : vote === 'declined'
                                ? 'text-[#B52F21] dark:text-[#FCA5A5]'
                                : vote === 'pending'
                                  ? 'text-[#8C6D23] dark:text-[#FCD34D]'
                                  : 'text-[#1E5B3A] dark:text-[#6EE7B7]'
                        }`}
                      >
                        {isWaitingRejoin ? (
                          <>
                            <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                            Waiting to Rejoin
                          </>
                        ) : vote === 'accepted' ? (
                          <>
                            <Check className="w-3.5 h-3.5" aria-hidden="true" />
                            Ready
                          </>
                        ) : vote === 'declined' ? (
                          <>
                            <X className="w-3.5 h-3.5" aria-hidden="true" />
                            Declined
                          </>
                        ) : vote === 'pending' ? (
                          <>
                            <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                            Pending
                          </>
                        ) : (
                          <>
                            <Check className="w-3.5 h-3.5" aria-hidden="true" />
                            Seated
                          </>
                        )}
                      </span>
                    </div>

                    {/* Host-only explicit controls for missing / non-host seats (confirmation required) */}
                    {canHostManageSeat && (isWaitingRejoin || vote === 'declined' || seat.type === 'bot') && (
                      <div className="flex flex-wrap items-center gap-1.5 pt-1.5 border-t border-[#E3D8C5] dark:border-white/10">
                        {seat.type === 'human' && onOnlineReplaceSeatWithBot && (
                          <button
                            type="button"
                            data-testid={`host-replace-bot-${seat.playerId}`}
                            disabled={isOnlineDisconnected}
                            onClick={() => setConfirmHostAction({ kind: 'replace_bot', seat })}
                            className="min-h-[32px] px-2.5 py-1 rounded-lg skeuo-btn-ivory text-[11px] font-bold text-[#1B4930] dark:text-[#6EE7B7] inline-flex items-center gap-1 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                          >
                            <Bot className="w-3 h-3" aria-hidden="true" />
                            Replace with Bot
                          </button>
                        )}
                        {onOnlineRemoveSeat && (
                          <button
                            type="button"
                            data-testid={`host-remove-seat-${seat.playerId}`}
                            disabled={isOnlineDisconnected}
                            onClick={() => setConfirmHostAction({ kind: 'remove', seat })}
                            className="min-h-[32px] px-2.5 py-1 rounded-lg bg-[#FDF0EC] hover:bg-[#FBDED7] border border-[#E2A194] text-[11px] font-bold text-[#96281B] dark:bg-[#2F1414] dark:hover:bg-[#3B1818] dark:border-[#F87171]/40 dark:text-[#FCA5A5] inline-flex items-center gap-1 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                          >
                            <UserMinus className="w-3 h-3" aria-hidden="true" />
                            Remove
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}

              {/* Show open seat placeholders when a player permanently left or was explicitly removed */}
              {Array.from({ length: openSeatCount }, (_, idx) => (
                <div
                  key={`open-seat-${idx}`}
                  className="rounded-2xl border border-dashed border-[#C7BA9F] dark:border-white/15 skeuo-recessed px-3 py-2.5 flex items-center justify-between gap-2 text-xs text-[#6B5D4F] dark:text-[#9AA5B8]"
                >
                  <span className="font-semibold">Open Seat #{onlineRoom.seats.length + idx + 1}</span>
                  {isHumanHost && onOnlineAddBot ? (
                    <button
                      type="button"
                      data-testid="host-add-bot-results"
                      disabled={isOnlineDisconnected}
                      onClick={onOnlineAddBot}
                      className="min-h-[32px] px-2.5 py-1 rounded-lg skeuo-btn-emerald text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                    >
                      <UserPlus className="w-3 h-3" aria-hidden="true" />
                      Add Bot
                    </button>
                  ) : (
                    <span className="text-[11px]">Awaiting host</span>
                  )}
                </div>
              ))}
            </div>

            {/* Host-only explicit room size control (never reduced automatically) */}
            {isHumanHost && onOnlineUpdateCapacity && (
              <div className="pt-2.5 border-t border-[#E3D8C5] dark:border-white/10 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-[#5C4E41] dark:text-[#A3AEBF]">
                  Room Size (Host Only):{' '}
                  <strong className="text-[#282119] dark:text-[#F4F6FA]">{onlineRoom.capacity} players</strong>
                </span>
                <div className="skeuo-segment-track rounded-xl p-1 inline-flex flex-wrap items-center gap-1">
                  {[2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((sizeOption) => {
                    const isCurrent = sizeOption === onlineRoom.capacity;
                    const disabled =
                      isOnlineDisconnected ||
                      isCurrent ||
                      sizeOption < onlineRoom.seats.length;
                    return (
                      <button
                        key={sizeOption}
                        type="button"
                        data-testid={`host-capacity-btn-${sizeOption}`}
                        disabled={disabled}
                        onClick={() =>
                          setConfirmHostAction({
                            kind: 'change_capacity',
                            targetCapacity: sizeOption,
                          })
                        }
                        title={
                          sizeOption < onlineRoom.seats.length
                            ? `Remove a player before changing to ${sizeOption} players`
                            : `Change room to ${sizeOption} players`
                        }
                        className={`min-w-[32px] min-h-[30px] px-2 rounded-lg font-mono font-bold text-xs transition-all ${
                          isCurrent
                            ? 'skeuo-segment-active-emerald'
                            : disabled
                              ? 'text-[#A29382] dark:text-[#5B6577] cursor-not-allowed opacity-60'
                              : 'text-[#3A2E25] hover:bg-white/60 dark:text-[#CBD5E1] dark:hover:bg-white/10 cursor-pointer'
                        }`}
                      >
                        {sizeOption}P
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Respond buttons for invited players during active rematch */}
            {rematch && myVote === 'pending' && isRematchWindowOpen && (
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  disabled={isOnlineDisconnected}
                  onClick={() => onOnlineRespondRematch?.(true)}
                  className="flex-1 min-h-[46px] rounded-xl skeuo-btn-emerald font-bold text-sm inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <Check className="w-4 h-4" />
                  Accept Rematch
                </button>
                <button
                  type="button"
                  disabled={isOnlineDisconnected}
                  onClick={() => onOnlineRespondRematch?.(false)}
                  className="flex-1 min-h-[46px] rounded-xl skeuo-btn-ivory text-[#8F2811] dark:text-[#FCA5A5] font-bold text-sm inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <X className="w-4 h-4" />
                  Decline
                </button>
              </div>
            )}

            {/* Host start rematch button — strictly disabled until ALL required seats are ready */}
            {rematch && onlineRoom.hostPlayerId === onlineRoom.yourPlayerId && (
              <div className="space-y-1.5">
                <button
                  type="button"
                  data-testid="start-rematch-btn"
                  disabled={!allSeatsReadyForRematch || isOnlineDisconnected}
                  onClick={onOnlineStartRematch}
                  className="w-full min-h-[50px] rounded-full skeuo-btn-emerald font-bold text-base inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <Play className="w-4 h-4 fill-current" />
                  {allSeatsReadyForRematch
                    ? `Start ${onlineRoom.capacity}-Player Rematch`
                    : missingHumanSeats.length > 0
                      ? `Waiting for ${missingHumanSeats.map((s) => s.name).join(', ')} to Rejoin`
                      : openSeatCount > 0
                        ? `Fill ${openSeatCount} Open ${openSeatCount === 1 ? 'Seat' : 'Seats'} or Adjust Size`
                        : `Waiting for All Players (${acceptedCount}/${onlineRoom.capacity} Ready)`}
                </button>
                {!allSeatsReadyForRematch && (
                  <p className="text-center text-[11px] text-[#7A5B1F] dark:text-[#FCD34D]">
                    Room capacity ({onlineRoom.capacity} players) is preserved. All seats must be ready before starting, or the host can explicitly replace/remove a missing player or adjust room size.
                  </p>
                )}
              </div>
            )}
          </SkeuoPanel>
        )}

        {/* Finishing Order & Match Summary */}
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-4">
          <SkeuoPanel screws className="sm:col-span-7 p-5">
            <div className="flex items-center gap-2 mb-3">
              <span className="w-8 h-8 rounded-full skeuo-btn-brass inline-flex items-center justify-center shrink-0">
                <Trophy className="w-4 h-4 text-[#3A2706]" />
              </span>
              <h2 className="font-display text-lg font-bold text-[#282119] dark:text-[#F4F6FA]">Finishing Order</h2>
            </div>

            <div className="divide-y divide-[#E3D8C5] dark:divide-white/10">
              {gameState.finishGroups.map((group, groupIdx) => {
                const rankNumber =
                  gameState.finishGroups
                    .slice(0, groupIdx)
                    .reduce((sum, g) => sum + g.length, 0) + 1;
                const groupPlayers = group
                  .map((id) => gameState.players.find((p) => p.id === id))
                  .filter((p): p is (typeof gameState.players)[number] => Boolean(p));
                const names =
                  groupPlayers.length > 0
                    ? groupPlayers.map((p) => p.name).join(' & ')
                    : 'Player';

                const transferableGroupSeats = groupPlayers
                  .map((p) => getTransferableSeat(p.id))
                  .filter((s): s is NonNullable<typeof s> => Boolean(s));

                return (
                  <div
                    key={group.join('-')}
                    className="py-2.5 flex items-center justify-between gap-2 text-sm"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <RankMedal rank={rankNumber} />
                      <div className="flex items-center -space-x-1.5 shrink-0">
                        {groupPlayers.map((p) => (
                          <PlayerAvatar
                            key={p.id}
                            name={p.name}
                            type={p.type}
                            avatarColor={p.avatarColor}
                            avatarId={p.avatarId ?? p.botAvatarId}
                            botAvatarId={p.botAvatarId}
                            customAvatarUrl={p.type === 'human' ? p.customAvatarUrl : undefined}
                            playerId={p.id}
                            size="xs"
                            victory={rankNumber === 1}
                            animated={animationsActive && rankNumber === 1}
                          />
                        ))}
                      </div>
                      <span className="font-semibold text-[#282119] dark:text-[#F1F5F9] truncate">{names}</span>
                      {onlineRoom && groupPlayers.some((p) => p.id === onlineRoom.hostPlayerId) && (
                        <span className="text-[11px] font-bold text-[#9C6C16] dark:text-[#F59E0B] shrink-0">
                          Host
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {transferableGroupSeats.map((target) => (
                        <button
                          key={target.playerId}
                          type="button"
                          data-testid={`results-make-host-${target.playerId}`}
                          aria-label={`Make ${target.name} host`}
                          disabled={isOnlineDisconnected}
                          onClick={() => setConfirmHostTargetId(target.playerId)}
                          className="min-h-[30px] px-2.5 py-0.5 rounded-lg skeuo-btn-ivory text-[11px] font-semibold text-[#282119] dark:text-[#F1F5F9] inline-flex items-center gap-1 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                          <Crown className="w-3 h-3 text-[#A97822] dark:text-[#F59E0B]" aria-hidden="true" />
                          {transferableGroupSeats.length > 1 ? `Make ${target.name} Host` : 'Make Host'}
                        </button>
                      ))}
                      <span className="text-xs font-bold text-[#1E5B3A] dark:text-[#6EE7B7]">
                        {twoPlayerForfeitWinner && group.includes(twoPlayerForfeitWinner.id)
                          ? 'Winner'
                          : group.length > 1
                            ? 'Simultaneous Safe'
                            : 'Safe'}
                      </span>
                    </div>
                  </div>
                );
              })}

              {donkeyPlayer && !isEarlyPracticeFinish && (
                <div className="py-2.5 flex items-center justify-between gap-2 text-sm">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <RankMedal rank={isRemovedLoser ? 'lost' : 'last'} />
                    <PlayerAvatar
                      name={donkeyPlayer.name}
                      type={donkeyPlayer.type}
                      avatarColor={donkeyPlayer.avatarColor}
                      avatarId={donkeyPlayer.avatarId ?? donkeyPlayer.botAvatarId}
                      botAvatarId={donkeyPlayer.botAvatarId}
                      customAvatarUrl={donkeyPlayer.type === 'human' ? donkeyPlayer.customAvatarUrl : undefined}
                      playerId={donkeyPlayer.id}
                      size="xs"
                      disconnected={isRemovedLoser}
                      animated={false}
                    />
                    <span className="font-bold text-[#282119] dark:text-[#F4F6FA] truncate">{donkeyPlayer.name}</span>
                    {onlineRoom && donkeyPlayer.id === onlineRoom.hostPlayerId && (
                      <span className="text-[11px] font-bold text-[#9C6C16] dark:text-[#F59E0B] shrink-0">
                        Host
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {(() => {
                      const target = getTransferableSeat(donkeyPlayer.id);
                      if (!target) return null;
                      return (
                        <button
                          type="button"
                          data-testid={`results-make-host-${target.playerId}`}
                          aria-label={`Make ${target.name} host`}
                          disabled={isOnlineDisconnected}
                          onClick={() => setConfirmHostTargetId(target.playerId)}
                          className="min-h-[30px] px-2.5 py-0.5 rounded-lg skeuo-btn-ivory text-[11px] font-semibold text-[#282119] dark:text-[#F1F5F9] inline-flex items-center gap-1 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                          <Crown className="w-3 h-3 text-[#A97822] dark:text-[#F59E0B]" aria-hidden="true" />
                          Make Host
                        </button>
                      );
                    })()}
                    <span className="text-xs font-bold text-[#B52F21] dark:text-[#FCA5A5] tabular-nums">
                      {isRemovedLoser
                        ? twoPlayerForfeitWinner
                          ? 'Exited · Lost'
                          : 'Donkey · Exited'
                        : `Donkey (${donkeyPlayer.hand.length})`}
                    </span>
                  </div>
                </div>
              )}

              {isEarlyPracticeFinish &&
                stillPlayingPlayers.map((p) => (
                  <div
                    key={p.id}
                    className="py-2.5 flex items-center justify-between gap-3 text-sm text-[#635648] dark:text-[#9AA5B8]"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <RankMedal rank="dash" />
                      <PlayerAvatar
                        name={p.name}
                        type={p.type}
                        avatarColor={p.avatarColor}
                        avatarId={p.avatarId ?? p.botAvatarId}
                        botAvatarId={p.botAvatarId}
                        customAvatarUrl={p.type === 'human' ? p.customAvatarUrl : undefined}
                        playerId={p.id}
                        size="xs"
                        animated={false}
                      />
                      <span className="font-medium text-[#4A3F35] dark:text-[#CBD5E1] truncate">{p.name}</span>
                    </div>
                    <span className="text-xs font-semibold text-[#6E6052] dark:text-[#9AA5B8] shrink-0 tabular-nums">
                      Still Playing ({p.hand.length}{' '}
                      {p.hand.length === 1 ? 'card' : 'cards'})
                    </span>
                  </div>
                ))}

              {gameState.players
                .filter((p) => p.removed && p.id !== gameState.donkeyPlayerId)
                .map((p) => (
                  <div
                    key={p.id}
                    className="py-2.5 flex items-center justify-between gap-3 text-xs text-[#6E6052] dark:text-[#9AA5B8]"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <PlayerAvatar
                        name={p.name}
                        type={p.type}
                        avatarColor={p.avatarColor}
                        avatarId={p.avatarId ?? p.botAvatarId}
                        botAvatarId={p.botAvatarId}
                        customAvatarUrl={p.type === 'human' ? p.customAvatarUrl : undefined}
                        playerId={p.id}
                        size="xs"
                        disconnected
                        animated={false}
                      />
                      <span className="truncate">{p.name}</span>
                    </div>
                    <span>Removed / Exited</span>
                  </div>
                ))}
            </div>
          </SkeuoPanel>

          <SkeuoPanel screws className="sm:col-span-5 p-5 flex flex-col justify-between gap-3">
            <div>
              <h2 className="font-display text-lg font-bold text-[#282119] dark:text-[#F4F6FA] mb-3">Match Summary</h2>
              <dl className="space-y-2.5 text-sm tabular-nums">
                <div className="flex items-center justify-between py-1.5 border-b border-[#E3D8C5] dark:border-white/10">
                  <dt className="text-[#635648] dark:text-[#9AA5B8] font-medium">Total Tricks</dt>
                  <dd>
                    <MechanicalCounter
                      value={gameState.trickHistory.length}
                      minDigits={2}
                      size="sm"
                      label="Total Tricks"
                    />
                  </dd>
                </div>
                <div className="flex items-center justify-between py-1.5 border-b border-[#E3D8C5] dark:border-white/10">
                  <dt className="text-[#1E5B3A] dark:text-[#6EE7B7] font-semibold">Successful Tricks</dt>
                  <dd>
                    <MechanicalCounter
                      value={successfulTricks}
                      minDigits={2}
                      size="sm"
                      label="Successful Tricks"
                    />
                  </dd>
                </div>
                <div className="flex items-center justify-between py-1.5 border-b border-[#E3D8C5] dark:border-white/10">
                  <dt className="text-[#B52F21] dark:text-[#FCA5A5] font-semibold">Failed Cuts</dt>
                  <dd>
                    <MechanicalCounter
                      value={failedTricks}
                      minDigits={2}
                      size="sm"
                      label="Failed Cuts"
                    />
                  </dd>
                </div>
              </dl>
            </div>
            <div className="pt-1 space-y-1.5">
              {(() => {
                const totalDeckCards = gameState.players.length > 6 ? 104 : 52;
                return (
                  <>
                    <div className="flex items-center justify-between text-xs tabular-nums">
                      <span className="text-[#635648] dark:text-[#9AA5B8] font-semibold">Cards Cleared</span>
                      <span className="font-mono font-bold text-[#282119] dark:text-[#F4F6FA]">
                        {gameState.removedCards.length} / {totalDeckCards}
                      </span>
                    </div>
                    <TactileProgressBar
                      value={gameState.removedCards.length}
                      max={totalDeckCards}
                      tone="emerald"
                      ariaLabel="Cards cleared"
                    />
                  </>
                );
              })()}
            </div>
          </SkeuoPanel>
        </div>

        {/* Collapsible Chronological Trick History */}
        <TrickHistorySection
          trickHistory={gameState.trickHistory}
          players={gameState.players}
          fallbackSeats={onlineRoom?.seats}
        />

        {/* Action Buttons */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-3 pt-1">
          {isOnline ? (
            !rematch &&
            isHost && (
              <button
                type="button"
                disabled={!canRequestRematch || isOnlineDisconnected}
                onClick={onOnlineRequestRematch}
                title={
                  isOnlineDisconnected
                    ? 'Reconnect to request a rematch'
                    : canRequestRematch
                      ? 'Start a 30-second rematch vote'
                      : 'At least 2 eligible players are required for a rematch'
                }
                className="min-h-[52px] px-7 py-3 rounded-full skeuo-btn-emerald font-bold text-base inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <RotateCcw className="w-4 h-4" />
                {canRequestRematch
                  ? 'Restart Game (30s Rematch)'
                  : 'Need 2+ Players for Rematch'}
              </button>
            )
          ) : (
            <>
              <button
                type="button"
                onClick={onLocalPlayAgain}
                className="min-h-[52px] px-7 py-3 rounded-full skeuo-btn-emerald font-bold text-base inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
                {isEarlyPracticeFinish ? 'Start New Game' : 'Play Again'}
              </button>
              {onBackToLobby && (
                <button
                  type="button"
                  onClick={onBackToLobby}
                  className="min-h-[52px] px-6 py-3 rounded-full skeuo-btn-ivory font-bold text-base inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Users className="w-4 h-4 text-[#1B4930] dark:text-[#6EE7B7]" />
                  Back to Lobby
                </button>
              )}
            </>
          )}

          {onViewProfile && (
            <button
              type="button"
              onClick={onViewProfile}
              className="min-h-[52px] px-6 py-3 rounded-full skeuo-btn-ivory font-bold text-base inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <User className="w-4 h-4 text-[#1B4930] dark:text-[#6EE7B7]" />
              Profile &amp; History
            </button>
          )}

          <button
            type="button"
            data-testid="results-home-btn"
            onClick={() => {
              if (isOnline && onlineRoom) {
                setShowHomeConfirmModal(true);
              } else {
                onMainMenu();
              }
            }}
            className="min-h-[52px] px-6 py-3 rounded-full skeuo-btn-ivory font-bold text-base inline-flex items-center justify-center gap-2 cursor-pointer"
          >
            <Home className="w-4 h-4 text-[#5E5244] dark:text-[#CBD5E1]" />
            Home
          </button>
        </div>
      </main>
      <ConfettiBurst active={showWinConfetti} />
      <MakeHostConfirmModal
        targetSeat={confirmHostTargetSeat}
        onCancel={() => setConfirmHostTargetId(null)}
        onConfirm={(targetPlayerId) => {
          setConfirmHostTargetId(null);
          onOnlineTransferHost?.(targetPlayerId);
        }}
      />

      {/* Online Results Home Navigation Confirmation Modal */}
      {showHomeConfirmModal && isOnline && onlineRoom && (
        <div
          className="fixed inset-0 z-50 bg-[#1B1610]/65 dark:bg-black/75 backdrop-blur-[2px] flex items-center justify-center safe-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="results-home-confirm-title"
          data-testid="results-home-confirm-modal"
          onClick={() => setShowHomeConfirmModal(false)}
        >
          <SkeuoPanel
            screws
            className="w-full max-w-md p-6 space-y-4 text-[#282119] dark:text-[#F4F6FA]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-12 h-12 rounded-2xl skeuo-btn-brass flex items-center justify-center text-[#3A2706]">
              <Home className="w-6 h-6" aria-hidden="true" />
            </div>
            <div>
              <h2
                id="results-home-confirm-title"
                className="font-display text-xl font-bold text-[#282119] dark:text-[#F4F6FA]"
              >
                Return to Home?
              </h2>
              <p className="mt-2 text-sm text-[#5C4E41] dark:text-[#A3AEBF] leading-relaxed">
                Going to Home will keep your seat reserved in Room{' '}
                <span className="font-mono font-bold text-[#1B4930] dark:text-[#6EE7B7]">{onlineRoom.roomCode}</span>{' '}
                ({onlineRoom.capacity}-player room). You can tap{' '}
                <strong className="text-[#282119] dark:text-[#F4F6FA]">Rejoin Room</strong> from the Home screen to
                come back for the rematch.
              </p>
            </div>

            <div className="flex flex-col gap-2 pt-1">
              <button
                type="button"
                data-testid="results-confirm-go-home"
                onClick={() => {
                  setShowHomeConfirmModal(false);
                  if (onOnlineNavigateHome) {
                    onOnlineNavigateHome();
                  } else {
                    onMainMenu();
                  }
                }}
                className="w-full min-h-[46px] px-4 py-2.5 rounded-xl skeuo-btn-emerald font-bold text-sm inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <Home className="w-4 h-4" aria-hidden="true" />
                Go to Home (Keep My Seat)
              </button>

              <button
                type="button"
                data-testid="results-confirm-leave-permanently"
                onClick={() => {
                  setShowHomeConfirmModal(false);
                  if (onOnlineLeaveRoomPermanently) {
                    onOnlineLeaveRoomPermanently();
                  } else {
                    onMainMenu();
                  }
                }}
                className="w-full min-h-[44px] px-4 py-2 rounded-xl skeuo-btn-danger font-bold text-sm inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <LogOut className="w-4 h-4" aria-hidden="true" />
                Leave Room Permanently
              </button>

              <button
                type="button"
                data-testid="results-confirm-stay"
                onClick={() => setShowHomeConfirmModal(false)}
                className="w-full min-h-[42px] px-4 py-2 rounded-xl skeuo-btn-ivory font-semibold text-sm cursor-pointer"
              >
                Stay in Room
              </button>
            </div>
          </SkeuoPanel>
        </div>
      )}

      {/* Host-only Explicit Seat Removal / Bot Replacement / Capacity Change Confirmation Modal */}
      {confirmHostAction && isOnline && onlineRoom && (
        <div
          className="fixed inset-0 z-50 bg-[#1B1610]/65 dark:bg-black/75 backdrop-blur-[2px] flex items-center justify-center safe-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="host-action-confirm-title"
          data-testid="host-action-confirm-modal"
          onClick={() => setConfirmHostAction(null)}
        >
          <SkeuoPanel
            screws
            className="w-full max-w-md p-6 space-y-4 text-[#282119] dark:text-[#F4F6FA]"
            onClick={(e) => e.stopPropagation()}
          >
            <h2
              id="host-action-confirm-title"
              className="font-display text-xl font-bold text-[#282119] dark:text-[#F4F6FA]"
            >
              {confirmHostAction.kind === 'remove'
                ? `Remove ${confirmHostAction.seat.name}?`
                : confirmHostAction.kind === 'replace_bot'
                  ? `Replace ${confirmHostAction.seat.name} with a Bot?`
                  : `Change Room Size to ${confirmHostAction.targetCapacity} Players?`}
            </h2>
            <p className="text-sm text-[#5C4E41] dark:text-[#A3AEBF] leading-relaxed">
              {confirmHostAction.kind === 'remove'
                ? `${confirmHostAction.seat.name} will be permanently removed from Room ${onlineRoom.roomCode}. Room size remains ${onlineRoom.capacity} until you add a bot or explicitly change the player count.`
                : confirmHostAction.kind === 'replace_bot'
                  ? `${confirmHostAction.seat.name}'s seat will be filled by an AI bot so you can start a ${onlineRoom.capacity}-player rematch right away.`
                  : `Room ${onlineRoom.roomCode} capacity will change from ${onlineRoom.capacity} to ${confirmHostAction.targetCapacity} players for the next game.`}
            </p>
            <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setConfirmHostAction(null)}
                className="min-h-[44px] px-4 py-2 rounded-xl skeuo-btn-ivory font-semibold text-sm cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                data-testid="host-action-confirm-submit"
                onClick={() => {
                  const action = confirmHostAction;
                  setConfirmHostAction(null);
                  if (action.kind === 'remove') {
                    onOnlineRemoveSeat?.(action.seat.playerId);
                  } else if (action.kind === 'replace_bot') {
                    onOnlineReplaceSeatWithBot?.(action.seat.playerId);
                  } else {
                    onOnlineUpdateCapacity?.(action.targetCapacity);
                  }
                }}
                className={`min-h-[44px] px-5 py-2 rounded-xl font-bold text-sm cursor-pointer ${
                  confirmHostAction.kind === 'remove'
                    ? 'skeuo-btn-danger'
                    : 'skeuo-btn-emerald'
                }`}
              >
                {confirmHostAction.kind === 'remove'
                  ? 'Confirm Removal'
                  : confirmHostAction.kind === 'replace_bot'
                    ? 'Replace with Bot'
                    : `Set to ${confirmHostAction.targetCapacity} Players`}
              </button>
            </div>
          </SkeuoPanel>
        </div>
      )}
    </div>
  );
};
