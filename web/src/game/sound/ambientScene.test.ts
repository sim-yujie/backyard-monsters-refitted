import { describe, expect, it } from "vitest";
import { daylightAt } from "@/game/yard/ambient/dayClock";
import { WEATHERS, WEATHER_MIX, type Weather } from "@/game/yard/ambient/weather";
import { BED_NAMES, type BedName } from "./ambientSet";
import { ambientScene, callRule } from "./ambientScene";

const NOON = daylightAt(12 * 60);
const MIDNIGHT = daylightAt(0);
const JULY = 6;
const JANUARY = 0;
const OCTOBER = 9;

const at = (weather: Weather, light = NOON, month = JULY, snowyGround = false) =>
  ambientScene({ light, mix: WEATHER_MIX[weather], month, snowyGround });

/** The beds that are clearly heard. */
const heard = (beds: Readonly<Record<BedName, number>>): BedName[] => BED_NAMES.filter((name) => beds[name] > 0.2);

describe("ambientScene", () => {
  it("gives each weather its bed by day", () => {
    const by: Record<Weather, BedName[]> = {
      clear: ["breeze"],
      sunny: ["breeze"],
      cloudy: ["breeze"],
      windy: ["windy"],
      drizzle: ["drizzle"],
      rain: ["rain"],
      snow: ["snow"],
      snowstorm: ["snowstorm"],
    };
    for (const weather of WEATHERS) expect(heard(at(weather).beds), weather).toEqual(by[weather]);
    expect(at("cloudy").beds.breeze).toBeGreaterThan(at("clear").beds.breeze);
  });

  it("plays birds only on fine days, and insects only in summer", () => {
    for (const weather of ["clear", "sunny", "cloudy"] as const) expect(at(weather).calls.birds, weather).toBeGreaterThan(0.6);
    for (const weather of ["windy", "drizzle", "rain", "snow", "snowstorm"] as const) expect(at(weather).calls.birds, weather).toBe(0);
    expect(at("sunny").calls.insects).toBeGreaterThan(0.9);
    expect(at("sunny", NOON, OCTOBER).calls.insects).toBe(0);
    expect(at("clear", MIDNIGHT).calls.birds).toBe(0);
  });

  it("picks the night bed by season, with owls, and frogs in the warm months", () => {
    expect(heard(at("clear", MIDNIGHT, JULY).beds)).toEqual(["night-summer"]);
    expect(heard(at("clear", MIDNIGHT, OCTOBER).beds)).toEqual(["night-mild"]);
    expect(heard(at("clear", MIDNIGHT, JANUARY).beds)).toEqual(["night-winter"]);
    expect(at("clear", MIDNIGHT, JULY).calls.frog).toBe(1);
    expect(at("clear", MIDNIGHT, OCTOBER).calls.frog).toBe(0);
    expect(at("clear", MIDNIGHT, JANUARY).calls.owl).toBe(1);
    // Snowy ground (Christmas, a frost raid) is a winter night, whatever the month.
    expect(heard(at("clear", MIDNIGHT, JULY, true).beds)).toEqual(["night-winter"]);
    // Rain at night: the rain bed, no insects, no owl.
    const wet = at("rain", MIDNIGHT);
    expect(heard(wet.beds)).toEqual(["rain"]);
    expect(wet.calls.owl).toBe(0);
  });

  it("thins the birds through dusk as the night comes in, smoothly", () => {
    let lastBirds = 1;
    let lastNight = 0;
    for (let minutes = 17 * 60 + 30; minutes <= 20 * 60; minutes += 5) {
      const now = at("clear", daylightAt(minutes));
      expect(now.calls.birds).toBeLessThanOrEqual(lastBirds + 1e-9);
      expect(now.beds["night-summer"]).toBeGreaterThanOrEqual(lastNight - 1e-9);
      expect(Math.abs(now.calls.birds - lastBirds)).toBeLessThan(0.25);
      lastBirds = now.calls.birds;
      lastNight = now.beds["night-summer"];
    }
    expect(lastBirds).toBe(0);
    expect(lastNight).toBe(1);
  });

  it("cross-fades Drizzle into Rain as the rain eases in", () => {
    const halfway = ambientScene({ light: NOON, mix: { ...WEATHER_MIX.rain, rain: 0.675 }, month: JULY, snowyGround: false });
    expect(halfway.beds.drizzle).toBeCloseTo(0.5, 2);
    expect(halfway.beds.rain).toBeCloseTo(0.5, 2);
  });

  it("keeps calls rare and soft", () => {
    for (const season of ["spring", "summer", "autumn", "winter"] as const) {
      for (const kind of ["birds", "owl", "frog", "insects"] as const) {
        const rule = callRule(kind, season);
        expect(rule.gap[0]).toBeGreaterThanOrEqual(15);
        expect(rule.level[1]).toBeLessThan(0);
      }
    }
  });
});
