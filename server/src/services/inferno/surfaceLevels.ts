import type { EntityManager } from "@mikro-orm/core";
import { Save } from "../../database/models/save.model.js";
import { academyRanks, type DefenderForces, type MonsterRanks } from "../../game-rules/combat/index.js";
import { isInfernoMonster } from "../../game-data/monsterCatalogue.js";
import type { JsonObject } from "../../types/JsonObject.js";
import type { EntryHoused } from "../yard/attackRoster.js";
import { academyLevels } from "../base/combat/abandonedAttack.js";
import { postgres } from "../../server.js";

/**
 * The academy levels a surface army fights at (beta 10, owner, desk
 * b10-numbers, 27 Nov 2026): the main yard's Academy for its surface
 * monsters, and for an Inferno monster brought up through the Cavern
 * (`services/inferno/transfer.ts`) its Inferno Academy level. Before beta 10
 * the surface read only the main Academy, which never trains an Inferno
 * monster, so one always fought at level 1.
 *
 * Their Infernal Lab ranks come with them ({@link withInfernoRanks}, owner,
 * desk inferno-ranks1, 15 Dec 2026); before, only the levels did. Since beta
 * 12 the defender's side reads both too ({@link withInfernoDefence}, owner,
 * desk hatch-polish1, 14 Dec 2026).
 *
 * @param main - The main yard's `academy`.
 * @param inferno - The Inferno yard's `academy`, or null when the player has none.
 */
export const withInfernoLevels = (
  main: JsonObject | null | undefined,
  inferno: JsonObject | null | undefined
): Record<string, number> => {
  const levels = academyLevels(main);
  for (const [id, level] of Object.entries(infernoLevelsOf(inferno))) levels[id] = level;
  return levels;
};

/**
 * The Inferno monsters' levels in an Inferno yard's `academy`, whole and at
 * least 1; a monster it has not trained is absent (level 1).
 *
 * @param inferno - The Inferno yard's `academy`, or null when the player has none.
 */
export const infernoLevelsOf = (inferno: JsonObject | null | undefined): Record<string, number> => {
  const levels: Record<string, number> = {};
  for (const [id, level] of Object.entries(academyLevels(inferno))) {
    if (isInfernoMonster(id) && level >= 1) levels[id] = Math.floor(level);
  }
  return levels;
};

/**
 * The Lab ranks a surface army fights with (owner, desk inferno-ranks1, 15 Dec
 * 2026: "Inferno monsters bring their Infernal Lab ranks everywhere, like
 * their levels"): the main yard's Monster Lab ranks for its surface monsters,
 * and for an Inferno monster its Infernal Lab rank, the Inferno yard's
 * `powerup`. Before, the surface read only the main Lab, which never
 * researches an Inferno monster, so one always fought unranked.
 *
 * @param main - The main yard's `academy`.
 * @param inferno - The Inferno yard's `academy`, or null when the player has none.
 */
export const withInfernoRanks = (
  main: JsonObject | null | undefined,
  inferno: JsonObject | null | undefined
): Record<string, number> => ({ ...academyRanks(main), ...infernoRanksOf(inferno) });

/**
 * The Inferno monsters' Infernal Lab ranks in an Inferno yard's `academy`,
 * whole, 1 to 3; a monster it has not researched is absent (unranked).
 *
 * @param inferno - The Inferno yard's `academy`, or null when the player has none.
 */
export const infernoRanksOf = (inferno: JsonObject | null | undefined): MonsterRanks => {
  const ranks: Record<string, number> = {};
  for (const [id, rank] of Object.entries(academyRanks(inferno))) {
    if (isInfernoMonster(id) && rank !== undefined) ranks[id] = rank;
  }
  return ranks;
};

/**
 * A main yard's or outpost's defence with each Inferno monster at its owner's
 * Inferno Academy level (beta 12, owner, desk hatch-polish1, 14 Dec 2026):
 * the HCC hatches Inferno monsters into the main yard and the Cavern brings
 * them up, and in a Monster Bunker they now defend at the level they attack
 * at ({@link surfaceArmyLevels}). Before, the defence read only the main
 * Academy, which never trains one, so they defended at level 1. The levels
 * are the defence's own `defenderLevels`, so a Spurtz Cannon's hatchlings
 * and a raised Inferno corpse fight at that level too, as on the Inferno yard.
 *
 * Their Infernal Lab ranks too, as for the attacker (owner, desk
 * inferno-ranks1, 15 Dec 2026): each Inferno monster's `defenderRanks` is
 * its Inferno yard's `powerup` ({@link infernoRanksOf}). The attack load
 * freezes the defence into the attack session (and a raid into its fight),
 * and every replay fights what was frozen, so a battle fought before keeps
 * the levels and ranks it was fought at.
 *
 * Returns `forces` itself when nothing changes, so a player with no Inferno
 * yard (or none trained) serves exactly what they did.
 *
 * @param forces - The defence read off the main yard's or outpost's save.
 * @param inferno - The owner's Inferno yard's `academy`, or null when they have none.
 */
export const withInfernoDefence = (
  forces: DefenderForces,
  inferno: JsonObject | null | undefined
): DefenderForces => {
  const levels = Object.entries(infernoLevelsOf(inferno)).filter(([id, level]) => forces.defenderLevels[id] !== level);
  const ranks = Object.entries(infernoRanksOf(inferno)).filter(([id, rank]) => forces.defenderRanks?.[id] !== rank);
  if (levels.length === 0 && ranks.length === 0) return forces;
  return {
    ...forces,
    defenderLevels: { ...forces.defenderLevels, ...Object.fromEntries(levels) },
    ...(ranks.length > 0 && { defenderRanks: { ...forces.defenderRanks, ...Object.fromEntries(ranks) } }),
  };
};

