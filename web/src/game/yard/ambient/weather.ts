import { playerPickedSmoothSetting, smoothWeatherClear } from "@/game/smooth/smoothMarks";
import { devWeather } from "./devOverrides";

/**
 * The yard's weather (owner, 5 Dec 2026). Looks only: no game rule and no
 * server call ever reads it.
 *
 * - The player picks it in Settings: Auto, Clear, Sunny, Cloudy, Windy,
 *   Drizzle, Rain, Snow or Snowstorm (owner, 5 Dec 2026: Clear is plain, no
 *   weather; Sunny is warmer, brighter light with soft sun rays); new players
 *   start on Auto. Kept in this browser, like the other look settings.
 * - Auto drifts on its own: every {@link AUTO_SLOT_MINUTES} the weather is
 *   drawn again from the month's mix ({@link SEASON_MIX}; Snow and Snowstorm
 *   only in the winter months, December to February, the storm rarer), the
 *   same on every reload, since the draw comes from the clock.
 * - Christmas: on Auto it snows. A player who picked another weather keeps
 *   it, falling over the snowy ground.
 * - A frost raid's yard always snows.
 * - Frostmaw's storm (the Christmas chain's steps 1 and 2, owner 8 Dec 2026)
 *   is a Snowstorm whatever the pick.
 */

export type Weather = "clear" | "sunny" | "cloudy" | "windy" | "drizzle" | "rain" | "snow" | "snowstorm";
export type WeatherChoice = "auto" | Weather;

/** Every weather, in the order Settings lists them. */
export const WEATHERS: readonly Weather[] = ["clear", "sunny", "cloudy", "windy", "drizzle", "rain", "snow", "snowstorm"];

export const WEATHER_CHOICES: readonly WeatherChoice[] = ["auto", ...WEATHERS];

/** Where this browser keeps the pick; nothing kept is Auto. */
export const WEATHER_KEY = "bymr.yardWeather";

const storage = (): Storage | null => {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
};

const isChoice = (value: unknown): value is WeatherChoice =>
  typeof value === "string" && (WEATHER_CHOICES as readonly string[]).includes(value);

/** The saved pick; Auto when nothing (or something unknown) is kept or site data is blocked. */
export const savedWeatherChoice = (store: Storage | null = storage()): WeatherChoice => {
  try {
    const value = store?.getItem(WEATHER_KEY);
    return isChoice(value) ? value : "auto";
  } catch {
    return "auto";
  }
};

let choice: WeatherChoice | null = null;
const listeners = new Set<(choice: WeatherChoice) => void>();

/** The pick in force: `?yardweather=` in a development build, else the saved one. */
export const weatherChoice = (): WeatherChoice => {
  const dev = devWeather();
  if (isChoice(dev)) return dev;
  return (choice ??= savedWeatherChoice());
};

/**
 * The pick the yard shows: `?yardweather=` in a development build, else Clear while the smoothness
 * guard holds this device's weather there (patch 11.6, `smooth/smoothMarks.ts`), else the pick.
 */
export const shownWeatherChoice = (): WeatherChoice => {
  const dev = devWeather();
  if (isChoice(dev)) return dev;
  return smoothWeatherClear() ? "clear" : weatherChoice();
};

/**
 * The player picks (Settings): saved, and shown at once. True if it was saved. The pick wins over
 * the smoothness guard's Clear (patch 11.6).
 */
export const setWeatherChoice = (next: WeatherChoice, store: Storage | null = storage()): boolean => {
  choice = next;
  playerPickedSmoothSetting("weather", store);
  let saved = false;
  try {
    if (next === "auto") store?.removeItem(WEATHER_KEY);
    else store?.setItem(WEATHER_KEY, next);
    saved = store !== null;
  } catch {
    saved = false;
  }
  for (const listener of listeners) listener(next);
  return saved;
};

