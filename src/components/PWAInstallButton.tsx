import React, { useState } from 'react';
import { Download, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { SkeuoPanel } from './SkeuoUI';

interface PWAInstallButtonProps {
  variant?: 'header' | 'card';
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ variant = 'header' }) => {
  const { isInstallable, isInstalled, isIOS, isAndroid, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  // Automatically suppress once running in standalone installed mode
  if (isInstalled) {
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      await install();
      return;
    }
    setShowGuide(true);
  };

  const buttonLabel = isInstallable
    ? 'Install App'
    : isIOS
      ? 'Install on iPhone'
      : 'Get Android App';

  return (
    <>
      {variant === 'header' ? (
        <button
          type="button"
          onClick={handleClick}
          aria-label={buttonLabel}
          title={buttonLabel}
          className="w-10 h-10 sm:w-auto sm:min-h-[42px] sm:px-4 sm:py-2 rounded-full skeuo-btn-emerald midnight-action-orange text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
        >
          <Download className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span className="hidden sm:inline">{buttonLabel}</span>
        </button>
      ) : (
        <div className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-sm sm:text-base font-bold text-[#282119] dark:text-[#F2F5FA] flex items-center gap-2">
              <Smartphone className="w-4 h-4 text-[#1B4930] dark:text-[#4ADE80]" />
              Android &amp; Home Screen App
            </h2>
            <p className="mt-0.5 text-xs sm:text-sm text-[#635648] dark:text-[#9AA7BD]">
              Install Last Donkey full-screen on your phone for offline Practice vs Bots and Play
              Store packaging readiness.
            </p>
          </div>
          <button
            type="button"
            onClick={handleClick}
            className="min-h-[42px] px-4 py-2 rounded-xl skeuo-btn-emerald midnight-action-orange text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer shrink-0 whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            {buttonLabel}
          </button>
        </div>
      )}

      {showGuide && (
        <div
          className="fixed inset-0 z-50 bg-[#1B1610]/60 dark:bg-[#05070B]/75 backdrop-blur-[2px] flex items-center justify-center safe-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="install-guide-title"
        >
          <SkeuoPanel screws className="w-full max-w-md text-[#282119] dark:text-[#F2F5FA] p-6">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-2xl skeuo-btn-emerald midnight-action-orange flex items-center justify-center shrink-0">
                  <Smartphone className="w-5 h-5" />
                </div>
                <div>
                  <h3
                    id="install-guide-title"
                    className="font-display text-xl font-bold text-[#282119] dark:text-[#F4F7FC]"
                  >
                    {isIOS ? 'Install on iPhone / iPad' : 'Install on Android & Play Store'}
                  </h3>
                  <p className="text-xs text-[#635648] dark:text-[#9AA7BD]">
                    Last Donkey is ready as an installable mobile app (PWA)
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                aria-label="Close install instructions"
                className="w-8 h-8 rounded-full skeuo-btn-silver text-[#282119] dark:text-[#E6ECF7] flex items-center justify-center cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {isIOS ? (
              <ol className="mt-4 space-y-2.5 text-sm text-[#3A2E25] dark:text-[#C5D0E2] leading-relaxed list-decimal list-inside">
                <li>
                  Open this game URL in <strong>Safari</strong>.
                </li>
                <li>
                  Tap the <strong>Share</strong> icon in the bottom toolbar.
                </li>
                <li>
                  Scroll down and tap <strong>Add to Home Screen</strong>.
                </li>
              </ol>
            ) : (
              <div className="mt-4 space-y-3.5 text-sm text-[#3A2E25] dark:text-[#C5D0E2] leading-relaxed">
                <div className="rounded-2xl skeuo-card-inset p-4">
                  <h4 className="font-bold text-[#282119] dark:text-[#F4F7FC]">
                    1. Install directly on Android right now
                  </h4>
                  <p className="mt-1 text-xs sm:text-sm text-[#5C4E41] dark:text-[#A5B2C7]">
                    Open your shared game link in <strong>Google Chrome</strong> on Android, tap
                    the <strong>⋮ menu</strong> at the top-right, and choose{' '}
                    <strong>Install app</strong> (or <strong>Add to Home screen</strong>). It runs
                    full-screen like a native app and works offline for Practice vs Bots.
                  </p>
                  {!isAndroid && (
                    <p className="mt-1.5 text-xs text-[#635648] dark:text-[#8E9CB4]">
                      Tip: You can also open the app outside the preview frame in Chrome to trigger
                      the 1-tap Install button.
                    </p>
                  )}
                </div>

                <div className="rounded-2xl skeuo-card-inset p-4">
                  <h4 className="font-bold text-[#282119] dark:text-[#F4F7FC]">
                    2. Publish to Google Play Store (.aab)
                  </h4>
                  <p className="mt-1 text-xs sm:text-sm text-[#5C4E41] dark:text-[#A5B2C7]">
                    This app already includes a complete Web App Manifest, service worker, and
                    maskable Android icons. Once published to your live HTTPS URL, enter that URL
                    at <strong>pwabuilder.com</strong> (or use Google’s <strong>Bubblewrap</strong>{' '}
                    CLI) to generate a signed Android App Bundle (<code>.aab</code>) ready to
                    upload to Google Play Console.
                  </p>
                </div>
              </div>
            )}

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="mt-5 w-full min-h-[46px] rounded-full skeuo-btn-emerald midnight-action-orange font-bold text-sm cursor-pointer"
            >
              Got it
            </button>
          </SkeuoPanel>
        </div>
      )}
    </>
  );
};
