import React, { useRef } from 'react';

const CODE_LENGTH = 6;

export function sanitizeRoomCode(raw: string): string {
  return raw
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, CODE_LENGTH);
}

/**
 * Delicate ornate gold inner-corner filigree SVG used at all 4 inner corners
 * of the Classic double-line gold viewport frame (#C9A45C, opacity 0.65).
 */
const VintageCornerFlourish: React.FC<{ className: string }> = ({ className }) => (
  <svg
    aria-hidden="true"
    viewBox="0 0 64 64"
    className={`w-13 h-13 sm:w-16 sm:h-16 min-[920px]:w-[74px] min-[920px]:h-[74px] classic-corner-filigree pointer-events-none select-none ${className}`}
    fill="none"
  >
    {/* Inner corner framing scroll */}
    <path
      d="M5 58V22C5 12.6 12.6 5 22 5H58"
      stroke="currentColor"
      strokeWidth="1.25"
      strokeLinecap="round"
    />
    {/* Secondary sweeping baroque curve */}
    <path
      d="M11 49C11 35 14 23 21 17C28 11 38 11 49 11"
      stroke="currentColor"
      strokeWidth="1.05"
      strokeLinecap="round"
    />
    {/* Delicate curled acanthus tendrils */}
    <path
      d="M13 33C17.5 31 20 26.5 19.5 21.5C24.5 21 29 18 32 13"
      stroke="currentColor"
      strokeWidth="1"
      strokeLinecap="round"
    />
    <path
      d="M8 27C13 24.5 16 20 17.5 14C19.5 18 22.5 20.5 27 17.5C21.5 20 18.5 23.5 17 29C15 25 12.2 25.6 8 27Z"
      fill="currentColor"
      fillOpacity="0.48"
    />
    {/* Corner diamond blossom & curled tips */}
    <circle cx="16.5" cy="16.5" r="2.1" fill="currentColor" fillOpacity="0.82" />
    <path
      d="M27 7C29.5 10.5 34 10.5 36.5 7C39 10 42.5 9.5 44 7M7 27C10.5 29.5 10.5 34 7 36.5C10 39 9.5 42.5 7 44"
      stroke="currentColor"
      strokeWidth="1"
      strokeLinecap="round"
    />
  </svg>
);

/**
 * Classic Theme 1px double-line gold viewport frame with delicate gold inner-corner filigree.
 * Automatically hidden in Midnight and Legacy themes via `.classic-only`.
 */
export const ClassicViewportFrame: React.FC = () => (
  <div
    aria-hidden="true"
    data-testid="classic-viewport-frame"
    className="classic-only classic-viewport-frame rounded-[6px]"
  >
    <VintageCornerFlourish className="absolute top-[3px] left-[3px]" />
    <VintageCornerFlourish className="absolute top-[3px] right-[3px] scale-x-[-1]" />
    <VintageCornerFlourish className="absolute bottom-[3px] left-[3px] scale-y-[-1]" />
    <VintageCornerFlourish className="absolute bottom-[3px] right-[3px] scale-[-1]" />
  </div>
);

/**
 * Global ambient backdrop for Classic (double-line gold corner filigree viewport frame)
 * and Midnight (multi-layered ambient radial glow orbs) across every screen in Last Donkey.
 */
export const GlobalThemeBackdrop: React.FC<{ showClassicFrame?: boolean }> = ({
  showClassicFrame = true,
}) => (
  <>
    {showClassicFrame && <ClassicViewportFrame />}
    <div
      aria-hidden="true"
      data-testid="midnight-ambient-orbs"
      className="midnight-only midnight-ambient-orbs"
    />
  </>
);

/**
 * 4 small metallic gold corner rivet dots (1.8px radial-gradient dots in all 4 inner corners)
 * on every Classic box (hidden in Midnight & Legacy).
 */
export const CardCornerRivets: React.FC = () => (
  <>
    <span aria-hidden="true" className="lobby-card-rivet top-[8px] left-[8px]" />
    <span aria-hidden="true" className="lobby-card-rivet top-[8px] right-[8px]" />
    <span aria-hidden="true" className="lobby-card-rivet bottom-[8px] left-[8px]" />
    <span aria-hidden="true" className="lobby-card-rivet bottom-[8px] right-[8px]" />
  </>
);

/**
 * Curved 3D Metallic Gold Ribbon curving gently upward beneath the Last Donkey emblem:
 * - V-notched swallowtail tails
 * - Dark bronze recessed fold triangles
 * - Multi-stop gold specular gradient (#8F6518 -> #FFF2BD -> #845B12)
 * - Curved uppercase text CLASSIC CARD GAME · RANG VAPAS via <textPath>
 */
