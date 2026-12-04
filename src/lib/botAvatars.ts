/**
 * Authoritative catalog of all Last Donkey character avatars:
 * - 12 Classic fictional Indian-inspired caricature avatars (used for default bots & players)
 * - 12 Superheroes original semi-realistic comic-book avatars
 * - 12 Supervillains original semi-realistic comic-book avatars
 *
 * Pure TypeScript (zero React/DOM/image imports) so both Node server (roomManager.ts,
 * profileStore.ts) and browser UI components share identical IDs, names, personalities, and colors.
 */

export type AvatarCategory = 'classic' | 'superheroes' | 'supervillains';

export interface BotAvatarProfile {
  readonly id: string;
  readonly name: string;
  readonly personality: string;
  readonly category: AvatarCategory;
  readonly sheet?: 1 | 2 | 3;
  readonly col?: 0 | 1;
  readonly row?: 0 | 1;
  readonly imageUrl?: string;
  readonly accentColor: string;
  readonly bgColor: string;
}

export interface ClassicBotAvatarProfile extends BotAvatarProfile {
  readonly category: 'classic';
  readonly sheet: 1 | 2 | 3;
  readonly col: 0 | 1;
  readonly row: 0 | 1;
}

export interface ComicAvatarProfile extends BotAvatarProfile {
  readonly category: 'superheroes' | 'supervillains';
  readonly imageUrl: string;
}

export const BOT_AVATAR_PROFILES: readonly ClassicBotAvatarProfile[] = [
  {
    id: 'chotu-chaiwala',
    name: 'Chotu Chaiwala',
    personality: 'Stylish and witty',
    category: 'classic',
    sheet: 1,
    col: 0,
    row: 0,
    accentColor: '#D98E1F',
    bgColor: '#D9A024',
  },
  {
    id: 'surili',
    name: 'Surili',
    personality: 'Dramatic singer',
    category: 'classic',
    sheet: 1,
    col: 1,
    row: 0,
    accentColor: '#D63B6B',
    bgColor: '#D93B6B',
  },
  {
    id: 'babloo-uncle',
    name: 'Babloo Uncle',
    personality: 'Overreacts to everything',
    category: 'classic',
    sheet: 1,
    col: 0,
    row: 1,
    accentColor: '#E5B22B',
    bgColor: '#E7B429',
  },
  {
    id: 'rocky-raja',
    name: 'Rocky Raja',
    personality: 'Overconfident superstar',
    category: 'classic',
    sheet: 1,
    col: 1,
    row: 1,
    accentColor: '#1B6685',
    bgColor: '#186382',
  },
  {
    id: 'gappu',
    name: 'Gappu',
    personality: 'Food-loving character',
    category: 'classic',
    sheet: 2,
    col: 0,
    row: 0,
    accentColor: '#F39C2A',
    bgColor: '#F4A333',
  },
  {
    id: 'pappu-viral',
    name: 'Pappu Viral',
    personality: 'Funny and unpredictable',
    category: 'classic',
    sheet: 2,
    col: 1,
    row: 0,
    accentColor: '#2CB5C9',
    bgColor: '#36B8C9',
  },
  {
    id: 'selfie-sona',
    name: 'Selfie Sona',
    personality: 'Loves attention',
    category: 'classic',
    sheet: 2,
    col: 0,
    row: 1,
    accentColor: '#F48C72',
    bgColor: '#F5937A',
  },
  {
    id: 'wifi-baba',
    name: 'WiFi Baba',
    personality: 'Wise but quirky',
    category: 'classic',
    sheet: 2,
    col: 1,
    row: 1,
    accentColor: '#946AD9',
    bgColor: '#9872DA',
  },
  {
    id: 'kallu-kaka',
    name: 'Kallu Kaka',
    personality: 'Friendly and cheerful',
    category: 'classic',
    sheet: 3,
    col: 0,
    row: 0,
    accentColor: '#3BA366',
    bgColor: '#48B173',
  },
  {
    id: 'mishra-ji',
    name: 'Mishra Ji',
    personality: 'Knows everything',
    category: 'classic',
    sheet: 3,
    col: 1,
    row: 0,
    accentColor: '#D7A561',
    bgColor: '#E3B474',
  },
  {
    id: 'dhamaka-don',
    name: 'Dhamaka Don',
    personality: 'Overconfident entertainer',
    category: 'classic',
    sheet: 3,
    col: 0,
    row: 1,
    accentColor: '#8B2349',
    bgColor: '#8A2347',
  },
  {
    id: 'hasmukh-didi',
    name: 'Hasmukh Didi',
    personality: 'Laughs at everything',
    category: 'classic',
    sheet: 3,
    col: 1,
    row: 1,
    accentColor: '#EE9B12',
    bgColor: '#EE9A11',
  },
] as const;

