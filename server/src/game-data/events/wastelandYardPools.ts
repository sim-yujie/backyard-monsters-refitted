import { readFileSync } from "node:fs";
import { WASTELAND_POOL_RINGS, placeInRing, ringSize, type WastelandSlot } from "./wastelandMap.js";
import { shippedWastelandYardsOn } from "./wastelandYards.js";

/**
 * The pools Drift, Gate and Hollow draw their yards from (owner, 11 Dec 2026:
 * "random yards per player", "different players get different mixes"):
 *
 * - Drift: live TH6 yards; Gate: TH7; Hollow: TH8, TH9 and TH10;
 * - each a real player's yard, copied read-only and anonymously (no name, id
 *   or base id: only what the buildings are and where they stand), one per
 *   person, not lopsided, and not already the Ice Throne or a Keep.
 *
 * One data file per ring, `wasteland-pools/<drift|gate|hollow>.json`, one yard
 * per line: `{ th, b }`, `b` the yard's kept buildings as `[type, level, X, Y]`
 * as they stand on the live yard (the Town Hall first). The ring's rules
 * (frost towers by arm, levels, fortification: `services/wasteland/frostConvert.ts`)
 * are put on when a yard is served, so the files never need redoing when a
 * rule changes. Written by `scripts/wasteland/importYardPools.ts`.
 *
 * A ring's file is read once, the first time a yard of that ring is wanted,
 * and kept in memory (design for scale: serving a yard reads no database).
 *
 * Each player's draw ({@link drawnPoolIndex}) is fixed: a shuffle of the
 * ring's pool seeded by the player's user id and the ring, its first yards
 * given to the ring's slots in order. So a player sees the same yard every
 * time, no yard comes twice in one map (each ring has its own pool, and a
 * shuffle repeats nothing), and two players almost never get the same mix.
 * The draw depends on the pool's order: do not re-import a pool while a run
 * is open, or players' kept damage lands on a different yard.
 */

/** One pool yard: the source's Town Hall level and its buildings, `[type, level, X, Y]`. */
export interface PoolYard {
  readonly th: number;
  readonly b: readonly (readonly [number, number, number, number])[];
}

/** A pool file. */
export interface PoolFile {
  readonly ring: number;
  readonly from: string;
  readonly yards: readonly PoolYard[];
}

/** The pool files' folder, under `game-data/events/`. */
export const WASTELAND_POOL_FOLDER = "wasteland-pools";

/** Each pooled ring's file name. */
export const POOL_FILE_NAMES: Readonly<Record<number, string>> = { 0: "drift", 1: "gate", 2: "hollow" };

/** The Town Hall levels each pooled ring draws from. */
export const POOL_TOWN_HALLS: Readonly<Record<number, readonly number[]>> = { 0: [6], 1: [7], 2: [8, 9, 10] };

const loaded = new Map<number, readonly PoolYard[]>();
/** Pools set by tests, over the files. */
const testPools = new Map<number, readonly PoolYard[]>();

const readPool = (ring: number): readonly PoolYard[] => {
  const name = POOL_FILE_NAMES[ring];
  if (!name) return [];
  try {
    const file = JSON.parse(readFileSync(new URL(`./${WASTELAND_POOL_FOLDER}/${name}.json`, import.meta.url), "utf8")) as PoolFile;
    return Array.isArray(file.yards) ? file.yards : [];
  } catch {
    return [];
  }
};

/** Ring `ring`'s pool (empty for a ring that is not drawn, or with the data files left out). */
export const yardPool = (ring: number): readonly PoolYard[] => {
  const set = testPools.get(ring);
  if (set) return set;
  if (!WASTELAND_POOL_RINGS.includes(ring) || !shippedWastelandYardsOn()) return [];
  let pool = loaded.get(ring);
  if (!pool) {
    pool = readPool(ring);
    loaded.set(ring, pool);
  }
  return pool;
};

/** Sets ring `ring`'s pool (tests), or with undefined goes back to its file. */
export const setYardPoolForTests = (ring: number, yards: readonly PoolYard[] | undefined): void => {
  if (yards) testPools.set(ring, yards);
  else testPools.delete(ring);
};

/** A 32-bit FNV-1a hash of `text` (also seeds the bunkers' mix, `wastelandBunkers.ts`). */
export const hash32 = (text: string): number => {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
};

/** Mulberry32: a small seeded generator, numbers in [0, 1). */
const seeded = (seed: number): (() => number) => {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

/**
 * Player `ownerId`'s draw of ring `ring` from a pool of `size` yards: the
 * pool index for each of the ring's `count` slots, all different while the
 * pool has that many (a partial Fisher-Yates shuffle, seeded).
 */
export const drawOrder = (ownerId: number, ring: number, size: number, count: number = ringSize(ring)): number[] => {
  if (size <= 0) return [];
  const order = Array.from({ length: size }, (_, i) => i);
  const random = seeded(hash32(`wasteland:${Math.floor(ownerId)}:${ring}`));
  const take = Math.min(count, size);
  for (let i = 0; i < take; i++) {
    const j = i + Math.floor(random() * (size - i));
    [order[i], order[j]] = [order[j]!, order[i]!];
  }
  // A pool smaller than its ring (never with the shipped pools) goes round again.
  return Array.from({ length: count }, (_, place) => order[place % take]!);
};

/** The pool index of the yard player `ownerId` is dealt for `slot`, or null when its ring is not drawn (or its pool is empty). */
export const drawnPoolIndex = (ownerId: number, slot: Pick<WastelandSlot, "index" | "ring">): number | null => {
  const pool = yardPool(slot.ring);
  if (pool.length === 0) return null;
  return drawOrder(ownerId, slot.ring, pool.length)[placeInRing(slot)] ?? null;
};

/** The pool yard player `ownerId` is dealt for `slot`, or undefined. */
export const drawnPoolYard = (ownerId: number, slot: Pick<WastelandSlot, "index" | "ring">): PoolYard | undefined => {
  const index = drawnPoolIndex(ownerId, slot);
  return index === null ? undefined : yardPool(slot.ring)[index];
};
