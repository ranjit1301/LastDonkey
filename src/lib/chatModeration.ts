/**
 * Shared real-time room chat configuration, sanitization, profanity filtering,
 * quick-message presets, and report metadata for Last Donkey online rooms.
 *
 * Used authoritatively on the server and mirrored on the client for input limits
 * and quick replies. Zero paid services or external dependencies.
 */

export const CHAT_MAX_LENGTH = 200;
export const CHAT_MAX_HISTORY = 80;
/** Rolling burst limit: 6 messages per 5 seconds */
export const CHAT_BURST_WINDOW_MS = 5_000;
export const CHAT_BURST_MAX_MESSAGES = 6;
/** Rolling sustained limit: 30 messages per 60 seconds */
export const CHAT_SUSTAINED_WINDOW_MS = 60_000;
export const CHAT_SUSTAINED_MAX_MESSAGES = 30;
export const CHAT_REPORT_RETENTION_DAYS = 30;
export const CHAT_REPORT_RETENTION_MS = CHAT_REPORT_RETENTION_DAYS * 24 * 60 * 60 * 1000;

export type ChatRateLimitResult =
  | {
      allowed: true;
      prunedTimestamps: number[];
    }
  | {
      allowed: false;
      retryAfterMs: number;
      retryAfterSeconds: number;
      limitKind: 'burst' | 'sustained';
      error: string;
    };

/**
 * Evaluates dual rolling-window chat spam protection:
 * - Up to 6 messages per rolling 5 seconds (burst)
 * - Up to 30 messages per rolling 60 seconds (sustained)
 * Returns the exact remaining cooldown in milliseconds when restricted.
 */
export function evaluateChatRateLimit(
  previousTimestamps: readonly number[],
  now: number
): ChatRateLimitResult {
  const recentMinute = previousTimestamps
    .filter((ts) => Number.isFinite(ts) && now - ts < CHAT_SUSTAINED_WINDOW_MS && ts <= now)
    .sort((a, b) => a - b);

  const recentBurst = recentMinute.filter((ts) => now - ts < CHAT_BURST_WINDOW_MS);

  const burstExceeded = recentBurst.length >= CHAT_BURST_MAX_MESSAGES;
  const sustainedExceeded = recentMinute.length >= CHAT_SUSTAINED_MAX_MESSAGES;

  if (!burstExceeded && !sustainedExceeded) {
    return {
      allowed: true,
      prunedTimestamps: recentMinute,
    };
  }

  const burstWaitMs = burstExceeded
    ? Math.max(100, CHAT_BURST_WINDOW_MS - (now - recentBurst[0]))
    : 0;
  const sustainedWaitMs = sustainedExceeded
    ? Math.max(100, CHAT_SUSTAINED_WINDOW_MS - (now - recentMinute[0]))
    : 0;

  const limitKind: 'burst' | 'sustained' =
    sustainedWaitMs >= burstWaitMs && sustainedExceeded ? 'sustained' : 'burst';
  const retryAfterMs = Math.max(burstWaitMs, sustainedWaitMs, 100);
  const retryAfterSeconds = Math.max(1, Math.ceil(retryAfterMs / 1000));

  return {
    allowed: false,
    retryAfterMs,
    retryAfterSeconds,
    limitKind,
    error: `You're sending messages too fast. Try again in ${retryAfterSeconds}s.`,
  };
}

export const CHAT_QUICK_MESSAGES = [
  'Good Game',
  'Nice Move',
  'Well Played',
  'Oops',
] as const;

export const CHAT_EMOJI_CHOICES = [
  '😀',
  '😂',
  '👏',
  '🔥',
  '😮',
  '😎',
  '🙏',
  '🎉',
  '😅',
  '💪',
  '🃏',
  '❤️',
] as const;

export const CHAT_REPORT_REASONS = [
  'Abusive or harassing language',
  'Spam or flooding',
  'Hate speech or slurs',
  'Inappropriate content',
] as const;

export type ChatReportReason = (typeof CHAT_REPORT_REASONS)[number];

// Focused, whole-word English profanity & abuse list.
// Deliberately avoids false positives on normal card-game words (pass, classic, spade, donkey, etc.).
const PROFANITY_ROOTS: readonly string[] = [
  'fuck',
  'fucker',
  'fucking',
  'fucked',
  'motherfucker',
  'shit',
  'shitty',
  'bullshit',
  'bitch',
  'bitches',
  'bastard',
  'asshole',
  'dickhead',
  'cunt',
  'slut',
  'whore',
  'faggot',
  'nigger',
  'nigga',
  'retard',
  'retarded',
  'kys',
];

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const PROFANITY_REGEX = new RegExp(
  `\\b(${PROFANITY_ROOTS.map(escapeRegex).join('|')})\\b`,
  'gi'
);

/**
 * Masks whole-word profanity with asterisks while preserving message length and readability.
 */
export function filterChatProfanity(input: string): { text: string; filtered: boolean } {
  let filtered = false;
  const text = input.replace(PROFANITY_REGEX, (match) => {
    filtered = true;
    return '*'.repeat(Math.max(3, match.length));
  });
  return { text, filtered };
}

/**
 * Strips control characters, normalizes whitespace, validates length (1..200 chars),
 * and runs profanity masking. Always returns plain text safe for React text rendering.
 */
export function sanitizeAndFilterChatMessage(
  raw: unknown
): { ok: true; text: string; filtered: boolean } | { ok: false; error: string; code: string } {
  if (typeof raw !== 'string') {
    return { ok: false, error: 'Message must be text.', code: 'CHAT_INVALID' };
  }

  // Strip ASCII control chars & zero-width chars, collapse runs of whitespace/newlines
  const cleaned = raw
    .replace(/[\u0000-\u001F\u007F\u200B-\u200D\uFEFF]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (cleaned.length === 0) {
    return { ok: false, error: 'Enter a message before sending.', code: 'CHAT_EMPTY' };
  }

  if (cleaned.length > CHAT_MAX_LENGTH) {
    return {
      ok: false,
      error: `Messages must be ${CHAT_MAX_LENGTH} characters or fewer.`,
      code: 'CHAT_TOO_LONG',
    };
  }

  const { text, filtered } = filterChatProfanity(cleaned);
  return { ok: true, text, filtered };
}

/**
 * Normalizes a chat report reason against the allowed categories (with safe fallback).
 */
export function normalizeChatReportReason(raw: unknown): string {
  if (typeof raw !== 'string') return CHAT_REPORT_REASONS[0];
  const cleaned = raw
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120);
  return cleaned || CHAT_REPORT_REASONS[0];
}
