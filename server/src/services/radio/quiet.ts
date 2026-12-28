/** Days and quiet hours in the player's own time zone. Pure. */

export interface QuietHours {
  readonly on: boolean;
  /** Minutes of the day. */
  readonly from: number;
  readonly to: number;
}

const formats = new Map<string, Intl.DateTimeFormat>();
const formatOf = (tz: string): Intl.DateTimeFormat => {
  let format = formats.get(tz);
  if (!format) {
    format = new Intl.DateTimeFormat("en-GB", {
      timeZone: tz,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    });
    formats.set(tz, format);
  }
  return format;
};

/** Whether `tz` is a time zone's name this server knows. */
export const isTimeZone = (tz: unknown): tz is string => {
  if (typeof tz !== "string" || !/^[A-Za-z0-9_+\-/]{1,64}$/.test(tz)) return false;
  try {
    formatOf(tz);
    return true;
  } catch {
    return false;
  }
};

/** The player's date ("2026-12-28") and minute of the day at `now` (Unix seconds). */
export const localTime = (now: number, tz: string): { day: string; minute: number } => {
  const parts: Record<string, string> = {};
  for (const { type, value } of formatOf(isTimeZone(tz) ? tz : "UTC").formatToParts(now * 1000)) parts[type] = value;
  return { day: `${parts.year}-${parts.month}-${parts.day}`, minute: Number(parts.hour) * 60 + Number(parts.minute) };
};

/**
 * When the quiet hours that hold `now` end, or null when it is not quiet.
 * The same start and end is no quiet time. A clock change in the night moves
 * it by that hour; it is asked again then.
 */
export const quietUntil = (now: number, quiet: QuietHours, tz: string): number | null => {
  if (!quiet.on || quiet.from === quiet.to) return null;
  const { minute } = localTime(now, tz);
  const inside = quiet.from < quiet.to ? minute >= quiet.from && minute < quiet.to : minute >= quiet.from || minute < quiet.to;
  if (!inside) return null;
  const minutes = (quiet.to - minute + 1440) % 1440;
  return Math.floor(now / 60) * 60 + minutes * 60;
};
