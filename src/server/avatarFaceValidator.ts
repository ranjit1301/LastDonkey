import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';
import sharp from 'sharp';
import {
  FACE_DETECTION_MAX_DIM,
  FACE_VALIDATION_BUSY_MESSAGE,
  FACE_VALIDATION_ERROR_MESSAGE,
  FACE_VALIDATION_UNAVAILABLE_MESSAGE,
  detectFacesFromGrayscale,
  evaluateFaceValidation,
  unpackFaceCascade,
  type FaceRegionClassifier,
} from '../lib/faceCascade.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DEFAULT_MODEL_PATH = path.join(__dirname, 'models', 'facefinder');
const WORKER_SCRIPT_PATH = path.join(__dirname, 'avatarFaceWorker.mjs');

/** Bounds concurrent CPU scans to stay well inside free Render RAM (512 MB). */
const MAX_CONCURRENT_SCANS = 2;
const MAX_QUEUED_SCANS = 16;
const SCAN_TIMEOUT_MS = 5000;
const IDLE_WORKER_TTL_MS = 10_000;

export type ServerFaceValidationResult =
  | { ok: true; count: 1 }
  | {
      ok: false;
      code: 'NO_FACE' | 'MULTIPLE_FACES' | 'VALIDATION_UNAVAILABLE' | 'VALIDATION_BUSY';
      count: number;
      error: string;
    };

let cachedModelBuffer: Buffer | null = null;
let cachedFallbackClassifier: FaceRegionClassifier | null = null;

/**
 * Returns the raw MIT-licensed `facefinder` binary cascade bytes for the
 * `/api/avatars/face-model` lazy-load endpoint. Cached once in memory (~235 KB).
 */
export function getFaceModelBuffer(modelPath: string = DEFAULT_MODEL_PATH): Buffer | null {
  if (modelPath === DEFAULT_MODEL_PATH && cachedModelBuffer) {
    return cachedModelBuffer;
  }
  try {
    const buf = fs.readFileSync(modelPath);
    if (buf.byteLength < 64) return null;
    if (modelPath === DEFAULT_MODEL_PATH) {
      cachedModelBuffer = buf;
    }
    return buf;
  } catch {
    return null;
  }
}