export const ArchedGoldRibbon: React.FC = () => (
  <div
    data-testid="home-gold-ribbon"
    className="lobby-hero-ribbon relative z-30 -mt-4 sm:-mt-4.5 min-[920px]:-mt-5 w-[332px] sm:w-[378px] min-[920px]:w-[424px] xl:w-[448px] max-w-[94vw] select-none pointer-events-none"
  >
    <svg
      viewBox="0 0 380 80"
      className="w-full h-auto overflow-visible drop-shadow-[0_7px_14px_rgba(44,28,8,0.36)] dark:drop-shadow-[0_10px_22px_rgba(0,0,0,0.78)]"
      role="img"
      aria-label="CLASSIC CARD GAME · RANG VAPAS"
    >
      <defs>
        <linearGradient id="archedRibbonMainGrad" x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="#8F6518" />
          <stop offset="16%" stopColor="#C99630" />
          <stop offset="36%" stopColor="#F5D77F" />
          <stop offset="50%" stopColor="#FFF2BD" />
          <stop offset="64%" stopColor="#F1CE70" />
          <stop offset="84%" stopColor="#C48F2A" />
          <stop offset="100%" stopColor="#845B12" />
        </linearGradient>
        <linearGradient id="archedRibbonVerticalSheen" x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor="#FFF9DF" stopOpacity="0.58" />
          <stop offset="38%" stopColor="#FFFFFF" stopOpacity="0.08" />
          <stop offset="82%" stopColor="#6E470A" stopOpacity="0.2" />
          <stop offset="100%" stopColor="#4F3105" stopOpacity="0.42" />
        </linearGradient>
        <linearGradient id="archedRibbonTailLeft" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#E7BF62" />
          <stop offset="52%" stopColor="#BA8929" />
          <stop offset="100%" stopColor="#7A5210" />
        </linearGradient>
        <linearGradient id="archedRibbonTailRight" x1="100%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor="#E7BF62" />
          <stop offset="52%" stopColor="#BA8929" />
          <stop offset="100%" stopColor="#7A5210" />
        </linearGradient>
        <linearGradient id="archedRibbonFoldDark" x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor="#5E3C09" />
          <stop offset="100%" stopColor="#3B2304" />
        </linearGradient>
        <path id="archedRibbonTextPath" d="M 52 48 Q 190 23 328 48" />
      </defs>

      {/* Left V-notched swallowtail */}
      <path
        d="M 10 38 L 62 31 L 62 60 L 10 66 L 25 52 Z"
        fill="url(#archedRibbonTailLeft)"
        stroke="#7D5614"
        strokeWidth="1.2"
        strokeLinejoin="round"
      />
      {/* Right V-notched swallowtail */}
      <path
        d="M 370 38 L 318 31 L 318 60 L 370 66 L 355 52 Z"
        fill="url(#archedRibbonTailRight)"
        stroke="#7D5614"
        strokeWidth="1.2"
        strokeLinejoin="round"
      />

      {/* Dark bronze recessed fold triangles */}
      <path d="M 48 56 L 66 47 L 66 63 Z" fill="url(#archedRibbonFoldDark)" />
      <path d="M 332 56 L 314 47 L 314 63 Z" fill="url(#archedRibbonFoldDark)" />

      {/* Main arched 3D ribbon body curving gently upward */}
      <path
        d="M 48 31 Q 190 6 332 31 L 332 59 Q 190 34 48 59 Z"
        fill="url(#archedRibbonMainGrad)"
        stroke="#7D5614"
        strokeWidth="1.35"
        strokeLinejoin="round"
      />
      {/* Specular vertical sheen overlay */}
      <path
        d="M 48 31 Q 190 6 332 31 L 332 59 Q 190 34 48 59 Z"
        fill="url(#archedRibbonVerticalSheen)"
      />
      {/* Top & bottom fine metallic rim highlights */}
      <path
        d="M 52 33 Q 190 8.5 328 33"
        fill="none"
        stroke="#FFF6CE"
        strokeOpacity="0.82"
        strokeWidth="1.1"
        strokeLinecap="round"
      />
      <path
        d="M 52 57 Q 190 32.5 328 57"
        fill="none"
        stroke="#6B460B"
        strokeOpacity="0.55"
        strokeWidth="1"
        strokeLinecap="round"
      />

      {/* Curved uppercase typography along <textPath> */}
      <text
        fill="#2E1B05"
        fontSize="10.4"
        fontWeight="800"
        letterSpacing="0.85"
        textLength="256"
        lengthAdjust="spacingAndGlyphs"
        className="font-ribbon uppercase"
        style={{ textShadow: '0 1px 0 rgba(255, 248, 218, 0.72)' }}
      >
        <textPath href="#archedRibbonTextPath" startOffset="50%" textAnchor="middle">
          CLASSIC CARD GAME · RANG VAPAS
        </textPath>
      </text>
    </svg>
  </div>
);

/**
 * Hero branding backdrop:
 * - Classic: CSS repeating-conic-gradient golden sunburst masked radially + vintage curved side filigree arcs
 * - Midnight: soft warm amber ambient aura behind the mascot
 * - Both: 4 floating metallic gold card-suit icons (♠ ♥ ♣ ♦) flanking left and right
 */
