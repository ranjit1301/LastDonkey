import type { VoiceParticipantState, VoiceSignalPayload } from '../server/roomTypes';

export type VoiceInputMode = 'open' | 'ptt';

export interface VoiceClientSnapshot {
  supported: boolean;
  joined: boolean;
  joining: boolean;
  micMuted: boolean;
  speakerMuted: boolean;
  mode: VoiceInputMode;
  pttPressed: boolean;
  speaking: boolean;
  mutedPeerIds: string[];
  connectedPeerIds: string[];
  error: string | null;
}

export interface EffectiveMicTransmissionInput {
  joined: boolean;
  micMuted: boolean;
  mode: VoiceInputMode;
  pttPressed: boolean;
}

const DEFAULT_ICE_SERVERS: RTCIceServer[] = [
  { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] },
];

/**
 * Deterministic glare-free offer selection for a P2P WebRTC mesh:
 * Only the lexicographically smaller playerId initiates the SDP offer.
 */
export function shouldInitiateWebRtcOffer(myPlayerId: string, peerPlayerId: string): boolean {
  if (!myPlayerId || !peerPlayerId || myPlayerId === peerPlayerId) return false;
  return myPlayerId < peerPlayerId;
}

/**
 * Determines whether the local microphone audio track should currently transmit audio.
 */
export function resolveEffectiveMicTransmission(input: EffectiveMicTransmissionInput): boolean {
  if (!input.joined || input.micMuted) return false;
  if (input.mode === 'ptt') {
    return input.pttPressed;
  }
  return true;
}

/**
 * Determines whether a specific remote peer's audio element should be muted.
 */
export function computePeerAudioMuted(params: {
  speakerMuted: boolean;
  mutedPeerIds: ReadonlySet<string>;
  peerId: string;
}): boolean {
  return params.speakerMuted || params.mutedPeerIds.has(params.peerId);
}

/**
 * Maps browser / WebView getUserMedia errors to concise, user-friendly guidance.
 */
export function mapMicrophoneError(err: unknown): string {
  const name =
    typeof err === 'object' && err !== null && 'name' in err
      ? String((err as { name?: unknown }).name ?? '')
      : '';
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    return 'Microphone permission was denied. Allow mic access in your browser or app settings to join voice chat.';
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return 'No microphone was detected on this device.';
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return 'Microphone is currently busy in another app. Close the other app and try again.';
  }
  if (name === 'SecurityError') {
    return 'Voice chat requires a secure HTTPS connection.';
  }
  return 'Could not start microphone. Check device permissions and try again.';
}

export function isWebRtcVoiceSupported(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  const hasRtc = typeof window.RTCPeerConnection === 'function';
  const hasMedia =
    typeof navigator.mediaDevices !== 'undefined' &&
    typeof navigator.mediaDevices.getUserMedia === 'function';
  return hasRtc && hasMedia;
}

interface PeerConnectionEntry {
  pc: RTCPeerConnection;
  pendingCandidates: RTCIceCandidateInit[];
  audioEl: HTMLAudioElement | null;
}

export interface VoiceChatManagerOptions {
  myPlayerId: string;
  sendVoiceState: (state: { enabled: boolean; micMuted: boolean; speaking: boolean }) => void;
  sendVoiceSignal: (targetPlayerId: string, signal: VoiceSignalPayload) => void;
  onSnapshotChange: (snapshot: VoiceClientSnapshot) => void;
}

/**
 * Isolated WebRTC audio-only mesh manager for private multiplayer rooms (2-12 players).
 * All media errors, ICE failures, and peer disconnects are caught internally so voice
 * chat can never disrupt gameplay state, timers, card plays, or WebSocket reconnection.
 */
export class VoiceChatManager {
  private readonly myPlayerId: string;
  private readonly sendVoiceState: VoiceChatManagerOptions['sendVoiceState'];
  private readonly sendVoiceSignal: VoiceChatManagerOptions['sendVoiceSignal'];
  private readonly onSnapshotChange: VoiceChatManagerOptions['onSnapshotChange'];

