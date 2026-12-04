import {
  SUPERHERO_AVATAR_PROFILES,
  SUPERVILLAIN_AVATAR_PROFILES,
} from './botAvatars.ts';
import type {
  ExpressionIntensity,
  FacialExpression,
  PenaltyExpression,
  RangVapasTauntVariant,
  ReliefMotionStyle,
} from './facialExpressions.ts';
import type { ReliefAnimationFrame } from './gameAnimations.ts';

/**
 * Face-rendering archetype for the 24 standalone comic superhero/supervillain portraits:
 * - `open`: full face (brows, eyes/glowing eyes, cheeks, mouth) visibly animates
 * - `upper-mask`: mask/goggles over eyes + exposed lower face (animates lenses/brows + mouth)
 * - `respirator`: exposed upper face (brows, glowing eyes, tears) + respirator vents over mouth
 * - `skull-mask`: metallic skull mask with glowing eye sockets, brow plates & articulated jaw seam
 * - `visor`: full cyber visor displaying holographic glowing eyes, brows & waveform mouth
 * - `t-visor`: armored T-visor helmet with expressive glowing visor slits & steam vents
 * - `void-portal`: dark eclipse void portal manifesting glowing solar eyes, brows & flare mouth
 * - `hood-shadow`: shadowed hooded face with glowing eyes, shadow brows & ethereal mouth
 */
export type ComicFaceMode =
  | 'open'
  | 'upper-mask'
  | 'respirator'
  | 'skull-mask'
  | 'visor'
  | 't-visor'
  | 'void-portal'
  | 'hood-shadow';

export type ComicEyeStyle = 'human' | 'glow';

export interface ComicAvatarExpressionAnchor {
  id: string;
  category: 'superheroes' | 'supervillains';
  faceMode: ComicFaceMode;
  eyeStyle: ComicEyeStyle;
  /** Primary skin or faceplate tone used for soft feathered blending over static features */
  skin: string;
  /** Optional override color for feathered mouth-area blending (e.g., bearded chin) */
  mouthPatchColor?: string;
  /** Primary eyebrow / brow-ridge color */
  browColor: string;
  /** Eye iris / glow / visor optics color */
  eyeColor: string;
  /** Secondary highlight / lip / accent color preserving character identity */
  accentColor: string;
  /** Normalized 0..100 coordinates calibrated to each 1:1 portrait */
  lx: number;
  rx: number;
  eyeY: number;
  browY: number;
  eyeRx: number;
  mx: number;
  my: number;
  mouthRx: number;
  mouthRy: number;
  /** Optional lip color for characters with distinct comic lip tones */
  lipColor?: string;
  /** Optional mask / helmet tone used when blending masked brow/eye zones */
  maskColor?: string;
  /** Character-specific Sigh of Relief motion personality */
  reliefMotion: ReliefMotionStyle;
}

export const COMIC_AVATAR_EXPRESSION_ANCHORS: Readonly<
  Record<string, ComicAvatarExpressionAnchor>