export const SUPERHERO_AVATAR_PROFILES: readonly ComicAvatarProfile[] = [
  {
    id: 'solar-knight',
    name: 'Solar Knight',
    personality: 'Radiant champion of dawn',
    category: 'superheroes',
    imageUrl: '/assets/avatars/superheroes/solar-knight.jpg',
    accentColor: '#D98E1F',
    bgColor: '#C87D14',
  },
  {
    id: 'thunder-guardian',
    name: 'Thunder Guardian',
    personality: 'Storm-forged protector',
    category: 'superheroes',
    imageUrl: '/assets/avatars/superheroes/thunder-guardian.jpg',
    accentColor: '#2563EB',
    bgColor: '#1D4ED8',
  },
  {
    id: 'shadow-falcon',
    name: 'Shadow Falcon',
    personality: 'Silent rooftop tactician',
    category: 'superheroes',
    imageUrl: '/assets/avatars/superheroes/shadow-falcon.jpg',
    accentColor: '#4F46E5',
    bgColor: '#312E81',
  },
  {
    id: 'crimson-phoenix',
    name: 'Crimson Phoenix',
    personality: 'Blazing skyward defender',
    category: 'superheroes',
    imageUrl: '/assets/avatars/superheroes/crimson-phoenix.jpg',
    accentColor: '#DC2626',
    bgColor: '#991B1B',
  },
  {
    id: 'frost-guardian',
    name: 'Frost Guardian',
    personality: 'Calm glacial shieldbearer',
    category: 'superheroes',
    imageUrl: '/assets/avatars/superheroes/frost-guardian.jpg',
    accentColor: '#0891B2',
    bgColor: '#155E75',
  },
  {
    id: 'titan-forge',
    name: 'Titan Forge',
    personality: 'Unbreakable master smith',
    category: 'superheroes',
    imageUrl: '/assets/avatars/superheroes/titan-forge.jpg',
    accentColor: '#EA580C',
    bgColor: '#9A3412',
  },
  {
    id: 'storm-queen',
    name: 'Storm Queen',
    personality: 'Regal ruler of tempests',
    category: 'superheroes',
    imageUrl: '/assets/avatars/superheroes/storm-queen.jpg',
    accentColor: '#3B82F6',
    bgColor: '#1E3A8A',
  },
  {
    id: 'neon-phantom',
    name: 'Neon Phantom',
    personality: 'Cyberpunk streak of light',
    category: 'superheroes',
    imageUrl: '/assets/avatars/superheroes/neon-phantom.jpg',
    accentColor: '#C026D3',
    bgColor: '#581C87',
  },
  {
    id: 'cosmic-sentinel',
    name: 'Cosmic Sentinel',
    personality: 'Starlight watchman',
    category: 'superheroes',
    imageUrl: '/assets/avatars/superheroes/cosmic-sentinel.jpg',
    accentColor: '#7C3AED',
    bgColor: '#4C1D95',
  },
  {
    id: 'emerald-archer',
    name: 'Emerald Archer',
    personality: 'Unerring forest marksman',
    category: 'superheroes',
    imageUrl: '/assets/avatars/superheroes/emerald-archer.jpg',
    accentColor: '#16A34A',
    bgColor: '#14532D',
  },
  {
    id: 'nova-blade',
    name: 'Nova Blade',
    personality: 'Fearless starlight duelist',
    category: 'superheroes',
    imageUrl: '/assets/avatars/superheroes/nova-blade.jpg',
    accentColor: '#E11D48',
    bgColor: '#1E293B',
  },
  {
    id: 'silver-valkyrie',
    name: 'Silver Valkyrie',
    personality: 'Winged steel vanguard',
    category: 'superheroes',
    imageUrl: '/assets/avatars/superheroes/silver-valkyrie.jpg',
    accentColor: '#0284C7',
    bgColor: '#334155',
  },
] as const;

