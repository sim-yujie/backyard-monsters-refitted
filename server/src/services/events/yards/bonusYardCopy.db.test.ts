import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { MikroORM } from "@mikro-orm/postgresql";

import ormConfig from "../../../mikro-orm.config.js";
import { clearSourceYards, ensureBonusCopy, readSourceYards } from "./bonusYardCopy.js";

/**
 * The bonus yards against a real Postgres, with the migration
 * `20270201_CreateEventYardBonus.ts` applied: who is on the list, that the
 * copied player's rows stay as they were, and that nothing says whose it is.
 *
 * Opt-in: runs only when EVENTS_TEST_DB names a throwaway database (never
 * `bym`).
 */
const dbName = process.env.EVENTS_TEST_DB;
const ME = 995_301;
const [GOOD, BANNED, BOT, AWAY, BARE, TESTER] = [995_302, 995_303, 995_304, 995_305, 995_306, 995_307] as const;
const IDS = [ME, GOOD, BANNED, BOT, AWAY, BARE, TESTER];
const RUN = "zz-brukwar-bonus";
const LIST = `{${IDS.join(",")}}`;

describe.skipIf(!dbName)("bonus yards on a real database", () => {
  let orm: MikroORM;
  const em = () => orm.em.fork();
  const sql = <R = Record<string, any>>(query: string, params: unknown[] = []) => em().execute<R[]>(query, params);

  const clear = async () => {
    await sql(`DELETE FROM bym.event_yard_bonus WHERE userid = ANY(?::int[])`, [LIST]);
    await sql(`DELETE FROM bym.bot WHERE userid = ANY(?::int[])`, [LIST]);
    await sql(`DELETE FROM bym.save WHERE userid = ANY(?::int[])`, [LIST]);
    await sql(`DELETE FROM bym."user" WHERE userid = ANY(?::int[])`, [LIST]);
  };

  beforeAll(async () => {
    if (dbName === "bym") throw new Error("EVENTS_TEST_DB must be a throwaway database, not bym");
    orm = await MikroORM.init({ ...ormConfig, dbName, debug: false, pool: { min: 0, max: 4 } });
    await clear();
    for (const id of IDS) {
      await sql(
        `INSERT INTO bym."user" (userid, username, email, password, blocked_users, banned, last_seen_at)
         VALUES (?, ?, ?, 'x', '[]', ?, now() - ?::interval)`,
        [id, id === TESTER ? `zz_bonus_${id}` : `Hidden_${id}`, `hidden_${id}@bonus-test.org`, id === BANNED, id === AWAY ? "31 days" : "1 day"]
      );
      const buildings = {
        0: { t: 14, l: 7, X: -65, Y: -65, id: 0 },
        1: { t: 52, l: 1, X: 0, Y: 300, id: 1, txt: `Hidden_${id}` },
        ...(id === BARE ? {} : { 2: { t: 21, l: 4, X: 200, Y: 0, id: 2 } }),
      };
      await sql(
        `INSERT INTO bym.save (baseid, userid, saveuserid, createtime, name, basename, credits, type, level, thlevel, buildingdata, champion, attacks, takeover_date, created_at, lastupdate_at)
         VALUES (?, ?, ?, 0, ?, ?, 0, 'main', 33, 7, ?::jsonb, ?::jsonb, '[]', now(), now(), now())`,
        [String(id), id, id, `Hidden_${id}`, `Hidden_${id}`, JSON.stringify(buildings), JSON.stringify([{ t: 1, l: 2, hp: 500, status: 0, nm: `Hidden_${id}` }])]
      );
    }
    await sql(`INSERT INTO bym.bot (userid, seed, persona, level, level_since) VALUES (?, 1, 'x', 7, now())`, [BOT]);
  });

  afterAll(async () => {
    if (!orm) return;
    await clear();
    await orm.close();
  });

  test("the list holds active real players with defences; not the banned, bots, test accounts, the long away or the undefended", async () => {
    const listed = (await readSourceYards(em())).filter((one) => IDS.includes(one.userid));
    expect(listed.map((one) => one.userid).sort()).toEqual([ME, GOOD]);
    expect(listed[0]).toMatchObject({ townHall: 7, towers: 4 });
  });

  test("a copy is made once, names nobody, and leaves the copied player's row as it was", async () => {
    clearSourceYards();
    const rows = () => sql(`SELECT * FROM bym.save WHERE userid = ? ORDER BY basesaveid`, [GOOD]);
    const before = JSON.stringify(await rows());
    // Everyone else on the list stands aside, so the pick is GOOD's.
    const others = (await readSourceYards(em())).map((one) => one.userid).filter((id) => id !== GOOD && id !== ME);
    for (const [index, id] of others.entries()) {
      await sql(`INSERT INTO bym.event_yard_bonus (userid, run_id, baseid, yard, source_userid) VALUES (?, ?, ?, '{}', ?)`, [ME, RUN, `x${index}`, id]);
    }
    const save = { buildingdata: { 0: { t: 14, l: 6, X: -65, Y: -65, id: 0 } } };
    const yard = await ensureBonusCopy(em(), ME, RUN, "916", save);
    const [kept] = await sql(`SELECT source_userid, yard::text AS yard FROM bym.event_yard_bonus WHERE userid = ? AND baseid = '916'`, [ME]);
    expect(Number(kept!.source_userid)).toBe(GOOD);
    for (const text of [JSON.stringify(yard), String(kept!.yard)]) {
      expect(text).not.toContain("Hidden");
      expect(text).not.toContain(String(GOOD));
    }
    expect(await ensureBonusCopy(em(), ME, RUN, "916", save)).toEqual(yard);
    expect(JSON.stringify(await rows())).toBe(before);
  });

  test("a deleted account is forgotten as a source; the copy stays", async () => {
    await sql(`DELETE FROM bym.save WHERE userid = ?`, [GOOD]);
    await sql(`DELETE FROM bym."user" WHERE userid = ?`, [GOOD]);
    const [kept] = await sql(`SELECT source_userid FROM bym.event_yard_bonus WHERE userid = ? AND baseid = '916'`, [ME]);
    expect(kept!.source_userid).toBeNull();
  });
});
