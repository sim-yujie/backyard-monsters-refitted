import { expect, test } from "bun:test";
import { hatchCost, maxTrainingLevel } from "../../game-data/monsterCatalogue.js";
import { BUNKER_TYPE, bunkerPutty, readBunker } from "../yard/bunker.js";
import { loadBunkers, recruitArmy } from "./botArmy.js";
import { botTurn, claimAndBuild } from "./bots.js";
import { armyView, settle } from "./economy.js";
import { fight } from "./fight.js";
import { garrisonPlan, practiceDropPoints } from "./layout.js";
import { DAILY_ATTACKS, DAY, HOUR } from "./rules.js";
import { advanceEconomy, buildings, HOME, newWorld, startRepairs, wild, type World } from "./world.js";

const START = 1_900_000_000;

/** No attack in mind: only the bunkers need monsters. */
const NOTHING = { wishes: [], gooWorth: 0.6, saving: 0 };

const homeOf = (world: World, slot: number) => world.sites[world.seats[slot]!.home]!;
const bunkersOf = (world: World, slot: number) =>
  Object.values(buildings(homeOf(world, slot))).filter(({ t }) => t === BUNKER_TYPE).map((bunker) => readBunker(bunker));
const planOf = (world: World, slot: number) => garrisonPlan(buildings(homeOf(world, slot)), homeOf(world, slot).seed);
const puttyFor = (contents: Record<string, number>[]) => contents.flatMap(Object.entries)
  .reduce((sum, [id, count]) => sum + bunkerPutty(id, 1, { [id]: maxTrainingLevel(id) }) * count, 0);

test("bots start with the same empty bunkers as a player", () => {
  const world = newWorld(START);
  for (const slot of world.seats.keys()) expect(bunkersOf(world, slot)).toEqual([{}, {}, {}, {}]);
  expect(buildings(homeOf(world, 1))).toEqual(buildings(world.sites[HOME]!));
});

test("a bot hatches its defenders for Goo and loads them for Putty once they are out", () => {
  const world = newWorld(START);
  const { economy } = world.seats[1]!;
  world.now += 600;
  settle(economy, world.now);
  economy.housed = {};
  const goo = economy.resources.r4;
  recruitArmy(world, 1, NOTHING);
  const queued: Record<string, number> = {};
  for (const { id, count } of armyView(economy).queue) queued[id] = (queued[id] ?? 0) + count;
  const wanted = planOf(world, 1);
  expect(queued[wanted[0]!.monster]).toBe(wanted[0]!.count);
  expect(goo - economy.resources.r4).toBe(
    Object.entries(queued).reduce((sum, [id, count]) => sum + count * hatchCost(id, maxTrainingLevel(id))!, 0));

  // Nothing to load until it has hatched.
  loadBunkers(world, 1);
  expect(bunkersOf(world, 1)).toEqual([{}, {}, {}, {}]);
  advanceEconomy(world, world.now + 30 * 60);
  const before = economy.resources.r3;
  const defenders = wanted.map(({ monster }) => economy.housed[monster] ?? 0);
  loadBunkers(world, 1);
  const loaded = bunkersOf(world, 1);
  expect(loaded.map((contents, index) => contents[wanted[index]!.monster] ?? 0)).toEqual(defenders);
  expect(before - economy.resources.r3).toBe(puttyFor(loaded));
  expect(puttyFor(loaded)).toBeGreaterThan(0);
  for (const { monster } of wanted) expect(economy.housed[monster]).toBeUndefined();
});

test("a bot without Putty cannot load its bunkers", () => {
  const world = newWorld(START);
  const { economy } = world.seats[1]!;
  world.now = START + DAY + HOUR;
  settle(economy, world.now);
  const [first] = planOf(world, 1);
  economy.housed = { [first!.monster]: first!.count };
  economy.resources.r3 = bunkerPutty(first!.monster, 1, { [first!.monster]: maxTrainingLevel(first!.monster) }) - 1;
  loadBunkers(world, 1);
  expect(bunkersOf(world, 1)).toEqual([{}, {}, {}, {}]);
});