> = {
  // =========================================================================
  // 12 SUPERHEROES
  // =========================================================================
  'solar-knight': {
    id: 'solar-knight',
    category: 'superheroes',
    faceMode: 'open',
    eyeStyle: 'glow',
    skin: '#D99E76',
    browColor: '#3B2418',
    eyeColor: '#FDBA4D',
    accentColor: '#FEF08A',
    lx: 43,
    rx: 56,
    eyeY: 35,
    browY: 31.8,
    eyeRx: 4.1,
    mx: 49.5,
    my: 47,
    mouthRx: 6.5,
    mouthRy: 3.5,
    reliefMotion: 'calm',
  },
  'crimson-phoenix': {
    id: 'crimson-phoenix',
    category: 'superheroes',
    faceMode: 'open',
    eyeStyle: 'glow',
    skin: '#F0B999',
    browColor: '#6B2114',
    eyeColor: '#FDE047',
    accentColor: '#F97316',
    lipColor: '#A32222',
    lx: 42.5,
    rx: 56.5,
    eyeY: 34,
    browY: 30,
    eyeRx: 4.5,
    mx: 49.5,
    my: 47,
    mouthRx: 6.5,
    mouthRy: 3.5,
    reliefMotion: 'dramatic',
  },
  'thunder-guardian': {
    id: 'thunder-guardian',
    category: 'superheroes',
    faceMode: 'open',
    eyeStyle: 'glow',
    skin: '#DFC2B2',
    browColor: '#4D3D35',
    eyeColor: '#7DD3FC',
    accentColor: '#E0F2FE',
    lipColor: '#7A8A99',
    lx: 43.5,
    rx: 57,
    eyeY: 34,
    browY: 30.2,
    eyeRx: 4.3,
    mx: 50.5,
    my: 46,
    mouthRx: 6.2,
    mouthRy: 3.3,
    reliefMotion: 'dramatic',
  },
  'shadow-falcon': {
    id: 'shadow-falcon',
    category: 'superheroes',
    faceMode: 'upper-mask',
    eyeStyle: 'glow',
    skin: '#DC9E74',
    maskColor: '#1F3147',
    browColor: '#3B587A',
    eyeColor: '#F59E0B',
    accentColor: '#FEF08A',
    lx: 45,
    rx: 63.5,
    eyeY: 41,
    browY: 35,
    eyeRx: 5.5,
    mx: 54,
    my: 58,
    mouthRx: 7.5,
    mouthRy: 4,
    reliefMotion: 'swagger',
  },
  'emerald-archer': {
    id: 'emerald-archer',
    category: 'superheroes',
    faceMode: 'open',
    eyeStyle: 'human',
    skin: '#E8AE8B',
    browColor: '#3A2418',
    eyeColor: '#22C55E',
    accentColor: '#86EFAC',
    lipColor: '#B86E58',
    lx: 42.5,
    rx: 58,
    eyeY: 35,
    browY: 31,
    eyeRx: 4.5,
    mx: 50,
    my: 49.5,
    mouthRx: 6.5,
    mouthRy: 3.5,
    reliefMotion: 'calm',
  },
  'frost-guardian': {
    id: 'frost-guardian',
    category: 'superheroes',
    faceMode: 'open',
    eyeStyle: 'glow',
    skin: '#B7DFEC',
    browColor: '#567A8B',
    eyeColor: '#67E8F9',
    accentColor: '#ECFEFF',
    lipColor: '#75A8BE',
    lx: 43,
    rx: 58,
    eyeY: 36,
    browY: 32.2,
    eyeRx: 4.5,
    mx: 50.5,
    my: 49.5,
    mouthRx: 6.5,
    mouthRy: 3.5,
    reliefMotion: 'graceful',
  },
  'cosmic-sentinel': {
    id: 'cosmic-sentinel',
    category: 'superheroes',
    faceMode: 'open',
    eyeStyle: 'glow',
    skin: '#745458',
    browColor: '#241724',
    eyeColor: '#E9D5FF',
    accentColor: '#C084FC',
    lipColor: '#5E3D4B',
    lx: 41.5,
    rx: 59,
    eyeY: 39,
    browY: 33.5,
    eyeRx: 5.0,
    mx: 50,
    my: 56.5,
    mouthRx: 7.2,
    mouthRy: 4.0,
    reliefMotion: 'graceful',
  },
  'nova-blade': {
    id: 'nova-blade',
    category: 'superheroes',
    faceMode: 'open',
    eyeStyle: 'human',
    skin: '#EBB296',
    browColor: '#1F1817',
    eyeColor: '#3B82F6',
    accentColor: '#93C5FD',
    lipColor: '#BA6D5A',
    lx: 42,
    rx: 58,
    eyeY: 35.5,
    browY: 31,
    eyeRx: 4.6,
    mx: 50,
    my: 51,
    mouthRx: 6.8,
    mouthRy: 3.6,
    reliefMotion: 'calm',
  },
  'silver-valkyrie': {
    id: 'silver-valkyrie',
    category: 'superheroes',
    faceMode: 'open',
    eyeStyle: 'human',
    skin: '#E7AF8F',
    browColor: '#352723',
    eyeColor: '#38BDF8',
    accentColor: '#BAE6FD',
    lipColor: '#B5725F',
    lx: 42.5,
    rx: 58,
    eyeY: 36.5,
    browY: 32.5,
    eyeRx: 4.5,
    mx: 50.5,
    my: 52,
    mouthRx: 6.5,
    mouthRy: 3.5,
    reliefMotion: 'graceful',
  },
  'neon-phantom': {
    id: 'neon-phantom',
    category: 'superheroes',
    faceMode: 'visor',
    eyeStyle: 'glow',
    skin: '#181A2A',
    maskColor: '#181A2A',
    browColor: '#22D3EE',
    eyeColor: '#F472B6',
    accentColor: '#38BDF8',
    lx: 43,
    rx: 57,
    eyeY: 36.5,
    browY: 31,
    eyeRx: 4.8,
    mx: 50,
    my: 51.5,
    mouthRx: 7.0,
    mouthRy: 3.8,
    reliefMotion: 'swagger',
  },
  'storm-queen': {
    id: 'storm-queen',
    category: 'superheroes',
    faceMode: 'open',
    eyeStyle: 'glow',
    skin: '#D29B7B',
    browColor: '#D6E2EE',
    eyeColor: '#7DD3FC',
    accentColor: '#E0F2FE',
    lipColor: '#9DB4CC',
    lx: 41,
    rx: 58,
    eyeY: 40,
    browY: 35,
    eyeRx: 4.8,
    mx: 49.5,
    my: 56.5,
    mouthRx: 7.0,
    mouthRy: 3.8,
    reliefMotion: 'graceful',
  },
  'titan-forge': {
    id: 'titan-forge',
    category: 'superheroes',
    faceMode: 'open',
    eyeStyle: 'human',
    skin: '#DC966F',
    mouthPatchColor: '#5B3824',
    browColor: '#2E1B12',
    eyeColor: '#94A3B8',
    accentColor: '#FDBA74',
    lx: 43.5,
    rx: 57.5,
    eyeY: 31.5,
    browY: 27.5,
    eyeRx: 4.0,
    mx: 50.5,
    my: 46,
    mouthRx: 7.5,
    mouthRy: 4.0,
    reliefMotion: 'dramatic',
  },

  // =========================================================================
  // 12 SUPERVILLAINS
  // =========================================================================
  'void-reaper': {
    id: 'void-reaper',
    category: 'supervillains',
    faceMode: 'skull-mask',
    eyeStyle: 'glow',
    skin: '#9AB2BC',
    maskColor: '#7D95A1',
    browColor: '#1E293B',
    eyeColor: '#67E8F9',
    accentColor: '#E0F2FE',
    lx: 41.5,
    rx: 59.5,
    eyeY: 42.5,
    browY: 37,
    eyeRx: 5.2,
    mx: 50.5,
    my: 60.5,
    mouthRx: 7.5,
    mouthRy: 4.5,
    reliefMotion: 'calm',
  },
  'crimson-viper': {
    id: 'crimson-viper',
    category: 'supervillains',
    faceMode: 'open',
    eyeStyle: 'glow',
    skin: '#DFBBA5',
    browColor: '#1F1212',
    eyeColor: '#FACC15',
    accentColor: '#FEF08A',
    lipColor: '#7F1D1D',
    lx: 40,
    rx: 59,
    eyeY: 41,
    browY: 35.5,
    eyeRx: 5.0,
    mx: 49.5,
    my: 59.5,
    mouthRx: 7.5,
    mouthRy: 3.8,
    reliefMotion: 'swagger',
  },
  'iron-tyrant': {
    id: 'iron-tyrant',
    category: 'supervillains',
    faceMode: 't-visor',
    eyeStyle: 'glow',
    skin: '#2B2B30',
    maskColor: '#2B2B30',
    browColor: '#9CA3AF',
    eyeColor: '#FB923C',
    accentColor: '#FDE047',
    lx: 41.5,
    rx: 58.5,
    eyeY: 43.5,
    browY: 38.5,
    eyeRx: 5.5,
    mx: 50,
    my: 56,
    mouthRx: 6.0,
    mouthRy: 3.5,
    reliefMotion: 'dramatic',
  },
  'dark-empress': {
    id: 'dark-empress',
    category: 'supervillains',
    faceMode: 'open',
    eyeStyle: 'glow',
    skin: '#DFCBE0',
    browColor: '#1A1024',
    eyeColor: '#D8B4FE',
    accentColor: '#F3E8FF',
    lipColor: '#5B2C5C',
    lx: 41,
    rx: 59,
    eyeY: 43.5,
    browY: 38.5,
    eyeRx: 4.8,
    mx: 50,
    my: 61,
    mouthRx: 7.2,
    mouthRy: 3.8,
    reliefMotion: 'graceful',
  },
  'shadow-wraith': {
    id: 'shadow-wraith',
    category: 'supervillains',
    faceMode: 'hood-shadow',
    eyeStyle: 'glow',
    skin: '#1C1F26',
    maskColor: '#161920',
    browColor: '#0A0D12',
    eyeColor: '#F87171',
    accentColor: '#FCA5A5',
    lx: 40,
    rx: 58.5,
    eyeY: 44.5,
    browY: 39,
    eyeRx: 5.2,
    mx: 49.5,
    my: 59,
    mouthRx: 7.0,
    mouthRy: 4.0,
    reliefMotion: 'swagger',
  },
  'toxic-baron': {
    id: 'toxic-baron',
    category: 'supervillains',
    faceMode: 'respirator',
    eyeStyle: 'glow',
    skin: '#B5AE96',
    browColor: '#232418',
    eyeColor: '#A3E635',
    accentColor: '#D9F99D',
    lx: 41,
    rx: 59,
    eyeY: 39,
    browY: 34.5,
    eyeRx: 4.6,
    mx: 50,
    my: 58,
    mouthRx: 7.0,
    mouthRy: 4.0,
    reliefMotion: 'swagger',
  },
  'frost-demon': {
    id: 'frost-demon',
    category: 'supervillains',
    faceMode: 'open',
    eyeStyle: 'glow',
    skin: '#B9E2F5',
    browColor: '#45738A',
    eyeColor: '#7DD3FC',
    accentColor: '#E0F2FE',
    lipColor: '#6D9BB2',
    lx: 42,
    rx: 59,
    eyeY: 47,
    browY: 42,
    eyeRx: 4.5,
    mx: 50.5,
    my: 65,
    mouthRx: 7.8,
    mouthRy: 4.0,
    reliefMotion: 'dramatic',
  },
  'chaos-king': {
    id: 'chaos-king',
    category: 'supervillains',
    faceMode: 'open',
    eyeStyle: 'glow',
    skin: '#C98C72',
    mouthPatchColor: '#8B5E4B',
    browColor: '#1F1412',
    eyeColor: '#FB923C',
    accentColor: '#FEF08A',
    lx: 41,
    rx: 58.5,
    eyeY: 47.5,
    browY: 43,
    eyeRx: 4.6,
    mx: 49.5,
    my: 64.5,
    mouthRx: 9.0,
    mouthRy: 4.5,
    reliefMotion: 'dramatic',
  },
  'phantom-jester': {
    id: 'phantom-jester',
    category: 'supervillains',
    faceMode: 'upper-mask',
    eyeStyle: 'glow',
    skin: '#D5CFDA',
    maskColor: '#5B2B72',
    browColor: '#F5C954',
    eyeColor: '#FDE047',
    accentColor: '#FEF9C3',
    lipColor: '#5B2B72',
    lx: 40.5,
    rx: 60.5,
    eyeY: 41.5,
    browY: 36,
    eyeRx: 4.8,
    mx: 50,
    my: 60.5,
    mouthRx: 9.5,
    mouthRy: 4.8,
    reliefMotion: 'swagger',
  },
  'eclipse-lord': {
    id: 'eclipse-lord',
    category: 'supervillains',
    faceMode: 'void-portal',
    eyeStyle: 'glow',
    skin: '#060506',
    maskColor: '#060506',
    browColor: '#FDBA74',
    eyeColor: '#FDE047',
    accentColor: '#F97316',
    lx: 44.5,
    rx: 55.5,
    eyeY: 41.5,
    browY: 37,
    eyeRx: 3.8,
    mx: 50,
    my: 49.5,
    mouthRx: 5.5,
    mouthRy: 3.2,
    reliefMotion: 'calm',
  },
  'venom-witch': {
    id: 'venom-witch',
    category: 'supervillains',
    faceMode: 'open',
    eyeStyle: 'glow',
    skin: '#C5D6B8',
    browColor: '#182418',
    eyeColor: '#BEF264',
    accentColor: '#ECFCCB',
    lipColor: '#233322',
    lx: 42,
    rx: 58,
    eyeY: 47,
    browY: 42.5,
    eyeRx: 4.5,
    mx: 50,
    my: 63.5,
    mouthRx: 6.8,
    mouthRy: 3.6,
    reliefMotion: 'graceful',
  },
  'nightmare-queen': {
    id: 'nightmare-queen',
    category: 'supervillains',
    faceMode: 'open',
    eyeStyle: 'glow',
    skin: '#DDD4E8',
    browColor: '#1E1826',
    eyeColor: '#E9D5FF',
    accentColor: '#FAF5FF',
    lipColor: '#3E324B',
    lx: 42,
    rx: 58.5,
    eyeY: 48.5,
    browY: 43,
    eyeRx: 4.6,
    mx: 50,
    my: 65.5,
    mouthRx: 6.8,
    mouthRy: 3.6,
    reliefMotion: 'graceful',
  },
};

