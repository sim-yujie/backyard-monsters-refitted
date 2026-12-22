import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { MikroORM } from "@mikro-orm/postgresql";

import type { EventDefinition } from "../../../game-data/events/events.js";
import ormConfig from "../../../mikro-orm.config.js";
import { sqlProgressStore } from "../../events/progressStore.js";
import { sqlWaveProgressStore } from "../../events/waves/waveProgress.js";
import { readProfile } from "../../profile/profiles.js";
import { readTitleList, showTitle } from "../titles.js";
import { forgetSettledRuns, settleDueWinners, settleRun } from "./settleWinners.js";
import { recordWinners } from "./winnerStore.js";

/**
 * Winner titles against a real Postgres: each event's places from its own
 * tables, settled once whatever races it, and shown on the profile and in
 * the picker.
 *
 * Opt-in: runs only when DASHBOARD_TEST_DB names a throwaway database with
 * every migration applied (never `bym`). Players are 996401 to 996408; the
 * runs' ids lie in the years 3001 up, or start at 9 billion, so no real run
 * is touched. Everything is deleted afterwards.
 */

const dbName = process.env.DASHBOARD_TEST_DB;
const [A, B, C, D, E, F, BANNED, BOT] = [996401, 996402, 996403, 996404, 996405, 996406, 996407, 996408] as const;
const ALL = [A, B, C, D, E, F, BANNED, BOT];
const LIST = ALL.join(",");
const DAY = 86_400;
/** The test events run on these ten days. */
const START = 1_000_000_000;
const END = START + 10 * DAY;
const OVER = END + 2 * DAY;
const RUNS = `(run_id ~ '-300[0-9]$' OR run_id ~ '-9[0-9]{9}$')`;

const iso = (seconds: number) => new Date(seconds * 1000).toISOString();
const event = (id: string, startsAt = START, endsAt = END): EventDefinition => ({
  id,
  title: id,
  text: "",
  kind: "x",
  startsAt: iso(startsAt),
  endsAt: iso(endsAt),
});
const run = (id: string, startsAt = START, endsAt = END) => ({ id, startsAt, endsAt, superseded: false });

