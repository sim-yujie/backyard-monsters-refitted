import { afterEach, describe, expect, test } from "bun:test";

import { hatchCost, hatchTime, housingSpace, maxTrainingLevel } from "../../game-data/monsterCatalogue.js";
import { maxHp } from "../../game-rules/combat/stats.js";
import { DEFAULT_WEEKEND_SETTINGS } from "../../game-data/events/weekendEvents.js";
import { setWeekendSettings } from "../events/weekendSettings.js";
import { weekendBoost } from "../events/weekendBoosts.js";
import { BUNKER_TYPE, readBunker } from "../yard/bunker.js";
import { planHatcheryAdd } from "../yard/hatchery.js";
import { kitBuildings, starterKit } from "../yard/starterKit.js";
import { armiesView, attackSources, housedIn, juice, moveMonsters, orderAt, rosterOf, setHoused, sourcesHold, spendArmy } from "./armies.js";
import { setGarrison } from "./bunker.js";
import { fight } from "./fight.js";
import { practiceDropPoints } from "./layout.js";
import { advanceLiveAttack, beginLiveAttack } from "./liveAttack.js";
import { buildKit, capture, play } from "./play.js";
import { DAY, HOUR } from "./rules.js";
import { advanceEconomy, buildings, distance, HOME, newWorld, SIZE, siteAt, STARTER, viewWorld, wild, type Site, type World } from "./world.js";

const START = 1_900_000_000;
const DAVE = "C12";
const space = (id: string) => housingSpace(id, maxTrainingLevel(id))!;
const POSTS = [HOME + 2, HOME + 3, HOME + 4];
const [ONE, TWO, THREE] = POSTS as [number, number, number];

/** A person at seat 0, a rival at seat 1, and outposts of seat 0 with a kit. */
const makeWorld = (kits: readonly number[] = [1, 1]) => {
  const w = newWorld(START, ["Amber Lynx", "Bronze Newt"].map(alias => ({ alias, bot: false })));
  w.now = w.elapsedAt = START + DAY;
  for (const seat of w.seats) Object.assign(seat.economy, { lastAt: w.now, incomeAt: w.now });
  const posts = kits.map((kit, index) => w.sites[POSTS[index]!] = {
    ...wild(POSTS[index]!, 1), kind: "outpost", owner: 0, kit, buildings: kitBuildings(starterKit(kit)!, "shiny", {}).buildingdata,
  });
  return { w, home: w.sites[HOME]!, posts, e: w.seats[0]!.economy };
};
const army = (w: World, cell: number) => armiesView(w, 0).find(yard => yard.cell === cell)!;
const idOf = (site: Site, type: number) => Object.values(buildings(site)).find(({ t }) => t === type)!.id;
/** A camp only some outposts reach: beyond the home Flinger. */
const farCell = (w: World, from: number) => Array.from({ length: SIZE * SIZE }, (_, id) => id)
  .find(id => distance(id, HOME) > 10 && distance(id, from) <= 1 && siteAt(w, id)?.kind === "wild")!;

afterEach(() => setWeekendSettings(null));

