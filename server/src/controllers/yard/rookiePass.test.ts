import { afterEach, beforeEach, describe, expect, setSystemTime, test } from "bun:test";
import type { EntityManager } from "@mikro-orm/core";
import type z from "zod";

import type { User } from "../../database/models/user.model.js";
import { memoryRookieStore, useRookieStore } from "../../services/events/rookiePass.js";
import { memoryChecklistStore, useChecklistStore } from "../../services/events/starterChecklist.js";
import type { PassStore } from "../../services/events/dailyPass.js";
import type { ChecklistStore } from "../../services/events/starterChecklist.js";
import { checklistDiscordAction, rookieClaimAction } from "./rookiePass.js";
import { yardSpeedupAction } from "./speedup.js";
import { runYardAction, type YardAction, type YardAnswer } from "./yardAction.js";

/**
 * The Rookie Pass claim and the checklist's Discord tap end to end through
 * the real yard action wrapper, with the save as one in-memory row written
 * only when the transaction commits (as `eventsActions.test.ts` does) and the
 * pass in the memory store (its SQL is `services/events/rookiePass.db.test.ts`).
 */

type Row = Record<string, unknown>;

const db = { row: null as Row | null };

const em = {
  async transactional<T>(cb: (fork: unknown) => Promise<T>): Promise<T> {
    const entity = db.row && structuredClone(db.row);
    const fork = { findOne: async () => entity, flush: async () => {} };
    const result = await cb(fork);
    db.row = entity;
    return result;
  },
};

const DAY = 86_400;
/** 2030-01-01T00:00:00Z, a UTC midnight. */
const MIDNIGHT = Date.UTC(2030, 0, 1) / 1000;
const LAUNCH = MIDNIGHT - 30 * DAY;
const BASESAVEID = 7;

const userOf = (): User => ({ userid: 2, shiny_locked: false, save: { basesaveid: BASESAVEID } }) as unknown as User;

/** A main yard made after launch whose tutorial ended at `endedAt`. */
const rowOf = (endedAt: number, overrides: Row = {}): Row => ({
  basesaveid: BASESAVEID,
  userid: 2,
  type: "main",
  attackid: 0,
  attacks: [],
  createtime: endedAt - 1_800,
  savetime: endedAt,
  credits: 100,
  points: "0",
  flinger: 0,
  catapult: 0,
  resources: { r1: 0, r2: 0, r3: 0, r4: 0 },
  buildingdata: {
    "0": { id: 0, t: 14, X: 0, Y: 0, l: 1 },
    "1": { id: 1, t: 20, X: 100, Y: 100, l: 1, cU: 9000 },
  },
  buildinghealthdata: {},
  storedata: {},
  monsters: {},
  lockerdata: {},
  academy: {},
  champion: [],
  mushrooms: {},
  researchdata: {},
  outposts: [],
  onboarding: { v: 1, guide: { state: "done", startedAt: endedAt - 1_200, endedAt } },
  ...overrides,
});

const at = (seconds: number) => setSystemTime(new Date(seconds * 1000));
const call = (action: YardAction<z.ZodType, unknown>, body: unknown = {}): Promise<YardAnswer> =>
  runYardAction(em as unknown as EntityManager, userOf(), action, body);
const claim = () => call(rookieClaimAction);
const held = () => Number((db.row!.storedata as Record<string, { q?: number }>).FREESP2?.q ?? 0);
const reason = (answer: YardAnswer) => (answer.body as { reason?: string }).reason;

let previous: PassStore<"coupon">;
let previousChecklist: ChecklistStore;

beforeEach(() => {
  previous = useRookieStore(memoryRookieStore(LAUNCH));
  previousChecklist = useChecklistStore(memoryChecklistStore());
});

afterEach(() => {
  useRookieStore(previous);
  useChecklistStore(previousChecklist);
  setSystemTime();
});

