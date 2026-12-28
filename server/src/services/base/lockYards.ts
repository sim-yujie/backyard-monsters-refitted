import { LockMode, type EntityManager } from "@mikro-orm/core";

import { Save } from "../../database/models/save.model.js";
import { getCurrentDateTime } from "../../utils/getCurrentDateTime.js";

/**
 * The one order yards are locked in: ascending `basesaveid`, whoever they
 * belong to and whatever they are. Two requests that each want two of the same
 * rows then queue for the first instead of each holding what the other wants.
 * "The main yard first" is not that order: an outpost taken from another
 * player can be older than its owner's main yard.
 *
 * So a caller finds the ids first, without a lock ({@link yardIdOf}), locks
 * here, and only then checks anything: ownership, attacks and lists can have
 * changed before the lock was given.
 *
 * @param em - The transaction's entity manager.
 * @returns Each row still there, read afresh, by `basesaveid`.
 */
export const lockYards = async (
  em: EntityManager,
  ids: readonly (number | null | undefined)[]
): Promise<Map<number, Save>> => {
  const wanted = [...new Set(ids.filter((id): id is number => id !== null && id !== undefined))].sort((a, b) => a - b);
  const locked = new Map<number, Save>();
  for (const basesaveid of wanted) {
    const row = await em.findOne(Save, { basesaveid }, { lockMode: LockMode.PESSIMISTIC_WRITE, refresh: true });
    if (row) locked.set(basesaveid, row);
  }
  return locked;
};

declare const underLocks: unique symbol;
/**
 * A second read with every row it is for already locked. What settles a yard
 * for its owner (`settleLockedOutpost`, `settleOutposts`) takes no other: one
 * read before the wait for a lock can be older than what the row by then
 * holds, or than a job that ended while waiting.
 */
export type LockedSecond = number & { readonly [underLocks]: true };

/** {@link lockYards}, and then the second it is. */
export const lockToSettle = async (
  em: EntityManager,
  ids: readonly (number | null | undefined)[]
): Promise<{ locked: Map<number, Save>; now: LockedSecond }> => {
  const locked = await lockYards(em, ids);
  return { locked, now: getCurrentDateTime() as LockedSecond };
};

/** The `basesaveid` of the yard `where` names, read without a lock and without touching the rows a request holds. */
export const yardIdOf = async (
  em: EntityManager,
  where: { baseid?: string; userid?: number; saveuserid?: number; type?: string }
): Promise<number | null> => {
  const row = await em.findOne(Save, where, { fields: ["basesaveid"], disableIdentityMap: true });
  return row?.basesaveid ?? null;
};

/** {@link lockToSettle} for a long list, in one statement: only the locks and the second, for a caller that then reads what it needs. */
export const lockManyYards = async (em: EntityManager, ids: readonly number[]): Promise<LockedSecond> => {
  if (ids.length === 0) return getCurrentDateTime() as LockedSecond;
  // Postgres locks each row as the sort hands it over.
  await em.find(
    Save,
    { basesaveid: { $in: [...new Set(ids)] } },
    { fields: ["basesaveid"], orderBy: { basesaveid: "asc" }, lockMode: LockMode.PESSIMISTIC_WRITE, disableIdentityMap: true }
  );
  return getCurrentDateTime() as LockedSecond;
};
