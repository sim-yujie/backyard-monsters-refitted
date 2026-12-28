import { describe, expect, test } from "bun:test";

import { withClock } from "../../testing/clockSwitches.js";
import type { BuildingDataMap } from "../../types/BuildingData.js";
import { LANDING_HOLD_SECONDS } from "../base/attackWindow.js";
import { catchUpArmyRow } from "./armies.js";
import { catchUpYard, type CatchUpSave } from "./catchUp.js";

/**
 * Monsters behind a repair and behind an attack (review 2, no. 6): a Hatchery
 * hatches from the second it is back at half health, Housing houses from the
 * second it is back above 10, and an attack holds the buildings, not the
 * queue. Read in one go or in many, the army comes out the same.
 */

const T0 = 1_800_000_000;
const HOUR = 3_600;

type Row = CatchUpSave & Record<string, any>;

const outpost = (buildings: Record<string, object>, health: Record<string, number>, over: object = {}): Row =>
  ({
    type: "outpost",
    savetime: T0,
    buildingdata: Object.fromEntries(
      Object.entries(buildings).map(([id, building]) => [id, { id: Number(id), x: 0, y: 0, l: 1, ...building }])
    ) as unknown as BuildingDataMap,
    buildinghealthdata: health,
    storedata: {},
    resources: {},
    points: "0",
    attackid: 0,
    attacks: [],
    monsters: { housed: {}, h: [["", 0, [["C1", 500, 1]]]], hid: [7], hstage: [0], hcc: [], saved: T0 },
    ...over,
  }) as unknown as Row;

const HATCHERY = { t: 13, l: 3 };
const HOUSING = { t: 15, l: 5 };
const mending = { hp: 1, rE: 1 };

const housed = (row: { monsters?: unknown }) => (row.monsters as { housed: Record<string, number> }).housed.C1 ?? 0;
const opened = (row: Row, ...at: number[]) => {
  const copy = structuredClone(row);
  for (const now of at) catchUpYard(copy, now);
  return housed(copy);
};
const read = (row: Row, now: number) => housed(catchUpArmyRow(structuredClone(row) as never, null, now));

/** The first second the yard shows a monster. */
const firstAt = (row: Row, count = read) => {
  let [low, high] = [T0, T0 + 40 * HOUR];
  while (high - low > 1) {
    const mid = Math.floor((low + high) / 2);
    if (count(row, mid) > 0) high = mid;
    else low = mid;
  }
  return high;
};

describe("a repaired Hatchery and repaired Housing", () => {
  const whole = outpost({ "7": HATCHERY, "8": HOUSING }, {});
  const cases = {
    Hatchery: outpost({ "7": { ...HATCHERY, ...mending }, "8": HOUSING }, { "7": 1 }),
    Housing: outpost({ "7": HATCHERY, "8": { ...HOUSING, ...mending } }, { "8": 1 }),
    both: outpost({ "7": { ...HATCHERY, ...mending }, "8": { ...HOUSING, ...mending } }, { "7": 1, "8": 1 }),
  };

  for (const [name, row] of Object.entries(cases))
    test(`${name}: the same army read in one go, in many, and by the map`, async () => {
      await withClock(["map"], () => {
        const steps = Array.from({ length: 60 }, (_, i) => T0 + (i + 1) * 47);
        for (const now of steps) {
          const stepped = opened(row, ...steps.filter((at) => at <= now));
          expect([now - T0, opened(row, now)]).toEqual([now - T0, stepped]);
          expect([now - T0, read(row, now)]).toEqual([now - T0, stepped]);
        }
      });
    });

  test("the Hatchery's time below half health hatches nothing", async () => {
    await withClock(["map"], () => {
      const lost = firstAt(cases.Hatchery) - firstAt(whole);
      expect(lost).toBeGreaterThan(60);
      expect(firstAt(cases.Hatchery, (row, now) => opened(row, now))).toBe(firstAt(cases.Hatchery));
    });
  });

  test("with the switch off nothing is different: repaired counts from the start", async () => {
    await withClock([], () => {
      const now = T0 + 5 * HOUR;
      expect(opened(cases.Hatchery, now)).toBe(opened(whole, now));
    });
  });
});

describe("an attack on the yard", () => {
  const held = (buildings: Record<string, object>, health: Record<string, number> = {}) =>
    outpost(buildings, health, { attackid: 9, attacks: [{ starttime: T0 + 60, asof: T0 + 60, seed: 1, fought: true }] });
  /** The attack is over and has yet to land. */
  const during = T0 + 60 + 480 + Math.floor(LANDING_HOLD_SECONDS / 2);

  test("holds Housing that would be done by now: nothing is housed in it", async () => {
    await withClock(["map", "attacks"], () => {
      const building = held({ "7": HATCHERY, "8": { ...HOUSING, cB: 100 } });
      expect(read(building, during)).toBe(0);
      expect(read({ ...building, attackid: 0 } as Row, during)).toBeGreaterThan(0);
    });
  });

  test("holds a repair: the Hatchery behind it hatches nothing", async () => {
    await withClock(["map", "attacks"], () => {
      const repairing = held({ "7": { ...HATCHERY, ...mending }, "8": HOUSING }, { "7": 1 });
      expect(read(repairing, during)).toBe(0);
      expect(read({ ...repairing, attackid: 0 } as Row, during)).toBeGreaterThan(0);
    });
  });

  test("does not hold the queue: a whole Hatchery hatches on", async () => {
    await withClock(["map", "attacks"], () => {
      const queue = held({ "7": HATCHERY, "8": HOUSING });
      expect(read(queue, during)).toBeGreaterThan(0);
      expect(read(queue, during)).toBe(read({ ...queue, attackid: 0 } as Row, during));
    });
  });
});
