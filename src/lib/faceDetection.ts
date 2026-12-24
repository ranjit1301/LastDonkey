/**
 * Browser-side lazy-loaded human face detection helper.
 * Dynamically imported ONLY when a player chooses/replaces a photo in AvatarPicker
 * so gameplay, lobby, and profile viewing incur zero model download or CPU overhead.
 *
 * Local only: fetches our own MIT-licensed 235 KB `facefinder` cascade from
 * `/api/avatars/face-model` (never contacts external AI services and never stores
 * facial landmarks, biometric templates, or recognition embeddings).
 */

import {
  FACE_DETECTION_MAX_DIM,
  FACE_VALIDATION_ERROR_MESSAGE,
  computeAutoFaceCrop,
  detectFacesFromGrayscale,
  evaluateFaceValidation,
  unpackFaceCascade,
  type FaceBox,
  type FaceRegionClassifier,
} from './faceCascade';

export interface ClientFaceCheckResult {
  ok: boolean;
  count: number;
  faces: FaceBox[];
  suggestedCrop?: { zoom: number; offsetX: number; offsetY: number };
  unavailable?: boolean;
  error?: string;
}

const FACE_MODEL_ENDPOINT = '/api/avatars/face-model';

let cachedClassifier: FaceRegionClassifier | null = null;
let inflightLoader: Promise<FaceRegionClassifier | null> | null = null;

async function loadClientFaceClassifier(): Promise<FaceRegionClassifier | null> {
  if (cachedClassifier) return cachedClassifier;
  if (inflightLoader) return inflightLoader;

  inflightLoader = (async () => {
    try {
      const response = await fetch(FACE_MODEL_ENDPOINT, {
        method: 'GET',
        credentials: 'same-origin',
        cache: 'force-cache',
      });
      if (!response.ok) return null;
      const buffer = await response.arrayBuffer();
      const classifier = unpackFaceCascade(new Uint8Array(buffer));
      cachedClassifier = classifier;
      return classifier;
    } catch {
      return null;
    } finally {
      inflightLoader = null;
    }
  })();

  return inflightLoader;
}

function extractGrayscaleFromImage(
  img: HTMLImageElement
): { pixels: Uint8Array; width: number; height: number } | null {
  const naturalWidth = img.naturalWidth || img.width;
  const naturalHeight = img.naturalHeight || img.height;
  if (naturalWidth <= 0 || naturalHeight <= 0) return null;

  const scale = Math.min(1, FACE_DETECTION_MAX_DIM / Math.max(naturalWidth, naturalHeight));
  const width = Math.max(1, Math.round(naturalWidth * scale));
  const height = Math.max(1, Math.round(naturalHeight * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, width, height);

  const rgba = ctx.getImageData(0, 0, width, height).data;
  const pixels = new Uint8Array(width * height);
  for (let i = 0, p = 0; i < pixels.length; i += 1, p += 4) {
    // Standard ITU-R BT.601 luminance matching sharp's grayscale pipeline.
    pixels[i] = Math.round(0.299 * rgba[p] + 0.587 * rgba[p + 1] + 0.114 * rgba[p + 2]);
  }
  return { pixels, width, height };
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not load image for face check.'));
    img.src = src;
  });
}

/**
 * Runs instant local face detection on an already-loaded HTMLImageElement.
 */
export async function detectSingleFaceInImage(
  img: HTMLImageElement
): Promise<ClientFaceCheckResult> {
  const classifier = await loadClientFaceClassifier();
  if (!classifier) {
    return {
      ok: false,
      count: 0,
      faces: [],
      unavailable: true,
    };
  }

  const frame = extractGrayscaleFromImage(img);
  if (!frame) {
    return {
      ok: false,
      count: 0,
      faces: [],
      error: FACE_VALIDATION_ERROR_MESSAGE,
    };
  }

  const summary = detectFacesFromGrayscale(frame, classifier);
  const decision = evaluateFaceValidation(summary);
  if (!decision.ok) {
    return {
      ok: false,
      count: decision.count,
      faces: summary.faces,
      error: decision.error,
    };
  }

  const naturalWidth = img.naturalWidth || img.width;
  const naturalHeight = img.naturalHeight || img.height;
  return {
    ok: true,
    count: 1,
    faces: summary.faces,
    suggestedCrop: computeAutoFaceCrop(decision.face, naturalWidth, naturalHeight),
  };
}

/**
 * Runs instant local face detection on a cropped data URL (used right before upload save).
 */
export async function detectSingleFaceInDataUrl(
  dataUrl: string
): Promise<ClientFaceCheckResult> {
  try {
    const img = await loadImage(dataUrl);
    return await detectSingleFaceInImage(img);
  } catch {
    return {
      ok: false,
      count: 0,
      faces: [],
      error: FACE_VALIDATION_ERROR_MESSAGE,
    };
  }
}
