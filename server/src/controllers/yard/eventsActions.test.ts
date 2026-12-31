import { afterEach, beforeEach, describe, expect, setSystemTime, test } from "bun:test";
import type { EntityManager } from "@mikro-orm/core";
import type z from "zod";

import type { User } from "../../database/models/user.model.js";
import { KRALLEN_HUNT_GOALS, krallenHunt, tierNeed, withEventCoins, type EventDefinition } from "../../game-data/events/events.js";
import { monsterMadnessRun } from "../../game-data/events/monsterMadness.js";
import { memoryRookieStore, useRookieStore } from "../../services/events/rookiePass.js";
import { memoryProgressStore } from "../../services/events/progressStore.js";
import { krallenAuraOn } from "../../services/events/krallenReward.js";
import { memoryCoinStore, useCoinStore, type EventCoinStore } from "../../services/events/eventCoins.js";
import { memoryClearStore, useClearStore, type EventClearStore } from "../../services/events/eventClears.js";
import { BLACK_SPURTZ_TYPE, GOLD_SPURTZ_TYPE, SPURTZ_TYPE } from "../../config/SpurtzConfig.js";
import { clearPickAction } from "./clearPick.js";
import { DEFAULT_WEEKEND_SETTINGS, type WeekendSettings } from "../../game-data/events/weekendEvents.js";
import { setWeekendSettings, weekendSettings } from "../../services/events/weekendSettings.js";
import { yardChampionCrystalAction } from "./champion.js";
import { eventsActions } from "./eventsActions.js";
import { yardSpeedupAction } from "./speedup.js";
import { yardUpgradeAction } from "./upgrade.js";
import { weekendCheckinAction } from "./weekendCheckin.js";
import { runYardAction, type YardAction, type YardAnswer } from "./yardAction.js";

/**
 * The event claims end to end through the real yard action wrapper, with the
 * save replaced by one in-memory row written only when the transaction
 * commits (as `shinyRoutes.test.ts` does) and the progress table by the
 * in-memory store, which keeps the SQL store's rules
 * (`services/events/progressStore.ts`; the SQL itself is
 * `progressStore.db.test.ts`).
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

const BASESAVEID = 7;
const userOf = (overrides: Partial<User> = {}): User =>
  ({ userid: 2, shiny_locked: false, save: { basesaveid: BASESAVEID }, ...overrides }) as unknown as User;

const rowOf = (overrides: Row = {}): Row => ({
  basesaveid: BASESAVEID,
  userid: 2,
  type: "main",
  attackid: 0,
  attacks: [],
  savetime: Math.floor(Date.now() / 1000),
  credits: 100,
  points: "0",
  flinger: 0,
  catapult: 0,
  resources: { r1: 0, r2: 0, r3: 0, r4: 0 },
  buildingdata: {
    "0": { id: 0, t: 14, X: 0, Y: 0, l: 3 },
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
  ...overrides,
});

const DAY = 86_400;
/** 2030-01-01T00:00:00Z, a UTC midnight. */
const START = Date.UTC(2030, 0, 1) / 1000;

const TEST_EVENT: EventDefinition = {
  id: "test-event",
  title: "Test",
  text: "A test event.",
  kind: "test",
  startsAt: new Date(START * 1000).toISOString(),
  endsAt: new Date((START + 14 * DAY) * 1000).toISOString(),
  calendar: [
    { rewards: [{ kind: "resources", amounts: { r1: 1_000, r2: 500 } }] },
    { rewards: [{ kind: "shiny", amount: 10 }] },
    { rewards: [{ kind: "speedup", item: "SP2", count: 2 }] },
    { rewards: [{ kind: "decoration", type: 111, count: 1 }] },
    { rewards: [{ kind: "shopItem", item: "BST" }] },
  ],
  ladder: {
    label: "Things found",
    tiers: [
      { need: 3, rewards: [{ kind: "shiny", amount: 5 }] },
      { need: 10, rewards: [{ kind: "decoration", type: 110, count: 1 }] },
    ],
  },
};

let store = memoryProgressStore();
let actions = eventsActions(store, [TEST_EVENT]);

const at = (seconds: number) => setSystemTime(new Date(seconds * 1000));

const call = (action: YardAction<z.ZodType, unknown>, body: unknown, user: User = userOf()): Promise<YardAnswer> =>
  runYardAction(em as unknown as EntityManager, user, action, body);
const claim = () => call(actions.calendarClaim, { event: "test-event" });

beforeEach(() => {
  store = memoryProgressStore();
  actions = eventsActions(store, [TEST_EVENT]);
  at(START + 10 * 3600);
  db.row = rowOf();
});

afterEach(() => {
  setSystemTime();
});

