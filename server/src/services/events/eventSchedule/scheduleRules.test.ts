import { afterEach, describe, expect, test } from "bun:test";

import { EVENT_KEYS } from "../../../game-data/events/eventCatalogue.js";
import { holdSchedule, resetHeldSchedule } from "./scheduleCache.js";
import { freezeStarted, runByRef, runsBetween, type ScheduleDoc } from "./scheduleDoc.js";
import { applyChange, earliestStart, parseChange, type Change, type Outcome } from "./scheduleRules.js";
import { saveChange } from "./scheduleSave.js";
import { addMissingEvents, seedScheduleDoc } from "./scheduleSeed.js";

const DAY = 86_400;
const HOUR = 3_600;
const at = (iso: string) => Date.parse(iso) / 1000;
/** Mon 30 Nov 2026, 20:00 Singapore. */
const NOW = at("2026-11-30T12:00:00Z");

const ROWS = {
  weekend_events: {
    forced: null,
    enabled: true,
    percent: { hatch: 30, study: 30, plunder: 30, builders: 30 },
    rotation: ["builders", "plunder", "study", "hatch"],
    overrides: {},
    lengthHours: 48,
    firstWeekend: "2026-11-14",
    announceHours: 24,
    utcOffsetMinutes: 0,
  },
  // Wild Monster Invasion running: 28 Nov 19:30 to 5 Dec 19:30 Singapore.
  wave_events: { runs: [{ event: "wmi1", startsAt: at("2026-11-28T11:30:00Z"), endsAt: at("2026-12-05T11:30:00Z") }] },
};

const base = (now = NOW): ScheduleDoc => freezeStarted(seedScheduleDoc(NOW, ROWS), now);

const apply = (change: Change, now = NOW, doc = base(now)): Outcome => applyChange(doc, change, now);
const ok = (outcome: Outcome) => {
  if (!outcome.ok) throw new Error(`refused: ${outcome.refusal.reason}: ${outcome.refusal.error}`);
  return outcome;
};
const refused = (outcome: Outcome) => {
  if (outcome.ok) throw new Error(`saved: ${outcome.summary}`);
  return outcome.refusal;
};
const run = (doc: ScheduleDoc, ref: string) => runByRef(doc, ref)!.run;
const wmi1Ref = (doc: ScheduleDoc) => doc.series.find((one) => one.event === "wmi1")!.id + ".0";

afterEach(() => resetHeldSchedule());

describe("locked while running (owner: once an event runs, changes are done via code)", () => {
  test("a running run refuses every edit, cancel and stop", () => {
    for (const change of [
      { action: "edit", ref: "krallen.0", scope: "this", hours: 400 },
      { action: "edit", ref: "krallen.0", scope: "later", numbers: { goals: [1e6, 2e6, 3e6, 4e6, 5e6] } },
      { action: "cancel", ref: "thanksgiving.0", scope: "this" },
      { action: "cancel", ref: "krallen.0", scope: "later" },
      { action: "edit", ref: wmi1Ref(base()), scope: "this", hours: 72 },
    ] as Change[]) {
      const refusal = refused(apply(change));
      expect(refusal.reason).toBe("locked");
      expect(refusal.error).toContain("locked until it ends");
    }
  });

  test("an ended run refuses too", () => {
    expect(refused(apply({ action: "cancel", ref: "halloween.0", scope: "this" })).reason).toBe("ended");
  });

  test("a change that would move a started run is refused even when it names a later one", () => {
    // Krallen from the 1st of each month: the series' own pattern would move November's run, which has started.
    const doc = base();
    const krallen = doc.series.find((one) => one.id === "krallen")!;
    const tampered: ScheduleDoc = { ...doc, series: doc.series.map((one) => (one.id === "krallen" ? { ...krallen, runs: {} } : one)) };
    const outcome = applyChange(tampered, { action: "edit", ref: "krallen.0", scope: "later", startsAt: at("2026-12-10T00:00:00Z") }, NOW);
    expect(refused(outcome).reason).toBe("locked");
  });
});

