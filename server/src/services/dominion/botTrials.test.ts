import { expect, test } from "bun:test";

import { madeUpPlan } from "../../testing/dominionPlans.js";
import { campTarget } from "./botTargets.js";
import { tryAttack } from "./botTrials.js";

test("an attack is tried in Dominion's own battle, and a bigger army does more", async () => {
  const target = campTarget(1, 30);
  const small = await tryAttack(target, madeUpPlan({ C1: 1 }), 7);
  const big = await tryAttack(target, madeUpPlan({ C12: 12 }), 7);
  expect(small!.win).toBe(0);
  expect(big!.damage).toBeGreaterThan(small!.damage);
  expect(big!.loot.r1).toBeGreaterThan(0);
}, 30_000);

test("an attack that is not possible in Dominion has no result", async () => {
  expect(await tryAttack(campTarget(1, 30), madeUpPlan({ C1: 5_000 }), 7)).toBeNull();
  expect(await tryAttack(campTarget(99, 30), madeUpPlan({ C1: 5 }), 7)).toBeNull();
}, 30_000);
