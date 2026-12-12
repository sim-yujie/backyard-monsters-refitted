/**
 * The player's Look and Time picks for the living yard (owner, 5 Dec 2026),
 * beside the Weather pick (`weather.ts`). All three sit in Settings, are
 * kept in this browser like the other look settings, and show at once. Looks only: no game rule and no server call reads them.
 *
 * - **Look**: Light, Buttercup, Bluebell or Russet ({@link LOOK_CHOICES}); nothing kept is
 *   `DEFAULT_TAKE_ID` (`takes/index.ts`).
 * - **Time**: Real (the device's clock, the default), Dawn, Day, Dusk or Night
 *   (held), or Fast: a whole day and night in 24 minutes, running on from the
 *   moment it was picked ({@link fastMinutes}); the moment is kept with the
 *   pick, so a reload carries on where it was. Daydream only (owner, 6 Dec
 *   2026): normal play always shows the day, for visibility ({@link yardMinutes}).
 */

import { BLEND_AFTER, BLEND_BEFORE, SUNRISE, SUNSET, localMinutes } from "./dayClock";
import { devClock, devClockMinutes, type DevClock } from "./devOverrides";
import { yardViewActive } from "./yardView";

const storage = (): Storage | null => {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
};

/** Saves `value` under `key` (removes it for null); true if it was saved. */
const keep = (key: string, value: string | null, store: Storage | null): boolean => {
  try {
    if (value === null) store?.removeItem(key);
    else store?.setItem(key, value);
    return store !== null;
  } catch {
    return false;
  }
};

const read = (key: string, store: Storage | null): string | null => {
  try {
    return store?.getItem(key) ?? null;
  } catch {
    return null;
  }
};

/* ── Look ──────────────────────────────────────────────────────────────── */

/**
 * The looks a player can pick, by take id, with their Settings words (owner,
 * 9 Dec 2026): Light (the code-drawn placeholder), Buttercup (A, the
 * default), Bluebell (B) and Russet (D).
 */
export const LOOK_CHOICES: readonly { readonly id: string; readonly label: string }[] = [
  { id: "placeholder", label: "Light" },
  { id: "a", label: "Buttercup" },
  { id: "b", label: "Bluebell" },
  { id: "d", label: "Russet" },
];

/** Where this browser keeps the look; nothing kept is the default take. */
export const LOOK_KEY = "bymr.yardLook";

const isLook = (value: unknown): value is string => typeof value === "string" && LOOK_CHOICES.some((one) => one.id === value);

/** The saved look's take id, or null (nothing, unknown, or site data blocked). */
export const savedLookChoice = (store: Storage | null = storage()): string | null => {
  const value = read(LOOK_KEY, store);
  return isLook(value) ? value : null;
};

let look: string | null | undefined;
const lookListeners = new Set<(id: string | null) => void>();

/** The look picked on this page: a take id, or null for the default take. */
export const lookChoice = (): string | null => (look === undefined ? (look = savedLookChoice()) : look);

/** The player picks a look (null: the default): saved, and shown at once. True if it was saved. */
export const setLookChoice = (next: string | null, store: Storage | null = storage()): boolean => {
  const id = isLook(next) ? next : null;
  look = id;
  const saved = keep(LOOK_KEY, id, store);
  for (const listener of lookListeners) listener(id);
  return saved;
};

/** Hears every look pick; returns the unsubscribe. */
export const onLookChoice = (listener: (id: string | null) => void): (() => void) => {
  lookListeners.add(listener);
  return () => lookListeners.delete(listener);
};

/* ── Time ──────────────────────────────────────────────────────────────── */

export type TimeChoice = "real" | "dawn" | "day" | "dusk" | "night" | "fast";

export const TIME_CHOICES: readonly TimeChoice[] = ["real", "dawn", "day", "dusk", "night", "fast"];

/** The clock each held time shows, minutes after midnight. */
export const HELD_TIMES: Readonly<Record<"dawn" | "day" | "dusk" | "night", number>> = {
  dawn: 6 * 60 + 30,
  day: 12 * 60,
  dusk: 18 * 60 + 40,
  night: 22 * 60,
};

/** Where this browser keeps the time: `fast@<ms>` for Fast (when it was picked); nothing kept is Real. */
export const TIME_KEY = "bymr.yardTime";

/** A time pick: Fast carries the moment it started. */
export interface TimePick {
  readonly choice: TimeChoice;
  /** Fast only: when it was picked (ms since 1970). */
  readonly since?: number;
}

const REAL: TimePick = { choice: "real" };

/** Reads a kept time pick. */
export const parseTimePick = (raw: string | null): TimePick => {
  if (!raw) return REAL;
  const fast = /^fast@(\d+)$/.exec(raw);
  if (fast) return { choice: "fast", since: Number(fast[1]) };
  return (TIME_CHOICES as readonly string[]).includes(raw) && raw !== "fast" ? { choice: raw as TimeChoice } : REAL;
};

/** The saved time pick; Real when nothing (or something unknown) is kept or site data is blocked. */
export const savedTimePick = (store: Storage | null = storage()): TimePick => parseTimePick(read(TIME_KEY, store));

let time: TimePick | null = null;
const timeListeners = new Set<(pick: TimePick) => void>();

