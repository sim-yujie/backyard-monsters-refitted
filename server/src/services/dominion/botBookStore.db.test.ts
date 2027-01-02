import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { MikroORM } from "@mikro-orm/postgresql";

import { Migration20270220_CreateDominionBotPlans } from "../../database/migrations/20270220_CreateDominionBotPlans.js";
import ormConfig from "../../mikro-orm.config.js";
import { madeUpPlan } from "../../testing/dominionPlans.js";
import { botBookSize, setBotBook } from "./botBook.js";
import { growBotBook } from "./botBookStore.js";

const dbName = process.env.EVENTS_TEST_DB;
const FIRST = 998_960;
const START = Math.floor(Date.now() / 1_000) + 3_600;

describe.skipIf(!dbName)("the bots' book on PostgreSQL", () => {
  let orm: MikroORM;
  const em = () => orm.em.fork();
  const count = async (where = "true"): Promise<number> =>
    Number((await em().execute<{ n: string }[]>(`SELECT count(*) AS n FROM bym.dominion_bot_plan WHERE ${where}`))[0]!.n);

  beforeAll(async () => {
    if (dbName === "bym") throw new Error("Use a throwaway EVENTS_TEST_DB");
    orm = await MikroORM.init({ ...ormConfig, dbName, debug: false, pool: { min: 0, max: 4 } });
    const migration = new Migration20270220_CreateDominionBotPlans(orm.em.getDriver(), orm.config);
    await migration.up();
    for (const query of migration.getQueries()) await em().execute(String(query));
    await em().execute("DELETE FROM bym.dominion_bot_plan");
    await em().execute(`
      INSERT INTO bym."user" (userid, username, email, password, blocked_users)
      SELECT n, 'zz_dom_book_' || n, 'zz_dom_book_' || n || '@test.invalid', 'x', '[]' FROM generate_series(?::integer, ?::integer) AS n
    `, [FIRST, FIRST + 5]);
    for (let index = 0; index < 6; index++) {
      await em().execute("INSERT INTO bym.attack_plan (userid, wmid, level, slot, baseid, plan) VALUES (?, 1, 38, 'last', '1', ?::jsonb)",
        [FIRST + index, JSON.stringify(madeUpPlan({ C12: 8 + index }))]);
    }
  });

  afterAll(async () => {
    setBotBook([]);
    if (!orm) return;
    await em().execute("DELETE FROM bym.dominion_bot_plan");
    await em().execute("DELETE FROM bym.attack_plan WHERE userid BETWEEN ? AND ?", [FIRST, FIRST + 5]);
    await em().execute('DELETE FROM bym."user" WHERE userid BETWEEN ? AND ?', [FIRST, FIRST + 5]);
    await orm.close(true);
  });

  test("it copies attacks without their players, tries a few at a time, and ends with a book", async () => {
    await growBotBook(em(), START);
    const all = await count();
    // The six camp attacks, and the same six on each kind of player's yard. The database may hold other tests' attacks too.
    expect(all).toBeGreaterThanOrEqual(36);
    expect(await count("target = 'camp:1:38'")).toBe(6);
    expect(await count("rules IS NOT NULL")).toBe(20);
    // What is tried so far can be used already.
    expect(botBookSize()).toBeGreaterThan(0);
    const columns = await em().execute<{ column_name: string }[]>(
      "SELECT column_name FROM information_schema.columns WHERE table_schema = 'bym' AND table_name = 'dominion_bot_plan'");
    expect(columns.map(({ column_name }) => column_name).sort()).toEqual(["added_at", "key", "plan", "result", "rules", "target"]);
    const rows = await em().execute("SELECT * FROM bym.dominion_bot_plan");
    expect(JSON.stringify(rows)).not.toMatch(/zz_dom_book|9989\d\d/);

    for (let tick = 0; tick < all / 20; tick++) await growBotBook(em(), START);
    expect(await count("rules IS NULL")).toBe(0);
    expect(botBookSize()).toBeGreaterThan(0);
    // Done: later ticks neither copy nor try anything again.
    await em().execute("UPDATE bym.dominion_bot_plan SET rules = NULL");
    await growBotBook(em(), START);
    expect(await count("rules IS NULL")).toBe(all);
  }, 60_000);

  test("a later season in the same weeks does not copy the sample again", async () => {
    await em().execute("INSERT INTO bym.attack_plan (userid, wmid, level, slot, baseid, plan) VALUES (?, 11, 38, 'last', '1', ?::jsonb)",
      [FIRST, JSON.stringify(madeUpPlan({ C12: 30 }))]);
    const before = await count();
    await growBotBook(em(), START + 60);
    expect(await count()).toBe(before);
  }, 60_000);
});
