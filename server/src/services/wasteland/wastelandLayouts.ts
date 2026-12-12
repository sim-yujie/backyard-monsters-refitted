import { armYard } from "../../game-data/events/wastelandArms.js";
import type { WastelandSlot } from "../../game-data/events/wastelandMap.js";
import type { SaveData } from "../../types/EntityData.js";
import { wastelandYard } from "../../game-data/events/wastelandYards.js";
import { drawnPoolIndex, drawnPoolYard, yardPool, type PoolYard } from "../../game-data/events/wastelandYardPools.js";
import { fillWastelandBunkers, wastelandBunkerAcademy } from "./wastelandBunkers.js";
import { frostYardFromLive } from "./frostConvert.js";
import { TRIBE_PLOT_EXPANSION, withEditorPlot } from "../maproom/v2/campPlot.js";
import { isTribeId, tribeLayoutFor, type TribeId } from "../maproom/v2/tribeLayouts.js";
import { wastelandPool, type WastelandPayout } from "./wastelandLoot.js";

/**
 * The layouts the Wasteland's 43 yards are built from (`wastelandMap.ts`
 * `layoutId`).
 *
 * - `pool:<ring>` (Drift, Gate, Hollow): the yard each player is dealt from
 *   the ring's pool (`wastelandYardPools.ts`), made Frostmaw's for its slot
 *   (`frostConvert.ts`: its arm's frost pair, the ring's levels and
 *   fortification) when it is served. Its buildings stand on the same frame.
 * - `frost:<n>` (the Keeps, the Ice Throne): Wasteland yard `n`, a live yard copied read-only and
 *   anonymously (`frostConvert.ts`), then tuned by the owner in the tribe yard
 *   editor's Wasteland mode (`game-data/events/wasteland-yards/`). Its
 *   buildings stand on the frame of the Abunakki level 43 camp (the fields a
 *   yard load needs) on the largest plot (`campPlot.ts`), with no defenders.
 * - `mr2:<tribe>:<level>`: a Map Room 2 camp's yard (`tribeLayouts.ts`), the
 *   placeholders before the owner's own were made.
 *
 * An id the game does not know (a `frost:<n>` with no yard saved) falls back
 * to the Abunakki level 43 camp, so a slot is never without a yard.
 *
 * The yard's frost defences (`frostifyLayout`, wasteland-fights) are put on
 * when it is served for a fight, not here; a `frost:<n>` yard already holds
 * them, and `frostifyLayout` leaves them as they are.
 */

/** The camp every saved yard stands on (its frame) and the fallback layout: Abunakki level 43. */
const FALLBACK = { tribe: "abunaki", level: 43 } as const;

const frostNumberOf = (layoutId: string): number | null => {
  const match = /^frost:(\d+)$/.exec(layoutId);
  return match ? Number(match[1]) : null;
};

const poolRingOf = (layoutId: string): number | null => {
  const match = /^pool:(\d+)$/.exec(layoutId);
  return match ? Number(match[1]) : null;
};

const isMr2Layout = (layoutId: string): boolean => {
  const [source, tribe, level] = layoutId.split(":");
  return source === "mr2" && isTribeId(tribe) && Number.isInteger(Number(level));
};

/** The frame every saved Wasteland yard stands on: the fallback camp's, its buildings replaced. */
const frostYardOf = (buildingdata: Readonly<Record<string, unknown>>): SaveData => {
  const frame = structuredClone(tribeLayoutFor(FALLBACK.tribe, FALLBACK.level).save) as SaveData & Record<string, unknown>;
  return {
    ...frame,
    buildingdata: structuredClone(buildingdata),
    buildinghealthdata: {},
    // Designed on the largest plot (the editor's), and fought on it.
    storedata: withEditorPlot(frame.storedata, TRIBE_PLOT_EXPANSION),
    monsters: {},
    champion: [],
  } as SaveData;
};

/** The layout `layoutId` names (a fresh copy), or the fallback. */
export const wastelandLayoutFor = (layoutId: string): SaveData => {
  const frost = frostNumberOf(layoutId);
  const saved = frost === null ? undefined : wastelandYard(frost);
  if (saved) return frostYardOf(saved.buildingdata);
  if (isMr2Layout(layoutId)) {
    const [, tribe, level] = layoutId.split(":");
    return structuredClone(tribeLayoutFor(tribe as TribeId, Number(level)).save);
  }
  return structuredClone(tribeLayoutFor(FALLBACK.tribe, FALLBACK.level).save);
};

