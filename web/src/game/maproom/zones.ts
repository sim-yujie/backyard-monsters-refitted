import { AREA_ZONE_SIZE, WORLD_HEIGHT, WORLD_WIDTH } from "@/config";
import { zoneId, zoneOrigin } from "@/api/maproom";
import { wrapCol, wrapGap, wrapInto, wrapRow, type Lap } from "./wrap";

/**
 * Zone geometry for Map Room 2.
 *
 * The world is divided into 10 x 10 zones aligned to multiples of 10, keyed by
 * `zoneX * 10000 + zoneY` exactly as the Flash client keyed them
 * (docs/specs/maproom2.md §2). The server then answers with 11 x 11 cells
 * covering `x..x+10` inclusive, so neighbouring zones overlap by one row and
 * one column. The overlap is harmless — the extra row is simply written twice —
 * but it means a cell is *covered* by up to four zones while it *belongs* to
 * exactly one, the one at `floor(x / 10) * 10`. Everything here uses the
 * belongs-to zone so a cell is requested once rather than four times.
 */

/** An inclusive rectangle of cells. */
export interface CellRange {
  minCol: number;
  maxCol: number;
  minRow: number;
  maxRow: number;
}

/** One zone: its cache key and the origin sent to `getarea`. */
export interface ZoneRef {
  id: number;
  originX: number;
  originY: number;
}

/** Zones across and down the world: 80 x 80 for an 800 x 800 grid. */
export const ZONE_COLUMNS = Math.ceil(WORLD_WIDTH / AREA_ZONE_SIZE);
export const ZONE_ROWS = Math.ceil(WORLD_HEIGHT / AREA_ZONE_SIZE);

/** The zone a cell belongs to. */
export const zoneFor = (x: number, y: number): ZoneRef => {
  const originX = zoneOrigin(x);
  const originY = zoneOrigin(y);
  return { id: zoneId(originX, originY), originX, originY };
};

/** A zone, and the lap of the endless map it is seen on (`wrap.ts`). */
export interface ZoneImage extends ZoneRef {
  readonly lap: Lap;
}

/** Recovers a zone from its id, the inverse of `zoneId`. */
export const zoneFromId = (id: number): ZoneRef => ({
  id,
  originX: Math.floor(id / 10000) * AREA_ZONE_SIZE,
  originY: (id % 10000) * AREA_ZONE_SIZE,
});

/**
 * Every zone touching a range of view cells, each once, with its real id and
 * origin and the lap it is seen on: a range past the world's edge goes on with
 * the zones of the other side (`wrap.ts`). A range larger than the world keeps
 * the images nearest its middle.
 *
 * Returned in row-major order; callers that care about fetch order sort by
 * `zonePriority` instead.
 */
export const zoneImagesForRange = (range: CellRange): ZoneImage[] => {
  const zones: ZoneImage[] = [];
  const columns = zoneSteps(range.minCol, range.maxCol, ZONE_COLUMNS);
  const rows = zoneSteps(range.minRow, range.maxRow, ZONE_ROWS);
  for (const column of columns) {
    const originX = wrapInto(column, ZONE_COLUMNS) * AREA_ZONE_SIZE;
    for (const row of rows) {
      const originY = wrapInto(row, ZONE_ROWS) * AREA_ZONE_SIZE;
      const lap = { col: Math.floor(column / ZONE_COLUMNS), row: Math.floor(row / ZONE_ROWS) };
      zones.push({ id: zoneId(originX, originY), originX, originY, lap });
    }
  }
  return zones;
};

/** The zones of {@link zoneImagesForRange}, for callers that only fetch or count them. */
export const zonesForRange = (range: CellRange): ZoneRef[] =>
  zoneImagesForRange(range).map(({ id, originX, originY }) => ({ id, originX, originY }));

/** The view zone numbers a span of cells touches, at most `count` (the whole world) round its middle. */
const zoneSteps = (min: number, max: number, count: number): number[] => {
  const last = Math.floor(max / AREA_ZONE_SIZE);
  let first = Math.floor(min / AREA_ZONE_SIZE);
  if (!(max >= min)) return [];
  let total = last - first + 1;
  if (total > count) {
    first += Math.floor((total - count) / 2);
    total = count;
  }
  return Array.from({ length: total }, (_, index) => first + index);
};

/** The cell at the middle of a zone, used to measure distance to the viewport. */
export const zoneCentre = (zone: ZoneRef): { x: number; y: number } => ({
  x: zone.originX + AREA_ZONE_SIZE / 2,
  y: zone.originY + AREA_ZONE_SIZE / 2,
});

/**
 * Ordering key for the request queue: squared cell distance from a point.
 *
 * Squared because only the order matters and a square root per comparison is
 * wasted work. Not hex distance either — the queue only needs "nearer the
 * middle of the screen first", and the viewport is a rectangle, so plain
 * Euclidean distance in cell space is the honest measure. The short way round,
 * so a zone just across the world's edge is as near as it looks.
 */
export const zonePriority = (zone: ZoneRef, centre: { x: number; y: number }): number => {
  const middle = zoneCentre(zone);
  const dx = wrapGap(middle.x, centre.x, WORLD_WIDTH);
  const dy = wrapGap(middle.y, centre.y, WORLD_HEIGHT);
  return dx * dx + dy * dy;
};

/** The zone of a view cell, whichever lap it is on. */
export const zoneAcross = (x: number, y: number): ZoneRef => zoneFor(wrapCol(x), wrapRow(y));

/** The centre cell of a range. */
export const rangeCentre = (range: CellRange): { x: number; y: number } => ({
  x: (range.minCol + range.maxCol) / 2,
  y: (range.minRow + range.maxRow) / 2,
});

/** True when a cell is inside the world. */
export const inWorld = (x: number, y: number): boolean =>
  x >= 0 && x < WORLD_WIDTH && y >= 0 && y < WORLD_HEIGHT;
