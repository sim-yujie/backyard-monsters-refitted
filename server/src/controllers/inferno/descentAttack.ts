import type { EntityManager } from "@mikro-orm/core";

import { Save } from "../../database/models/save.model.js";
import type { User } from "../../database/models/user.model.js";
import { MapRoomVersion } from "../../enums/MapRoom.js";
import { Status } from "../../enums/StatusCodes.js";
import { infernoAttackRefusedErr } from "../../errors/errors.js";
import { academyRanks, type DefenderForces } from "../../game-rules/combat/index.js";
import { postgres } from "../../server.js";
import { brainsOf, healthOf, newAttackSession } from "../../services/base/attackSession.js";
import { surfaceArmy } from "../../services/inferno/surfaceLevels.js";
import { poolAmounts } from "../../services/base/combat/attackLoot.js";
import { servedDefenderForces } from "../../services/base/combat/defenderForces.js";
import { mapSaveData } from "../../services/base/mapSaveData.js";
import {
  descentBaseidOf,
  descentFlingerCapacity,
  descentIndexOf,
  descentLevelOf,
  descentRefusal,
  descentYardOf,
  flingerLevelOf,
  nextDescentIndex,
  purseAmounts,
  servedDescentYard,
} from "../../services/inferno/descent.js";
import { startDescentSession } from "../../services/inferno/descentSession.js";
import { requireInfernoEnabled } from "../../services/inferno/infernoGate.js";
import { readInfernoProgress } from "../../services/inferno/infernoProgress.js";
import { catchUpArmiesForAttack } from "../../services/yard/armies.js";
import { getCurrentDateTime } from "../../utils/getCurrentDateTime.js";
import type { KoaController } from "../../utils/KoaController.js";
import { closeInfernoPlayerAttacksOf } from "../../services/inferno/infernoPlayerFinalise.js";
import { finaliseRowlessAttacksOf } from "../../services/base/finaliseRowlessAttack.js";
import { readRowlessCheckpoint, rowlessKindOf } from "../../services/base/rowlessCheckpoint.js";
import { requirePageRules, stampOf } from "../../services/base/combat/rulesStamp.js";
import { startInfernoPlayerAttack, type InfernoPlayerAttackStart } from "./playerAttack.js";
import { startInfernoTribeAttack, type InfernoTribeAttackStart } from "./tribeAttack.js";
import { startPitAttack, type PitAttackStart } from "./pitAttack.js";

/**
 * `POST /bm/inferno/attack/start` (`docs/design/inferno.md` §3.2, WP 1.11):
 * starts an Inferno attack and mints its attack session. This file builds
 * the kind `"descent"`: the next of the 13 Descent yards. A Moloch tribe
 * (kind `"tribe"`, WP 2.8) is `tribeAttack.ts`.
 *
 * Every refusal comes before anything is written (`infernoAttackRefusedErr`,
 * 409): the cave not up all five levels, the Descent passed, a base that is
 * not a Descent yard or not the next one. Then the attacker's main yard is
 * caught up and what it houses is kept in the session, as for a Map Room 1
 * attack: the Descent is fought with the main army only, never an outpost's
 * (`ATTACK.as:589-591`). The Flinger payload is the main table's at the
 * attacker's own Flinger level (`descentFlingerCapacity`), kept with the
 * session. No catapult and no siege (`UI_TOP.as:289`, `:296`).
 *
 * The yard is fought as an Inferno yard (§2.4 "Yard kind"): kind `"inferno"`,
 * so the Inferno building table (`INFERNOYARDPROPS`), with its housed
 * monsters defending from its Housing Bunkers (`defenderforces`). It is the
 * data file's yard with the health it kept from the player's earlier attacks
 * on it (`inferno_progress.descent_yards`).
 */

/** What the start answers: the yard and everything the client fights it with. */
export interface DescentAttackStart {
  kind: "descent";
  /** The engine's yard kind the battle is fought as. */
  yardkind: "inferno";
  attackid: number;
  /** The yard attacked, 1-13 (base id less 200): from 7 the fight burns surface monsters. */
  descentyard: number;
  /** Flash's Descent counter before this attack, 1-13. */
  level: number;
  /** The yard, as an attack load serves one. */
  base: Partial<Save>;
  defenderforces: DefenderForces;
  attackerbrains: ReturnType<typeof brainsOf>;
  /** Each champion's health now, which it goes out at (`ATTACK.as:532`). */
  attackerhealth?: ReturnType<typeof healthOf>;
  attackeracademy: Record<string, number>;
  attackerranks?: ReturnType<typeof academyRanks>;
  /** What one fling may carry. */
  flingercapacity: number;
  /** The Inferno purse now: the Descent's running loot total. */
  descentloot: ReturnType<typeof purseAmounts>;
  /**
   * The attack's start, unix seconds: the session's own `startedat`, which
   * the replay gives Krallen her Krallen Hunt loot aura by (`battleReplayInput`
   * `auraAt`). The page reads it as an attack load's `currenttime`, so it
   * gives her the aura exactly when the replay does (descent-aura, 24 Nov
   * 2026: without it the page fought without the aura, and 66 saves
   * disagreed with the replay).
   */
  currenttime: number;
}

/**
 * Starts a Descent attack on `baseid` for `user` (the rules above).
 *
 * @param now - Unix seconds.
 * @throws {ClientSafeError} `infernoAttackRefusedErr` when it may not start.
 */