describe("POST /bm/yard/events/calendar/claim", () => {
  test("day 1 pays its resources and says when day 2 opens", async () => {
    const answer = await claim();

    expect(answer.status).toBe(200);
    expect(answer.body.report).toMatchObject({
      event: "test-event",
      day: 1,
      nextAt: START + DAY,
      granted: [{ kind: "resources", credited: { r1: 1_000, r2: 500, r3: 0, r4: 0 } }],
    });
    expect(db.row!.resources).toMatchObject({ r1: 1_000, r2: 500 });
  });

  test("only once per UTC day: a second claim the same day is refused and pays nothing", async () => {
    await claim();
    const before = structuredClone(db.row);
    at(START + DAY - 1);
    const again = await claim();

    expect(again).toMatchObject({ status: 409, body: { reason: "claimedToday", nextAt: START + DAY } });
    expect(db.row).toEqual(before);
  });

  test("two claims at once (a double click, two tabs) pay once", async () => {
    const answers = await Promise.all([claim(), claim()]);

    expect(answers.map((one) => one.status).sort()).toEqual([200, 409]);
    expect(db.row!.resources).toMatchObject({ r1: 1_000, r2: 500 });
    expect(store.rows.get("2:test-event")).toMatchObject({ calendarDays: 1 });
  });

  test("the next day pays the next day number, and a missed day is not lost", async () => {
    await claim();
    at(START + 3 * DAY + 5);
    const answer = await claim();

    expect(answer.body.report).toMatchObject({ day: 2, granted: [{ kind: "shiny", amount: 10 }] });
    expect(db.row!.credits).toBe(110);
  });

  test("Shiny lands on a Shiny-locked account too", async () => {
    await claim();
    at(START + DAY);
    const answer = await call(actions.calendarClaim, { event: "test-event" }, userOf({ shiny_locked: true }));

    expect(answer.status).toBe(200);
    expect(db.row!.credits).toBe(110);
  });

  test("free speed-ups, a decoration and Sharper Tools land in the yard", async () => {
    for (let day = 0; day < 5; day += 1) {
      at(START + day * DAY + 60);
      expect((await claim()).status).toBe(200);
    }
    const storedata = db.row!.storedata as Row;
    expect(storedata.FREESP2).toEqual({ q: 2 });
    expect((db.row!.researchdata as Row).b111).toBe(1);
    expect(storedata.BST).toEqual({ q: 1, s: START + 4 * DAY + 60, e: START + 4 * DAY + 60 + 7 * DAY });
  });

  test("after the last day the calendar is done", async () => {
    for (let day = 0; day < 5; day += 1) {
      at(START + day * DAY + 60);
      await claim();
    }
    at(START + 6 * DAY);
    expect(await claim()).toMatchObject({ status: 409, body: { reason: "calendarDone" } });
  });

  test("outside the event's window the claim is refused", async () => {
    at(START - 1);
    expect(await claim()).toMatchObject({ status: 409, body: { reason: "eventNotActive", startsAt: START } });
    at(START + 14 * DAY);
    expect(await claim()).toMatchObject({ status: 409, body: { reason: "eventNotActive" } });
    expect(store.rows.size).toBe(0);
  });

  test("an unknown event is a 400", async () => {
    const answer = await call(actions.calendarClaim, { event: "nope" });
    expect(answer).toMatchObject({ status: 400, body: { reason: "unknownEvent" } });
  });

  test("resources are clamped to the storage cap, and the report says so", async () => {
    db.row = rowOf({ resources: { r1: 9_500, r2: 0, r3: 0, r4: 0 } });
    const answer = await claim();

    expect(answer.body.report).toMatchObject({
      granted: [{ kind: "resources", credited: { r1: 500, r2: 500 }, overflow: { r1: 500, r2: 0 } }],
    });
    expect(db.row!.resources).toMatchObject({ r1: 10_000, r2: 500 });
  });
});

describe("POST /bm/yard/events/ladder/claim", () => {
  test("a tier is locked until the counter reaches it, then pays once", async () => {
    const tier = () => call(actions.ladderClaim, { event: "test-event", tier: 0 });
    expect(await tier()).toMatchObject({ status: 409, body: { reason: "tierLocked", have: 0, need: 3 } });

    await store.addToCounter(null as never, 2, "test-event", 3);
    expect((await tier()).body.report).toMatchObject({ tier: 0, granted: [{ kind: "shiny", amount: 5 }] });
    expect(db.row!.credits).toBe(105);
    expect(await tier()).toMatchObject({ status: 409, body: { reason: "tierClaimed" } });
  });

  test("an unknown tier is a 400", async () => {
    const answer = await call(actions.ladderClaim, { event: "test-event", tier: 5 });
    expect(answer).toMatchObject({ status: 400, body: { reason: "unknownTier" } });
  });
});

describe("POST /bm/yard/speedup with free speed-ups", () => {
  test("a kept SP2 is spent before Shiny", async () => {
    db.row = rowOf({ storedata: { FREESP2: { q: 2 } } });
    const answer = await call(yardSpeedupAction, { id: 1, item: "SP2" });

    expect(answer.body.report).toMatchObject({ item: "SP2", credits: 0, free: true, freeLeft: 1 });
    expect(db.row!.credits).toBe(100);
    expect((db.row!.storedata as Row).FREESP2).toEqual({ q: 1 });
    expect((db.row!.buildingdata as Record<string, Row>)["1"]!.cU).toBeLessThanOrEqual(9000 - 3600);
  });

  /** The yard with the cannon's upgrade `seconds` from done. */
  const upgradingFor = (seconds: number, storedata: Row): Row => {
    const row = rowOf({ storedata });
    (row.buildingdata as Record<string, Row>)["1"]!.cU = seconds;
    return row;
  };

  test("a kept SP2 finishes a job with under an hour left; the rest is lost, one item spent (patch 6.3)", async () => {
    db.row = upgradingFor(1500, { FREESP2: { q: 2 } });
    const answer = await call(yardSpeedupAction, { id: 1, item: "SP2" });

    expect(answer.status).toBe(200);
    expect(answer.body.report).toMatchObject({
      item: "SP2",
      credits: 0,
      free: true,
      freeLeft: 1,
      remaining: 0,
      finished: { kind: "upgrade", detail: { level: 2 } },
    });
    expect((answer.body.report as Row).unused).toBeGreaterThan(2000);
    expect(db.row!.credits).toBe(100);
    expect((db.row!.storedata as Row).FREESP2).toEqual({ q: 1 });
    const cannon = (db.row!.buildingdata as Record<string, Row>)["1"]!;
    expect(cannon.l).toBe(2);
    expect(cannon.cU).toBeUndefined();
  });

  test("a kept SP3 on an hour left finishes it too", async () => {
    db.row = upgradingFor(3600, { FREESP3: { q: 1 } });
    const answer = await call(yardSpeedupAction, { id: 1, item: "SP3" });

    expect(answer.body.report).toMatchObject({ item: "SP3", credits: 0, freeLeft: 0, remaining: 0 });
    expect((db.row!.storedata as Row).FREESP3).toEqual({ q: 0 });
    expect((db.row!.buildingdata as Record<string, Row>)["1"]!.l).toBe(2);
  });

  test("with none kept, a bought SP2 under an hour is still refused and nothing changes", async () => {
    db.row = upgradingFor(1500, {});
    const answer = await call(yardSpeedupAction, { id: 1, item: "SP2" });

    expect(answer).toMatchObject({ status: 409, body: { reason: "itemRefused" } });
    expect(db.row!.credits).toBe(100);
    expect((db.row!.buildingdata as Record<string, Row>)["1"]!.l).toBe(1);
  });

  test("a kept SP2 with five minutes or less left is refused and kept", async () => {
    db.row = upgradingFor(200, { FREESP2: { q: 1 } });
    const answer = await call(yardSpeedupAction, { id: 1, item: "SP2" });

    expect(answer).toMatchObject({ status: 409, body: { reason: "itemRefused" } });
    expect((db.row!.storedata as Row).FREESP2).toEqual({ q: 1 });
  });

  test("with none kept, SP3 costs its Shiny; a Flash-era SP3 count is not a free one", async () => {
    db.row = rowOf({ storedata: { SP3: { q: 4 } } });
    const answer = await call(yardSpeedupAction, { id: 1, item: "SP3" });

    expect(answer.body.report).toMatchObject({ item: "SP3", credits: 40 });
    expect(db.row!.credits).toBe(60);
  });
});

