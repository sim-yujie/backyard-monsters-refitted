import { describe, expect, it, vi } from "vitest";
import type * as Pixi from "pixi.js";

// The painted takes' files are not fetched in a test: each loads as a plain white picture.
vi.mock("pixi.js", async (original) => {
  const pixi = await original<typeof Pixi>();
  return { ...pixi, Assets: { ...pixi.Assets, load: () => Promise.resolve(pixi.Texture.WHITE) } };
});
import type { Quality } from "@/game/quality";
import { yardBounds } from "../YardGrid";
import type { Yard, YardBuilding } from "../yardModel";
import { openSpots, YardAmbient, type AmbientSituation } from "./YardAmbient";
import { PLACEHOLDER_TAKE } from "./takes/placeholder";
import { TAKE_A } from "./takes/a";
import { TAKE_B } from "./takes/b";
import { TAKE_C } from "./takes/c";
import { TAKE_D } from "./takes/d";
import type { YardLookTake } from "./lookTake";
import type { WeatherChoice } from "./weather";
import type { AmbientLevels } from "@/game/sound/ambientSound";

const building = (id: number, type: number, x: number, y: number, size = 70): YardBuilding =>
  ({
    id,
    type,
    name: "",
    x,
    y,
    level: 1,
    footprint: [size, size],
    worldX: 0,
    worldY: 0,
    centreX: x - y,
    centreY: (x + y) / 2,
    box: { x: x - y - 40, y: (x + y) / 2 - 80, width: 80, height: 90 },
  }) as unknown as YardBuilding;

const yard = (): Yard =>
  ({
    bounds: yardBounds(5),
    expansionLevel: 5,
    foreign: false,
    kind: "main",
    buildings: [building(1, 14, -65, -65, 130), building(2, 15, 200, 200, 160), building(3, 17, -300, 100, 20), building(4, 1, 100, -300)],
    mushrooms: [],
    savedAt: 1234,
  }) as unknown as Yard;

const VIEW = { x: 0, y: 0, width: 1280, height: 720 };

const ambientAt = (
  level: Quality,
  options: Partial<AmbientSituation> & { clock?: string; weather?: WeatherChoice; take?: YardLookTake } = {},
) => {
  const sounds: AmbientLevels[] = [];
  const [hours, minutes] = (options.clock ?? "12:00").split(":").map(Number);
  const now = new Date(2026, 6, 1, hours, minutes).getTime();
  const ambient = new YardAmbient(options.take ?? PLACEHOLDER_TAKE, {
    choice: () => options.weather ?? "clear",
    quality: () => level,
    reducedMotion: () => false,
    reduceEffects: () => false,
    groundIsSnow: () => false,
    groundIsGrassy: () => true,
    now: () => now,
    sound: (_take, levels) => sounds.push(levels),
    ...options,
  });
  return { ambient, sounds };
};

const run = async (ambient: YardAmbient): Promise<void> => {
  ambient.setYard(yard());
  ambient.setActive(true);
  // The placeholder's pictures are drawn, not fetched: ready after a turn.
  await new Promise((resolve) => setTimeout(resolve, 0));
  ambient.update(VIEW, 1280, 720, 1 / 60);
};

