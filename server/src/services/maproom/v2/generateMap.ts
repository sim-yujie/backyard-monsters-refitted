import alea from "alea";

import { MapRoom2, Terrain } from "../../../enums/MapRoom.js";
import { createNoise2D, type NoiseFunction2D as Noise } from "simplex-noise";

import {
  NOISE_SCALE,
  WORLD_SIZE,
  EDGE_TRANSITION_WIDTH,
  TERRAIN_SCALE,
} from "../../../config/MapRoom2Config.js";

const noiseCache = new Map<string, Noise>();

/**
 * Returns a simplex noise function for the given seed.
 * Cached at module level - identical seeds always return the same instance.
 */
export const generateNoise = (seed: string): Noise => {
  let noise = noiseCache.get(seed);

  if (!noise) {
    noise = createNoise2D(alea(seed));
    noiseCache.set(seed, noise);
  }
  return noise;
};

/**
 * Calculates the terrain height of a cell based on noise values, with a smooth transition near the edges.
 *
 * @param {Noise} noise - The noise generator instance.
 * @param {number} cellX - The x-coordinate of the cell.
 * @param {number} cellY - The y-coordinate of the cell.
 * @returns {number} - The calculated terrain height for the cell.
 */
export const getTerrainHeight = (noise: Noise, cellX: number, cellY: number) => {
  // The distance of x from the far edge of the world
  const distanceXFromLimit = WORLD_SIZE[0] - 1 - cellX;
  const distanceYFromLimit = WORLD_SIZE[1] - 1 - cellY;

  // Apply world edge smoothing if the cell is within EDGE_TRANSITION_WIDTH distance from the edge
  let edgeXDistance = Math.min(cellX, distanceXFromLimit);
  let edgeYDistance = Math.min(cellY, distanceYFromLimit);

  // Get the noise value for the cell
  let smoothHeightNoise = smoothHeight(noise, cellX, cellY);

  if (edgeYDistance <= EDGE_TRANSITION_WIDTH) {
    
    if (distanceYFromLimit > cellY) {
      edgeYDistance = edgeYDistance * -1;
    }
    // Get the noise value for the top edge of the transition zone
    const smoothTopNoiseEdge = smoothHeight(
      noise,
      cellX,
      EDGE_TRANSITION_WIDTH
    );

    // Get the noise value for the bottom edge (far edge) of the transition zone
    const smoothedBottomNoiseFarEdge = smoothHeight(
      noise,
      cellX,
      WORLD_SIZE[1] - EDGE_TRANSITION_WIDTH - 1
    );

    // Calculate the interpolation factor based on how close we are to the far edge
    const factor = edgeYDistance / EDGE_TRANSITION_WIDTH;

    // Perform linear interpolation (lerp) between the two edge noise values
    const edgeNoiseBlend =
      smoothTopNoiseEdge * (1 - factor) + smoothedBottomNoiseFarEdge * factor;

    // Blend the interpolated edge noise with the original noise value
    smoothHeightNoise = (smoothHeightNoise + edgeNoiseBlend) / 3;
  } else if (edgeXDistance <= EDGE_TRANSITION_WIDTH) {
    if (distanceXFromLimit > cellY) edgeXDistance = edgeXDistance * -1;

    // Get the noise value for the top edge of the transition zone
    const smoothTopNoiseEdge = smoothHeight(
      noise,
      EDGE_TRANSITION_WIDTH,
      cellY
    );

    // Get the noise value for the bottom edge (far edge) of the transition zone
    const smoothedBottomNoiseFarEdge = smoothHeight(
      noise,
      WORLD_SIZE[1] - EDGE_TRANSITION_WIDTH - 1,
      cellY
    );

    // Calculate the interpolation factor based on how close we are to the far edge
    const factor = edgeXDistance / EDGE_TRANSITION_WIDTH;

    // Perform linear interpolation (lerp) between the two edge noise values
    const edgeNoiseBlend =
      smoothTopNoiseEdge * (1 - factor) + smoothedBottomNoiseFarEdge * factor;

    // Blend the interpolated edge noise with the original noise value
    smoothHeightNoise = (smoothHeightNoise + edgeNoiseBlend) / 3;
  }

  return terrainHeight(smoothHeightNoise);
};

const terrainHeight = (smoothHeightNoise: number): number => {
  let height = Math.round((smoothHeightNoise + 1) * TERRAIN_SCALE);
  height += 18;

  if (height === Terrain.RESERVED) height = Terrain.SAND1;
  else height += 10;

  return height;
};

/**
 * Smooths the height value by averaging the values of the surrounding cells.
 *
 * @param {Noise} noise - The noise generator instance.
 * @param {number} cellX - The x-coordinate.
 * @param {number} cellY - The y-coordinate.
 * @returns {number} - The smoothed height value.
 */
const smoothHeight = (noise: Noise, cellX: number, cellY: number) => {
  const scale = NOISE_SCALE;
  const noiseAt = (dx: number, dy: number) => noise(dx / scale, dy / scale);

  const topCellY = cellY - 1 < 0 ? MapRoom2.HEIGHT - cellY - 1 : cellY - 1;
  const rightCellX = cellX - 1 < 0 ? MapRoom2.HEIGHT - cellX - 1 : cellX - 1;
  return average(noiseAt(cellX, cellY), noiseAt(cellX, topCellY), noiseAt(rightCellX, cellY));
};

const average = (current: number, top: number, left: number) => (top + left) / 4 + current / 4;

/**
 * MR2 terrain on a smaller wraparound grid. The interior uses the same noise,
 * smoothing and elevation bands. At either seam blend the two neighbouring
 * copies of the noise field, including both axes together at the corners.
 */
export function wrappedTerrain(seed: string, size: number) {
  const noise = generateNoise(seed);
  const edge = EDGE_TRANSITION_WIDTH;
  const axis = (n: number) => {
    const cell = ((n % size) + size) % size;
    const t = Math.max(0, Math.min(1, (cell - size + 2 * edge) / (2 * edge)));
    return { at: cell / NOISE_SCALE, other: (cell - size) / NOISE_SCALE, weight: t * t * (3 - 2 * t) };
  };
  const sample = (x: number, y: number) => {
    const col = axis(x);
    const row = axis(y);
    const across = (at: number) => noise(col.at, at) * (1 - col.weight) + noise(col.other, at) * col.weight;
    return across(row.at) * (1 - row.weight) + across(row.other) * row.weight;
  };
  return (x: number, y: number) => terrainHeight(average(sample(x, y), sample(x, y - 1), sample(x - 1, y)));
}
