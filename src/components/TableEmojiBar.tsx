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
 * Compact metallic header button opening a skeuomorphic ivory emoji reaction drawer.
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

  useEffect(() => {
    if (selectedTarget !== 'all' && !targets.some((t) => t.id === selectedTarget)) {
      setSelectedTarget('all');
    }
  }, [selectedTarget, targets]);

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
        className={`relative w-9 h-9 rounded-full flex items-center justify-center cursor-pointer ${
          open
            ? 'skeuo-btn-brass text-[#3A280A] dark:text-[#1C1306]'
            : 'skeuo-btn-silver text-[#6D532B] dark:text-[#E6ECF7]'
        } ${disabled ? 'opacity-50 cursor-not-allowed' : ''}`}
      >
        <Smile className="w-4 h-4" aria-hidden="true" />
        {onCooldown && (
          <span className="absolute -bottom-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-[#231D17] border border-[#D8B256] text-[9px] font-bold text-[#F5DC8B] flex items-center justify-center tabular-nums">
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
            className="fixed sm:absolute right-2 sm:right-0 top-12 sm:top-11 z-50 w-[min(92vw,310px)] rounded-2xl skeuo-panel p-3 text-[#231D17] dark:text-[#F4F7FC]"
          >
            <div className="flex items-center justify-between gap-2 mb-2">
              <span className="text-xs font-extrabold uppercase tracking-wider text-[#1B4930] dark:text-[#F4F7FC]">
                Table Reactions
              </span>
              <div className="flex items-center gap-2">
                {onCooldown && (
                  <span className="text-[10px] font-bold text-[#8E6520] dark:text-[#FBBF24] tabular-nums">
                    Ready in {remainingSec}s
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label="Close emoji picker"
                  className="w-6 h-6 rounded-full skeuo-btn-silver flex items-center justify-center text-[#231D17] dark:text-[#E6ECF7] cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>

            <div className="mb-2.5">
              <div className="text-[10px] font-bold text-[#645748] dark:text-[#9AA8BE] mb-1">Send to:</div>
              <div className="flex flex-wrap gap-1">
                <button
                  type="button"
                  onClick={() => setSelectedTarget('all')}
                  className={`px-2 py-1 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer ${
                    selectedTarget === 'all'
                      ? 'skeuo-btn-emerald'
                      : 'skeuo-btn-ivory text-[#2D251C] dark:text-[#E6EEF9]'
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
                    className={`max-w-[116px] truncate px-2 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                      selectedTarget === target.id
                        ? 'skeuo-btn-emerald'
                        : 'skeuo-btn-ivory text-[#2D251C] dark:text-[#E6EEF9]'
                    }`}
                    title={target.name}
                  >
                    {target.name}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-5 gap-1.5">
              {TABLE_EMOJIS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  disabled={onCooldown}
                  onClick={() => handlePickEmoji(item.id)}
                  data-testid={`table-emoji-option-${item.id}`}
                  aria-label={`Send ${item.label} emoji`}
                  className={`flex flex-col items-center justify-center gap-0.5 py-1.5 px-1 rounded-xl transition-transform ${
                    onCooldown
                      ? 'skeuo-recessed opacity-45 cursor-not-allowed'
                      : 'skeuo-btn-ivory active:scale-95 cursor-pointer'
                  }`}
                >
                  <span className="text-xl leading-none" aria-hidden="true">
                    {item.emoji}
                  </span>
                  <span className="text-[9px] font-bold text-[#3C3126] dark:text-[#D5DFEE] leading-tight truncate max-w-full">
                    {item.label}
                  </span>
                </button>
              ))}
            </div>

            <p className="mt-2 text-[10px] text-[#6E6051] dark:text-[#9AA8BE] text-center">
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
        className="w-10 h-10 sm:w-11 sm:h-11 rounded-full flex items-center justify-center shadow-[0_8px_18px_rgba(38,29,18,0.35)] border-2"
        style={{
          backgroundColor: def.accentBg,
          borderColor: def.accentBorder,
        }}
      >
        <span className="text-xl sm:text-2xl leading-none" role="img" aria-label={def.label}>
          {def.emoji}
        </span>
      </motion.div>
      <div className="mt-0.5 max-w-[148px] px-2 py-0.5 rounded-full bg-[#FAF6ED]/95 dark:bg-[#171D28]/95 border border-[#C79A3F] dark:border-[#F59E0B]/70 text-[9px] sm:text-[10px] font-bold text-[#231D17] dark:text-[#F4F7FC] whitespace-nowrap truncate shadow-md">
        {reaction.senderName} → {targetText}
      </div>
    </motion.div>
  );
};