describe("the Krallen Hunt's reward through the ladder claim", () => {
  const JANUARY = krallenHunt(2030, 1);
  const FEBRUARY = krallenHunt(2030, 2);
  const JAN_START = Date.UTC(2030, 0, 15) / 1000;
  const JAN_END = Date.UTC(2030, 1, 1) / 1000;
  const FEB_START = Date.UTC(2030, 1, 15) / 1000;

  /** A feed time still ahead, so the yard's catch-up starves nobody. */
  const FED = JAN_START + 20 * DAY;
  const krallenOf = () => (db.row!.champion as Row[]).find((one) => one.t === 5);
  /** Loot enough for any level's goal. */
  const win = (event: EventDefinition) => store.addToCounter(em as never, 2, event.id, KRALLEN_HUNT_GOALS.at(-1)!);
  const claimHunt = (event: EventDefinition) => call(actions.ladderClaim, { event: event.id, tier: 0 });

  beforeEach(() => {
    actions = eventsActions(store, [JANUARY, FEBRUARY]);
    at(JAN_START + 3 * DAY);
  });

  test("short of the goal the claim is refused and pays nothing", async () => {
    await store.addToCounter(em as never, 2, JANUARY.id, 60_000_000 - 1);
    expect(await claimHunt(JANUARY)).toMatchObject({
      status: 409,
      body: { reason: "tierLocked", have: 60_000_000 - 1, need: 60_000_000 },
    });
    expect(krallenOf()).toBeUndefined();
  });

  test("the goal follows her level at the claim: a level 2 Krallen needs 150 million", async () => {
    const second = { t: 5, hp: 52_000, l: 2, ft: FED, fd: 0, fb: 0, pl: 0, status: 0 };
    db.row = rowOf({ champion: [second] });
    await store.addToCounter(em as never, 2, JANUARY.id, 150_000_000 - 1);
    expect(await claimHunt(JANUARY)).toMatchObject({
      status: 409,
      body: { reason: "tierLocked", have: 150_000_000 - 1, need: 150_000_000 },
    });
    expect(krallenOf()).toMatchObject({ l: 2 });

    await store.addToCounter(em as never, 2, JANUARY.id, 1);
    const answer = await claimHunt(JANUARY);
    expect(answer.body.report).toMatchObject({ granted: [{ kind: "krallen", level: 3, raised: true }] });
    expect(krallenOf()).toMatchObject({ l: 3 });
  });

  test("the first win is a level 1 Krallen beside the cage, full health and fed; a second claim is refused", async () => {
    await win(JANUARY);
    const answer = await claimHunt(JANUARY);

    expect(answer.status).toBe(200);
    expect(answer.body.report).toMatchObject({ granted: [{ kind: "krallen", level: 1, raised: true }] });
    expect(krallenOf()).toEqual({ t: 5, hp: 50_000, l: 1, ft: JAN_START + 3 * DAY + 82_800, fd: 0, fb: 0, pl: 0, status: 0 });
    expect(await claimHunt(JANUARY)).toMatchObject({ status: 409, body: { reason: "tierClaimed" } });
    expect(krallenOf()).toMatchObject({ l: 1 });
  });

  test("each later month's win is one level more", async () => {
    await win(JANUARY);
    await claimHunt(JANUARY);
    at(FEB_START + DAY);
    await win(FEBRUARY);
    const answer = await claimHunt(FEBRUARY);

    expect(answer.body.report).toMatchObject({ granted: [{ kind: "krallen", level: 2, raised: true }] });
    expect(krallenOf()).toMatchObject({ l: 2, hp: 52_000, fd: 0 });
  });

  test("at level 5 a win pays nothing more, and she stays as she is", async () => {
    const top = { t: 5, hp: 40_000, l: 5, ft: FED, fd: 4, fb: 0, pl: 2, status: 0, nm: "Kral" };
    db.row = rowOf({ champion: [top] });
    await win(JANUARY);
    const answer = await claimHunt(JANUARY);

    expect(answer.status).toBe(200);
    expect(answer.body.report).toMatchObject({ granted: [{ kind: "krallen", level: 5, raised: false }] });
    expect(krallenOf()).toEqual(top);
  });

  test("an old save's Krallen (the Flash client's string list) counts as hers and goes up a level", async () => {
    const gorgo = { t: 1, hp: 4000, l: 3, ft: FED, fd: 1, fb: 0, pl: 0, status: 0 };
    const old = { t: 5, hp: 100, l: 3, ft: FED, fd: 2, fb: 0, pl: 2, status: 0, nm: "Old" };
    db.row = rowOf({ champion: JSON.stringify([gorgo, old]) });
    await win(JANUARY);
    await claimHunt(JANUARY);

    expect(db.row!.champion).toEqual([gorgo, { ...old, l: 4, hp: 58_000, fd: 0, ft: JAN_START + 3 * DAY + 82_800 }]);
  });

  test("a frozen Krallen goes up a level and stays frozen, her feed clock stopped", async () => {
    const frozen = { t: 5, hp: 54_000, l: 3, ft: 5_000, fd: 0, fb: 0, pl: 0, status: 1 };
    db.row = rowOf({ champion: [frozen] });
    await win(JANUARY);
    await claimHunt(JANUARY);

    expect(krallenOf()).toEqual({ ...frozen, l: 4, hp: 58_000 });
  });

  test("a goal reached in time can be claimed for 7 days after the month, not after", async () => {
    await win(JANUARY);
    at(JAN_END + 7 * DAY - 1);
    expect((await claimHunt(JANUARY)).status).toBe(200);

    db.row = rowOf();
    store = memoryProgressStore();
    actions = eventsActions(store, [JANUARY, FEBRUARY]);
    await win(JANUARY);
    at(JAN_END + 7 * DAY);
    expect(await claimHunt(JANUARY)).toMatchObject({ status: 409, body: { reason: "eventNotActive" } });
    expect(krallenOf()).toBeUndefined();
  });
});

