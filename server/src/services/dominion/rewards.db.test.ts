import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { MikroORM } from "@mikro-orm/postgresql";
import { CreatePlayerProfile } from "../../database/migrations/20261112_CreatePlayerProfile.js";
import { Migration20270107_CreatePlayerTitles } from "../../database/migrations/20270107_CreatePlayerTitles.js";
import { Migration20270110_CreateDominion } from "../../database/migrations/20270110_CreateDominion.js";
import { DOMINION_CHAMPION_TITLE_ID } from "../../game-data/titles.js";
import ormConfig from "../../mikro-orm.config.js";
import { awardDominionChampions } from "./rewards.js";
import { dominionEndsAt } from "./rules.js";
import { dominionSampleTimes } from "./scoring.js";
import { newWorld } from "./world.js";

const dbName = process.env.EVENTS_TEST_DB;
const START = 1_902_528_000;
const END = dominionEndsAt(START);
const A = 998_941;
const B = 998_942;
const BANNED = 998_943;
const OTHER_WORLD = 998_944;
const ALIASES = ["Iron Mantis", "Pewter Beetle", "Frost Heron", "Amber Finch"];

describe.skipIf(!dbName)("Monster Dominion titles on PostgreSQL", () => {
  let orm: MikroORM;
  const em = () => orm.em.fork();

  beforeAll(async () => {
    if (dbName === "bym") throw new Error("Use a throwaway EVENTS_TEST_DB");
    orm = await MikroORM.init({ ...ormConfig, dbName, debug: false, pool: { min: 0, max: 6 } });
    for (const Migrate of [CreatePlayerProfile, Migration20270107_CreatePlayerTitles, Migration20270110_CreateDominion]) {
      const migration = new Migrate(orm.em.getDriver(), orm.config);
      await migration.up();
      for (const query of migration.getQueries()) await em().execute(String(query));
    }
    await em().execute(`
      INSERT INTO bym."user" (userid, username, email, password, blocked_users, banned)
      SELECT n, 'zz_dom_title_' || n, 'zz_dom_title_' || n || '@test.invalid', 'x', '[]', n = ?
      FROM generate_series(?::integer, ?::integer) AS n
    `, [BANNED, A, OTHER_WORLD]);
    await em().execute("INSERT INTO bym.dominion_season (starts_at, drawn) VALUES (?, true)", [START]);
    await em().execute(`
      INSERT INTO bym.dominion_entry (starts_at, userid, world, alias)
      VALUES (?, ?, 1, ?), (?, ?, 1, ?), (?, ?, 1, ?), (?, NULL, 1, ?), (?, ?, 2, ?)
    `, [
      START, A, ALIASES[0], START, B, ALIASES[1], START, BANNED, ALIASES[2],
      START, ALIASES[3], START, OTHER_WORLD, ALIASES[0],
    ]);
    await em().execute("INSERT INTO bym.player_profile (userid, title) VALUES (?, 'wave-breaker')", [A]);
  });

  afterAll(async () => {
    if (!orm) return;
    await em().execute("DELETE FROM bym.player_title WHERE userid BETWEEN ? AND ? AND title_id = ?", [A, OTHER_WORLD, DOMINION_CHAMPION_TITLE_ID]);
    await em().execute("DELETE FROM bym.player_profile WHERE userid = ?", [A]);
    await em().execute("DELETE FROM bym.dominion_season WHERE starts_at = ?", [START]);
    await em().execute(`
      DELETE FROM bym."user" WHERE userid BETWEEN ? AND ? AND username = 'zz_dom_title_' || userid
    `, [A, OTHER_WORLD]);
    await orm.close();
  });

  test("concurrent finalizations preserve one title per winner and leave equipped titles alone", async () => {
    const world = newWorld(START, ALIASES.map((alias, slot) => ({ alias, bot: slot === 3 })));
    world.now = END;
    for (const seat of world.seats) {
      seat.samples = dominionSampleTimes(START).map((at) => ({ at, empirePoints: 1_500 }));
    }
    await Promise.all(Array.from({ length: 6 }, () => awardDominionChampions(em(), 1, world)));
    const awarded = await em().execute(`
      SELECT userid, extract(epoch FROM earned_at)::integer AS earned
      FROM bym.player_title WHERE userid BETWEEN ? AND ? AND title_id = ? ORDER BY userid
    `, [A, OTHER_WORLD, DOMINION_CHAMPION_TITLE_ID]);
    expect(awarded).toEqual([{ userid: A, earned: END }, { userid: B, earned: END }]);
    expect(await em().execute(`
      SELECT userid, title FROM bym.player_profile WHERE userid BETWEEN ? AND ? ORDER BY userid
    `, [A, OTHER_WORLD])).toEqual([{ userid: A, title: "wave-breaker" }]);
  });
});
