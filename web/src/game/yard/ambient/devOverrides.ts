/**
 * DEV-ONLY page-address switches for the living yard, for filming and checks.
 * They win over the player's picks (Settings or the dev "Look" chip,
 * `yardChoice.ts` and `weather.ts`) for that one visit:
 *
 * - `?yardlook=<id>`: which look take (`takes/index.ts`) the yard shows.
 * - `?yardtime=21:30`: the clock the day and night follow, held still (`HH:MM`, 24 h).
 *   `?yardtime=21:30+60` runs it 60 times as fast from 21:30, from the page's load.
 * - `?yardweather=rain`: the weather (`auto` or any weather in `weather.ts`).
 * - `?yardambient=0`: the whole living yard off (frame-time checks), as `?snow=0` does for the snow.
 *
 * Each is read through a literal `import.meta.env.DEV` check, so a production
 * build drops them and always follows the player's picks.
 *
 * (Until 5 Dec 2026 the dev chip kept its own pick here, with a "Mine"
 * weather meaning "whatever Settings says"; the chip now sets the player's
 * own picks, so there is one pick and no "Mine".)
 */

const pageSearch = (): string => {
  try {
    return typeof location === "undefined" ? "" : location.search;
  } catch {
    return "";
  }
};

/** When this page loaded: a sped-up `?yardtime=` clock runs from here. */
const pageStart = Date.now();

/** The take id asked for by the page address in a development build, else null. */
export const devLookId = (search: string = pageSearch(), dev: boolean = import.meta.env.DEV): string | null =>
  dev ? new URLSearchParams(search).get("yardlook") : null;

/** A held (or sped-up) clock from `HH:MM[+speed]`: minutes after midnight, and how fast it runs from `from`. */
export interface DevClock {
  readonly minutes: number;
  readonly speed: number;
  /** When it started running (ms); the page's load when not given. */
  readonly from?: number;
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

/** The page address's dev clock in a development build, else null. */
export const devClock = (search: string = pageSearch(), dev: boolean = import.meta.env.DEV): DevClock | null => {
  if (!dev) return null;
  const clock = parseDevClock(new URLSearchParams(search).get("yardtime"));
  return clock ? { ...clock, from: pageStart } : null;
};

/** The minutes after midnight a dev clock shows at `now`. */
export const devClockMinutes = (clock: DevClock, now: number): number =>
  (((clock.minutes + ((now - (clock.from ?? pageStart)) / 60_000) * clock.speed) % 1440) + 1440) % 1440;

/** The page address's dev weather in a development build, else null (the value is checked by `weather.ts`). */
export const devWeather = (search: string = pageSearch(), dev: boolean = import.meta.env.DEV): string | null =>
  dev ? new URLSearchParams(search).get("yardweather") : null;

/** `?yardambient=0` in a development build: the living yard off, for frame-time checks. */
export const devAmbientOff = (search: string = pageSearch(), dev: boolean = import.meta.env.DEV): boolean => {
  if (!dev) return false;
  const value = new URLSearchParams(search).get("yardambient");
  return value === "0" || value === "off";
};
