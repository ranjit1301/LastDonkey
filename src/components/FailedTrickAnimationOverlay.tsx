import React from 'react';
import { motion } from 'motion/react';
import type { Card } from '../engine';
import {
  FAILED_TRICK_TIMELINE_MS,
  type FailedTrickVisualSnapshot,
  type FailedTrickVisualStage,
} from '../lib/trickLifecycle';
import { PlayingCard } from './PlayingCard';

export interface FlyingCardTrajectory {
  card: Card;
  isCuttingCard: boolean;
  startX: number;
  startY: number;
  gatherX: number;
  gatherY: number;
  midX: number;
  midY: number;
  endX: number;
  endY: number;
  rotateGather: number;
  rotateMid: number;
  rotateEnd: number;
  delaySec: number;
}

interface FailedTrickAnimationOverlayProps {
  snapshot: FailedTrickVisualSnapshot | null;
  stage: FailedTrickVisualStage;
  trajectories: readonly FlyingCardTrajectory[];
}

/**
 * Purely visual, non-blocking Rang Vapas (failed trick) card collection overlay.
 *
 * Uses an immutable snapshot of ONLY the cards played in the resolved failed trick
 * (never mutates game state or reveals hidden opponent cards):
 * 1. `cut_highlight`: subtle crimson edge vignette while cutting card glows & cutter pulses.
 * 2. `gather`: played cards pull neatly together into a compact fanned cluster in the center.
 * 3. `fly`: gathered cards fly smoothly (~700ms) toward the collector's avatar/profile tile.
 * 4. `collect_impact`: cards have landed; collector tile shows golden glow + "+N CARDS".
 */
export const FailedTrickAnimationOverlay: React.FC<FailedTrickAnimationOverlayProps> = ({
  snapshot,
  stage,
  trajectories,
}) => {
  if (!snapshot || stage === 'idle') return null;

  const isGathering = stage === 'gather';
  const isFlying = stage === 'fly';
  const showCards = (isGathering || isFlying) && trajectories.length > 0;
  const flightSec = FAILED_TRICK_TIMELINE_MS.flightDuration / 1000;

  return (
    <div
      aria-hidden="true"
      data-testid="failed-trick-animation-overlay"
      data-animation-stage={stage}
      data-trick-id={snapshot.trickId}
      className="pointer-events-none fixed inset-0 z-40 overflow-hidden"
    >
      {/* Subtle non-shifting crimson-orange flash on cut moment */}
      {stage === 'cut_highlight' && (
        <motion.div
          key={`cut-flash-${snapshot.trickId}`}
          initial={{ opacity: 0 }}
          animate={{ opacity: [0, 0.24, 0] }}
          transition={{ duration: 0.34, ease: 'easeOut' }}
          className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_48%,rgba(220,58,34,0.52)_100%)]"
        />
      )}

      {/* Stage 2 (Gather) & Stage 3 (Smooth 700ms curved flight toward collector's avatar/tile) */}
      {showCards &&
        trajectories.map((traj) => (
          <motion.div
            key={`collect-card-${snapshot.trickId}-${traj.card.id}`}
            data-testid="flying-penalty-card"
            data-cutting-card={traj.isCuttingCard ? 'true' : 'false'}
            initial={{
              x: traj.startX,
              y: traj.startY,
              scale: 1,
              rotate: 0,
              opacity: 1,
            }}
            animate={
              isGathering
                ? {
                    x: traj.gatherX,
                    y: traj.gatherY,
                    scale: 0.94,
                    rotate: traj.rotateGather,
                    opacity: 1,
                  }
                : {
                    x: [traj.gatherX, traj.midX, traj.endX],
                    y: [traj.gatherY, traj.midY, traj.endY],
                    scale: [0.94, 0.84, 0.42],
                    rotate: [traj.rotateGather, traj.rotateMid, traj.rotateEnd],
                    opacity: [1, 1, 0.18],
                  }
            }
            transition={
              isGathering
                ? {
                    duration: 0.2,
                    ease: [0.22, 1, 0.36, 1],
                  }
                : {
                    duration: flightSec,
                    delay: traj.delaySec,
                    ease: [0.22, 1, 0.36, 1],
                  }
            }
            style={{
              position: 'fixed',
              left: 0,
              top: 0,
              marginLeft: -28,
              marginTop: -40,
              zIndex: traj.isCuttingCard ? 2 : 1,
            }}
          >
            <div
              className={`rounded-xl ${
                traj.isCuttingCard
                  ? 'cutting-card-glow'
                  : 'ring-2 ring-[#F5B731]/90 shadow-[0_10px_22px_rgba(0,0,0,0.42)]'
              }`}
            >
              <PlayingCard card={traj.card} size="sm" />
            </div>
          </motion.div>
        ))}
    </div>
  );
};
