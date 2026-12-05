/**
 * DEV-ONLY address switches for the living yard, for filming and checks:
 *
 * - `?yardlook=<id>`: which look take (`takes/index.ts`) the yard shows.
 * - `?yardtime=21:30`: the clock the day and night follow, held still (`HH:MM`, 24 h).
 *   `?yardtime=21:30+60` runs it 60 times as fast from 21:30 (a day in 24 minutes).
 * - `?yardweather=rain`: the weather, whatever the Settings say (`clear`,
 *   `cloudy`, `rain`, `snow`, `auto`).
 * - `?yardambient=0`: the whole living yard off (frame-time checks), as `?snow=0` does for the snow.
 *
 * Each is read through a literal `import.meta.env.DEV` check, so a production
 * build drops them and always shows the default take, the real clock and the
 * player's pick.
 */

const pageSearch = (): string => {
  try {
    return typeof location === "undefined" ? "" : location.search;
  } catch {
    return "";
  }
};

/** `?yardlook=` in a development build, else null. */
export const devLookId = (search: string = pageSearch(), dev: boolean = import.meta.env.DEV): string | null =>
  dev ? new URLSearchParams(search).get("yardlook") : null;

/** A held (or sped-up) clock from `?yardtime=HH:MM[+speed]`: minutes after midnight now, or null. */
export interface DevClock {
  readonly minutes: number;
  readonly speed: number;
}

/** Reads `HH:MM[+speed]`; null when it is not one. */
export const parseDevClock = (raw: string | null): DevClock | null => {
  const match = /^(\d{1,2}):(\d{2})(?:\+(\d+(?:\.\d+)?))?$/.exec(raw ?? "");
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return null;
  return { minutes: hours * 60 + minutes, speed: match[3] ? Number(match[3]) : 0 };
};

/** `?yardtime=` in a development build, else null. */
export const devClock = (search: string = pageSearch(), dev: boolean = import.meta.env.DEV): DevClock | null =>
  dev ? parseDevClock(new URLSearchParams(search).get("yardtime")) : null;

/** `?yardweather=` in a development build, else null (the value is checked by `weather.ts`). */
export const devWeather = (search: string = pageSearch(), dev: boolean = import.meta.env.DEV): string | null =>
  dev ? new URLSearchParams(search).get("yardweather") : null;

/** `?yardambient=0` in a development build: the living yard off, for frame-time checks. */
export const devAmbientOff = (search: string = pageSearch(), dev: boolean = import.meta.env.DEV): boolean => {
  if (!dev) return false;
  const value = new URLSearchParams(search).get("yardambient");
  return value === "0" || value === "off";
};