export const SUPERVILLAIN_AVATAR_PROFILES: readonly ComicAvatarProfile[] = [
  {
    id: 'chaos-king',
    name: 'Chaos King',
    personality: 'Volcanic sovereign of disorder',
    category: 'supervillains',
    imageUrl: '/assets/avatars/supervillains/chaos-king.jpg',
    accentColor: '#DC2626',
    bgColor: '#450A0A',
  },
  {
    id: 'dark-empress',
    name: 'Dark Empress',
    personality: 'Imperious mistress of shadow',
    category: 'supervillains',
    imageUrl: '/assets/avatars/supervillains/dark-empress.jpg',
    accentColor: '#9333EA',
    bgColor: '#3B0764',
  },
  {
    id: 'void-reaper',
    name: 'Void Reaper',
    personality: 'Silent abyssal harbinger',
    category: 'supervillains',
    imageUrl: '/assets/avatars/supervillains/void-reaper.jpg',
    accentColor: '#06B6D4',
    bgColor: '#0F172A',
  },
  {
    id: 'crimson-viper',
    name: 'Crimson Viper',
    personality: 'Cunning scarlet schemer',
    category: 'supervillains',
    imageUrl: '/assets/avatars/supervillains/crimson-viper.jpg',
    accentColor: '#BE123C',
    bgColor: '#4C0519',
  },
  {
    id: 'toxic-baron',
    name: 'Toxic Baron',
    personality: 'Alchemical master of fumes',
    category: 'supervillains',
    imageUrl: '/assets/avatars/supervillains/toxic-baron.jpg',
    accentColor: '#84CC16',
    bgColor: '#1A2E05',
  },
  {
    id: 'phantom-jester',
    name: 'Phantom Jester',
    personality: 'Theatrical wild-card trickster',
    category: 'supervillains',
    imageUrl: '/assets/avatars/supervillains/phantom-jester.jpg',
    accentColor: '#A855F7',
    bgColor: '#1E1B4B',
  },
  {
    id: 'iron-tyrant',
    name: 'Iron Tyrant',
    personality: 'Relentless dreadnought warlord',
    category: 'supervillains',
    imageUrl: '/assets/avatars/supervillains/iron-tyrant.jpg',
    accentColor: '#EA580C',
    bgColor: '#27272A',
  },
  {
    id: 'nightmare-queen',
    name: 'Nightmare Queen',
    personality: 'Weaver of midnight illusions',
    category: 'supervillains',
    imageUrl: '/assets/avatars/supervillains/nightmare-queen.jpg',
    accentColor: '#8B5CF6',
    bgColor: '#1E1038',
  },
  {
    id: 'frost-demon',
    name: 'Frost Demon',
    personality: 'Ruinous winter fiend',
    category: 'supervillains',
    imageUrl: '/assets/avatars/supervillains/frost-demon.jpg',
    accentColor: '#0EA5E9',
    bgColor: '#0C4A6E',
  },
  {
    id: 'shadow-wraith',
    name: 'Shadow Wraith',
    personality: 'Elusive phantom of smoke',
    category: 'supervillains',
    imageUrl: '/assets/avatars/supervillains/shadow-wraith.jpg',
    accentColor: '#EF4444',
    bgColor: '#18181B',
  },
  {
    id: 'venom-witch',
    name: 'Venom Witch',
    personality: 'Sinister briar enchantress',
    category: 'supervillains',
    imageUrl: '/assets/avatars/supervillains/venom-witch.jpg',
    accentColor: '#22C55E',
    bgColor: '#052E16',
  },
  {
    id: 'eclipse-lord',
    name: 'Eclipse Lord',
    personality: 'Conqueror of darkened suns',
    category: 'supervillains',
    imageUrl: '/assets/avatars/supervillains/eclipse-lord.jpg',
    accentColor: '#F59E0B',
    bgColor: '#1C1917',
  },
] as const;

export const ALL_CHARACTER_AVATARS: readonly BotAvatarProfile[] = [
  ...BOT_AVATAR_PROFILES,
  ...SUPERHERO_AVATAR_PROFILES,
  ...SUPERVILLAIN_AVATAR_PROFILES,
];

