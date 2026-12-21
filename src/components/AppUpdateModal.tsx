import React from 'react';
import { Download, RefreshCw } from 'lucide-react';
import type { AppUpdateUiMode } from '../lib/appUpdate';

export interface AppUpdateModalProps {
  mode: Exclude<AppUpdateUiMode, 'none'>;
  installedVersionLabel: string;
  availableVersionLabel: string;
  releaseNotes?: string;
  onUpdateNow: () => void;
  onLater: () => void;
}

/**
 * Themed Android update modal matching Classic, Midnight, and Legacy styles.
 * Fits compact mobile portrait (360x640 / 390x844) and landscape (844x390) viewports.
 */
export const AppUpdateModal: React.FC<AppUpdateModalProps> = ({
  mode,
  installedVersionLabel,
  availableVersionLabel,
  releaseNotes,
  onUpdateNow,
  onLater,
}) => {
  const isDownloaded = mode === 'native-downloaded';
  const isImmediate = mode === 'web-immediate';

  const title = isDownloaded
    ? 'Update Ready to Install'
    : isImmediate
      ? 'Update Required'
      : 'Update Available';

  const description = isDownloaded
    ? 'The latest version of Last Donkey has finished downloading. Restart the app to complete installation.'
    : isImmediate
      ? 'A required update for Last Donkey is available. Please update from Google Play to continue playing online.'
      : 'A new version of Last Donkey is available with gameplay improvements and bug fixes.';

  const primaryLabel = isDownloaded ? 'Restart & Install' : 'Update Now';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="app-update-modal-title"
      data-testid="app-update-modal"
      data-update-mode={mode}
      className="fixed inset-0 z-[105] flex items-center justify-center bg-[#0B1711]/70 dark:bg-black/75 backdrop-blur-[2px] p-3 sm:p-4"
    >
      <div className="w-full max-w-[360px] max-h-[90dvh] overflow-y-auto rounded-2xl border border-[#C9B387] dark:border-[#34445F] bg-[#FAF4E8] dark:bg-[#161E2B] text-[#231D17] dark:text-[#F2F5FA] shadow-[0_18px_40px_rgba(0,0,0,0.45)] p-4 sm:p-5">
        <div className="flex items-start gap-3">
          <div className="shrink-0 w-10 h-10 rounded-xl bg-gradient-to-br from-[#1F6A44] to-[#12452B] dark:from-[#2D7F53] dark:to-[#184E32] border border-[#D4AF37]/60 text-[#FAF5EB] flex items-center justify-center shadow-sm">
            {isDownloaded ? <RefreshCw className="w-5 h-5" /> : <Download className="w-5 h-5" />}
          </div>
          <div className="min-w-0 flex-1">
            <h2
              id="app-update-modal-title"
              className="font-display text-lg font-extrabold leading-tight text-[#1B4332] dark:text-[#F5E6BF]"
            >
              {title}
            </h2>
            <p className="mt-1 text-xs sm:text-[13px] leading-relaxed text-[#4E4234] dark:text-[#C8D3E4]">
              {description}
            </p>
          </div>
        </div>

        <div className="mt-3 rounded-xl border border-[#D8CBB3] dark:border-[#2C3A52] bg-[#F2E9D8] dark:bg-[#101722] px-3 py-2 text-xs space-y-1">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[#5E503F] dark:text-[#98A8C0]">Installed version</span>
            <span className="font-mono font-bold text-[#231D17] dark:text-[#E8EFF8]">
              {installedVersionLabel}
            </span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-[#5E503F] dark:text-[#98A8C0]">Available version</span>
            <span className="font-mono font-bold text-[#1B6B3F] dark:text-[#4ADE80]">
              {availableVersionLabel}
            </span>
          </div>
        </div>

        {releaseNotes && releaseNotes.trim().length > 0 && (
          <p
            data-testid="app-update-release-notes"
            className="mt-2.5 text-[11.5px] leading-snug text-[#5A4C3C] dark:text-[#B4C2D6]"
          >
            {releaseNotes.trim()}
          </p>
        )}

        <div className={`mt-4 flex gap-2 ${isImmediate ? 'flex-col' : 'flex-row-reverse'}`}>
          <button
            type="button"
            data-testid="app-update-primary-btn"
            onClick={onUpdateNow}
            className="flex-1 min-h-[42px] rounded-xl border border-[#D4AF37]/70 bg-gradient-to-b from-[#237048] to-[#154A2F] hover:from-[#2A8053] hover:to-[#195637] active:scale-[0.98] px-3 py-2 text-xs sm:text-sm font-display font-bold text-[#FAF5EB] shadow-[0_3px_0_rgba(12,48,30,0.9)] transition cursor-pointer"
          >
            {primaryLabel}
          </button>
          {!isImmediate && (
            <button
              type="button"
              data-testid="app-update-later-btn"
              onClick={onLater}
              className="flex-1 min-h-[42px] rounded-xl border border-[#CFC0A6] dark:border-[#394A67] bg-[#EFE5D1] dark:bg-[#1F2A3B] hover:bg-[#E7DAC0] dark:hover:bg-[#27354B] active:scale-[0.98] px-3 py-2 text-xs sm:text-sm font-display font-bold text-[#3E3429] dark:text-[#DCE6F5] transition cursor-pointer"
            >
              Later
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