/** The hunt's 3x mark: Krallen's loot aura (owner, 13 Nov 2026). */
describe("the Krallen Hunt's 3x mark through the ladder claim", () => {
  const JANUARY = krallenHunt(2030, 1);
  const JAN_START = Date.UTC(2030, 0, 15) / 1000;
  /** The end of February's hunt: January's aura runs to it. */
  const MARCH_1 = Date.UTC(2030, 2, 1) / 1000;
  const FED = JAN_START + 20 * DAY;
  const krallenOf = () => (db.row!.champion as Row[]).find((one) => one.t === 5);
  const krallenAt = (l: number, extra: Row = {}) => ({ t: 5, hp: 50_000, l, ft: FED, fd: 0, fb: 0, pl: 0, status: 0, ...extra });
  const loot = (amount: number) => store.addToCounter(em as never, 2, JANUARY.id, amount);
  const claimTier = (tier: number) => call(actions.ladderClaim, { event: JANUARY.id, tier });

  beforeEach(() => {
    actions = eventsActions(store, [JANUARY]);
    at(JAN_START + 3 * DAY);
  });

  test("needs 3x her goal: a level 3 Krallen's 750 million, then her aura until the end of next month's hunt", async () => {
    db.row = rowOf({ champion: [krallenAt(3)] });
    await loot(750_000_000 - 1);
    expect(await claimTier(1)).toMatchObject({
      status: 409,
      body: { reason: "tierLocked", have: 750_000_000 - 1, need: 750_000_000 },
    });
    expect(krallenOf()!.la).toBeUndefined();

    await loot(1);
    const answer = await claimTier(1);
    expect(answer.status).toBe(200);
    expect(answer.body.report).toMatchObject({ granted: [{ kind: "krallenAura", until: MARCH_1, level: 3, hasKrallen: true }] });
    expect(krallenOf()).toEqual({ ...krallenAt(3), la: MARCH_1 });
    expect(await claimTier(1)).toMatchObject({ status: 409, body: { reason: "tierClaimed" } });
  });

  test("the 3x stays 3x the goal she began the hunt with after the first mark raised her", async () => {
    db.row = rowOf({ champion: [krallenAt(2)] });
    await loot(450_000_000);
    expect((await claimTier(0)).body.report).toMatchObject({ granted: [{ kind: "krallen", level: 3, raised: true }] });
    // Level 3 now, but the hunt began at level 2: 450 million, not 750.
    const answer = await claimTier(1);
    expect(answer.status).toBe(200);
    expect(krallenOf()).toMatchObject({ l: 3, la: MARCH_1 });
  });

  test("short of 3x the start goal after the raise, the claim names that goal", async () => {
    db.row = rowOf({ champion: [krallenAt(2)] });
    await loot(450_000_000 - 1);
    await claimTier(0);
    expect(await claimTier(1)).toMatchObject({ status: 409, body: { reason: "tierLocked", need: 450_000_000 } });
  });

  test("a level 5 Krallen claims her aura at 900 million; her level is untouched", async () => {
    db.row = rowOf({ champion: [krallenAt(5, { nm: "Kral" })] });
    await loot(900_000_000);
    const answer = await claimTier(1);
    expect(answer.body.report).toMatchObject({ granted: [{ kind: "krallenAura", level: 5, hasKrallen: true }] });
    expect(krallenOf()).toEqual({ ...krallenAt(5, { nm: "Kral" }), la: MARCH_1 });
  });

  test("a level 1 or 2 Krallen claims it and fights with it (levels 1-2 added 15 Nov 2026)", async () => {
    db.row = rowOf({ champion: [krallenAt(1)] });
    await loot(270_000_000);
    const answer = await claimTier(1);
    expect(answer.body.report).toMatchObject({ granted: [{ kind: "krallenAura", level: 1, hasKrallen: true }] });
    expect(krallenOf()).toMatchObject({ l: 1, la: MARCH_1 });
    expect(krallenAuraOn(db.row!.champion, JAN_START + 4 * DAY)).toBe(true);
  });

  test("without a Krallen the 3x mark is refused and stays to claim once she is won", async () => {
    await loot(180_000_000);
    expect(await claimTier(1)).toMatchObject({ status: 409, body: { reason: "needsKrallen" } });
    expect((await claimTier(0)).status).toBe(200);
    // 3x the goal she was won with (60 million), not her new level 1's 90.
    const answer = await claimTier(1);
    expect(answer.status).toBe(200);
    expect(answer.body.report).toMatchObject({ granted: [{ kind: "krallenAura", until: MARCH_1, level: 1, hasKrallen: true }] });
    expect(krallenOf()).toMatchObject({ l: 1, la: MARCH_1 });
    // Her new level 1 fights with it (owner, 15 Nov 2026).
    expect(krallenAuraOn(db.row!.champion, JAN_START + 4 * DAY)).toBe(true);
  });

  test("a later aura end never shortens one she already has", async () => {
    const later = MARCH_1 + 30 * DAY;
    db.row = rowOf({ champion: [krallenAt(4, { la: later })] });
    await loot(900_000_000);
    const answer = await claimTier(1);
    expect(answer.body.report).toMatchObject({ granted: [{ kind: "krallenAura", until: later }] });
    expect(krallenOf()!.la).toBe(later);
  });
});

/**
 * Event coins as a calendar and ladder reward (beta 7 grill item 29): paid
 * into the coin store in the claim's transaction, the new balance and the
 * payment in the answer, the yard's Shiny untouched.
 */
