import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { CAVE_FOOTPRINT, CAVE_SPOT } from "@/game/inferno/cave";
import { RIFT_SPOT } from "@/game/wasteland/riftSpot";
import { PlacementGrid } from "./BuildPlacement";
import { cameraReach } from "./cameraReach";
import { DECORATION_HEIGHT, DECORATION_WIDTH, KEPT_FREE, onKeptGround } from "./decorationArea";
import { toIso, yardToWorld } from "./YardGrid";
import { readYard, type Yard } from "./yardModel";
import type { BaseLoadResponse } from "@/api/types";

const FLAG = 28;
const CANNON = 20;

const yardOf = (buildings: Record<string, object> = {}, more: object = {}, foreign = false): Yard =>
  readYard(
    {
      type: "main",
      savetime: 1,
      currenttime: 1,
      storedata: {},
      buildingdata: { "0": { id: 0, t: 14, X: -65, Y: -65, l: 5 }, ...buildings },
      ...more,
    } as unknown as BaseLoadResponse,
    { foreign },
  );

describe("the decoration area", () => {
  it("is the server's own, rectangle for rectangle", () => {
    const source = readFileSync(
      fileURLToPath(new URL("../../../../server/src/services/yardplanner/decorationArea.ts", import.meta.url)),
      "utf8",
    );
    const spots = [...source.matchAll(/\{ x: (-?\d+), y: (-?\d+), w: (\d+), h: (\d+) \}/g)].map((found) => ({
      x: Number(found[1]),
      y: Number(found[2]),
      w: Number(found[3]),
      h: Number(found[4]),
    }));
    expect(spots).toEqual(KEPT_FREE);
    expect(source).toContain(`DECORATION_WIDTH = ${DECORATION_WIDTH};`);
    expect(source).toContain(`DECORATION_HEIGHT = ${DECORATION_HEIGHT};`);
  });

  it("keeps the cave's whole footprint and the rift's foot free", () => {
    expect(KEPT_FREE).toContainEqual({ ...CAVE_SPOT, w: CAVE_FOOTPRINT.width, h: CAVE_FOOTPRINT.height });
    expect(onKeptGround(RIFT_SPOT.x, RIFT_SPOT.y, 5, 5)).toBe(true);
  });
});

describe("putting a decoration down past the line", () => {
  it("is allowed on the main yard, for decorations only, off kept ground and off each other", () => {
    const grid = new PlacementGrid(yardOf({ "1": { id: 1, t: FLAG, X: 900, Y: 0 } }));
    expect(grid.check(FLAG, 700, -600).problem).toBeNull();
    expect(grid.check(FLAG, 1605, 0).problem).toBe("outOfBounds");
    expect(grid.check(FLAG, -1100, -100).problem).toBe("keptFree");
    expect(grid.check(FLAG, 910, 10)).toMatchObject({ problem: "overlap", blockedBy: 1 });
    expect(grid.check(CANNON, 700, -600).problem).toBe("outOfBounds");
  });

  it("is not on an outpost or an Inferno yard", () => {
    for (const type of ["outpost", "inferno"]) {
      expect(new PlacementGrid(yardOf({}, { type })).check(FLAG, 700, -600).problem).toBe("outOfBounds");
    }
  });

  it("holds a building off a decoration the plot has grown over", () => {
    const grown = yardOf({ "1": { id: 1, t: FLAG, X: 700, Y: 0 } }, { storedata: { ENL: { q: 6 } } });
    expect(new PlacementGrid(grown).check(CANNON, 680, -20)).toMatchObject({ problem: "overlap", blockedBy: 1 });
  });
});

describe("cameraReach", () => {
  it("is the yard's own world while every decoration is inside", () => {
    const yard = yardOf({ "1": { id: 1, t: FLAG, X: 480, Y: 380 } });
    expect(cameraReach(yard)).toEqual({ x: 0, y: 0, width: yard.bounds.width, height: yard.bounds.height });
  });

  it("holds a decoration at any end of the area, on the own yard and a visited one", () => {
    for (const foreign of [false, true]) {
      for (const [X, Y] of [[-1620, -1300], [1600, -1300], [1600, 1280], [-1620, 1280]] as const) {
        const yard = yardOf({ "1": { id: 1, t: FLAG, X, Y } }, {}, foreign);
        const reach = cameraReach(yard);
        const at = yardToWorld(yard.bounds, X, Y);
        expect(at.x).toBeGreaterThan(reach.x + 300);
        expect(at.x).toBeLessThan(reach.x + reach.width - 300);
        expect(at.y).toBeGreaterThan(reach.y + 300);
        expect(at.y).toBeLessThan(reach.y + reach.height - 300);
      }
    }
  });

  it("roams the whole area while one may be put down", () => {
    const yard = yardOf();
    const reach = cameraReach(yard, true);
    const right = toIso(1620, -1300).x + yard.bounds.originX;
    expect(reach.x + reach.width).toBeGreaterThan(right);
    // The ground is painted 5,000 px past the world (`YardGround.ts` GROUND_MARGIN).
    expect(-reach.x).toBeLessThan(5_000);
    expect(-reach.y).toBeLessThan(5_000);
  });
});
