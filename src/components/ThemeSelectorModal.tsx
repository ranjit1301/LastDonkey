import React, { useEffect } from 'react';
import { Check, History, Moon, Palette, Sun, X } from 'lucide-react';
import { AVAILABLE_THEMES, THEME_META, type AppTheme } from '../lib/theme';
import { SkeuoPanel } from './SkeuoUI';

export interface ThemePreviewArtworkProps {
  themeId: AppTheme;
  compact?: boolean;
  className?: string;
}

/**
 * Rich miniature visual preview of each theme's real palette, lighting, buttons, and table baize.
 */
export const ThemePreviewArtwork: React.FC<ThemePreviewArtworkProps> = ({
  themeId,
  compact = false,
  className = '',
}) => {
  const heightClass = className || (compact ? 'h-24' : 'h-32 sm:h-36');

  if (themeId === 'midnight') {
    return (
      <div
        aria-hidden="true"
        className={`relative ${heightClass} w-full rounded-xl overflow-hidden border border-[#323D52] bg-[#10141C] p-2.5 flex flex-col justify-between shadow-inner theme-preview-art`}
        style={{
          backgroundImage:
            'radial-gradient(ellipse 68% 64% at 92% 10%, rgba(240, 122, 34, 0.34), transparent 72%), radial-gradient(ellipse 56% 52% at 8% 92%, rgba(212, 96, 22, 0.2), transparent 72%)',
        }}
      >
        {/* Mini top bar */}
        <div className="h-5 rounded-lg bg-[#182030]/85 border border-white/15 px-2 flex items-center justify-between theme-preview-bar">
          <div className="flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-full bg-[#242F44] border border-white/15" />
            <span className="w-9 h-1.5 rounded-full bg-[#CBD5E1]/75" />
          </div>
          <div className="flex items-center gap-1">
            <span className="w-8 h-2.5 rounded-full bg-gradient-to-b from-[#F0852A] to-[#C95A0D]" />
            <span className="w-2.5 h-2.5 rounded-full bg-[#171F30] border border-[#DFA244]" />
          </div>
        </div>

        {/* Mini 2-column panels + felt preview */}
        <div className="grid grid-cols-2 gap-2 flex-1 min-h-0 mt-2 theme-preview-body">
          <div className="rounded-lg bg-[#182030]/80 border border-white/15 p-1.5 flex flex-col justify-between min-h-0 theme-preview-col">
            <div className="h-4 sm:h-5 rounded-md bg-gradient-to-r from-[#124C30] via-[#188A52] to-[#0F5C36] border border-[#4ADE80]/60 shadow-[0_0_10px_rgba(34,197,94,0.34)] flex items-center px-1.5 gap-1 theme-preview-cta">
              <span className="w-2 h-2 rounded-full bg-[#4ADE80] shrink-0" />
              <span className="w-full max-w-10 h-1.5 rounded-full bg-white/90" />
            </div>
            <div className="h-3.5 sm:h-4 rounded-md bg-gradient-to-r from-[#B86428] to-[#7D3E14] border border-[#FBB26C]/50 flex items-center px-1.5 theme-preview-cta-sm">
              <span className="w-full max-w-11 h-1.5 rounded-full bg-[#FFF4E6]/85" />
            </div>
            <div className="flex items-center gap-1">
              <span className="flex-1 h-2.5 sm:h-3 rounded bg-[#0E1219] border border-[#2B3547]" />
              <span className="w-5 sm:w-7 h-2.5 sm:h-3 rounded bg-gradient-to-b from-[#F58A34] to-[#D65915] shrink-0" />
            </div>
          </div>

          <div className="rounded-lg bg-[#133C25] border border-[#8C7740] p-1.5 flex flex-col items-center justify-center gap-1 min-h-0 shadow-[inset_0_4px_10px_rgba(0,0,0,0.5)] theme-preview-felt">
            <div className="flex items-center gap-1">
              <span className="w-5 h-7 rounded-[4px] bg-white border border-[#CBD5E1] shadow-[0_0_8px_rgba(220,252,231,0.4)] flex items-center justify-center text-[9px] font-bold text-[#141923] theme-preview-card">
                ♠
              </span>
              <span className="w-5 h-7 rounded-[4px] bg-white border border-[#CBD5E1] shadow-[0_0_8px_rgba(220,252,231,0.4)] flex items-center justify-center text-[9px] font-bold text-[#DC2626] theme-preview-card">
                ♥
              </span>
            </div>
            <div className="w-full max-w-12 h-1.5 rounded-full bg-[#34D399]/75 theme-preview-felt-pill" />
          </div>
        </div>
      </div>
    );
  }

  if (themeId === 'legacy') {
    return (
      <div
        aria-hidden="true"
        className={`relative ${heightClass} w-full rounded-xl overflow-hidden border border-[#E2D6C4] bg-[#FAF5ED] p-2.5 flex flex-col justify-between shadow-inner theme-preview-art`}
      >
        {/* Mini original parchment header bar */}
        <div className="h-5 rounded-lg bg-[#F4ECE0] border border-[#E2D6C4] px-2 flex items-center justify-between theme-preview-bar">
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
        <div className="grid grid-cols-2 gap-2 flex-1 min-h-0 mt-2 theme-preview-body">
          <div className="rounded-lg bg-[#F4ECE0] border border-[#E2D6C4] p-1.5 flex flex-col justify-between min-h-0 theme-preview-col">
            <div className="h-4 sm:h-5 rounded-full bg-[#D95732] shadow-[0_2px_0_#A83C1E] flex items-center px-1.5 gap-1 theme-preview-cta">
              <span className="w-2 h-2 rounded-full bg-white shrink-0" />
              <span className="w-full max-w-10 h-1.5 rounded-full bg-white/95" />
            </div>
            <div className="h-3.5 sm:h-4 rounded-full bg-[#365B40] shadow-[0_2px_0_#233E2A] flex items-center px-1.5 theme-preview-cta-sm">
              <span className="w-full max-w-10 h-1.5 rounded-full bg-white/90" />
            </div>
            <div className="flex items-center gap-1">
              <span className="flex-1 h-2.5 sm:h-3 rounded bg-[#FAF5ED] border border-[#D8CBB8]" />
              <span className="w-5 sm:w-7 h-2.5 sm:h-3 rounded bg-[#261E18] shrink-0" />
            </div>
          </div>

          <div
            className="rounded-lg bg-[#1E5631] border border-[#14331E] p-1.5 flex flex-col items-center justify-between gap-1 min-h-0 shadow-inner theme-preview-felt"
            style={{
              backgroundImage:
                'radial-gradient(ellipse 80% 70% at 50% 42%, rgba(45, 118, 67, 0.55) 0%, rgba(12, 41, 22, 0.82) 100%)',
            }}
          >
            <div className="px-2 py-[1px] rounded-full bg-white text-[7px] font-bold text-[#1B1815] leading-tight shadow-xs theme-preview-suit-pill">
              Suit: ♠
            </div>
            <div className="flex items-center gap-1">
              <span className="w-5 h-6 rounded-[4px] bg-[#FCFAF6] border border-[#E5DEC9] shadow-sm flex items-center justify-center text-[9px] font-bold text-[#1B1815] theme-preview-card">
                ♠
              </span>
              <span className="w-5 h-6 rounded-[4px] bg-[#FCFAF6] border border-[#E5DEC9] shadow-sm flex items-center justify-center text-[9px] font-bold text-[#C81E1E] theme-preview-card">
                ♥
              </span>
            </div>
            <div className="w-full h-2 rounded-md bg-[#F0A500] theme-preview-felt-pill" />
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      aria-hidden="true"
      className={`relative ${heightClass} w-full rounded-xl overflow-hidden border border-[#CFC0A7] bg-[#EFE7D8] p-2.5 flex flex-col justify-between shadow-inner theme-preview-art`}
      style={{
        backgroundImage:
          'radial-gradient(ellipse 90% 80% at 50% 0%, rgba(255, 253, 247, 0.85), rgba(226, 215, 196, 0.45))',
      }}
    >
      {/* Mini top bar (Classic stadium-pill) */}
      <div className="h-5 rounded-full bg-gradient-to-b from-[#FDFBF6] to-[#F1E8D6] border border-[#B88B3A] px-2 flex items-center justify-between theme-preview-bar">
        <div className="flex items-center gap-1">
          <span className="w-2.5 h-2.5 rounded-full bg-[#EBE3D3] border border-[#B88B3A]" />
          <span className="w-9 h-1.5 rounded-full bg-[#2B2118]/75" />
        </div>
        <span className="w-2.5 h-2.5 rounded-full bg-[#165E3B] border border-[#DFC07A]" />
      </div>

      {/* Mini 2-column panels + felt preview */}
      <div className="grid grid-cols-2 gap-2 flex-1 min-h-0 mt-2 theme-preview-body">
        <div className="rounded-md bg-[#FAF6EC] border border-[#B88B3A] p-1.5 flex flex-col justify-between min-h-0 theme-preview-col">
          <div className="h-4 sm:h-5 rounded bg-gradient-to-r from-[#165E3B] to-[#0C3C24] border border-[#B88B3A] flex items-center px-1.5 gap-1 theme-preview-cta">
            <span className="w-2 h-2 rounded-full bg-white/85 shrink-0" />
            <span className="w-full max-w-10 h-1.5 rounded-full bg-white/90" />
          </div>
          <div className="h-3.5 sm:h-4 rounded bg-gradient-to-r from-[#E8BA62] to-[#C7872B] border border-[#B88B3A] flex items-center px-1.5 theme-preview-cta-sm">
            <span className="w-full max-w-11 h-1.5 rounded-full bg-[#2B2118]/75" />
          </div>
          <div className="flex items-center gap-1">
            <span className="flex-1 h-2.5 sm:h-3 rounded bg-[#EFE7D6] border border-[#DFC07A]" />
            <span className="w-5 sm:w-7 h-2.5 sm:h-3 rounded bg-gradient-to-b from-[#165E3B] to-[#0C3C24] shrink-0" />
          </div>
        </div>

        <div className="rounded-lg bg-[#22613F] border border-[#C6B496] p-1.5 flex flex-col items-center justify-center gap-1 min-h-0 shadow-[inset_0_3px_8px_rgba(7,26,15,0.45)] theme-preview-felt">
          <div className="flex items-center gap-1">
            <span className="w-5 h-7 rounded-[4px] bg-[#FFFDF8] border border-[#D8CCBA] shadow-sm flex items-center justify-center text-[9px] font-bold text-[#1F1A14] theme-preview-card">
              ♠
            </span>
            <span className="w-5 h-7 rounded-[4px] bg-[#FFFDF8] border border-[#D8CCBA] shadow-sm flex items-center justify-center text-[9px] font-bold text-[#C62828] theme-preview-card">
              ♥
            </span>
          </div>
          <div className="w-full max-w-12 h-1.5 rounded-full bg-[#E8C87A]/85 theme-preview-felt-pill" />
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
      className="fixed inset-0 z-50 flex items-center justify-center safe-modal-backdrop overflow-hidden bg-[#14110E]/55 dark:bg-[#05070B]/75 backdrop-blur-[3px]"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <SkeuoPanel
        screws
        className="theme-modal-panel w-full max-w-2xl max-h-full overflow-hidden px-4 sm:px-6 pt-4 sm:pt-5 pb-4 sm:pb-6 flex flex-col gap-3 sm:gap-4"
      >
        <div className="theme-modal-header flex items-center justify-between gap-2.5 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="theme-modal-icon w-9 h-9 sm:w-10 sm:h-10 rounded-xl sm:rounded-2xl skeuo-btn-brass flex items-center justify-center shrink-0">
              <Palette className="w-4 h-4 sm:w-5 sm:h-5" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h2
                id="theme-selector-title"
                className="font-display text-base sm:text-xl font-bold text-[#1B4930] dark:text-[#F4F7FC] leading-tight truncate"
              >
                Choose Theme
              </h2>
              <p className="text-[11px] sm:text-xs text-[#6E6051] dark:text-[#9AA7BD] leading-snug truncate">
                Personal to your device · switches instantly
              </p>
            </div>
          </div>

          <button
            type="button"
            data-testid="close-theme-modal-btn"
            onClick={onClose}
            aria-label="Close theme selector"
            className="skeuo-btn-silver w-8 h-8 sm:w-9 sm:h-9 rounded-full flex items-center justify-center text-[#2C241B] dark:text-[#E6ECF7] cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div
          role="radiogroup"
          aria-label="Application theme"
          className="theme-modal-grid grid grid-cols-1 sm:grid-cols-3 gap-2 sm:gap-3 min-h-0"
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
                className={`theme-modal-option group text-left rounded-2xl p-2 sm:p-3 transition-all cursor-pointer flex flex-row sm:flex-col items-center sm:items-stretch gap-2.5 min-w-0 ${
                  isSelected
                    ? 'skeuo-card-selected'
                    : 'skeuo-card-inset border-2 border-transparent hover:border-[#BFA988] dark:hover:border-[#46536E]'
                }`}
              >
                <div className="theme-modal-preview-wrap w-[112px] sm:w-full shrink-0">
                  <ThemePreviewArtwork themeId={themeId} className="theme-modal-preview-art h-[76px] sm:h-32 md:h-36" />
                </div>

                <div className="flex-1 min-w-0 flex items-center sm:items-start justify-between gap-2 px-0.5">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {themeId === 'midnight' ? (
                        <Moon className="w-3.5 h-3.5 text-[#D97724] dark:text-[#F5923E] shrink-0" aria-hidden="true" />
                      ) : themeId === 'legacy' ? (
                        <History className="w-3.5 h-3.5 text-[#D95732] dark:text-[#F5923E] shrink-0" aria-hidden="true" />
                      ) : (
                        <Sun className="w-3.5 h-3.5 text-[#A47A2A] dark:text-[#E5BE66] shrink-0" aria-hidden="true" />
                      )}
                      <span className="font-display text-sm sm:text-base font-bold text-[#231D17] dark:text-[#F4F7FC] leading-tight">
                        {meta.name}
                      </span>
                      <span className="px-1.5 py-0.5 rounded-md text-[9px] sm:text-[10px] font-bold uppercase tracking-wider bg-[#E9DEC9] dark:bg-[#232B3B] text-[#5C4B38] dark:text-[#B8C4D8]">
                        {meta.badge}
                      </span>
                    </div>
                    <p className="theme-modal-tagline mt-0.5 sm:mt-1 text-[11px] font-semibold text-[#4A3E32] dark:text-[#C5D0E2] leading-snug">
                      {meta.tagline}
                    </p>
                    <p className="theme-modal-desc hidden sm:block mt-0.5 text-[11px] text-[#66594A] dark:text-[#9AA8BE] leading-snug">
                      {meta.description}
                    </p>
                  </div>

                  <span
                    className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 sm:mt-0.5 transition-all ${
                      isSelected
                        ? 'skeuo-check-badge'
                        : 'border-2 border-[#B8A790] dark:border-[#46536D] bg-transparent'
                    }`}
                  >
                    {isSelected && <Check className="w-3.5 h-3.5 stroke-[3]" aria-hidden="true" />}
                  </span>
                </div>
              </button>
            );
          })}
        </div>

        <div className="theme-modal-footer flex items-center justify-between gap-3 pt-0.5 sm:pt-1 shrink-0">
          <p className="text-[11px] text-[#746555] dark:text-[#8D9AB2] truncate">
            Saved automatically on this device.
          </p>
          <button
            type="button"
            onClick={onClose}
            className="theme-modal-done-btn min-h-[38px] sm:min-h-[42px] px-5 py-1.5 sm:py-2 rounded-xl skeuo-btn-emerald midnight-action-orange text-sm font-bold cursor-pointer shrink-0"
          >
            Done
          </button>
        </div>
      </SkeuoPanel>
    </div>
  );
};
