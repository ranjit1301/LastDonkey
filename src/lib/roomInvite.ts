/**
 * Private & public room invitation link and sharing helpers.
 * Pure TypeScript so both browser UI and Node unit tests can share identical formatting.
 */

export interface RoomInviteSharePayload {
  roomCode: string;
  inviteToken?: string | null;
  tableName?: string;
  visibility?: 'private' | 'public';
  origin: string;
}

export function buildInviteUrl(
  origin: string,
  roomCode: string,
  inviteToken?: string | null
): string {
  const cleanOrigin = origin.replace(/\/+$/, '');
  const cleanCode = roomCode.trim().toUpperCase();
  const params = new URLSearchParams();
  params.set('room', cleanCode);
  if (inviteToken && inviteToken.trim()) {
    params.set('invite', inviteToken.trim());
  }
  return `${cleanOrigin}/?${params.toString()}`;
}

export function buildInviteMessage(payload: RoomInviteSharePayload): {
  inviteUrl: string;
  message: string;
} {
  const cleanCode = payload.roomCode.trim().toUpperCase();
  const inviteUrl = buildInviteUrl(payload.origin, cleanCode, payload.inviteToken);
  const roomLabel = payload.tableName?.trim()
    ? `"${payload.tableName.trim()}"`
    : 'my Last Donkey table';
  const roomType = payload.visibility === 'public' ? 'room' : 'private room';

  const message = `Join ${roomLabel} in Last Donkey! Enter ${roomType} code ${cleanCode} or tap to join: ${inviteUrl}`;
  return { inviteUrl, message };
}

export function buildWhatsAppShareUrl(message: string): string {
  return `https://wa.me/?text=${encodeURIComponent(message)}`;
}

export function isIosUserAgent(userAgent: string): boolean {
  return /iPhone|iPad|iPod/i.test(userAgent);
}

export function isMobileUserAgent(userAgent: string): boolean {
  return /Android|iPhone|iPad|iPod|Mobile/i.test(userAgent);
}

/**
 * Builds a platform-compatible SMS URI:
 * - iOS Messages expects `sms:&body=...`
 * - Android & standard RFC 5724 clients expect `sms:?body=...`
 */
export function buildSmsShareUrl(message: string, userAgent = ''): string {
  const separator = isIosUserAgent(userAgent) ? '&' : '?';
  return `sms:${separator}body=${encodeURIComponent(message)}`;
}

/**
 * Copies text to clipboard using Navigator Clipboard API with a hidden textarea fallback.
 */
export async function copyTextWithFallback(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // fall through to textarea fallback
    }
  }

  if (typeof document === 'undefined') return false;
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    textarea.style.pointerEvents = 'none';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}
