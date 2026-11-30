import { ApiError } from "@/api/http";
import type { EventsCalls } from "./events";
import type { Change, CheckResult, LiveSummary, Overlap, Preview, Refusal, RunView, ScheduleView } from "./eventsApi";
import { busySchedule, run as makeRun } from "./eventsFixture";
import { fmt, lengthWords } from "./eventsModel";

/**
 * A pretend events server for building and pictures before the real one was
 * ready: the contract's busy state (§6) and a few of its rules (1 hour's
 * notice, shortest and longest, one wave event at a time, locked while
 * running). DEV ONLY: the dashboard loads it for `?eventsMock=1` in
 * `vite` and never in a production build. The real rules are the server's.
 */

/** `?eventsBig=1`: live numbers as at 40,000 daily players (about 64 times today's). */
const bigState = (): ScheduleView => {
  const s = busySchedule();
  if (typeof location === "undefined" || !/[?&]eventsBig=1/.test(location.search)) return s;
  for (const r of s.running) {
    if (r.live?.playersToday) r.live.playersToday *= 64;
    const m = r.live?.madness;
    if (m) Object.assign(m, { players: m.players * 64, reached: m.reached * 64, best: m.best * 4, total: m.total * 64 });
  }
  return s;
};

let state: ScheduleView = bigState();
const now = () => state.now;
const all = () => [...state.running, ...state.upcoming];
const byRef = (ref: string) => all().find((r) => r.ref === ref);
const event = (id: string) => state.catalogue.find((e) => e.event === id)!;
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

const refuse = (reason: string, error: string, extra: Partial<Refusal> = {}): Refusal => ({ reason, error, ...extra });

const overlapsOf = (ref: string | null, startsAt: number, endsAt: number): Overlap[] =>
  all()
    .filter((r) => r.ref !== ref && !r.cancelled && r.startsAt < endsAt && startsAt < r.endsAt)
    .map((r) => ({ ref: r.ref, event: r.event, name: r.name, kind: r.kind, startsAt: r.startsAt, endsAt: r.endsAt, blocks: false }));

interface Planned {
  ref: string | null;
  event: string;
  startsAt: number;
  hours: number;
  repeat: RunView["repeat"];
  numbers: RunView["numbers"];
  was: RunView | null;
}

const plan = (change: Change): Planned | Refusal => {
  if (change.action === "create") {
    const e = event(change.event);
    return { ref: null, event: e.event, startsAt: change.startsAt, hours: change.hours, repeat: change.repeat, numbers: change.numbers ?? e.defaults, was: null };
  }
  if (change.action === "weekendRules") {
    const startsAt = change.startsAt ?? state.weekend.appliesFrom;
    return { ref: null, event: "weekend", startsAt, hours: change.hours ?? state.weekend.rules.hours, repeat: "weekly", numbers: {}, was: null };
  }
  const run = byRef(change.ref);
  if (!run) return refuse("notFound", "That run is no longer in the schedule. Refresh the page.");
  if (run.status === "running")
    return refuse("locked", `${run.name} is running, so it is locked until it ends ${fmt.when(run.endsAt, now())}. Nothing can be changed or stopped while it runs. A change now needs a code change.`);
  if (change.action === "edit")
    return {
      ref: run.ref,
      event: run.event,
      startsAt: change.startsAt ?? run.startsAt,
      hours: change.hours ?? run.hours,
      repeat: change.repeat ?? run.repeat,
      numbers: { ...run.numbers, ...(change.numbers ?? {}) },
      was: run,
    };
  return { ref: run.ref, event: run.event, startsAt: run.startsAt, hours: run.hours, repeat: run.repeat, numbers: run.numbers, was: run };
};

const rules = (change: Change, p: Planned): Refusal | null => {
  if (change.action === "cancel") return null;
  const e = event(p.event);
  const lead = now() + 3600;
  const moved = change.action === "create" || (change.action === "edit" && change.startsAt !== undefined) || change.action === "weekendRules";
  if ((moved && p.startsAt < lead) || (p.was && p.was.startsAt < lead))
    return p.was && !moved
      ? refuse("tooSoon", `${p.was.name} starts in less than 1 hour (${fmt.when(p.was.startsAt, now())}). Inside the last hour only Cancel works.`)
      : refuse("tooSoon", `Pick a start at least 1 hour from now: ${fmt.when(Math.ceil(lead / 300) * 300, now())} or later.`, {
          earliestStart: Math.ceil(lead / 300) * 300,
          field: "startsAt",
        });
  if (change.action === "weekendRules" || change.action === "weekend" || change.action === "restore") return null;
  if (p.hours < e.minHours)
    return refuse(
      "tooShort",
      e.kind === "calendar"
        ? `${e.name} lasts at least 14 days. Longer is fine: after day 14 there are no new gifts, the extra days are catch-up days.`
        : `${e.kindLabel}s last at least ${lengthWords(e.minHours)}.`,
      { minHours: e.minHours },
    );
  if (p.hours > e.maxHours) return refuse("tooLong", `${e.name} lasts at most ${lengthWords(e.maxHours)}.`, { maxHours: e.maxHours });
  const endsAt = p.startsAt + p.hours * 3600;
  if (e.onlyOneAtATime) {
    const clash = all().find((r) => r.ref !== p.ref && !r.cancelled && r.kind === "wave" && r.startsAt < endsAt && p.startsAt < r.endsAt);
    if (clash)
      return refuse(
        "waveClash",
        `Can't run on these dates. ${clash.name} runs until ${fmt.when(clash.endsAt, now())}, and only one wave event can run at a time. Pick a start on or after ${fmt.when(clash.endsAt, now())}.`,
        { field: "startsAt", clashWith: { ref: clash.ref, name: clash.name, startsAt: clash.startsAt, endsAt: clash.endsAt }, earliestStart: clash.endsAt },
      );
  }
  return null;
};

