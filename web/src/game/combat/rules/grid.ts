import { gridCost } from "./stats.js";
import { blocksPathing } from "./yard.js";
import type { Cart, EngineBuilding, EngineYard } from "./yard.js";
import type { Rng } from "./rng.js";

/**
 * The pathing grid: what a yard costs to walk across, and the route through it.
 *
 * The Flash client keeps one 260 x 260 grid of cells, ten yard units to a cell,
 * over the cartesian yard that `buildingdata` is saved in
 * (`client/scripts/com/monsters/pathing/PATHING.as:34-36`, `:84`), so a
 * building's anchor and a creep's position index it with no conversion. Flash
 * hands its waypoints back on screen (`PATHING.ToISO`, `:420`, `:482`), because
 * its creeps walk on screen; the engine keeps them in yard units, the space its
 * creeps are held in. Every cell
 * starts at cost 10 and each building adds its `_gridCost` rectangles on top
 * (`:93-119`), so a creep prefers open ground, skirts the expensive middle of a
 * building, and treats a wall line as a price rather than a barrier. Walls are
 * the only class that also *register* on the grid
 * (`client/scripts/BWALL.as:11-13`), which is what lets a route be cut short at
 * the wall in the way so the creep attacks it instead.
 *
 * A route is found by flooding outwards from the target's footprint and then
 * walking downhill from the creep (`:225-269`, `:303-392`, `:412-493`). The
 * flood is per target, shared by every creep heading there, and thrown away
 * when the costs change under it.
 *
 * ## Fidelity notes
 *
 * 1. **Exact Dijkstra, not the client's time-sliced best-first flood.** The
 *    client expands its frontier inside a wall-clock budget and throttles on a
 *    running `minDepth` (`PATHING.as:303-392`), which lets a cell be admitted
 *    at a depth that is not its cheapest and makes the result depend on how
 *    fast the machine is. That is exactly what `docs/design/server-combat.md`
 *    §3.4 forbids. The engine runs an exact shortest-path flood with the same
 *    cost model, stopping as soon as the creep's own cell is settled, which is
 *    the same early exit `CheckStartReached` makes (`:394-410`), though only
 *    once that cell's neighbours are priced, so a flood resumed for the next
 *    creep carries on exactly as an unbroken one would and a route never
 *    depends on which creep asked first. Routes through open ground are
 *    identical; a route through a dense cost field can be
 *    cheaper here than the one Flash drew.
 * 2. **One flood cache, invalidated where the costs changed.** A building's
 *    death makes the client call `ResetCosts`, which restamps the grid and
 *    drops every flood (`:140-168`, `:535-561`; `BFOUNDATION.as:2010-2011`).
 *    The engine's {@link PathGrid.removeBuilding} subtracts that building's
 *    rectangles, bumps `version`, and discards every flood that had priced a
 *    changed cell. A flood that never gave one a depth never read its cost,
 *    so it is exactly the flood a fresh start would grow, and is kept: the
 *    routes are the ones dropping every flood gives, with fewer floods. The
 *    subtraction is exact rather than a restamp because no `_gridCost`
 *    rectangle in the table is negative, so the `cost < 2` floor at `:104-105`
 *    never fires and adding then subtracting is a round trip; `grid.test.ts`
 *    asserts the table has no negative cost.
 * 3. **No time slicing and no pending queue.** The client answers a path
 *    request over many frames and calls back when it is ready, so a creep walks
 *    on stale waypoints in the meantime. The engine answers within the tick.
 *    A creep therefore turns a few ticks earlier than in Flash.
 * 4. **The trailing duplicate waypoint is kept.** `PATHING.Path` never resets
 *    `foundLowerDepth`, so the last pass of its descent pushes the final cell a
 *    second time with a fresh jiggle (`:478-482`). It is reproduced, because it
 *    consumes two draws from the battle's random stream and dropping it would
 *    shift every draw after it.
 */

/** Cells across and down; the grid covers 2,600 x 2,600 cartesian units. */
export const GRID_WIDTH = 260;
export const GRID_HEIGHT = 260;

/** Cartesian units to a cell (`PATHING.Cost` scales every rectangle by 0.1). */
export const GRID_CELL = 10;

/** What an empty cell costs to enter (`PATHING.Setup`, `PATHING.as:84`). */
export const GRID_BASE_COST = 10;

/** The floor `PATHING.Cost` clamps a cell to (`:104-105`). */
export const GRID_MIN_COST = 2;

/** Diagonal steps cost half again as much (`:360-362`). */
export const GRID_DIAGONAL_MULTIPLIER = 1.5;

/** What a registered building costs a flood that ignores walls (`:355-357`). */
export const GRID_IGNORE_WALLS_COST = 20;

/** Below this depth the descent scatters sideways (`:453`). */
export const SCATTER_DEPTH = 20;

/** How often it does (`:454`). */
export const SCATTER_CHANCE = 0.6;

/** How far to either side it looks, diagonals only (`:456-460`). */
export const SCATTER_SPREAD = 3;

/** How far a waypoint is nudged off the cell centre (`PATHING.Jiggle`, `:496`). */
export const JIGGLE_SPREAD = 0.4;

const CELL_COUNT = GRID_WIDTH * GRID_HEIGHT;

/** The four diagonal steps, in the order their bits run. */
const DIAGONALS: readonly (readonly [number, number])[] = [
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
];

