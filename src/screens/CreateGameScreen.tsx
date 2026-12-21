import React, { useEffect, useState } from 'react';
import { Check, Globe, Lock, Users } from 'lucide-react';
import { getDealingCounts, type DifficultyMode } from '../engine';
import { DifficultySelector } from '../components/DifficultySelector';
import { SkeuoPanel, SkeuoTopBar } from '../components/SkeuoUI';
import { getBotAvatarById } from '../lib/botAvatars';
import {
  buildDefaultPlayers,
  generateRoomCode,
  sanitizeLocalLobbyConfig,
  type LocalLobbyConfig,
  type TurnTimerSeconds,
} from '../lib/settings';
import type { RoomVisibility } from '../server/roomTypes';

export type CreateRoomMode = 'online' | 'practice' | 'pass-and-play';

interface CreateGameScreenProps {
  initialMode: CreateRoomMode;
  initialVisibility?: RoomVisibility;
  initialPlayerName: string;
  initialAvatarId: string;
  defaultTurnTimer: TurnTimerSeconds;
  defaultDifficulty: DifficultyMode;
  onBack: () => void;
  onCreateOnlineRoom: (params: {
    playerName: string;
    tableName: string;
    capacity: number;
    visibility: RoomVisibility;
    turnTimerSeconds: TurnTimerSeconds;
    difficulty: DifficultyMode;
    avatarId?: string;
  }) => void;
  onCreateLocalLobby: (config: LocalLobbyConfig) => void;
}

const PLAYER_COUNTS = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] as const;

