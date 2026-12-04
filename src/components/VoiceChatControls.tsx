import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Headphones,
  HeadphoneOff,
  Mic,
  MicOff,
  PhoneOff,
  Radio,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { VoiceClientSnapshot, VoiceInputMode } from '../lib/voiceChatClient';
import type { VoiceParticipantState } from '../server/roomTypes';

interface VoiceChatControlsProps {
  snapshot: VoiceClientSnapshot;
  roster: VoiceParticipantState[];
  myPlayerId: string;
  onJoinVoice: () => void;
  onLeaveVoice: () => void;
  onToggleMic: () => void;
  onToggleSpeaker: () => void;
  onSetMode: (mode: VoiceInputMode) => void;
  onPttChange: (pressed: boolean) => void;
  onTogglePeerMuted: (peerId: string) => void;
  onDismissError: () => void;
}

/**
 * PUBG-style real-time voice communication controls for private multiplayer rooms.
 * Displays compact header buttons (Join / Mic / Speaker / Hold-to-Talk) plus an
 * expandable participant panel for individual player muting and speaking indicators.
 */
export const VoiceChatControls: React.FC<VoiceChatControlsProps> = ({
  snapshot,
  roster,
  myPlayerId,
  onJoinVoice,
  onLeaveVoice,
  onToggleMic,
  onToggleSpeaker,
  onSetMode,
  onPttChange,
  onTogglePeerMuted,
  onDismissError,
}) => {
  const [panelOpen, setPanelOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const activeParticipants = roster.filter((p) => p.enabled);
  const activeSpeakersCount = activeParticipants.filter((p) => p.speaking).length;

  // Close popover on outside click or Escape
  useEffect(() => {
    if (!panelOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setPanelOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPanelOpen(false);
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [panelOpen]);

  // Keyboard Push-to-Talk shortcut ("V" key) when in PTT mode and not typing in an input
  useEffect(() => {
    if (!snapshot.joined || snapshot.mode !== 'ptt') return;
    const isTypingElement = (target: EventTarget | null) => {
      if (!(target instanceof HTMLElement)) return false;
      const tag = target.tagName;
      return tag === 'INPUT' || tag === 'TEXTAREA' || target.isContentEditable;
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.repeat || isTypingElement(e.target)) return;
      if (e.key === 'v' || e.key === 'V') {
        onPttChange(true);
      }
    };
    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'v' || e.key === 'V') {
        onPttChange(false);
      }
    };
    const handleBlur = () => onPttChange(false);

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    window.addEventListener('blur', handleBlur);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('blur', handleBlur);
    };
  }, [snapshot.joined, snapshot.mode, onPttChange]);

  return (
    <div ref={containerRef} className="relative flex items-center gap-1">
      {/* Quick inline Mic button once voice is joined */}
      {snapshot.joined && (
        <>
          {snapshot.mode === 'ptt' ? (
            <button
              type="button"
              onPointerDown={(e) => {
                e.preventDefault();
                onPttChange(true);
              }}
              onPointerUp={() => onPttChange(false)}
              onPointerLeave={() => onPttChange(false)}
              onPointerCancel={() => onPttChange(false)}
              disabled={snapshot.micMuted}
              data-testid="voice-ptt-button"
              aria-label="Hold to talk"
              title="Hold to talk (or hold V)"
              className={`h-9 px-2.5 rounded-full text-[11px] font-bold inline-flex items-center gap-1 select-none touch-none transition-colors cursor-pointer ${
                snapshot.pttPressed
                  ? 'bg-[#16A34A] text-white ring-2 ring-[#86EFAC]'
                  : snapshot.micMuted
                    ? 'bg-[#3F1D1D] text-[#FCA5A5] opacity-70 cursor-not-allowed'
                    : 'bg-[#1C4D2D] text-[#E8F5EC] border border-[#86EFAC]/40 hover:bg-[#246038]'
              }`}
            >
              <Radio className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span className="hidden min-[390px]:inline">
                {snapshot.pttPressed ? 'Talking' : 'Hold'}
              </span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onToggleMic}
              data-testid="voice-mic-toggle"
              aria-label={snapshot.micMuted ? 'Unmute microphone' : 'Mute microphone'}
              aria-pressed={!snapshot.micMuted}
              title={snapshot.micMuted ? 'Unmute mic' : 'Mute mic'}
              className={`w-9 h-9 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                snapshot.micMuted
                  ? 'bg-[#4C1D1D] text-[#FCA5A5] hover:bg-[#5E2323]'
                  : snapshot.speaking
                    ? 'bg-[#16A34A] text-white ring-2 ring-[#86EFAC]'
                    : 'bg-[#1C5E35] text-[#D1FAE5] hover:bg-[#227040]'
              }`}
            >
              {snapshot.micMuted ? (
                <MicOff className="w-4 h-4" aria-hidden="true" />
              ) : (
                <Mic className="w-4 h-4" aria-hidden="true" />
              )}
            </button>
          )}
        </>
      )}

      {/* Main Voice Chat Panel Toggle Button */}
      <button
        type="button"
        onClick={() => setPanelOpen((prev) => !prev)}
        data-testid="voice-chat-trigger"
        aria-label="Private room voice chat"
        aria-expanded={panelOpen}
        title={snapshot.joined ? 'Voice chat connected' : 'Open private room voice chat'}
        className={`relative h-9 px-2.5 rounded-full flex items-center gap-1.5 text-xs font-bold transition-colors cursor-pointer ${
          snapshot.joined
            ? snapshot.speakerMuted
              ? 'bg-[#4C1D1D] text-[#FCA5A5] border border-[#F87171]/40'
              : 'bg-[#165C32] text-[#D1FAE5] border border-[#4ADE80]/45'
            : panelOpen
              ? 'bg-[#F0B429] text-[#1D1508]'
              : 'bg-[#13331E] text-[#D8E8DD] hover:bg-[#1D482B] hover:text-white'
        }`}
      >
        {snapshot.joined && snapshot.speakerMuted ? (
          <HeadphoneOff className="w-4 h-4 shrink-0" aria-hidden="true" />
        ) : (
          <Headphones className="w-4 h-4 shrink-0" aria-hidden="true" />
        )}
        <span className="hidden md:inline">
          {snapshot.joined ? 'Voice' : 'Voice'}
        </span>
        {activeParticipants.length > 0 && (
          <span
            className={`min-w-[16px] h-4 px-1 rounded-full text-[10px] font-extrabold flex items-center justify-center tabular-nums ${
              activeSpeakersCount > 0
                ? 'bg-[#4ADE80] text-[#052E16]'
                : 'bg-black/35 text-[#E8F5EC]'
            }`}
          >
            {activeParticipants.length}
          </span>
        )}
      </button>

      {/* Expandable PUBG-Style Voice Control Drawer */}
      <AnimatePresence>
        {panelOpen && (
          <motion.div
            initial={{ opacity: 0, y: -6, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -6, scale: 0.96 }}
            transition={{ duration: 0.14 }}
            role="dialog"
            aria-label="Private room voice chat controls"
            data-testid="voice-chat-popover"
            className="fixed sm:absolute right-2 sm:right-0 top-12 sm:top-11 z-50 w-[min(92vw,310px)] rounded-2xl bg-[#102B19]/97 backdrop-blur-md border border-[#4ADE80]/35 shadow-[0_18px_40px_rgba(0,0,0,0.58)] p-3.5 text-[#FAF5ED]"
          >
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#86EFAC]">
                  Private Room Voice
                </h3>
                <p className="text-[11px] text-[#B8D7C3]">
                  {snapshot.joined
                    ? `${activeParticipants.length} in voice · ${
                        snapshot.mode === 'ptt' ? 'Push-to-Talk' : 'Open Mic'
                      }`
                    : 'Live voice chat with players in this private room'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPanelOpen(false)}
                aria-label="Close voice panel"
                className="w-6 h-6 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-[#DCECE1] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>

            {snapshot.error && (
              <div
                role="alert"
                className="mt-2.5 rounded-xl bg-[#471717] border border-[#F87171]/45 px-2.5 py-2 text-[11px] text-[#FEE2E2] flex items-start justify-between gap-2"
              >
                <span>{snapshot.error}</span>
                <button
                  type="button"
                  onClick={onDismissError}
                  aria-label="Dismiss voice error"
                  className="text-[#FCA5A5] hover:text-white cursor-pointer shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {!snapshot.joined ? (
              <div className="mt-3">
                <button
                  type="button"
                  disabled={snapshot.joining || !snapshot.supported}
                  onClick={onJoinVoice}
                  data-testid="voice-join-button"
                  className="w-full min-h-[40px] rounded-xl bg-[#16A34A] hover:bg-[#15803D] disabled:opacity-50 text-white text-xs font-bold inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Headphones className="w-4 h-4" aria-hidden="true" />
                  {snapshot.joining ? 'Connecting Mic...' : 'Join Voice Channel'}
                </button>
                <p className="mt-2 text-[10px] text-[#9CC2AA] leading-relaxed">
                  Peer-to-peer WebRTC audio. Microphone permission is requested only when you join.
                </p>
              </div>
            ) : (
              <div className="mt-3 space-y-2.5">
                {/* Primary Audio Controls: Mic, Speaker, Leave */}
                <div className="grid grid-cols-3 gap-1.5">
                  <button
                    type="button"
                    onClick={onToggleMic}
                    className={`py-2 px-2 rounded-xl text-[11px] font-bold flex flex-col items-center gap-1 cursor-pointer border ${
                      snapshot.micMuted
                        ? 'bg-[#4C1D1D] border-[#F87171]/40 text-[#FCA5A5]'
                        : 'bg-[#174A2B] border-[#4ADE80]/35 text-[#D1FAE5]'
                    }`}
                  >
                    {snapshot.micMuted ? (
                      <MicOff className="w-4 h-4" aria-hidden="true" />
                    ) : (
                      <Mic className="w-4 h-4" aria-hidden="true" />
                    )}
                    <span>{snapshot.micMuted ? 'Mic Off' : 'Mic On'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={onToggleSpeaker}
                    data-testid="voice-speaker-toggle"
                    className={`py-2 px-2 rounded-xl text-[11px] font-bold flex flex-col items-center gap-1 cursor-pointer border ${
                      snapshot.speakerMuted
                        ? 'bg-[#4C1D1D] border-[#F87171]/40 text-[#FCA5A5]'
                        : 'bg-[#174A2B] border-[#4ADE80]/35 text-[#D1FAE5]'
                    }`}
                  >
                    {snapshot.speakerMuted ? (
                      <VolumeX className="w-4 h-4" aria-hidden="true" />
                    ) : (
                      <Volume2 className="w-4 h-4" aria-hidden="true" />
                    )}
                    <span>{snapshot.speakerMuted ? 'Spkr Off' : 'Spkr On'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={onLeaveVoice}
                    data-testid="voice-leave-button"
                    className="py-2 px-2 rounded-xl text-[11px] font-bold flex flex-col items-center gap-1 cursor-pointer bg-[#5B1D1D] hover:bg-[#742525] border border-[#F87171]/40 text-[#FEE2E2]"
                  >
                    <PhoneOff className="w-4 h-4" aria-hidden="true" />
                    <span>Leave</span>
                  </button>
                </div>

                {/* Voice Mode Toggle: Open Mic vs Push-to-Talk */}
                <div className="flex items-center justify-between gap-2 rounded-xl bg-black/25 px-2.5 py-1.5 border border-white/10">
                  <span className="text-[11px] font-semibold text-[#C6E1D0]">Input Mode</span>
                  <div className="inline-flex rounded-lg bg-black/35 p-0.5">
                    <button
                      type="button"
                      onClick={() => onSetMode('open')}
                      className={`px-2 py-1 rounded-md text-[10px] font-bold cursor-pointer ${
                        snapshot.mode === 'open'
                          ? 'bg-[#F0B429] text-[#1D1508]'
                          : 'text-[#C6E1D0] hover:text-white'
                      }`}
                    >
                      Open Mic
                    </button>
                    <button
                      type="button"
                      onClick={() => onSetMode('ptt')}
                      className={`px-2 py-1 rounded-md text-[10px] font-bold cursor-pointer ${
                        snapshot.mode === 'ptt'
                          ? 'bg-[#F0B429] text-[#1D1508]'
                          : 'text-[#C6E1D0] hover:text-white'
                      }`}
                    >
                      Push-to-Talk
                    </button>
                  </div>
                </div>

                {snapshot.mode === 'ptt' && (
                  <button
                    type="button"
                    disabled={snapshot.micMuted}
                    onPointerDown={(e) => {
                      e.preventDefault();
                      onPttChange(true);
                    }}
                    onPointerUp={() => onPttChange(false)}
                    onPointerLeave={() => onPttChange(false)}
                    onPointerCancel={() => onPttChange(false)}
                    className={`w-full min-h-[38px] rounded-xl text-xs font-bold select-none touch-none inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                      snapshot.pttPressed
                        ? 'bg-[#16A34A] text-white ring-2 ring-[#86EFAC]'
                        : 'bg-[#1B5130] text-[#E8F5EC] border border-[#86EFAC]/35'
                    }`}
                  >
                    <Radio className="w-3.5 h-3.5" aria-hidden="true" />
                    {snapshot.pttPressed ? 'Transmitting...' : 'Hold to Talk (or hold V)'}
                  </button>
                )}

                {/* Active Voice Participants with Individual Mute & Speaking Indicator */}
                <div className="pt-1 border-t border-white/10">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-[#A9CCB6] mb-1.5">
                    In Channel ({activeParticipants.length})
                  </div>
                  {activeParticipants.length === 0 ? (
                    <p className="text-[11px] text-[#9CC2AA]">Waiting for teammates to join...</p>
                  ) : (
                    <ul className="space-y-1 max-h-36 overflow-y-auto pr-0.5">
                      {activeParticipants.map((p) => {
                        const isMe = p.playerId === myPlayerId;
                        const isPeerMuted = snapshot.mutedPeerIds.includes(p.playerId);
                        return (
                          <li
                            key={p.playerId}
                            className="flex items-center justify-between gap-2 rounded-lg bg-white/6 px-2 py-1.5 text-xs"
                          >
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span
                                aria-hidden="true"
                                className={`w-2 h-2 rounded-full shrink-0 ${
                                  p.speaking
                                    ? 'bg-[#4ADE80] shadow-[0_0_8px_#4ADE80]'
                                    : p.micMuted
                                      ? 'bg-[#F87171]'
                                      : 'bg-[#94A3B8]'
                                }`}
                              />
                              <span className="truncate font-semibold text-white">
                                {p.name}
                                {isMe ? ' (You)' : ''}
                              </span>
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              {p.micMuted && (
                                <MicOff
                                  className="w-3.5 h-3.5 text-[#FCA5A5]"
                                  aria-label="Mic muted"
                                />
                              )}
                              {!isMe && (
                                <button
                                  type="button"
                                  onClick={() => onTogglePeerMuted(p.playerId)}
                                  aria-label={
                                    isPeerMuted ? `Unmute ${p.name}` : `Mute ${p.name}`
                                  }
                                  title={isPeerMuted ? `Unmute ${p.name}` : `Mute ${p.name}`}
                                  className={`px-1.5 py-0.5 rounded-md text-[10px] font-bold cursor-pointer ${
                                    isPeerMuted
                                      ? 'bg-[#5B1D1D] text-[#FCA5A5]'
                                      : 'bg-white/10 hover:bg-white/20 text-[#D1FAE5]'
                                  }`}
                                >
                                  {isPeerMuted ? 'Muted' : 'Mute'}
                                </button>
                              )}
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