  private iceServers: RTCIceServer[] = DEFAULT_ICE_SERVERS;
  private iceLoaded = false;

  private joined = false;
  private joining = false;
  private micMuted = false;
  private speakerMuted = false;
  private mode: VoiceInputMode = 'open';
  private pttPressed = false;
  private speaking = false;
  private error: string | null = null;
  private disposed = false;

  private localStream: MediaStream | null = null;
  private peers = new Map<string, PeerConnectionEntry>();
  private mutedPeerIds = new Set<string>();
  private latestRoster: VoiceParticipantState[] = [];

  private audioCtx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private speakingPollTimer: number | null = null;
  private lastSentVoiceStateKey = '';

  constructor(options: VoiceChatManagerOptions) {
    this.myPlayerId = options.myPlayerId;
    this.sendVoiceState = options.sendVoiceState;
    this.sendVoiceSignal = options.sendVoiceSignal;
    this.onSnapshotChange = options.onSnapshotChange;
    this.emitSnapshot();
  }

  public getSnapshot(): VoiceClientSnapshot {
    const connectedPeerIds: string[] = [];
    for (const [peerId, entry] of this.peers.entries()) {
      if (
        entry.pc.connectionState === 'connected' ||
        entry.pc.iceConnectionState === 'connected' ||
        entry.pc.iceConnectionState === 'completed'
      ) {
        connectedPeerIds.push(peerId);
      }
    }
    return {
      supported: isWebRtcVoiceSupported(),
      joined: this.joined,
      joining: this.joining,
      micMuted: this.micMuted,
      speakerMuted: this.speakerMuted,
      mode: this.mode,
      pttPressed: this.pttPressed,
      speaking: this.speaking,
      mutedPeerIds: Array.from(this.mutedPeerIds),
      connectedPeerIds,
      error: this.error,
    };
  }

  private emitSnapshot(): void {
    if (this.disposed) return;
    this.onSnapshotChange(this.getSnapshot());
  }

  private async loadIceConfig(): Promise<void> {
    if (this.iceLoaded) return;
    this.iceLoaded = true;
    try {
      const res = await fetch('/api/voice/ice-config', { cache: 'no-store' });
      if (!res.ok) return;
      const data = (await res.json()) as { iceServers?: RTCIceServer[] };
      if (Array.isArray(data.iceServers) && data.iceServers.length > 0) {
        this.iceServers = data.iceServers;
      }
    } catch {
      // Keep public STUN fallback silently
    }
  }

  public async join(): Promise<void> {
    if (this.disposed || this.joined || this.joining) return;
    if (!isWebRtcVoiceSupported()) {
      this.error = 'Voice chat is not supported in this browser.';
      this.emitSnapshot();
      return;
    }

    this.joining = true;
    this.error = null;
    this.emitSnapshot();

    try {
      await this.loadIceConfig();
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
        video: false,
      });

      if (this.disposed) {
        this.stopStream(stream);
        return;
      }