export const CreateGameScreen: React.FC<CreateGameScreenProps> = ({
  initialMode,
  initialVisibility = 'private',
  initialPlayerName,
  initialAvatarId,
  defaultTurnTimer,
  defaultDifficulty,
  onBack,
  onCreateOnlineRoom,
  onCreateLocalLobby,
}) => {
  const createMode = initialMode;
  const [tableName, setTableName] = useState('');
  const [capacity, setCapacity] = useState<number>(4);
  const [turnTimerSeconds, setTurnTimerSeconds] = useState<TurnTimerSeconds>(defaultTurnTimer);
  const [difficulty, setDifficulty] = useState<DifficultyMode>(defaultDifficulty);

  const visibility: RoomVisibility = initialVisibility;
  const isPublicRoom = visibility === 'public';
  const savedProfileName = initialPlayerName.trim() || 'Guest Player';
  const savedAvatarProfile = getBotAvatarById(initialAvatarId);
  const dealingCounts = getDealingCounts(capacity);

  useEffect(() => {
    setTurnTimerSeconds(defaultTurnTimer);
  }, [defaultTurnTimer]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = savedProfileName;
    const cleanTable = tableName.trim() || `${cleanName}’s Table`;
    const chosenAvatarId = savedAvatarProfile?.id;

    if (createMode === 'online') {
      onCreateOnlineRoom({
        playerName: cleanName,
        tableName: cleanTable,
        capacity,
        visibility,
        turnTimerSeconds,
        difficulty,
        avatarId: chosenAvatarId,
      });
      return;
    }

    const localMode = createMode === 'pass-and-play' ? 'pass-and-play' : 'bots';
    onCreateLocalLobby(
      sanitizeLocalLobbyConfig({
        roomCode: generateRoomCode(),
        tableName: cleanTable,
        mode: localMode,
        visibility: 'private',
        capacity,
        difficulty,
        players: buildDefaultPlayers(capacity, cleanName, localMode, Math.random, chosenAvatarId),
      })
    );
  };

  const pageHeading =
    createMode === 'online'
      ? isPublicRoom
        ? 'Create Public Room'
        : 'Create Private Room'
      : createMode === 'pass-and-play'
        ? 'Pass & Play Setup'
        : 'Practice vs Bots';

  const pageSubtitle =
    createMode === 'online'
      ? isPublicRoom
        ? 'Open seats listed publicly · 2–12 players'
        : 'Invite-only room · share by code or link'
      : '2–12 players · difficulty & table settings';

  return (
    <div
      data-testid="create-game-screen"
      data-room-visibility={visibility}
      className="min-h-dvh skeuo-canvas overflow-x-hidden flex flex-col safe-px-screen"
    >
      <SkeuoTopBar
        title={pageHeading}
        subtitle={pageSubtitle}
        titleIcon={
          createMode === 'online' ? (
            isPublicRoom ? (
              <Globe className="w-4 h-4" />
            ) : (
              <Lock className="w-4 h-4" />
            )
          ) : (
            <Users className="w-4 h-4" />
          )
        }
        onBack={onBack}
        maxWidthClass="max-w-3xl"
      />

      <main className="flex-1 w-full max-w-3xl mx-auto px-3 sm:px-6 safe-pb-main pt-2">
        <SkeuoPanel screws className="p-4 sm:p-6">
          <form onSubmit={handleSubmit} className="space-y-4 sm:space-y-5">
            {/* Concise room type notice */}
            {createMode === 'online' && (
              <div
                data-testid="room-visibility-summary"
                className="rounded-xl skeuo-card-inset px-3 py-2 flex items-center gap-2 text-xs text-[#5A4D3F] dark:text-[#B4C0D4]"
              >
                {isPublicRoom ? (
                  <Globe className="w-3.5 h-3.5 text-[#1E6B42] dark:text-[#4ADE80] shrink-0" aria-hidden="true" />
                ) : (
                  <Lock className="w-3.5 h-3.5 text-[#A47A2A] dark:text-[#FBBF24] shrink-0" aria-hidden="true" />
                )}
                <p className="leading-snug">
                  {isPublicRoom ? (
                    <>
                      <strong className="text-[#231D17] dark:text-[#F4F7FC]">Public Room</strong> ·
                      Players can join open seats directly.
                    </>
                  ) : (
                    <>
                      <strong className="text-[#231D17] dark:text-[#F4F7FC]">Private Room</strong> ·
                      Invite friends with a 6-character code or link.
                    </>
                  )}
                </p>
              </div>
            )}

            {/* Optional Room Name only — player name & avatar come automatically from Profile */}
            <div>
              <label
                htmlFor="create-table-name"
                className="block text-sm font-bold text-[#2D251C] dark:text-[#E6EEF9] mb-1.5"
              >
                Room Name (optional)
              </label>
              <input
                id="create-table-name"
                type="text"
                maxLength={28}
                value={tableName}
                onChange={(e) => setTableName(e.target.value)}
                placeholder="Evening Rang Vapas"
                className="w-full min-h-[44px] px-3.5 rounded-xl skeuo-input text-[#231D17] dark:text-[#F4F7FC] font-semibold"
              />
            </div>

            {/* Room Capacity (Unified 2-12 Players with auto 1/2 decks) */}
            <div>
              <div className="flex flex-wrap items-baseline justify-between gap-2 mb-2">
                <span className="text-sm font-bold text-[#2D251C] dark:text-[#E6EEF9]">
                  Room Capacity · {capacity <= 6 ? '1 Deck (52 cards)' : '2 Decks (104 cards)'}
                </span>
                <span className="text-xs font-mono text-[#1E6B42] dark:text-[#4ADE80] font-bold tabular-nums">
                  Deal: {dealingCounts.join(' · ')} cards
                </span>
              </div>

              <div role="group" aria-label="Room capacity" className="grid grid-cols-4 sm:grid-cols-6 gap-1.5 sm:gap-2">
                {PLAYER_COUNTS.map((count) => {
                  const active = capacity === count;
                  return (
                    <button
                      key={count}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setCapacity(count)}
                      className={`min-h-[42px] sm:min-h-[44px] px-1.5 rounded-2xl font-display font-bold text-sm sm:text-base tabular-nums transition-all cursor-pointer inline-flex items-center justify-center gap-1 ${
                        active
                          ? 'skeuo-option-selected'
                          : 'skeuo-btn-ivory text-[#2D251C] dark:text-[#E6EEF9]'
                      }`}
                    >
                      {active && <Check className="w-3.5 h-3.5 stroke-[3] shrink-0" aria-hidden="true" />}
                      <span>{count}P</span>
                    </button>
                  );
                })}
              </div>
              <p className="mt-1.5 text-xs text-[#6E6051] dark:text-[#9AA8BE]">
                {capacity <= 6
                  ? `${capacity} seats · 1 standard 52-card deck.`
                  : `${capacity} seats · 2 shuffled 52-card decks (104 cards).`}{' '}
                Extras go to earliest seats clockwise.
              </p>
            </div>

            {/* Difficulty Mode Selection (Easy · Medium · Hard) */}
            <DifficultySelector value={difficulty} onChange={setDifficulty} />

            {/* Turn Timer Setting */}
            {createMode === 'online' && (
              <div>
                <span className="block text-sm font-bold text-[#2D251C] dark:text-[#E6EEF9] mb-1.5">
                  Turn Timer (Auto-Plays Random Legal Card)
                </span>
                <div
                  role="group"
                  aria-label="Turn timer"
                  className="inline-flex flex-wrap gap-1 p-1 rounded-xl skeuo-segment-track"
                >
                  {([0, 10, 15, 20, 30] as TurnTimerSeconds[]).map((sec) => {
                    const active = turnTimerSeconds === sec;
                    return (
                      <button
                        key={sec}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setTurnTimerSeconds(sec)}
                        className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-bold font-mono tabular-nums cursor-pointer transition-all inline-flex items-center justify-center gap-1 ${
                          active
                            ? 'skeuo-option-selected'
                            : 'text-[#5A4D3F] dark:text-[#A4B2C7] hover:text-[#231D17] dark:hover:text-[#F4F7FC]'
                        }`}
                      >
                        {active && <Check className="w-3.5 h-3.5 stroke-[3] shrink-0" aria-hidden="true" />}
                        <span>{sec === 0 ? 'Off' : `${sec}s`}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <button
              type="submit"
              data-testid="create-room-submit"
              className="w-full min-h-[52px] px-6 py-3 rounded-[18px] skeuo-btn-emerald font-display font-bold text-base sm:text-lg cursor-pointer"
            >
              {createMode === 'online'
                ? isPublicRoom
                  ? 'Create Public Room & Open Lobby'
                  : 'Create Private Room & Open Lobby'
                : 'Open Local Lobby'}
            </button>
          </form>
        </SkeuoPanel>
      </main>
    </div>
  );
};
