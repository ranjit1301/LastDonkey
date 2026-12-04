import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Smile, Users, X } from 'lucide-react';
import {
  EMOJI_COOLDOWN_MS,
  getTableEmojiById,
  TABLE_EMOJIS,
  type TableEmojiId,
} from '../lib/tableEmojis';
import type { TableEmojiEvent } from '../server/roomTypes';

export interface EmojiTargetOption {
  id: string;
  name: string;
}

interface TableEmojiPickerButtonProps {
  targets: EmojiTargetOption[];
  onSendEmoji: (emojiId: TableEmojiId, targetPlayerId: string | 'all') => void;
  cooldownUntilMs: number;
  disabled?: boolean;
}

/**
 * Compact header button that opens the floating emoji reaction drawer.
 * Players can target "Everyone" or any individual seat at the table, with a live
 * anti-spam cooldown indicator matching the server-authoritative cooldown.
 */
export const TableEmojiPickerButton: React.FC<TableEmojiPickerButtonProps> = ({
  targets,
  onSendEmoji,
  cooldownUntilMs,
  disabled = false,
}) => {
  const [open, setOpen] = useState(false);
  const [selectedTarget, setSelectedTarget] = useState<string | 'all'>('all');
  const [nowMs, setNowMs] = useState(() => Date.now());
  const containerRef = useRef<HTMLDivElement | null>(null);

  const remainingMs = Math.max(0, cooldownUntilMs - nowMs);
  const onCooldown = remainingMs > 0;
  const remainingSec = Math.ceil(remainingMs / 1000);

  useEffect(() => {
    if (cooldownUntilMs <= Date.now()) return;
    setNowMs(Date.now());
    const id = window.setInterval(() => {
      const now = Date.now();
      setNowMs(now);
      if (now >= cooldownUntilMs) {
        window.clearInterval(id);
      }
    }, 150);
    return () => window.clearInterval(id);
  }, [cooldownUntilMs]);

  // Reset selected target if that player is no longer in the list
  useEffect(() => {
    if (selectedTarget !== 'all' && !targets.some((t) => t.id === selectedTarget)) {
      setSelectedTarget('all');
    }
  }, [selectedTarget, targets]);

  // Close popover on outside click or Escape
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const handlePickEmoji = (emojiId: TableEmojiId) => {
    if (disabled || onCooldown) return;
    onSendEmoji(emojiId, selectedTarget);
    setOpen(false);
  };

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        disabled={disabled}
        onClick={() => setOpen((prev) => !prev)}
        aria-label="Send emoji reaction"
        aria-expanded={open}
        data-testid="table-emoji-trigger"
        title={onCooldown ? `Wait ${remainingSec}s before next emoji` : 'Send emoji reaction'}
        className={`relative w-9 h-9 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
          open
            ? 'bg-[#F0B429] text-[#1D1508]'
            : 'bg-[#13331E] text-[#FDE68A] hover:bg-[#1E4A2D] hover:text-white'
        } ${disabled ? 'opacity-50 cursor-not-allowed' : ''}`}
      >
        <Smile className="w-4 h-4" aria-hidden="true" />
        {onCooldown && (
          <span className="absolute -bottom-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-[#1D1508] border border-[#F0B429] text-[9px] font-bold text-[#FDE68A] flex items-center justify-center tabular-nums">
            {remainingSec}
          </span>
        )}
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: -6, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -6, scale: 0.96 }}
            transition={{ duration: 0.14 }}
            role="dialog"
            aria-label="Send emoji reaction"
            data-testid="table-emoji-popover"
            className="fixed sm:absolute right-2 sm:right-0 top-12 sm:top-11 z-50 w-[min(92vw,310px)] rounded-2xl bg-[#112E1B]/97 backdrop-blur-md border border-[#F0B429]/40 shadow-[0_18px_40px_rgba(0,0,0,0.55)] p-3 text-[#FAF5ED]"
          >
            <div className="flex items-center justify-between gap-2 mb-2">
              <span className="text-xs font-bold uppercase tracking-wider text-[#F5C954]">
                Table Reactions
              </span>
              <div className="flex items-center gap-2">
                {onCooldown && (
                  <span className="text-[10px] font-semibold text-[#FDE68A] tabular-nums">
                    Ready in {remainingSec}s
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label="Close emoji picker"
                  className="w-6 h-6 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-[#DCECE1] cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>

            {/* Recipient selector: Everyone or individual player */}
            <div className="mb-2.5">
              <div className="text-[10px] font-semibold text-[#B9D5C3] mb-1">Send to:</div>
              <div className="flex flex-wrap gap-1">
                <button
                  type="button"
                  onClick={() => setSelectedTarget('all')}
                  className={`px-2 py-1 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 transition-colors cursor-pointer ${
                    selectedTarget === 'all'
                      ? 'bg-[#F0B429] text-[#1D1508]'
                      : 'bg-white/10 text-[#E5F2E9] hover:bg-white/18'
                  }`}
                >
                  <Users className="w-3 h-3" aria-hidden="true" />
                  Everyone
                </button>
                {targets.map((target) => (
                  <button
                    key={target.id}
                    type="button"
                    onClick={() => setSelectedTarget(target.id)}
                    className={`max-w-[116px] truncate px-2 py-1 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer ${
                      selectedTarget === target.id
                        ? 'bg-[#F0B429] text-[#1D1508] font-bold'
                        : 'bg-white/10 text-[#E5F2E9] hover:bg-white/18'
                    }`}
                    title={target.name}
                  >
                    {target.name}
                  </button>
                ))}
              </div>
            </div>

            {/* 10 Entertaining Table Emojis */}
            <div className="grid grid-cols-5 gap-1.5">
              {TABLE_EMOJIS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  disabled={onCooldown}
                  onClick={() => handlePickEmoji(item.id)}
                  data-testid={`table-emoji-option-${item.id}`}
                  aria-label={`Send ${item.label} emoji`}
                  className={`flex flex-col items-center justify-center gap-0.5 py-1.5 px-1 rounded-xl border transition-transform ${
                    onCooldown
                      ? 'bg-white/5 border-white/10 opacity-45 cursor-not-allowed'
                      : 'bg-white/8 hover:bg-white/18 active:scale-95 border-white/15 hover:border-[#F0B429]/70 cursor-pointer'
                  }`}
                >
                  <span className="text-xl leading-none" aria-hidden="true">
                    {item.emoji}
                  </span>
                  <span className="text-[9px] font-semibold text-[#D6E8DC] leading-tight truncate max-w-full">
                    {item.label}
                  </span>
                </button>
              ))}
            </div>

            <p className="mt-2 text-[10px] text-[#9BC0A8] text-center">
              {(EMOJI_COOLDOWN_MS / 1000).toFixed(1)}s cooldown between reactions
            </p>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

