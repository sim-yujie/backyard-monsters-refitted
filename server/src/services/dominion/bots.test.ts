import { expect, test } from "bun:test";
import { hatchCost, LISTED_MONSTERS, maxTrainingLevel } from "../../game-data/monsterCatalogue.js";
import { BUNKER_TYPE, bunkerPutty, readBunker } from "../yard/bunker.js";
import { dominionDropAllowed } from "./battle.js";
import { kitBuildings, starterKit } from "../yard/starterKit.js";
import { armiesView, housedIn, setHoused } from "./armies.js";
import { botTurn, chooseBotTarget, claimAndBuild, gatherBotArmy, loadBunkers, planBotDrops, recruitBotArmy } from "./bots.js";
import { armyView, settle } from "./economy.js";
import { fight } from "./fight.js";
import { garrisonPlan, practiceDropPoints } from "./layout.js";
import { DAY, HOUR } from "./rules.js";
import { advanceEconomy, buildings, distance, HOME, newWorld, SIZE, siteAt, startRepairs, wild, type World } from "./world.js";

const START = 1_900_000_000;

test("practice still sends seven D.A.V.E.s at the training camp", () => {
  const world = newWorld(START);
  const seat = world.seats[1]!;
  world.now += 600;
  settle(seat.economy, world.now);
  const target = chooseBotTarget(world, 1, false)!;
  expect(target.id).toBe(seat.home + 1);
  expect(planBotDrops(world, 1, target, false)).toMatchObject([{ id: "C12", count: 7, at: 0 }]);
});

test("the local opening raid waits until Day 2 and prefers the home yard", () => {
  const world = newWorld(START);
  const seat = world.seats[4]!;
  const home = world.sites[HOME]!;
  world.sites = { [HOME]: home, [seat.home]: world.sites[seat.home]! };
  world.now = START + DAY - 1;
  expect(chooseBotTarget(world, 4, true)).toBeUndefined();
  world.now = START + DAY + 1_800;
  settle(seat.economy, world.now);
  expect(chooseBotTarget(world, 4, true)).toBe(home);
  expect(planBotDrops(world, 4, home, true)).toMatchObject([{ id: "C12", count: 7, at: 0 }]);
  home.shield = world.now + 1;
  expect(chooseBotTarget(world, 4, true)).toBeUndefined();
});

test("shared target selection ignores the raid flag and participant identity", () => {
  const world = newWorld(START, [
    { alias: "Flint Moth", bot: false },
    { alias: "Jade Finch", bot: true },
    { alias: "Iron Mantis", bot: false },
  ]);
  world.now = START + DAY + 1_800;
  // The air specialist and the nearby unclaimed tribe are in range.
  const site = wild(world.seats[1]!.home - 1, 2);
  world.sites[site.id] = site;
  world.seats[1]!.economy.housed = { C12: 4, C14: 4, IC5: 4 };
  const normal = chooseBotTarget(world, 1, false)!;
  const drops = planBotDrops(world, 1, normal, false);
  expect(drops).toHaveLength(3);
  expect(chooseBotTarget(world, 1, true)).toBe(normal);
  expect(planBotDrops(world, 1, normal, true)).toEqual(drops);
  world.seats[0]!.bot = true;
  world.seats[2]!.bot = true;
  expect(chooseBotTarget(world, 1, true)).toBe(normal);
});

/** A rival's home that this seat's home Flinger reaches. */
const neighbour = (w: World, slot: number) =>
  w.seats.map(({ home }) => w.sites[home]!).find(({ id }) => id !== w.seats[slot]!.home && distance(id, w.seats[slot]!.home) <= 10)!;

test("four strategies use distinct troops and legally timed drops against scouted yards", () => {
  const world = newWorld(START);
  world.now = START + DAY + 15 * HOUR;
  const opponents = [[1, "C14", "C16"], [2, "C13", "C9"], [3, "C6", "C10"], [4, "C5", "C11"]] as const;
  for (const [slot, first, second] of opponents) {
    const target = neighbour(world, slot);
    const layout = { buildingdata: buildings(target), buildinghealthdata: target.health, kind: target.kind };
    const { economy } = world.seats[slot]!;
    economy.housed = { C12: 3, [first]: 3, [second]: 3 };
    const deployments = planBotDrops(world, slot, target, true);
    expect(deployments.slice(0, 3).map(({ id, at }) => [id, at])).toEqual([["C12", 0], [first, 14], [second, 28]]);
    expect(deployments.at(-1)?.id).toMatch(/^G[12347]$/);
    for (const drop of deployments) expect(dominionDropAllowed(layout, drop, economy.champion)).toBe(true);
  }
});

