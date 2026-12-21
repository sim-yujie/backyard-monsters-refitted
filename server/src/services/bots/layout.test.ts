import { describe, expect, test } from "bun:test";
import { footprintOf } from "../../game-data/buildingFootprints.js";
import { TOWER_STATS } from "../../game-rules/combat/combatStatsData.js";
import type { BuildingDataMap } from "../../types/BuildingData.js";
import { nextBuildingId, placementProblem } from "../yard/build.js";
import { MAX_EXPANSIONS, rectOf, withinBounds, yardSize } from "../yardplanner/layoutGeometry.js";
import { checkNodePlacement } from "../yardplanner/validateLayout.js";
import { TOWN_HALL_TYPE } from "../yardplanner/costs.js";
import {
  botWallPlan,
  DECORATED_SHARE,
  DECORATION_TYPES,
  expansionFor,
  GRID,
  layoutBotYard,
  MAX_DECORATIONS,
  TRAP_TYPES,
  WALL_TYPE,
  type BotLayout,
  type PlacedSpot,
} from "./layout.js";
import { PERSONAS, targetInBand, wallTargets, yardAtPoints, type Persona, type ProgressionYard } from "./progression.js";
import { yardStyleOf } from "./yardStyle.js";

/** The bot yard layout (issues #238, #250, #252; `docs/design/bot-neighbours.md` §4.2 step 2). */

interface Laid {
  seed: number;
  yard: ProgressionYard;
  layout: BotLayout;
}

const laidOut = (seed: number, persona: Persona, level: number, fraction = 0.5): Laid => {
  const yard = yardAtPoints(seed, persona, targetInBand(level, fraction));
  const entries = yard.buildings.map((building) => ({
    t: building.t,
    level: yard.builtAtLevel[building.id]!,
    hall: yard.builtAtHall[building.id]!,
  }));
  return { seed, yard, layout: layoutBotYard(seed, persona, entries, yard.level) };
};

/** One yard per level 1-40 and persona, laid out once and shared by the tests that read it. */
let matrixYards: Laid[] | undefined;
const matrix = (): Laid[] => {
  matrixYards ??= Array.from({ length: 40 }, (_, at) => at + 1).flatMap((level) =>
    PERSONAS.map((persona, index) => laidOut(level * 7919 + index * 104729, persona, level, (index + 0.5) / 3))
  );
  return matrixYards;
};

const HARVESTERS = new Set([1, 2, 3, 4]);
const TOWERS = new Set([20, 21, 23, 25, 115, 118]);
const SILO = 6;

/**
 * The server's own rules, as a player building the yard one piece at a time
 * would meet them, in id order: each building and decoration takes the id the
 * server would give it (`nextBuildingId`) and passes the build route's
 * placement gate (`placementProblem`) on the plot the yard had then, and the
 * whole yard passes the Yard Planner's Apply check (`checkNodePlacement`).
 * The plot is the level's, or the one a cramped bot bought early and kept.
 */
