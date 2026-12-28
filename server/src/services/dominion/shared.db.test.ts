import { afterAll, beforeAll, beforeEach, describe, expect, mock, test } from "bun:test";
import { MikroORM } from "@mikro-orm/postgresql";

import { Migration20270110_CreateDominion } from "../../database/migrations/20270110_CreateDominion.js";
import { Migration20270112_CreateDominionWorlds } from "../../database/migrations/20270112_CreateDominionWorlds.js";
import ormConfig from "../../mikro-orm.config.js";
import type { BuildingDataMap } from "../../types/BuildingData.js";
import { botVisit } from "./botHours.js";
import { practiceDropPoints } from "./layout.js";
import type { PracticeAction } from "./practiceTypes.js";
import { DAY, dominionEndsAt } from "./rules.js";
import { prepare } from "./preparation.js";
import { registerDominion, dominionView } from "./roster.js";
import type { World } from "./world.js";

const dbName = process.env.EVENTS_TEST_DB;

// The army counts are written on the server's own connection.
let orm: MikroORM;
mock.module("../../server.js", () => ({ postgres: { get em() { return orm.em; } } }));
const { playShared, SharedStale, tickWorlds } = await import("./shared.js");

const START = 1_901_923_200;
const A = 998_930;
const B = 998_931;
const C = 998_932;
const UNREGISTERED = 998_933;
const FIRST_ALIAS = "Amber Brush";
const SECOND_ALIAS = "Basalt Gate";
const OTHER_ALIAS = "Cinder Field";

