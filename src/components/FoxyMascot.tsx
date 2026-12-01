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
  neutral: 'bg-[#FAF5ED] border-[#E4D6C0] text-[#261E18]',
  correct: 'bg-[#EEF8F1] border-[#86C99B] text-[#143D23]',
  wrong: 'bg-[#FFF5EC] border-[#F0A47E] text-[#6B240E]',
};

const TONE_BADGE_CLASSES: Record<'neutral' | 'correct' | 'wrong', string> = {
  neutral: 'bg-[#1D4E32] text-[#FAF5ED]',
  correct: 'bg-[#15803D] text-white',
  wrong: 'bg-[#D95732] text-white',
};

/**
 * Animated Foxy mascot portrait (original orange fox with green scarf)
 * paired with an expressive speech bubble. Uses GPU-composited transforms only.
 */
export const FoxyMascot: React.FC<FoxyMascotProps> = ({
  expression,
  gesture,
  speech,
  ruleBadge,
  title,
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
      {/* Foxy Portrait Avatar with Gesture Motion & Speaking Glow */}
      <div className="relative shrink-0">
        {isSpeaking && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute -inset-1.5 rounded-[26px] border-2 border-[#F5C954] opacity-75 animate-pulse"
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
          className="relative w-20 h-20 sm:w-24 sm:h-24 rounded-[22px] overflow-hidden ring-2 ring-[#F5C954]/85 shadow-[0_10px_24px_rgba(0,0,0,0.35)] bg-[#0F4A32]"
        >
          <img
            src={poseUrl}
            alt={`Foxy the fox mascot (${expression})`}
            decoding="async"
            draggable={false}
            className="w-full h-full object-cover select-none"
          />
        </motion.div>
        <div className="mt-1 text-center">
          <span className="inline-block px-2 py-0.5 rounded-md bg-[#0C3320]/90 border border-[#F5C954]/40 text-[10px] font-bold tracking-wide text-[#F7DC88] uppercase">
            Foxy
          </span>
        </div>
      </div>

      {/* Expressive Speech Bubble */}
      <motion.div
        key={`bubble-${reactionKey}`}
        initial={animated ? { opacity: 0.82, y: 4, scale: 0.98 } : false}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
        className={`relative flex-1 min-w-0 rounded-2xl border-2 px-3.5 py-3 sm:px-4 sm:py-3.5 shadow-[0_10px_28px_rgba(0,0,0,0.28)] ${TONE_BUBBLE_CLASSES[tone]}`}
      >
        {/* Left speech pointer */}
        <span
          aria-hidden="true"
          className={`pointer-events-none hidden sm:block absolute -left-2 top-6 w-3.5 h-3.5 rotate-45 border-l-2 border-b-2 ${
            tone === 'correct'
              ? 'bg-[#EEF8F1] border-[#86C99B]'
              : tone === 'wrong'
                ? 'bg-[#FFF5EC] border-[#F0A47E]'
                : 'bg-[#FAF5ED] border-[#E4D6C0]'
          }`}
        />

        <div className="flex flex-wrap items-center gap-2 mb-1.5">
          <span
            className={`px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider ${TONE_BADGE_CLASSES[tone]}`}
          >
            {ruleBadge}
          </span>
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
