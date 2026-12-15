import type { EntityManager } from "@mikro-orm/postgresql";

import { BaseType } from "../../../enums/Base.js";

/**
 * The rows behind the newcomer split (`newcomerSplit.ts`): the `bym.mr1_split`
 * table (migration `20261229_CreateMr1Split`) and the attack counts read
 * from `bym.attack_logs`, each on one of that table's indexes.
 */

/** One split, as the dashboard's player page lists it. */
export interface SplitRow {
  readonly attackerId: number;
  readonly attackerName: string | null;
  readonly victimId: number;
  readonly victimName: string | null;
  readonly at: Date;
  readonly attacks: number;
  readonly attackerLevel: number;
  readonly victimLevel: number;
}

type Num = number | string;

/**
 * Everyone split from `userid`, whichever side they were on.
 *
 * @param em - The entity manager to read with.
 * @param userid - The player.
 * @returns Their user ids.
 */
export const splitPartnersOf = async (em: EntityManager, userid: number): Promise<number[]> => {
  const rows = await em.execute<{ other: Num }[]>(
    `SELECT victim_userid AS other FROM bym.mr1_split WHERE attacker_userid = ?
     UNION
     SELECT attacker_userid AS other FROM bym.mr1_split WHERE victim_userid = ?`,
    [userid, userid],
  );
  return rows.map((row) => Number(row.other));
};

/** Whether the two players are split, either way round. */
export const isSplitPair = async (em: EntityManager, a: number, b: number): Promise<boolean> => {
  const rows = await em.execute<{ one: Num }[]>(
    `SELECT 1 AS one FROM bym.mr1_split
      WHERE (attacker_userid = ? AND victim_userid = ?) OR (attacker_userid = ? AND victim_userid = ?)
      LIMIT 1`,
    [a, b, b, a],
  );
  return rows.length > 0;
};

/**
 * Attacks on `defender`'s main yard by `attacker` since `since`, as the
 * attack log has them (one row per attack started, `createAttackLog`).
 */
export const mainYardAttacksSince = async (
  em: EntityManager,
  attacker: number,
  defender: number,
  since: Date,
): Promise<number> => {
  const [row] = await em.execute<{ n: Num }[]>(
    `SELECT count(*) AS n FROM bym.attack_logs
      WHERE attacker_userid = ? AND attacktime >= ? AND defender_userid = ? AND type = ?`,
    [attacker, since, defender, BaseType.MAIN],
  );
  return Number(row?.n ?? 0);
};

/**
 * Notes the split. A pair already split stays as it was.
 *
 * @returns Whether a new row was written.
 */
export const recordSplit = async (
  em: EntityManager,
  split: Omit<SplitRow, "attackerName" | "victimName">,
): Promise<boolean> => {
  const rows = await em.execute<{ one: Num }[]>(
    `INSERT INTO bym.mr1_split (attacker_userid, victim_userid, split_at, attacks, attacker_level, victim_level)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT (attacker_userid, victim_userid) DO NOTHING
     RETURNING 1 AS one`,
    [split.attackerId, split.victimId, split.at, split.attacks, split.attackerLevel, split.victimLevel],
  );
  return rows.length > 0;
};

/**
 * Every split `userid` is in, newest first, with both names, for the
 * dashboard's player page.
 */
export const splitsOf = async (em: EntityManager, userid: number): Promise<SplitRow[]> => {
  const rows = await em.execute<
    {
      attacker_userid: Num;
      attacker_name: string | null;
      victim_userid: Num;
      victim_name: string | null;
      split_at: Date | string;
      attacks: Num;
      attacker_level: Num;
      victim_level: Num;
    }[]
  >(
    `SELECT s.attacker_userid, a.username AS attacker_name, s.victim_userid, v.username AS victim_name,
            s.split_at, s.attacks, s.attacker_level, s.victim_level
       FROM bym.mr1_split s
       LEFT JOIN bym."user" a ON a.userid = s.attacker_userid
       LEFT JOIN bym."user" v ON v.userid = s.victim_userid
      WHERE s.attacker_userid = ? OR s.victim_userid = ?
      ORDER BY s.split_at DESC
      LIMIT 50`,
    [userid, userid],
  );
  return rows.map((row) => ({
    attackerId: Number(row.attacker_userid),
    attackerName: row.attacker_name,
    victimId: Number(row.victim_userid),
    victimName: row.victim_name,
    at: new Date(row.split_at),
    attacks: Number(row.attacks),
    attackerLevel: Number(row.attacker_level),
    victimLevel: Number(row.victim_level),
  }));
};