/** A corner's diagonal cuts are worked out (`PathGrid` `diagonalCuts`). */
const DIAGONAL_KNOWN = 16;

/** The bit of one diagonal step in a corner's diagonal cuts. */
const diagonalBit = (stepX: number, stepY: number): number =>
  1 << ((stepX < 0 ? 2 : 0) + (stepY < 0 ? 1 : 0));

/**
 * A cell's eight neighbours in the flood's scan order (x from -1 to 1, then
 * y), with, for a diagonal one, the {@link diagonalBit} of the step back from
 * it to the cell, and 0 for a straight one.
 */
const NEIGHBOUR_X = new Int8Array([-1, -1, -1, 0, 0, 1, 1, 1]);
const NEIGHBOUR_Y = new Int8Array([-1, 0, 1, -1, 1, -1, 0, 1]);
const NEIGHBOUR_BACK_BIT = Uint8Array.from(NEIGHBOUR_X, (offsetX, at) => {
  const offsetY = NEIGHBOUR_Y[at] as number;
  return offsetX !== 0 && offsetY !== 0 ? diagonalBit(-offsetX, -offsetY) : 0;
});
const NEIGHBOURS = NEIGHBOUR_X.length;

/** Cartesian units to a cell coordinate (`PATHING.GlobalLocal`, `:653-661`). */
const toCellAxis = (value: number, extent: number): number =>
  Math.trunc(value * 0.1 + (extent >> 1));

/** A cell coordinate back to cartesian (`PATHING.LocalGlobal`, `:663-669`). */
const toCartAxis = (cell: number, extent: number): number => (cell - (extent >> 1)) * GRID_CELL;

/**
 * The first grid cell a building's footprint holds along one axis, from its
 * anchor `value` (owner, 9 Dec 2026, `BattleOptions.footprintCells`).
 *
 * A creep stands on the corner of the cell it walks through, its low corner
 * ({@link cellCorner}, Flash's `LocalGlobal`), so a cell is the building's
 * when that corner lies in the footprint: the first is the anchor's cell
 * rounded up. On Flash's 10-unit lattice that is the cell the anchor falls in,
 * exactly as `PATHING.GlobalLocal` truncates it. Off it, an anchor ending in 5
 * took the cell half a cell up-left of the footprint, so the cell past the
 * footprint's far edge, half under the building, counted as open ground: a
 * creep walked along, and stopped at a wall, 5 units inside the wall line
 * (Gorgo on yardtester's yard, 6 Dec 2026). Integer division, so an anchor on
 * the lattice is exact.
 */
export const footprintCellAxis = (value: number, extent: number): number =>
  Math.ceil(value / GRID_CELL) + (extent >> 1);

/** The flat index of a cell, or -1 when it is off the grid. */
export const cellIndexOf = (cellX: number, cellY: number): number =>
  cellX < 0 || cellY < 0 || cellX >= GRID_WIDTH || cellY >= GRID_HEIGHT
    ? -1
    : cellX * GRID_HEIGHT + cellY;

/** The cell a yard point falls in, or -1 when it is off the grid. */
export const cellOf = (cartX: number, cartY: number): number =>
  cellIndexOf(toCellAxis(cartX, GRID_WIDTH), toCellAxis(cartY, GRID_HEIGHT));

/** The yard corner of a cell, which is what the client's waypoints are. */
export const cellCorner = (index: number): Cart => ({
  x: toCartAxis(Math.floor(index / GRID_HEIGHT), GRID_WIDTH),
  y: toCartAxis(index % GRID_HEIGHT, GRID_HEIGHT),
});

/** A route through the grid. */
export interface PathResult {
  /**
   * Waypoints in yard units, the space the engine holds creeps in.
   *
   * Empty when the flood never reached the creep, which is the client's
   * "no path" answer and makes the creep walk straight at its target.
   */
  readonly waypoints: readonly Cart[];
  /**
   * The wall that cut the route short, or -1.
   *
   * `PATHING.Path` hands the callback the blocking wall instead of the target
   * when the route walks into one (`:445-452`), and the creep retargets onto it.
   */
  readonly blockedBy: number;
  /** Whether the flood reached the creep's cell at all. */
  readonly reached: boolean;
}

/** What a route floods out of: a building's footprint, or a point's square. */
export interface PathTarget {
  readonly cx: number;
  readonly cy: number;
  readonly w: number;
  readonly h: number;
  /** A point rather than a building, whose flood is never kept. */
  readonly point?: boolean;
}

/**
 * A route to a point rather than a building: `WaypointTo` with no building
 * floods out of a 10 x 10 square there (`MonsterBase.as:1181-1183`), one cell.
 * Its flood is thrown away after the one route, because a creep walking to a
 * moving ally would otherwise keep a new one for every place the ally stood.
 */
export const pointTarget = (x: number, y: number): PathTarget => ({
  cx: Math.trunc(x),
  cy: Math.trunc(y),
  w: GRID_CELL,
  h: GRID_CELL,
  point: true,
});

/** What a caller asks a route for. */
export interface PathRequest {
  /** The creep, in yard units. */
  readonly fromX: number;
  readonly fromY: number;
  /** The building being walked to, or a {@link pointTarget}. */
  readonly target: PathTarget;
  /** Behaviours that walk through walls rather than into them (`:1174-1177`). */
  readonly ignoreWalls?: boolean;
}