describe("event coins through the claims", () => {
  // A big event: its `coins` field pays 15 a calendar day and 40 for the ladder's tier.
  const COIN_EVENT: EventDefinition = withEventCoins({
    ...TEST_EVENT,
    id: "coin-event",
    calendar: [{ rewards: [{ kind: "shiny", amount: 1 }] }, { rewards: [{ kind: "shiny", amount: 1 }] }],
    ladder: { label: "Things", tiers: [{ need: 0, rewards: [] }] },
    coins: { perCalendarDay: 15, milestones: [40] },
  });
  let coins: ReturnType<typeof memoryCoinStore>;
  let previous: EventCoinStore;

  beforeEach(() => {
    coins = memoryCoinStore();
    previous = useCoinStore(coins);
    actions = eventsActions(store, [COIN_EVENT]);
  });

  afterEach(() => {
    useCoinStore(previous);
  });

  test("a calendar day pays its 15 coins and says the new balance", async () => {
    const answer = await call(actions.calendarClaim, { event: "coin-event" });
    expect(answer.status).toBe(200);
    expect(answer.body.report).toMatchObject({ granted: [{ kind: "shiny", amount: 1 }, { kind: "eventCoins", amount: 15 }] });
    expect(answer.body.eventcoins).toBe(15);
    expect(answer.body.coinsGained).toEqual([{ amount: 15, reason: "calendar" }]);
    expect(coins.balances.get(2)).toBe(15);
    expect(db.row!.credits).toBe(101);

    // Refused the same day: nothing more.
    expect((await call(actions.calendarClaim, { event: "coin-event" })).status).toBe(409);
    expect(coins.balances.get(2)).toBe(15);
  });

  test("a ladder tier pays its coins once", async () => {
    await store.addToCounter(em as unknown as EntityManager, 2, "coin-event", 1);
    const answer = await call(actions.ladderClaim, { event: "coin-event", tier: 0 });
    expect(answer.status).toBe(200);
    expect(answer.body.eventcoins).toBe(40);
    expect(coins.log).toEqual([{ userid: 2, amount: 40, reason: "ladder", awardKey: null }]);
    expect((await call(actions.ladderClaim, { event: "coin-event", tier: 0 })).status).toBe(409);
    expect(coins.balances.get(2)).toBe(40);
  });

  test("an answer with no coin change carries no purse", async () => {
    actions = eventsActions(store, [TEST_EVENT]);
    const answer = await claim();
    expect(answer.body.eventcoins).toBeUndefined();
    expect(answer.body.coinsGained).toBeUndefined();
  });
});

describe("Monster Madness: a clear's crystal, spent on a champion (owner, 27 Nov 2026)", () => {
  const RUN = monsterMadnessRun(START);
  const madness = () => eventsActions(store, [RUN]);
  const claimClear = () => call(madness().ladderClaim, { event: RUN.id, tier: 0 });
  let clears = memoryClearStore();
  let clearsBefore: EventClearStore;
  beforeEach(() => {
    clears = memoryClearStore();
    clearsBefore = useClearStore(clears);
  });
  afterEach(() => {
    useClearStore(clearsBefore);
  });
  const spend = (type: number) => call(yardChampionCrystalAction, { type });
  const korath = { t: 4, hp: 28_000, l: 5, ft: START + DAY, fd: 0, fb: 0, pl: 0, status: 0 };
  const gorgo = { t: 1, hp: 40_000, l: 6, ft: START + DAY, fd: 0, fb: 0, pl: 1, status: 0 };
  const frozenDrull = { t: 2, hp: 12_000, l: 3, ft: START + DAY, fd: 0, fb: 0, pl: 1, status: 1 };
  /** A yard with a Champion Cage: only one can spend a crystal (owner, 29 Nov 2026). */
  const CAGED = {
    buildingdata: { "0": { id: 0, t: 14, X: 0, Y: 0, l: 3 }, "9": { id: 9, t: 114, X: 200, Y: 0, l: 1 } },
  };

  test("a Claim of the goal records the run's clear, its prize waiting for the pick, once a run", async () => {
    {
      db.row = rowOf({ champion: [gorgo], rewards: {} });
      expect(await claimClear()).toMatchObject({ status: 409, body: { reason: "tierLocked", need: 100_000_000 } });
      await store.addTakeover({} as never, 2, RUN.id, "900", 100_000_000);
      const answer = await claimClear();
      expect(answer.status).toBe(200);
      expect(answer.body.report).toMatchObject({ granted: [{ kind: "eventClear" }] });
      // No fixed crystal any more (owner, 30 Nov 2026): the pick pays it, or the cannon.
      expect(db.row!.rewards).toEqual({});
      expect((await clears.read({} as never, 2)).waiting).toEqual([
        { run: RUN.id, event: "monster-madness", clearedAt: expect.any(Number), pick: null },
      ]);
      expect(await claimClear()).toMatchObject({ status: 409, body: { reason: "tierClaimed" } });
      expect((await clears.read({} as never, 2)).total).toBe(1);
    }
  });

  test("a crystal unlocks the next ability: Gorgo lifted in the yard, frozen Drull too", async () => {
    db.row = rowOf({ ...CAGED, champion: [gorgo, frozenDrull], rewards: { mmCrystals: { id: "mmCrystals", value: 3 } } });
    const first = await spend(1);
    expect(first.status).toBe(200);
    expect(first.body.report).toMatchObject({ type: 1, abilities: 1, crystals: 2, hasChampion: true });
    expect(db.row!.champion).toEqual([{ ...gorgo, pl: 2 }, frozenDrull]);
    await spend(1);
    expect(db.row!.champion).toEqual([{ ...gorgo, pl: 3 }, frozenDrull]);
    await spend(2);
    expect(db.row!.champion).toEqual([{ ...gorgo, pl: 3 }, { ...frozenDrull, pl: 2 }]);
    expect(db.row!.rewards).toEqual({
      mmCrystals: { id: "mmCrystals", value: 0 },
      championAbilities: { id: "championAbilities", value: { "1": 2, "2": 1, "3": 0, "4": 0, "7": 0 } },
    });
    expect(await spend(1)).toMatchObject({ status: 409, body: { reason: "noCrystal" } });
  });

  test("a yard with no Champion Cage cannot spend: a plain 409, the crystals stay banked", async () => {
    db.row = rowOf({ champion: [gorgo], rewards: { mmCrystals: { id: "mmCrystals", value: 2 } } });
    expect(await spend(1)).toMatchObject({
      status: 409,
      body: { reason: "noCage", error: "Build a Champion Cage to spend crystals." },
    });
    expect(db.row!.rewards).toEqual({ mmCrystals: { id: "mmCrystals", value: 2 } });
    expect(db.row!.champion).toEqual([gorgo]);
  });

  test("never Krallen, never a fourth ability", async () => {
    const fomor = { t: 3, hp: 20_000, l: 5, ft: START + DAY, fd: 0, fb: 0, pl: 1, status: 0 };
    db.row = rowOf({ ...CAGED, champion: [fomor], rewards: { mmCrystals: { id: "mmCrystals", value: 5 } } });
    expect(await spend(5)).toMatchObject({ status: 409, body: { reason: "notCrystalChampion" } });
    for (let i = 0; i < 3; i += 1) expect((await spend(3)).status).toBe(200);
    expect(await spend(3)).toMatchObject({ status: 409, body: { reason: "allAbilities" } });
    expect(db.row!.rewards).toMatchObject({ mmCrystals: { value: 2 } });
  });

  test("Korath's crystals are his Flash powers, for a Korath the player owns", async () => {
    db.row = rowOf({ ...CAGED, champion: [korath], rewards: { mmCrystals: { id: "mmCrystals", value: 2 } } });
    expect((await spend(4)).body.report).toMatchObject({ type: 4, abilities: 1, hasChampion: true });
    expect(db.row!.champion).toEqual([{ ...korath, pl: 1 }]);
    // Kept with the others' counts (owner, 1 Dec 2026: crystals are the only
    // way to an ability); the old Monster Madness `korathPower` is not written.
    expect(db.row!.rewards).toMatchObject({ championAbilities: { value: { "4": 1 } } });
    expect(db.row!.rewards).not.toHaveProperty("korathPower");

    // A beta 9 Monster Madness power in the save counts for nothing: the first
    // crystal still unlocks Burn, his first.
    db.row = rowOf({
      ...CAGED,
      champion: [korath],
      rewards: { mmCrystals: { id: "mmCrystals", value: 1 }, korathPower: { id: "korathPower", value: 3 } },
    });
    expect((await spend(4)).body.report).toMatchObject({ type: 4, abilities: 1 });
    expect(db.row!.rewards).toMatchObject({ korathPower: { id: "korathPower", value: 3 } });

    // None for a champion not owned (owner, 29 Nov 2026): the crystal stays banked.
    db.row = rowOf({ ...CAGED, champion: [], rewards: { mmCrystals: { id: "mmCrystals", value: 1 } } });
    expect(await spend(4)).toMatchObject({ status: 409, body: { reason: "notOwned" } });
    expect(db.row!.rewards).toEqual({ mmCrystals: { id: "mmCrystals", value: 1 } });
  });

  test("claims stay open for 7 days after the run, then close", async () => {
    db.row = rowOf({ rewards: {} });
    await store.addTakeover({} as never, 2, RUN.id, "900", 100_000_000);
    at(START + 7 * DAY + 7 * DAY + 1);
    expect(await claimClear()).toMatchObject({ status: 409, body: { reason: "eventNotActive" } });
    at(START + 7 * DAY + 6 * DAY);
    expect((await claimClear()).status).toBe(200);
  });
});