interface EmojiReactionBubbleProps {
  reaction: TableEmojiEvent;
  placement?: 'top' | 'bottom';
  animated?: boolean;
}

/**
 * Floating animated emoji reaction displayed next to an avatar with explicit
 * sender -> recipient identification so everyone at the table knows who reacted to whom.
 */
export const EmojiReactionBubble: React.FC<EmojiReactionBubbleProps> = ({
  reaction,
  placement = 'bottom',
  animated = true,
}) => {
  const def = getTableEmojiById(reaction.emojiId);
  if (!def) return null;

  const targetText =
    reaction.targetPlayerId === 'all' ? 'All' : reaction.targetName;

  return (
    <motion.div
      key={reaction.id}
      data-testid="emoji-reaction-bubble"
      initial={animated ? { opacity: 0, scale: 0.5, y: placement === 'top' ? 12 : -10 } : false}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      exit={animated ? { opacity: 0, scale: 0.78, y: placement === 'top' ? -14 : 8 } : undefined}
      transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
      className={`pointer-events-none absolute left-1/2 -translate-x-1/2 z-40 flex flex-col items-center ${
        placement === 'top' ? '-top-14 sm:-top-16' : 'top-1 sm:top-2'
      }`}
    >
      <motion.div
        animate={
          animated
            ? { y: [0, -4, 0], rotate: [0, -6, 6, 0], scale: [1, 1.12, 1] }
            : undefined
        }
        transition={{ duration: 0.9, repeat: 2, ease: 'easeInOut' }}
        className="w-10 h-10 sm:w-11 sm:h-11 rounded-full flex items-center justify-center shadow-[0_8px_18px_rgba(0,0,0,0.45)] border-2"
        style={{
          backgroundColor: def.accentBg,
          borderColor: def.accentBorder,
        }}
      >
        <span className="text-xl sm:text-2xl leading-none" role="img" aria-label={def.label}>
          {def.emoji}
        </span>
      </motion.div>
      <div className="mt-0.5 max-w-[148px] px-2 py-0.5 rounded-full bg-[#112818]/95 border border-[#F0B429]/55 text-[9px] sm:text-[10px] font-bold text-[#FEF3C7] whitespace-nowrap truncate shadow-md">
        {reaction.senderName} → {targetText}
      </div>
    </motion.div>
  );
};
