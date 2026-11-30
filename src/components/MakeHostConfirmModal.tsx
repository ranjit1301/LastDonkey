import React, { useEffect } from 'react';
import { Crown, X } from 'lucide-react';
import { PlayerAvatar } from './BotAvatar';
import type { RoomSeat } from '../server/roomTypes';

interface MakeHostConfirmModalProps {
  targetSeat: RoomSeat | null;
  onConfirm: (targetPlayerId: string) => void;
  onCancel: () => void;
}

export const MakeHostConfirmModal: React.FC<MakeHostConfirmModalProps> = ({
  targetSeat,
  onConfirm,
  onCancel,
}) => {
  useEffect(() => {
    if (!targetSeat) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onCancel();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [targetSeat, onCancel]);

  if (!targetSeat) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="make-host-modal-title"
      data-testid="make-host-confirm-modal"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#18120C]/60 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onCancel();
        }
      }}
    >
      <div className="relative w-full max-w-sm rounded-3xl bg-[#FAF5ED] border border-[#DDD1BE] shadow-2xl p-5 sm:p-6 space-y-4">
        <button
          type="button"
          onClick={onCancel}
          aria-label="Close confirmation"
          className="absolute top-3.5 right-3.5 w-8 h-8 rounded-full bg-[#EFE6D8] hover:bg-[#E4D7C4] flex items-center justify-center text-[#3A2E25] transition-colors cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>

        <div className="flex flex-col items-center text-center gap-2.5 pt-1">
          <div className="relative">
            <PlayerAvatar
              name={targetSeat.name}
              type={targetSeat.type}
              avatarColor={targetSeat.avatarColor}
              avatarId={targetSeat.avatarId ?? targetSeat.botAvatarId}
              botAvatarId={targetSeat.botAvatarId}
              playerId={targetSeat.playerId}
              size="lg"
              animated={false}
            />
            <span className="absolute -bottom-1 -right-1 w-7 h-7 rounded-full bg-[#FFF6E0] border border-[#E5B84B] flex items-center justify-center shadow-xs">
              <Crown className="w-3.5 h-3.5 text-[#D95732]" aria-hidden="true" />
            </span>
          </div>

          <h2
            id="make-host-modal-title"
            className="font-display text-xl font-bold text-[#261E18]"
          >
            Transfer Host to {targetSeat.name}?
          </h2>

          <p className="text-sm text-[#5C4E41] leading-relaxed">
            <strong>{targetSeat.name}</strong> will immediately become the room host with full host
            controls, and you will become a normal player.
          </p>
        </div>

        <div className="flex items-center gap-2.5 pt-1">
          <button
            type="button"
            data-testid="make-host-cancel"
            onClick={onCancel}
            className="flex-1 min-h-[44px] px-4 rounded-xl bg-[#EFE6D8] hover:bg-[#E4D7C4] text-sm font-semibold text-[#3A2E25] transition-colors cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            data-testid="make-host-confirm"
            onClick={() => onConfirm(targetSeat.playerId)}
            className="flex-1 min-h-[44px] px-4 rounded-xl btn-orange-3d text-sm font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Crown className="w-4 h-4" aria-hidden="true" />
            Make Host
          </button>
        </div>
      </div>
    </div>
  );
};