export const HeroBrandingDecor: React.FC = () => (
  <div
    aria-hidden="true"
    className="pointer-events-none select-none absolute inset-0 flex items-center justify-center overflow-visible"
  >
    {/* Classic Golden Radial Sunburst Rays */}
    <div
      data-testid="classic-hero-sunburst"
      className="classic-only classic-hero-sunburst lobby-hero-sunburst absolute w-[360px] h-[360px] sm:w-[410px] sm:h-[410px] min-[920px]:w-[464px] min-[920px]:h-[464px] rounded-full"
    />

    {/* Classic Delicate Vintage Side Filigree Arcs */}
    <svg
      viewBox="0 0 380 280"
      className="classic-only lobby-hero-filigree absolute w-[356px] h-[264px] sm:w-[404px] sm:h-[300px] min-[920px]:w-[454px] min-[920px]:h-[336px] text-[#C69E52]"
      fill="none"
    >
      {/* Left ornamental arc + scroll */}
      <path
        d="M84 48C56 80 46 112 46 144C46 176 56 208 84 240"
        stroke="currentColor"
        strokeWidth="1.2"
        strokeOpacity="0.62"
        strokeLinecap="round"
      />
      <path
        d="M54 118C42 114 36 124 44 134C32 140 24 144 18 144C24 144 32 148 44 154C36 164 42 174 54 170"
        stroke="currentColor"
        strokeWidth="1.25"
        strokeOpacity="0.72"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="34" cy="144" r="2.2" fill="currentColor" fillOpacity="0.72" />
      <path
        d="M58 96C48 92 44 82 52 78C58 75 64 82 58 88M58 192C48 196 44 206 52 210C58 213 64 206 58 200"
        stroke="currentColor"
        strokeWidth="1.1"
        strokeOpacity="0.62"
        strokeLinecap="round"
      />

      {/* Right ornamental arc + scroll (mirrored) */}
      <g transform="translate(380, 0) scale(-1, 1)">
        <path
          d="M84 48C56 80 46 112 46 144C46 176 56 208 84 240"
          stroke="currentColor"
          strokeWidth="1.2"
          strokeOpacity="0.62"
          strokeLinecap="round"
        />
        <path
          d="M54 118C42 114 36 124 44 134C32 140 24 144 18 144C24 144 32 148 44 154C36 164 42 174 54 170"
          stroke="currentColor"
          strokeWidth="1.25"
          strokeOpacity="0.72"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="34" cy="144" r="2.2" fill="currentColor" fillOpacity="0.72" />
        <path
          d="M58 96C48 92 44 82 52 78C58 75 64 82 58 88M58 192C48 196 44 206 52 210C58 213 64 206 58 200"
          stroke="currentColor"
          strokeWidth="1.1"
          strokeOpacity="0.62"
          strokeLinecap="round"
        />
      </g>
    </svg>

    {/* Midnight Warm Golden Halo Behind Mascot, Cards & Ribbon (controlled atmospheric lighting) */}
    <div
      data-testid="midnight-hero-golden-halo"
      className="midnight-only lobby-hero-halo absolute w-[340px] h-[340px] sm:w-[388px] sm:h-[388px] min-[920px]:w-[440px] min-[920px]:h-[440px] rounded-full"
      style={{
        background:
          'radial-gradient(circle, rgba(246, 190, 82, 0.28) 0%, rgba(232, 132, 42, 0.14) 44%, rgba(232, 119, 34, 0.04) 66%, transparent 78%)',
      }}
    />

    {/* Midnight Only: 4 Floating Metallic Gold Card-Suit Icons (♠ ♥ ♣ ♦) Flanking Left & Right */}
    <svg
      viewBox="0 0 360 280"
      className="midnight-only lobby-hero-suits absolute w-[332px] h-[260px] sm:w-[378px] sm:h-[296px] min-[920px]:w-[428px] min-[920px]:h-[336px] opacity-95 drop-shadow-[0_6px_12px_rgba(0,0,0,0.58)]"
      fill="none"
    >
      <defs>
        <linearGradient id="floatingGoldSuit" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#FCE5A2" stopOpacity="0.9" />
          <stop offset="52%" stopColor="#D89E44" stopOpacity="0.72" />
          <stop offset="100%" stopColor="#8E5B1A" stopOpacity="0.58" />
        </linearGradient>
      </defs>
      {/* Left Spade */}
      <g transform="translate(28, 108) rotate(-14)">
        <path
          d="M16 2C16 2 4 14 4 21C4 25.5 7.5 28.5 11.5 28.5C13.6 28.5 15.1 27.6 16 26.2C16.9 27.6 18.4 28.5 20.5 28.5C24.5 28.5 28 25.5 28 21C28 14 16 2 16 2ZM16 26.5L12.5 33H19.5L16 26.5Z"
          fill="url(#floatingGoldSuit)"
          stroke="#F7D98B"
          strokeOpacity="0.52"
          strokeWidth="1.1"
        />
      </g>
      {/* Bottom-left Diamond */}
      <g transform="translate(46, 178) rotate(12)">
        <path
          d="M13 2L24 16L13 30L2 16L13 2Z"
          fill="url(#floatingGoldSuit)"
          stroke="#F7D98B"
          strokeOpacity="0.5"
          strokeWidth="1.1"
        />
      </g>
      {/* Right Heart */}
      <g transform="translate(296, 104) rotate(14)">
        <path
          d="M16 29C16 29 3 20.5 3 11.5C3 6.8 6.6 3.5 10.6 3.5C13.2 3.5 15.1 4.9 16 6.8C16.9 4.9 18.8 3.5 21.4 3.5C25.4 3.5 29 6.8 29 11.5C29 20.5 16 29 16 29Z"
          fill="url(#floatingGoldSuit)"
          stroke="#F7D98B"
          strokeOpacity="0.52"
          strokeWidth="1.1"
        />
      </g>
      {/* Bottom-right Club */}
      <g transform="translate(284, 178) rotate(-10)">
        <path
          d="M15 4C11.7 4 9 6.7 9 10C9 11.3 9.4 12.5 10.2 13.5C6.8 13.2 4 15.8 4 19.2C4 22.3 6.5 24.8 9.6 24.8C11.6 24.8 13.4 23.7 14.3 22L12 29H18L15.7 22C16.6 23.7 18.4 24.8 20.4 24.8C23.5 24.8 26 22.3 26 19.2C26 15.8 23.2 13.2 19.8 13.5C20.6 12.5 21 11.3 21 10C21 6.7 18.3 4 15 4Z"
          fill="url(#floatingGoldSuit)"
          stroke="#F7D98B"
          strokeOpacity="0.5"
          strokeWidth="1.1"
        />
      </g>
    </svg>
  </div>
);