export interface AvatarCategoryInfo {
  readonly id: AvatarCategory;
  readonly label: string;
  readonly description: string;
  readonly profiles: readonly BotAvatarProfile[];
}

export const AVATAR_PACK_CATEGORIES: readonly AvatarCategoryInfo[] = [
  {
    id: 'classic',
    label: 'Classic',
    description: '12 original Last Donkey caricatures',
    profiles: BOT_AVATAR_PROFILES,
  },
  {
    id: 'superheroes',
    label: 'Superheroes',
    description: '12 original comic-book heroes',
    profiles: SUPERHERO_AVATAR_PROFILES,
  },
  {
    id: 'supervillains',
    label: 'Supervillains',
    description: '12 original comic-book villains',
    profiles: SUPERVILLAIN_AVATAR_PROFILES,
  },
] as const;

export function getAvatarsByCategory(category: AvatarCategory): readonly BotAvatarProfile[] {
  switch (category) {
    case 'superheroes':
      return SUPERHERO_AVATAR_PROFILES;
    case 'supervillains':
      return SUPERVILLAIN_AVATAR_PROFILES;
    default:
      return BOT_AVATAR_PROFILES;
  }
}

export const BOT_AVATAR_NAMES: readonly string[] = BOT_AVATAR_PROFILES.map((p) => p.name);

const PROFILE_BY_ID = new Map<string, BotAvatarProfile>(
  ALL_CHARACTER_AVATARS.map((p) => [p.id, p])
);

const PROFILE_BY_NAME_LOWER = new Map<string, BotAvatarProfile>(
  ALL_CHARACTER_AVATARS.map((p) => [p.name.toLowerCase(), p])
);

export function getBotAvatarById(id?: string | null): BotAvatarProfile | null {
  if (!id) return null;
  return PROFILE_BY_ID.get(id) ?? null;
}

export function getBotAvatarByName(name?: string | null): BotAvatarProfile | null {
  if (!name) return null;
  return PROFILE_BY_NAME_LOWER.get(name.trim().toLowerCase()) ?? null;
}

export function isBotAvatarName(name?: string | null): boolean {
  return getBotAvatarByName(name) !== null;
}

export function isValidCharacterAvatarId(id?: string | null): boolean {
  return getBotAvatarById(id) !== null;
}

/**
 * Resolves the character avatar profile for any player or seat (both human and bot):
 * - Explicit `avatarId` / `botAvatarId` works for BOTH human and bot players (all 36 avatars).
 * - Name-based and deterministic hash fallbacks apply strictly to bots so a human
 *   without an assigned character never accidentally matches a bot by display name.
 */
export function resolveCharacterAvatar(player: {
  type?: 'human' | 'bot';
  avatarId?: string | null;
  botAvatarId?: string | null;
  name?: string | null;
  id?: string | null;
}): BotAvatarProfile | null {
  const explicitId = player.avatarId ?? player.botAvatarId;
  const byId = getBotAvatarById(explicitId);
  if (byId) return byId;

  if (player.type === 'human') {
    return null;
  }

  const byName = getBotAvatarByName(player.name);
  if (byName) return byName;

  // Deterministic fallback for legacy/custom-named bots so they still show a stable caricature
  const seed = (player.id || player.name || 'bot').trim();
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return ALL_CHARACTER_AVATARS[hash % ALL_CHARACTER_AVATARS.length];
}

/**
 * Backward-compatible alias for resolving character avatars.
 * Matches explicit avatarId/botAvatarId for both humans and bots; falls back by name/hash only for bots.
 */
export function resolveBotAvatar(player: {
  type?: 'human' | 'bot';
  avatarId?: string | null;
  botAvatarId?: string | null;
  name?: string | null;
  id?: string | null;
}): BotAvatarProfile | null {
  return resolveCharacterAvatar(player);
}

export interface PickBotAvatarOptions {
  usedAvatarIds?: Iterable<string | null | undefined>;
  usedNames?: Iterable<string | null | undefined>;
  rng?: () => number;
}

