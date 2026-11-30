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

export interface ParsedClientInvite {
  roomCode: string;
  inviteToken?: string;
}

/**
 * Extracts room code and optional invite token from any supported invite URL shape:
 * - `/?room=ABC123&invite=TOKEN`
 * - `/join?room=ABC123&invite=TOKEN`
 * - `/invite/ABC123?invite=TOKEN`
 */
export function parseInviteFromLocation(
  search: string,
  pathname = '/'
): ParsedClientInvite | null {
  const params = new URLSearchParams(search);
  const rawRoom = params.get('room');
  const rawInvite = params.get('invite');
  const inviteToken = rawInvite && rawInvite.trim().length > 0 ? rawInvite.trim() : undefined;

  if (rawRoom && rawRoom.trim().length > 0) {
    return {
      roomCode: rawRoom.trim().toUpperCase(),
      inviteToken,
    };
  }

  const pathMatch = /^\/invite\/([A-Za-z0-9]{4,10})\/?$/.exec(pathname.trim());
  if (pathMatch) {
    return {
      roomCode: pathMatch[1].toUpperCase(),
      inviteToken,
    };
  }

  return null;
}

/**
 * Builds an Android Intent URI for launching com.lastdonkey.game with an automatic
 * browser fallback URL that preserves both room code and invite token.
 */
export function buildAndroidAppIntentUrl(
  inviteUrl: string,
  packageName = 'com.lastdonkey.game'
): string | null {
  try {
    const parsed = new URL(inviteUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    const scheme = parsed.protocol.slice(0, -1);
    const fallback = new URL(parsed.toString());
    fallback.searchParams.set('web', '1');
    const hostAndPath = `${parsed.host}${parsed.pathname}${parsed.search}`;
    return `intent://${hostAndPath}#Intent;scheme=${scheme};package=${packageName};S.browser_fallback_url=${encodeURIComponent(fallback.toString())};end`;
  } catch {
    return null;
  }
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
