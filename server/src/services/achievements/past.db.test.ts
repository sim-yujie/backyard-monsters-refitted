import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { MikroORM } from "@mikro-orm/postgresql";

import { achievementConfig } from "../../config/AchievementConfig.js";
import { Migration20270120_CreateAchievementPast } from "../../database/migrations/20270120_CreateAchievementPast.js";
import ormConfig from "../../mikro-orm.config.js";
import { dailyTotals } from "./daily.js";
import { recordAchievementEvents } from "./events.js";
import { sqlReadPast, usePastReader } from "./past.js";

/**
 * Beta 13's achievements against a real Postgres: the migration counts what
 * players did before them, a record takes that once, and two requests at the
 * same moment pay an achievement once.
 *
 * Opt-in: runs only when FRIENDS_TEST_DB names a throwaway database with
 * every migration applied (never `bym`). Players are `pasttest_*`, account
 * numbers from 996341. Everything is deleted afterwards.
 */

const dbName = process.env.FRIENDS_TEST_DB;

const A = 996341;
const B = 996342;
const C = 996343;
const ALL = [A, B, C];
const LIST = ALL.join(",");
const NOW = Math.floor(Date.UTC(2027, 0, 20, 12) / 1000);

describe.skipIf(!dbName)("beta 13's achievements on a real database", () => {
  let orm: MikroORM;
  const em = () => orm.em.fork();
  const sql = <R = Record<string, any>>(query: string, params: unknown[] = []) => em().execute<R[]>(query, params);
  const rewards = achievementConfig.rewards;
  let reader: typeof sqlReadPast;

  const clean = async () => {
    await sql(`DELETE FROM bym.attack_logs WHERE attacker_userid IN (${LIST})`);
    await sql(`DELETE FROM bym.friend_help WHERE helper_userid IN (${LIST})`);
    await sql(`DELETE FROM bym.friend_gift WHERE from_userid IN (${LIST})`);
    for (const table of ["friend", "event_progress", "frostmaw_wasteland", "event_coins", "achievement_past", "notification"]) {
      await sql(`DELETE FROM bym.${table} WHERE userid IN (${LIST})`);
    }
  };
  /** Runs the migration's count again: both statements are safe to repeat. */
  const migrate = async () => {
    const migration = new Migration20270120_CreateAchievementPast(orm.em.getDriver() as never, {} as never);
    await migration.up();
    for (const query of migration.getQueries()) await sql(String(query));
  };
  const attack = (defender: number, at: string) =>
    sql(
      `INSERT INTO bym.attack_logs (attacker_userid, attacker_username, defender_userid, defender_username, type, attacktime)
       VALUES (?, 'a', ?, 'd', 'main', ?)`,
      [A, defender, at],
    );
  const main = async () =>
    (await sql(`SELECT basesaveid, credits, achievements FROM bym.save WHERE userid = ? AND type = 'main'`, [A]))[0]!;
  const store = (record: object) =>
    sql(`UPDATE bym.save SET credits = 100, achievements = ?::jsonb WHERE userid = ? AND type = 'main'`, [JSON.stringify(record), A]);

  beforeAll(async () => {
    if (dbName === "bym") throw new Error("FRIENDS_TEST_DB must be a throwaway database, not bym");
    orm = await MikroORM.init({ ...ormConfig, dbName, debug: false, pool: { min: 0, max: 6 } });
    reader = usePastReader(sqlReadPast);
    for (const userid of ALL) {
      const name = `pasttest_${userid}`;
      await sql(
        `INSERT INTO bym."user" (userid, username, email, password, blocked_users) VALUES (?, ?, ?, 'x', '[]') ON CONFLICT DO NOTHING`,
        [userid, name, `${name}@test.invalid`],
      );
      const [existing] = await sql(`SELECT basesaveid FROM bym.save WHERE userid = ? AND type = 'main'`, [userid]);
      const [row] = existing
        ? [existing]
        : await sql(
            `INSERT INTO bym.save (userid, saveuserid, baseid, type, points, basevalue, createtime, name, credits, attacks,
                                   takeover_date, created_at, lastupdate_at)
             VALUES (?, ?, ?, 'main', '0', '0', 0, 'yard', 100, '[]', now(), now(), now()) RETURNING basesaveid`,
            [userid, userid, `${userid}00`],
          );
      await sql(`UPDATE bym."user" SET save_basesaveid = ? WHERE userid = ?`, [row!.basesaveid, userid]);
    }
  });

  beforeEach(async () => {
    await clean();
    achievementConfig.rewards = true;
  });

  afterEach(() => {
    achievementConfig.rewards = rewards;
  });

  afterAll(async () => {
    if (!orm) return;
    usePastReader(reader);
    await clean();
    await sql(`UPDATE bym."user" SET save_basesaveid = NULL WHERE userid IN (${LIST})`);
    await sql(`DELETE FROM bym.save WHERE userid IN (${LIST})`);
    await sql(`DELETE FROM bym."user" WHERE userid IN (${LIST})`);
    await orm.close();
  });

  test("the migration counts attacks once a player a day, 10 helps a friend a day, gifts, events and Glimmers spent", async () => {
    // B twice on one day, B across UTC midnight, C the same day; an attack on oneself never.
    await attack(B, "2026-12-01T10:00:00Z");
    await attack(B, "2026-12-01T23:59:00Z");
    await attack(B, "2026-12-02T00:01:00Z");
    await attack(C, "2026-12-01T10:00:00Z");
    await attack(A, "2026-12-01T10:00:00Z");
    await sql(
      `INSERT INTO bym.friend_help (helper_userid, owner_userid, baseid, building_id, kind, seconds_saved, reward, help_day)
       SELECT ?, ?, '1', n, 'speedup', 1, '{}'::jsonb, '2026-12-01'::date FROM generate_series(1, 13) AS n
       UNION ALL SELECT ?, ?, '1', 99, 'speedup', 1, '{}'::jsonb, '2026-12-02'::date
       UNION ALL SELECT ?, ?, '1', 98, 'speedup', 1, '{}'::jsonb, '2026-12-01'::date`,
      [A, B, A, B, A, C],
    );
    await sql(
      `INSERT INTO bym.friend_gift (from_userid, to_userid, resource, amount, gift_day, expires_at)
       VALUES (?, ?, 'r1', 1, '2026-12-01', now()), (?, ?, 'r1', 1, '2026-12-02', now())`,
      [A, B, A, C],
    );
    // Three events; the passes, the checklist, an untouched row and a bare Krallen penalty are none.
    await sql(
      `INSERT INTO bym.event_progress (userid, event_id, counter, calendar_days, claimed_tiers, data) VALUES
         (${A}, 'halloween-2026', 12, 0, '[]', '{}'), (${A}, 'christmas-2026', 0, 2, '[]', '{}'), (${A}, 'krallen-2026-11', 0, 0, '[]', '{"loot": 5}'),
         (${A}, 'rookie-pass', 9, 0, '[]', '{}'), (${A}, 'starter-checklist', 9, 0, '[]', '{}'), (${A}, 'mr2-welcome', 9, 0, '[]', '{}'),
         (${A}, 'thanksgiving-2026', 0, 0, '[]', '{}'), (${A}, 'krallen-2026-12', 0, 0, '[]', '{"krallenPenalty": 1}')`,
    );
    await sql(`INSERT INTO bym.frostmaw_wasteland (userid, run_start, cleared, yards) VALUES (?, now(), '{"1": 1}', '{}')`, [A]);
    await sql(`INSERT INTO bym.event_coins (userid, balance, earned, spent) VALUES (?, 5, 1005, 1000), (?, 5, 5, 0)`, [A, B]);

    await migrate();
    expect(await sqlReadPast(em(), A)).toEqual({ playerattacks: 3, helps: 12, gifts: 2, eventsjoined: 4, coinsspent: 1000 });
    // Nothing done, no row.
    expect(await sqlReadPast(em(), B)).toBeNull();
    // The day's first load reads the same events and Glimmers as the migration counted.
    expect(await dailyTotals(em(), A)).toEqual({ friends: 0, eventsjoined: 4, coinsspent: 1000 });
    // A second run changes nothing.
    await migrate();
    expect((await sqlReadPast(em(), A))!.playerattacks).toBe(3);
  });

  test("the past pays once: a second evaluation, or a changed past row, adds nothing", async () => {
    await sql(`INSERT INTO bym.achievement_past (userid, gifts, helps) VALUES (?, 1000, 999)`, [A]);
    await store({ v: 1, s: {}, c: {}, backfilledAt: 1 });
    const { basesaveid } = await main();
    await recordAchievementEvents(em(), basesaveid, {}, NOW);
    let row = await main();
    expect(row.achievements).toMatchObject({ rev: 13, s: { gifts: 1000, helps: 999 }, c: { "44": { shiny: 15, backfill: 1 } } });
    expect(row.credits).toBe(115);
    await sql(`UPDATE bym.achievement_past SET helps = 5000 WHERE userid = ?`, [A]);
    await recordAchievementEvents(em(), basesaveid, { helps: 1 }, NOW);
    row = await main();
    expect(row.achievements.s.helps).toBe(1000);
    // Good Neighbour (10) from that one help; not Yard Saint.
    expect(row.credits).toBe(125);
    expect(row.achievements.c["43"]).toBeUndefined();
  });

  test("eight requests at the same moment pay each achievement once and lose no count", async () => {
    await sql(`INSERT INTO bym.achievement_past (userid, playerattacks) VALUES (?, 200)`, [A]);
    await store({ v: 1, s: { helps: 995 }, c: {}, backfilledAt: 1 });
    const { basesaveid } = await main();
    await Promise.all(Array.from({ length: 8 }, () => recordAchievementEvents(em(), basesaveid, { helps: 1 }, NOW, B)));
    const row = await main();
    expect(row.achievements.s).toMatchObject({ helps: 1003, playerattacks: 201 });
    expect(Object.keys(row.achievements.c).sort()).toEqual(["32", "33", "42"]);
    // Raider 15, Warlord 25, Good Neighbour 10.
    expect(row.credits).toBe(150);
  });
});
