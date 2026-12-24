export type ProbeDiagnosticCode =
  | 'OK'
  | 'OFFLINE'
  | 'HTTP_429'
  | 'HTTP_502'
  | 'HTTP_503'
  | 'HTTP_504'
  | 'HTTP_ERROR'
  | 'NET_TIMEOUT'
  | 'NET_ERROR'
  | 'BAD_HEALTH_PAYLOAD'
  | 'SHUTTING_DOWN';

export interface RetryDecision {
  shouldRetry: boolean;
  delayMs: number;
  kind: 'ok' | 'offline' | 'rate_limited' | 'cold_start' | 'timeout' | 'http_error' | 'network_error';
  diagnosticCode: ProbeDiagnosticCode;
  message: string;
}

export const RETRYABLE_HTTP_STATUSES = new Set([429, 502, 503, 504]);
export const MAX_STARTUP_PROBE_ATTEMPTS = 12;
export const MAX_RECOVERY_WINDOW_MS = 180_000;
export const STARTUP_PROBE_TIMEOUT_MS = 18_000;
export const STARTUP_RETRY_BACKOFF_MS = [3000, 5000, 8000, 12000, 18000, 25000, 30000] as const;
export const MAX_RETRY_AFTER_MS = 30_000;

export function isRetryableServerStatus(status: number): boolean {
  return RETRYABLE_HTTP_STATUSES.has(status);
}

export function isHealthyJsonPayload(contentType: string | null | undefined, body: unknown): boolean {
  if (!contentType || !contentType.toLowerCase().includes('application/json')) {
    return false;
  }
  if (!body || typeof body !== 'object') {
    return false;
  }
  return (body as { ok?: unknown }).ok === true;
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

export function computeBackoffDelayMs(attempt: number, jitterRatio = 0): number {
  const backoffIndex = Math.min(Math.max(0, attempt - 1), STARTUP_RETRY_BACKOFF_MS.length - 1);
  const base = STARTUP_RETRY_BACKOFF_MS[backoffIndex];
  if (!jitterRatio || jitterRatio <= 0) return base;
  const clampedRatio = Math.min(0.25, jitterRatio);
  const offset = Math.round(base * clampedRatio * (Math.random() * 2 - 1));
  return Math.min(MAX_RETRY_AFTER_MS, Math.max(1500, base + offset));
}

export function evaluateServerProbeOutcome(params: {
  attempt: number;
  maxAttempts?: number;
  elapsedMs?: number;
  maxWindowMs?: number;
  isOnline: boolean;
  status?: number | null;
  retryAfterHeader?: string | null;
  isTimeout?: boolean;
  isInvalidHealthPayload?: boolean;
  nowMs?: number;
}): RetryDecision {
  const maxAttempts = params.maxAttempts ?? MAX_STARTUP_PROBE_ATTEMPTS;
  const maxWindowMs = params.maxWindowMs ?? MAX_RECOVERY_WINDOW_MS;
  const elapsedMs = Math.max(0, params.elapsedMs ?? 0);
  const status = params.status ?? null;

  if (!params.isOnline) {
    return {
      shouldRetry: false,
      delayMs: 0,
      kind: 'offline',
      diagnosticCode: 'OFFLINE',
      message: 'No internet connection detected. Check your Wi-Fi or mobile data and tap Retry.',
    };
  }

  if (status !== null && status >= 200 && status < 300 && !params.isInvalidHealthPayload) {
    return {
      shouldRetry: false,
      delayMs: 0,
      kind: 'ok',
      diagnosticCode: 'OK',
      message: 'Connected.',
    };
  }

  const remainingWindowMs = maxWindowMs - elapsedMs;
  const canRetry = params.attempt < maxAttempts && remainingWindowMs >= 1500;
  const fallbackDelay = computeBackoffDelayMs(params.attempt, 0);
  const retryAfterMs = parseRetryAfterMs(params.retryAfterHeader, params.nowMs);
  const rawDelayMs = retryAfterMs ?? fallbackDelay;
  const delayMs = canRetry ? Math.min(rawDelayMs, Math.max(1500, remainingWindowMs)) : 0;

  if (params.isInvalidHealthPayload) {
    return {
      shouldRetry: canRetry,
      delayMs,
      kind: 'network_error',
      diagnosticCode: 'BAD_HEALTH_PAYLOAD',
      message: canRetry
        ? 'Waiting for a valid response from the game server…'
        : 'Received an unexpected response instead of the game server. Check your network and tap Retry.',
    };
  }

  if (status === 429) {
    return {
      shouldRetry: canRetry,
      delayMs,
      kind: 'rate_limited',
      diagnosticCode: 'HTTP_429',
      message: canRetry
        ? 'Server is temporarily busy. Waiting briefly before retrying…'
        : 'Server is temporarily busy (HTTP 429). Wait a moment and tap Retry.',
    };
  }

  if (status !== null && (status === 502 || status === 503 || status === 504)) {
    const diagnosticCode: ProbeDiagnosticCode =
      status === 502 ? 'HTTP_502' : status === 503 ? 'HTTP_503' : 'HTTP_504';
    return {
      shouldRetry: canRetry,
      delayMs,
      kind: 'cold_start',
      diagnosticCode,
      message: 'Server is starting. Please wait…',
    };
  }

  if (params.isTimeout) {
    return {
      shouldRetry: canRetry,
      delayMs,
      kind: 'timeout',
      diagnosticCode: 'NET_TIMEOUT',
      message: 'Server is starting. Please wait…',
    };
  }

  if (status !== null && status >= 400) {
    return {
      shouldRetry: false,
      delayMs: 0,
      kind: 'http_error',
      diagnosticCode: 'HTTP_ERROR',
      message: `Server returned an unexpected error (HTTP ${status}).`,
    };
  }

  return {
    shouldRetry: canRetry,
    delayMs,
    kind: 'network_error',
    diagnosticCode: 'NET_ERROR',
    message: canRetry
      ? 'Connecting to server…'
      : 'Could not reach the game server. Tap Retry to try again.',
  };
}
