import { WASTELAND_LOOT_EACH, WASTELAND_LOOT_GOO } from "../../game-data/events/wastelandNumbers.js";
import { STORAGE_TYPES, storageFallLoot } from "../../game-rules/combat/index.js";

/**
 * A Frozen Wasteland yard's loot pool, set from its own layout so that a
 * player who beats it flat BANKS the ring's payout (owner, 9 Dec 2026: the
 * targets are what is banked; `WASTELAND_LOOT_EACH` / `WASTELAND_LOOT_GOO`).
 *
 * A Wasteland yard fights as the engine's `"tribe"` kind
 * (`wastelandLanding.ts`): no camp caps and no camp bonus. Its harvesters
 * hold nothing (a yard file keeps no `st`), so what a flatten pays is what its
 * storage buildings hand over as they fall (`engine.ts` `storageFall`,
 * `stats.ts` `storageFallLoot`): the Town Hall 10% of what the pool holds at
 * that moment, each Storage Silo 4%, Goo's share halved. Each share is taken
 * from what is left, so a 4-silo yard pays about 23.6% of its pool and a
 * 5-silo yard about 26.6%: the pool is worked out per yard. Hits on storage
 * add a little (18% of what they drain) and take a little off the later
 * falls; the two nearly cancel (`wastelandLoot.test.ts` flattens real yards
 * in the replay and checks the bank is within 5% of the target).
 */

/** Every resource of a pool or a payout. */
export interface LootAmounts {
  r1: number;
  r2: number;
  r3: number;
  r4: number;
}

/** A ring's payout: each of Twigs, Pebbles and Putty, and Goo. */
export interface WastelandPayout {
  readonly each: number;
  readonly goo: number;
}

/** The storage buildings (Town Hall, silos) of `buildings`, in no particular order (the take does not depend on it). */
export const storageOf = (buildings: Readonly<Record<string, { readonly t?: unknown }>>): number[] =>
  Object.values(buildings)
    .map((building) => Math.floor(Number(building.t)))
    .filter((type) => STORAGE_TYPES.includes(type));

/** What `storage` all falling takes of `resource` (1-4) from a pool holding `pool` of it. */
export const flattenTake = (storage: readonly number[], resource: number, pool: number): number => {
  let left = Math.max(0, Math.floor(pool));
  let taken = 0;
  for (const type of storage) {
    const share = storageFallLoot(type, resource, left, false);
    left -= share;
    taken += share;
  }
  return taken;
};

/** The highest the pool search goes: far past any payout (the Town Hall's 10M fall cap binds long before). */
const MOST = 10_000_000_000;

/**
 * The smallest pool of `resource` from which `storage` all falling takes at
 * least `target`; 0 for a target of 0, and the target itself when no pool
 * can (a yard with no storage pays nothing from falls whatever it holds).
 */
export const poolForPayout = (storage: readonly number[], resource: number, target: number): number => {
  const goal = Math.max(0, Math.floor(target));
  if (goal === 0) return 0;
  if (flattenTake(storage, resource, MOST) < goal) return goal;
  let low = 0;
  let high = MOST;
  while (high - low > 1) {
    const middle = Math.floor((low + high) / 2);
    if (flattenTake(storage, resource, middle) >= goal) high = middle;
    else low = middle;
  }
  return high;
};

/** The pool a yard of `buildings` holds so that beating it flat pays `payout`. */
export const wastelandPool = (
  buildings: Readonly<Record<string, { readonly t?: unknown }>>,
  payout: WastelandPayout,
): LootAmounts => {
  const storage = storageOf(buildings);
  return {
    r1: poolForPayout(storage, 1, payout.each),
    r2: poolForPayout(storage, 2, payout.each),
    r3: poolForPayout(storage, 3, payout.each),
    r4: poolForPayout(storage, 4, payout.goo),
  };
};

/** Ring `ring`'s payout in a run's numbers (`FrostWindow`), the defaults for a ring it does not list. */
export const ringPayout = (
  numbers: { readonly lootEach: readonly number[]; readonly lootGoo: readonly number[] } | null,
  ring: number,
): WastelandPayout => ({
  each: numbers?.lootEach[ring] ?? WASTELAND_LOOT_EACH[ring] ?? 0,
  goo: numbers?.lootGoo[ring] ?? WASTELAND_LOOT_GOO[ring] ?? 0,
});
