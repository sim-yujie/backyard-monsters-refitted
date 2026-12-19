import { describe, expect, test } from "bun:test";
import type { EntityManager } from "@mikro-orm/core";

import type { GoalSave } from "../goals/goalRules.js";
import { newPass, withUse } from "./dailyPass.js";
import {
  memoryRookieStore,
  rookieEndedAt,
  rookieStartOf,
  rookieState,
  rookieStatus,
  ROOKIE_PASS,
  useRookieStore,
  type RookieSave,
} from "./rookiePass.js";
import {
  checklistRecord,
  checklistStatus,
  memoryChecklistStore,
  useChecklistStore,
  type ChecklistRecord,
} from "./starterChecklist.js";

/** The Rookie Pass's rules and the starter checklist's steps (the claim route is `controllers/yard/rookiePass.test.ts`). */

const DAY = 86_400;
/** 2030-01-01T00:00:00Z. */
const MIDNIGHT = Date.UTC(2030, 0, 1) / 1000;
const LAUNCH = MIDNIGHT - 30 * DAY;
const em = {} as EntityManager;

type TestSave = GoalSave & RookieSave;

const doneSave = (endedAt: number, extra: Record<string, unknown> = {}): TestSave =>
  ({
    createtime: endedAt - 1_000,
    onboarding: { v: 1, guide: { state: "done", endedAt }, ...extra },
    buildingdata: { "0": { id: 0, t: 14, X: 0, Y: 0, l: 1 } },
  }) as unknown as TestSave;

describe("who gets the Rookie Pass", () => {
  test("an account made after launch whose tutorial is done", () => {
    expect(rookieEndedAt(doneSave(MIDNIGHT + 5), LAUNCH)).toBe(MIDNIGHT + 5);
  });

  test("not an account made before launch, even with the tutorial done", () => {
    expect(rookieEndedAt({ ...doneSave(MIDNIGHT), createtime: LAUNCH - 1 }, LAUNCH)).toBeNull();
  });

  test("not while the tutorial is pending or running, nor a legacy (no tutorial) yard", () => {
    for (const state of ["pending", "active", "legacy"]) {
      expect(rookieEndedAt({ createtime: MIDNIGHT, onboarding: { v: 1, guide: { state, endedAt: MIDNIGHT } } }, LAUNCH)).toBeNull();
    }
    expect(rookieEndedAt({ createtime: MIDNIGHT, onboarding: null }, LAUNCH)).toBeNull();
  });

  test("a skipped guide (only possible before Skip went) counts as ended", () => {
    const save = { createtime: MIDNIGHT, onboarding: { v: 1, guide: { state: "skipped", endedAt: MIDNIGHT + 9 } } };
    expect(rookieEndedAt(save, LAUNCH)).toBe(MIDNIGHT + 9);
  });

  test("the first read after the tutorial writes the pass from 00:00 UTC of that day", async () => {
    const store = memoryRookieStore(LAUNCH);
    const previous = useRookieStore(store);
    try {
      const state = await rookieState(em, 1, doneSave(MIDNIGHT + 23 * 3_600 + 3_000), MIDNIGHT + 23 * 3_600 + 3_001);
      expect(state?.start).toBe(MIDNIGHT);
      // An account made before launch: nothing written.
      expect(await rookieState(em, 2, { ...doneSave(MIDNIGHT), createtime: LAUNCH - 1 }, MIDNIGHT + 10)).toBeNull();
      expect(store.rows.has(2)).toBe(false);
    } finally {
      useRookieStore(previous);
    }
  });
});

