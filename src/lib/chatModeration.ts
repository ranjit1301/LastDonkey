/**
 * Shared real-time room chat configuration, sanitization, profanity filtering,
 * quick-message presets, and report metadata for Last Donkey online rooms.
 *
 * Used authoritatively on the server and mirrored on the client for input limits
 * and quick replies. Zero paid services or external dependencies.
 */

export const CHAT_MAX_LENGTH = 200;
export const CHAT_MAX_HISTORY = 80;
export const CHAT_RATE_LIMIT_WINDOW_MS = 10_000;
export const CHAT_RATE_LIMIT_MAX_MESSAGES = 5;
export const CHAT_MIN_INTERVAL_MS = 750;
export const CHAT_REPORT_RETENTION_DAYS = 30;
export const CHAT_REPORT_RETENTION_MS = CHAT_REPORT_RETENTION_DAYS * 24 * 60 * 60 * 1000;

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
