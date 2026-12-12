import React, { useEffect } from 'react';
import { Check, History, Moon, Palette, Sun, X } from 'lucide-react';
import { AVAILABLE_THEMES, THEME_META, type AppTheme } from '../lib/theme';
import { SkeuoPanel } from './SkeuoUI';

export interface ThemePreviewArtworkProps {
  themeId: AppTheme;
  compact?: boolean;
}

/**
 * Rich miniature visual preview of each theme's real palette, lighting, buttons, and table baize.
 */
export const ThemePreviewArtwork: React.FC<ThemePreviewArtworkProps> = ({
  themeId,
  compact = false,
}) => {
  const heightClass = compact ? 'h-24' : 'h-32 sm:h-36';

  if (themeId === 'midnight') {
    return (
      <div
        aria-hidden="true"
        className={`relative ${heightClass} w-full rounded-xl overflow-hidden border border-[#323D52] bg-[#10141C] p-2.5 flex flex-col justify-between shadow-inner`}
        style={{
          backgroundImage:
            'radial-gradient(ellipse 68% 64% at 92% 10%, rgba(240, 122, 34, 0.34), transparent 72%), radial-gradient(ellipse 56% 52% at 8% 92%, rgba(212, 96, 22, 0.2), transparent 72%)',
        }}
      >
        {/* Mini top bar */}
        <div className="h-5 rounded-lg bg-[#1A202D] border border-[#2F394D] px-2 flex items-center justify-between">
          <div className="flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-full bg-[#2B3446] border border-[#42506A]" />
            <span className="w-9 h-1.5 rounded-full bg-[#CBD5E1]/70" />
          </div>
          <div className="flex items-center gap-1">
            <span className="w-8 h-2.5 rounded-full bg-gradient-to-b from-[#F58A34] to-[#D65915]" />
            <span className="w-2.5 h-2.5 rounded-full bg-[#2E384B] border border-[#47556F]" />
          </div>
        </div>

        {/* Mini 2-column panels + felt preview */}
        <div className="grid grid-cols-2 gap-2 flex-1 mt-2">
          <div className="rounded-lg bg-[#171C27]/95 border border-[#2C3548] p-1.5 flex flex-col justify-between">
            <div className="h-4 sm:h-5 rounded-md bg-gradient-to-r from-[#145535] via-[#1E7C4C] to-[#114229] border border-[#35C57A]/80 shadow-[0_0_10px_rgba(46,204,113,0.3)] flex items-center px-1.5 gap-1">
              <span className="w-2 h-2 rounded-full bg-[#4ADE80]" />
              <span className="w-10 h-1.5 rounded-full bg-white/85" />
            </div>
            <div className="h-3.5 sm:h-4 rounded-md bg-gradient-to-r from-[#36251B] to-[#1D222E] border border-[#8A5A32]/75 flex items-center px-1.5">
              <span className="w-11 h-1.5 rounded-full bg-[#E5E7EB]/70" />
            </div>
            <div className="flex items-center gap-1">
              <span className="flex-1 h-2.5 sm:h-3 rounded bg-[#0E1219] border border-[#2B3547]" />
              <span className="w-6 sm:w-7 h-2.5 sm:h-3 rounded bg-gradient-to-b from-[#F58A34] to-[#D65915]" />
            </div>
          </div>

          <div className="rounded-lg bg-[#133C25] border border-[#8C7740] p-1.5 flex flex-col items-center justify-center gap-1 shadow-[inset_0_4px_10px_rgba(0,0,0,0.5)]">
            <div className="flex items-center gap-1">
              <span className="w-5 h-7 rounded-[4px] bg-white border border-[#CBD5E1] shadow-[0_0_8px_rgba(220,252,231,0.4)] flex items-center justify-center text-[9px] font-bold text-[#141923]">
                ♠
              </span>
              <span className="w-5 h-7 rounded-[4px] bg-white border border-[#CBD5E1] shadow-[0_0_8px_rgba(220,252,231,0.4)] flex items-center justify-center text-[9px] font-bold text-[#DC2626]">
                ♥
              </span>
            </div>
            <div className="w-12 h-1.5 rounded-full bg-[#34D399]/75" />
          </div>
        </div>
      </div>
    );
  }

  if (themeId === 'legacy') {
    return (
      <div
        aria-hidden="true"
        className={`relative ${heightClass} w-full rounded-xl overflow-hidden border border-[#E2D6C4] bg-[#FAF5ED] p-2.5 flex flex-col justify-between shadow-inner`}
      >
        {/* Mini original parchment header bar */}
        <div className="h-5 rounded-lg bg-[#F4ECE0] border border-[#E2D6C4] px-2 flex items-center justify-between">
          <div className="flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-full bg-[#EFE6D8] border border-[#DDD1BE]" />
            <span className="w-9 h-1.5 rounded-full bg-[#D95732]/85" />
          </div>
          <div className="flex items-center gap-1">
            <span className="w-8 h-2.5 rounded-full bg-[#D95732] shadow-[0_1.5px_0_#A83C1E]" />
            <span className="w-2.5 h-2.5 rounded-full bg-[#365B40]" />
          </div>
        </div>

        {/* Mini original parchment CTA column + dark green wool-felt table */}
        <div className="grid grid-cols-2 gap-2 flex-1 mt-2">
          <div className="rounded-lg bg-[#F4ECE0] border border-[#E2D6C4] p-1.5 flex flex-col justify-between">
            <div className="h-4 sm:h-5 rounded-full bg-[#D95732] shadow-[0_2px_0_#A83C1E] flex items-center px-1.5 gap-1">
              <span className="w-2 h-2 rounded-full bg-white" />
              <span className="w-10 h-1.5 rounded-full bg-white/95" />
            </div>
            <div className="h-3.5 sm:h-4 rounded-full bg-[#365B40] shadow-[0_2px_0_#233E2A] flex items-center px-1.5">
              <span className="w-10 h-1.5 rounded-full bg-white/90" />
            </div>
            <div className="flex items-center gap-1">
              <span className="flex-1 h-2.5 sm:h-3 rounded bg-[#FAF5ED] border border-[#D8CBB8]" />
              <span className="w-6 sm:w-7 h-2.5 sm:h-3 rounded bg-[#261E18]" />
            </div>
          </div>

          <div
            className="rounded-lg bg-[#1E5631] border border-[#14331E] p-1.5 flex flex-col items-center justify-between gap-1 shadow-inner"
            style={{
              backgroundImage:
                'radial-gradient(ellipse 80% 70% at 50% 42%, rgba(45, 118, 67, 0.55) 0%, rgba(12, 41, 22, 0.82) 100%)',
            }}
          >
            <div className="px-2 py-[1px] rounded-full bg-white text-[7px] font-bold text-[#1B1815] leading-tight shadow-xs">
              Suit: ♠
            </div>
            <div className="flex items-center gap-1">
              <span className="w-5 h-6 rounded-[4px] bg-[#FCFAF6] border border-[#E5DEC9] shadow-sm flex items-center justify-center text-[9px] font-bold text-[#1B1815]">
                ♠
              </span>
              <span className="w-5 h-6 rounded-[4px] bg-[#FCFAF6] border border-[#E5DEC9] shadow-sm flex items-center justify-center text-[9px] font-bold text-[#C81E1E]">
                ♥
              </span>
            </div>
            <div className="w-full h-2 rounded-md bg-[#F0A500]" />
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      aria-hidden="true"
      className={`relative ${heightClass} w-full rounded-xl overflow-hidden border border-[#CFC0A7] bg-[#EFE7D8] p-2.5 flex flex-col justify-between shadow-inner`}
      style={{
        backgroundImage:
          'radial-gradient(ellipse 90% 80% at 50% 0%, rgba(255, 253, 247, 0.85), rgba(226, 215, 196, 0.45))',
      }}
    >
      {/* Mini top bar */}
      <div className="h-5 rounded-lg bg-gradient-to-b from-[#F8F4EC] to-[#E3DACB] border border-[#C6B9A4] px-2 flex items-center justify-between">
        <div className="flex items-center gap-1">
          <span className="w-2.5 h-2.5 rounded-full bg-[#DFD6C7] border border-[#B7A995]" />
          <span className="w-9 h-1.5 rounded-full bg-[#4A3F33]/65" />
        </div>
        <div className="flex items-center gap-1">
          <span className="w-8 h-2.5 rounded-full bg-gradient-to-b from-[#2E7E52] to-[#175031]" />
          <span className="w-2.5 h-2.5 rounded-full bg-[#1C5C3A] border border-[#D4B05F]" />
        </div>
      </div>

      {/* Mini 2-column panels + felt preview */}
      <div className="grid grid-cols-2 gap-2 flex-1 mt-2">
        <div className="rounded-lg bg-[#FAF6EE] border border-[#D4C7B2] p-1.5 flex flex-col justify-between">
          <div className="h-4 sm:h-5 rounded-md bg-gradient-to-b from-[#318357] to-[#154A2E] border border-[#0E3822] flex items-center px-1.5 gap-1">
            <span className="w-2 h-2 rounded-full bg-white/80" />
            <span className="w-10 h-1.5 rounded-full bg-white/85" />
          </div>
          <div className="h-3.5 sm:h-4 rounded-md bg-gradient-to-b from-[#FFFFFF] to-[#EEE5D5] border border-[#C8B9A0] flex items-center px-1.5">
            <span className="w-11 h-1.5 rounded-full bg-[#4A3F33]/55" />
          </div>
          <div className="flex items-center gap-1">
            <span className="flex-1 h-2.5 sm:h-3 rounded bg-[#EAE1D1] border border-[#C8B9A0]" />
            <span className="w-6 sm:w-7 h-2.5 sm:h-3 rounded bg-gradient-to-b from-[#2E7E52] to-[#154A2E]" />
          </div>
        </div>

        <div className="rounded-lg bg-[#22613F] border border-[#C6B496] p-1.5 flex flex-col items-center justify-center gap-1 shadow-[inset_0_3px_8px_rgba(7,26,15,0.45)]">
          <div className="flex items-center gap-1">
            <span className="w-5 h-7 rounded-[4px] bg-[#FFFDF8] border border-[#D8CCBA] shadow-sm flex items-center justify-center text-[9px] font-bold text-[#1F1A14]">
              ♠
            </span>
            <span className="w-5 h-7 rounded-[4px] bg-[#FFFDF8] border border-[#D8CCBA] shadow-sm flex items-center justify-center text-[9px] font-bold text-[#C62828]">
              ♥
            </span>
          </div>
          <div className="w-12 h-1.5 rounded-full bg-[#E8C87A]/85" />
        </div>
      </div>
    </div>
  );
};

interface ThemeSelectorModalProps {
  open: boolean;
  activeTheme: AppTheme;
  onSelectTheme: (theme: AppTheme) => void;
  onClose: () => void;
}

export const ThemeSelectorModal: React.FC<ThemeSelectorModalProps> = ({
  open,
  activeTheme,
  onSelectTheme,
  onClose,
}) => {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="theme-selector-title"
      data-testid="theme-selector-modal"
      className="fixed inset-0 z-50 flex items-center justify-center px-4 pt-[calc(env(safe-area-inset-top,0px)+1rem)] pb-[calc(env(safe-area-inset-bottom,0px)+1rem)] bg-[#14110E]/55 dark:bg-[#05070B]/75 backdrop-blur-[3px]"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <SkeuoPanel
        screws
        className="w-full max-w-2xl max-h-[90dvh] overflow-y-auto px-5 sm:px-6 pt-5 pb-6 space-y-4"
      >
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-10 h-10 rounded-2xl skeuo-btn-brass flex items-center justify-center shrink-0">
              <Palette className="w-5 h-5" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h2
                id="theme-selector-title"
                className="font-display text-lg sm:text-xl font-bold text-[#1B4930] dark:text-[#F4F7FC] leading-tight"
              >
                Choose Theme
              </h2>
              <p className="text-xs text-[#6E6051] dark:text-[#9AA7BD] leading-snug">
                Personal to your device · switches instantly
              </p>
            </div>
          </div>

          <button
            type="button"
            data-testid="close-theme-modal-btn"
            onClick={onClose}
            aria-label="Close theme selector"
            className="skeuo-btn-silver w-9 h-9 rounded-full flex items-center justify-center text-[#2C241B] dark:text-[#E6ECF7] cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div
          role="radiogroup"
          aria-label="Application theme"
          className="grid grid-cols-1 sm:grid-cols-3 gap-3"
        >
          {AVAILABLE_THEMES.map((themeId) => {
            const meta = THEME_META[themeId];
            const isSelected = activeTheme === themeId;
            return (
              <button
                key={themeId}
                type="button"
                role="radio"
                aria-checked={isSelected}
                data-testid={`theme-option-${themeId}`}
                onClick={() => onSelectTheme(themeId)}
                className={`group text-left rounded-2xl p-3 transition-all cursor-pointer border-2 flex flex-col gap-2.5 ${
                  isSelected
                    ? themeId === 'legacy'
                      ? 'skeuo-card-inset border-[#D95732] shadow-[0_0_0_2px_rgba(217,87,50,0.22)]'
                      : 'skeuo-card-inset border-[#1E7A48] dark:border-[#F07C28] shadow-[0_0_0_2px_rgba(30,122,72,0.2)] dark:shadow-[0_0_0_2px_rgba(240,124,40,0.28)]'
                    : 'skeuo-card-inset border-transparent hover:border-[#BFA988] dark:hover:border-[#46536E]'
                }`}
              >
                <ThemePreviewArtwork themeId={themeId} />

                <div className="flex items-start justify-between gap-2 px-0.5">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {themeId === 'midnight' ? (
                        <Moon className="w-3.5 h-3.5 text-[#D97724] dark:text-[#F5923E] shrink-0" aria-hidden="true" />
                      ) : themeId === 'legacy' ? (
                        <History className="w-3.5 h-3.5 text-[#D95732] dark:text-[#F5923E] shrink-0" aria-hidden="true" />
                      ) : (
                        <Sun className="w-3.5 h-3.5 text-[#A47A2A] dark:text-[#E5BE66] shrink-0" aria-hidden="true" />
                      )}
                      <span className="font-display text-base font-bold text-[#231D17] dark:text-[#F4F7FC] leading-tight">
                        {meta.name}
                      </span>
                      <span className="px-1.5 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider bg-[#E9DEC9] dark:bg-[#232B3B] text-[#6B5A45] dark:text-[#A6B4CA]">
                        {meta.badge}
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] font-semibold text-[#5C4F41] dark:text-[#B4C0D4]">
                      {meta.tagline}
                    </p>
                    <p className="mt-0.5 text-[11px] text-[#756757] dark:text-[#8A98B0] leading-snug">
                      {meta.description}
                    </p>
                  </div>

                  <span
                    className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 mt-0.5 transition-colors ${
                      isSelected
                        ? themeId === 'legacy'
                          ? 'bg-[#D95732] text-white shadow-sm'
                          : 'bg-[#1E7A48] dark:bg-[#F07C28] text-white shadow-sm'
                        : 'border border-[#C2B39C] dark:border-[#3D4961] bg-transparent'
                    }`}
                  >
                    {isSelected && <Check className="w-3.5 h-3.5 stroke-[2.8]" aria-hidden="true" />}
                  </span>
                </div>
              </button>
            );
          })}
        </div>

        <div className="flex items-center justify-between gap-3 pt-1">
          <p className="text-[11px] text-[#746555] dark:text-[#8D9AB2]">
            Saved automatically on this device.
          </p>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[42px] px-5 py-2 rounded-xl skeuo-btn-emerald midnight-action-orange text-sm font-bold cursor-pointer shrink-0"
          >
            Done
          </button>
        </div>
      </SkeuoPanel>
    </div>
  );
};
