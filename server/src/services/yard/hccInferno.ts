import type { EntityManager } from "@mikro-orm/core";
import { infernoConfig } from "../../config/InfernoConfig.js";
import { Save } from "../../database/models/save.model.js";
import { BaseType } from "../../enums/Base.js";
import { hatchCost, INFERNO_LISTED_MONSTERS, isInfernoMonster, monsterEntry } from "../../game-data/monsterCatalogue.js";
import { ClientSafeError } from "../../middleware/clientSafeError.js";
import type { JsonObject } from "../../types/JsonObject.js";
import { readInfernoProgress } from "../inferno/infernoProgress.js";
import { yardKindOf } from "../yardplanner/costs.js";
import { academyLevels, type HatcheryTarget } from "./hatchery.js";
import { monsterRealmOf, withStarterUnlocked } from "./locker.js";
import { purseOf, withPurse } from "./siege.js";
import { fundPurse, purseReport } from "./surfaceInferno.js";
import { yardBadRequestErr, yardRefusedErr } from "./yardErrors.js";

/**
 * Inferno monsters in the main yard's Hatchery Control Centre (owner, 13 Dec
 * 2026: "allow players to hatch inferno monsters in overworld, same as
 * flash"; Flash: `CREATURELOCKER.as:1243-1252`, `HATCHERYCCPOPUP.as:305-324`,
 * `BASE.Charge` with the Inferno flag, `BASE.as:4414-4441`).
 *
 * The owner's rules:
 * - **Where**: the main yard's HCC only. Not a Hatchery's own queue, not an
 *   outpost (nor one run from home), not the Inferno yard (whose Incubators
 *   hatch them already): `409 infernoMainYard`, `409 infernoHcc`.
 * - **Gate**: the Descent beaten, the gate the main yard's Inferno towers use
 *   (`surfaceInferno.ts`): `409 infernoLocked`.
 * - **Which**: every Inferno monster unlocked in the player's Inferno
 *   Strongbox (the Inferno yard's `lockerdata`, Spurtz always), read from the
 *   catalogue, so a monster added later (Gobbard, IC9, unlocked by Moloch's
 *   Pit into that same `lockerdata`) shows once unlocked: `409 locked`.
 * - **Price**: the Inferno price, `cResource` at the monster's Inferno
 *   Academy level, in Magma from the Inferno purse (`iresources.r4`), as
 *   Flash charged it; a cancel gives the Magma back into the purse, up to
 *   its cap. Short of Magma the add stops, as it does short of goo.
 * - **Level**: they hatch and fight at their Inferno Academy level, as the
 *   monsters the Cavern Transfer brings up do (`inferno/surfaceLevels.ts`):
 *   the stack keeps the level paid, which the catch-up hatches at
 *   (`production.ts` `hatchLevel`).
 *
 * The Inferno yard's Strongbox and Academy are read as last saved, as the
 * Under Hall is for the towers: an unlock that has ended there but not been
 * caught up counts once the Inferno yard is next opened.
 */

/** What the gate reads: the Descent, and each unlocked Inferno monster's Inferno Academy level. */
export interface InfernoRoster {
  readonly descentPassed: boolean;
  /** Unlocked Inferno monster id → its Inferno Academy level (1 untrained). Empty before the Descent. */
  readonly levels: Readonly<Record<string, number>>;
}

/** No Descent, nothing unlocked: every Inferno add refuses. */
export const NO_INFERNO_ROSTER: InfernoRoster = { descentPassed: false, levels: {} };

/** The Inferno yard's columns the roster reads. */
export interface InfernoYardRoster {
  lockerdata?: JsonObject | null;
  academy?: JsonObject | null;
}

/**
 * The roster from the Inferno yard's Strongbox and Academy: every catalogue
 * Inferno monster that is unlocked there (`t == 2`, Spurtz always), at its
 * Inferno Academy level. Pure.
 */
export const rosterOf = (descentPassed: boolean, yard: InfernoYardRoster | null | undefined): InfernoRoster => {
  if (!descentPassed || !yard) return { descentPassed, levels: {} };
  const lockerdata = withStarterUnlocked(yard.lockerdata, "inferno");
  const trained = academyLevels(yard.academy);
  const levels: Record<string, number> = {};
  for (const monster of INFERNO_LISTED_MONSTERS) {
    if (monster.blocked) continue;
    if (Number((lockerdata[monster.id] as JsonObject | undefined)?.t) !== 2) continue;
    levels[monster.id] = trained[monster.id] ?? 1;
  }
  return { descentPassed, levels };
};

/** The player's Inferno yard row, with what the roster reads; null with none. */
const readInfernoYard = async (
  em: EntityManager,
  userid: number,
  infernoBaseid: string | null,
  main: { baseid_inferno?: number | null }
): Promise<InfernoYardRoster | null> => {
  const baseid = infernoBaseid ?? (Number(main.baseid_inferno) > 0 ? String(main.baseid_inferno) : null);
  if (!baseid) return null;
  return em.findOne(
    Save,
    { baseid, type: BaseType.INFERNO, userid },
    { fields: ["lockerdata", "academy"], disableIdentityMap: true }
  );
};

