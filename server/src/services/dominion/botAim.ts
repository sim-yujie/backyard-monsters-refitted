import {
  BOMBS, dropObstaclesOf, GRID_CELL, GRID_HEIGHT, GRID_WIDTH, flingZoneSize, overlappingBuildings,
  type CombatBuildingDataMap, type CombatTargetKind, type FlingEvent,
} from "../../game-rules/combat/index.js";
import type { AttackPlan } from "../base/autoAttack/attackPlan.js";
import { LEVELS } from "./yardArmy.js";

/**
 * Carry an attack over to a yard it was not played on, or that has changed: a
 * drop that would land on a building moves straight outwards to open ground,
 * and a damage shot or Goo Jam goes to the nearest standing tower. It needs
 * only what the yard's window shows.
 */

const MOST_X = (GRID_WIDTH / 2 - 1) * GRID_CELL;
const MOST_Y = (GRID_HEIGHT / 2 - 1) * GRID_CELL;
const inside = (x: number, y: number): boolean => Math.abs(x) < MOST_X && Math.abs(y) < MOST_Y;

/** Putty shots land on the attacker's own monsters, and stay with them. */
const aimsAtBuildings = (id: string): boolean => BOMBS.find((bomb) => bomb.id === id)?.resource !== 3;

export const aimPlan = (
  plan: AttackPlan, yard: CombatBuildingDataMap, health: Readonly<Record<string, number>>, kind: CombatTargetKind,
): AttackPlan => {
  const obstacles = dropObstaclesOf(yard, health, [], kind);
  const standing = obstacles.filter(({ alive, kind: type }) => alive && type !== "trap" && type !== "decoration");
  const towers = standing.filter(({ tower }) => tower);
  const near = (x: number, y: number) => {
    const from = towers.length ? towers : standing;
    return from.reduce<(typeof from)[number] | undefined>((best, one) =>
      !best || Math.hypot(one.x - x, one.y - y) < Math.hypot(best.x - x, best.y - y) ? one : best, undefined);
  };
  const events = plan.events.flatMap((event): FlingEvent[] => {
    if (event.kind === "bomb" && aimsAtBuildings(event.id)) {
      const target = near(event.x, event.y);
      return target ? [{ ...event, x: target.x, y: target.y }] : [];
    }
    if (event.kind !== "fling") return [event];
    const size = flingZoneSize(event, LEVELS);
    const length = Math.hypot(event.x, event.y) || 1;
    const [dx, dy] = length === 1 ? [1, 0] : [event.x / length, event.y / length];
    // Whole pixels are what lands, so whole pixels are what is checked.
    for (let step = 0; ; step++) {
      const spot = { x: Math.round(event.x + dx * step * GRID_CELL), y: Math.round(event.y + dy * step * GRID_CELL) };
      if (step && !inside(spot.x, spot.y)) return [];
      if (!overlappingBuildings(spot, size, obstacles).length) return [{ ...event, ...spot }];
    }
  });
  return { ...plan, events };
};

/**
 * The same attack played by hand once more: nobody drops twice at the same
 * instant on the same spot. `random` gives numbers in [0, 1).
 */
export const byHand = (plan: AttackPlan, random: () => number): AttackPlan => {
  const pace = 0.85 + random() * 0.35;
  let last = 0;
  const events = plan.events.map((event): FlingEvent => {
    last = Math.max(last, Math.round(event.t * pace + random() * 30));
    if (event.kind !== "fling") return { ...event, t: last };
    return { ...event, t: last, x: Math.round(event.x + (random() - 0.5) * 24), y: Math.round(event.y + (random() - 0.5) * 24) };
  });
  return { ...plan, events, tick: Math.max(plan.tick, last) };
};