/** Calls `listener` on every pick; returns the unsubscribe. */
export const onWeatherChoice = (listener: (choice: WeatherChoice) => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** Forgets the page's pick (tests). */
export const resetWeatherForTests = (): void => {
  choice = null;
  listeners.clear();
};

/* ── Auto ──────────────────────────────────────────────────────────────── */

/** Auto draws the weather again this often. */
export const AUTO_SLOT_MINUTES = 45;

/**
 * Each weather's weight by season (sums to 100): Sunny most in summer, Windy
 * and the wet ones most in autumn, Snow and Snowstorm only in winter (the
 * storm rarer than the snow).
 */
export const SEASON_MIX: Readonly<Record<"spring" | "summer" | "autumn" | "winter", Readonly<Record<Weather, number>>>> = {
  spring: { clear: 25, sunny: 15, cloudy: 20, windy: 12, drizzle: 15, rain: 13, snow: 0, snowstorm: 0 },
  summer: { clear: 25, sunny: 35, cloudy: 15, windy: 8, drizzle: 8, rain: 9, snow: 0, snowstorm: 0 },
  autumn: { clear: 20, sunny: 8, cloudy: 24, windy: 18, drizzle: 15, rain: 15, snow: 0, snowstorm: 0 },
  winter: { clear: 18, sunny: 5, cloudy: 22, windy: 12, drizzle: 6, rain: 7, snow: 22, snowstorm: 8 },
};

/** The season of a month (0 January): winter December to February, as in the north. */
export const monthSeason = (month: number): keyof typeof SEASON_MIX =>
  month === 11 || month <= 1 ? "winter" : month <= 4 ? "spring" : month <= 7 ? "summer" : "autumn";

/** A number 0-1 from a whole number, always the same for the same one. */
const hash01 = (value: number): number => {
  let t = (value ^ 0x9e3779b9) >>> 0;
  t = Math.imul(t ^ (t >>> 16), 0x7feb352d) >>> 0;
  t = Math.imul(t ^ (t >>> 15), 0x846ca68b) >>> 0;
  return ((t ^ (t >>> 16)) >>> 0) / 4_294_967_296;
};

/** Auto's weather at `now`, on the device's month. */
export const autoWeather = (now: Date): Weather => {
  const slot = Math.floor(now.getTime() / 60_000 / AUTO_SLOT_MINUTES);
  const mix = SEASON_MIX[monthSeason(now.getMonth())];
  let pick = hash01(slot) * 100;
  for (const weather of WEATHERS) {
    pick -= mix[weather];
    if (pick < 0) return weather;
  }
  return "clear";
};

/** What decides the weather on show. */
export interface WeatherSituation {
  readonly choice: WeatherChoice;
  readonly now: Date;
  /** Christmas is on (`game/season.ts`). */
  readonly christmas: boolean;
  /** A frost raid's snowfield is down (`YardRenderer.setFrostSnow`). */
  readonly frost: boolean;
  /** Frostmaw's storm blows (`YardRenderer.setFrostStorm`): a Snowstorm over every pick. */
  readonly storm?: boolean;
}

/** The weather to show. */
export const weatherFor = ({ choice, now, christmas, frost, storm }: WeatherSituation): Weather => {
  if (storm) return "snowstorm";
  if (frost) return "snow";
  if (choice === "auto") return christmas ? "snow" : autoWeather(now);
  return choice;
};

/**
 * Whether the ground is snowed over: Christmas, a frost raid, or the Snow
 * ground. There are no grass tufts, butterflies or puddles on it.
 */
export const snowyGround = (christmas: boolean, frost: boolean, groundIsSnow: boolean): boolean =>
  christmas || frost || groundIsSnow;

/**
 * How much of each part a weather brings, 0-1; the yard eases between them.
 * `rain` is also how heavy: Drizzle is a third of Rain (fewer, finer drops,
 * smaller puddles). `gust` is the hard wind of Windy and the Snowstorm (grass
 * bent over, leaves blowing); `storm` the Snowstorm's heavy, wind-driven snow
 * and dim light; `sun` Sunny's warm light and rays. `cloud` is how overcast
 * (the grade dims with it); `shade` the drifting cloud shadows on the yard,
 * which need sun breaking through: none in a Snowstorm (owner, 10 Dec 2026:
 * "during the snowstorm there shouldn't be cloud shadows on the yard"), so a
 * storm starting fades them out and one ending fades them back in.
 */
export interface WeatherMix {
  readonly cloud: number;
  readonly shade: number;
  readonly rain: number;
  readonly snow: number;
  readonly wind: number;
  readonly gust: number;
  readonly storm: number;
  readonly sun: number;
}

const CALM = { cloud: 0, shade: 0, rain: 0, snow: 0, wind: 0.3, gust: 0, storm: 0, sun: 0 } as const;

export const WEATHER_MIX: Readonly<Record<Weather, WeatherMix>> = {
  clear: CALM,
  sunny: { ...CALM, wind: 0.2, sun: 1 },
  cloudy: { ...CALM, cloud: 1, shade: 1, wind: 0.65 },
  windy: { ...CALM, cloud: 0.35, shade: 0.35, wind: 1, gust: 1 },
  drizzle: { ...CALM, cloud: 0.8, shade: 0.8, rain: 0.35, wind: 0.5 },
  rain: { ...CALM, cloud: 1, shade: 1, rain: 1, wind: 0.85 },
  snow: { ...CALM, cloud: 0.55, shade: 0.55, snow: 1, wind: 0.4 },
  snowstorm: { ...CALM, cloud: 1, shade: 0, snow: 1, wind: 1, gust: 0.7, storm: 1 },
};

/** Seconds the yard takes to ease from one weather to the next. */
export const WEATHER_EASE_SECONDS = 12;

/** `from` eased toward `to` by a frame of `step` seconds. */
export const easeMix = (from: WeatherMix, to: WeatherMix, step: number): WeatherMix => {
  const k = Math.min(1, Math.max(0, step) / WEATHER_EASE_SECONDS);
  const ease = (a: number, b: number): number => {
    const next = a + (b - a) * k;
    return Math.abs(b - next) < 0.002 ? b : next;
  };
  return {
    cloud: ease(from.cloud, to.cloud),
    shade: ease(from.shade, to.shade),
    rain: ease(from.rain, to.rain),
    snow: ease(from.snow, to.snow),
    wind: ease(from.wind, to.wind),
    gust: ease(from.gust, to.gust),
    storm: ease(from.storm, to.storm),
    sun: ease(from.sun, to.sun),
  };
};
