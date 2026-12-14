import React, { useEffect, useState } from 'react';
import { Bot, Check, ChevronDown, ChevronUp, Globe, Lock, Users } from 'lucide-react';
import { getDealingCounts, type DifficultyMode } from '../engine';
import { AvatarPicker } from '../components/AvatarPicker';
import { PlayerAvatar } from '../components/BotAvatar';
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
  onSaveAvatarId: (avatarId: string) => void;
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

const PLAYER_COUNTS = [2, 3, 4, 5, 6] as const;

export const CreateGameScreen: React.FC<CreateGameScreenProps> = ({
  initialMode,
  initialVisibility = 'private',
  initialPlayerName,
  initialAvatarId,
  defaultTurnTimer,
  defaultDifficulty,
  onBack,
  onSaveAvatarId,
  onCreateOnlineRoom,
  onCreateLocalLobby,
}) => {
  const [createMode, setCreateMode] = useState<CreateRoomMode>(initialMode);
  const [hostName, setHostName] = useState(initialPlayerName || 'Player');
  const [selectedAvatarId, setSelectedAvatarId] = useState(initialAvatarId);
  const [avatarPickerOpen, setAvatarPickerOpen] = useState(false);
  const [tableName, setTableName] = useState('');
  const [capacity, setCapacity] = useState<number>(4);
  const [turnTimerSeconds, setTurnTimerSeconds] = useState<TurnTimerSeconds>(defaultTurnTimer);
  const [difficulty, setDifficulty] = useState<DifficultyMode>(defaultDifficulty);

  const visibility: RoomVisibility = initialVisibility;
  const isPublicRoom = visibility === 'public';
  const selectedAvatarProfile = getBotAvatarById(selectedAvatarId);
  const dealingCounts = getDealingCounts(capacity);

  useEffect(() => {
    setSelectedAvatarId(initialAvatarId);
  }, [initialAvatarId]);

  useEffect(() => {
    setTurnTimerSeconds(defaultTurnTimer);
  }, [defaultTurnTimer]);

  const handleSelectAvatar = (nextAvatarId: string) => {
    setSelectedAvatarId(nextAvatarId);
    onSaveAvatarId(nextAvatarId);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = hostName.trim() || 'Player';
    const cleanTable = tableName.trim() || `${cleanName}’s Table`;
    const chosenAvatarId = selectedAvatarProfile?.id;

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
        ? 'Listed in Public Rooms so players can join open seats (2–6 players)'
        : 'Private invite-only room · share by 6-character code or link (2–6 players)'
      : 'Choose room size (2–6 players), difficulty and table settings';

  return (
    <div
      data-testid="create-game-screen"
      data-room-visibility={visibility}
      className="min-h-dvh skeuo-canvas overflow-x-hidden flex flex-col safe-px-screen"
    >
      <SkeuoTopBar
        title={pageHeading}
        subtitle={pageSubtitle}
        onBack={onBack}
        maxWidthClass="max-w-2xl"
      />

      <main className="flex-1 w-full max-w-2xl mx-auto px-3.5 sm:px-6 safe-pb-main pt-2">
        <SkeuoPanel screws className="p-5 sm:p-7">
          <form onSubmit={handleSubmit} className="space-y-6">
            {/* Tactile Mode Switcher */}
            <div
              role="group"
              aria-label="Game mode"
              className="grid grid-cols-3 gap-1.5 p-1.5 rounded-2xl skeuo-segment-track"
            >
              {(
                [
                  {
                    id: 'online',
                    label: isPublicRoom ? 'Public Room' : 'Private Room',
                    icon: isPublicRoom ? Globe : Lock,
                  },
                  { id: 'practice', label: 'Practice Bots', icon: Bot },
                  { id: 'pass-and-play', label: 'Pass & Play', icon: Users },
                ] as const
              ).map(({ id, label, icon: Icon }) => {
                const active = createMode === id;
                return (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setCreateMode(id)}
                    className={`min-h-[46px] px-1.5 sm:px-2.5 py-2 rounded-xl text-[11px] sm:text-sm font-bold flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-1.5 text-center leading-tight transition-all cursor-pointer ${
                      active
                        ? 'skeuo-option-selected'
                        : 'text-[#5A4D3F] dark:text-[#A4B2C7] hover:text-[#231D17] dark:hover:text-[#F4F7FC]'
                    }`}
                  >
                    <span className="inline-flex items-center gap-1">
                      {active ? (
                        <Check className="w-3.5 h-3.5 stroke-[3] shrink-0" aria-hidden="true" />
                      ) : (
                        <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                      )}
                      <span>{label}</span>
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Entry-point room type summary (no redundant visibility toggle) */}
            {createMode === 'online' && (
              <div
                data-testid="room-visibility-summary"
                className="rounded-2xl skeuo-card-inset px-3.5 py-2.5 flex items-start gap-2.5 text-xs text-[#5A4D3F] dark:text-[#B4C0D4]"
              >
                {isPublicRoom ? (
                  <Globe className="w-4 h-4 text-[#1E6B42] dark:text-[#4ADE80] shrink-0 mt-0.5" aria-hidden="true" />
                ) : (
                  <Lock className="w-4 h-4 text-[#A47A2A] dark:text-[#FBBF24] shrink-0 mt-0.5" aria-hidden="true" />
                )}
                <p className="leading-relaxed">
                  {isPublicRoom ? (
                    <>
                      <strong className="text-[#231D17] dark:text-[#F4F7FC]">Public Room</strong> ·
                      Listed in Public Rooms on the Home screen so players can join open seats
                      directly until full.
                    </>
                  ) : (
                    <>
                      <strong className="text-[#231D17] dark:text-[#F4F7FC]">Private Room</strong> ·
                      Hidden from public discovery. Invite friends by 6-character code or revocable
                      link, with full host controls in the lobby.
                    </>
                  )}
                </p>
              </div>
            )}

            {/* Name Inputs + Character Avatar */}
            <div className="space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label
                    htmlFor="create-host-name"
                    className="block text-sm font-bold text-[#2D251C] dark:text-[#E6EEF9] mb-1.5"
                  >
                    Your Name
                  </label>
                  <input
                    id="create-host-name"
                    type="text"
                    maxLength={20}
                    value={hostName}
                    onChange={(e) => setHostName(e.target.value)}
                    placeholder="Your nickname"
                    className="w-full min-h-[48px] px-4 rounded-xl skeuo-input text-[#231D17] dark:text-[#F4F7FC] font-semibold"
                  />
                </div>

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
                    className="w-full min-h-[48px] px-4 rounded-xl skeuo-input text-[#231D17] dark:text-[#F4F7FC] font-semibold"
                  />
                </div>
              </div>

              <div>
                <span className="block text-sm font-bold text-[#2D251C] dark:text-[#E6EEF9] mb-1.5">Your Avatar</span>
                <div className="rounded-2xl skeuo-card-inset p-3">
                  <div className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-2.5 sm:gap-3">
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      {selectedAvatarProfile ? (
                        <PlayerAvatar
                          name={selectedAvatarProfile.name}
                          type="human"
                          avatarColor={selectedAvatarProfile.accentColor}
                          avatarId={selectedAvatarProfile.id}
                          size="sm"
                          animated={false}
                        />
                      ) : (
                        <span className="w-9 h-9 rounded-full skeuo-enamel-badge flex items-center justify-center text-xs font-bold shrink-0">
                          Auto
                        </span>
                      )}
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-[#231D17] dark:text-[#F4F7FC] leading-snug">
                          {selectedAvatarProfile
                            ? selectedAvatarProfile.name
                            : 'Auto-Assigned Character'}
                        </div>
                        <div className="text-[11px] text-[#6E6051] dark:text-[#9AA8BE] leading-snug">
                          {selectedAvatarProfile
                            ? selectedAvatarProfile.personality
                            : 'An unused character will be assigned automatically'}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      data-testid="create-avatar-trigger"
                      aria-expanded={avatarPickerOpen}
                      onClick={() => setAvatarPickerOpen((prev) => !prev)}
                      className="w-full sm:w-auto min-h-[40px] sm:min-h-[36px] px-3.5 py-1.5 rounded-xl skeuo-btn-silver text-xs font-bold text-[#231D17] dark:text-[#E6EEF9] cursor-pointer shrink-0 inline-flex items-center justify-center gap-1.5"
                    >
                      <span>
                        {avatarPickerOpen
                          ? 'Done'
                          : selectedAvatarProfile
                            ? 'Change Avatar'
                            : 'Choose Avatar'}
                      </span>
                      {avatarPickerOpen ? (
                        <ChevronUp className="w-3.5 h-3.5 text-[#1E6B42] dark:text-[#4ADE80]" aria-hidden="true" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5 text-[#1E6B42] dark:text-[#4ADE80]" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                  {avatarPickerOpen && (
                    <div className="mt-3 pt-3 border-t border-[#DCD0BC] dark:border-[#2C3548]">
                      <AvatarPicker
                        selectedAvatarId={selectedAvatarId}
                        onSelect={(id) => {
                          handleSelectAvatar(id);
                          if (id) setAvatarPickerOpen(false);
                        }}
                        allowAuto
                        compact
                      />
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Room Capacity (Fixed 2-6 Players) */}
            <div>
              <div className="flex items-baseline justify-between gap-2 mb-2.5">
                <span className="text-sm font-bold text-[#2D251C] dark:text-[#E6EEF9]">Room Capacity</span>
                <span className="text-xs font-mono text-[#1E6B42] dark:text-[#4ADE80] font-bold tabular-nums">
                  Deal: {dealingCounts.join(' · ')} cards
                </span>
              </div>

              <div role="group" aria-label="Room capacity" className="grid grid-cols-5 gap-2">
                {PLAYER_COUNTS.map((count) => {
                  const active = capacity === count;
                  return (
                    <button
                      key={count}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setCapacity(count)}
                      className={`min-h-[50px] px-1.5 rounded-2xl font-display font-bold text-sm sm:text-base tabular-nums transition-all cursor-pointer inline-flex items-center justify-center gap-1 ${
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
              <p className="mt-2 text-xs text-[#6E6051] dark:text-[#9AA8BE]">
                Fixed room size: game starts once all {capacity} seats are filled. Extra cards
                always go to the first seats clockwise.
              </p>
            </div>

            {/* Difficulty Mode Selection (Easy · Medium · Hard) */}
            <DifficultySelector value={difficulty} onChange={setDifficulty} />

            {/* Turn Timer Setting */}
            {createMode === 'online' && (
              <div>
                <span className="block text-sm font-bold text-[#2D251C] dark:text-[#E6EEF9] mb-2">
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
                        className={`min-h-[38px] px-3 py-2 rounded-lg text-xs font-bold font-mono tabular-nums cursor-pointer transition-all inline-flex items-center justify-center gap-1 ${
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
              className="w-full min-h-[56px] px-6 py-3.5 rounded-[18px] skeuo-btn-emerald font-display font-bold text-lg cursor-pointer"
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
