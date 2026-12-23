import { afterEach, describe, expect, it, vi } from "vitest";
import { WORLD_HEIGHT, WORLD_WIDTH } from "@/config";
import { Camera } from "@/game/Camera";
import { mapRoomGrid, setHexShape, type HexShape, type OffsetCell, type Point } from "@/game/HexGrid";
import { MapInput } from "./MapInput";
import { tiltFor, tiltMinZoom } from "./tilt";
import { lapHome, lapOffset, lapSize, lapsIn, MAX_LAP, nearestImage, realCell, realPoint, wrapGap, wrapMinZoom } from "./wrap";
import { chunksForRange } from "./chunks";

const SHAPES: readonly HexShape[] = ["flat", "pointy"];

afterEach(() => setHexShape("flat"));

describe("view cells and real cells", () => {
  it("turns a view cell on any lap into the real one", () => {
    expect(realCell({ col: 240, row: 207 })).toEqual({ col: 240, row: 207 });
    expect(realCell({ col: 800, row: -1 })).toEqual({ col: 0, row: 799 });
    expect(realCell({ col: -801, row: 1600 })).toEqual({ col: 799, row: 0 });
    // Never -0, which reads as another number in a key.
    expect(Object.is(realCell({ col: -800, row: 0 }).col, 0)).toBe(true);
  });

  it.each(SHAPES)("draws the hexes across the seam where the next lap's are (%s)", (shape) => {
    setHexShape(shape);
    const size = lapSize();
    for (const [col, row] of [[0, 0], [1, 1], [799, 798], [798, 799]] as const) {
      const here = mapRoomGrid.cellToPixel(col, row);
      expect(mapRoomGrid.cellToPixel(col - WORLD_WIDTH, row)).toEqual({ x: here.x - size.width, y: here.y });
      expect(mapRoomGrid.cellToPixel(col, row + WORLD_HEIGHT)).toEqual({ x: here.x, y: here.y + size.height });
      expect(realCell(mapRoomGrid.pixelToCell(here.x + size.width, here.y - size.height))).toEqual({ col, row });
    }
  });

  it("finds the laps in view: one, two at an edge, four at a corner", () => {
    expect(lapsIn({ minCol: 0, maxCol: 799, minRow: 0, maxRow: 799 })).toEqual([{ col: 0, row: 0 }]);
    expect(lapsIn({ minCol: -4, maxCol: 9, minRow: 300, maxRow: 320 })).toEqual([{ col: -1, row: 0 }, { col: 0, row: 0 }]);
    expect(lapsIn({ minCol: 790, maxCol: 810, minRow: 795, maxRow: 805 })).toHaveLength(4);
  });

  it("measures the short way round", () => {
    expect(wrapGap(2, 798, 800)).toBe(4);
    expect(wrapGap(100, 300, 800)).toBe(200);
  });
});

describe("where a jump goes", () => {
  it("takes the image nearest the view, across the edge too", () => {
    const size = lapSize();
    const from = mapRoomGrid.cellToPixel(795, 400);
    const to = mapRoomGrid.cellToPixel(4, 402);
    const image = nearestImage(to, from);
    expect(image).toEqual({ x: to.x + size.width, y: to.y });
    expect(Math.abs(image.x - from.x)).toBeLessThan(10 * mapRoomGrid.colStep);
    // And the plain way where that is shorter.
    expect(nearestImage(to, mapRoomGrid.cellToPixel(30, 400))).toEqual(to);
  });

  it("remembers a place on lap 0", () => {
    const point = mapRoomGrid.cellToPixel(799, 3);
    const away = lapOffset({ col: -2, row: 1 });
    expect(realPoint({ x: point.x + away.x, y: point.y + away.y })).toEqual(point);
  });
});