describe("weekend check-in through a yard action (owner, 13 Nov 2026)", () => {
  // Saturday 14 Nov 2026 is a Builder's Weekend in the default rotation.
  const SATURDAY = Date.parse("2026-11-14T10:00:00Z") / 1000;
  const SUNDAY = Date.parse("2026-11-15T00:00:00Z") / 1000;
  const FRIDAY = Date.parse("2026-11-13T10:00:00Z") / 1000;
  let coins: EventCoinStore & { balances: Map<number, number> };
  let previous: EventCoinStore;
  let previousSettings: WeekendSettings;

  const yardWith = (): Row =>
    rowOf({
      resources: { r1: 1_000_000, r2: 1_000_000, r3: 1_000_000, r4: 1_000_000 },
      buildingdata: {
        "0": { id: 0, t: 14, X: 0, Y: 0, l: 3 },
        "2": { id: 2, t: 1, X: 200, Y: 200, l: 1 },
        "3": { id: 3, t: 1, X: 300, Y: 300, l: 1 },
      },
    });
  const upgrade = (id: number) => call(yardUpgradeAction, { id });
  const checkin = () => call(weekendCheckinAction(), {});

  beforeEach(() => {
    coins = memoryCoinStore();
    previous = useCoinStore(coins);
    previousSettings = weekendSettings({});
    setWeekendSettings(DEFAULT_WEEKEND_SETTINGS);
  });

  afterEach(() => {
    useCoinStore(previous);
    setWeekendSettings(previousSettings);
  });

  test("a check-in pays 50 once a day, and the answer carries the new purse and the card's state", async () => {
    at(SATURDAY);
    db.row = yardWith();
    const first = await checkin();
    expect(first.status).toBe(200);
    expect(first.body.eventcoins).toBe(50);
    expect(first.body.coinsGained).toEqual([{ amount: 50, reason: "weekend-checkin" }]);
    expect(first.body.report).toMatchObject({ paid: 50, checkin: { day: 1, days: 2, claimedToday: true, nextAt: SUNDAY } });

    at(SATURDAY + 60);
    expect(await checkin()).toMatchObject({
      status: 409,
      body: { reason: "checkedInToday", nextAt: SUNDAY, checkin: { claimedToday: true } },
    });

    at(SUNDAY + 60);
    const second = await checkin();
    expect(second.status).toBe(200);
    expect(second.body.eventcoins).toBe(100);
    expect(coins.balances.get(2)).toBe(100);
  });

  test("two check-ins at once (a double click, two tabs) pay once", async () => {
    at(SATURDAY);
    db.row = yardWith();
    const answers = await Promise.all([checkin(), checkin()]);
    expect(answers.map((one) => one.status).sort()).toEqual([200, 409]);
    expect(coins.balances.get(2)).toBe(50);
  });

  test("refused when no weekend event runs", async () => {
    at(FRIDAY);
    db.row = yardWith();
    expect(await checkin()).toMatchObject({ status: 409, body: { reason: "noWeekend" } });
    expect(coins.balances.get(2)).toBeUndefined();
  });

  test("using the discount pays nothing any more (the old 25 + 75 are gone)", async () => {
    at(SATURDAY);
    db.row = yardWith();
    const answer = await upgrade(2);
    expect(answer.status).toBe(200);
    expect(answer.body.coinsGained).toBeUndefined();
    expect(coins.balances.get(2)).toBeUndefined();
  });
});

