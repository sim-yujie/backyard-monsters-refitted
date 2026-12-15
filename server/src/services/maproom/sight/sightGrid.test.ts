import { describe, expect, test } from "bun:test";

import { MAP_HEIGHT, MAP_WIDTH, type HexShape } from "../../../game-rules/maproom/range.js";
import { isVisible, type SightSource } from "../../../game-rules/maproom/sight.js";
import { SightCountGrid } from "./sightGrid.js";

/**
 * The alliance sight count grid against the shared rule (`isVisible`), circle
 * by circle: on whole cells, at both seams and corners, off the grid, outside
 * the world and not a number, both hex shapes.
 */

const wrap = (n: number, size: number): number => ((n % size) + size) % size;

/** Every cell within `span` columns and rows of `(cx, cy)`, wrapped, each once. */
const cellsAround = (cx: number, cy: number, span: number): { x: number; y: number }[] => {
  const seen = new Set<string>();
  const cells: { x: number; y: number }[] = [];
  for (let dx = -span; dx <= span; dx++) {
    for (let dy = -span; dy <= span; dy++) {
      const x = wrap(Math.round(cx) + dx, MAP_WIDTH);
      const y = wrap(Math.round(cy) + dy, MAP_HEIGHT);
      if (seen.has(`${x},${y}`)) continue;
      seen.add(`${x},${y}`);
      cells.push({ x, y });
    }
  }
  return cells;
};

const CENTRES: [number, number][] = [
  [400, 400], [401, 400], [400, 401], [401, 401],
  [0, 0], [799, 799], [0, 799], [799, 0], [1, 798], [798, 1], [3, 400], [796, 400], [400, 2], [400, 797],
  [2.5, 3.5], [399.5, 400], [805, 400], [-3, 400], [400, -1], [1601, 5],
];

describe.each<HexShape>(["flat", "pointy"])("SightCountGrid (%s)", (shape) => {
  test("one circle lights exactly the cells isVisible gives it, near its centre and sampled far away", () => {
    for (const [x, y] of CENTRES) {
      for (const reach of [0, 1, 2, 4, 5, 10, 11]) {
        const source: SightSource = { x, y, reach };
        const grid = new SightCountGrid(shape);
        grid.addSource(source, 1);
        for (const cell of cellsAround(x, y, reach + 4)) {
          expect([x, y, reach, cell.x, cell.y, grid.visible(cell.x, cell.y)]).toEqual([
            x, y, reach, cell.x, cell.y, isVisible(cell, [source], [], shape),
          ]);
        }
        for (let i = 0; i < 200; i++) {
          const cell = { x: (i * 337) % MAP_WIDTH, y: (i * 211 + 17) % MAP_HEIGHT };
          expect(grid.visible(cell.x, cell.y)).toBe(isVisible(cell, [source], [], shape));
        }
        grid.addSource(source, -1);
        for (const cell of cellsAround(x, y, reach + 4)) expect(grid.count(cell.x, cell.y)).toBe(0);
      }
    }
  });

  test("a centre that is not a number lights nothing, and a number read as text counts as its number", () => {
    const grid = new SightCountGrid(shape);
    grid.addSource({ x: Number.NaN, y: 3, reach: 4 }, 1);
    expect(grid.bytes).toBe(0);
    const text = { x: "10", y: "12", reach: 3 } as unknown as SightSource;
    grid.addSource(text, 1);
    for (const cell of cellsAround(10, 12, 7)) {
      expect(grid.visible(cell.x, cell.y)).toBe(isVisible(cell, [text], [], shape));
    }
  });

  test("overlapping circles and revealed cells count up and down to the same union", () => {
    const sources: SightSource[] = [
      { x: 10, y: 10, reach: 4 }, { x: 12, y: 11, reach: 4 }, { x: 798, y: 5, reach: 10 }, { x: 10, y: 10, reach: 4 },
    ];
    const revealed = [{ x: 30, y: 30 }, { x: 10, y: 10 }, { x: 30, y: 30 }, { x: 805, y: 1 }];
    const grid = new SightCountGrid(shape);
    for (const source of sources) grid.addSource(source, 1);
    for (const cell of revealed) grid.addRevealed(cell, 1);
    const cells = [...cellsAround(10, 10, 16), ...cellsAround(30, 30, 2), ...cellsAround(5, 1, 3)];
    for (const cell of cells) expect(grid.visible(cell.x, cell.y)).toBe(isVisible(cell, sources, revealed, shape));

    // Take one copy of the doubled circle and cell away: the union is unchanged.
    grid.addSource(sources[3]!, -1);
    grid.addRevealed(revealed[2]!, -1);
    for (const cell of cells) expect(grid.visible(cell.x, cell.y)).toBe(isVisible(cell, sources, revealed, shape));
  });

  test("taking away what was never added is refused, not wrapped round", () => {
    const grid = new SightCountGrid(shape);
    expect(() => grid.addRevealed({ x: 5, y: 5 }, -1)).toThrow();
  });
});
