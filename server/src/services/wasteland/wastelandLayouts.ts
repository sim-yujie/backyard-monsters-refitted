import { WASTELAND_LOOT_LEVEL } from "../../game-data/events/wastelandNumbers.js";
import type { WastelandSlot } from "../../game-data/events/wastelandMap.js";
import type { SaveData } from "../../types/EntityData.js";
import { isTribeId, tribeLayoutFor } from "../maproom/v2/tribeLayouts.js";

/**
 * The layouts the Wasteland's 43 yards are built from (`wastelandMap.ts`
 * `layoutId`).
 *
 * - `mr2:<tribe>:<level>`: a Map Room 2 camp's yard (`tribeLayouts.ts`), the
 *   placeholders until the owner's own are made.
 * - Later, `frost:<n>`: a live yard copied read-only and anonymously, then
 *   tuned by the owner in the tribe yard editor. Until one exists, an id the
 *   game does not know falls back to the Abunakki level 43 camp, so a slot is
 *   never without a yard.
 *
 * The yard's frost defences (`frostifyLayout`, wasteland-fights) are put on
 * when it is served for a fight, not here.
 */

const FALLBACK = { tribe: "abunaki", level: WASTELAND_LOOT_LEVEL } as const;

/** The layout `layoutId` names (a fresh copy), or the fallback. */
export const wastelandLayoutFor = (layoutId: string): SaveData => {
  const [source, tribe, level] = layoutId.split(":");
  const known = source === "mr2" && isTribeId(tribe) && Number.isInteger(Number(level));
  const pick = known ? tribeLayoutFor(tribe, Number(level)) : tribeLayoutFor(FALLBACK.tribe, FALLBACK.level);
  return structuredClone(pick.save);
};

/** Whether the game knows `layoutId` (no fallback). */
export const isKnownLayout = (layoutId: string): boolean => {
  const [source, tribe, level] = layoutId.split(":");
  return source === "mr2" && isTribeId(tribe) && Number.isInteger(Number(level));
};

const KEYS = ["r1", "r2", "r3", "r4"] as const;

/** The resources of an Abunakki level 43 camp: the loot's yardstick. */
export const lootYardstick = (): Record<(typeof KEYS)[number], number> => {
  const pool = (tribeLayoutFor(FALLBACK.tribe, FALLBACK.level).save.resources ?? {}) as Record<string, unknown>;
  return { r1: Number(pool.r1) || 0, r2: Number(pool.r2) || 0, r3: Number(pool.r3) || 0, r4: Number(pool.r4) || 0 };
};

/** A yard's loot pool at `percent` of the yardstick, each resource whole. */
export const wastelandLoot = (percent: number): Record<(typeof KEYS)[number], number> => {
  const base = lootYardstick();
  const share = Math.max(0, percent) / 100;
  return { r1: Math.floor(base.r1 * share), r2: Math.floor(base.r2 * share), r3: Math.floor(base.r3 * share), r4: Math.floor(base.r4 * share) };
};

/**
 * Slot `slot`'s yard, fresh (nothing kept from earlier attacks): its layout
 * under its own base id, with its ring's loot pool (`resources`, each
 * resource's cap raised to hold it).
 *
 * @param lootPercent - The run's loot for the slot's ring (`FrostWindow.lootPercent`).
 */
export const wastelandYardOf = (slot: WastelandSlot, lootPercent: number): SaveData => {
  const yard = wastelandLayoutFor(slot.layoutId);
  const loot = wastelandLoot(lootPercent);
  const resources: Record<string, number> = {};
  for (const key of KEYS) {
    resources[key] = loot[key];
    resources[`${key}max`] = Math.max(loot[key], Number((yard.resources as Record<string, unknown> | undefined)?.[`${key}max`]) || 0);
  }
  return { ...yard, baseid: slot.baseid, resources } as SaveData;
};
