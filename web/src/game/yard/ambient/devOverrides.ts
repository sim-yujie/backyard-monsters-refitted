/**
 * DEV-ONLY switches for the living yard, for the owner's look pick, filming
 * and checks. The dev picker chip (`ui/YardLookPicker.ts`, development build
 * only) changes them live and this browser remembers them (localStorage
 * {@link DEV_PICK_KEY}); the page address can also set them for one visit:
 *
 * - `?yardlook=<id>`: which look take (`takes/index.ts`) the yard shows.
 * - `?yardtime=21:30`: the clock the day and night follow, held still (`HH:MM`, 24 h).
 *   `?yardtime=21:30+60` runs it 60 times as fast from 21:30 (a day in 24 minutes).
 * - `?yardweather=rain`: the weather, whatever the Settings say (`clear`,
 *   `cloudy`, `rain`, `snow`, `auto`).
 * - `?yardambient=0`: the whole living yard off (frame-time checks), as `?snow=0` does for the snow.
 *
 * An address switch wins over the remembered pick for that page. Each is
 * read through a literal `import.meta.env.DEV` check, so a production build
 * drops them and always shows the default take, the real clock and the
 * player's pick.
 */

const pageSearch = (): string => {
  try {
    return typeof location === "undefined" ? "" : location.search;
  } catch {
    return "";
  }
};

/** The dev pick: a take id, a `HH:MM[+speed]` clock and a weather; null is "as normal". */
export interface DevYardPick {
  readonly look: string | null;
  readonly time: string | null;
  readonly weather: string | null;
}

/** Where a development browser remembers the picker's choice. */
export const DEV_PICK_KEY = "bymr.dev.yardPick";

const NOTHING: DevYardPick = { look: null, time: null, weather: null };

const devStorage = (): Storage | null => {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
};

const text = (value: unknown): string | null => (typeof value === "string" && value !== "" ? value : null);

/** The remembered pick (nothing when none, unreadable or site data is blocked). */
export const savedDevPick = (store: Storage | null = devStorage()): DevYardPick => {
  try {
    const raw = store?.getItem(DEV_PICK_KEY);
    if (!raw) return NOTHING;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    return { look: text(parsed["look"]), time: text(parsed["time"]), weather: text(parsed["weather"]) };
  } catch {
    return NOTHING;
  }
};

/** The remembered pick with the page address's switches laid over it. */
export const startingDevPick = (search: string, saved: DevYardPick): DevYardPick => {
  const params = new URLSearchParams(search);
  return {
    look: params.get("yardlook") ?? saved.look,
    time: params.get("yardtime") ?? saved.time,
    weather: params.get("yardweather") ?? saved.weather,
  };
};

let pick: DevYardPick | null = null;
/** When the clock was last picked (a sped-up clock runs from here). */
let clockFrom = Date.now();
const pickListeners = new Set<(pick: DevYardPick) => void>();

/** The dev pick in force on this page (development build), else null. */
export const devPick = (dev: boolean = import.meta.env.DEV): DevYardPick | null =>
  dev ? (pick ??= startingDevPick(pageSearch(), savedDevPick())) : null;

/** The picker changes the dev pick: shown at once and remembered in this browser. Does nothing in production. */
export const setDevPick = (
  next: Partial<DevYardPick>,
  store: Storage | null = devStorage(),
  dev: boolean = import.meta.env.DEV,
): void => {
  const now = devPick(dev);
  if (!now) return;
  if (next.time !== undefined && next.time !== now.time) clockFrom = Date.now();
  pick = { ...now, ...next };
  try {
    store?.setItem(DEV_PICK_KEY, JSON.stringify(pick));
  } catch {
    // Site data blocked: the pick holds for this page only.
  }
  for (const listener of pickListeners) listener(pick);
};

/** Hears every dev pick; returns the unsubscribe. */
export const onDevPick = (listener: (pick: DevYardPick) => void): (() => void) => {
  pickListeners.add(listener);
  return () => pickListeners.delete(listener);
};

/** Forgets the page's dev pick (tests); listeners stay (the active take's among them). */
export const resetDevPickForTests = (): void => {
  pick = null;
  clockFrom = Date.now();
};

/**
 * The take id asked for in a development build, else null. With `search`
 * given, only that address is read; without, the live dev pick.
 */
export const devLookId = (search?: string, dev: boolean = import.meta.env.DEV): string | null => {
  if (!dev) return null;
  return search === undefined ? (devPick(dev)?.look ?? null) : new URLSearchParams(search).get("yardlook");
};

/** A held (or sped-up) clock from `HH:MM[+speed]`: minutes after midnight, and how fast it runs from `from`. */
export interface DevClock {
  readonly minutes: number;
  readonly speed: number;
  /** When it started running (ms); the page's start when not given. */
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

/** The dev clock in a development build (the address's when `search` is given, else the live pick), else null. */
export const devClock = (search?: string, dev: boolean = import.meta.env.DEV): DevClock | null => {
  if (!dev) return null;
  if (search !== undefined) return parseDevClock(new URLSearchParams(search).get("yardtime"));
  const clock = parseDevClock(devPick(dev)?.time ?? null);
  return clock ? { ...clock, from: clockFrom } : null;
};

/** The dev weather in a development build, else null (the value is checked by `weather.ts`). */
export const devWeather = (search?: string, dev: boolean = import.meta.env.DEV): string | null => {
  if (!dev) return null;
  return search === undefined ? (devPick(dev)?.weather ?? null) : new URLSearchParams(search).get("yardweather");
};

/** `?yardambient=0` in a development build: the living yard off, for frame-time checks. */
export const devAmbientOff = (search: string = pageSearch(), dev: boolean = import.meta.env.DEV): boolean => {
  if (!dev) return false;
  const value = new URLSearchParams(search).get("yardambient");
  return value === "0" || value === "off";
};
