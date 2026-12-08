import { ApiError } from "@/api/http";
import { adminGet, adminPost, type Envelope } from "./api";

/**
 * The Events page's server routes (helper events-sched, branch
 * feat/events-schedule; contract in agent-handoffs/events-api.md). Every event
 * the game has runs from ONE stored schedule. A run that has started is fully
 * locked: the server refuses every edit, cancel and stop. Every rule is the
 * server's; the page only shows the plain-words reason it gets back.
 *
 * Times are unix SECONDS (UTC); the page shows them in Singapore time.
 * Numbers are raw integers with a `scale` display hint (Krallen goals are
 * 60000000 with scale 1000000: the page shows 60 and sends 60000000).
 */

const EVENTS = "/api/:apiVersion/admin/events";

export type EventKind = "wave" | "madness" | "weekend" | "krallen" | "calendar" | "frost";
export type Repeat = "once" | "weekly" | "monthly" | "yearly";
export type BoostId = "builders" | "plunder" | "study" | "hatch";

/** One number the edit sheet lets the owner change. */
export interface NumberField {
  key: string;
  label: string;
  unit: string;
  scale: number;
  /** One value per part when set (Yard 1 .. Yard 10). */
  parts?: string[];
  min: number;
  max: number;
  /** A placeholder in code the owner has not approved yet. */
  notFinal?: true;
  /** One plain line under the field: why the pre-fill is what it is. */
  hint?: string;
}

export type NumberValue = number | number[];
export type Numbers = Record<string, NumberValue>;

export interface CatalogueEvent {
  event: string;
  name: string;
  kind: EventKind;
  kindLabel: string;
  blurb: string;
  usualHours: number;
  minHours: number;
  maxHours: number;
  defaultRepeat: Repeat;
  allowedRepeats: Repeat[];
  /** True for wave events: no two may overlap. */
  onlyOneAtATime: boolean;
  numbers: NumberField[];
  defaults: Numbers;
  /** Read-only lines, set in code. */
  facts: { label: string; text: string }[];
}

export interface MadnessLive {
  /** Each player's own goal: there is no shared pool. */
  goal: number;
  /** Players with any points. */
  players: number;
  /** Players who reached their goal. */
  reached: number;
  /** The top player's points. */
  best: number;
  /** All points together. */
  total: number;
}

export interface LiveNumbers {
  /** Real players who made progress in this run today; null when not tracked (frost raids). */
  playersToday: number | null;
  today: string;
  madness: MadnessLive | null;
}

export interface WeekendRunInfo {
  boost: BoostId;
  how: "rotation" | "swapped" | "skipped" | "byHand";
  rotationBoost: BoostId;
  percent?: number;
  line?: string;
  announceAt?: number;
  checkinGlimmers?: number;
}

export type RunStatus = "running" | "upcoming" | "ended";
export type RunEdit = "open" | "cancelOnly" | "locked" | "ended";

export interface RunView {
  ref: string;
  seriesId: string;
  event: string;
  /** Weekend runs: the boost's name ("Hatch Rush"). */
  name: string;
  kind: EventKind;
  kindLabel: string;
  gameId: string;
  startsAt: number;
  endsAt: number;
  hours: number;
  repeat: Repeat;
  status: RunStatus;
  /** A cancelled or skipped run of a repeating series, listed so it can be restored. */
  cancelled: boolean;
  edit: RunEdit;
  editNote: string | null;
  changedAlone: boolean;
  numbers: Numbers;
  claimUntil: number | null;
  weekend: WeekendRunInfo | null;
  live: LiveNumbers | null;
}

export interface NotScheduled {
  event: string;
  name: string;
  kind: EventKind;
  kindLabel: string;
  usualHours: number;
}

export interface WeekendRules {
  rotation: BoostId[];
  percent: Record<BoostId, number>;
  hours: number;
  announceHours: number;
  checkinGlimmers: number;
  /** Singapore time: "Saturday", "08:00". */
  startDay: string;
  startTime: string;
}

export interface WeekendRulesView {
  /** False: no weekend runs ahead; schedule event "weekend" to switch on. */
  on: boolean;
  rules: WeekendRules;
  /** A rules change now would start with this weekend. */
  appliesFrom: number;
  boosts: { id: BoostId; name: string; line: string }[];
  limits: {
    minPercent: number;
    maxPercent: number;
    minHours: number;
    maxHours: number;
    maxAnnounceHours: number;
    maxCheckinGlimmers: number;
    maxRotation: number;
  };
}

export interface ScheduleView {
  now: number;
  version: number;
  /** "fallback": the schedule could not be read; the game runs on built-in dates and every save is refused. */
  source: "stored" | "fallback";
  updatedAt: string | null;
  updatedBy: number | null;
  timeZone: string;
  catalogue: CatalogueEvent[];
  running: RunView[];
  upcoming: RunView[];
  ended: RunView[];
  notScheduled: NotScheduled[];
  weekend: WeekendRulesView;
  liveCount: number;
  /** The earliest start a save accepts: now + 1 hour, rounded up to 5 minutes. */
  earliestStart?: number;
  limits: { minLeadSeconds: number; waveCheckYears: number; upcomingDays: number; weekendRows: number };
}

export interface LiveSummary {
  now: number;
  count: number;
  running: { ref: string; name: string; kind: EventKind; endsAt: number; playersToday: number | null }[];
}

