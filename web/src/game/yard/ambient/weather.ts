import { devWeather } from "./devOverrides";

/**
 * The yard's weather (owner, 5 Dec 2026). Looks only: no game rule and no
 * server call ever reads it.
 *
 * - The player picks it in Settings: Auto, Clear, Cloudy, Rain or Snow; new
 *   players start on Auto. Kept in this browser, like the other look settings.
 * - Auto drifts on its own: every {@link AUTO_SLOT_MINUTES} the weather is
 *   drawn again from the month's mix ({@link SEASON_MIX}; snow only in the
 *   winter months, December to February), the same on every reload, since
 *   the draw comes from the clock.
 * - Christmas: on Auto it snows. A player who picked Clear, Cloudy or Rain
 *   keeps that falling weather (the snowy ground stays).
 * - A frost raid's yard always snows.
 */

export type Weather = "clear" | "cloudy" | "rain" | "snow";
export type WeatherChoice = "auto" | Weather;

export const WEATHER_CHOICES: readonly WeatherChoice[] = ["auto", "clear", "cloudy", "rain", "snow"];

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

/** The player picks (Settings): saved, and shown at once. True if it was saved. */
export const setWeatherChoice = (next: WeatherChoice, store: Storage | null = storage()): boolean => {
  choice = next;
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

/** Each weather's weight by season (sums to 100). */
export const SEASON_MIX: Readonly<Record<"spring" | "summer" | "autumn" | "winter", Readonly<Record<Weather, number>>>> = {
  spring: { clear: 45, cloudy: 30, rain: 25, snow: 0 },
  summer: { clear: 60, cloudy: 25, rain: 15, snow: 0 },
  autumn: { clear: 35, cloudy: 35, rain: 30, snow: 0 },
  winter: { clear: 30, cloudy: 30, rain: 10, snow: 30 },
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
  for (const weather of ["clear", "cloudy", "rain", "snow"] as const) {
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
}

/** The weather to show. */
export const weatherFor = ({ choice, now, christmas, frost }: WeatherSituation): Weather => {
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

/** How much of each part a weather brings, 0-1; the yard eases between them. */
export interface WeatherMix {
  readonly cloud: number;
  readonly rain: number;
  readonly snow: number;
  readonly wind: number;
}

export const WEATHER_MIX: Readonly<Record<Weather, WeatherMix>> = {
  clear: { cloud: 0, rain: 0, snow: 0, wind: 0.3 },
  cloudy: { cloud: 1, rain: 0, snow: 0, wind: 0.65 },
  rain: { cloud: 1, rain: 1, snow: 0, wind: 0.85 },
  snow: { cloud: 0.55, rain: 0, snow: 1, wind: 0.4 },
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
  return { cloud: ease(from.cloud, to.cloud), rain: ease(from.rain, to.rain), snow: ease(from.snow, to.snow), wind: ease(from.wind, to.wind) };
};
