import { describe, expect, test } from "bun:test";
import type { BuildingData, BuildingHealthData } from "../../../types/BuildingData.js";
import { readingMoment, yardAsOf } from "./asOf.js";
import { afterAttack, finishRepairs, shortenJob, startRepairs } from "./changes.js";
import { healthAt } from "./health.js";
import { fromLegacy, toLegacy } from "./legacy.js";
import type { ClockYard } from "./types.js";

/**
 * The worked examples of `docs/design/yard-clock.md` §5, one test a row,
 * under the row's number.
 *
 * The building is a level 1 Sniper Tower on an outpost: 6,000 health, healed
 * at 17 a second, so 353 s from nothing.
 */

const T0 = 1_800_000_000;
const HOUR = 3_600;
const FULL = 6_000;
const RATE = 17;
/** Seconds to heal from nothing. */
const HEAL = 353;

/** The tower with `left` seconds of an upgrade to go at T0. */
const upgrading = (left: number, more: Partial<BuildingData> = {}, health: BuildingHealthData = {}): ClockYard =>
  fromLegacy(
    {
      type: "outpost",
      savetime: T0,
      buildingdata: { "7": { id: 7, t: 20, x: 0, y: 0, l: 1, cU: left, cL: left, ...more } },
      buildinghealthdata: health,
    },
    T0
  );

const tower = (yard: ClockYard) => yard.buildings["7"]!;
const hitAt = (yard: ClockYard, start: number, health: number, over = start + 60) =>
  afterAttack(yard, { start, over, health: { "7": health } });

