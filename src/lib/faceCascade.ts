/**
 * Pure TypeScript, zero-dependency local human face detection cascade.
 * Algorithm based on pico.js (MIT License, https://github.com/nenadmarkus/picojs).
 *
 * Privacy guarantee: Performs face detection ONLY (count + transient crop box).
 * Never computes or stores facial landmarks, biometric templates, or embeddings.
 * Shared cleanly between browser (Canvas grayscale) and Node 22 server (sharp grayscale).
 */

export const FACE_VALIDATION_ERROR_MESSAGE =
  'Please upload a clear photograph containing a single human face.';

export const FACE_VALIDATION_UNAVAILABLE_MESSAGE =
  'Photo verification is temporarily unavailable. Please try again in a moment.';

export const FACE_VALIDATION_BUSY_MESSAGE =
  'Too many photo uploads are being checked right now. Please wait a second and try again.';

/** Maximum side length used when scanning grayscale pixels for face detection. */
export const FACE_DETECTION_MAX_DIM = 320;

/**
 * Empirical confidence threshold for Nenad Markuš's `facefinder` cascade.
 * Benchmarked against real photos & built-in artwork:
 * - Real frontal/slightly-tilted human faces: 103 – 241
 * - Dogs, scenery, solid/noise, heavy blur, cartoon avatars: 0 – 10.2
 */
export const FACE_SCORE_THRESHOLD = 50.0;

/** IoU overlap threshold for non-maximum suppression clustering. */
export const FACE_CLUSTER_IOU_THRESHOLD = 0.2;

export interface FaceBox {
  /** Normalized horizontal center in [0, 1]. */
  cx: number;
  /** Normalized vertical center in [0, 1]. */
  cy: number;
  /** Normalized square bounding-box diameter relative to min(width, height). */
  size: number;
  /** Relative face-box diameter in pixels inside the scanned grayscale frame. */
  pixelSize: number;
  /** Raw cascade confidence score. */
  score: number;
}

export interface FaceDetectionSummary {
  count: number;
  faces: FaceBox[];
  maxScore: number;
}

export interface GrayscaleFrame {
  pixels: Uint8Array;
  width: number;
  height: number;
  ldim?: number;
}

export type FaceRegionClassifier = (
  r: number,
  c: number,
  s: number,
  pixels: Uint8Array,
  ldim: number
) => number;

export type FaceValidationDecision =
  | { ok: true; face: FaceBox }
  | { ok: false; reason: 'no_face' | 'multiple_faces'; count: number; error: string };

/**
 * Unpacks the MIT-licensed pico `facefinder` binary cascade with strict bounds checks
 * so truncated or corrupted model files fail safely instead of reading out of bounds.
 */