/** How a battle's grid is laid out. */
export interface PathGridOptions {
  /**
   * Whether a building holds the cells whose corner lies in its footprint
   * ({@link footprintCellAxis}, owner, 9 Dec 2026). Absent or true, it does; false
   * is the rule before, the cells from the one its anchor falls in, for an
   * attack started under older rules.
   */
  readonly footprintCells?: boolean;
}

/** The grid of one battle. */
export interface PathGrid {
  /**
   * Bumped whenever the costs change, which discards every cached flood that
   * had reached a changed cell.
   */
  readonly version: number;
  /** What it costs to enter a cell; 0 for a cell off the grid. */
  costAt(index: number): number;
  /** The id of the wall occupying a cell, or -1. */
  wallAt(index: number): number;
  /**
   * Whether no standing wall stands between two yard points, the target's own
   * cells aside: `PATHING.LineOfSight` ({@link WALL_SIGHT_TYPE}).
   */
  lineOfSight(fromX: number, fromY: number, toX: number, toY: number, targetId: number): boolean;
  /**
   * Whether a creep walking the straight line between two yard points steps
   * into no cell a standing wall holds, the cell it starts in aside (owner,
   * desk gorgo-wall, 6 Dec 2026). Unlike {@link lineOfSight} it visits every
   * cell the line crosses, a clipped corner included, and every wall counts,
   * a Stone Block too.
   */
  walkClear(fromX: number, fromY: number, toX: number, toY: number): boolean;
  /**
   * Whether the straight walk between two yard points passes through the
   * inside of a standing wall's footprint, its edges aside (owner, 9 Dec 2026;
   * a creep's shortcut past a waypoint, {@link PathGridOptions.footprintCells}).
   * The footprint is the drawn one, the anchor plus the size, not its cells.
   */
  crossesWall(fromX: number, fromY: number, toX: number, toY: number): boolean;
  /** Subtract a dead building's rectangles and clear its registration. */
  removeBuilding(building: EngineBuilding): void;
  /** Walk from a creep to a building or a point. */
  path(request: PathRequest, rng: Rng): PathResult;
  /** How many floods have been computed, which is what the bench watches. */
  floodCount(): number;
}

/**
 * The one building that blocks a shot: the Wall, type 17. A Stone Block is a
 * wall to the pathing too but never to `PATHING.LineOfSight` (`:589`).
 */
export const WALL_SIGHT_TYPE = 17;

/** `PATHING.c180PI` and `cPI180` (`:30-32`): the angle goes to degrees and back. */
const C180_PI = 180 / Math.PI;
const C_PI180 = Math.PI / 180;

/** A resumable shortest-path flood out of one target footprint. */
interface Flood {
  readonly depth: Int32Array;
  readonly settled: Uint8Array;
  readonly ignoreWalls: boolean;
  /**
   * A binary min-heap of (depth, cell) entries, ordered by depth and then by
   * cell index, each held as one key, `depth x CELL_COUNT + cell`
   * ({@link heapKey}): one number compares as the pair does, so the heap moves
   * exactly as one of pairs would, with half the reads.
   */
  heap: Float64Array;
  size: number;
  exhausted: boolean;
}

/**
 * A heap entry's key. A depth is a whole Int32 (it lives in an `Int32Array`)
 * and a cell is below {@link CELL_COUNT}, so the key is a whole number below
 * 2^53, exact in a double, and orders by depth, then by cell.
 */
const heapKey = (depth: number, cell: number): number => depth * CELL_COUNT + cell;

const push = (flood: Flood, depth: number, cell: number): void => {
  if (flood.size === flood.heap.length) {
    const grown = new Float64Array(flood.heap.length * 2);
    grown.set(flood.heap);
    flood.heap = grown;
  }
  const heap = flood.heap;
  const key = heapKey(depth, cell);
  let child = flood.size;
  flood.size += 1;
  while (child > 0) {
    const parent = (child - 1) >> 1;
    const above = heap[parent] as number;
    if (!(key < above)) break;
    heap[child] = above;
    child = parent;
  }
  heap[child] = key;
};

/** Remove the top entry; read it from index 0 first. */
const pop = (flood: Flood): void => {
  const heap = flood.heap;
  flood.size -= 1;
  const size = flood.size;
  const key = heap[size] as number;
  let parent = 0;
  for (;;) {
    const left = parent * 2 + 1;
    if (left >= size) break;
    const right = left + 1;
    let smallest = left;
    let smallestKey = heap[left] as number;
    if (right < size) {
      const rightKey = heap[right] as number;
      if (rightKey < smallestKey) {
        smallest = right;
        smallestKey = rightKey;
      }
    }
    if (!(smallestKey < key)) break;
    heap[parent] = smallestKey;
    parent = smallest;
  }
  heap[parent] = key;
};

/**
 * Build the grid of a yard.
 *
 * Every living building stamps its `_gridCost` rectangles, and every wall also
 * registers itself on the cells its footprint covers. Buildings are visited in
 * the yard's id order, which is the order every rule iterates in (§3.4 rule 4);
 * addition is commutative, so the order only matters for reproducibility of the
 * `cost < 2` floor, which this table never reaches.
 */
