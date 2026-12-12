import React from 'react';
import { Check, Palette, RotateCcw } from 'lucide-react';
import { PWAInstallButton } from '../components/PWAInstallButton';
import { SkeuoPanel, SkeuoTopBar } from '../components/SkeuoUI';
import { ThemePreviewArtwork } from '../components/ThemeSelectorModal';
import {
  DEFAULT_SETTINGS,
  type AppSettings,
  type GameSpeed,
  type PlayTapMode,
  type TurnTimerSeconds,
} from '../lib/settings';
import { AVAILABLE_THEMES, THEME_META, type AppTheme } from '../lib/theme';

interface SettingsScreenProps {
  settings: AppSettings;
  onUpdate: (next: AppSettings) => void;
  theme?: AppTheme;
  onSelectTheme?: (theme: AppTheme) => void;
  onBack: () => void;
  backLabel?: string;
}

export const SettingsScreen: React.FC<SettingsScreenProps> = ({
  settings,
  onUpdate,
  theme = 'classic',
  onSelectTheme,
  onBack,
  backLabel = 'Back',
}) => {
  const patch = (partial: Partial<AppSettings>) => {
    onUpdate({ ...settings, ...partial });
  };

  return (
    <div className="min-h-screen skeuo-canvas flex flex-col">
      <SkeuoTopBar
        title="Settings"
        subtitle="Theme, audio, card controls, timers & device preferences"
        onBack={onBack}
        backLabel={backLabel}
      />

      <main className="flex-1 w-full max-w-3xl mx-auto px-3 sm:px-6 pb-10 pt-2 space-y-5">
        <SkeuoPanel screws className="divide-y divide-[#E3D8C5] dark:divide-[#283144] overflow-hidden">
          {/* Visual Theme (Classic / Midnight / Legacy) */}
          {onSelectTheme && (
            <div className="p-5 space-y-3.5">
              <div>
                <h2 className="text-sm sm:text-base font-bold text-[#282119] dark:text-[#F2F5FA] flex items-center gap-2">
                  <Palette className="w-4 h-4 text-[#A47A2A] dark:text-[#F3933E]" aria-hidden="true" />
                  Themes
                </h2>
                <p className="mt-0.5 text-xs sm:text-sm text-[#635648] dark:text-[#9AA7BD]">
                  Switch between Classic, Midnight, and the original Legacy theme on this device.
                </p>
              </div>
              <div
                role="radiogroup"
                aria-label="Visual theme"
                className="grid grid-cols-1 sm:grid-cols-3 gap-2.5"
              >
                {AVAILABLE_THEMES.map((id) => {
                  const meta = THEME_META[id];
                  const isSelected = theme === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      role="radio"
                      aria-checked={isSelected}
                      data-testid={`settings-theme-option-${id}`}
                      onClick={() => onSelectTheme(id)}
                      className={`text-left rounded-2xl p-2.5 transition-all cursor-pointer border-2 flex flex-col gap-2 ${
                        isSelected
                          ? id === 'legacy'
                            ? 'skeuo-card-inset border-[#D95732] shadow-[0_0_0_2px_rgba(217,87,50,0.2)]'
                            : 'skeuo-card-inset border-[#1E7A48] dark:border-[#F07C28] shadow-[0_0_0_2px_rgba(30,122,72,0.18)] dark:shadow-[0_0_0_2px_rgba(240,124,40,0.26)]'
                          : 'skeuo-card-inset border-transparent hover:border-[#BFA988] dark:hover:border-[#46536E]'
                      }`}
                    >
                      <ThemePreviewArtwork themeId={id} compact />
                      <div className="flex items-start justify-between gap-2 px-0.5">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-display text-sm font-bold text-[#282119] dark:text-[#F2F5FA]">
                              {meta.name}
                            </span>
                            <span className="px-1.5 py-0.5 rounded text-[9px] font-bold uppercase tracking-wider bg-[#E9DEC9] dark:bg-[#232B3B] text-[#6B5A45] dark:text-[#A6B4CA]">
                              {meta.badge}
                            </span>
                          </div>
                          <p className="mt-0.5 text-[11px] text-[#635648] dark:text-[#9AA7BD] leading-snug">
                            {meta.tagline}
                          </p>
                        </div>
                        <span
                          className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 mt-0.5 ${
                            isSelected
                              ? id === 'legacy'
                                ? 'bg-[#D95732] text-white'
                                : 'bg-[#1E7A48] dark:bg-[#F07C28] text-white'
                              : 'border border-[#C2B39C] dark:border-[#3D4961]'
                          }`}
                        >
                          {isSelected && <Check className="w-3 h-3 stroke-[2.8]" aria-hidden="true" />}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Sound Effects */}
          <div className="p-5 flex items-center justify-between gap-4">
            <div>
              <h2 className="text-sm sm:text-base font-bold text-[#282119] dark:text-[#F2F5FA]">
                Sound Effects
              </h2>
              <p className="mt-0.5 text-xs sm:text-sm text-[#635648] dark:text-[#9AA7BD]">
                Gentle card flicks, trick chimes, and distinctive Rang Vapas cut cues.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={settings.soundEnabled}
              aria-label="Sound Effects"
              onClick={() => patch({ soundEnabled: !settings.soundEnabled })}
              className={`min-h-[40px] min-w-[70px] px-4 rounded-xl text-xs font-bold transition-all cursor-pointer shrink-0 ${
                settings.soundEnabled
                  ? 'skeuo-btn-emerald'
                  : 'skeuo-recessed text-[#5C4E41] dark:text-[#9CA8BE]'
              }`}
            >
              {settings.soundEnabled ? 'On' : 'Off'}
            </button>
          </div>

          {/* Vibration / Haptic Feedback */}
          <div className="p-5 flex items-center justify-between gap-4">
            <div>
              <h2 className="text-sm sm:text-base font-bold text-[#282119] dark:text-[#F2F5FA]">
                Vibration / Haptic Feedback
              </h2>
              <p className="mt-0.5 text-xs sm:text-sm text-[#635648] dark:text-[#9AA7BD]">
                Short tactile vibration on supported mobile devices when Rang Vapas occurs.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={settings.vibrationEnabled}
              aria-label="Vibration / Haptic Feedback"
              onClick={() => patch({ vibrationEnabled: !settings.vibrationEnabled })}
              className={`min-h-[40px] min-w-[70px] px-4 rounded-xl text-xs font-bold transition-all cursor-pointer shrink-0 ${
                settings.vibrationEnabled
                  ? 'skeuo-btn-emerald'
                  : 'skeuo-recessed text-[#5C4E41] dark:text-[#9CA8BE]'
              }`}
            >
              {settings.vibrationEnabled ? 'On' : 'Off'}
            </button>
          </div>

          {/* Game Animations */}
          <div className="p-5 flex items-center justify-between gap-4">
            <div>
              <h2 className="text-sm sm:text-base font-bold text-[#282119] dark:text-[#F2F5FA]">
                Game Animations
              </h2>
              <p className="mt-0.5 text-xs sm:text-sm text-[#635648] dark:text-[#9AA7BD]">
                Cutter &amp; collector highlights, card collection flights, and celebration effects.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={settings.animationsEnabled}
              aria-label="Game Animations"
              onClick={() => patch({ animationsEnabled: !settings.animationsEnabled })}
              className={`min-h-[40px] min-w-[70px] px-4 rounded-xl text-xs font-bold transition-all cursor-pointer shrink-0 ${
                settings.animationsEnabled
                  ? 'skeuo-btn-emerald'
                  : 'skeuo-recessed text-[#5C4E41] dark:text-[#9CA8BE]'
              }`}
            >
              {settings.animationsEnabled ? 'On' : 'Off'}
            </button>
          </div>

          {/* Turn Timer */}
          <div className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-sm sm:text-base font-bold text-[#282119] dark:text-[#F2F5FA]">
                Player Turn Timer
              </h2>
              <p className="mt-0.5 text-xs sm:text-sm text-[#635648] dark:text-[#9AA7BD]">
                Auto-plays a random legal card when time reaches 0.
              </p>
            </div>
            <div
              role="group"
              aria-label="Player turn timer"
              className="skeuo-segment-track inline-flex flex-wrap gap-1 p-1 rounded-xl self-start sm:self-auto"
            >
              {([0, 10, 15, 20, 30] as TurnTimerSeconds[]).map((sec) => (
                <button
                  key={sec}
                  type="button"
                  aria-pressed={settings.turnTimerSeconds === sec}
                  onClick={() => patch({ turnTimerSeconds: sec })}
                  className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-bold font-mono tabular-nums cursor-pointer transition-all ${
                    settings.turnTimerSeconds === sec
                      ? 'skeuo-segment-active-emerald'
                      : 'text-[#4E4136] dark:text-[#9CA8BE] hover:text-[#282119] dark:hover:text-[#F2F5FA]'
                  }`}
                >
                  {sec === 0 ? 'Off' : `${sec}s`}
                </button>
              ))}
            </div>
          </div>

          {/* Card Play Tap Mode */}
          <div className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-sm sm:text-base font-bold text-[#282119] dark:text-[#F2F5FA]">
                Card Selection Control
              </h2>
              <p className="mt-0.5 text-xs sm:text-sm text-[#635648] dark:text-[#9AA7BD]">
                Select &amp; Play prevents accidental card taps on mobile.
              </p>
            </div>
            <div
              role="group"
              aria-label="Card selection control"
              className="skeuo-segment-track inline-flex flex-wrap gap-1 p-1 rounded-xl self-start sm:self-auto"
            >
              {(
                [
                  { id: 'confirm', label: 'Select & Play' },
                  { id: 'single-tap', label: 'Single Tap' },
                ] as { id: PlayTapMode; label: string }[]
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={settings.playTapMode === opt.id}
                  onClick={() => patch({ playTapMode: opt.id })}
                  className={`min-h-[38px] px-3.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-all whitespace-nowrap ${
                    settings.playTapMode === opt.id
                      ? 'skeuo-segment-active-emerald'
                      : 'text-[#4E4136] dark:text-[#9CA8BE] hover:text-[#282119] dark:hover:text-[#F2F5FA]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Hand Sort Order */}
          <div className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-sm sm:text-base font-bold text-[#282119] dark:text-[#F2F5FA]">
                Hand Sort Order
              </h2>
              <p className="mt-0.5 text-xs sm:text-sm text-[#635648] dark:text-[#9AA7BD]">
                Sort cards within each suit from Ace to 2, or 2 to Ace.
              </p>
            </div>
            <div
              role="group"
              aria-label="Hand sort order"
              className="skeuo-segment-track inline-flex gap-1 p-1 rounded-xl self-start sm:self-auto"
            >
              <button
                type="button"
                aria-pressed={settings.sortOrder === 'desc'}
                onClick={() => patch({ sortOrder: 'desc' })}
                className={`min-h-[38px] px-3.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-all whitespace-nowrap ${
                  settings.sortOrder === 'desc'
                    ? 'skeuo-segment-active-emerald'
                    : 'text-[#4E4136] dark:text-[#9CA8BE] hover:text-[#282119] dark:hover:text-[#F2F5FA]'
                }`}
              >
                A → 2
              </button>
              <button
                type="button"
                aria-pressed={settings.sortOrder === 'asc'}
                onClick={() => patch({ sortOrder: 'asc' })}
                className={`min-h-[38px] px-3.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-all whitespace-nowrap ${
                  settings.sortOrder === 'asc'
                    ? 'skeuo-segment-active-emerald'
                    : 'text-[#4E4136] dark:text-[#9CA8BE] hover:text-[#282119] dark:hover:text-[#F2F5FA]'
                }`}
              >
                2 → A
              </button>
            </div>
          </div>

          {/* Local Practice Pace */}
          <div className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-sm sm:text-base font-bold text-[#282119] dark:text-[#F2F5FA]">
                Game Speed
              </h2>
              <p className="mt-0.5 text-xs sm:text-sm text-[#635648] dark:text-[#9AA7BD]">
                Bot turn speed and trick timing in Practice &amp; Pass &amp; Play. Online rooms use synchronized Normal pace.
              </p>
            </div>
            <div
              role="group"
              aria-label="Practice game pace"
              className="skeuo-segment-track inline-flex flex-wrap gap-1 p-1 rounded-xl self-start sm:self-auto"
            >
              {(
                [
                  { id: 'relaxed', label: 'Relaxed' },
                  { id: 'normal', label: 'Normal' },
                  { id: 'fast', label: 'Fast' },
                ] as { id: GameSpeed; label: string }[]
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={settings.gameSpeed === opt.id}
                  onClick={() => patch({ gameSpeed: opt.id })}
                  className={`min-h-[38px] px-3.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-all whitespace-nowrap ${
                    settings.gameSpeed === opt.id
                      ? 'skeuo-segment-active-emerald'
                      : 'text-[#4E4136] dark:text-[#9CA8BE] hover:text-[#282119] dark:hover:text-[#F2F5FA]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Auto-Continue Trick Notifications */}
          <div className="p-5 flex items-center justify-between gap-4">
            <div>
              <h2 className="text-sm sm:text-base font-bold text-[#282119] dark:text-[#F2F5FA]">
                Auto-Continue Trick Banners
              </h2>
              <p className="mt-0.5 text-xs sm:text-sm text-[#635648] dark:text-[#9AA7BD]">
                Automatically move into the next trick in local games.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={settings.autoAdvanceTricks}
              onClick={() => patch({ autoAdvanceTricks: !settings.autoAdvanceTricks })}
              className={`min-h-[40px] min-w-[74px] px-4 rounded-xl text-xs font-bold transition-all cursor-pointer shrink-0 ${
                settings.autoAdvanceTricks
                  ? 'skeuo-btn-emerald'
                  : 'skeuo-recessed text-[#5C4E41] dark:text-[#9CA8BE]'
              }`}
            >
              {settings.autoAdvanceTricks ? 'Auto' : 'Manual'}
            </button>
          </div>

          {/* Open Hands Pass-and-Play Mode */}
          <div className="p-5 flex items-center justify-between gap-4">
            <div>
              <h2 className="text-sm sm:text-base font-bold text-[#282119] dark:text-[#F2F5FA]">
                Pass-and-Play Open Hands
              </h2>
              <p className="mt-0.5 text-xs sm:text-sm text-[#635648] dark:text-[#9AA7BD]">
                Skip device handoff screens when testing all seats locally.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={settings.openHandsTesting}
              onClick={() => patch({ openHandsTesting: !settings.openHandsTesting })}
              className={`min-h-[40px] min-w-[70px] px-4 rounded-xl text-xs font-bold transition-all cursor-pointer shrink-0 ${
                settings.openHandsTesting
                  ? 'skeuo-btn-emerald'
                  : 'skeuo-recessed text-[#5C4E41] dark:text-[#9CA8BE]'
              }`}
            >
              {settings.openHandsTesting ? 'On' : 'Off'}
            </button>
          </div>

          <PWAInstallButton variant="card" />
        </SkeuoPanel>

        <div className="flex justify-end">
          <button
            type="button"
            onClick={() => onUpdate({ ...DEFAULT_SETTINGS, playerName: settings.playerName })}
            className="min-h-[42px] px-4 py-2 rounded-xl skeuo-btn-ivory text-xs font-bold text-[#282119] dark:text-[#EDF2F9] inline-flex items-center gap-2 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5 text-[#1B4930] dark:text-[#4ADE80]" />
            Reset to Defaults
          </button>
        </div>
      </main>
    </div>
  );
};
