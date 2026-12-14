import type { BaseLoadResponse } from "@/api/types";
import { purseOf } from "@/game/siege/siege";
import { INFERNO_LISTED_MONSTERS, isInfernoMonster, type MonsterEntry } from "./monsterCatalogue";

/**
 * Inferno monsters in the main yard's Hatchery Control Centre (owner, 13 Dec
 * 2026: "allow players to hatch inferno monsters in overworld, same as
 * flash"), as the server's `services/yard/hccInferno.ts` allows them:
 *
 * - the main yard's HCC only, once the Descent is beaten;
 * - the Inferno monsters unlocked in the Inferno Strongbox, listed after the
 *   surface ones (`CREATURELOCKER.as:1243-1252`), each at its Inferno Academy
 *   level, which the load answer sends as `infernohatch`;
 * - paid in Magma from the Inferno purse (`iresources.r4`) at that level's
 *   Inferno price; a cancel gives it back there.
 *
 * Data-driven: a monster the catalogue gains later (Gobbard, IC9) shows as
 * soon as the server lists it as unlocked.
 */

type HccInfernoSave = Pick<BaseLoadResponse, "infernohatch"> & Partial<Pick<BaseLoadResponse, "type">>;

/** True for the main yard (not an outpost, not the Inferno yard). */
const isMainYard = (save: Partial<Pick<BaseLoadResponse, "type">>): boolean =>
  save.type !== "outpost" && save.type !== "inferno";

/** The Inferno monsters this yard's HCC may hatch, id → Inferno Academy level; empty anywhere else. */
export const infernoHatchOf = (save: Partial<HccInfernoSave>): Readonly<Record<string, number>> => {
  if (!isMainYard(save) || !save.infernohatch) return {};
  const levels: Record<string, number> = {};
  for (const [id, raw] of Object.entries(save.infernohatch)) {
    const level = Math.floor(Number(raw));
    if (isInfernoMonster(id)) levels[id] = Number.isFinite(level) && level >= 1 ? level : 1;
  }
  return levels;
};

/** The Inferno monsters this yard's HCC offers, in list order. */
export const hccInfernoMonsters = (save: Partial<HccInfernoSave>): MonsterEntry[] => {
  const levels = infernoHatchOf(save);
  return INFERNO_LISTED_MONSTERS.filter((monster) => !monster.blocked && levels[monster.id] !== undefined);
};

/** The Inferno purse's Magma and its cap. */
export const magmaPurse = (save: Pick<BaseLoadResponse, "iresources">): { held: number; cap: number } => {
  const { held, caps } = purseOf(save.iresources);
  return { held: held.r4, cap: caps.r4 };
};
