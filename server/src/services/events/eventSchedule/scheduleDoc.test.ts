import { afterEach, beforeEach, describe, expect, setSystemTime, test } from "bun:test";

import { EVENTS, KRALLEN_HUNTS, krallenAuraUntil } from "../../../game-data/events/events.js";
import { FROST_RAIDS_END, FROST_RAIDS_START } from "../../../game-data/events/frostRaids.js";
import { frostChanceAt, frostRaidsAwake } from "../../raids/frostRaid.js";
import { yardHuntAt } from "../../yard/season.js";
import { liveEvents } from "../liveEvents.js";
import { weekendState } from "../weekendSchedule.js";
import { setWeekendSettings, weekendSettings } from "../weekendSettings.js";
import { DEFAULT_WEEKEND_SETTINGS } from "../../../game-data/events/weekendEvents.js";
import { gameSchedule, heldSchedule, holdSchedule, resetHeldSchedule } from "./scheduleCache.js";
import {
  addMonths,
  freezeStarted,
  readScheduleDoc,
  runByRef,
  runsBetween,
  ScheduleUnreadable,
  seriesRuns,
  type ScheduleDoc,
} from "./scheduleDoc.js";
import { krallenAuraEnd } from "./scheduleGame.js";
import { builtInScheduleDoc, seedScheduleDoc } from "./scheduleSeed.js";

const DAY = 86_400;
const at = (iso: string) => Date.parse(iso) / 1000;
/** Mon 30 Nov 2026, 20:00 Singapore: Thanksgiving and November's Krallen Hunt are running. */
const NOW = at("2026-11-30T12:00:00Z");

const LIVE_ROWS = {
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
};

// The test preload switches weekend events off for every test; these read the schedule's.
// `weekendSettings()` reads the real clock: past the schedule's window it would rebuild the lists without NOW's runs.
beforeEach(() => {
  setSystemTime(new Date(NOW * 1000));
  setWeekendSettings(null);
});
afterEach(() => {
  setSystemTime();
  resetHeldSchedule();
  setWeekendSettings({ ...DEFAULT_WEEKEND_SETTINGS, enabled: false });
});

describe("calendar arithmetic", () => {
  test("months keep the day and time, clamped to the month's end", () => {
    expect(addMonths(at("2026-11-15T00:00:00Z"), 1)).toBe(at("2026-12-15T00:00:00Z"));
    expect(addMonths(at("2026-12-01T00:00:00Z"), 2)).toBe(at("2027-02-01T00:00:00Z"));
    expect(addMonths(at("2027-01-31T08:30:00Z"), 1)).toBe(at("2027-02-28T08:30:00Z"));
    expect(addMonths(at("2028-02-29T00:00:00Z"), 12)).toBe(at("2029-02-28T00:00:00Z"));
    expect(addMonths(at("2026-11-15T00:00:00Z"), -11)).toBe(at("2025-12-15T00:00:00Z"));
  });
});

describe("the first stored schedule (seeded from the code and live's rows, 30 Nov 2026)", () => {
  const doc = seedScheduleDoc(NOW, LIVE_ROWS);

  test("every month's Krallen Hunt is the code's: same id, 15th to the 1st, same goals and aura end", () => {
    const runs = runsBetween(doc, 0, at("2036-11-01T00:00:00Z")).filter((run) => run.event === "krallen");
    expect(runs).toHaveLength(KRALLEN_HUNTS.length);
    holdSchedule(doc, { now: NOW });
    const defs = new Map(liveEvents().map((event) => [event.id, event]));
    // The game's list reaches 460 days ahead: compare every hunt in it.
    const inList = KRALLEN_HUNTS.filter((hunt) => defs.has(hunt.id));
    expect(inList.length).toBeGreaterThan(14);
    for (const hunt of inList) expect(defs.get(hunt.id)).toEqual(hunt);
  });

  test("the running Thanksgiving and Krallen Hunt are frozen with their ids and windows; Christmas keeps its id", () => {
    const thanksgiving = runByRef(doc, "thanksgiving.0")!.run;
    const krallen = runByRef(doc, "krallen.0")!.run;
    expect(thanksgiving).toMatchObject({ gameId: "thanksgiving-2026", frozen: true, startsAt: at("2026-11-19T00:00:00Z"), endsAt: at("2026-12-03T00:00:00Z") });
    expect(krallen).toMatchObject({ gameId: "krallen-2026-11", frozen: true, startsAt: at("2026-11-15T00:00:00Z"), endsAt: at("2026-12-01T00:00:00Z") });
    expect(runByRef(doc, "christmas.0")!.run).toMatchObject({ gameId: "christmas-2026", frozen: false });
    expect(runByRef(doc, "halloween.1")!.run.gameId).toBe("halloween-2027");
  });

  test("the holidays are the code's events, the next year's runs fresh ids of their own", () => {
    holdSchedule(doc, { now: NOW });
    const defs = new Map(liveEvents().map((event) => [event.id, event]));
    for (const id of ["halloween-2026", "thanksgiving-2026", "christmas-2026"]) {
      expect(defs.get(id)).toEqual(EVENTS.find((event) => event.id === id));
    }
    const next = defs.get("christmas-2027")!;
    expect(next).toMatchObject({ startsAt: "2027-12-25T00:00:00Z", endsAt: "2028-01-08T00:00:00Z", kind: "christmas" });
    expect(next.calendar).toEqual(defs.get("christmas-2026")!.calendar);
  });

  test("Frostmaw: no run in code, so off until the owner schedules one (owner, 8 Dec 2026)", () => {
    holdSchedule(doc, { now: NOW });
    expect(gameSchedule().frost).toEqual([]);
    expect(frostRaidsAwake(FROST_RAIDS_START)).toBe(false);
    expect(frostRaidsAwake(FROST_RAIDS_END - 1)).toBe(false);
    expect(frostChanceAt(FROST_RAIDS_START)).toBe(50);
  });

  test("weekends: the live rotation from 14 Nov, Saturday 00:00 UTC for 48 hours, 50 Glimmers a check-in", () => {
    holdSchedule(doc, { now: NOW });
    const state = weekendState(weekendSettings(), NOW);
    expect(state.active).toBeNull();
    expect(state.next).toMatchObject({ id: "hatch", key: "2026-12-05", startsAt: at("2026-12-05T00:00:00Z"), endsAt: at("2026-12-07T00:00:00Z"), checkinCoins: 50 });
  });
});

