import type { Quality } from "@/game/quality";

/**
 * What the smoothness guard has lowered on this device (patch 11.6, owner's fix A, desk card lag1,
 * 13 Dec 2026). The guard itself is `smoothGuard.ts`; this file is only what it keeps.
 *
 * The four steps, two per screen, each kept with the time it was taken:
 * - `weather`: the yard's weather shows Clear, whatever the pick (Auto, Snowstorm...).
 * - `low`: the yard draws at Low (the living yard's moving pieces off at once; from the next page
 *   load the whole game's Quality is held at Low, as safe mode's cap is).
 * - `mapLow`: Map Room 2 opens at Low, as the stall rescue's hold does (`prepareRescue.ts`).
 * - `mapPlain`: Map Room 2 opens on its plain tiles, without the painted look.
 *
 * **Kept for a week, and across new betas.** Unlike the map rescue's marks (`LATCH_RELEASE`), a new
 * `GAME_VERSION` or beta does not wipe these: a phone that could not draw the storm last night
 * cannot tonight either, whatever we shipped. Each step is forgotten {@link SMOOTH_MS} after it was
 * taken, and the device gets the full look again.
 *
 * **The player's choice wins.** Picking a Weather in Settings clears `weather`; picking a Quality
 * clears `low`, `mapLow` and `mapPlain` (`quality.ts` setQuality). A pick that undoes a step is
 * also remembered for the week (`keptWeather`, `keptQuality`), so the guard does not lower that
 * setting again behind the player's back.
 *
 * With site data blocked, or anything unreadable kept, nothing is kept and the guard does not step.
 */

/** Where it is kept: `{"weather":<ms>,"low":<ms>,"mapLow":<ms>,"mapPlain":<ms>,"keptWeather":<ms>,"keptQuality":<ms>}`. */
export const SMOOTH_KEY = "bymr.smoothGuard";

/** How long a step (and a player's undo of one) is kept: a week. */
export const SMOOTH_MS = 7 * 24 * 60 * 60 * 1000;

export type SmoothStep = "weather" | "low" | "mapLow" | "mapPlain";

export const SMOOTH_STEPS: readonly SmoothStep[] = ["weather", "low", "mapLow", "mapPlain"];

/** The setting a step lowers, which the player's own pick of it undoes. */
export type SmoothSetting = "weather" | "quality";

export const settingOf = (step: SmoothStep): SmoothSetting => (step === "weather" ? "weather" : "quality");

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

/** When each step was taken, and when the player undid one of each setting (ms since the epoch). */
export type SmoothMarks = Readonly<Partial<Record<SmoothStep | "keptWeather" | "keptQuality", number>>>;

const KEYS = [...SMOOTH_STEPS, "keptWeather", "keptQuality"] as const;

const browserStore = (): Store | null => {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
};

/** Whether a mark taken at `at` still counts at `now` (a clock set back makes it a stranger: dropped). */
const live = (at: number | undefined, now: number): at is number =>
  typeof at === "number" && Number.isFinite(at) && at <= now && now - at < SMOOTH_MS;

/** `quality()` asks many times a second: the last value read is not parsed again. */
let lastRaw: string | null = null;
let lastParsed: SmoothMarks = {};

/** The marks still in force; empty when none, or when nothing can be read. */
export const readSmoothMarks = (store: Store | null = browserStore(), now: number = Date.now()): SmoothMarks => {
  let raw: string | null;
  try {
    raw = store?.getItem(SMOOTH_KEY) ?? null;
  } catch {
    return {};
  }
  if (raw === null) return {};
  if (raw !== lastRaw) {
    lastRaw = raw;
    try {
      const kept = JSON.parse(raw) as Record<string, unknown> | null;
      const parsed: Partial<Record<(typeof KEYS)[number], number>> = {};
      if (kept && typeof kept === "object") {
        for (const key of KEYS) {
          const value = kept[key];
          if (typeof value === "number" && Number.isFinite(value)) parsed[key] = value;
        }
      }
      lastParsed = parsed;
    } catch {
      lastParsed = {};
    }
  }
  const fresh: Partial<Record<(typeof KEYS)[number], number>> = {};
  for (const key of KEYS) {
    const at = lastParsed[key];
    if (live(at, now)) fresh[key] = at;
  }
  return fresh;
};

