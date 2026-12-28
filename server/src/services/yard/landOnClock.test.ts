import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { generate, T0 } from "../../testing/clockRows.js";
import { setClockSwitches } from "../../testing/clockSwitches.js";
import { seeded } from "../../testing/outpostIncome.js";
import { catchUpYard, type CatchUpSave } from "./catchUp.js";
import { yardAsOf } from "./clock/asOf.js";
import { afterAttack } from "./clock/changes.js";
import { fullHealth } from "./clock/health.js";
import { fromLegacy } from "./clock/legacy.js";
import { holdHitJobs, landsOnClock, settledFor, yardAfterAttack } from "./landOnClock.js";

/** What an attack or a raid leaves of a yard's timers, on the old fields (`docs/design/yard-clock.md` §4). */

const HOUR = 3_600;
let restore = () => {};
beforeEach(() => void (restore = setClockSwitches("attacks")));
afterEach(() => restore());

/** Brings the yard to `at` and gives what building 7's health rose by. */
const healthGained = (save: CatchUpSave, at: number): number => {
  const before = Number(save.buildinghealthdata!["7"]);
  catchUpYard(save, at);
  return Number(save.buildinghealthdata!["7"]) - before;
};

const tower = (extra: object) => ({ id: 7, t: 20, x: 0, y: 0, l: 1, ...extra });
const main = (building: object, health = {}) => ({
  type: "main",
  savetime: T0,
  buildingdata: { "7": tower(building), "8": { id: 8, t: 20, x: 0, y: 0, l: 1, cU: 100 } } as never,
  buildinghealthdata: health,
});

test("which yards land by the clock", () => {
  for (const type of ["main", "outpost"]) expect(landsOnClock({ type, wmid: 0 })).toBe(true);
  for (const type of ["tribe", "inferno", undefined]) expect(landsOnClock({ type })).toBe(false);
  restore();
  restore = setClockSwitches();
  expect(landsOnClock({ type: "main" })).toBe(false);
});

test("the row says how its attack lands, whatever the switch says by then", () => {
  const entry = { name: "a", starttime: T0 };
  for (const on of [["attacks"], []] as const) {
    restore();
    restore = setClockSwitches(...on);
    expect(settledFor({ attacks: [entry, { ...entry, asof: T0 }] as never })).toBe(T0);
    expect(settledFor({ attacks: [{ ...entry, asof: T0 }, entry] as never })).toBeNull();
    expect(settledFor({ attacks: [] })).toBeNull();
    expect(settledFor({})).toBeNull();
  }
});