describe("the old dashboard's runs move over", () => {
  const rows = {
    weekend_events: {
      ...LIVE_ROWS.weekend_events,
      forced: { id: "hatch", since: NOW - 3600, until: NOW + 5 * 3600 },
      overrides: { "2026-12-12": "study", "2026-12-19": "skip" },
    },
    monster_madness: { runs: [{ startsAt: NOW - 5 * DAY, endsAt: NOW - DAY }] },
    wave_events: { runs: [{ event: "wmi1", startsAt: NOW - 2 * DAY, endsAt: NOW + 5 * DAY }] },
  };
  const doc = seedScheduleDoc(NOW, rows);

  test("Monster Madness and wave runs keep their ids and windows", () => {
    const runs = runsBetween(doc, NOW - 30 * DAY, NOW + 30 * DAY);
    expect(runs.find((run) => run.event === "madness")).toMatchObject({ gameId: `monster-madness-${NOW - 5 * DAY}`, endsAt: NOW - DAY, frozen: true });
    expect(runs.find((run) => run.event === "wmi1")).toMatchObject({ gameId: `wmi1-${NOW - 2 * DAY}`, endsAt: NOW + 5 * DAY, frozen: true });
  });

  test("a swap and a skip become those weekends' own changes; a forced run still on is a run by hand", () => {
    holdSchedule(doc, { now: NOW });
    const weekends = runsBetween(doc, NOW, NOW + 30 * DAY).filter((run) => run.event === "weekend");
    expect(weekends.find((run) => run.gameId === "2026-12-12")!.weekend).toMatchObject({ boost: "study", how: "swapped", rotationBoost: "builders" });
    expect(weekends.find((run) => run.gameId === "2026-12-19")).toMatchObject({ cancelled: true });
    expect(weekendState(weekendSettings(), NOW).active).toMatchObject({ id: "hatch", forced: true, key: `forced-${NOW - 3600}` });
  });

  test("a forced run already over is dropped (the old panel's stale 'Running by hand')", () => {
    const stale = seedScheduleDoc(NOW, { weekend_events: { ...rows.weekend_events, forced: { id: "builders", since: NOW - 3 * DAY, until: NOW - DAY } } });
    expect(stale.series.some((one) => one.weekend?.byHand)).toBe(false);
  });
});

describe("copied at start", () => {
  test("a frozen run keeps its numbers whatever its series later says", () => {
    const doc = seedScheduleDoc(NOW, LIVE_ROWS);
    const krallen = doc.series.find((one) => one.id === "krallen")!;
    const edited: ScheduleDoc = {
      ...doc,
      series: doc.series.map((one) => (one.id === "krallen" ? { ...krallen, numbers: { goals: [1, 2, 3, 4, 5] }, startsAt: krallen.startsAt + 3600 } : one)),
    };
    expect(runByRef(edited, "krallen.0")!.run).toMatchObject({ startsAt: at("2026-11-15T00:00:00Z"), numbers: { goals: [60e6, 90e6, 150e6, 250e6, 300e6] } });
    expect(runByRef(edited, "krallen.1")!.run.numbers).toEqual({ goals: [1, 2, 3, 4, 5] });
  });

  test("freezing again changes nothing; a later start freezes the next run", () => {
    const doc = seedScheduleDoc(NOW, LIVE_ROWS);
    expect(freezeStarted(doc, NOW)).toBe(doc);
    const later = freezeStarted(doc, at("2026-12-15T00:00:00Z"));
    expect(runByRef(later, "krallen.1")!.run.frozen).toBe(true);
    expect(runByRef(later, "krallen.2")!.run.frozen).toBe(false);
  });
});

