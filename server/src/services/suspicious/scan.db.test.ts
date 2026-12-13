import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { MikroORM } from "@mikro-orm/postgresql";

import ormConfig from "../../mikro-orm.config.js";
import { sendBotCheck } from "./botCheckAdmin.js";
import { writePlayBatch } from "./playStore.js";
import { PlayRecorder, SIGNED_OUT_FLOOR } from "./recorder.js";
import { listScans, readScan, runDailySuspiciousScan, scanDay, storeScan, takeEmpireSnapshot } from "./scan.js";

/**
 * The Suspicious play counters and scan against a real Postgres: the
 * recorder's rows written by the upserts (adding up over two flushes), then
 * one day scanned with a known clicker, a long-hours account, three accounts
 * on one network, a lockstep pair, a help-feeding ring, a big empire jump
 * and a looping signed-out tab, each found with the right words; the daily
 * job's claim; and Send bot check's audit row.
 *
 * Opt-in, like the other database tests: runs only when DASHBOARD_TEST_DB
 * names a throwaway database with every migration applied (never `bym`).
 * Players are `sustest_*`, account numbers from 997401; the day is in 2031 so
 * nothing else's rows are read; everything is deleted afterwards.
 */

const dbName = process.env.DASHBOARD_TEST_DB;

const BASE = 997401;
const CLICKER = BASE;
const LONG = BASE + 1;
const SHARE_A = BASE + 2;
const SHARE_B = BASE + 3;
const SHARE_C = BASE + 4;
const RING = [BASE + 5, BASE + 6, BASE + 7, BASE + 8];
const JUMPER = BASE + 9;
const TAB_OWNER = BASE + 10;
const USERS = [CLICKER, LONG, SHARE_A, SHARE_B, SHARE_C, ...RING, JUMPER, TAB_OWNER];
const LIST = USERS.join(",");

const DAY = "2031-03-10";
const T0 = Date.parse(`${DAY}T00:00:00Z`);
const HOUR = 3_600_000;
const PC = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36";
const PHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit Mobile Safari";

