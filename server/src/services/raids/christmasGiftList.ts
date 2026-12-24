import type { EntityManager } from "@mikro-orm/postgresql";

import { logger } from "../../utils/logger.js";

/**
 * Who gets the Christmas present (beta 13, owner 24 Dec 2026,
 * `docs/design/christmas-present.md`): every player from Town Hall
 * {@link GIFT_TOWN_HALL} up, saved once, when the server first starts with
 * this release. One who gets there later that week has none.
 *
 * - **Once.** `bym.christmas_gift_list` can hold one row. The first server to
 *   insert it writes the players in the same transaction; another starting at
 *   the same moment waits on that row and then finds it taken, and so does
 *   every later start. Nothing about it is in Redis, so a cleared cache
 *   changes nothing. With no such player it saves nothing (a fresh
 *   database): the next start tries again.
 * - **The order** is the leaderboard's by main yard points: no bots, no banned
 *   players. `rank` is only a record; everyone's present is the same.
 * - **The sender** is the tribe the player attacked most
 *   (`bym.monster_usage`), the one attacked last on a tie; {@link DEFAULT_SENDER}
 *   when they have none counted.
 *
 * The list never changes once saved, so each process keeps it in memory: a
 * yard load asks no query for it.
 */

/** The lowest Town Hall that gets a present (owner, 24 Dec 2026; it was the leaderboard's top 100). */
export const GIFT_TOWN_HALL = 4;

/** Every player who gets one, most main yard points first. */
export const LISTED_SQL = `
  SELECT u.userid
  FROM bym.save s
  JOIN bym."user" u ON u.save_basesaveid = s.basesaveid
  WHERE s.type = 'main'
    AND s.thlevel >= ?
    AND u.banned = false
    AND NOT EXISTS (SELECT 1 FROM bym.bot b WHERE b.userid = u.userid)
  ORDER BY s.empirepoints DESC, s.empirepointsat ASC, s.userid ASC
`;

/** Players written per statement. */
const LIST_CHUNK = 1_000;

/** An unopened present goes this long after the list was saved (owner: one week). */
export const GIFT_SECONDS = 7 * 24 * 60 * 60;

/** The tribes that send presents, by their `monster_usage` key, and their names. Not the practice camp nor the Descent. */
export const GIFT_SENDERS: Readonly<Record<string, string>> = {
  legionnaire: "Legionnaire",
  kozu: "Kozu",
  abunakki: "Abunakki",
  dreadnaut: "Dreadnaut",
  moloch: "Moloch",
};

/** Who sends it to a player with no counted attack on a tribe. */
export const DEFAULT_SENDER = "kozu";

/** The tribe's name for a stored key; the default's for one nobody knows. */
export const senderName = (tribe: string): string => GIFT_SENDERS[tribe] ?? GIFT_SENDERS[DEFAULT_SENDER]!;

/** The list as a process keeps it. */
export interface GiftList {
  readonly savedAt: number;
  readonly expiresAt: number;
  /** Each listed player's sender, by user id. */
  readonly senders: ReadonlyMap<number, string>;
}

/** Each player's most attacked tribe; the last attacked one first on a tie. */
export const SENDER_SQL = `
  SELECT DISTINCT ON (attacker_userid) attacker_userid AS userid, tribe
  FROM (
    SELECT attacker_userid, tribe, count(*) AS attacks, max(landed_at) AS last_at
    FROM bym.monster_usage
    WHERE attacker_userid = ANY(?::int[]) AND tribe = ANY(?::text[])
    GROUP BY attacker_userid, tribe
  ) counted
  ORDER BY attacker_userid, attacks DESC, last_at DESC, tribe ASC
`;

const arrayOf = (values: readonly (number | string)[]): string => `{${values.join(",")}}`;

/** Each of these players' senders; a player with no counted attack is left out. */
export const readSenders = async (em: EntityManager, userids: readonly number[]): Promise<Map<number, string>> => {
  const rows = await em.execute<{ userid: number | string; tribe: string }[]>(SENDER_SQL, [
    arrayOf(userids),
    arrayOf(Object.keys(GIFT_SENDERS)),
  ]);
  return new Map(rows.map((row) => [Number(row.userid), row.tribe]));
};