export interface RunDetail {
  now: number;
  version: number;
  run: RunView;
  event: CatalogueEvent;
  series: { id: string; repeat: Repeat; next: RunView[] };
  overlaps: Overlap[];
  earliestStart: number;
}

export interface Overlap {
  ref: string;
  event: string;
  name: string;
  kind: EventKind;
  startsAt: number;
  endsAt: number;
  blocks: boolean;
}

export type RefusalReason =
  | "locked"
  | "ended"
  | "tooSoon"
  | "tooShort"
  | "tooLong"
  | "waveClash"
  | "sameEventClash"
  | "repeatTooOften"
  | "onceAYear"
  | "onceAMonth"
  | "badNumber"
  | "badChange"
  | "changedElsewhere"
  | "notFound"
  | "scheduleUnreadable"
  | "useEventsPage";

export interface Refusal {
  reason: RefusalReason | string;
  /** Plain words, ready to show. */
  error: string;
  field?: string;
  clashWith?: { ref: string; name: string; startsAt: number; endsAt: number };
  earliestStart?: number;
  minHours?: number;
  maxHours?: number;
  /** changedElsewhere: the fresh schedule. */
  schedule?: ScheduleView;
}

export interface PreviewChange {
  field: string;
  label: string;
  from: unknown;
  to: unknown;
}

export interface Preview {
  action: Change["action"];
  scope?: "this" | "later";
  /** Plain words for the confirm sheet: "This run and all later runs". */
  affects?: string;
  event?: string;
  name?: string;
  startsAt?: number;
  endsAt?: number;
  hours?: number;
  repeat?: Repeat;
  numbers?: Numbers;
  /** The run before the change; for weekendRules, the rules before (numbers = the rules after). */
  was?: { startsAt?: number; endsAt?: number; hours?: number; repeat?: Repeat; numbers?: Numbers | WeekendRules } | null;
  changes?: PreviewChange[];
  nextRuns?: { startsAt: number; endsAt: number; name?: string; boost?: string; how?: string }[];
  lockFrom?: number;
  /** cancel: the runs it cancels (the first 4); endless when it ends a series with no end. */
  cancels?: { count: number | null; endless: boolean; runs: { ref: string; gameId: string; startsAt: number; endsAt: number; name: string }[] };
  /** weekend: the boost before and after (a skip has after.how "skipped" and after.boost null). */
  weekend?: { before: WeekendSide; after: WeekendSide };
  /** weekendRules: the first weekend with the new rules. */
  appliesFrom?: number;
  /** weekendRules: the next 4 weekends from appliesFrom as they will run. */
  weekends?: { startsAt: number; endsAt: number; boost: BoostId | null; name: string; line: string; percent: number; how: string }[];
}

export interface WeekendSide {
  boost: BoostId | null;
  name: string;
  line: string;
  how: string;
}

export interface CheckResult {
  ok: boolean;
  refusal: Refusal | null;
  overlaps: Overlap[];
  peakAtOnce?: number;
  preview: Preview | null;
}

export type Scope = "this" | "later";

export type Change =
  | { action: "create"; event: string; startsAt: number; hours: number; repeat: Repeat; numbers?: Numbers }
  | {
      action: "edit";
      ref: string;
      scope: Scope;
      startsAt?: number;
      hours?: number;
      repeat?: Repeat;
      numbers?: Numbers;
    }
  | { action: "cancel"; ref: string; scope: Scope }
  | { action: "restore"; ref: string }
  | { action: "weekend"; ref: string; boost: "rotation" | "skip" | BoostId }
  | {
      action: "weekendRules";
      rotation?: BoostId[];
      percent?: Partial<Record<BoostId, number>>;
      hours?: number;
      announceHours?: number;
      checkinGlimmers?: number;
      startsAt?: number;
    };

export interface SaveResult {
  saved: { summary: string; ref: string | null };
  schedule: ScheduleView;
}

export const fetchSchedule = (): Promise<Envelope<ScheduleView>> => adminGet(`${EVENTS}/schedule`);

export const fetchLive = (): Promise<Envelope<LiveSummary>> => adminGet(`${EVENTS}/live`);

export const fetchRun = (ref: string): Promise<Envelope<RunDetail>> =>
  adminGet(`${EVENTS}/runs/${encodeURIComponent(ref)}`);

export const checkChange = (change: Change): Promise<Envelope<CheckResult>> =>
  adminPost(`${EVENTS}/check`, change as unknown as Record<string, unknown>);

export const saveChange = (change: Change, version: number): Promise<Envelope<SaveResult>> =>
  adminPost(`${EVENTS}/save`, { ...change, version } as unknown as Record<string, unknown>);

/**
 * The server's plain-words refusal inside a failed request (409 rule, 404 run
 * gone, 503 schedule unreadable, 400 bad number), or null when the request
 * failed some other way (offline, signed out). Read before `failureKind`,
 * which takes every 404 for a lost sign-in.
 */
export const refusalOf = (err: unknown): Refusal | null => {
  if (!(err instanceof ApiError)) return null;
  const body = err.body as Partial<Refusal> | null | undefined;
  if (!body || typeof body !== "object" || typeof body.reason !== "string" || typeof body.error !== "string") return null;
  return body as Refusal;
};
