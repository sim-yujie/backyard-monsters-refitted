import type { FlingEvent } from "../game-rules/combat/index.js";
import type { AttackPlan } from "../services/base/autoAttack/attackPlan.js";
import type { StudiedAttack } from "../services/dominion/botBook.js";
import { campTarget, type BotTarget } from "../services/dominion/botTargets.js";

/** Attacks made up for the Monster Dominion tests. Players' real ones never go into the repository. */

export const madeUpPlan = (monsters: Record<string, number>, champion?: number, at = { x: 1_000, y: 0 }): AttackPlan => {
  const events: FlingEvent[] = [];
  if (Object.keys(monsters).length) events.push({ kind: "fling", t: 0, r: 0, monsters, ...at });
  if (champion) events.push({ kind: "fling", t: 40, r: 0, monsters: {}, champion: { t: champion, l: 1 }, ...at });
  return { v: 1, tick: 40, events };
};

export const studied = (target: BotTarget, plan: AttackPlan, result: Partial<StudiedAttack["result"]> = {}): StudiedAttack => ({
  target, plan, result: { damage: 100, win: 1, loot: { r1: 2_000_000, r2: 2_000_000, r3: 2_000_000, r4: 500_000 }, champions: {}, ...result },
});

export const ALL_CAMPS: readonly BotTarget[] = [1, 11, 21, 31].flatMap((wmid) =>
  Array.from({ length: 20 }, (_, index) => campTarget(wmid, 25 + index)));