const expectBuildable = ({ seed, yard, layout }: Laid) => {
  expect(layout.buildings.map((spot) => spot.t)).toEqual(yard.buildings.map((building) => building.t));
  const builtAt = new Map(layout.buildings.map((spot, index) => [spot.id, yard.builtAtLevel[yard.buildings[index]!.id]!]));
  const inOrder = [...layout.buildings, ...layout.decorations].sort((a, b) => a.id - b.id);
  const buildingdata: BuildingDataMap = {};
  let level = 1;
  let bought = 0;
  for (const spot of inOrder) {
    // A decoration goes up at the level of the building before it.
    level = builtAt.get(spot.id) ?? level;
    let plot = Math.max(expansionFor(seed, level), bought);
    while (!withinBounds(rectOf(spot.t, spot.X, spot.Y), plot)) plot++;
    bought = Math.max(bought, plot === expansionFor(seed, level) ? 0 : plot);
    expect(plot).toBeLessThanOrEqual(layout.expansion);
    expect(Number.isInteger(spot.X) && Number.isInteger(spot.Y)).toBe(true);
    expect(Math.abs(spot.X % GRID)).toBe(0);
    expect(Math.abs(spot.Y % GRID)).toBe(0);
    const save = { buildingdata, storedata: { ENL: { q: plot } } };
    expect(spot.id).toBe(nextBuildingId(save));
    const problem = placementProblem(save, { type: spot.t, x: spot.X, y: spot.Y });
    expect({ id: spot.id, problem }).toEqual({ id: spot.id, problem: null });
    buildingdata[String(spot.id)] = { id: spot.id, t: spot.t, X: spot.X, Y: spot.Y } as never;
  }

  const nodes = [...layout.buildings, ...layout.decorations].map((spot) => ({
    id: spot.id,
    t: spot.t,
    x: spot.X,
    y: spot.Y,
  }));
  expect(() => checkNodePlacement(nodes, layout.expansion)).not.toThrow();
};