export const startDescentAttack = async (
  em: EntityManager,
  user: User,
  baseid: string,
  now: number
): Promise<DescentAttackStart> => {
  await em.populate(user, ["save"]);
  const progress = await readInfernoProgress(em, user.userid);
  const refusal = descentRefusal(progress, baseid);
  if (refusal) {
    const next = nextDescentIndex(progress);
    throw infernoAttackRefusedErr(refusal, next === null ? {} : { next: descentBaseidOf(next) });
  }

  const index = descentIndexOf(baseid)!;
  const template = descentYardOf(index);
  const kept = progress.descentYards[descentBaseidOf(index)];
  // The defenders the last attack on it left, as the landing rebuilds it (patch 9.7).
  const yard = Object.assign(servedDescentYard(template, descentBaseidOf(index), kept), {
    attackid: Math.floor(Math.random() * 99999) + 1,
  });

  // The main yard caught up, and what it houses kept: the Descent is fought
  // from the main yard only, as a Map Room 1 attack is.
  const armies = await catchUpArmiesForAttack({ user, defender: yard, cell: null, mapversion: MapRoomVersion.V1 });
  const userSave = user.save!;

  const defenderForces = await servedDefenderForces(yard, userSave, now);
  const championBrains = brainsOf(userSave.champion);
  const championHealth = healthOf(userSave.champion);
  // An Inferno monster in the main yard's Housing fights at its Inferno level (beta 10)
  // and Infernal Lab rank (desk inferno-ranks1, `surfaceArmy`).
  const { levels: attackerAcademy, ranks: attackerRanks } = await surfaceArmy(userSave, armies.entryHoused);
  const flingerCapacity = descentFlingerCapacity(flingerLevelOf(userSave.buildingdata));

  const session = newAttackSession(
    user.userid,
    yard.attackid,
    armies.entryHoused,
    undefined,
    undefined,
    poolAmounts(userSave.resources),
    defenderForces,
    championBrains,
    attackerAcademy,
    attackerRanks,
    championHealth
  );
  await startDescentSession(user.userid, { baseid: yard.baseid, flingerCapacity, session });

  return {
    kind: "descent",
    yardkind: "inferno",
    attackid: yard.attackid,
    // The yard's number, 1 to 13, for the client's fight (`AttackSessionOptions.descentYard`):
    // from yard 7 surface monsters burn (WP 1.21).
    descentyard: index + 1,
    level: descentLevelOf(progress),
    base: await mapSaveData(yard, user, { attack: true }),
    defenderforces: defenderForces,
    attackerbrains: championBrains,
    ...(championHealth && { attackerhealth: championHealth }),
    attackeracademy: attackerAcademy,
    ...(Object.keys(attackerRanks).length > 0 && { attackerranks: attackerRanks }),
    flingercapacity: flingerCapacity,
    descentloot: purseAmounts(userSave.iresources),
    // The session's clock, not `now`: the awaits above can cross a second.
    currenttime: session.startedat,
  };
};

/** Kind `"descent"` here, kind `"tribe"` in `tribeAttack.ts`, kind `"pit"` in `pitAttack.ts`, kind `"player"` in `playerAttack.ts`. */
export const infernoAttackStart: KoaController = async (ctx) => {
  requireInfernoEnabled();
  const body = (ctx.request.body ?? {}) as { kind?: unknown; baseid?: unknown };
  // A page with older battle rules is refused before anything is closed,
  // read or spent (owner's fix 1, 23 Nov 2026, `rulesStamp.ts`).
  requirePageRules(ctx, ctx.authUser, stampOf(body), `inferno:${String(body.kind)}`);
  const baseid = String(body.baseid ?? "");
  let start: DescentAttackStart | InfernoTribeAttackStart | InfernoPlayerAttackStart | PitAttackStart;
  // A player attack the caller left is closed first: a new attack never
  // undoes the last one (`infernoPlayerFinalise.ts`).
  await closeInfernoPlayerAttacksOf(ctx.authUser.userid, `attack-start:${String(body.kind)}`);
  // So is a Descent or Moloch tribe attack they left (`finaliseRowlessAttack.ts`),
  // whose session the new one would replace.
  await finaliseRowlessAttacksOf(ctx.authUser.userid, `attack-start:${String(body.kind)}`);
  // One the finaliser could not land just now still holds its checkpoint: a
  // new attack on that yard would replace it and lose that attack (22 Nov 2026).
  const rowlessKind = rowlessKindOf(baseid);
  if (rowlessKind && rowlessKind !== "mr1" && (await readRowlessCheckpoint({ kind: rowlessKind, userid: ctx.authUser.userid, baseid }))) {
    throw infernoAttackRefusedErr("lastAttackLanding");
  }
  if (body.kind === "descent") start = await startDescentAttack(postgres.em, ctx.authUser, baseid, getCurrentDateTime());
  else if (body.kind === "tribe") start = await startInfernoTribeAttack(postgres.em, ctx.authUser, baseid, getCurrentDateTime());
  else if (body.kind === "pit") start = await startPitAttack(postgres.em, ctx.authUser, baseid, getCurrentDateTime());
  else if (body.kind === "player") start = await startInfernoPlayerAttack(postgres.em, ctx.authUser, baseid, getCurrentDateTime());
  else throw infernoAttackRefusedErr("kindNotReady");

  ctx.status = Status.OK;
  ctx.body = { error: 0, ...start };
};
