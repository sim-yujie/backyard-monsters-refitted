import type { EntityManager } from "@mikro-orm/core";

/** The sequence that hands out mail thread numbers (migration `20270106_AddThreadIdSequence`). */
export const THREAD_ID_SEQUENCE = "bym.thread_threadid_seq";

/**
 * The number for a new mail thread, from its own sequence: never the same twice, however many
 * threads are made at once.
 *
 * Until patch 11.10 each writer took the highest number in `thread` and added one, so two writers
 * at the same moment (two attacks landing together, a notice and a player's mail) took the same
 * number and the second failed on `thread_threadid_unique` (live, Nov-Dec 2026: defence notices
 * lost, and the failed thread left in the request's manager failed its quest count too).
 * A number taken and not used leaves a gap, which nothing minds.
 */
export const nextThreadId = async (em: EntityManager): Promise<number> => {
  const [row] = await (em as unknown as { execute: <R>(sql: string) => Promise<R> }).execute<
    { id: number | string }[]
  >(`SELECT nextval('${THREAD_ID_SEQUENCE}') AS id`);
  const id = Number(row?.id);
  if (!Number.isSafeInteger(id) || id <= 0) throw new Error(`No thread number from ${THREAD_ID_SEQUENCE}`);
  return id;
};