const check = (change: Change): CheckResult => {
  const p = plan(change);
  if ("reason" in p) return { ok: false, refusal: p, overlaps: [], preview: null };
  const refusal = rules(change, p);
  const endsAt = p.startsAt + p.hours * 3600;
  const overlaps = change.action === "cancel" ? [] : overlapsOf(p.ref, p.startsAt, endsAt);
  const e = event(p.event);
  const base: Preview = {
    action: change.action,
    scope: "scope" in change ? change.scope : "this",
    event: p.event,
    name: p.was?.name ?? e.name,
    startsAt: p.startsAt,
    endsAt,
    hours: p.hours,
    repeat: p.repeat,
    numbers: p.numbers,
    was: p.was ? { startsAt: p.was.startsAt, endsAt: p.was.endsAt, hours: p.was.hours, repeat: p.was.repeat, numbers: p.was.numbers } : null,
    changes: [],
    nextRuns: [],
    ...(change.action === "cancel" ? {} : { lockFrom: p.startsAt }),
    affects: change.action === "create" ? (p.repeat === "once" ? "A new run" : `A new series: ${p.repeat}`) : "scope" in change && change.scope === "later" ? "This run and all later runs" : "Only this run",
  };
  if (change.action === "cancel") {
    const later = change.scope === "later" ? all().filter((r) => r.seriesId === p.was!.seriesId && r.startsAt >= p.startsAt) : [p.was!];
    base.cancels = { count: later.length, endless: change.scope === "later" && p.repeat !== "once", runs: later.slice(0, 4).map((r) => ({ ref: r.ref, gameId: r.gameId, startsAt: r.startsAt, endsAt: r.endsAt, name: r.name })) };
  }
  if (change.action === "weekend") {
    const w = state.weekend.boosts;
    const side = (boost: string | null, how: string) => {
      const b = w.find((x) => x.id === boost);
      return { boost: (b?.id ?? null) as never, name: b?.name ?? "No boost", line: (b?.line ?? "").replace("{p}", "30"), how };
    };
    const run = p.was!;
    const rot = run.weekend?.rotationBoost ?? "builders";
    base.weekend = {
      before: side(run.cancelled ? null : run.weekend!.boost, run.weekend!.how),
      after: change.boost === "skip" ? side(null, "skipped") : change.boost === "rotation" ? side(rot, "rotation") : side(change.boost, "swapped"),
    };
  }
  if (change.action === "weekendRules") {
    const r = state.weekend.rules;
    base.appliesFrom = p.startsAt;
    base.affects = `Every weekend from ${fmt.day(p.startsAt, now())}`;
    base.changes = (["rotation", "percent", "hours", "announceHours", "checkinGlimmers", "startsAt"] as const)
      .filter((k) => change[k] !== undefined)
      .map((k) => ({ field: k, label: { rotation: "Turn order", percent: "Boost", hours: "Length", announceHours: "Pop-up before", checkinGlimmers: "Check-in gift", startsAt: "First weekend starts" }[k], from: k === "startsAt" ? state.weekend.appliesFrom : r[k], to: change[k] }));
    const rotation = change.rotation ?? r.rotation;
    base.weekends = [0, 1, 2, 3].map((i) => {
      const b = rotation[i % rotation.length]!;
      const boost = state.weekend.boosts.find((x) => x.id === b)!;
      const pct = change.percent?.[b] ?? r.percent[b];
      return { startsAt: p.startsAt + i * 7 * 86400, endsAt: p.startsAt + i * 7 * 86400 + p.hours * 3600, boost: b, name: boost.name, line: boost.line.replace("{p}", String(pct)), percent: pct, how: "rotation" };
    });
  }
  return { ok: !refusal, refusal, overlaps, peakAtOnce: overlaps.length + 1, preview: refusal ? null : base };
};

