import { Terrain } from "../../enums/MapRoom.js";
import { LandFeature, type LandFeatureId } from "../../game-rules/combat/landFeatures.js";
import { wrappedTerrain } from "../maproom/v2/generateMap.js";
import { landFeatureAt } from "../maproom/v2/landFeature.js";
import { buildRiverNetworkFromHeights } from "../maproom/v2/rivers.js";

export const SIZE = 32;
export const coord = (id: number) => ({ x: id % SIZE, y: Math.floor(id / SIZE) });

// All Beta 13 rooms use the same map. This seed puts all 16 fixed starts
// and their neighbouring training camps on natural land.
export const TERRAIN_SEED = "dominion-43371";

export interface Ground {
  readonly x: number;
  readonly y: number;
  readonly height: number;
  readonly lf?: LandFeatureId;
  readonly rv?: number;
}

function buildTerrain(): Ground[] {
  const heightAt = wrappedTerrain(TERRAIN_SEED, SIZE);
  const heights = Int16Array.from({ length: SIZE * SIZE }, (_, id) => {
    const { x, y } = coord(id);
    return heightAt(x, y);
  });
  const { rv } = buildRiverNetworkFromHeights(TERRAIN_SEED, "flat", { width: SIZE, height: SIZE }, heights);
  return Array.from(heights, (height, id) => {
    const { x, y } = coord(id);
    const lf = landFeatureAt(TERRAIN_SEED, x, y, height);
    return Object.freeze({ x, y, height, ...(lf && { lf }), ...(rv[id] && { rv: rv[id] }) });
  });
}

const ground = buildTerrain();
export const terrainAt = (id: number): Ground => ground[id]!;

/** Retain existing outpost yields and any occupied plot now surrounded by water. */
export function priorGround(id: number): Ground {
  const { x, y } = coord(id);
  const mix = ((x * 37 + y * 13) ^ (y * 29 + x * 5)) >>> 0;
  const lf = [LandFeature.FOREST, LandFeature.ROCKS, LandFeature.MARSH][mix % 11];
  return { x, y, height: 105 + mix % 51, ...(lf && { lf }) };
}

export const isLand = (cell: Ground): boolean => cell.height > Terrain.WATER3;
