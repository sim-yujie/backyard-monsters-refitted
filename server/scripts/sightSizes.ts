import { gzipSync } from "node:zlib";

import type { HexShape } from "../src/game-rules/maproom/range.js";
import type { SightSource } from "../src/game-rules/maproom/sight.js";
import {
  baseNumber,
  cellNumber,
  sightVersion,
  versionOfNumbers,
  type SightChanges,
} from "../src/game-rules/maproom/sightCells.js";
import { SightCountGrid } from "../src/services/maproom/sight/sightGrid.js";
import { playerPart } from "../src/services/maproom/sight/sightHistory.js";

/**
 * What `/worldmapv2/sight` sends, the lists of before against what changed
 * (`docs/design/fog-of-war.md` §5.2), for made-up alliances of about 1,000,
 * 5,000 and 17,000 bases: bytes, bytes gzipped, and the time the server takes
 * to make the answer once the alliance is in memory (no database, no network).
 *
 *   cd server && bun scripts/sightSizes.ts
 *
 * Empires are grown outward from random main yards, each base within four
 * cells of another, as a player takes the cells their Flingers reach.
 */

const WORLD = 800;
const TIMES = 25;

/** mulberry32: the same alliances on every run. */
let seed = 7;
const rand = (): number => {
  seed = (seed + 0x6d2b79f5) >>> 0;
  let t = seed;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const near = (value: number): number => (value + Math.round((rand() * 2 - 1) * 4) + WORLD) % WORLD;
const outpost = (x: number, y: number): SightSource => ({ x, y, reach: 1 + Math.floor(rand() * 4) });

const empire = (bases: number, taken: Set<number>): SightSource[] => {
  const home = { x: Math.floor(rand() * WORLD), y: Math.floor(rand() * WORLD), reach: [4, 6, 8, 10][Math.floor(rand() * 4)]! };
  const mine = [home];
  for (let tries = 0; mine.length < bases && tries < bases * 50; tries++) {
    const from = mine[Math.floor(rand() * mine.length)]!;
    const [x, y] = [near(from.x), near(from.y)];
    if (taken.has(cellNumber(x, y))) continue;
    taken.add(cellNumber(x, y));
    mine.push(outpost(x, y));
  }
  return mine;
};

/** The middle of `TIMES` runs, in ms. */
const timed = (work: () => unknown): number => {
  const runs = Array.from({ length: TIMES }, () => {
    const start = performance.now();
    work();
    return performance.now() - start;
  });
  return runs.sort((a, b) => a - b)[Math.floor(TIMES / 2)]!;
};

const rows: Record<string, string | number>[] = [];
const row = (bases: number, shape: HexShape, what: string, text: string, ms: number): void => {
  const gzipped = gzipSync(text).length;
  rows.push({ bases, hexes: shape, answer: what, bytes: text.length, gzipped, "server ms": ms.toFixed(2) });
};

for (const shape of ["flat", "pointy"] as const) {
  for (const size of [1_000, 5_000, 17_000]) {
    const taken = new Set<number>();
    const members = Math.min(100, Math.max(20, Math.round(size / 170)));
    const empires = Array.from({ length: members }, () => empire(Math.round(size / members), taken));
    const bases = empires.flat();
    const own = empires[0]!;
    const fill = (): SightCountGrid => {
      const grid = new SightCountGrid(shape);
      for (const base of bases) {
        grid.addSource(base, 1);
        grid.addRevealed(base, 1);
      }
      grid.startHistory();
      return grid;
    };

    const lists = (): string => {
      const cells = (list: readonly SightSource[]) => list.map(({ x, y }) => ({ x, y }));
      const sources = [
        ...own.map((base) => ({ ...base, kind: "own" })),
        ...bases.map((base) => ({ ...base, kind: "ally" })),
      ];
      return JSON.stringify({ error: 0, sv: "1a2b3c4d", sources, revealed: [...cells(own), ...cells(bases)] });
    };
    row(bases.length, shape, "before: every answer", lists(), timed(lists));

    const answer = (grid: SightCountGrid, held?: { own: string; ally: string }): { text: string; own: string; ally: string } => {
      const numbers = own.map(({ x, y, reach }) => baseNumber(x, y, reach));
      const version = versionOfNumbers(numbers);
      const mine = playerPart(1, "own", held?.own, version, Uint32Array.from(numbers).sort());
      const sv = sightVersion({ own: version, att: "0", ally: grid.version });
      const ally = grid.since(held?.ally);
      const changes: SightChanges = { sv, ...(mine && { own: mine }), ...(ally && { ally }) };
      return { text: JSON.stringify({ error: 0, ...changes }), own: version, ally: grid.version };
    };

    const grids = Array.from({ length: TIMES + 1 }, fill);
    const grid = grids.pop()!;
    const first = answer(grid);
    row(bases.length, shape, "now: whole, first member", first.text, timed(() => answer(grids.pop()!)));
    row(bases.length, shape, "now: whole, next members", first.text, timed(() => answer(grid)));
    row(bases.length, shape, "now: nothing changed", answer(grid, first).text, timed(() => answer(grid, first)));

    // A mate takes a cell at the edge of the alliance's ground; then ten more (20 seconds of a busy evening).
    const take = (): void => {
      for (;;) {
        const from = bases[Math.floor(rand() * bases.length)]!;
        const next = outpost(near(from.x), near(from.y));
        const before = grid.version;
        grid.addSource(next, 1);
        grid.addRevealed(next, 1);
        if (grid.version !== before) return;
      }
    };
    let held = first;
    const step = (count: number): string => {
      for (let i = 0; i < count; i++) take();
      return answer(grid, held).text;
    };
    row(bases.length, shape, "now: one outpost more", step(1), timed(() => answer(grid, held)));
    held = answer(grid, held);
    row(bases.length, shape, "now: ten outposts more", step(10), timed(() => answer(grid, held)));
  }
}
console.table(rows);
