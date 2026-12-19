import React, { useEffect, useState } from 'react';
import { Check, Palette, RotateCcw } from 'lucide-react';
import { PWAInstallButton } from '../components/PWAInstallButton';
import { SkeuoPanel, SkeuoTopBar } from '../components/SkeuoUI';
import { ThemePreviewArtwork } from '../components/ThemeSelectorModal';
import {
  formatAppVersionLabel,
  resolveAppVersionInfo,
  type ResolvedAppVersionInfo,
} from '../lib/appVersion';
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
  const [versionInfo, setVersionInfo] = useState<ResolvedAppVersionInfo | null>(null);

  useEffect(() => {
    let cancelled = false;
    void resolveAppVersionInfo().then((resolved) => {
      if (!cancelled) {
        setVersionInfo(resolved);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const versionLabel = versionInfo ? formatAppVersionLabel(versionInfo) : null;

  const patch = (partial: Partial<AppSettings>) => {
    onUpdate({ ...settings, ...partial });
  };

  return (
    <div className="min-h-dvh skeuo-canvas flex flex-col safe-px-screen">
      <SkeuoTopBar
        title="Settings"
        subtitle="Theme, audio, card controls, timers & device preferences"
        onBack={onBack}
        backLabel={backLabel}
      />

      <main className="flex-1 w-full max-w-3xl mx-auto px-3 sm:px-6 safe-pb-main pt-2 space-y-5">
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
                      className={`text-left rounded-2xl p-2.5 transition-all cursor-pointer flex flex-col gap-2 ${
                        isSelected
                          ? 'skeuo-card-selected'
                          : 'skeuo-card-inset border-2 border-transparent hover:border-[#BFA988] dark:hover:border-[#46536E]'
                      }`}
                    >
                      <ThemePreviewArtwork themeId={id} compact />
                      <div className="flex items-start justify-between gap-2 px-0.5">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-display text-sm font-bold text-[#282119] dark:text-[#F2F5FA]">
                              {meta.name}
                            </span>
                            <span className="px-1.5 py-0.5 rounded text-[9px] font-bold uppercase tracking-wider bg-[#E9DEC9] dark:bg-[#232B3B] text-[#5C4B38] dark:text-[#B8C4D8]">
                              {meta.badge}
                            </span>
                          </div>
                          <p className="mt-0.5 text-[11px] text-[#5A4E40] dark:text-[#B2C0D4] leading-snug">
                            {meta.tagline}
                          </p>
                        </div>
                        <span
                          className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 mt-0.5 transition-all ${
                            isSelected
                              ? 'skeuo-check-badge'
                              : 'border-2 border-[#B8A790] dark:border-[#46536D]'
                          }`}
                        >
                          {isSelected && <Check className="w-3 h-3 stroke-[3]" aria-hidden="true" />}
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
              className={`min-h-[40px] min-w-[78px] px-3.5 rounded-xl text-xs font-bold transition-all cursor-pointer shrink-0 inline-flex items-center justify-center gap-1.5 ${
                settings.soundEnabled
                  ? 'skeuo-option-selected'
                  : 'skeuo-recessed text-[#5C4E41] dark:text-[#9CA8BE]'
              }`}
            >
              {settings.soundEnabled && <Check className="w-3.5 h-3.5 stroke-[3] shrink-0" aria-hidden="true" />}
              <span>{settings.soundEnabled ? 'On' : 'Off'}</span>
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
              className={`min-h-[40px] min-w-[78px] px-3.5 rounded-xl text-xs font-bold transition-all cursor-pointer shrink-0 inline-flex items-center justify-center gap-1.5 ${
                settings.vibrationEnabled
                  ? 'skeuo-option-selected'
                  : 'skeuo-recessed text-[#5C4E41] dark:text-[#9CA8BE]'
              }`}
            >
              {settings.vibrationEnabled && <Check className="w-3.5 h-3.5 stroke-[3] shrink-0" aria-hidden="true" />}
              <span>{settings.vibrationEnabled ? 'On' : 'Off'}</span>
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
              className={`min-h-[40px] min-w-[78px] px-3.5 rounded-xl text-xs font-bold transition-all cursor-pointer shrink-0 inline-flex items-center justify-center gap-1.5 ${
                settings.animationsEnabled
                  ? 'skeuo-option-selected'
                  : 'skeuo-recessed text-[#5C4E41] dark:text-[#9CA8BE]'
              }`}
            >
              {settings.animationsEnabled && <Check className="w-3.5 h-3.5 stroke-[3] shrink-0" aria-hidden="true" />}
              <span>{settings.animationsEnabled ? 'On' : 'Off'}</span>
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
              {([0, 10, 15, 20, 30] as TurnTimerSeconds[]).map((sec) => {
                const active = settings.turnTimerSeconds === sec;
                return (
                  <button
                    key={sec}
                    type="button"
                    aria-pressed={active}
                    onClick={() => patch({ turnTimerSeconds: sec })}
                    className={`min-h-[38px] px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-bold font-mono tabular-nums cursor-pointer transition-all inline-flex items-center justify-center gap-1 ${
                      active
                        ? 'skeuo-option-selected'
                        : 'text-[#4E4136] dark:text-[#9CA8BE] hover:text-[#282119] dark:hover:text-[#F2F5FA]'
                    }`}
                  >
                    {active && <Check className="w-3.5 h-3.5 stroke-[3] shrink-0" aria-hidden="true" />}
                    <span>{sec === 0 ? 'Off' : `${sec}s`}</span>
                  </button>
                );
              })}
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
              ).map((opt) => {
                const active = settings.playTapMode === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => patch({ playTapMode: opt.id })}
                    className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-all whitespace-nowrap inline-flex items-center justify-center gap-1.5 ${
                      active
                        ? 'skeuo-option-selected'
                        : 'text-[#4E4136] dark:text-[#9CA8BE] hover:text-[#282119] dark:hover:text-[#F2F5FA]'
                    }`}
                  >
                    {active && <Check className="w-3.5 h-3.5 stroke-[3] shrink-0" aria-hidden="true" />}
                    <span>{opt.label}</span>
                  </button>
                );
              })}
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
                className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-all whitespace-nowrap inline-flex items-center justify-center gap-1.5 ${
                  settings.sortOrder === 'desc'
                    ? 'skeuo-option-selected'
                    : 'text-[#4E4136] dark:text-[#9CA8BE] hover:text-[#282119] dark:hover:text-[#F2F5FA]'
                }`}
              >
                {settings.sortOrder === 'desc' && (
                  <Check className="w-3.5 h-3.5 stroke-[3] shrink-0" aria-hidden="true" />
                )}
                <span>A → 2</span>
              </button>
              <button
                type="button"
                aria-pressed={settings.sortOrder === 'asc'}
                onClick={() => patch({ sortOrder: 'asc' })}
                className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-all whitespace-nowrap inline-flex items-center justify-center gap-1.5 ${
                  settings.sortOrder === 'asc'
                    ? 'skeuo-option-selected'
                    : 'text-[#4E4136] dark:text-[#9CA8BE] hover:text-[#282119] dark:hover:text-[#F2F5FA]'
                }`}
              >
                {settings.sortOrder === 'asc' && (
                  <Check className="w-3.5 h-3.5 stroke-[3] shrink-0" aria-hidden="true" />
                )}
                <span>2 → A</span>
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
              ).map((opt) => {
                const active = settings.gameSpeed === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => patch({ gameSpeed: opt.id })}
                    className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-all whitespace-nowrap inline-flex items-center justify-center gap-1.5 ${
                      active
                        ? 'skeuo-option-selected'
                        : 'text-[#4E4136] dark:text-[#9CA8BE] hover:text-[#282119] dark:hover:text-[#F2F5FA]'
                    }`}
                  >
                    {active && <Check className="w-3.5 h-3.5 stroke-[3] shrink-0" aria-hidden="true" />}
                    <span>{opt.label}</span>
                  </button>
                );
              })}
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
              className={`min-h-[40px] min-w-[82px] px-3.5 rounded-xl text-xs font-bold transition-all cursor-pointer shrink-0 inline-flex items-center justify-center gap-1.5 ${
                settings.autoAdvanceTricks
                  ? 'skeuo-option-selected'
                  : 'skeuo-recessed text-[#5C4E41] dark:text-[#9CA8BE]'
              }`}
            >
              {settings.autoAdvanceTricks && (
                <Check className="w-3.5 h-3.5 stroke-[3] shrink-0" aria-hidden="true" />
              )}
              <span>{settings.autoAdvanceTricks ? 'Auto' : 'Manual'}</span>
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
              className={`min-h-[40px] min-w-[78px] px-3.5 rounded-xl text-xs font-bold transition-all cursor-pointer shrink-0 inline-flex items-center justify-center gap-1.5 ${
                settings.openHandsTesting
                  ? 'skeuo-option-selected'
                  : 'skeuo-recessed text-[#5C4E41] dark:text-[#9CA8BE]'
              }`}
            >
              {settings.openHandsTesting && (
                <Check className="w-3.5 h-3.5 stroke-[3] shrink-0" aria-hidden="true" />
              )}
              <span>{settings.openHandsTesting ? 'On' : 'Off'}</span>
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

        {versionInfo && versionLabel && (
          <footer
            data-testid="settings-app-version"
            data-version-platform={versionInfo.platform}
            className="pt-1 pb-1 text-center text-[11px] font-medium tracking-wide text-[#6E6050]/85 dark:text-[#8A97AD]/85 select-text tabular-nums"
          >
            {versionLabel}
          </footer>
        )}
      </main>
    </div>
  );
};
