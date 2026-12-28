import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, mock, test } from "bun:test";
import { type EntityManager, MikroORM } from "@mikro-orm/postgresql";

import { Save } from "../../database/models/save.model.js";
import ormConfig from "../../mikro-orm.config.js";
import { generate } from "../../testing/clockRows.js";
import { setClockSwitches } from "../../testing/clockSwitches.js";
import { memoryRedis } from "../../testing/memoryRedis.js";
import { seeded } from "../../testing/outpostIncome.js";

/**
 * The stored yard clock against a real Postgres (`docs/design/yard-clock.md`
 * §7 and §10, step 4): written with the old fields and never outliving them,
 * switched on and off and on again in the middle of play, filled in slowly
 * beside live writes; and an outpost's owner paid as it is attacked (W2).
 *
 * Opt-in: runs only when SAVE_TEST_DB names a throwaway database with the
 * `bym` schema and migrations applied, and refuses the shared `bym`. Its
 * players are `zz_yc_*`, user ids 994_300 and up.
 */
const dbName = process.env.SAVE_TEST_DB;

const postgres = { em: null as unknown as EntityManager, orm: null as unknown };
const redis = { ...memoryRedis(), sadd: async () => 1, srem: async () => 0, smembers: async () => [] as string[] };
mock.module("../../server.js", () => ({ postgres, redis }));

const { catchUpLockedYard } = await import("../../controllers/yard/yardAction.js");
const { catchUpArmiesForAttack } = await import("./armies.js");
const { catchUpYard } = await import("./catchUp.js");
const { checkClocks, fillClocks } = await import("./clockFill.js");
const { storedClockOf } = await import("./clock/stored.js");
const { yardNow } = await import("./yardNow.js");

const OWNER = 994_301;
const ATTACKER = 994_302;
const LIST = [OWNER, ATTACKER].join(",");
const HOUR = 3_600;
/** Rows here are of the past, as real ones are. */
const PAST = 1_790_000_000;
const now = () => Math.floor(Date.now() / 1000);