describe("the Rookie Pass card", () => {
  const state = newPass(ROOKIE_PASS, rookieStartOf(MIDNIGHT + 23 * 3_600 + 3_000));

  test("tutorial ends 23:50 UTC: day 1 is the 10 minutes left, the claim is ready, 10 days left", () => {
    expect(rookieStatus(state, MIDNIGHT + DAY - 600)).toMatchObject({
      startsAt: MIDNIGHT,
      endsAt: MIDNIGHT + 10 * DAY,
      daysLeft: 10,
      ready: true,
      left: 7,
      claimedToday: false,
      nextDayAt: MIDNIGHT + DAY,
    });
  });

  test("day 3 with 2 claimed: ready, 5 left, 8 days left", () => {
    const used = withUse(withUse(state, "coupon", MIDNIGHT + 100), "coupon", MIDNIGHT + DAY + 100);
    expect(rookieStatus(used, MIDNIGHT + 2 * DAY + 100)).toMatchObject({
      ready: true,
      left: 5,
      daysLeft: 8,
      claims: [MIDNIGHT + 100, MIDNIGHT + DAY + 100],
    });
  });

  test("claimed today: not ready until the reset", () => {
    const used = withUse(state, "coupon", MIDNIGHT + DAY - 60);
    expect(rookieStatus(used, MIDNIGHT + DAY - 30)).toMatchObject({ ready: false, claimedToday: true });
    expect(rookieStatus(used, MIDNIGHT + DAY)).toMatchObject({ ready: true, claimedToday: false });
  });

  test("gone after day 10, and gone once all 7 are claimed", () => {
    expect(rookieStatus(state, MIDNIGHT + 10 * DAY - 1)).not.toBeNull();
    expect(rookieStatus(state, MIDNIGHT + 10 * DAY)).toBeNull();
    let full = state;
    for (let day = 0; day < 7; day++) full = withUse(full, "coupon", MIDNIGHT + day * DAY + 5);
    expect(rookieStatus(full, MIDNIGHT + 7 * DAY + 5)).toBeNull();
  });

  test("no pass, no card", () => {
    expect(rookieStatus(null, MIDNIGHT)).toBeNull();
  });
});

describe("the starter checklist", () => {
  const record: ChecklistRecord = { endedAt: MIDNIGHT + 3_600, tribes: 1 };
  const steps = (save: TestSave, rec: ChecklistRecord = record, now = MIDNIGHT + 7_200) =>
    checklistStatus(rec, save, now)?.steps.filter((step) => step.done).map((step) => step.id) ?? null;

  test("right after the tutorial nothing is ticked (the practice camp's Legionnaire is the baseline)", () => {
    const save = doneSave(MIDNIGHT + 3_600, { counters: { tribes: { legionnaire: 1 } } });
    expect(steps(save)).toEqual([]);
  });

  test("Town Hall 2 and a Hatchery tick from the yard, in any order", () => {
    const save = {
      ...doneSave(MIDNIGHT + 3_600),
      buildingdata: { "0": { id: 0, t: 14, X: 0, Y: 0, l: 2 }, "1": { id: 1, t: 13, X: 0, Y: 0, l: 1 } },
    } as unknown as TestSave;
    expect(steps(save)).toEqual(["townHall", "hatchery"]);
  });

  test("a tribe flattened after the tutorial ticks step 3", () => {
    const save = doneSave(MIDNIGHT + 3_600, { counters: { tribes: { legionnaire: 1, kozu: 1 } } });
    expect(steps(save)).toEqual(["tribe"]);
  });

  test("the Discord tap ticks step 4", () => {
    expect(steps(doneSave(MIDNIGHT + 3_600), { ...record, discordAt: MIDNIGHT + 4_000 })).toEqual(["discord"]);
  });

  test("gone once all four are done", () => {
    const save = {
      ...doneSave(MIDNIGHT + 3_600, { counters: { tribes: { legionnaire: 2 } } }),
      buildingdata: { "0": { id: 0, t: 14, X: 0, Y: 0, l: 2 }, "1": { id: 1, t: 13, X: 0, Y: 0, l: 1 } },
    } as unknown as TestSave;
    expect(checklistStatus({ ...record, discordAt: 1 }, save, MIDNIGHT + 7_200)).toBeNull();
  });

  test("gone 10 days after the tutorial ended", () => {
    const save = doneSave(MIDNIGHT + 3_600);
    expect(checklistStatus(record, save, record.endedAt + 10 * DAY - 1)).not.toBeNull();
    expect(checklistStatus(record, save, record.endedAt + 10 * DAY)).toBeNull();
  });

  test("its row is written on the first read with the tribe total then, and only for the pass's accounts", async () => {
    const store = memoryChecklistStore();
    const previous = useChecklistStore(store);
    const previousRookie = useRookieStore(memoryRookieStore(LAUNCH));
    try {
      const save = doneSave(MIDNIGHT + 3_600, { counters: { tribes: { legionnaire: 1 } } });
      expect(await checklistRecord(em, 1, save, MIDNIGHT + 3_700)).toEqual({ endedAt: MIDNIGHT + 3_600, tribes: 1 });
      expect(await checklistRecord(em, 2, { ...save, createtime: LAUNCH - 5 }, MIDNIGHT + 3_700)).toBeNull();
    } finally {
      useChecklistStore(previous);
      useRookieStore(previousRookie);
    }
  });
});