export interface PickCharacterAvatarOptions extends PickBotAvatarOptions {
  /** Saved avatar ID from a future registered player profile (highest precedence when valid & unused) */
  savedAvatarId?: string | null;
  /** Guest-chosen avatar ID from pre-join selection or localStorage */
  preferredAvatarId?: string | null;
}

export interface PickCharacterAvatarResult {
  profile: BotAvatarProfile;
  /** True when the player explicitly requested an avatar that was already taken in the room */
  wasReassigned: boolean;
}

/**
 * Picks a random unique bot avatar profile from all 36 characters
 * (12 classic, 12 superheroes, 12 supervillains) not currently in use in the room/lobby.
 * Avoids both duplicate avatar IDs and case-insensitive collisions with existing player names.
 */
export function pickUniqueBotAvatar(options: PickBotAvatarOptions = {}): BotAvatarProfile {
  const rng = options.rng ?? Math.random;
  const usedIds = new Set<string>();
  if (options.usedAvatarIds) {
    for (const id of options.usedAvatarIds) {
      if (id) usedIds.add(id);
    }
  }

  const usedNamesLower = new Set<string>();
  if (options.usedNames) {
    for (const name of options.usedNames) {
      if (name && name.trim()) {
        usedNamesLower.add(name.trim().toLowerCase());
      }
    }
  }

  const strictCandidates = ALL_CHARACTER_AVATARS.filter(
    (p) => !usedIds.has(p.id) && !usedNamesLower.has(p.name.toLowerCase())
  );
  if (strictCandidates.length > 0) {
    const idx = Math.floor(rng() * strictCandidates.length) % strictCandidates.length;
    return strictCandidates[idx];
  }

  const idCandidates = ALL_CHARACTER_AVATARS.filter((p) => !usedIds.has(p.id));
  if (idCandidates.length > 0) {
    const idx = Math.floor(rng() * idCandidates.length) % idCandidates.length;
    return idCandidates[idx];
  }

  const fallbackIdx = Math.floor(rng() * ALL_CHARACTER_AVATARS.length) % ALL_CHARACTER_AVATARS.length;
  return ALL_CHARACTER_AVATARS[fallbackIdx];
}

/**
 * Resolves a unique character avatar for a human or bot seat:
 * 1. Honors registered `savedAvatarId` (future account integration) if valid and unused in the room.
 * 2. Honors guest `preferredAvatarId` if valid and unused in the room.
 * 3. Otherwise automatically assigns an unused character from the full 36-avatar pool.
 */
export function pickUniqueCharacterAvatar(
  options: PickCharacterAvatarOptions = {}
): PickCharacterAvatarResult {
  const usedIds = new Set<string>();
  if (options.usedAvatarIds) {
    for (const id of options.usedAvatarIds) {
      if (id) usedIds.add(id);
    }
  }

  const requestedProfile =
    getBotAvatarById(options.savedAvatarId) ?? getBotAvatarById(options.preferredAvatarId);

  if (requestedProfile && !usedIds.has(requestedProfile.id)) {
    return { profile: requestedProfile, wasReassigned: false };
  }

  const assigned = pickUniqueBotAvatar({
    usedAvatarIds: usedIds,
    usedNames: options.usedNames,
    rng: options.rng,
  });

  return {
    profile: assigned,
    wasReassigned: Boolean(requestedProfile && requestedProfile.id !== assigned.id),
  };
}

/**
 * Picks `count` unique bot avatar profiles in one pass (guarantees zero duplicates up to 12).
 */
export function pickUniqueBotAvatars(
  count: number,
  options: PickBotAvatarOptions = {}
): BotAvatarProfile[] {
  const usedIds = new Set<string>();
  if (options.usedAvatarIds) {
    for (const id of options.usedAvatarIds) {
      if (id) usedIds.add(id);
    }
  }
  const usedNames = new Set<string>();
  if (options.usedNames) {
    for (const name of options.usedNames) {
      if (name && name.trim()) usedNames.add(name.trim().toLowerCase());
    }
  }

  const picked: BotAvatarProfile[] = [];
  for (let i = 0; i < count; i++) {
    const profile = pickUniqueBotAvatar({
      usedAvatarIds: usedIds,
      usedNames,
      rng: options.rng,
    });
    picked.push(profile);
    usedIds.add(profile.id);
    usedNames.add(profile.name.toLowerCase());
  }
  return picked;
}