/**
 * Saves the list unless there is one.
 *
 * @returns How many players it holds when this call saved it; null when one
 *   was there already, or nobody is on it.
 */
export const saveGiftList = async (em: EntityManager, now: number): Promise<number | null> => {
  const there = await em.execute<unknown[]>(`SELECT id FROM bym.christmas_gift_list WHERE id = 1`);
  if (there.length > 0) return null;
  // Worked out before the transaction, which then only writes.
  const players = await em.execute<{ userid: number | string }[]>(LISTED_SQL, [GIFT_TOWN_HALL]);
  const listed = players.map((row, index) => ({ userid: Number(row.userid), rank: index + 1 }));
  if (listed.length === 0) return null;
  const senders = await readSenders(em, listed.map((row) => row.userid));
  return em.transactional(async (tx) => {
    const mine = await tx.execute<unknown[]>(
      `INSERT INTO bym.christmas_gift_list (id, saved_at, expires_at) VALUES (1, ?, ?)
       ON CONFLICT (id) DO NOTHING RETURNING id`,
      [now, now + GIFT_SECONDS]
    );
    if (mine.length === 0) return null;
    for (let start = 0; start < listed.length; start += LIST_CHUNK) {
      const some = listed.slice(start, start + LIST_CHUNK);
      await tx.execute(
        `INSERT INTO bym.christmas_gift (userid, rank, tribe) VALUES ${some.map(() => "(?, ?, ?)").join(", ")}`,
        some.flatMap((row) => [row.userid, row.rank, senders.get(row.userid) ?? DEFAULT_SENDER])
      );
    }
    return listed.length;
  });
};

/** The saved list, or null when there is none yet. */
export const readGiftList = async (em: EntityManager): Promise<GiftList | null> => {
  const [list] = await em.execute<{ saved_at: number; expires_at: number }[]>(
    `SELECT saved_at, expires_at FROM bym.christmas_gift_list WHERE id = 1`
  );
  if (!list) return null;
  const rows = await em.execute<{ userid: number; tribe: string }[]>(`SELECT userid, tribe FROM bym.christmas_gift`);
  return {
    savedAt: Number(list.saved_at),
    expiresAt: Number(list.expires_at),
    senders: new Map(rows.map((row) => [Number(row.userid), row.tribe])),
  };
};

/** This process's copy; null until {@link startGiftList} has read it. */
let kept: GiftList | null = null;

/** How long a start that failed waits before it tries again. */
export const GIFT_RETRY_MS = 60_000;

/**
 * At the server's start: saves the list if there is none, and keeps it.
 * Never throws: a database that is not ready (or a release whose migration
 * has not run) is tried again every {@link GIFT_RETRY_MS} until it answers,
 * and until then nobody gets a present.
 *
 * @returns Stops the retries.
 */
export const startGiftList = (em: () => EntityManager, now: () => number): (() => void) => {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let stopped = false;
  const run = async (): Promise<void> => {
    try {
      const saved = await saveGiftList(em(), now());
      if (saved !== null) logger.info(`Christmas presents: ${saved} players are saved`);
      kept = await readGiftList(em());
    } catch (err) {
      logger.warn(`Christmas presents: the list could not be read: ${(err as Error).message}`);
    }
    if (kept === null && !stopped) {
      timer = setTimeout(() => void run(), GIFT_RETRY_MS);
      timer.unref?.();
    }
  };
  void run();
  return () => {
    stopped = true;
    if (timer !== null) clearTimeout(timer);
  };
};

/** For the tests: this process's copy, set by hand. */
export const setGiftListForTest = (list: GiftList | null): void => {
  kept = list;
};

/** What a player's present is, while the week lasts; null for everyone else. Asks no query. */
export const listedGift = (userid: number, now: number): { readonly tribe: string; readonly expiresAt: number } | null => {
  if (kept === null || now >= kept.expiresAt) return null;
  const tribe = kept.senders.get(userid);
  return tribe === undefined ? null : { tribe, expiresAt: kept.expiresAt };
};
