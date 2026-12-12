/**
 * Unbiased seating randomization utilities for Last Donkey rematches.
 *
 * Around a circular table, cyclic rotations such as [A, B, C] and [B, C, A]
 * produce the exact same clockwise turn order (A -> B -> C -> A) and the exact
 * same relative opponent order for every anchored player. For 3–6 player
 * rematches, rejection sampling over an unbiased Fisher-Yates shuffle excludes
 * all cyclic rotations of the previous clockwise order while remaining strictly
 * uniform over every valid new clockwise seating arrangement.
 */

export function createUnbiasedRng(): () => number {
  if (
    typeof globalThis.crypto !== 'undefined' &&
    typeof globalThis.crypto.getRandomValues === 'function'
  ) {
    const buffer = new Uint32Array(1);
    return () => {
      globalThis.crypto.getRandomValues(buffer);
      return buffer[0] / 0x1_0000_0000;
    };
  }
  return Math.random;
}

/**
 * Standard unbiased Fisher-Yates (Durstenfeld) shuffle.
 * Returns a new shallow-copied array without mutating the input.
 */
export function fisherYatesShuffle<T>(
  items: readonly T[],
  rng: () => number = Math.random
): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const raw = rng();
    const u = Number.isFinite(raw) ? Math.min(Math.max(raw, 0), 1 - Number.EPSILON) : 0;
    const j = Math.floor(u * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/**
 * Returns true if `prevIds` and `nextIds` represent the exact same circular
 * clockwise seating arrangement (including any cyclic rotation).
 */
export function hasSameClockwiseSeatingOrder(
  prevIds: readonly string[],
  nextIds: readonly string[]
): boolean {
  const n = prevIds.length;
  if (n !== nextIds.length) return false;
  if (n === 0) return true;

  const startIdx = nextIds.indexOf(prevIds[0]);
  if (startIdx === -1) return false;

  for (let offset = 0; offset < n; offset++) {
    if (nextIds[(startIdx + offset) % n] !== prevIds[offset]) {
      return false;
    }
  }
  return true;
}

/**
 * Returns opponents ordered strictly clockwise starting immediately after
 * `anchorPlayerId`, matching how the card table anchors the local player at
 * the bottom of their own screen.
 */
export function getClockwiseOpponentsForPlayer<T>(
  players: readonly T[],
  getId: (player: T) => string,
  anchorPlayerId: string
): T[] {
  const n = players.length;
  if (n <= 1) return [];
  const anchorIdx = players.findIndex((player) => getId(player) === anchorPlayerId);
  if (anchorIdx === -1) return [];
  const opponents: T[] = [];
  for (let offset = 1; offset < n; offset++) {
    opponents.push(players[(anchorIdx + offset) % n]);
  }
  return opponents;
}

const MAX_REJECTION_ATTEMPTS = 64;

/**
 * Randomizes clockwise seating order for a rematch using an unbiased
 * Fisher-Yates shuffle.
 *
 * - For <= 1 player: returns a shallow copy.
 * - For 2 players: runs Fisher-Yates directly (relative clockwise order cannot
 *   change between two players, so we never loop or reject).
 * - For >= 3 players: uses rejection sampling so the new arrangement never
 *   repeats the exact previous clockwise seating order (including cyclic
 *   rotations), preserving uniform probabilities across all N! - N valid
 *   permutations. Includes a deterministic swap fallback only if a degenerate
 *   constant RNG prevents convergence within 64 draws.
 */
export function randomizeRematchSeatingOrder<T>(
  seats: readonly T[],
  getId: (seat: T) => string,
  previousOrderIds?: readonly string[],
  rng: () => number = createUnbiasedRng()
): T[] {
  if (seats.length <= 1) {
    return [...seats];
  }

  if (seats.length === 2) {
    return fisherYatesShuffle(seats, rng);
  }

  const prevIds =
    previousOrderIds && previousOrderIds.length === seats.length
      ? previousOrderIds
      : seats.map(getId);

  let candidate: T[] = [...seats];
  for (let attempt = 0; attempt < MAX_REJECTION_ATTEMPTS; attempt++) {
    candidate = fisherYatesShuffle(seats, rng);
    const candidateIds = candidate.map(getId);
    if (!hasSameClockwiseSeatingOrder(prevIds, candidateIds)) {
      return candidate;
    }
  }

  // Deterministic safety fallback (only reachable with a degenerate constant RNG):
  // Swapping indices 1 and 2 changes the clockwise successor of candidate[0],
  // which guarantees a distinct clockwise seating order for any N >= 3 with unique IDs.
  const fallback = [...candidate];
  [fallback[1], fallback[2]] = [fallback[2], fallback[1]];
  return fallback;
}