test("bots recruit only monsters a player can hatch, and still use Inferno ones from a stored world", () => {
  const world = newWorld(START);
  world.now = START + DAY + 8 * HOUR;
  for (const slot of [1, 2, 3, 4]) {
    const { economy } = world.seats[slot]!;
    settle(economy, world.now);
    economy.housed = {};
    recruitBotArmy(world, slot);
    const { queue } = armyView(economy);
    expect(queue.length).toBeGreaterThan(0);
    expect(queue.filter(({ id }) => !LISTED_MONSTERS.some(monster => monster.id === id))).toEqual([]);
  }
  world.seats[2]!.economy.housed = { C12: 6, IC6: 7 };
  const drops = planBotDrops(world, 2, neighbour(world, 2), true);
  expect(drops.find(({ id }) => id === "IC6")?.count).toBe(5);
});

test("a strategic refill pays for every recruit and waits on the active queue", () => {
  const world = newWorld(START);
  const { economy } = world.seats[3]!;
  world.now = START + DAY + 8 * HOUR;
  settle(economy, world.now);
  economy.housed = {};
  const initial = economy.resources.r4;
  recruitBotArmy(world, 3);
  expect(armyView(economy).queue.some(({ id }) => id === "C6")).toBe(true);
  expect(economy.resources.r4).toBeLessThan(initial);
  const paid = economy.resources.r4;
  recruitBotArmy(world, 3);
  expect(economy.resources.r4).toBe(paid);
});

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
  recruitBotArmy(world, 1);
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

test("a bot without Putty cannot load, and one short of Goo buys its army first", () => {
  const world = newWorld(START);
  const { economy } = world.seats[1]!;
  world.now = START + DAY + HOUR;
  settle(economy, world.now);
  const [first] = planOf(world, 1);
  economy.housed = { [first!.monster]: first!.count };
  economy.resources.r3 = bunkerPutty(first!.monster, 1, { [first!.monster]: maxTrainingLevel(first!.monster) }) - 1;
  loadBunkers(world, 1);
  expect(bunkersOf(world, 1)).toEqual([{}, {}, {}, {}]);
  economy.housed = {};
  economy.resources.r4 = 1_000_000 + 6 * hatchCost("C12", maxTrainingLevel("C12"))!;
  recruitBotArmy(world, 1);
  expect(new Set(armyView(economy).queue.map(({ id }) => id))).toEqual(new Set(["C12"]));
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
  recruitBotArmy(world, 1);
  expect(economy.resources.r4).toBeLessThan(r4);
  for (let round = 0; round < 24; round++) {
    advanceEconomy(world, world.now + HOUR);
    loadBunkers(world, 1);
    economy.housed = {};
    recruitBotArmy(world, 1);
  }
  expect(bunkersOf(world, 1)).toEqual(full);
  expect(r3).toBeGreaterThan(puttyFor(full));
});

test("a bot visit never touches a person's bunkers", async () => {
  const world = newWorld(START);
  world.seats[0]!.economy.housed = { C9: 22 };
  loadBunkers(world, 0);
  await botTurn(world, 0, false);
  expect(bunkersOf(world, 0)).toEqual([{}, {}, {}, {}]);
  expect(world.seats[0]!.economy.housed).toEqual({ C9: 22 });
});

test("a bot brings troops from home to an outpost that reaches farther, only as many as its Housing takes", () => {
  const world = newWorld(START);
  world.now = START + DAY + 15 * HOUR;
  const { home } = world.seats[1]!;
  const cells = Array.from({ length: SIZE * SIZE }, (_, id) => id);
  const edge = cells.find(id => distance(id, home) === 10 && siteAt(world, id)?.kind === "wild"
    && cells.some(far => distance(far, id) === 1 && distance(far, home) > 10 && siteAt(world, far)?.kind === "wild"))!;
  const target = siteAt(world, cells.find(far => distance(far, edge) === 1 && distance(far, home) > 10 && siteAt(world, far)?.kind === "wild")!)!;
  const post = world.sites[edge] = { ...wild(edge, 1), kind: "outpost", owner: 1, kit: 1, buildings: kitBuildings(starterKit(1)!, "shiny", {}).buildingdata };
  setHoused(world, world.sites[home]!, { C12: 6, C14: 3 });
  expect(planBotDrops(world, 1, target, false)).toEqual([]);

  gatherBotArmy(world, 1, target, false);
  const moved = housedIn(world, post);
  const { used, capacity } = armiesView(world, 1).find(({ cell }) => cell === edge)!;
  expect(used).toBeGreaterThan(0);
  expect(used).toBeLessThanOrEqual(capacity);
  for (const [id, count] of [["C12", 6], ["C14", 3]] as const) {
    expect((moved[id] ?? 0) + (housedIn(world, world.sites[home]!)[id] ?? 0)).toBe(count);
  }
  const drops = planBotDrops(world, 1, target, false);
  expect(drops.length).toBeGreaterThan(0);
  for (const { id, count } of drops) expect(count).toBeLessThanOrEqual(moved[id] ?? 0);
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
