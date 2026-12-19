import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { MikroORM } from "@mikro-orm/postgresql";

import ormConfig from "../../../mikro-orm.config.js";
import { forgetRepeatStart, recordRepeatStart, repeatAllowanceFor, repeatStartsInWindow, REPEAT_WINDOW_SECONDS } from "./repeatCap.js";

/**
 * Repeat attack's cap on a real Postgres (beta 12): starts written and read
 * back through `bym.repeat_start`, 100 in 24 hours leaving none, a start 24
 * hours and 1 second old no longer counted and cleared as the next is
 * written, a start taken back, and a deleted account's starts gone with it.
 *
 * Opt-in like the other database tests: only when REPEAT_TEST_DB names a
 * throwaway database with every migration applied (never `bym`). Players are
 * `rctest_*`, account numbers from 997701; the times are in 2032.
 */

const dbName = process.env.REPEAT_TEST_DB;

const PLAYER = 997701;
const OTHER = 997702;
const USERS = [PLAYER, OTHER];
const LIST = USERS.join(",");
const NOW = Math.floor(Date.parse("2032-05-10T12:00:00Z") / 1000);
const DAY = REPEAT_WINDOW_SECONDS;

describe.skipIf(!dbName)("Repeat attack's cap on a real database", () => {
  let orm: MikroORM;
  const sql = <R = Record<string, any>>(text: string, params: unknown[] = []) => orm.em.fork().execute<R[]>(text, params);

  const clean = async () => {
    await sql(`DELETE FROM bym.repeat_start WHERE userid IN (${LIST})`);
    await sql(`DELETE FROM bym."user" WHERE userid IN (${LIST})`);
  };
  const addUser = async (userid: number) => {
    const name = `rctest_${userid}`;
    await sql(
      `INSERT INTO bym."user" (userid, username, email, password, blocked_users, banned) VALUES (?, ?, ?, 'x', '[]', false)`,
      [userid, name, `${name}@test.invalid`],
    );
  };

  beforeAll(async () => {
    if (dbName === "bym") throw new Error("REPEAT_TEST_DB must be a throwaway database, not bym");
    orm = await MikroORM.init({ ...ormConfig, dbName, debug: false, pool: { min: 0, max: 4 } });
    await clean();
    for (const userid of USERS) await addUser(userid);
  });

  afterAll(async () => {
    if (!orm) return;
    await clean();
    await orm.close(true);
  });

  test("100 starts in 24 hours leave none; the oldest comes back 24 hours after it", async () => {
    const em = orm.em.fork();
    for (let i = 0; i < 100; i += 1) await recordRepeatStart(em, PLAYER, NOW - 80_000 + i * 60);
    expect(await repeatAllowanceFor(em, PLAYER, NOW)).toEqual({ left: 0, cap: 100, nextBackAt: NOW - 80_000 + DAY });
    // Another player is untouched.
    expect((await repeatAllowanceFor(em, OTHER, NOW)).left).toBe(100);
    // Once the oldest is 24 hours old, one is back.
    expect((await repeatAllowanceFor(em, PLAYER, NOW - 80_000 + DAY)).left).toBe(1);
  });

  test("a start 24 hours and 1 second old no longer counts, and is cleared as the next is written", async () => {
    const em = orm.em.fork();
    await sql(`DELETE FROM bym.repeat_start WHERE userid = ?`, [PLAYER]);
    await recordRepeatStart(em, PLAYER, NOW - DAY - 1);
    await recordRepeatStart(em, PLAYER, NOW - 3_600);
    expect(await repeatStartsInWindow(em, PLAYER, NOW)).toEqual([NOW - 3_600]);
    await recordRepeatStart(em, PLAYER, NOW);
    const rows = await sql<{ n: string }>(`SELECT count(*) AS n FROM bym.repeat_start WHERE userid = ?`, [PLAYER]);
    expect(Number(rows[0]!.n)).toBe(2);
    expect((await repeatAllowanceFor(em, PLAYER, NOW)).left).toBe(98);
  });

  test("a start taken back does not count", async () => {
    const em = orm.em.fork();
    const before = (await repeatAllowanceFor(em, PLAYER, NOW)).left;
    const id = await recordRepeatStart(em, PLAYER, NOW);
    expect((await repeatAllowanceFor(em, PLAYER, NOW)).left).toBe(before - 1);
    await forgetRepeatStart(em, id);
    expect((await repeatAllowanceFor(em, PLAYER, NOW)).left).toBe(before);
  });

  test("a deleted account's starts go with it", async () => {
    const em = orm.em.fork();
    await recordRepeatStart(em, OTHER, NOW);
    await sql(`DELETE FROM bym."user" WHERE userid = ?`, [OTHER]);
    const rows = await sql<{ n: string }>(`SELECT count(*) AS n FROM bym.repeat_start WHERE userid = ?`, [OTHER]);
    expect(Number(rows[0]!.n)).toBe(0);
    await addUser(OTHER);
  });
});