/** Pool yard `pooled` as slot `slot`'s Frostmaw yard (`frostConvert.ts`), on the frame. */
export const poolYardLayout = (pooled: PoolYard, slot: Pick<WastelandSlot, "ring" | "arm">): SaveData =>
  frostYardOf(frostYardFromLive(pooled.b, slot));

/**
 * Slot `slot`'s layout as player `ownerId` fights it (a fresh copy): on a
 * pooled ring the yard they are dealt, else the slot's own (`wastelandLayoutFor`).
 */
export const wastelandSlotLayout = (slot: WastelandSlot, ownerId: number): SaveData => {
  const pooled = drawnPoolYard(ownerId, slot);
  return pooled ? poolYardLayout(pooled, slot) : wastelandLayoutFor(slot.layoutId);
};

/** Whether the game knows `layoutId` (no fallback). */
export const isKnownLayout = (layoutId: string): boolean => {
  const ring = poolRingOf(layoutId);
  if (ring !== null) return yardPool(ring).length > 0;
  const frost = frostNumberOf(layoutId);
  if (frost !== null) return wastelandYard(frost) !== undefined;
  return isMr2Layout(layoutId);
};

/**
 * Whether `layoutId` is a Wasteland yard the owner designed (`frost:<n>` with
 * its file saved), or a pooled ring's dealt yard (`pool:<ring>`, its pool not empty): fought exactly as saved, normal defences and the owner's
 * tower levels included (owner, 9 Dec 2026), never made Frostmaw's again.
 */
export const isDesignedLayout = (layoutId: string): boolean => {
  // A pooled ring's yard is made Frostmaw's for its slot when it is dealt: fought as dealt.
  const ring = poolRingOf(layoutId);
  if (ring !== null) return yardPool(ring).length > 0;
  const frost = frostNumberOf(layoutId);
  return frost !== null && wastelandYard(frost) !== undefined;
};

const KEYS = ["r1", "r2", "r3", "r4"] as const;

/**
 * Slot `slot`'s yard on player `ownerId`'s map, fresh (nothing kept from
 * earlier attacks): its layout (on Drift, Gate and Hollow the yard that
 * player is dealt, `wastelandSlotLayout`) under its own base id, its frost towers as its arm holds them
 * (`wastelandArms.ts`), its Monster Bunkers filled for its ring (`wastelandBunkers.ts`), and a loot pool set from its own storage buildings so
 * that beating it flat pays `payout` (`wastelandLoot.ts`; `resources`, each
 * resource's cap raised to hold it).
 *
 * @param payout - The run's payout for the slot's ring (`FrostWindow.lootEach` / `lootGoo`).
 * @param ownerId - Whose map: the yard they are dealt (a friend helping fights the owner's).
 */
export const wastelandYardOf = (slot: WastelandSlot, payout: WastelandPayout, ownerId: number): SaveData => {
  const yard = wastelandSlotLayout(slot, ownerId);
  // The bunkers' defenders (`wastelandBunkers.ts`), seeded by the yard itself: a pool yard by its place in the pool.
  const pooled = drawnPoolIndex(ownerId, slot);
  const yardKey = pooled === null ? `${slot.layoutId}:${slot.index}` : `pool:${slot.ring}:${pooled}`;
  const buildingdata = fillWastelandBunkers(
    armYard((yard.buildingdata ?? {}) as Record<string, { t?: unknown; l?: unknown }>, slot),
    slot.ring,
    yardKey,
  );
  const loot = wastelandPool(buildingdata, payout);
  const resources: Record<string, number> = {};
  for (const key of KEYS) {
    resources[key] = loot[key];
    resources[`${key}max`] = Math.max(loot[key], Number((yard.resources as Record<string, unknown> | undefined)?.[`${key}max`]) || 0);
  }
  // No owner's academy: the bunker defenders fight at the ring's levels.
  return { ...yard, buildingdata, baseid: slot.baseid, resources, academy: wastelandBunkerAcademy(slot.ring) } as SaveData;
};
