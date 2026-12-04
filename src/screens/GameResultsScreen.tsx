import React, { useEffect, useState } from 'react';
import {
  Bot,
  Check,
  Clock,
  Crown,
  Home,
  LogOut,
  Play,
  RefreshCw,
  RotateCcw,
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
import { TrickHistorySection } from '../components/TrickHistorySection';
import { DIFFICULTY_META, sortHand, type GameState } from '../engine';
import { shouldPlayGameAnimations } from '../lib/gameAnimations';
import { shouldUseCompactResultsHand } from '../lib/handLayout';
import type { ConnectionStatusInfo } from '../lib/multiplayerClient';
import { fetchMatchStatus } from '../lib/profileClient';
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
      <div className="min-h-screen cream-surface overflow-x-hidden flex flex-col">
        <header className="w-full max-w-3xl mx-auto px-4 sm:px-6 pt-5 pb-3 flex items-center justify-between gap-2">
          <span className="font-display text-xl font-bold text-[#D95732]">Last Donkey</span>
          <span className="text-xs font-semibold text-[#6E6052]">
            {DIFFICULTY_META[departedSafeSnapshot.difficulty ?? 'easy'].shortTag} ·{' '}
            {isStillOngoing ? 'Game in Progress' : 'Match Complete'}
          </span>
        </header>

        <main className="flex-1 w-full max-w-3xl mx-auto px-4 sm:px-6 pb-10 space-y-5">
          <section
            data-testid="departed-safe-results-hero"
            className="rounded-3xl felt-surface p-6 sm:p-8 text-center flex flex-col items-center shadow-lg"
          >
            <div className="w-20 h-20 rounded-full bg-[#245C36] border-2 border-[#F5C954] flex items-center justify-center shadow-lg">
              <Trophy className="w-10 h-10 text-[#F5C954]" />
            </div>

            <span
              data-testid="match-progress-badge"
              className={`mt-4 inline-flex items-center gap-1.5 rounded-full px-3.5 py-1 text-xs font-extrabold uppercase tracking-wider border ${
                isStillOngoing
                  ? 'bg-[#3D2B08]/90 border-[#F5C954]/60 text-[#FEF3C7]'
                  : 'bg-[#143D24]/90 border-[#86EFAC]/55 text-[#ECFDF3]'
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

            <h1 className="mt-2 font-display text-3xl sm:text-5xl font-bold text-white">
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
                className="mt-4 min-h-[38px] px-4 py-1.5 rounded-full bg-white/15 hover:bg-white/25 border border-white/25 text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${pollingStatus ? 'animate-spin' : ''}`} />
                {pollingStatus ? 'Checking...' : 'Refresh Status'}
              </button>
            )}
          </section>

          <section className="rounded-3xl bg-[#F4ECE0] border border-[#E2D6C4] p-5">
            <div className="flex items-center justify-between gap-2 mb-3">
              <div className="flex items-center gap-2">
                <Trophy className="w-4 h-4 text-[#D95732]" />
                <h2 className="font-display text-lg font-bold text-[#261E18]">
                  {isStillOngoing ? 'Current Standings' : 'Final Standings'}
                </h2>
              </div>
              <span className="text-xs font-mono text-[#6E6052] tabular-nums">
                Room {departedSafeSnapshot.roomCode} · {liveTricks} tricks
              </span>
            </div>

            <div className="divide-y divide-[#DFD3C1]">
              {liveStandings.map((entry) => (
                <div
                  key={entry.seatPlayerId}
                  className="py-2.5 flex items-center justify-between gap-3 text-sm"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="font-mono font-bold text-xs text-[#365B40] w-10 shrink-0 tabular-nums">
                      {entry.finishOrder !== null
                        ? `#${entry.finishOrder}`
                        : entry.isDonkey && !isStillOngoing
                          ? 'Last'
                          : '—'}
                    </span>
                    <PlayerAvatar
                      name={entry.name}
                      type={entry.type}
                      avatarColor={entry.avatarColor ?? '#365B40'}
                      avatarId={entry.avatarId}
                      botAvatarId={entry.avatarId}
                      playerId={entry.seatPlayerId}
                      size="xs"
                      animated={false}
                    />
                    <span className="font-semibold text-[#261E18] truncate">
                      {entry.name}
                      {entry.seatPlayerId === departedSafeSnapshot.yourSeatPlayerId ? ' (You)' : ''}
                    </span>
                  </div>
                  <span
                    className={`text-xs font-semibold shrink-0 tabular-nums ${
                      entry.finishOrder !== null
                        ? 'text-[#365B40]'
                        : entry.isDonkey && !isStillOngoing
                          ? 'text-[#D95732] font-bold'
                          : 'text-[#6E6052]'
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
          </section>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-3 pt-1">
            {onViewProfile && (
              <button
                type="button"
                onClick={onViewProfile}
                className="min-h-[52px] px-6 py-3 rounded-full btn-forest-3d font-bold text-base inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <User className="w-4 h-4" />
                View Profile &amp; History
              </button>
            )}
            <button
              type="button"
              onClick={onMainMenu}
              className="min-h-[52px] px-6 py-3 rounded-full bg-[#EFE6D8] hover:bg-[#E5D9C6] border border-[#DDD1BE] text-[#261E18] font-bold text-base inline-flex items-center justify-center gap-2 cursor-pointer"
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
    <div className="min-h-screen cream-surface overflow-x-hidden flex flex-col">
      <header className="w-full max-w-3xl mx-auto px-4 sm:px-6 pt-5 pb-3 flex items-center justify-between gap-2">
        <span className="font-display text-xl font-bold text-[#D95732]">Last Donkey</span>
        <span className="text-xs font-semibold text-[#6E6052]">
          {DIFFICULTY_META[gameState.difficulty ?? 'easy'].shortTag} ·{' '}
          {isEarlyPracticeFinish ? 'Practice Complete' : 'Match Complete'}
        </span>
      </header>

      <main className="flex-1 w-full max-w-3xl mx-auto px-4 sm:px-6 pb-10 space-y-5">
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
          <section className="rounded-3xl felt-surface p-6 sm:p-8 text-center flex flex-col items-center shadow-lg">
            <div className="w-20 h-20 rounded-full bg-[#245C36] border-2 border-[#F5C954] flex items-center justify-center shadow-lg">
              <Trophy className="w-10 h-10 text-[#F5C954]" />
            </div>

            <p className="mt-4 text-xs sm:text-sm font-semibold text-[#F5C954]">
              Practice Game Complete · Safe Finish
            </p>
            <h1 className="mt-1 font-display text-3xl sm:text-5xl font-bold text-white">
              You Finished #{humanPlayer.finishOrder ?? 1}
            </h1>
            <p className="mt-2.5 text-sm text-[#D6E8DC] max-w-md leading-relaxed">
              {humanPlayer.name} cleared all cards safely and ended this practice session early.{' '}
              {stillPlayingPlayers.length} bots were still playing, so no Donkey was declared.
            </p>
          </section>
        ) : (
          <section className="rounded-3xl felt-surface p-6 sm:p-8 text-center flex flex-col items-center shadow-lg">
            {donkeyPlayer && isRemovedLoser ? (
              <div
                className="mt-4 flex flex-col items-center"
                data-donkey-ears-suppressed="true"
              >
                <PlayerAvatar
                  name={donkeyPlayer.name}
                  type={donkeyPlayer.type}
                  avatarColor={donkeyPlayer.avatarColor}
                  avatarId={donkeyPlayer.avatarId ?? donkeyPlayer.botAvatarId}
                  botAvatarId={donkeyPlayer.botAvatarId}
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
              <div className="mt-4 flex flex-col items-center">
                <PlayerAvatar
                  name={donkeyPlayer.name}
                  type={donkeyPlayer.type}
                  avatarColor={donkeyPlayer.avatarColor}
                  avatarId={donkeyPlayer.avatarId ?? donkeyPlayer.botAvatarId}
                  botAvatarId={donkeyPlayer.botAvatarId}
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

            <p className="mt-3 text-xs sm:text-sm font-semibold text-[#F5C954]">
              {donkeyPlayer && isRemovedLoser
                ? twoPlayerForfeitWinner
                  ? 'Match Won by Opponent Exit'
                  : 'Final-Two Exit · Last Donkey'
                : donkeyPlayer
                  ? 'The Last Donkey Is'
                  : 'Simultaneous Finish'}
            </p>
            <h1 className="mt-1 font-display text-3xl sm:text-5xl font-bold text-white">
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
                <p className="text-xs text-[#C7DFCE] mb-2.5 tabular-nums">
                  Remaining cards left in {donkeyPlayer.name}’s hand ({donkeyPlayer.hand.length})
                </p>
                {shouldUseCompactResultsHand(donkeyPlayer.hand.length) ? (
                  <div
                    aria-label="Remaining cards in Donkey hand"
                    data-compact-donkey-hand="true"
                    className="max-h-[210px] sm:max-h-[228px] overflow-y-auto hand-scrollbar rounded-2xl bg-black/20 border border-white/12 p-2.5"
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

        {/* Online Room Seats & Capacity-Preserving Rematch Panel */}
        {isOnline && onlineRoom && (
          <section
            aria-label="Room seats and rematch status"
            data-testid="online-rematch-panel"
            className={`rounded-3xl border p-5 space-y-4 ${
              rematch
                ? 'bg-[#FFF6E0] border-[#E5B84B]'
                : 'bg-[#F4ECE0] border-[#E2D6C4]'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <h2 className="font-display text-lg font-bold text-[#261E18]">
                  {rematch ? 'Rematch Invitation' : 'Room Seats & Rematch'}
                </h2>
                <p className="text-xs text-[#6E6052] tabular-nums">
                  Room <span className="font-mono font-bold text-[#261E18]">{onlineRoom.roomCode}</span>
                  {' · '}
                  {onlineRoom.seats.length}/{onlineRoom.capacity} Seats
                  {missingHumanSeats.length > 0 && (
                    <span className="text-[#9A5B00] font-semibold">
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
                  className="inline-flex items-center gap-1 text-xs font-mono font-bold text-[#9A5B00] tabular-nums"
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
                    className={`min-w-0 rounded-2xl border px-3 py-2.5 flex flex-col gap-2 text-xs ${
                      isWaitingRejoin
                        ? 'bg-[#FFF8EB] border-[#E5B84B]'
                        : 'bg-white/85 border-[#E2D6C4]'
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
                          playerId={seat.playerId}
                          size="xs"
                          disconnected={isWaitingRejoin}
                          animated={false}
                        />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className="font-bold text-[#261E18] truncate">{seat.name}</span>
                            {seat.playerId === onlineRoom.yourPlayerId && (
                              <span className="text-[10px] font-bold text-[#365B40] shrink-0">
                                (You)
                              </span>
                            )}
                            {isSeatHost && (
                              <span className="text-[10px] font-bold text-[#D95732] shrink-0">
                                Host
                              </span>
                            )}
                            {seat.type === 'bot' && (
                              <span className="text-[10px] font-semibold text-[#6E6052] shrink-0">
                                Bot
                              </span>
                            )}
                          </div>
                          {isWaitingRejoin && (
                            <p className="text-[11px] text-[#9A5B00] font-medium">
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
                            ? 'text-[#9A5B00]'
                            : vote === 'accepted'
                              ? 'text-[#2E6340]'
                              : vote === 'declined'
                                ? 'text-[#B92D14]'
                                : vote === 'pending'
                                  ? 'text-[#8C6D23]'
                                  : 'text-[#365B40]'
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
                      <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-[#EAE0CF]">
                        {seat.type === 'human' && onOnlineReplaceSeatWithBot && (
                          <button
                            type="button"
                            data-testid={`host-replace-bot-${seat.playerId}`}
                            disabled={isOnlineDisconnected}
                            onClick={() => setConfirmHostAction({ kind: 'replace_bot', seat })}
                            className="min-h-[30px] px-2.5 py-1 rounded-lg bg-[#EBF5EE] hover:bg-[#DFF0E4] border border-[#9DC6A9] text-[11px] font-bold text-[#1E4A2C] inline-flex items-center gap-1 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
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
                            className="min-h-[30px] px-2.5 py-1 rounded-lg bg-[#FEECE8] hover:bg-[#FCDCD5] border border-[#E59887] text-[11px] font-bold text-[#8F2811] inline-flex items-center gap-1 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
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
                  className="rounded-2xl border border-dashed border-[#CDBFA9] bg-[#FAF5ED]/75 px-3 py-2.5 flex items-center justify-between gap-2 text-xs text-[#736456]"
                >
                  <span className="font-semibold">Open Seat #{onlineRoom.seats.length + idx + 1}</span>
                  {isHumanHost && onOnlineAddBot ? (
                    <button
                      type="button"
                      data-testid="host-add-bot-results"
                      disabled={isOnlineDisconnected}
                      onClick={onOnlineAddBot}
                      className="min-h-[30px] px-2.5 py-1 rounded-lg bg-[#365B40] hover:bg-[#2C4C35] text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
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
              <div className="pt-2 border-t border-[#E2D6C4] flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-[#5C4E41]">
                  Room Size (Host Only):{' '}
                  <strong className="text-[#261E18]">{onlineRoom.capacity} players</strong>
                </span>
                <div className="flex items-center gap-1">
                  {[2, 3, 4, 5, 6].map((sizeOption) => {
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
                        className={`min-w-[30px] min-h-[30px] px-2 rounded-lg font-mono font-bold text-xs transition-colors ${
                          isCurrent
                            ? 'bg-[#261E18] text-[#FAF5ED]'
                            : disabled
                              ? 'bg-[#E9DFCE] text-[#A29382] cursor-not-allowed'
                              : 'bg-white hover:bg-[#EFE6D8] border border-[#D8CBB8] text-[#261E18] cursor-pointer'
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
                  className="flex-1 min-h-[44px] rounded-xl bg-[#365B40] text-white font-bold text-sm inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <Check className="w-4 h-4" />
                  Accept Rematch
                </button>
                <button
                  type="button"
                  disabled={isOnlineDisconnected}
                  onClick={() => onOnlineRespondRematch?.(false)}
                  className="flex-1 min-h-[44px] rounded-xl bg-[#EFE6D8] text-[#7D2915] font-bold text-sm inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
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
                  className="w-full min-h-[48px] rounded-full btn-orange-3d font-bold text-base inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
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
                  <p className="text-center text-[11px] text-[#7A5B1F]">
                    Room capacity ({onlineRoom.capacity} players) is preserved. All seats must be ready before starting, or the host can explicitly replace/remove a missing player or adjust room size.
                  </p>
                )}
              </div>
            )}
          </section>
        )}

        {/* Finishing Order (Respecting Simultaneous Finishers per Section 7 & 9) */}
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-4">
          <section className="sm:col-span-7 rounded-3xl bg-[#F4ECE0] border border-[#E2D6C4] p-5">
            <div className="flex items-center gap-2 mb-3">
              <Trophy className="w-4 h-4 text-[#D95732]" />
              <h2 className="font-display text-lg font-bold text-[#261E18]">Finishing Order</h2>
            </div>

            <div className="divide-y divide-[#DFD3C1]">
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
                      <span className="font-mono font-bold text-xs text-[#365B40] w-8 tabular-nums shrink-0">
                        #{rankNumber}
                      </span>
                      <div className="flex items-center -space-x-1.5 shrink-0">
                        {groupPlayers.map((p) => (
                          <PlayerAvatar
                            key={p.id}
                            name={p.name}
                            type={p.type}
                            avatarColor={p.avatarColor}
                            avatarId={p.avatarId ?? p.botAvatarId}
                            botAvatarId={p.botAvatarId}
                            playerId={p.id}
                            size="xs"
                            animated={false}
                          />
                        ))}
                      </div>
                      <span className="font-semibold text-[#261E18] truncate">{names}</span>
                      {onlineRoom && groupPlayers.some((p) => p.id === onlineRoom.hostPlayerId) && (
                        <span className="text-[11px] font-semibold text-[#D95732] shrink-0">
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
                          className="min-h-[30px] px-2.5 py-0.5 rounded-lg bg-[#FAF5ED] border border-[#D8CBB8] text-[11px] font-semibold text-[#3A2E25] hover:border-[#D95732] inline-flex items-center gap-1 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                          <Crown className="w-3 h-3 text-[#D95732]" aria-hidden="true" />
                          {transferableGroupSeats.length > 1 ? `Make ${target.name} Host` : 'Make Host'}
                        </button>
                      ))}
                      <span className="text-xs font-semibold text-[#365B40]">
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
                    <span className="font-mono font-bold text-xs text-[#D95732] w-8 shrink-0">
                      {isRemovedLoser ? 'Lost' : 'Last'}
                    </span>
                    <PlayerAvatar
                      name={donkeyPlayer.name}
                      type={donkeyPlayer.type}
                      avatarColor={donkeyPlayer.avatarColor}
                      avatarId={donkeyPlayer.avatarId ?? donkeyPlayer.botAvatarId}
                      botAvatarId={donkeyPlayer.botAvatarId}
                      playerId={donkeyPlayer.id}
                      size="xs"
                      disconnected={isRemovedLoser}
                      animated={false}
                    />
                    <span className="font-bold text-[#261E18] truncate">{donkeyPlayer.name}</span>
                    {onlineRoom && donkeyPlayer.id === onlineRoom.hostPlayerId && (
                      <span className="text-[11px] font-semibold text-[#D95732] shrink-0">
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
                          className="min-h-[30px] px-2.5 py-0.5 rounded-lg bg-[#FAF5ED] border border-[#D8CBB8] text-[11px] font-semibold text-[#3A2E25] hover:border-[#D95732] inline-flex items-center gap-1 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                          <Crown className="w-3 h-3 text-[#D95732]" aria-hidden="true" />
                          Make Host
                        </button>
                      );
                    })()}
                    <span className="text-xs font-bold text-[#D95732] tabular-nums">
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
                    className="py-2.5 flex items-center justify-between gap-3 text-sm text-[#6E6052]"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="font-mono font-semibold text-xs text-[#8A7A6B] w-8 shrink-0">
                        —
                      </span>
                      <PlayerAvatar
                        name={p.name}
                        type={p.type}
                        avatarColor={p.avatarColor}
                        avatarId={p.avatarId ?? p.botAvatarId}
                        botAvatarId={p.botAvatarId}
                        playerId={p.id}
                        size="xs"
                        animated={false}
                      />
                      <span className="font-medium text-[#4A3F35] truncate">{p.name}</span>
                    </div>
                    <span className="text-xs font-semibold text-[#7A6B5C] shrink-0 tabular-nums">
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
                    className="py-2.5 flex items-center justify-between gap-3 text-xs text-[#736456]"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <PlayerAvatar
                        name={p.name}
                        type={p.type}
                        avatarColor={p.avatarColor}
                        avatarId={p.avatarId ?? p.botAvatarId}
                        botAvatarId={p.botAvatarId}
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
          </section>

          <section className="sm:col-span-5 rounded-3xl bg-[#F4ECE0] border border-[#E2D6C4] p-5">
            <h2 className="font-display text-lg font-bold text-[#261E18] mb-3">Match Summary</h2>
            <dl className="space-y-2.5 text-sm tabular-nums">
              <div className="flex justify-between py-1.5 border-b border-[#DFD3C1]">
                <dt className="text-[#6E6052]">Total Tricks</dt>
                <dd className="font-mono font-bold text-[#261E18]">
                  {gameState.trickHistory.length}
                </dd>
              </div>
              <div className="flex justify-between py-1.5 border-b border-[#DFD3C1]">
                <dt className="text-[#6E6052]">Successful Tricks</dt>
                <dd className="font-mono font-bold text-[#365B40]">{successfulTricks}</dd>
              </div>
              <div className="flex justify-between py-1.5 border-b border-[#DFD3C1]">
                <dt className="text-[#6E6052]">Failed Cuts</dt>
                <dd className="font-mono font-bold text-[#D95732]">{failedTricks}</dd>
              </div>
              <div className="flex justify-between py-1.5">
                <dt className="text-[#6E6052]">Cards Cleared</dt>
                <dd className="font-mono font-bold text-[#261E18]">
                  {gameState.removedCards.length} / 52
                </dd>
              </div>
            </dl>
          </section>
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
                className="min-h-[52px] px-7 py-3 rounded-full btn-orange-3d font-bold text-base inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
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
                className="min-h-[52px] px-7 py-3 rounded-full btn-orange-3d font-bold text-base inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
                {isEarlyPracticeFinish ? 'Start New Game' : 'Play Again'}
              </button>
              {onBackToLobby && (
                <button
                  type="button"
                  onClick={onBackToLobby}
                  className="min-h-[52px] px-6 py-3 rounded-full btn-forest-3d font-bold text-base inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Users className="w-4 h-4" />
                  Back to Lobby
                </button>
              )}
            </>
          )}

          {onViewProfile && (
            <button
              type="button"
              onClick={onViewProfile}
              className="min-h-[52px] px-6 py-3 rounded-full bg-[#F4ECE0] hover:bg-[#EADFD0] border border-[#D8CBB8] text-[#261E18] font-bold text-base inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <User className="w-4 h-4 text-[#365B40]" />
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
            className="min-h-[52px] px-6 py-3 rounded-full bg-[#EFE6D8] hover:bg-[#E5D9C6] border border-[#DDD1BE] text-[#261E18] font-bold text-base inline-flex items-center justify-center gap-2 cursor-pointer"
          >
            <Home className="w-4 h-4" />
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
          className="fixed inset-0 z-50 bg-black/65 backdrop-blur-[2px] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="results-home-confirm-title"
          data-testid="results-home-confirm-modal"
          onClick={() => setShowHomeConfirmModal(false)}
        >
          <div
            className="w-full max-w-md rounded-3xl bg-[#FAF5ED] text-[#261E18] p-6 shadow-2xl border border-[#DFD3C1] space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-12 h-12 rounded-2xl bg-[#FFF4DC] border border-[#E7C67A] flex items-center justify-center text-[#9A5B00]">
              <Home className="w-6 h-6" aria-hidden="true" />
            </div>
            <div>
              <h2
                id="results-home-confirm-title"
                className="font-display text-xl font-bold text-[#261E18]"
              >
                Return to Home?
              </h2>
              <p className="mt-2 text-sm text-[#5C4E41] leading-relaxed">
                Going to Home will keep your seat reserved in Room{' '}
                <span className="font-mono font-bold text-[#261E18]">{onlineRoom.roomCode}</span>{' '}
                ({onlineRoom.capacity}-player room). You can tap{' '}
                <strong className="text-[#261E18]">Rejoin Room</strong> from the Home screen to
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
                className="w-full min-h-[46px] px-4 py-2.5 rounded-xl bg-[#365B40] hover:bg-[#2C4C35] text-white font-bold text-sm inline-flex items-center justify-center gap-2 cursor-pointer"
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
                className="w-full min-h-[44px] px-4 py-2 rounded-xl bg-[#FEECE8] hover:bg-[#FCDCD5] border border-[#E59887] text-[#8F2811] font-bold text-sm inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <LogOut className="w-4 h-4" aria-hidden="true" />
                Leave Room Permanently
              </button>

              <button
                type="button"
                data-testid="results-confirm-stay"
                onClick={() => setShowHomeConfirmModal(false)}
                className="w-full min-h-[42px] px-4 py-2 rounded-xl bg-[#EFE6D8] hover:bg-[#E5D9C6] text-[#261E18] font-semibold text-sm cursor-pointer"
              >
                Stay in Room
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Host-only Explicit Seat Removal / Bot Replacement / Capacity Change Confirmation Modal */}
      {confirmHostAction && isOnline && onlineRoom && (
        <div
          className="fixed inset-0 z-50 bg-black/65 backdrop-blur-[2px] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="host-action-confirm-title"
          data-testid="host-action-confirm-modal"
          onClick={() => setConfirmHostAction(null)}
        >
          <div
            className="w-full max-w-md rounded-3xl bg-[#FAF5ED] text-[#261E18] p-6 shadow-2xl border border-[#DFD3C1] space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <h2
              id="host-action-confirm-title"
              className="font-display text-xl font-bold text-[#261E18]"
            >
              {confirmHostAction.kind === 'remove'
                ? `Remove ${confirmHostAction.seat.name}?`
                : confirmHostAction.kind === 'replace_bot'
                  ? `Replace ${confirmHostAction.seat.name} with a Bot?`
                  : `Change Room Size to ${confirmHostAction.targetCapacity} Players?`}
            </h2>
            <p className="text-sm text-[#5C4E41] leading-relaxed">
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
                className="min-h-[44px] px-4 py-2 rounded-xl bg-[#EFE6D8] hover:bg-[#E5D9C6] text-[#261E18] font-semibold text-sm cursor-pointer"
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
                className={`min-h-[44px] px-5 py-2 rounded-xl font-bold text-sm text-white cursor-pointer ${
                  confirmHostAction.kind === 'remove'
                    ? 'bg-[#B92D14] hover:bg-[#9D2510]'
                    : 'bg-[#365B40] hover:bg-[#2C4C35]'
                }`}
              >
                {confirmHostAction.kind === 'remove'
                  ? 'Confirm Removal'
                  : confirmHostAction.kind === 'replace_bot'
                    ? 'Replace with Bot'
                    : `Set to ${confirmHostAction.targetCapacity} Players`}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
