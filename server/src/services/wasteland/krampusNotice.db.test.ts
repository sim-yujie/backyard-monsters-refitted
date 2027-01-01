import { afterAll, beforeAll, beforeEach, describe, expect, mock, test } from "bun:test";
import { MikroORM } from "@mikro-orm/postgresql";

/**
 * "Krampus unlocked" (patch 11.10) against a real Postgres: the migration
 * (run twice); the claim open while the Throne is cleared and Krampus
 * unclaimed, the pop-up due only until shown, marked once.
 *
 * Opt-in, like `wastelandStore.db.test.ts`: runs only when WASTELAND_TEST_DB
 * names a throwaway database with the `bym` schema and the migrations
 * applied, and refuses the shared `bym`. Player 996_211 (rows made and
 * removed here).
 */
const dbName = process.env.WASTELAND_TEST_DB;

mock.module("../../server.js", () => ({ postgres: {}, redis: {} }));

const { Migration20270103_AddKrampusNotice } = await import("../../database/migrations/20270103_AddKrampusNotice.js");
const { default: ormConfig } = await import("../../mikro-orm.config.js");
const { krampusClaimState, krampusRaisable, markKrampusNoticeSeen } = await import("./krampusNotice.js");
const { lockWasteland, markKrampusClaimed, writeWasteland } = await import("./wastelandStore.js");

const PLAYER = 996_211;
const RUN = 1_797_609_600;
const NOW = RUN + 9 * 86_400;

describe.skipIf(!dbName)("\"Krampus unlocked\" on a real database", () => {
  let orm: MikroORM;
  const em = () => orm.em.fork();
  const cleanUp = () => em().execute(`DELETE FROM bym.frostmaw_wasteland WHERE userid = ?`, [PLAYER]);
  const clearThrone = () =>
    em().transactional(async (tx) => {
      const made = await lockWasteland(tx, PLAYER, RUN);
      await writeWasteland(tx, PLAYER, { ...made, throneClearedAt: NOW });
    });

  beforeAll(async () => {
    if (dbName === "bym") throw new Error("WASTELAND_TEST_DB must be a throwaway database, not bym");
    orm = await MikroORM.init({ ...ormConfig, dbName, debug: false, pool: { min: 0, max: 2 } });
  });
  beforeEach(cleanUp);
  afterAll(async () => {
    if (!orm) return;
    await cleanUp();
    await orm.close();
  });

  test("the migration can run again", async () => {
    const migration = new Migration20270103_AddKrampusNotice(orm.em.getDriver(), orm.config);
    await migration.up();
    for (const query of migration.getQueries()) await em().execute(String(query));
  });

  test("open once the Throne falls, shown once, never with the switch off", async () => {
    expect(await krampusClaimState(em(), PLAYER)).toEqual({ claim: false, notice: false, unlocked: false });
    expect(await markKrampusNoticeSeen(em(), PLAYER, NOW)).toBe(false);
    await clearThrone();
    expect(await krampusClaimState(em(), PLAYER)).toEqual({ claim: true, notice: true, unlocked: true });
    expect(await krampusClaimState(em(), PLAYER, false)).toEqual({ claim: false, notice: false, unlocked: false });
    expect(await markKrampusNoticeSeen(em(), PLAYER, NOW + 1)).toBe(true);
    expect(await markKrampusNoticeSeen(em(), PLAYER, NOW + 2)).toBe(false);
    // Shown, not claimed yet (the call failed): the claim stays open for the next load.
    expect(await krampusClaimState(em(), PLAYER)).toEqual({ claim: true, notice: false, unlocked: true });
  });

  test("not due once Krampus is claimed (on the Throne card first)", async () => {
    await clearThrone();
    expect(await markKrampusClaimed(em(), PLAYER, RUN, NOW + 1)).toBe(true);
    expect(await krampusClaimState(em(), PLAYER)).toEqual({ claim: false, notice: false, unlocked: true });
  });

  test("the cage raises him from the Throne's fall on, claimed or not, and in later runs too", async () => {
    expect(await krampusRaisable(em(), PLAYER)).toBe(false);
    await clearThrone();
    expect(await krampusRaisable(em(), PLAYER)).toBe(true);
    await markKrampusClaimed(em(), PLAYER, RUN, NOW + 1);
    await em().transactional((tx) => lockWasteland(tx, PLAYER, RUN + 365 * 86_400));
    expect(await krampusRaisable(em(), PLAYER)).toBe(true);
  });
});