describe("the owner's rule for damage (examples 1-14)", () => {
  test("the tower's figures are the ones the examples use", () => {
    expect(Math.ceil(FULL / RATE)).toBe(HEAL);
    const repairing = startRepairs(hitAt(upgrading(HOUR), T0, 0).yard, T0 + 100).yard;
    expect(tower(repairing).repair).toEqual({ h: 0, s: T0 + 100, e: T0 + 100 + HEAL });
  });

  test("1. ended before the attack: finished, damaged but built", () => {
    const { yard, events } = hitAt(upgrading(HOUR), T0 + 2 * HOUR, 100);
    expect(tower(yard)).toMatchObject({ l: 2, hp: 100 });
    expect(tower(yard).job).toBeUndefined();
    expect(events).toEqual([{ kind: "upgrade", id: 7, t: 20, at: T0 + HOUR, from: 1, level: 2 }]);
    // However late the owner comes back.
    expect(tower(yardAsOf(yard, T0 + 900 * HOUR).yard)).toMatchObject({ l: 2, hp: 100 });
  });

  test("2. ends at the attack's very second: finished", () => {
    expect(tower(hitAt(upgrading(HOUR), T0 + HOUR, 100).yard)).toMatchObject({ l: 2, hp: 100 });
  });

  test("3. ends a second after the attack's start: paused with 1 s left", () => {
    const { yard, events } = hitAt(upgrading(HOUR), T0 + HOUR - 1, 100);
    expect(tower(yard)).toMatchObject({ l: 1, hp: 100, job: { k: "upgrade", left: 1 } });
    expect(events).toEqual([]);
  });

  test("4. the owner returns long after the end it would have had: the time left has not moved", () => {
    const { yard } = hitAt(upgrading(10 * HOUR), T0 + 4 * HOUR, 0);
    const later = yardAsOf(yard, T0 + 500 * HOUR);
    expect(tower(later.yard).job).toEqual({ k: "upgrade", left: 6 * HOUR });
    expect(later.events).toEqual([]);
    expect(later.next).toBeNull();
  });

  test("5. repaired: the new end is the repair's end plus the time left", () => {
    const { yard } = hitAt(upgrading(10 * HOUR), T0 + 4 * HOUR, 0);
    const back = T0 + 500 * HOUR;
    const repairing = startRepairs(yard, back);
    expect(repairing.next).toBe(back + HEAL);
    const end = back + HEAL + 6 * HOUR;
    expect(tower(yardAsOf(repairing.yard, end - 1).yard)).toMatchObject({ l: 1, job: { k: "upgrade", e: end } });
    const done = yardAsOf(repairing.yard, end);
    expect(tower(done.yard).l).toBe(2);
    expect(done.events.map(({ kind, at }) => [kind, at])).toEqual([
      ["repair", back + HEAL],
      ["upgrade", end],
    ]);
  });

  test("6. not hit: keeps its end", () => {
    const { yard } = afterAttack(upgrading(10 * HOUR), { start: T0 + HOUR, over: T0 + HOUR + 60, health: {} });
    expect(tower(yard).job).toEqual({ k: "upgrade", e: T0 + 10 * HOUR });
  });

  test("7. three attacks in a row, never repaired: the first one's time left stands", () => {
    let yard = upgrading(10 * HOUR);
    yard = hitAt(yard, T0 + HOUR, 4_000).yard;
    yard = hitAt(yard, T0 + 5 * HOUR, 2_000).yard;
    yard = hitAt(yard, T0 + 50 * HOUR, 0).yard;
    expect(tower(yard)).toMatchObject({ hp: 0, job: { k: "upgrade", left: 9 * HOUR } });
  });

  test("8. a repair running when the next attack hits it: goes on from the battle's health and end", () => {
    let { yard } = hitAt(upgrading(10 * HOUR), T0 + HOUR, 0);
    yard = startRepairs(yard, T0 + 2 * HOUR).yard;
    const start = T0 + 2 * HOUR + 100;
    // Healed to 1,700 by the start, which is what the battle fought.
    expect(healthAt("outpost", tower(yard), start)).toBe(1_700);
    const { yard: after } = hitAt(yard, start, 500, start + 60);
    expect(tower(after)).toMatchObject({
      repair: { h: 500, s: start + 60, e: start + 60 + 324 },
      job: { k: "upgrade", left: 9 * HOUR },
    });
  });

  test("9. a repair running, the building not hit: the repair keeps its end", () => {
    let { yard } = hitAt(upgrading(10 * HOUR), T0 + HOUR, 0);
    yard = startRepairs(yard, T0 + 2 * HOUR).yard;
    const start = T0 + 2 * HOUR + 100;
    // The battle's map lists it at the health it was fought at.
    expect(tower(hitAt(yard, start, 1_700).yard).repair).toEqual({
      h: 0,
      s: T0 + 2 * HOUR,
      e: T0 + 2 * HOUR + HEAL,
    });
  });

  test("10. a repair that ended between two attacks: the job ran on in between", () => {
    let { yard } = hitAt(upgrading(10 * HOUR), T0 + HOUR, 0);
    yard = startRepairs(yard, T0 + 2 * HOUR).yard;
    const second = hitAt(yard, T0 + 5 * HOUR, 300);
    expect(tower(second.yard)).toMatchObject({ hp: 300, job: { k: "upgrade", left: 9 * HOUR - (3 * HOUR - HEAL) } });
    expect(second.events.map(({ kind, at }) => [kind, at])).toEqual([["repair", T0 + 2 * HOUR + HEAL]]);
  });

  test("11. a repair and the job after it both ended before the second attack: damaged but built", () => {
    let { yard } = hitAt(upgrading(2 * HOUR), T0 + HOUR, 0);
    yard = startRepairs(yard, T0 + 2 * HOUR).yard;
    expect(tower(hitAt(yard, T0 + 3 * HOUR + HEAL, 300).yard)).toMatchObject({ l: 2, hp: 300 });
  });

  test("12. an abandoned attack leaves the same yard whenever it is settled", () => {
    const start = T0 + HOUR - 30;
    // The job would have ended during the battle, long before the late landing.
    const landed = hitAt(upgrading(HOUR), start, 100).yard;
    for (const settledAt of [start + 60, start + 600, start + 90_000]) {
      expect(tower(yardAsOf(landed, settledAt).yard)).toMatchObject({ l: 1, job: { k: "upgrade", left: 30 } });
    }
  });

  test("13. while an attack runs, the yard reads as of its start", () => {
    const yard = upgrading(HOUR);
    const start = T0 + HOUR - 30;
    expect(tower(yardAsOf(yard, readingMoment(start + 300, start)).yard).l).toBe(1);
    expect(tower(yardAsOf(yard, readingMoment(start + 300, null)).yard).l).toBe(2);
  });

  test("14. a building the attack only finds, still being built with a kit level, pauses the same", () => {
    const kit = upgrading(0, { cU: undefined, l: undefined, cB: HOUR, prefab: 4 });
    const { yard } = hitAt(kit, T0 + 600, 100);
    expect(tower(yard)).toMatchObject({ prefab: 4, job: { k: "build", left: HOUR - 600 } });
    const whole = finishRepairs(yard, T0 + 2 * HOUR).yard;
    expect(tower(yardAsOf(whole, T0 + 3 * HOUR).yard)).toMatchObject({ l: 4 });
  });
});