/**
 * Midnight Top/Bottom Rim Light Glints handled via CSS ::before / ::after on each card.
 * Keeps component hook clean without rendering vertical side edge bars.
 */
export const MidnightSideEdgeFlares: React.FC<{
  tone: 'emerald' | 'amber' | 'teal' | 'sapphire';
}> = () => null;

/**
 * Reusable 3D Beveled Casino Poker Chip with radial shading, 6 alternating cream/ivory
 * edge inlays (stroke-dasharray), dark recessed inner ring, and 3D drop shadow.
 */
interface BeveledPokerChipProps {
  cx: number;
  cy: number;
  r: number;
  bodyFill: string;
  rimDark: string;
  innerRingFill: string;
  innerRingStroke: string;
  inlayStroke: string;
  outerStroke: string;
  filterId?: string;
  opacity?: number;
}

const BeveledPokerChip: React.FC<BeveledPokerChipProps> = ({
  cx,
  cy,
  r,
  bodyFill,
  rimDark,
  innerRingFill,
  innerRingStroke,
  inlayStroke,
  outerStroke,
  filterId = 'chipDropShadow',
  opacity = 1,
}) => {
  const inlayRadius = r * 0.78;
  const seg = (2 * Math.PI * inlayRadius) / 12; // 6 equal alternating cream/ivory edge inlays
  return (
    <g opacity={opacity} filter={`url(#${filterId})`}>
      {/* 3D lower beveled thickness rim */}
      <circle cx={cx} cy={cy + 2.4} r={r} fill={rimDark} />
      {/* Main beveled radial-shaded chip body */}
      <circle cx={cx} cy={cy} r={r} fill={bodyFill} stroke={outerStroke} strokeWidth="1.35" />
      {/* 6 alternating cream/ivory edge inlays */}
      <circle
        cx={cx}
        cy={cy}
        r={inlayRadius}
        fill="none"
        stroke={inlayStroke}
        strokeWidth={r * 0.24}
        strokeDasharray={`${seg.toFixed(2)} ${seg.toFixed(2)}`}
      />
      {/* Dark recessed inner groove ring */}
      <circle
        cx={cx}
        cy={cy}
        r={r * 0.56}
        fill={innerRingFill}
        stroke={innerRingStroke}
        strokeWidth="1.15"
      />
      {/* Subtle top-left specular crescent highlight */}
      <circle
        cx={cx}
        cy={cy}
        r={r * 0.34}
        fill="none"
        stroke="#FFFFFF"
        strokeOpacity="0.34"
        strokeWidth="0.9"
      />
    </g>
  );
};

/**
 * Custom Inline SVG Illustration for "Play Online" Hero Card:
 * Fanned playing cards (A♠, K♥, A♠) + multi-layered 3D beveled casino poker chips
 * (emerald, copper-orange, and gold chips in Classic; translucent emerald-silver glass chips in Midnight).
 */
