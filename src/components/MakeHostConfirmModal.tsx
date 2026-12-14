import React, { useEffect } from 'react';
import { Crown, X } from 'lucide-react';
import { PlayerAvatar } from './BotAvatar';
import { SkeuoPanel } from './SkeuoUI';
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
      className="fixed inset-0 z-50 flex items-center justify-center safe-modal-backdrop bg-[#18120C]/60 dark:bg-black/72 backdrop-blur-[2px]"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onCancel();
        }
      }}
    >
      <SkeuoPanel screws className="relative w-full max-w-sm p-5 sm:p-6 space-y-4">
        <button
          type="button"
          onClick={onCancel}
          aria-label="Close confirmation"
          className="absolute top-3.5 right-3.5 w-8 h-8 rounded-full skeuo-btn-silver flex items-center justify-center text-[#282119] dark:text-[#E6ECF7] cursor-pointer"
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
            <span className="absolute -bottom-1 -right-1 w-7 h-7 rounded-full skeuo-btn-brass flex items-center justify-center">
              <Crown className="w-3.5 h-3.5 text-[#3A2706]" aria-hidden="true" />
            </span>
          </div>

          <h2
            id="make-host-modal-title"
            className="font-display text-xl font-bold text-[#282119] dark:text-[#F4F7FC]"
          >
            Transfer Host to {targetSeat.name}?
          </h2>

          <p className="text-sm text-[#5C4E41] dark:text-[#A4B2C7] leading-relaxed">
            <strong className="text-[#282119] dark:text-[#F4F7FC]">{targetSeat.name}</strong> will immediately become the room host with full host
            controls, and you will become a normal player.
          </p>
        </div>

        <div className="flex items-center gap-2.5 pt-1">
          <button
            type="button"
            data-testid="make-host-cancel"
            onClick={onCancel}
            className="flex-1 min-h-[44px] px-4 rounded-xl skeuo-btn-ivory text-sm font-semibold text-[#282119] dark:text-[#F2F5FA] cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            data-testid="make-host-confirm"
            onClick={() => onConfirm(targetSeat.playerId)}
            className="flex-1 min-h-[44px] px-4 rounded-xl skeuo-btn-emerald text-sm font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Crown className="w-4 h-4" aria-hidden="true" />
            Make Host
          </button>
        </div>
      </SkeuoPanel>
    </div>
  );
};
