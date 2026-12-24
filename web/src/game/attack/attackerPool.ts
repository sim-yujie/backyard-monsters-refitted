import type { Resources } from "@/api/types";
import type { BombStats, ResourceAmounts } from "@/game/combat/rules";

/**
 * The attacker's own resources during an attack: what Catapult bombs are
 * bought from, and what the HUD shows while the attack runs (issue #92).
 *
 * Pure arithmetic, so the drop package can keep one pool and hand the same
 * numbers to the Catapult panel and the HUD without either keeping a copy.
 */

/** Twigs, pebbles, putty and goo: what a Catapult shot can cost. */
export type AttackerPool = { readonly r1: number; readonly r2: number; readonly r3: number; readonly r4: number };

/** What the pool holds of a bomb's `resource`, 1 twigs to 4 goo. */
export const heldOf = (pool: AttackerPool, resource: number): number =>
  resource === 1 ? pool.r1 : resource === 2 ? pool.r2 : resource === 3 ? pool.r3 : pool.r4;

/** The bomb resources from a resources block; anything unreadable is 0. Null for no block. */
export const poolOf = (
  resources: Record<string, number | undefined> | undefined | null,
): AttackerPool | null => {
  if (!resources) return null;
  const read = (key: string): number => {
    const value = resources[key];
    return typeof value === "number" && Number.isFinite(value) ? Math.max(0, value) : 0;
  };
  return { r1: read("r1"), r2: read("r2"), r3: read("r3"), r4: read("r4") };
};

/** The pool after `bomb` is fired: its cost out of its own resource, never below 0. */
export const spendBomb = (pool: AttackerPool, bomb: Pick<BombStats, "resource" | "cost">): AttackerPool => {
  const key = bomb.resource === 1 ? "r1" : bomb.resource === 2 ? "r2" : bomb.resource === 3 ? "r3" : "r4";
  return { ...pool, [key]: Math.max(0, pool[key] - bomb.cost) };
};

/**
 * What the HUD shows: the resources block as read, the caps with it, with the
 * four resources replaced by the pool's current numbers.
 */
export const hudResources = (held: Resources, pool: AttackerPool): Resources => ({ ...held, ...pool });

/**
 * What the HUD shows once the save has landed (#168): the amounts it showed,
 * bombs already out, plus what the server banked of the loot
 * (`lootcredited`, already cut to the storage cap). A resource the HUD had
 * no figure for stays without one.
 */
export const withLoot = (shown: Resources, credited: ResourceAmounts): Resources => {
  const next: Resources = { ...shown };
  for (const key of ["r1", "r2", "r3", "r4"] as const) {
    const amount = shown[key];
    if (typeof amount === "number" && Number.isFinite(amount)) next[key] = amount + credited[key];
  }
  return next;
};