describe("layoutBotYard", () => {
  test(
    "every level 1-40, each persona: legal on the plot of the day, Apply accepts the yard",
    () => {
      for (const laid of matrix()) expectBuildable(laid);
    },
    { timeout: 60_000 }
  );

  test(
    "40 seeds grown to level 40 are legal at every step on the way",
    () => {
      for (let seed = 0; seed < 40; seed++) {
        expectBuildable(laidOut(seed * 15485863 + 11, PERSONAS[seed % PERSONAS.length]!, 40, 0.9));
      }
    },
    { timeout: 60_000 }
  );

  test(
    "a yard too broken up for its next Housing buys its next expansion early, and stays legal",
    () => {
      // This seed's second Housing finds no room on the plot of its level (found by a 400-yard search).
      const laid = laidOut(233232, "economy", 18, 0.5);
      const early = laid.layout.buildings.find((spot, index) => {
        const level = laid.yard.builtAtLevel[laid.yard.buildings[index]!.id]!;
        return !withinBounds(rectOf(spot.t, spot.X, spot.Y), expansionFor(233232, level));
      });
      expect(early?.t).toBe(15);
      expectBuildable(laid);
    },
    { timeout: 30_000 }
  );

  test(
    "growth never moves a building or a decoration",
    () => {
      const levels = [3, 8, 14, 20, 27, 33, 38, 40];
      for (let seed = 0; seed < 8; seed++) {
        const persona = PERSONAS[seed % PERSONAS.length]!;
        const yards = levels.map((level) => laidOut(seed + 500, persona, level).layout);
        for (let i = 1; i < yards.length; i++) {
          const before = yards[i - 1]!;
          const after = yards[i]!;
          expect(after.expansion).toBeGreaterThanOrEqual(before.expansion);
          expect(after.expansion).toBeGreaterThanOrEqual(expansionFor(seed + 500, levels[i]!));
          expect(after.buildings.slice(0, before.buildings.length)).toEqual(before.buildings);
          expect(after.decorations.slice(0, before.decorations.length)).toEqual(before.decorations);
        }
      }
    },
    { timeout: 30_000 }
  );

  test(
    "the same seed and buildings give the same layout",
    () => {
      expect(laidOut(31337, "economy", 33).layout).toEqual(laidOut(31337, "economy", 33).layout);
    },
    { timeout: 30_000 }
  );

  test(
    "spots use the whole 5-unit grid, not only multiples of 10",
    () => {
      const spots = [...laidOut(77, "army", 35).layout.buildings];
      expect(spots.some((spot) => Math.abs(spot.X % 10) === 5)).toBe(true);
      expect(spots.some((spot) => Math.abs(spot.Y % 10) === 5)).toBe(true);
    },
    { timeout: 30_000 }
  );

  test(
    "two seeds of one level do not share a layout",
    () => {
      const a = laidOut(1, "towers", 30).layout.buildings.slice(0, 20);
      const b = laidOut(2, "towers", 30).layout.buildings.slice(0, 20);
      expect(a).not.toEqual(b);
    },
    { timeout: 30_000 }
  );

  test(
    "zones: the Town Hall in the middle, storage inside, harvesters further out, towers spread, walls in runs",
    () => {
      for (let seed = 0; seed < 10; seed++) {
        const { layout } = laidOut(seed * 92821 + 7, PERSONAS[seed % PERSONAS.length]!, 40, 0.5);
        const centre = (spot: PlacedSpot) => {
          const { w, h } = footprintOf(spot.t);
          return { x: spot.X + w / 2, y: spot.Y + h / 2 };
        };
        const hall = centre(layout.buildings.find((spot) => spot.t === TOWN_HALL_TYPE)!);
        expect(Math.abs(hall.x)).toBeLessThanOrEqual(50);
        expect(Math.abs(hall.y)).toBeLessThanOrEqual(50);

        const median = (types: ReadonlySet<number>) => {
          const out = layout.buildings
            .filter((spot) => types.has(spot.t))
            .map((spot) => {
              const at = centre(spot);
              return Math.hypot(at.x - hall.x, at.y - hall.y);
            })
            .sort((a, b) => a - b);
          return out[Math.floor(out.length / 2)]!;
        };
        // A whole-yard ring keeps the base tight, so the harvesters sit only a little further out.
        expect(median(HARVESTERS)).toBeGreaterThan(median(new Set([SILO])) + 120);

        const towers = layout.buildings.filter((spot) => TOWERS.has(spot.t)).map(centre);
        const spacing =
          towers.reduce((sum, tower) => {
            let nearest = Number.POSITIVE_INFINITY;
            for (const other of towers) if (other !== tower) nearest = Math.min(nearest, Math.hypot(other.x - tower.x, other.y - tower.y));
            return sum + nearest;
          }, 0) / towers.length;
        // Spread out, though a compact base keeps them closer than a tower and a half apart.
        expect(spacing).toBeGreaterThan(90);

        const walls = layout.buildings.filter((spot) => spot.t === WALL_TYPE);
        const at = new Set(walls.map((spot) => `${spot.X},${spot.Y}`));
        const joined = walls.filter((spot) =>
          [
            [20, 0],
            [-20, 0],
            [0, 20],
            [0, -20],
          ].some(([dx, dy]) => at.has(`${spot.X + dx!},${spot.Y + dy!}`))
        ).length;
        // No wall stands alone.
        expect(joined).toBe(walls.length);

        // Traps sit in a hallway, between the harvesters and silos or near a tower, never out on their own.
        const resources = layout.buildings.filter((spot) => HARVESTERS.has(spot.t) || spot.t === SILO).map(centre);
        for (const trap of layout.buildings.filter((spot) => TRAP_TYPES.has(spot.t))) {
          const c = centre(trap);
          const nearest = Math.min(...[...towers, ...resources].map((one) => Math.hypot(one.x - c.x, one.y - c.y)));
          const nearestWall = Math.min(...walls.map((wall) => Math.hypot(wall.X - trap.X, wall.Y - trap.Y)));
          expect(Math.min(nearest, nearestWall)).toBeLessThan(160);
        }
      }
    },
    { timeout: 30_000 }
  );

  test(
    "decorations are rare: at most one, on a few bots, from the list, numbered among the buildings",
    () => {
      const seeds = 200;
      let decorated = 0;
      for (let seed = 0; seed < seeds; seed++) {
        const { layout } = laidOut(seed, PERSONAS[seed % PERSONAS.length]!, 30, 0.5);
        expect(layout.decorations.length).toBeLessThanOrEqual(MAX_DECORATIONS);
        if (layout.decorations.length === 0) continue;
        decorated++;
        const top = Math.max(...layout.buildings.map((spot) => spot.id));
        expect(layout.decorations[0]!.id).toBeLessThan(top);
        layout.decorations.forEach((spot) => {
          expect(DECORATION_TYPES).toContain(spot.t);
          expect(footprintOf(spot.t).decoration).toBe(true);
          expect(withinBounds(rectOf(spot.t, spot.X, spot.Y), layout.expansion)).toBe(true);
        });
      }
      expect(MAX_DECORATIONS).toBe(1);
      expect(decorated).toBeGreaterThan(0);
      expect(decorated / seeds).toBeLessThan(DECORATED_SHARE + 0.07);
      expect(laidOut(3, "army", 2).layout.decorations).toEqual([]);
    },
    { timeout: 60_000 }
  );
});

