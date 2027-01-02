import { afterEach, beforeEach, expect, test } from "bun:test";

import { ALL_CAMPS, madeUpPlan, studied } from "../../testing/dominionPlans.js";
import { setBotBook } from "./botBook.js";
import { landValue, outlookOf, planAttacks } from "./botChoice.js";
import { botVisit } from "./botHours.js";
import { mindOf } from "./botMind.js";
import { scout } from "./botScout.js";
import { KIT_TARGETS, kitYard } from "./botTargets.js";
import { playVisit } from "./bots.js";
import { recruitArmy } from "./botArmy.js";
import { armyView, settle } from "./economy.js";
import { garrisonPlan } from "./layout.js";
import { DAY, HOUR } from "./rules.js";
import { buildings, newWorld, siteAt, wild, type Site, type World } from "./world.js";

const START = 1_900_000_000;
const SLOT = 1;
const EASY = madeUpPlan({ C1: 10 });

const makeWorld = (rivalIsBot = true): World => {
  const world = newWorld(START, ["Amber", "Basalt", "Cinder", "Dune"].map((alias, slot) => ({ alias, bot: slot === SLOT || (slot === 0 && rivalIsBot) })));
  world.botSecret = "choice";
  world.now = world.elapsedAt = START + 2 * DAY;
  for (const seat of world.seats) settle(seat.economy, world.now);
  world.seats[SLOT]!.economy.housed = { C1: 60 };
  return world;
};

const rivalPost = (world: World, kit = 1, owner = 0): Site => {
  const id = world.seats[SLOT]!.home + 2;
  return world.sites[id] = { ...wild(id, 1), kind: "outpost", owner, kit, buildings: kitYard(kit) };
};

beforeEach(() => setBotBook([
  ...ALL_CAMPS.map((target) => studied(target, EASY)),
  ...KIT_TARGETS.map((target) => studied(target, EASY)),
]));
afterEach(() => setBotBook([]));

test("a bot's yard and a person's yard are worth exactly the same to it", () => {
  const value = (bot: boolean) => {
    const world = makeWorld(bot);
    rivalPost(world);
    const { now, wishes } = planAttacks(world, SLOT);
    return { cell: now?.site.id, value: now?.value, wishes: wishes.map((options) => options.map(({ value: worth }) => worth)) };
  };
  expect(value(true).cell).toBeDefined();
  expect(value(true)).toEqual(value(false));
});

test("a rival's outpost it can beat is worth more than a camp, and a protected one is left alone", () => {
  const world = makeWorld();
  const post = rivalPost(world, 3);
  Object.assign(world.seats[SLOT]!.economy.resources, { r1: 100_000_000, r2: 100_000_000, r3: 100_000_000, r4: 100_000_000 });
  expect(planAttacks(world, SLOT).now?.site.id).toBe(post.id);
  post.shield = world.now + HOUR;
  expect(planAttacks(world, SLOT).now?.site.id).not.toBe(post.id);
});

test("it takes an outpost's strength only from what the yard's window shows", () => {
  const world = makeWorld();
  const post = rivalPost(world, 2);
  const open = scout(world, SLOT, post);
  const hidden = structuredClone(post);
  for (const building of Object.values(hidden.buildings!)) if (Number(building.t) === 22) building.m = { C1: 9 };
  hidden.buildings![9_999] = { id: 9_999, t: 24, l: 1, x: 300, y: 300, X: 300, Y: 300 };
  world.sites[post.id] = hidden;
  const guess = scout(world, SLOT, hidden);
  expect({ target: guess.target, likeness: guess.likeness, points: guess.points })
    .toEqual({ target: open.target, likeness: open.likeness, points: open.points });
  expect(open).toMatchObject({ target: "kit:2", likeness: 1 });
});

test("Goo is a preference: worth more the less it has, but a camp that costs Goo is still attacked", () => {
  const world = makeWorld();
  const { resources } = world.seats[SLOT]!.economy;
  resources.r4 = 0;
  const poor = outlookOf(world, SLOT).worth.r4;
  resources.r4 = 20_000_000;
  const rich = outlookOf(world, SLOT).worth.r4;
  expect(poor).toBeGreaterThan(rich * 2);
  setBotBook(ALL_CAMPS.map((target) => studied(target, EASY, { loot: { r1: 3_000_000, r2: 3_000_000, r3: 3_000_000, r4: 0 } })));
  expect(planAttacks(world, SLOT).now).toBeDefined();
});