describe.skipIf(!dbName)("winner titles on a real database", () => {
  let orm: MikroORM;
  const em = () => orm.em.fork();
  const sql = <R = Record<string, any>>(query: string, params: unknown[] = []) => em().execute<R[]>(query, params);

  const clean = async () => {
    await sql(`DELETE FROM bym.event_winner WHERE ${RUNS}`);
    await sql(`DELETE FROM bym.event_settled WHERE ${RUNS}`);
    for (const table of ["player_title", "player_profile", "event_progress", "event_yard", "event_coin_log", "frostmaw_wasteland"]) {
      await sql(`DELETE FROM bym.${table} WHERE userid IN (${LIST})`);
    }
  };

  /** A progress row from before `counter_at` existed. */
  const old = (userid: number, id: string, counter: number, updatedAt: number, over: { days?: number; tiers?: number[]; data?: object } = {}) =>
    sql(
      `INSERT INTO bym.event_progress (userid, event_id, counter, updated_at, calendar_days, claimed_tiers, data)
       VALUES (?, ?, ?, to_timestamp(?), ?, ?::jsonb, ?::jsonb)`,
      [userid, id, counter, updatedAt, over.days ?? 0, JSON.stringify(over.tiers ?? []), JSON.stringify(over.data ?? {})],
    );
  const paid = (userid: number, reason: string, at: number, key: string | null = null) =>
    sql(`INSERT INTO bym.event_coin_log (userid, amount, reason, award_key, created_at) VALUES (?, 5, ?, ?, to_timestamp(?))`, [userid, reason, key, at]);
  const winners = async (id: string) =>
    (await sql(`SELECT place, userid, proven FROM bym.event_winner WHERE run_id = ? ORDER BY place`, [id])).map((row) => [row.place, row.userid, row.proven]);

  beforeAll(async () => {
    if (dbName === "bym") throw new Error("DASHBOARD_TEST_DB must be a throwaway database, not bym");
    orm = await MikroORM.init({ ...ormConfig, dbName, debug: false, pool: { min: 0, max: 6 } });
    for (const userid of ALL) {
      const name = `winnertest_${userid}`;
      await sql(`INSERT INTO bym."user" (userid, username, email, password, blocked_users, banned) VALUES (?, ?, ?, 'x', '[]', ?) ON CONFLICT DO NOTHING`, [
        userid,
        name,
        `${name}@test.invalid`,
        userid === BANNED,
      ]);
    }
    await sql(`INSERT INTO bym.bot (userid, seed, persona, level, level_since, state) VALUES (?, 1, 'army', 24, now(), 'seeded') ON CONFLICT DO NOTHING`, [BOT]);
  });

  beforeEach(async () => {
    forgetSettledRuns();
    await clean();
  });

  afterAll(async () => {
    if (!orm) return;
    await clean();
    await sql(`DELETE FROM bym.bot WHERE userid = ?`, [BOT]);
    await sql(`DELETE FROM bym."user" WHERE userid IN (${LIST})`);
    await orm.close();
  });

  test("a seasonal event: the top five, no sixth, no banned player or bot", async () => {
    const id = "halloween-3001";
    for (const [userid, score] of [[A, 60], [B, 50], [C, 40], [D, 30], [E, 20], [F, 10], [BANNED, 99], [BOT, 98]] as const) {
      await old(userid, id, score, START + 100);
    }
    expect(await settleDueWinners(em(), OVER, [event(id)])).toEqual([id]);
    expect(await winners(id)).toEqual([[1, A, true], [2, B, true], [3, C, true], [4, D, true], [5, E, true]]);
  });

  test("a tie goes to the first there, by the recorded moment, not the last claim", async () => {
    const id = "christmas-3001";
    await sqlProgressStore.addToCounter(em(), B, id, 7);
    await sqlProgressStore.addToCounter(em(), A, id, 7);
    // B's row changes last, by a claim: B was still first.
    expect(await sqlProgressStore.claimTier(em(), B, id, 0, 5)).toBe(true);
    await sqlProgressStore.addToCounter(em(), B, id, 0);
    await settleRun(em(), run(id));
    expect(await winners(id)).toEqual([[1, B, true], [2, A, true]]);
  });

  test("a past tie: a row whose last change was a claim proves only an upper bound", async () => {
    const id = "thanksgiving-3001";
    await old(A, id, 275, START + 500, { days: 3 }); // last change: a claim, logged with it
    await paid(A, "calendar", START + 100);
    await paid(A, "calendar", START + 500);
    await old(B, id, 275, START + 400, { days: 3 }); // last change: a turkey
    await paid(B, "calendar", START + 100);
    await old(C, id, 300, START + 900, { days: 3 }); // no tie: proven whatever moved it
    await settleRun(em(), run(id));
    expect(await winners(id)).toEqual([[1, C, true], [2, B, false], [3, A, false]]);
  });

  test("Wild Monster Invasion: a past wave's prize says when it was beaten; later lost waves do not count", async () => {
    const id = "wmi1-9000000001";
    await old(A, id, 20, START + 900, { data: { lost: 2 } });
    await paid(A, "wave", START + 100, `wave:${id}:20`);
    await old(B, id, 20, START + 300);
    await paid(B, "wave", START + 300, `wave:${id}:20`);
    await settleRun(em(), run(id));
    expect(await winners(id)).toEqual([[1, A, true], [2, B, true]]);
  });

  test("a wave beaten now records its moment; a lost one does not move it", async () => {
    const id = "wmi2-9000000001";
    await sqlWaveProgressStore.beat(em(), A, id, 1);
    const read = async () => (await sql(`SELECT counter_at::text AS at, updated_at::text AS moved FROM bym.event_progress WHERE userid = ?`, [A]))[0]!;
    const before = await read();
    await sqlWaveProgressStore.lose(em(), A, id);
    const after = await read();
    expect(after.at).toBe(before.at);
    expect(after.moved).not.toBe(before.moved);
  });

  test("Brukkarg War: waves and yards, a tie by the later of the last of each", async () => {
    const id = "brukwar-9000000001";
    const yards = async (userid: number, count: number, at: number) => {
      for (let index = 0; index < count; index++) {
        await sql(
          `INSERT INTO bym.event_yard (userid, run_id, baseid, destroyed, first_attacked_at, updated_at) VALUES (?, ?, ?, true, 0, to_timestamp(?))`,
          [userid, id, `90${index}`, at],
        );
      }
    };
    await old(A, id, 25, START + 100);
    await yards(A, 5, START + 800);
    await old(B, id, 25, START + 700);
    await yards(B, 5, START + 600);
    await old(C, id, 24, START + 50);
    await yards(C, 5, START + 50);
    await old(D, id, 25, START + 50); // no yards
    await settleRun(em(), run(id));
    expect(await winners(id)).toEqual([[1, B, true], [2, A, true], [3, C, true], [4, D, true]]);
    const [top] = await sql(`SELECT score FROM bym.event_winner WHERE run_id = ? AND place = 1`, [id]);
    expect(Number(top!.score)).toBe(5_025);
  });

  test("Frostmaw: the first five to clear the throne in that run", async () => {
    const at = (userid: number, start: number, cleared: number | null) =>
      sql(`INSERT INTO bym.frostmaw_wasteland (userid, run_start, throne_cleared_at) VALUES (?, to_timestamp(?), to_timestamp(?))`, [userid, start, cleared]);
    await at(A, START, START + 600);
    await at(B, START, START + 100);
    await at(C, START, START + 300);
    await at(D, START, START + 200);
    await at(E, START, null); // never cleared it
    await at(F, START - DAY, START - 50); // another run
    const id = "frostmaw-9000000001";
    await settleRun(em(), run(id));
    expect(await winners(id)).toEqual([[1, B, true], [2, D, true], [3, C, true], [4, A, true]]);
  });

  test("a running event has no places; one nobody scored in is settled with none", async () => {
    const id = "halloween-3002";
    await old(A, id, 0, START + 100);
    expect(await settleDueWinners(em(), END - 1, [event(id)])).toEqual([]);
    expect(await sql(`SELECT 1 FROM bym.event_settled WHERE run_id = ?`, [id])).toHaveLength(0);
    expect(await settleDueWinners(em(), OVER, [event(id)])).toEqual([id]);
    expect(await winners(id)).toEqual([]);
  });

  test("settled once: a later change, a second call and a restarted server move nobody", async () => {
    const id = "halloween-3003";
    await old(A, id, 10, START + 100);
    await old(B, id, 5, START + 100);
    expect(await settleDueWinners(em(), OVER, [event(id)])).toEqual([id]);
    await sql(`UPDATE bym.event_progress SET counter = 99 WHERE userid = ?`, [B]);
    expect(await settleDueWinners(em(), OVER, [event(id)])).toEqual([]);
    forgetSettledRuns();
    expect(await settleDueWinners(em(), OVER, [event(id)])).toEqual([]);
    expect(await settleRun(em(), run(id))).toBe(false);
    expect(await winners(id)).toEqual([[1, A, true], [2, B, true]]);
  });

  test("settled at the same moment by several servers: one decides, once", async () => {
    const id = "halloween-3004";
    for (const [index, userid] of [A, B, C, D, E, F].entries()) await old(userid, id, 60 - index, START + 100);
    const done = await Promise.all(Array.from({ length: 5 }, () => settleRun(em(), run(id))));
    expect(done.filter(Boolean)).toHaveLength(1);
    expect(await winners(id)).toEqual([[1, A, true], [2, B, true], [3, C, true], [4, D, true], [5, E, true]]);
  });

  test("a settling that fails half-way leaves nothing, and can be done again", async () => {
    const id = "halloween-3005";
    const settled = { id, titleId: "nightmare", label: "Halloween 3005", endedAt: END };
    const failing = recordWinners(em(), settled, async () => {
      throw new Error("lost connection");
    });
    await expect(failing).rejects.toThrow("lost connection");
    await old(A, id, 10, START + 100);
    expect(await settleRun(em(), run(id))).toBe(true);
    expect(await winners(id)).toEqual([[1, A, true]]);
  });

  test("the picker and the profile show the win; a second win shows the best place, the newest of equals", async () => {
    const win = (id: string, label: string, userid: number, place: number, endedAt: number) =>
      recordWinners(em(), { id, titleId: "nightmare", label, endedAt }, async () => [{ userid, place, score: 1, reachedAt: null, proven: true }]);
    expect(await showTitle(em(), A, "nightmare")).toEqual({ outcome: "notEarned" });
    await win("halloween-3006", "Halloween 3006", A, 3, END);
    expect(await showTitle(em(), A, "nightmare")).toEqual({ outcome: "shown", shown: "nightmare" });
    const shown = async () => (await readProfile(em(), B, A))?.title;
    expect(await shown()).toEqual({ id: "nightmare", name: "Nightmare", rarity: "winner", win: { place: 3, event: "Halloween 3006" } });

    await win("halloween-3007", "Halloween 3007", A, 3, END + DAY);
    expect((await shown())?.win).toEqual({ place: 3, event: "Halloween 3007" });
    await win("halloween-3008", "Halloween 3008", A, 1, END - DAY);
    expect((await shown())?.win).toEqual({ place: 1, event: "Halloween 3008" });
    await win("halloween-3009", "Halloween 3009", A, 4, END + 2 * DAY);
    const list = await readTitleList(em(), A);
    expect(list.shown).toBe("nightmare");
    expect(list.titles.filter((title) => title.id === "nightmare")).toEqual([
      expect.objectContaining({ earned: true, rarity: "winner", win: { place: 1, event: "Halloween 3008" } }),
    ]);
    expect(list.titles.find((title) => title.id === "warchief")).toMatchObject({ earned: false, how: "Finish top 5 in Brukkarg War" });
  });

  test("a winner title with no win behind it is not shown", async () => {
    await sql(`INSERT INTO bym.player_profile (userid, bio, title) VALUES (?, '', 'nightmare')`, [B]);
    expect((await readProfile(em(), A, B))?.title).toBeNull();
    expect((await readTitleList(em(), B)).shown).toBeNull();
  });
});
