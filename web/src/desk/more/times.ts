/** Times the owner types and reads, in this browser's clock. */

/** `datetime-local`'s value for a time. */
export const localInput = (ms: number): string => {
  const d = new Date(ms);
  const pad = (n: number): string => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

/** The time in a `datetime-local` field, or null while it is empty or unfinished. */
export const localTime = (value: string): number | null => {
  const at = value ? new Date(value).getTime() : Number.NaN;
  return Number.isNaN(at) ? null : at;
};

/** "Sun 22 Nov, 15:30". */
export const momentWords = (ms: number): string => new Date(ms).toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
