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
 * Real-time voice communication controls for private multiplayer rooms.
 * Tactile brushed-metal header controls + warm ivory beveled voice popover.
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
              className={`h-9 px-2.5 rounded-full text-[11px] font-bold inline-flex items-center gap-1 select-none touch-none cursor-pointer ${
                snapshot.pttPressed
                  ? 'skeuo-btn-emerald ring-2 ring-[#86EFAC]'
                  : snapshot.micMuted
                    ? 'skeuo-recessed text-[#9A4035] opacity-70 cursor-not-allowed'
                    : 'skeuo-btn-emerald'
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
              className={`w-9 h-9 rounded-full flex items-center justify-center cursor-pointer ${
                snapshot.micMuted
                  ? 'skeuo-btn-danger'
                  : snapshot.speaking
                    ? 'skeuo-btn-emerald ring-2 ring-[#86EFAC]'
                    : 'skeuo-btn-emerald'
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
        className={`relative h-9 px-2.5 rounded-full flex items-center gap-1.5 text-xs font-bold cursor-pointer ${
          snapshot.joined
            ? snapshot.speakerMuted
              ? 'skeuo-btn-danger'
              : 'skeuo-btn-emerald'
            : panelOpen
              ? 'skeuo-btn-brass text-[#3A280A]'
              : 'skeuo-btn-silver text-[#2B231B] dark:text-[#E2E8F0]'
        }`}
      >
        {snapshot.joined && snapshot.speakerMuted ? (
          <HeadphoneOff className="w-4 h-4 shrink-0" aria-hidden="true" />
        ) : (
          <Headphones className="w-4 h-4 shrink-0" aria-hidden="true" />
        )}
        <span className="hidden md:inline">Voice</span>
        {activeParticipants.length > 0 && (
          <span
            className={`min-w-[16px] h-4 px-1 rounded-full text-[10px] font-extrabold flex items-center justify-center tabular-nums ${
              activeSpeakersCount > 0
                ? 'bg-[#2E9E5B] text-white'
                : 'bg-[#231D17]/80 text-[#FAF5EB]'
            }`}
          >
            {activeParticipants.length}
          </span>
        )}
      </button>

      {/* Expandable Skeuomorphic Ivory Voice Control Drawer */}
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
            className="fixed sm:absolute right-2 sm:right-0 top-12 sm:top-11 z-50 w-[min(92vw,310px)] rounded-2xl skeuo-panel p-3.5 text-[#231D17] dark:text-[#F1F5F9]"
          >
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#1B4930] dark:text-[#6EE7B7]">
                  Private Room Voice
                </h3>
                <p className="text-[11px] text-[#645748] dark:text-[#9AA5B8]">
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
                className="w-7 h-7 rounded-full skeuo-btn-silver flex items-center justify-center text-[#231D17] dark:text-[#E2E8F0] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>

            {snapshot.error && (
              <div
                role="alert"
                className="mt-2.5 rounded-xl bg-[#FFF0EC] border border-[#DC8F80] px-2.5 py-2 text-[11px] text-[#8E2014] dark:bg-[#2F1414] dark:border-[#F87171]/40 dark:text-[#FCA5A5] flex items-start justify-between gap-2"
              >
                <span>{snapshot.error}</span>
                <button
                  type="button"
                  onClick={onDismissError}
                  aria-label="Dismiss voice error"
                  className="text-[#8E2014] dark:text-[#FCA5A5] hover:opacity-75 cursor-pointer shrink-0"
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
                  className="w-full min-h-[42px] rounded-xl skeuo-btn-emerald disabled:opacity-50 text-xs font-bold inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Headphones className="w-4 h-4" aria-hidden="true" />
                  {snapshot.joining ? 'Connecting Mic...' : 'Join Voice Channel'}
                </button>
                <p className="mt-2 text-[10px] text-[#6E6051] dark:text-[#9AA5B8] leading-relaxed">
                  Peer-to-peer WebRTC audio. Microphone permission is requested only when you join.
                </p>
              </div>
            ) : (
              <div className="mt-3 space-y-2.5">
                <div className="grid grid-cols-3 gap-1.5">
                  <button
                    type="button"
                    onClick={onToggleMic}
                    className={`py-2 px-2 rounded-xl text-[11px] font-bold flex flex-col items-center gap-1 cursor-pointer ${
                      snapshot.micMuted
                        ? 'skeuo-btn-danger'
                        : 'skeuo-btn-emerald'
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
                    className={`py-2 px-2 rounded-xl text-[11px] font-bold flex flex-col items-center gap-1 cursor-pointer ${
                      snapshot.speakerMuted
                        ? 'skeuo-btn-danger'
                        : 'skeuo-btn-emerald'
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
                    className="py-2 px-2 rounded-xl text-[11px] font-bold flex flex-col items-center gap-1 cursor-pointer skeuo-btn-ivory text-[#8E2014] dark:text-[#FCA5A5]"
                  >
                    <PhoneOff className="w-4 h-4" aria-hidden="true" />
                    <span>Leave</span>
                  </button>
                </div>

                {/* Voice Mode Toggle */}
                <div className="flex items-center justify-between gap-2 rounded-xl skeuo-card-inset px-2.5 py-1.5">
                  <span className="text-[11px] font-bold text-[#3C3126] dark:text-[#CBD5E1]">Input Mode</span>
                  <div className="inline-flex rounded-lg skeuo-segment-track p-0.5">
                    <button
                      type="button"
                      onClick={() => onSetMode('open')}
                      className={`px-2 py-1 rounded-md text-[10px] font-bold cursor-pointer ${
                        snapshot.mode === 'open'
                          ? 'skeuo-segment-active-emerald'
                          : 'text-[#5A4D3F] hover:text-[#231D17] dark:text-[#9AA5B8] dark:hover:text-[#F4F6FA]'
                      }`}
                    >
                      Open Mic
                    </button>
                    <button
                      type="button"
                      onClick={() => onSetMode('ptt')}
                      className={`px-2 py-1 rounded-md text-[10px] font-bold cursor-pointer ${
                        snapshot.mode === 'ptt'
                          ? 'skeuo-segment-active-emerald'
                          : 'text-[#5A4D3F] hover:text-[#231D17] dark:text-[#9AA5B8] dark:hover:text-[#F4F6FA]'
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
                        ? 'skeuo-btn-emerald ring-2 ring-[#86EFAC]'
                        : 'skeuo-btn-ivory text-[#1B4930] dark:text-[#6EE7B7]'
                    }`}
                  >
                    <Radio className="w-3.5 h-3.5" aria-hidden="true" />
                    {snapshot.pttPressed ? 'Transmitting...' : 'Hold to Talk (or hold V)'}
                  </button>
                )}

                {/* Active Voice Participants */}
                <div className="pt-1.5 border-t border-[#E0D5C2] dark:border-white/10">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-[#6E6051] dark:text-[#9AA5B8] mb-1.5">
                    In Channel ({activeParticipants.length})
                  </div>
                  {activeParticipants.length === 0 ? (
                    <p className="text-[11px] text-[#6E6051] dark:text-[#9AA5B8]">Waiting for teammates to join...</p>
                  ) : (
                    <ul className="space-y-1 max-h-36 overflow-y-auto pr-0.5">
                      {activeParticipants.map((p) => {
                        const isMe = p.playerId === myPlayerId;
                        const isPeerMuted = snapshot.mutedPeerIds.includes(p.playerId);
                        return (
                          <li
                            key={p.playerId}
                            className="flex items-center justify-between gap-2 rounded-lg skeuo-card-inset px-2 py-1.5 text-xs"
                          >
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span
                                aria-hidden="true"
                                className={`w-2 h-2 rounded-full shrink-0 ${
                                  p.speaking
                                    ? 'bg-[#22A358] shadow-[0_0_6px_#22A358]'
                                    : p.micMuted
                                      ? 'bg-[#C42B1C]'
                                      : 'bg-[#94A3B8]'
                                }`}
                              />
                              <span className="truncate font-bold text-[#231D17] dark:text-[#F1F5F9]">
                                {p.name}
                                {isMe ? ' (You)' : ''}
                              </span>
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              {p.micMuted && (
                                <MicOff
                                  className="w-3.5 h-3.5 text-[#B4281B] dark:text-[#FCA5A5]"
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
                                  className={`px-2 py-0.5 rounded-md text-[10px] font-bold cursor-pointer ${
                                    isPeerMuted
                                      ? 'skeuo-btn-danger'
                                      : 'skeuo-btn-silver text-[#231D17] dark:text-[#E2E8F0]'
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