const writeMarks = (store: Store | null, marks: SmoothMarks): boolean => {
  try {
    if (!store) return false;
    if (Object.keys(marks).length === 0) store.removeItem(SMOOTH_KEY);
    else store.setItem(SMOOTH_KEY, JSON.stringify(marks));
    return true;
  } catch {
    return false;
  }
};

const listeners = new Set<(marks: SmoothMarks) => void>();

/** Calls `listener` whenever a step is taken or undone; returns the unsubscribe. */
export const onSmoothMarks = (listener: (marks: SmoothMarks) => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

const tell = (marks: SmoothMarks): void => {
  for (const listener of listeners) listener(marks);
};

/** Whether `step` is in force on this device. */
export const smoothStepOn = (step: SmoothStep, store: Store | null = browserStore(), now: number = Date.now()): boolean =>
  readSmoothMarks(store, now)[step] !== undefined;

/** Whether the player undid a step of `setting` this week: the guard leaves it alone. */
export const smoothKept = (setting: SmoothSetting, store: Store | null = browserStore(), now: number = Date.now()): boolean =>
  readSmoothMarks(store, now)[setting === "weather" ? "keptWeather" : "keptQuality"] !== undefined;

/**
 * Takes a step: kept from `now` for a week. False when it could not be kept (site data blocked):
 * the guard then does not step at all, so a device it cannot remember is not lowered on every load.
 */
export const takeSmoothStep = (step: SmoothStep, store: Store | null = browserStore(), now: number = Date.now()): boolean => {
  const marks = { ...readSmoothMarks(store, now), [step]: now };
  if (!writeMarks(store, marks)) return false;
  tell(marks);
  return true;
};

/**
 * The player picked `setting` in Settings: their choice wins. The guard's steps of that setting
 * go, and if there were any, the undo is kept for the week so the guard does not take them again.
 */
export const playerPickedSmoothSetting = (setting: SmoothSetting, store: Store | null = browserStore(), now: number = Date.now()): void => {
  const before = readSmoothMarks(store, now);
  const undone = SMOOTH_STEPS.filter((step) => settingOf(step) === setting && before[step] !== undefined);
  if (undone.length === 0) return;
  const marks: Partial<Record<(typeof KEYS)[number], number>> = { ...before };
  for (const step of undone) delete marks[step];
  marks[setting === "weather" ? "keptWeather" : "keptQuality"] = now;
  if (writeMarks(store, marks)) tell(marks);
};

/** Forgets everything (tests, and the dev switch). */
export const clearSmoothMarks = (store: Store | null = browserStore()): void => {
  try {
    store?.removeItem(SMOOTH_KEY);
  } catch {
    // Nothing was kept.
  }
  lastRaw = null;
  lastParsed = {};
  tell({});
};

/* ── What the steps mean for the settings ─────────────────────────────── */

/** The yard's weather shows Clear on this device (the `weather` step). */
export const smoothWeatherClear = (store?: Store | null, now?: number): boolean => smoothStepOn("weather", store ?? browserStore(), now);

/** The live cap the guard puts on the yard's look now: `low` once the `low` step is taken, else null. */
export const smoothYardCap = (store?: Store | null, now?: number): Quality | null =>
  smoothStepOn("low", store ?? browserStore(), now) ? "low" : null;

/**
 * The cap on the whole game's Quality, read once a page load (`quality.ts`): like safe mode's, it
 * is in force from the load after the step, so the sheets already on screen and those still to
 * come are of one level. The yard's own look follows the step at once ({@link smoothYardCap}).
 */
let capAtLoad: Quality | null | undefined;

export const smoothQualityCapAtLoad = (store?: Store | null): Quality | null => (capAtLoad ??= smoothYardCap(store));

/** Tests: read the page-load cap again on the next ask. */
export const resetSmoothCapAtLoad = (): void => {
  capAtLoad = undefined;
};

/** Map Room 2 opens at Low here (the `mapLow` step). */
export const smoothMapLow = (store?: Store | null, now?: number): boolean => smoothStepOn("mapLow", store ?? browserStore(), now);

/** Map Room 2 opens on its plain tiles here (the `mapPlain` step). */
export const smoothMapPlain = (store?: Store | null, now?: number): boolean => smoothStepOn("mapPlain", store ?? browserStore(), now);

/** Whether any step of the Quality kind is in force (for the Settings line). */
export const smoothQualityLowered = (store?: Store | null, now?: number): boolean => {
  const marks = readSmoothMarks(store ?? browserStore(), now);
  return marks.low !== undefined || marks.mapLow !== undefined || marks.mapPlain !== undefined;
};
