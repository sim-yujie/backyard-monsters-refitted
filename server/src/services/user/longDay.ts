import { redis } from "../../server.js";
import type { BotTrigger } from "./botPatterns.js";
import { longDayChecksActive } from "./botCheckSettings.js";

/**
 * The long-day check (owner, 12 Dec 2026, decision 5): a picture check for
 * anyone after 12 hours of real play in a day, then every 2 hours of play
 * after that.
 *
 * "Hours of real play" is the Suspicious play scan's own measure
 * (`suspicious/recorder.ts` `act_hours`): the UTC hours of the UTC day in
 * which the player did at least one real game action (`realActions.ts`). The
 * rule, exactly:
 *
 * - a check is raised by the real action that marks the player's
 *   {@link LONG_DAY_FIRST_HOURS}th hour of the day;
 * - after that, by the action that marks hour `last + `{@link LONG_DAY_EVERY_HOURS},
 *   where `last` is the hour count the last long-day check was raised at
 *   (12, 14, 16, ...);
 * - the count starts again at 0 at 00:00 UTC.
 *
 * Off on the dashboard (`botCheckSettings.ts` `longDayChecks`), the hours are
 * still counted but no check is raised; turned on mid-day, the next new hour
 * past 12 raises one.
 *
 * Cheap at any size: per player one Redis read and one write per new hour of
 * play (24 a day at most), never per action. This process remembers who it
 * has already marked this hour ({@link markedThisHour}), so the rest of an
 * hour's actions cost nothing. The day lives in Redis under
 * `bot-check:day:<userid>` (`{ d: day, h: hour mask, a: hours at the last check }`),
 * gone {@link LONG_DAY_TTL_SECONDS} after its last write.
 */

export const LONG_DAY_FIRST_HOURS = 12;
export const LONG_DAY_EVERY_HOURS = 2;
export const LONG_DAY_TTL_SECONDS = 26 * 60 * 60;

const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;

export const longDayKey = (userid: number): string => `bot-check:day:${userid}`;

interface StoredDay {
  /** The UTC day, `YYYY-MM-DD`. */
  readonly d: string;
  /** Bit n set: a real action in UTC hour n. */
  readonly h: number;
  /** The hour count the last long-day check was raised at; 0 for none today. */
  readonly a: number;
}

const dayOf = (atMs: number): string => new Date(atMs).toISOString().slice(0, 10);

/** How many bits are set: the hours with play. */
export const hoursIn = (mask: number): number => {
  let count = 0;
  for (let m = mask >>> 0; m; m &= m - 1) count++;
  return count;
};

/** Whether a check is due with `hours` of play today and the last one at `askedAt` (0: none yet). */
export const longDayDue = (hours: number, askedAt: number): boolean =>
  hours >= LONG_DAY_FIRST_HOURS && (askedAt === 0 || hours >= askedAt + LONG_DAY_EVERY_HOURS);

/** The players this process has marked in {@link markedHour}, so the rest of their hour is free. */
const markedThisHour = new Set<number>();
let markedHour = -1;

/** For tests: forget what this process marked. */
export const forgetMarkedHours = (): void => {
  markedThisHour.clear();
  markedHour = -1;
};

const parse = (raw: string | null, day: string): StoredDay => {
  if (raw !== null) {
    try {
      const row = JSON.parse(raw) as Partial<StoredDay>;
      if (row.d === day && Number.isInteger(row.h) && Number.isInteger(row.a)) return { d: day, h: row.h!, a: row.a! };
    } catch {
      // A broken row starts the day again.
    }
  }
  return { d: day, h: 0, a: 0 };
};

/**
 * Notes one real action's hour; returns the long-day trigger when this
 * action makes a check due, and records that it was raised.
 */
export const noteLongDay = async (
  userid: number,
  nowMs: number,
  active: boolean = longDayChecksActive()
): Promise<BotTrigger | null> => {
  const absoluteHour = Math.floor(nowMs / HOUR_MS);
  if (absoluteHour !== markedHour) {
    markedThisHour.clear();
    markedHour = absoluteHour;
  }
  if (markedThisHour.has(userid)) return null;
  markedThisHour.add(userid);

  const day = dayOf(nowMs);
  const bit = 1 << Math.floor((nowMs % DAY_MS) / HOUR_MS);
  const stored = parse(await redis.get(longDayKey(userid)), day);
  // Marked already: by another server, or before this one restarted.
  if (stored.h & bit) return null;
  const mask = (stored.h | bit) >>> 0;
  const hours = hoursIn(mask);
  const due = active && longDayDue(hours, stored.a);
  const next: StoredDay = { d: day, h: mask, a: due ? hours : stored.a };
  await redis.setex(longDayKey(userid), LONG_DAY_TTL_SECONDS, JSON.stringify(next));
  if (!due) return null;
  return {
    rule: "longday",
    detail: `real actions in ${hours} hours of ${day} (UTC)${stored.a ? `, ${hours - stored.a} more since the last long-day check` : ""}`,
  };
};