describe("one hour (owner: no save may leave a start less than an hour away; only Cancel inside the hour)", () => {
  const soonNow = at("2026-12-04T23:30:00Z"); // half an hour before the 5 Dec weekend

  test("a new run must start an hour on", () => {
    const refusal = refused(apply({ action: "create", event: "wmi2", startsAt: NOW + 30 * 60, hours: 72, repeat: "once" }, NOW));
    expect(refusal.reason).toBe("tooSoon");
    expect(refusal.earliestStart).toBe(earliestStart(NOW));
    expect(earliestStart(NOW)).toBe(NOW + HOUR);
  });

  test("inside a run's last hour: edits, swaps and restores refused; cancel and skip allowed", () => {
    const doc = base(soonNow);
    const weekend = runsBetween(doc, soonNow, soonNow + 2 * DAY).find((one) => one.event === "weekend")!;
    expect(weekend.startsAt).toBe(at("2026-12-05T00:00:00Z"));
    expect(refused(applyChange(doc, { action: "weekend", ref: weekend.ref, boost: "study" }, soonNow)).reason).toBe("tooSoon");
    expect(ok(applyChange(doc, { action: "weekend", ref: weekend.ref, boost: "skip" }, soonNow)).summary).toContain("skipped");
    const cancelled = ok(applyChange(doc, { action: "cancel", ref: weekend.ref, scope: "this" }, soonNow));
    expect(refused(applyChange(cancelled.doc, { action: "restore", ref: weekend.ref }, soonNow)).reason).toBe("tooSoon");
  });

  test("weekly rules changed inside the hour start with the weekend after", () => {
    const outcome = ok(apply({ action: "weekendRules", percent: { hatch: 50 } }, soonNow, base(soonNow)));
    expect(outcome.appliesFrom).toBe(at("2026-12-12T00:00:00Z"));
    const runs = runsBetween(outcome.doc, soonNow, soonNow + 9 * DAY).filter((one) => one.event === "weekend");
    expect(runs[0]!.weekend).toMatchObject({ boost: "hatch", percent: 30 });
  });

  test("moving a run so it starts within the hour is refused", () => {
    const refusal = refused(apply({ action: "edit", ref: "christmas.0", scope: "this", startsAt: NOW + 10 * 60 }));
    expect(refusal.reason).toBe("tooSoon");
  });
});

describe("lengths", () => {
  test("a holiday runs at least 14 days; longer is fine", () => {
    const refusal = refused(apply({ action: "edit", ref: "christmas.0", scope: "this", hours: 13 * 24 }));
    expect(refusal).toMatchObject({ reason: "tooShort", minHours: 336 });
    expect(refusal.error).toContain("catch-up days");
    expect(ok(apply({ action: "edit", ref: "christmas.0", scope: "this", hours: 20 * 24 })).first!.endsAt).toBe(at("2027-01-14T00:00:00Z"));
  });

  test("wave events and Monster Madness run at least 3 days", () => {
    expect(refused(apply({ action: "create", event: "brukwar", startsAt: at("2026-12-17T12:00:00Z"), hours: 48, repeat: "once" })).error).toBe(
      "Wave events last at least 3 days."
    );
    expect(refused(apply({ action: "create", event: "madness", startsAt: at("2026-12-17T12:00:00Z"), hours: 71, repeat: "once" })).reason).toBe("tooShort");
    ok(apply({ action: "create", event: "madness", startsAt: at("2026-12-17T12:00:00Z"), hours: 72, repeat: "once" }));
  });
});

