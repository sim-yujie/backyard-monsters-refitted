import { infernoConfig } from "../../config/InfernoConfig.js";
import { ownAttackLandingErr } from "../../errors/errors.js";
import { redis } from "../../server.js";
import { logger } from "../../utils/logger.js";
import { closeInfernoPlayerAttack, closeInfernoPlayerAttacksOf } from "../inferno/infernoPlayerFinalise.js";
import { listInfernoPlayerAttacks, readInfernoPlayerSession } from "../inferno/infernoPlayerSession.js";
import { listCheckpoints, readCheckpoint } from "./attackCheckpointStore.js";
import { awaitOwnLanding, ownLandingLocks } from "./awaitOwnLanding.js";
import { finaliseAbandonedAttack, finaliseAttacksFor, releaseUnfoughtAttack, releaseUnfoughtAttackOf } from "./finaliseAttack.js";
import { finaliseRowlessAttack, finaliseRowlessAttacksOf, releaseUnfoughtRowlessAttacksOf } from "./finaliseRowlessAttack.js";
import { isInfernoKind, listRowlessCheckpoints, readRowlessCheckpoint, rowlessKindOf } from "./rowlessCheckpoint.js";

/**
 * A player's own attacks, of every kind, as one thing (owner, 28 Dec 2026):
 *
 * - {@link startOnceLanded}: the same monsters are never used twice. A new
 *   attack, by hand or a Repeat, on any kind of yard, starts only once the
 *   last one has landed, and only one starts at a time.
 * - {@link leaveAttack}: the page says it has left an attack, so its yard is
 *   free at once rather than at the player's next load.
 */

/** Held while one attack of a player starts, so two tabs cannot both pass the check. */
export const attackStartKey = (userid: number): string => `attack-starting:${userid}`;

/** Longer than landing the last attack and starting the next can take; let go as soon as the start is done. */
export const ATTACK_START_LOCK_SECONDS = 120;

/** Whether an attack of the player's still has something to land, or is landing right now. */
const ownAttackUnlanded = async (userid: number): Promise<boolean> => {
  if ((await redis.mget(...(await ownLandingLocks(userid)))).some((held) => held !== null)) return true;
  if ((await listCheckpoints()).some(({ checkpoint }) => checkpoint.attackerid === userid)) return true;
  // With the Inferno switched off its attacks wait until it is back on; they hold up nothing else.
  const inferno = infernoConfig.enabled;
  if ((await listRowlessCheckpoints()).some((stored) => stored.userid === userid && (inferno || !isInfernoKind(stored.kind)))) return true;
  return inferno && (await listInfernoPlayerAttacks()).some(({ attack }) => attack.session.attackerid === userid);
};

/**
 * Lands every attack the player left, then starts the next one. Refused, with
 * nothing started, while one of them has yet to land: the attack would count
 * monsters the last one has already flung. That never lasts: an attack the
 * server cannot land is given up two minutes past its window.
 *
 * Anything that goes wrong here refuses the attack too, rather than let it
 * start unchecked.
 *
 * @param trigger - What starts, for the log lines.
 * @throws {ClientSafeError} `ownAttackLandingErr`.
 */
export const startOnceLanded = async <T>(userid: number, trigger: string, start: () => Promise<T>): Promise<T> => {
  const key = attackStartKey(userid);
  if ((await redis.set(key, "1", "EX", String(ATTACK_START_LOCK_SECONDS), "NX")) !== "OK") throw ownAttackLandingErr();
  try {
    await awaitOwnLanding(userid);
    await finaliseAttacksFor(userid, trigger);
    await finaliseRowlessAttacksOf(userid, trigger);
    if (infernoConfig.enabled) await closeInfernoPlayerAttacksOf(userid, trigger);
    await releaseUnfoughtAttackOf(userid);
    await releaseUnfoughtRowlessAttacksOf(userid);
    if (await ownAttackUnlanded(userid)) throw ownAttackLandingErr();
    return await start();
  } finally {
    await redis.del(key);
  }
};

/** The attack a page names as the one it left. */
export interface LeftAttack {
  /** The row attacked; 0 for a yard with none. */
  readonly basesaveid: number;
  readonly baseid: string;
  readonly attackid: number;
}

/**
 * Ends an attack its page has left (`POST /base/leave`): with nothing
 * dropped, the yard is free again and nothing else is written; with something
 * dropped, whose final save did not come, it lands from its last checkpoint.
 * Only the caller's own attack, and only the one named, so a late or repeated
 * call changes nothing. A failure leaves it to the caller's next load or the
 * sweep.
 *
 * @returns Whether an attack was ended.
 */
export const leaveAttack = async (userid: number, { basesaveid, baseid, attackid }: LeftAttack): Promise<boolean> => {
  try {
    if (basesaveid <= 0) {
      const kind = rowlessKindOf(baseid);
      if (!kind) return false;
      const ref = { kind, userid, baseid };
      if ((await readRowlessCheckpoint(ref))?.checkpoint.attackid === attackid) {
        return (await finaliseRowlessAttack(ref, "left")) === "finalised";
      }
      return (await releaseUnfoughtRowlessAttacksOf(userid, attackid)) > 0;
    }

    const inferno = await readInfernoPlayerSession(basesaveid);
    if (inferno?.session.attackerid === userid && inferno.session.attackid === attackid) {
      const closed = await closeInfernoPlayerAttack(basesaveid, "left");
      return closed === "landed" || closed === "released";
    }

    const checkpoint = await readCheckpoint(basesaveid);
    if (checkpoint?.attackerid === userid && checkpoint.attackid === attackid) {
      return (await finaliseAbandonedAttack(basesaveid, "left")) === "finalised";
    }
    return await releaseUnfoughtAttack(basesaveid, userid, attackid);
  } catch (err) {
    logger.error(`Ending the attack ${attackid} that ${userid} left failed: ${err}`);
    return false;
  }
};
