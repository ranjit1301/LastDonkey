import React from 'react';
import type { AvatarExpression } from './BotAvatar';
import type { ExpressionIntensity } from '../lib/facialExpressions';
import type { ReliefAnimationFrame } from '../lib/gameAnimations';

export interface CustomPhotoAnimationOverlayProps {
  expression: AvatarExpression;
  expressionIntensity: ExpressionIntensity;
  reliefFrame: ReliefAnimationFrame;
  isTauntActive: boolean;
  victory?: boolean;
  animated: boolean;
}

/**
 * Lightweight, perimeter-positioned SVG/CSS animation overlays for user-uploaded custom photos.
 * Preserves the player's actual uploaded face completely untouched (never morphs, warps, or covers
 * facial features) while mirroring built-in avatar timing and intensity across all game events.
 */
export const CustomPhotoAnimationOverlay: React.FC<CustomPhotoAnimationOverlayProps> = ({
  expression,
  expressionIntensity,
  reliefFrame,
  isTauntActive,
  victory = false,
  animated,
}) => {
  const isReliefActive =
    reliefFrame !== 'idle' && expression !== 'donkey' && expression !== 'happy';
  const intense = expressionIntensity >= 2;

  // Determine the single active perimeter effect (no idle animation in calm state).
  const activeMode:
    | 'none'
    | 'victory'
    | 'happy'
    | 'relief'
    | 'dizzy'
    | 'crying'
    | 'sad'
    | 'shocked'
    | 'annoyed' = victory
    ? 'victory'
    : expression === 'donkey'
      ? 'none' // Donkey ears + frame wobble are rendered by PlayerAvatar directly
      : isTauntActive
        ? 'none' // CUT! shake/pulse/badge are rendered by PlayerAvatar directly
        : isReliefActive
          ? 'relief'
          : expression === 'dizzy'
            ? 'dizzy'
            : expression === 'happy'
              ? 'happy'
              : expression === 'crying'
                ? 'crying'
                : expression === 'sad'
                  ? 'sad'
                  : expression === 'shocked'
                    ? 'shocked'
                    : expression === 'annoyed'
                      ? 'annoyed'
                      : 'none';

  if (activeMode === 'none') return null;

  return (
    <div
      aria-hidden="true"
      data-testid="custom-photo-animation-overlay"
      data-custom-anim-mode={activeMode}
      data-custom-anim-enabled={animated ? 'true' : 'false'}
      className="pointer-events-none absolute inset-0 z-[25] overflow-visible select-none"
    >
      {/* ANNOYED: Subtle anime anger cross-vein mark near top-right rim */}
      {activeMode === 'annoyed' && (
        <svg
          viewBox="0 0 24 24"
          className={`absolute -top-1.5 -right-1.5 w-4 h-4 drop-shadow-[0_1px_2px_rgba(0,0,0,0.45)] ${
            animated ? (intense ? 'custom-avatar-anger-pop-intense' : 'custom-avatar-anger-pop') : ''
          }`}
        >
          <path
            d="M4 10 C8 10 10 8 10 4 M14 4 C14 8 16 10 20 10 M20 14 C16 14 14 16 14 20 M10 20 C10 16 8 14 4 14"
            fill="none"
            stroke="#EF4444"
            strokeWidth={intense ? '3.1' : '2.6'}
            strokeLinecap="round"
          />
          <path
            d="M4 10 C8 10 10 8 10 4 M14 4 C14 8 16 10 20 10 M20 14 C16 14 14 16 14 20 M10 20 C10 16 8 14 4 14"
            fill="none"
            stroke="#FEF2F2"
            strokeWidth="0.9"
            strokeLinecap="round"
            opacity="0.7"
          />
        </svg>
      )}

      {/* SHOCKED: Exclamation bursts near top-right rim (pairs with avatar-shock-bounce) */}
      {activeMode === 'shocked' && (
        <svg
          viewBox="0 0 24 24"
          className={`absolute -top-2 -right-2 w-4.5 h-4.5 drop-shadow-[0_1px_3px_rgba(0,0,0,0.5)] ${
            animated ? 'custom-avatar-shock-mark' : ''
          }`}
        >
          <path
            d="M7 3 L8.2 14 M15 4 L14 14"
            stroke="#F59E0B"
            strokeWidth={intense ? '3.2' : '2.8'}
            strokeLinecap="round"
          />
          <circle cx="8.4" cy="18.6" r="1.7" fill="#F59E0B" />
          <circle cx="13.8" cy="18.6" r="1.7" fill="#F59E0B" />
        </svg>
      )}

      {/* SAD: Small blue teardrop & muted mood accent near outer lower rim */}
      {activeMode === 'sad' && (
        <svg
          viewBox="0 0 20 20"
          className={`absolute -bottom-0.5 -right-1 w-3.5 h-3.5 drop-shadow-[0_1px_2px_rgba(0,0,0,0.35)] ${
            animated ? 'custom-avatar-sad-drop' : ''
          }`}
        >
          <path
            d="M10 2 C14 8 16 11.5 16 13.5 A6 6 0 0 1 4 13.5 C4 11.5 6 8 10 2 Z"
            fill="#60A5FA"
            stroke="#1D4ED8"
            strokeWidth="1.4"
          />
          <circle cx="8.2" cy="12.5" r="1.3" fill="#EFF6FF" opacity="0.85" />
        </svg>
      )}

      {/* CRYING: Falling tear droplets flanking left & right outer edges (face stays untouched) */}
      {activeMode === 'crying' && (
        <>
          <svg
            viewBox="0 0 16 20"
            className={`absolute top-1/2 -left-1.5 w-3 h-3.5 drop-shadow-[0_1px_2px_rgba(0,0,0,0.35)] ${
              animated ? 'custom-avatar-tear-left' : ''
            }`}
          >
            <path
              d="M8 2 C12 7 13.5 10.5 13.5 12.8 A5.5 5.5 0 0 1 2.5 12.8 C2.5 10.5 4 7 8 2 Z"
              fill="#60A5FA"
              stroke="#1D4ED8"
              strokeWidth="1.3"
            />
          </svg>
          <svg
            viewBox="0 0 16 20"
            className={`absolute top-1/2 -right-1.5 w-3 h-3.5 drop-shadow-[0_1px_2px_rgba(0,0,0,0.35)] ${
              animated ? 'custom-avatar-tear-right' : ''
            }`}
          >
            <path
              d="M8 2 C12 7 13.5 10.5 13.5 12.8 A5.5 5.5 0 0 1 2.5 12.8 C2.5 10.5 4 7 8 2 Z"
              fill="#60A5FA"
              stroke="#1D4ED8"
              strokeWidth="1.3"
            />
          </svg>
        </>
      )}

      {/* SIGH OF RELIEF: Gentle exhale puff near side edge during exhale/smile frames */}
      {activeMode === 'relief' && (reliefFrame === 'exhale' || reliefFrame === 'smile') && (
        <svg
          viewBox="0 0 28 20"
          className={`absolute top-1/3 -right-3 w-5 h-3.5 drop-shadow-[0_1px_2px_rgba(0,0,0,0.28)] ${
            animated ? 'custom-avatar-relief-puff' : ''
          }`}
        >
          <path
            d="M2 12 Q9 11 14 7 C17 4.5 22 6 20.5 10 C24 11 22 16 17 15.5 Q10 15 2 13 Z"
            fill="#ECFDF5"
            fillOpacity="0.92"
            stroke="#10B981"
            strokeWidth="1.4"
            strokeLinejoin="round"
          />
        </svg>
      )}

      {/* HAPPY: Subtle golden smile sparkle accent near top-left edge (paired with ★ badge) */}
      {activeMode === 'happy' && (
        <svg
          viewBox="0 0 20 20"
          className={`absolute -bottom-1 -right-1 w-3.5 h-3.5 drop-shadow-[0_1px_2px_rgba(0,0,0,0.35)] ${
            animated ? 'custom-avatar-sparkle' : ''
          }`}
        >
          <path
            d="M10 1 L12.2 7.8 L19 10 L12.2 12.2 L10 19 L7.8 12.2 L1 10 L7.8 7.8 Z"
            fill="#FDE047"
            stroke="#A16207"
            strokeWidth="1"
          />
        </svg>
      )}

      {/* VICTORY: Celebration sparkle trio around the avatar frame */}
      {activeMode === 'victory' && (
        <>
          <svg
            viewBox="0 0 20 20"
            className={`absolute -top-2 -left-1.5 w-4 h-4 drop-shadow-[0_1px_3px_rgba(0,0,0,0.4)] ${
              animated ? 'custom-avatar-victory-sparkle-a' : ''
            }`}
          >
            <path
              d="M10 1 L12.4 7.6 L19 10 L12.4 12.4 L10 19 L7.6 12.4 L1 10 L7.6 7.6 Z"
              fill="#FDE047"
              stroke="#B45309"
              strokeWidth="1"
            />
          </svg>
          <svg
            viewBox="0 0 20 20"
            className={`absolute -top-2.5 right-0 w-3.5 h-3.5 drop-shadow-[0_1px_3px_rgba(0,0,0,0.4)] ${
              animated ? 'custom-avatar-victory-sparkle-b' : ''
            }`}
          >
            <path
              d="M10 1 L12.4 7.6 L19 10 L12.4 12.4 L10 19 L7.6 12.4 L1 10 L7.6 7.6 Z"
              fill="#34D399"
              stroke="#047857"
              strokeWidth="1"
            />
          </svg>
          <svg
            viewBox="0 0 20 20"
            className={`absolute -bottom-1.5 -right-2 w-3.5 h-3.5 drop-shadow-[0_1px_3px_rgba(0,0,0,0.4)] ${
              animated ? 'custom-avatar-victory-sparkle-a' : ''
            }`}
          >
            <path
              d="M10 1 L12.4 7.6 L19 10 L12.4 12.4 L10 19 L7.6 12.4 L1 10 L7.6 7.6 Z"
              fill="#FDE68A"
              stroke="#A16207"
              strokeWidth="1"
            />
          </svg>
        </>
      )}

      {/* DIZZY: Orbiting stars above the rim (pairs with avatar-dizzy-wobble) */}
      {activeMode === 'dizzy' && (
        <svg
          viewBox="0 0 44 16"
          className={`absolute -top-3 left-1/2 -translate-x-1/2 w-10 h-3.5 drop-shadow-[0_1px_2px_rgba(0,0,0,0.4)] ${
            animated ? 'custom-avatar-dizzy-stars' : ''
          }`}
        >
          <ellipse cx="22" cy="8" rx="18" ry="4.5" fill="none" stroke="#FDE047" strokeWidth="1" strokeDasharray="3 3" opacity="0.8" />
          <path d="M8 3 L9.4 6.6 L13 8 L9.4 9.4 L8 13 L6.6 9.4 L3 8 L6.6 6.6 Z" fill="#FDE047" stroke="#A16207" strokeWidth="0.8" />
          <path d="M36 3 L37.2 6.2 L40.4 7.4 L37.2 8.6 L36 11.8 L34.8 8.6 L31.6 7.4 L34.8 6.2 Z" fill="#FBBF24" stroke="#A16207" strokeWidth="0.8" />
          <circle cx="22" cy="3.5" r="2" fill="#FEF08A" />
        </svg>
      )}
    </div>
  );
};
