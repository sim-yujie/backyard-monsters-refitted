import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { MikroORM } from "@mikro-orm/postgresql";

import { Migration20270111_CreateDominionPractice } from "../../database/migrations/20270111_CreateDominionPractice.js";
import ormConfig from "../../mikro-orm.config.js";
import type { PracticeAction, PracticeView } from "./practiceTypes.js";
import { playPractice } from "./store.js";
import { STARTER } from "./world.js";
import { DAY } from "./rules.js";

const dbName = process.env.EVENTS_TEST_DB;
const A = 998_900;
const B = 998_901;
const C = 998_902;
const NOW = 1_893_456_000;

describe.skipIf(!dbName)("Monster Dominion practice world storage on PostgreSQL", () => {
  let orm: MikroORM;
  const em = () => orm.em.fork();

  const request = (userid: number, revision: number, action: PracticeAction, now = NOW) =>
    playPractice(em(), userid, now, revision, action);

  beforeAll(async () => {
    if (dbName === "bym") throw new Error("Use a throwaway EVENTS_TEST_DB");
    orm = await MikroORM.init({ ...ormConfig, dbName, debug: false, pool: { min: 0, max: 10 } });
    for (let i = 0; i < 2; i++) {
      const migration = new Migration20270111_CreateDominionPractice(orm.em.getDriver(), orm.config);
      await migration.up();
      for (const query of migration.getQueries()) await em().execute(String(query));
    }
    await em().execute(`
      INSERT INTO bym."user" (userid, username, email, password, blocked_users)
      SELECT n, 'zz_dom_practice_' || n, 'zz_dom_practice_' || n || '@test.invalid', 'x', '[]'
      FROM generate_series(?::integer, ?::integer) AS n
    `, [A, C]);
  });

  beforeEach(async () => {
    await em().execute("DELETE FROM bym.dominion_practice WHERE userid IN (?, ?, ?)", [A, B, C]);
  });

  afterAll(async () => {
    if (!orm) return;
    await em().execute(
      `DELETE FROM bym."user" WHERE userid BETWEEN ? AND ? AND username = 'zz_dom_practice_' || userid`,
      [A, C],
    );
    await orm.close();
  });

  test("racing opens share one world, even when sent with different revisions", async () => {
    const views = await Promise.all(Array.from({ length: 6 }, (_, index) => request(A, index, { kind: "open" })));
    const [first] = views;
    expect(first?.revision).toBe(0);
    expect(first?.startsAt).toBe(NOW);
    expect(views.every((view) => view.alias === first?.alias && view.revision === first.revision)).toBe(true);
    expect(await em().execute("SELECT userid FROM bym.dominion_practice WHERE userid = ?", [A])).toEqual([{ userid: A }]);
    expect(JSON.stringify(first)).not.toContain("zz_dom_practice");
  });

  test("practice preparation stays frozen and keeps its layout and champion on Day 1", async () => {
    const prep = await request(A, 0, { kind: "setup" });
    expect(prep.preparing).toBe(true);
    expect(prep.cells).toEqual([]);
    expect(prep.standings).toEqual([]);
    await expect(request(A, prep.revision, { kind: "hatch", id: "C12", count: 1 }, NOW + DAY))
      .rejects.toThrow("Start practice");
    await expect(request(A, prep.revision, { kind: "scout", cell: STARTER }, NOW + DAY))
      .rejects.toThrow("Start practice");
    const champion = await request(A, prep.revision, { kind: "champion", type: 7 }, NOW + DAY);
    expect(champion.now).toBe(prep.now);
    expect(champion.resources).toEqual(prep.resources);
    expect(champion.switchesLeft).toBe(1);
    const bunker = Object.values(prep.yard!.buildingdata).find(building => building.t === 22)!;
    const moved = await request(A, champion.revision, { kind: "move", cell: prep.home, id: bunker.id, x: -885, y: -705 }, NOW + DAY);
    const started = await request(A, moved.revision, { kind: "start" }, NOW + DAY * 2);
    expect(started.preparing).toBeUndefined();
    expect(started.day).toBe(1);
    expect(started.switchesLeft).toBe(1);
    expect(started.attacksLeft).toBe(100);
    expect(started.yard?.buildingdata[String(bunker.id)]).toMatchObject({ x: -885, y: -705 });
    expect(started.army.champions.find(champion => champion.t === 7)?.active).toBe(true);
    expect(started.army.housed).toEqual({});
    expect(started.resources).toEqual(prep.resources);
  });

  test("racing writes charge the hatchery once and reads accept an older revision", async () => {
    const opening = await request(A, 0, { kind: "open" });
    const results = await Promise.allSettled(Array.from({ length: 2 }, () =>
      request(A, opening.revision, { kind: "hatch", id: "C12", count: 2 })));
    const accepted = results.find((result): result is PromiseFulfilledResult<PracticeView> => result.status === "fulfilled");
    const refused = results.find((result): result is PromiseRejectedResult => result.status === "rejected");
    expect(accepted?.value.revision).toBe(opening.revision + 1);
    expect(refused?.reason.message).toContain("Refresh");
    const scout = await request(A, opening.revision, { kind: "scout", cell: STARTER });
    expect(scout.revision).toBe(opening.revision + 1);
    expect(scout.yard?.id).toBe(STARTER);
    expect(scout.resources.r4).toBe(opening.resources.r4 - 1_200_000);
    expect(scout.army.queue.reduce((sum, item) => sum + item.count, 0)).toBe(2);
  });

  test("reset verifies revision and replaces only that player's world", async () => {
    const a = await request(A, 0, { kind: "open" });
    const b = await request(B, 0, { kind: "open" });
    const trained = await request(A, a.revision, { kind: "hatch", id: "C1", count: 1 });
    await expect(request(A, a.revision, { kind: "reset" }, NOW + 12)).rejects.toThrow("Refresh");
    const reset = await request(A, trained.revision, { kind: "reset" }, NOW + 12);
    expect(reset.revision).toBe(trained.revision + 1);
    expect(reset.startsAt).toBe(NOW + 12);
    expect(reset.army.queue).toEqual([]);
    expect(reset.resources).toEqual(a.resources);
    await expect(request(A, trained.revision, { kind: "hatch", id: "C1", count: 1 })).rejects.toThrow("Refresh");

    const neighbour = await request(B, -1, { kind: "refresh" });
    expect(neighbour).toMatchObject({ revision: b.revision, startsAt: b.startsAt, alias: b.alias, resources: b.resources });
    expect(await em().execute(`SELECT save_basesaveid FROM bym."user" WHERE userid IN (?, ?) ORDER BY userid`, [A, B]))
      .toEqual([{ save_basesaveid: null }, { save_basesaveid: null }]);
  });

  test("a practice mutation needs an existing world and account deletion cascades", async () => {
    await expect(request(C, 0, { kind: "reset" })).rejects.toThrow("Open practice");
    expect(await em().execute("SELECT userid FROM bym.dominion_practice WHERE userid = ?", [C])).toEqual([]);
    await request(C, 0, { kind: "open" });
    await em().execute(`DELETE FROM bym."user" WHERE userid = ? AND username = 'zz_dom_practice_' || userid`, [C]);
    expect(await em().execute("SELECT userid FROM bym.dominion_practice WHERE userid = ?", [C])).toEqual([]);
  });
});