export const PlayOnlineCardArt: React.FC = () => (
  <svg
    aria-hidden="true"
    viewBox="0 0 192 132"
    className="lobby-online-art w-[114px] h-[78px] sm:w-[154px] sm:h-[106px] shrink-0 select-none pointer-events-none drop-shadow-[0_8px_14px_rgba(4,28,16,0.44)]"
    fill="none"
  >
    <defs>
      <filter id="chipDropShadow" x="-25%" y="-25%" width="150%" height="160%">
        <feDropShadow dx="0" dy="3.5" stdDeviation="2.6" floodColor="#04150B" floodOpacity="0.48" />
      </filter>
      <filter id="chipMidnightGlow" x="-40%" y="-40%" width="180%" height="180%">
        <feDropShadow dx="0" dy="0" stdDeviation="1.8" floodColor="#34D399" floodOpacity="0.28" />
        <feDropShadow dx="0" dy="3.2" stdDeviation="2.4" floodColor="#02120B" floodOpacity="0.58" />
      </filter>
      <linearGradient id="onlineCardFace" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stopColor="#FFFDF8" stopOpacity="0.98" />
        <stop offset="60%" stopColor="#F2EFE6" stopOpacity="0.95" />
        <stop offset="100%" stopColor="#DCE8DF" stopOpacity="0.92" />
      </linearGradient>
      <linearGradient id="onlineCardBack" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stopColor="#F7F5EE" stopOpacity="0.9" />
        <stop offset="100%" stopColor="#C4DEC9" stopOpacity="0.84" />
      </linearGradient>

      {/* Classic 3D Poker Chip Radial Gradients: Emerald, Copper-Orange, Gold */}
      <radialGradient id="chip3dEmerald" cx="34%" cy="28%" r="72%">
        <stop offset="0%" stopColor="#43D388" />
        <stop offset="56%" stopColor="#177848" />
        <stop offset="100%" stopColor="#0A3A21" />
      </radialGradient>
      <radialGradient id="chip3dCopper" cx="34%" cy="28%" r="72%">
        <stop offset="0%" stopColor="#FBBF77" />
        <stop offset="52%" stopColor="#D97324" />
        <stop offset="100%" stopColor="#853A0B" />
      </radialGradient>
      <radialGradient id="chip3dGold" cx="34%" cy="28%" r="72%">
        <stop offset="0%" stopColor="#FFF0AD" />
        <stop offset="52%" stopColor="#D7A138" />
        <stop offset="100%" stopColor="#875A10" />
      </radialGradient>

      {/* Midnight Translucent Mint-Emerald Glass Card Gradients (matching midnight_desktop & midnight_mobile) */}
      <linearGradient id="midnightOnlineCardFace" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stopColor="rgba(196, 250, 224, 0.62)" />
        <stop offset="55%" stopColor="rgba(128, 226, 178, 0.44)" />
        <stop offset="100%" stopColor="rgba(54, 158, 108, 0.34)" />
      </linearGradient>
      <linearGradient id="midnightOnlineCardBack" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stopColor="rgba(167, 243, 208, 0.44)" />
        <stop offset="100%" stopColor="rgba(42, 134, 90, 0.3)" />
      </linearGradient>

      {/* Midnight 3D Translucent Emerald-Glass Poker Chip Radial Gradients */}
      <radialGradient id="chip3dMidnightEmerald" cx="34%" cy="26%" r="74%">
        <stop offset="0%" stopColor="rgba(52, 211, 153, 0.56)" />
        <stop offset="48%" stopColor="rgba(16, 185, 129, 0.35)" />
        <stop offset="100%" stopColor="rgba(6, 78, 59, 0.75)" />
      </radialGradient>
      <radialGradient id="chip3dMidnightSilver" cx="34%" cy="26%" r="74%">
        <stop offset="0%" stopColor="rgba(167, 243, 208, 0.48)" />
        <stop offset="50%" stopColor="rgba(16, 185, 129, 0.35)" />
        <stop offset="100%" stopColor="rgba(6, 78, 59, 0.75)" />
      </radialGradient>
    </defs>

    {/* Subtle floating spades background accents */}
    <text x="10" y="24" fill="#A7F3D0" fillOpacity="0.22" fontSize="20" fontFamily="Georgia,serif">
      ♠
    </text>
    <text x="160" y="24" fill="#A7F3D0" fillOpacity="0.18" fontSize="18" fontFamily="Georgia,serif">
      ♠
    </text>

    {/* Classic Artwork Layer: Opaque Cream/Ivory Fanned Cards (A♠, K♥, A♠) + Gold/Emerald/Copper Chips */}
    <g className="dark:hidden">
      <BeveledPokerChip
        cx={152}
        cy={24}
        r={14.5}
        bodyFill="url(#chip3dGold)"
        rimDark="#6E470A"
        innerRingFill="#7E5410"
        innerRingStroke="#FFF2C2"
        inlayStroke="#FFF8E2"
        outerStroke="#FDE7A2"
      />
      <BeveledPokerChip
        cx={28}
        cy={98}
        r={15.5}
        bodyFill="url(#chip3dEmerald)"
        rimDark="#062816"
        innerRingFill="#0B4326"
        innerRingStroke="#A7F3D0"
        inlayStroke="#FFF9EC"
        outerStroke="#D1FAE5"
      />

      {/* Left card: A♠ */}
      <g transform="translate(26, 34) rotate(-18)">
        <rect
          x="0"
          y="0"
          width="46"
          height="66"
          rx="7"
          fill="url(#onlineCardBack)"
          stroke="#FFFFFF"
          strokeOpacity="0.8"
          strokeWidth="1.2"
        />
        <text x="6" y="16" fill="#18221B" fontSize="13" fontWeight="800" fontFamily="Georgia,serif">
          A
        </text>
        <text x="7" y="27" fill="#18221B" fontSize="11" fontFamily="Georgia,serif">
          ♠
        </text>
      </g>

      {/* Center card: K♥ */}
      <g transform="translate(57, 20) rotate(-4)">
        <rect
          x="0"
          y="0"
          width="50"
          height="72"
          rx="7"
          fill="url(#onlineCardFace)"
          stroke="#FFFFFF"
          strokeOpacity="0.92"
          strokeWidth="1.2"
        />
        <text x="6" y="16" fill="#C62828" fontSize="13" fontWeight="800" fontFamily="Georgia,serif">
          K
        </text>
        <text x="7" y="27" fill="#C62828" fontSize="11" fontFamily="Georgia,serif">
          ♥
        </text>
        <text x="17" y="51" fill="#C62828" fillOpacity="0.86" fontSize="22" fontFamily="Georgia,serif">
          ♥
        </text>
      </g>

      {/* Right foreground card: A♠ */}
      <g transform="translate(93, 21) rotate(13)">
        <rect
          x="0"
          y="0"
          width="54"
          height="76"
          rx="8"
          fill="url(#onlineCardFace)"
          stroke="#FFFFFF"
          strokeOpacity="0.96"
          strokeWidth="1.3"
        />
        <text x="7" y="17" fill="#141C16" fontSize="14" fontWeight="800" fontFamily="Georgia,serif">
          A
        </text>
        <text x="8" y="28" fill="#141C16" fontSize="11" fontFamily="Georgia,serif">
          ♠
        </text>
        <text x="17" y="55" fill="#141C16" fontSize="28" fontFamily="Georgia,serif">
          ♠
        </text>
      </g>

      <BeveledPokerChip
        cx={134}
        cy={102}
        r={18}
        bodyFill="url(#chip3dCopper)"
        rimDark="#6E2E06"
        innerRingFill="#8C3D0C"
        innerRingStroke="#FCD9A4"
        inlayStroke="#FFF8EB"
        outerStroke="#FFF2DC"
      />
      <BeveledPokerChip
        cx={168}
        cy={104}
        r={13.5}
        bodyFill="url(#chip3dEmerald)"
        rimDark="#062816"
        innerRingFill="#0B4326"
        innerRingStroke="#A7F3D0"
        inlayStroke="#FFF9EC"
        outerStroke="#BBF7D0"
        opacity={0.86}
      />
    </g>

    {/* Midnight Artwork Layer: Translucent Mint-Emerald Glass Fanned Cards (A, Q♥, A♠) + Emerald Glass Chips */}
    <g className="hidden dark:block">
      {/* Left translucent card: A */}
      <g transform="translate(26, 34) rotate(-18)">
        <rect
          x="0"
          y="0"
          width="46"
          height="66"
          rx="7"
          fill="url(#midnightOnlineCardBack)"
          stroke="#A7F3D0"
          strokeOpacity="0.52"
          strokeWidth="1.2"
        />
        <text x="6" y="16" fill="#0B3B26" fontSize="13" fontWeight="800" fontFamily="Inter,sans-serif">
          A
        </text>
        <text x="7" y="27" fill="#0B3B26" fontSize="11" fontFamily="Georgia,serif">
          ♠
        </text>
      </g>

      {/* Center translucent card: Q♥ */}
      <g transform="translate(57, 20) rotate(-4)">
        <rect
          x="0"
          y="0"
          width="50"
          height="72"
          rx="7"
          fill="url(#midnightOnlineCardFace)"
          stroke="#D1FAE5"
          strokeOpacity="0.62"
          strokeWidth="1.25"
        />
        <text x="6" y="16" fill="#991B1B" fontSize="13" fontWeight="800" fontFamily="Inter,sans-serif">
          Q
        </text>
        <text x="7" y="27" fill="#B91C1C" fontSize="11" fontFamily="Georgia,serif">
          ♥
        </text>
        <text x="17" y="51" fill="#B91C1C" fillOpacity="0.72" fontSize="22" fontFamily="Georgia,serif">
          ♥
        </text>
      </g>

      {/* Right foreground translucent glass card: A♠ */}
      <g transform="translate(93, 21) rotate(13)">
        <rect
          x="0"
          y="0"
          width="54"
          height="76"
          rx="8"
          fill="url(#midnightOnlineCardFace)"
          stroke="#ECFDF5"
          strokeOpacity="0.72"
          strokeWidth="1.3"
        />
        <text x="7" y="17" fill="#0A2E1E" fontSize="14" fontWeight="800" fontFamily="Inter,sans-serif">
          A
        </text>
        <text x="8" y="28" fill="#0A2E1E" fontSize="11" fontFamily="Georgia,serif">
          ♠
        </text>
        <text x="17" y="55" fill="#0A2E1E" fillOpacity="0.88" fontSize="28" fontFamily="Georgia,serif">
          ♠
        </text>
      </g>

      <BeveledPokerChip
        cx={134}
        cy={102}
        r={18}
        bodyFill="url(#chip3dMidnightEmerald)"
        rimDark="rgba(4, 40, 29, 0.84)"
        innerRingFill="rgba(6, 58, 44, 0.76)"
        innerRingStroke="#6EE7B7"
        inlayStroke="rgba(255, 255, 255, 0.94)"
        outerStroke="rgba(167, 243, 208, 0.9)"
        filterId="chipMidnightGlow"
      />
      <BeveledPokerChip
        cx={168}
        cy={104}
        r={13.5}
        bodyFill="url(#chip3dMidnightSilver)"
        rimDark="rgba(4, 42, 30, 0.8)"
        innerRingFill="rgba(6, 56, 42, 0.72)"
        innerRingStroke="#A7F3D0"
        inlayStroke="rgba(236, 253, 245, 0.9)"
        outerStroke="rgba(167, 243, 208, 0.84)"
        filterId="chipMidnightGlow"
        opacity={0.78}
      />
    </g>
  </svg>
);

