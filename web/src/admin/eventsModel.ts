import type {
  CatalogueEvent,
  Change,
  NumberField,
  NumberValue,
  Numbers,
  Repeat,
  RunView,
  Scope,
} from "./eventsApi";

/**
 * The Events page's plain helpers: Singapore time, short numbers, the
 * "Coming up" groups and the edit sheet's draft. No DOM here.
 *
 * Every time is unix seconds (UTC) and is shown in Singapore time (UTC+8, no
 * daylight saving), whatever the browser's own zone is.
 */

export const HOUR = 3600;
export const DAY = 86_400;
const SG = 8 * HOUR;

const WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MO = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** A Date whose UTC fields read as Singapore wall-clock time. */
const sg = (t: number): Date => new Date((t + SG) * 1000);

/** The Singapore calendar day number of a moment (days since 1 Jan 1970 in Singapore). */
export const sgDay = (t: number): number => Math.floor((t + SG) / DAY);

const pad = (n: number): string => String(n).padStart(2, "0");

export const fmt = {
  /** "Sat 5 Dec", with the year when it is not this year. */
  day(t: number, now: number): string {
    const d = sg(t);
    const year = d.getUTCFullYear() !== sg(now).getUTCFullYear() ? ` ${d.getUTCFullYear()}` : "";
    return `${WD[d.getUTCDay()]} ${d.getUTCDate()} ${MO[d.getUTCMonth()]}${year}`;
  },
  /** "Sat 5 Dec", never with the year (under a heading that names it). */
  dayShort(t: number): string {
    const d = sg(t);
    return `${WD[d.getUTCDay()]} ${d.getUTCDate()} ${MO[d.getUTCMonth()]}`;
  },
  /** "Sat 5 Dec 2026", always with the year. */
  dayY(t: number): string {
    const d = sg(t);
    return `${WD[d.getUTCDay()]} ${d.getUTCDate()} ${MO[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
  },
  /** "5 Dec". */
  short(t: number): string {
    const d = sg(t);
    return `${d.getUTCDate()} ${MO[d.getUTCMonth()]}`;
  },
  /** "08:00". */
  time(t: number): string {
    const d = sg(t);
    return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
  },
  /** "Sat 5 Dec, 08:00". */
  when(t: number, now: number): string {
    return `${fmt.day(t, now)}, ${fmt.time(t)}`;
  },
  /** "Sat 5 Dec 2026, 08:00". */
  whenY(t: number): string {
    return `${fmt.dayY(t)}, ${fmt.time(t)}`;
  },
  /** "today", "tomorrow", "in 5 days" (Singapore calendar days). */
  inDays(t: number, now: number): string {
    const d = sgDay(t) - sgDay(now);
    if (d <= 0) return "today";
    if (d === 1) return "tomorrow";
    return `in ${d} days`;
  },
  /** "4 days 2 hours", "3 hours", "less than 1 hour". */
  left(t: number, now: number): string {
    const s = Math.max(0, t - now);
    const d = Math.floor(s / DAY);
    const h = Math.floor((s % DAY) / HOUR);
    if (d === 0 && h === 0) return "less than 1 hour";
    const dd = d === 1 ? "1 day" : `${d} days`;
    const hh = h === 1 ? "1 hour" : `${h} hours`;
    if (d === 0) return hh;
    return h ? `${dd} ${hh}` : dd;
  },
};

/** A run's length in words: "7 days", "48 hours", "16 days 4 hours". */
export const lengthWords = (hours: number, inHours = false): string => {
  if (inHours || hours < 24) return hours === 1 ? "1 hour" : `${hours} hours`;
  const d = Math.floor(hours / 24);
  const h = hours % 24;
  const dd = d === 1 ? "1 day" : `${d} days`;
  if (!h) return dd;
  return `${dd} ${h === 1 ? "1 hour" : `${h} hours`}`;
};

/** Weekend boosts are counted in hours, everything else in days. */
export const countsInHours = (event: Pick<CatalogueEvent, "kind" | "minHours">): boolean =>
  event.kind === "weekend" || event.minHours < 24;

/** Players: "97", "1,284", "18.4k" (fits at 40,000 daily players). */
export const players = (n: number | null | undefined): string => {
  if (n === null || n === undefined) return "–";
  if (n >= 10_000) return `${(n / 1000).toFixed(1).replace(/\.0$/, "")}k`;
  return n.toLocaleString("en-GB");
};

/** Points and loot: "61.2M", "100M", "2.95B", "940k". */
export const bigNumber = (n: number): string => {
  const cut = (v: number, digits: number) => v.toFixed(digits).replace(/\.?0+$/, "");
  if (n >= 1e9) return `${cut(n / 1e9, n >= 1e10 ? 1 : 2)}B`;
  if (n >= 1e6) return `${cut(n / 1e6, 1)}M`;
  if (n >= 10_000) return `${cut(n / 1e3, 1)}k`;
  return n.toLocaleString("en-GB");
};

/**
 * Monster Madness's live line. The goal is each player's OWN goal (one prize
 * each): never a shared pool. "12 players reached 100M · best 61.2M".
 */
export const madnessLine = (m: { goal: number; reached: number; best: number }): string =>
  `${players(m.reached)} ${m.reached === 1 ? "player" : "players"} reached ${bigNumber(m.goal)} · best ${bigNumber(m.best)}`;

/** A number as the owner reads it: the raw value divided by its scale. */
export const shown = (value: number, field: Pick<NumberField, "scale">): number =>
  Math.round((value / (field.scale || 1)) * 1000) / 1000;

/** The words after a number: "Glimmers", "%", "million loot". */
const unitAfter = (field: Pick<NumberField, "unit">): string =>
  field.unit === "%" ? "%" : field.unit ? ` ${field.unit}` : "";

/** Whether the label already says the unit ("Glimmers for each wave beaten"). */
export const labelSaysUnit = (field: Pick<NumberField, "unit" | "label">): boolean =>
  !field.unit || field.label.toLowerCase().includes(field.unit.toLowerCase());

/** One number as text: "5 Glimmers", "Yard 1: 15 · Yard 2: 20", "No Krallen: 60 · L1: 90". */
export const valueText = (field: NumberField, value: NumberValue | undefined): string => {
  if (value === undefined) return "–";
  if (Array.isArray(value)) {
    const parts = value.map((v, i) => `${field.parts?.[i] ?? `Part ${i + 1}`}: ${shown(v, field)}`).join(" · ");
    return parts;
  }
  return `${shown(value, field)}${unitAfter(field)}`;
};

export const REPEAT_WORDS: Record<Repeat, string> = {
  once: "Once",
  weekly: "Every week",
  monthly: "Every month",
  yearly: "Every year",
};

/* ---------- Coming up, grouped by week, then by month ---------- */

/** Monday 00:00 Singapore of the week after `now`. */
const nextMonday = (now: number): number => {
  const day = sgDay(now);
  const weekday = sg(now).getUTCDay(); // 0 = Sunday
  const toMonday = ((8 - weekday) % 7) || 7;
  return (day + toMonday) * DAY - SG;
};

/** Runs grouped "This week", "Next week", "Later in December", "January 2027"... in start order. */
export const groupUpcoming = <R extends Pick<RunView, "startsAt">>(runs: readonly R[], now: number): [string, R[]][] => {
  const week1 = nextMonday(now);
  const week2 = week1 + 7 * DAY;
  // "Later in December": the rest of the month the next two weeks end in.
  const near = sg(week2 - 1);
  const out: [string, R[]][] = [];
  const push = (label: string, run: R) => {
    const last = out[out.length - 1];
    if (last && last[0] === label) last[1].push(run);
    else out.push([label, [run]]);
  };
  for (const run of [...runs].sort((a, b) => a.startsAt - b.startsAt)) {
    if (run.startsAt < week1) push("This week", run);
    else if (run.startsAt < week2) push("Next week", run);
    else {
      const d = sg(run.startsAt);
      const sameMonth = d.getUTCFullYear() === near.getUTCFullYear() && d.getUTCMonth() === near.getUTCMonth();
      push(sameMonth ? `Later in ${MONTHS[d.getUTCMonth()]}` : `${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`, run);
    }
  }
  return out;
};

/**
 * The most runs on at one moment during a run, itself included (cancelled
 * runs left out). Shown on a row as "Busy: up to 4 events at once" from 3.
 */
export const peakAtOnce = (run: Pick<RunView, "ref" | "startsAt" | "endsAt">, all: readonly RunView[]): number => {
  const others = all.filter((r) => r.ref !== run.ref && !r.cancelled && r.startsAt < run.endsAt && run.startsAt < r.endsAt);
  let peak = 1;
  for (const p of [run.startsAt, ...others.map((r) => Math.max(r.startsAt, run.startsAt))]) {
    peak = Math.max(peak, 1 + others.filter((r) => r.startsAt <= p && p < r.endsAt).length);
  }
  return peak;
};

/* ---------- Dates in the edit sheet ---------- */

/** "2026-12-05": the Singapore date, for a date input. */
export const isoDay = (t: number): string => {
  const d = sg(t);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
};

/** Moves a moment to another Singapore date ("2026-12-05"), keeping its time of day. */
export const withDay = (t: number, iso: string): number | null => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return null;
  const secondsIntoDay = (t + SG) % DAY;
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) / 1000 - SG + secondsIntoDay;
};

/** Moves a moment to another Singapore time of day ("19:30"), keeping its date. */
export const withTime = (t: number, hhmm: string): number | null => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm);
  if (!m) return null;
  const dayStart = sgDay(t) * DAY - SG;
  return dayStart + Number(m[1]) * HOUR + Number(m[2]) * 60;
};

/** The start times offered: every half hour, plus the run's own if it is in between. */
export const timeOptions = (t: number): string[] => {
  const list = Array.from({ length: 48 }, (_, i) => `${pad(Math.floor(i / 2))}:${i % 2 ? "30" : "00"}`);
  const own = fmt.time(t);
  if (!list.includes(own)) {
    list.push(own);
    list.sort();
  }
  return list;
};

/** The earliest start the server takes for a new run: now + the lead time, rounded up to 5 minutes. */
export const earliestStartFrom = (now: number, leadSeconds: number): number => Math.ceil((now + leadSeconds) / 300) * 300;

/**
 * A sensible first start for a new run: 08:00 Singapore (when the game's day
 * turns) on the first day at least the lead time away.
 */
export const defaultNewStart = (now: number, leadSeconds: number): number => {
  const earliest = earliestStartFrom(now, leadSeconds);
  let t = sgDay(earliest) * DAY - SG + 8 * HOUR;
  if (t < earliest) t += DAY;
  return t;
};

/* ---------- The edit sheet's draft ---------- */

export interface Draft {
  mode: "create" | "edit";
  /** The run being edited (edit only). */
  ref: string | null;
  event: string;
  startsAt: number;
  hours: number;
  repeat: Repeat;
  numbers: Numbers;
  scope: Scope;
  /** What is saved now (edit only). */
  orig: { startsAt: number; hours: number; repeat: Repeat; numbers: Numbers } | null;
}

const clone = (n: Numbers): Numbers => JSON.parse(JSON.stringify(n)) as Numbers;

export const draftFromRun = (run: RunView, event: CatalogueEvent): Draft => {
  const numbers = { ...clone(event.defaults), ...clone(run.numbers ?? {}) };
  return {
    mode: "edit",
    ref: run.ref,
    event: run.event,
    startsAt: run.startsAt,
    hours: run.hours,
    repeat: run.repeat,
    numbers,
    scope: "this",
    orig: { startsAt: run.startsAt, hours: run.hours, repeat: run.repeat, numbers: clone(numbers) },
  };
};

export const draftNew = (event: CatalogueEvent, startsAt: number): Draft => ({
  mode: "create",
  ref: null,
  event: event.event,
  startsAt,
  hours: event.usualHours,
  repeat: event.defaultRepeat,
  numbers: clone(event.defaults),
  scope: "this",
  orig: null,
});

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/** The numbers the owner changed (edit), by key. */
export const changedNumbers = (d: Draft): Numbers => {
  const out: Numbers = {};
  for (const [key, value] of Object.entries(d.numbers)) {
    if (!d.orig || !same(value, d.orig.numbers[key])) out[key] = value;
  }
  return out;
};

export const draftChanged = (d: Draft): boolean =>
  d.mode === "create" ||
  !d.orig ||
  d.startsAt !== d.orig.startsAt ||
  d.hours !== d.orig.hours ||
  d.repeat !== d.orig.repeat ||
  Object.keys(changedNumbers(d)).length > 0;

/** A repeat change always changes this run and every later one. */
export const effectiveScope = (d: Draft): Scope => (d.orig && d.repeat !== d.orig.repeat ? "later" : d.scope);

/**
 * The change the draft asks for. An edit sends only what the owner changed,
 * so a Krallen run of 384 hours is not quietly set to the series' 408.
 */
export const draftToChange = (d: Draft): Change => {
  if (d.mode === "create" || !d.orig || !d.ref)
    return { action: "create", event: d.event, startsAt: d.startsAt, hours: d.hours, repeat: d.repeat, numbers: d.numbers };
  const change: Extract<Change, { action: "edit" }> = { action: "edit", ref: d.ref, scope: effectiveScope(d) };
  if (d.startsAt !== d.orig.startsAt) change.startsAt = d.startsAt;
  if (d.hours !== d.orig.hours) change.hours = d.hours;
  if (d.repeat !== d.orig.repeat) change.repeat = d.repeat;
  const nums = changedNumbers(d);
  if (Object.keys(nums).length) change.numbers = nums;
  return change;
};

/** Sets one number (or one part), kept inside the field's min and max. Takes the shown value. */
export const setNumber = (d: Draft, field: NumberField, shownValue: number, part: number | null): void => {
  const raw = Math.round(shownValue * (field.scale || 1));
  const value = Math.min(field.max, Math.max(field.min, raw));
  if (part === null) d.numbers[field.key] = value;
  else {
    const list = Array.isArray(d.numbers[field.key]) ? [...(d.numbers[field.key] as number[])] : [];
    list[part] = value;
    d.numbers[field.key] = list;
  }
};