/** Whether a footprint can be reached from the plot's edge without crossing a wall or a trap. */
const reachFromEdge = (blocks: readonly PlacedSpot[], expansion: number) => {
  const [width, height] = yardSize(expansion);
  const cols = width / GRID + 2;
  const rows = height / GRID + 2;
  const ox = -width / 2 - GRID;
  const oy = -height / 2 - GRID;
  const blocked = new Uint8Array(cols * rows);
  for (const block of blocks) {
    const { w, h } = footprintOf(block.t);
    for (let y = block.Y; y < block.Y + h; y += GRID) {
      for (let x = block.X; x < block.X + w; x += GRID) blocked[((y - oy) / GRID) * cols + (x - ox) / GRID] = 1;
    }
  }
  const seen = new Uint8Array(cols * rows);
  const queue = [0];
  seen[0] = 1;
  while (queue.length > 0) {
    const at = queue.pop()!;
    const c = at % cols;
    const r = (at - c) / cols;
    for (const [dc, dr] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const) {
      const nc = c + dc;
      const nr = r + dr;
      if (nc < 0 || nr < 0 || nc >= cols || nr >= rows) continue;
      const next = nr * cols + nc;
      if (seen[next] || blocked[next]) continue;
      seen[next] = 1;
      queue.push(next);
    }
  }
  // Walls and traps are fixed. Flood the plot once, then check the same
  // inclusive one-cell margin around each target against the reachable cells.
  return (target: PlacedSpot): boolean => {
    const { w, h } = footprintOf(target.t);
    const c0 = (target.X - ox) / GRID - 1;
    const c1 = (target.X + w - ox) / GRID;
    const r0 = (target.Y - oy) / GRID - 1;
    const r1 = (target.Y + h - oy) / GRID;
    for (let r = Math.max(0, r0); r <= Math.min(rows - 1, r1); r++) {
      for (let c = Math.max(0, c0); c <= Math.min(cols - 1, c1); c++) {
        if (seen[r * cols + c]) return true;
      }
    }
    return false;
  };
};