test("nothing is attacked that it has no army for, and it hatches the attack its leftovers nearly fill", () => {
  const world = makeWorld();
  const { economy } = world.seats[SLOT]!;
  // Two monsters its bunkers never ask for.
  const defenders = garrisonPlan(buildings(world.sites[world.seats[SLOT]!.home]!), world.sites[world.seats[SLOT]!.home]!.seed).map(({ monster }) => monster);
  const [has, other] = ["C1", "C3", "C4", "C6", "C7", "C10"].filter((id) => !defenders.includes(id)) as [string, string];
  economy.housed = { [has]: 9 };
  setBotBook(ALL_CAMPS.flatMap((target) => [studied(target, madeUpPlan({ [has]: 10 })), studied(target, madeUpPlan({ [other]: 10 }))]));
  const plans = planAttacks(world, SLOT);
  expect(plans.now).toBeUndefined();
  recruitArmy(world, SLOT, { ...plans, wishes: plans.wishes.slice(0, 1) });
  const queued = (id: string) => armyView(economy).queue.filter((row) => row.id === id).reduce((sum, { count }) => sum + count, 0);
  expect(queued(has)).toBe(1);
  expect(queued(other)).toBe(0);
});

test("one more outpost is worth less with every one a bot holds, and sooner to a weaker bot", () => {
  const world = makeWorld();
  const post = rivalPost(world, 2);
  Object.assign(world.seats[SLOT]!.economy.resources, { r1: 200_000_000, r2: 200_000_000, r3: 200_000_000, r4: 200_000_000 });
  const outlook = outlookOf(world, SLOT);
  const worth = (held: number, land = 12) => landValue(world, { ...outlook, held, mind: { ...outlook.mind, land } }, post, 65_900_000);
  expect(worth(0)).toBeGreaterThan(worth(10));
  expect(worth(10)).toBeGreaterThan(worth(20));
  expect(worth(20)).toBeGreaterThan(worth(60));
  // What its owner loses counts at any size, so a rival's outpost stays worth taking. A camp does not.
  expect(landValue(world, { ...outlook, held: 90 }, siteAt(world, world.seats[SLOT]!.home + 3)!, 0)).toBeLessThan(0);
  expect(worth(15, 8)).toBeLessThan(worth(15, 20));
});

test("main yards are never chosen", () => {
  const world = makeWorld();
  // Every home but its own stands next to an outpost of this seat's, in reach.
  for (const slot of [0, 2, 3]) {
    const id = world.seats[slot]!.home + 1;
    world.sites[id] = { ...wild(id, 1), kind: "outpost", owner: SLOT, kit: 1, buildings: kitYard(1) };
  }
  setBotBook(KIT_TARGETS.map((target) => studied(target, EASY)));
  const plans = planAttacks(world, SLOT);
  expect(plans.now?.site.kind ?? "wild").not.toBe("main");
  expect(plans.now?.site.kind).not.toBe("main");
});

test("it saves for the best outpost its stores could ever pay for", () => {
  const world = makeWorld();
  const before = outlookOf(world, SLOT).prize;
  const post = rivalPost(world, 1);
  post.shield = world.now + HOUR;
  expect(outlookOf(world, SLOT).prize).toBeGreaterThan(before);
  expect(planAttacks(world, SLOT).saving).toBe(outlookOf(world, SLOT).prize);
});

test("a yard it failed on is left alone for most of a day", async () => {
  const world = makeWorld();
  // The book promises a win, but one Pokey never does it.
  setBotBook(ALL_CAMPS.map((target) => studied(target, madeUpPlan({ C1: 1 }))));
  await playVisit(world, SLOT);
  const [failed] = Object.entries(world.seats[SLOT]!.beaten ?? {});
  expect(failed).toBeDefined();
  expect(Number(failed![1])).toBeGreaterThan(world.now + 12 * HOUR);
  expect(planAttacks(world, SLOT).now?.site.id).not.toBe(Number(failed![0]));
});

test("a world has a few strong bots, a few weak ones and mostly average ones, the same all season", () => {
  const world = newWorld(START, Array.from({ length: 16 }, (_, slot) => ({ alias: `Seat ${slot}`, bot: slot > 0 })));
  const skills = world.seats.map((_, slot) => mindOf(world, slot).skill);
  const count = (from: number, to: number) => skills.filter((skill) => skill >= from && skill < to).length;
  expect(count(0.85, 1.01)).toBeGreaterThanOrEqual(3);
  expect(count(0.85, 1.01)).toBeLessThanOrEqual(4);
  expect(count(0, 0.4)).toBeGreaterThanOrEqual(3);
  expect(count(0, 0.4)).toBeLessThanOrEqual(4);
  const later = JSON.parse(JSON.stringify(world)) as World;
  later.now += 9 * DAY;
  expect(later.seats.map((_, slot) => mindOf(later, slot).skill)).toEqual(skills);
  expect(botVisit(later, 1, 0)).toEqual(botVisit(world, 1, 0));
});