describe("Shiny, help and the clock (examples 15-22)", () => {
  test("15. an hour off: the end moves an hour earlier", () => {
    const shorter = shortenJob(upgrading(10 * HOUR), T0 + 60, 7, HOUR)!;
    expect(tower(shorter.yard).job).toEqual({ k: "upgrade", e: T0 + 9 * HOUR });
    expect(shorter.next).toBe(T0 + 9 * HOUR);
  });

  test("16. more off than is left, or a paid finish: done at that second", () => {
    for (const seconds of [2 * HOUR, Infinity]) {
      const done = shortenJob(upgrading(HOUR), T0 + 60, 7, seconds)!;
      expect(tower(done.yard).l).toBe(2);
      expect(done.events).toEqual([{ kind: "upgrade", id: 7, t: 20, at: T0 + 60, from: 1, level: 2 }]);
    }
  });

  test("17. a paused job, or one that has just ended, takes no speed-up", () => {
    expect(shortenJob(hitAt(upgrading(HOUR), T0, 0).yard, T0 + 60, 7, 60)).toBeNull();
    expect(shortenJob(upgrading(HOUR), T0 + HOUR, 7, 60)).toBeNull();
  });

  test("18. Repair now: whole at once, and the job runs on from that second", () => {
    const { yard } = hitAt(upgrading(HOUR), T0 + 600, 0);
    const at = T0 + 40 * HOUR;
    expect(tower(finishRepairs(yard, at).yard)).toMatchObject({ job: { k: "upgrade", e: at + 3_000 } });
    expect(tower(finishRepairs(yard, at).yard).hp).toBeUndefined();
    expect(tower(finishRepairs(startRepairs(yard, at).yard, at + 5).yard).job).toEqual({
      k: "upgrade",
      e: at + 5 + 3_000,
    });
  });

  test("19. a yard nobody opens for 60 days: every job ended at its own second", () => {
    const { yard, events } = yardAsOf(upgrading(14 * 24 * HOUR), T0 + 60 * 24 * HOUR);
    expect(tower(yard).l).toBe(2);
    expect(events[0]!.at).toBe(T0 + 14 * 24 * HOUR);
  });

  test("20. a job longer than 30 days is not cut at 30 days", () => {
    const yard = upgrading(40 * 24 * HOUR);
    expect(tower(yardAsOf(yard, T0 + 39 * 24 * HOUR).yard).job).toEqual({ k: "upgrade", e: T0 + 40 * 24 * HOUR });
    expect(tower(yardAsOf(yard, T0 + 40 * 24 * HOUR).yard).l).toBe(2);
  });

  test("21. changing hands is not an event: a running job keeps its end, a paused one its time left", () => {
    // A takeover changes who owns the row, nothing in it that the clock reads.
    const taken = hitAt(upgrading(10 * HOUR), T0 + HOUR, 0).yard;
    const row = toLegacy(taken, T0 + 2 * HOUR);
    const theirs = fromLegacy({ type: "outpost", ...row }, T0 + 9 * HOUR);
    expect(tower(theirs)).toMatchObject({ hp: 0, job: { k: "upgrade", left: 9 * HOUR } });
  });

  test("22. at the end second itself it is finished, a second before it is not", () => {
    expect(tower(yardAsOf(upgrading(HOUR), T0 + HOUR - 1).yard).l).toBe(1);
    expect(tower(yardAsOf(upgrading(HOUR), T0 + HOUR).yard).l).toBe(2);
  });
});