describe("hatching in each yard", () => {
  test("an outpost hatches at 10x into its own Housing, stalls when that is full, and resumes with nothing lost", async () => {
    const { w, posts: [post] } = makeWorld();
    const { capacity } = army(w, ONE);
    const fits = Math.floor(capacity / space(DAVE));
    const goo = w.seats[0]!.economy.resources.r4;
    const [hatchery] = army(w, ONE).hatcheries;
    expect(army(w, ONE).hcc).toBeNull();
    const ordered = await play(w, { kind: "hatch", cell: ONE, hatchery: hatchery!.id, id: DAVE, count: fits + 2 }, w.now);
    expect(ordered.hatchResult).toMatchObject({ added: fits + 2, stoppedBy: null });
    expect(goo - ordered.resources.r4).toBe((fits + 2) * hatchCost(DAVE, maxTrainingLevel(DAVE))!);
    const each = Math.ceil(hatchTime(DAVE, maxTrainingLevel(DAVE))! / 10);
    expect(army(w, ONE).hatcheries[0]!.hatching).toEqual({ id: DAVE, readyAt: w.now + each });

    advanceEconomy(w, w.now + each * (fits + 3));
    expect(housedIn(w, post!)).toEqual({ [DAVE]: fits });
    expect(housedIn(w, w.sites[HOME]!)).toEqual({});
    expect(army(w, ONE).hatcheries[0]).toMatchObject({ hatching: { id: DAVE, stalled: true }, queue: [{ id: DAVE, count: 1 }] });

    setHoused(w, post!, {});
    advanceEconomy(w, w.now + 1);
    expect(housedIn(w, post!)).toEqual({ [DAVE]: 1 });
    advanceEconomy(w, w.now + each);
    expect(housedIn(w, post!)).toEqual({ [DAVE]: Math.min(2, fits) });
  });

  test("many small settles equal one big one, across yards, stalls and repairs", () => {
    const { w } = makeWorld([1, 2, 3]);
    Object.assign(w.seats[0]!.economy.resources, { r4: 2e8 });
    for (const site of [w.sites[HOME]!, ...POSTS.map(id => w.sites[id]!)]) {
      for (const [id, count] of [["C1", 45], [DAVE, 3], ["C5", 20]] as const) {
        const { hcc, hatcheries } = army(w, site.id);
        orderAt(w, 0, site, { kind: "hatch", id, count, hatchery: hcc ? "hcc" : hatcheries[0]!.id });
      }
    }
    // A broken Hatchery and Housing come back while the queues run.
    const post = w.sites[TWO]!;
    for (const type of [13, 15]) {
      const id = idOf(post, type);
      post.health[id] = 0;
      post.buildings![id]!.rE = 1;
    }
    post.repairs = w.now + 2 * HOUR;
    const [once, often] = [structuredClone(w), structuredClone(w)];
    const end = w.now + 3 * HOUR;
    advanceEconomy(once, end);
    for (let at = w.now; at < end;) advanceEconomy(often, at = Math.min(end, at + 37));
    expect(armiesView(often, 0)).toEqual(armiesView(once, 0));
    expect(Object.keys(housedIn(once, once.sites[TWO]!)).length).toBeGreaterThan(0);
  });

  test("the home Control Center runs an outpost's only if it has one, and all outposts share one preset list", async () => {
    const { w, e } = makeWorld([1, 2]);
    await expect(play(w, { kind: "hatch-preset-save", cell: ONE, slot: 0, stacks: [["C1", 3]], remote: true }, w.now)).rejects.toThrow("no Hatchery Control Cent");
    // Six presets from home, four at most in the outpost itself.
    await play(w, { kind: "hatch-preset-save", cell: TWO, slot: 5, stacks: [["C1", 30]], remote: true }, w.now);
    await expect(play(w, { kind: "hatch-preset-send", cell: TWO, slot: 5 }, w.now)).rejects.toThrow("more presets");
    await expect(play(w, { kind: "hatch-preset-save", cell: TWO, slot: 0, stacks: [["C1", 201]] }, w.now)).rejects.toThrow("at most 10 stacks of 20");
    const sent = await play(w, { kind: "hatch-preset-send", cell: TWO, slot: 5, remote: true }, w.now);
    expect(sent.hatchPresetResult).toMatchObject({ list: "out", added: 30 });
    expect(sent.army.outPresets![5]).toEqual([["C1", 30]]);
    expect(e.hatchPresets ?? []).toEqual([]);
    expect(sent.army.queue).toEqual([]);
    expect(army(w, TWO).hcc!.queue).toEqual([{ id: "C1", count: 20 }, { id: "C1", count: 8 }]);
    await expect(play(w, { kind: "hatch", cell: ONE, id: "IC1", count: 1 }, w.now)).rejects.toThrow("Inferno");
    await expect(play(w, { kind: "hatch", cell: STARTER, id: "C1", count: 1 }, w.now)).rejects.toThrow("own yard");
  });

  test("the weekend's Hatch Rush shortens the normal game's hatching and never the event's", () => {
    const { w, posts: [post] } = makeWorld();
    const weekend = w.now;
    setWeekendSettings({ ...DEFAULT_WEEKEND_SETTINGS, forced: { id: "hatch", since: weekend - HOUR, until: weekend + HOUR } });
    expect(weekendBoost("hatch", weekend)).toBeGreaterThan(0);
    const id = idOf(post!, 13);
    const normal = planHatcheryAdd({
      type: "outpost", buildingdata: post!.buildings, buildinghealthdata: {}, resources: { r4: 1e9 }, monsters: {},
      lockerdata: { [DAVE]: { t: 2 } }, academy: { [DAVE]: { level: maxTrainingLevel(DAVE) } },
    }, id, DAVE, 1, weekend).slices!.monsters.h as [string, number][];
    orderAt(w, 0, post!, { kind: "hatch", id: DAVE, count: 1, hatchery: id });
    const event = post!.monsters!.h as [string, number][];
    const full = Math.ceil(hatchTime(DAVE, maxTrainingLevel(DAVE))!);
    expect(event.find(([monster]) => monster)![1]).toBe(full);
    expect(normal.find(([monster]) => monster)![1]).toBeLessThan(full);
  });
});

