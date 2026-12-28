import { afterEach, describe, expect, test } from "bun:test";
import { setClockSwitches } from "../../testing/clockSwitches.js";
import { generate, moments, T0 } from "../../testing/clockRows.js";
import { seeded } from "../../testing/outpostIncome.js";
import { testLoadOf } from "../baiter/baiterTests.js";
import { baiterLevelOf } from "../baiter/baiterTestRules.js";
import { joinRefusal } from "../alliance/joinGate.js";
import { outpostValue } from "../maproom/v2/outpostValue.js";
import { hasBuiltPlanner } from "../yardplanner/plannerGate.js";
import { fromLegacy } from "./clock/legacy.js";
import { yardAsOf } from "./clock/asOf.js";
import { buildingsNow, readingSecond, settledRow, visitedRow, yardNow } from "./yardNow.js";

/** Reading a stored yard as of now, and the small readers that do (`docs/design/yard-clock.md` §6, W9, W10, W12, W13). */

const HOUR = 3_600;
const real = () => Math.floor(Date.now() / 1000);

let restore = () => {};
afterEach(() => restore());
const switches = (...on: Parameters<typeof setClockSwitches>) => {
  restore();
  restore = setClockSwitches(...on);
};

const row = (savetime: number, buildings: Record<string, object>, health: Record<string, number> = {}, more: object = {}) =>
  ({
    type: "main",
    savetime,
    buildingdata: Object.fromEntries(Object.entries(buildings).map(([id, one]) => [id, { id: Number(id), X: 0, Y: 0, ...one }])),
    buildinghealthdata: health,
    storedata: {},
    ...more,
  }) as any;

describe("a yard under attack", () => {
  test("is read as of the attack's start until the attack is over", () => {
    const attacks = [{ starttime: T0 + 100 }];
    const yard = row(T0, { "1": { t: 20, l: 1, cU: 150 } }, {}, { attackid: 4, attacks });
    expect(readingSecond(yard, T0 + 200)).toBe(T0 + 100);
    expect(yardNow(yard, T0 + 200).yard.buildings["1"]!.l).toBe(1);
    expect(settledRow(yard, T0 + 200).savetime).toBe(T0 + 100);
    expect(readingSecond({ ...yard, attackid: 0 }, T0 + 200)).toBe(T0 + 200);
    // A result that never came: the attack's time is long over.
    expect(readingSecond(yard, T0 + 10 * HOUR)).toBe(T0 + 10 * HOUR);
  });
});

test("a visitor's yard, run on from its `savetime` by the page, is the yard as of now", () => {
  for (let seed = 1; seed <= 300; seed++) {
    const rand = seeded(seed);
    const yard = generate(rand) as any;
    const before = structuredClone(yard);
    const clock = fromLegacy(yard, T0);
    for (const at of moments(rand, clock, T0, 3)) {
      const seen = visitedRow(yard, at);
      expect(yard).toEqual(before);
      expect(yardAsOf(fromLegacy({ type: yard.type, savetime: T0, ...seen }, at), at).yard, `seed ${seed} at ${at - T0}`).toEqual(yardAsOf(clock, at).yard);
    }
  }
});

describe("the small readers, with YARD_CLOCK_VISITS off and on", () => {
  test("off: the row's own object, untouched", () => {
    const yard = row(T0, { "1": { t: 20, l: 1, cU: 1 } });
    switches();
    expect(buildingsNow(yard, T0 + HOUR)).toBe(yard.buildingdata);
  });

  test("W9: the alliance gate finds an Observatory finished since the last write", () => {
    const save = row(real() - HOUR, { "1": { t: 150, cB: 60 } }, {}, { worldid: "w", mr2upgraded: true, mapversion: 2 });
    switches();
    expect(joinRefusal(save)).toBe("noObservatory");
    switches("visits");
    expect(joinRefusal(save)).toBeNull();
  });

  test("W10: a friend's test fights the finished tower, repaired", () => {
    const now = real();
    const yard = row(now - 5 * HOUR, { "1": { t: 20, l: 1, cU: HOUR, hp: 1, rE: 1 } }, { "1": 1 }, { baseid: "1", basename: "x", level: 1 });
    const served = () => testLoadOf(yard, {} as never, now) as any;
    switches();
    expect(served().buildingdata["1"]).toMatchObject({ l: 1, cU: HOUR, hp: 1 });
    switches("visits");
    expect(served().buildingdata["1"]).toMatchObject({ l: 2 });
    expect(served().buildingdata["1"].cU).toBeUndefined();
    expect(served().buildinghealthdata).toEqual({});
    expect(served().savetime).toBe(now);
  });

  test("W12: an outpost is priced with the upgrade that has finished", () => {
    const outpost = row(real() - HOUR, { "1": { t: 20, l: 4, cU: 60 } }, {}, { type: "outpost" });
    const done = outpostValue(row(0, { "1": { t: 20, l: 5 } }).buildingdata);
    switches();
    expect(outpostValue(buildingsNow(outpost))).toBeLessThan(done);
    switches("visits");
    expect(outpostValue(buildingsNow(outpost))).toBe(done);
  });

  test("W13: the inviter's Baiter level; and a Yard Planner built behind a repair", () => {
    const now = real();
    const yard = row(now - 5 * HOUR, { "1": { t: 19, l: 1, cU: 60 }, "2": { t: 10, cB: 60, hp: 1, rE: 1 } }, { "2": 1 });
    switches();
    const old = baiterLevelOf(yard);
    expect(hasBuiltPlanner(yard, now)).toBe(false);
    switches("visits");
    expect(baiterLevelOf(yard)).toBe(old + 1);
    expect(hasBuiltPlanner(yard, now)).toBe(true);
  });
});