describe("one wave event at a time, across every future repeat", () => {
  test("a wave event on another's dates is refused, with the first start that works", () => {
    const refusal = refused(apply({ action: "create", event: "wmi2", startsAt: at("2026-12-03T12:00:00Z"), hours: 168, repeat: "once" }));
    expect(refusal.reason).toBe("waveClash");
    expect(refusal.earliestStart).toBe(at("2026-12-05T11:30:00Z"));
    expect(refusal.error).toContain("Wild Monster Invasion runs until Sat 5 Dec, 19:30");
    ok(apply({ action: "create", event: "wmi2", startsAt: at("2026-12-05T11:30:00Z"), hours: 168, repeat: "once" }));
  });

  test("a repeating wave event that clashes in a later run is refused", () => {
    const withBruk = ok(apply({ action: "create", event: "brukwar", startsAt: at("2027-03-01T12:00:00Z"), hours: 120, repeat: "once" })).doc;
    const refusal = refused(apply({ action: "create", event: "carnage", startsAt: at("2026-12-07T12:00:00Z"), hours: 72, repeat: "weekly" }, NOW, withBruk));
    expect(refusal.reason).toBe("waveClash");
    expect(refusal.error).toContain("Can't repeat like this");
    expect(refusal.clashWith?.event).toBe("brukwar");
  });

  test("other kinds at the same time only warn", () => {
    ok(apply({ action: "create", event: "madness", startsAt: at("2026-12-01T12:00:00Z"), hours: 168, repeat: "once" }));
  });
});

describe("its own event, its own ids", () => {
  test("a weekly 16-day hunt is too often; a second Christmas in one year is refused", () => {
    expect(refused(apply({ action: "edit", ref: "krallen.1", scope: "later", repeat: "weekly" })).reason).toBe("repeatTooOften");
    const second = refused(apply({ action: "create", event: "christmas", startsAt: at("2027-07-01T00:00:00Z"), hours: 336, repeat: "once" }));
    expect(second).toMatchObject({ reason: "onceAYear" });
    expect(refused(apply({ action: "create", event: "krallen", startsAt: at("2026-12-20T00:00:00Z"), hours: 240, repeat: "once" })).reason).toBe("sameEventClash");
  });
});

describe("only this run, or this and all later runs", () => {
  test("Krallen from the 15th to the 10th from January on: earlier runs untouched, ids by month", () => {
    const outcome = ok(apply({ action: "edit", ref: "krallen.2", scope: "later", startsAt: at("2027-01-10T00:00:00Z"), hours: 22 * 24 }));
    const hunts = runsBetween(outcome.doc, NOW - 30 * DAY, at("2027-05-01T00:00:00Z")).filter((one) => one.event === "krallen");
    expect(hunts.map((one) => [one.gameId, new Date(one.startsAt * 1000).toISOString().slice(0, 10)])).toEqual([
      ["krallen-2026-11", "2026-11-15"],
      ["krallen-2026-12", "2026-12-15"],
      ["krallen-2027-01", "2027-01-10"],
      ["krallen-2027-02", "2027-02-10"],
      ["krallen-2027-03", "2027-03-10"],
      ["krallen-2027-04", "2027-04-10"],
    ]);
  });

  test("only this run: the next keeps the pattern", () => {
    const outcome = ok(apply({ action: "edit", ref: "krallen.1", scope: "this", hours: 18 * 24 }));
    expect(run(outcome.doc, "krallen.1").endsAt).toBe(at("2027-01-02T00:00:00Z"));
    expect(run(outcome.doc, "krallen.2").endsAt).toBe(at("2027-02-01T00:00:00Z"));
    expect(run(outcome.doc, "krallen.1").changedAlone).toBe(true);
  });
});

