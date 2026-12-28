import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { generate, T0 } from "../../testing/clockRows.js";
import { setClockSwitches } from "../../testing/clockSwitches.js";
import { seeded } from "../../testing/outpostIncome.js";
import { catchUpYard, type CatchUpSave } from "./catchUp.js";
import { yardAsOf } from "./clock/asOf.js";
import { afterAttack } from "./clock/changes.js";
import { fullHealth } from "./clock/health.js";
import { fromLegacy } from "./clock/legacy.js";
import { foughtAsOf, holdHitJobs, landsOnClock, yardAfterAttack } from "./landOnClock.js";

/** What an attack or a raid leaves of a yard's timers, on the old fields (`docs/design/yard-clock.md` §4). */

const HOUR = 3_600;
let restore = () => {};
beforeEach(() => void (restore = setClockSwitches("attacks")));
afterEach(() => restore());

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

test("the battle was fought as of the catch-up just before the recorded start", () => {
  expect(foughtAsOf(T0 - 2, T0)).toBe(T0 - 2);
  expect(foughtAsOf(T0 - 61, T0)).toBe(T0);
  expect(foughtAsOf(T0 + 5, T0)).toBe(T0);
  expect(foughtAsOf(0, T0)).toBe(T0);
});

describe("landing", () => {
  test("a hit building keeps the time it had at the start; one that was not hit loses nothing; nothing is finished", () => {
    const row = main({ cU: 30 });
    for (const now of [T0 + 60, T0 + 600, T0 + 25 * HOUR]) {
      const landed = yardAfterAttack(row, { startedAt: T0, fought: 200, health: { "7": 5 }, now });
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

  test("a hit repair starts again from the battle's end, and never past the second something ends", () => {
    const row = main({ cU: HOUR, hp: 1_000, rE: 1 }, { "7": 1_000 });
    const long = { ...row, buildingdata: { ...(row.buildingdata as object), "8": { id: 8, t: 20, l: 1, cU: HOUR } } } as never;
    const landed = yardAfterAttack(long, { startedAt: T0, fought: 90, health: { "7": 5 }, now: T0 + 600 });
    expect(landed.savetime).toBe(T0 + 90);
    expect(landed.buildingdata["7"]).toMatchObject({ cU: HOUR, hp: 5, rE: 1 });
    expect(landed.buildingdata["8"]).toMatchObject({ cU: HOUR - 90 });

    const early = yardAfterAttack(row, { startedAt: T0, fought: 150, health: { "7": 5 }, now: T0 + 600 });
    expect(early.savetime).toBe(T0 + 99);
    expect(early.buildingdata["8"]).toMatchObject({ l: 1, cU: 1 });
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
      const landed = yardAfterAttack(row as never, { startedAt: T0, fought, health, now });
      expect(landed.savetime).toBeLessThanOrEqual(over);
      const later = now + rand.int(0, 50 * HOUR);
      const found = yardAsOf(fromLegacy({ type: row.type, ...landed }, later), later);
      const wanted = yardAsOf(afterAttack(before, { start: T0, over, health }).yard, later);
      for (const [id, one] of Object.entries(wanted.yard.buildings)) {
        const got = found.yard.buildings[id]!;
        const where = `seed ${seed}, building ${id}`;
        // A repair that was hit starts again up to the battle's length early when something else ended during it.
        const spare = before.buildings[id]!.repair && id in health && landed.savetime < over ? over - landed.savetime : 0;
        exact += spare ? 0 : 1;
        const end = (job: typeof one.job) => (job && "e" in job ? job.e : 0);
        if (spare && got.l === one.l && got.job && one.job) {
          expect(end(one.job) - end(got.job), where).toBeGreaterThanOrEqual(0);
          expect(end(one.job) - end(got.job), where).toBeLessThanOrEqual(spare);
        } else if (!spare) {
          expect({ l: got.l, fort: got.fort, job: got.job }, where).toEqual({ l: one.l, fort: one.fort, job: one.job });
          expect(Boolean(got.repair), where).toBe(Boolean(one.repair));
        }
      }
    }
    expect(exact).toBeGreaterThan(3_000);
  });
});

describe("a raid", () => {
  test("a hit building keeps the time it had as the fight began; the rest runs on; off, nothing is held", () => {
    const held = (hit: Record<string, number>) => {
      const row = { ...main({ cU: HOUR }), points: "0", storedata: {}, resources: {} };
      holdHitJobs(row, hit, T0 + 90);
      catchUpYard(row as unknown as CatchUpSave, T0 + 90);
      return row.buildingdata as Record<string, { cU?: number }>;
    };
    expect(held({ "7": 5 })["7"]!.cU).toBe(HOUR);
    expect(held({ "7": 5 })["8"]!.cU).toBe(10);
    expect(held({})["7"]!.cU).toBe(HOUR - 90);
    restore();
    restore = setClockSwitches();
    expect(held({ "7": 5 })["7"]!.cU).toBe(HOUR - 90);
  });
});