export function unpackFaceCascade(rawBytes: Int8Array | Uint8Array): FaceRegionClassifier {
  const bytes =
    rawBytes instanceof Int8Array
      ? rawBytes
      : new Int8Array(rawBytes.buffer, rawBytes.byteOffset, rawBytes.byteLength);

  if (bytes.byteLength < 64) {
    throw new Error('Face detection model is truncated or invalid.');
  }

  const dview = new DataView(new ArrayBuffer(4));
  const readInt32 = (offset: number): number => {
    dview.setUint8(0, bytes[offset] & 0xff);
    dview.setUint8(1, bytes[offset + 1] & 0xff);
    dview.setUint8(2, bytes[offset + 2] & 0xff);
    dview.setUint8(3, bytes[offset + 3] & 0xff);
    return dview.getInt32(0, true);
  };
  const readFloat32 = (offset: number): number => {
    dview.setUint8(0, bytes[offset] & 0xff);
    dview.setUint8(1, bytes[offset + 1] & 0xff);
    dview.setUint8(2, bytes[offset + 2] & 0xff);
    dview.setUint8(3, bytes[offset + 3] & 0xff);
    return dview.getFloat32(0, true);
  };

  let p = 8;
  const tdepth = readInt32(p);
  p += 4;
  const ntrees = readInt32(p);
  p += 4;

  if (tdepth < 1 || tdepth > 12 || ntrees < 1 || ntrees > 5000) {
    throw new Error('Face detection model header is invalid.');
  }

  const pow2tdepth = 1 << tdepth;
  const tcodesLen = ntrees * 4 * pow2tdepth;
  const tpredsLen = ntrees * pow2tdepth;
  const expectedMinBytes = p + ntrees * ((4 * pow2tdepth - 4) + 4 * pow2tdepth + 4);
  if (bytes.byteLength < expectedMinBytes) {
    throw new Error('Face detection model payload is incomplete.');
  }

  const tcodes = new Int8Array(tcodesLen);
  const tpreds = new Float32Array(tpredsLen);
  const thresh = new Float32Array(ntrees);

  let tcodeOffset = 0;
  let tpredOffset = 0;
  for (let t = 0; t < ntrees; t += 1) {
    tcodes[tcodeOffset] = 0;
    tcodes[tcodeOffset + 1] = 0;
    tcodes[tcodeOffset + 2] = 0;
    tcodes[tcodeOffset + 3] = 0;
    tcodeOffset += 4;

    const innerBytes = 4 * pow2tdepth - 4;
    tcodes.set(bytes.subarray(p, p + innerBytes), tcodeOffset);
    tcodeOffset += innerBytes;
    p += innerBytes;

    for (let i = 0; i < pow2tdepth; i += 1) {
      tpreds[tpredOffset] = readFloat32(p);
      tpredOffset += 1;
      p += 4;
    }

    thresh[t] = readFloat32(p);
    p += 4;
  }

  return function classifyRegion(
    r: number,
    c: number,
    s: number,
    pixels: Uint8Array,
    ldim: number
  ): number {
    const rFixed = 256 * r;
    const cFixed = 256 * c;
    let root = 0;
    let score = 0.0;
    for (let i = 0; i < ntrees; i += 1) {
      let idx = 1;
      for (let j = 0; j < tdepth; j += 1) {
        const node = root + 4 * idx;
        const r1 = (rFixed + tcodes[node] * s) >> 8;
        const c1 = (cFixed + tcodes[node + 1] * s) >> 8;
        const r2 = (rFixed + tcodes[node + 2] * s) >> 8;
        const c2 = (cFixed + tcodes[node + 3] * s) >> 8;
        idx = 2 * idx + (pixels[r1 * ldim + c1] <= pixels[r2 * ldim + c2] ? 1 : 0);
      }
      score += tpreds[pow2tdepth * i + idx - pow2tdepth];
      if (score <= thresh[i]) return -1;
      root += 4 * pow2tdepth;
    }
    return score - thresh[ntrees - 1];
  };
}

function clusterDetections(
  detections: Array<[number, number, number, number]>,
  iouThreshold: number
): Array<[number, number, number, number]> {
  const sorted = detections.sort((a, b) => b[3] - a[3]);
  const assigned = new Uint8Array(sorted.length);
  const clusters: Array<[number, number, number, number]> = [];

  for (let i = 0; i < sorted.length; i += 1) {
    if (assigned[i] !== 0) continue;
    const r1 = sorted[i][0];
    const c1 = sorted[i][1];
    const s1 = sorted[i][2];
    let sumR = 0;
    let sumC = 0;
    let sumS = 0;
    let sumQ = 0;
    let count = 0;

    for (let j = i; j < sorted.length; j += 1) {
      const r2 = sorted[j][0];
      const c2 = sorted[j][1];
      const s2 = sorted[j][2];
      const overR = Math.max(0, Math.min(r1 + s1 / 2, r2 + s2 / 2) - Math.max(r1 - s1 / 2, r2 - s2 / 2));
      const overC = Math.max(0, Math.min(c1 + s1 / 2, c2 + s2 / 2) - Math.max(c1 - s1 / 2, c2 - s2 / 2));
      const inter = overR * overC;
      const denom = s1 * s1 + s2 * s2 - inter;
      const iou = denom > 0 ? inter / denom : 0;

      if (iou > iouThreshold) {
        assigned[j] = 1;
        sumR += r2;
        sumC += c2;
        sumS += s2;
        sumQ += sorted[j][3];
        count += 1;
      }
    }

    if (count > 0) {
      clusters.push([sumR / count, sumC / count, sumS / count, sumQ]);
    }
  }

  return clusters;
}

/**
 * Runs the cascade across a single grayscale frame and returns normalized,
 * non-maximum-suppressed human face candidates passing `FACE_SCORE_THRESHOLD`.
 */
