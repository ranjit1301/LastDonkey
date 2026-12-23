/**
 * Shared client & server validation and processing utilities for custom uploaded profile photos.
 * Pure TypeScript with zero Node-only or DOM-only top-level imports so both Node server
 * (profileStore.ts, roomManager.ts) and browser UI (AvatarPicker.tsx, BotAvatar.tsx)
 * enforce identical security checks.
 */

export const ALLOWED_CUSTOM_AVATAR_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
] as const;

export type AllowedCustomAvatarMimeType = (typeof ALLOWED_CUSTOM_AVATAR_MIME_TYPES)[number];

/** Maximum raw file size allowed from the user's device picker (5 MB). */
export const MAX_CUSTOM_AVATAR_UPLOAD_BYTES = 5 * 1024 * 1024;

/** Maximum decoded byte size persisted on server/localStorage (48 KB). */
export const MAX_CUSTOM_AVATAR_DATA_BYTES = 48 * 1024;

/** Upper bound on base64 data URL string length (~64 KB + header). */
export const MAX_CUSTOM_AVATAR_DATA_URL_LENGTH = 68 * 1024;

const DATA_URL_REGEX = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/]+={0,2})$/;

export type CustomAvatarValidationResult =
  | { ok: true; dataUrl: string; mimeType: AllowedCustomAvatarMimeType; byteLength: number }
  | { ok: false; error: string };

function decodeBase64ToBytes(base64: string): Uint8Array | null {
  if (!base64 || base64.length % 4 !== 0) return null;
  try {
    if (typeof Buffer !== 'undefined') {
      const buf = Buffer.from(base64, 'base64');
      return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
    }
    if (typeof atob === 'function') {
      const binary = atob(base64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i += 1) {
        bytes[i] = binary.charCodeAt(i);
      }
      return bytes;
    }
    return null;
  } catch {
    return null;
  }
}

function matchesMagicBytes(bytes: Uint8Array, mimeType: AllowedCustomAvatarMimeType): boolean {
  if (mimeType === 'image/png') {
    // PNG signature: 89 50 4E 47 0D 0A 1A 0A
    return (
      bytes.length >= 8 &&
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47 &&
      bytes[4] === 0x0d &&
      bytes[5] === 0x0a &&
      bytes[6] === 0x1a &&
      bytes[7] === 0x0a
    );
  }
  if (mimeType === 'image/jpeg') {
    // JPEG SOI marker: FF D8 FF
    return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  }
  if (mimeType === 'image/webp') {
    // WebP RIFF header: "RIFF" <4-byte size> "WEBP"
    return (
      bytes.length >= 12 &&
      bytes[0] === 0x52 && // R
      bytes[1] === 0x49 && // I
      bytes[2] === 0x46 && // F
      bytes[3] === 0x46 && // F
      bytes[8] === 0x57 && // W
      bytes[9] === 0x45 && // E
      bytes[10] === 0x42 && // B
      bytes[11] === 0x50 // P
    );
  }
  return false;
}

/**
 * Strictly validates a base64 raster image data URL (PNG, JPEG, or WebP) by prefix,
 * canonical base64 characters, decoded byte limit, and real image magic bytes.
 * Rejects SVG, HTML, external URLs, javascript: URIs, spoofed headers, and oversized blobs.
 */
export function validateCustomAvatarDataUrl(raw: unknown): CustomAvatarValidationResult {
  if (typeof raw !== 'string') {
    return { ok: false, error: 'Invalid photo format. Please upload a PNG, JPG, or WebP image.' };
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: false, error: 'Photo data is empty.' };
  }
  if (trimmed.length > MAX_CUSTOM_AVATAR_DATA_URL_LENGTH) {
    return { ok: false, error: 'Uploaded photo is too large. Please choose a smaller image.' };
  }
  const match = DATA_URL_REGEX.exec(trimmed);
  if (!match) {
    return {
      ok: false,
      error: 'Only PNG, JPG, and WebP photos are supported.',
    };
  }
  const mimeType = match[1] as AllowedCustomAvatarMimeType;
  const base64 = match[2];
  const bytes = decodeBase64ToBytes(base64);
  if (!bytes || bytes.byteLength === 0) {
    return { ok: false, error: 'Uploaded photo could not be read.' };
  }
  if (bytes.byteLength > MAX_CUSTOM_AVATAR_DATA_BYTES) {
    return { ok: false, error: 'Uploaded photo exceeds the maximum allowed size.' };
  }
  if (!matchesMagicBytes(bytes, mimeType)) {
    return {
      ok: false,
      error: 'The selected file is not a valid PNG, JPG, or WebP image.',
    };
  }
  return { ok: true, dataUrl: trimmed, mimeType, byteLength: bytes.byteLength };
}

export function isValidCustomAvatarDataUrl(raw: unknown): raw is string {
  return typeof raw === 'string' && validateCustomAvatarDataUrl(raw).ok;
}

export function sanitizeCustomAvatarDataUrl(raw: unknown): string | undefined {
  const res = validateCustomAvatarDataUrl(raw);
  return res.ok ? res.dataUrl : undefined;
}

export const SAFE_AVATAR_URL_REGEX =
  /^\/api\/avatars\/[A-Za-z0-9_-]{3,80}(?:\?v=\d{1,16})?$/;

/**
 * Validates that an image URL is either a strict same-origin `/api/avatars/:playerId` URL
 * (used across WebSockets, lobbies, gameplay, leaderboards, and synced profiles) OR a
 * validated raster data URL (used for local crop preview and offline practice play).
 */
export function isSafeAvatarImageSrc(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed) return false;
  if (SAFE_AVATAR_URL_REGEX.test(trimmed)) return true;
  return isValidCustomAvatarDataUrl(trimmed);
}

