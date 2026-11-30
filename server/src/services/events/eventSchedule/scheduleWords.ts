/**
 * Plain words for the owner's dashboard about the events schedule
 * (events-sched, 30 Nov 2026). Times are shown in Singapore time (UTC+8, no
 * daylight saving), as the whole Events page is.
 */

/** The old dashboard buttons' refusal. */
export const USE_EVENTS_PAGE = "Events now run on a schedule: use the Events page. A running event cannot be stopped.";

/** Singapore's offset from UTC, seconds. */
export const SINGAPORE_OFFSET = 8 * 3600;

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const singapore = (t: number): Date => new Date((Math.floor(t) + SINGAPORE_OFFSET) * 1000);

/** "Sat 5 Dec", with the year when it is not `now`'s year (Singapore time). */
export const dayWords = (t: number, now: number): string => {
  const d = singapore(t);
  const year = d.getUTCFullYear() !== singapore(now).getUTCFullYear() ? ` ${d.getUTCFullYear()}` : "";
  return `${WEEKDAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}${year}`;
};

/** "19:30" (Singapore time). */
export const timeWords = (t: number): string => {
  const d = singapore(t);
  return `${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`;
};

/** "Sat 5 Dec, 19:30" (Singapore time). */
export const whenWords = (t: number, now: number): string => `${dayWords(t, now)}, ${timeWords(t)}`;

/** "17 Dec to 22 Dec" (Singapore time). */
export const spanWords = (startsAt: number, endsAt: number, now: number): string => `${dayWords(startsAt, now)} to ${dayWords(endsAt, now)}`;

/** "3 days", "1 day", "36 hours". */
export const lengthWords = (hours: number): string => {
  if (hours % 24 === 0) return hours === 24 ? "1 day" : `${hours / 24} days`;
  return hours === 1 ? "1 hour" : `${hours} hours`;
};

/** "1,000". */
export const numberWords = (value: number): string => value.toLocaleString("en-GB");
