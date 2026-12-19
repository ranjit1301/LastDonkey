import { parsePublicLegalRoute } from '../lib/publicRoutes.ts';

export const CANONICAL_PUBLIC_ORIGIN = 'https://lastdonkey.onrender.com';
export const OG_LOGO_PATH = '/og-logo.png';
export const OG_LOGO_WIDTH = 512;
export const OG_LOGO_HEIGHT = 512;

export const DEFAULT_PAGE_TITLE = 'Last Donkey — Rang Vapas Card Game';
export const DEFAULT_PAGE_DESCRIPTION =
  'Play Last Donkey (Rang Vapas) — the classic Indian 2 to 12 player trick-taking shedding card game. Clear your hand and avoid becoming the Donkey.';

const ROOM_CODE_RE = /^[A-Z0-9]{4,10}$/;
const INVITE_PATH_RE = /^\/invite\/([A-Za-z0-9]{4,10})\/?$/;
const SOCIAL_CRAWLER_RE =
  /WhatsApp|facebookexternalhit|Facebot|Twitterbot|TelegramBot|Discordbot|Slackbot|LinkedInBot|Applebot|Pinterest/i;

export interface ParsedInviteRouteParams {
  roomCode: string | null;
  inviteToken: string | null;
}

export interface OpenGraphMetadata {
  title: string;
  description: string;
  url: string;
  imageUrl: string;
  imageAlt: string;
  siteName: string;
}

export function sanitizeRoomCode(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const normalized = raw.trim().toUpperCase();
  return ROOM_CODE_RE.test(normalized) ? normalized : null;
}

export function sanitizeInviteToken(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (trimmed.length === 0 || trimmed.length > 256) return null;
  return trimmed;
}

export function parseInviteRouteParams(input: {
  pathname?: string;
  roomQuery?: unknown;
  inviteQuery?: unknown;
}): ParsedInviteRouteParams {
  const fromQuery = sanitizeRoomCode(input.roomQuery);
  let roomCode = fromQuery;
  if (!roomCode && typeof input.pathname === 'string') {
    const match = INVITE_PATH_RE.exec(input.pathname.trim());
    if (match) {
      roomCode = sanitizeRoomCode(match[1]);
    }
  }
  const inviteToken = sanitizeInviteToken(input.inviteQuery);
  return { roomCode, inviteToken };
}

export function buildCanonicalInviteRedirectPath(
  roomCode: string,
  inviteToken?: string | null
): string {
  const cleanRoom = sanitizeRoomCode(roomCode);
  if (!cleanRoom) return '/';
  const params = new URLSearchParams();
  params.set('room', cleanRoom);
  const cleanInvite = sanitizeInviteToken(inviteToken ?? null);
  if (cleanInvite) {
    params.set('invite', cleanInvite);
  }
  return `/?${params.toString()}`;
}

export function isSocialPreviewCrawler(userAgent: string | undefined): boolean {
  if (!userAgent) return false;
  return SOCIAL_CRAWLER_RE.test(userAgent);
}

export function resolvePublicOrigin(input: {
  protocol?: string;
  forwardedProto?: string;
  host?: string;
  envAppUrl?: string;
  envRenderUrl?: string;
}): string {
  const explicit = (input.envAppUrl || input.envRenderUrl || '').trim();
  if (explicit) {
    try {
      const parsed = new URL(explicit);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        return parsed.origin;
      }
    } catch {
      // fall through to request headers
    }
  }

  const host = (input.host || '').trim();
  if (host && !host.includes('/') && !host.includes(' ')) {
    const protoRaw = (input.forwardedProto || input.protocol || 'https')
      .split(',')[0]
      .trim()
      .toLowerCase();
    const isLocalHost =
      host.startsWith('localhost') || host.startsWith('127.0.0.1') || host.startsWith('0.0.0.0');
    const scheme = protoRaw === 'http' && isLocalHost ? 'http' : 'https';
    return `${scheme}://${host}`;
  }

  return CANONICAL_PUBLIC_ORIGIN;
}

