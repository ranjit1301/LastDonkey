import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Bot,
  Check,
  ChevronDown,
  Clock,
  Globe,
  Plus,
  RefreshCw,
  Trophy,
  User,
} from 'lucide-react';
import { SkeuoPanel, SkeuoTopBar } from '../components/SkeuoUI';
import { DIFFICULTY_META } from '../engine';
import { fetchPublicRoomsResult } from '../lib/multiplayerClient';
import type { PublicRoomSummary } from '../server/roomTypes';

interface PublicRoomsScreenProps {
  playerName: string;
  avatarId?: string;
  onBack: () => void;
  onCreatePublicRoom: () => void;
  onJoinPublicRoom: (params: {
    roomCode: string;
    playerName: string;
    avatarId?: string;
  }) => void;
  externalError?: string | null;
  onDismissError?: () => void;
}

export const PublicRoomsScreen: React.FC<PublicRoomsScreenProps> = ({
  playerName,
  avatarId,
  onBack,
  onCreatePublicRoom,
  onJoinPublicRoom,
  externalError,
  onDismissError,
}) => {
  const [publicRooms, setPublicRooms] = useState<PublicRoomSummary[]>([]);
  const [loadingRooms, setLoadingRooms] = useState(true);
  const [hasLoadedRooms, setHasLoadedRooms] = useState(false);
  const [roomsError, setRoomsError] = useState<string | null>(null);
  const [joinError, setJoinError] = useState<string | null>(null);
  const [joiningRoomCode, setJoiningRoomCode] = useState<string | null>(null);
  const [capacityFilter, setCapacityFilter] = useState<number | 'all'>('all');
  const [openOnlyFilter, setOpenOnlyFilter] = useState(false);

  const inFlightRef = useRef(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const loadPublic = useCallback(async (options: { force?: boolean } = {}) => {
    if (inFlightRef.current && !options.force) return;
    inFlightRef.current = true;
    setLoadingRooms(true);
    const result = await fetchPublicRoomsResult();
    inFlightRef.current = false;
    if (!mountedRef.current) return;
    setLoadingRooms(false);
    setHasLoadedRooms(true);
    if (result.ok) {
      setPublicRooms(result.rooms);
      setRoomsError(null);
    } else if (result.error) {
      setRoomsError(result.error);
    }
  }, []);

  useEffect(() => {
    void loadPublic({ force: true });

    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void loadPublic();
      }
    }, 12_000);

    return () => {
      window.clearInterval(interval);
    };
  }, [loadPublic]);

  useEffect(() => {
    if (externalError) {
      setJoiningRoomCode(null);
    }
  }, [externalError]);

  const openJoinableCount = useMemo(
    () => publicRooms.filter((r) => r.joinable).length,
    [publicRooms]
  );

  const filteredPublicRooms = useMemo(
    () =>
      publicRooms.filter((room) => {
        if (capacityFilter !== 'all' && room.capacity !== capacityFilter) return false;
        if (openOnlyFilter && !room.joinable) return false;
        return true;
      }),
    [publicRooms, capacityFilter, openOnlyFilter]
  );

  const subtitleText = !hasLoadedRooms
    ? 'Checking open public tables...'
    : roomsError
      ? 'Unable to load public tables'
      : publicRooms.length === 0
        ? '0 open tables · Host a table to get started'
        : `${publicRooms.length} public ${publicRooms.length === 1 ? 'table' : 'tables'} · ${openJoinableCount} open`;

  const handleJoinRoom = (room: PublicRoomSummary) => {
    if (!room.joinable || joiningRoomCode) return;
    setJoinError(null);
    setJoiningRoomCode(room.roomCode);
    const safeName = playerName.trim() || 'Player';
    onJoinPublicRoom({
      roomCode: room.roomCode,
      playerName: safeName,
      avatarId: avatarId || undefined,
    });
  };

  return (
    <div
      id="public-rooms-section"
      data-testid="public-rooms-screen"
      className="min-h-dvh skeuo-canvas overflow-x-hidden flex flex-col safe-px-screen"
    >
      <SkeuoTopBar
        title="Public Rooms"
        subtitle={subtitleText}
        titleIcon={<Globe className="w-5 h-5" aria-hidden="true" />}
        onBack={onBack}
        backLabel="Back to Home"
        rightSlot={
          <button
            type="button"
            data-testid="public-rooms-refresh-btn"
            onClick={() => void loadPublic({ force: true })}
            disabled={loadingRooms}
            aria-label="Refresh public rooms"
            className="skeuo-btn-silver skeuo-topbar-accent-icon min-h-[40px] px-3 sm:px-3.5 py-1.5 rounded-full text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60 shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingRooms ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span className="hidden sm:inline">Refresh</span>
          </button>
        }
      />

      <main className="flex-1 w-full max-w-3xl mx-auto px-3 sm:px-6 safe-pb-main pt-1 space-y-4">
        {externalError && (
          <div
            role="alert"
            className="rounded-2xl bg-[#FFF0EC] dark:bg-[#3A1916] border border-[#DC8F80] dark:border-[#993B32] px-4 py-3 text-sm text-[#8E2014] dark:text-[#FCA5A5] flex items-center justify-between gap-3 shadow-xs"
          >
            <span>{externalError}</span>
            {onDismissError && (
              <button
                type="button"
                onClick={onDismissError}
                className="text-xs font-bold underline shrink-0 cursor-pointer"
              >
                Dismiss
              </button>
            )}
          </div>
        )}

        <SkeuoPanel
          screws
          data-testid="public-rooms-panel"
          className="p-4 sm:p-6 flex flex-col gap-4"
        >
          {/* Compact Top Action & Filter Bar */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <div className="relative inline-flex items-center shrink-0">
                <select
                  aria-label="All Player Counts"
                  data-testid="public-rooms-capacity-select"
                  value={capacityFilter === 'all' ? 'all' : String(capacityFilter)}
                  onChange={(e) => {
                    const val = e.target.value;
                    setCapacityFilter(val === 'all' ? 'all' : Number(val));
                  }}
                  className="appearance-none min-h-[36px] pl-3 pr-8 py-1 rounded-xl skeuo-input text-xs font-bold text-[#2B2118] dark:text-[#F4F7FC] cursor-pointer"
                >
                  <option value="all" className="bg-[#FFFDF8] text-[#2B2118] dark:bg-[#182032] dark:text-[#F4F7FC]">
                    All Player Counts
                  </option>
                  {[2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((cap) => (
                    <option
                      key={cap}
                      value={String(cap)}
                      className="bg-[#FFFDF8] text-[#2B2118] dark:bg-[#182032] dark:text-[#F4F7FC]"
                    >
                      {cap} Players
                    </option>
                  ))}
                </select>
                <ChevronDown
                  className="w-3.5 h-3.5 text-[#5C4D3E] dark:text-[#94A3B8] pointer-events-none absolute right-2.5"
                  aria-hidden="true"
                />
              </div>

              <button
                type="button"
                data-testid="public-rooms-status-filter-btn"
                onClick={() => setOpenOnlyFilter((prev) => !prev)}
                aria-pressed={openOnlyFilter}
                className={`min-h-[36px] px-3 py-1 rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 ${
                  openOnlyFilter
                    ? 'skeuo-option-selected'
                    : 'skeuo-btn-ivory text-[#3C3126] dark:text-[#CBD5E1]'
                }`}
              >
                {openOnlyFilter && <Check className="w-3.5 h-3.5 stroke-[3] shrink-0" aria-hidden="true" />}
                <span>{openOnlyFilter ? 'Open Seats Only' : 'All Status'}</span>
              </button>
            </div>

            <button
              type="button"
              data-testid="create-public-room-btn"
              onClick={onCreatePublicRoom}
              className="w-full sm:w-auto min-h-[42px] px-4 sm:px-5 py-2 rounded-xl skeuo-btn-emerald midnight-action-orange font-display font-bold text-sm inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4 stroke-[2.75] shrink-0" aria-hidden="true" />
              <span>Create Public Room</span>
            </button>
          </div>

          {joinError && (
            <div
              role="alert"
              className="rounded-2xl bg-[#FFF0EC] dark:bg-[#3A1916] border border-[#DC8F80] dark:border-[#993B32] px-3.5 py-2.5 text-xs text-[#8E2014] dark:text-[#FCA5A5] flex items-center justify-between gap-2"
            >
              <span>{joinError}</span>
              <button
                type="button"
                onClick={() => setJoinError(null)}
                className="font-bold underline shrink-0 cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          )}

          {/* Room Listing / Loading / Error / Mascot Empty State */}
          <div className="min-h-[260px] flex flex-col">
            {!hasLoadedRooms && loadingRooms ? (
              <div className="rounded-2xl skeuo-card-inset px-4 py-10 text-center flex-1 flex flex-col items-center justify-center">
                <RefreshCw className="w-5 h-5 text-[#145A38] dark:text-[#4ADE80] animate-spin mx-auto" />
                <p className="mt-2.5 text-sm font-semibold text-[#3C3126] dark:text-[#CBD5E1]">
                  Loading public rooms...
                </p>
              </div>
            ) : roomsError ? (
              <div
                role="alert"
                className="rounded-2xl bg-[#FFF0EC] dark:bg-[#3A1916] border border-[#DC8F80] dark:border-[#993B32] px-4 py-8 text-center space-y-2.5 flex-1 flex flex-col items-center justify-center"
              >
                <AlertCircle className="w-5 h-5 text-[#B4281B] dark:text-[#FCA5A5] mx-auto" />
                <p className="text-sm font-semibold text-[#8E2014] dark:text-[#FCA5A5]">{roomsError}</p>
                <button
                  type="button"
                  onClick={() => void loadPublic({ force: true })}
                  className="min-h-[38px] px-4 py-1.5 rounded-xl skeuo-btn-emerald text-xs font-bold cursor-pointer"
                >
                  Try Again
                </button>
              </div>
            ) : filteredPublicRooms.length === 0 ? (
              <div className="rounded-2xl skeuo-card-inset border-dashed px-4 py-8 text-center space-y-2 flex-1 flex flex-col items-center justify-center">
                {publicRooms.length === 0 && !loadingRooms && !roomsError && (
                  <img
                    src="/assets/mascot-public-rooms-donkey.png"
                    alt="Cheerful Last Donkey mascot enjoying coffee with playing cards"
                    data-testid="public-rooms-empty-mascot"
                    className="h-[108px] sm:h-[132px] w-auto mx-auto mb-1 object-contain select-none drop-shadow-[0_6px_12px_rgba(48,34,18,0.16)] dark:drop-shadow-[0_8px_18px_rgba(0,0,0,0.62)]"
                    draggable={false}
                  />
                )}
                <p className="text-sm sm:text-base font-bold text-[#2B2118] dark:text-[#FFFFFF]">
                  {publicRooms.length === 0
                    ? 'No public rooms right now'
                    : 'No public rooms match this filter'}
                </p>
                <p className="text-xs sm:text-sm text-[#5C4D3E] dark:text-[#94A3B8] leading-relaxed max-w-md">
                  {publicRooms.length === 0 ? (
                    <>
                      Tap <strong className="dark:text-[#FFFFFF]">Create Public Room</strong> to
                      open a public table for players to join.
                    </>
                  ) : (
                    'Reset your filters to view other public rooms.'
                  )}
                </p>
                {publicRooms.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setCapacityFilter('all');
                      setOpenOnlyFilter(false);
                    }}
                    className="mt-1 min-h-[38px] px-4 py-1.5 rounded-xl skeuo-btn-ivory text-xs font-bold text-[#2B2118] dark:text-[#EDF2F9] cursor-pointer"
                  >
                    Show All Public Rooms
                  </button>
                )}
              </div>
            ) : (
              <div
                data-testid="public-rooms-list"
                className="space-y-2.5 max-h-[62dvh] overflow-y-auto overscroll-contain pr-1 -mr-1 hand-scrollbar"
              >
                {filteredPublicRooms.map((room) => {
                  const isJoiningThis = joiningRoomCode === room.roomCode;
                  const statusLabel =
                    room.status === 'playing'
                      ? 'In Progress'
                      : room.isFull
                        ? 'Full'
                        : 'Waiting';
                  const statusColorClass =
                    room.status === 'playing'
                      ? 'text-[#7C4E07] bg-[#FFF4DC] border-[#DFC075] dark:text-[#FCD34D] dark:bg-[#342812] dark:border-[#7B5D1F]'
                      : room.isFull
                        ? 'text-[#6E6051] bg-[#EAE0CE] border-[#CFC3AE] dark:text-[#9AA7BD] dark:bg-[#1E2534] dark:border-[#344056]'
                        : 'text-[#154A2C] bg-[#ECF8F0] border-[#8EC8A3] dark:text-[#86EFAC] dark:bg-[#133322] dark:border-[#2A7C4F]';
                  const timerLabel =
                    room.turnTimerSeconds === 0 ? 'Timer Off' : `${room.turnTimerSeconds}s timer`;

                  return (
                    <div
                      key={room.roomCode}
                      className="rounded-2xl skeuo-card-inset p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="min-w-0 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-bold text-sm sm:text-base text-[#2B2118] dark:text-[#FFFFFF] truncate max-w-full">
                            {room.tableName}
                          </span>
                          <span className="font-mono text-xs text-[#145A38] dark:text-[#4ADE80] font-bold shrink-0">
                            {room.roomCode}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-md border text-[11px] font-bold shrink-0 ${statusColorClass}`}
                          >
                            {statusLabel}
                          </span>
                          {room.isRankedEligible ? (
                            <span
                              data-testid="public-room-ranked-badge"
                              title={
                                room.rankedStatusReason ||
                                'Eligible for competitive leaderboard points'
                              }
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-bold shrink-0 text-[#7A5106] bg-[#FFF5D6] border-[#DFB958] dark:text-[#FCD34D] dark:bg-[#33240C] dark:border-[#A1741E]"
                            >
                              <Trophy className="w-3 h-3 shrink-0" aria-hidden="true" />
                              Ranked
                            </span>
                          ) : (
                            <span
                              data-testid="public-room-unranked-badge"
                              title={
                                room.rankedStatusReason ||
                                'Unranked table — requires 2+ verified players and no bots'
                              }
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-semibold shrink-0 text-[#6A5D4F] bg-[#EFE8DA] border-[#D3C6B2] dark:text-[#94A3B8] dark:bg-[#1B2230] dark:border-[#303B50]"
                            >
                              Unranked
                            </span>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[#5C4D3E] dark:text-[#94A3B8] tabular-nums">
                          <span className="inline-flex items-center gap-1">
                            {room.aiHostActive ? (
                              <Bot className="w-3.5 h-3.5 text-[#145A38] dark:text-[#4ADE80] shrink-0" />
                            ) : (
                              <User className="w-3.5 h-3.5 text-[#6E6051] dark:text-[#8E9CB4] shrink-0" />
                            )}
                            <span className="truncate max-w-[160px]">Host: {room.hostName}</span>
                          </span>
                          <span aria-hidden="true" className="text-[#B8AA95] dark:text-[#475569]">
                            ·
                          </span>
                          <span>
                            {room.playerCount}/{room.capacity} seated
                            {room.joinable
                              ? ` (${room.availableSeats} ${room.availableSeats === 1 ? 'seat' : 'seats'} open)`
                              : ''}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-[#6E6051] dark:text-[#8A98B0] tabular-nums">
                          <span className="inline-flex items-center gap-1 font-semibold">
                            <Clock className="w-3 h-3 text-[#145A38] dark:text-[#4ADE80]" />
                            {timerLabel}
                          </span>
                          <span aria-hidden="true" className="text-[#B8AA95] dark:text-[#475569]">
                            ·
                          </span>
                          <span className="font-semibold">
                            {DIFFICULTY_META[room.difficulty ?? 'easy'].shortTag}
                          </span>
                          {room.capacity >= 7 && (
                            <>
                              <span aria-hidden="true" className="text-[#B8AA95] dark:text-[#475569]">
                                ·
                              </span>
                              <span className="font-semibold text-[#145A38] dark:text-[#4ADE80]">
                                2 Decks
                              </span>
                            </>
                          )}
                        </div>
                      </div>

                      {room.joinable ? (
                        <button
                          type="button"
                          disabled={Boolean(joiningRoomCode)}
                          onClick={() => handleJoinRoom(room)}
                          className="w-full sm:w-auto min-h-[42px] px-5 py-2 rounded-xl skeuo-btn-emerald text-xs font-bold cursor-pointer disabled:opacity-60 disabled:cursor-wait whitespace-nowrap shrink-0"
                        >
                          {isJoiningThis ? 'Joining...' : 'Join'}
                        </button>
                      ) : (
                        <span className="inline-flex items-center justify-center px-3.5 py-2 rounded-xl skeuo-recessed text-[#6E6051] dark:text-[#8E9CB4] text-xs font-semibold whitespace-nowrap shrink-0">
                          {room.status === 'playing' ? 'In Progress' : 'Room Full'}
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </SkeuoPanel>
      </main>
    </div>
  );
};