/** The Base Defense Guide's rules, measured (issue #250). */
describe("layoutBotYard follows the Base Defense Guide", () => {
  const RESOURCES = new Set([...HARVESTERS, SILO, TOWN_HALL_TYPE]);

  test(
    "levels 10-40: towers' ranges cover the Town Hall, silos and harvesters",
    () => {
      let covered = 0;
      let all = 0;
      let thin = 0;
      for (let level = 10; level <= 40; level++) {
        for (let index = 0; index < 3; index++) {
          const { yard, layout } = matrix()[(level - 1) * PERSONAS.length + index]!;
          const towers = layout.buildings.flatMap((spot, at) => {
            const range = TOWER_STATS[spot.t]?.[yard.buildings[at]!.l - 1]?.range;
            if (!TOWERS.has(spot.t) || range === undefined) return [];
            const { w, h } = footprintOf(spot.t);
            return [{ x: spot.X + w / 2, y: spot.Y + h / 2, range }];
          });
          let mine = 0;
          let yours = 0;
          for (const spot of layout.buildings.filter((one) => RESOURCES.has(one.t))) {
            const { w, h } = footprintOf(spot.t);
            const x = spot.X + w / 2;
            const y = spot.Y + h / 2;
            yours++;
            if (towers.some((tower) => Math.hypot(tower.x - x, tower.y - y) <= tower.range)) mine++;
          }
          // Every yard with towers has most of its resource buildings in range: 70% or more in all but about
          // one yard in 350 (a sweep of 347 yards, 2026-10-23), and never under 60%.
          if (towers.length > 0) expect({ level, index, most: mine / yours >= 0.6 }).toEqual({ level, index, most: true });
          if (towers.length > 0 && mine / yours < 0.7) thin++;
          covered += mine;
          all += yours;
        }
      }
      expect(covered / all).toBeGreaterThan(0.95);
      expect(thin).toBeLessThanOrEqual(1);
    },
    { timeout: 60_000 }
  );

  test(
    "Town Hall 4 and up: the Town Hall and its silos are walled in",
    () => {
      for (let level = 25; level <= 40; level++) {
        for (let index = 0; index < 3; index++) {
          const { seed, yard, layout } = matrix()[(level - 1) * PERSONAS.length + index]!;
          if (yard.townHall < 4) continue;
          const blocks = layout.buildings.filter((spot) => spot.t === WALL_TYPE || TRAP_TYPES.has(spot.t));
          const reachable = reachFromEdge(blocks, layout.expansion);
          const hall = layout.buildings.find((spot) => spot.t === TOWN_HALL_TYPE)!;
          expect({ level, index, hall: reachable(hall) }).toEqual({ level, index, hall: false });
          // A core-walled yard's fifth and sixth silos stand inside its tower ring, which has gaps; a
          // whole-yard-walled one's inside its ring round the grid, once that is closed.
          const silos = layout.buildings.filter((spot) => spot.t === SILO);
          const walls = new Set(layout.buildings.filter((spot) => spot.t === WALL_TYPE).map((spot) => `${spot.X},${spot.Y}`));
          const ring = botWallPlan(seed).filter((cell) => cell.enclosure);
          const closed = ring.length > 0 && ring.every((cell) => walls.has(`${cell.x},${cell.y}`));
          for (const silo of closed ? silos : silos.slice(0, 4)) {
            expect({ level, index, silo: reachable(silo) }).toEqual({ level, index, silo: false });
          }
        }
      }
    },
    { timeout: 60_000 }
  );

  test(
    "whole yard walled: once its ring is closed (by level 40), at least 90% of the key buildings are inside",
    () => {
      let inside = 0;
      let all = 0;
      let closedYards = 0;
      for (let level = 30; level <= 40; level++) {
        for (let seed = 0; seed < (level === 40 ? 30 : 12); seed++) {
          const at = level * 7727 + seed * 104729 + 3;
          // A core-walled yard leaves its towers and harvesters out in the open (`yardStyle.ts`).
          if (yardStyleOf(at).walls !== "full") continue;
          const { layout } = laidOut(at, PERSONAS[seed % PERSONAS.length]!, level, 0.5);
          const walls = new Set(layout.buildings.filter((spot) => spot.t === WALL_TYPE).map((spot) => `${spot.X},${spot.Y}`));
          const ring = botWallPlan(at).filter((cell) => cell.enclosure);
          const closed = ring.length > 0 && ring.every((cell) => walls.has(`${cell.x},${cell.y}`));
          // The ring closes at Town Hall 7, level 37-40 or so; every one is closed at level 40.
          if (level === 40) expect({ level, seed, closed }).toEqual({ level, seed, closed: true });
          if (!closed) continue;
          closedYards++;
          const blocks = layout.buildings.filter((spot) => spot.t === WALL_TYPE || TRAP_TYPES.has(spot.t));
          const reachable = reachFromEdge(blocks, layout.expansion);
          const key = layout.buildings.filter(
            (spot) => spot.t === TOWN_HALL_TYPE || spot.t === SILO || TOWERS.has(spot.t) || HARVESTERS.has(spot.t)
          );
          for (const building of key) {
            all++;
            if (!reachable(building)) inside++;
          }
        }
      }
      expect(closedYards).toBeGreaterThan(10);
      expect(inside / all).toBeGreaterThanOrEqual(0.9);
    },
    { timeout: 120_000 }
  );
});

