import React from 'react';
import { AlertTriangle, Home, Loader2, RefreshCw, WifiOff } from 'lucide-react';
import type { ConnectionStatusInfo } from '../lib/multiplayerClient';

interface ConnectionBannerProps {
  connectionInfo: ConnectionStatusInfo;
  variant: 'table' | 'lobby';
  onRetryNow?: () => void;
  onReturnHome?: () => void;
}

export const ConnectionBanner: React.FC<ConnectionBannerProps> = ({
  connectionInfo,
  variant,
  onRetryNow,
  onReturnHome,
}) => {
  const { status, attempt } = connectionInfo;
  if (status === 'connected' || status === 'superseded') return null;

  const isFailed = status === 'failed';
  const isConnecting = status === 'connecting';

  const label = isConnecting
    ? 'Connecting to room...'
    : isFailed
      ? 'Unable to reconnect to the server.'
      : attempt > 1
        ? `Reconnecting to server (attempt ${attempt})...${variant === 'table' ? ' Game continues without pausing.' : ''}`
        : `Reconnecting to server...${variant === 'table' ? ' Game continues without pausing.' : ''}`;

  const containerClasses =
    variant === 'table'
      ? isFailed
        ? 'bg-[#FFF0EC] dark:bg-[#2C1719] text-[#8E2014] dark:text-[#FCA5A5] border-b border-[#DC8F80] dark:border-[#9B342E]'
        : isConnecting
          ? 'bg-[#ECF8F0] dark:bg-[#132C21] text-[#154A2C] dark:text-[#6EE7B7] border-b border-[#96CCA9] dark:border-[#267A50]'
          : 'bg-[#FFF6DF] dark:bg-[#2A2013] text-[#593B07] dark:text-[#FDE68A] border-b border-[#DDB862] dark:border-[#926B22]'
      : isFailed
        ? 'rounded-2xl bg-[#FFF0EC] dark:bg-[#2C1719] text-[#8E2014] dark:text-[#FCA5A5] border border-[#DC8F80] dark:border-[#9B342E]'
        : isConnecting
          ? 'rounded-2xl bg-[#ECF8F0] dark:bg-[#132C21] text-[#154A2C] dark:text-[#6EE7B7] border border-[#96CCA9] dark:border-[#267A50]'
          : 'rounded-2xl bg-[#FFF6DF] dark:bg-[#2A2013] text-[#593B07] dark:text-[#FDE68A] border border-[#DDB862] dark:border-[#926B22]';

  const retryButtonClasses = isFailed ? 'skeuo-btn-danger' : 'skeuo-btn-emerald';

  return (
    <div
      role={isFailed ? 'alert' : 'status'}
      aria-live="polite"
      className={`px-3.5 py-2 text-xs font-semibold flex flex-wrap items-center justify-center sm:justify-between gap-2 z-20 ${containerClasses}`}
    >
      <div className="flex items-center gap-2 min-w-0">
        {isConnecting ? (
          <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" aria-hidden="true" />
        ) : isFailed ? (
          <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        ) : (
          <WifiOff className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        )}
        <span className="leading-snug">{label}</span>
      </div>

      {(status === 'reconnecting' || status === 'failed' || status === 'disconnected') && (
        <div className="flex items-center gap-1.5 shrink-0">
          {onRetryNow && (
            <button
              type="button"
              onClick={onRetryNow}
              className={`min-h-[32px] px-3 py-1 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer ${retryButtonClasses}`}
            >
              <RefreshCw className="w-3 h-3" aria-hidden="true" />
              Retry Now
            </button>
          )}
          {isFailed && onReturnHome && (
            <button
              type="button"
              onClick={onReturnHome}
              className="min-h-[32px] px-3 py-1 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer skeuo-btn-ivory text-[#231D17] dark:text-[#F2F5FA]"
            >
              <Home className="w-3 h-3" aria-hidden="true" />
              Home
            </button>
          )}
        </div>
      )}
    </div>
  );
};
