import { beforeAll, afterAll, beforeEach, describe, expect, test } from "bun:test";
import type { EntityManager } from "@mikro-orm/core";
import type { User } from "../../database/models/user.model.js";
import type { Random } from "../../services/yard/mushrooms.js";
import { getCurrentDateTime } from "../../utils/getCurrentDateTime.js";
import { readOnboarding } from "../../services/onboarding/state.js";
import { memoryProgressStore } from "../../services/events/progressStore.js";
import { TURKEY_HUNT_EVENT, YARD_HUNTS, type YardHunt } from "../../services/yard/season.js";
import { mushroomPickAction } from "./mushrooms.js";
import { runYardAction, type YardAnswer } from "./yardAction.js";

/**
 * `POST /bm/yard/mushroom/pick` through the real wrapper, with the database
 * replaced by one in-memory row written only when a transaction commits (as in
 * `upgrade.test.ts`), and the reward roll pinned.
 */

type Row = Record<string, unknown>;

const db = { row: null as Row | null };

const em = {
  async transactional<T>(cb: (fork: unknown) => Promise<T>): Promise<T> {
    let entity: Row | null = null;
    const fork = {
      async findOne() {
        entity = db.row && structuredClone(db.row);
        return entity;
      },
      async flush() {},
    };
    const result = await cb(fork);
    if (entity) db.row = structuredClone(entity);
    return result;
  },
};

const userOf = (shinyLocked = false): User =>
  ({ userid: 2505, shiny_locked: shinyLocked, save: { basesaveid: 7 } }) as unknown as User;

/** Two mushrooms grown just now (so the catch-up grows none), a Town Hall, one idle worker. */
const rowOf = (overrides: Row = {}): Row => ({
  basesaveid: 7,
  userid: 2505,
  type: "main",
  attackid: 0,
  attacks: [],
  savetime: getCurrentDateTime(),
  credits: 10,
  points: "100",
  flinger: 0,
  catapult: 0,
  resources: { r1: 1000, r2: 1000, r3: 1000, r4: 0 },
  buildingdata: { "0": { id: 0, t: 14, x: 0, y: 0, X: 0, Y: 0, l: 3 } },
  buildinghealthdata: {},
  storedata: {},
  monsters: {},
  lockerdata: {},
  academy: {},
  champion: [],
  mushrooms: {
    l: [
      [2, 200, 100],
      [5, -300, 40],
    ],
    s: getCurrentDateTime(),
  },
  researchdata: {},
  outposts: [],
  mr2upgraded: true,
  mapversion: 2,
  ...overrides,
});

/** Plays `values` in order, then repeats the last one. */
const sequence = (...values: number[]): Random => {
  let index = 0;
  return () => values[Math.min(index++, values.length - 1)]!;
};

/** A pick outside every event: the pumpkin hunt's clock is pinned off, so the date the suite runs on does not matter. */
const pick = (body: Row, random: Random, user = userOf()): Promise<YardAnswer> =>
  runYardAction(em as unknown as EntityManager, user, mushroomPickAction(random, undefined, () => null), body);

beforeEach(() => {
  db.row = rowOf();
});


// These run outside every event: a local EVENTS_FORCE_ON (server/.env) would
// switch the Halloween pumpkin hunt on and change the mushroom rules under test.
const forcedOn = process.env.EVENTS_FORCE_ON;
beforeAll(() => {
  delete process.env.EVENTS_FORCE_ON;
});
afterAll(() => {
  if (forcedOn !== undefined) process.env.EVENTS_FORCE_ON = forcedOn;
});

describe("POST /bm/yard/mushroom/pick", () => {
  test("a golden mushroom goes and its Shiny is credited", async () => {
    const answer = await pick({ id: "1", x: "-300", y: "40" }, sequence(0.1, 0.5));

    expect(answer.status).toBe(200);
    expect(answer.body).toMatchObject({
      credits: 18,
      mushrooms: { l: [[2, 200, 100]] },
      report: { id: 1, x: -300, y: 40, golden: true, shiny: 8 },
    });
    expect(db.row).toMatchObject({ credits: 18, mushrooms: { l: [[2, 200, 100]] } });
    // Goals M1-M6 (#227) count the pick and the server's golden roll.
    expect(readOnboarding({ onboarding: db.row!.onboarding }).counters).toMatchObject({ mushrooms: 1, goldMushrooms: 1 });
  });

  test("an ordinary mushroom goes and gives nothing", async () => {
    const answer = await pick({ id: 0 }, sequence(0.9));

    expect(answer.body).toMatchObject({ credits: 10, report: { golden: false, shiny: 0 } });
    expect(db.row).toMatchObject({ credits: 10, mushrooms: { l: [[5, -300, 40]] } });
    expect(readOnboarding({ onboarding: db.row!.onboarding }).counters).toMatchObject({ mushrooms: 1, goldMushrooms: 0 });
  });

  test("a Shiny-locked account still gets the reward", async () => {
    const answer = await pick({ id: 0 }, sequence(0.0, 0.0), userOf(true));

    expect(answer.status).toBe(200);
    expect(db.row).toMatchObject({ credits: 13 });
  });

  test("a busy worker blocks the pick until the upgrade finishes, then stays free", async () => {
    db.row = rowOf({
      buildingdata: {
        "0": { id: 0, t: 14, x: 0, y: 0, X: 0, Y: 0, l: 3 },
        "1": { id: 1, t: 20, x: 0, y: 0, X: 300, Y: 300, l: 1, cU: 5000 },
      },
    });
    const before = structuredClone(db.row);
    const mushroom = { id: 0, x: 200, y: 100 };
    const random = sequence(0.1, 0.5);

    const refused = await pick(mushroom, random);

    expect(refused).toMatchObject({
      status: 409,
      body: { reason: "workers", workers: { total: 1, busy: 1 } },
    });
    expect(db.row).toEqual(before);

    db.row!.savetime = getCurrentDateTime() - 5100;
    const answer = await pick(mushroom, random);

    expect(answer).toMatchObject({
      status: 200,
      body: {
        credits: 18,
        mushrooms: { l: [[5, -300, 40]] },
        report: { ...mushroom, golden: true, shiny: 8 },
        workers: { total: 1, busy: 0 },
      },
    });
    expect(db.row).toMatchObject({ credits: 18, mushrooms: { l: [[5, -300, 40]] } });
    expect(readOnboarding({ onboarding: db.row!.onboarding }).counters).toMatchObject({ mushrooms: 1, goldMushrooms: 1 });
  });

  test("a malformed id is 400; a stale position is 409 moved", async () => {
    expect((await pick({ id: -1 }, Math.random)).status).toBe(400);
    expect((await pick({ id: 5 }, Math.random)).body).toMatchObject({ reason: "badRequest" });
    expect((await pick({ id: 0, x: 1, y: 1 }, Math.random)).body).toMatchObject({
      reason: "moved",
    });
  });
});