describe("a battle event clear's prize: a Spurtz Cannon, a tier up or a crystal (owner, 30 Nov 2026)", () => {
  let clears: EventClearStore & { rows: Map<string, unknown> };
  const pick = (run: string, prize: string, target: { slot?: number; cannon?: number } = {}) =>
    call(clearPickAction(clears), { run, prize, ...target });
  const clear = (run: string, event = "wmi1") => clears.record({} as never, 2, run, event, START);
  const HALL = { id: 0, t: 14, X: 0, Y: 0, l: 8 };
  const won = (...value: number[]) => ({ spurtzCannons: { id: "spurtzCannons", value } });
  const cannons = () => (db.row!.rewards as Record<string, { value: unknown }>)["spurtzCannons"]?.value;
  const building = (id: string) => (db.row!.buildingdata as Record<string, Record<string, unknown>>)[id];

  beforeEach(() => {
    clears = memoryClearStore();
    at(START + DAY);
  });

  test("a crystal goes into the bank; the clear's prize is taken, once", async () => {
    db.row = rowOf({ rewards: { mmCrystals: { id: "mmCrystals", value: 2 } } });
    await clear("wmi1-100");
    const answer = await pick("wmi1-100", "crystal");
    expect(answer.status).toBe(200);
    expect(answer.body.report).toMatchObject({ event: "wmi1", prize: "crystal", crystals: 3, cannons: [], clears: { total: 1, waiting: [] } });
    expect(db.row!.rewards).toEqual({ mmCrystals: { id: "mmCrystals", value: 3 } });
    // A second tab, or a double tap.
    expect(await pick("wmi1-100", "cannon")).toMatchObject({ status: 409, body: { reason: "noClear" } });
    expect(await pick("wmi1-999", "crystal")).toMatchObject({ status: 409, body: { reason: "noClear" } });
    expect(db.row!.rewards).toEqual({ mmCrystals: { id: "mmCrystals", value: 3 } });
  });

  test("no cannon: a first one (plain), never an upgrade", async () => {
    db.row = rowOf({ buildingdata: { "0": HALL }, rewards: {} });
    for (const run of ["a-1", "b-2"]) await clear(run);
    expect(await pick("a-1", "upgrade", { slot: 0 })).toMatchObject({ status: 409, body: { reason: "noCannon" } });
    expect((await pick("a-1", "cannon")).body.report).toMatchObject({ cannons: [1], cannon: SPURTZ_TYPE, upgraded: [] });
    // Won but not built: its upgrade names no building, and it just goes up.
    expect(await pick("b-2", "upgrade", { slot: 0, cannon: 5 })).toMatchObject({ status: 409, body: { reason: "staleCannon" } });
    expect((await pick("b-2", "upgrade", { slot: 0 })).body.report).toMatchObject({ cannons: [2], cannon: GOLD_SPURTZ_TYPE, upgraded: [] });
  });

  test("one cannon standing: its tier up in place (level, spot, upgrade kept), or another, plain", async () => {
    const plain = { id: 5, t: SPURTZ_TYPE, X: 120, Y: -40, l: 3, cU: 600, cB: START, upg: 4 };
    db.row = rowOf({ buildingdata: { "0": HALL, "5": plain, "6": { id: 6, t: 21, X: 0, Y: 90, l: 2 } }, rewards: won(1) });
    for (const run of ["a-1", "b-2", "c-3"]) await clear(run);
    // A wrong or stale building is refused; nothing is used up.
    expect(await pick("a-1", "upgrade", { slot: 0, cannon: 6 })).toMatchObject({ status: 409, body: { reason: "staleCannon", cannon: 5 } });
    expect(await pick("a-1", "upgrade", { slot: 0 })).toMatchObject({ status: 409, body: { reason: "staleCannon" } });
    expect(await pick("a-1", "upgrade", { slot: 1, cannon: 5 })).toMatchObject({ status: 409, body: { reason: "noCannon" } });
    expect((await pick("a-1", "upgrade", { slot: 0, cannon: 5 })).body.report).toMatchObject({
      cannons: [2],
      cannon: GOLD_SPURTZ_TYPE,
      upgraded: ["5"],
    });
    expect(building("5")).toEqual({ ...plain, t: GOLD_SPURTZ_TYPE });
    expect(building("6")!.t).toBe(21);
    // Another: plain, to build.
    expect((await pick("b-2", "cannon")).body.report).toMatchObject({ cannons: [2, 1], cannon: SPURTZ_TYPE });
    expect(await pick("c-3", "cannon")).toMatchObject({ status: 409, body: { reason: "cannonsFull" } });
  });

  test("two cannons: the player picks which goes up; a Black one cannot; two Black, the crystal only", async () => {
    const high = { id: 5, t: SPURTZ_TYPE, X: 120, Y: -40, l: 5 };
    const low = { id: 7, t: SPURTZ_TYPE, X: -120, Y: 40, l: 2 };
    db.row = rowOf({ buildingdata: { "0": HALL, "5": high, "7": low }, rewards: won(1, 1) });
    for (const run of ["a-1", "b-2", "c-3", "d-4", "e-5", "f-6"]) await clear(run);
    // Slot 0 stands for the higher-level one, slot 1 for the other.
    expect((await pick("a-1", "upgrade", { slot: 1, cannon: 7 })).body.report).toMatchObject({ cannons: [1, 2], upgraded: ["7"] });
    expect(building("7")!.t).toBe(GOLD_SPURTZ_TYPE);
    expect(building("5")!.t).toBe(SPURTZ_TYPE);
    expect((await pick("b-2", "upgrade", { slot: 1, cannon: 7 })).body.report).toMatchObject({ cannons: [1, 3], upgraded: ["7"] });
    expect(building("7")!.t).toBe(BLACK_SPURTZ_TYPE);
    // Cannon 2 is Black: refused, the clear still waits; cannon 1 still goes up.
    expect(await pick("c-3", "upgrade", { slot: 1, cannon: 7 })).toMatchObject({ status: 409, body: { reason: "cannonTop" } });
    expect((await pick("c-3", "upgrade", { slot: 0, cannon: 5 })).body.report).toMatchObject({ cannons: [2, 3], upgraded: ["5"] });
    expect((await pick("d-4", "upgrade", { slot: 0, cannon: 5 })).body.report).toMatchObject({ cannons: [3, 3] });
    expect(cannons()).toEqual([3, 3]);
    // Two Black: neither goes up, no third; the crystal only.
    expect(await pick("e-5", "upgrade", { slot: 0, cannon: 5 })).toMatchObject({ status: 409, body: { reason: "cannonTop" } });
    expect(await pick("e-5", "upgrade", { slot: 1, cannon: 7 })).toMatchObject({ status: 409, body: { reason: "cannonTop" } });
    expect(await pick("e-5", "cannon")).toMatchObject({ status: 409, body: { reason: "cannonsFull" } });
    expect((await clears.read({} as never, 2)).waiting.map((one) => one.run)).toEqual(["e-5", "f-6"]);
    expect((await pick("e-5", "crystal")).body.report).toMatchObject({ cannons: [3, 3], crystals: 1 });
    // Claimed once: the same clear again is refused, whatever the prize.
    expect(await pick("e-5", "crystal")).toMatchObject({ status: 409, body: { reason: "noClear" } });
  });
});

