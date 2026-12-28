import { describe, expect, test } from "bun:test";
import { generate, moments, T0, type Row } from "../../testing/clockRows.js";
import { withClock } from "../../testing/clockSwitches.js";
import { watchedHour } from "../../testing/clockWatching.js";
import { seeded } from "../../testing/outpostIncome.js";
import { catchUpYard, type CatchUpSave } from "./catchUp.js";
import { fromLegacy, toLegacy } from "./clock/legacy.js";
import { fromStored, storedClockOf, trustedClock } from "./clock/stored.js";
import { yardNow } from "./yardNow.js";

/**
 * Step 4 (`YARD_CLOCK_STORE`) against the replay it takes over from, on
 * generated yards: the same yard, the same jobs told and the same points.
 */

const DAY = 86_400;
const saveOf = (row: Row): CatchUpSave =>
  ({ ...structuredClone(row), points: "0", resources: {}, storedata: {}, monsters: {}, mushrooms: { l: [], s: T0 } }) as never;

/** A health reading at or over full says nothing (bug #79), and `fromLegacy` drops it on the way in. */
const plain = (save: CatchUpSave) => {
  const { yard } = { yard: fromLegacy(save as never, Number(save.savetime)) };
  return toLegacy(yard, Number(save.savetime));
};

describe("the catch-up on the clock", () => {
  test("leaves, tells and pays what the old replay does, in one go or in steps", async () => {
    let finished = 0;
    for (let seed = 1; seed <= 400; seed++) {
      const rand = seeded(seed);
      const row = generate(rand);
      const steps = moments(rand, fromLegacy(row as never, T0), T0, 4).filter((at) => at < T0 + 25 * DAY);
      const old = saveOf(row);
      const clock = saveOf(row);
      for (const at of steps) {
        const [was, is] = [
          await withClock([], () => catchUpYard(old, at)),
          await withClock(["store"], () => catchUpYard(clock, at)),
        ];
        const timers = (jobs: typeof was) =>
          jobs
            .filter((job) => ["build", "upgrade", "fortify", "repair"].includes(job.kind))
            .map((job) => JSON.stringify(job))
            .sort();
        expect(timers(is), `seed ${seed} at ${at - T0}`).toEqual(timers(was));
        finished += is.length;
        expect(plain(clock), `seed ${seed} at ${at - T0}`).toEqual(plain(old));
        expect(clock.points).toBe(old.points!);
        expect(clock.flinger).toBe(old.flinger);
      }
    }
    expect(finished).toBeGreaterThan(1_000);
  });

  test("the silent comparison goes on beside it, on a copy", async () => {
    const row = saveOf(generate(seeded(7)));
    const alone = structuredClone(row);
    const at = T0 + 2 * DAY;
    await withClock(["store"], () => catchUpYard(alone, at));
    const hour = await withClock(["store"], () => watchedHour(() => catchUpYard(row, at)));
    expect(hour.failed).toBe(0);
    expect(hour.points.catchUp).toMatchObject({ compared: 1, unexplained: 0 });
    expect(plain(row)).toEqual(plain(alone));
    expect(row.points).toBe(alone.points!);
  });
});

describe("the stored clock", () => {
  test("says what the old fields say, at any moment", async () => {
    for (let seed = 1; seed <= 300; seed++) {
      const rand = seeded(seed);
      const row = generate(rand);
      const stored = trustedClock(JSON.parse(JSON.stringify(storedClockOf(row as never, T0, seed))));
      expect(stored).not.toBeNull();
      const yard = fromLegacy(row as never, T0);
      expect(fromStored(row as never, stored!)).toEqual(yard);
      for (const at of moments(rand, yard, T0, 3)) {
        const read = (store: boolean) => withClock(store ? ["store"] : [], () => yardNow({ ...(row as never as object), yardclock: stored }, at));
        const [on, off] = [await read(true), await read(false)];
        expect(on).toEqual(off);
        if (at === T0) expect(on.next).toBe(stored!.next);
      }
    }
  });

  test("is not trusted from another version, nor when it is not one", () => {
    for (const other of [null, undefined, "x", 1, {}, { v: 2, b: {} }, { v: 1 }, { v: 1, b: 3 }]) expect(trustedClock(other)).toBeNull();
  });

  test("is read only while the switch is on", async () => {
    const row = {
      type: "main",
      savetime: T0,
      buildingdata: { "1": { id: 1, t: 20, l: 1, cU: 60 } },
      buildinghealthdata: {},
      yardclock: { v: 1, w: 1, next: T0 + 500, b: { "1": { job: { k: "upgrade", e: T0 + 500 } } } },
    } as never;
    expect((await withClock([], () => yardNow(row, T0 + 100))).yard.buildings["1"]!.l).toBe(2);
    expect((await withClock(["store"], () => yardNow(row, T0 + 100))).yard.buildings["1"]!.l).toBe(1);
  });
});