describe("YardAmbient", () => {
  it("is off and shows nothing until asked", () => {
    const { ambient } = ambientAt("high");
    expect(ambient.isActive).toBe(false);
    expect(ambient.ground.visible || ambient.air.visible || ambient.grade.visible || ambient.glow.visible).toBe(false);
    ambient.update(VIEW, 1280, 720, 1 / 60);
    expect(ambient.counts.tufts).toBe(0);
  });

  it("follows the Quality: full on High, half on Medium, only lights on Low", async () => {
    const high = ambientAt("high", { weather: "rain" });
    await run(high.ambient);
    const medium = ambientAt("medium", { weather: "rain" });
    await run(medium.ambient);
    const low = ambientAt("low", { weather: "rain" });
    await run(low.ambient);
    const h = high.ambient.counts;
    const m = medium.ambient.counts;
    const l = low.ambient.counts;
    expect(h.tufts).toBeGreaterThan(0);
    // Each patch decides for itself, so Medium is about half.
    expect(m.tufts! / h.tufts!).toBeGreaterThan(0.4);
    expect(m.tufts! / h.tufts!).toBeLessThan(0.6);
    expect(m.drops).toBe(Math.round(h.drops! / 2));
    expect(m.butterflies).toBe(Math.round(h.butterflies! / 2));
    for (const piece of ["tufts", "puddles", "clouds", "butterflies", "fireflies", "drops", "leaves"]) expect(l[piece]).toBe(0);
    // No building night lights on any Quality (owner, 5 Dec 2026: night = darker yard + fireflies).
    expect(l.lights).toBe(0);
    expect(h.lights).toBe(0);
  });

  it("lights no building at night, on any take; the fireflies stay", async () => {
    for (const take of [PLACEHOLDER_TAKE, TAKE_A, TAKE_B, TAKE_C, TAKE_D]) {
      const night = ambientAt("high", { clock: "23:00", take });
      await run(night.ambient);
      expect(night.ambient.counts.lights).toBe(0);
      expect(night.ambient.counts.fireflies).toBeGreaterThan(0);
      expect(night.ambient.glow.children.length).toBe(night.ambient.counts.fireflies);
    }
  });

  it("counts reduced motion and Reduce effects as Low", async () => {
    const still = ambientAt("high", { reducedMotion: () => true });
    await run(still.ambient);
    expect(still.ambient.counts.tufts).toBe(0);
    const reduced = ambientAt("high", { reduceEffects: () => true });
    await run(reduced.ambient);
    expect(reduced.ambient.counts.drops).toBe(0);
  });

  it("grows no tufts and lays no puddles on a snowy ground", async () => {
    const snowy = ambientAt("high", { groundIsSnow: () => true, weather: "rain" });
    await run(snowy.ambient);
    expect(snowy.ambient.counts.tufts).toBe(0);
    expect(snowy.ambient.counts.puddles).toBe(0);
    const christmas = ambientAt("high", { weather: "auto" });
    christmas.ambient.setSeason("christmas");
    await run(christmas.ambient);
    expect(christmas.ambient.counts.tufts).toBe(0);
    expect(christmas.ambient.weatherNow).toBe("snow");
    expect(christmas.ambient.snow).toBe(1);
    // A pick of Rain at Christmas keeps the rain (the snowy ground stays).
    const rainy = ambientAt("high", { weather: "rain" });
    rainy.ambient.setSeason("christmas");
    await run(rainy.ambient);
    expect(rainy.ambient.weatherNow).toBe("rain");
    expect(rainy.ambient.counts.tufts).toBe(0);
  });

  it("keeps a frost raid snowing whatever was picked", async () => {
    const frost = ambientAt("high", { weather: "rain" });
    frost.ambient.setFrost(true);
    await run(frost.ambient);
    expect(frost.ambient.weatherNow).toBe("snow");
  });

  it("tints by the clock and sends the weather sounds", async () => {
    const night = ambientAt("high", { clock: "23:00", weather: "rain" });
    await run(night.ambient);
    expect(night.ambient.grade.children[0]!.visible).toBe(true);
    const last = night.sounds.at(-1)!;
    expect(last.rain).toBe(1);
    expect(last.night).toBe(0);
    const noon = ambientAt("high", { clock: "12:00", weather: "clear" });
    await run(noon.ambient);
    expect(noon.ambient.grade.children[0]!.visible).toBe(false);
    const crickets = ambientAt("high", { clock: "23:00", weather: "clear" });
    await run(crickets.ambient);
    expect(crickets.sounds.at(-1)!.night).toBeGreaterThan(0.9);
  });

  it("silences the sounds when switched off", async () => {
    let silenced = 0;
    const { ambient } = ambientAt("high", { silence: () => (silenced += 1) });
    await run(ambient);
    ambient.setActive(false);
    expect(silenced).toBe(1);
    expect(ambient.ground.visible).toBe(false);
  });

  it("keeps the grass where it was when a building is added", () => {
    const before = yard();
    const after = { ...before, buildings: [...before.buildings, building(9, 15, -500, -500, 160)] } as Yard;
    const key = (spot: { x: number; y: number }) => `${spot.x.toFixed(3)},${spot.y.toFixed(3)}`;
    const was = new Set(openSpots(before, 12, 1, 7).map(key));
    const now = openSpots(after, 12, 1, 7).map(key);
    expect(now.every((spot) => was.has(spot))).toBe(true);
    expect(was.size - now.length).toBeGreaterThan(0);
    expect(was.size - now.length).toBeLessThan(40);
  });

  it("scatters ground bits only where no building stands", () => {
    const shown = yard();
    const spots = openSpots(shown, 12, 1, 7);
    expect(spots.length).toBeGreaterThan(100);
    for (const spot of spots) {
      for (const one of shown.buildings) {
        const inside =
          spot.x >= one.x - 12 && spot.x <= one.x + one.footprint[0] + 12 && spot.y >= one.y - 12 && spot.y <= one.y + one.footprint[1] + 12;
        expect(inside).toBe(false);
      }
    }
  });
});
