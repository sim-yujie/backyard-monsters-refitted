import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { MikroORM } from "@mikro-orm/postgresql";

import ormConfig from "../../../mikro-orm.config.js";
import { AttackLogs } from "../../../database/models/attacklogs.model.js";
import { attackersAmong } from "./attackers.js";

/**
 * The red plates' attackers (`attackersAmong`, one DISTINCT query since
 * 17 Dec 2026) on a real Postgres: the same players as the entity read it
 * replaced, and the indexes of migration `20270104_AddAttackLogPairAndAgeIndexes`
 * are there to answer it.
 *
 * Opt-in: runs only when LIVE_MAP_TEST_DB names a throwaway database with
 * every migration applied (never `bym`). Players 994_811..994_815; their
 * attack logs are deleted afterwards.
 */
const dbName = process.env.LIVE_MAP_TEST_DB;

const VIEWER = 994_811;
const A = 994_812;
const B = 994_813;
const C = 994_814;
const D = 994_815;
const PLAYERS = `{${[VIEWER, A, B, C, D]}}`;

describe.skipIf(!dbName)("attackersAmong on a real database", () => {
  let orm: MikroORM;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const sql = <R = Record<string, any>>(query: string, params: unknown[] = []) => orm.em.fork().execute<R[]>(query, params);
  const clear = () =>
    sql(`DELETE FROM bym.attack_logs WHERE attacker_userid = ANY(?::int[]) OR defender_userid = ANY(?::int[])`, [PLAYERS, PLAYERS]);
  const attack = (attacker: number, defender: number) =>
    sql(
      `INSERT INTO bym.attack_logs (attacker_userid, attacker_username, defender_userid, defender_username, type, attacktime)
       VALUES (?, 'zz_a', ?, 'zz_d', 'attack', now())`,
      [attacker, defender],
    );

  /** The entity read `attackersAmong` made before. */
  const before = async (userid: number, ownerIds: number[]) => {
    const others = ownerIds.filter((id) => id !== userid);
    if (others.length === 0) return new Set<number>();
    const logs = await orm.em
      .fork()
      .find(AttackLogs, { defender_userid: userid, attacker_userid: { $in: others } }, { fields: ["attacker_userid"] });
    return new Set(logs.map(({ attacker_userid }) => attacker_userid));
  };

  beforeAll(async () => {
    if (dbName === "bym") throw new Error("LIVE_MAP_TEST_DB must be a throwaway database, not bym");
    orm = await MikroORM.init({ ...ormConfig, dbName, debug: false, pool: { min: 0, max: 2 } });
    await clear();
    for (let n = 0; n < 6; n++) await attack(A, VIEWER);
    await attack(B, VIEWER);
    await attack(C, D); // attacked someone else
    await attack(VIEWER, D); // the viewer's own attack
  });
  afterAll(async () => {
    if (!orm) return;
    await clear();
    await orm.close(true);
  });

  test("names the same attackers as the entity read did", async () => {
    for (const [userid, owners] of [
      [VIEWER, [A, B, C, D, VIEWER]],
      [VIEWER, [C, D]],
      [D, [VIEWER, A, B, C]],
      [A, [VIEWER]],
    ] as [number, number[]][]) {
      const now = [...(await attackersAmong(orm.em.fork(), userid, owners))].sort();
      expect({ userid, now }).toEqual({ userid, now: [...(await before(userid, owners))].sort() });
    }
    expect([...(await attackersAmong(orm.em.fork(), VIEWER, [A, B, C, D]))].sort()).toEqual([A, B]);
  });

  test("the pair and age indexes exist", async () => {
    const rows = await sql<{ indexname: string }>(
      `SELECT indexname FROM pg_indexes WHERE schemaname = 'bym' AND tablename IN ('attack_logs', 'message')`,
    );
    expect(rows.map((row) => row.indexname)).toEqual(
      expect.arrayContaining([
        "attack_logs_defender_userid_attacker_userid_index",
        "attack_logs_attacker_userid_defender_userid_index",
        "attack_logs_attacktime_index",
        "message_created_at_index",
      ]),
    );
  });
});
