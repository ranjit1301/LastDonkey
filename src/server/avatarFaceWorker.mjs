import fs from 'node:fs';
import { parentPort, workerData } from 'node:worker_threads';

// Pure JS cascade runner executed in a dedicated worker thread so CPU face scans
// never block the main Node.js event loop / real-time multiplayer WebSocket rooms.
const modelPath = workerData?.modelPath;
const FACE_SCORE_THRESHOLD = 50.0;
const FACE_CLUSTER_IOU_THRESHOLD = 0.2;

function unpackFaceCascade(rawBytes) {
  const bytes = new Int8Array(rawBytes.buffer, rawBytes.byteOffset, rawBytes.byteLength);
  if (bytes.byteLength < 64) {
    throw new Error('Face detection model is truncated or invalid.');
  }
  const dview = new DataView(new ArrayBuffer(4));
  const readInt32 = (offset) => {
    dview.setUint8(0, bytes[offset] & 0xff);
    dview.setUint8(1, bytes[offset + 1] & 0xff);
    dview.setUint8(2, bytes[offset + 2] & 0xff);
    dview.setUint8(3, bytes[offset + 3] & 0xff);
    return dview.getInt32(0, true);
  };
  const readFloat32 = (offset) => {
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
  const expectedMinBytes = p + ntrees * ((4 * pow2tdepth - 4) + 4 * pow2tdepth + 4);
  if (bytes.byteLength < expectedMinBytes) {
    throw new Error('Face detection model payload is incomplete.');
  }

  const tcodes = new Int8Array(ntrees * 4 * pow2tdepth);
  const tpreds = new Float32Array(ntrees * pow2tdepth);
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

  return function classifyRegion(r, c, s, pixels, ldim) {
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

function clusterDetections(detections, iouThreshold) {
  const sorted = detections.sort((a, b) => b[3] - a[3]);
  const assigned = new Uint8Array(sorted.length);
  const clusters = [];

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

function scanFrame(pixels, width, height) {
  const minDim = Math.min(width, height);
  const minSize = Math.max(20, Math.floor(minDim * 0.08));
  const maxSize = minDim;
  const shiftFactor = 0.1;
  const scaleFactor = 1.1;
  const rawDetections = [];
  let scale = minSize;

  while (scale <= maxSize) {
    const step = Math.max(shiftFactor * scale, 1) >> 0;
    const offset = (scale / 2 + 1) >> 0;
    for (let r = offset; r <= height - offset; r += step) {
      for (let c = offset; c <= width - offset; c += step) {
        const q = classifyRegion(r, c, scale, pixels, width);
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
  let count = 0;
  for (let i = 0; i < clusters.length; i += 1) {
    if (clusters[i][3] >= FACE_SCORE_THRESHOLD) {
      count += 1;
    }
  }
  return { count, maxScore };
}

let classifyRegion;
try {
  const buf = fs.readFileSync(modelPath);
  classifyRegion = unpackFaceCascade(buf);
} catch (err) {
  parentPort?.postMessage({
    id: -1,
    ok: false,
    error: err instanceof Error ? err.message : 'Failed to load face model',
  });
  process.exit(1);
}

parentPort?.on('message', (msg) => {
  const { id, pixelsBuffer, width, height } = msg || {};
  try {
    const pixels = new Uint8Array(pixelsBuffer);
    const result = scanFrame(pixels, width, height);
    parentPort?.postMessage({ id, ok: true, count: result.count, maxScore: result.maxScore });
  } catch (err) {
    parentPort?.postMessage({
      id,
      ok: false,
      error: err instanceof Error ? err.message : 'Face scan failed',
    });
  }
});
