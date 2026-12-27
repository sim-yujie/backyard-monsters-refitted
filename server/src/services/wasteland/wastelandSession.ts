import { redis } from "../../server.js";
import type { SaveData } from "../../types/EntityData.js";
import { ATTACK_FINAL_LOCK_SECONDS } from "../base/attackCheckpoint.js";
import { ATTACK_SESSION_TTL, serialiseAttackSession } from "../base/attackSession.js";
import { parseDescentSession, type DescentSession } from "../inferno/descentSession.js";

/**
 * The attack session of a Frozen Wasteland attack (Frostmaw, `wastelandAttack.ts`).
 * A Wasteland yard has no row: every player fights their own map's copy, so
 * the session is keyed by the attacker alone, one Wasteland attack at a time,
 * and names its yard, as a Descent session does (`descentSession.ts`, whose
 * stored shape it shares: base id, fling capacity 0, the attack session).
 *
 * Beside it, for a day (the finaliser lands a left attack within minutes of
 * its window closing; a day leaves room for its retries), go the attack's own facts
 * ({@link WastelandAttackFacts}): whose map, which run, and the yard exactly
 * as the start served it. The landing replays the fight on that yard, never a
 * fresh read: another attack on the same yard may have landed in between.
 */

/** What a Wasteland attack started on, kept for its landing. */
export interface WastelandAttackFacts {
  /** Whose map: the attacker's own, or a friend's who called for help. */
  readonly ownerId: number;
  /** The run the attack belongs to (`WastelandAttackGrant.runStart`). */
  readonly runStart: number;
  /** The yard as the start served it: frost defences on, the health it kept, its loot pool. */
  readonly served: SaveData;
  /**
   * The yard's Krampus's health at the start (every yard has one, owner 11 Dec
   * 2026); null only for an attack started before that (an old throne-only
   * fact on any other yard).
   */
  readonly krampusHp: number | null;
  /**
   * Frostmaw was angry (the player's trash talk after their last battle,
   * `frostmawAnswer.ts`): the yard was served with its towers a level up, and
   * its loot pays 25% more at the landing. Absent for a normal attack.
   */
  readonly angry?: true;
  /** The everyday Wasteland's yard (`everyday/`): it lands on that map, not on a run's. */
  readonly everyday?: true;
}

export type WastelandSession = DescentSession;

/** How long an attack's facts are kept before it lands. */
export const WASTELAND_FACTS_TTL = 24 * 60 * 60;

/** And after: long enough for a late copy of its save, then they go (a yard is ~10 kB). */
export const WASTELAND_FACTS_LANDED_TTL = 60 * 60;

export const wastelandSessionKey = (userid: number) => `attack-session:wasteland:${userid}`;

/** The lock that lets exactly one save end that attack (issue #138's rule). */
export const wastelandFinalLockKey = (userid: number) => `attack-final:wasteland:${userid}`;

export const wastelandFactsKey = (userid: number, baseid: string, attackid: number) =>
  `wasteland-attack:${userid}:${baseid}:${attackid}`;

export const startWastelandSession = async (
  userid: number,
  stored: WastelandSession,
  facts: WastelandAttackFacts
): Promise<void> => {
  await redis.setex(
    wastelandFactsKey(userid, stored.baseid, stored.session.attackid),
    WASTELAND_FACTS_TTL,
    JSON.stringify(facts)
  );
  await redis.setex(
    wastelandSessionKey(userid),
    ATTACK_SESSION_TTL,
    JSON.stringify({ baseid: stored.baseid, flingerCapacity: stored.flingerCapacity, session: serialiseAttackSession(stored.session) })
  );
};

export const readWastelandSession = async (userid: number): Promise<WastelandSession | null> =>
  parseDescentSession(await redis.get(wastelandSessionKey(userid)));

/** The facts of attack `attackid` on `baseid`, or null when they are gone (or never were). */
export const readWastelandFacts = async (userid: number, baseid: string, attackid: number): Promise<WastelandAttackFacts | null> => {
  const raw = await redis.get(wastelandFactsKey(userid, baseid, attackid));
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<WastelandAttackFacts>;
    const ownerId = Number(parsed.ownerId);
    const runStart = Number(parsed.runStart);
    if (!Number.isSafeInteger(ownerId) || ownerId <= 0 || !Number.isFinite(runStart)) return null;
    if (!parsed.served || typeof parsed.served !== "object") return null;
    // `throneKrampusHp`: the name facts kept before every yard had a Krampus (a server restart mid-attack).
    const hp = parsed.krampusHp ?? (parsed as { throneKrampusHp?: unknown }).throneKrampusHp;
    return {
      ownerId,
      runStart,
      served: parsed.served,
      krampusHp: typeof hp === "number" && hp >= 0 ? hp : null,
      ...(parsed.angry === true && { angry: true as const }),
      ...(parsed.everyday === true && { everyday: true as const }),
    };
  } catch {
    return null;
  }
};

/** The attack has landed: its facts stay only {@link WASTELAND_FACTS_LANDED_TTL} more. */
export const settleWastelandFacts = async (userid: number, baseid: string, attackid: number): Promise<void> => {
  await redis.expire(wastelandFactsKey(userid, baseid, attackid), WASTELAND_FACTS_LANDED_TTL);
};

/** @returns True when the caller now holds the lock. */
export const acquireWastelandFinalLock = async (userid: number): Promise<boolean> =>
  (await redis.set(wastelandFinalLockKey(userid), "1", "EX", String(ATTACK_FINAL_LOCK_SECONDS), "NX")) === "OK";

export const releaseWastelandFinalLock = async (userid: number): Promise<void> => {
  await redis.del(wastelandFinalLockKey(userid));
};
