import { BaseType } from "../../../enums/Base.js";
import { Save } from "../../../database/models/save.model.js";
import { defenderForcesOf, withAttackerBuffs, type DefenderForces } from "../../../game-rules/combat/index.js";
import { postgres } from "../../../server.js";
import { getCurrentDateTime } from "../../../utils/getCurrentDateTime.js";
import { championsHealedTo } from "../../yard/catchUpChampions.js";
import { infernoAcademyOf, withInfernoDefence } from "../../inferno/surfaceLevels.js";

/**
 * The defence an attack load serves (issue #195): the target row's bunker
 * garrisons and caged champion, at the academy levels of the player who owns
 * it, which for an outpost are its owner's main yard's (Q14). The load keeps it
 * in the attack session and hands the same to the client, so both fight one
 * defence.
 *
 * With it go the shop boosts running at attack start (beta.4): the attacked
 * row's own, off its `storedata`, and the attacker's monster boosts, off their
 * main yard's (`GLOBAL.as:816-822`). Only the shop writes those, so nothing
 * the client says can turn one on.
 *
 * The caged champion defends at the health it has healed to by `now`, not
 * the health stored at the owner's last visit: it heals in its cage while
 * the owner is away (`championsHealedTo`).
 *
 * On a main yard or an outpost an Inferno monster defends at its owner's
 * Inferno Academy level (beta 12) and Infernal Lab rank (desk inferno-ranks1,
 * `withInfernoDefence`).
 *
 * @param save - The row being attacked.
 * @param attacker - The attacker's main yard, whose monster boosts they bring.
 * @param now - The attack's start, unix seconds.
 */
export const servedDefenderForces = async (
  save: Save,
  attacker?: Pick<Save, "storedata"> | null,
  now: number = getCurrentDateTime()
): Promise<DefenderForces> => {
  const owner = await defendingOwner(save);
  const read = defenderForcesOf({
    buildingdata: save.buildingdata,
    academy: owner?.academy ?? null,
    champion: championsHealedTo(save.champion, Number(save.savetime), now),
    storedata: save.storedata,
    now,
    // An Inferno yard's housed monsters defend from its Housing Bunkers (Inferno WP 1.6).
    monsters: housedDefenders(save.monsters),
    buildinghealthdata: save.buildinghealthdata,
  });
  const forces = owner && surfaceYard(save) ? withInfernoDefence(read, await infernoAcademyOf(owner)) : read;
  return attacker ? withAttackerBuffs(forces, attacker.storedata, now) : forces;
};

/**
 * The housed monsters a row's Housing Bunkers defend with. A player's Inferno
 * yard keeps them under `monsters.housed`, as every player yard keeps its
 * housing; a Descent or Moloch tribe yard from the data files lists them
 * flat (`{ IC1: 10 }`).
 */
export const housedDefenders = (monsters: Save["monsters"] | undefined): unknown => {
  const housed = monsters?.housed;
  return housed && typeof housed === "object" && !Array.isArray(housed) ? housed : monsters;
};

/** A player's main yard or outpost: its Inferno monsters defend at their Inferno level. */
const surfaceYard = (save: Save): boolean => save.type === BaseType.MAIN || save.type === BaseType.OUTPOST;

/**
 * Whose academy the row's monsters fight at: its own, or its owner's main
 * yard's for an outpost; with the main yard's `baseid_inferno`, where its
 * Inferno monsters' levels are read.
 */
const defendingOwner = async (save: Save): Promise<Pick<Save, "academy" | "baseid_inferno"> | null> => {
  if (save.type !== BaseType.OUTPOST) return save;
  return postgres.em.findOne(
    Save,
    { saveuserid: save.saveuserid, type: BaseType.MAIN },
    { fields: ["academy", "baseid_inferno"] }
  );
};
