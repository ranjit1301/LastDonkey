/**
 * Independent ambient background music engine for Last Donkey.
 *
 * Uses the owner-approved Soft Jazz Lounge MP3 with sample-accurate Web Audio
 * equal-power crossfade looping so playback transitions seamlessly without gaps
 * or clicks.
 *
 * Isolation & reliability guarantees:
 * - Uses its own dedicated AudioContext and GainNode completely separate from
 *   sound effects (src/lib/audio.ts), timer countdown ticks, Foxy tutorial
 *   narration, and WebRTC voice chat.
 * - Fetches and decodes the MP3 once into memory; a monotonic session guard and
 *   active source registry guarantee zero duplicate playback after screen
 *   rotation, reconnect, rematch, or rapid ON/OFF toggling.
 * - Respects user volume preference (0..1, default 0.25), automatically ducks
 *   during active voice chat, and pauses when the app moves into the background.
 * - Safe in browsers with autoplay restrictions: unlocks cleanly on the first
 *   user gesture.
 */

export const BACKGROUND_MUSIC_URL = '/assets/aistudio/01-Soft-Jazz-Lounge_eb0bc49e.mp3';

// Track is mastered softly (-23.2 dB mean / -8.8 dB peak); 0.90 max keeps 100%
// comfortable without clipping while default 0.25 stays gentle behind gameplay.
const MAX_MUSIC_GAIN = 0.9;
const DEFAULT_VOLUME = 0.25;
const VOICE_DUCK_FACTOR = 0.2;
const FADE_SECONDS = 0.35;
const CROSSFADE_SECONDS = 1.5;
const LOOKAHEAD_MS = 280;
const MAX_EDGE_TRIM_SECONDS = 0.08;
const EDGE_SILENCE_THRESHOLD = 0.0015;

interface ActiveSourceEntry {
  source: AudioBufferSourceNode;
  gain: GainNode;
}

interface MusicEngineState {
  ctx: AudioContext | null;
  masterGain: GainNode | null;
  buffer: AudioBuffer | null;
  loopStartSec: number;
  loopEndSec: number;
  loadPromise: Promise<AudioBuffer | null> | null;
  activeSources: Set<ActiveSourceEntry>;
  loopTimerId: number | null;
  sessionId: number;
  currentCycleStartCtxTime: number;
  currentCycleOffsetSec: number;
  playbackOffsetSec: number;
  enabled: boolean;
  playing: boolean;
  ducked: boolean;
  pausedByBackground: boolean;
  volume: number;
  listenersBound: boolean;
  gestureUnlockBound: boolean;
}

const state: MusicEngineState = {
  ctx: null,
  masterGain: null,
  buffer: null,
  loopStartSec: 0,
  loopEndSec: 0,
  loadPromise: null,
  activeSources: new Set(),
  loopTimerId: null,
  sessionId: 0,
  currentCycleStartCtxTime: 0,
  currentCycleOffsetSec: 0,
  playbackOffsetSec: 0,
  enabled: false,
  playing: false,
  ducked: false,
  pausedByBackground: false,
  volume: DEFAULT_VOLUME,
  listenersBound: false,
  gestureUnlockBound: false,
};

export function clampMusicVolume(raw: unknown): number {
  const num = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(num)) return DEFAULT_VOLUME;
  return Math.max(0, Math.min(1, Math.round(num * 100) / 100));
}

function computeTargetGain(): number {
  if (!state.enabled || state.pausedByBackground) return 0;
  const vol = clampMusicVolume(state.volume);
  if (vol <= 0.001) return 0;
  const duck = state.ducked ? VOICE_DUCK_FACTOR : 1;
  return Math.max(0, Math.min(1, MAX_MUSIC_GAIN * vol * duck));
}

function applyGain(fadeSec = FADE_SECONDS): void {
  if (!state.ctx || !state.masterGain) return;
  try {
    const now = state.ctx.currentTime;
    const target = computeTargetGain();
    const gainParam = state.masterGain.gain;
    gainParam.cancelScheduledValues(now);
    gainParam.setValueAtTime(Math.max(0, gainParam.value), now);
    gainParam.linearRampToValueAtTime(target, now + Math.max(0.03, fadeSec));
  } catch {
    // ignore gain ramp errors in restricted WebViews
  }
}

function createEqualPowerCurve(direction: 'in' | 'out', steps = 32): Float32Array {
  const curve = new Float32Array(steps);
  for (let i = 0; i < steps; i++) {
    const t = i / (steps - 1);
    curve[i] = direction === 'in' ? Math.sin(t * Math.PI * 0.5) : Math.cos(t * Math.PI * 0.5);
  }
  return curve;
}