/**
 * Custom Inline SVG Illustration for "Play with Friends" Card:
 * Warm fanned Ace of Hearts & Ace of Spades cards.
 */
export const PlayFriendsCardArt: React.FC = () => (
  <svg
    aria-hidden="true"
    viewBox="0 0 116 96"
    className="lobby-friends-art w-[78px] h-[64px] lg:w-[94px] lg:h-[78px] shrink-0 select-none pointer-events-none drop-shadow-[0_6px_12px_rgba(46,24,6,0.34)]"
    fill="none"
  >
    <defs>
      <linearGradient id="friendsCardLight" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stopColor="#FFFBF0" stopOpacity="0.98" />
        <stop offset="100%" stopColor="#EDD2A4" stopOpacity="0.92" />
      </linearGradient>
      <linearGradient id="friendsCardWarm" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stopColor="#FFF0D8" stopOpacity="0.94" />
        <stop offset="100%" stopColor="#DFAD72" stopOpacity="0.88" />
      </linearGradient>
      {/* Midnight Warm Copper-Amber Translucent Glass Cards */}
      <linearGradient id="midnightFriendsCardBack" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stopColor="rgba(254, 215, 170, 0.44)" />
        <stop offset="100%" stopColor="rgba(194, 98, 34, 0.34)" />
      </linearGradient>
      <linearGradient id="midnightFriendsCardFront" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stopColor="rgba(255, 226, 186, 0.56)" />
        <stop offset="100%" stopColor="rgba(208, 114, 48, 0.42)" />
      </linearGradient>
    </defs>

    {/* Classic Fanned Ace of Hearts & Ace of Spades */}
    <g className="dark:hidden">
      {/* Back card: A♥ */}
      <g transform="translate(14, 14) rotate(-14)">
        <rect
          x="0"
          y="0"
          width="46"
          height="64"
          rx="7"
          fill="url(#friendsCardWarm)"
          stroke="#FFF6E5"
          strokeOpacity="0.8"
          strokeWidth="1.2"
        />
        <text x="6" y="16" fill="#B91C1C" fontSize="13" fontWeight="800" fontFamily="Georgia,serif">
          A
        </text>
        <text x="16" y="45" fill="#C62828" fontSize="22" fontFamily="Georgia,serif">
          ♥
        </text>
      </g>

      {/* Front card: A♠ */}
      <g transform="translate(52, 8) rotate(12)">
        <rect
          x="0"
          y="0"
          width="50"
          height="70"
          rx="7"
          fill="url(#friendsCardLight)"
          stroke="#FFFDF7"
          strokeOpacity="0.92"
          strokeWidth="1.3"
        />
        <text x="7" y="17" fill="#231912" fontSize="13" fontWeight="800" fontFamily="Georgia,serif">
          A
        </text>
        <text x="15" y="49" fill="#231912" fontSize="26" fontFamily="Georgia,serif">
          ♠
        </text>
      </g>
    </g>

    {/* Midnight Translucent Warm Copper-Amber Fanned A♦ & A♠ */}
    <g className="hidden dark:block">
      <g transform="translate(14, 14) rotate(-14)">
        <rect
          x="0"
          y="0"
          width="46"
          height="64"
          rx="7"
          fill="url(#midnightFriendsCardBack)"
          stroke="#FDBA74"
          strokeOpacity="0.58"
          strokeWidth="1.2"
        />
        <text x="6" y="16" fill="#7C2D12" fontSize="13" fontWeight="800" fontFamily="Inter,sans-serif">
          A
        </text>
        <text x="16" y="45" fill="#B91C1C" fillOpacity="0.85" fontSize="22" fontFamily="Georgia,serif">
          ♦
        </text>
      </g>

      <g transform="translate(52, 8) rotate(12)">
        <rect
          x="0"
          y="0"
          width="50"
          height="70"
          rx="7"
          fill="url(#midnightFriendsCardFront)"
          stroke="#FED7AA"
          strokeOpacity="0.68"
          strokeWidth="1.3"
        />
        <text x="7" y="17" fill="#3B1A08" fontSize="13" fontWeight="800" fontFamily="Inter,sans-serif">
          A
        </text>
        <text x="15" y="49" fill="#3B1A08" fillOpacity="0.9" fontSize="26" fontFamily="Georgia,serif">
          ♠
        </text>
      </g>
    </g>
  </svg>
);