describe("numbers are copied when a run starts", () => {
  test("new goals for later runs never reach the running one, nor one that started since", () => {
    const goals = [70e6, 100e6, 160e6, 260e6, 310e6];
    const first = ok(apply({ action: "edit", ref: "krallen.1", scope: "later", numbers: { goals } }));
    expect(run(first.doc, "krallen.0").numbers).toEqual({ goals: [60e6, 90e6, 150e6, 250e6, 300e6] });
    const decemberRef = first.ref!;
    expect(run(first.doc, decemberRef).numbers).toEqual({ goals });

    // 16 Dec: December's hunt has started; it is frozen with the goals it started with.
    const later = at("2026-12-16T00:00:00Z");
    const frozen = freezeStarted(first.doc, later);
    const again = ok(applyChange(frozen, { action: "edit", ref: decemberRef.replace(/\.0$/, ".1"), scope: "later", numbers: { goals: [1e6, 2e6, 3e6, 4e6, 5e6] } }, later));
    expect(run(again.doc, decemberRef).numbers).toEqual({ goals });
    expect(run(again.doc, decemberRef).frozen).toBe(true);
  });

  test("a number out of its limits is refused with the field", () => {
    const refusal = refused(apply({ action: "edit", ref: "christmas.0", scope: "this", numbers: { dayGlimmers: 5000 } }));
    expect(refusal).toMatchObject({ reason: "badNumber", field: "numbers.dayGlimmers" });
    expect(refused(apply({ action: "edit", ref: "christmas.0", scope: "this", numbers: { tierGlimmers: [1, 2] } })).reason).toBe("badNumber");
    expect(refused(apply({ action: "edit", ref: "christmas.0", scope: "this", numbers: { nope: 1 } })).reason).toBe("badChange");
  });
});

describe("weekends", () => {
  test("a skip keeps the turn order: the next weekend has its normal turn", () => {
    const doc = base();
    const weekends = runsBetween(doc, NOW, NOW + 30 * DAY).filter((one) => one.event === "weekend");
    expect(weekends.map((one) => one.weekend!.boost)).toEqual(["hatch", "builders", "plunder", "study"]);
    const skipped = ok(apply({ action: "weekend", ref: weekends[1]!.ref, boost: "skip" }));
    const after = runsBetween(skipped.doc, NOW, NOW + 30 * DAY).filter((one) => one.event === "weekend");
    expect(after.map((one) => (one.cancelled ? "skip" : one.weekend!.boost))).toEqual(["hatch", "skip", "plunder", "study"]);
  });

  test("new weekly rules: the running weekend keeps its numbers, an unchanged turn order carries on, a new one starts at its first", () => {
    const sat = at("2026-12-05T06:00:00Z");
    const doc = base(sat);
    const same = ok(applyChange(doc, { action: "weekendRules", percent: { builders: 40 }, checkinGlimmers: 60 }, sat));
    const weekends = runsBetween(same.doc, sat - DAY, sat + 30 * DAY).filter((one) => one.event === "weekend");
    expect(weekends[0]!.weekend).toMatchObject({ boost: "hatch", percent: 30, checkinGlimmers: 50 });
    expect(weekends.slice(1).map((one) => [one.weekend!.boost, one.weekend!.percent, one.weekend!.checkinGlimmers])).toEqual([
      ["builders", 40, 60],
      ["plunder", 30, 60],
      ["study", 30, 60],
      ["hatch", 30, 60],
    ]);
    const reordered = ok(applyChange(doc, { action: "weekendRules", rotation: ["study", "hatch"] }, sat));
    const next = runsBetween(reordered.doc, sat, sat + 30 * DAY).filter((one) => one.event === "weekend" && one.startsAt > sat);
    expect(next.map((one) => one.weekend!.boost)).toEqual(["study", "hatch", "study", "hatch"]);
  });

  test("a new start day and time moves every later weekend; the weekends before it keep the old rules", () => {
    const outcome = ok(apply({ action: "weekendRules", startsAt: at("2026-12-11T12:00:00Z") }));
    const weekends = runsBetween(outcome.doc, NOW, NOW + 20 * DAY).filter((one) => one.event === "weekend" && !one.cancelled);
    expect(weekends.map((one) => new Date(one.startsAt * 1000).toISOString())).toEqual([
      "2026-12-05T00:00:00.000Z",
      "2026-12-11T12:00:00.000Z",
      "2026-12-18T12:00:00.000Z",
    ]);
  });
});