/** A planned cell's 20 x 20 box, grown by `by` on every side. */
const cellBox = (cell: { x: number; y: number }, by = 0) => ({ x: cell.x - by, y: cell.y - by, w: 20 + 2 * by, h: 20 + 2 * by });

/** Whether two boxes overlap (`touch`: or share an edge). */
const meets = (
  a: { x: number; y: number; w: number; h: number },
  b: { x: number; y: number; w: number; h: number },
  touch = false
): boolean =>
  touch
    ? a.x <= b.x + b.w && a.x + a.w >= b.x && a.y <= b.y + b.h && a.y + a.h >= b.y
    : a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

/** Wall run ends: a wall with a wall behind it along a line and nothing ahead of it or beside it. */
const runEnds = (layout: BotLayout): number => {
  const walls = new Set(layout.buildings.filter((spot) => spot.t === WALL_TYPE).map((spot) => `${spot.X},${spot.Y}`));
  const traps = new Set(layout.buildings.filter((spot) => TRAP_TYPES.has(spot.t)).map((spot) => `${spot.X},${spot.Y}`));
  let ends = 0;
  for (const key of walls) {
    const [x, y] = key.split(",").map(Number) as [number, number];
    for (const [dx, dy] of [
      [20, 0],
      [-20, 0],
      [0, 20],
      [0, -20],
    ] as const) {
      const behind = walls.has(`${x - dx},${y - dy}`);
      const ahead = walls.has(`${x + dx},${y + dy}`) || traps.has(`${x + dx},${y + dy}`);
      const beside = walls.has(`${x + dy},${y + dx}`) || walls.has(`${x - dy},${y - dx}`);
      if (behind && !ahead && !beside) ends++;
    }
  }
  return ends;
};