describe("attacks take monsters from the yards in reach", () => {
  test("home first, then unprotected outposts, then protected ones, and only a yard that gave loses its shield", () => {
    const { w, home, posts } = makeWorld([1, 1, 1]);
    const [one, two, three] = posts as [Site, Site, Site];
    for (const site of [home, ...posts]) setHoused(w, site, { C1: 5 });
    one.shield = two.shield = w.now + HOUR;
    const spend = (count: number, keep?: "keep") => {
      const c = structuredClone(w);
      const sources = attackSources(c, 0, STARTER, keep);
      const total = rosterOf(sources).C1;
      spendArmy(c, 0, sources, { C1: count });
      return { total, left: [HOME, ...POSTS].map(id => housedIn(c, c.sites[id]!).C1 ?? 0), shields: POSTS.map(id => c.sites[id]!.shield > c.now) };
    };
    for (const post of posts) Object.values(post.buildings!).find(({ t }) => t === 5)!.l = 4;
    expect(attackSources(w, 0, STARTER).map(({ cell }) => cell)).toEqual([HOME, THREE, ONE, TWO]);
    expect(spend(5)).toEqual({ total: 20, left: [0, 5, 5, 5], shields: [true, true, false] });
    expect(spend(9)).toEqual({ total: 20, left: [0, 5, 5, 1], shields: [true, true, false] });
    expect(spend(12)).toEqual({ total: 20, left: [0, 3, 5, 0], shields: [false, true, false] });
    expect(spend(10, "keep")).toEqual({ total: 10, left: [0, 5, 5, 0], shields: [true, true, false] });
    expect(three.shield).toBe(0);
  });

  test("an outpost out of reach can't send, and beyond the home Flinger only the outposts there can", async () => {
    const { w, home } = makeWorld([]);
    const edge = Array.from({ length: SIZE * SIZE }, (_, id) => id).find(id => distance(id, HOME) === 10 && siteAt(w, id)?.kind === "wild" && farCell(w, id))!;
    const post = w.sites[edge] = {
      ...wild(edge, 1), kind: "outpost", owner: 0, kit: 1, buildings: kitBuildings(starterKit(1)!, "shiny", {}).buildingdata,
    } satisfies Site;
    const far = farCell(w, edge);
    setHoused(w, home, { [DAVE]: 10 });
    const drop = { id: DAVE, x: 0, y: 700 };
    const view = viewWorld(w, undefined, "", 0);
    expect(view.cells.find(({ id }) => id === far)).toMatchObject({ inRange: true, reachedBy: [edge] });
    expect(view.cells.find(({ id }) => id === STARTER)!.reachedBy).toEqual([HOME]);
    await expect(fight(w, 0, siteAt(w, far)!, [{ ...drop, count: 1 }])).rejects.toThrow("more monsters in housing");

    moveMonsters(w, 0, home, post, { [DAVE]: 1 });
    beginLiveAttack(w, 0, siteAt(w, far)!);
    const flinger = Object.values(post.buildings).find(({ t }) => t === 5)!.l;
    expect(w.seats[0]!.combat!.view).toMatchObject({ housed: { [DAVE]: 1 }, flingerLevel: flinger });
    expect(housedIn(w, home)).toEqual({ [DAVE]: 9 });
  });

  test("a live attack spends its yards once, and does not land once a yard has lost the monsters it was opened with", async () => {
    const { w, home, posts: [post] } = makeWorld([1]);
    setHoused(w, home, { [DAVE]: 2 });
    setHoused(w, post!, { [DAVE]: 1 });
    post!.shield = w.now + HOUR;
    const camp = w.sites[STARTER]!;
    const [point] = practiceDropPoints(buildings(camp), { monsters: { [DAVE]: 3 } }, { [DAVE]: maxTrainingLevel(DAVE) }, {}, "wild");
    const run = async (c: World) => {
      const { id, cell } = c.seats[0]!.combat!.view;
      c.now += 200;
      return advanceLiveAttack(c, 0, { kind: "attack-progress", attackId: id, cell, tick: 9_000, finish: true,
        events: [{ kind: "fling", t: 0, r: 0, monsters: { [DAVE]: 3 }, ...point! }] });
    };
    beginLiveAttack(w, 0, camp);
    const raided = structuredClone(w);
    await run(w);
    expect([housedIn(w, home), housedIn(w, post!), post!.shield]).toEqual([{}, {}, 0]);

    setHoused(raided, raided.sites[ONE]!, {});
    expect(sourcesHold(raided, 0, raided.seats[0]!.combat!.sources, { [DAVE]: 3 })).toBe(false);
    expect((await run(raided)).message).toContain("Your army changed");
    expect(housedIn(raided, raided.sites[HOME]!)).toEqual({ [DAVE]: 2 });
    expect(raided.seats[0]!.usage!.attacks).toBe(0);
  });

  test("two attacks ordered at once: the second finds the army gone", async () => {
    const { w, home } = makeWorld([]);
    setHoused(w, home, { [DAVE]: 4 });
    const camp = w.sites[STARTER]!;
    const [point] = practiceDropPoints(buildings(camp), { monsters: { [DAVE]: 4 } }, { [DAVE]: maxTrainingLevel(DAVE) }, {}, "wild");
    const attack = () => fight(w, 0, camp, [{ id: DAVE, count: 4, ...point! }]);
    const results = await Promise.allSettled([attack(), attack()]);
    expect(results.map(({ status }) => status)).toEqual(["fulfilled", "rejected"]);
    await expect(attack()).rejects.toThrow("more monsters in housing");
    expect(housedIn(w, home)).toEqual({});
  });
});

