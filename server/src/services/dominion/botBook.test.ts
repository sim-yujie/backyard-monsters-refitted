import { afterEach, expect, test } from "bun:test";

import { madeUpPlan, studied } from "../../testing/dominionPlans.js";
import { attacksFor, botBookSize, setBotBook } from "./botBook.js";
import { campTarget, KIT_TARGETS } from "./botTargets.js";

const CAMP = campTarget(1, 30);
afterEach(() => setBotBook([]));

test("a yard's attacks come best first: same loot for less Goo and less champion health", () => {
  const cheap = studied(CAMP, madeUpPlan({ C1: 5 }));
  const dear = studied(CAMP, madeUpPlan({ C12: 12 }));
  const hurt = studied(CAMP, madeUpPlan({ C1: 5 }, 1), { champions: { 1: 0.9 } });
  setBotBook([dear, hurt, cheap]);
  const plans = attacksFor(CAMP).map(({ plan }) => plan);
  expect(plans[0]).toBe(cheap.plan);
  expect(plans).toHaveLength(3);
  expect(attacksFor(CAMP)[0]!.needs.monsters).toEqual({ C1: 5 });
});

test("attacks that fail are left out, and a long list is cut short but keeps every champion", () => {
  setBotBook([
    studied(CAMP, madeUpPlan({ C1: 1 }), { damage: 12, win: 0 }),
    ...Array.from({ length: 200 }, (_, index) => studied(CAMP, madeUpPlan({ C1: 1 + index }))),
    studied(CAMP, madeUpPlan({ C12: 20 }, 3), { champions: { 3: 0.5 } }),
  ]);
  expect(botBookSize()).toBeLessThanOrEqual(60);
  expect(attacksFor(CAMP).every(({ result }) => result.damage >= 30)).toBe(true);
  expect(attacksFor(CAMP).some(({ needs }) => needs.champions.includes(3))).toBe(true);
});

test("without a book every camp and outpost still has a plain army to attack it with", () => {
  for (const target of [CAMP, campTarget(31, 44), ...KIT_TARGETS] as const) {
    const entries = attacksFor(target);
    expect(entries.length).toBeGreaterThan(0);
    expect(entries.some(({ needs }) => needs.champions.length === 0)).toBe(true);
  }
});