/**
 * Subtle right-edge card watermark SVG for Practice vs Bots button (Midnight only — Classic stays clean cream).
 */
export const BotsModeWatermark: React.FC = () => (
  <svg
    aria-hidden="true"
    viewBox="0 0 64 56"
    className="midnight-only w-11 h-10 sm:w-13 sm:h-11 select-none pointer-events-none opacity-42 shrink-0"
    fill="none"
  >
    <g transform="translate(8, 8) rotate(-14)">
      <rect
        x="0"
        y="0"
        width="28"
        height="40"
        rx="5"
        fill="currentColor"
        fillOpacity="0.16"
        stroke="currentColor"
        strokeOpacity="0.45"
        strokeWidth="1.3"
      />
    </g>
    <g transform="translate(26, 4) rotate(10)">
      <rect
        x="0"
        y="0"
        width="30"
        height="42"
        rx="5"
        fill="currentColor"
        fillOpacity="0.22"
        stroke="currentColor"
        strokeOpacity="0.55"
        strokeWidth="1.4"
      />
      <text x="8" y="28" fill="currentColor" fontSize="18" fontFamily="Georgia,serif">
        ♠
      </text>
    </g>
  </svg>
);

/**
 * Subtle right-edge hand-holding-cards watermark SVG for Pass & Play button (Midnight only — Classic stays clean cream).
 */