export const ALL_COMIC_AVATAR_IDS: readonly string[] = [
  ...SUPERHERO_AVATAR_PROFILES.map((p) => p.id),
  ...SUPERVILLAIN_AVATAR_PROFILES.map((p) => p.id),
];

export type ComicExpressionArtworkMode =
  | 'base'
  | 'comic-penalty'
  | 'comic-relief'
  | 'comic-happy'
  | 'comic-taunt';

export interface ResolvedComicExpressionRender {
  anchor: ComicAvatarExpressionAnchor;
  artworkMode: ComicExpressionArtworkMode;
  activePenalty: PenaltyExpression | null;
  activeRelief: Exclude<ReliefAnimationFrame, 'idle'> | null;
  activeHappy: boolean;
  activeTaunt: RangVapasTauntVariant | null;
  effectiveIntensity: ExpressionIntensity;
  reliefMotion: ReliefMotionStyle;
}

/**
 * Pure deterministic resolver mapping any of the 24 superhero/supervillain avatars +
 * gameplay expression/relief/taunt state to its exact facial-expression overlay mode.
 * Used by both `BotAvatar.tsx` (local & remote players) and unit regression tests.
 */
export function resolveComicAvatarExpression(params: {
  avatarId: string;
  expression: FacialExpression | 'dizzy';
  expressionIntensity?: ExpressionIntensity;
  reliefFrame?: ReliefAnimationFrame;
  tauntVariant?: RangVapasTauntVariant | null;
}): ResolvedComicExpressionRender | null {
  const anchor = COMIC_AVATAR_EXPRESSION_ANCHORS[params.avatarId];
  if (!anchor) return null;

  const {
    expression,
    expressionIntensity = 0,
    reliefFrame = 'idle',
    tauntVariant = null,
  } = params;

  const isReliefActive =
    reliefFrame !== 'idle' &&
    expression !== 'donkey' &&
    expression !== 'happy';

  if (tauntVariant && expression !== 'donkey' && !isReliefActive) {
    return {
      anchor,
      artworkMode: 'comic-taunt',
      activePenalty: null,
      activeRelief: null,
      activeHappy: false,
      activeTaunt: tauntVariant,
      effectiveIntensity: 0,
      reliefMotion: anchor.reliefMotion,
    };
  }

  if (isReliefActive) {
    return {
      anchor,
      artworkMode: 'comic-relief',
      activePenalty: null,
      activeRelief: reliefFrame as Exclude<ReliefAnimationFrame, 'idle'>,
      activeHappy: false,
      activeTaunt: null,
      effectiveIntensity: 0,
      reliefMotion: anchor.reliefMotion,
    };
  }

  if (expression === 'happy') {
    return {
      anchor,
      artworkMode: 'comic-happy',
      activePenalty: null,
      activeRelief: null,
      activeHappy: true,
      activeTaunt: null,
      effectiveIntensity: 0,
      reliefMotion: anchor.reliefMotion,
    };
  }

  const activePenalty: PenaltyExpression | null =
    expression === 'annoyed' ||
    expression === 'shocked' ||
    expression === 'sad' ||
    expression === 'crying'
      ? expression
      : expression === 'donkey' || expression === 'dizzy'
        ? 'crying'
        : null;

  if (activePenalty) {
    const effectiveIntensity: ExpressionIntensity =
      expression === 'donkey'
        ? (Math.max(2, expressionIntensity) as ExpressionIntensity)
        : expression === 'dizzy'
          ? (Math.max(2, expressionIntensity) as ExpressionIntensity)
          : (Math.max(1, expressionIntensity) as ExpressionIntensity);

    return {
      anchor,
      artworkMode: 'comic-penalty',
      activePenalty,
      activeRelief: null,
      activeHappy: false,
      activeTaunt: null,
      effectiveIntensity,
      reliefMotion: anchor.reliefMotion,
    };
  }

  return {
    anchor,
    artworkMode: 'base',
    activePenalty: null,
    activeRelief: null,
    activeHappy: false,
    activeTaunt: null,
    effectiveIntensity: 0,
    reliefMotion: anchor.reliefMotion,
  };
}
