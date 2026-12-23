import { WORLD_HEIGHT, WORLD_WIDTH } from "@/config";
import { mapRoomGrid, type OffsetCell, type Point } from "@/game/HexGrid";
import type { CellRange } from "./zones";

/**
 * Map Room 2's world has no edge: past column 799 comes column 0 again, and past row 799 row 0
 * (beta 13). The camera simply goes on, in **view** coordinates that may run below 0 or past the
 * world's size; this file is the one place that turns those into the **real** cells (0 to 799)
 * the store, the server, the links and every popup speak.
 *
 * - A *lap* is one whole world: view cell = real cell + lap x the world's size. Lap 0 is the map as
 *   it always was.
 * - An *image* of a cell is that cell drawn on some lap. The zoom floor (`wrapMinZoom`) keeps the
 *   view smaller than the world, so of any cell at most one image is ever on screen.
 *
 * The world's size is even both ways, so a cell keeps its hex parity (odd columns or rows half a
 * step over) on every lap and the hexes join at the seam.
 */

/** `value` brought into 0..size-1 (whole or not). */
export const wrapInto = (value: number, size: number): number => {
  const rest = value % size;
  // Adding 0 turns -0 into 0, which would read as another number in a key.
  return (rest < 0 ? rest + size : rest) + 0;
};

export const wrapCol = (col: number): number => wrapInto(col, WORLD_WIDTH);
export const wrapRow = (row: number): number => wrapInto(row, WORLD_HEIGHT);

/** The real cell a view cell stands for. */
export const realCell = (cell: OffsetCell): OffsetCell => ({ col: wrapCol(cell.col), row: wrapRow(cell.row) });

/** Which lap a view cell is on. */
export const lapOfCell = (cell: OffsetCell): Lap => ({
  col: Math.floor(cell.col / WORLD_WIDTH) + 0,
  row: Math.floor(cell.row / WORLD_HEIGHT) + 0,
});

export interface Lap {
  readonly col: number;
  readonly row: number;
}

export const LAP_ZERO: Lap = { col: 0, row: 0 };

/** One lap in map pixels. Not `worldBounds`, which adds the last cells' overhang. */
export const lapSize = (): { width: number; height: number } => ({
  width: mapRoomGrid.colStep * WORLD_WIDTH,
  height: mapRoomGrid.rowStep * WORLD_HEIGHT,
});

/** How far a lap is drawn from lap 0, in map pixels. */
export const lapOffset = (lap: Lap): Point => {
  const size = lapSize();
  return { x: lap.col * size.width + 0, y: lap.row * size.height + 0 };
};

/** Along one axis: how far (whole laps of `size`) to move `at` so it lies nearest `centre`. */
export const lapShift = (at: number, centre: number, size: number): number => size * Math.round((centre - at) / size) + 0;

/** The image of a map point (any lap) nearest `centre`: the shortest way there, across the edge or not. */
export const nearestImage = (point: Point, centre: Point): Point => {
  const size = lapSize();
  return {
    x: point.x + lapShift(point.x, centre.x, size.width),
    y: point.y + lapShift(point.y, centre.y, size.height),
  };
};

/** The same map point on lap 0. */
export const realPoint = (point: Point): Point => {
  const size = lapSize();
  // The first column's cells reach half a cell left of 0; they belong to lap 0 all the same.
  const halfCol = mapRoomGrid.colStep / 2;
  const halfRow = mapRoomGrid.rowStep / 2;
  return {
    x: wrapInto(point.x + halfCol, size.width) - halfCol,
    y: wrapInto(point.y + halfRow, size.height) - halfRow,
  };
};

/** The shortest distance along one axis of the world, in cells. */
export const wrapGap = (a: number, b: number, size: number): number => {
  const gap = wrapInto(Math.abs(a - b), size);
  return Math.min(gap, size - gap);
};

/** Whether a view range reaches past lap 0's edge. */
export const leavesWorld = (range: CellRange): boolean =>
  range.minCol < 0 || range.minRow < 0 || range.maxCol >= WORLD_WIDTH || range.maxRow >= WORLD_HEIGHT;

/** Every lap a view range touches: one away from the edge, two at an edge, four at a corner. */
export const lapsIn = (range: CellRange): Lap[] => {
  const first = lapOfCell({ col: range.minCol, row: range.minRow });
  const last = lapOfCell({ col: range.maxCol, row: range.maxRow });
  const laps: Lap[] = [];
  for (let col = first.col; col <= last.col; col++) {
    for (let row = first.row; row <= last.row; row++) laps.push({ col, row });
  }
  return laps;
};

/**
 * `any(col, row)` for some cell of a view range, asked in real cells on a grid of at most about
 * `probes` of them ("is any water in sight", which only decides whether a clock runs).
 */
export const someCell = (
  range: CellRange,
  width: number,
  height: number,
  probes: number,
  any: (col: number, row: number) => boolean,
): boolean => {
  const x0 = Math.floor(range.minCol);
  const y0 = Math.floor(range.minRow);
  const x1 = Math.min(Math.ceil(range.maxCol), x0 + width - 1);
  const y1 = Math.min(Math.ceil(range.maxRow), y0 + height - 1);
  if (x1 < x0 || y1 < y0) return false;
  const stride = Math.max(1, Math.ceil(Math.sqrt(((x1 - x0 + 1) * (y1 - y0 + 1)) / probes)));
  for (let y = y0; y <= y1; y += stride) {
    const row = wrapInto(y, height);
    for (let x = x0; x <= x1; x += stride) if (any(wrapInto(x, width), row)) return true;
  }
  return false;
};

/**
 * Cells of the world always kept out of the view, across and down, however far out it zooms. The
 * range drawn reaches a few cells past the screen and is made of whole 10-cell zones; with this
 * many to spare no zone is ever wanted at two images at once.
 */
export const SPARE_CELLS = 40;

/**
 * The furthest the map may zoom out: `seen` (the flat screen area on show, CSS pixels) stays that
 * much smaller than the world both ways, so no cell is seen twice. Never below `floor`.
 */
export const wrapMinZoom = (seen: { width: number; height: number }, floor: number): number =>
  Math.max(
    floor,
    seen.width / ((WORLD_WIDTH - SPARE_CELLS) * mapRoomGrid.colStep),
    seen.height / ((WORLD_HEIGHT - SPARE_CELLS) * mapRoomGrid.rowStep),
  );

/** The furthest lap the camera may stand on before it is brought back whatever is on screen. */
export const MAX_LAP = 4;

/**
 * How far to move the camera to stand on lap 0 again, in map pixels, or null to leave it. The
 * camera's numbers must not grow for ever, but the painted ground scatters its flowers and pebbles
 * by view position, so lap 0's differ a little from the next lap's: it waits until nobody can see
 * them change (`hidden`: a jump just replaced the whole picture), or until the numbers got large.
 */
export const lapHome = (centre: Point, hidden: boolean): Point | null => {
  const size = lapSize();
  const col = Math.floor(centre.x / size.width);
  const row = Math.floor(centre.y / size.height);
  if (col === 0 && row === 0) return null;
  if (!hidden && Math.abs(col) <= MAX_LAP && Math.abs(row) <= MAX_LAP) return null;
  return { x: -col * size.width + 0, y: -row * size.height + 0 };
};
