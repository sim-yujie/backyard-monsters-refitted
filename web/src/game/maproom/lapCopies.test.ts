// @vitest-environment jsdom
import { Container, Graphics } from "pixi.js";
import { describe, expect, it, vi } from "vitest";
import { mapRoomGrid, setHexShape } from "@/game/HexGrid";
import { TerrainRaster } from "./TerrainRaster";
import { LapCopies } from "./lapCopies";
import { LiveChunk, type LiveSource } from "./live/LiveChunk";
import { paintOrder } from "./ground";
import { lapSize, lapsIn } from "./wrap";

describe("LapCopies", () => {
  it("shows one layer on every lap in view, all from one picture, and only itself away from the edge", () => {
    const layer = new Graphics().rect(0, 0, 10, 10).fill(0xffffff);
    let made = 0;
    const copies = new LapCopies((index) => (made++, index === 0 ? layer : new Graphics(layer.context)));
    const shown = () => copies.container.children.filter((stand) => stand.visible).map((stand) => [stand.position.x, stand.position.y]);
    expect(shown()).toEqual([[0, 0]]);
    const size = lapSize();
    expect(copies.show(lapsIn({ minCol: -5, maxCol: 5, minRow: -5, maxRow: 5 }))).toBe(true);
    expect(shown()).toEqual([[-size.width, -size.height], [-size.width, 0], [0, -size.height], [0, 0]]);
    expect(copies.show(lapsIn({ minCol: 3, maxCol: 9, minRow: 0, maxRow: 5 }))).toBe(true);
    expect(shown()).toEqual([[0, 0]]);
    expect(copies.show(lapsIn({ minCol: 4, maxCol: 9, minRow: 0, maxRow: 5 }))).toBe(false);
    copies.show(lapsIn({ minCol: 795, maxCol: 805, minRow: 795, maxRow: 805 }));
    expect(made).toBe(4);
  });
});

describe("LiveChunk on another lap", () => {
  it("moves what lives on it, paint order included, and what is added later goes there too", () => {
    const ground = new Container();
    const source = { store: { getCell: () => undefined }, viewer: {}, nowSeconds: 0, groundReady: false } as unknown as LiveSource;
    const chunk = new LiveChunk({ id: 0, originX: 0, originY: 0 }, source, ground);
    const size = lapSize();
    const early = new Container();
    chunk.addGround(early, paintOrder(2, 3) + 0.6);
    chunk.moveTo({ x: size.width, y: -size.height });
    const late = new Container();
    chunk.addGround(late, paintOrder(2, 3) + 0.6);
    for (const object of [early, late]) {
      expect(object.position.x).toBe(size.width);
      expect(object.zIndex).toBeCloseTo(paintOrder(802, -797) + 0.6, 3);
    }
    chunk.moveTo({ x: 0, y: 0 });
    expect(early.position.x).toBe(0);
    expect(early.zIndex).toBeCloseTo(paintOrder(2, 3) + 0.6, 3);
  });
});

describe("the far raster across the edge", () => {
  it("has every copy the world's size, also ones made before the map knew its hex shape", () => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
      createImageData: (width: number, height: number) => ({ width, height, data: new Uint8ClampedArray(width * height * 4) }),
      putImageData: () => undefined,
    } as never);
    setHexShape("flat");
    const raster = new TerrainRaster();
    const corner = lapsIn({ minCol: -5, maxCol: 5, minRow: -5, maxRow: 5 });
    raster.laps.show(corner);
    setHexShape("pointy");
    raster.fitGrid();
    raster.laps.show(corner);
    const size = lapSize();
    const stands = raster.laps.container.children;
    expect(stands.map((stand) => [stand.position.x, stand.position.y])).toEqual([[-size.width, -size.height], [-size.width, 0], [0, -size.height], [0, 0]]);
    for (const stand of stands) expect([stand.children[0]!.scale.x, stand.children[0]!.scale.y]).toEqual([mapRoomGrid.colStep, mapRoomGrid.rowStep]);
    raster.destroy();
    setHexShape("flat");
    vi.restoreAllMocks();
  });
});