/** Walls that close properly and stand clear (issue #252). */
describe("layoutBotYard keeps its walls tidy", () => {
  test(
    "levels 1-40: every wall is on the plan and joins another (no Eye-ra bait), hallways hold traps only",
    () => {
      for (const { seed, layout } of matrix()) {
        const plan = new Map(botWallPlan(seed).map((cell) => [`${cell.x},${cell.y}`, cell]));
        const walls = layout.buildings.filter((spot) => spot.t === WALL_TYPE);
        const at = new Set(walls.map((spot) => `${spot.X},${spot.Y}`));
        let alone = 0;
        const newest = walls.reduce((last, wall) => (wall.id > last ? wall.id : last), 0);
        for (const wall of walls) {
          expect({ seed, wall, hallway: plan.get(`${wall.X},${wall.Y}`)?.opening }).toEqual({ seed, wall, hallway: false });
          const joined = [
            [20, 0],
            [-20, 0],
            [0, 20],
            [0, -20],
          ].some(([dx, dy]) => {
            // A hallway is part of its wall line, trapped or not yet.
            const key = `${wall.X + dx!},${wall.Y + dy!}`;
            return at.has(key) || plan.get(key)?.opening === true;
          });
          // The newest wall may be the first of a ring's run, the rest of which is still to come.
          if (!joined && wall.id !== newest) alone++;
        }
        expect({ seed, alone }).toEqual({ seed, alone: 0 });
        for (const trap of layout.buildings.filter((spot) => TRAP_TYPES.has(spot.t))) {
          const onWallCell = plan.get(`${trap.X},${trap.Y}`)?.opening === false;
          expect({ seed, trap, onWallCell }).toEqual({ seed, trap, onWallCell: false });
        }
      }
    },
    { timeout: 60_000 }
  );

  test(
    "levels 1-40: nothing stands in a wall line or plugs a hallway; only a big building backs onto a wall",
    () => {
      for (const { seed, layout } of matrix()) {
        const plan = botWallPlan(seed);
        const hallways = plan.filter((cell) => cell.opening);
        for (const spot of [...layout.buildings, ...layout.decorations]) {
          if (spot.t === WALL_TYPE || TRAP_TYPES.has(spot.t)) continue;
          const { w, h } = footprintOf(spot.t);
          const box = { x: spot.X, y: spot.Y, w, h };
          const inLine = plan.some((cell) => meets(box, cellBox(cell)));
          // A hallway's walkway, 10 either side, is the way in.
          const plugs = hallways.some((cell) => meets(box, cellBox(cell, 10)));
          // Any building may stand hard against a whole-yard ring: its inside is tight.
          const touches = w < 100 && plan.some((cell) => !cell.enclosure && meets(box, cellBox(cell), true));
          expect({ seed, spot, inLine, plugs, touches }).toEqual({ seed, spot, inLine: false, plugs: false, touches: false });
        }
      }
    },
    { timeout: 60_000 }
  );

  test(
    "levels 1-40: walls close one compartment at a time, at most one being built",
    () => {
      for (const { seed, layout } of matrix()) {
        // An open compartment shows two run ends; a side of the ring doubling the core shows none.
        expect({ seed, ends: runEnds(layout) <= 2 }).toEqual({ seed, ends: true });
      }
    },
    { timeout: 60_000 }
  );

  test(
    "Town Hall 3 and up: the core is closed all round by its walls and trapped hallways",
    () => {
      let closed = 0;
      let all = 0;
      for (const { seed, yard, layout } of matrix()) {
        if (yard.townHall < 3) continue;
        const walls = new Set(layout.buildings.filter((spot) => spot.t === WALL_TYPE).map((spot) => `${spot.X},${spot.Y}`));
        const traps = new Set(layout.buildings.filter((spot) => TRAP_TYPES.has(spot.t)).map((spot) => `${spot.X},${spot.Y}`));
        const core = botWallPlan(seed).filter((cell) => cell.core);
        expect(core.filter((cell) => cell.opening).length).toBe(4);
        const shut = core.every((cell) => (cell.opening ? traps : walls).has(`${cell.x},${cell.y}`));
        // A Town Hall just upgraded may still be walling (walls come late in its plan); once the yard has the
        // walls Town Hall 3 stands, the core is shut.
        if (walls.size < wallTargets(seed)[3]!) continue;
        expect({ seed, shut }).toEqual({ seed, shut: true });
        all++;
        if (shut) closed++;
      }
      expect(all).toBeGreaterThan(20);
      expect(closed).toBe(all);
    },
    { timeout: 60_000 }
  );
});

/**
 * How compact a yard is: its footprint area over its bounding box's, and the
 * mean gap from each building (walls and traps aside) to its nearest
 * neighbour, a wall included, counted to 200 at most.
 */
const compactness = (layout: BotLayout): { density: number; gap: number } => {
  const all = layout.buildings.map((spot) => ({ ...spot, ...footprintOf(spot.t) }));
  let x0 = Number.POSITIVE_INFINITY;
  let y0 = Number.POSITIVE_INFINITY;
  let x1 = Number.NEGATIVE_INFINITY;
  let y1 = Number.NEGATIVE_INFINITY;
  let area = 0;
  for (const one of all) {
    x0 = Math.min(x0, one.X);
    y0 = Math.min(y0, one.Y);
    x1 = Math.max(x1, one.X + one.w);
    y1 = Math.max(y1, one.Y + one.h);
    area += one.w * one.h;
  }
  const solid = all.filter((one) => !TRAP_TYPES.has(one.t));
  const big = solid.filter((one) => one.t !== WALL_TYPE);
  let gaps = 0;
  for (const one of big) {
    let nearest = 200;
    for (const other of solid) {
      if (other === one) continue;
      const gapX = Math.max(other.X - (one.X + one.w), one.X - (other.X + other.w), 0);
      const gapY = Math.max(other.Y - (one.Y + one.h), one.Y - (other.Y + other.h), 0);
      nearest = Math.min(nearest, Math.hypot(gapX, gapY));
    }
    gaps += nearest;
  }
  return { density: area / ((x1 - x0) * (y1 - y0)), gap: big.length === 0 ? 0 : gaps / big.length };
};