describe("POST /bm/yard/events/claim-all", () => {
  const LAUNCH = START - 30 * DAY;
  let previousRookie: ReturnType<typeof useRookieStore>;
  let previousCoins: EventCoinStore;
  let coins: ReturnType<typeof memoryCoinStore>;
  const claimAll = (body: unknown = {}) => call(actions.claimAll, body);
  const claimed = (answer: YardAnswer) => (answer.body.report as { claimed: string[] }).claimed;

  beforeEach(() => {
    previousRookie = useRookieStore(memoryRookieStore(LAUNCH));
    coins = memoryCoinStore();
    previousCoins = useCoinStore(coins);
  });
  afterEach(() => {
    useRookieStore(previousRookie);
    useCoinStore(previousCoins);
  });

  test("takes today's calendar day and every tier reached, once", async () => {
    await store.addToCounter(em as unknown as EntityManager, 2, "test-event", 12);
    const answer = await claimAll();
    expect(claimed(answer)).toEqual(["calendar:test-event", "tier:test-event:0", "tier:test-event:1"]);
    expect(db.row!.resources).toMatchObject({ r1: 1_000, r2: 500 });
    expect(db.row!.credits).toBe(105);
    expect(db.row!.researchdata).toMatchObject({ b110: 1 });
    expect(await claimAll()).toMatchObject({ status: 409, body: { reason: "nothingToClaim" } });
    const progress = (await store.read(em as unknown as EntityManager, 2, ["test-event"])).get("test-event")!;
    expect(progress).toMatchObject({ calendarDays: 1, claimedTiers: [0, 1] });
  });

  test("asks first when the day's resources do not fit, and records nothing", async () => {
    await store.addToCounter(em as unknown as EntityManager, 2, "test-event", 3);
    db.row = rowOf({ resources: { r1: 1e9, r2: 0, r3: 0, r4: 0 } });
    expect(await claimAll()).toMatchObject({
      body: { reason: "wontFit", lost: { r1: 1_000, r2: 0, r3: 0, r4: 0 }, ready: 2, fitting: 1 },
    });
    expect((await store.read(em as unknown as EntityManager, 2, ["test-event"])).get("test-event")).toMatchObject({
      calendarDays: 0,
      claimedTiers: [],
    });
    expect(claimed(await claimAll({ fit: "fits" }))).toEqual(["tier:test-event:0"]);
    expect(claimed(await claimAll({ fit: "all" }))).toEqual(["calendar:test-event"]);
  });

  test("leaves a day that starts a store item to its own button", async () => {
    for (let day = 0; day < 4; day += 1) {
      at(START + day * DAY + 3600);
      await claim();
    }
    at(START + 4 * DAY + 3600);
    expect(await claimAll()).toMatchObject({ body: { reason: "nothingToClaim" } });
    expect(db.row!.storedata).not.toHaveProperty("BST");
    expect((await claim()).status).toBe(200);
  });

  test("the Krallen Hunt: her first mark and her aura together, by the goal the hunt began with", async () => {
    const hunt = krallenHunt(2030, 1);
    actions = eventsActions(store, [hunt]);
    at(Date.UTC(2030, 0, 18) / 1000);
    const need = hunt.ladder!.tiers.map((tier) => tierNeed(tier, 0));
    // Reaches every mark at the starting goal.
    await store.addToCounter(em as unknown as EntityManager, 2, hunt.id, Math.max(...need));
    const answer = await claimAll();
    expect(claimed(answer)).toEqual(hunt.ladder!.tiers.map((_, index) => `tier:${hunt.id}:${index}`));
    expect(krallenAuraOn(db.row!.champion, Date.UTC(2030, 0, 18) / 1000)).toBe(true);
  });

  test("Monster Madness's clear waits for its own pick", async () => {
    const run: EventDefinition = {
      ...TEST_EVENT,
      calendar: [],
      ladder: { label: "Clears", tiers: [{ need: 1, rewards: [{ kind: "eventClear" }] }] },
    };
    actions = eventsActions(store, [run]);
    await store.addToCounter(em as unknown as EntityManager, 2, run.id, 1);
    expect(await claimAll()).toMatchObject({ body: { reason: "nothingToClaim" } });
  });

  test("the weekend check-in and the Rookie coupon come too, paid once", async () => {
    const before: WeekendSettings = weekendSettings();
    // Saturday 5 January 2030.
    const saturday = START + 4 * DAY + 3600;
    setWeekendSettings(DEFAULT_WEEKEND_SETTINGS);
    at(saturday);
    actions = eventsActions(store, []);
    db.row = rowOf({
      createtime: saturday - 7200,
      savetime: saturday,
      onboarding: { guide: { state: "done", endedAt: saturday - 600 } },
    });
    const answer = await claimAll();
    expect(claimed(answer)).toEqual(["weekend", "rookie"]);
    expect(answer.body.report).toMatchObject({ checkin: { day: 1, claimedToday: true } });
    expect(await coins.balance(em as unknown as EntityManager, 2)).toBe(50);
    expect(db.row!.storedata).toMatchObject({ FREESP2: { q: 1 } });
    expect(await claimAll()).toMatchObject({ body: { reason: "nothingToClaim" } });
    setWeekendSettings(before);
  });
});