const FADE_IN_CURVE = createEqualPowerCurve('in');
const FADE_OUT_CURVE = createEqualPowerCurve('out');

function applyFadeCurve(
  gainParam: AudioParam,
  direction: 'in' | 'out',
  startTime: number,
  durationSec: number
): void {
  const safeDur = Math.max(0.05, durationSec);
  const curve = direction === 'in' ? FADE_IN_CURVE : FADE_OUT_CURVE;
  try {
    gainParam.setValueCurveAtTime(curve as Float32Array<ArrayBuffer>, startTime, safeDur);
  } catch {
    gainParam.setValueAtTime(direction === 'in' ? 0 : 1, startTime);
    gainParam.linearRampToValueAtTime(direction === 'in' ? 1 : 0, startTime + safeDur);
  }
}

function getMusicContext(): { ctx: AudioContext; masterGain: GainNode } | null {
  if (typeof window === 'undefined') return null;
  if (!state.ctx || !state.masterGain) {
    const AudioContextClass =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioContextClass) return null;
    try {
      const ctx = new AudioContextClass();
      const masterGain = ctx.createGain();
      masterGain.gain.setValueAtTime(0, ctx.currentTime);
      masterGain.connect(ctx.destination);

      state.ctx = ctx;
      state.masterGain = masterGain;
    } catch {
      return null;
    }
  }
  return { ctx: state.ctx, masterGain: state.masterGain };
}

/**
 * Computes tight usable loop bounds by trimming tiny silent MP3 encoder padding
 * (capped at 80ms per edge) so crossfades always overlap active lounge music.
 */
function computeLoopBounds(buffer: AudioBuffer): { startSec: number; endSec: number } {
  const sampleRate = buffer.sampleRate;
  const totalSamples = buffer.length;
  const maxTrimSamples = Math.min(
    Math.floor(totalSamples * 0.05),
    Math.floor(sampleRate * MAX_EDGE_TRIM_SECONDS)
  );
  const channelData: Float32Array[] = [];
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    channelData.push(buffer.getChannelData(c));
  }

  const isAudible = (idx: number): boolean => {
    for (let c = 0; c < channelData.length; c++) {
      if (Math.abs(channelData[c][idx]) >= EDGE_SILENCE_THRESHOLD) return true;
    }
    return false;
  };

  let startSample = 0;
  while (startSample < maxTrimSamples && !isAudible(startSample)) {
    startSample++;
  }

  let endSample = totalSamples - 1;
  const minEndSample = totalSamples - 1 - maxTrimSamples;
  while (endSample > minEndSample && !isAudible(endSample)) {
    endSample--;
  }

  const startSec = startSample / sampleRate;
  const endSec = Math.max(startSec + 1, (endSample + 1) / sampleRate);
  return { startSec, endSec };
}

async function ensureTrackBuffer(ctx: AudioContext): Promise<AudioBuffer | null> {
  if (state.buffer) return state.buffer;
  if (state.loadPromise) return state.loadPromise;
  if (typeof fetch !== 'function') return null;

  state.loadPromise = fetch(BACKGROUND_MUSIC_URL, { credentials: 'same-origin' })
    .then(async (res) => {
      if (!res.ok) return null;
      const arrayBuf = await res.arrayBuffer();
      const decoded = await ctx.decodeAudioData(arrayBuf.slice(0));
      const { startSec, endSec } = computeLoopBounds(decoded);
      state.buffer = decoded;
      state.loopStartSec = startSec;
      state.loopEndSec = endSec;
      return decoded;
    })
    .catch(() => null)
    .finally(() => {
      state.loadPromise = null;
    });

  return state.loadPromise;
}

function clearLoopTimer(): void {
  if (typeof window !== 'undefined' && state.loopTimerId !== null) {
    window.clearTimeout(state.loopTimerId);
    state.loopTimerId = null;
  }
}

function stopAllActiveSources(saveOffset: boolean): void {
  if (saveOffset && state.ctx && state.playing && state.loopEndSec > state.loopStartSec) {
    const usableLen = state.loopEndSec - state.loopStartSec;
    const elapsed = Math.max(0, state.ctx.currentTime - state.currentCycleStartCtxTime);
    const nextOffset = (state.currentCycleOffsetSec + elapsed) % usableLen;
    state.playbackOffsetSec = Number.isFinite(nextOffset) ? nextOffset : 0;
  }

  clearLoopTimer();
  state.playing = false;

  for (const entry of state.activeSources) {
    try {
      entry.source.onended = null;
      entry.source.stop();
    } catch {
      // source may already have stopped
    }
    try {
      entry.source.disconnect();
      entry.gain.disconnect();
    } catch {
      // ignore disconnect errors
    }
  }
  state.activeSources.clear();
}