export function detectFacesFromGrayscale(
  frame: GrayscaleFrame,
  classifier: FaceRegionClassifier,
  scoreThreshold: number = FACE_SCORE_THRESHOLD
): FaceDetectionSummary {
  const { pixels, width, height } = frame;
  const ldim = frame.ldim ?? width;
  if (width < 20 || height < 20 || pixels.byteLength < ldim * height) {
    return { count: 0, faces: [], maxScore: 0 };
  }

  const minDim = Math.min(width, height);
  const minSize = Math.max(20, Math.floor(minDim * 0.08));
  const maxSize = minDim;
  const shiftFactor = 0.1;
  const scaleFactor = 1.1;

  const rawDetections: Array<[number, number, number, number]> = [];
  let scale = minSize;
  while (scale <= maxSize) {
    const step = Math.max(shiftFactor * scale, 1) >> 0;
    const offset = (scale / 2 + 1) >> 0;
    for (let r = offset; r <= height - offset; r += step) {
      for (let c = offset; c <= width - offset; c += step) {
        const q = classifier(r, c, scale, pixels, ldim);
        if (q > 0.0) {
          rawDetections.push([r, c, scale, q]);
        }
      }
    }
    scale *= scaleFactor;
  }

  const clusters = clusterDetections(rawDetections, FACE_CLUSTER_IOU_THRESHOLD).sort(
    (a, b) => b[3] - a[3]
  );
  const maxScore = clusters.length > 0 ? clusters[0][3] : 0;

  const faces: FaceBox[] = clusters
    .filter((entry) => entry[3] >= scoreThreshold)
    .map((entry) => ({
      cy: Math.max(0, Math.min(1, entry[0] / height)),
      cx: Math.max(0, Math.min(1, entry[1] / width)),
      size: Math.max(0, Math.min(1, entry[2] / minDim)),
      pixelSize: entry[2],
      score: entry[3],
    }));

  return {
    count: faces.length,
    faces,
    maxScore,
  };
}

/**
 * Enforces the exact single-face rule with the required user-friendly error message.
 */
export function evaluateFaceValidation(summary: FaceDetectionSummary): FaceValidationDecision {
  if (summary.count === 1 && summary.faces[0]) {
    return { ok: true, face: summary.faces[0] };
  }
  if (summary.count === 0) {
    return {
      ok: false,
      reason: 'no_face',
      count: 0,
      error: FACE_VALIDATION_ERROR_MESSAGE,
    };
  }
  return {
    ok: false,
    reason: 'multiple_faces',
    count: summary.count,
    error: FACE_VALIDATION_ERROR_MESSAGE,
  };
}

/**
 * Computes an automatic face-centered square crop suggestion (zoom + pan) compatible
 * with `renderCroppedCustomAvatar()` in `src/lib/customAvatar.ts`.
 */
export function computeAutoFaceCrop(
  face: FaceBox,
  naturalWidth: number,
  naturalHeight: number
): { zoom: number; offsetX: number; offsetY: number } {
  if (naturalWidth <= 0 || naturalHeight <= 0) {
    return { zoom: 1, offsetX: 0, offsetY: 0 };
  }
  const minDim = Math.min(naturalWidth, naturalHeight);
  const faceDiameterPx = face.size * minDim;
  // Frame head & shoulders comfortably (~2.15× the detected face box).
  const desiredCropSide = Math.max(minDim / 3, Math.min(minDim, faceDiameterPx * 2.15));
  const rawZoom = minDim / desiredCropSide;
  const zoom = Math.max(1, Math.min(3, Math.round(rawZoom * 20) / 20));

  const cropSide = minDim / zoom;
  const maxPanX = Math.max(0, (naturalWidth - cropSide) / 2);
  const maxPanY = Math.max(0, (naturalHeight - cropSide) / 2);

  const faceCenterX = face.cx * naturalWidth;
  const faceCenterY = face.cy * naturalHeight;

  const offsetX =
    maxPanX > 0.5
      ? Math.max(-1, Math.min(1, Math.round(((faceCenterX - naturalWidth / 2) / maxPanX) * 20) / 20))
      : 0;
  const offsetY =
    maxPanY > 0.5
      ? Math.max(-1, Math.min(1, Math.round(((faceCenterY - naturalHeight / 2) / maxPanY) * 20) / 20))
      : 0;

  return { zoom, offsetX, offsetY };
}