describe("landing", () => {
  test("a hit building keeps the time it had at the start; one that was not hit loses nothing; nothing is finished", () => {
    const row = main({ cU: 30 });
    for (const now of [T0 + 60, T0 + 600, T0 + 25 * HOUR]) {
      const landed = yardAfterAttack(row, { asof: T0, fought: 200, health: { "7": 5 }, now });
      expect(landed.buildingdata["7"]).toMatchObject({ l: 1, cU: 30, hp: 5 });
      expect(landed.buildingdata["8"]).toMatchObject({ l: 1, cU: 100 });
      expect(landed.savetime).toBe(T0);

      // The owner's next load pays for the one that ended, and only that one.
      const save = { ...landed, type: "main", points: "0", storedata: {}, resources: {} } as unknown as CatchUpSave;
      const jobs = catchUpYard(save, now).filter((job) => job.kind === "upgrade");
      expect(jobs.map((job) => [job.id, job.at])).toEqual(now >= T0 + 100 ? [[8, T0 + 100]] : []);
      expect(save.buildingdata!["7"]).toMatchObject({ l: 1, cU: 30 });
    }
  });

  test("a hit repair starts again from the battle's end, whatever ends in between, and the row stays of the start", () => {
    const row = main({ cU: HOUR, hp: 1_000, rE: 1 }, { "7": 1_000 });
    const landed = yardAfterAttack(row, { asof: T0, fought: 150, health: { "7": 5 }, now: T0 + 600 });
    expect(landed.savetime).toBe(T0);
    expect(landed.buildingdata["7"]).toMatchObject({ cU: HOUR, hp: 5, rE: T0 + 150 });
    expect(landed.buildingdata["8"]).toMatchObject({ l: 1, cU: 100 });

    // The catch-up of today and the clock's agree, with the switches on or off.
    for (const on of [[], ["store"]] as const) {
      restore();
      restore = setClockSwitches(...on);
      const healing = { ...landed, type: "main", points: "0", storedata: {}, resources: {} } as unknown as CatchUpSave;
      const rate = healthGained(healing, T0 + 160) / 10;
      expect(rate, String(on)).toBeGreaterThan(0);
      const save = { ...landed, type: "main", points: "0", storedata: {}, resources: {} } as unknown as CatchUpSave;
      const jobs = catchUpYard(save, T0 + 5 * HOUR);
      const healed = T0 + 150 + Math.ceil((fullHealth("main", row.buildingdata!["7"] as never) - 5) / rate);
      expect(jobs.filter((job) => job.kind !== "storeItem").map((job) => [job.kind, job.id, job.at])).toEqual([
        ["upgrade", 8, T0 + 100],
        ["repair", 7, healed],
        ["upgrade", 7, healed + HOUR],
      ]);
    }
  });

  test("on generated yards the owner finds what the clock says, whenever it landed", () => {
    let exact = 0;
    for (let seed = 1; seed <= 400; seed++) {
      const rand = seeded(seed);
      const row = generate(rand);
      if (row.type === "inferno") continue;
      const fought = rand.int(1, 300);
      const over = T0 + fought;
      const before = yardAsOf(fromLegacy(row as never, T0), T0).yard;
      const health: Record<string, number> = {};
      for (const [id, one] of Object.entries(before.buildings)) {
        const had = one.hp ?? one.repair?.h ?? fullHealth(row.type, one);
        const left = rand.chance(0.4) ? rand.int(0, Math.max(0, Math.floor(had) - 1)) : had;
        if (left < fullHealth(row.type, one)) health[id] = left;
      }
      const now = over + rand.int(0, 5 * HOUR);
      const landed = yardAfterAttack(row as never, { asof: T0, fought, health, now });
      expect(landed.savetime).toBe(T0);
      const later = now + rand.int(0, 50 * HOUR);
      const found = yardAsOf(fromLegacy({ type: row.type, ...landed }, later), later);
      const wanted = yardAsOf(afterAttack(before, { start: T0, over, health }).yard, later);
      for (const [id, one] of Object.entries(wanted.yard.buildings)) {
        const got = found.yard.buildings[id]!;
        const where = `seed ${seed}, building ${id}`;
        exact++;
        expect({ l: got.l, fort: got.fort, job: got.job, repair: got.repair }, where).toEqual({
          l: one.l,
          fort: one.fort,
          job: one.job,
          repair: one.repair,
        });
      }
    }
    expect(exact).toBeGreaterThan(3_000);
  });
});

describe("a raid", () => {
  test("a hit building keeps the time it had as the fight began; the rest runs on; begun the old way, nothing is held, whatever the switch says at the landing", () => {
    const held = (hit: Record<string, number>, asof: number | undefined = T0) => {
      const row = { ...main({ cU: HOUR }), points: "0", storedata: {}, resources: {} };
      holdHitJobs(row, hit, asof, T0 + 90);
      catchUpYard(row as unknown as CatchUpSave, T0 + 90);
      return row.buildingdata as Record<string, { cU?: number }>;
    };
    expect(held({ "7": 5 })["7"]!.cU).toBe(HOUR);
    expect(held({ "7": 5 })["8"]!.cU).toBe(10);
    expect(held({})["7"]!.cU).toBe(HOUR - 90);
    const old = { ...main({ cU: HOUR }) };
    holdHitJobs(old, { "7": 5 }, undefined, T0 + 90);
    expect((old.buildingdata as Record<string, { cU?: number }>)["7"]!.cU).toBe(HOUR);
    restore();
    restore = setClockSwitches();
    expect(held({ "7": 5 })["7"]!.cU).toBe(HOUR);
  });
});