interface PendingJob {
  resolve: (value: { count: number; maxScore: number }) => void;
  reject: (reason: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

class IsolatedFaceScannerPool {
  private worker: Worker | null = null;
  private workerFailed = false;
  private nextJobId = 1;
  private readonly pending = new Map<number, PendingJob>();
  private activeCount = 0;
  private readonly waitQueue: Array<() => void> = [];
  private idleTimer: ReturnType<typeof setTimeout> | null = null;

  private clearIdleTimer(): void {
    if (this.idleTimer) {
      clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
  }

  private scheduleIdleShutdown(): void {
    this.clearIdleTimer();
    if (!this.worker || this.activeCount > 0 || this.pending.size > 0) return;
    this.idleTimer = setTimeout(() => {
      this.idleTimer = null;
      if (this.worker && this.activeCount === 0 && this.pending.size === 0) {
        const w = this.worker;
        this.worker = null;
        void w.terminate();
      }
    }, IDLE_WORKER_TTL_MS);
    this.idleTimer.unref?.();
  }

  private ensureWorker(): Worker | null {
    if (this.workerFailed) return null;
    if (this.worker) return this.worker;
    if (!fs.existsSync(DEFAULT_MODEL_PATH) || !fs.existsSync(WORKER_SCRIPT_PATH)) {
      this.workerFailed = true;
      return null;
    }

    try {
      const worker = new Worker(WORKER_SCRIPT_PATH, {
        workerData: { modelPath: DEFAULT_MODEL_PATH },
      });
      // Do not keep the Node process alive solely for an idle avatar validator worker.
      worker.unref();
      worker.on('message', (msg: { id?: number; ok?: boolean; count?: number; maxScore?: number; error?: string }) => {
        if (typeof msg.id !== 'number') return;
        const job = this.pending.get(msg.id);
        if (!job) return;
        this.pending.delete(msg.id);
        clearTimeout(job.timer);
        if (msg.ok && typeof msg.count === 'number') {
          job.resolve({ count: msg.count, maxScore: typeof msg.maxScore === 'number' ? msg.maxScore : 0 });
        } else {
          job.reject(new Error(msg.error || 'Face validation worker failed'));
        }
      });
      worker.on('error', (err) => {
        this.clearIdleTimer();
        this.failAllPending(err instanceof Error ? err : new Error('Face validation worker crashed'));
        this.worker = null;
        this.workerFailed = true;
      });
      worker.on('exit', () => {
        if (this.worker === worker) {
          this.clearIdleTimer();
          this.failAllPending(new Error('Face validation worker exited unexpectedly'));
          this.worker = null;
        }
      });
      this.worker = worker;
      return worker;
    } catch {
      this.workerFailed = true;
      return null;
    }
  }

  private failAllPending(err: Error): void {
    for (const [id, job] of this.pending.entries()) {
      clearTimeout(job.timer);
      job.reject(err);
      this.pending.delete(id);
    }
  }

  private runFallbackSync(pixels: Uint8Array, width: number, height: number): { count: number; maxScore: number } {
    if (!cachedFallbackClassifier) {
      const buf = getFaceModelBuffer();
      if (!buf) {
        throw new Error('Face detection model unavailable');
      }
      cachedFallbackClassifier = unpackFaceCascade(buf);
    }
    const summary = detectFacesFromGrayscale({ pixels, width, height }, cachedFallbackClassifier);
    return { count: summary.count, maxScore: summary.maxScore };
  }

  public async scan(
    pixels: Uint8Array,
    width: number,
    height: number
  ): Promise<{ count: number; maxScore: number }> {
    if (this.activeCount >= MAX_CONCURRENT_SCANS) {
      if (this.waitQueue.length >= MAX_QUEUED_SCANS) {
        const busyErr = new Error('FACE_VALIDATION_BUSY');
        busyErr.name = 'FaceValidationBusyError';
        throw busyErr;
      }
      await new Promise<void>((resolve) => {
        this.waitQueue.push(resolve);
      });
    }

    this.activeCount += 1;
    this.clearIdleTimer();
    try {
      const worker = this.ensureWorker();
      if (!worker) {
        // Yield briefly so pending WS/HTTP ticks execute before fallback scan.
        await new Promise<void>((resolve) => setImmediate(resolve));
        return this.runFallbackSync(pixels, width, height);
      }

      const copy = new Uint8Array(pixels.byteLength);
      copy.set(pixels);
      const id = this.nextJobId;
      this.nextJobId += 1;

      return await new Promise<{ count: number; maxScore: number }>((resolve, reject) => {
        const timer = setTimeout(() => {
          this.pending.delete(id);
          reject(new Error('Face validation timed out'));
        }, SCAN_TIMEOUT_MS);
        timer.unref?.();

        this.pending.set(id, { resolve, reject, timer });
        worker.postMessage(
          { id, pixelsBuffer: copy.buffer, width, height },
          [copy.buffer]
        );
      });
    } finally {
      this.activeCount -= 1;
      const next = this.waitQueue.shift();
      if (next) {
        next();
      } else {
        this.scheduleIdleShutdown();
      }
    }
  }

  public dispose(): void {
    this.clearIdleTimer();
    this.failAllPending(new Error('Face validation pool disposed'));
    if (this.worker) {
      const w = this.worker;
      this.worker = null;
      void w.terminate();
    }
  }
}

const scannerPool = new IsolatedFaceScannerPool();

/**
 * Authoritative server-side human face count validation for a raster image buffer.
 * - Uses `sharp` to normalize orientation, downscale to max 320 px, and extract grayscale bytes.
 * - Runs detection off the main event loop via a bounded worker thread pool.
 * - Discards grayscale pixels immediately; stores zero landmarks, templates, or embeddings.
 */
export async function validateAvatarBufferHasSingleFace(
  imageBuffer: Buffer
): Promise<ServerFaceValidationResult> {
  if (!Buffer.isBuffer(imageBuffer) || imageBuffer.byteLength === 0) {
    return {
      ok: false,
      code: 'NO_FACE',
      count: 0,
      error: FACE_VALIDATION_ERROR_MESSAGE,
    };
  }

  let pixels: Uint8Array;
  let width: number;
  let height: number;
  try {
    const raw = await sharp(imageBuffer, {
      limitInputPixels: 8192 * 8192,
      animated: false,
      failOn: 'warning',
    })
      .rotate()
      .resize({
        width: FACE_DETECTION_MAX_DIM,
        height: FACE_DETECTION_MAX_DIM,
        fit: 'inside',
        withoutEnlargement: true,
      })
      .grayscale()
      .raw()
      .toBuffer({ resolveWithObject: true });
    pixels = new Uint8Array(raw.data.buffer, raw.data.byteOffset, raw.data.byteLength);
    width = raw.info.width;
    height = raw.info.height;
  } catch {
    return {
      ok: false,
      code: 'NO_FACE',
      count: 0,
      error: FACE_VALIDATION_ERROR_MESSAGE,
    };
  }

  try {
    const scanResult = await scannerPool.scan(pixels, width, height);
    const decision = evaluateFaceValidation({
      count: scanResult.count,
      faces:
        scanResult.count > 0
          ? Array.from({ length: scanResult.count }, () => ({
              cx: 0.5,
              cy: 0.5,
              size: 0.5,
              pixelSize: 128,
              score: scanResult.maxScore,
            }))
          : [],
      maxScore: scanResult.maxScore,
    });
    if (decision.ok) {
      return { ok: true, count: 1 };
    }
    return {
      ok: false,
      code: decision.reason === 'multiple_faces' ? 'MULTIPLE_FACES' : 'NO_FACE',
      count: decision.count,
      error: decision.error,
    };
  } catch (err) {
    if (err instanceof Error && err.name === 'FaceValidationBusyError') {
      return {
        ok: false,
        code: 'VALIDATION_BUSY',
        count: 0,
        error: FACE_VALIDATION_BUSY_MESSAGE,
      };
    }
    return {
      ok: false,
      code: 'VALIDATION_UNAVAILABLE',
      count: 0,
      error: FACE_VALIDATION_UNAVAILABLE_MESSAGE,
    };
  }
}

export function disposeFaceValidatorPool(): void {
  scannerPool.dispose();
}
