/**
 * How a Map Room 2 sight travels between the server and the map
 * (`docs/design/fog-of-war.md` §5.2), shared by both.
 *
 * A sight is three sets of whole numbers, each with a version of its own:
 *
 * - `own`: the player's bases, one number each: cell and reach (`baseNumber`).
 * - `att`: the cells of everyone who ever attacked them (`cellNumber`).
 * - `ally`: every cell the alliance lights, circles already worked out.
 *
 * A cell is lit when `ally` or `att` holds it, or when one of the player's own
 * bases stands on it or reaches it (`inReach`).
 *
 * A version is a fingerprint of the set itself (`SetSum`), never a counter, so
 * the same set has the same version on any server and after any restart, and a
 * map can check that what it put together is exactly what the server holds.
 *
 * A change is sent as the numbers to toggle: put in when absent, taken out
 * when present. A whole set is the same thing starting from nothing, so there
 * is one format (`encodeNumbers`) and one way to read it.
 *
 * Pure: no imports besides `range.ts`, no clock, nothing from either tree.
 */

import { MAP_HEIGHT, MAP_WIDTH } from "./range.js";

/** How many cells the world has: cell numbers run from 0 to one below it. */
export const WORLD_CELLS = MAP_WIDTH * MAP_HEIGHT;

/** A cell of the world as one number, column by column. */
export const cellNumber = (x: number, y: number): number => x * MAP_HEIGHT + y;

export const cellOfNumber = (cell: number): { x: number; y: number } => ({
  x: Math.floor(cell / MAP_HEIGHT),
  y: cell % MAP_HEIGHT,
});

/** Whether a position is a whole cell of the world, the only kind a number can name. */
export const isWorldCell = (x: number, y: number): boolean =>
  Number.isInteger(x) && Number.isInteger(y) && x >= 0 && y >= 0 && x < MAP_WIDTH && y < MAP_HEIGHT;

/** Reaches are 10 plus an alliance bonus at most; one byte holds them. */
const REACH_STEP = 256;

/** One of the player's own bases: its cell and its Flinger's reach (0: only its own cell). */
export const baseNumber = (x: number, y: number, reach: number): number => {
  const cells = reach > 0 ? Math.min(REACH_STEP - 1, Math.floor(reach)) : 0;
  return cellNumber(x, y) * REACH_STEP + cells;
};

export const baseOfNumber = (base: number): { x: number; y: number; reach: number } => ({
  ...cellOfNumber(Math.floor(base / REACH_STEP)),
  reach: base % REACH_STEP,
});

/** 32-bit mix (murmur3's finaliser). */
const mix = (value: number): number => {
  let h = value;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
};

/** The version of a set with nothing in it. */
export const EMPTY_SET = "0";

/**
 * The fingerprint of a set of numbers, kept up to date as numbers come and go:
 * two separate 32-bit sums of every number's mixed value, 64 bits in all. Two
 * different sets share one about once in 10^19 comparisons, so a map can keep
 * what it holds on the strength of it. The order things were added in does not
 * matter.
 */
export class SetSum {
  private a = 0;
  private b = 0;

  constructor(from?: SetSum) {
    if (!from) return;
    this.a = from.a;
    this.b = from.b;
  }

  add(n: number): void {
    this.a = (this.a + mix(n + 0x9e3779b9)) >>> 0;
    this.b = (this.b + mix(mix(n ^ 0x7f4a7c15) + 0x51ed270b)) >>> 0;
  }

  remove(n: number): void {
    this.a = (this.a - mix(n + 0x9e3779b9)) >>> 0;
    this.b = (this.b - mix(mix(n ^ 0x7f4a7c15) + 0x51ed270b)) >>> 0;
  }

  get version(): string {
    if (this.a === 0 && this.b === 0) return EMPTY_SET;
    return this.a.toString(36) + this.b.toString(36).padStart(7, "0");
  }
}

export const versionOfNumbers = (numbers: Iterable<number>): string => {
  const sum = new SetSum();
  for (const n of numbers) sum.add(n);
  return sum.version;
};