/** The time pick on this page. */
export const timePick = (): TimePick => (time ??= savedTimePick());

/** The player picks a time: saved, and shown at once (Fast starts from `now`). True if it was saved. */
export const setTimeChoice = (next: TimeChoice, store: Storage | null = storage(), now: number = Date.now()): boolean => {
  // Picking Fast again keeps the running loop rather than starting it over.
  const current = timePick();
  time = next === "fast" ? (current.choice === "fast" ? current : { choice: "fast", since: now }) : next === "real" ? REAL : { choice: next };
  const saved = keep(TIME_KEY, time.choice === "real" ? null : time.choice === "fast" ? `fast@${time.since}` : time.choice, store);
  for (const listener of timeListeners) listener(time);
  return saved;
};

/** Hears every time pick; returns the unsubscribe. */
export const onTimeChoice = (listener: (pick: TimePick) => void): (() => void) => {
  timeListeners.add(listener);
  return () => timeListeners.delete(listener);
};

/* ── Fast ──────────────────────────────────────────────────────────────── */

/**
 * Fast's day (owner, 5 Dec 2026: "variety via fast"): one whole loop in
 * {@link FAST_LOOP_MINUTES} real minutes. The clock is not just run 60 times
 * as fast: then the plain day (07:00 to 18:00) and the plain night would each
 * hold still for 11 minutes and the light would move for only 90 seconds at
 * each end, which reads as "Fast does nothing". Instead each part of the day
 * gets its share of the loop: 4 minutes of dawn, 8 of day, 4 of dusk, 8 of
 * night, the clock running evenly within each part.
 */
export const FAST_LOOP_MINUTES = 24;

/** The parts of the day: where each starts on the clock (minutes after midnight) and its real minutes in Fast's loop. */
const FAST_PARTS: readonly { readonly from: number; readonly to: number; readonly minutes: number }[] = [
  { from: SUNRISE - BLEND_AFTER, to: SUNRISE + BLEND_BEFORE, minutes: 4 }, // dawn 05:30-07:00
  { from: SUNRISE + BLEND_BEFORE, to: SUNSET - BLEND_BEFORE, minutes: 8 }, // day 07:00-18:00
  { from: SUNSET - BLEND_BEFORE, to: SUNSET + BLEND_AFTER, minutes: 4 }, // dusk 18:00-19:30
  { from: SUNSET + BLEND_AFTER, to: SUNRISE - BLEND_AFTER + 1440, minutes: 8 }, // night 19:30-05:30
];

const wrapDay = (minutes: number): number => ((minutes % 1440) + 1440) % 1440;

/** Where in Fast's loop (0-24 real minutes) the clock `minutes` falls. */
export const fastLoopAt = (minutes: number): number => {
  let m = wrapDay(minutes);
  if (m < FAST_PARTS[0]!.from) m += 1440;
  let at = 0;
  for (const part of FAST_PARTS) {
    if (m < part.to) return at + ((m - part.from) / (part.to - part.from)) * part.minutes;
    at += part.minutes;
  }
  return 0;
};

/** The clock (minutes after midnight) at `loop` real minutes into Fast's loop. */
export const fastClockAt = (loop: number): number => {
  let at = ((loop % FAST_LOOP_MINUTES) + FAST_LOOP_MINUTES) % FAST_LOOP_MINUTES;
  for (const part of FAST_PARTS) {
    if (at < part.minutes) return wrapDay(part.from + (at / part.minutes) * (part.to - part.from));
    at -= part.minutes;
  }
  return FAST_PARTS[0]!.from;
};

/** Fast's clock at `now`: from the device's clock at `since`, run on through the loop. */
export const fastMinutes = (since: number, now: number): number =>
  fastClockAt(fastLoopAt(localMinutes(new Date(since))) + Math.max(0, now - since) / 60_000);

/** The clock the yard shows for a time pick at `now` (minutes after midnight). */
export const pickedMinutes = (pick: TimePick, now: number): number => {
  switch (pick.choice) {
    case "real":
      return localMinutes(new Date(now));
    case "fast":
      return fastMinutes(pick.since ?? now, now);
    default:
      return HELD_TIMES[pick.choice];
  }
};

/** The clock normal play shows (owner, 6 Dec 2026): the held Day, whatever the Time pick says. */
export const PLAY_MINUTES = HELD_TIMES.day;

/**
 * The minutes after midnight the yard shows now (owner, 6 Dec 2026: day in
 * normal play, the Time pick only in Daydream):
 *
 * 1. a development build's `?yardtime=` clock, in both (for filming);
 * 2. inside Daydream (`yardView.ts`), the player's Time pick;
 * 3. otherwise the plain day ({@link PLAY_MINUTES}).
 */
export const yardMinutes = (
  now: number = Date.now(),
  dev: DevClock | null = devClock(),
  pick: TimePick = timePick(),
  daydream: boolean = yardViewActive(),
): number => (dev ? devClockMinutes(dev, now) : daydream ? pickedMinutes(pick, now) : PLAY_MINUTES);

/** Forgets the page's look and time picks and their listeners (tests). */
export const resetYardChoicesForTests = (): void => {
  look = undefined;
  time = null;
  lookListeners.clear();
  timeListeners.clear();
};
