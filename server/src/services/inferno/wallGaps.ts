import { footprintOf } from "../../game-data/buildingFootprints.js";

/**
 * Closing the wall gaps of a live Inferno yard, for Moloch's Pit floors made
 * from real player yards (`scripts/importPitFloors.ts`, owner 13 Dec 2026:
 * "close wall gaps").
 */

/** A live building as the import reads it: type, level, X, Y. */
export type LiveBuilding = readonly [t: number, l: number, x: number, y: number];

const BLOCK = 17;
const TRAP = 24;
/** A wall block's side, yard units. */
const CELL = 20;
/** The plot's corners for a 20 x 20 piece (where the live yards' pieces stand). */
const PLOT = { x0: -500, x1: 480, y0: -400, y1: 380 };

type Box = readonly [x0: number, y0: number, x1: number, y1: number];

const boxesOf = (buildings: readonly LiveBuilding[], skip: (b: LiveBuilding) => boolean): Box[] =>
  buildings
    .filter((b) => !skip(b) && !footprintOf(b[0], "inferno").decoration)
    .map(([t, , x, y]) => {
      const { w, h } = footprintOf(t, "inferno");
      return [x, y, x + w, y + h] as const;
    });

const freeAt = (x: number, y: number, boxes: readonly Box[]): boolean =>
  !boxes.some(([x0, y0, x1, y1]) => x < x1 && x0 < x + CELL && y < y1 && y0 < y + CELL);

/**
 * Closes the wall gaps of a live yard: the blocks it adds, and its traps moved
 * out of them. Gaps are measured on each wall's own grid (live walls sit on
 * any 5 px offset).
 */
const closeGaps = (source: readonly LiveBuilding[]): LiveBuilding[] => {
  const key = (x: number, y: number) => `${x},${y}`;
  const walls = new Set(source.filter((b) => b[0] === BLOCK).map((b) => key(b[2], b[3])));
  const level = Math.max(1, ...source.filter((b) => b[0] === BLOCK).map((b) => b[1]));
  const solid = boxesOf(source, (b) => b[0] === TRAP);
  const add = new Map<string, readonly [number, number]>();
  const fill = (x: number, y: number) => add.set(key(x, y), [x, y]);
  for (const [t, , x, y] of source) {
    if (t !== BLOCK) continue;
    for (const [dx, dy] of [[1, 0], [0, 1]] as const) {
      for (const k of [2, 3]) {
        const mids = Array.from({ length: k - 1 }, (_, j) => [x + dx * CELL * (j + 1), y + dy * CELL * (j + 1)] as const);
        if (
          walls.has(key(x + dx * CELL * k, y + dy * CELL * k)) &&
          !mids.some(([mx, my]) => walls.has(key(mx, my))) &&
          mids.every(([mx, my]) => freeAt(mx, my, solid))
        )
          for (const [mx, my] of mids) fill(mx, my);
      }
    }
    for (const dy of [CELL, -CELL]) {
      if (walls.has(key(x + CELL, y + dy)) && !walls.has(key(x + CELL, y)) && !walls.has(key(x, y + dy))) {
        if (freeAt(x + CELL, y, solid)) fill(x + CELL, y);
        else if (freeAt(x, y + dy, solid)) fill(x, y + dy);
      }
    }
  }
  const blocks = [...add.values()].map(([x, y]): LiveBuilding => [BLOCK, level, x, y]);
  const inGap = ([, , x, y]: LiveBuilding) => blocks.some(([, , bx, by]) => bx < x + CELL && x < bx + CELL && by < y + CELL && y < by + CELL);
  // Every piece where it ends up; a trap in a gap moves (in order, so two never land on one spot).
  const kept: (LiveBuilding | null)[] = [...source];
  for (const [at, one] of source.entries()) {
    if (one[0] !== TRAP || !inGap(one)) continue;
    // The nearest free spot within 80 for the trap, on a 10 grid.
    const others = boxesOf([...kept.filter((b, i): b is LiveBuilding => b !== null && i !== at), ...blocks], () => false);
    let best: { d: number; x: number; y: number } | null = null;
    for (let dx = -80; dx <= 80; dx += 10) {
      for (let dy = -80; dy <= 80; dy += 10) {
        const x = one[2] + dx;
        const y = one[3] + dy;
        if (x < PLOT.x0 || x > PLOT.x1 || y < PLOT.y0 || y > PLOT.y1 || !freeAt(x, y, others)) continue;
        const d = dx * dx + dy * dy;
        if (!best || d < best.d) best = { d, x, y };
      }
    }
    kept[at] = best ? [one[0], one[1], best.x, best.y] : null;
  }
  const closed = [...kept.filter((b): b is LiveBuilding => b !== null), ...blocks];
  // A new block can make a new corner-only joint: go again until none is left.
  return blocks.length > 0 ? closeGaps(closed) : closed;
};

/**
 * Closes the wall gaps of a live yard (see {@link closeGaps}), paying for the
 * new blocks with the yard's loose ones where it has them (a block touching no
 * other block, farthest from the Under Hall first), so a floor keeps its
 * source's block count, the most its Under Hall allows, when it can.
 */
export const closeWallGaps = (source: readonly LiveBuilding[]): LiveBuilding[] => {
  const closed = closeGaps(source);
  const blocks = (list: readonly LiveBuilding[]) => list.filter((b) => b[0] === BLOCK);
  let extra = blocks(closed).length - blocks(source).length;
  if (extra <= 0) return closed;
  const hall = source.find((b) => b[0] === 14);
  const far = (b: LiveBuilding) => (hall ? Math.hypot(b[2] - hall[2], b[3] - hall[3]) : 0);
  const loose = blocks(closed)
    .filter((b) => !blocks(closed).some((o) => o !== b && Math.abs(o[2] - b[2]) <= CELL && Math.abs(o[3] - b[3]) <= CELL))
    .sort((a, b) => far(b) - far(a));
  const gone = new Set<LiveBuilding>();
  for (const b of loose) {
    if (extra-- <= 0) break;
    gone.add(b);
  }
  return closed.filter((b) => !gone.has(b));
};