function scheduleBufferPass(
  sessionId: number,
  startCtxTime: number,
  offsetFromLoopStartSec: number,
  previousEntry: ActiveSourceEntry | null
): void {
  if (sessionId !== state.sessionId || !state.enabled || state.pausedByBackground) return;
  if (!state.ctx || !state.masterGain || !state.buffer) return;

  const { ctx, masterGain, buffer } = state;
  const usableLen = Math.max(0.5, state.loopEndSec - state.loopStartSec);
  const crossfadeSec = Math.min(CROSSFADE_SECONDS, usableLen * 0.25);
  const safeOffset = ((offsetFromLoopStartSec % usableLen) + usableLen) % usableLen;
  const remainingSec = usableLen - safeOffset;
  const bufferStartOffset = state.loopStartSec + safeOffset;

  const source = ctx.createBufferSource();
  source.buffer = buffer;

  const passGain = ctx.createGain();
  source.connect(passGain);
  passGain.connect(masterGain);

  const entry: ActiveSourceEntry = { source, gain: passGain };
  state.activeSources.add(entry);

  source.onended = () => {
    state.activeSources.delete(entry);
    try {
      source.disconnect();
      passGain.disconnect();
    } catch {
      // ignore cleanup errors
    }
  };

  if (previousEntry) {
    // Smooth equal-power crossfade between the tail of the previous pass and the head of this one
    const fadeStart = startCtxTime;
    try {
      previousEntry.gain.gain.cancelScheduledValues(fadeStart);
      applyFadeCurve(previousEntry.gain.gain, 'out', fadeStart, crossfadeSec);
      previousEntry.source.stop(fadeStart + crossfadeSec + 0.05);
    } catch {
      // ignore if previous already ended
    }
    applyFadeCurve(passGain.gain, 'in', fadeStart, crossfadeSec);
  } else {
    passGain.gain.setValueAtTime(1, startCtxTime);
  }

  state.currentCycleStartCtxTime = startCtxTime;
  state.currentCycleOffsetSec = safeOffset;
  state.playing = true;

  const playDuration = Math.max(0.1, remainingSec + crossfadeSec);
  try {
    source.start(startCtxTime, bufferStartOffset, playDuration);
  } catch {
    state.activeSources.delete(entry);
    return;
  }

  // Schedule the next overlapping pass slightly ahead of the crossfade boundary
  const nextStartCtxTime = startCtxTime + Math.max(0.25, remainingSec - crossfadeSec);
  const waitMs = Math.max(
    40,
    (nextStartCtxTime - ctx.currentTime) * 1000 - LOOKAHEAD_MS
  );

  clearLoopTimer();
  if (typeof window !== 'undefined') {
    state.loopTimerId = window.setTimeout(() => {
      if (sessionId !== state.sessionId || !state.enabled || state.pausedByBackground) return;
      const targetStart = Math.max(ctx.currentTime + 0.04, nextStartCtxTime);
      scheduleBufferPass(sessionId, targetStart, 0, entry);
    }, waitMs);
  }
}

function startLoopIfNeeded(): void {
  if (!state.enabled || state.pausedByBackground) return;
  bindLifecycleListeners();

  const audio = getMusicContext();
  if (!audio) return;

  if (audio.ctx.state === 'suspended') {
    audio.ctx
      .resume()
      .then(() => {
        if (state.enabled && !state.pausedByBackground) {
          applyGain(FADE_SECONDS);
          void beginPlaybackSession();
        }
      })
      .catch(() => {
        bindGestureUnlock();
      });
    bindGestureUnlock();
    return;
  }

  applyGain(FADE_SECONDS);
  void beginPlaybackSession();
}

async function beginPlaybackSession(): Promise<void> {
  if (!state.enabled || state.pausedByBackground) return;
  if (state.playing && state.activeSources.size > 0) return;

  const audio = getMusicContext();
  if (!audio || audio.ctx.state !== 'running') {
    bindGestureUnlock();
    return;
  }

  const sessionId = ++state.sessionId;
  const buffer = await ensureTrackBuffer(audio.ctx);
  if (!buffer) return;
  if (sessionId !== state.sessionId || !state.enabled || state.pausedByBackground) return;
  if (audio.ctx.state !== 'running') {
    bindGestureUnlock();
    return;
  }

  // Defensive cleanup guarantees zero duplicate overlapping sessions
  stopAllActiveSources(false);
  applyGain(FADE_SECONDS);
  scheduleBufferPass(sessionId, audio.ctx.currentTime + 0.03, state.playbackOffsetSec, null);
}

