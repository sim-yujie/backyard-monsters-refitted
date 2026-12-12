import { storeItems } from "../../../game-data/store/storeItems.js";

/**
 * The tribe yard editor's plot (owner, 6 Dec 2026: "give the yard maximum
 * space"): every yard the editor opens, and every yard it saves, stands on the
 * largest plot its yard type has.
 *
 * A wild yard's plot is the one `WMBASE.Setup` grows from the yard's own
 * "More Yardage" (`storedata.ENL.q`; the web's `wildYardSize`), so the plot is
 * carried in the yard itself: a Map Room 2 camp saved here reads as a camp
 * with every `ENL` step (6, the main store's ladder), and an Inferno yard as
 * one with every Inferno `ENLI` step (5). The camp's own load
 * (`readYard`: a `tribe` save is wild) and a Moloch / designed Inferno yard's
 * attack (`AttackScene`: wild, `ENL` only, since its save says `iwm`) then
 * draw the same plot the owner designed on. Only yards saved by the editor
 * carry it; a takeover drops it with the camp's buildings (`takeoverCell.ts`).
 */

/** Every "More Yardage" step of the main store (`ENL`): 6. */
export const TRIBE_PLOT_EXPANSION = storeItems.ENL?.c.length ?? 6;

/** Every "More Yardage" step of the Inferno store (`ENLI`): 5. */
export const INFERNO_PLOT_EXPANSION = storeItems.ENLI?.c.length ?? 5;

/** The yardage keys the plot is read from. */
const YARDAGE_KEYS = ["ENL", "ENLI"] as const;

/**
 * `storedata` standing on the plot `expansion` steps grow, as `ENL` (the key
 * every wild yard's load reads); any other yardage it held is dropped so the
 * two never add up.
 */
export const withEditorPlot = (storedata: unknown, expansion: number): Record<string, unknown> => {
  const kept: Record<string, unknown> =
    storedata && typeof storedata === "object" && !Array.isArray(storedata)
      ? { ...(storedata as Record<string, unknown>) }
      : {};
  for (const key of YARDAGE_KEYS) delete kept[key];
  return { ...kept, ENL: { q: expansion } };
};

/** A yard's storedata with no yardage in it (the same object when it had none). */
export const withoutYardage = <T>(storedata: T): T => {
  if (!storedata || typeof storedata !== "object") return storedata;
  const record = storedata as Record<string, unknown>;
  if (!YARDAGE_KEYS.some((key) => Object.hasOwn(record, key))) return storedata;
  const kept = { ...record };
  for (const key of YARDAGE_KEYS) delete kept[key];
  return kept as T;
};
