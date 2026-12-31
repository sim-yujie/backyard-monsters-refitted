import type { TypeOf } from "zod";

import { Save } from "../../database/models/save.model.js";
import type { User } from "../../database/models/user.model.js";
import { attackResultPendingErr } from "../../errors/errors.js";
import type { ClientSafeError } from "../../middleware/clientSafeError.js";
import type { BaseSaveSchema } from "../../schemas/BaseSaveSchema.js";
import { postgres } from "../../server.js";
import { getCurrentDateTime } from "../../utils/getCurrentDateTime.js";
import { logger } from "../../utils/logger.js";
import { checkpointExpired } from "./attackCheckpoint.js";
import { readCheckpoint } from "./attackCheckpointStore.js";
import { landCheckpointedAttack, type YardLandedAnswer } from "./finaliseAttack.js";
import { landedBattleField } from "./landedBattle.js";
import { readLandedResult, submittedAttackId } from "./landedResult.js";
import { mapSaveData } from "./mapSaveData.js";

type BaseSaveData = TypeOf<typeof BaseSaveSchema>;

/**
 * Answers a final save of an attack on a row (a Map Room 1 or 2 player yard,
 * an outpost, a Map Room 2 camp) that came after its attack had landed
 * (patch 10.2): a page that lost its connection or slept and came back too late,
 * having played the battle on, or a copy of a save that landed whose answer was lost. The
 * row's `attackid` is 0 by then, or its session gone, run out or another
 * attack's, so the save meets a refusal ("no longer yours to save").
 *
 * - The attack the save names has landed (from its checkpoint by the
 *   finaliser, or by an earlier copy of this save): the save is told it is
 *   saved (`alreadysaved: 1`), with that landing's `lootcredited`,
 *   `destroyed` and takeover offer, and the yard as it now stands, masked as
 *   any visitor's view. Nothing is written; the save's own figures are never
 *   read.
 * - It has not, but its window has closed with its checkpoint still waiting
 *   for the minute sweep: it lands now, exactly as the sweep would land it
 *   (`landCheckpointedAttack`), and is answered the same way.
 * - Anything else, a save naming no attack among them, keeps its refusal.
 *
 * Called outside the row's final lock: landing it takes the lock itself.
 *
 * @throws {ClientSafeError} `refused`, or `attackResultPendingErr` when the
 *   landing is busy elsewhere or failed (the sweep still lands it).
 */
export const lateYardAnswer = async (
  user: User,
  saveData: BaseSaveData,
  basesaveid: number,
  refused: ClientSafeError
): Promise<Record<string, unknown>> => {
  const submitted = submittedAttackId(saveData.attackid);
  if (submitted === undefined) throw refused;
  const read = () => readLandedResult<YardLandedAnswer>("yard", user.userid, basesaveid, submitted, false);

  let answer = await read();
  let landedNow = false;
  if (!answer) {
    const checkpoint = await readCheckpoint(basesaveid);
    if (
      !checkpoint ||
      checkpoint.attackerid !== user.userid ||
      checkpoint.attackid !== submitted ||
      !checkpointExpired(checkpoint, getCurrentDateTime())
    ) {
      throw refused;
    }
    let status;
    try {
      ({ status } = await landCheckpointedAttack(basesaveid, "late-save"));
    } catch (err) {
      logger.error(`Landing the attack of ${user.username} on ${basesaveid} for its late save failed: ${err}`);
      throw attackResultPendingErr();
    }
    if (status === "busy") throw attackResultPendingErr();
    answer = await read();
    landedNow = status === "finalised";
    if (!answer) throw refused;
  }

  logger.info("Late attack save of {username} (userid {userid}) on base {basesaveid} answered as saved", {
    event: "late-save-already-saved",
    kind: "yard",
    userid: user.userid,
    username: user.username,
    basesaveid,
    attackid: submitted,
    reason: (refused.data as { reason?: unknown } | undefined)?.reason,
    landedNow,
  });

  // The yard as it stands now, read afresh (a landing just now wrote it in a
  // context of its own), and as any visitor sees it: the attack is over.
  const row = await postgres.em.fork().findOne(Save, { basesaveid });
  const filtered = row ? await mapSaveData(row, user) : {};
  return {
    error: 0,
    basesaveid,
    ...filtered,
    ...(answer.destroyed !== undefined && { destroyed: answer.destroyed }),
    lootcredited: answer.lootcredited,
    ...(answer.takeovergrant && { takeovergrant: answer.takeovergrant }),
    ...(answer.repeatplan && { repeatplan: answer.repeatplan }),
    alreadysaved: 1,
    ...(await landedBattleField(user.userid, submitted)),
  };
};