/** Real players build tight (owner review, issue #252). */
describe("layoutBotYard packs the base in", () => {
  test(
    "levels 11-40: buildings stand close together and the base fills its bounding box",
    () => {
      const bands = [
        // Before #252's packing: 0.29 and 17.6, 0.33 and 13.8, 0.43 and 7.5. A core-walled yard's tower ring
        // keeps its inside for towers to come, so levels 11-20 read a little looser (`yardStyle.ts`).
        // Levels 11-20's mean gap over a sweep of 120 yards is 10.05-10.1 (2026-10-23), so 10 was a coin flip.
        // Early Town Halls build closer in (`EARLY_SQUEEZE`, owner review 2026-10-23): this matrix's levels
        // 11-20 went from 0.36 and 7.95 to 0.40 and 3.8.
        { from: 11, to: 20, density: 0.37, gap: 6 },
        { from: 21, to: 30, density: 0.35, gap: 8 },
        { from: 31, to: 40, density: 0.41, gap: 5.5 },
      ];
      for (const band of bands) {
        const yards = matrix().filter(({ yard }) => yard.level >= band.from && yard.level <= band.to);
        const measured = yards.map(({ layout }) => compactness(layout));
        const density = measured.reduce((sum, one) => sum + one.density, 0) / measured.length;
        const gap = measured.reduce((sum, one) => sum + one.gap, 0) / measured.length;
        expect({ band: band.from, dense: density > band.density, close: gap < band.gap }).toEqual({
          band: band.from,
          dense: true,
          close: true,
        });
      }
    },
    { timeout: 60_000 }
  );

  test(
    "levels 15-20: the buildings cluster round the Town Hall, as a new player builds (owner review 2026-10-23)",
    () => {
      const distances = matrix()
        .filter(({ yard }) => yard.level >= 15 && yard.level <= 20)
        .map(({ layout }) => {
          const hall = layout.buildings.find((spot) => spot.t === TOWN_HALL_TYPE)!;
          const spots = layout.buildings.filter(
            (spot) => spot !== hall && spot.t !== WALL_TYPE && !TRAP_TYPES.has(spot.t)
          );
          const sum = spots.reduce((total, spot) => {
            const { w, h } = footprintOf(spot.t);
            return total + Math.hypot(spot.X + w / 2 - (hall.X + 65), spot.Y + h / 2 - (hall.Y + 65));
          }, 0);
          return sum / spots.length;
        });
      // Mean distance from the Town Hall's centre: 331 on average and up to 398 before, 291 and 321 after.
      expect(distances.reduce((sum, one) => sum + one, 0) / distances.length).toBeLessThan(310);
      expect(Math.max(...distances)).toBeLessThan(350);
    },
    { timeout: 60_000 }
  );
});

describe("expansionFor", () => {
  test("none at the start, all six by level 40, never fewer as the level grows", () => {
    for (let seed = 0; seed < 200; seed++) {
      expect(expansionFor(seed, 1)).toBe(0);
      expect(expansionFor(seed, 40)).toBe(MAX_EXPANSIONS);
      for (let level = 2; level <= 40; level++) {
        expect(expansionFor(seed, level)).toBeGreaterThanOrEqual(expansionFor(seed, level - 1));
      }
    }
  });

  test("seeds differ in when they buy", () => {
    const at23 = new Set(Array.from({ length: 50 }, (_, seed) => expansionFor(seed, 23)));
    expect(at23.size).toBeGreaterThan(1);
  });
});