/**
 * Strictly validates only a same-origin `/api/avatars/:playerId(?v=...)` URL
 * (used for WebSocket payloads so raw base64 image data is never transmitted over WS).
 */
export function isSafeAvatarRouteUrl(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false;
  return SAFE_AVATAR_URL_REGEX.test(raw.trim());
}

export function sanitizeAvatarImageSrc(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (SAFE_AVATAR_URL_REGEX.test(trimmed)) return trimmed;
  return sanitizeCustomAvatarDataUrl(trimmed);
}

export function sanitizeAvatarRouteUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  return SAFE_AVATAR_URL_REGEX.test(trimmed) ? trimmed : undefined;
}

export function buildCustomAvatarUrl(playerId: string, updatedAt?: number | null): string {
  const encodedId = encodeURIComponent(playerId);
  const version =
    typeof updatedAt === 'number' && Number.isFinite(updatedAt) && updatedAt > 0
      ? Math.floor(updatedAt)
      : 0;
  return version > 0 ? `/api/avatars/${encodedId}?v=${version}` : `/api/avatars/${encodedId}`;
}

export interface AvatarCropOptions {
  /** Normalized pan offset X in [-1, 1] relative to max available pan range. */
  offsetX?: number;
  /** Normalized pan offset Y in [-1, 1] relative to max available pan range. */
  offsetY?: number;
  /** Zoom multiplier >= 1 (1 = fit shortest edge to square, up to 3). */
  zoom?: number;
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not decode image.'));
    img.src = src;
  });
}

/**
 * Validates basic file type/size constraints before opening the interactive cropper.
 */
export function validateCustomAvatarFileInput(file: File | null | undefined): string | null {
  if (!file || typeof file.size !== 'number') {
    return 'Please select an image file.';
  }
  if (!ALLOWED_CUSTOM_AVATAR_MIME_TYPES.includes(file.type as AllowedCustomAvatarMimeType)) {
    return 'Please choose a PNG, JPG, or WebP photo.';
  }
  if (file.size <= 0) {
    return 'The selected photo is empty.';
  }
  if (file.size > MAX_CUSTOM_AVATAR_UPLOAD_BYTES) {
    return 'Photo must be 5 MB or smaller.';
  }
  return null;
}

/**
 * Renders a square-cropped, compressed WebP (fallback JPEG) data URL from an image source
 * using the user's zoom & pan selections inside AvatarPicker.
 */
export async function renderCroppedCustomAvatar(
  imageSrc: string,
  crop: AvatarCropOptions = {}
): Promise<CustomAvatarValidationResult> {
  const zoom = Math.max(1, Math.min(3, typeof crop.zoom === 'number' ? crop.zoom : 1));
  const offsetX = Math.max(-1, Math.min(1, typeof crop.offsetX === 'number' ? crop.offsetX : 0));
  const offsetY = Math.max(-1, Math.min(1, typeof crop.offsetY === 'number' ? crop.offsetY : 0));

  try {
    const img = await loadImageElement(imageSrc);
    const naturalW = img.naturalWidth || img.width;
    const naturalH = img.naturalHeight || img.height;
    if (naturalW <= 0 || naturalH <= 0) {
      return { ok: false, error: 'The selected image appears to be empty or corrupted.' };
    }

    const baseSide = Math.min(naturalW, naturalH);
    const cropSide = baseSide / zoom;
    const maxPanX = Math.max(0, (naturalW - cropSide) / 2);
    const maxPanY = Math.max(0, (naturalH - cropSide) / 2);
    const centerX = naturalW / 2 + offsetX * maxPanX;
    const centerY = naturalH / 2 + offsetY * maxPanY;
    const sx = Math.max(0, Math.min(naturalW - cropSide, centerX - cropSide / 2));
    const sy = Math.max(0, Math.min(naturalH - cropSide, centerY - cropSide / 2));

    const attempts: ReadonlyArray<{ size: number; mime: 'image/webp' | 'image/jpeg'; quality: number }> = [
      { size: 256, mime: 'image/webp', quality: 0.84 },
      { size: 256, mime: 'image/jpeg', quality: 0.82 },
      { size: 224, mime: 'image/webp', quality: 0.78 },
      { size: 192, mime: 'image/webp', quality: 0.74 },
      { size: 160, mime: 'image/webp', quality: 0.72 },
      { size: 160, mime: 'image/jpeg', quality: 0.72 },
      { size: 128, mime: 'image/jpeg', quality: 0.66 },
    ];

    for (const attempt of attempts) {
      const canvas = document.createElement('canvas');
      canvas.width = attempt.size;
      canvas.height = attempt.size;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        return { ok: false, error: 'Could not process image in this browser.' };
      }
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, sx, sy, cropSide, cropSide, 0, 0, attempt.size, attempt.size);

      const dataUrl = canvas.toDataURL(attempt.mime, attempt.quality);
      const checked = validateCustomAvatarDataUrl(dataUrl);
      if (checked.ok) {
        return checked;
      }
    }

    return {
      ok: false,
      error: 'Could not compress photo small enough. Please choose a simpler image.',
    };
  } catch {
    return {
      ok: false,
      error: 'Could not read that image file. Please try another PNG, JPG, or WebP photo.',
    };
  }
}

/**
 * Browser-side image validator, center-cropper, and compressor for Upload Photo.
 * Produces a crisp square WebP (fallback JPEG) data URL guaranteed to pass
 * `validateCustomAvatarDataUrl()` for both localStorage and server persistence.
 */
export async function processCustomAvatarFile(file: File): Promise<CustomAvatarValidationResult> {
  const inputError = validateCustomAvatarFileInput(file);
  if (inputError) {
    return { ok: false, error: inputError };
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    return await renderCroppedCustomAvatar(objectUrl);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
