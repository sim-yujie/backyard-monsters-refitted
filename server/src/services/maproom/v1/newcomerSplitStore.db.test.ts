import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { MikroORM } from "@mikro-orm/postgresql";

import ormConfig from "../../../mikro-orm.config.js";
import { isSplitPair, mainYardAttacksSince, recordSplit, splitPartnersOf, splitsOf } from "./newcomerSplitStore.js";

/**
 * The newcomer split's SQL on a real Postgres (`bym.mr1_split`, migration
 * `20261229_CreateMr1Split`, and the counts from `bym.attack_logs`).
 *
 * Opt-in like the other dashboard database tests: only when DASHBOARD_TEST_DB
 * names a throwaway database with every migration applied (never `bym`).
 * Players are `nstest_*`, account numbers from 997601; the attacks are in 2032.
 */

const dbName = process.env.DASHBOARD_TEST_DB;

const BULLY = 997601;
const NEWBIE = 997602;
const OTHER = 997603;
const USERS = [BULLY, NEWBIE, OTHER];
const LIST = USERS.join(",");
const T0 = new Date("2032-05-10T12:00:00Z");
const DAY_MS = 86_400_000;

describe.skipIf(!dbName)("the newcomer split's rows on a real database", () => {
  let orm: MikroORM;
  const sql = <R = Record<string, any>>(text: string, params: unknown[] = []) => orm.em.fork().execute<R[]>(text, params);

  const clean = async () => {
    await sql(`DELETE FROM bym.attack_logs WHERE attacker_userid IN (${LIST}) OR defender_userid IN (${LIST})`);
    await sql(`DELETE FROM bym.mr1_split WHERE attacker_userid IN (${LIST}) OR victim_userid IN (${LIST})`);
    await sql(`DELETE FROM bym."user" WHERE userid IN (${LIST})`);
  };

  const logAttack = (attacker: number, defender: number, at: Date, type = "main") =>
    sql(
      `INSERT INTO bym.attack_logs (attacker_userid, attacker_username, defender_userid, defender_username, type, loot, attackreport, attacktime)
       VALUES (?, ?, ?, ?, ?, '{}', '{}', ?)`,
      [attacker, `nstest_${attacker}`, defender, `nstest_${defender}`, type, at],
    );

  beforeAll(async () => {
    if (dbName === "bym") throw new Error("DASHBOARD_TEST_DB must be a throwaway database, not bym");
    orm = await MikroORM.init({ ...ormConfig, dbName, debug: false, pool: { min: 0, max: 4 } });
    await clean();
    for (const userid of USERS) {
      const name = `nstest_${userid}`;
      await sql(
        `INSERT INTO bym."user" (userid, username, email, password, blocked_users, banned) VALUES (?, ?, ?, 'x', '[]', false)`,
        [userid, name, `${name}@test.invalid`],
      );
    }
  });

  afterAll(async () => {
    if (!orm) return;
    await clean();
    await orm.close(true);
  });

  test("counts one player's attacks on another's main yard since a time", async () => {
    await logAttack(BULLY, NEWBIE, new Date(T0.getTime() - 8 * DAY_MS));
    await logAttack(BULLY, NEWBIE, new Date(T0.getTime() - 5 * DAY_MS));
    await logAttack(BULLY, NEWBIE, new Date(T0.getTime() - 1 * DAY_MS));
    await logAttack(BULLY, NEWBIE, new Date(T0.getTime() - 1 * DAY_MS), "outpost");
    await logAttack(OTHER, NEWBIE, new Date(T0.getTime() - 1 * DAY_MS));
    const since = new Date(T0.getTime() - 7 * DAY_MS);
    const em = orm.em.fork();
    expect(await mainYardAttacksSince(em, BULLY, NEWBIE, since)).toBe(2);
    expect(await mainYardAttacksSince(em, NEWBIE, BULLY, since)).toBe(0);
  });

  test("a split is recorded once, found both ways, and listed with both names", async () => {
    const em = orm.em.fork();
    expect(await isSplitPair(em, BULLY, NEWBIE)).toBe(false);
    const split = { attackerId: BULLY, victimId: NEWBIE, at: T0, attacks: 3, attackerLevel: 14, victimLevel: 9 };
    expect(await recordSplit(em, split)).toBe(true);
    expect(await recordSplit(em, split)).toBe(false);

    expect(await isSplitPair(em, BULLY, NEWBIE)).toBe(true);
    expect(await isSplitPair(em, NEWBIE, BULLY)).toBe(true);
    expect(await isSplitPair(em, BULLY, OTHER)).toBe(false);
    expect(await splitPartnersOf(em, BULLY)).toEqual([NEWBIE]);
    expect(await splitPartnersOf(em, NEWBIE)).toEqual([BULLY]);
    expect(await splitPartnersOf(em, OTHER)).toEqual([]);

    const [row] = await splitsOf(em, NEWBIE);
    expect(row).toEqual({
      attackerId: BULLY,
      attackerName: `nstest_${BULLY}`,
      victimId: NEWBIE,
      victimName: `nstest_${NEWBIE}`,
      at: T0,
      attacks: 3,
      attackerLevel: 14,
      victimLevel: 9,
    });
    expect(await splitsOf(em, BULLY)).toHaveLength(1);
  });

  test("a deleted account takes its splits with it", async () => {
    await sql(`DELETE FROM bym.attack_logs WHERE attacker_userid IN (${LIST}) OR defender_userid IN (${LIST})`);
    await sql(`DELETE FROM bym."user" WHERE userid = ?`, [NEWBIE]);
    expect(await splitPartnersOf(orm.em.fork(), BULLY)).toEqual([]);
  });
});