describe("the Krallen aura ends with the next hunt", () => {
  const doc = seedScheduleDoc(NOW, LIVE_ROWS);
  const hunts = () => runsBetween(doc, 0, NOW + 400 * DAY).filter((run) => run.event === "krallen");

  test("November's aura lasts to the end of December's hunt (the old rule's 1 January)", () => {
    expect(krallenAuraEnd(runByRef(doc, "krallen.0")!.run, hunts())).toBe(krallenAuraUntil(2026, 11));
    expect(krallenAuraEnd(runByRef(doc, "krallen.0")!.run, hunts())).toBe(at("2027-01-01T00:00:00Z"));
  });

  test("a longer next hunt carries the aura with it; a cancelled one is passed over; none: the old rule", () => {
    const list = hunts();
    const longer = list.map((run) => (run.k === 1 ? { ...run, endsAt: run.endsAt + 2 * DAY } : run));
    expect(krallenAuraEnd(list[0]!, longer)).toBe(at("2027-01-03T00:00:00Z"));
    const skipped = list.map((run) => (run.k === 1 ? { ...run, cancelled: true } : run));
    expect(krallenAuraEnd(list[0]!, skipped)).toBe(at("2027-02-01T00:00:00Z"));
    expect(krallenAuraEnd(list[0]!, [list[0]!])).toBe(krallenAuraUntil(2026, 11));
  });
});

describe("the yard hunts follow the event's kind, so every year's run grows its finds", () => {
  test("Halloween 2027 grows pumpkins and counts them into halloween-2027", () => {
    holdSchedule(seedScheduleDoc(NOW, LIVE_ROWS), { now: at("2027-10-30T00:00:00Z") });
    expect(yardHuntAt(at("2027-10-30T00:00:00Z"), undefined, new Set())).toEqual({ event: "halloween-2027", field: "pumpkins" });
    expect(yardHuntAt(at("2026-11-26T00:00:00Z"), undefined, new Set())).toEqual({ event: "thanksgiving-2026", field: "turkeys" });
  });
});

describe("fallback: never no events", () => {
  test("before any read the game runs on the built-in schedule, the code's events", () => {
    resetHeldSchedule();
    expect(heldSchedule(NOW).source).toBe("fallback");
    const ids = liveEvents().map((event) => event.id);
    expect(ids).toEqual(expect.arrayContaining(["thanksgiving-2026", "krallen-2026-11", "krallen-2026-12", "christmas-2026"]));
    expect(weekendState(weekendSettings(), NOW).next?.id).toBe("hatch");
    expect(gameSchedule().frost).toEqual([]);
  });

  test("the built-in schedule gives the same runs as the first stored one at live's settings", () => {
    const seeded = runsBetween(seedScheduleDoc(NOW, LIVE_ROWS), NOW - 30 * DAY, NOW + 400 * DAY);
    const builtIn = runsBetween(builtInScheduleDoc(), NOW - 30 * DAY, NOW + 400 * DAY);
    const plain = (runs: typeof seeded) => runs.map(({ ref, gameId, startsAt, endsAt, numbers }) => ({ ref, gameId, startsAt, endsAt, numbers }));
    expect(plain(builtIn)).toEqual(plain(seeded));
  });

  test("a stored doc that fails its checks is refused whole", () => {
    const good = JSON.parse(JSON.stringify(seedScheduleDoc(NOW, LIVE_ROWS)));
    expect(readScheduleDoc(good).series).toHaveLength(good.series.length);
    for (const broken of [
      { ...good, format: 9 },
      { ...good, series: [{ ...good.series[0], event: "nope" }] },
      { ...good, series: [{ ...good.series[0], endsAt: good.series[0].startsAt }] },
      { ...good, series: [good.series[0], good.series[0]] },
      { ...good, series: [{ ...good.series[1], numbers: { goals: ["x"] } }] },
    ]) {
      expect(() => readScheduleDoc(broken)).toThrow(ScheduleUnreadable);
    }
  });
});

describe("a weekly series skips ahead without missing a run", () => {
  test("runs between two far dates are every week's", () => {
    const weekend = seedScheduleDoc(NOW, LIVE_ROWS).series.find((one) => one.id === "weekend")!;
    const runs = seriesRuns(weekend, at("2030-01-01T00:00:00Z"), at("2030-03-01T00:00:00Z"));
    expect(runs.length).toBe(8);
    for (let i = 1; i < runs.length; i++) expect(runs[i]!.startsAt - runs[i - 1]!.startsAt).toBe(7 * DAY);
    expect(new Date(runs[0]!.startsAt * 1000).getUTCDay()).toBe(6);
  });
});
