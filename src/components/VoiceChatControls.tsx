import React from 'react';
import { Loader2, Mic, MicOff, X } from 'lucide-react';
import type { VoiceClientSnapshot } from '../lib/voiceChatClient';

interface VoiceChatControlsProps {
  snapshot: VoiceClientSnapshot;
  onJoinVoice: () => void;
  onLeaveVoice: () => void;
  onToggleMic?: () => void;
  onDismissError: () => void;
}

export type VoiceControlVisualState =
  | 'unsupported'
  | 'connecting'
  | 'enabled'
  | 'disabled';

export function resolveVoiceControlVisualState(
  snapshot: Pick<VoiceClientSnapshot, 'supported' | 'joining' | 'joined' | 'micMuted'>
): VoiceControlVisualState {
  if (!snapshot.supported) return 'unsupported';
  if (snapshot.joining) return 'connecting';
  if (snapshot.joined && !snapshot.micMuted) return 'enabled';
  return 'disabled';
}

/**
 * Single-tap microphone ON/OFF toggle for private multiplayer rooms.
 * - First tap requests microphone permission and joins voice.
 * - Second tap disables the microphone and disconnects cleanly.
 */
export const VoiceChatControls: React.FC<VoiceChatControlsProps> = ({
  snapshot,
  onJoinVoice,
  onLeaveVoice,
  onDismissError,
}) => {
  const visualState = resolveVoiceControlVisualState(snapshot);
  const isMicOn = visualState === 'enabled';

  const handleToggle = () => {
    if (snapshot.joining || !snapshot.supported) return;
    if (!snapshot.joined) {
      onJoinVoice();
      return;
    }
    onLeaveVoice();
  };

  const buttonLabel = !snapshot.supported
    ? 'Microphone voice chat unsupported in this browser'
    : snapshot.joining
      ? 'Connecting microphone'
      : isMicOn
        ? 'Microphone on — tap to disconnect voice'
        : 'Microphone off — tap to join voice';

  return (
    <div className="relative flex items-center shrink-0">
      <button
        type="button"
        onClick={handleToggle}
        disabled={snapshot.joining || !snapshot.supported}
        data-testid="voice-mic-toggle"
        data-voice-state={visualState}
        aria-label={buttonLabel}
        aria-pressed={isMicOn}
        title={buttonLabel}
        className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 transition-all ${
          visualState === 'unsupported'
            ? 'skeuo-recessed text-[#9A8C7B] dark:text-[#667389] opacity-55 cursor-not-allowed'
            : visualState === 'connecting'
              ? 'skeuo-btn-brass text-[#3A280A] dark:text-[#FFF2D4] ring-2 ring-[#DFB95E]/70 cursor-wait'
              : visualState === 'enabled'
                ? snapshot.speaking
                  ? 'skeuo-btn-emerald ring-2 ring-[#86EFAC] cursor-pointer'
                  : 'skeuo-btn-emerald cursor-pointer'
                : 'skeuo-btn-silver text-[#2B231B] dark:text-[#E6ECF7] cursor-pointer'
        }`}
      >
        {visualState === 'connecting' ? (
          <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
        ) : visualState === 'enabled' ? (
          <Mic className="w-4 h-4" aria-hidden="true" />
        ) : (
          <MicOff
            className={`w-4 h-4 ${visualState === 'unsupported' ? 'opacity-60' : 'opacity-80'}`}
            aria-hidden="true"
          />
        )}
      </button>

      {snapshot.error && (
        <div
          role="alert"
          data-testid="voice-mic-error"
          className="fixed right-2 top-12 sm:absolute sm:right-0 sm:top-11 z-50 w-[min(90vw,280px)] rounded-xl bg-[#FFF0EC] border border-[#DC8F80] px-2.5 py-2 text-[11px] text-[#8E2014] dark:bg-[#2F1414] dark:border-[#F87171]/40 dark:text-[#FCA5A5] shadow-lg flex items-start justify-between gap-2"
        >
          <span>{snapshot.error}</span>
          <button
            type="button"
            onClick={onDismissError}
            aria-label="Dismiss microphone error"
            className="text-[#8E2014] dark:text-[#FCA5A5] hover:opacity-75 cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );
};