describe("rows as they are stored today (examples 23-29)", () => {
  test("23. running, ended long ago: converted with its true end, finished on the first read", () => {
    const yard = fromLegacy(
      { type: "outpost", savetime: T0, buildingdata: { "7": { id: 7, t: 20, x: 0, y: 0, l: 1, cU: 60 } } },
      T0 + 5_000 * HOUR
    );
    expect(tower(yard).job).toEqual({ k: "upgrade", e: T0 + 60 });
    expect(yardAsOf(yard, T0 + 5_000 * HOUR).events[0]!.at).toBe(T0 + 60);
  });

  test("24. damaged: paused with the seconds it shows", () => {
    expect(tower(upgrading(500, {}, { "7": 100 }))).toMatchObject({ hp: 100, job: { k: "upgrade", left: 500 } });
    expect(tower(upgrading(500, { hp: 100 }))).toMatchObject({ hp: 100, job: { k: "upgrade", left: 500 } });
  });

  test("25. repairing: heals from `savetime`, then runs on", () => {
    const yard = upgrading(500, { hp: 0, rE: 1 }, { "7": 0 });
    expect(tower(yard)).toMatchObject({ repair: { h: 0, s: T0, e: T0 + HEAL }, job: { k: "upgrade", left: 500 } });
    expect(yardAsOf(yard, T0 + HEAL + 500).events.map(({ at }) => at)).toEqual([T0 + HEAL, T0 + HEAL + 500]);
  });

  test("26. a stale reading at full health pauses nothing", () => {
    expect(tower(upgrading(500, {}, { "7": FULL })).job).toEqual({ k: "upgrade", e: T0 + 500 });
    expect(tower(upgrading(500, { rE: 1 })).job).toEqual({ k: "upgrade", e: T0 + 500 });
  });

  test("27. a yard never saved starts its countdowns at the moment of conversion", () => {
    const row = { savetime: 0, createtime: T0, buildingdata: { "7": { id: 7, t: 20, x: 0, y: 0, cB: 60 } } };
    expect(tower(fromLegacy({ ...row, type: "main" }, T0 + 900)).job).toEqual({ k: "build", e: T0 + 960 });
    // An Inferno yard starts at the moment it was made, as its catch-up does.
    expect(tower(fromLegacy({ ...row, type: "inferno" }, T0 + 900)).job).toEqual({ k: "build", e: T0 + 60 });
  });

  test("28. two countdowns on one building: the second starts when the first ends", () => {
    const { yard, events } = yardAsOf(upgrading(100, { cF: 50 }), T0 + 150);
    expect(tower(yard)).toMatchObject({ l: 2, fort: 1 });
    expect(events.map(({ kind, at }) => [kind, at])).toEqual([
      ["upgrade", T0 + 100],
      ["fortify", T0 + 150],
    ]);
  });

  test("29. a fired trap's zero stays in the health map, and there and back changes nothing", () => {
    const row = {
      type: "outpost",
      savetime: T0,
      buildingdata: { "7": { id: 7, t: 20, x: 0, y: 0, l: 1, cU: 500, cL: 900, hl: [3], hp: 100, rE: 1 } },
      buildinghealthdata: { "7": 100, "9": 0 },
    };
    const { savetime, ...columns } = toLegacy(fromLegacy(row, T0 + 60), T0);
    expect(savetime).toBe(T0);
    expect(columns).toEqual({ buildingdata: row.buildingdata, buildinghealthdata: row.buildinghealthdata });
  });
});

test("an idle yard comes back as the same object, so a reader has nothing to write", () => {
  const yard = upgrading(HOUR);
  expect(yardAsOf(yard, T0 + 10).yard).toBe(yard);
});
