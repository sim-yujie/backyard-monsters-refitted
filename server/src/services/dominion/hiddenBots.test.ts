import { describe, expect, test } from "bun:test";

import { maxTrainingLevel } from "../../game-data/monsterCatalogue.js";
import { alertJob } from "./alerts.js";
import { garrisonPlan, practiceDropPoints } from "./layout.js";
import { advanceLiveAttack, beginLiveAttack, closeExpiredAttacks, openWithPlan } from "./liveAttack.js";
import { loadBunkers } from "./botArmy.js";
import { claimAndBuild } from "./bots.js";
import { play } from "./play.js";
import { DAY, dominionEndsAt } from "./rules.js";
import { dominionSampleTimes } from "./scoring.js";
import { buildings, HOME, newWorld, takeAlerts, viewWorld, wild, type Site, type World } from "./world.js";

/**
 * Players must not be able to tell which seats are bots (owner, 22 Dec 2026).
 * Each test runs the same scene twice, with one rival's seat held by a person
 * and by a bot, and compares what a player is sent.
 */

const START = 1_900_000_000;
const NOW = START + DAY;
const ALIASES = ["Amber Lynx", "Bronze Newt", "Copper Wren", "Flint Otter"];
const VIEWER = 0;
const RIVAL = 1;
const POST = HOME + 2;

const makeWorld = (rivalIsBot: boolean, now = NOW): World => {
  const w = newWorld(START, ALIASES.map((alias, slot) => ({ alias, bot: slot === RIVAL && rivalIsBot })));
  w.now = w.elapsedAt = now;
  w.nextBotAt = Infinity;
  for (const seat of w.seats) {
    seat.economy.lastAt = seat.economy.incomeAt = now;
    seat.economy.housed = { C12: 10 };
  }
  return w;
};

const addPost = (w: World, owner: number): Site => w.sites[POST] = {
  ...wild(POST, 1), kind: "outpost", owner, stock: undefined,
  buildings: { 1: { id: 1, t: 112, l: 1, x: -65, y: -65, X: -65, Y: -65 }, 2: { id: 2, t: 20, l: 1, x: 200, y: 0, X: 200, Y: 0 } },
};

/** What reaches the browser: undefined fields are dropped, as in the response. */
const sent = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

/** Field names and value types, all the way down. A list, or a map by building id, is the set of its entries' shapes. */
const shape = (value: unknown): unknown => {
  if (Array.isArray(value)) return [...new Set(value.map(entry => JSON.stringify(shape(entry))))].sort();
  if (value && typeof value === "object") {
    const keys = Object.keys(value);
    if (keys.length && keys.every(key => /^\d+$/.test(key))) return shape(Object.values(value));
    return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a < b ? -1 : 1).map(([key, entry]) => [key, shape(entry)]));
  }
  return value === null ? "null" : typeof value;
};

