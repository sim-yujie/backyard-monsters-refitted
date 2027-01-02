import { encodeNumbers, type SightPart } from "../../../game-rules/maproom/sightCells.js";

/**
 * What the server remembers so that a map holding an older sight is sent only
 * what changed (`docs/design/fog-of-war.md` §5.2). Both memories have a hard
 * limit and hold nothing that matters: with an older sight forgotten (the
 * limit, a restart), the map is sent the whole set once.
 */

/** What one remembered change or set costs on top of its numbers (strings, objects), counted in numbers. */
const OVERHEAD = 64;

/** Most numbers one alliance's changes may take (4 bytes each): some hundred takeovers at the edge of its ground. */
export const ALLIANCE_HISTORY_LIMIT = 32_768;
/** Most numbers every alliance's changes may take together: 16 MB. */
export const ALL_HISTORY_LIMIT = 4_194_304;
/** Most numbers the players' own sets may take together: 16 MB. */
export const PLAYER_SETS_LIMIT = 4_194_304;

/** A delta this short is sent without asking whether the whole set would be shorter. */
const SURELY_SHORT = 2_048;

/** The shorter of a change and the whole set. */
export const shorterPart = (toggles: ArrayLike<number>, whole: () => string): SightPart => {
  const delta = encodeNumbers(toggles);
  if (delta.length <= SURELY_SHORT) return { d: delta };
  const all = whole();
  return all.length <= delta.length ? { w: 1, d: all } : { d: delta };
};

interface Change {
  from: string;
  cells: Uint32Array;
}

/** Histories holding anything, least recently added to first. */
const histories = new Set<SightHistory>();
let held = 0;

/** One alliance's lit cells through time: which cells each new version toggled. */
export class SightHistory {
  private changes: Change[] = [];
  private cost = 0;

  /** The set went from version `from` to the next by toggling `cells`. */
  add(from: string, cells: Iterable<number>): void {
    const change = { from, cells: Uint32Array.from(cells) };
    this.changes.push(change);
    this.count(change.cells.length + OVERHEAD);
    while (this.cost > ALLIANCE_HISTORY_LIMIT) this.count(-(this.changes.shift()!.cells.length + OVERHEAD));
    histories.delete(this);
    if (this.changes.length) histories.add(this);
    for (const oldest of histories) {
      if (held <= ALL_HISTORY_LIMIT) break;
      oldest.clear();
    }
  }

  /** The cells to toggle to come from version `from` to now, in rising order; null when it is not remembered. */
  since(from: string): Uint32Array | null {
    const first = this.changes.findLastIndex((change) => change.from === from);
    if (first < 0) return null;
    const toggled = new Set<number>();
    for (let i = first; i < this.changes.length; i++) {
      for (const cell of this.changes[i]!.cells) if (!toggled.delete(cell)) toggled.add(cell);
    }
    return Uint32Array.from(toggled).sort();
  }

  clear(): void {
    this.changes = [];
    this.count(-this.cost);
    histories.delete(this);
  }

  private count(by: number): void {
    this.cost += by;
    held += by;
  }
}

/** The sets sent to players lately, by player, set and version; least recently used first. */
const playerSets = new Map<string, Uint32Array>();
let playerNumbers = 0;

const remember = (key: string, numbers: Uint32Array): void => {
  const known = playerSets.get(key);
  playerSets.delete(key);
  playerSets.set(key, known ?? numbers);
  if (known) return;
  playerNumbers += numbers.length + OVERHEAD;
  for (const [oldest, { length }] of playerSets) {
    if (playerNumbers <= PLAYER_SETS_LIMIT) break;
    playerSets.delete(oldest);
    playerNumbers -= length + OVERHEAD;
  }
};

/** The numbers in one sorted list and not the other. */
const symmetricDifference = (a: Uint32Array, b: Uint32Array): number[] => {
  const out: number[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    const left = a[i] ?? Infinity;
    const right = b[j] ?? Infinity;
    if (left === right) {
      i += 1;
      j += 1;
    } else if (left < right) {
      out.push(left);
      i += 1;
    } else {
      out.push(right);
      j += 1;
    }
  }
  return out;
};

/**
 * What a player holding version `have` of one of their own sets is sent for
 * `version` of it, which is remembered for next time. Undefined when it is the
 * one they hold.
 *
 * Kept per player on purpose: a version is a fingerprint, so a memory shared
 * between players would tell anyone who guesses another's set that it exists.
 *
 * @param numbers - The set now, in rising order, each number once.
 */
export const playerPart = (
  userid: number,
  set: "own" | "att",
  have: string | undefined,
  version: string,
  numbers: Uint32Array,
): SightPart | undefined => {
  const keyOf = (v: string): string => `${userid}:${set}:${v}`;
  const old = have === undefined ? undefined : playerSets.get(keyOf(have));
  if (numbers.length) remember(keyOf(version), numbers);
  if (have === version) return undefined;
  const whole = (): string => encodeNumbers(numbers);
  return old ? shorterPart(symmetricDifference(old, numbers), whole) : { w: 1, d: whole() };
};

/** Numbers held by both memories (tests, measuring). */
export const sightHistoryMemory = (): { histories: number; players: number } => ({
  histories: held,
  players: playerNumbers,
});

/** Forgets everything (tests, a restart). */
export const resetSightHistory = (): void => {
  for (const history of [...histories]) history.clear();
  playerSets.clear();
  playerNumbers = 0;
};
