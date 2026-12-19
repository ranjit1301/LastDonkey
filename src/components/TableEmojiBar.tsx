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
  placement?: 'up' | 'down';
  compact?: boolean;
  tightPortrait?: boolean;
}

export interface EmojiPopoverCoords {
  direction: 'up' | 'down';
  left: number;
  width: number;
  top?: number;
  bottom?: number;
  maxHeight: number;
}

export function computeEmojiPopoverCoords(params: {
  triggerRect: { top: number; bottom: number; left: number; right: number };
  viewportWidth: number;
  viewportHeight: number;
  preferredPlacement?: 'up' | 'down';
}): EmojiPopoverCoords {
  const {
    triggerRect,
    viewportWidth,
    viewportHeight,
    preferredPlacement = 'up',
  } = params;

  const pad = 8;
  const gap = 8;
  const safeVw = Math.max(240, viewportWidth);
  const safeVh = Math.max(240, viewportHeight);
  const width = Math.min(304, Math.max(220, safeVw - pad * 2));
  const desiredLeft = triggerRect.right - width;
  const left = Math.round(Math.max(pad, Math.min(safeVw - pad - width, desiredLeft)));

  const spaceAbove = Math.max(0, triggerRect.top - pad - gap);
  const spaceBelow = Math.max(0, safeVh - triggerRect.bottom - pad - gap);
  const minPreferredSpace = 168;

  const openUp =
    preferredPlacement === 'up'
      ? spaceAbove >= minPreferredSpace || spaceAbove >= spaceBelow
      : spaceBelow < minPreferredSpace && spaceAbove > spaceBelow;

  if (openUp) {
    return {
      direction: 'up',
      left,
      width,
      bottom: Math.round(Math.max(pad, safeVh - triggerRect.top + gap)),
      maxHeight: Math.round(Math.max(120, Math.min(340, spaceAbove))),
    };
  }

  return {
    direction: 'down',
    left,
    width,
    top: Math.round(Math.max(pad, triggerRect.bottom + gap)),
    maxHeight: Math.round(Math.max(120, Math.min(340, spaceBelow))),
  };
}

/**
 * Compact metallic bottom communication button opening a viewport-aware skeuomorphic ivory emoji reaction popover.
 */