describe.skipIf(!dbName)("Monster Dominion shared worlds on PostgreSQL", () => {
  const em = () => orm.em.fork();
  const request = (userid: number, revision: number, action: PracticeAction, now = START) =>
    playShared(em(), userid, START, now, revision, action);
  const pair = () => Promise.all([
    request(A, 0, { kind: "open" }),
    request(B, 0, { kind: "open" }),
  ]);

  beforeAll(async () => {
    if (dbName === "bym") throw new Error("Use a throwaway EVENTS_TEST_DB");
    orm = await MikroORM.init({ ...ormConfig, dbName, debug: false, pool: { min: 0, max: 10 } });
    for (const Migrate of [Migration20270110_CreateDominion, Migration20270112_CreateDominionWorlds, Migration20270112_CreateDominionWorlds]) {
      const migration = new Migrate(orm.em.getDriver(), orm.config);
      await migration.up();
      for (const query of migration.getQueries()) await em().execute(String(query));
    }
    await em().execute(`
      INSERT INTO bym."user" (userid, username, email, password, blocked_users)
      SELECT n, 'zz_dom_shared_' || n, 'zz_dom_shared_' || n || '@test.invalid', 'x', '[]'
      FROM generate_series(?::integer, ?::integer) AS n
    `, [A, UNREGISTERED]);
    await em().execute(`CREATE TABLE IF NOT EXISTS bym.player_title (
      userid integer NOT NULL, title_id text NOT NULL, earned_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (userid,title_id)
    )`);
    await em().execute("INSERT INTO bym.dominion_season (starts_at, drawn) VALUES (?, true)", [START]);
    await em().execute(`
      INSERT INTO bym.dominion_entry (starts_at, userid, world, alias)
      VALUES (?, ?, 1, ?), (?, ?, 1, ?), (?, ?, 2, ?)
    `, [START, A, FIRST_ALIAS, START, B, SECOND_ALIAS, START, C, OTHER_ALIAS]);
  });

  beforeEach(async () => {
    await em().execute("DELETE FROM bym.dominion_world WHERE starts_at = ?", [START]);
    await em().execute("DELETE FROM bym.monster_usage WHERE attacker_userid BETWEEN ? AND ?", [A, UNREGISTERED]);
  });

  afterAll(async () => {
    if (!orm) return;
    await em().execute("DELETE FROM bym.dominion_season WHERE starts_at IN (?, ?)", [START, START + DAY * 40]);
    await em().execute("DELETE FROM bym.player_title WHERE userid BETWEEN ? AND ?", [A, UNREGISTERED]);
    await em().execute(`
      DELETE FROM bym."user" WHERE userid BETWEEN ? AND ? AND username = 'zz_dom_shared_' || userid
    `, [A, UNREGISTERED]);
    await orm.close();
  });

  test("registration planning survives a real draw with linked accounts, without importing any progress", async () => {
    const season = START + DAY * 40;
    const now = season - 100;
    await expect(prepare(em(), A, season, now, 0, { kind: "open" })).rejects.toThrow(/Register/);
    await em().execute(`UPDATE bym."user" SET discord_id = '123456789098765432', discord_verified = true
      WHERE userid = ?`, [A]);
    for (const id of [A, B, C]) await registerDominion(em(), id, season, season, now);
    // A Discord account is on one game account at a time (Connect Discord), so B is linked to A by a moderator.
    await em().execute("UPDATE bym.dominion_entry SET group_key = 'linked' WHERE starts_at = ? AND userid IN (?, ?)", [season, A, B]);
    const opening = await prepare(em(), A, season, now, 0, { kind: "open" });
    expect(opening.standings).toEqual([]);
    const bunker = Object.values(opening.yard!.buildingdata).find(b => b.t === 22)!;
    const moved = await prepare(em(), A, season, now, opening.revision, { kind: "move", id: bunker.id, x: -885, y: -705 });
    await expect(prepare(em(), A, season, now, 0, { kind: "champion", type: 2 })).rejects.toThrow(/changed/);
    const ready = await prepare(em(), A, season, now, moved.revision, { kind: "champion", type: 7 });
    await expect(prepare(em(), A, season, season, ready.revision, { kind: "open" })).rejects.toThrow(/closed/);
    const a = await dominionView(em(), A, season, season);
    const b = await dominionView(em(), B, season, season);
    expect(a?.world).not.toBe(b?.world);
    const live = await playShared(em(), A, season, season, 0, { kind: "open" });
    expect(live.yard!.buildingdata[String(bunker.id)]).toMatchObject({ x: -885, y: -705 });
    expect(live.army.champions.filter(c => c.active).map(c => c.t)).toEqual([5, 7]);
    expect(live.switchesLeft).toBe(1);
    expect(live.army.housed).toEqual({});
    expect(live.resources.r4).toBe(live.cap);
    expect(JSON.stringify(live)).not.toMatch(/123456789098765432|zz_dom_shared/);
  });

  test("a clock sweep freezes the last 72 samples and awards tied winners once with no player online", async () => {
    await pair();
    const end = dominionEndsAt(START);
    await Promise.all([tickWorlds(em(), START, end), tickWorlds(em(), START, end)]);
    await tickWorlds(em(), START, end + 600);
    const [row] = await em().execute(`
      SELECT state -> 'finalized' AS done, jsonb_array_length(state #> '{world,seats,0,samples}') AS readings
      FROM bym.dominion_world WHERE starts_at = ? AND world = 1
    `, [START]);
    expect(row).toMatchObject({ done: true, readings: 72 });
    expect(await em().execute(`
      SELECT userid FROM bym.player_title WHERE title_id = 'dominion-champion' AND userid IN (?, ?) ORDER BY userid
    `, [A, B])).toEqual([{ userid: A }, { userid: B }]);
  });

  test("two servers ticking at once give every bot each of its visits exactly once", async () => {
    await em().execute(`
      INSERT INTO bym.dominion_entry (starts_at, userid, world, alias)
      VALUES (?, NULL, 2, 'Bot One'), (?, NULL, 2, 'Bot Two'), (?, NULL, 2, 'Bot Three')
    `, [START, START, START]);
    try {
      const stored = async () => {
        const [row] = await em().execute<{ world: World }[]>(
          "SELECT state -> 'world' AS world FROM bym.dominion_world WHERE starts_at = ? AND world = 2", [START]);
        return row!.world;
      };
      const opened = await request(C, 0, { kind: "open" });
      const first = await stored();
      expect(JSON.stringify(opened)).not.toContain(first.botSecret!);
      let now = START;
      // Uneven ticks, with half a day of downtime in the middle.
      for (const hours of [1, 2, 5, 12, 3, 1, 9]) {
        now += hours * 3_600;
        await Promise.all([tickWorlds(em(), START, now), tickWorlds(em(), START, now), tickWorlds(em(), START, now - 60)]);
      }
      await tickWorlds(em(), START, now);
      const world = await stored();
      expect(world.botSecret).toBe(first.botSecret);
      let done = 0;
      world.seats.forEach(({ bot, visits }, slot) => {
        if (!bot) return;
        expect(botVisit(world, slot, visits! - 1).at).toBeLessThanOrEqual(now);
        expect(botVisit(world, slot, visits!).at).toBeGreaterThan(now);
        done += visits! - first.seats[slot]!.visits!;
      });
      expect(done).toBeGreaterThan(0);
      expect(world.turn).toBe(done);
    } finally {
      await em().execute("DELETE FROM bym.dominion_entry WHERE starts_at = ? AND userid IS NULL", [START]);
    }
  }, 60_000);

  test("racing opens reuse one world per roster assignment and show only aliases", async () => {
    const [[a, b], c] = await Promise.all([pair(), request(C, 0, { kind: "open" })]);
    expect(a.revision).toBe(0);
    expect(b.revision).toBe(0);
    expect(a.startsAt).toBe(START);
    expect(a.alias).toBe(FIRST_ALIAS);
    expect(b.alias).toBe(SECOND_ALIAS);
    expect(a.home).not.toBe(b.home);
    expect(a.cells.find((cell) => cell.id === b.home)?.name).toBe(SECOND_ALIAS);
    expect(a.standings.map(({ alias }) => alias).sort()).toEqual([FIRST_ALIAS, SECOND_ALIAS]);
    expect(b.standings.find(({ you }) => you)?.alias).toBe(SECOND_ALIAS);
    expect(c.standings.map(({ alias }) => alias)).toEqual([OTHER_ALIAS]);
    const worlds = await em().execute("SELECT world, state FROM bym.dominion_world WHERE starts_at = ? ORDER BY world", [START]);
    expect(worlds.map(({ world }) => world)).toEqual([1, 2]);
    expect(JSON.stringify({ a, b, c, worlds })).not.toMatch(/zz_dom_shared|"userid"|"username"|"group_key"/i);
    await expect(request(UNREGISTERED, 0, { kind: "open" })).rejects.toThrow("not registered");
  });

  test("concurrent hatch orders only conflict for the same participant", async () => {
    const [a, b] = await pair();
    const action = { kind: "hatch", id: "C12", count: 2 } as const;
    const changes = await Promise.allSettled([
      request(A, a.revision, action),
      request(A, a.revision, action),
      request(B, b.revision, action),
    ]);
    expect(changes.filter(({ status }) => status === "fulfilled")).toHaveLength(2);
    const refused = changes.find((result) => result.status === "rejected");
    expect(refused?.reason).toBeInstanceOf(SharedStale);
    expect(changes[2]?.status).toBe("fulfilled");

    const finalA = await request(A, 0, { kind: "refresh" });
    const finalB = await request(B, 0, { kind: "refresh" });
    for (const [before, after] of [[a, finalA], [b, finalB]] as const) {
      expect(after.alias).toBe(before.alias);
      expect(after.resources.r4).toBe(before.resources.r4 - 1_200_000);
      expect(after.army.queue.reduce((sum, item) => sum + item.count, 0)).toBe(2);
      expect(after.revision).toBe(2);
    }
  });

  test("a stale target cannot be attacked, while another action from that revision still works", async () => {
    const [attacker, defender] = await pair();
    const bunker = Object.values(defender.yard!.buildingdata).find(({ t }) => t === 22)!;
    await request(B, defender.revision, { kind: "move", cell: defender.home, id: bunker.id, x: -885, y: -705 });
    const plan = { kind: "begin-attack", cell: defender.home } as const;
    await expect(request(A, attacker.revision, plan, START + DAY)).rejects.toThrow(SharedStale);
    const hatch = await request(A, attacker.revision, { kind: "hatch", id: "C1", count: 1 });
    expect(hatch.revision).toBe(2);
    const scout = await request(A, 0, { kind: "scout", cell: defender.home });
    expect(scout.yard?.buildingdata[String(bunker.id)]).toMatchObject({ x: -885, y: -705 });
    expect(scout.attacksLeft).toBe(100);
    await expect(request(A, scout.revision, plan)).rejects.toThrow(/day 2/i);
  });

  test("the second human can attack and repeat, and only the defender can retrieve the defence replay", async () => {
    const [defender, attacker] = await pair();
    await request(B, attacker.revision, { kind: "hatch", id: "C1", count: 2 });
    const dayTwo = START + DAY;
    const scout = await request(B, 0, { kind: "scout", cell: defender.home }, dayTwo);
    const started = await request(B, scout.revision, { kind: "begin-attack", cell: defender.home }, dayTwo);
    const live = started.attack!;
    expect(live.yard.id).toBe(defender.home);
    expect(started.attacksLeft).toBe(99);
    const [point] = practiceDropPoints(live.yard.buildingdata as BuildingDataMap, { monsters: { C1: 1 } }, { C1: 6 });
    expect(point).toBeDefined();
    const checkpoint = {
      kind: "attack-progress", attackId: live.id, cell: defender.home, tick: 5,
      events: [{ kind: "fling", monsters: { C1: 1 }, r: 100, t: 5, ...point! }],
    } as const;
    await expect(request(A, 0, checkpoint, dayTwo)).rejects.toThrow("no longer open");
    const pending = await request(B, scout.revision, checkpoint, dayTwo);
    expect(pending.attack?.events).toHaveLength(1);
    expect(pending.attack?.seed).toBe(live.seed);
    const finished = {
      ...checkpoint, tick: 17, events: [...checkpoint.events, { kind: "retreat", t: 17 }], finish: true,
    } as const;
    const [battle, retried] = await Promise.all([
      request(B, 0, finished, dayTwo), request(B, 0, finished, dayTwo),
    ]);
    expect(retried.lastBattle?.replay).toEqual(battle.lastBattle?.replay);
    expect(battle.attacksLeft).toBe(99);
    expect(battle.army.housed.C1).toBe(1);
    expect(retried.army.housed.C1).toBe(1);
    // Finished twice, counted once, with both players' accounts.
    expect(await em().execute(`
      SELECT attacker_userid, defender_userid, arena, mode, base_type, repeat, monsters -> 'C1' -> 'f' AS flung
      FROM bym.monster_usage WHERE attacker_userid BETWEEN ? AND ?
    `, [A, UNREGISTERED])).toEqual([
      { attacker_userid: B, defender_userid: A, arena: "dominion", mode: "player", base_type: "main", repeat: false, flung: 1 },
    ]);
    expect(battle.lastBattle?.cell).toBe(defender.home);
    expect(battle.yard?.mine).toBe(false);
    const evidence = await request(A, 0, { kind: "scout", cell: defender.home }, dayTwo);
    expect(evidence.lastBattle?.cell).toBe(defender.home);
    expect(evidence.lastBattle?.yard.mine).toBe(true);
    expect(evidence.log[0]?.message).toContain(SECOND_ALIAS);
    const opponentScout = await request(B, 0, { kind: "scout", cell: defender.home }, dayTwo);
    expect(opponentScout.lastBattle).toBeUndefined();
    // Repeat is for camps only.
    await expect(request(B, opponentScout.revision, { kind: "repeat", cell: defender.home }, dayTwo)).rejects.toThrow("Only a wild monster camp");
  }, 30_000);

  test("a banned or deleted player keeps their line in the roster, so a gap never shows who was a person", async () => {
    await pair();
    const before = await dominionView(em(), A, START, START);
    expect(before?.players).toHaveLength(2);
    await em().execute('UPDATE bym."user" SET banned = true WHERE userid = ?', [B]);
    try {
      expect(await dominionView(em(), A, START, START)).toEqual(before);
      expect(await dominionView(em(), B, START, START)).toBeNull();
    } finally {
      await em().execute('UPDATE bym."user" SET banned = false WHERE userid = ?', [B]);
    }
    // What deleting the account does: its entry goes, its yard stays.
    await em().execute("DELETE FROM bym.dominion_entry WHERE starts_at = ? AND userid = ?", [START, B]);
    try {
      expect(await dominionView(em(), A, START, START)).toEqual(before);
    } finally {
      await em().execute("INSERT INTO bym.dominion_entry (starts_at, userid, world, alias) VALUES (?, ?, 1, ?)", [START, B, SECOND_ALIAS]);
    }
  }, 30_000);

  test("finished standings stay readable while shared resets and actions are refused", async () => {
    const [a] = await pair();
    await expect(request(A, a.revision, { kind: "reset" })).rejects.toThrow("event clock");
    await expect(request(A, a.revision, { kind: "advance", seconds: 1 })).rejects.toThrow("event clock");
    const end = dominionEndsAt(START);
    await expect(request(A, a.revision, { kind: "hatch", id: "C1", count: 1 }, end)).rejects.toThrow("season is over");
    await expect(playShared(em(), A, START, end - 1, a.revision, { kind: "hatch", id: "C1", count: 1 }, () => end))
      .rejects.toThrow("season is over");
    const results = await dominionView(em(), A, START, end);
    expect(results?.players).toEqual([{ alias: FIRST_ALIAS, you: true }, { alias: SECOND_ALIAS, you: false }]);
    const result = await request(A, 0, { kind: "refresh" }, end);
    expect(result.attacksLeft).toBe(0);
    expect(result.readings).toBe(72);
    expect(result.standings).toHaveLength(2);
    expect(result.standings.find(({ you }) => you)?.alias).toBe(FIRST_ALIAS);
    expect(JSON.stringify(result)).not.toContain("zz_dom_shared_");
    expect(await em().execute(`
      SELECT save_basesaveid FROM bym."user" WHERE userid IN (?, ?) ORDER BY userid
    `, [A, B])).toEqual([{ save_basesaveid: null }, { save_basesaveid: null }]);
  }, 30_000);
});
