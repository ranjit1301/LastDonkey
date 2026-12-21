export interface RetryDecision {
  shouldRetry: boolean;
  delayMs: number;
  kind: 'ok' | 'offline' | 'rate_limited' | 'cold_start' | 'timeout' | 'http_error' | 'network_error';
  message: string;
}

export const RETRYABLE_HTTP_STATUSES = new Set([429, 502, 503, 504]);
export const MAX_STARTUP_PROBE_ATTEMPTS = 5;
export const STARTUP_PROBE_TIMEOUT_MS = 18_000;
export const STARTUP_RETRY_BACKOFF_MS = [2000, 4000, 7000, 12000, 18000] as const;
export const MAX_RETRY_AFTER_MS = 30_000;

export function isRetryableServerStatus(status: number): boolean {
  return RETRYABLE_HTTP_STATUSES.has(status);
}

export function parseRetryAfterMs(headerValue: string | null | undefined, nowMs: number = Date.now()): number | null {
  if (!headerValue) return null;
  const trimmed = headerValue.trim();
  if (/^\d+$/.test(trimmed)) {
    const secs = Number(trimmed);
    if (!Number.isFinite(secs) || secs <= 0) return null;
    return Math.min(MAX_RETRY_AFTER_MS, Math.max(1000, secs * 1000));
  }
  const parsedDate = Date.parse(trimmed);
  if (!Number.isNaN(parsedDate)) {
    const delta = parsedDate - nowMs;
    if (delta > 0) {
      return Math.min(MAX_RETRY_AFTER_MS, Math.max(1000, delta));
    }
  }
  return null;
}

export function evaluateServerProbeOutcome(params: {
  attempt: number;
  maxAttempts?: number;
  isOnline: boolean;
  status?: number | null;
  retryAfterHeader?: string | null;
  isTimeout?: boolean;
  nowMs?: number;
}): RetryDecision {
  const maxAttempts = params.maxAttempts ?? MAX_STARTUP_PROBE_ATTEMPTS;
  const status = params.status ?? null;

  if (!params.isOnline) {
    return {
      shouldRetry: false,
      delayMs: 0,
      kind: 'offline',
      message: 'No internet connection detected. Check your Wi-Fi or mobile data and tap Retry.',
    };
  }

  if (status !== null && status >= 200 && status < 300) {
    return {
      shouldRetry: false,
      delayMs: 0,
      kind: 'ok',
      message: 'Connected.',
    };
  }

  const canRetry = params.attempt < maxAttempts;
  const backoffIndex = Math.min(Math.max(0, params.attempt - 1), STARTUP_RETRY_BACKOFF_MS.length - 1);
  const fallbackDelay = STARTUP_RETRY_BACKOFF_MS[backoffIndex];
  const retryAfterMs = parseRetryAfterMs(params.retryAfterHeader, params.nowMs);
  const delayMs = retryAfterMs ?? fallbackDelay;

  if (status === 429) {
    return {
      shouldRetry: canRetry,
      delayMs: canRetry ? delayMs : 0,
      kind: 'rate_limited',
      message: canRetry
        ? 'Server is temporarily busy. Waiting briefly before retrying…'
        : 'Server is temporarily busy (HTTP 429). Wait a moment and tap Retry.',
    };
  }

  if (status !== null && (status === 502 || status === 503 || status === 504)) {
    return {
      shouldRetry: canRetry,
      delayMs: canRetry ? delayMs : 0,
      kind: 'cold_start',
      message: 'Server is starting. Please wait…',
    };
  }

  if (params.isTimeout) {
    return {
      shouldRetry: canRetry,
      delayMs: canRetry ? delayMs : 0,
      kind: 'timeout',
      message: 'Server is starting. Please wait…',
    };
  }

  if (status !== null && status >= 400) {
    return {
      shouldRetry: false,
      delayMs: 0,
      kind: 'http_error',
      message: `Server returned an unexpected error (HTTP ${status}).`,
    };
  }

  return {
    shouldRetry: canRetry,
    delayMs: canRetry ? delayMs : 0,
    kind: 'network_error',
    message: canRetry
      ? 'Connecting to server…'
      : 'Could not reach the game server. Tap Retry to try again.',
  };
}