const MARKER = /"[^"]*\b(?:is_?)?(?:bot|bots|human|npc|cpu)\b[^"]*"|"userid"|"username"/i;

/** The rival attacks the viewer's outpost: a person through the live battle, a bot with its whole plan. */
const attackViewer = async (rivalIsBot: boolean) => {
  const w = makeWorld(rivalIsBot);
  const site = addPost(w, VIEWER);
  /** What its owner and a bystander are sent: the map, the yard and the activity. */
  const seen = () => sent([VIEWER, 2].map(slot => viewWorld(w, slot === VIEWER ? site : undefined, "", slot)));
  site.firedTraps = [{ id: 900, t: 24, x: 0, y: 0 }];
  const champion = w.seats[RIVAL]!.economy.champion.find(({ status }) => status === 0)!;
  const drop = practiceDropPoints(buildings(site), { monsters: { C12: 5 } }, { C12: maxTrainingLevel("C12") }, site.health, "outpost")[0]!;
  let during: ReturnType<typeof seen>;
  if (rivalIsBot) {
    const { settlesAt } = await openWithPlan(w, RIVAL, site, { v: 1, tick: 30, events: [
      { kind: "fling", t: 0, r: 0, monsters: { C12: 5 }, ...drop },
      { kind: "fling", t: 30, r: 0, monsters: {}, champion: { t: champion.t, l: 1 }, ...drop },
    ] });
    during = seen();
    w.now = w.elapsedAt = settlesAt;
    await closeExpiredAttacks(w);
  } else {
    beginLiveAttack(w, RIVAL, site);
    const { id, cell } = w.seats[RIVAL]!.combat!.view;
    await advanceLiveAttack(w, RIVAL, {
      kind: "attack-progress", attackId: id, cell, tick: 1, events: [{ kind: "fling", t: 0, r: 0, monsters: { C12: 5 }, ...drop }],
    });
    during = seen();
    w.now = w.elapsedAt = NOW + 299;
    await advanceLiveAttack(w, RIVAL, {
      kind: "attack-progress", attackId: id, cell, tick: 9_000, finish: true,
      events: [
        { kind: "fling", t: 0, r: 0, monsters: { C12: 5 }, ...drop },
        { kind: "fling", t: 30, r: 0, monsters: {}, champion: { t: champion.t }, ...drop },
      ],
    });
  }
  return { w, during, view: sent(viewWorld(w, site, "", VIEWER)), alerts: takeAlerts(w) };
};

describe("a bot's seat reads like any other player's", () => {
  test("the map, the standings and a look inside are identical", () => {
    const view = (bot: boolean) => {
      const w = makeWorld(bot);
      return sent(viewWorld(w, w.sites[w.seats[RIVAL]!.home]!, "", VIEWER));
    };
    expect(view(true)).toEqual(view(false));
    expect(JSON.stringify(view(true))).not.toMatch(MARKER);
  });

  test("opening an attack sends the same fields for both", () => {
    const view = (bot: boolean) => {
      const w = makeWorld(bot);
      beginLiveAttack(w, VIEWER, w.sites[w.seats[RIVAL]!.home]!);
      return sent(viewWorld(w, undefined, "", VIEWER).attack);
    };
    expect(shape(view(true))).toEqual(shape(view(false)));
    // The yards match down to the bunkers, which start empty in both.
    expect(view(true)!.yard.buildingdata).toEqual(view(false)!.yard.buildingdata);
    expect(JSON.stringify(view(true))).not.toMatch(MARKER);
  });

  test("a bunker a bot has loaded looks like one a person has loaded", async () => {
    const run = async (bot: boolean) => {
      const w = makeWorld(bot);
      const { home, economy } = w.seats[RIVAL]!;
      const [order] = garrisonPlan(buildings(w.sites[home]!), w.sites[home]!.seed);
      const { id, monster, count } = order!;
      economy.housed = { [monster]: count };
      if (bot) loadBunkers(w, RIVAL);
      else await play(w, { kind: "garrison", cell: home, id, monster, count }, NOW, RIVAL);
      const map = sent(viewWorld(w, w.sites[home]!, "", VIEWER));
      beginLiveAttack(w, VIEWER, w.sites[home]!);
      return { map, yard: sent(viewWorld(w, undefined, "", VIEWER).attack!.yard.buildingdata), id, monster, count };
    };
    const bot = await run(true);
    expect(bot).toEqual(await run(false));
    expect(bot.yard[String(bot.id)]!.m).toEqual({ [bot.monster]: bot.count });
  });

  test("a stored battle never says which yards the attacker sent from", async () => {
    for (const bot of [false, true]) expect(JSON.stringify((await attackViewer(bot)).view.lastBattle)).not.toContain("reachedBy");
  });

  test("no player is sent what decides when bots play", () => {
    const w = makeWorld(true);
    w.nextBotAt = 1_900_123_457;
    w.seats[RIVAL]!.beaten = { 77: 1_900_654_321 };
    w.seats[RIVAL]!.errand = { at: 1_900_777_777, cell: 77, least: 40 };
    const all = JSON.stringify([viewWorld(w, w.sites[w.seats[RIVAL]!.home]!, "", VIEWER), viewWorld(w, undefined, "", 2), viewWorld(w, undefined, "", 3)]);
    expect(w.botSecret).toMatch(/^[0-9a-f]{32}$/);
    expect(all).not.toContain(w.botSecret!);
    expect(all).not.toContain("1900123457");
    expect(all).not.toContain("1900654321");
    expect(all).not.toContain("1900777777");
    expect(all).not.toMatch(/botSecret|nextBotAt|botHours|"visits"|"beaten"|"errand"|settlesAt/);
  });

  test("an outpost under attack looks the same whoever attacks it", async () => {
    const person = await attackViewer(false);
    const bot = await attackViewer(true);
    expect(bot.during[0]!.yard!.battleEndsAt).toBeGreaterThan(NOW);
    // The same yard, map, standings and activity, and the same end of the battle on the clock.
    expect(bot.during).toEqual(person.during);
    expect(JSON.stringify(bot.during)).not.toMatch(MARKER);
    expect(JSON.stringify(bot.during)).not.toMatch(/settlesAt|errand/);
  });

  test("being attacked on an outpost reads the same in the replay, activity and bell", async () => {
    const person = await attackViewer(false);
    const bot = await attackViewer(true);
    expect((bot.view.lastBattle!.replay as { events: unknown[] }).events).toHaveLength(2);
    expect(bot.view.lastBattle!.yard).toEqual(person.view.lastBattle!.yard);
    expect(shape(bot.view.lastBattle)).toEqual(shape(person.view.lastBattle));
    expect(shape(bot.view.log)).toEqual(shape(person.view.log));
    expect(bot.view.log.map(({ kind, by }) => ({ kind, by }))).toEqual(person.view.log.map(({ kind, by }) => ({ kind, by })));
    // The battle itself is random, so the bell is compared at one result.
    const bell = ({ alerts }: typeof bot) => alerts.map(alert =>
      alertJob(alert.kind === "attacked" ? { ...alert, damage: 40, housedLost: 3, loot: { r1: 1, r2: 2, r3: 3, r4: 4 } } : alert));
    expect(bell(bot)).toHaveLength(1);
    expect(bell(bot)).toEqual(bell(person));
    expect(shape(bot.view)).toEqual(shape(person.view));
    expect(JSON.stringify([bot.view, bot.alerts])).not.toMatch(MARKER);
  });

  test.each([[VIEWER], [3]])("taking an outpost owned by seat %d tells everyone the same", async (owner) => {
    const run = async (bot: boolean) => {
      const w = makeWorld(bot);
      const post = addPost(w, owner);
      Object.assign(post, { damage: 95, grant: RIVAL, lastHit: NOW });
      w.sites[w.seats[RIVAL]!.home + 1]!.damage = 95;
      if (bot) claimAndBuild(w, RIVAL, post);
      else await play(w, { kind: "capture", cell: POST }, NOW, RIVAL);
      return sent(w.seats.map((_, slot) => slot === RIVAL ? null : viewWorld(w, undefined, "", slot).log));
    };
    const bot = await run(true);
    expect(bot).toEqual(await run(false));
    expect(JSON.stringify(bot)).not.toMatch(MARKER);
  });

  test("a season a bot wins ends like any other", async () => {
    const end = dominionEndsAt(START);
    const run = (bot: boolean) => {
      const w = makeWorld(bot, end);
      w.seats.forEach((seat, slot) => {
        seat.samples = dominionSampleTimes(START).map(at => ({ at, empirePoints: slot === RIVAL ? 9_000 : 1_000 * (4 - slot) }));
      });
      const view = sent(viewWorld(w, undefined, "", VIEWER));
      const rank = view.standings.find(row => row.you)!.rank!;
      return { view, bell: alertJob({ slot: VIEWER, kind: "ended", rank, title: rank === 1 }) };
    };
    const result = run(true);
    expect(result).toEqual(run(false));
    expect(result.view.standings[0]).toEqual({ alias: ALIASES[RIVAL]!, you: false, points: 9_000, outposts: 0, rank: 1 });
    expect(result.bell.detail.text).toBe("Monster Dominion is over. You finished 2nd in your world. Open Events to see the final standings.");
    expect(JSON.stringify(result)).not.toMatch(MARKER);
  });
});