export const buildPathGrid = (yard: EngineYard, options: PathGridOptions = {}): PathGrid => {
  /**
   * A building's first cell along one axis: its footprint's
   * ({@link footprintCellAxis}), or, under older rules, the cell its anchor
   * falls in, as Flash truncates it.
   */
  const footprintCells = options.footprintCells !== false;
  const anchorAxis = footprintCells ? footprintCellAxis : toCellAxis;
  const cost = new Int32Array(CELL_COUNT).fill(GRID_BASE_COST);
  const wall = new Int32Array(CELL_COUNT).fill(-1);
  let version = 0;
  const floods = new Map<number, Flood>();
  let floodsComputed = 0;
  /**
   * The depth and settled arrays of discarded floods, kept for the next ones.
   * A battle computes thousands of floods and each needs two full-grid arrays;
   * clearing a used pair is far cheaper than allocating and collecting one.
   */
  const spare: { depth: Int32Array; settled: Uint8Array }[] = [];

  /**
   * `PATHING.Cost`: add one rectangle's price to the cells it covers, noting
   * each cell in `touched` when given.
   */
  const stamp = (building: EngineBuilding, sign: number, touched?: number[]): void => {
    for (const rect of gridCost(building.type, building.level, yard.kind)) {
      const originX = anchorAxis(building.cx + rect[0], GRID_WIDTH);
      const originY = anchorAxis(building.cy + rect[1], GRID_HEIGHT);
      const across = Math.ceil(rect[2] * 0.1);
      const down = Math.ceil(rect[3] * 0.1);
      for (let stepX = 0; stepX < across; stepX += 1) {
        for (let stepY = 0; stepY < down; stepY += 1) {
          const index = cellIndexOf(originX + stepX, originY + stepY);
          if (index < 0) continue;
          const next = (cost[index] as number) + sign * rect[4];
          cost[index] = next < GRID_MIN_COST ? GRID_MIN_COST : next;
          touched?.push(index);
        }
      }
    }
  };

  /**
   * Per cell, how many cells within two of it (a 5 by 5 square) a wall holds,
   * kept as walls register and fall. None, and no diagonal step from its
   * corner can reach a wall ({@link crossesWall} looks one cell past a step's
   * own two), so {@link cornerCut} skips the exact test there. Made with
   * {@link diagonalCuts} ({@link cutTable}), so a battle that routes no one
   * never pays for it either.
   */
  let wallsNear: Uint16Array | null = null;

  /** Add `change` to {@link wallsNear} round one wall cell. */
  const countNear = (near: Uint16Array, cellX: number, cellY: number, change: number): void => {
    for (let nearX = cellX - 2; nearX <= cellX + 2; nearX += 1) {
      for (let nearY = cellY - 2; nearY <= cellY + 2; nearY += 1) {
        const index = cellIndexOf(nearX, nearY);
        if (index >= 0) near[index] = (near[index] as number) + change;
      }
    }
  };

  /** `PATHING.RegisterBuilding`: mark the footprint cells of a wall (`:121-138`). */
  const register = (building: EngineBuilding, id: number, touched?: number[]): void => {
    const originX = anchorAxis(building.cx, GRID_WIDTH);
    const originY = anchorAxis(building.cy, GRID_HEIGHT);
    const across = Math.ceil(building.w * 0.1);
    const down = Math.ceil(building.h * 0.1);
    for (let stepX = 0; stepX < across; stepX += 1) {
      for (let stepY = 0; stepY < down; stepY += 1) {
        const index = cellIndexOf(originX + stepX, originY + stepY);
        if (index < 0) continue;
        const held = (wall[index] as number) >= 0;
        wall[index] = id;
        if (wallsNear && held !== id >= 0) {
          countNear(wallsNear, originX + stepX, originY + stepY, held ? -1 : 1);
        }
        touched?.push(index);
      }
    }
  };

  /** The buildings that register on the grid, by id. */
  const walls = new Map<number, EngineBuilding>();
  for (const building of yard.buildings) {
    if (blocksPathing(building.type)) walls.set(building.id, building);
  }

  /** The walls that block a shot, by id; a fallen one has left `wall` already. */
  const sightBlockers = new Set<number>();
  for (const building of yard.buildings) {
    if (building.hp <= 0 && building.kind !== "mushroom") continue;
    stamp(building, 1);
    if (blocksPathing(building.type)) register(building, building.id);
    // A Frostmaw Rime Wall (165, `frostmaw.ts`) is a Block of ice: it blocks a shot too.
    if (building.type === WALL_SIGHT_TYPE || building.type === 165) sightBlockers.add(building.id);
  }

  /**
   * `PATHING.LineOfSight` (`:573-597`): from the shooter's cell, one cell
   * length at a time along the line to the target's cell, each step truncated
   * to a cell. A step onto a standing wall that is not the target fails it;
   * a step off the grid passes it at once, as Flash's missing cost does.
   */
  const lineOfSight = (
    fromX: number,
    fromY: number,
    toX: number,
    toY: number,
    targetId: number,
  ): boolean => {
    const startX = toCellAxis(fromX, GRID_WIDTH);
    const startY = toCellAxis(fromY, GRID_HEIGHT);
    const across = toCellAxis(toX, GRID_WIDTH) - startX;
    const down = toCellAxis(toY, GRID_HEIGHT) - startY;
    const angle = Math.atan2(down, across) * C180_PI * C_PI180;
    const stepX = Math.cos(angle);
    const stepY = Math.sin(angle);
    const total = Math.sqrt(across * across + down * down);
    for (let travelled = 0; travelled < total; travelled += 1) {
      const index = cellIndexOf(
        Math.trunc(startX + stepX * travelled),
        Math.trunc(startY + stepY * travelled),
      );
      if (index < 0) return true;
      const id = wall[index] as number;
      if (id >= 0 && id !== targetId && sightBlockers.has(id)) return false;
    }
    return true;
  };

  /** Whether a standing wall holds the cell at these cell coordinates. */
  const wallInCell = (cellX: number, cellY: number): boolean => {
    const index = cellIndexOf(cellX, cellY);
    return index >= 0 && (wall[index] as number) >= 0;
  };

  /**
   * {@link PathGrid.walkClear}: a grid walk (Amanatides and Woo) from the
   * start cell to the end cell, one cell border at a time. A line through a
   * cell corner exactly counts both cells beside the corner as touched.
   */
  const walkClear = (fromX: number, fromY: number, toX: number, toY: number): boolean => {
    const startX = fromX * 0.1 + (GRID_WIDTH >> 1);
    const startY = fromY * 0.1 + (GRID_HEIGHT >> 1);
    const deltaX = toX * 0.1 + (GRID_WIDTH >> 1) - startX;
    const deltaY = toY * 0.1 + (GRID_HEIGHT >> 1) - startY;
    let cellX = Math.floor(startX);
    let cellY = Math.floor(startY);
    const stepX = deltaX > 0 ? 1 : deltaX < 0 ? -1 : 0;
    const stepY = deltaY > 0 ? 1 : deltaY < 0 ? -1 : 0;
    // How far along the line (0 to 1) each next border across X and Y lies.
    const spanX = stepX === 0 ? Infinity : 1 / Math.abs(deltaX);
    const spanY = stepY === 0 ? Infinity : 1 / Math.abs(deltaY);
    const firstX = stepX > 0 ? cellX + 1 - startX : startX - cellX;
    const firstY = stepY > 0 ? cellY + 1 - startY : startY - cellY;
    let nextX = stepX === 0 ? Infinity : firstX * spanX;
    let nextY = stepY === 0 ? Infinity : firstY * spanY;
    let left =
      Math.abs(Math.floor(startX + deltaX) - cellX) + Math.abs(Math.floor(startY + deltaY) - cellY);
    while (left > 0) {
      if (nextX < nextY) {
        cellX += stepX;
        nextX += spanX;
        left -= 1;
      } else if (nextY < nextX) {
        cellY += stepY;
        nextY += spanY;
        left -= 1;
      } else {
        if (wallInCell(cellX + stepX, cellY) || wallInCell(cellX, cellY + stepY)) return false;
        cellX += stepX;
        cellY += stepY;
        nextX += spanX;
        nextY += spanY;
        left -= 2;
      }
      if (wallInCell(cellX, cellY)) return false;
    }
    return true;
  };

  /**
   * {@link PathGrid.crossesWall}: every wall registered in a cell within one
   * of the line's bounding box is a candidate (a footprint reaches at most
   * half a cell past its cells), and each is tested exactly, by clipping the
   * line to its open rectangle (Liang and Barsky), so a line along an edge or
   * through a corner point passes.
   */
  const crossesWall = (fromX: number, fromY: number, toX: number, toY: number): boolean => {
    const lowX = toCellAxis(Math.min(fromX, toX), GRID_WIDTH) - 1;
    const highX = toCellAxis(Math.max(fromX, toX), GRID_WIDTH) + 1;
    const lowY = toCellAxis(Math.min(fromY, toY), GRID_HEIGHT) - 1;
    const highY = toCellAxis(Math.max(fromY, toY), GRID_HEIGHT) + 1;
    const across = toX - fromX;
    const down = toY - fromY;
    let tested = -1;
    for (let cellX = lowX; cellX <= highX; cellX += 1) {
      for (let cellY = lowY; cellY <= highY; cellY += 1) {
        const index = cellIndexOf(cellX, cellY);
        if (index < 0) continue;
        const id = wall[index] as number;
        if (id < 0 || id === tested) continue;
        tested = id;
        const building = walls.get(id);
        if (!building) continue;
        let enter = 0;
        let leave = 1;
        const slab = (start: number, step: number, low: number, high: number): boolean => {
          if (step === 0) return start > low && start < high;
          let near = (low - start) / step;
          let far = (high - start) / step;
          if (near > far) {
            const swap = near;
            near = far;
            far = swap;
          }
          if (near > enter) enter = near;
          if (far < leave) leave = far;
          return enter < leave;
        };
        if (
          slab(fromX, across, building.cx, building.cx + building.w) &&
          slab(fromY, down, building.cy, building.cy + building.h)
        ) {
          return true;
        }
      }
    }
    return false;
  };

  /**
   * Take a fallen building off the grid, and with it every flood its cells
   * could have changed.
   *
   * A flood that never priced a changed cell — gave it no depth — never read
   * its old cost, so it stands exactly as a flood started afresh would at the
   * same point, and is kept. Any other is dropped, as is the fallen
   * building's own flood, which nothing will ask for again.
   */
  const removeBuilding = (building: EngineBuilding): void => {
    const touched: number[] = [];
    stamp(building, -1, touched);
    if (blocksPathing(building.type)) {
      register(building, -1, touched);
      // A diagonal step it cut starts within a cell of its cells; a flood
      // that weighed one gave that corner a depth.
      if (footprintCells) forgetCuts(building, touched);
    }
    version += 1;
    const own = floodKey(building, false);
    for (const [key, flood] of floods) {
      const priced = touched.some((index) => (flood.depth[index] as number) >= 0);
      if (!priced && key !== own && key !== own + 1) continue;
      floods.delete(key);
      spare.push({ depth: flood.depth, settled: flood.settled });
    }
  };

  /** Forget the diagonal cuts round a fallen wall, noting those corners in `touched`. */
  const forgetCuts = (building: EngineBuilding, touched: number[]): void => {
    const originX = anchorAxis(building.cx, GRID_WIDTH);
    const originY = anchorAxis(building.cy, GRID_HEIGHT);
    const across = Math.ceil(building.w * 0.1);
    const down = Math.ceil(building.h * 0.1);
    for (let cellX = originX - 1; cellX <= originX + across; cellX += 1) {
      for (let cellY = originY - 1; cellY <= originY + down; cellY += 1) {
        const index = cellIndexOf(cellX, cellY);
        if (index < 0) continue;
        if (diagonalCuts) diagonalCuts[index] = 0;
        touched.push(index);
      }
    }
  };

  /** A flood's key: its target's origin cell, and whether it ignores walls. */
  const floodKey = (target: PathTarget, ignoreWalls: boolean): number =>
    (anchorAxis(target.cx, GRID_WIDTH) * GRID_HEIGHT + anchorAxis(target.cy, GRID_HEIGHT)) * 2 +
    (ignoreWalls ? 1 : 0);

  /** The cost of entering one cell, as the flood prices it. */
  const enterCost = (index: number, ignoreWalls: boolean): number =>
    ignoreWalls && (wall[index] as number) >= 0
      ? GRID_IGNORE_WALLS_COST
      : (cost[index] as number);

  /**
   * Per corner, which of its four diagonal steps cut through a standing
   * wall ({@link cornerCut}): bit {@link DIAGONAL_KNOWN} once worked out, and
   * one bit per step, {@link diagonalBit}. Worked out when first asked, and
   * forgotten round a wall that falls; made with the first route, so a battle
   * that routes no one (a bomb's) never pays for it.
   */
  let diagonalCuts: Uint8Array | null = null;

  /**
   * Whether a diagonal step from the corner of cell (`cellX`, `cellY`) by
   * (`stepX`, `stepY`) cuts through a standing wall (owner, 9 Dec 2026,
   * {@link PathGridOptions.footprintCells}). A creep walks corner to corner,
   * and a diagonal step runs along the diagonal of a cell, which a wall's
   * corner can reach into: up to half a cell deep when the wall holds that
   * cell, a quarter of one beside a wall anchored off the 10-unit lattice.
   * Such a step is no step at all: the flood never takes it and the descent
   * never walks it, so a route goes round the corner or into the wall. Tested
   * exactly against each wall's drawn footprint ({@link crossesWall}). Never
   * under the older rules, nor for a flood through walls.
   */
  const cornerCut = (
    cellX: number,
    cellY: number,
    stepX: number,
    stepY: number,
    ignoreWalls: boolean,
  ): boolean => {
    if (!footprintCells || ignoreWalls || stepX === 0 || stepY === 0) return false;
    const index = cellIndexOf(cellX, cellY);
    if (index < 0) return false;
    return (cutsOf(cutTable(), index) & diagonalBit(stepX, stepY)) !== 0;
  };

  /** {@link diagonalCuts}, made on first use with {@link wallsNear}. */
  const cutTable = (): Uint8Array => {
    if (diagonalCuts) return diagonalCuts;
    const near = new Uint16Array(CELL_COUNT);
    for (let index = 0; index < CELL_COUNT; index += 1) {
      if ((wall[index] as number) < 0) continue;
      countNear(near, Math.floor(index / GRID_HEIGHT), index % GRID_HEIGHT, 1);
    }
    wallsNear = near;
    diagonalCuts = new Uint8Array(CELL_COUNT);
    return diagonalCuts;
  };

  /**
   * The diagonal cuts of the corner of cell `index` (on the grid), worked out
   * and kept on first ask ({@link cornerCut}).
   */
  const cutsOf = (cuts: Uint8Array, index: number): number => {
    let known = cuts[index] as number;
    if ((known & DIAGONAL_KNOWN) === 0) {
      known = DIAGONAL_KNOWN;
      if (((wallsNear as Uint16Array)[index] as number) > 0) {
        known |= diagonalCutsAt(Math.floor(index / GRID_HEIGHT), index % GRID_HEIGHT);
      }
      cuts[index] = known;
    }
    return known;
  };

  /** The cut bits of a corner's four diagonal steps, each tested exactly. */
  const diagonalCutsAt = (cellX: number, cellY: number): number => {
    let cuts = 0;
    const fromX = toCartAxis(cellX, GRID_WIDTH);
    const fromY = toCartAxis(cellY, GRID_HEIGHT);
    for (const [towardX, towardY] of DIAGONALS) {
      const toX = fromX + towardX * GRID_CELL;
      const toY = fromY + towardY * GRID_CELL;
      if (crossesWall(fromX, fromY, toX, toY)) cuts |= diagonalBit(towardX, towardY);
    }
    return cuts;
  };

  /** The flood out of a building's footprint, created on first use. */
  const floodFor = (target: PathTarget, ignoreWalls: boolean): Flood => {
    const key = floodKey(target, ignoreWalls);
    const held = floods.get(key);
    if (held) return held;
    const flood = freshFlood(target, ignoreWalls);
    floods.set(key, flood);
    return flood;
  };

  /** A new flood out of a target's footprint, kept by no one yet. */
  const freshFlood = (target: PathTarget, ignoreWalls: boolean): Flood => {
    // A point floods out of the cell it falls in; a building out of its own.
    const axis = target.point ? toCellAxis : anchorAxis;
    const originX = axis(target.cx, GRID_WIDTH);
    const originY = axis(target.cy, GRID_HEIGHT);
    const reused = spare.pop();
    const flood: Flood = {
      depth: reused ? reused.depth.fill(-1) : new Int32Array(CELL_COUNT).fill(-1),
      settled: reused ? reused.settled.fill(0) : new Uint8Array(CELL_COUNT),
      ignoreWalls,
      heap: new Float64Array(1024),
      size: 0,
      exhausted: false,
    };
    const across = Math.ceil(target.w * 0.1);
    const down = Math.ceil(target.h * 0.1);
    for (let stepX = 0; stepX < across; stepX += 1) {
      for (let stepY = 0; stepY < down; stepY += 1) {
        const index = cellIndexOf(originX + stepX, originY + stepY);
        if (index < 0) continue;
        flood.depth[index] = 0;
        push(flood, 0, index);
      }
    }
    floodsComputed += 1;
    return flood;
  };

  /** Expand a flood until the creep's cell is settled, or it runs out. */
  const expandTo = (flood: Flood, goal: number): void => {
    if (flood.exhausted || (flood.settled[goal] as number) === 1) return;
    const { depth: depths, settled, ignoreWalls } = flood;
    // {@link cornerCut}'s table, read here directly: this loop is most of a
    // route's time.
    const cuts = footprintCells && !ignoreWalls ? cutTable() : null;
    while (flood.size > 0) {
      const key = flood.heap[0] as number;
      const depth = Math.floor(key / CELL_COUNT);
      const index = key - depth * CELL_COUNT;
      pop(flood);
      if ((settled[index] as number) === 1) continue;
      settled[index] = 1;
      const cellX = Math.floor(index / GRID_HEIGHT);
      const cellY = index % GRID_HEIGHT;
      for (let at = 0; at < NEIGHBOURS; at += 1) {
        const neighbourX = cellX + (NEIGHBOUR_X[at] as number);
        const neighbourY = cellY + (NEIGHBOUR_Y[at] as number);
        if (neighbourX < 0 || neighbourY < 0) continue;
        if (neighbourX >= GRID_WIDTH || neighbourY >= GRID_HEIGHT) continue;
        const neighbour = neighbourX * GRID_HEIGHT + neighbourY;
        if ((settled[neighbour] as number) === 1) continue;
        let step = enterCost(neighbour, ignoreWalls);
        const back = NEIGHBOUR_BACK_BIT[at] as number;
        if (back !== 0) {
          // The creep walks back from the neighbour to this cell.
          if (cuts !== null && (cutsOf(cuts, neighbour) & back) !== 0) continue;
          step = Math.trunc(step * GRID_DIAGONAL_MULTIPLIER);
        }
        const next = depth + step;
        const held = depths[neighbour] as number;
        if (held >= 0 && held <= next) continue;
        depths[neighbour] = next;
        push(flood, next, neighbour);
      }
      // Only once the cell's neighbours are priced, so a flood resumed later
      // carries on exactly as one that never stopped would.
      if (index === goal) return;
    }
    flood.exhausted = true;
  };

  /** `PATHING.Jiggle` (`:495-497`), which is two draws off the battle's stream. */
  const jiggle = (value: number, rng: Rng): number =>
    value + (rng.float() - 0.5) * JIGGLE_SPREAD;

  /**
   * A cell corner as a waypoint. Flash's `PATHING.ToISO` also truncates it to a
   * whole screen pixel; the engine keeps the exact corner, under a pixel away.
   */
  const waypointOf = (cellX: number, cellY: number): Cart => ({
    x: toCartAxis(cellX, GRID_WIDTH),
    y: toCartAxis(cellY, GRID_HEIGHT),
  });

  /**
   * Where a creep whose point truncates into a wall's cell starts its route
   * (owner, 9 Dec 2026, {@link PathGridOptions.footprintCells}): the nearest
   * of the cell's other three corners that no wall holds, or the cell itself
   * when walls hold all of them, so a creep truly inside a wall still walks
   * out. A creep stands on cell corners, give or take its jiggle and the 10
   * screen px it turns early, so one stopped just short of a wall corner can
   * truncate onto the wall's cell; its route then set off from inside the wall
   * and walked through it. Ties go to the first in scan order.
   */
  const openCornerNear = (fromX: number, fromY: number, cell: number): number => {
    const cellX = Math.floor(cell / GRID_HEIGHT);
    const cellY = cell % GRID_HEIGHT;
    let best = cell;
    let bestDistance = Infinity;
    for (let offsetX = 0; offsetX <= 1; offsetX += 1) {
      for (let offsetY = 0; offsetY <= 1; offsetY += 1) {
        const index = cellIndexOf(cellX + offsetX, cellY + offsetY);
        if (index < 0 || (wall[index] as number) >= 0) continue;
        const across = toCartAxis(cellX + offsetX, GRID_WIDTH) - fromX;
        const down = toCartAxis(cellY + offsetY, GRID_HEIGHT) - fromY;
        const distance = across * across + down * down;
        if (distance < bestDistance) {
          best = index;
          bestDistance = distance;
        }
      }
    }
    return best;
  };

  const path = (request: PathRequest, rng: Rng): PathResult => {
    const ignoreWalls = request.ignoreWalls === true;
    // `GlobalLocal(FromISO(_tmpPoint))`: the creep's point truncates first.
    let start = cellOf(Math.trunc(request.fromX), Math.trunc(request.fromY));
    if (start < 0) return { waypoints: [], blockedBy: -1, reached: false };
    if (footprintCells && !ignoreWalls && (wall[start] as number) >= 0) {
      start = openCornerNear(request.fromX, request.fromY, start);
    }

    const target = request.target;
    if (!target.point) return walk(floodFor(target, ignoreWalls), start, ignoreWalls, rng);
    const flood = freshFlood(target, ignoreWalls);
    const route = walk(flood, start, ignoreWalls, rng);
    spare.push({ depth: flood.depth, settled: flood.settled });
    return route;
  };

  /** Expands a flood to the creep's cell and walks down it. */
  const walk = (flood: Flood, start: number, ignoreWalls: boolean, rng: Rng): PathResult => {
    expandTo(flood, start);
    const depth = flood.depth;
    if ((depth[start] as number) < 0) {
      return { waypoints: [], blockedBy: -1, reached: false };
    }

    const waypoints: Cart[] = [];
    let cellX = Math.floor(start / GRID_HEIGHT);
    let cellY = start % GRID_HEIGHT;
    let currentDepth = depth[start] as number;
    let currentX = cellX;
    let currentY = cellY;
    let found = false;
    waypoints.push(waypointOf(cellX, cellY));

    // `PATHING.Path` (`:412-493`): greedy descent, updating the depth inside the
    // neighbour scan, so the step taken is the last strictly cheaper neighbour
    // the fixed -1..1 scan order finds, not the cheapest.
    let walking = true;
    let guard = 0;
    while (walking && guard < CELL_COUNT) {
      guard += 1;
      walking = false;
      for (let offsetX = -1; offsetX <= 1; offsetX += 1) {
        for (let offsetY = -1; offsetY <= 1; offsetY += 1) {
          if (offsetX === 0 && offsetY === 0) continue;
          const neighbour = cellIndexOf(cellX + offsetX, cellY + offsetY);
          if (neighbour < 0) continue;
          const here = depth[neighbour] as number;
          if (here < 0 || here >= currentDepth || here <= 0) continue;
          if (cornerCut(cellX, cellY, offsetX, offsetY, ignoreWalls)) continue;
          currentX = cellX + offsetX;
          currentY = cellY + offsetY;
          found = true;
          currentDepth = here;
          walking = true;
          if (!ignoreWalls && waypoints.length > 1) {
            const blocker = wall[neighbour] as number;
            if (blocker >= 0) return { waypoints, blockedBy: blocker, reached: true };
          }
          if (!ignoreWalls && currentDepth < SCATTER_DEPTH && rng.float() < SCATTER_CHANCE) {
            const nearby: number[] = [];
            for (let scatterX = -SCATTER_SPREAD; scatterX <= SCATTER_SPREAD; scatterX += 1) {
              for (let scatterY = -SCATTER_SPREAD; scatterY <= SCATTER_SPREAD; scatterY += 1) {
                // The client skips the axes, so a creep only scatters diagonally.
                if (scatterX === 0 || scatterY === 0) continue;
                const candidate = cellIndexOf(currentX + scatterX, currentY + scatterY);
                if (candidate < 0) continue;
                const candidateDepth = depth[candidate] as number;
                if (candidateDepth > 0 && candidateDepth < SCATTER_DEPTH) nearby.push(candidate);
              }
            }
            if (nearby.length > 0) {
              const picked = nearby[rng.int(nearby.length)] as number;
              currentX = Math.floor(picked / GRID_HEIGHT);
              currentY = picked % GRID_HEIGHT;
            }
          }
        }
      }
      // `foundLowerDepth` is never cleared, so the pass that finds nothing still
      // pushes the final cell once more (fidelity note 4).
      if (found) {
        cellX = currentX;
        cellY = currentY;
        waypoints.push(waypointOf(jiggle(currentX, rng), jiggle(currentY, rng)));
      }
    }

    return { waypoints, blockedBy: -1, reached: true };
  };

  return {
    get version() {
      return version;
    },
    costAt: (index: number) => (index < 0 ? 0 : (cost[index] as number)),
    wallAt: (index: number) => (index < 0 ? -1 : (wall[index] as number)),
    lineOfSight,
    walkClear,
    crossesWall,
    removeBuilding,
    path,
    floodCount: () => floodsComputed,
  };
};