/** The `ally` version of a player in no alliance. */
export const NO_ALLIANCE = "-";

/** The three versions, as the `sv` every answer carries. */
export interface SightVersions {
  own: string;
  att: string;
  ally: string;
}

export const sightVersion = ({ own, att, ally }: SightVersions): string => `${own}.${att}.${ally}`;

/** An `sv` taken apart, or null for anything else (an empty one, an older server's). */
export const readSightVersion = (sv: string): SightVersions | null => {
  const parts = sv.split(".");
  if (parts.length !== 3 || !parts.every((part) => /^(-|[0-9a-z]{1,14})$/.test(part))) return null;
  return { own: parts[0]!, att: parts[1]!, ally: parts[2]! };
};

/**
 * Whether going from one sight to another is the player's own business, to be
 * shown at once: their bases, an attacker's, or an alliance joined or left.
 * False when only mates' ground moved, which may be gathered first.
 */
export const isOwnChange = (from: string, to: string): boolean => {
  const a = readSightVersion(from);
  const b = readSightVersion(to);
  if (!a || !b) return from !== to;
  if (a.own !== b.own || a.att !== b.att) return true;
  return (a.ally === NO_ALLIANCE) !== (b.ally === NO_ALLIANCE);
};

/** One set's news: the numbers to toggle, from nothing when `w` is 1. */
export interface SightPart {
  w?: 1;
  d: string;
}

/** What brings a map from one sight to `sv`. A set left out has not changed. */
export interface SightChanges {
  sv: string;
  own?: SightPart;
  att?: SightPart;
  ally?: SightPart;
}

/**
 * Writes runs of numbers as text: for each run, how far it starts after the
 * end of the last and how long it is, seven bits to a byte, then base64.
 * Ground is blobs, so a column of it is a run or two.
 */
export class RunWriter {
  private readonly bytes: number[] = [];
  private end = 0;

  /** Runs come in rising order and never touch or overlap. */
  add(start: number, length: number): void {
    this.put(start - this.end);
    this.put(length);
    this.end = start + length;
  }

  private put(value: number): void {
    let rest = value;
    while (rest > 127) {
      this.bytes.push((rest & 127) | 128);
      rest >>>= 7;
    }
    this.bytes.push(rest);
  }

  text(): string {
    const parts: string[] = [];
    for (let at = 0; at < this.bytes.length; at += 4096) {
      parts.push(String.fromCharCode(...this.bytes.slice(at, at + 4096)));
    }
    return btoa(parts.join(""));
  }
}

/** Encodes numbers given in rising order, each once. */
export const encodeNumbers = (sorted: ArrayLike<number>): string => {
  const runs = new RunWriter();
  let at = 0;
  while (at < sorted.length) {
    const start = sorted[at]!;
    let length = 1;
    while (at + length < sorted.length && sorted[at + length] === start + length) length += 1;
    runs.add(start, length);
    at += length;
  }
  return runs.text();
};

/**
 * Calls `visit` with every number of an encoded set, in rising order. Throws
 * on text that is not one, or that holds a number of `limit` or more.
 */
export const decodeNumbers = (text: string, limit: number, visit: (n: number) => void): void => {
  const bytes = atob(text);
  let at = 0;
  const take = (): number => {
    let value = 0;
    let shift = 0;
    for (;;) {
      if (at >= bytes.length || shift > 28) throw new Error("sight set cut short");
      const byte = bytes.charCodeAt(at++);
      value += (byte & 127) * 2 ** shift;
      if (byte < 128) return value;
      shift += 7;
    }
  };
  let end = 0;
  while (at < bytes.length) {
    const start = end + take();
    end = start + take();
    if (end > limit) throw new Error("sight set out of range");
    for (let n = start; n < end; n++) visit(n);
  }
};

/** Every number an `own` set may hold is below this. */
export const BASE_NUMBERS = WORLD_CELLS * REACH_STEP;
