import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { MikroORM } from "@mikro-orm/postgresql";

import ormConfig from "../../mikro-orm.config.js";
import { pruneSuspiciousPlay, scanDay } from "../suspicious/scan.js";
import { MOUSE_CHECK_SETTING, readMouseSwitch, saveMouseSwitch } from "./mouseCheck.js";
import { MOUSE_REPORT_MIN_CLICKS, MouseCounter, readMouseDay, writeMouseSums } from "./mouseCounts.js";
import { mouseCheckOn, reloadWatchState, watchIdOf } from "./watchState.js";
import {
  WATCH_KEEP_DAYS,
  listWatches,
  loadRunningWatches,
  prunePlayerWatches,
  readWatchFeed,
  readWatchRow,
  startWatch,
  stopWatch,
  storeWatchEvent,
  type WatchEvent,
} from "./watchStore.js";

/**
 * Player watch and the mouse counts on a real Postgres: a watch started,
 * started again (answered as it is), fed, stopped and listed; the servers'
 * in-memory copy read back; the 14-day clean-up (by the Suspicious play
 * scan's prune); the mouse counts added over two flushes and shown in the
 * scan's mouse section; the mouse switch saved and read.
 *
 * Opt-in like the other dashboard database tests: only when DASHBOARD_TEST_DB
 * names a throwaway database with every migration applied (never `bym`).
 * Players are `pwtest_*`, account numbers from 997501; the day is in 2032.
 */

const dbName = process.env.DASHBOARD_TEST_DB;

const BASE = 997501;
const WATCHED = BASE;
const STILL = BASE + 1;
const MOVER = BASE + 2;
const USERS = [WATCHED, STILL, MOVER];
const LIST = USERS.join(",");
const DAY = "2032-04-10";
const T0 = Date.parse(`${DAY}T00:00:00Z`);
const DAY_MS = 86_400_000;

const event = (at: number, over: Partial<WatchEvent> = {}): WatchEvent => ({
  at,
  kind: "action",
  route: "POST /api/:apiVersion/bm/yard/build",
  detail: "",
  device: "pc",
  dev: "aaaaaaaaaaaa",
  net: "bbbbbbbbbbbb",
  input: "m1",
  ...over,
});

