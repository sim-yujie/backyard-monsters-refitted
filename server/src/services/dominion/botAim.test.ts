import { expect, test } from "bun:test";

import { dropObstaclesOf, flingZoneSize, overlappingBuildings } from "../../game-rules/combat/index.js";
import { madeUpPlan } from "../../testing/dominionPlans.js";
import { aimPlan, byHand } from "./botAim.js";
import { kitYard } from "./botTargets.js";
import { LEVELS } from "./yardArmy.js";

test("a drop that would land on a building moves out to open ground", () => {
  const yard = kitYard(3);
  const plan = madeUpPlan({ C1: 5 }, 1, { x: 40, y: 10 });
  const obstacles = dropObstaclesOf(yard, {}, [], "outpost");
  const clear = (events: typeof plan.events) => events.every((event) =>
    event.kind !== "fling" || !overlappingBuildings(event, flingZoneSize(event, LEVELS), obstacles).length);
  expect(clear(plan.events)).toBe(false);
  const aimed = aimPlan(plan, yard, {}, "outpost");
  expect(aimed.events).toHaveLength(2);
  expect(clear(aimed.events)).toBe(true);
});

test("a drop on open ground stays where it is, and the plan itself is never changed", () => {
  const plan = madeUpPlan({ C1: 5 });
  const before = structuredClone(plan);
  const far = aimPlan(plan, {}, {}, "outpost");
  expect(far.events).toEqual(plan.events);
  byHand(plan, Math.random);
  expect(plan).toEqual(before);
});

test("the same attack twice is never the same to the instant, and keeps its order", () => {
  const plan = madeUpPlan({ C1: 5 }, 1);
  let step = 0;
  const numbers = [0.1, 0.8, 0.3, 0.6, 0.9];
  const random = () => numbers[step++ % numbers.length]!;
  const [one, two] = [byHand(plan, random), byHand(plan, random)];
  expect(one.events).not.toEqual(two.events);
  for (const { events } of [one, two]) expect(events[1]!.t).toBeGreaterThanOrEqual(events[0]!.t);
});

test("an attack played by hand and then aimed has every drop on open ground", () => {
  const yard = kitYard(3);
  const obstacles = dropObstaclesOf(yard, {}, [], "outpost");
  for (let turn = 0; turn < 60; turn++) {
    const at = { x: Math.round(300 * Math.cos(turn)), y: Math.round(300 * Math.sin(turn)) };
    const { events } = aimPlan(byHand(madeUpPlan({ C1: 5 }, 1, at), Math.random), yard, {}, "outpost");
    expect(events).toHaveLength(2);
    for (const event of events) {
      if (event.kind === "fling") expect(overlappingBuildings(event, flingZoneSize(event, LEVELS), obstacles)).toEqual([]);
    }
  }
});
