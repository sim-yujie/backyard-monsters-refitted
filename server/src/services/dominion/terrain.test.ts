import { expect, test } from "bun:test";
import { EDGE_TRANSITION_WIDTH } from "../../config/MapRoom2Config.js";
import { Terrain } from "../../enums/MapRoom.js";
import { generateNoise, getTerrainHeight, wrappedTerrain } from "../maproom/v2/generateMap.js";
import { landFeatureAt } from "../maproom/v2/landFeature.js";
import { chooseBotTarget } from "./bots.js";
import { play } from "./play.js";
import { HOUR } from "./rules.js";
import { coord, isLand, SIZE, TERRAIN_SEED, terrainAt } from "./terrain.js";
import { advanceEconomy, economySources, groundAt, newWorld, siteAt, wild, type World } from "./world.js";

const start = 1_900_000_000;

test("MR2 heights agree away from seams and repeat across all four edges", () => {
  const noise = generateNoise(TERRAIN_SEED);
  const sample = wrappedTerrain(TERRAIN_SEED, SIZE);
  const interior = (v: number) => v > EDGE_TRANSITION_WIDTH && v < SIZE - 2 * EDGE_TRANSITION_WIDTH;
  let water = 0;
  let rivers = 0;
  for (let id = 0; id < SIZE * SIZE; id++) {
    const { x, y } = coord(id);
    const tile = terrainAt(id);
    expect(sample(x - SIZE, y + SIZE)).toBe(tile.height);
    expect(sample(x + SIZE, y - SIZE)).toBe(tile.height);
    if (interior(x) && interior(y)) expect(tile.height).toBe(getTerrainHeight(noise, x, y));
    if (tile.height <= Terrain.WATER3) {
      water++;
      expect(tile).toEqual({ x, y, height: tile.height });
    } else {
      expect(tile.lf ?? 0).toBe(landFeatureAt(TERRAIN_SEED, x, y, tile.height));
      if (tile.rv) rivers++;
    }
  }
  expect(water).toBe(219);
  expect(rivers).toBeGreaterThan(0);
});

test("every free land tile is a camp and all home and starter pairs are on land", () => {
  const w = newWorld(start);
  expect(w.seats).toHaveLength(16);
  for (const [slot, seat] of w.seats.entries()) {
    expect(siteAt(w, seat.home)).toMatchObject({ kind: "main", owner: slot });
    expect(siteAt(w, seat.home + 1)).toMatchObject({ kind: "wild", seed: 0 });
    if (seat.bot) expect(chooseBotTarget(w, slot, false)?.id).toBe(seat.home + 1);
  }
  for (let id = 0; id < SIZE * SIZE; id++) {
    const site = siteAt(w, id);
    if (!isLand(terrainAt(id))) expect(site).toBeUndefined();
    else expect(site?.kind).toBe(w.seats.some(s => s.home === id) ? "main" : "wild");
  }
});

test("old saves retain productive outposts and raid progress while vacant camps become water", async () => {
  const w = newWorld(start);
  delete w.terrainVersion;
  const untouched = 8;
  const post = 9;
  const damaged = 10;
  for (const id of [untouched, post, damaged]) expect(isLand(terrainAt(id))).toBe(false);
  w.sites[untouched] = wild(untouched, 1);
  w.sites[post] = { ...wild(post, 1), kind: "outpost", owner: 0, kit: 1 };
  w.sites[damaged] = { ...wild(damaged, 2), lastHit: start, damage: 70 };
  const result = await play(w, { kind: "open" }, start);
  expect(result.ground).toContainEqual(terrainAt(untouched));
  expect(result.cells.find(c => c.id === post)).toMatchObject({ kind: "outpost", mine: true, height: 151, lf: 1 });
  expect(result.cells.find(c => c.id === damaged)).toMatchObject({ kind: "wild", damage: 70, height: 119 });
  expect(economySources(w, 0).outposts[0]).toMatchObject({ height: 151, land: 1 });
  const loaded: World = JSON.parse(JSON.stringify(w));
  expect(loaded.terrainVersion).toBe(1);
  expect(siteAt(loaded, untouched)).toBeUndefined();
  advanceEconomy(loaded, start + 12 * HOUR);
  expect(siteAt(loaded, damaged)).toBeUndefined();
  expect(groundAt(damaged, loaded)).toEqual(terrainAt(damaged));
  expect(groundAt(post, loaded)).toMatchObject({ height: 151, lf: 1 });
});