describe("the camera's numbers", () => {
  const size = lapSize();

  it("come back to lap 0 after a jump, or once they grow large, and not in between", () => {
    const next = { x: size.width * 1.5, y: 100 };
    expect(lapHome({ x: 100, y: 100 }, true)).toBeNull();
    expect(lapHome(next, false)).toBeNull();
    expect(lapHome(next, true)).toEqual({ x: -size.width, y: 0 });
    expect(lapHome({ x: size.width * (MAX_LAP + 1.5), y: -10 }, false)).toEqual({ x: -size.width * (MAX_LAP + 1), y: size.height });
  });

  it("move by whole worlds in the middle of a drag without the drag noticing", () => {
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal("requestAnimationFrame", (run: FrameRequestCallback) => frames.push(run));
    vi.stubGlobal("cancelAnimationFrame", () => undefined);
    const drag = (shiftAt: number | null): Point => {
      frames.length = 0;
      const listeners = new Map<string, (event: unknown) => void>();
      const element = {
        addEventListener: (type: string, run: (event: unknown) => void) => listeners.set(type, run),
        removeEventListener: () => undefined,
        getBoundingClientRect: () => ({ left: 0, top: 0 }),
        setPointerCapture: () => undefined,
      } as unknown as HTMLElement;
      const camera = new Camera({ zoom: 0.5 });
      camera.resize(400, 400);
      camera.attach(element);
      const send = (type: string, x: number): void =>
        listeners.get(type)!({ pointerId: 1, pointerType: "touch", button: 0, clientX: x, clientY: 200 });
      send("pointerdown", 200);
      const start = performance.now();
      for (let step = 0; step < 40; step++) {
        send("pointermove", 200 + step * 5);
        if (step === shiftAt) camera.shiftWorld(size.width, -size.height);
        frames.shift()!(start + (step + 1) * 16);
      }
      return camera.position;
    };
    const plain = drag(null);
    const shifted = drag(20);
    expect(shifted.x - size.width).toBeCloseTo(plain.x, 6);
    expect(shifted.y + size.height).toBeCloseTo(plain.y, 6);
    vi.unstubAllGlobals();
  });

  it("never stop at an edge: a pan goes on in all four directions and both at once", () => {
    const camera = new Camera({ zoom: 0.5 });
    camera.resize(400, 300);
    camera.setPosition(0, 0);
    for (const [dx, dy] of [[500, 0], [0, 500], [-9e4, 0], [0, -9e4], [700, 700]] as const) {
      const before = { ...camera.position };
      camera.panByScreen(dx, dy);
      expect(camera.position).toEqual({ x: before.x - dx / 0.5, y: before.y - dy / 0.5 });
    }
  });
});

describe("zooming out", () => {
  const SCREENS = [[390, 844], [844, 390], [1024, 768], [1920, 1080], [3840, 1080]] as const;

  it.each(SHAPES)("stops before any cell, or any zone, is seen twice (%s)", (shape) => {
    setHexShape(shape);
    for (const [width, height] of SCREENS) {
      for (const tilt of [null, tiltFor("medium", width, height)!]) {
        const zoom = tilt ? tiltMinZoom(tilt, 0.0001) : wrapMinZoom({ width, height }, 0.0001);
        const seen = tilt ? tilt.flatBounds() : { left: 0, top: 0, right: width, bottom: height };
        for (const at of [0, 777, 123_456]) {
          const first = mapRoomGrid.pixelToCell(at + seen.left / zoom, at + seen.top / zoom);
          const last = mapRoomGrid.pixelToCell(at + seen.right / zoom, at + seen.bottom / zoom);
          // Wider than the scene's own margin (`MapRoom2Scene.visibleRange`).
          const range = { minCol: first.col - 3, maxCol: last.col + 3, minRow: first.row - 3, maxRow: last.row + 3 };
          expect(range.maxCol - range.minCol).toBeLessThan(WORLD_WIDTH);
          expect(range.maxRow - range.minRow).toBeLessThan(WORLD_HEIGHT);
          const cols = Math.floor(range.maxCol / 10) - Math.floor(range.minCol / 10) + 1;
          const rows = Math.floor(range.maxRow / 10) - Math.floor(range.minRow / 10) + 1;
          expect(chunksForRange(range)).toHaveLength(cols * rows);
        }
      }
    }
  });

  it("keeps the map's own floor where that is higher", () => {
    expect(wrapMinZoom({ width: 390, height: 844 }, 0.0175)).toBe(0.0175);
  });
});

describe("taps across the edge", () => {
  const W = 1000;
  const H = 700;
  /** The real cell on each side of each edge, the corner, and the view cell it is looked at as. */
  const PLACES: readonly [string, OffsetCell][] = [
    ["left", { col: -1, row: 300 }],
    ["right", { col: 800, row: 301 }],
    ["top", { col: 300, row: -2 }],
    ["bottom", { col: 301, row: 801 }],
    ["top left corner", { col: -1, row: -1 }],
    ["bottom right corner", { col: 801, row: 800 }],
  ];

  for (const shape of SHAPES) {
    for (const strength of ["off", "medium"] as const) {
      it.each(PLACES)(`give the real cell past the %s (${shape}, ${strength === "off" ? "flat map" : "tilted"})`, (_name, seen) => {
        setHexShape(shape);
        const tilt = tiltFor(strength, W, H);
        const camera = new Camera({ zoom: 0.5 });
        camera.resize(W, H);
        // The edge itself in the middle of the screen.
        camera.centreOn(mapRoomGrid.cellToPixel(Math.min(800, Math.max(0, seen.col)), Math.min(800, Math.max(0, seen.row))));
        const flat = camera.worldToScreen(mapRoomGrid.cellToPixel(seen.col, seen.row));
        const at = tilt ? tilt.toScreen(flat) : flat;
        const input = new MapInput({
          camera,
          canvas: { getBoundingClientRect: () => ({ left: 0, top: 0 }) } as unknown as HTMLCanvasElement,
          screenToFlat: () => (tilt ? (point) => tilt.toFlat(point) : null),
          onHover: () => {},
          onSelect: () => {},
          onZoomToCell: () => {},
          onZoomStep: () => {},
          onCancel: () => {},
        });
        expect(input.cellAt({ clientX: at.x, clientY: at.y })).toEqual(realCell(seen));
      });
    }
  }
});