export const TableEmojiPickerButton: React.FC<TableEmojiPickerButtonProps> = ({
  targets,
  onSendEmoji,
  cooldownUntilMs,
  disabled = false,
  placement = 'up',
  compact = false,
  tightPortrait = false,
}) => {
  const [open, setOpen] = useState(false);
  const [selectedTarget, setSelectedTarget] = useState<string | 'all'>('all');
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [popoverCoords, setPopoverCoords] = useState<EmojiPopoverCoords | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);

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
    if (!open) {
      setPopoverCoords(null);
      return;
    }

    const updatePosition = () => {
      const triggerEl = triggerRef.current;
      if (!triggerEl || typeof window === 'undefined') return;
      const rect = triggerEl.getBoundingClientRect();
      const vw = window.innerWidth || document.documentElement.clientWidth || 390;
      const vh = window.visualViewport?.height ?? window.innerHeight ?? 844;
      setPopoverCoords(
        computeEmojiPopoverCoords({
          triggerRect: rect,
          viewportWidth: vw,
          viewportHeight: vh,
          preferredPlacement: placement,
        })
      );
    };

    updatePosition();
    const raf = window.requestAnimationFrame(updatePosition);
    const onPointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    window.addEventListener('orientationchange', updatePosition);
    window.visualViewport?.addEventListener('resize', updatePosition);
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
      window.removeEventListener('orientationchange', updatePosition);
      window.visualViewport?.removeEventListener('resize', updatePosition);
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, placement]);

  const handlePickEmoji = (emojiId: TableEmojiId) => {
    if (disabled || onCooldown) return;
    onSendEmoji(emojiId, selectedTarget);
    setOpen(false);
  };

  const buttonSizeClass = compact
    ? 'w-6 h-6'
    : tightPortrait
      ? 'w-7 h-7'
      : 'w-9 h-9';
  const iconSizeClass = compact || tightPortrait ? 'w-3.5 h-3.5' : 'w-4 h-4';

  return (
    <div ref={containerRef} className="relative shrink-0">
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        onClick={() => setOpen((prev) => !prev)}
        aria-label="Send emoji reaction"
        aria-expanded={open}
        data-testid="table-emoji-trigger"
        title={onCooldown ? `Wait ${remainingSec}s before next emoji` : 'Send emoji reaction'}
        className={`relative ${buttonSizeClass} rounded-full flex items-center justify-center cursor-pointer ${
          open
            ? 'skeuo-btn-brass text-[#3A280A] dark:text-[#1C1306]'
            : 'skeuo-btn-silver text-[#6D532B] dark:text-[#E6ECF7]'
        } ${disabled ? 'opacity-50 cursor-not-allowed' : ''}`}
      >
        <Smile className={iconSizeClass} aria-hidden="true" />
        {onCooldown && (
          <span className="absolute -bottom-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-[#231D17] border border-[#D8B256] text-[9px] font-bold text-[#F5DC8B] flex items-center justify-center tabular-nums">
            {remainingSec}
          </span>
        )}
      </button>

      <AnimatePresence>
        {open && popoverCoords && (
          <motion.div
            ref={popoverRef}
            initial={{ opacity: 0, y: popoverCoords.direction === 'up' ? 6 : -6, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: popoverCoords.direction === 'up' ? 6 : -6, scale: 0.96 }}
            transition={{ duration: 0.14 }}
            style={{
              position: 'fixed',
              left: `${popoverCoords.left}px`,
              width: `${popoverCoords.width}px`,
              maxHeight: `${popoverCoords.maxHeight}px`,
              ...(typeof popoverCoords.bottom === 'number'
                ? { bottom: `${popoverCoords.bottom}px` }
                : { top: `${popoverCoords.top ?? 8}px` }),
            }}
            role="dialog"
            aria-label="Send emoji reaction"
            data-testid="table-emoji-popover"
            data-placement={popoverCoords.direction}
            className="z-[60] overflow-y-auto overscroll-contain rounded-2xl skeuo-panel p-3 text-[#231D17] dark:text-[#F4F7FC] shadow-xl hand-scrollbar"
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
              <div
                data-testid="table-emoji-recipients"
                className="flex flex-wrap gap-1 max-h-24 overflow-y-auto overscroll-contain pr-0.5 hand-scrollbar"
              >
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
  align?: 'left' | 'center' | 'right';
  compact?: boolean;
  detachedInFelt?: boolean;
  animated?: boolean;
}

export const EmojiReactionBubble: React.FC<EmojiReactionBubbleProps> = ({
  reaction,
  placement = 'bottom',
  align = 'center',
  compact = false,
  detachedInFelt = false,
  animated = true,
}) => {
  const def = getTableEmojiById(reaction.emojiId);
  if (!def) return null;

  const targetText =
    reaction.targetPlayerId === 'all' ? 'All' : reaction.targetName;

  if (detachedInFelt) {
    return (
      <motion.div
        key={reaction.id}
        data-testid="emoji-reaction-bubble"
        initial={animated ? { opacity: 0, scale: 0.86, y: -4 } : false}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={animated ? { opacity: 0, scale: 0.86, y: -4 } : undefined}
        transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
        className="pointer-events-none select-none z-30 inline-flex items-center gap-1 rounded-full bg-[#FAF6ED]/96 dark:bg-[#171D28]/96 border border-[#C79A3F] dark:border-[#F59E0B]/70 px-1.5 py-[1px] shadow-md max-w-[152px]"
      >
        <span
          className="w-5 h-5 rounded-full inline-flex items-center justify-center shrink-0 border"
          style={{
            backgroundColor: def.accentBg,
            borderColor: def.accentBorder,
          }}
        >
          <span className="text-xs leading-none" role="img" aria-label={def.label}>
            {def.emoji}
          </span>
        </span>
        <span className="text-[9px] sm:text-[10px] font-bold text-[#231D17] dark:text-[#F4F7FC] truncate">
          {reaction.senderName} → {targetText}
        </span>
      </motion.div>
    );
  }

  const anchorClass = `pointer-events-none select-none absolute z-40 flex flex-col ${
    placement === 'top'
      ? 'bottom-[calc(100%+4px)] left-0 items-start'
      : `top-[calc(100%+4px)] ${
          align === 'left'
            ? 'left-0 items-start'
            : align === 'right'
              ? 'right-0 items-end'
              : 'left-1/2 -translate-x-1/2 items-center'
        }`
  }`;

  return (
    <motion.div
      key={reaction.id}
      data-testid="emoji-reaction-bubble"
      initial={animated ? { opacity: 0, scale: 0.5, y: placement === 'top' ? 10 : -8 } : false}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      exit={animated ? { opacity: 0, scale: 0.78, y: placement === 'top' ? -10 : 6 } : undefined}
      transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
      className={anchorClass}
    >
      <motion.div
        animate={
          animated
            ? { y: [0, -3, 0], rotate: [0, -6, 6, 0], scale: [1, 1.1, 1] }
            : undefined
        }
        transition={{ duration: 0.9, repeat: 2, ease: 'easeInOut' }}
        className={`${
          compact ? 'w-7 h-7 sm:w-8 sm:h-8' : 'w-9 h-9 sm:w-10 sm:h-10'
        } rounded-full flex items-center justify-center shadow-[0_8px_18px_rgba(38,29,18,0.35)] border-2`}
        style={{
          backgroundColor: def.accentBg,
          borderColor: def.accentBorder,
        }}
      >
        <span
          className={`${compact ? 'text-base sm:text-lg' : 'text-lg sm:text-xl'} leading-none`}
          role="img"
          aria-label={def.label}
        >
          {def.emoji}
        </span>
      </motion.div>
      <div
        className={`mt-0.5 ${
          compact ? 'max-w-[120px] px-1.5 py-[1px] text-[8.5px] sm:text-[9.5px]' : 'max-w-[144px] px-2 py-0.5 text-[9px] sm:text-[10px]'
        } rounded-full bg-[#FAF6ED]/95 dark:bg-[#171D28]/95 border border-[#C79A3F] dark:border-[#F59E0B]/70 font-bold text-[#231D17] dark:text-[#F4F7FC] whitespace-nowrap truncate shadow-md`}
      >
        {reaction.senderName} → {targetText}
      </div>
    </motion.div>
  );
};