export const PassPlayModeWatermark: React.FC = () => (
  <svg
    aria-hidden="true"
    viewBox="0 0 68 56"
    className="midnight-only w-11 h-10 sm:w-13 sm:h-11 select-none pointer-events-none opacity-42 shrink-0"
    fill="none"
  >
    <g stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      <rect x="20" y="7" width="16" height="22" rx="3" fill="currentColor" fillOpacity="0.16" />
      <rect
        x="32"
        y="9"
        width="16"
        height="22"
        rx="3"
        transform="rotate(14 32 9)"
        fill="currentColor"
        fillOpacity="0.22"
      />
      <path d="M10 38C15 35 21 35 28 38H44C47 38 49 40 47 42.5C45 45 36 46 27 46C18 46 13 43.5 10 42Z" />
      <path d="M40 24C44 22 50 22 56 25" />
    </g>
  </svg>
);

export interface SegmentedRoomCodeInputProps {
  value: string;
  onChange: (nextCode: string) => void;
  ariaLabel?: string;
}

/**
 * 6-character segmented room code input laid out as repeat(6, minmax(0, 1fr))
 * beside the Join Room button inside a single flex row so it never expands Row 2.
 * Supports auto-uppercase, auto-advance focus, Backspace stepping, Arrow keys, and paste.
 */
export const SegmentedRoomCodeInput: React.FC<SegmentedRoomCodeInputProps> = ({
  value,
  onChange,
  ariaLabel = '6-character room code',
}) => {
  const inputRefs = useRef<Array<HTMLInputElement | null>>([]);
  const cleanValue = sanitizeRoomCode(value);
  const chars = Array.from({ length: CODE_LENGTH }, (_, idx) => cleanValue[idx] ?? '');

  const focusSlot = (index: number) => {
    const clamped = Math.max(0, Math.min(CODE_LENGTH - 1, index));
    inputRefs.current[clamped]?.focus();
    inputRefs.current[clamped]?.select();
  };

  const handleChange = (index: number, rawInput: string) => {
    const cleaned = sanitizeRoomCode(rawInput);
    if (!cleaned) {
      const nextChars = [...chars];
      nextChars[index] = '';
      onChange(nextChars.join(''));
      return;
    }

    if (cleaned.length > 1) {
      const nextChars = [...chars];
      for (let offset = 0; offset < cleaned.length && index + offset < CODE_LENGTH; offset++) {
        nextChars[index + offset] = cleaned[offset];
      }
      onChange(nextChars.join(''));
      focusSlot(Math.min(CODE_LENGTH - 1, index + cleaned.length));
      return;
    }

    const nextChars = [...chars];
    nextChars[index] = cleaned;
    onChange(nextChars.join(''));
    if (index < CODE_LENGTH - 1) {
      focusSlot(index + 1);
    }
  };

  const handleKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace') {
      if (chars[index]) {
        const nextChars = [...chars];
        nextChars[index] = '';
        onChange(nextChars.join(''));
        e.preventDefault();
      } else if (index > 0) {
        const nextChars = [...chars];
        nextChars[index - 1] = '';
        onChange(nextChars.join(''));
        focusSlot(index - 1);
        e.preventDefault();
      }
      return;
    }
    if (e.key === 'ArrowLeft' && index > 0) {
      e.preventDefault();
      focusSlot(index - 1);
    } else if (e.key === 'ArrowRight' && index < CODE_LENGTH - 1) {
      e.preventDefault();
      focusSlot(index + 1);
    }
  };

  const handlePaste = (index: number, e: React.ClipboardEvent<HTMLInputElement>) => {
    const pasted = sanitizeRoomCode(e.clipboardData.getData('text'));
    if (!pasted) return;
    e.preventDefault();
    if (pasted.length >= CODE_LENGTH) {
      onChange(pasted.slice(0, CODE_LENGTH));
      focusSlot(CODE_LENGTH - 1);
      return;
    }
    const nextChars = [...chars];
    for (let offset = 0; offset < pasted.length && index + offset < CODE_LENGTH; offset++) {
      nextChars[index + offset] = pasted[offset];
    }
    onChange(nextChars.join(''));
    focusSlot(Math.min(CODE_LENGTH - 1, index + pasted.length));
  };

  return (
    <div
      role="group"
      aria-label={ariaLabel}
      data-testid="segmented-room-code-input"
      className="lobby-code-grid"
    >
      {chars.map((char, idx) => (
        <div key={idx} className="relative min-w-0">
          <input
            ref={(el) => {
              inputRefs.current[idx] = el;
            }}
            type="text"
            inputMode="text"
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            maxLength={CODE_LENGTH}
            value={char}
            data-testid={`room-code-slot-${idx}`}
            aria-label={`Room code character ${idx + 1} of ${CODE_LENGTH}`}
            onChange={(e) => handleChange(idx, e.target.value)}
            onKeyDown={(e) => handleKeyDown(idx, e)}
            onPaste={(e) => handlePaste(idx, e)}
            onFocus={(e) => e.currentTarget.select()}
            className="lobby-code-slot px-0 text-center font-mono text-xs sm:text-[13px] font-extrabold uppercase tracking-normal caret-[#165E3B] dark:caret-[#F59442]"
          />
          {!char && (
            <span
              aria-hidden="true"
              className="pointer-events-none absolute left-1/2 bottom-2.5 -translate-x-1/2 w-2.5 h-[2px] rounded-full bg-[#B59B70]/75 dark:bg-white/35"
            />
          )}
        </div>
      ))}
    </div>
  );
};
