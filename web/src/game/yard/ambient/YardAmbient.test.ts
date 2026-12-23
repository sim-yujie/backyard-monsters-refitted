import { beforeEach, describe, expect, it, vi } from "vitest";
import type * as Pixi from "pixi.js";

// Whether Daydream is open (owner, 6 Dec 2026: the Time pick shows only there; normal play is day).
const daydream = vi.hoisted(() => ({ on: false }));
vi.mock("./yardView", async (original) => ({ ...(await original<object>()), yardViewActive: () => daydream.on }));
beforeEach(() => {
  daydream.on = false;
});

// The painted takes' files are not fetched in a test: each loads as a plain white picture.
vi.mock("pixi.js", async (original) => {
  const pixi = await original<typeof Pixi>();
  return { ...pixi, Assets: { ...pixi.Assets, load: () => Promise.resolve(pixi.Texture.WHITE) } };
});
import type { Quality } from "@/game/quality";
import { yardBounds } from "../YardGrid";
import type { Yard, YardBuilding } from "../yardModel";
import { DAYDREAM_LIGHT_BLEND, openSpots, YardAmbient, type AmbientSituation } from "./YardAmbient";
import { PLACEHOLDER_TAKE } from "./takes/placeholder";
import { TAKE_A } from "./takes/a";
import { TAKE_B } from "./takes/b";
import { TAKE_D } from "./takes/d";
import type { YardLookTake } from "./lookTake";
import { WEATHER_CHOICES, type WeatherChoice } from "./weather";
import type { Sprite } from "pixi.js";
import type { AmbientScene } from "@/game/sound/ambientScene";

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
  const sounds: AmbientScene[] = [];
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
    daydream.on = true;
    for (const take of [PLACEHOLDER_TAKE, TAKE_A, TAKE_B, TAKE_D]) {
      const night = ambientAt("high", { clock: "23:00", take });
      await run(night.ambient);
      expect(night.ambient.counts.lights).toBe(0);
      expect(night.ambient.counts.fireflies).toBeGreaterThan(0);
      // The glow holds only the fireflies and Sunny's rays (hidden at night).
      expect(night.ambient.glow.children.length).toBe(night.ambient.counts.fireflies! + night.ambient.counts.rays!);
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
    daydream.on = true;
    const night = ambientAt("high", { clock: "23:00", weather: "rain" });
    await run(night.ambient);
    expect(night.ambient.grade.children[0]!.visible).toBe(true);
    const last = night.sounds.at(-1)!;
    expect(last.beds.rain).toBe(1);
    expect(last.beds["night-summer"]).toBe(0);
    expect(last.calls.owl).toBe(0);
    const noon = ambientAt("high", { clock: "12:00", weather: "clear" });
    await run(noon.ambient);
    expect(noon.ambient.grade.children[0]!.visible).toBe(false);
    const crickets = ambientAt("high", { clock: "23:00", weather: "clear" });
    await run(crickets.ambient);
    // July: the summer chorus, owls and frogs; no birds at 23:00.
    const clearNight = crickets.sounds.at(-1)!;
    expect(clearNight.season).toBe("summer");
    expect(clearNight.beds["night-summer"]).toBeGreaterThan(0.9);
    expect(clearNight.calls.birds).toBe(0);
    expect(clearNight.calls.frog).toBeGreaterThan(0.9);
    const birds = noon.sounds.at(-1)!;
    expect(birds.calls.birds).toBeGreaterThan(0.6);
    expect(birds.beds.breeze).toBeGreaterThan(0.5);
  });

  it("shows the day in normal play whatever the clock, with day critters and sounds (owner, 6 Dec 2026)", async () => {
    for (const clock of ["23:00", "03:00", "06:30", "18:40", "12:00"]) {
      const play = ambientAt("high", { clock, weather: "clear" });
      await run(play.ambient);
      expect(play.ambient.daylight).toEqual({ night: 0, warmth: 0 });
      expect(play.ambient.grade.children[0]!.visible).toBe(false);
      // No fireflies shown (the glow holds only them and Sunny's rays, none in clear weather).
      expect(play.ambient.glow.children.filter((one) => one.visible)).toHaveLength(0);
      const sound = play.sounds.at(-1)!;
      expect(sound.beds["night-summer"]).toBe(0);
      expect(sound.calls.birds).toBeGreaterThan(0.6);
    }
    // The weather is left as it is: rain still greys the day.
    const rain = ambientAt("high", { clock: "23:00", weather: "rain" });
    await run(rain.ambient);
    expect(rain.ambient.weatherNow).toBe("rain");
    expect(rain.ambient.grade.children[0]!.visible).toBe(true);
    expect(rain.ambient.daylight.night).toBe(0);
  });

  it("eases into the picked night when Daydream opens, and back to day when it closes", async () => {
    const { ambient } = ambientAt("high", { clock: "23:00", weather: "clear" });
    await run(ambient);
    expect(ambient.daylight.night).toBe(0);
    daydream.on = true;
    ambient.update(VIEW, 1280, 720, 0.1);
    const early = ambient.daylight.night;
    expect(early).toBeGreaterThan(0);
    expect(early).toBeLessThan(0.1);
    // Halfway through, halfway to night; then full night.
    for (let t = 0.1; t < DAYDREAM_LIGHT_BLEND / 2 - 1e-6; t += 0.1) ambient.update(VIEW, 1280, 720, 0.1);
    expect(ambient.daylight.night).toBeCloseTo(0.5, 1);
    for (let t = 0; t < DAYDREAM_LIGHT_BLEND; t += 0.1) ambient.update(VIEW, 1280, 720, 0.1);
    expect(ambient.daylight.night).toBe(1);
    daydream.on = false;
    for (let t = 0; t < DAYDREAM_LIGHT_BLEND + 0.2; t += 0.1) ambient.update(VIEW, 1280, 720, 0.1);
    expect(ambient.daylight).toEqual({ night: 0, warmth: 0 });
  });

  it("opens straight at the picked time when the yard first shows inside Daydream (no ease from day)", async () => {
    daydream.on = true;
    const { ambient } = ambientAt("high", { clock: "23:00", weather: "clear" });
    await run(ambient);
    expect(ambient.daylight.night).toBe(1);
  });

  it("shows a Weather pick on the next frame, as a reload would, not eased in (owner, 9 Dec 2026)", async () => {
    let pick: WeatherChoice = "clear";
    const { ambient } = ambientAt("high", { choice: () => pick });
    await run(ambient);
    expect(ambient.mixNow.rain).toBe(0);
    // Auto's drift eases: three seconds in, a picked Rain had barely begun (the bug).
    pick = "rain";
    ambient.refresh();
    for (let frame = 0; frame < 30; frame += 1) ambient.update(VIEW, 1280, 720, 0.1);
    expect(ambient.mixNow.rain).toBeLessThan(0.3);
    // A pick shows at once, a Snowstorm's snow already lying.
    pick = "snowstorm";
    ambient.showPick();
    ambient.update(VIEW, 1280, 720, 1 / 60);
    expect(ambient.weatherNow).toBe("snowstorm");
    expect(ambient.mixNow.snow).toBe(1);
    expect(ambient.mixNow.rain).toBe(0);
    expect(ambient.snowCover).toBe(1);
  });

  it("shows a Look pick at once: its pieces laid again, the weather as it is", async () => {
    const { ambient } = ambientAt("high", { weather: "rain", take: TAKE_A });
    await run(ambient);
    ambient.setTake(TAKE_D);
    ambient.update(VIEW, 1280, 720, 1 / 60);
    expect(ambient.takeId).toBe(TAKE_D.id);
    expect(ambient.mixNow.rain).toBe(1);
    await new Promise((resolve) => setTimeout(resolve, 0));
    ambient.update(VIEW, 1280, 720, 1 / 60);
    expect(ambient.counts.tufts).toBeGreaterThan(0);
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

  describe("a save shows the yard again (owner, 23 Dec 2026: clouds jumped on every pick)", () => {
    type Pieces = { tufts: { sprite: Sprite }[]; clouds: { sprite: Sprite; x: number }[]; butterflies: { sprite: Sprite }[]; drops: { sprite: Sprite }[] };
    const pieces = (ambient: YardAmbient) => {
      const { tufts, clouds, butterflies, drops } = ambient as unknown as Pieces;
      return { tufts: [...tufts], clouds: [...clouds], butterflies: [...butterflies], drops: [...drops] };
    };

    it("leaves everything as it is when only a mushroom went", async () => {
      const { ambient } = ambientAt("high", { weather: "rain" });
      await run(ambient);
      const before = pieces(ambient);
      expect(before.clouds.length).toBeGreaterThan(0);
      ambient.setYard({ ...yard(), savedAt: 9999 });
      ambient.update(VIEW, 1280, 720, 1 / 60);
      const after = pieces(ambient);
      for (const key of ["tufts", "clouds", "butterflies", "drops"] as const) {
        expect(after[key].length, key).toBe(before[key].length);
        expect(after[key].every((one, index) => one === before[key][index]), key).toBe(true);
      }
    });

    it("lays the ground again round a moved building, and the clouds, bugs and rain go on", async () => {
      const { ambient } = ambientAt("high", { weather: "rain" });
      await run(ambient);
      const before = pieces(ambient);
      const moved = yard();
      ambient.setYard({ ...moved, buildings: [...moved.buildings, building(9, 1, 0, 200)] });
      ambient.update(VIEW, 1280, 720, 1 / 60);
      const after = pieces(ambient);
      expect(after.tufts[0]).not.toBe(before.tufts[0]);
      for (const key of ["clouds", "butterflies", "drops"] as const) {
        expect(after[key].every((one, index) => one === before[key][index]), key).toBe(true);
        expect(after[key].every((one) => !one.sprite.destroyed), key).toBe(true);
      }
    });
  });

  describe("the weathers (owner, 5 Dec 2026)", () => {
    const shown = (sprites: readonly { visible: boolean }[]): number => sprites.filter((one) => one.visible).length;
    /** Runs the yard on for `seconds` of frames. */
    const runFor = (ambient: YardAmbient, seconds: number): void => {
      for (let t = 0; t < seconds; t += 0.1) ambient.update(VIEW, 1280, 720, 0.1);
    };
    const settled = async (weather: WeatherChoice, level: Quality = "high", take: YardLookTake = PLACEHOLDER_TAKE) => {
      const made = ambientAt(level, { weather, take });
      await run(made.ambient);
      runFor(made.ambient, 2);
      return made.ambient;
    };
    const inside = (ambient: YardAmbient) => ambient as unknown as {
      drops: { sprite: Sprite }[];
      leaves: { sprite: Sprite }[];
      rays: { sprite: Sprite }[];
      puddles: { root: Sprite }[];
      tufts: { sprite: Sprite }[];
      clouds: { sprite: Sprite }[];
      sunWash: Sprite;
    };

    it("shows every weather in every look at every Quality, Low keeping only the grade", async () => {
      for (const take of [PLACEHOLDER_TAKE, TAKE_A, TAKE_B, TAKE_D]) {
        for (const level of ["high", "medium", "low"] as const) {
          for (const weather of WEATHER_CHOICES) {
            const ambient = await settled(weather, level, take);
            if (level === "low") {
              for (const piece of ["tufts", "puddles", "drops", "leaves", "rays"]) expect(ambient.counts[piece]).toBe(0);
            } else {
              expect(ambient.counts.drops).toBeGreaterThan(0);
            }
            ambient.destroy();
          }
        }
      }
    });

    it("Snow: every look gives the snowfall its own flake once the art is in", async () => {
      expect(PLACEHOLDER_TAKE.snow.flake).not.toBeNull();
      for (const take of [TAKE_A, TAKE_B, TAKE_D]) {
        const made = ambientAt("high", { weather: "snow", take });
        expect(made.ambient.snowLook.flake).toBeNull();
        await run(made.ambient);
        await new Promise((resolve) => setTimeout(resolve, 0));
        const look = made.ambient.snowLook;
        expect(look.flake).not.toBeNull();
        expect(look.key).toBe(`${take.id}:painted`);
        expect(look.density).toBeGreaterThanOrEqual(1);
        made.ambient.destroy();
      }
    });

    it("Bluebell's puddles are toned down to the grass; Buttercup's keep their painted water", async () => {
      const water = async (take: YardLookTake) => {
        const ambient = await settled("rain", "high", take);
        await new Promise((resolve) => setTimeout(resolve, 0));
        ambient.setYard({ ...yard(), savedAt: 99 });
        runFor(ambient, 0.2);
        const puddles = (ambient as unknown as { puddles: { water: Sprite }[] }).puddles;
        expect(puddles.length).toBeGreaterThan(0);
        const first = puddles[0]!.water;
        ambient.destroy();
        return first;
      };
      const bluebell = await water(TAKE_B);
      expect(bluebell.tint).toBe(TAKE_B.puddles.tint);
      expect(bluebell.alpha).toBeLessThan(1);
      const buttercup = await water(TAKE_A);
      expect(buttercup.tint).toBe(0xffffff);
      expect(buttercup.alpha).toBe(1);
    });

    it("Drizzle: fewer, finer drops than Rain, and fewer, smaller puddles", async () => {
      const rain = inside(await settled("rain"));
      const drizzle = inside(await settled("drizzle"));
      const rainDrops = shown(rain.drops.map((one) => one.sprite));
      const drizzleDrops = shown(drizzle.drops.map((one) => one.sprite));
      expect(drizzleDrops).toBeGreaterThan(0);
      expect(drizzleDrops).toBeLessThan(rainDrops * 0.6);
      const height = (list: { sprite: Sprite }[]) => Math.abs(list.find((one) => one.sprite.visible)!.sprite.scale.y);
      expect(height(drizzle.drops)).toBeLessThan(height(rain.drops) * 0.85);
      const puddles = (made: typeof rain) => made.puddles.filter((one) => one.root.visible);
      expect(puddles(drizzle).length).toBeGreaterThan(0);
      expect(puddles(drizzle).length).toBeLessThan(puddles(rain).length);
      expect(puddles(drizzle)[0]!.root.scale.x).toBeLessThan(puddles(rain)[0]!.root.scale.x);
    });

    it("Windy: no rain, the grass bent further and more leaves blowing than Cloudy", async () => {
      const windy = await settled("windy");
      const cloudy = await settled("cloudy");
      expect(shown(inside(windy).drops.map((one) => one.sprite))).toBe(0);
      expect(shown(inside(windy).leaves.map((one) => one.sprite))).toBeGreaterThan(shown(inside(cloudy).leaves.map((one) => one.sprite)));
      const lean = (ambient: YardAmbient) => Math.max(...inside(ambient).tufts.map((one) => Math.abs(one.sprite.skew.x)));
      expect(lean(windy)).toBeGreaterThan(lean(cloudy) * 1.5);
    });

    it("Sunny: warmer grade, an added warm wash and slow rays; Clear has neither; Low keeps the wash but no rays", async () => {
      const sunny = await settled("sunny");
      const clear = await settled("clear");
      expect(sunny.grade.children[0]!.visible).toBe(true);
      expect(inside(sunny).sunWash.visible).toBe(true);
      expect(shown(inside(sunny).rays.map((one) => one.sprite))).toBe(4);
      expect(clear.grade.children[0]!.visible).toBe(false);
      expect(inside(clear).sunWash.visible).toBe(false);
      expect(shown(inside(clear).rays.map((one) => one.sprite))).toBe(0);
      expect((await settled("sunny", "medium")).counts.rays).toBe(2);
      const low = await settled("sunny", "low");
      expect(low.counts.rays).toBe(0);
      expect(inside(low).sunWash.visible).toBe(true);
    });

    it("Snowstorm: heavy blown snow, a darker grade, and the ground white at once when the yard opens in one", async () => {
      const storm = await settled("snowstorm");
      const snow = await settled("snow");
      expect(storm.storm).toBe(1);
      expect(snow.storm).toBe(0);
      expect(storm.snow).toBe(1);
      expect(storm.snowCover).toBe(1);
      expect(snow.snowCover).toBe(0);
      // "Snow is good": the ground stays green.
      expect(snow.counts.tufts).toBeGreaterThan(0);
      expect(storm.counts.tufts).toBe(0);
      expect(storm.counts.puddles).toBe(0);
      expect(storm.ground.alpha).toBe(0);
    });

    describe("cloud shadows: none in a Snowstorm (owner, 10 Dec 2026)", () => {
      /** The strongest cloud shadow on show (0: none shows). */
      const shade = (ambient: YardAmbient): number =>
        Math.max(0, ...inside(ambient).clouds.map((one) => (one.sprite.visible ? one.sprite.alpha : 0)));

      it("a picked Snowstorm casts none; the other overcast weathers keep theirs", async () => {
        expect(shade(await settled("snowstorm"))).toBe(0);
        for (const weather of ["cloudy", "windy", "drizzle", "rain", "snow"] as const) {
          const ambient = await settled(weather);
          expect(ambient.counts.clouds).toBeGreaterThan(0);
          expect(shade(ambient), weather).toBeGreaterThan(0);
        }
        expect(shade(await settled("clear"))).toBe(0);
        expect(shade(await settled("sunny"))).toBe(0);
      });

      it("Frostmaw's storm casts none over any pick, from the first frame of a yard that opens in it", async () => {
        for (const weather of ["cloudy", "rain"] as const) {
          const { ambient } = ambientAt("high", { weather });
          ambient.setStorm(true);
          await run(ambient);
          expect(ambient.weatherNow).toBe("snowstorm");
          expect(shade(ambient), weather).toBe(0);
          runFor(ambient, 30);
          expect(shade(ambient), weather).toBe(0);
        }
      });

      it("fade out when Frostmaw's storm starts mid-visit, and back in when it ends", async () => {
        const { ambient } = ambientAt("high", { weather: "cloudy" });
        await run(ambient);
        runFor(ambient, 2);
        const full = shade(ambient);
        expect(full).toBeGreaterThan(0);
        ambient.setStorm(true);
        runFor(ambient, 2);
        // Fading, not gone at once.
        const fading = shade(ambient);
        expect(fading).toBeGreaterThan(0);
        expect(fading).toBeLessThan(full);
        runFor(ambient, 6);
        expect(shade(ambient)).toBeLessThan(fading);
        runFor(ambient, 60);
        expect(shade(ambient)).toBe(0);
        ambient.setStorm(false);
        runFor(ambient, 2);
        const back = shade(ambient);
        expect(back).toBeGreaterThan(0);
        expect(back).toBeLessThan(full);
        runFor(ambient, 60);
        expect(shade(ambient)).toBeCloseTo(full, 2);
      });

      it("never show while a clear sky turns to a storm", async () => {
        let weather: WeatherChoice = "clear";
        const { ambient } = ambientAt("high", { choice: () => weather });
        await run(ambient);
        weather = "snowstorm";
        for (let second = 0; second < 60; second++) {
          runFor(ambient, 1);
          expect(shade(ambient)).toBe(0);
        }
      });
    });

    it("whitens the ground over about a minute once a storm starts, and melts it over about a minute after", async () => {
      let weather: WeatherChoice = "clear";
      const { ambient } = ambientAt("high", { choice: () => weather });
      await run(ambient);
      runFor(ambient, 2);
      expect(ambient.snowCover).toBe(0);
      expect(ambient.counts.tufts).toBeGreaterThan(0);
      weather = "snowstorm";
      runFor(ambient, 1);
      runFor(ambient, 30);
      expect(ambient.snowCover).toBeGreaterThan(0.35);
      expect(ambient.snowCover).toBeLessThan(0.75);
      expect(ambient.counts.tufts).toBeGreaterThan(0);
      runFor(ambient, 31);
      expect(ambient.snowCover).toBe(1);
      // Full white: nothing laid on the grass any more.
      expect(ambient.counts.tufts).toBe(0);
      weather = "clear";
      runFor(ambient, 1);
      runFor(ambient, 30);
      expect(ambient.snowCover).toBeGreaterThan(0.25);
      expect(ambient.snowCover).toBeLessThan(0.65);
      expect(ambient.counts.tufts).toBeGreaterThan(0);
      runFor(ambient, 31);
      expect(ambient.snowCover).toBe(0);
      expect(ambient.ground.alpha).toBe(1);
    });
  });
});
