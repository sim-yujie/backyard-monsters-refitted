import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { MikroORM } from "@mikro-orm/postgresql";

import ormConfig from "../mikro-orm.config.js";
import {
  Migration20261217_ResetKorathPower,
  RESET_KORATH_CHAMPIONS_SQL,
  RESET_KORATH_POWER_REWARD_SQL,
} from "./migrations/20261217_ResetKorathPower.js";

/**
 * Beta 10's one-time Korath reset (owner, desk 2 Dec 2026) against a real
 * Postgres: every Korath back to the power his gems hold (0 at the release),
 * every `korathPower` reward set to 0, nothing else touched, and a second run
 * changes nothing.
 *
 * Opt-in, like the other database tests: runs only when EVENTS_TEST_DB names
 * a throwaway database (CI sets it). Its rows use user ids 995_301.. and are
 * deleted afterwards.
 */

const dbName = process.env.EVENTS_TEST_DB;

const POWERED = 995_301;
const GEMMED = 995_302;
const PLAIN = 995_303;
const ODD = 995_304;
const USERS = [POWERED, GEMMED, PLAIN, ODD];
const LIST = USERS.join(",");

const korath = (pl: unknown) => ({ t: 4, l: 6, hp: 175_000, fb: 3, fd: 0, ft: 0, status: 0, pl });
const gorgo = { t: 1, l: 6, hp: 40_000, fb: 0, fd: 0, ft: 0, status: 0, pl: 4 };

describe.skipIf(!dbName)("the beta 10 Korath reset migration on a real database", () => {
  let orm: MikroORM;
  const sql = <R = Record<string, unknown>>(query: string, params: unknown[] = []) =>
    orm.em.fork().execute<R[]>(query, params);
  const ids = new Map<number, number>();

  const rowOf = async (userid: number) => {
    const [row] = await sql<{ champion: Record<string, unknown>[]; rewards: Record<string, unknown> }>(
      `SELECT champion, rewards FROM bym.save WHERE basesaveid = ?`,
      [ids.get(userid)]
    );
    return row!;
  };
  /** The saves of ours a statement changed. */
  const mine = (rows: { basesaveid: number | string }[]): number[] =>
    rows
      .map((row) => Number(row.basesaveid))
      .filter((id) => [...ids.values()].includes(id))
      .sort((a, b) => a - b);

  const clean = async () => {
    await sql(`DELETE FROM bym.save WHERE saveuserid IN (${LIST})`);
    await sql(`DELETE FROM bym."user" WHERE userid IN (${LIST})`);
  };

  beforeAll(async () => {
    if (dbName === "bym") throw new Error("EVENTS_TEST_DB must be a throwaway database, not bym");
    orm = await MikroORM.init({ ...ormConfig, dbName, debug: false, pool: { min: 0, max: 4 } });
    await clean();
    const yards: Record<number, { champion: unknown[]; rewards: Record<string, unknown> }> = {
      // Beta 9's Monster Madness lifted him to 3 and left its prize behind.
      [POWERED]: {
        champion: [gorgo, korath(3)],
        rewards: { korathPower: { id: "korathPower", value: 3 }, other: { id: "other", value: 1 } },
      },
      // Beta 10: two gems spent on him, so his 2 stays.
      [GEMMED]: {
        champion: [korath(2)],
        rewards: { championAbilities: { id: "championAbilities", value: { "1": 3, "4": 2 } } },
      },
      // Nothing to do: a power 0 Korath and a powered Gorgo.
      [PLAIN]: { champion: [korath(0), gorgo], rewards: {} },
      // A power level written as a string is reset too.
      [ODD]: { champion: [korath("3")], rewards: { korathPower: { id: "korathPower", value: 0 } } },
    };
    for (const userid of USERS) {
      const name = `zz_kreset_${userid}`;
      await sql(`INSERT INTO bym."user" (userid, username, email, password, blocked_users) VALUES (?, ?, ?, 'x', '[]') ON CONFLICT DO NOTHING`, [
        userid,
        name,
        `${name}@test.invalid`,
      ]);
      const [saved] = await sql<{ basesaveid: number }>(
        `INSERT INTO bym.save (userid, saveuserid, baseid, type, points, basevalue, createtime, name, credits, attacks,
                               takeover_date, created_at, lastupdate_at, champion, rewards)
         VALUES (?, ?, ?, 'main', '0', '0', 0, 'yard', 0, '[]', now(), now(), now(), ?::jsonb, ?::jsonb)
         RETURNING basesaveid`,
        [userid, userid, String(userid), JSON.stringify(yards[userid]!.champion), JSON.stringify(yards[userid]!.rewards)]
      );
      ids.set(userid, Number(saved!.basesaveid));
    }
  });

  afterAll(async () => {
    if (!orm) return;
    await clean();
    await orm.close();
  });

  test("sets every Korath back to his gem power and every korathPower to 0, touching nothing else", async () => {
    const champions = await sql<{ basesaveid: number }>(RESET_KORATH_CHAMPIONS_SQL);
    expect(mine(champions)).toEqual([ids.get(POWERED)!, ids.get(ODD)!].sort((a, b) => a - b));
    const rewards = await sql<{ basesaveid: number }>(RESET_KORATH_POWER_REWARD_SQL);
    expect(mine(rewards)).toEqual([ids.get(POWERED)!]);

    const powered = await rowOf(POWERED);
    expect(powered.champion).toEqual([gorgo, korath(0)]);
    expect(powered.rewards).toEqual({
      korathPower: { id: "korathPower", value: 0 },
      other: { id: "other", value: 1 },
    });
    expect((await rowOf(GEMMED)).champion).toEqual([korath(2)]);
    expect((await rowOf(PLAIN)).champion).toEqual([korath(0), gorgo]);
    expect((await rowOf(ODD)).champion).toEqual([korath(0)]);
  });

  test("the migration runs, and a second run changes nothing", async () => {
    const before = await Promise.all(USERS.map(rowOf));
    const migration = new Migration20261217_ResetKorathPower(orm.em.getDriver(), orm.config);
    await migration.up();
    expect(await Promise.all(USERS.map(rowOf))).toEqual(before);
    expect(mine(await sql<{ basesaveid: number }>(RESET_KORATH_CHAMPIONS_SQL))).toEqual([]);
    expect(mine(await sql<{ basesaveid: number }>(RESET_KORATH_POWER_REWARD_SQL))).toEqual([]);
  });
});
