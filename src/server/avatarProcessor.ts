import sharp, { type Metadata } from 'sharp';
import {
  ALLOWED_CUSTOM_AVATAR_MIME_TYPES,
  MAX_CUSTOM_AVATAR_DATA_BYTES,
  MAX_CUSTOM_AVATAR_UPLOAD_BYTES,
  type AllowedCustomAvatarMimeType,
} from '../lib/customAvatar.ts';
import { validateAvatarBufferHasSingleFace } from './avatarFaceValidator.ts';

const UPLOAD_DATA_URL_REGEX = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/]+={0,2})$/;
const MAX_INPUT_PIXELS = 8192 * 8192;

export type ProcessedServerAvatarResult =
  | {
      ok: true;
      buffer: Buffer;
      dataUrl: string;
      mimeType: 'image/webp';
      byteLength: number;
      width: number;
      height: number;
    }
  | {
      ok: false;
      error: string;
      code?: 'NO_FACE' | 'MULTIPLE_FACES' | 'VALIDATION_UNAVAILABLE' | 'VALIDATION_BUSY';
    };

function matchesMagicBytes(buf: Buffer, mimeType: AllowedCustomAvatarMimeType): boolean {
  if (mimeType === 'image/png') {
    return (
      buf.length >= 8 &&
      buf[0] === 0x89 &&
      buf[1] === 0x50 &&
      buf[2] === 0x4e &&
      buf[3] === 0x47 &&
      buf[4] === 0x0d &&
      buf[5] === 0x0a &&
      buf[6] === 0x1a &&
      buf[7] === 0x0a
    );
  }
  if (mimeType === 'image/jpeg') {
    return buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  }
  if (mimeType === 'image/webp') {
    return (
      buf.length >= 12 &&
      buf[0] === 0x52 &&
      buf[1] === 0x49 &&
      buf[2] === 0x46 &&
      buf[3] === 0x46 &&
      buf[8] === 0x57 &&
      buf[9] === 0x45 &&
      buf[10] === 0x42 &&
      buf[11] === 0x50
    );
  }
  return false;
}

/**
 * Decodes, validates, center-crops to a square, resizes, compresses to WebP,
 * and strips ALL metadata (EXIF, GPS, ICC comments, XMP) server-side using sharp.
 * Rejects SVG, HTML, spoofed headers, animated images, corrupted files, and oversized uploads.
 */
export async function processAvatarImageServerSide(
  rawDataUrl: unknown
): Promise<ProcessedServerAvatarResult> {
  if (typeof rawDataUrl !== 'string') {
    return { ok: false, error: 'Invalid photo format. Please upload a PNG, JPG, or WebP image.' };
  }
  const trimmed = rawDataUrl.trim();
  if (!trimmed) {
    return { ok: false, error: 'Photo data is empty.' };
  }

  const match = UPLOAD_DATA_URL_REGEX.exec(trimmed);
  if (!match) {
    return {
      ok: false,
      error: 'Only PNG, JPG, and WebP photos are supported.',
    };
  }

  const declaredMime = match[1] as AllowedCustomAvatarMimeType;
  if (!ALLOWED_CUSTOM_AVATAR_MIME_TYPES.includes(declaredMime)) {
    return { ok: false, error: 'Unsupported photo format.' };
  }

  const base64 = match[2];
  if (!base64 || base64.length % 4 !== 0) {
    return { ok: false, error: 'Uploaded photo could not be decoded.' };
  }

  let inputBuffer: Buffer;
  try {
    inputBuffer = Buffer.from(base64, 'base64');
  } catch {
    return { ok: false, error: 'Uploaded photo could not be decoded.' };
  }

  if (inputBuffer.length === 0) {
    return { ok: false, error: 'Uploaded photo is empty.' };
  }
  if (inputBuffer.length > MAX_CUSTOM_AVATAR_UPLOAD_BYTES) {
    return { ok: false, error: 'Photo must be 5 MB or smaller.' };
  }
  if (!matchesMagicBytes(inputBuffer, declaredMime)) {
    return {
      ok: false,
      error: 'The selected file is not a valid PNG, JPG, or WebP image.',
    };
  }

  let metadata: Metadata;
  try {
    metadata = await sharp(inputBuffer, {
      limitInputPixels: MAX_INPUT_PIXELS,
      animated: false,
      failOn: 'warning',
    }).metadata();
  } catch {
    return {
      ok: false,
      error: 'The uploaded file is corrupted or not a supported image.',
    };
  }

  if (
    !metadata.format ||
    (metadata.format !== 'png' && metadata.format !== 'jpeg' && metadata.format !== 'webp')
  ) {
    return {
      ok: false,
      error: 'Only static PNG, JPG, and WebP photos are supported.',
    };
  }
  if ((metadata.pages ?? 1) > 1) {
    return {
      ok: false,
      error: 'Animated images are not supported. Please choose a still photo.',
    };
  }
  if (!metadata.width || !metadata.height || metadata.width <= 0 || metadata.height <= 0) {
    return {
      ok: false,
      error: 'The selected image has invalid dimensions.',
    };
  }

  const attempts: ReadonlyArray<{ size: number; quality: number }> = [
    { size: 256, quality: 78 },
    { size: 256, quality: 66 },
    { size: 256, quality: 52 },
    { size: 224, quality: 52 },
    { size: 192, quality: 52 },
    { size: 160, quality: 48 },
    { size: 128, quality: 42 },
  ];

  try {
    for (const attempt of attempts) {
      // By default sharp strips ALL EXIF/XMP/IPTC/GPS metadata when .withMetadata() is NOT called.
      const outputBuffer = await sharp(inputBuffer, {
        limitInputPixels: MAX_INPUT_PIXELS,
        animated: false,
        failOn: 'warning',
      })
        .rotate()
        .resize(attempt.size, attempt.size, {
          fit: 'cover',
          position: 'centre',
        })
        .webp({
          quality: attempt.quality,
          effort: 4,
        })
        .toBuffer();

      if (outputBuffer.length > 0 && outputBuffer.length <= MAX_CUSTOM_AVATAR_DATA_BYTES) {
        // Authoritative server-side face check runs on the final cropped WebP image.
        const faceCheck = await validateAvatarBufferHasSingleFace(outputBuffer);
        if (!faceCheck.ok) {
          return {
            ok: false,
            error: faceCheck.error,
            code: faceCheck.code,
          };
        }
        return {
          ok: true,
          buffer: outputBuffer,
          dataUrl: `data:image/webp;base64,${outputBuffer.toString('base64')}`,
          mimeType: 'image/webp',
          byteLength: outputBuffer.length,
          width: attempt.size,
          height: attempt.size,
        };
      }
    }
  } catch {
    return {
      ok: false,
      error: 'Could not process the uploaded photo. Please try a different image.',
    };
  }

  return {
    ok: false,
    error: 'Could not compress photo small enough. Please choose a simpler image.',
  };
}