describe("cancel and restore", () => {
  test("cancel this and all later runs ends the series there; restore brings one run back", () => {
    const ended = ok(apply({ action: "cancel", ref: "krallen.3", scope: "later" }));
    const hunts = runsBetween(ended.doc, NOW, NOW + 400 * DAY).filter((one) => one.event === "krallen");
    expect(hunts.map((one) => one.gameId)).toEqual(["krallen-2026-11", "krallen-2026-12", "krallen-2027-01"]);
    const one = ok(apply({ action: "cancel", ref: "christmas.1", scope: "this" }));
    expect(run(one.doc, "christmas.1").cancelled).toBe(true);
    expect(run(ok(applyChange(one.doc, { action: "restore", ref: "christmas.1" }, NOW)).doc, "christmas.1").cancelled).toBe(false);
  });
});

describe("reading the page's request", () => {
  test("nested numbers arrive as JSON text (the JSON body middleware) and read the same", () => {
    const parsed = parseChange({ action: "edit", ref: "krallen.1", scope: "later", numbers: JSON.stringify({ goals: [1e6, 2e6, 3e6, 4e6, 5e6] }) });
    expect(parsed).toEqual({ ok: true, change: { action: "edit", ref: "krallen.1", scope: "later", numbers: { goals: [1e6, 2e6, 3e6, 4e6, 5e6] } } });
    expect(parseChange({ action: "weekendRules", rotation: '["hatch"]', percent: '{"hatch": 95}' })).toMatchObject({ ok: false, refusal: { reason: "badNumber" } });
    expect(parseChange({ action: "nope" })).toMatchObject({ ok: false, refusal: { reason: "badChange" } });
  });
});

describe("fallback: the dashboard saves nothing while the schedule is unreadable", () => {
  test("a save on the built-in schedule is refused before the database is asked", async () => {
    resetHeldSchedule();
    const em = new Proxy({}, { get: () => { throw new Error("the database was asked"); } });
    const outcome = await saveChange(em as never, { action: "cancel", ref: "christmas.1", scope: "this" }, { version: 1, by: 1, now: NOW });
    expect(outcome).toMatchObject({ ok: false, refusal: { reason: "scheduleUnreadable" } });
  });
});

describe("events built in code later reach the stored schedule", () => {
  test("a missing catalogue event is added with its code dates; known ones and the owner's changes are left alone", () => {
    const stored = ok(apply({ action: "cancel", ref: "halloween.1", scope: "later" })).doc;
    // As if the schedule had been stored before the frost raids were built.
    const older: ScheduleDoc = { ...stored, series: stored.series.filter((one) => one.event !== "frostmaw"), known: EVENT_KEYS.filter((key) => key !== "frostmaw") };
    const { doc, added } = addMissingEvents(older, NOW);
    expect(added).toEqual(["frostmaw"]);
    expect(doc.series.slice(0, older.series.length)).toEqual([...older.series]);
    expect(doc.series.at(-1)).toMatchObject({ event: "frostmaw", repeat: "yearly" });
    expect(addMissingEvents(doc, NOW).doc).toBe(doc);
    // Halloween cut by the owner stays cut: it is known.
    expect(runsBetween(doc, NOW, NOW + 400 * DAY).some((one) => one.event === "halloween")).toBe(false);
  });

  test("an event without fixed dates is only noted (it shows as Not scheduled)", () => {
    const older: ScheduleDoc = { ...base(), known: EVENT_KEYS.filter((key) => key !== "wmi2") };
    const { doc, added } = addMissingEvents(older, NOW);
    expect(added).toEqual(["wmi2"]);
    expect(doc.series).toEqual(older.series);
    expect(doc.known).toContain("wmi2");
  });

  test("the held schedule serves the game after a sync", () => {
    holdSchedule(addMissingEvents(base(), NOW).doc, { now: NOW });
  });
});
