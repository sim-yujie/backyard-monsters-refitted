import type { Daylight } from "@/game/yard/ambient/dayClock";
import { monthSeason, type WeatherMix } from "@/game/yard/ambient/weather";
import { BED_NAMES, type BedName, type CallKind } from "./ambientSet";

/**
 * What the living yard should sound like right now (owner, 5 Dec 2026): a calm
 * background to leave on for hours while working or studying, so every level
 * here moves smoothly with the eased weather mix and the light, never in steps.
 *
 * - Rain covers the birds and insects; Drizzle and Rain cross-fade by how hard
 *   it rains; Windy brings the gusting wind; a Snowstorm its howl (no birds);
 *   Snow a soft hush; Cloudy a soft breeze, and fine days a fainter one.
 * - Fine days: rare soft birds (fading out through dusk) and, in summer, the odd
 *   insect. Fine nights: the season's night bed (summer chorus, a sparse
 *   spring / autumn one, a near-silent winter one), the odd owl, frogs in the
 *   warm half of the year.
 * - Season: the device's month, as Auto weather (`weather.ts` `monthSeason`);
 *   snowy ground counts as winter.
 */

export type Season = "spring" | "summer" | "autumn" | "winter";

export interface AmbientScene {
  /** 0-1 per bed (before the bed's own volume and the master). */
  readonly beds: Readonly<Record<BedName, number>>;
  /** 0-1 per call kind: the chance each due call is played (0 = none). */
  readonly calls: Readonly<Record<CallKind, number>>;
  readonly season: Season;
}

const clamp01 = (value: number): number => Math.min(1, Math.max(0, value));

const NO_BEDS = Object.fromEntries(BED_NAMES.map((name) => [name, 0])) as Record<BedName, number>;

export const SILENT_SCENE: AmbientScene = {
  beds: NO_BEDS,
  calls: { birds: 0, owl: 0, frog: 0, insects: 0 },
  season: "summer",
};

/** Drizzle's rain amount in `WEATHER_MIX`: the Drizzle bed is fullest there and gives way to Rain above it. */
const DRIZZLE_RAIN = 0.35;

export const NIGHT_BED: Readonly<Record<Season, BedName>> = {
  spring: "night-mild",
  summer: "night-summer",
  autumn: "night-mild",
  winter: "night-winter",
};

export interface SceneInput {
  readonly light: Daylight;
  readonly mix: WeatherMix;
  /** 0 January (the device's month). */
  readonly month: number;
  readonly snowyGround: boolean;
}

export const ambientScene = ({ light, mix, month, snowyGround }: SceneInput): AmbientScene => {
  const season: Season = snowyGround ? "winter" : monthSeason(month);
  const rain = clamp01(mix.rain);
  const storm = clamp01(mix.storm);
  const snow = clamp01(mix.snow);
  const gust = clamp01(mix.gust);
  // Fine weather: no rain or snow falling (Drizzle already counts), no gale.
  const dry = clamp01(1 - Math.max(rain, snow) * 3);
  const fine = dry * (1 - gust);
  // Night bed: in from the middle of dusk (as before); birds fade out over the first part of dusk.
  const night = clamp01((light.night - 0.4) * 2.5);
  const day = 1 - clamp01((light.night - 0.1) / 0.4);

  const beds: Record<BedName, number> = { ...NO_BEDS };
  beds.drizzle = rain <= DRIZZLE_RAIN ? rain / DRIZZLE_RAIN : clamp01((1 - rain) / (1 - DRIZZLE_RAIN));
  beds.rain = clamp01((rain - DRIZZLE_RAIN) / (1 - DRIZZLE_RAIN));
  beds.snowstorm = storm;
  beds.snow = snow * (1 - storm);
  beds.windy = gust * (1 - storm);
  // Cloudy's breeze, and a fainter one under fine days (quieter still at night, where the insects take over).
  beds.breeze = fine * (0.56 + 0.44 * clamp01(mix.cloud)) * (1 - 0.85 * night);
  beds[NIGHT_BED[season]] = night * dry * (1 - gust * 0.7);

  const warm = season === "spring" || season === "summer";
  const calls: Record<CallKind, number> = {
    birds: day * fine * (1 - 0.3 * clamp01(mix.cloud)),
    insects: season === "summer" ? day * fine * (1 - 0.5 * clamp01(mix.cloud)) : 0,
    owl: night * dry * (1 - gust),
    frog: warm ? night * fine : 0,
  };
  return { beds, calls, season };
};

/** How a kind of call is spaced and voiced: rare, soft, often a little distant (background for work or study). */
export interface CallRule {
  /** Seconds between calls, picked evenly in this range. */
  readonly gap: readonly [number, number];
  /** Level in dB under the sprite's own, picked evenly in this range. */
  readonly level: readonly [number, number];
  /** Chance a call is muffled (low-passed, a little quieter): far off. */
  readonly muffle: number;
}

const BIRDS: Readonly<Record<Season, CallRule>> = {
  spring: { gap: [15, 50], level: [-16, -9], muffle: 0.5 },
  summer: { gap: [20, 60], level: [-16, -9], muffle: 0.5 },
  autumn: { gap: [25, 70], level: [-17, -10], muffle: 0.55 },
  winter: { gap: [45, 120], level: [-18, -11], muffle: 0.6 },
};

/** The rules by kind and season (the same numbers the desk samples were rendered with, `tools/ambient-sounds/samples.py`). */
export const callRule = (kind: CallKind, season: Season): CallRule => {
  switch (kind) {
    case "birds":
      return BIRDS[season];
    case "insects":
      return { gap: [60, 150], level: [-17, -10], muffle: 0.5 };
    case "owl":
      return season === "winter" ? { gap: [120, 300], level: [-16, -8], muffle: 0.7 } : { gap: [90, 240], level: [-14, -7], muffle: 0.6 };
    case "frog":
      return season === "summer" ? { gap: [20, 70], level: [-14, -6], muffle: 0.5 } : { gap: [35, 100], level: [-16, -8], muffle: 0.6 };
  }
};
