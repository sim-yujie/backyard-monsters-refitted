import { redis } from "../../../server.js";
import {
  ATTACK_SESSION_TTL,
  parseAttackSession,
  serialiseAttackSession,
  type AttackSession,
} from "../../base/attackSession.js";
import { ATTACK_FINAL_LOCK_SECONDS } from "../../base/attackCheckpoint.js";

/**
 * The attack session of a Map Room 1 tribe attack (issue #161).
 *
 * A Map Room 2 attack is bound to the defender's row (`attackSessionStore.ts`,
 * keyed by `basesaveid`). A Map Room 1 tribe has no row: every player has their
 * own copy of the four tribes, kept in their `Maproom` record. So the session
 * is keyed by the attacker and the tribe base instead, and holds the same
 * thing, minted by the attack load and required by the save
 * (`checkAttackBinding`, the same 420-second window).
 */

/** The key a player's attack on one tribe base is kept under. */
export const mr1TribeSessionKey = (userid: number, baseid: string) =>
  `attack-session:mr1:${userid}:${baseid}`;

/** The lock that lets exactly one save end that attack (issue #138's rule). */
export const mr1TribeFinalLockKey = (userid: number, baseid: string) =>
  `attack-final:mr1:${userid}:${baseid}`;

export const startMR1TribeSession = async (
  userid: number,
  baseid: string,
  session: AttackSession
): Promise<void> => {
  await redis.setex(mr1TribeSessionKey(userid, baseid), ATTACK_SESSION_TTL, serialiseAttackSession(session));
};

export const readMR1TribeSession = async (userid: number, baseid: string): Promise<AttackSession | null> =>
  parseAttackSession(await redis.get(mr1TribeSessionKey(userid, baseid)));

/** @returns True when the caller now holds the lock. */
export const acquireMR1TribeFinalLock = async (userid: number, baseid: string): Promise<boolean> =>
  (await redis.set(
    mr1TribeFinalLockKey(userid, baseid),
    "1",
    "EX",
    String(ATTACK_FINAL_LOCK_SECONDS),
    "NX"
  )) === "OK";

export const releaseMR1TribeFinalLock = async (userid: number, baseid: string): Promise<void> => {
  await redis.del(mr1TribeFinalLockKey(userid, baseid));
};

/**
 * The last attack that landed on one tribe, and what it banked: what a late
 * final save of that attack is answered with (`scaledMR1Tribes.ts`). A phone
 * put to sleep mid-fight wakes, plays the battle on and sends its save long
 * after the attack landed from its checkpoint; so does a copy of a save that
 * already landed whose answer never arrived. Both are told it is saved, with
 * the landed loot, never "no longer yours to save" (players' reports, Dec
 * 2026). One key per tribe, the next landing's replacing it, so the keys stay
 * bounded by the tribes players have attacked lately, not by every attack.
 */
export interface MR1TribeLanded {
  readonly attackid: number;
  /** What the attacker's storage took (`lootcredited`). */
  readonly credited: Record<string, number>;
}

/** Long enough for a phone asleep all night; a late save after it gets the old refusal. */
export const MR1_TRIBE_LANDED_TTL = 24 * 60 * 60;

export const mr1TribeLandedKey = (userid: number, baseid: string) => `attack-landed-result:mr1:${userid}:${baseid}`;

export const recordMR1TribeLanded = async (userid: number, baseid: string, landed: MR1TribeLanded): Promise<void> => {
  await redis.setex(mr1TribeLandedKey(userid, baseid), MR1_TRIBE_LANDED_TTL, JSON.stringify(landed));
};

export const readMR1TribeLanded = async (userid: number, baseid: string): Promise<MR1TribeLanded | null> => {
  const raw = await redis.get(mr1TribeLandedKey(userid, baseid));
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as { attackid?: unknown; credited?: unknown };
    const attackid = Number(parsed.attackid);
    if (!Number.isSafeInteger(attackid)) return null;
    const credited: Record<string, number> = {};
    if (typeof parsed.credited === "object" && parsed.credited !== null) {
      for (const [key, value] of Object.entries(parsed.credited)) {
        if (typeof value === "number" && Number.isFinite(value)) credited[key] = value;
      }
    }
    return { attackid, credited };
  } catch {
    return null;
  }
};