export function buildOpenGraphMetadata(input: {
  origin: string;
  roomCode?: string | null;
  pathname?: string | null;
}): OpenGraphMetadata {
  const cleanOrigin = input.origin.replace(/\/+$/, '') || CANONICAL_PUBLIC_ORIGIN;
  const cleanRoom = sanitizeRoomCode(input.roomCode ?? null);
  const imageUrl = `${cleanOrigin}${OG_LOGO_PATH}`;
  const legalRoute = parsePublicLegalRoute(input.pathname);

  if (legalRoute === 'delete-account') {
    return {
      title: 'Delete Account — Last Donkey',
      description:
        'Permanently delete your Last Donkey (Rang Vapas) account and associated personal data, review what data is erased or retained, or contact support.',
      url: `${cleanOrigin}/delete-account`,
      imageUrl,
      imageAlt: 'Last Donkey — Rang Vapas Card Game Logo',
      siteName: 'Last Donkey',
    };
  }

  if (legalRoute === 'privacy') {
    return {
      title: 'Privacy Policy — Last Donkey',
      description:
        'Read the Last Donkey (Rang Vapas) Privacy Policy, including data collection, retention, private voice chat disclosures, and permanent account deletion.',
      url: `${cleanOrigin}/privacy`,
      imageUrl,
      imageAlt: 'Last Donkey — Rang Vapas Card Game Logo',
      siteName: 'Last Donkey',
    };
  }

  if (cleanRoom) {
    return {
      title: `Join Room ${cleanRoom} — Last Donkey`,
      description: `You're invited to play Last Donkey (Rang Vapas) in Room ${cleanRoom}. Tap to join the table in the Android app or straight in your browser.`,
      url: `${cleanOrigin}/?room=${encodeURIComponent(cleanRoom)}`,
      imageUrl,
      imageAlt: 'Last Donkey — Rang Vapas Card Game Logo',
      siteName: 'Last Donkey',
    };
  }

  return {
    title: DEFAULT_PAGE_TITLE,
    description: DEFAULT_PAGE_DESCRIPTION,
    url: `${cleanOrigin}/`,
    imageUrl,
    imageAlt: 'Last Donkey — Rang Vapas Card Game Logo',
    siteName: 'Last Donkey',
  };
}

export function escapeHtmlAttribute(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function replaceMetaContent(
  html: string,
  attrName: 'property' | 'name',
  attrValue: string,
  newContent: string
): string {
  const escapedAttr = attrValue.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const safeContent = escapeHtmlAttribute(newContent);
  const pattern = new RegExp(
    `(<meta\\s+[^>]*${attrName}="${escapedAttr}"[^>]*content=")([^"]*)("[^>]*>)`,
    'i'
  );
  if (pattern.test(html)) {
    return html.replace(pattern, `$1${safeContent}$3`);
  }
  return html;
}

export function injectOpenGraphHtml(html: string, meta: OpenGraphMetadata): string {
  let out = html;
  const safeTitle = escapeHtmlAttribute(meta.title);
  const safeUrl = escapeHtmlAttribute(meta.url);

  out = out.replace(/<title>[^<]*<\/title>/i, `<title>${safeTitle}</title>`);
  out = out.replace(
    /(<link\s+[^>]*rel="canonical"[^>]*href=")([^"]*)("[^>]*>)/i,
    `$1${safeUrl}$3`
  );

  out = replaceMetaContent(out, 'name', 'description', meta.description);
  out = replaceMetaContent(out, 'property', 'og:site_name', meta.siteName);
  out = replaceMetaContent(out, 'property', 'og:title', meta.title);
  out = replaceMetaContent(out, 'property', 'og:description', meta.description);
  out = replaceMetaContent(out, 'property', 'og:url', meta.url);
  out = replaceMetaContent(out, 'property', 'og:image', meta.imageUrl);
  out = replaceMetaContent(out, 'property', 'og:image:secure_url', meta.imageUrl);
  out = replaceMetaContent(out, 'property', 'og:image:alt', meta.imageAlt);
  out = replaceMetaContent(out, 'name', 'twitter:title', meta.title);
  out = replaceMetaContent(out, 'name', 'twitter:description', meta.description);
  out = replaceMetaContent(out, 'name', 'twitter:image', meta.imageUrl);

  return out;
}
