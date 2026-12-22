import { expect, test } from "bun:test";
import { dominionDropAllowed } from "./battle.js";
import { chooseBotTarget, planBotDrops, recruitBotArmy } from "./bots.js";
import { armyView, settle } from "./economy.js";
import { DAY, HOUR } from "./rules.js";
import { buildings, HOME, newWorld, wild } from "./world.js";

const START = 1_900_000_000;

test("practice still sends seven D.A.V.E.s at the training camp", () => {
  const world = newWorld(START);
  const seat = world.seats[1]!;
  world.now += 600;
  settle(seat.economy, world.now, 0);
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
  settle(seat.economy, world.now, 0);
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

test("four strategies use distinct troops and legally timed drops against scouted yards", () => {
  const world = newWorld(START);
  world.now = START + DAY + 15 * HOUR;
  const opponents = [[1, "C14", "IC5"], [2, "C13", "IC6"], [3, "C6", "IC7"], [4, "C5", "C11"]] as const;
  const target = world.sites[HOME]!;
  const layout = { buildingdata: buildings(target), buildinghealthdata: target.health, kind: target.kind };
  for (const [slot, first, second] of opponents) {
    const { economy } = world.seats[slot]!;
    economy.housed = { C12: 3, [first]: 3, [second]: 3 };
    const deployments = planBotDrops(world, slot, target, true);
    expect(deployments.slice(0, 3).map(({ id, at }) => [id, at])).toEqual([["C12", 0], [first, 14], [second, 28]]);
    expect(deployments.at(-1)?.id).toMatch(/^G[12347]$/);
    for (const drop of deployments) expect(dominionDropAllowed(layout, drop, economy.champion)).toBe(true);
  }
});

test("a strategic refill pays for every recruit and waits on the active queue", () => {
  const world = newWorld(START);
  const { economy } = world.seats[3]!;
  world.now = START + DAY + 8 * HOUR;
  settle(economy, world.now, 0);
  economy.housed = {};
  const initial = economy.resources.r4;
  recruitBotArmy(world, 3);
  expect(armyView(economy, 0).queue.some(({ id }) => id === "C6")).toBe(true);
  expect(economy.resources.r4).toBeLessThan(initial);
  const paid = economy.resources.r4;
  recruitBotArmy(world, 3);
  expect(economy.resources.r4).toBe(paid);
});