/**
 * The player's roster: the Descent from `inferno_progress`, the unlocks and
 * levels from their Inferno yard. Nothing while the new Inferno is off.
 */
export const readInfernoRoster = async (
  em: EntityManager,
  userid: number,
  main: { baseid_inferno?: number | null }
): Promise<InfernoRoster> => {
  if (!infernoConfig.enabled) return NO_INFERNO_ROSTER;
  const progress = await readInfernoProgress(em, userid);
  if (progress.descentPassedAt === null) return NO_INFERNO_ROSTER;
  return rosterOf(true, await readInfernoYard(em, userid, progress.infernoBaseid, main));
};

/**
 * The roster for the load answer (`infernohatch`), from progress the load has
 * read already; null before the Descent.
 */
export const rosterOnceDescended = async (
  em: EntityManager,
  userid: number,
  progress: { descentPassedAt: unknown; infernoBaseid: string | null },
  main: { baseid_inferno?: number | null }
): Promise<Record<string, number> | null> => {
  if (!infernoConfig.enabled || progress.descentPassedAt === null) return null;
  return { ...rosterOf(true, await readInfernoYard(em, userid, progress.infernoBaseid, main)).levels };
};

/** The save slices this module reads; `infernoRoster` is attached by the route ({@link withInfernoRoster}). */
export interface HccInfernoSave {
  type?: string;
  iresources?: JsonObject | null;
  infernoRoster?: InfernoRoster;
}

/** True when `monster` is an Inferno monster asked of a surface yard: these rules price and gate it. */
export const infernoOnSurface = (save: { type?: string | null }, monster: string): boolean =>
  isInfernoMonster(monster) && monsterRealmOf(save) === "surface";

/**
 * `save` with the player's roster attached when one of `monsters` is an
 * Inferno monster asked of the main yard; `save` itself otherwise, so an
 * ordinary add reads nothing more.
 */
export const withInfernoRoster = async <S extends { type?: string; baseid_inferno?: number | null }>(
  em: EntityManager,
  userid: number,
  save: S,
  monsters: readonly string[]
): Promise<S & { infernoRoster?: InfernoRoster }> =>
  yardKindOf(save) === "main" && monsters.some((monster) => infernoOnSurface(save, monster))
    ? { ...save, infernoRoster: await readInfernoRoster(em, userid, save) }
    : save;

/** What an Inferno monster costs here: the level paid and the Magma per monster. */
export interface InfernoHatchPrice {
  level: number;
  magma: number;
}

/**
 * The check for adding Inferno `monster` to a surface yard's `target`: the
 * level and the Magma price, or the refusal, in this order:
 * `409 infernoMainYard` not the main yard; `409 infernoHcc` not the HCC;
 * `400 badRequest` not a catalogue monster; `409 infernoLocked` the Descent
 * not beaten; `409 locked` not unlocked in the Inferno Strongbox.
 */
export const infernoHatchCheck = (
  save: HccInfernoSave,
  target: HatcheryTarget,
  monster: string
): InfernoHatchPrice | ClientSafeError => {
  if (yardKindOf(save) !== "main") {
    return yardRefusedErr("infernoMainYard", "Inferno monsters hatch only in your main yard.", { monster });
  }
  if (target !== "hcc") {
    return yardRefusedErr("infernoHcc", "Inferno monsters hatch only in the Hatchery Control Centre.", { monster });
  }
  const entry = monsterEntry(monster);
  if (!entry || entry.blocked) return yardBadRequestErr("That monster cannot be hatched.", { monster });
  const roster = save.infernoRoster ?? NO_INFERNO_ROSTER;
  if (!roster.descentPassed) {
    return yardRefusedErr("infernoLocked", "Beat the Descent to hatch Inferno monsters here.", { monster });
  }
  const level = roster.levels[monster];
  if (level === undefined) {
    return yardRefusedErr("locked", "Unlock that monster in the Inferno Strongbox first.", { monster });
  }
  return { level, magma: hatchCost(monster, level) ?? 0 };
};

/** {@link infernoHatchCheck}, throwing its refusal. */
export const infernoHatchGate = (save: HccInfernoSave, target: HatcheryTarget, monster: string): InfernoHatchPrice => {
  const checked = infernoHatchCheck(save, target, monster);
  if (checked instanceof ClientSafeError) throw checked;
  return checked;
};

/** Magma in the Inferno purse. */
export const magmaHeld = (save: HccInfernoSave): number => purseOf(save.iresources).r4;

/**
 * What an Inferno charge writes: the purse less `magma` (the caller has
 * already stopped at what the purse holds) and the purse for the report.
 */
export const chargeMagma = (save: HccInfernoSave, magma: number) => {
  const held = purseOf(save.iresources);
  const iresources = withPurse(save.iresources, { ...held, r4: Math.max(0, held.r4 - magma) });
  return { iresources, purse: purseReport(iresources) };
};

/** What a Magma refund writes: the purse plus `magma` up to its cap, what that let through, and the purse. */
export const refundMagma = (save: HccInfernoSave, magma: number) => {
  const { iresources, credited } = fundPurse(save.iresources, { r4: magma });
  return { iresources, credited: credited.r4, purse: purseReport(iresources) };
};
