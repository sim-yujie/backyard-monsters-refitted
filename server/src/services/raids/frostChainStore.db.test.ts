import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { MikroORM } from "@mikro-orm/postgresql";

import { Migration20261220_CreateFrostmawChain } from "../../database/migrations/20261220_CreateFrostmawChain.js";
import ormConfig from "../../mikro-orm.config.js";
import { chainInRun } from "./frostChain.js";
import { markFrostPrize, markFrostStep, readFrostChain, setFrostChainForTest } from "./frostChainStore.js";

/**
 * `bym.frostmaw_chain` against a real Postgres: the migration (run twice),
 * and the guarded writes: a step moves the chain once however many loads or
 * landings race, only from the step before it, and a new run starts again.
 *
 * Opt-in: runs only when FROST_CHAIN_TEST_DB names a throwaway database with
 * the `bym` schema and the migrations applied, and refuses the shared `bym`.
 * Its player is user id 996_101 (no row in `bym.user` needed).
 */
const dbName = process.env.FROST_CHAIN_TEST_DB;

const A = 996_101;
const RUN = 1_797_609_600;
const NEXT_RUN = RUN + 365 * 86_400;
const NOW = RUN + 3_600;

describe.skipIf(!dbName)("Frostmaw's chain on a real database", () => {
  let orm: MikroORM;
  const em = () => orm.em.fork();
  const sql = <R = Record<string, any>>(query: string, params: unknown[] = []) => em().execute<R[]>(query, params);

  beforeAll(async () => {
    if (dbName === "bym") throw new Error("FROST_CHAIN_TEST_DB must be a throwaway database, not bym");
    orm = await MikroORM.init({ ...ormConfig, dbName, debug: false, pool: { min: 0, max: 4 } });
  });

  beforeEach(async () => {
    await sql(`DELETE FROM bym.frostmaw_chain WHERE userid = ?`, [A]);
  });

  afterAll(async () => {
    if (!orm) return;
    await sql(`DELETE FROM bym.frostmaw_chain WHERE userid = ?`, [A]);
    await orm.close();
  });

  test("the migration can run again", async () => {
    const migration = new Migration20261220_CreateFrostmawChain(orm.em.getDriver(), orm.config);
    await migration.up();
    for (const query of migration.getQueries()) await sql(String(query));
    await migration.up();
    for (const query of migration.getQueries()) await sql(String(query));
  });

  test("step 1 makes the row once; two loads at once move it once", async () => {
    const both = await Promise.all([markFrostStep(em(), A, RUN, 1, NOW), markFrostStep(em(), A, RUN, 1, NOW)]);
    expect(both.filter(Boolean)).toHaveLength(1);
    expect(await readFrostChain(em(), A)).toMatchObject({ runStart: RUN, step: 1, lastAt: NOW, riftOpenAt: null });
  });

  test("a step moves only from the step before it, in the same run", async () => {
    await markFrostStep(em(), A, RUN, 1, NOW);
    expect(await markFrostStep(em(), A, RUN, 3, NOW + 10)).toBe(false);
    expect(await markFrostStep(em(), A, NEXT_RUN, 2, NOW + 10)).toBe(false);
    expect(await markFrostStep(em(), A, RUN, 2, NOW + 10)).toBe(true);
    expect(await markFrostStep(em(), A, RUN, 2, NOW + 20)).toBe(false);
    expect((await readFrostChain(em(), A)).step).toBe(2);
  });

  test("step 5 opens the rift; the prize is paid once; a new run starts at 1, the rift kept", async () => {
    await setFrostChainForTest(em(), A, RUN, 4, NOW - 100, false);
    expect(await markFrostStep(em(), A, RUN, 5, NOW, true)).toBe(true);
    expect(await markFrostPrize(em(), A, NOW)).toBe(true);
    expect(await markFrostPrize(em(), A, NOW + 1)).toBe(false);
    expect(await readFrostChain(em(), A)).toMatchObject({ step: 5, riftOpenAt: NOW, prizeAt: NOW });
    expect(chainInRun(await readFrostChain(em(), A), { startsAt: NEXT_RUN }).step).toBe(0);
    expect(await markFrostStep(em(), A, NEXT_RUN, 1, NEXT_RUN + 60)).toBe(true);
    expect(await readFrostChain(em(), A)).toMatchObject({ runStart: NEXT_RUN, step: 1, riftOpenAt: NOW, prizeAt: NOW });
  });

  test("the test hook sets a step and its time, and forgets the rift on ask", async () => {
    await setFrostChainForTest(em(), A, RUN, 4, NOW, false);
    expect(await markFrostStep(em(), A, RUN, 5, NOW, true)).toBe(true);
    expect((await readFrostChain(em(), A)).riftOpenAt).toBe(NOW);
    await setFrostChainForTest(em(), A, RUN, 2, null, true);
    expect(await readFrostChain(em(), A)).toMatchObject({ step: 2, lastAt: null, riftOpenAt: null, prizeAt: null });
  });
});