      this.localStream = stream;
      this.joined = true;
      this.joining = false;
      this.pttPressed = false;
      this.applyLocalMicTrackState();
      this.startSpeakingDetector(stream);
      this.pushVoiceState(true);
      this.syncRoster(this.latestRoster);
      this.emitSnapshot();
    } catch (err) {
      this.joining = false;
      this.joined = false;
      this.error = mapMicrophoneError(err);
      this.emitSnapshot();
    }
  }

  public leave(): void {
    if (!this.joined && !this.joining) return;
    this.joined = false;
    this.joining = false;
    this.pttPressed = false;
    this.speaking = false;
    this.error = null;
    this.stopSpeakingDetector();
    this.closeAllPeers();
    if (this.localStream) {
      this.stopStream(this.localStream);
      this.localStream = null;
    }
    this.pushVoiceState(true);
    this.emitSnapshot();
  }

  public setMicMuted(muted: boolean): void {
    if (this.micMuted === muted) return;
    this.micMuted = muted;
    if (muted) {
      this.pttPressed = false;
      this.speaking = false;
    }
    this.applyLocalMicTrackState();
    if (this.joined) {
      this.pushVoiceState(true);
    }
    this.emitSnapshot();
  }

  public toggleMicMuted(): void {
    this.setMicMuted(!this.micMuted);
  }

  public setSpeakerMuted(muted: boolean): void {
    if (this.speakerMuted === muted) return;
    this.speakerMuted = muted;
    this.applyRemoteMuteStates();
    this.emitSnapshot();
  }

  public toggleSpeakerMuted(): void {
    this.setSpeakerMuted(!this.speakerMuted);
  }

  public setMode(mode: VoiceInputMode): void {
    if (this.mode === mode) return;
    this.mode = mode;
    if (mode === 'ptt') {
      this.pttPressed = false;
      this.speaking = false;
    }
    this.applyLocalMicTrackState();
    if (this.joined) {
      this.pushVoiceState(true);
    }
    this.emitSnapshot();
  }

  public setPttPressed(pressed: boolean): void {
    if (!this.joined || this.mode !== 'ptt') return;
    const next = Boolean(pressed) && !this.micMuted;
    if (this.pttPressed === next) return;
    this.pttPressed = next;
    if (!next) {
      this.speaking = false;
    }
    this.applyLocalMicTrackState();
    this.pushVoiceState(true);
    this.emitSnapshot();
  }

  public togglePeerMuted(peerId: string): void {
    if (!peerId || peerId === this.myPlayerId) return;
    if (this.mutedPeerIds.has(peerId)) {
      this.mutedPeerIds.delete(peerId);
    } else {
      this.mutedPeerIds.add(peerId);
    }
    this.applyRemoteMuteStates();
    this.emitSnapshot();
  }

  public clearError(): void {
    if (!this.error) return;
    this.error = null;
    this.emitSnapshot();
  }

  /**
   * Called whenever the server broadcasts a fresh private-room voice_roster.
   */
  public syncRoster(participants: VoiceParticipantState[]): void {
    this.latestRoster = participants;
    if (this.disposed || !this.joined) return;

    const activePeerIds = new Set<string>();
    for (const p of participants) {
      if (p.enabled && p.playerId !== this.myPlayerId) {
        activePeerIds.add(p.playerId);
      }
    }

    // Tear down peers that left voice or disconnected
    for (const peerId of Array.from(this.peers.keys())) {
      if (!activePeerIds.has(peerId)) {
        this.closePeer(peerId);
      }
    }

    // Create connections for newly joined peers; only the lexicographically smaller ID creates the offer
    for (const peerId of activePeerIds) {
      if (!this.peers.has(peerId)) {
        const entry = this.createPeer(peerId);
        if (entry && shouldInitiateWebRtcOffer(this.myPlayerId, peerId)) {
          void this.initiateOffer(peerId, entry);
        }
      }
    }
    this.emitSnapshot();
  }

  /**
   * Re-announces our voice state cleanly after a WebSocket reconnect so peers re-sync.
   */
  public handleSocketReconnected(): void {
    if (this.disposed || !this.joined) return;
    this.lastSentVoiceStateKey = '';
    this.pushVoiceState(true);
  }

  /**
   * Handles incoming SDP offers, SDP answers, and ICE candidates relayed by the server.
   */
  public async handleSignal(fromPlayerId: string, signal: VoiceSignalPayload): Promise<void> {
    if (this.disposed || !this.joined || !fromPlayerId || fromPlayerId === this.myPlayerId) {
      return;
    }

    try {
      let entry = this.peers.get(fromPlayerId);
      if (!entry) {
        entry = this.createPeer(fromPlayerId) ?? undefined;
      }
      if (!entry) return;

      if (signal.kind === 'offer') {
        await entry.pc.setRemoteDescription({ type: 'offer', sdp: signal.sdp });
        await this.flushPendingCandidates(entry);
        const answer = await entry.pc.createAnswer();
        await entry.pc.setLocalDescription(answer);
        if (answer.sdp) {
          this.sendVoiceSignal(fromPlayerId, { kind: 'answer', sdp: answer.sdp });
        }
      } else if (signal.kind === 'answer') {
        if (entry.pc.signalingState === 'have-local-offer') {
          await entry.pc.setRemoteDescription({ type: 'answer', sdp: signal.sdp });
          await this.flushPendingCandidates(entry);
        }
      } else if (signal.kind === 'ice') {
        const init: RTCIceCandidateInit = {
          candidate: signal.candidate,
          sdpMid: signal.sdpMid ?? undefined,
          sdpMLineIndex: signal.sdpMLineIndex ?? undefined,
        };
        if (entry.pc.remoteDescription) {
          await entry.pc.addIceCandidate(init);
        } else if (entry.pendingCandidates.length < 60) {
          entry.pendingCandidates.push(init);
        }
      }
    } catch {
      // Never let a malformed or stale peer signal impact gameplay
    }
  }

  private createPeer(peerId: string): PeerConnectionEntry | null {
    if (!isWebRtcVoiceSupported()) return null;
    try {
      const pc = new RTCPeerConnection({
        iceServers: this.iceServers,
      });

      const entry: PeerConnectionEntry = {
        pc,
        pendingCandidates: [],
        audioEl: null,
      };
      this.peers.set(peerId, entry);

      if (this.localStream) {
        for (const track of this.localStream.getAudioTracks()) {
          pc.addTrack(track, this.localStream);
        }
      }

      pc.onicecandidate = (event) => {
        if (this.disposed || !this.joined || !event.candidate?.candidate) return;
        this.sendVoiceSignal(peerId, {
          kind: 'ice',
          candidate: event.candidate.candidate,
          sdpMid: event.candidate.sdpMid,
          sdpMLineIndex: event.candidate.sdpMLineIndex,
        });
      };

      pc.ontrack = (event) => {
        if (this.disposed) return;
        const remoteStream = event.streams[0] ?? new MediaStream([event.track]);
        this.attachRemoteAudio(peerId, entry, remoteStream);
      };

      pc.onconnectionstatechange = () => {
        if (this.disposed) return;
        if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
          this.closePeer(peerId);
        }
        this.emitSnapshot();
      };

      pc.oniceconnectionstatechange = () => {
        if (this.disposed) return;
        this.emitSnapshot();
      };

      return entry;
    } catch {
      return null;
    }
  }

  private async initiateOffer(peerId: string, entry: PeerConnectionEntry): Promise<void> {
    try {
      const offer = await entry.pc.createOffer({ offerToReceiveAudio: true });
      await entry.pc.setLocalDescription(offer);
      if (offer.sdp && !this.disposed && this.joined) {
        this.sendVoiceSignal(peerId, { kind: 'offer', sdp: offer.sdp });
      }
    } catch {
      // Ignore transient offer failure
    }
  }

  private async flushPendingCandidates(entry: PeerConnectionEntry): Promise<void> {
    while (entry.pendingCandidates.length > 0) {
      const cand = entry.pendingCandidates.shift();
      if (!cand) continue;
      try {
        await entry.pc.addIceCandidate(cand);
      } catch {
        // Ignore stale candidate
      }
    }
  }

  private attachRemoteAudio(
    peerId: string,
    entry: PeerConnectionEntry,
    stream: MediaStream
  ): void {
    if (typeof document === 'undefined') return;
    if (!entry.audioEl) {
      const audio = document.createElement('audio');
      audio.autoplay = true;
      audio.setAttribute('playsinline', 'true');
      audio.style.display = 'none';
      document.body.appendChild(audio);
      entry.audioEl = audio;
    }
    entry.audioEl.srcObject = stream;
    entry.audioEl.muted = computePeerAudioMuted({
      speakerMuted: this.speakerMuted,
      mutedPeerIds: this.mutedPeerIds,
      peerId,
    });
    const playPromise = entry.audioEl.play();
    if (playPromise && typeof playPromise.catch === 'function') {
      playPromise.catch(() => {
        // Autoplay restriction will clear on next user tap
      });
    }
  }

  private applyRemoteMuteStates(): void {
    for (const [peerId, entry] of this.peers.entries()) {
      if (entry.audioEl) {
        entry.audioEl.muted = computePeerAudioMuted({
          speakerMuted: this.speakerMuted,
          mutedPeerIds: this.mutedPeerIds,
          peerId,
        });
      }
    }
  }

  private applyLocalMicTrackState(): void {
    if (!this.localStream) return;
    const transmit = resolveEffectiveMicTransmission({
      joined: this.joined,
      micMuted: this.micMuted,
      mode: this.mode,
      pttPressed: this.pttPressed,
    });
    for (const track of this.localStream.getAudioTracks()) {
      track.enabled = transmit;
    }
  }

  private startSpeakingDetector(stream: MediaStream): void {
    this.stopSpeakingDetector();
    if (typeof window === 'undefined') return;
    const AudioCtxCtor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtxCtor) return;

    try {
      const ctx = new AudioCtxCtor();
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      analyser.smoothingTimeConstant = 0.65;
      source.connect(analyser);

      this.audioCtx = ctx;
      this.analyser = analyser;

      const data = new Uint8Array(analyser.frequencyBinCount);
      this.speakingPollTimer = window.setInterval(() => {
        if (this.disposed || !this.joined || !this.analyser) return;
        const canTransmit = resolveEffectiveMicTransmission({
          joined: this.joined,
          micMuted: this.micMuted,
          mode: this.mode,
          pttPressed: this.pttPressed,
        });

        let nextSpeaking = false;
        if (canTransmit) {
          this.analyser.getByteTimeDomainData(data);
          let sumSq = 0;
          for (let i = 0; i < data.length; i++) {
            const normalized = (data[i] - 128) / 128;
            sumSq += normalized * normalized;
          }
          const rms = Math.sqrt(sumSq / data.length);
          nextSpeaking = rms > 0.032;
        }

        if (nextSpeaking !== this.speaking) {
          this.speaking = nextSpeaking;
          this.pushVoiceState(false);
          this.emitSnapshot();
        }
      }, 150);
    } catch {
      // Speaking detector is optional; voice audio still works without it
    }
  }

  private stopSpeakingDetector(): void {
    if (this.speakingPollTimer !== null) {
      window.clearInterval(this.speakingPollTimer);
      this.speakingPollTimer = null;
    }
    this.analyser = null;
    if (this.audioCtx) {
      this.audioCtx.close().catch(() => {});
      this.audioCtx = null;
    }
  }

  private pushVoiceState(force: boolean): void {
    const effectiveMuted = !resolveEffectiveMicTransmission({
      joined: this.joined,
      micMuted: this.micMuted,
      mode: this.mode,
      pttPressed: this.pttPressed,
    });
    const payload = {
      enabled: this.joined,
      micMuted: this.joined ? effectiveMuted : true,
      speaking: this.joined && !effectiveMuted && this.speaking,
    };
    const key = `${payload.enabled}:${payload.micMuted}:${payload.speaking}`;
    if (!force && key === this.lastSentVoiceStateKey) return;
    this.lastSentVoiceStateKey = key;
    this.sendVoiceState(payload);
  }

  private closePeer(peerId: string): void {
    const entry = this.peers.get(peerId);
    if (!entry) return;
    this.peers.delete(peerId);
    try {
      entry.pc.onicecandidate = null;
      entry.pc.ontrack = null;
      entry.pc.onconnectionstatechange = null;
      entry.pc.oniceconnectionstatechange = null;
      entry.pc.close();
    } catch {
      // ignore close errors
    }
    if (entry.audioEl) {
      try {
        entry.audioEl.pause();
        entry.audioEl.srcObject = null;
        entry.audioEl.remove();
      } catch {
        // ignore DOM errors
      }
      entry.audioEl = null;
    }
  }

  private closeAllPeers(): void {
    for (const peerId of Array.from(this.peers.keys())) {
      this.closePeer(peerId);
    }
  }

  private stopStream(stream: MediaStream): void {
    for (const track of stream.getTracks()) {
      try {
        track.stop();
      } catch {
        // ignore track stop error
      }
    }
  }

  public dispose(): void {
    if (this.disposed) return;
    this.leave();
    this.disposed = true;
  }
}
