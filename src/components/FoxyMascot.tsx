import React from 'react';
import { motion } from 'motion/react';
import {
  FOXY_POSE_URLS,
  type FoxyExpression,
  type FoxyGesture,
} from '../lib/foxyTutorial';

interface FoxyMascotProps {
  expression: FoxyExpression;
  gesture: FoxyGesture;
  speech: string;
  ruleBadge: string;
  title: string;
  nameLabel?: string;
  tone?: 'neutral' | 'correct' | 'wrong';
  isSpeaking?: boolean;
  animated?: boolean;
  /** Incrementing key to re-trigger entrance/reaction bounce */
  reactionKey?: number;
}

const GESTURE_ANIMATION: Record<
  FoxyGesture,
  { y: number[]; rotate: number[]; scale: number[] }
> = {
  wave: { y: [0, -5, 0], rotate: [0, -2.5, 2, 0], scale: [1, 1.03, 1] },
  point: { y: [0, -3, 0], rotate: [0, 2, 0], scale: [1, 1.02, 1] },
  cheer: { y: [0, -9, -2, -6, 0], rotate: [0, -4, 4, -2, 0], scale: [1, 1.06, 1.02, 1.04, 1] },
  tilt: { y: [0, 2, 0], rotate: [0, -5, 1, 0], scale: [1, 0.99, 1] },
};

const TONE_BUBBLE_CLASSES: Record<'neutral' | 'correct' | 'wrong', string> = {
  neutral: 'skeuo-panel text-[#282119] dark:text-[#F4F6FA]',
  correct: 'bg-[#EEF7F1] border-2 border-[#7EC197] text-[#143D23] dark:bg-[#112A1E] dark:border-[#34D399]/50 dark:text-[#ECFDF5] shadow-[0_8px_22px_rgba(32,54,36,0.14)]',
  wrong: 'bg-[#FDF4EC] border-2 border-[#E2A17E] text-[#6B240E] dark:bg-[#2C1810] dark:border-[#FB923C]/50 dark:text-[#FFEDD5] shadow-[0_8px_22px_rgba(68,36,18,0.14)]',
};

const TONE_BADGE_CLASSES: Record<'neutral' | 'correct' | 'wrong', string> = {
  neutral: 'text-[#1B4930] dark:text-[#6EE7B7]',
  correct: 'text-[#156C3A] dark:text-[#6EE7B7]',
  wrong: 'text-[#B53D15] dark:text-[#FDBA74]',
};

/**
 * Animated Foxy mascot portrait (original orange fox with green scarf)
 * paired with a warm ivory skeuomorphic speech card. Uses GPU-composited transforms
 * and pointer-events-none so it never blocks cards or buttons.
 */
export const FoxyMascot: React.FC<FoxyMascotProps> = ({
  expression,
  gesture,
  speech,
  ruleBadge,
  title,
  nameLabel = 'Foxy',
  tone = 'neutral',
  isSpeaking = false,
  animated = true,
  reactionKey = 0,
}) => {
  const poseUrl = FOXY_POSE_URLS[expression];
  const gestureKeyframes = GESTURE_ANIMATION[gesture];

  return (
    <div
      className="pointer-events-none flex items-start gap-3 sm:gap-4 w-full"
      data-testid="foxy-mascot"
      data-foxy-expression={expression}
      data-foxy-gesture={gesture}
    >
      {/* Foxy Portrait Avatar with Metallic Enamel Bezel & Speaking Glow */}
      <div className="relative shrink-0">
        {isSpeaking && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute -inset-1.5 rounded-[24px] border-2 border-[#C79A3E] opacity-80 animate-pulse"
          />
        )}
        <motion.div
          key={`${expression}-${gesture}-${reactionKey}`}
          initial={animated ? { scale: 0.92, y: 4 } : false}
          animate={
            animated
              ? {
                  y: gestureKeyframes.y,
                  rotate: gestureKeyframes.rotate,
                  scale: gestureKeyframes.scale,
                }
              : { y: 0, rotate: 0, scale: 1 }
          }
          transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
          className="relative w-16 h-16 sm:w-22 sm:h-22 rounded-[20px] p-[2.5px] bg-gradient-to-br from-[#F2DFAA] via-[#C69C43] to-[#8F6B20] shadow-[0_8px_20px_rgba(42,32,18,0.25)]"
        >
          <div className="w-full h-full rounded-[17px] overflow-hidden bg-[#154A2F] ring-1 ring-white/50">
            <img
              src={poseUrl}
              alt={`Foxy the fox mascot (${expression})`}
              decoding="async"
              draggable={false}
              className="w-full h-full object-cover select-none"
            />
          </div>
        </motion.div>
        <div className="mt-1 text-center">
          <span className="inline-block px-2 py-0.5 rounded-full skeuo-card-inset text-[10px] font-bold tracking-wide text-[#1B4930] dark:text-[#6EE7B7]">
            {nameLabel}
          </span>
        </div>
      </div>

      {/* Expressive Ivory Beveled Speech Card */}
      <motion.div
        key={`bubble-${reactionKey}`}
        initial={animated ? { opacity: 0.82, y: 4, scale: 0.98 } : false}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
        className={`relative flex-1 min-w-0 rounded-[22px] px-3.5 py-3 sm:px-4 sm:py-3.5 ${TONE_BUBBLE_CLASSES[tone]}`}
      >
        {/* Left speech pointer */}
        <span
          aria-hidden="true"
          className={`pointer-events-none hidden sm:block absolute -left-2 top-6 w-3.5 h-3.5 rotate-45 border-l-2 border-b-2 ${
            tone === 'correct'
              ? 'bg-[#EEF7F1] border-[#7EC197] dark:bg-[#112A1E] dark:border-[#34D399]/50'
              : tone === 'wrong'
                ? 'bg-[#FDF4EC] border-[#E2A17E] dark:bg-[#2C1810] dark:border-[#FB923C]/50'
                : 'bg-[#F8F3E8] border-[#D6C9B3] dark:bg-[#191E2A] dark:border-white/12'
          }`}
        />

        <div className="mb-1">
          <div
            className={`text-[11px] font-bold tracking-wide ${TONE_BADGE_CLASSES[tone]}`}
          >
            {ruleBadge}
          </div>
          <h2 className="font-display text-sm sm:text-base font-bold leading-snug">
            {title}
          </h2>
        </div>

        <p
          className="text-xs sm:text-sm font-medium leading-relaxed"
          data-testid="foxy-speech-text"
        >
          {speech}
        </p>
      </motion.div>
    </div>
  );
};
