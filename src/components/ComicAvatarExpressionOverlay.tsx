import React, { useId } from 'react';
import type { ResolvedComicExpressionRender } from '../lib/comicAvatarExpressions';

interface ComicAvatarExpressionOverlayProps {
  resolved: ResolvedComicExpressionRender;
}

/**
 * Calibrated facial-expression overlay for all 24 standalone comic Superhero & Supervillain
 * portraits. Visibly transforms each character's actual facial emotions (eyebrows, eyes/visors,
 * tears, cheek flush, breath puffs, and mouth/jaw) across every gameplay emotion:
 * - Penalty tiers: annoyed (1 card), shocked (2), sad (3), crying (4+), donkey & dizzy
 * - Consecutive-fail streak intensities (1 -> 2 -> 3)
 * - Finished Safe (`happy`)
 * - 4-frame Sigh of Relief (`hold` -> `exhale` -> `smile` -> `settle`)
 *
 * Preserves each character's face identity, mask/visor, helmet, costume, and color palette.
 */
export const ComicAvatarExpressionOverlay: React.FC<
  ComicAvatarExpressionOverlayProps
> = ({ resolved }) => {
  const uid = useId();
  const {
    anchor,
    artworkMode,
    activePenalty,
    activeRelief,
    activeHappy,
    activeTaunt,
    effectiveIntensity,
  } = resolved;

  if (artworkMode === 'base') return null;

  const {
    id,
    faceMode,
    eyeStyle,
    skin,
    mouthPatchColor = skin,
    maskColor = skin,
    browColor,
    eyeColor,
    accentColor,
    lipColor,
    lx,
    rx,
    eyeY,
    browY,
    eyeRx,
    mx,
    my,
    mouthRx,
    mouthRy,
  } = anchor;

  const intense = effectiveIntensity >= 2;
  const meltdown = effectiveIntensity >= 3;
  const cheekY = (eyeY + my) / 2 + 1.5;

  const skinGradId = `comic-skin-${uid}`;
  const mouthGradId = `comic-mouth-${uid}`;
  const maskGradId = `comic-mask-${uid}`;
  const eyeGlowId = `comic-glow-${uid}`;

  const isDarkFace =
    faceMode === 'visor' ||
    faceMode === 't-visor' ||
    faceMode === 'void-portal' ||
    faceMode === 'hood-shadow';

  const hasExposedMouth =
    faceMode === 'open' || faceMode === 'upper-mask';

  const hasSkullJaw = faceMode === 'skull-mask';
  const hasRespirator = faceMode === 'respirator';
  const hasElectronicMouth =
    faceMode === 'visor' ||
    faceMode === 'void-portal' ||
    faceMode === 'hood-shadow';

  const outlineColor = isDarkFace ? '#090B10' : '#1E1612';
  const tearColor =
    faceMode === 't-visor' || faceMode === 'void-portal'
      ? '#FDE047'
      : faceMode === 'visor'
        ? '#38BDF8'
        : faceMode === 'hood-shadow'
          ? '#FCA5A5'
          : '#7DD3FC';

  const eyeFillColor =
    eyeStyle === 'glow' || isDarkFace ? eyeColor : '#FFFFFF';
  const pupilColor =
    eyeStyle === 'glow' || isDarkFace ? accentColor : '#1A1614';

  const browStrokeWidth = intense ? 2.5 : 2.0;

  return (
    <svg
      viewBox="0 0 100 100"
      aria-hidden="true"
      data-comic-expression-overlay={artworkMode}
      data-comic-avatar-id={id}
      data-comic-face-mode={faceMode}
      data-comic-penalty={activePenalty ?? 'none'}
      data-comic-relief={activeRelief ?? 'idle'}
      data-comic-happy={activeHappy ? 'true' : 'false'}
      data-comic-taunt={activeTaunt ?? 'none'}
      data-comic-intensity={effectiveIntensity}
      className="pointer-events-none absolute inset-0 w-full h-full select-none z-10"
    >
      <defs>
        <radialGradient id={skinGradId} cx="50%" cy="50%" r="50%">
          <stop offset="62%" stopColor={skin} stopOpacity="0.96" />
          <stop offset="100%" stopColor={skin} stopOpacity="0" />
        </radialGradient>
        <radialGradient id={mouthGradId} cx="50%" cy="50%" r="50%">
          <stop offset="65%" stopColor={mouthPatchColor} stopOpacity="0.97" />
          <stop offset="100%" stopColor={mouthPatchColor} stopOpacity="0" />
        </radialGradient>
        <radialGradient id={maskGradId} cx="50%" cy="50%" r="50%">
          <stop offset="64%" stopColor={maskColor} stopOpacity="0.94" />
          <stop offset="100%" stopColor={maskColor} stopOpacity="0" />
        </radialGradient>
        <filter id={eyeGlowId} x="-40%" y="-40%" width="180%" height="180%">
          <feGaussianBlur stdDeviation="1.15" result="blur" />
          <feMerge>
            <feMergeNode in="blur" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>

      {/* ================================================================= */}
      {/* 1. FEATHERED BLEND PATCHES (Replaces static neutral face cleanly) */}
      {/* ================================================================= */}
      {(faceMode === 'open' || faceMode === 'respirator') && (
        <>
          <ellipse
            cx={lx}
            cy={eyeY}
            rx={eyeRx * 1.42}
            ry={eyeRx * 1.15}
            fill={`url(#${skinGradId})`}
          />
          <ellipse
            cx={rx}
            cy={eyeY}
            rx={eyeRx * 1.42}
            ry={eyeRx * 1.15}
            fill={`url(#${skinGradId})`}
          />
          <ellipse
            cx={lx}
            cy={browY}
            rx={eyeRx * 1.45}
            ry={3.1}
            fill={`url(#${skinGradId})`}
          />
          <ellipse
            cx={rx}
            cy={browY}
            rx={eyeRx * 1.45}
            ry={3.1}
            fill={`url(#${skinGradId})`}
          />
        </>
      )}

      {(faceMode === 'upper-mask' ||
        faceMode === 'skull-mask' ||
        faceMode === 'hood-shadow' ||
        faceMode === 't-visor') && (
        <>
          <ellipse
            cx={lx}
            cy={eyeY}
            rx={eyeRx * 1.15}
            ry={eyeRx * 0.85}
            fill={`url(#${maskGradId})`}
          />
          <ellipse
            cx={rx}
            cy={eyeY}
            rx={eyeRx * 1.15}
            ry={eyeRx * 0.85}
            fill={`url(#${maskGradId})`}
          />
        </>
      )}

      {hasExposedMouth && (
        <ellipse
          cx={mx}
          cy={my}
          rx={mouthRx * 1.32}
          ry={mouthRy * 1.35}
          fill={`url(#${mouthGradId})`}
        />
      )}

      {hasSkullJaw && (
        <ellipse
          cx={mx}
          cy={my}
          rx={mouthRx * 1.18}
          ry={mouthRy * 1.05}
          fill={`url(#${skinGradId})`}
        />
      )}

      {/* ================================================================= */}
      {/* 2. EMOTIONAL CHEEK FLUSH / GLOW                                   */}
      {/* ================================================================= */}
      {!isDarkFace &&
        (activePenalty === 'crying' ||
          activePenalty === 'sad' ||
          (activePenalty === 'annoyed' && intense) ||
          activeHappy ||
          activeRelief === 'exhale' ||
          activeRelief === 'smile') && (
          <>
            <ellipse
              cx={lx - 2}
              cy={cheekY}
              rx={meltdown ? 6.2 : 4.6}
              ry={meltdown ? 3.5 : 2.6}
              fill={
                activePenalty === 'sad'
                  ? '#60A5FA'
                  : activeHappy || activeRelief
                    ? '#FB7185'
                    : '#EF4444'
              }
              opacity={
                activeHappy || activeRelief
                  ? 0.28
                  : meltdown
                    ? 0.45
                    : 0.32
              }
            />
            <ellipse
              cx={rx + 2}
              cy={cheekY}
              rx={meltdown ? 6.2 : 4.6}
              ry={meltdown ? 3.5 : 2.6}
              fill={
                activePenalty === 'sad'
                  ? '#60A5FA'
                  : activeHappy || activeRelief
                    ? '#FB7185'
                    : '#EF4444'
              }
              opacity={
                activeHappy || activeRelief
                  ? 0.28
                  : meltdown
                    ? 0.45
                    : 0.32
              }
            />
          </>
        )}

      {/* ================================================================= */}
      {/* 3. PENALTY EXPRESSIONS: ANNOYED (1 card)                          */}
      {/* ================================================================= */}
      {activePenalty === 'annoyed' && (
        <>
          {/* Furrowed downward V-brows */}
          <path
            d={`M${lx - eyeRx} ${browY - (intense ? 1.8 : 0.9)} L${lx + eyeRx * 0.9} ${browY + (intense ? 2.4 : 1.5)}`}
            fill="none"
            stroke={browColor}
            strokeWidth={browStrokeWidth}
            strokeLinecap="round"
            filter={isDarkFace ? `url(#${eyeGlowId})` : undefined}
          />
          <path
            d={`M${rx + eyeRx} ${browY - (intense ? 1.8 : 0.9)} L${rx - eyeRx * 0.9} ${browY + (intense ? 2.4 : 1.5)}`}
            fill="none"
            stroke={browColor}
            strokeWidth={browStrokeWidth}
            strokeLinecap="round"
            filter={isDarkFace ? `url(#${eyeGlowId})` : undefined}
          />

          {/* Narrowed glaring eyes / visor slits */}
          <g filter={eyeStyle === 'glow' || isDarkFace ? `url(#${eyeGlowId})` : undefined}>
            <path
              d={`M${lx - eyeRx * 0.9} ${eyeY - 0.8} L${lx + eyeRx * 0.85} ${eyeY + 0.6} Q${lx} ${eyeY + (intense ? 1.7 : 2.2)} ${lx - eyeRx * 0.9} ${eyeY - 0.8} Z`}
              fill={eyeFillColor}
              stroke={outlineColor}
              strokeWidth="1.2"
            />
            <path
              d={`M${rx + eyeRx * 0.9} ${eyeY - 0.8} L${rx - eyeRx * 0.85} ${eyeY + 0.6} Q${rx} ${eyeY + (intense ? 1.7 : 2.2)} ${rx + eyeRx * 0.9} ${eyeY - 0.8} Z`}
              fill={eyeFillColor}
              stroke={outlineColor}
              strokeWidth="1.2"
            />
            {eyeStyle === 'human' && (
              <>
                <circle cx={lx + 0.6} cy={eyeY + 0.6} r="1.35" fill={eyeColor} />
                <circle cx={rx - 0.6} cy={eyeY + 0.6} r="1.35" fill={eyeColor} />
                <circle cx={lx + 0.6} cy={eyeY + 0.6} r="0.65" fill="#111111" />
                <circle cx={rx - 0.6} cy={eyeY + 0.6} r="0.65" fill="#111111" />
              </>
            )}
          </g>

          {/* Tense scowl / clenched grimace mouth */}
          {hasExposedMouth && (
            intense ? (
              <g>
                <rect
                  x={mx - mouthRx * 0.78}
                  y={my - 1.9}
                  width={mouthRx * 1.56}
                  height="3.8"
                  rx="1.6"
                  fill="#F8FAFC"
                  stroke={outlineColor}
                  strokeWidth="1.3"
                />
                <line
                  x1={mx - mouthRx * 0.55}
                  y1={my}
                  x2={mx + mouthRx * 0.55}
                  y2={my}
                  stroke={outlineColor}
                  strokeWidth="0.9"
                />
              </g>
            ) : (
              <path
                d={`M${mx - mouthRx * 0.72} ${my + 0.9} Q${mx - 1} ${my - 1.4} ${mx + mouthRx * 0.78} ${my + 0.2}`}
                fill="none"
                stroke={lipColor ?? outlineColor}
                strokeWidth="2.1"
                strokeLinecap="round"
              />
            )
          )}

          {hasSkullJaw && (
            <path
              d={`M${mx - mouthRx * 0.8} ${my + 1.2} L${mx} ${my - 0.8} L${mx + mouthRx * 0.8} ${my + 1.2}`}
              fill="none"
              stroke="#0F172A"
              strokeWidth="2.2"
              strokeLinecap="round"
            />
          )}

          {hasElectronicMouth && (
            <path
              d={`M${mx - mouthRx * 0.7} ${my + 1.2} L${mx - 2} ${my - 0.6} L${mx + 2} ${my + 0.8} L${mx + mouthRx * 0.7} ${my - 0.9}`}
              fill="none"
              stroke={eyeColor}
              strokeWidth="1.8"
              strokeLinecap="round"
              filter={`url(#${eyeGlowId})`}
            />
          )}

          {(hasRespirator || faceMode === 't-visor') && (
            <>
              <path
                d={`M${mx - 11} ${my - 2} Q${mx - 16} ${my - 5} ${mx - 18} ${my - 9}`}
                fill="none"
                stroke={intense ? '#F97316' : accentColor}
                strokeWidth={intense ? '2.2' : '1.6'}
                strokeLinecap="round"
                opacity="0.82"
              />
              <path
                d={`M${mx + 11} ${my - 2} Q${mx + 16} ${my - 5} ${mx + 18} ${my - 9}`}
                fill="none"
                stroke={intense ? '#F97316' : accentColor}
                strokeWidth={intense ? '2.2' : '1.6'}
                strokeLinecap="round"
                opacity="0.82"
              />
            </>
          )}

          {/* Subtle anger vein mark at streak x2+ */}
          {intense && (
            <path
              d={`M${rx + 6.5} ${browY - 5} L${rx + 8.5} ${browY - 3} M${rx + 10.5} ${browY - 5} L${rx + 8.5} ${browY - 3} M${rx + 6.5} ${browY - 1} L${rx + 8.5} ${browY - 3}`}
              fill="none"
              stroke="#EF4444"
              strokeWidth="1.4"
              strokeLinecap="round"
            />
          )}
        </>
      )}

      {/* ================================================================= */}
      {/* 4. PENALTY EXPRESSIONS: SHOCKED (2 cards)                         */}
      {/* ================================================================= */}
      {activePenalty === 'shocked' && (
        <>
          {/* High startled arched eyebrows */}
          <path
            d={`M${lx - eyeRx} ${browY - 1} Q${lx} ${browY - (intense ? 5.2 : 3.8)} ${lx + eyeRx * 0.9} ${browY - 1.4}`}
            fill="none"
            stroke={browColor}
            strokeWidth={browStrokeWidth}
            strokeLinecap="round"
            filter={isDarkFace ? `url(#${eyeGlowId})` : undefined}
          />
          <path
            d={`M${rx - eyeRx * 0.9} ${browY - 1.4} Q${rx} ${browY - (intense ? 5.2 : 3.8)} ${rx + eyeRx} ${browY - 1}`}
            fill="none"
            stroke={browColor}
            strokeWidth={browStrokeWidth}
            strokeLinecap="round"
            filter={isDarkFace ? `url(#${eyeGlowId})` : undefined}
          />

          {/* Wide-open shocked eyes with tiny pinpoint pupils */}
          <g filter={eyeStyle === 'glow' || isDarkFace ? `url(#${eyeGlowId})` : undefined}>
            <ellipse
              cx={lx}
              cy={eyeY}
              rx={eyeRx * (intense ? 0.98 : 0.88)}
              ry={eyeRx * (intense ? 0.95 : 0.82)}
              fill={eyeFillColor}
              stroke={outlineColor}
              strokeWidth="1.4"
            />
            <ellipse
              cx={rx}
              cy={eyeY}
              rx={eyeRx * (intense ? 0.98 : 0.88)}
              ry={eyeRx * (intense ? 0.95 : 0.82)}
              fill={eyeFillColor}
              stroke={outlineColor}
              strokeWidth="1.4"
            />
            <circle
              cx={lx}
              cy={eyeY}
              r={intense ? 1.05 : 1.35}
              fill={eyeStyle === 'human' ? '#111111' : '#FFFFFF'}
            />
            <circle
              cx={rx}
              cy={eyeY}
              r={intense ? 1.05 : 1.35}
              fill={eyeStyle === 'human' ? '#111111' : '#FFFFFF'}
            />
          </g>

          {/* Wide open "O" gasp mouth */}
          {(hasExposedMouth || hasSkullJaw) && (
            <ellipse
              cx={mx}
              cy={my + 0.6}
              rx={mouthRx * (intense ? 0.62 : 0.5)}
              ry={mouthRy * (intense ? 1.25 : 1.02)}
              fill={hasSkullJaw ? '#0B1120' : '#4C1D24'}
              stroke={lipColor ?? outlineColor}
              strokeWidth="1.5"
            />
          )}

          {hasElectronicMouth && (
            <ellipse
              cx={mx}
              cy={my + 0.5}
              rx={mouthRx * 0.45}
              ry={mouthRy * 0.95}
              fill="none"
              stroke={eyeColor}
              strokeWidth="1.8"
              filter={`url(#${eyeGlowId})`}
            />
          )}

          {/* Startled temple sweat drop */}
          <path
            d={`M${rx + eyeRx + 3.5} ${browY - 2} C${rx + eyeRx + 6} ${browY + 2} ${rx + eyeRx + 5.6} ${browY + 5} ${rx + eyeRx + 3.5} ${browY + 5} C${rx + eyeRx + 1.4} ${browY + 5} ${rx + eyeRx + 1} ${browY + 2} ${rx + eyeRx + 3.5} ${browY - 2} Z`}
            fill="#7DD3FC"
            stroke="#0369A1"
            strokeWidth="0.9"
          />
        </>
      )}

      {/* ================================================================= */}
      {/* 5. PENALTY EXPRESSIONS: SAD / DISAPPOINTED (3 cards)              */}
      {/* ================================================================= */}
      {activePenalty === 'sad' && (
        <>
          {/* Worried upturned inner eyebrows */}
          <path
            d={`M${lx - eyeRx} ${browY + 1.8} Q${lx} ${browY - 0.5} ${lx + eyeRx * 0.85} ${browY - (intense ? 2.6 : 1.8)}`}
            fill="none"
            stroke={browColor}
            strokeWidth={browStrokeWidth}
            strokeLinecap="round"
            filter={isDarkFace ? `url(#${eyeGlowId})` : undefined}
          />
          <path
            d={`M${rx + eyeRx} ${browY + 1.8} Q${rx} ${browY - 0.5} ${rx - eyeRx * 0.85} ${browY - (intense ? 2.6 : 1.8)}`}
            fill="none"
            stroke={browColor}
            strokeWidth={browStrokeWidth}
            strokeLinecap="round"
            filter={isDarkFace ? `url(#${eyeGlowId})` : undefined}
          />

          {/* Drooping glassy eyes with pooling tears */}
          <g filter={eyeStyle === 'glow' || isDarkFace ? `url(#${eyeGlowId})` : undefined}>
            <ellipse
              cx={lx}
              cy={eyeY + 0.6}
              rx={eyeRx * 0.88}
              ry={eyeRx * 0.62}
              fill={eyeFillColor}
              stroke={outlineColor}
              strokeWidth="1.2"
            />
            <ellipse
              cx={rx}
              cy={eyeY + 0.6}
              rx={eyeRx * 0.88}
              ry={eyeRx * 0.62}
              fill={eyeFillColor}
              stroke={outlineColor}
              strokeWidth="1.2"
            />
            {/* Drooping outer upper eyelids */}
            <path
              d={`M${lx - eyeRx} ${eyeY + 0.4} L${lx + eyeRx * 0.85} ${eyeY - 1.5}`}
              stroke={outlineColor}
              strokeWidth="1.9"
              strokeLinecap="round"
            />
            <path
              d={`M${rx + eyeRx} ${eyeY + 0.4} L${rx - eyeRx * 0.85} ${eyeY - 1.5}`}
              stroke={outlineColor}
              strokeWidth="1.9"
              strokeLinecap="round"
            />
            {eyeStyle === 'human' && (
              <>
                <circle cx={lx} cy={eyeY + 1.1} r="1.45" fill={eyeColor} />
                <circle cx={rx} cy={eyeY + 1.1} r="1.45" fill={eyeColor} />
              </>
            )}
            {/* Glistening tear gloss */}
            <circle cx={lx - 1.3} cy={eyeY + 1.7} r="1.05" fill={tearColor} />
            <circle cx={rx + 1.3} cy={eyeY + 1.7} r="1.05" fill={tearColor} />
          </g>

          {/* Single falling teardrop(s) */}
          <path
            d={`M${lx - 2} ${eyeY + 3.2} C${lx - 3.6} ${eyeY + 6.2} ${lx - 3.2} ${eyeY + 8.5} ${lx - 2} ${eyeY + 8.5} C${lx - 0.8} ${eyeY + 8.5} ${lx - 0.4} ${eyeY + 6.2} ${lx - 2} ${eyeY + 3.2} Z`}
            fill={tearColor}
            opacity="0.92"
          />
          {intense && (
            <path
              d={`M${rx + 2} ${eyeY + 3.2} C${rx + 0.4} ${eyeY + 6.2} ${rx + 0.8} ${eyeY + 8.5} ${rx + 2} ${eyeY + 8.5} C${rx + 3.2} ${eyeY + 8.5} ${rx + 3.6} ${eyeY + 6.2} ${rx + 2} ${eyeY + 3.2} Z`}
              fill={tearColor}
              opacity="0.92"
            />
          )}

          {/* Trembling sad frown */}
          {(hasExposedMouth || hasSkullJaw) && (
            <path
              d={`M${mx - mouthRx * 0.72} ${my + 2.2} Q${mx} ${my - (intense ? 2.6 : 1.6)} ${mx + mouthRx * 0.72} ${my + 2.2}`}
              fill="none"
              stroke={lipColor ?? outlineColor}
              strokeWidth="2.1"
              strokeLinecap="round"
            />
          )}

          {hasElectronicMouth && (
            <path
              d={`M${mx - mouthRx * 0.65} ${my + 2.2} Q${mx} ${my - 1.6} ${mx + mouthRx * 0.65} ${my + 2.2}`}
              fill="none"
              stroke={eyeColor}
              strokeWidth="1.8"
              strokeLinecap="round"
              filter={`url(#${eyeGlowId})`}
            />
          )}
        </>
      )}

      {/* ================================================================= */}
      {/* 6. PENALTY EXPRESSIONS: CRYING / DEVASTATED / DONKEY (4+ cards)   */}
      {/* ================================================================= */}
      {activePenalty === 'crying' && (
        <>
          {/* Steep anguish eyebrows */}
          <path
            d={`M${lx - eyeRx} ${browY + 2.2} L${lx + eyeRx * 0.8} ${browY - (meltdown ? 3.2 : 2.2)}`}
            fill="none"
            stroke={browColor}
            strokeWidth={browStrokeWidth + 0.3}
            strokeLinecap="round"
            filter={isDarkFace ? `url(#${eyeGlowId})` : undefined}
          />
          <path
            d={`M${rx + eyeRx} ${browY + 2.2} L${rx - eyeRx * 0.8} ${browY - (meltdown ? 3.2 : 2.2)}`}
            fill="none"
            stroke={browColor}
            strokeWidth={browStrokeWidth + 0.3}
            strokeLinecap="round"
            filter={isDarkFace ? `url(#${eyeGlowId})` : undefined}
          />

          {/* Pouring tear waterfalls down both cheeks */}
          <path
            d={`M${lx - 2.6} ${eyeY + 2} Q${lx - 4.2} ${cheekY + 4} ${lx - 3.6} ${my + 5} L${lx - 0.4} ${my + 5} Q${lx - 0.8} ${cheekY + 3} ${lx + 0.4} ${eyeY + 2} Z`}
            fill={tearColor}
            opacity={meltdown ? 0.88 : 0.74}
          />
          <path
            d={`M${rx + 2.6} ${eyeY + 2} Q${rx + 4.2} ${cheekY + 4} ${rx + 3.6} ${my + 5} L${rx + 0.4} ${my + 5} Q${rx + 0.8} ${cheekY + 3} ${rx - 0.4} ${eyeY + 2} Z`}
            fill={tearColor}
            opacity={meltdown ? 0.88 : 0.74}
          />

          {/* Tightly squeezed-shut > < crying eyes */}
          <g filter={isDarkFace ? `url(#${eyeGlowId})` : undefined}>
            <path
              d={`M${lx - eyeRx * 0.82} ${eyeY - 2.2} L${lx + eyeRx * 0.55} ${eyeY + 0.2} L${lx - eyeRx * 0.82} ${eyeY + 2.4}`}
              fill="none"
              stroke={isDarkFace ? eyeColor : outlineColor}
              strokeWidth="2.3"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d={`M${rx + eyeRx * 0.82} ${eyeY - 2.2} L${rx - eyeRx * 0.55} ${eyeY + 0.2} L${rx + eyeRx * 0.82} ${eyeY + 2.4}`}
              fill="none"
              stroke={isDarkFace ? eyeColor : outlineColor}
              strokeWidth="2.3"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </g>

          {/* Wide trembling wailing mouth */}
          {(hasExposedMouth || hasSkullJaw) && (
            <g>
              <path
                d={`M${mx - mouthRx * 0.85} ${my + 2.6} Q${mx} ${my - (meltdown ? 4.4 : 3.2)} ${mx + mouthRx * 0.85} ${my + 2.6} Q${mx} ${my + (meltdown ? 5.6 : 4.2)} ${mx - mouthRx * 0.85} ${my + 2.6} Z`}
                fill={hasSkullJaw ? '#0B1120' : '#4C1D24'}
                stroke={lipColor ?? outlineColor}
                strokeWidth="1.4"
              />
              {!hasSkullJaw && (
                <ellipse
                  cx={mx}
                  cy={my + 2.8}
                  rx={mouthRx * 0.42}
                  ry="1.5"
                  fill="#F87171"
                />
              )}
            </g>
          )}

          {hasElectronicMouth && (
            <path
              d={`M${mx - mouthRx * 0.75} ${my + 2.4} Q${mx - 2.4} ${my - 1.8} ${mx} ${my + 1.6} Q${mx + 2.4} ${my - 1.8} ${mx + mouthRx * 0.75} ${my + 2.4}`}
              fill="none"
              stroke={eyeColor}
              strokeWidth="2.0"
              strokeLinecap="round"
              filter={`url(#${eyeGlowId})`}
            />
          )}
        </>
      )}

      {/* ================================================================= */}
      {/* 7. FINISHED SAFE: HAPPY / TRIUMPHANT                              */}
      {/* ================================================================= */}
      {activeHappy && (
        <>
          {/* Relaxed lifted happy brows */}
          <path
            d={`M${lx - eyeRx * 0.9} ${browY - 0.8} Q${lx} ${browY - 3.2} ${lx + eyeRx * 0.85} ${browY - 1.2}`}
            fill="none"
            stroke={browColor}
            strokeWidth="1.9"
            strokeLinecap="round"
            filter={isDarkFace ? `url(#${eyeGlowId})` : undefined}
          />
          <path
            d={`M${rx - eyeRx * 0.85} ${browY - 1.2} Q${rx} ${browY - 3.2} ${rx + eyeRx * 0.9} ${browY - 0.8}`}
            fill="none"
            stroke={browColor}
            strokeWidth="1.9"
            strokeLinecap="round"
            filter={isDarkFace ? `url(#${eyeGlowId})` : undefined}
          />

          {/* Joyful smiling crescent ^ ^ eyes / glowing visor arcs */}
          <g filter={eyeStyle === 'glow' || isDarkFace ? `url(#${eyeGlowId})` : undefined}>
            <path
              d={`M${lx - eyeRx * 0.85} ${eyeY + 1.2} Q${lx} ${eyeY - 3.2} ${lx + eyeRx * 0.85} ${eyeY + 1.2}`}
              fill="none"
              stroke={isDarkFace || eyeStyle === 'glow' ? eyeColor : outlineColor}
              strokeWidth="2.4"
              strokeLinecap="round"
            />
            <path
              d={`M${rx - eyeRx * 0.85} ${eyeY + 1.2} Q${rx} ${eyeY - 3.2} ${rx + eyeRx * 0.85} ${eyeY + 1.2}`}
              fill="none"
              stroke={isDarkFace || eyeStyle === 'glow' ? eyeColor : outlineColor}
              strokeWidth="2.4"
              strokeLinecap="round"
            />
          </g>

          {/* Big beaming triumphant smile */}
          {hasExposedMouth && (
            <path
              d={`M${mx - mouthRx * 0.82} ${my - 0.8} Q${mx} ${my + mouthRy * 1.45} ${mx + mouthRx * 0.82} ${my - 0.8} Z`}
              fill="#FFFFFF"
              stroke={lipColor ?? outlineColor}
              strokeWidth="1.4"
              strokeLinejoin="round"
            />
          )}

          {hasSkullJaw && (
            <path
              d={`M${mx - mouthRx * 0.85} ${my - 0.6} Q${mx} ${my + 4.2} ${mx + mouthRx * 0.85} ${my - 0.6}`}
              fill="none"
              stroke={eyeColor}
              strokeWidth="2.2"
              strokeLinecap="round"
              filter={`url(#${eyeGlowId})`}
            />
          )}

          {hasElectronicMouth && (
            <path
              d={`M${mx - mouthRx * 0.78} ${my - 0.6} Q${mx} ${my + 4.4} ${mx + mouthRx * 0.78} ${my - 0.6}`}
              fill="none"
              stroke={eyeColor}
              strokeWidth="2.2"
              strokeLinecap="round"
              filter={`url(#${eyeGlowId})`}
            />
          )}

          {hasRespirator && (
            <circle
              cx={mx}
              cy={my + 1}
              r="3.2"
              fill={eyeColor}
              opacity="0.55"
              filter={`url(#${eyeGlowId})`}
            />
          )}
        </>
      )}

      {/* ================================================================= */}
      {/* 8. SIGH OF RELIEF: 4-FRAME SEQUENCE (hold -> exhale -> smile -> settle) */}
      {/* ================================================================= */}
      {activeRelief === 'hold' && (
        <>
          {/* Raised tense anticipation brows */}
          <path
            d={`M${lx - eyeRx * 0.9} ${browY - 0.6} Q${lx} ${browY - 3.0} ${lx + eyeRx * 0.85} ${browY - 0.8}`}
            fill="none"
            stroke={browColor}
            strokeWidth="2.0"
            strokeLinecap="round"
            filter={isDarkFace ? `url(#${eyeGlowId})` : undefined}
          />
          <path
            d={`M${rx - eyeRx * 0.85} ${browY - 0.8} Q${rx} ${browY - 3.0} ${rx + eyeRx * 0.9} ${browY - 0.6}`}
            fill="none"
            stroke={browColor}
            strokeWidth="2.0"
            strokeLinecap="round"
            filter={isDarkFace ? `url(#${eyeGlowId})` : undefined}
          />
          {/* Focused wide inhale eyes */}
          <g filter={eyeStyle === 'glow' || isDarkFace ? `url(#${eyeGlowId})` : undefined}>
            <ellipse
              cx={lx}
              cy={eyeY}
              rx={eyeRx * 0.82}
              ry={eyeRx * 0.68}
              fill={eyeFillColor}
              stroke={outlineColor}
              strokeWidth="1.2"
            />
            <ellipse
              cx={rx}
              cy={eyeY}
              rx={eyeRx * 0.82}
              ry={eyeRx * 0.68}
              fill={eyeFillColor}
              stroke={outlineColor}
              strokeWidth="1.2"
            />
            <circle cx={lx} cy={eyeY} r="1.4" fill={pupilColor} />
            <circle cx={rx} cy={eyeY} r="1.4" fill={pupilColor} />
          </g>
          {/* Tight pursed inhale lips */}
          {hasExposedMouth && (
            <path
              d={`M${mx - mouthRx * 0.52} ${my} Q${mx} ${my - 1.2} ${mx + mouthRx * 0.52} ${my}`}
              fill="none"
              stroke={lipColor ?? outlineColor}
              strokeWidth="2.0"
              strokeLinecap="round"
            />
          )}
          {hasElectronicMouth && (
            <line
              x1={mx - mouthRx * 0.5}
              y1={my}
              x2={mx + mouthRx * 0.5}
              y2={my}
              stroke={eyeColor}
              strokeWidth="1.8"
              strokeLinecap="round"
              filter={`url(#${eyeGlowId})`}
            />
          )}
        </>
      )}

      {activeRelief === 'exhale' && (
        <>
          {/* Soft relaxed brows */}
          <path
            d={`M${lx - eyeRx * 0.85} ${browY + 0.2} Q${lx} ${browY - 1.6} ${lx + eyeRx * 0.85} ${browY + 0.2}`}
            fill="none"
            stroke={browColor}
            strokeWidth="1.8"
            strokeLinecap="round"
            filter={isDarkFace ? `url(#${eyeGlowId})` : undefined}
          />
          <path
            d={`M${rx - eyeRx * 0.85} ${browY + 0.2} Q${rx} ${browY - 1.6} ${rx + eyeRx * 0.85} ${browY + 0.2}`}
            fill="none"
            stroke={browColor}
            strokeWidth="1.8"
            strokeLinecap="round"
            filter={isDarkFace ? `url(#${eyeGlowId})` : undefined}
          />
          {/* Peacefully closed downward-arc sigh eyes */}
          <g filter={isDarkFace ? `url(#${eyeGlowId})` : undefined}>
            <path
              d={`M${lx - eyeRx * 0.85} ${eyeY - 0.5} Q${lx} ${eyeY + 2.8} ${lx + eyeRx * 0.85} ${eyeY - 0.5}`}
              fill="none"
              stroke={isDarkFace ? eyeColor : outlineColor}
              strokeWidth="2.3"
              strokeLinecap="round"
            />
            <path
              d={`M${rx - eyeRx * 0.85} ${eyeY - 0.5} Q${rx} ${eyeY + 2.8} ${rx + eyeRx * 0.85} ${eyeY - 0.5}`}
              fill="none"
              stroke={isDarkFace ? eyeColor : outlineColor}
              strokeWidth="2.3"
              strokeLinecap="round"
            />
          </g>
          {/* Small "phew" exhale O-mouth */}
          {hasExposedMouth && (
            <ellipse
              cx={mx}
              cy={my + 0.5}
              rx={mouthRx * 0.34}
              ry={mouthRy * 0.65}
              fill="#6B212A"
              stroke={lipColor ?? outlineColor}
              strokeWidth="1.3"
            />
          )}
          {/* Soft visible relief exhale breath puff */}
          <path
            d={`M${mx + mouthRx * 0.6} ${my + 1.2} Q${mx + mouthRx * 1.4} ${my - 0.6} ${mx + mouthRx * 2.0} ${my - 2.8}`}
            fill="none"
            stroke="#D1FAE5"
            strokeWidth="1.8"
            strokeLinecap="round"
            opacity="0.85"
          />
          <circle
            cx={mx + mouthRx * 1.85}
            cy={my - 1.2}
            r="2.1"
            fill="#ECFDF5"
            opacity="0.6"
          />
        </>
      )}

      {activeRelief === 'smile' && (
        <>
          {/* Warm lifted relieved brows */}
          <path
            d={`M${lx - eyeRx * 0.85} ${browY - 0.5} Q${lx} ${browY - 2.6} ${lx + eyeRx * 0.85} ${browY - 0.8}`}
            fill="none"
            stroke={browColor}
            strokeWidth="1.8"
            strokeLinecap="round"
            filter={isDarkFace ? `url(#${eyeGlowId})` : undefined}
          />
          <path
            d={`M${rx - eyeRx * 0.85} ${browY - 0.8} Q${rx} ${browY - 2.6} ${rx + eyeRx * 0.85} ${browY - 0.5}`}
            fill="none"
            stroke={browColor}
            strokeWidth="1.8"
            strokeLinecap="round"
            filter={isDarkFace ? `url(#${eyeGlowId})` : undefined}
          />
          {/* Warm happy-arc relieved eyes */}
          <g filter={eyeStyle === 'glow' || isDarkFace ? `url(#${eyeGlowId})` : undefined}>
            <path
              d={`M${lx - eyeRx * 0.82} ${eyeY + 0.9} Q${lx} ${eyeY - 2.6} ${lx + eyeRx * 0.82} ${eyeY + 0.9}`}
              fill="none"
              stroke={isDarkFace || eyeStyle === 'glow' ? eyeColor : outlineColor}
              strokeWidth="2.3"
              strokeLinecap="round"
            />
            <path
              d={`M${rx - eyeRx * 0.82} ${eyeY + 0.9} Q${rx} ${eyeY - 2.6} ${rx + eyeRx * 0.82} ${eyeY + 0.9}`}
              fill="none"
              stroke={isDarkFace || eyeStyle === 'glow' ? eyeColor : outlineColor}
              strokeWidth="2.3"
              strokeLinecap="round"
            />
          </g>
          {/* Warm relieved smile */}
          {(hasExposedMouth || hasSkullJaw) && (
            <path
              d={`M${mx - mouthRx * 0.78} ${my - 0.6} Q${mx} ${my + mouthRy * 1.15} ${mx + mouthRx * 0.78} ${my - 0.6}`}
              fill="none"
              stroke={hasSkullJaw ? eyeColor : (lipColor ?? outlineColor)}
              strokeWidth="2.2"
              strokeLinecap="round"
            />
          )}
          {hasElectronicMouth && (
            <path
              d={`M${mx - mouthRx * 0.72} ${my - 0.4} Q${mx} ${my + 3.4} ${mx + mouthRx * 0.72} ${my - 0.4}`}
              fill="none"
              stroke={eyeColor}
              strokeWidth="2.0"
              strokeLinecap="round"
              filter={`url(#${eyeGlowId})`}
            />
          )}
        </>
      )}

      {activeRelief === 'settle' && (
        <>
          {/* Composed settling gentle smile */}
          {(hasExposedMouth || hasSkullJaw) && (
            <path
              d={`M${mx - mouthRx * 0.62} ${my} Q${mx} ${my + mouthRy * 0.65} ${mx + mouthRx * 0.62} ${my}`}
              fill="none"
              stroke={hasSkullJaw ? eyeColor : (lipColor ?? outlineColor)}
              strokeWidth="1.9"
              strokeLinecap="round"
              opacity="0.85"
            />
          )}
          {hasElectronicMouth && (
            <path
              d={`M${mx - mouthRx * 0.55} ${my} Q${mx} ${my + 1.8} ${mx + mouthRx * 0.55} ${my}`}
              fill="none"
              stroke={eyeColor}
              strokeWidth="1.7"
              strokeLinecap="round"
              opacity="0.8"
              filter={`url(#${eyeGlowId})`}
            />
          )}
        </>
      )}

      {/* ================================================================= */}
      {/* 9. RANG VAPAS CUTTER TAUNTS (4 randomized playful expressions)    */}
      {/* ================================================================= */}
      {activeTaunt === 'smirk_tease' && (
        <>
          {/* One cocky high arched brow + one sly lowered brow ("How was that?") */}
          <path
            d={`M${lx - eyeRx * 0.9} ${browY - 0.2} Q${lx} ${browY - 4.4} ${lx + eyeRx * 0.85} ${browY - 1.2}`}
            fill="none"
            stroke={browColor}
            strokeWidth="2.1"
            strokeLinecap="round"
            filter={isDarkFace ? `url(#${eyeGlowId})` : undefined}
          />
          <path
            d={`M${rx - eyeRx * 0.85} ${browY + 1.2} L${rx + eyeRx * 0.9} ${browY - 0.8}`}
            fill="none"
            stroke={browColor}
            strokeWidth="2.1"
            strokeLinecap="round"
            filter={isDarkFace ? `url(#${eyeGlowId})` : undefined}
          />
          {/* Left mischievous side-glancing eye + right cheeky wink */}
          <g filter={eyeStyle === 'glow' || isDarkFace ? `url(#${eyeGlowId})` : undefined}>
            <ellipse
              cx={lx}
              cy={eyeY}
              rx={eyeRx * 0.86}
              ry={eyeRx * 0.64}
              fill={eyeFillColor}
              stroke={outlineColor}
              strokeWidth="1.2"
            />
            {eyeStyle === 'human' && (
              <>
                <circle cx={lx + 1.4} cy={eyeY} r="1.45" fill={eyeColor} />
                <circle cx={lx + 1.4} cy={eyeY} r="0.7" fill="#111111" />
              </>
            )}
            <path
              d={`M${rx - eyeRx * 0.82} ${eyeY + 0.8} Q${rx} ${eyeY - 2.6} ${rx + eyeRx * 0.82} ${eyeY + 0.6}`}
              fill="none"
              stroke={isDarkFace || eyeStyle === 'glow' ? eyeColor : outlineColor}
              strokeWidth="2.4"
              strokeLinecap="round"
            />
          </g>
          {/* Asymmetric sly smirk */}
          {hasExposedMouth && (
            <path
              d={`M${mx - mouthRx * 0.65} ${my + 0.8} Q${mx + mouthRx * 0.15} ${my + 2.6} ${mx + mouthRx * 0.9} ${my - 2.4}`}
              fill="none"
              stroke={lipColor ?? outlineColor}
              strokeWidth="2.3"
              strokeLinecap="round"
            />
          )}
          {(hasSkullJaw || hasElectronicMouth) && (
            <path
              d={`M${mx - mouthRx * 0.65} ${my + 0.8} Q${mx + mouthRx * 0.15} ${my + 2.4} ${mx + mouthRx * 0.88} ${my - 2.2}`}
              fill="none"
              stroke={eyeColor}
              strokeWidth="2.1"
              strokeLinecap="round"
              filter={`url(#${eyeGlowId})`}
            />
          )}
        </>
      )}

      {activeTaunt === 'victory_boast' && (
        <>
          {/* Proud lifted celebratory brows ("I did it!") */}
          <path
            d={`M${lx - eyeRx * 0.9} ${browY - 1.2} Q${lx} ${browY - 4.2} ${lx + eyeRx * 0.85} ${browY - 1.6}`}
            fill="none"
            stroke={browColor}
            strokeWidth="2.0"
            strokeLinecap="round"
            filter={isDarkFace ? `url(#${eyeGlowId})` : undefined}
          />
          <path
            d={`M${rx - eyeRx * 0.85} ${browY - 1.6} Q${rx} ${browY - 4.2} ${rx + eyeRx * 0.9} ${browY - 1.2}`}
            fill="none"
            stroke={browColor}
            strokeWidth="2.0"
            strokeLinecap="round"
            filter={isDarkFace ? `url(#${eyeGlowId})` : undefined}
          />
          {/* Gleaming triumphant star-sparkle eyes */}
          <g filter={eyeStyle === 'glow' || isDarkFace ? `url(#${eyeGlowId})` : undefined}>
            <path
              d={`M${lx - eyeRx * 0.88} ${eyeY + 1.0} Q${lx} ${eyeY - 3.6} ${lx + eyeRx * 0.88} ${eyeY + 1.0}`}
              fill="none"
              stroke={isDarkFace || eyeStyle === 'glow' ? eyeColor : outlineColor}
              strokeWidth="2.5"
              strokeLinecap="round"
            />
            <path
              d={`M${rx - eyeRx * 0.88} ${eyeY + 1.0} Q${rx} ${eyeY - 3.6} ${rx + eyeRx * 0.88} ${eyeY + 1.0}`}
              fill="none"
              stroke={isDarkFace || eyeStyle === 'glow' ? eyeColor : outlineColor}
              strokeWidth="2.5"
              strokeLinecap="round"
            />
            {/* Victory glint star near temple */}
            <path
              d={`M${rx + eyeRx + 2.8} ${browY - 3.2} L${rx + eyeRx + 3.6} ${browY - 1.2} L${rx + eyeRx + 5.6} ${browY - 0.4} L${rx + eyeRx + 3.6} ${browY + 0.4} L${rx + eyeRx + 2.8} ${browY + 2.4} L${rx + eyeRx + 2.0} ${browY + 0.4} L${rx + eyeRx} ${browY - 0.4} L${rx + eyeRx + 2.0} ${browY - 1.2} Z`}
              fill="#FDE047"
            />
          </g>
          {/* Wide beaming boastful grin */}
          {hasExposedMouth && (
            <path
              d={`M${mx - mouthRx * 0.92} ${my - 1.2} Q${mx} ${my + mouthRy * 1.75} ${mx + mouthRx * 0.92} ${my - 1.2} Z`}
              fill="#FFFFFF"
              stroke={lipColor ?? outlineColor}
              strokeWidth="1.5"
              strokeLinejoin="round"
            />
          )}
          {(hasSkullJaw || hasElectronicMouth) && (
            <path
              d={`M${mx - mouthRx * 0.88} ${my - 1.0} Q${mx} ${my + 5.0} ${mx + mouthRx * 0.88} ${my - 1.0}`}
              fill="none"
              stroke={eyeColor}
              strokeWidth="2.4"
              strokeLinecap="round"
              filter={`url(#${eyeGlowId})`}
            />
          )}
        </>
      )}

      {activeTaunt === 'revenge_grin' && (
        <>
          {/* Dramatic mischievous V-brows ("Revenge da!") */}
          <path
            d={`M${lx - eyeRx} ${browY - 2.4} L${lx + eyeRx * 0.9} ${browY + 2.0}`}
            fill="none"
            stroke={browColor}
            strokeWidth="2.4"
            strokeLinecap="round"
            filter={isDarkFace ? `url(#${eyeGlowId})` : undefined}
          />
          <path
            d={`M${rx + eyeRx} ${browY - 2.4} L${rx - eyeRx * 0.9} ${browY + 2.0}`}
            fill="none"
            stroke={browColor}
            strokeWidth="2.4"
            strokeLinecap="round"
            filter={isDarkFace ? `url(#${eyeGlowId})` : undefined}
          />
          {/* Sharp mischievous glowing eyes */}
          <g filter={eyeStyle === 'glow' || isDarkFace ? `url(#${eyeGlowId})` : undefined}>
            <path
              d={`M${lx - eyeRx * 0.9} ${eyeY - 1.2} L${lx + eyeRx * 0.9} ${eyeY + 0.6} Q${lx} ${eyeY + 2.6} ${lx - eyeRx * 0.9} ${eyeY - 1.2} Z`}
              fill={eyeFillColor}
              stroke={outlineColor}
              strokeWidth="1.2"
            />
            <path
              d={`M${rx + eyeRx * 0.9} ${eyeY - 1.2} L${rx - eyeRx * 0.9} ${eyeY + 0.6} Q${rx} ${eyeY + 2.6} ${rx + eyeRx * 0.9} ${eyeY - 1.2} Z`}
              fill={eyeFillColor}
              stroke={outlineColor}
              strokeWidth="1.2"
            />
            {eyeStyle === 'human' && (
              <>
                <circle cx={lx + 0.8} cy={eyeY + 0.5} r="1.4" fill={eyeColor} />
                <circle cx={rx - 0.8} cy={eyeY + 0.5} r="1.4" fill={eyeColor} />
              </>
            )}
          </g>
          {/* Wide cheeky toothy revenge grin */}
          {hasExposedMouth && (
            <g>
              <path
                d={`M${mx - mouthRx * 0.95} ${my - 1.5} Q${mx} ${my + mouthRy * 1.65} ${mx + mouthRx * 0.95} ${my - 1.5} Q${mx} ${my + 0.8} ${mx - mouthRx * 0.95} ${my - 1.5} Z`}
                fill="#FFFFFF"
                stroke={outlineColor}
                strokeWidth="1.5"
                strokeLinejoin="round"
              />
              <line
                x1={mx}
                y1={my - 0.2}
                x2={mx}
                y2={my + mouthRy * 0.9}
                stroke={outlineColor}
                strokeWidth="0.9"
              />
            </g>
          )}
          {(hasSkullJaw || hasElectronicMouth) && (
            <path
              d={`M${mx - mouthRx * 0.9} ${my - 1.4} Q${mx} ${my + 4.8} ${mx + mouthRx * 0.9} ${my - 1.4}`}
              fill="none"
              stroke={accentColor}
              strokeWidth="2.4"
              strokeLinecap="round"
              filter={`url(#${eyeGlowId})`}
            />
          )}
        </>
      )}

      {activeTaunt === 'evil_laugh' && (
        <>
          {/* Playful tilted cackling brows ("Mwahahaha!") */}
          <path
            d={`M${lx - eyeRx} ${browY - 2.2} Q${lx} ${browY - 3.6} ${lx + eyeRx * 0.85} ${browY + 1.2}`}
            fill="none"
            stroke={browColor}
            strokeWidth="2.3"
            strokeLinecap="round"
            filter={isDarkFace ? `url(#${eyeGlowId})` : undefined}
          />
          <path
            d={`M${rx + eyeRx} ${browY - 2.2} Q${rx} ${browY - 3.6} ${rx - eyeRx * 0.85} ${browY + 1.2}`}
            fill="none"
            stroke={browColor}
            strokeWidth="2.3"
            strokeLinecap="round"
            filter={isDarkFace ? `url(#${eyeGlowId})` : undefined}
          />
          {/* Tightly laughing squinted-up eyes */}
          <g filter={eyeStyle === 'glow' || isDarkFace ? `url(#${eyeGlowId})` : undefined}>
            <path
              d={`M${lx - eyeRx * 0.82} ${eyeY + 1.4} Q${lx} ${eyeY - 3.4} ${lx + eyeRx * 0.82} ${eyeY + 1.6}`}
              fill="none"
              stroke={isDarkFace || eyeStyle === 'glow' ? eyeColor : outlineColor}
              strokeWidth="2.6"
              strokeLinecap="round"
            />
            <path
              d={`M${rx - eyeRx * 0.82} ${eyeY + 1.6} Q${rx} ${eyeY - 3.4} ${rx + eyeRx * 0.82} ${eyeY + 1.4}`}
              fill="none"
              stroke={isDarkFace || eyeStyle === 'glow' ? eyeColor : outlineColor}
              strokeWidth="2.6"
              strokeLinecap="round"
            />
          </g>
          {/* Wide open roaring cackle mouth */}
          {(hasExposedMouth || hasSkullJaw) && (
            <g>
              <path
                d={`M${mx - mouthRx * 0.92} ${my - 1.6} Q${mx} ${my - 0.2} ${mx + mouthRx * 0.92} ${my - 1.6} Q${mx} ${my + mouthRy * 2.1} ${mx - mouthRx * 0.92} ${my - 1.6} Z`}
                fill={hasSkullJaw ? '#0B1120' : '#4C1D24'}
                stroke={lipColor ?? outlineColor}
                strokeWidth="1.5"
                strokeLinejoin="round"
              />
              {!hasSkullJaw && (
                <>
                  <path
                    d={`M${mx - mouthRx * 0.66} ${my - 1.1} Q${mx} ${my + 0.5} ${mx + mouthRx * 0.66} ${my - 1.1}`}
                    fill="none"
                    stroke="#FFFFFF"
                    strokeWidth="2.1"
                    strokeLinecap="round"
                  />
                  <ellipse
                    cx={mx}
                    cy={my + mouthRy * 0.95}
                    rx={mouthRx * 0.42}
                    ry="1.6"
                    fill="#FB7185"
                  />
                </>
              )}
            </g>
          )}
          {hasElectronicMouth && (
            <path
              d={`M${mx - mouthRx * 0.85} ${my - 1.2} Q${mx - 2.2} ${my + 3.6} ${mx} ${my + 0.8} Q${mx + 2.2} ${my + 3.6} ${mx + mouthRx * 0.85} ${my - 1.2}`}
              fill="none"
              stroke={eyeColor}
              strokeWidth="2.3"
              strokeLinecap="round"
              filter={`url(#${eyeGlowId})`}
            />
          )}
        </>
      )}
    </svg>
  );
};