describe.skipIf(!dbName)("the Suspicious play scan on a real database", () => {
  let orm: MikroORM;
  const sql = <R = Record<string, any>>(text: string, params: unknown[] = []) => orm.em.fork().execute<R[]>(text, params);

  const clean = async () => {
    await sql(`DELETE FROM bym.play_day WHERE userid IN (${LIST})`);
    await sql(`DELETE FROM bym.play_link WHERE userid IN (${LIST})`);
    await sql(`DELETE FROM bym.play_signedout WHERE day BETWEEN '2031-03-01' AND '2031-03-31'`);
    await sql(`DELETE FROM bym.empire_snapshot WHERE day BETWEEN '2031-03-01' AND '2031-03-31'`);
    await sql(`DELETE FROM bym.suspicious_scan WHERE day BETWEEN '2031-03-01' AND '2031-03-31'`);
    await sql(`DELETE FROM bym.job_run WHERE job = 'suspicious-scan' AND period BETWEEN '2031-03-01' AND '2031-03-31'`);
    await sql(`DELETE FROM bym.moderation_action WHERE userid IN (${LIST})`);
    await sql(`DELETE FROM bym.friend_help WHERE helper_userid IN (${LIST}) OR owner_userid IN (${LIST})`);
    await sql(`UPDATE bym."user" SET save_basesaveid = NULL WHERE userid IN (${LIST})`);
    await sql(`DELETE FROM bym.save WHERE saveuserid IN (${LIST})`);
    await sql(`DELETE FROM bym."user" WHERE userid IN (${LIST})`);
  };

  beforeAll(async () => {
    if (dbName === "bym") throw new Error("DASHBOARD_TEST_DB must be a throwaway database, not bym");
    orm = await MikroORM.init({ ...ormConfig, dbName, debug: false, pool: { min: 0, max: 4 } });
    await clean();
    for (const userid of USERS) {
      const name = `sustest_${userid}`;
      await sql(
        `INSERT INTO bym."user" (userid, username, email, password, blocked_users, banned) VALUES (?, ?, ?, 'x', '[]', false)`,
        [userid, name, `${name}@test.invalid`],
      );
      // The ring was made two days before the scanned day; everyone else a year before.
      const made = Math.floor((RING.includes(userid) ? T0 - 2 * 24 * HOUR : T0 - 365 * 24 * HOUR) / 1000);
      const points = userid === JUMPER ? "900000000000000" : "10";
      const [saved] = await sql<{ basesaveid: number }>(
        `INSERT INTO bym.save (userid, saveuserid, baseid, type, points, basevalue, empirepoints, createtime, name, credits, attacks,
                               takeover_date, created_at, lastupdate_at)
         VALUES (?, ?, ?, 'main', ?, '0', ?, ?, 'yard', 0, '[]', now(), now(), now())
         RETURNING basesaveid`,
        [userid, userid, `${userid}01`, points, points, made],
      );
      await sql(`UPDATE bym."user" SET save_basesaveid = ? WHERE userid = ?`, [saved!.basesaveid, userid]);
    }
  });

  afterAll(async () => {
    if (!orm) return;
    await clean();
    await orm.close(true);
  });

  test("the recorder's rows add up in the database and the scan finds each case", async () => {
    const rec = new PlayRecorder("test-secret");
    // 1. A bank autoclicker, ~10 s apart.
    let click = T0 + 11 * HOUR;
    for (let i = 0; i < 35; i++) {
      click += 9_600 + (i % 3) * 300;
      rec.action(CLICKER, "POST /api/:apiVersion/bm/yard/bank", click);
    }
    // 2. Long hours: actions in 21 hours, with no long break.
    for (let h = 0; h < 21; h++) {
      rec.request({ userid: LONG, ip: "198.51.100.20", ua: PC, path: "/api/v1/bm/yard/state", status: 200, ms: 5, atMs: T0 + h * HOUR + 60_000 });
      rec.action(LONG, "POST /api/:apiVersion/bm/yard/build", T0 + h * HOUR + ((h * 17) % 50) * 60_000);
    }
    // 3. Three accounts on one network, two of them signing in together on one PC.
    for (let i = 0; i < 6; i++) {
      rec.login(SHARE_A, "203.0.113.50", PC, T0 + (2 + i) * HOUR);
      rec.login(SHARE_B, "203.0.113.50", PC, T0 + (2 + i) * HOUR + 4_000);
    }
    rec.login(SHARE_C, "203.0.113.50", PHONE, T0 + 20 * HOUR);
    // 5. A signed-out tab looping on 401s, on the PC TAB_OWNER signs in on later.
    for (let i = 0; i < 6_000; i++) {
      rec.request({ userid: null, ip: "192.0.2.77", ua: PC, path: "/api/v1/bm/yard/quests/state", status: 401, ms: 1, atMs: T0 + i * 1_000 });
    }
    rec.login(TAB_OWNER, "192.0.2.77", PC, T0 + 13 * HOUR);
    // Two flushes, to check the upserts add.
    const first = rec.take();
    await writePlayBatch(orm.em.fork(), first);
    rec.request({ userid: LONG, ip: "198.51.100.20", ua: PC, path: "/api/v1/player/mailstatus", status: 200, ms: 5, atMs: T0 + 22 * HOUR });
    for (let i = 0; i < SIGNED_OUT_FLOOR; i++) {
      rec.request({ userid: null, ip: "192.0.2.77", ua: PC, path: "/api/v1/bm/yard/quests/state", status: 401, ms: 1, atMs: T0 + 2 * HOUR + i });
    }
    await writePlayBatch(orm.em.fork(), rec.take());

    const [long] = await sql(`SELECT requests, housekeeping, req_hours FROM bym.play_day WHERE day = ? AND userid = ?`, [DAY, LONG]);
    expect(Number(long!.requests)).toBe(22);
    expect(Number(long!.housekeeping)).toBe(1);
    expect(Number(long!.req_hours)).toBe((1 << 21) - 1 + (1 << 22));
    const tab = await sql(`SELECT requests, unauth, peak_hour FROM bym.play_signedout WHERE day = ? AND client <> '(all)'`, [DAY]);
    expect(tab.map((r) => Number(r.requests))).toEqual([6_000 + SIGNED_OUT_FLOOR]);

    // 4. Help-feeding ring: every member helps the others, nothing outside.
    for (const helper of RING) {
      for (const owner of RING) {
        if (helper === owner) continue;
        for (let k = 0; k < 2; k++) {
          await sql(
            `INSERT INTO bym.friend_help (helper_userid, owner_userid, baseid, building_id, kind, help_day, created_at)
             VALUES (?, ?, ?, 1, 'speedup', ?, ?)`,
            [helper, owner, `${owner}01`, DAY, new Date(T0 + 5 * HOUR + k * 60_000)],
          );
        }
      }
    }

    // 6. Empire: a snapshot the day before with the jumper small, then the day's own.
    const dayBefore = "2031-03-09";
    await sql(`INSERT INTO bym.empire_snapshot (day, userid, points, rank, outposts) VALUES (?, ?, 10, 900, 0)`, [dayBefore, JUMPER]);
    await takeEmpireSnapshot(orm.em.fork(), DAY, T0 + 24 * HOUR);

    const result = await scanDay(orm.em.fork(), { day: DAY, partial: false, coveredHours: 24, botCheckLog: async () => [], turnstileCounts: async () => ({}), refusedDrops: async () => ({}) });
    const name = (userid: number) => result.players[String(userid)]?.username;

    expect(result.scripts.even.map((f) => f.userid)).toEqual([CLICKER]);
    expect(result.scripts.even[0]!.why).toContain("35 actions in a row");
    expect(result.hours.long.map((f) => f.userid)).toEqual([LONG]);
    expect(result.hours.long[0]!.why).toContain("real actions in 21 hours");

    const network = result.shared.groups.find((g) => g.kind === "network");
    expect(network?.userids).toEqual([SHARE_A, SHARE_B, SHARE_C]);
    expect(network?.label).toMatch(/^Network N\d+$/);
    const device = result.shared.groups.find((g) => g.kind === "device");
    expect(device?.userids).toEqual([SHARE_A, SHARE_B]);
    expect(device?.label).toMatch(/^Device D\d+$/);
    expect(device?.device).toBe("pc");
    expect(result.shared.lockstep.map((p) => [p.a, p.b])).toEqual([[SHARE_A, SHARE_B]]);
    expect(result.shared.lockstep[0]!.why).toContain("6 of 6 sign-ins within 30 s");
    expect(result.shared.help.map((g) => g.userids)).toEqual([RING]);
    expect(result.shared.help[0]!.why).toContain("24 of the 24 helps");
    expect(result.shared.help[0]!.why).toContain("4 of 4 accounts made in the last 14 days");

    expect(result.empire.dayBase).toBe(dayBefore);
    expect(result.empire.dayGains[0]?.userid).toBe(JUMPER);
    expect(result.empire.climbs.map((f) => f.userid)).toContain(JUMPER);

    expect(result.load.loops).toHaveLength(1);
    expect(result.load.loops[0]!.kind).toBe("loop");
    expect(result.load.loops[0]!.signedInAs).toEqual([TAB_OWNER]);
    expect(result.load.loops[0]!.why).toContain("6,500 requests signed out");
    expect(result.totals.signedOutUnauth).toBe(6_000 + SIGNED_OUT_FLOOR);

    expect(name(CLICKER)).toBe(`sustest_${CLICKER}`);
    expect(result.listTotals).toEqual({});
    // Only players a list names are kept: every kept one is in some list.
    expect(Object.keys(result.players).length).toBeLessThanOrEqual(USERS.length + 100);
    // Never a hash or an address in what is stored.
    const stored = JSON.stringify(result);
    expect(stored).not.toContain("203.0.113");
    for (const row of await sql<{ net: string }>(`SELECT DISTINCT net FROM bym.play_link WHERE day = ?`, [DAY])) {
      expect(stored).not.toContain(row.net);
    }

    const saved = await storeScan(orm.em.fork(), result, { kind: "manual", byUser: CLICKER, ranAt: new Date(T0 + 25 * HOUR), tookMs: 5 });
    expect((await readScan(orm.em.fork(), saved.id))?.result.scripts.even[0]?.userid).toBe(CLICKER);
    expect((await listScans(orm.em.fork())).some((row) => row.id === saved.id)).toBe(true);
  });

  test("the daily scan claims yesterday once, after 00:02 UTC", async () => {
    const deps = { em: () => orm.em.fork(), flush: async () => {}, botCheckLog: async () => [], turnstileCounts: async () => ({}), refusedDrops: async () => ({}) };
    const after = Date.parse("2031-03-11T00:03:00Z");
    expect(await runDailySuspiciousScan(deps, Date.parse("2031-03-11T00:01:00Z"))).toBeNull();
    const row = await runDailySuspiciousScan(deps, after);
    expect(row?.day).toBe(DAY);
    expect(row?.partial).toBe(false);
    expect(await runDailySuspiciousScan(deps, after + 300_000)).toBeNull();
  });

  test("Send bot check raises the check, keeps an audit row, and refuses while one waits", async () => {
    const store = new Map<string, string>();
    const redis = { get: async (key: string) => store.get(key) ?? null };
    const raised: number[] = [];
    const raise = async (userid: number) => {
      raised.push(userid);
      store.set(`presence-challenge:${userid}`, "1");
    };
    const first = await sendBotCheck(orm.em.fork(), redis, CLICKER, LONG, "even timing on the bank", new Date(), raise);
    expect(first.outcome).toBe("sent");
    expect(raised).toEqual([CLICKER]);
    const again = await sendBotCheck(orm.em.fork(), redis, CLICKER, LONG, "again", new Date(), raise);
    expect(again.outcome).toBe("alreadyPending");
    const rows = await sql(`SELECT admin_id, action, reason, seen_at FROM bym.moderation_action WHERE userid = ?`, [CLICKER]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ admin_id: LONG, action: "botcheck", reason: "even timing on the bank" });
    expect(rows[0]!.seen_at).not.toBeNull();
    expect((await sendBotCheck(orm.em.fork(), redis, BASE + 98, LONG, "", new Date(), raise)).outcome).toBe("noPlayer");
  });
  test("devices and networks per account, picture-check solve times and script-flag blocks (12 Dec 2026)", async () => {
    const day = "2031-03-12";
    const t0 = Date.parse(`${day}T00:00:00Z`);
    const rec = new PlayRecorder("test-secret");
    // SHARE_C: a PC at home, a phone at home, the phone again on mobile data.
    rec.login(SHARE_C, "203.0.113.50", PC, t0 + 1 * HOUR);
    rec.login(SHARE_C, "203.0.113.50", PHONE, t0 + 2 * HOUR);
    rec.login(SHARE_C, "198.51.100.9", PHONE, t0 + 3 * HOUR);
    rec.login(SHARE_C, "198.51.100.9", PHONE, t0 + 4 * HOUR);
    // CLICKER: one PC, one network.
    rec.login(CLICKER, "192.0.2.10", PC, t0 + 5 * HOUR);
    await writePlayBatch(orm.em.fork(), rec.take());

    const at = (h: number, s = 0) => Math.floor((t0 + h * HOUR) / 1000) + s;
    const log = [
      { at: at(6), userid: CLICKER, event: "trigger" as const, rule: "longday", detail: "real actions in 12 hours" },
      { at: at(6, 3), userid: CLICKER, event: "wrong" as const, detail: "answered 4" },
      { at: at(6, 7), userid: CLICKER, event: "solved" as const, detail: "counted 3 Pokeys" },
      { at: at(9), userid: CLICKER, event: "trigger" as const, rule: "regular", detail: "even" },
      { at: at(9, 2), userid: CLICKER, event: "solved" as const, detail: "counted 5 Pokeys" },
      { at: at(7), userid: LONG, event: "blocked" as const, rule: "script-flag", detail: "sign-in refused: x; agent: HeadlessChrome/131" },
      { at: at(10), userid: SHARE_C, event: "trigger" as const, rule: "regular", detail: "even" },
      { at: at(10, 20), userid: SHARE_C, event: "failed" as const, detail: "failed check: 3 wrong answers in a row" },
    ].reverse();
    const ts = (pass: number, fail: number, missing: number, lastFailAt: number | null, lastCodes = "") => ({
      pass,
      fail,
      error: 0,
      missing,
      notConfigured: 0,
      lastFailAt,
      lastCodes,
    });
    const turnstileCounts = async (d: string) => {
      expect(d).toBe(day);
      return {
        [String(CLICKER)]: ts(3, 2, 1, at(11), "invalid-input-response"),
        [String(LONG)]: ts(4, 0, 0, null),
        "not-a-number": ts(1, 1, 0, null),
      };
    };
    const result = await scanDay(orm.em.fork(), { day, partial: false, coveredHours: 24, botCheckLog: async () => log, turnstileCounts, refusedDrops: async (d: string) => {
      expect(d).toBe(day);
      return { [String(LONG)]: { drops: 3, attacks: 1 } };
    } });

    // Part 2: "failed check" with its time, and the Turnstile counts (record only).
    expect(result.checks?.failed?.map((f) => f.userid)).toEqual([SHARE_C]);
    expect(result.checks?.failed?.[0]!.why).toBe(
      "Failed check once (3 wrong answers in a row, then a 10-minute wait): 10:00 UTC"
    );
    expect(result.turnstile?.totals).toEqual({ players: 2, pass: 7, fail: 2, error: 0, missing: 1, notConfigured: 0 });
    expect(result.turnstile?.trouble).toEqual([
      { userid: CLICKER, check: "turnstile", why: "3 passed, 2 failed (last 11:00 UTC), 1 missing token; codes: invalid-input-response" },
    ]);
    expect(Object.keys(result.turnstile?.perAccount ?? {}).sort()).toEqual([String(CLICKER), String(LONG)].sort());

    expect(result.devices?.perAccount[String(SHARE_C)]).toEqual({ networks: 2, devices: 3, signIns: 4, kinds: ["pc", "phone"] });
    expect(result.devices?.perAccount[String(CLICKER)]).toEqual({ networks: 1, devices: 1, signIns: 1, kinds: ["pc"] });
    expect(result.devices?.most.map((f) => f.userid)).toEqual([SHARE_C]);
    expect(result.devices?.most[0]!.why).toBe("2 networks, 3 devices (PC, phone), 4 sign-ins");

    expect(result.checks?.times).toEqual([
      { userid: CLICKER, raised: 2, solved: 2, wrong: 1, solveSecs: [7, 2], medianSecs: 2, fastestSecs: 2, rules: { longday: 1, regular: 1 } },
      { userid: SHARE_C, raised: 1, solved: 0, wrong: 0, solveSecs: [], medianSecs: null, fastestSecs: null, rules: { regular: 1 } },
    ]);
    expect(result.checks?.blocks.map((f) => f.userid)).toEqual([LONG]);
    expect(result.checks?.blocks[0]!.why).toContain("1 sign-in refused (07:00 UTC); browser: HeadlessChrome/131");
    expect(result.scripts.botChecks[0]!.why).toContain("12+ hours of play in a day");
    // Drops on buildings the server refused (patch 11.4).
    expect(result.drops).toEqual([{ userid: LONG, check: "refusedDrops", why: "3 drops on buildings refused in 1 attack" }]);
    // Everyone those lists name is kept with the scan; still no address or hash.
    for (const id of [SHARE_C, CLICKER, LONG]) expect(result.players[String(id)]?.username).toBe(`sustest_${id}`);
    const stored = JSON.stringify(result);
    expect(stored).not.toContain("198.51.100");
    for (const row of await sql<{ net: string; dev: string }>(`SELECT net, dev FROM bym.play_link WHERE day = ?`, [day])) {
      expect(stored).not.toContain(row.net);
      expect(stored).not.toContain(row.dev);
    }
  });
});