describe("losing monsters", () => {
  test("an outpost's Housing falls with its monsters, home's stay, and the owner is told", async () => {
    const { w, home, posts: [post] } = makeWorld([1]);
    setHoused(w, home, { [DAVE]: 3 });
    setHoused(w, post!, { C1: 20 });
    w.sites[THREE] = { ...wild(THREE, 1), kind: "outpost", owner: 1, kit: 3, buildings: kitBuildings(starterKit(3)!, "shiny", {}).buildingdata };
    w.seats[1]!.economy.housed = { [DAVE]: 13 };
    const housing = idOf(post!, 15);
    // Nothing else stands, so the army goes for the Housing.
    post!.buildings = { 1: post!.buildings![1]!, [housing]: post!.buildings![housing]! };
    const [point] = practiceDropPoints(post!.buildings, { monsters: { [DAVE]: 13 } }, { [DAVE]: maxTrainingLevel(DAVE) }, {}, "outpost");
    await fight(w, 1, post!, [{ id: DAVE, count: 13, ...point! }]);
    expect(post!.health[housing]).toBe(0);
    expect(housedIn(w, post!)).toEqual({});
    expect(housedIn(w, home)).toEqual({ [DAVE]: 3 });
    expect(w.seats[0]!.log![0]).toMatchObject({ kind: "attacked", housedLost: 20 });
    expect(w.seats[0]!.log![0]!.message).toContain("20 Pokeys were lost");
  });

  test("damaged Housing kills nobody and only takes away room", () => {
    const { w, posts: [post] } = makeWorld([1]);
    setHoused(w, post!, { C1: 20 });
    post!.health[idOf(post!, 15)] = 10;
    advanceEconomy(w, w.now + HOUR);
    expect(housedIn(w, post!)).toEqual({ C1: 20 });
    expect(army(w, ONE).capacity).toBe(0);
    post!.health[idOf(post!, 15)] = maxHp(15, 2, "outpost") / 2;
    expect(army(w, ONE).capacity).toBeGreaterThan(0);
  });

  test("a captured outpost loses its monsters and queue, keeps its bunker garrison, and leaves the other yards alone", () => {
    const { w, home, posts: [post] } = makeWorld([3]);
    setHoused(w, home, { C1: 4 });
    setHoused(w, post!, { C1: 20, [DAVE]: 2 });
    const bunker = idOf(post!, BUNKER_TYPE);
    setGarrison(w, 0, post!, bunker, DAVE, 1);
    expect(housedIn(w, post!)).toEqual({ C1: 20, [DAVE]: 1 });
    orderAt(w, 0, post!, { kind: "hatch", id: "C1", count: 30 });
    Object.assign(post!, { damage: 95, grant: 1, lastHit: w.now });
    Object.assign(w.seats[1]!.economy.resources, { r1: 1e9, r2: 1e9, r3: 1e9, r4: 1e9 });
    capture(w, 1, post!);
    expect(post!.monsters).toBeUndefined();
    expect(readBunker(post!.buildings![bunker])).toEqual({ [DAVE]: 1 });
    expect(housedIn(w, home)).toEqual({ C1: 4 });
    expect(armiesView(w, 1).find(({ cell }) => cell === ONE)).toMatchObject({ housed: {}, hcc: { queue: [] } });
  });

  test("a bunker fills only from its own yard", () => {
    const { w, home, posts: [post] } = makeWorld([3]);
    setHoused(w, home, { [DAVE]: 5 });
    expect(() => setGarrison(w, 0, post!, idOf(post!, BUNKER_TYPE), DAVE, 1)).toThrow("do not have that many");
    expect(housedIn(w, home)).toEqual({ [DAVE]: 5 });
  });

  test("a Starter Kit waits until the outpost's queue and bunkers are clear and its army fits", () => {
    const { w, posts: [post] } = makeWorld([1]);
    Object.assign(w.seats[0]!.economy.resources, { r1: 1e9, r2: 1e9, r3: 1e9 });
    orderAt(w, 0, post!, { kind: "hatch", id: "C1", count: 1, hatchery: idOf(post!, 13) });
    expect(() => buildKit(w, 0, post!, 2)).toThrow("Move the monsters out");
    orderAt(w, 0, post!, { kind: "hatch-remove", slot: 0, count: 1, hatchery: idOf(post!, 13) });
    setHoused(w, post!, { C1: 60 });
    expect(() => buildKit(w, 0, post!, 2)).toThrow("Move the monsters out");
    setHoused(w, post!, { C1: 5 });
    buildKit(w, 0, post!, 2);
    expect(housedIn(w, post!)).toEqual({ C1: 5 });
    expect(army(w, ONE).hcc).not.toBeNull();
  });

  test("juicing pays the yard's own Juicer rate, up to the storage cap", async () => {
    const { w, home, e, posts: [post] } = makeWorld([1]);
    setHoused(w, home, { [DAVE]: 3, IC5: 1 });
    setHoused(w, post!, { [DAVE]: 1 });
    e.resources.r4 = 0;
    const paid = await play(w, { kind: "juice", cell: HOME, monsters: { [DAVE]: 2 } }, w.now);
    expect(paid.juiceResult).toEqual({ juiced: { [DAVE]: 2 }, goo: 2 * hatchCost(DAVE, maxTrainingLevel(DAVE))!, lost: 0, rate: 1 });
    expect(paid.resources.r4).toBe(paid.juiceResult!.goo);
    expect(housedIn(w, home)).toEqual({ [DAVE]: 1, IC5: 1 });
    expect(() => juice(w, 0, home, { [DAVE]: 2 })).toThrow("do not have that many");
    expect(() => juice(w, 0, home, { IC5: 1 })).toThrow("Inferno");
    expect(() => juice(w, 0, post!, { [DAVE]: 1 })).toThrow("Build a Monster Juicer");
    e.resources.r4 = paid.cap - 1;
    expect(juice(w, 0, home, { [DAVE]: 1 })).toMatchObject({ goo: 1 });
  });
});

test("monsters move between own yards at once, with room at the destination and one end an outpost", () => {
  const { w, home, posts: [one, two] } = makeWorld([1, 1]);
  setHoused(w, home, { C1: 100 });
  const room = Math.floor(army(w, ONE).capacity / space("C1"));
  expect(() => moveMonsters(w, 0, home, one!, { C1: room + 1 })).toThrow("not enough Monster Housing");
  moveMonsters(w, 0, home, one!, { C1: room });
  moveMonsters(w, 0, one!, two!, { C1: 1 });
  expect([home, one!, two!].map(site => housedIn(w, site).C1)).toEqual([100 - room, room - 1, 1]);
  expect(() => moveMonsters(w, 0, home, two!, { C1: 101 })).toThrow("does not have those monsters");
  expect(() => moveMonsters(w, 1, home, two!, { C1: 1 })).toThrow("own yards");
});
