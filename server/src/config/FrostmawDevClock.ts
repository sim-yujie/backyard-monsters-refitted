import { Env } from "../enums/Env.js";
import { logger } from "../utils/logger.js";

/**
 * Frostmaw's fast clock, for the owner's own dev server only (owner, Review
 * Desk 9 Dec 2026: "1 event day = 15 minutes", to play the whole event in an
 * evening before release).
 *
 * `FROSTMAW_DEV_DAY_SECONDS=900` in `server/.env` makes one Frostmaw "day"
 * last that many real seconds, and one Frostmaw "hour" a 24th of it. Every
 * Frostmaw and Frozen Wasteland timer that counts days or hours reads it
 * through {@link frostDays} and {@link frostHours} (or the window's
 * `daySeconds`, which `scheduleGame.ts` sets from it):
 *
 * - the gap between chain steps, `gapHours` (23 hours: 23/24 of a day, so
 *   862.5 s, rounded to 863 s, on a 900 s day; `raids/frostChain.ts`);
 * - the day each Wasteland ring opens, `ringDays` (`wasteland/wasteland.ts`);
 * - the "per day" of the paid helps limit, `helpsPerDay`
 *   (`wasteland/wastelandStore.ts`);
 * - the dev fast-forward's `hoursAgo` (`controllers/raid/raid.ts`).
 *
 * The event's own length is its calendar run's, in real time: the dev
 * command (`scripts/frostmaw-dev.ts`) puts a run of 3 real days on the
 * calendar by default (`--hours`, `--real-days` or `--days` for another), so
 * the steps and rings come fast but the event stays open to test at leisure.
 *
 * REFUSED unless the server is a local one: `ENV` is `local` and `NODE_ENV`
 * is not `production`. Set anywhere else it is ignored, with a loud line in
 * the log, and every timer keeps its real day. Ignored under `bun test`
 * (`NODE_ENV=test`) too, so a dev `.env` with the line cannot change the
 * tests' numbers; tests pass their env to {@link readFrostmawDevClock}.
 * Without the setting nothing changes at all: the windows carry no
 * `daySeconds` and every timer uses {@link REAL_DAY_SECONDS}.
 */

export const FROSTMAW_DEV_DAY_SETTING = "FROSTMAW_DEV_DAY_SECONDS";
/** A real day, in seconds: the clock everywhere but a dev server with the setting. */
export const REAL_DAY_SECONDS = 86_400;
/** The shortest fast day accepted: a minute (a helper's own test), so a step gap is never under a few seconds. */
export const MIN_DEV_DAY_SECONDS = 60;

type EnvLike = Record<string, string | undefined>;

export interface FrostmawDevClock {
  /** Real seconds in one Frostmaw day. */
  readonly daySeconds: number;
  /** The fast clock is on. */
  readonly fast: boolean;
  /** Why the setting was ignored, for the log; null when it was absent or taken. */
  readonly ignored: string | null;
}

const REAL: FrostmawDevClock = { daySeconds: REAL_DAY_SECONDS, fast: false, ignored: null };

/** Whether these settings are a production server's (`StartupSafety.ts`'s test). */
export const looksProduction = (env: EnvLike): boolean => env.ENV === Env.PROD || env.NODE_ENV === "production";

/** The clock `env` asks for, and why not when it is refused. Pure. */
export const readFrostmawDevClock = (env: EnvLike): FrostmawDevClock => {
  const raw = env[FROSTMAW_DEV_DAY_SETTING]?.trim().replace(/^(['"])(.*)\1$/, "$2");
  if (!raw) return REAL;
  if (looksProduction(env)) {
    return { ...REAL, ignored: `${FROSTMAW_DEV_DAY_SETTING} is set on a PRODUCTION server: IGNORED, Frostmaw keeps real days` };
  }
  if (env.ENV !== Env.LOCAL) {
    return { ...REAL, ignored: `${FROSTMAW_DEV_DAY_SETTING} needs ENV=local: IGNORED, Frostmaw keeps real days` };
  }
  const seconds = Number(raw);
  if (!Number.isSafeInteger(seconds) || seconds < MIN_DEV_DAY_SECONDS || seconds > REAL_DAY_SECONDS) {
    return {
      ...REAL,
      ignored: `${FROSTMAW_DEV_DAY_SETTING}=${raw} is not a whole number of seconds from ${MIN_DEV_DAY_SECONDS} to ${REAL_DAY_SECONDS}: IGNORED, Frostmaw keeps real days`,
    };
  }
  if (seconds === REAL_DAY_SECONDS) return REAL;
  return { daySeconds: seconds, fast: true, ignored: null };
};

/** The clock `env` asks for, said in the log: a loud error when the setting is ignored, a warning when the fast clock is on. */
export const announceFrostmawDevClock = (env: EnvLike): FrostmawDevClock => {
  const clock = readFrostmawDevClock(env);
  if (clock.ignored) logger.error(`!!! ${clock.ignored} !!!`);
  else if (clock.fast) {
    logger.warn(
      `FROSTMAW DEV CLOCK ON: 1 Frostmaw day = ${clock.daySeconds} s (${(clock.daySeconds / 60).toFixed(1)} min); dev server only (${FROSTMAW_DEV_DAY_SETTING})`
    );
  }
  return clock;
};

let held: FrostmawDevClock | null = null;

/**
 * This server's clock, read once from `process.env` (said in the log the
 * first time, `server.ts` at start). Real days under `bun test`.
 */
export const frostmawDevClock = (): FrostmawDevClock => {
  if (held) return held;
  if (process.env.NODE_ENV === "test") return REAL;
  held = announceFrostmawDevClock(process.env);
  return held;
};

/** Real seconds in one Frostmaw day on this server. */
export const frostDaySeconds = (): number => frostmawDevClock().daySeconds;

/** `days` Frostmaw days in real seconds, on a day of `daySeconds`. */
export const frostDays = (days: number, daySeconds: number = frostDaySeconds()): number => Math.round(days * daySeconds);

/** `hours` Frostmaw hours (a 24th of its day) in real seconds, on a day of `daySeconds`. */
export const frostHours = (hours: number, daySeconds: number = frostDaySeconds()): number => Math.round((hours * daySeconds) / 24);

/** The day a run's window runs on: its own (a dev server's fast clock), else a real one. */
export const dayOf = (window: { readonly daySeconds?: number } | null | undefined): number => window?.daySeconds ?? REAL_DAY_SECONDS;
