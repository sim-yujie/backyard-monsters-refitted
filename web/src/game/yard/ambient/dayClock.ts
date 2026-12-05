import { devClock, type DevClock } from "./devOverrides";

/**
 * Day and night on the player's own clock (owner, 5 Dec 2026): the device's
 * local time, fixed sunrise and sunset (no location asked), smooth dusk and
 * dawn.
 *
 * - Full day from {@link SUNRISE} + 30 min to {@link SUNSET} - 30 min.
 * - Dusk: from sunset - 30 min the light warms (the take's `dusk` colour, at
 *   its strongest at sunset) and the night grade comes in, full by sunset +
 *   60 min. Dawn mirrors it round sunrise.
 */

/** Minutes after midnight. */
export const SUNRISE = 6 * 60 + 30;
export const SUNSET = 18 * 60 + 30;
/** The night grade comes in over this many minutes before and after the sun's time. */
export const BLEND_BEFORE = 30;
export const BLEND_AFTER = 60;

export interface Daylight {
  /** 0 full day, 1 full night. */
  readonly night: number;
  /** 0-1: how much of the dusk / dawn warmth shows. */
  readonly warmth: number;
}

const smooth = (from: number, to: number, value: number): number => {
  const t = Math.min(1, Math.max(0, (value - from) / (to - from)));
  return t * t * (3 - 2 * t);
};

/** The light at `minutes` after midnight (0-1440). */
export const daylightAt = (minutes: number): Daylight => {
  const m = ((minutes % 1440) + 1440) % 1440;
  // Evening: day -> night across sunset; morning: night -> day across sunrise.
  const dusk = smooth(SUNSET - BLEND_BEFORE, SUNSET + BLEND_AFTER, m);
  const dawn = 1 - smooth(SUNRISE - BLEND_AFTER, SUNRISE + BLEND_BEFORE, m);
  const night = m >= 12 * 60 ? dusk : dawn;
  // Warmth peaks at the sun's time and is gone by an hour either side.
  const near = Math.min(Math.abs(m - SUNSET), Math.abs(m - SUNRISE));
  const warmth = near >= 60 ? 0 : 1 - smooth(0, 60, near);
  return { night, warmth };
};

/** Minutes after midnight of `date` on the device's clock, with seconds. */
export const localMinutes = (date: Date): number => date.getHours() * 60 + date.getMinutes() + date.getSeconds() / 60;

const pageStart = Date.now();

/**
 * The minutes after midnight the yard shows now: the device's clock, or the
 * dev one (`?yardtime=` or the dev picker: held, or sped up from when it was picked).
 */
export const yardMinutes = (now: number = Date.now(), dev: DevClock | null = devClock()): number => {
  if (!dev) return localMinutes(new Date(now));
  return (dev.minutes + ((now - (dev.from ?? pageStart)) / 60_000) * dev.speed) % 1440;
};
