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
 * yard loads and the sweep wait 2, 4, 8, 16 minutes, then every 30
 * ({@link replayBackedOff}). Not for ever: {@link REPLAY_TIMEOUT_GRACE_SECONDS}
 * after the first miss, a battle that still cannot be replayed in time is one
 * that fails, and each further miss counts again. So such an attack lands
 * with no battle a few hours on, rather than its keys running out after 7
 * days and nothing landing at all.
 *
 * The mark holds `attackid:timeouts:notBefore:since` (unix seconds); the
 * owner of the key drops it with the attack's other keys.
 */

/**
 * How long after its first missed deadline a timed-out replay is still only
 * left for later rather than counted as failed: an hour, ample for a pile-up
 * (17 Dec 2026's lasted four minutes), in which yard loads and the sweep try
 * it about five more times.
 */
export const REPLAY_TIMEOUT_GRACE_SECONDS = 60 * 60;

/** The timed-out replays of one attack: how many, when the next try may run, and when the first one ran out. */
export interface ReplayTimeoutMark {
  readonly attackid: number;
  readonly timeouts: number;
  readonly notBefore: number;
  readonly since: number;
}

export const readReplayTimeoutMark = async (key: string): Promise<ReplayTimeoutMark | null> => {
  const raw = await redis.get(key);
  if (!raw) return null;
  const [attackid, timeouts, notBefore, since] = raw.split(":").map(Number);
  return [attackid, timeouts, notBefore, since].every((n) => Number.isSafeInteger(n))
    ? { attackid: attackid!, timeouts: timeouts!, notBefore: notBefore!, since: since! }
    : null;
};

/**
 * Notes one more missed deadline of `attackid`'s replay: the next try by a
 * load or the sweep waits. Throws only if Redis does.
 *
 * @returns The mark now, its wait, and whether this miss counts as a failed
 *   replay (the grace is over).
 */
export const noteReplayTimeout = async (
  key: string,
  attackid: number
): Promise<{ mark: ReplayTimeoutMark; delay: number; counted: boolean }> => {
  const now = getCurrentDateTime();
  const held = await readReplayTimeoutMark(key);
  const same = held !== null && held.attackid === attackid;
  const timeouts = (same ? held.timeouts : 0) + 1;
  const since = same ? held.since : now;
  const delay = landingRetryDelaySeconds(timeouts);
  const mark = { attackid, timeouts, notBefore: now + delay, since };
  await redis.setex(key, ATTACK_CHECKPOINT_TTL, `${attackid}:${timeouts}:${mark.notBefore}:${since}`);
  return { mark, delay, counted: now - since >= REPLAY_TIMEOUT_GRACE_SECONDS };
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