/** Whether any yard the attacker can fling from holds an Inferno monster; unknown counts as yes. */
const bringsInferno = (entryHoused: EntryHoused | undefined): boolean =>
  !entryHoused ||
  Object.values(entryHoused).some((housed) =>
    Object.entries(housed ?? {}).some(([id, count]) => isInfernoMonster(id) && Number(count) > 0)
  );

/**
 * {@link withInfernoLevels} for an attack start: reads the attacker's Inferno
 * yard only when the army can fling an Inferno monster, so an attack without
 * one costs no extra query.
 *
 * @param attacker - The attacker's main yard.
 * @param entryHoused - What the attacker's yards housed at the attack's start.
 */
export const surfaceArmyLevels = async (
  attacker: Pick<Save, "academy" | "baseid_inferno">,
  entryHoused: EntryHoused | undefined
): Promise<Record<string, number>> =>
  bringsInferno(entryHoused)
    ? withInfernoLevels(attacker.academy, await infernoAcademyOf(attacker))
    : academyLevels(attacker.academy);

/** What a surface army fights at: its academy levels and its Lab ranks. */
export interface SurfaceArmy {
  readonly levels: Record<string, number>;
  readonly ranks: Record<string, number>;
}

/**
 * {@link withInfernoLevels} and {@link withInfernoRanks} for an attack start,
 * frozen into the session and served as `attackeracademy` and
 * `attackerranks`: reads the attacker's Inferno yard only when the army can
 * fling an Inferno monster, so an attack without one costs no extra query.
 *
 * @param attacker - The attacker's main yard.
 * @param entryHoused - What the attacker's yards housed at the attack's start.
 */
export const surfaceArmy = async (
  attacker: Pick<Save, "academy" | "baseid_inferno">,
  entryHoused: EntryHoused | undefined
): Promise<SurfaceArmy> => {
  if (!bringsInferno(entryHoused)) {
    return { levels: academyLevels(attacker.academy), ranks: academyRanks(attacker.academy) };
  }
  const inferno = await infernoAcademyOf(attacker);
  return { levels: withInfernoLevels(attacker.academy, inferno), ranks: withInfernoRanks(attacker.academy, inferno) };
};

/**
 * The player's Inferno yard's `academy`, read off their main yard's
 * `baseid_inferno`, or null when they have none.
 *
 * @param main - The player's main yard.
 * @param em - The entity manager to read with; the shared one when absent.
 */
export const infernoAcademyOf = async (
  main: Pick<Save, "baseid_inferno">,
  em?: Pick<EntityManager, "findOne">
): Promise<JsonObject | null> => {
  const infernoId = Number(main.baseid_inferno);
  if (!(infernoId > 0)) return null;
  const inferno = await (em ?? postgres.em).findOne(Save, { baseid: String(infernoId) }, { fields: ["academy"] });
  return (inferno?.academy as JsonObject | null | undefined) ?? null;
};

/**
 * The main yard's `academy` with each Inferno monster's Inferno level and
 * Infernal Lab rank laid over it, `{ id: { level, powerup } }`, for a check that reads an academy blob before
 * the attack load freezes the levels (Repeat's plan check, `planCheck.ts`).
 * Read only when `bringsInferno` says the plan flings one.
 *
 * @param attacker - The attacker's main yard.
 * @param bringsInferno - Whether the army can fling an Inferno monster.
 */
export const surfaceAcademy = async (
  attacker: Pick<Save, "academy" | "baseid_inferno">,
  bringsInferno: boolean
): Promise<JsonObject | null | undefined> => {
  if (!bringsInferno) return attacker.academy as JsonObject | null | undefined;
  const inferno = await infernoAcademyOf(attacker);
  const levels = withInfernoLevels(attacker.academy, inferno);
  const ranks = infernoRanksOf(inferno);
  const academy: JsonObject = { ...((attacker.academy as JsonObject | null | undefined) ?? {}) };
  for (const [id, level] of Object.entries(levels)) {
    if (isInfernoMonster(id)) academy[id] = ranks[id] ? { level, powerup: ranks[id] } : { level };
  }
  return academy;
};

/**
 * The Inferno monsters' part of an Inferno yard's `academy`, `{ id: { level,
 * powerup } }`, for the owner's load of a main yard or outpost
 * (`infernoacademy`, owner, desk inferno-ranks1, 15 Dec 2026): the levels and
 * Infernal Lab ranks the server's defence ({@link withInfernoDefence}) and an
 * attack start ({@link surfaceArmy}) give the Inferno monsters there, so the
 * client's own-yard practice, attack roster, juice and housing read the same.
 * Sent whatever the Descent, as the defence reads it; null when the player
 * has no Inferno yard or it has trained and researched no Inferno monster.
 *
 * @param inferno - The Inferno yard's `academy`, or null when the player has none.
 */
export const infernoMonstersAcademy = (inferno: JsonObject | null | undefined): JsonObject | null => {
  const levels = infernoLevelsOf(inferno);
  const ranks = infernoRanksOf(inferno);
  const academy: JsonObject = {};
  for (const id of new Set([...Object.keys(levels), ...Object.keys(ranks)])) {
    academy[id] = { level: levels[id] ?? 1, ...(ranks[id] !== undefined && { powerup: ranks[id] }) };
  }
  return Object.keys(academy).length > 0 ? academy : null;
};