const apply = (change: Change): string => {
  const s = state;
  if (change.action === "create") {
    const e = event(change.event);
    const ref = `${e.event}-s${s.version}.0`;
    s.upcoming.push(makeRun({ ref, event: e.event, startsAt: change.startsAt, endsAt: change.startsAt + change.hours * 3600, repeat: change.repeat, numbers: change.numbers ?? e.defaults }, s.now));
    s.notScheduled = s.notScheduled.filter((n) => n.event !== e.event);
    return `${e.name} scheduled for ${fmt.when(change.startsAt, s.now)}.`;
  }
  if (change.action === "weekendRules") {
    Object.assign(s.weekend.rules, {
      ...(change.rotation ? { rotation: change.rotation } : {}),
      ...(change.percent ? { percent: { ...s.weekend.rules.percent, ...change.percent } } : {}),
      ...(change.hours !== undefined ? { hours: change.hours } : {}),
      ...(change.announceHours !== undefined ? { announceHours: change.announceHours } : {}),
      ...(change.checkinGlimmers !== undefined ? { checkinGlimmers: change.checkinGlimmers } : {}),
    });
    return `Saved. The new weekly rules start ${fmt.day(change.startsAt ?? s.weekend.appliesFrom, s.now)}.`;
  }
  const run = byRef(change.ref)!;
  if (change.action === "edit") {
    run.startsAt = change.startsAt ?? run.startsAt;
    run.hours = change.hours ?? run.hours;
    run.endsAt = run.startsAt + run.hours * 3600;
    run.repeat = change.repeat ?? run.repeat;
    run.numbers = { ...run.numbers, ...(change.numbers ?? {}) };
    if (change.scope === "this" && run.repeat !== "once") run.changedAlone = true;
    s.upcoming.sort((a, b) => a.startsAt - b.startsAt);
    return `Saved. ${run.name} starts ${fmt.when(run.startsAt, s.now)}.`;
  }
  if (change.action === "cancel") {
    if (run.repeat === "once") {
      s.upcoming = s.upcoming.filter((r) => r !== run);
      if (!s.upcoming.some((r) => r.event === run.event)) s.notScheduled.push({ event: run.event, name: run.name, kind: run.kind, kindLabel: run.kindLabel, usualHours: run.hours });
    } else if (change.scope === "later") s.upcoming = s.upcoming.filter((r) => !(r.seriesId === run.seriesId && r.startsAt >= run.startsAt));
    else {
      run.cancelled = true;
      if (run.weekend) run.weekend.how = "skipped";
    }
    return `${run.name} cancelled.`;
  }
  if (change.action === "restore") {
    run.cancelled = false;
    return `${run.name} is back on ${fmt.when(run.startsAt, s.now)}.`;
  }
  // weekend
  const w = run.weekend!;
  const boosts = s.weekend.boosts;
  if (change.boost === "skip") {
    run.cancelled = true;
    w.how = "skipped";
  } else {
    run.cancelled = false;
    w.boost = change.boost === "rotation" ? w.rotationBoost : change.boost;
    w.how = change.boost === "rotation" ? "rotation" : "swapped";
    run.name = boosts.find((b) => b.id === w.boost)!.name;
  }
  return `Saved. Weekend of ${fmt.day(run.startsAt, s.now)}: ${run.cancelled ? "no boost" : run.name}.`;
};

const fail = (refusal: Refusal, status = 409): never => {
  throw new ApiError(refusal.error, { status, body: { ...refusal } });
};

let delay = 120;
const pause = () => (delay ? new Promise((resolve) => setTimeout(resolve, delay)) : Promise.resolve());

export const mockCalls: EventsCalls & { fetchLive: () => Promise<LiveSummary> } = {
  async fetchSchedule() {
    await pause();
    state.liveCount = state.running.length;
    return clone(state);
  },
  async fetchLive() {
    await pause();
    return { now: now(), count: state.running.length, running: state.running.map((r) => ({ ref: r.ref, name: r.name, kind: r.kind, endsAt: r.endsAt, playersToday: r.live?.playersToday ?? null })) };
  },
  async fetchRun(ref) {
    await pause();
    const run = byRef(ref);
    if (!run) return fail(refuse("notFound", "That run is no longer in the schedule. Refresh the page."), 404);
    return {
      now: now(),
      version: state.version,
      run: clone(run),
      event: event(run.event),
      series: { id: run.seriesId, repeat: run.repeat, next: clone(state.upcoming.filter((r) => r.seriesId === run.seriesId && r.startsAt > run.startsAt).slice(0, 6)) },
      overlaps: overlapsOf(run.ref, run.startsAt, run.endsAt),
      earliestStart: Math.ceil((now() + 3600) / 300) * 300,
    };
  },
  async checkChange(change) {
    await pause();
    return clone(check(change));
  },
  async saveChange(change, version) {
    await pause();
    if (version !== state.version) return fail(refuse("changedElsewhere", "Someone else changed the schedule a moment ago. The page now shows the latest; check and save again.", { schedule: clone(state) }));
    const result = check(change);
    if (result.refusal) return fail(result.refusal);
    const summary = apply(change);
    state.version += 1;
    state.liveCount = state.running.length;
    return { saved: { summary, ref: null }, schedule: clone(state) };
  },
};

/** Starts again from the busy state, answering after `ms` (tests: 0). */
export const resetMock = (ms = 120): void => {
  state = busySchedule();
  delay = ms;
};
