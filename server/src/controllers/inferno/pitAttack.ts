import type { EntityManager } from "@mikro-orm/core";

import type { Save } from "../../database/models/save.model.js";
import type { User } from "../../database/models/user.model.js";
import { infernoAttackRefusedErr, noInfernoYardErr } from "../../errors/errors.js";
import { academyRanks, type DefenderForces } from "../../game-rules/combat/index.js";
import { newAttackSession } from "../../services/base/attackSession.js";
import { academyLevels } from "../../services/base/combat/abandonedAttack.js";
import { servedDefenderForces } from "../../services/base/combat/defenderForces.js";
import { mapSaveData } from "../../services/base/mapSaveData.js";
import { servedDescentYard } from "../../services/inferno/descent.js";
import { readInfernoProgress } from "../../services/inferno/infernoProgress.js";
import { infernoTribeFlingCapacity, infernoYardLevel } from "../../services/inferno/infernoTribes.js";
import { startInfernoTribeSession } from "../../services/inferno/infernoTribeSession.js";
import { requireInfernoNext } from "../../services/inferno/infernoGate.js";
import { nextPitFloor, pitBaseidOf, pitFloorOf, pitFloorYardOf, pitRefusal } from "../../services/inferno/pit.js";
import { countsOf, type Counts } from "../../services/yard/attackRoster.js";
import { caughtUpInfernoYard } from "./tribeAttack.js";

/**
 * `POST /bm/inferno/attack/start` with kind `"pit"` (beta 12,
 * `services/inferno/pit.ts`): starts an attack on the next floor of Moloch's
 * Pit and mints its session.
 *
 * Refused (`infernoAttackRefusedErr`, 409, with `next` when there is one)
 * while the pit is sealed (`pitSealed`), for a base that is no floor
 * (`notPitFloor`), a floor not open yet (`floorClosed`), once every open
 * floor is cleared (`pitDone`) or for any floor but the next
 * (`notNextFloor`); `noMonsters` with nothing housed.
 *
 * Fought as a Moloch tribe is (`tribeAttack.ts`): from the Inferno yard, its
 * Compound's monsters at its Infernal Academy's levels, one fling carrying
 * what the Compound holds, no champion, catapult or siege; the floor as an
 * Inferno yard with the health and defenders the player's earlier attacks
 * on it left. Its session is the tribe's (one tribe or floor attack at a
 * time), so its save, checkpoints and finaliser are the tribe's routes,
 * which hand a floor to `pitLanding.ts`.
 */

export interface PitAttackStart {
  kind: "pit";
  yardkind: "inferno";
  attackid: number;
  /** The floor, 1-based. */
  floor: number;
  /** For the tribe screens: the floor number again. */
  level: number;
  base: Partial<Save>;
  defenderforces: DefenderForces;
  armybaseid: string;
  army: Counts;
  attackeracademy: Record<string, number>;
  attackerranks?: ReturnType<typeof academyRanks>;
  attackerlevel: number;
  flingercapacity: number;
}

export const startPitAttack = async (
  em: EntityManager,
  user: User,
  baseid: string,
  now: number
): Promise<PitAttackStart> => {
  // The pit is the Inferno's next part (beta 12): closed while `INFERNO_NEXT` is off.
  requireInfernoNext();
  await em.populate(user, ["save"]);
  const main = user.save!;
  if (!(Number(main.baseid_inferno) > 0)) throw noInfernoYardErr();
  const progress = await readInfernoProgress(em, user.userid);
  const refusal = pitRefusal(progress, baseid);
  if (refusal) {
    const next = nextPitFloor(progress);
    throw infernoAttackRefusedErr(refusal, next === null || refusal === "pitSealed" ? {} : { next: pitBaseidOf(next) });
  }
  const floor = pitFloorOf(baseid)!;

  const inferno = await caughtUpInfernoYard(em, user, main, now);
  const army: Counts = {};
  for (const [id, count] of Object.entries(countsOf(inferno.monsters?.housed))) {
    if (count > 0) army[id] = count;
  }
  const flingerCapacity = infernoTribeFlingCapacity(inferno.buildingdata);
  if (Object.keys(army).length === 0 || flingerCapacity <= 0) throw infernoAttackRefusedErr("noMonsters");

  const yard = Object.assign(servedDescentYard(pitFloorYardOf(floor)!, baseid, progress.pitYards[baseid]), {
    attackid: Math.floor(Math.random() * 99999) + 1,
  });
  const defenderForces = await servedDefenderForces(yard, main, now);
  const attackerAcademy = academyLevels(inferno.academy);
  const attackerRanks = academyRanks(inferno.academy);
  const attackerLevel = infernoYardLevel(inferno);

  await startInfernoTribeSession(user.userid, {
    baseid,
    flingerCapacity,
    session: newAttackSession(
      user.userid,
      yard.attackid,
      { [inferno.baseid]: army },
      undefined,
      attackerLevel,
      undefined,
      defenderForces,
      undefined,
      attackerAcademy,
      attackerRanks
    ),
  });

  return {
    kind: "pit",
    yardkind: "inferno",
    attackid: yard.attackid,
    floor,
    level: floor,
    base: await mapSaveData(yard, user, { attack: true }),
    defenderforces: defenderForces,
    armybaseid: inferno.baseid,
    army,
    attackeracademy: attackerAcademy,
    ...(Object.keys(attackerRanks).length > 0 && { attackerranks: attackerRanks }),
    attackerlevel: attackerLevel,
    flingercapacity: flingerCapacity,
  };
};
