import { redis } from "../../server.js";
import { getCurrentDateTime } from "../../utils/getCurrentDateTime.js";
import { ATTACK_CHECKPOINT_TTL, landingRetryDelaySeconds } from "./attackCheckpoint.js";

/**
 * The mark a finaliser leaves when an attack's replay ran past its deadline
 * (`ReplayTimeoutError`), for the finalisers that give up after a few failed
 * replays: the rowless one (`finaliseRowlessAttack.ts`) and the Inferno player
 * one (`infernoPlayerFinalise.ts`). In a replay pile-up (17 Dec 2026) a battle
 * that needs 3.5 s can miss its 20 s, and counting those misses as failures
 * landed attacks with no battle, their loot lost. So a miss is left for later
 * instead, as Map Room 2 does (`finaliseAttack.ts` `noteLandingTimeout`):
 * yard loads and the sweep wait a few minutes ({@link replayBackedOff}). Not
 * for ever: each finaliser gives the attack up once the server has had its
 * time (`attackCheckpoint.ts` `landingOverdue`).
 *
 * The mark holds `attackid:timeouts:notBefore` (unix seconds); the
 * owner of the key drops it with the attack's other keys.
 */

/** The timed-out replays of one attack: how many, and when the next try may run. */
export interface ReplayTimeoutMark {
  readonly attackid: number;
  readonly timeouts: number;
  readonly notBefore: number;
}

export const readReplayTimeoutMark = async (key: string): Promise<ReplayTimeoutMark | null> => {
  const raw = await redis.get(key);
  if (!raw) return null;
  const [attackid, timeouts, notBefore] = raw.split(":").map(Number);
  return [attackid, timeouts, notBefore].every((n) => Number.isSafeInteger(n))
    ? { attackid: attackid!, timeouts: timeouts!, notBefore: notBefore! }
    : null;
};

/**
 * Notes one more missed deadline of `attackid`'s replay: the next try by a
 * load or the sweep waits. Throws only if Redis does.
 *
 * @returns The mark now, and its wait.
 */
export const noteReplayTimeout = async (
  key: string,
  attackid: number
): Promise<{ mark: ReplayTimeoutMark; delay: number }> => {
  const now = getCurrentDateTime();
  const held = await readReplayTimeoutMark(key);
  const same = held !== null && held.attackid === attackid;
  const timeouts = (same ? held.timeouts : 0) + 1;
  const delay = landingRetryDelaySeconds(timeouts);
  const mark = { attackid, timeouts, notBefore: now + delay };
  await redis.setex(key, ATTACK_CHECKPOINT_TTL, `${attackid}:${timeouts}:${mark.notBefore}`);
  return { mark, delay };
};

/**
 * Whether a yard load or the sweep should leave `attackid` for now: its last
 * replay ran past its deadline and the wait is not over. Never throws: a mark
 * that cannot be read lets the landing go ahead.
 */
export const replayBackedOff = async (key: string, attackid: number, now: number): Promise<boolean> => {
  try {
    const held = await readReplayTimeoutMark(key);
    return held !== null && held.attackid === attackid && now < held.notBefore;
  } catch {
    return false;
  }
};
