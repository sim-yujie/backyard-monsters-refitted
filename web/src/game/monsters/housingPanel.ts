import type { BaseLoadResponse } from "@/api/types";
import { housedRows, type HousedRow, type HousingBuildingRow } from "./housing";

/**
 * The figures of the Housing panel (#170, mock-up R-Housing): the space bar
 * split into one block per Housing and the army as pictures, biggest space
 * first. No "waiting for room" card: a monster that hatches with no room waits
 * in its hatchery unannounced, as in Flash (owner, 16 Dec 2026). The arithmetic under them is
 * `housing.ts`'s, the same the Monsters screen's header and the server use.
 */

/** One Housing's block in the space bar. */
export interface HousingBlock {
  readonly id: number;
  /** What it houses now; 0 while it is built or too damaged. */
  readonly capacity: number;
  /** The share of the army it holds: the army fills the Housings in id order. */
  readonly used: number;
  /** 0 to 1 of its own capacity; 1 for a block the army overflows. */
  readonly fraction: number;
}

/**
 * The army spread over the Housings in id order, each filled before the next:
 * one block per Housing, as the mock-up draws it. Housing is one shared pool
 * (`housingCapacity`); the split only says how full the pool is in pieces the
 * player can point at.
 */
export const housingBlocks = (
  buildings: readonly HousingBuildingRow[],
  used: number,
): HousingBlock[] => {
  let left = Math.max(0, used);
  return buildings.map((row) => {
    const share = Math.min(left, row.capacity);
    left -= share;
    return {
      id: row.id,
      capacity: row.capacity,
      used: share,
      fraction: row.capacity > 0 ? share / row.capacity : 0,
    };
  });
};

/** The one room size every Housing shares, or null when they differ or one houses nothing. */
export const sharedRoom = (buildings: readonly HousingBuildingRow[]): number | null => {
  const first = buildings[0]?.capacity;
  if (first === undefined || first <= 0) return null;
  return buildings.every((row) => row.capacity === first) ? first : null;
};

/** The army as the panel's pictures: biggest space first, then by list order. */
export const livingHere = (save: BaseLoadResponse): HousedRow[] =>
  housedRows(save)
    .map((row, index) => ({ row, index }))
    .sort((a, b) => b.row.total - a.row.total || a.index - b.index)
    .map(({ row }) => row);