function onVisibilityChange(): void {
  if (typeof document === 'undefined') return;
  if (document.hidden) {
    state.pausedByBackground = true;
    state.sessionId++;
    stopAllActiveSources(true);
    applyGain(0.08);
    state.ctx?.suspend?.().catch(() => {});
  } else {
    state.pausedByBackground = false;
    if (state.enabled) {
      startLoopIfNeeded();
    }
  }
}

function onPageHide(): void {
  state.pausedByBackground = true;
  state.sessionId++;
  stopAllActiveSources(true);
  applyGain(0.06);
}

function onPageShow(): void {
  state.pausedByBackground = typeof document !== 'undefined' ? document.hidden : false;
  if (state.enabled && !state.pausedByBackground) {
    startLoopIfNeeded();
  }
}

function bindLifecycleListeners(): void {
  if (state.listenersBound || typeof window === 'undefined') return;
  state.listenersBound = true;
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', onVisibilityChange);
  }
  window.addEventListener('pagehide', onPageHide);
  window.addEventListener('pageshow', onPageShow);
}

function onFirstUserGesture(): void {
  unbindGestureUnlock();
  if (state.enabled && !state.pausedByBackground) {
    startLoopIfNeeded();
  }
}

function unbindGestureUnlock(): void {
  if (!state.gestureUnlockBound || typeof window === 'undefined') return;
  state.gestureUnlockBound = false;
  window.removeEventListener('pointerdown', onFirstUserGesture);
  window.removeEventListener('keydown', onFirstUserGesture);
}

function bindGestureUnlock(): void {
  if (state.gestureUnlockBound || typeof window === 'undefined') return;
  state.gestureUnlockBound = true;
  window.addEventListener('pointerdown', onFirstUserGesture, { passive: true });
  window.addEventListener('keydown', onFirstUserGesture, { passive: true });
}

export function isBackgroundMusicPlaying(): boolean {
  return state.playing && !state.pausedByBackground;
}

export function isBackgroundMusicEnabled(): boolean {
  return state.enabled;
}

export function isBackgroundMusicDucked(): boolean {
  return state.ducked;
}

export function getBackgroundMusicVolume(): number {
  return state.volume;
}

/**
 * Sets the background music volume (0..1) independently of SFX, timer ticks,
 * Foxy tutorial narration, and voice chat.
 */
export function setBackgroundMusicVolume(volume: number): void {
  state.volume = clampMusicVolume(volume);
  applyGain(0.12);
}

/**
 * Smoothly ducks background music while voice chat is active.
 */
export function setBackgroundMusicDucked(ducked: boolean): void {
  state.ducked = Boolean(ducked);
  applyGain(0.18);
}

/**
 * Starts or stops the independent Soft Jazz Lounge background music loop.
 * Safe no-op in SSR / non-WebAudio environments and never touches SFX, timer
 * ticks, Foxy narration, or voice chat.
 */
export function setBackgroundMusicEnabled(enabled: boolean): void {
  state.enabled = Boolean(enabled);

  if (!state.enabled) {
    unbindGestureUnlock();
    stopBackgroundMusic();
    return;
  }

  state.pausedByBackground = typeof document !== 'undefined' ? document.hidden : false;
  if (!state.pausedByBackground) {
    startLoopIfNeeded();
  }
}

export function stopBackgroundMusic(): void {
  state.sessionId++;
  applyGain(0.14);
  stopAllActiveSources(true);
}

/**
 * Disposes the dedicated background music AudioContext, cached sources, and
 * lifecycle listeners cleanly.
 */
export function disposeBackgroundMusic(): void {
  state.enabled = false;
  state.ducked = false;
  unbindGestureUnlock();
  stopBackgroundMusic();
  if (state.listenersBound && typeof window !== 'undefined') {
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', onVisibilityChange);
    }
    window.removeEventListener('pagehide', onPageHide);
    window.removeEventListener('pageshow', onPageShow);
    state.listenersBound = false;
  }
  if (state.ctx) {
    try {
      state.ctx.close().catch(() => {});
    } catch {
      // ignore close errors
    }
    state.ctx = null;
    state.masterGain = null;
  }
  state.buffer = null;
  state.loopStartSec = 0;
  state.loopEndSec = 0;
  state.playbackOffsetSec = 0;
  state.currentCycleOffsetSec = 0;
}
