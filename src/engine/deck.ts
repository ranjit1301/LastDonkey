import type { Card, Rank, Suit } from './types.ts';

export const SUITS: readonly Suit[] = ['spades', 'hearts', 'clubs', 'diamonds'];
export const RANKS: readonly Rank[] = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14];

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 12;
export const SINGLE_DECK_MAX_PLAYERS = 6;

export const ACE_OF_SPADES_ID = 'spades-14';
export const SECOND_ACE_OF_SPADES_ID = 'd2-spades-14';

export const SUIT_SYMBOLS: Record<Suit, string> = {
  spades: '♠',
  hearts: '♥',
  diamonds: '♦',
  clubs: '♣',
};

export const SUIT_NAMES: Record<Suit, string> = {
  spades: 'Spades',
  hearts: 'Hearts',
  diamonds: 'Diamonds',
  clubs: 'Clubs',
};

export function getDeckCountForPlayerCount(playerCount: number): 1 | 2 {
  return playerCount > SINGLE_DECK_MAX_PLAYERS ? 2 : 1;
}

export function getTotalCardCountForPlayerCount(playerCount: number): number {
  return getDeckCountForPlayerCount(playerCount) * 52;
}

export function formatRank(rank: Rank): string {
  switch (rank) {
    case 14:
      return 'A';
    case 13:
      return 'K';
    case 12:
      return 'Q';
    case 11:
      return 'J';
    default:
      return String(rank);
  }
}

export function formatCard(card: Card): string {
  return `${formatRank(card.rank)}${SUIT_SYMBOLS[card.suit]}`;
}

export function isRedSuit(suit: Suit): boolean {
  return suit === 'hearts' || suit === 'diamonds';
}

export function makeCard(suit: Suit, rank: Rank, deckIndex: 1 | 2 = 1): Card {
  return {
    id: deckIndex === 2 ? `d2-${suit}-${rank}` : `${suit}-${rank}`,
    suit,
    rank,
  };
}

/**
 * Creates a standard 52-card deck with no jokers.
 */
export function createDeck(deckIndex: 1 | 2 = 1): Card[] {
  const deck: Card[] = [];
  for (const suit of SUITS) {
    for (const rank of RANKS) {
      deck.push(makeCard(suit, rank, deckIndex));
    }
  }
  return deck;
}

/**
 * Creates a 104-card double deck (two standard 52-card decks, no jokers),
 * giving every physical card a unique internal ID while keeping suit/rank visuals identical.
 */
export function createDoubleDeck(): Card[] {
  return [...createDeck(1), ...createDeck(2)];
}

/**
 * Automatically selects 1 deck (52 cards) for 2–6 players and 2 decks (104 cards) for 7–12 players.
 */
export function createDeckForPlayerCount(playerCount: number): Card[] {
  return getDeckCountForPlayerCount(playerCount) === 2 ? createDoubleDeck() : createDeck(1);
}

/**
 * Returns a new shuffled copy of the deck using Fisher-Yates.
 * Accepts an optional rng function returning [0, 1) for deterministic testing.
 */
export function shuffleDeck(deck: readonly Card[], rng: () => number = Math.random): Card[] {
  const copy = [...deck];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const temp = copy[i];
    copy[i] = copy[j];
    copy[j] = temp;
  }
  return copy;
}

/**
 * Deals all cards as evenly as possible among 2 to 12 players.
 * Extra cards go to the earliest seats in dealing order:
 * - 2–6 players (1 deck / 52 cards): [26,26], [18,17,17], [13x4], [11,11,10,10,10], [9x4,8x2]
 * - 7–12 players (2 decks / 104 cards): 7:[15x6,14], 8:[13x8], 9:[12x5,11x4], 10:[11x4,10x6], 11:[10x5,9x6], 12:[9x8,8x4]
 */
export function dealCards(deck: readonly Card[], playerCount: number): Card[][] {
  if (!Number.isInteger(playerCount) || playerCount < MIN_PLAYERS || playerCount > MAX_PLAYERS) {
    throw new Error(
      `Last Donkey requires between ${MIN_PLAYERS} and ${MAX_PLAYERS} players (received ${playerCount}).`
    );
  }

  const hands: Card[][] = Array.from({ length: playerCount }, () => []);
  for (let i = 0; i < deck.length; i++) {
    hands[i % playerCount].push(deck[i]);
  }
  return hands;
}

const SUIT_SORT_ORDER: Record<Suit, number> = {
  spades: 0,
  hearts: 1,
  clubs: 2,
  diamonds: 3,
};

/**
 * Sorts a hand cleanly by suit (alternating black/red) and rank,
 * keeping duplicate cards from double-deck games deterministically ordered.
 */
export function sortHand(cards: readonly Card[], order: 'desc' | 'asc' = 'desc'): Card[] {
  return [...cards].sort((a, b) => {
    const suitDiff = SUIT_SORT_ORDER[a.suit] - SUIT_SORT_ORDER[b.suit];
    if (suitDiff !== 0) return suitDiff;
    const rankDiff = order === 'desc' ? b.rank - a.rank : a.rank - b.rank;
    if (rankDiff !== 0) return rankDiff;
    return a.id.localeCompare(b.id);
  });
}

/**
 * Returns the exact expected card count per player for a given player count (2–12 players).
 */
export function getDealingCounts(playerCount: number): number[] {
  if (!Number.isInteger(playerCount) || playerCount < MIN_PLAYERS || playerCount > MAX_PLAYERS) {
    return [];
  }
  const totalCards = getTotalCardCountForPlayerCount(playerCount);
  const base = Math.floor(totalCards / playerCount);
  const remainder = totalCards % playerCount;
  return Array.from({ length: playerCount }, (_, idx) => (idx < remainder ? base + 1 : base));
}
