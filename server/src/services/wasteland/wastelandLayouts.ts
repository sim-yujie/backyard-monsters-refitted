import { armYard } from "../../game-data/events/wastelandArms.js";
import type { WastelandSlot } from "../../game-data/events/wastelandMap.js";
import type { SaveData } from "../../types/EntityData.js";
import { wastelandYard } from "../../game-data/events/wastelandYards.js";
import { TRIBE_PLOT_EXPANSION, withEditorPlot } from "../maproom/v2/campPlot.js";
import { isTribeId, tribeLayoutFor, type TribeId } from "../maproom/v2/tribeLayouts.js";
import { wastelandPool, type WastelandPayout } from "./wastelandLoot.js";

/**
 * The layouts the Wasteland's 43 yards are built from (`wastelandMap.ts`
 * `layoutId`).
 *
 * - `frost:<n>`: Wasteland yard `n`, a live yard copied read-only and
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

/** Whether the game knows `layoutId` (no fallback). */
export const isKnownLayout = (layoutId: string): boolean => {
  const frost = frostNumberOf(layoutId);
  if (frost !== null) return wastelandYard(frost) !== undefined;
  return isMr2Layout(layoutId);
};

/**
 * Whether `layoutId` is a Wasteland yard the owner designed (`frost:<n>` with
 * its file saved): fought exactly as saved, normal defences and the owner's
 * tower levels included (owner, 9 Dec 2026), never made Frostmaw's again.
 */
export const isDesignedLayout = (layoutId: string): boolean => {
  const frost = frostNumberOf(layoutId);
  return frost !== null && wastelandYard(frost) !== undefined;
};

const KEYS = ["r1", "r2", "r3", "r4"] as const;

/**
 * Slot `slot`'s yard, fresh (nothing kept from earlier attacks): its layout
 * under its own base id, its frost towers as its arm holds them
 * (`wastelandArms.ts`), and a loot pool set from its own storage buildings so
 * that beating it flat pays `payout` (`wastelandLoot.ts`; `resources`, each
 * resource's cap raised to hold it).
 *
 * @param payout - The run's payout for the slot's ring (`FrostWindow.lootEach` / `lootGoo`).
 */
export const wastelandYardOf = (slot: WastelandSlot, payout: WastelandPayout): SaveData => {
  const yard = wastelandLayoutFor(slot.layoutId);
  const buildingdata = armYard((yard.buildingdata ?? {}) as Record<string, { t?: unknown; l?: unknown }>, slot);
  const loot = wastelandPool(buildingdata, payout);
  const resources: Record<string, number> = {};
  for (const key of KEYS) {
    resources[key] = loot[key];
    resources[`${key}max`] = Math.max(loot[key], Number((yard.resources as Record<string, unknown> | undefined)?.[`${key}max`]) || 0);
  }
  return { ...yard, buildingdata, baseid: slot.baseid, resources } as SaveData;
};
