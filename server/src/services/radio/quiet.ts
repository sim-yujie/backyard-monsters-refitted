import { JOIN_SECONDS, STALE_SECONDS } from "../../config/RadioTowerConfig.js";

/** Days and quiet hours in the player's own time zone. Pure. */

export interface QuietHours {
  readonly on: boolean;
  /** Minutes of the day. */
  readonly from: number;
  readonly to: number;
}

const newFormat = (tz: string): Intl.DateTimeFormat =>
  new Intl.DateTimeFormat("en-GB", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });

/** More than there are time zones, so only a mistake here ever fills it. */
export const ZONES_MOST = 600;
/** By the zone's own name; an unknown one is UTC. */
const formats = new Map<string, Intl.DateTimeFormat>();
export const zonesKept = (): number => formats.size;
const formatOf = (tz: string): Intl.DateTimeFormat => {
  const kept = formats.get(tz);
  if (kept) return kept;
  const name = zoneNamed(tz) ?? "UTC";
  const format = formats.get(name) ?? newFormat(name);
  if (formats.size >= ZONES_MOST) formats.clear();
  formats.set(name, format);
  return format;
};

/** The one name of the time zone a player's browser calls `tz`, or null for none this server knows. Keeps nothing. */
export const zoneNamed = (tz: unknown): string | null => {
  if (typeof tz !== "string" || !/^[A-Za-z][A-Za-z0-9_+\-/]{0,63}$/.test(tz)) return null;
  try {
    return newFormat(tz).resolvedOptions().timeZone;
  } catch {
    return null;
  }
};

/** The player's date ("2026-12-28") and minute of the day at `now` (Unix seconds). */
export const localTime = (now: number, tz: string): { day: string; minute: number } => {
  const parts: Record<string, string> = {};
  for (const { type, value } of formatOf(tz).formatToParts(now * 1000)) parts[type] = value;
  return { day: `${parts.year}-${parts.month}-${parts.day}`, minute: Number(parts.hour) * 60 + Number(parts.minute) };
};

/** How far the zone's clock is ahead of UTC at `now`, seconds. */
const aheadOf = (now: number, tz: string): number => {
  const { day, minute } = localTime(now, tz);
  return Date.parse(`${day}T00:00:00Z`) / 1000 + minute * 60 - Math.floor(now / 60) * 60;
};

/**
 * The next time after `now` the player's clock shows `minute` of a day. Of an
 * hour the clock shows twice, the first one still to come; for one it skips,
 * the moment it jumps.
 */
export const nextLocal = (now: number, tz: string, minute: number): number => {
  const local = localTime(now, tz);
  // The wanted wall clock time, written as if it were UTC.
  const wall = Date.parse(`${local.day}T00:00:00Z`) / 1000 + (local.minute < minute ? 0 : 86_400) + minute * 60;
  const aheads = [...new Set([aheadOf(wall - 86_400, tz), aheadOf(wall + 86_400, tz)])].sort((a, b) => b - a);
  for (const ahead of aheads) if (wall - ahead > now && aheadOf(wall - ahead, tz) === ahead) return wall - ahead;
  let [before, after] = [wall - aheads[0]!, wall - aheads.at(-1)!];
  const early = aheadOf(before, tz);
  while (after - before > 60) {
    const middle = Math.floor((before + after) / 120) * 60;
    if (aheadOf(middle, tz) === early) before = middle;
    else after = middle;
  }
  return Math.max(after, now + 60);
};

/** When the quiet hours that hold `now` end, or null when it is not quiet. The same start and end is no quiet time. */
export const quietUntil = (now: number, quiet: QuietHours, tz: string): number | null => {
  if (!quiet.on || quiet.from === quiet.to) return null;
  const { minute } = localTime(now, tz);
  const inside = quiet.from < quiet.to ? minute >= quiet.from && minute < quiet.to : minute >= quiet.from || minute < quiet.to;
  return inside ? nextLocal(now, tz, quiet.to) : null;
};

/** Whether quiet hours held news of `at` back at some time up to `now`. */
export const wasQuiet = (at: number, now: number, quiet: QuietHours, tz: string): boolean =>
  quiet.on && quiet.from !== quiet.to && (quietUntil(at, quiet, tz) !== null || nextLocal(at, tz, quiet.from) < now);

/**
 * When news of `at` is too old to send: two hours after its 30 minutes, or
 * after the end of quiet hours that begin before that. It is worked out once,
 * when the news is noted; no wait moves it.
 */
export const newsExpiry = (at: number, quiet: QuietHours, tz: string): number => {
  const latest = at + JOIN_SECONDS + STALE_SECONDS;
  if (!quiet.on || quiet.from === quiet.to) return latest;
  const end = quietUntil(at, quiet, tz);
  if (end !== null) return end + STALE_SECONDS;
  const start = nextLocal(at, tz, quiet.from);
  return start < latest ? nextLocal(start, tz, quiet.to) + STALE_SECONDS : latest;
};

/** The messages of one of the player's days. */
export interface Budget {
  readonly count: number;
  /** That day's end; from then on the count is 0. */
  readonly endsAt: number;
}

export const sentIn = (budget: Budget, now: number): number => (now < budget.endsAt ? budget.count : 0);

/**
 * One more message at `now`. A day ends at the player's midnight, fixed when
 * its first message is counted: a new time zone counts from the next day on,
 * and that day is never shorter than 23 hours when it follows this one.
 */
export const countOne = (budget: Budget, now: number, tz: string): Budget =>
  now < budget.endsAt ? { ...budget, count: budget.count + 1 } : { count: 1, endsAt: nextLocal(Math.max(now, budget.endsAt + 23 * 3600 - 60), tz, 0) };
