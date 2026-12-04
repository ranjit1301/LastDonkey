export type TableEmojiId =
  | 'laugh'
  | 'tease'
  | 'revenge'
  | 'cry'
  | 'angry'
  | 'shock'
  | 'applause'
  | 'donkey'
  | 'fire'
  | 'oops';

export interface TableEmojiDef {
  id: TableEmojiId;
  emoji: string;
  label: string;
  accentBg: string;
  accentBorder: string;
}

export const EMOJI_COOLDOWN_MS = 2500;
export const EMOJI_DISPLAY_DURATION_MS = 3200;

export const TABLE_EMOJIS: readonly TableEmojiDef[] = [
  {
    id: 'laugh',
    emoji: '😂',
    label: 'Laugh',
    accentBg: '#FEF08A',
    accentBorder: '#F59E0B',
  },
  {
    id: 'tease',
    emoji: '😜',
    label: 'Tease',
    accentBg: '#FDE68A',
    accentBorder: '#D97706',
  },
  {
    id: 'revenge',
    emoji: '😈',
    label: 'Revenge',
    accentBg: '#DDD6FE',
    accentBorder: '#7C3AED',
  },
  {
    id: 'cry',
    emoji: '😭',
    label: 'Crying',
    accentBg: '#BAE6FD',
    accentBorder: '#0284C7',
  },
  {
    id: 'angry',
    emoji: '😡',
    label: 'Angry',
    accentBg: '#FECACA',
    accentBorder: '#DC2626',
  },
  {
    id: 'shock',
    emoji: '😱',
    label: 'Shocked',
    accentBg: '#FED7AA',
    accentBorder: '#EA580C',
  },
  {
    id: 'applause',
    emoji: '👏',
    label: 'Bravo',
    accentBg: '#BBF7D0',
    accentBorder: '#16A34A',
  },
  {
    id: 'donkey',
    emoji: '🫏',
    label: 'Donkey!',
    accentBg: '#FDE68A',
    accentBorder: '#B45309',
  },
  {
    id: 'fire',
    emoji: '🔥',
    label: 'On Fire',
    accentBg: '#FFEDD5',
    accentBorder: '#EA580C',
  },
  {
    id: 'oops',
    emoji: '😬',
    label: 'Oops!',
    accentBg: '#E2E8F0',
    accentBorder: '#475569',
  },
];

const TABLE_EMOJI_MAP: Readonly<Record<string, TableEmojiDef>> = Object.fromEntries(
  TABLE_EMOJIS.map((item) => [item.id, item])
);

export function isValidTableEmojiId(id: unknown): id is TableEmojiId {
  return typeof id === 'string' && Object.prototype.hasOwnProperty.call(TABLE_EMOJI_MAP, id);
}

export function getTableEmojiById(id: string | null | undefined): TableEmojiDef | null {
  if (!id || !isValidTableEmojiId(id)) return null;
  return TABLE_EMOJI_MAP[id];
}