describe("POST /bm/yard/events/rookie/claim", () => {
  test("right after the tutorial: one free -1 h coupon, and the pass says 6 left", async () => {
    const ended = MIDNIGHT + 10 * 3_600;
    db.row = rowOf(ended);
    at(ended + 5);

    const answer = await claim();

    expect(answer.status).toBe(200);
    expect(answer.body.report).toMatchObject({
      granted: [{ kind: "speedup", item: "SP2", count: 1, held: 1 }],
      rookiePass: { left: 6, ready: false, claimedToday: true, startsAt: MIDNIGHT, endsAt: MIDNIGHT + 10 * DAY },
    });
    expect(held()).toBe(1);
  });

  test("a second claim the same UTC day is refused and pays nothing", async () => {
    db.row = rowOf(MIDNIGHT + 3_600);
    at(MIDNIGHT + 3_700);
    await claim();

    at(MIDNIGHT + DAY - 1);
    const again = await claim();

    expect(again.status).toBe(409);
    expect(reason(again)).toBe("claimedToday");
    expect(held()).toBe(1);
  });

  test("tutorial ends 23:50 UTC: claim 1 is open at once, and day 1 is over at 00:00", async () => {
    const ended = MIDNIGHT + DAY - 600;
    db.row = rowOf(ended);
    at(ended + 60);
    expect((await claim()).status).toBe(200);

    // 00:00 is day 2: a new claim, not a second day-1 claim.
    at(MIDNIGHT + DAY);
    const day2 = await claim();
    expect(day2.status).toBe(200);
    expect(held()).toBe(2);
  });

  test("tutorial ends 23:50 UTC and day 1 is missed: at 00:00 only one claim is open", async () => {
    const ended = MIDNIGHT + DAY - 600;
    db.row = rowOf(ended);
    at(MIDNIGHT + DAY + 60);

    expect((await claim()).status).toBe(200);
    expect(reason(await claim())).toBe("claimedToday");
    expect(held()).toBe(1);
  });

  test("7 claims in all, on any 7 of the 10 days; the 7th ends the pass", async () => {
    db.row = rowOf(MIDNIGHT + 60);
    for (const day of [0, 1, 3, 4, 6, 8, 9]) {
      at(MIDNIGHT + day * DAY + 120);
      const answer = await claim();
      expect(answer.status).toBe(200);
    }
    expect(held()).toBe(7);
    expect((await claim()).status).toBe(409);
  });

  test("the 7th claim's report has no pass (the card goes away)", async () => {
    db.row = rowOf(MIDNIGHT + 60);
    let last: YardAnswer | null = null;
    for (let day = 0; day < 7; day++) {
      at(MIDNIGHT + day * DAY + 120);
      last = await claim();
    }
    expect((last!.body.report as { rookiePass: unknown }).rookiePass).toBeNull();
  });

  test("after day 10 nothing is claimed, and coupons held stay", async () => {
    db.row = rowOf(MIDNIGHT + 60);
    at(MIDNIGHT + 120);
    await claim();

    at(MIDNIGHT + 10 * DAY);
    const late = await claim();

    expect(reason(late)).toBe("noRookiePass");
    expect(held()).toBe(1);
  });

  test("an account made before launch never gets the pass", async () => {
    db.row = rowOf(MIDNIGHT + 60, { createtime: LAUNCH - 1 });
    at(MIDNIGHT + 120);

    const answer = await claim();

    expect(reason(answer)).toBe("noRookiePass");
    expect(held()).toBe(0);
  });

  test("no pass while the tutorial runs, nor for a legacy (no tutorial) yard", async () => {
    db.row = rowOf(MIDNIGHT + 60, { onboarding: { v: 1, guide: { state: "active", step: "build-sniper" } } });
    at(MIDNIGHT + 120);
    expect(reason(await claim())).toBe("noRookiePass");

    db.row = rowOf(MIDNIGHT + 60, { onboarding: null });
    expect(reason(await claim())).toBe("noRookiePass");
  });

  test("the coupon a claim gave is spent on a building's build timer before any Shiny", async () => {
    db.row = rowOf(MIDNIGHT + 60);
    at(MIDNIGHT + 120);
    await claim();

    const answer = await call(yardSpeedupAction, { id: 1, item: "SP2" });

    expect(answer.status).toBe(200);
    expect(answer.body.report).toMatchObject({ free: true, freeLeft: 0 });
    expect(held()).toBe(0);
    expect(db.row!.credits).toBe(100);
  });
});

describe("POST /bm/yard/events/checklist/discord", () => {
  test("ticks the Discord step; the other three stay open", async () => {
    db.row = rowOf(MIDNIGHT + 60);
    at(MIDNIGHT + 120);

    const answer = await call(checklistDiscordAction);

    expect(answer.status).toBe(200);
    expect(answer.body.report).toEqual({
      starterChecklist: {
        endsAt: MIDNIGHT + 60 + 10 * DAY,
        steps: [
          { id: "townHall", done: false },
          { id: "hatchery", done: false },
          { id: "tribe", done: false },
          { id: "discord", done: true },
        ],
      },
    });
  });

  test("a player the list is not for gets null", async () => {
    db.row = rowOf(MIDNIGHT + 60, { createtime: LAUNCH - 1 });
    at(MIDNIGHT + 120);

    const answer = await call(checklistDiscordAction);

    expect(answer.body.report).toEqual({ starterChecklist: null });
  });
});