describe("the Halloween pumpkin hunt", () => {
  const huntPick = (
    store: ReturnType<typeof memoryProgressStore>,
    on: boolean,
    body: Row = { id: "0" },
    hunt: YardHunt = YARD_HUNTS[0]!
  ) =>
    runYardAction(
      em as unknown as EntityManager,
      userOf(),
      mushroomPickAction(sequence(0.9), store, () => (on ? hunt : null)),
      body
    );

  test("during the event every pick adds a pumpkin to the ladder count", async () => {
    const store = memoryProgressStore();

    const first = await huntPick(store, true);
    const second = await huntPick(store, true);

    expect(first.status).toBe(200);
    expect(first.body).toMatchObject({ report: { golden: false, pumpkins: 1 } });
    expect(second.body).toMatchObject({ report: { pumpkins: 2 } });
    expect(store.rows.get("2505:halloween-2026")?.counter).toBe(2);
  });

  test("outside the event nothing is counted and the report has no pumpkins", async () => {
    const store = memoryProgressStore();

    const answer = await huntPick(store, false);

    expect(answer.status).toBe(200);
    expect((answer.body as { report: Record<string, unknown> }).report).not.toHaveProperty("pumpkins");
    expect(store.rows.size).toBe(0);
  });

  test("during Thanksgiving every pick adds a turkey to its own ladder, not the pumpkins'", async () => {
    const store = memoryProgressStore();
    const turkeys = YARD_HUNTS.find((hunt) => hunt.event === TURKEY_HUNT_EVENT)!;

    const answer = await huntPick(store, true, { id: "0" }, turkeys);

    expect(answer.body).toMatchObject({ report: { golden: false, turkeys: 1 } });
    expect((answer.body as { report: Record<string, unknown> }).report).not.toHaveProperty("pumpkins");
    expect(store.rows.get("2505:thanksgiving-2026")?.counter).toBe(1);
    expect(store.rows.has("2505:halloween-2026")).toBe(false);
  });

  test("golden odds: a draw of 0.2 is golden for a mushroom or a pumpkin (one in four), not for a turkey (one in ten)", async () => {
    const turkeys = YARD_HUNTS.find((hunt) => hunt.event === TURKEY_HUNT_EVENT)!;
    const pumpkins = YARD_HUNTS.find((hunt) => hunt.event !== TURKEY_HUNT_EVENT)!;
    const pickIn = async (hunt: YardHunt | null, ...draws: number[]) => {
      db.row = rowOf();
      return runYardAction(
        em as unknown as EntityManager,
        userOf(),
        mushroomPickAction(sequence(...draws), memoryProgressStore(), () => hunt),
        { id: "0" }
      );
    };

    expect((await pickIn(null, 0.2, 0.0)).body).toMatchObject({ report: { golden: true, shiny: 3 } });
    expect((await pickIn(pumpkins, 0.2, 0.0)).body).toMatchObject({ report: { golden: true, shiny: 3, pumpkins: 1 } });
    expect((await pickIn(turkeys, 0.2)).body).toMatchObject({ report: { golden: false, shiny: 0, turkeys: 1 } });

    // The turkey's boundary: 0.09 is golden, 0.1 is not.
    expect((await pickIn(turkeys, 0.09, 0.0)).body).toMatchObject({ credits: 13, report: { golden: true, shiny: 3 } });
    expect((await pickIn(turkeys, 0.1)).body).toMatchObject({ credits: 10, report: { golden: false, shiny: 0 } });
    expect(readOnboarding({ onboarding: db.row!.onboarding }).counters).toMatchObject({ mushrooms: 1, goldMushrooms: 0 });

    // A golden turkey keeps the 3-or-8 Shiny roll and counts for the golden-mushroom quests.
    const big = await pickIn(turkeys, 0.05, 0.4);
    expect(big.body).toMatchObject({ credits: 18, report: { golden: true, shiny: 8, turkeys: 1 } });
    expect(readOnboarding({ onboarding: db.row!.onboarding }).counters).toMatchObject({ mushrooms: 1, goldMushrooms: 1 });
  });

  test("a refused pick counts nothing", async () => {
    const store = memoryProgressStore();

    const answer = await huntPick(store, true, { id: "9" });

    expect(answer.status).toBe(400);
    expect(store.rows.size).toBe(0);
  });
});