describe.skipIf(!dbName)("the stored yard clock, on a real database", () => {
  let orm: MikroORM;
  let mainId = 0;
  let outpostId = 0;
  const sql = <R = Record<string, any>>(query: string, params: unknown[] = []) => orm.em.fork().execute<R[]>(query, params);
  /** `$1` parameters, as the slow batch's own connection takes them. */
  const run = async <R>(query: string, params: readonly unknown[]): Promise<R[]> => {
    const order: unknown[] = [];
    const text = query.replace(/\$(\d+)/g, (_match, n: string) => (order.push(params[Number(n) - 1]), "?"));
    return sql<R & Record<string, any>>(text, order);
  };
  const rowOf = async (id: number): Promise<any> => (await sql(`SELECT * FROM bym.save WHERE basesaveid = ?`, [id]))[0];
  const clocked = async (id: number) => (await rowOf(id)).yardclock;

  let restore = () => {};
  const switches = (...on: Parameters<typeof setClockSwitches>) => {
    restore();
    restore = setClockSwitches(...on);
  };
  afterEach(() => restore());

  /** The owner opens the yard: a request of its own. */
  const load = async (id: number) => {
    postgres.em = orm.em.fork();
    const save = await postgres.em.findOneOrFail(Save, { basesaveid: id });
    return (await catchUpLockedYard(postgres.em, save)).completed;
  };
  const put = async (id: number, savetime: number, buildings: object, health: object = {}) => {
    await sql(`UPDATE bym.save SET savetime = ?, buildingdata = ?::jsonb, buildinghealthdata = ?::jsonb, points = '0', attackid = 0, attacks = '[]' WHERE basesaveid = ?`, [
      savetime,
      JSON.stringify(buildings),
      JSON.stringify(health),
      id,
    ]);
  };
  /** As if `seconds` had gone by since the row was written: the old fields and the clock alike. */
  const wait = async (id: number, seconds: number) => {
    const row = await rowOf(id);
    const back = (clock: any) =>
      clock &&
      JSON.parse(JSON.stringify(clock), (key, value) => (["e", "s", "next"].includes(key) && typeof value === "number" ? value - seconds : value));
    const moved = row.yardclock ? { ...back(row.yardclock), w: row.yardclock.w + 1 } : null;
    await sql(`UPDATE bym.save SET savetime = savetime - ?, yardclock = ?::jsonb WHERE basesaveid = ?`, [seconds, moved && JSON.stringify(moved), id]);
  };

  const KEEP = { "1": { id: 1, t: 14, X: 0, Y: 0, l: 5 }, "2": { id: 2, t: 11, X: 300, Y: 0, l: 1 } };
  const tower = (id: number, extra: object) => ({ [id]: { id, t: 20, X: id * 100, Y: 300, l: 1, ...extra } });

  beforeAll(async () => {
    if (dbName === "bym") throw new Error("SAVE_TEST_DB must be a throwaway database, not bym");
    orm = await MikroORM.init({ ...ormConfig, dbName, debug: false, pool: { min: 0, max: 6 } });
    postgres.orm = orm;
    const insert = async (userid: number, baseid: string, type: string) =>
      Number(
        (
          await sql(
            `INSERT INTO bym.save (userid, saveuserid, baseid, type, points, basevalue, createtime, name, credits, attacks, mapversion,
                                   takeover_date, created_at, lastupdate_at)
             VALUES (?, ?, ?, ?, '0', '0', ?, 'yard', 0, '[]', 1, now(), now(), now()) RETURNING basesaveid`,
            [userid, userid, baseid, type, now()]
          )
        )[0]!.basesaveid
      );
    await sql(`DELETE FROM bym.save WHERE userid IN (${LIST})`);
    for (const userid of [OWNER, ATTACKER]) {
      await sql(
        `INSERT INTO bym."user" (userid, username, email, password, blocked_users) VALUES (?, ?, ?, 'x', '[]') ON CONFLICT DO NOTHING`,
        [userid, `zz_yc_${userid}`, `zz_yc_${userid}@test.invalid`]
      );
      const id = await insert(userid, `${userid}00`, "main");
      if (userid === OWNER) mainId = id;
      await sql(`UPDATE bym.save SET outposts = '[]' WHERE basesaveid = ?`, [id]);
      await sql(`UPDATE bym."user" SET save_basesaveid = ? WHERE userid = ?`, [id, userid]);
    }
    outpostId = await insert(OWNER, `${OWNER}01`, "outpost");
    await sql(`UPDATE bym.save SET outposts = ?::jsonb WHERE basesaveid = ?`, [JSON.stringify([[5, 5, `${OWNER}01`]]), mainId]);
  });

  afterAll(async () => {
    if (!orm) return;
    await sql(`DELETE FROM bym.notification WHERE userid IN (${LIST})`);
    await sql(`UPDATE bym."user" SET save_basesaveid = NULL WHERE userid IN (${LIST})`);
    await sql(`DELETE FROM bym.save WHERE userid IN (${LIST})`);
    await sql(`DELETE FROM bym."user" WHERE userid IN (${LIST})`);
    await orm.close(true);
  });

  beforeEach(async () => {
    switches();
    await put(mainId, now(), KEEP);
    await put(outpostId, now(), { "1": { id: 1, t: 112, X: 0, Y: 0, l: 1 } });
    await sql(`UPDATE bym.save SET yardclock = NULL, achievements = NULL, dailyquests = NULL WHERE basesaveid IN (?, ?)`, [mainId, outpostId]);
  });

  test("off: nothing is stored; on: the next write stores the clock of the row it leaves", async () => {
    await put(mainId, now(), { ...KEEP, ...tower(7, { cU: 9 * HOUR }) });
    await load(mainId);
    expect(await clocked(mainId)).toBeNull();
    switches("store");
    await load(mainId);
    const row = await rowOf(mainId);
    expect(row.yardclock.b).toEqual({ "7": { job: { k: "upgrade", e: Number(row.savetime) + row.buildingdata["7"].cU } } });
    expect(row.yardclock.next).toBe(row.yardclock.b["7"].job.e);
    expect(row.yardclock).toEqual(storedClockOf({ ...row, savetime: Number(row.savetime) }, now(), row.yardclock.w));
  });

  test("a write that says nothing of the timers leaves the clock; one that does, and brings none, clears it", async () => {
    await put(mainId, now(), { ...KEEP, ...tower(7, { cU: 9 * HOUR }) });
    switches("store");
    await load(mainId);
    const before = await clocked(mainId);
    await sql(`UPDATE bym.save SET credits = credits + 1 WHERE basesaveid = ?`, [mainId]);
    expect(await clocked(mainId)).toEqual(before);
    // The ORM too: a request that changes only the pool writes neither.
    const em = orm.em.fork();
    const save = await em.findOneOrFail(Save, { basesaveid: mainId });
    save.credits = 5;
    await em.flush();
    expect(await clocked(mainId)).toEqual(before);

    const row = await rowOf(mainId);
    for (const [column, value] of [
      ["savetime", Number(row.savetime) + 1],
      ["buildinghealthdata", JSON.stringify({ "7": 4 })],
      ["buildingdata", JSON.stringify(KEEP)],
    ] as const) {
      await sql(`UPDATE bym.save SET yardclock = ?::jsonb WHERE basesaveid = ?`, [JSON.stringify(before), mainId]);
      expect(await clocked(mainId)).toEqual(before);
      await sql(`UPDATE bym.save SET ${column} = ? WHERE basesaveid = ?`, [value, mainId]);
      expect(await clocked(mainId), column).toBeNull();
    }
  });

  test("on, play, off, play, on again: nothing is lost, nothing is paid twice", async () => {
    const start = now();
    // Ends in 1, 3, 5 and 9 hours; one under repair with an hour behind it; one damaged with an hour frozen.
    const buildings = {
      ...KEEP,
      ...tower(10, { cU: HOUR }),
      ...tower(11, { cU: 3 * HOUR }),
      ...tower(12, { cU: 5 * HOUR }),
      ...tower(13, { cU: 9 * HOUR }),
      ...tower(14, { cU: HOUR, hp: 1, rE: 1 }),
      ...tower(15, { cU: HOUR, hp: 1 }),
    };
    const health = { "14": 1, "15": 1 };
    await put(mainId, start, buildings, health);

    const told: [number, string][] = [];
    const play = async (hours: number) => {
      await wait(mainId, hours * HOUR);
      const read = yardNow({ ...(await rowOf(mainId)), savetime: Number((await rowOf(mainId)).savetime) }, now()).yard;
      for (const job of await load(mainId)) if (["upgrade", "repair"].includes(job.kind)) told.push([(job as { id: number }).id, job.kind]);
      const row = await rowOf(mainId);
      // What a reader saw a moment before is what the load then wrote.
      for (const id of ["10", "11", "12", "13", "14", "15"]) expect(read.buildings[id]!.l, `building ${id}`).toBe(row.buildingdata[id].l);
      return row;
    };

    switches("store");
    expect((await play(2)).yardclock.b["15"]).toMatchObject({ hp: 1, job: { k: "upgrade", left: HOUR } });
    switches();
    expect((await play(2)).yardclock).toBeNull();
    switches("store");
    expect((await play(2)).yardclock.v).toBe(1);
    // Straight off, as in an emergency: the old fields are current.
    switches();
    const off = await play(1);
    switches("store");
    const row = await play(4);

    expect(told.map(([id, kind]) => `${kind} ${id}`).sort()).toEqual(["repair 14", "upgrade 10", "upgrade 11", "upgrade 12", "upgrade 13", "upgrade 14"]);
    expect(off.buildingdata["15"]).toMatchObject({ l: 1, cU: HOUR, hp: 1 });
    expect(row.buildingdata["15"]).toMatchObject({ l: 1, cU: HOUR, hp: 1 });

    // The same yard left alone for the same time pays the same.
    const alone = { type: "main", savetime: start - 11 * HOUR, buildingdata: structuredClone(buildings), buildinghealthdata: health, points: "0", storedata: {}, resources: {} } as any;
    switches();
    catchUpYard(alone, start);
    expect(row.points).toBe(alone.points);
  });

  test("the slow batch fills, stops, resumes, gives way to play, and its check finds nothing wrong", async () => {
    const rows = Array.from({ length: 12 }, (_, i) => generate(seeded(900 + i))).map((row) => ({ ...row, type: "outpost" }));
    const ids: number[] = [];
    for (const [i, row] of rows.entries()) {
      const [made] = await sql(
        `INSERT INTO bym.save (userid, saveuserid, baseid, type, points, basevalue, createtime, name, credits, attacks, savetime, buildingdata,
                               buildinghealthdata, takeover_date, created_at, lastupdate_at)
         VALUES (?, ?, ?, 'outpost', '0', '0', ?, 'yard', 0, '[]', ?, ?::jsonb, ?::jsonb, now(), now(), now()) RETURNING basesaveid`,
        [OWNER, OWNER, `${OWNER}9${i}`, PAST, PAST, JSON.stringify(row.buildingdata), JSON.stringify(row.buildinghealthdata)]
      );
      ids.push(Number(made!.basesaveid));
    }
    const mine = async () => (await sql(`SELECT basesaveid, yardclock FROM bym.save WHERE basesaveid IN (${ids.join(",")}) ORDER BY basesaveid`)) as any[];
    const rests: number[] = [];
    const sleep = async (ms: number) => void rests.push(ms);

    // Stopped after the first batches, wherever that was; then a yard is played in the middle of a batch.
    let batches = 0;
    await fillClocks(run, { batch: 5, sleep, stopped: () => batches++ >= 1 });
    let played = 0;
    const meddling: typeof run = async (query, params) => {
      if (query.includes("UPDATE bym.save") && params[1] !== undefined && Number(params[1]) === ids[6]) {
        played++;
        await sql(`UPDATE bym.save SET savetime = savetime + 5 WHERE basesaveid = ?`, [ids[6]]);
      }
      return run(query, params);
    };
    const count = await fillClocks(meddling, { batch: 5, sleep });
    expect(played).toBe(1);
    expect(count).toMatchObject({ passed: 1, failed: 0 });
    expect(Math.min(...rests)).toBeGreaterThanOrEqual(200);
    expect((await mine()).filter((row) => !row.yardclock).map((row) => Number(row.basesaveid))).toEqual([ids[6]!]);

    expect(await fillClocks(run, { sleep })).toMatchObject({ filled: 1, passed: 0 });
    expect(await fillClocks(run, { sleep })).toMatchObject({ filled: 0 });
    expect(await checkClocks(run, { sleep })).toMatchObject({ without: 0, different: 0 });

    for (const row of await mine()) {
      const whole = await rowOf(Number(row.basesaveid));
      const { yard } = yardNow({ ...whole, savetime: Number(whole.savetime) }, PAST + HOUR);
      switches("store");
      expect(yardNow({ ...whole, savetime: 1 }, PAST + HOUR).yard).toEqual(yard);
      switches();
    }
    // The check does see one that is wrong.
    await sql(`UPDATE bym.save SET yardclock = jsonb_set(yardclock, '{b,999}', '{"hp":1}') WHERE basesaveid = ?`, [ids[0]]);
    expect(await checkClocks(run, { sleep })).toMatchObject({ different: 1, examples: [ids[0]!] });
    await sql(`DELETE FROM bym.save WHERE basesaveid IN (${ids.join(",")})`);
  });

  test("an outpost attacked with an upgrade finished unseen: its owner gets the points, the quest and the achievements, once (W2)", async () => {
    const attack = async () => {
      postgres.em = orm.em.fork();
      const defender = await postgres.em.findOneOrFail(Save, { basesaveid: outpostId });
      const save = await postgres.em.findOneOrFail(Save, { userid: ATTACKER, type: "main" });
      await catchUpArmiesForAttack({ user: { userid: ATTACKER, save } as never, defender, cell: { x: 5, y: 5 }, mapversion: 2 });
      await postgres.em.flush();
    };
    const finished = { "1": { id: 1, t: 112, X: 0, Y: 0, l: 1 }, ...tower(7, { cU: HOUR }), ...tower(8, { cU: HOUR, hp: 1, rE: 1 }) };
    const paid: Record<string, string> = {};
    for (const name of ["off", "on"] as const) {
      await put(mainId, now(), KEEP);
      await put(outpostId, now() - 5 * HOUR, finished, { "8": 1 });
      switches(...(name === "on" ? (["attacks", "store"] as const) : []));
      await attack();
      const row = await rowOf(outpostId);
      expect(row.buildingdata["7"].l).toBe(2);
      expect(row.buildingdata["8"].l).toBe(name === "on" ? 2 : 1);
      expect(row.yardclock !== null).toBe(name === "on");
      await attack();
      const main = await rowOf(mainId);
      paid[name] = main.points;
      expect(main.achievements !== null).toBe(name === "on");
      expect(main.dailyquests !== null).toBe(name === "on");
    }
    expect(paid.off).toBe("0");
    expect(Number(paid.on)).toBeGreaterThan(0);
    const [bell] = await sql(`SELECT count(*) AS n FROM bym.notification WHERE userid = ?`, [OWNER]);
    expect(Number(bell!.n)).toBeGreaterThan(0);
  });

  test("the clock of a generated yard, stored and read back, is its row's", async () => {
    for (let seed = 1; seed <= 40; seed++) {
      const { buildingdata, buildinghealthdata } = generate(seeded(seed));
      const em = orm.em.fork();
      const save = await em.findOneOrFail(Save, { basesaveid: outpostId });
      switches("store");
      Object.assign(save, { buildingdata, buildinghealthdata, savetime: PAST + seed });
      await em.flush();
      const row = await rowOf(outpostId);
      expect(row.yardclock).toEqual(storedClockOf({ ...row, savetime: Number(row.savetime) }, now(), row.yardclock.w));
      // A second flush of the same request has nothing more to write.
      const [{ xmin }] = (await sql(`SELECT xmin::text AS xmin FROM bym.save WHERE basesaveid = ?`, [outpostId])) as any;
      await em.flush();
      expect(((await sql(`SELECT xmin::text AS xmin FROM bym.save WHERE basesaveid = ?`, [outpostId])) as any)[0].xmin).toBe(xmin);
    }
  });
});
