import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { MikroORM } from "@mikro-orm/postgresql";

import { Migration20270110_CreateDominion } from "../../database/migrations/20270110_CreateDominion.js";
import { Migration20270112_CreateDominionWorlds } from "../../database/migrations/20270112_CreateDominionWorlds.js";
import { Migration20270113_CreateDominionLog } from "../../database/migrations/20270113_CreateDominionLog.js";
import ormConfig from "../../mikro-orm.config.js";
import { changeDominion, dominionPanel, type DominionChange } from "./admin.js";
import { dominionView, ensureDraw, registerDominion } from "./roster.js";
import { DAY, dominionEndsAt } from "./rules.js";
import {
  confirmRegistration, DEFAULT_SETTING, dominionSeason, loadDominionSetting, SETTING_KEY, setStoredSetting,
} from "./season.js";
import { playShared, tickWorlds, worldProblems } from "./shared.js";

const dbName = process.env.EVENTS_TEST_DB;
const NOW = 1_950_000_000;
const START = NOW + 3 * DAY;
const LATER = NOW + 20 * DAY;
const USERS = [998_950, 998_951, 998_952];
const [A, B, C] = USERS as [number, number, number];
const OWNER = 1;

describe.skipIf(!dbName)("Monster Dominion season controls on PostgreSQL", () => {
  let orm: MikroORM;
  let savedStart: string | undefined;
  const em = () => orm.em.fork();
  const change = (value: DominionChange, now = NOW) => changeDominion(em(), value, OWNER, now);
  const season = () => dominionSeason({});
  const register = (userid: number, now = NOW) => {
    const current = season();
    return registerDominion(em(), userid, current?.startsAt ?? null, current?.startsAt ?? 0, now, current?.registration,
      tx => confirmRegistration(tx, current!.startsAt, now));
  };
  const entrants = async (startsAt: number) => (await em().execute<{ userid: number }[]>(
    "SELECT userid FROM bym.dominion_entry WHERE starts_at = ? AND userid IS NOT NULL ORDER BY userid", [startsAt])).map(r => r.userid);
  const notices = async (userid: number) => (await em().execute<{ jobs: { kind: string; detail: { text: string } }[] }[]>(
    "SELECT jobs FROM bym.notification WHERE userid = ? ORDER BY id", [userid])).flatMap(r => r.jobs);

  const clear = async () => {
    await em().execute("DELETE FROM bym.dominion_season WHERE starts_at BETWEEN ? AND ?", [NOW - 60 * DAY, NOW + 400 * DAY]);
    await em().execute("DELETE FROM bym.game_setting WHERE key = ?", [SETTING_KEY]);
    await em().execute("DELETE FROM bym.dominion_log");
    await em().execute("DELETE FROM bym.notification WHERE userid IN (?, ?, ?)", USERS);
    setStoredSetting(DEFAULT_SETTING);
  };

  beforeAll(async () => {
    if (dbName === "bym") throw new Error("Use a throwaway EVENTS_TEST_DB");
    savedStart = process.env.DOMINION_START_UTC;
    delete process.env.DOMINION_START_UTC;
    orm = await MikroORM.init({ ...ormConfig, dbName, debug: false, pool: { min: 0, max: 10 } });
    for (const Migrate of [Migration20270110_CreateDominion, Migration20270112_CreateDominionWorlds, Migration20270113_CreateDominionLog]) {
      const migration = new Migrate(orm.em.getDriver(), orm.config);
      await migration.up();
      for (const query of migration.getQueries()) await em().execute(String(query));
    }
    await em().execute(`
      INSERT INTO bym."user" (userid, username, email, password, blocked_users)
      SELECT n, 'zz_dom_season_' || n, 'zz_dom_season_' || n || '@test.invalid', 'x', '[]'
      FROM generate_series(?::integer, ?::integer) AS n
    `, [A, C]);
  });
  beforeEach(clear);
  afterAll(async () => {
    if (!orm) return;
    await clear();
    await em().execute('DELETE FROM bym."user" WHERE userid IN (?, ?, ?)', USERS);
    if (savedStart !== undefined) process.env.DOMINION_START_UTC = savedStart;
    await orm.close();
  });

  test("is off until a date is picked and the event is switched on", async () => {
    expect(await loadDominionSetting(em())).toEqual(DEFAULT_SETTING);
    await expect(change({ action: "switch", on: true })).rejects.toThrow("Pick a start time first");
    await change({ action: "schedule", startsAt: START });
    expect(season()).toBeNull();
    await change({ action: "switch", on: true });
    expect(season()).toEqual({ startsAt: START, registration: "auto" });
    // A second server reads the same season from the database.
    setStoredSetting(DEFAULT_SETTING);
    await loadDominionSetting(em());
    expect(season()?.startsAt).toBe(START);
    const panel = await dominionPanel(em(), NOW);
    expect(panel).toMatchObject({ enabled: true, registrationOpen: true, registered: 0, phase: "before", updatedBy: OWNER });
    expect(panel.log.map(line => line.summary)).toEqual(["Event switched on", expect.stringContaining("Start set to")]);
  });

  test("registration opens by itself, or when the owner says so", async () => {
    await change({ action: "schedule", startsAt: LATER });
    await change({ action: "switch", on: true });
    expect(await register(A)).toBeNull();
    expect(await dominionView(em(), A, LATER, NOW, "auto")).toBeNull();
    await change({ action: "registration", mode: "open" });
    expect(await register(A)).toMatchObject({ registered: true, registrationOpen: true, phase: "registration" });
    await change({ action: "registration", mode: "closed" });
    expect(await register(B)).toBeNull();
    // Registered players keep their place. Others see it closed once the usual week begins.
    expect(await dominionView(em(), A, LATER, NOW, "closed")).toMatchObject({ registered: true, registrationOpen: false });
    expect(await dominionView(em(), B, LATER, NOW, "closed")).toBeNull();
    expect(await dominionView(em(), B, LATER, LATER - DAY, "closed")).toMatchObject({ registered: false, registrationOpen: false });
    await expect(change({ action: "registration", mode: "open" }, LATER)).rejects.toThrow("has started");
  });

  test("a new date carries every registration and yard plan over", async () => {
    await change({ action: "schedule", startsAt: START });
    await change({ action: "switch", on: true });
    await register(A);
    await register(B);
    await em().execute("UPDATE bym.dominion_entry SET preparation = '{\"champion\":3}' WHERE starts_at = ? AND userid = ?", [START, A]);
    await change({ action: "schedule", startsAt: START + DAY });
    expect(await entrants(START)).toEqual([]);
    expect(await entrants(START + DAY)).toEqual([A, B]);
    const [plan] = await em().execute("SELECT preparation FROM bym.dominion_entry WHERE starts_at = ? AND userid = ?", [START + DAY, A]);
    expect(plan.preparation).toEqual({ champion: 3 });
    expect((await dominionPanel(em(), NOW)).log[0]!.summary).toContain("2 registered players carried over");
    // A page opened before the move can't register for the old date.
    expect(await registerDominion(em(), C, START, START, NOW, "auto", tx => confirmRegistration(tx, START, NOW))).toBeNull();
    expect(await entrants(START)).toEqual([]);
  });

  test("registering while the date moves never loses a player", async () => {
    await change({ action: "schedule", startsAt: START });
    await change({ action: "switch", on: true });
    const [, ...answers] = await Promise.all([
      change({ action: "schedule", startsAt: START + DAY }), ...USERS.map(id => register(id)),
    ]);
    const confirmed = USERS.filter((_, index) => answers[index]);
    expect(await entrants(START + DAY)).toEqual(confirmed);
    expect(await entrants(START)).toEqual([]);
  });

  test("a start that passed while the event was off keeps its players for the next date", async () => {
    await change({ action: "schedule", startsAt: START });
    await change({ action: "switch", on: true });
    await register(A);
    await change({ action: "switch", on: false });
    await expect(change({ action: "switch", on: true }, START + 60)).rejects.toThrow("1 registered player carry over");
    await change({ action: "schedule", startsAt: LATER }, START + 60);
    expect(await entrants(LATER)).toEqual([A]);
  });

  test("a running season refuses a new date until it is off and the owner confirms", async () => {
    await change({ action: "schedule", startsAt: START });
    await change({ action: "switch", on: true });
    await register(A);
    await ensureDraw(em(), START);
    const move = { action: "schedule", startsAt: LATER } as const;
    await expect(change(move, START + DAY)).rejects.toThrow("is running");
    await change({ action: "switch", on: false }, START + DAY);
    expect(season()).toBeNull();
    await expect(change(move, START + DAY)).rejects.toThrow("must register again");
    // Switching on again resumes the same season.
    await change({ action: "switch", on: true }, START + DAY);
    expect(season()?.startsAt).toBe(START);
    await change({ action: "switch", on: false }, START + DAY);
    await change({ ...move, newSeason: true }, START + DAY);
    expect(await entrants(START)).toEqual([A]);
    expect(await entrants(LATER)).toEqual([]);
    await expect(change({ action: "schedule", startsAt: START + 2 * DAY }, START + 3 * DAY)).rejects.toThrow("in the future");
  });

  test("bots fill a real season's empty seats, win no title and stay out of the practice controls", async () => {
    await change({ action: "schedule", startsAt: START });
    await change({ action: "switch", on: true });
    await register(A);
    await ensureDraw(em(), START);
    const live = await dominionView(em(), A, START, START);
    expect(live?.players).toHaveLength(16);
    expect(live?.practice).toBeUndefined();
    for (const player of live!.players) expect(Object.keys(player).sort()).toEqual(["alias", "you"]);
    const view = await playShared(em(), A, START, START, 0, { kind: "open" });
    expect(view.standings).toHaveLength(16);
    for (const kind of ["advance", "reset", "start"] as const) {
      await expect(playShared(em(), A, START, START, view.revision, { kind, seconds: 60 } as never)).rejects.toThrow("event clock");
    }
    expect((await dominionPanel(em(), START)).bots).toBe(15);
    expect((await notices(A)).map(n => n.detail.text)).toEqual([expect.stringContaining("Monster Dominion has started. You are ")]);

    // Put every bot in front for the whole final count.
    const [row] = await em().execute("SELECT state FROM bym.dominion_world WHERE starts_at = ?", [START]);
    const end = dominionEndsAt(START);
    const { world } = row.state;
    world.now = world.elapsedAt = end - 1;
    world.nextBotAt = world.raidAt = end;
    for (const seat of world.seats) {
      seat.economy.lastAt = seat.economy.incomeAt = end - 1;
      seat.samples = Array.from({ length: 71 }, (_, i) => ({ at: end - (71 - i) * 3600, empirePoints: seat.bot ? 9e9 : 1 }));
    }
    await em().execute("UPDATE bym.dominion_world SET state = ?::jsonb WHERE starts_at = ?", [JSON.stringify(row.state), START]);
    await tickWorlds(em(), START, end, error => { throw error; });
    expect(await em().execute("SELECT * FROM bym.player_title WHERE userid = ?", [A])).toEqual([]);
    const last = (await notices(A)).at(-1)!;
    expect(last.kind).toBe("dominionEnded");
    expect(last.detail.text).toContain("You finished 16th in your world. Open Events");
  }, 30_000);

  test("one broken world is reported and the others keep their clock", async () => {
    await change({ action: "schedule", startsAt: START });
    await change({ action: "switch", on: true });
    await em().execute("INSERT INTO bym.dominion_season (starts_at, drawn) VALUES (?, true)", [START]);
    await em().execute(`INSERT INTO bym.dominion_entry (starts_at, userid, world, alias)
      VALUES (?, ?, 1, 'Amber Lynx'), (?, ?, 2, 'Bronze Newt')`, [START, A, START, B]);
    for (const id of [A, B]) await playShared(em(), id, START, START, 0, { kind: "open" });
    await em().execute("UPDATE bym.dominion_world SET state = jsonb_set(state, '{world,seats}', '[null]') WHERE starts_at = ? AND world = 1", [START]);
    const failed: number[] = [];
    await tickWorlds(em(), START, START + 600, (_, world) => failed.push(world));
    expect(failed).toEqual([1]);
    expect(worldProblems(START)).toMatchObject([{ world: 1, since: START + 600 }]);
    const [healthy] = await em().execute("SELECT state -> 'world' ->> 'now' AS now FROM bym.dominion_world WHERE starts_at = ? AND world = 2", [START]);
    expect(Number(healthy.now)).toBe(START + 600);
  });

  test("an unregistered player sees the running season as closed, with no names or world", async () => {
    await change({ action: "schedule", startsAt: START });
    await change({ action: "switch", on: true });
    await register(A);
    await ensureDraw(em(), START);
    expect(await dominionView(em(), B, START, START + 2 * DAY)).toMatchObject({
      phase: "battle", registered: false, registrationOpen: false, world: null, players: [],
    });
    expect(await register(B, START + DAY)).toBeNull();
    expect(await dominionView(em(), B, START, dominionEndsAt(START))).toBeNull();
  });
});