test("after an attack empties its bunkers, a bot pays to fill them again", async () => {
  const world = newWorld(START);
  const { economy } = world.seats[1]!;
  world.now = START + 2 * DAY;
  for (const seat of world.seats) settle(seat.economy, world.now);
  const home = homeOf(world, 1);
  const wanted = planOf(world, 1);
  economy.housed = Object.fromEntries(wanted.map(({ monster, count }) => [monster, count]));
  loadBunkers(world, 1);
  const full = bunkersOf(world, 1);
  expect(full).toEqual(wanted.map(({ monster, count }) => ({ [monster]: count })));

  economy.champion = economy.champion.map((champion) => ({ ...champion, hp: 0 }));
  world.seats[0]!.economy.housed = { C12: 13 };
  const [point] = practiceDropPoints(buildings(home), { monsters: { C12: 13 } }, { C12: maxTrainingLevel("C12") }, {}, "main");
  await fight(world, 0, home, [{ id: "C12", count: 13, ...point! }]);
  // However the battle went, carry on from a yard with no defender left.
  for (const building of Object.values(home.buildings!)) if (building.t === BUNKER_TYPE) building.m = {};

  economy.housed = {};
  const { r3, r4 } = economy.resources;
  // Damaged Hatcheries stand still until the repairs reach them, as for a player.
  startRepairs(world, home);
  recruitArmy(world, 1, NOTHING);
  expect(economy.resources.r4).toBeLessThan(r4);
  for (let round = 0; round < 24; round++) {
    advanceEconomy(world, world.now + HOUR);
    loadBunkers(world, 1);
    economy.housed = {};
    recruitArmy(world, 1, NOTHING);
  }
  expect(bunkersOf(world, 1)).toEqual(full);
  expect(r3).toBeGreaterThan(puttyFor(full));
});

test("a bot visit never touches a person's bunkers", async () => {
  const world = newWorld(START);
  world.seats[0]!.economy.housed = { C9: 22 };
  loadBunkers(world, 0);
  await botTurn(world, { slot: 0, at: world.now });
  expect(bunkersOf(world, 0)).toEqual([{}, {}, {}, {}]);
  expect(world.seats[0]!.economy.housed).toEqual({ C9: 22 });
});

test("a bot that takes an outpost with a garrison left in it keeps the outpost and plays on", () => {
  const world = newWorld(START);
  world.now = START + 2 * DAY;
  const id = world.seats[1]!.home + 2;
  const post = world.sites[id] = { ...wild(id, 1), kind: "outpost", owner: 0, buildings: {
    1: { id: 1, t: 112, l: 1, x: 0, y: 0 }, 2: { id: 2, t: BUNKER_TYPE, l: 1, x: 200, y: 0, m: { C1: 2 } },
  }, damage: 95, grant: 1, lastHit: world.now };
  Object.assign(world.seats[1]!.economy.resources, { r1: 1e9, r2: 1e9, r3: 1e9, r4: 1e9 });
  claimAndBuild(world, 1, post);
  expect(post).toMatchObject({ owner: 1, kit: 0 });
  expect(readBunker(post.buildings[2])).toEqual({ C1: 2 });
});

test("without a book a bot still attacks, pays for its army and uses one attack a visit", async () => {
  const world = newWorld(START);
  world.now = START + 10 * 60;
  const seat = world.seats[1]!;
  seat.economy.housed = { C12: 14 };
  await botTurn(world, { slot: 1, at: world.now });
  expect(seat.usage).toMatchObject({ attacks: 1 });
  expect(seat.economy.housed.C12 ?? 0).toBeLessThan(14);
  const hit = Object.values(world.sites).filter(({ lastHit }) => lastHit === world.now);
  expect(hit).toHaveLength(1);
});

test("a bot makes no more attacks than a player may", async () => {
  const world = newWorld(START);
  world.now = START + 10 * 60;
  const seat = world.seats[1]!;
  seat.economy.housed = { C12: 14 };
  seat.usage = { day: 1, attacks: DAILY_ATTACKS, championSwitches: 0 };
  await botTurn(world, { slot: 1, at: world.now });
  expect(seat.usage!.attacks).toBe(DAILY_ATTACKS);
  expect(seat.economy.housed.C12).toBe(14);
});
