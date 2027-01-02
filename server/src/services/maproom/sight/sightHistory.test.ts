import { beforeEach, describe, expect, test } from "bun:test";

import { MAP_HEIGHT, MAP_WIDTH } from "../../../game-rules/maproom/range.js";
import { WORLD_CELLS, decodeNumbers, versionOfNumbers, type SightPart } from "../../../game-rules/maproom/sightCells.js";
import { SightCountGrid } from "./sightGrid.js";
import {
  ALLIANCE_HISTORY_LIMIT,
  ALL_HISTORY_LIMIT,
  PLAYER_SETS_LIMIT,
  SightHistory,
  playerPart,
  resetSightHistory,
  sightHistoryMemory,
} from "./sightHistory.js";

/** What the server remembers of older sights: right while it holds, and never more than its limit. */

beforeEach(resetSightHistory);

const apply = (held: Set<number>, part: SightPart | undefined): void => {
  if (!part) return;
  if (part.w) held.clear();
  decodeNumbers(part.d, WORLD_CELLS, (n) => {
    if (!held.delete(n)) held.add(n);
  });
};

/** mulberry32. */
const random = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

describe("the lit cells of a count grid, as sent", () => {
  test.each(["flat", "pointy"] as const)("every older copy ends on exactly the lit cells (%s)", (shape) => {
    const rand = random(shape === "flat" ? 1 : 2);
    const grid = new SightCountGrid(shape);
    grid.startHistory();
    const bases: { x: number; y: number; reach: number }[] = [];
    const copies = Array.from({ length: 6 }, () => ({ sv: undefined as string | undefined, cells: new Set<number>() }));
    for (let step = 0; step < 300; step++) {
      if (bases.length > 10 && rand() < 0.45) grid.addSource(bases.splice(Math.floor(rand() * bases.length), 1)[0]!, -1);
      else {
        // Round the corner of the world, so circles run over both edges.
        const base = { x: (790 + Math.floor(rand() * 40)) % 800, y: (790 + Math.floor(rand() * 40)) % 800, reach: Math.floor(rand() * 7) };
        bases.push(base);
        grid.addSource(base, 1);
      }
      const copy = copies[Math.floor(rand() * copies.length)]!;
      apply(copy.cells, grid.since(copy.sv));
      copy.sv = grid.version;
      expect(versionOfNumbers(copy.cells)).toBe(grid.version);
      if (step % 50 !== 49) continue;
      for (let x = 0; x < MAP_WIDTH; x++) {
        for (let y = 0; y < MAP_HEIGHT; y++) {
          if (copy.cells.has(x * MAP_HEIGHT + y) !== grid.visible(x, y)) throw new Error(`cell ${x},${y}`);
        }
      }
    }
  });

  test("a grid lit from end to end, and one with nothing lit", () => {
    const grid = new SightCountGrid("flat");
    grid.startHistory();
    const empty = new Set<number>([1]);
    apply(empty, grid.since(undefined));
    expect(empty.size).toBe(0);
    for (let x = 0; x < MAP_WIDTH; x++) for (let y = 0; y < MAP_HEIGHT; y++) grid.addRevealed({ x, y }, 1);
    const full = new Set<number>();
    apply(full, grid.since(undefined));
    expect(full.size).toBe(WORLD_CELLS);
  });
});

describe("the limits", () => {
  test("one alliance's history forgets its oldest changes", () => {
    const history = new SightHistory();
    for (let i = 0; i < 2_000; i++) history.add(`v${i}`, [i, i + 1, i + 2]);
    expect(sightHistoryMemory().histories).toBeLessThanOrEqual(ALLIANCE_HISTORY_LIMIT);
    expect(history.since("v0")).toBeNull();
    expect([...history.since("v1999")!]).toEqual([1999, 2000, 2001]);
    // A change too big to keep leaves nothing behind it to start from.
    history.add("big", Array.from({ length: ALLIANCE_HISTORY_LIMIT + 1 }, (_, i) => i));
    expect(history.since("v1999")).toBeNull();
    expect(sightHistoryMemory().histories).toBe(0);
  });

  test("all alliances together: the one quiet longest is forgotten", () => {
    const cells = Uint32Array.from({ length: 30_000 }, (_, i) => i);
    const count = Math.ceil(ALL_HISTORY_LIMIT / cells.length) + 5;
    const all = Array.from({ length: count }, () => {
      const history = new SightHistory();
      history.add("v", cells);
      return history;
    });
    expect(sightHistoryMemory().histories).toBeLessThanOrEqual(ALL_HISTORY_LIMIT);
    expect(all[0]!.since("v")).toBeNull();
    expect(all.at(-1)!.since("v")).not.toBeNull();
  });

  test("players' sets: the one asked about longest ago is forgotten, and sent whole", () => {
    const sets = Uint32Array.from({ length: 100_000 }, (_, i) => i * 2);
    for (let user = 1; user <= PLAYER_SETS_LIMIT / sets.length + 5; user++) playerPart(user, "att", undefined, "v1", sets);
    expect(sightHistoryMemory().players).toBeLessThanOrEqual(PLAYER_SETS_LIMIT);
    const now = sets.slice(1);
    expect(playerPart(1, "att", "v1", "v2", now)?.w).toBe(1);
    expect(playerPart(Math.floor(PLAYER_SETS_LIMIT / sets.length) + 5, "att", "v1", "v2", now)?.w).toBeUndefined();
  });
});