describe.skipIf(!dbName)("player watch on a real database", () => {
  let orm: MikroORM;
  const sql = <R = Record<string, any>>(text: string, params: unknown[] = []) => orm.em.fork().execute<R[]>(text, params);
  let savedSwitch: { value: unknown } | undefined;

  const clean = async () => {
    await sql(`DELETE FROM bym.player_watch WHERE userid IN (${LIST})`);
    await sql(`DELETE FROM bym.play_mouse WHERE userid IN (${LIST})`);
    await sql(`DELETE FROM bym."user" WHERE userid IN (${LIST})`);
  };

  beforeAll(async () => {
    if (dbName === "bym") throw new Error("DASHBOARD_TEST_DB must be a throwaway database, not bym");
    orm = await MikroORM.init({ ...ormConfig, dbName, debug: false, pool: { min: 0, max: 4 } });
    await clean();
    [savedSwitch] = await sql<{ value: unknown }>(`SELECT value FROM bym.game_setting WHERE key = ?`, [MOUSE_CHECK_SETTING]);
    for (const userid of USERS) {
      const name = `pwtest_${userid}`;
      await sql(
        `INSERT INTO bym."user" (userid, username, email, password, blocked_users, banned) VALUES (?, ?, ?, 'x', '[]', false)`,
        [userid, name, `${name}@test.invalid`],
      );
    }
  });

  afterAll(async () => {
    if (!orm) return;
    await clean();
    if (savedSwitch) await sql(`UPDATE bym.game_setting SET value = ?::jsonb WHERE key = ?`, [JSON.stringify(savedSwitch.value), MOUSE_CHECK_SETTING]);
    else await sql(`DELETE FROM bym.game_setting WHERE key = ?`, [MOUSE_CHECK_SETTING]);
    await orm.close(true);
  });

  test("a watch starts once, takes its feed, stops and is listed", async () => {
    const em = orm.em.fork();
    const first = await startWatch(em, WATCHED, 1);
    expect(first.outcome).toBe("started");
    const again = await startWatch(em, WATCHED, 1);
    expect(again.outcome).toBe("alreadyRunning");
    if (first.outcome === "noPlayer" || again.outcome === "noPlayer") throw new Error("no player");
    expect(again.watch.id).toBe(first.watch.id);
    expect((await startWatch(em, 999_999_999, 1)).outcome).toBe("noPlayer");

    const id = first.watch.id;
    expect((await loadRunningWatches(em)).get(WATCHED)).toBe(id);
    await reloadWatchState(em);
    expect(watchIdOf(WATCHED)).toBe(id);

    await storeWatchEvent(em, id, event(T0 + 2_000, { input: "m0" }));
    await storeWatchEvent(em, id, event(T0 + 1_000));
    await storeWatchEvent(em, id, event(T0 + 3_000, { kind: "attacked", route: "", detail: "Raider", device: "", dev: "", net: "", input: "" }));
    const feed = await readWatchFeed(em, id);
    expect(feed.map((e) => e.at)).toEqual([T0 + 1_000, T0 + 2_000, T0 + 3_000]);
    expect(feed[1]).toEqual(event(T0 + 2_000, { input: "m0" }));
    expect(feed[2]).toMatchObject({ kind: "attacked", detail: "Raider" });
    expect((await readWatchFeed(em, id, 2)).map((e) => e.at)).toEqual([T0 + 2_000, T0 + 3_000]);

    const listed = (await listWatches(em)).find((w) => w.id === id);
    expect(listed).toMatchObject({ userid: WATCHED, username: `pwtest_${WATCHED}`, events: 3, stoppedAt: null, deleteAt: null });

    const stopped = await stopWatch(em, id, 1);
    expect(stopped?.stoppedAt).not.toBeNull();
    expect(stopped?.deleteAt).not.toBeNull();
    expect(Date.parse(stopped!.deleteAt!) - Date.parse(stopped!.stoppedAt!)).toBe(WATCH_KEEP_DAYS * DAY_MS);
    expect(await stopWatch(em, id, 1)).toBeNull();
    await reloadWatchState(em);
    expect(watchIdOf(WATCHED)).toBeUndefined();

    // A new watch on the same player is a new row; the stopped one stays readable.
    const next = await startWatch(em, WATCHED, 1);
    expect(next.outcome).toBe("started");
    expect((await readWatchRow(em, id))?.events).toBe(3);
    if (next.outcome !== "noPlayer") await stopWatch(em, next.watch.id, 1);
  });

  test("a stopped watch goes 14 days after Stop, with its feed; the scan's prune runs it", async () => {
    const em = orm.em.fork();
    const old = await startWatch(em, STILL, 1);
    if (old.outcome === "noPlayer") throw new Error("no player");
    await storeWatchEvent(em, old.watch.id, event(T0));
    await sql(`UPDATE bym.player_watch SET stopped_at = now() - interval '15 days' WHERE id = ?`, [old.watch.id]);
    const recent = await startWatch(em, MOVER, 1);
    if (recent.outcome === "noPlayer") throw new Error("no player");
    await sql(`UPDATE bym.player_watch SET stopped_at = now() - interval '13 days' WHERE id = ?`, [recent.watch.id]);

    await pruneSuspiciousPlay(em, new Date().toISOString().slice(0, 10));
    expect(await readWatchRow(em, old.watch.id)).toBeNull();
    const [left] = await sql<{ n: string }>(`SELECT count(*) AS n FROM bym.player_watch_event WHERE watch_id = ?`, [old.watch.id]);
    expect(Number(left!.n)).toBe(0);
    expect(await readWatchRow(em, recent.watch.id)).not.toBeNull();
    expect(await prunePlayerWatches(em, Date.now() + 2 * DAY_MS)).toBeGreaterThanOrEqual(1);
    expect(await readWatchRow(em, recent.watch.id)).toBeNull();
  });

  test("the mouse counts add up and fill the scan's mouse section", async () => {
    const counter = new MouseCounter();
    for (let i = 0; i < MOUSE_REPORT_MIN_CLICKS; i++) counter.note(STILL, T0 + i, i < 19 ? "m0" : "m1");
    for (let i = 0; i < 30; i++) counter.note(MOVER, T0 + i, i < 3 ? "m0" : "m1");
    counter.note(MOVER, T0, "t");
    await writeMouseSums(orm.em.fork(), counter.take());
    // A second flush adds.
    counter.note(STILL, T0 + 100, "m0");
    counter.note(WATCHED, T0, "m0");
    await writeMouseSums(orm.em.fork(), counter.take());

    const day = await readMouseDay(orm.em.fork(), DAY, 10);
    expect(day.rows).toEqual([
      { userid: STILL, clicks: 21, still: 20, taps: 0 },
      { userid: MOVER, clicks: 30, still: 3, taps: 1 },
    ]);
    expect(day.total).toBe(2);

    const scan = await scanDay(orm.em.fork(), { day: DAY, partial: false, coveredHours: 24, botCheckLog: async () => [], turnstileCounts: async () => ({}), refusedDrops: async () => ({}) });
    expect(scan.mouse?.map((row) => [row.userid, row.clicks, row.still])).toEqual([
      [STILL, 21, 20],
      [MOVER, 30, 3],
    ]);
    expect(scan.mouse?.[0]?.why).toBe("21 PC clicks, 95% with no mouse movement just before");
    expect(scan.players[String(STILL)]?.username).toBe(`pwtest_${STILL}`);
  });

  test("the mouse switch is off until saved on, and every server's copy follows it", async () => {
    await sql(`DELETE FROM bym.game_setting WHERE key = ?`, [MOUSE_CHECK_SETTING]);
    expect((await readMouseSwitch(orm.em.fork())).on).toBe(false);
    await saveMouseSwitch(orm.em.fork(), true, 1);
    const on = await readMouseSwitch(orm.em.fork());
    expect(on).toMatchObject({ on: true, updatedBy: 1 });
    await reloadWatchState(orm.em.fork());
    expect(mouseCheckOn()).toBe(true);
    await saveMouseSwitch(orm.em.fork(), false, 1);
    await reloadWatchState(orm.em.fork());
    expect(mouseCheckOn()).toBe(false);
  });
});
