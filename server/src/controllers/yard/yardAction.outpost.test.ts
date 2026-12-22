import { incomeProjectionStandIn } from "../../testing/incomeProjection.js";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import type { Server } from "node:http";
import Koa from "koa";
import { LockMode, type EntityManager } from "@mikro-orm/core";
import type z from "zod";
import type { Save } from "../../database/models/save.model.js";
import { WorldMapCell } from "../../database/models/worldmapcell.model.js";
import type { User } from "../../database/models/user.model.js";
import { fortifyStepsOf, OUTPOST_COSTS } from "../../game-data/buildingCosts.js";
import { storageCap } from "../../services/base/economy/resourceBudget.js";
import { getCurrentDateTime } from "../../utils/getCurrentDateTime.js";
import { memoryWelcomeStore, MR2_WELCOME_SECONDS, newWelcome, useWelcomeStore, type WelcomeStore } from "../../services/events/mr2Welcome.js";
import { utcDay } from "../../services/events/schedule.js";
import { yardAcademyTrainAction } from "./academy.js";
import { yardBankAction } from "./bank.js";
import { yardBuildAction, yardCancelBuildAction, yardInstantBuildAction } from "./build.js";
import { yardCancelFortifyAction, yardFortifyAction } from "./fortify.js";
import { yardLockerStartAction } from "./locker.js";
import { yardMushroomPickAction } from "./mushrooms.js";
import { yardRecycleAction } from "./recycle.js";
import { yardBuyDecorationAction, yardPlaceDecorationAction } from "./decor.js";
import { yardRepairInstantAction } from "./repair.js";
import { yardShopBuyAction } from "./shopBuy.js";
import { yardStarterKitAction } from "./starterKit.js";
import { pendingAllianceEvents } from "../../services/alliance/allianceProgress.js";
import { yardSpeedupAction } from "./speedup.js";
import { yardBuildWallsAction } from "./buildWalls.js";
import { yardInstantUpgradeAction } from "./instantUpgrade.js";
import { yardJuiceAction } from "./juice.js";
import { hatchCost } from "../../game-data/monsterCatalogue.js";
import { juiceGoo, juicerRate } from "../../services/yard/juice.js";
import { yardStateAction } from "./state.js";
import { yardCancelUpgradeAction, yardUpgradeAction } from "./upgrade.js";
import {
  catchUpLockedOutpost,
  catchUpLockedYard,
  runYardAction,
  type YardAction,
  type YardAnswer,
} from "./yardAction.js";
import { STARTER_KITS } from "../../game-data/starterKits.js";
import { readAchievements } from "../../services/achievements/state.js";
import { bodyParsers } from "../../middleware/bodyLimits.js";

/**
 * The yard action wrapper on Map Room 2 outposts (outposts WP3, issue #184),
 * with the database replaced by a few in-memory rows.
 *
 * The stand-in behaves like Postgres where it matters: a `PESSIMISTIC_WRITE`
 * read waits for the previous holder of that row to commit or roll back and
 * then reads the committed row; writes land on commit only, all or nothing.
 * A plain `find` reads committed rows and never writes them back.
 */

type Row = Record<string, unknown>;

const db = {
  rows: new Map<number, Row>(),
  /** `world_map_cell` rows, for the outposts' heights. */
  cells: [] as Row[],
  tails: new Map<number, Promise<void>>(),
  /** Every locked read, in order, by `basesaveid`. */
  locked: [] as number[],
  /** Awaited once after the next locked read of this row, while its lock is held. */
  hold: new Map<number, () => Promise<void>>(),
};

/** Takes one row's lock; resolves with its release once every earlier holder let go. */
const acquire = (id: number): Promise<() => void> => {
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  const previous = db.tails.get(id) ?? Promise.resolve();
  db.tails.set(id, previous.then(() => held));
  return previous.then(() => release);
};

const matches = (row: Row, where: Row) =>
  Object.entries(where).every(([key, value]) =>
    value !== null && typeof value === "object" && "$in" in value
      ? (value.$in as unknown[]).includes(row[key])
      : row[key] === value
  );

const em = {
  async transactional<T>(cb: (fork: unknown) => Promise<T>): Promise<T> {
    const releases: (() => void)[] = [];
    const read = new Map<number, Row>();

    const fork = {
      ...incomeProjectionStandIn((entity, where): Promise<Row[]> => fork.find(entity, where), (_entity, id) => read.get(id)),
      async findOne(_entity: unknown, where: Row, options?: { lockMode?: LockMode }) {
        const found = [...db.rows.values()].find((row) => matches(row, where));
        if (!found) return null;
        const id = found.basesaveid as number;
        if (options?.lockMode === LockMode.PESSIMISTIC_WRITE) {
          releases.push(await acquire(id));
          db.locked.push(id);
        }
        const entity = structuredClone(db.rows.get(id)!);
        read.set(id, entity);
        const hook = db.hold.get(id);
        if (hook && options?.lockMode === LockMode.PESSIMISTIC_WRITE) {
          db.hold.delete(id);
          await hook();
        }
        return entity;
      },
      async find(entity: unknown, where: Row) {
        const table = entity === WorldMapCell ? db.cells : [...db.rows.values()];
        return table.filter((row) => matches(row, where)).map((row) => structuredClone(row));
      },
      async flush() {},
    };

    try {
      const result = await cb(fork);
      for (const [id, entity] of read) db.rows.set(id, structuredClone(entity));
      return result;
    } finally {
      for (const release of releases) release();
    }
  },
};

const USERID = 2503;
const MAIN = 7;
const OUTPOST = 90;
const OUTPOST_BASEID = "900";
const WORLD = "world-a";

const userOf = (): User =>
  ({
    userid: USERID,
    username: "agenttester",
    shiny_locked: false,
    save: { basesaveid: MAIN, baseid: "7" },
  }) as unknown as User;

const now = () => getCurrentDateTime();

const mainRow = (overrides: Row = {}): Row => ({
  basesaveid: MAIN,
  baseid: "7",
  userid: USERID,
  saveuserid: USERID,
  type: "main",
  mapversion: 2,
  worldid: WORLD,
  attackid: 0,
  attacks: [],
  savetime: now() - 10,
  credits: 1000,
  points: "0",
  flinger: 0,
  catapult: 0,
  resources: { r1: 1_000_000, r2: 1_000_000, r3: 1_000_000, r4: 1_000_000 },
  buildingdata: { "0": { id: 0, t: 14, X: 0, Y: 0, l: 10 } },
  buildinghealthdata: {},
  // Four bought workers: five on the main yard, still one on an outpost.
  storedata: { BEW: { q: 4 } },
  monsters: {},
  lockerdata: {},
  academy: {},
  champion: [],
  // Spawned a moment ago, so the main catch-up springs none under a test's build.
  mushrooms: { l: [], s: now() },
  researchdata: {},
  outposts: [[241, 208, OUTPOST_BASEID]],
  ...overrides,
});

/** An outpost with its core, one Housing and one Cannon Tower. */
const outpostRow = (overrides: Row = {}): Row => ({
  basesaveid: OUTPOST,
  baseid: OUTPOST_BASEID,
  userid: USERID,
  saveuserid: USERID,
  type: "outpost",
  mapversion: 2,
  worldid: WORLD,
  wmid: 0,
  attackid: 0,
  attacks: [],
  damage: 0,
  savetime: now() - 10,
  credits: 0,
  points: "0",
  flinger: 0,
  catapult: 0,
  resources: {},
  buildingdata: {
    "1": { id: 1, t: 112, X: 0, Y: -50, l: 1 },
    "2": { id: 2, t: 15, X: 100, Y: 100, l: 1 },
    "3": { id: 3, t: 20, X: -150, Y: 100, l: 1 },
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

const call = (
  action: YardAction<z.ZodType, unknown>,
  body: Row = {},
  user: User = userOf()
): Promise<YardAnswer> => runYardAction(em as unknown as EntityManager, user, action, body);

const onOutpost = (action: YardAction<z.ZodType, unknown>, body: Row = {}) =>
  call(action, { ...body, baseid: OUTPOST_BASEID });

const mainSave = () => db.rows.get(MAIN)!;
const outpostSave = () => db.rows.get(OUTPOST)!;
const buildings = (row: Row) => row.buildingdata as Record<string, Row>;
const pool = () => mainSave().resources as Record<string, number>;

const stepOf = (type: number, level = 0) => {
  const [r1, r2, r3, r4, time] = OUTPOST_COSTS[type]!.costs[level]!;
  return { r1, r2, r3, r4, time };
};

// "New to Map Room 2" over a Map: by default the player's 10 days ended long
// ago (launch at 0), so a Regular kit is paid for as usual.
let welcome: ReturnType<typeof memoryWelcomeStore>;
const realWelcome: WelcomeStore = useWelcomeStore(memoryWelcomeStore(0));
afterAll(() => useWelcomeStore(realWelcome));
beforeEach(() => {
  welcome = memoryWelcomeStore(0);
  useWelcomeStore(welcome);
});

beforeEach(() => {
  db.rows = new Map([
    [MAIN, mainRow()],
    [OUTPOST, outpostRow()],
  ]);
  db.cells = [{ baseid: OUTPOST_BASEID, map_version: 2, terrainHeight: 125 }];
  db.tails = new Map();
  db.locked = [];
  db.hold = new Map();
});

describe("which yard a request acts on", () => {
  test("no baseid: the main yard, exactly as before, and the outpost row is never read", async () => {
    const answer = await call(yardBuildAction, { type: 20, x: 200, y: 200 });

    expect(answer.status).toBe(200);
    expect(db.locked).toEqual([MAIN]);
    expect(Object.values(buildings(mainSave())).some((b) => b.t === 20)).toBe(true);
    expect(outpostSave()).toEqual(outpostRow({ savetime: outpostSave().savetime }));
  });

  test("the main yard's own baseid is the main yard", async () => {
    const answer = await call(yardStateAction, { baseid: "7" });
    expect(answer.status).toBe(200);
    expect(db.locked).toEqual([MAIN]);
  });

  test("an outpost locks the main row first, then the outpost row", async () => {
    const answer = await onOutpost(yardStateAction);
    expect(answer.status).toBe(200);
    expect(db.locked).toEqual([MAIN, OUTPOST]);
  });

  test("another player's outpost is refused 403 notYourYard, and nothing is written", async () => {
    db.rows.set(OUTPOST, outpostRow({ userid: 99, saveuserid: 99 }));
    const before = structuredClone([...db.rows.values()]);

    const answer = await onOutpost(yardBuildAction, { type: 20, x: 250, y: -200 });

    expect(answer.status).toBe(403);
    expect(answer.body.reason).toBe("notYourYard");
    expect([...db.rows.values()]).toEqual(before);
  });

  test("an outpost missing from the main yard's list, in another world, or on Map Room 3 is refused", async () => {
    db.rows.set(MAIN, mainRow({ outposts: [] }));
    expect((await onOutpost(yardStateAction)).body.reason).toBe("notYourYard");

    db.rows.set(MAIN, mainRow());
    db.rows.set(OUTPOST, outpostRow({ worldid: "world-b" }));
    expect((await onOutpost(yardStateAction)).body.reason).toBe("notYourYard");

    db.rows.set(OUTPOST, outpostRow({ mapversion: 3 }));
    expect((await onOutpost(yardStateAction)).body.reason).toBe("notYourYard");

    expect((await call(yardStateAction, { baseid: "12345" })).body.reason).toBe("notYourYard");
  });

  test("a baseid that is not a whole number is a 400", async () => {
    const answer = await call(yardStateAction, { baseid: "abc" });
    expect(answer.status).toBe(400);
    expect(answer.body.reason).toBe("badRequest");
  });

  test("an attack on the outpost, or on the main yard, refuses 409 underAttack", async () => {
    const attack = { attackid: 5, attacks: [{ starttime: now() - 30 }] };

    db.rows.set(OUTPOST, outpostRow(attack));
    expect((await onOutpost(yardStateAction)).body.reason).toBe("underAttack");

    db.rows.set(OUTPOST, outpostRow());
    db.rows.set(MAIN, mainRow(attack));
    expect((await onOutpost(yardStateAction)).body.reason).toBe("underAttack");
  });
});

describe("the one pool", () => {
  test("a build on an outpost charges the main pool, and the building is the outpost's", async () => {
    const cost = stepOf(20);
    const answer = await onOutpost(yardBuildAction, { type: 20, x: 250, y: -200 });

    expect(answer.status).toBe(200);
    expect(pool()).toEqual({
      r1: 1_000_000 - cost.r1,
      r2: 1_000_000 - cost.r2,
      r3: 1_000_000 - cost.r3,
      r4: 1_000_000 - cost.r4,
    });
    expect(outpostSave().resources).toEqual({});
    const id = (answer.body.report as { id: number }).id;
    expect(buildings(outpostSave())[String(id)]).toMatchObject({ t: 20, cB: cost.time });
    expect(buildings(mainSave())[String(id)]).toBeUndefined();
  });

  test("the answer carries the main pool and caps and the outpost's buildings", async () => {
    const answer = await onOutpost(yardStateAction);
    const cap = storageCap(mainRow() as Parameters<typeof storageCap>[0]);

    expect(answer.body.resources).toEqual(mainRow().resources);
    expect(answer.body.caps).toEqual({ r1: cap, r2: cap, r3: cap, r4: cap });
    expect(answer.body.credits).toBe(1000);
    expect(answer.body.buildingdata).toEqual(buildings(outpostRow()));
    expect(answer.body.workers).toEqual({ total: 1, busy: 0 });
  });

  test("the player level is the main yard's, not the outpost's (#192)", async () => {
    db.rows.set(MAIN, mainRow({ points: "3500", basevalue: "0" }));
    db.rows.set(OUTPOST, outpostRow({ points: "900000" }));

    expect((await onOutpost(yardStateAction)).body.playerlevel).toBe(3);
  });

  test("an outpost's buildings never reach the base value, on either row (#209)", async () => {
    db.rows.set(MAIN, mainRow({ basevalue: "0" }));

    expect((await onOutpost(yardStateAction)).status).toBe(200);
    expect((await onOutpost(yardInstantBuildAction, { type: 20, x: 250, y: -200 })).status).toBe(200);

    expect(mainSave().basevalue).toBe("0");
    expect(outpostSave().basevalue).toBeUndefined();
  });

  test("a refund lands in the main pool under the main cap", async () => {
    await onOutpost(yardUpgradeAction, { id: 3 });
    const step = stepOf(20, 1);
    expect(pool().r1).toBe(1_000_000 - step.r1);

    const answer = await onOutpost(yardCancelUpgradeAction, { id: 3 });
    expect(answer.status).toBe(200);
    expect(pool().r1).toBe(1_000_000);
    expect(buildings(outpostSave())["3"]!.cU).toBeUndefined();
  });

  test("a construction can be cancelled (owner, 21 Dec 2026): gone, its outpost price back in the main pool", async () => {
    const placed = await onOutpost(yardBuildAction, { type: 20, x: 250, y: -200 });
    expect(placed.status).toBe(200);
    const id = (placed.body.report as { id: number }).id;
    const step = stepOf(20);
    expect(pool().r1).toBe(1_000_000 - step.r1);
    expect(Number(buildings(outpostSave())[String(id)]!.cB)).toBeGreaterThan(0);

    const answer = await onOutpost(yardCancelBuildAction, { id });
    expect(answer.status).toBe(200);
    expect(answer.body.report).toMatchObject({ id, t: 20, refund: { r1: step.r1, r2: step.r2, r3: step.r3, r4: step.r4 } });
    expect(buildings(outpostSave())[String(id)]).toBeUndefined();
    expect(pool()).toEqual(mainRow().resources as Record<string, number>);
    expect(outpostSave().resources).toEqual({});
  });

  test("cancelling a finished outpost building is refused notBuilding", async () => {
    const answer = await onOutpost(yardCancelBuildAction, { id: 3 });
    expect(answer.status).toBe(409);
    expect(answer.body.reason).toBe("notBuilding");
  });

  test("a shortfall is measured against the main pool", async () => {
    db.rows.set(MAIN, mainRow({ resources: { r1: 10, r2: 10, r3: 10, r4: 10 } }));
    db.rows.set(OUTPOST, outpostRow({ resources: { r1: 10_000_000, r2: 10_000_000, r3: 10_000_000, r4: 10_000_000 } }));

    const answer = await onOutpost(yardBuildAction, { type: 20, x: 250, y: -200 });
    expect(answer.status).toBe(409);
    expect(answer.body.reason).toBe("shortfall");
  });

  test("two actions racing on the main yard and an outpost cannot spend the pool twice", async () => {
    const cost = stepOf(20);
    // Enough for one cannon, not two.
    db.rows.set(MAIN, mainRow({ resources: { r1: cost.r1, r2: cost.r2, r3: cost.r3, r4: 0 } }));

    // The main-yard build holds the main row while the outpost build queues behind it.
    let releaseMain!: () => void;
    const mainHeld = new Promise<void>((resolve) => (releaseMain = resolve));
    db.hold.set(MAIN, () => mainHeld);

    const onMain = call(yardBuildAction, { type: 20, x: 200, y: 200 });
    const onOut = onOutpost(yardBuildAction, { type: 20, x: 250, y: -200 });
    await Promise.resolve();
    releaseMain();

    const [first, second] = await Promise.all([onMain, onOut]);
    expect(first.status).toBe(200);
    expect(second.status).toBe(409);
    expect(second.body.reason).toBe("shortfall");
    expect(pool()).toEqual({ r1: 0, r2: 0, r3: 0, r4: 0 });
  });
});

/**
 * The chat display name push (issue #232) from an outpost action: the level
 * `runYardAction` reports is always the main yard's (the test above this
 * one, #192), so this is the same level an outpost action's `playerlevel`
 * already carries.
 */
/** The account's free −1 h / −2 h on an outpost job (owner, 9 Dec 2026). */
describe("free speed-ups on an outpost", () => {
  /** The outpost's Cannon Tower upgrading, `seconds` from done. */
  const upgrading = (seconds: number) => {
    const row = outpostRow();
    buildings(row)["3"] = { ...buildings(row)["3"]!, cU: seconds, cL: seconds };
    db.rows.set(OUTPOST, row);
  };
  const mainStore = () => mainSave().storedata as Row;

  test("a free −1 h kept on the main yard finishes the job; the main count goes down by one", async () => {
    db.rows.set(MAIN, mainRow({ storedata: { BEW: { q: 4 }, FREESP2: { q: 2 } } }));
    upgrading(1500);
    const answer = await onOutpost(yardSpeedupAction, { id: 3, item: "SP2" });

    expect(answer.status).toBe(200);
    expect(answer.body.report).toMatchObject({ item: "SP2", credits: 0, free: true, freeLeft: 1, remaining: 0 });
    expect(mainStore()).toEqual({ BEW: { q: 4 }, FREESP2: { q: 1 } });
    expect(mainSave().credits).toBe(1000);
    expect(outpostSave().storedata).toEqual({});
    expect(buildings(outpostSave())["3"]!.l).toBe(2);
    expect(answer.body.storedata).toEqual({ FREESP2: { q: 1 } });
  });

  test("a request on the main yard and one on the outpost at the same time cannot spend one twice", async () => {
    const main = mainRow({ storedata: { FREESP2: { q: 1 } } });
    buildings(main)["5"] = { id: 5, t: 20, X: 200, Y: 200, l: 1, cU: 1500, cL: 1500 };
    db.rows.set(MAIN, main);
    upgrading(1500);

    let releaseMain!: () => void;
    const mainHeld = new Promise<void>((resolve) => (releaseMain = resolve));
    db.hold.set(MAIN, () => mainHeld);
    const onMain = call(yardSpeedupAction, { id: 5, item: "SP2" });
    const onOut = onOutpost(yardSpeedupAction, { id: 3, item: "SP2" });
    await Promise.resolve();
    releaseMain();

    const [first, second] = await Promise.all([onMain, onOut]);
    expect(first.status).toBe(200);
    expect(second.status).toBe(409);
    expect(second.body.reason).toBe("itemRefused");
    expect(mainStore().FREESP2).toEqual({ q: 0 });
    expect(mainSave().credits).toBe(1000);
    expect(buildings(outpostSave())["3"]!.cU).toBe(1500);
  });
});

describe("chat display name on level change from an outpost (#232)", () => {
  type Call = [userId: number, username: string, level: number];
  let calls: Call[];

  beforeEach(async () => {
    calls = [];
    const { onLevelChange } = await import("../../chat/levelChangeBus.js");
    onLevelChange((userId, username, level) => calls.push([userId, username, level]));
  });

  test("reports the main yard's level, not the outpost's", async () => {
    db.rows.set(MAIN, mainRow({ points: "3500", basevalue: "0" }));
    db.rows.set(OUTPOST, outpostRow({ points: "900000" }));

    const answer = await onOutpost(yardStateAction);

    expect(answer.body.playerlevel).toBe(3);
    expect(calls).toEqual([[USERID, "agenttester", 3]]);
  });
});

describe("outpost build rules", () => {
  test("one worker: a second job is refused, whatever workers were bought", async () => {
    expect((await onOutpost(yardUpgradeAction, { id: 3 })).status).toBe(200);

    const second = await onOutpost(yardBuildAction, { type: 21, x: 250, y: -200 });
    expect(second.status).toBe(409);
    expect(second.body.reason).toBe("workers");
    expect(second.body.workers).toEqual({ total: 1, busy: 1 });
  });

  test("the fifth cannon is refused", async () => {
    const withCannons: Record<string, Row> = { ...buildings(outpostRow()) };
    for (const id of [4, 5, 6]) withCannons[String(id)] = { id, t: 20, X: -300 + id * 60, Y: 300, l: 1 };
    db.rows.set(OUTPOST, outpostRow({ buildingdata: withCannons }));

    const answer = await onOutpost(yardBuildAction, { type: 20, x: 250, y: -200 });
    expect(answer.status).toBe(409);
    expect(answer.body.reason).toBe("limit");
    expect(answer.body.limit).toEqual({ have: 4, allowed: 4, next: null });
  });

  test("a type the outpost table blocks is not buildable (a Storage Silo)", async () => {
    const answer = await onOutpost(yardBuildAction, { type: 6, x: 250, y: -200 });
    expect(answer.status).toBe(400);
    expect(answer.body.reason).toBe("notBuildable");
  });

  test("the Yard Planner is not buildable in an outpost, for resources or Shiny (2026-09-30)", async () => {
    const before = structuredClone([...db.rows.values()]);
    const answer = await onOutpost(yardBuildAction, { type: 10, x: 250, y: -200 });
    expect(answer.status).toBe(400);
    expect(answer.body.reason).toBe("notBuildable");
    const instant = await onOutpost(yardInstantBuildAction, { type: 10, x: 250, y: -200 });
    expect(instant.status).toBe(400);
    expect(instant.body.reason).toBe("notBuildable");
    expect([...db.rows.values()]).toEqual(before);
  });

  test("the Juicer needs a Housing", async () => {
    const noHousing = { ...buildings(outpostRow()) };
    delete noHousing["2"];
    db.rows.set(OUTPOST, outpostRow({ buildingdata: noHousing }));

    const answer = await onOutpost(yardBuildAction, { type: 9, x: 250, y: -200 });
    expect(answer.status).toBe(409);
    expect(answer.body.reason).toBe("requirements");
    expect(answer.body.requirements).toEqual([[15, 1, 1]]);
  });

  test("the core cannot be upgraded", async () => {
    const answer = await onOutpost(yardUpgradeAction, { id: 1 });
    expect(answer.status).toBe(409);
    expect(answer.body.reason).toBe("maxLevel");
    expect(answer.body.error).toBe("The outpost can not be upgraded.");
  });

  test("an upgrade stops at the outpost ladder's top (a Laser Tower at 6)", async () => {
    db.rows.set(
      OUTPOST,
      outpostRow({ buildingdata: { ...buildings(outpostRow()), "9": { id: 9, t: 23, X: 300, Y: -300, l: 6 } } })
    );
    const answer = await onOutpost(yardUpgradeAction, { id: 9 });
    expect(answer.status).toBe(409);
    expect(answer.body.reason).toBe("maxLevel");
    expect(answer.body.max).toBe(6);
  });
});

describe("routes Flash refuses in an outpost", () => {
  const cases: [string, YardAction<z.ZodType, unknown>, Row, string][] = [
    ["recycle", yardRecycleAction, { id: 3 }, "You cannot Recycle buildings in Outposts."],
    ["bank", yardBankAction, { all: 1 }, "Outposts bank automatically (Auto-Banking)."],
    ["academy/train", yardAcademyTrainAction, { monster: "C1", academy: 3 }, "That cannot be done in an outpost."],
    ["locker/start", yardLockerStartAction, { monster: "C5" }, "That cannot be done in an outpost."],
    ["mushroom/pick", yardMushroomPickAction, { id: 0 }, "That cannot be done in an outpost."],
    ["decor/place", yardPlaceDecorationAction, { type: 28, x: 0, y: 0 }, "Decorations go in your main yard."],
    ["decor/buy", yardBuyDecorationAction, { type: 28, x: 0, y: 0 }, "Decorations go in your main yard."],
  ];

  for (const [name, action, body, message] of cases) {
    test(`${name} is refused 409 notInOutpost, and nothing is written`, async () => {
      const before = structuredClone([...db.rows.values()]);
      const answer = await onOutpost(action, body);

      expect(answer.status).toBe(409);
      expect(answer.body.reason).toBe("notInOutpost");
      expect(answer.body.error).toBe(message);
      expect([...db.rows.values()]).toEqual(before);
    });
  }

  test("the store sells an outpost only its own list: no extra worker", async () => {
    for (const item of ["BEW", "BIP", "ENL", "CLOD", "PRO1", "PRO2", "PRO3"]) {
      const refused = await onOutpost(yardShopBuyAction, { item });
      expect(refused.status).toBe(400);
      expect(refused.body.reason).toBe("notForSale");
    }

    const production = await onOutpost(yardShopBuyAction, { item: "POD" });
    expect(production.status).toBe(200);
    expect((outpostSave().storedata as Row).POD).toBeDefined();

    const overdrive = await onOutpost(yardShopBuyAction, { item: "HOD" });
    expect(overdrive.status).toBe(200);
    expect((outpostSave().storedata as Row).HOD).toBeDefined();
    expect((mainSave().storedata as Row).HOD).toBeUndefined();
    expect(mainSave().credits).toBe(
      1000 -
        (production.body.report as { credits: number }).credits -
        (overdrive.body.report as { credits: number }).credits,
    );
  });

  test("an outpost sells the surface resource packs into the main pool, not the Inferno's (issue #393)", async () => {
    db.rows.set(MAIN, mainRow({ resources: { r1: 0, r2: 0, r3: 0, r4: 0 } }));
    const inferno = await onOutpost(yardShopBuyAction, { item: "BR11I" });
    expect(inferno.status).toBe(400);
    expect(inferno.body.reason).toBe("notForSale");

    const fill = await onOutpost(yardShopBuyAction, { item: "BR23" });
    expect(fill.status).toBe(200);
    const report = fill.body.report as { amount: number; credits: number };
    expect(report.amount).toBeGreaterThan(0);
    expect((mainSave().resources as Row).r2).toBe(report.amount);
    expect(outpostSave().resources).toEqual({});
    expect(mainSave().credits).toBe(1000 - report.credits);
  });

  test("an outpost sells Tower Overdrive for its own towers, but no monster boost", async () => {
    for (const item of ["MOD", "MDOD", "MSOD"]) {
      const refused = await onOutpost(yardShopBuyAction, { item });
      expect(refused.status).toBe(400);
      expect(refused.body.reason).toBe("notForSale");
    }
    const tower = await onOutpost(yardShopBuyAction, { item: "TOD" });
    expect(tower.status).toBe(200);
    const report = tower.body.report as { credits: number; endsAt: number };
    expect(report.credits).toBe(600);
    expect((outpostSave().storedata as Row).TOD).toMatchObject({ q: 1, e: report.endsAt });
    expect((mainSave().storedata as Row).TOD).toBeUndefined();
    expect(mainSave().credits).toBe(400);
  });

  test("an outpost sells the wall upgrades with no core gate, raising only its own Blocks", async () => {
    db.rows.set(
      OUTPOST,
      outpostRow({
        buildingdata: { ...buildings(outpostRow()), "4": { id: 4, t: 17, X: 50, Y: 50, l: 1 } },
      }),
    );
    const before = mainSave().buildingdata;
    const answer = await onOutpost(yardShopBuyAction, { item: "BLK5" });

    expect(answer.status).toBe(200);
    expect(answer.body.report).toMatchObject({ credits: 34, blocks: 1, tier: 5 });
    expect(buildings(outpostSave())["4"]).toMatchObject({ t: 17, l: 5 });
    expect(mainSave().buildingdata).toEqual(before);
    expect(mainSave().credits).toBe(1000 - 34);
  });
});

describe("fortify", () => {
  test("the core fortifies F1 on the main pool, holding the worker", async () => {
    const [r1, r2, r3, , time] = fortifyStepsOf(112, "outpost")[0]!;
    const answer = await onOutpost(yardFortifyAction, { id: 1 });

    expect(answer.status).toBe(200);
    expect(answer.body.report).toMatchObject({ id: 1, from: 0, to: 1, seconds: time });
    expect(buildings(outpostSave())["1"]).toMatchObject({ cF: time });
    expect(pool()).toMatchObject({ r1: 1_000_000 - r1, r2: 1_000_000 - r2, r3: 1_000_000 - r3 });
    expect(answer.body.workers).toEqual({ total: 1, busy: 1 });
  });

  test("the catch-up finishes it: fort 1 and Fortified()'s points on the main yard", async () => {
    const [r1, r2, r3, r4, time] = fortifyStepsOf(112, "outpost")[0]!;
    const core = { id: 1, t: 112, X: 0, Y: -50, l: 1, cF: 5 };
    db.rows.set(OUTPOST, outpostRow({ buildingdata: { ...buildings(outpostRow()), "1": core } }));

    const answer = await onOutpost(yardStateAction);

    expect(buildings(outpostSave())["1"]).toEqual({ id: 1, t: 112, X: 0, Y: -50, l: 1, fort: 1 });
    expect(answer.body.completed).toEqual([
      expect.objectContaining({ kind: "fortify", id: 1, detail: expect.objectContaining({ fort: 1 }) }),
    ]);
    expect(mainSave().points).toBe(String(Math.floor((time + r1 + r2 + r3 + r4) / 3)));
    expect(outpostSave().points).toBe("0");
  });

  test("cancel refunds the step into the main pool", async () => {
    await onOutpost(yardFortifyAction, { id: 1 });
    const answer = await onOutpost(yardCancelFortifyAction, { id: 1 });

    expect(answer.status).toBe(200);
    expect(pool()).toEqual(mainRow().resources as Record<string, number>);
    expect(buildings(outpostSave())["1"]!.cF).toBeUndefined();
  });

  test("a fortification can be finished with SP4", async () => {
    await onOutpost(yardFortifyAction, { id: 1 });
    const answer = await onOutpost(yardSpeedupAction, { id: 1, item: "SP4" });

    expect(answer.status).toBe(200);
    expect(buildings(outpostSave())["1"]).toMatchObject({ fort: 1 });
    expect(buildings(outpostSave())["1"]!.cF).toBeUndefined();
  });

  test("a fully fortified building and a Housing are refused", async () => {
    db.rows.set(
      OUTPOST,
      outpostRow({ buildingdata: { ...buildings(outpostRow()), "1": { id: 1, t: 112, X: 0, Y: -50, l: 1, fort: 4 } } })
    );
    const full = await onOutpost(yardFortifyAction, { id: 1 });
    expect(full.body.reason).toBe("maxFortify");

    const housing = await onOutpost(yardFortifyAction, { id: 2 });
    expect(housing.status).toBe(400);
    expect(housing.body.reason).toBe("notFortifiable");
  });

});

describe("fortify on the home yard", () => {
  const TOWER = { id: 5, t: 20, X: 100, Y: 100, l: 3 };
  const homeWith = (...extra: Row[]) => {
    const buildingdata: Record<string, Row> = { ...buildings(mainRow()) };
    for (const one of extra) buildingdata[String(one.id)] = one;
    db.rows.set(MAIN, mainRow({ buildingdata }));
  };

  test("a cannon fortifies F1 on the main pool, holding a worker", async () => {
    homeWith(TOWER);
    const [r1, r2, r3, , time] = fortifyStepsOf(20, "main")[0]!;
    const answer = await call(yardFortifyAction, { id: 5 });

    expect(answer.status).toBe(200);
    expect(answer.body.report).toMatchObject({ id: 5, from: 0, to: 1, seconds: time });
    expect(r1).toBe(50_000);
    expect(buildings(mainSave())["5"]).toMatchObject({ cF: time });
    expect(pool()).toMatchObject({ r1: 1_000_000 - r1, r2: 1_000_000 - r2, r3: 1_000_000 - r3 });
    expect(answer.body.workers).toEqual({ total: 5, busy: 1 });
  });

  test("the silo, the Town Hall and every tower type can be fortified", async () => {
    for (const type of [6, 14, 20, 21, 23, 25, 115, 118]) {
      expect(fortifyStepsOf(type, "main")).toHaveLength(4);
    }
    homeWith({ id: 6, t: 6, X: 100, Y: 100, l: 2 });
    const silo = await call(yardFortifyAction, { id: 6 });
    expect(silo.status).toBe(200);
  });

  test("walls, harvesters, housing and the bunker are refused", async () => {
    homeWith(
      { id: 1, t: 17, X: 10, Y: 10, l: 1 },
      { id: 2, t: 1, X: 20, Y: 20, l: 1 },
      { id: 3, t: 15, X: 30, Y: 30, l: 1 },
      { id: 4, t: 22, X: 40, Y: 40, l: 1 }
    );
    for (const id of [1, 2, 3, 4]) {
      const answer = await call(yardFortifyAction, { id });
      expect(answer.status).toBe(400);
      expect(answer.body.reason).toBe("notFortifiable");
    }
  });

  test("the steps need a Town Hall of level 5, 6, 7 and 8", async () => {
    for (const [hall, fort, ok] of [
      [4, 0, false],
      [5, 0, true],
      [5, 1, false],
      [6, 1, true],
      [7, 2, true],
      [7, 3, false],
      [8, 3, true],
    ] as const) {
      db.rows.set(
        MAIN,
        mainRow({
          resources: { r1: 50_000_000, r2: 50_000_000, r3: 50_000_000, r4: 50_000_000 },
          buildingdata: {
            "0": { id: 0, t: 14, X: 0, Y: 0, l: hall },
            "5": { ...TOWER, fort },
          },
        })
      );
      const answer = await call(yardFortifyAction, { id: 5 });
      if (ok) expect([hall, fort, answer.status, answer.body.reason]).toEqual([hall, fort, 200, undefined]);
      else {
        expect(answer.status).toBe(409);
        expect(answer.body.reason).toBe("townHall");
      }
    }
  });

  test("the Town Hall can fortify itself, and F4 is the last step", async () => {
    db.rows.set(MAIN, mainRow({ buildingdata: { "0": { id: 0, t: 14, X: 0, Y: 0, l: 10, fort: 4 } } }));
    expect((await call(yardFortifyAction, { id: 0 })).body.reason).toBe("maxFortify");
  });

  test("cancel refunds the whole step and frees the worker", async () => {
    homeWith(TOWER);
    await call(yardFortifyAction, { id: 5 });
    const answer = await call(yardCancelFortifyAction, { id: 5 });

    expect(answer.status).toBe(200);
    expect(pool()).toEqual(mainRow().resources as Record<string, number>);
    expect(buildings(mainSave())["5"]!.cF).toBeUndefined();
  });

  test("a short purse and busy workers are refused", async () => {
    homeWith(TOWER);
    db.rows.set(MAIN, { ...mainSave(), resources: { r1: 10, r2: 10, r3: 10, r4: 10 } });
    expect((await call(yardFortifyAction, { id: 5 })).body.reason).toBe("shortfall");
  });

  test("the catch-up finishes it and the points come from the home ladder", async () => {
    const [r1, r2, r3, r4, time] = fortifyStepsOf(20, "main")[0]!;
    homeWith({ ...TOWER, cF: 5 });
    db.rows.set(MAIN, { ...mainSave(), savetime: now() - 100 });

    const answer = await call(yardStateAction);

    expect(buildings(mainSave())["5"]).toMatchObject({ fort: 1 });
    expect(buildings(mainSave())["5"]!.cF).toBeUndefined();
    expect(answer.body.completed).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: "fortify",
          id: 5,
          detail: expect.objectContaining({
            fort: 1,
            points: Math.floor((time + r1 + r2 + r3 + r4) / 3),
          }),
        }),
      ])
    );
  });
});

describe("outpost catch-up", () => {
  test("an action catches the outpost up first: a finished build stands", async () => {
    db.rows.set(
      OUTPOST,
      outpostRow({
        savetime: now() - 100,
        buildingdata: { ...buildings(outpostRow()), "4": { id: 4, t: 21, X: 200, Y: 200, cB: 30, cL: 30 } },
      })
    );

    const answer = await onOutpost(yardStateAction);

    expect(buildings(outpostSave())["4"]).toEqual({ id: 4, t: 21, X: 200, Y: 200 });
    const [r1, r2, r3, r4, time] = OUTPOST_COSTS[21]!.costs[0]!;
    expect(answer.body.completed).toEqual([expect.objectContaining({ kind: "build", id: 4 })]);
    expect(mainSave().points).toBe(String(Math.floor(time / 2 + (r1 + r2 + r3 + r4) / 10)));
    expect(outpostSave().savetime).toBe(answer.body.currenttime as number);
  });

  test("damage drops after a paid repair", async () => {
    db.rows.set(
      OUTPOST,
      outpostRow({
        damage: 60,
        buildingdata: { ...buildings(outpostRow()), "3": { id: 3, t: 20, X: -150, Y: 100, l: 1, hp: 10 } },
        buildinghealthdata: { "3": 10 },
      })
    );

    const answer = await onOutpost(yardRepairInstantAction);

    expect(answer.status).toBe(200);
    expect(buildings(outpostSave())["3"]!.hp).toBeUndefined();
    expect(outpostSave().damage).toBe(0);
  });

  test("the owner's load gives an empty outpost its core, and writes it", async () => {
    db.rows.set(OUTPOST, outpostRow({ buildingdata: {} }));

    const { save, completed } = await catchUpLockedOutpost(
      em as unknown as EntityManager,
      userOf(),
      outpostRow() as unknown as Save
    );

    expect(completed).toEqual([]);
    expect(db.locked).toEqual([MAIN, OUTPOST]);
    expect(buildings(outpostSave())).toEqual({ "1": { id: 1, t: 112, X: 0, Y: -50, l: 1 } });
    expect(buildings(save as unknown as Row)).toEqual(buildings(outpostSave()));
  });

  test("the owner's load of an outpost under attack is not caught up", async () => {
    db.rows.set(OUTPOST, outpostRow({ buildingdata: {}, attackid: 5, attacks: [{ starttime: now() - 30 }] }));
    const row = outpostRow({ buildingdata: {} }) as unknown as Save;

    const { save, completed } = await catchUpLockedOutpost(em as unknown as EntityManager, userOf(), row);

    expect(save).toBe(row);
    expect(completed).toEqual([]);
    expect(buildings(outpostSave())).toEqual({});
  });
});

describe("outpost income (outposts WP4, issue #185)", () => {
  const HOUR = 3600;
  /** Four level 10 Twig Snappers at height 125: 224 twigs a tick, 80,640 an hour. */
  const HOURLY = 224 * 360;

  const snappers = (level = 10) =>
    Object.fromEntries(
      [10, 11, 12, 13].map((id) => [String(id), { id, t: 1, X: -200 + id * 40, Y: -250, l: level }])
    );

  beforeEach(() => {
    db.rows.set(MAIN, mainRow({ buildingresources: { t: now() - HOUR } }));
    db.rows.set(OUTPOST, outpostRow({ buildingdata: { ...buildings(outpostRow()), ...snappers() } }));
  });

  const paidOnce = () => {
    expect(pool().r1).toBe(1_000_000 + HOURLY);
    expect(pool().r2).toBe(1_000_000);
    expect(mainSave().points).toBe(String(Math.ceil(HOURLY * 0.375)));
    expect(mainSave().buildingresources).toEqual({
      t: expect.any(Number),
      b900: { r1: 224, r2: 0, r3: 0, r4: 0 },
    });
    expect(now() - ((mainSave().buildingresources as Row).t as number)).toBeLessThan(10);
  };

  test("the yard state on an outpost pays the hour into the main pool", async () => {
    const answer = await onOutpost(yardStateAction);
    expect(answer.status).toBe(200);
    paidOnce();
    expect((answer.body.resources as Row).r1).toBe(1_000_000 + HOURLY);
  });

  test("the yard state on the main yard pays it too", async () => {
    await call(yardStateAction);
    paidOnce();
  });

  test("the owner's load of an outpost pays it", async () => {
    await catchUpLockedOutpost(em as unknown as EntityManager, userOf(), outpostSave() as unknown as Save);
    paidOnce();
  });

  test("the owner's load of the main yard pays it", async () => {
    await catchUpLockedYard(em as unknown as EntityManager, mainSave() as unknown as Save);
    paidOnce();
  });

  test("a load racing an action pays the hour once", async () => {
    let load!: Promise<unknown>;
    db.hold.set(MAIN, async () => {
      load = catchUpLockedOutpost(em as unknown as EntityManager, userOf(), outpostSave() as unknown as Save);
      await Promise.resolve();
    });

    await onOutpost(yardStateAction);
    await load;

    paidOnce();
  });

  test("income lands before the action decides: an upgrade pays the hour at the old level", async () => {
    db.rows.set(OUTPOST, outpostRow({ buildingdata: { ...buildings(outpostRow()), ...snappers(9) } }));

    expect((await onOutpost(yardUpgradeAction, { id: 10 })).status).toBe(200);
    // Level 9 makes 46 a tick; the snapper being upgraded counts at 10 from here on.
    expect(pool().r1).toBe(1_000_000 + 4 * 46 * 360);

    db.rows.set(MAIN, { ...mainSave(), buildingresources: { t: now() - HOUR } });
    await onOutpost(yardStateAction);
    expect(pool().r1).toBe(1_000_000 + 4 * 46 * 360 + (56 + 3 * 46) * 360);
  });
});

describe("Starter Kits (outposts WP9, issue #188)", () => {
  const RICH = { r1: 20_000_000, r2: 20_000_000, r3: 20_000_000, r4: 7 };

  test("a Regular kit paid with resources: the main pool pays, the outpost gets prefabs", async () => {
    db.rows.set(MAIN, mainRow({ resources: RICH }));
    const answer = await onOutpost(yardStarterKitAction, { kit: 1, pay: "resources" });

    expect(answer.status).toBe(200);
    expect(pool()).toMatchObject({ r1: 8_000_000, r2: 8_000_000, r3: 14_000_000, r4: 7 });
    expect(mainSave().credits).toBe(1000);
    const after = Object.values(buildings(outpostSave()));
    expect(after).toHaveLength(113);
    expect(after.filter((b) => b.t !== 112).every((b) => Number(b.cB) > 0 && Number(b.prefab) > 0)).toBe(true);
    // The kit's prefabs hold no worker: the answer says the one worker is free.
    expect(answer.body.workers).toEqual({ total: 1, busy: 0 });
  });

  test("a normal build after the kit still takes the outpost's one worker", async () => {
    db.rows.set(MAIN, mainRow({ resources: RICH }));
    await onOutpost(yardStarterKitAction, { kit: 1, pay: "resources" });

    const build = await onOutpost(yardBuildAction, { type: 20, x: 300, y: 250 });
    expect(build.status).toBe(200);
    expect(build.body.workers).toEqual({ total: 1, busy: 1 });

    const second = await onOutpost(yardBuildAction, { type: 21, x: -350, y: 250 });
    expect(second.status).toBe(409);
    expect(second.body.reason).toBe("workers");
  });

  test("paid with Shiny: the main yard's Shiny, the buildings finished", async () => {
    const answer = await onOutpost(yardStarterKitAction, { kit: 1, pay: "shiny" });

    expect(answer.status).toBe(200);
    expect(mainSave().credits).toBe(1000 - 420);
    expect(pool()).toMatchObject({ r1: 1_000_000, r2: 1_000_000, r3: 1_000_000 });
    expect(Object.values(buildings(outpostSave())).some((b) => b.cB !== undefined)).toBe(false);
  });

  test("a short pool is refused with the top-up, and nothing is written", async () => {
    const before = structuredClone([...db.rows.values()]);
    const answer = await onOutpost(yardStarterKitAction, { kit: 1, pay: "resources" });

    expect(answer.status).toBe(409);
    expect(answer.body.reason).toBe("shortfall");
    expect(answer.body.topUp).toBeGreaterThan(0);
    expect([...db.rows.values()]).toEqual(before);
  });

  test("Conquest's kit goal counts a kit bought, and not one rolled back (refused, or its write failed)", async () => {
    const userid = userOf().userid;
    const kits = () => pendingAllianceEvents(userid)?.kitRebuild ?? 0;
    const before = kits();
    // A wrecked outpost: a kit on it is a real rebuild (19 Nov 2026).
    db.rows.set(OUTPOST, outpostRow({ damage: 95, buildinghealthdata: { "1": 10_000, "2": 0, "3": 0 } }));
    const refused = await onOutpost(yardStarterKitAction, { kit: 1, pay: "resources" });
    expect(refused.status).toBe(409);
    expect(kits()).toBe(before);

    // The kit is planned (and its goal noted), then the write fails: rolled back.
    const failing = {
      transactional: <T>(cb: (fork: unknown) => Promise<T>): Promise<T> =>
        em.transactional((fork) =>
          cb({
            ...(fork as object),
            flush: async () => {
              throw new Error("write failed");
            },
          })
        ),
    };
    const rows = structuredClone([...db.rows.values()]);
    await runYardAction(failing as unknown as EntityManager, userOf(), yardStarterKitAction, {
      kit: 1,
      pay: "shiny",
      baseid: OUTPOST_BASEID,
    }).catch(() => null);
    expect([...db.rows.values()]).toEqual(rows);
    expect(kits()).toBe(before);

    const bought = await onOutpost(yardStarterKitAction, { kit: 1, pay: "shiny" });
    expect(bought.status).toBe(200);
    expect(kits()).toBe(before + 1);

    // The kit healed it: a second kit on the standing outpost is no rebuild.
    mainSave().credits = 10_000;
    const again = await onOutpost(yardStarterKitAction, { kit: 1, pay: "shiny" });
    expect(again.status).toBe(200);
    expect(kits()).toBe(before + 1);
  });

  test("re-kitting a standing outpost does not count towards the kit goal (19 Nov 2026)", async () => {
    const userid = userOf().userid;
    const kits = () => pendingAllianceEvents(userid)?.kitRebuild ?? 0;
    const before = kits();
    mainSave().credits = 10_000;
    const bought = await onOutpost(yardStarterKitAction, { kit: 1, pay: "shiny" });
    expect(bought.status).toBe(200);
    expect(kits()).toBe(before);
  });

  test("a damaged outpost's damage drops with the kit, so the map shows it at once", async () => {
    db.rows.set(
      OUTPOST,
      outpostRow({
        damage: 95,
        buildinghealthdata: { "1": 10_000, "2": 0, "3": 0 },
      })
    );
    const answer = await onOutpost(yardStarterKitAction, { kit: 1, pay: "shiny" });

    expect(answer.status).toBe(200);
    expect(outpostSave().damage).toBe(0);
    expect(outpostSave().buildinghealthdata).toEqual({});
  });

  test("the main yard has no kits", async () => {
    const answer = await call(yardStarterKitAction, { kit: 1, pay: "shiny" });
    expect(answer.status).toBe(409);
    expect(answer.body.reason).toBe("notOutpost");
  });
});

describe("free Regular kit (New to Map Room 2)", () => {
  const open = () => welcome.rows.set(USERID, newWelcome(now() - 3600));

  test("while today's free kit is ready, a Regular kit costs nothing and is built as prefabs with no worker", async () => {
    open();
    const answer = await onOutpost(yardStarterKitAction, { kit: 1, pay: "resources", free: true });

    expect(answer.status).toBe(200);
    expect(pool()).toMatchObject({ r1: 1_000_000, r2: 1_000_000, r3: 1_000_000 });
    expect(mainSave().credits).toBe(1000);
    expect(answer.body.report).toMatchObject({ kit: 1, free: true, shiny: 0, cost: { r1: 0, r2: 0, r3: 0, r4: 0 } });
    const after = Object.values(buildings(outpostSave()));
    expect(after.filter((b) => b.t !== 112).every((b) => Number(b.cB) > 0 && Number(b.prefab) > 0)).toBe(true);
    expect(answer.body.workers).toEqual({ total: 1, busy: 0 });
    expect(welcome.rows.get(USERID)!.kitUses).toHaveLength(1);
  });

  test("asked for with Shiny, the free kit is still free and still prefabs", async () => {
    open();
    const answer = await onOutpost(yardStarterKitAction, { kit: 1, pay: "shiny" });

    expect(answer.status).toBe(200);
    expect(mainSave().credits).toBe(1000);
    expect(Object.values(buildings(outpostSave())).some((b) => Number(b.cB) > 0)).toBe(true);
  });

  test("one a day: the second Regular kit today is charged, and one sent as free is refused", async () => {
    open();
    await onOutpost(yardStarterKitAction, { kit: 1, pay: "shiny" });
    const refused = await onOutpost(yardStarterKitAction, { kit: 1, pay: "resources", free: true });
    expect(refused.status).toBe(409);
    expect(refused.body.reason).toBe("welcomeUsed");

    const paid = await onOutpost(yardStarterKitAction, { kit: 1, pay: "shiny" });
    expect(paid.status).toBe(200);
    expect(mainSave().credits).toBe(1000 - 420);
  });

  test("used on an earlier day: today's kit is free again, the 2nd of 7; none once 7 are used", async () => {
    const yesterday = now() - 86_400;
    welcome.rows.set(USERID, { ...newWelcome(yesterday - 60), kitUses: [yesterday], kitDay: utcDay(yesterday) });
    const free = await onOutpost(yardStarterKitAction, { kit: 1, pay: "resources", free: true });
    expect(free.status).toBe(200);
    expect(welcome.rows.get(USERID)!.kitUses).toHaveLength(2);

    welcome.rows.set(USERID, { ...newWelcome(yesterday - 60), kitUses: [1, 2, 3, 4, 5, 6, 7], kitDay: utcDay(yesterday) });
    const refused = await onOutpost(yardStarterKitAction, { kit: 1, pay: "resources", free: true });
    expect(refused.status).toBe(409);
    expect(refused.body.reason).toBe("welcomeUsed");
  });

  test("Regular only: a Mega kit is charged as usual and leaves the free kit ready", async () => {
    open();
    const answer = await onOutpost(yardStarterKitAction, { kit: 2, pay: "shiny" });
    expect(answer.status).toBe(200);
    expect(mainSave().credits).toBeLessThan(1000);
    expect(welcome.rows.get(USERID)!.kitUses).toHaveLength(0);
  });

  test("after the 10 days the Regular kit is charged", async () => {
    welcome.rows.set(USERID, newWelcome(now() - MR2_WELCOME_SECONDS - 86_400));
    const answer = await onOutpost(yardStarterKitAction, { kit: 1, pay: "shiny" });
    expect(answer.status).toBe(200);
    expect(mainSave().credits).toBe(1000 - 420);
  });

  test("a player on Map Room 2 at launch, with no row yet, gets it from the launch time", async () => {
    const launch = now() - 60;
    welcome.launch = launch;
    const answer = await onOutpost(yardStarterKitAction, { kit: 1, pay: "resources", free: true });
    expect(answer.status).toBe(200);
    expect(welcome.rows.get(USERID)).toMatchObject({ start: Math.floor(launch / 86_400) * 86_400, kitUses: [expect.any(Number)] });
  });
});

/**
 * The free kit as the game sends it: a form-encoded body through the server's
 * own body parser, so every field arrives as a string (`free=true`, not
 * `true`). The tests above pass objects and missed a schema that refused it.
 */
describe("free Regular kit over a real form-encoded request", () => {
  let server: Server;
  let base: string;

  beforeAll(async () => {
    const app = new Koa();
    app.use(bodyParsers());
    app.use(async (ctx) => {
      const answer = await runYardAction(em as unknown as EntityManager, userOf(), yardStarterKitAction, ctx.request.body);
      ctx.status = answer.status;
      ctx.body = answer.body;
    });
    await new Promise<void>((resolve) => {
      server = app.listen(0, () => resolve());
    });
    const address = server.address();
    base = `http://127.0.0.1:${typeof address === "object" && address ? address.port : 0}`;
  });

  afterAll(() => {
    server.close();
  });

  const postForm = (body: string) =>
    fetch(`${base}/api/v1.1.0/bm/yard/starterkit`, {
      method: "POST",
      body,
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
    });

  test("kit=1&pay=resources&free=true builds the kit free", async () => {
    welcome.rows.set(USERID, newWelcome(now() - 3600));
    const res = await postForm(`kit=1&pay=resources&free=true&baseid=${OUTPOST_BASEID}`);
    const body = (await res.json()) as Row;

    expect(res.status).toBe(200);
    expect(body.report).toMatchObject({ kit: 1, free: true, cost: { r1: 0, r2: 0, r3: 0, r4: 0 } });
    expect(pool()).toMatchObject({ r1: 1_000_000, r2: 1_000_000, r3: 1_000_000 });
    expect(welcome.rows.get(USERID)!.kitUses).toHaveLength(1);
  });

  test("free=true once today's free kit is gone is refused 409 welcomeUsed, not a 400", async () => {
    welcome.rows.set(USERID, { ...newWelcome(now() - 3600), kitUses: [now() - 60], kitDay: utcDay(now()) });
    const res = await postForm(`kit=1&pay=resources&free=true&baseid=${OUTPOST_BASEID}`);
    expect(res.status).toBe(409);
    expect(((await res.json()) as Row).reason).toBe("welcomeUsed");
  });

  test("free=false is read as false", async () => {
    const res = await postForm(`kit=1&pay=shiny&free=false&baseid=${OUTPOST_BASEID}`);
    expect(res.status).toBe(200);
    expect(mainSave().credits).toBe(1000 - 420);
  });
});

describe("achievements (issue #204)", () => {
  const RICH = { r1: 20_000_000, r2: 20_000_000, r3: 20_000_000, r4: 7 };
  /** A record already worked out, so the tests see events rather than the backfill. */
  const backfilled = { v: 1, s: {}, c: {}, backfilledAt: 1 };
  const stats = () => readAchievements(mainSave()).s;

  test("a Starter Kit counts on the main row's record; its Shiny-finished Blocks are not builds", async () => {
    db.rows.set(MAIN, mainRow({ achievements: backfilled }));

    const answer = await onOutpost(yardStarterKitAction, { kit: 1, pay: "shiny" });

    expect(answer.status).toBe(200);
    expect(stats()).toMatchObject({ starterkit: 1, blocksbuilt: 0 });
    expect(outpostSave().achievements).toBeUndefined();
  });

  test("a kit paid with resources: its Blocks count when their countdowns end", async () => {
    db.rows.set(MAIN, mainRow({ resources: RICH, achievements: backfilled }));
    await onOutpost(yardStarterKitAction, { kit: 1, pay: "resources" });
    expect(stats().blocksbuilt).toBe(0);

    outpostSave().savetime = now() - 29 * 24 * 60 * 60;
    const answer = await onOutpost(yardStateAction);

    const kitBlocks = STARTER_KITS.find((kit) => kit.id === 1)!.buildings.filter((b) => b.t === 17).length;
    expect(kitBlocks).toBeGreaterThan(0);
    expect(answer.body.completed).toEqual(
      expect.arrayContaining([expect.objectContaining({ kind: "build", t: 17 })])
    );
    expect(stats()).toMatchObject({ starterkit: 1, blocksbuilt: kitBlocks });
  });

  test("the first action on an outpost backfills from every yard and writes only the main row", async () => {
    db.rows.set(
      OUTPOST,
      outpostRow({
        buildingdata: {
          ...(outpostRow().buildingdata as Row),
          "4": { id: 4, t: 17, X: 200, Y: 200, l: 1 },
        },
      })
    );

    await onOutpost(yardStateAction);

    expect(readAchievements(mainSave())).toMatchObject({ s: { blocksbuilt: 1, wmoutpost: 1, thlevel: 10 } });
    expect(readAchievements(mainSave()).backfilledAt).toBeGreaterThan(0);
    expect(outpostSave().achievements).toBeUndefined();
  });
});

describe("counted once on the empire board (patch 8.1, mainpointsearned)", () => {
  const RICH = { r1: 20_000_000, r2: 20_000_000, r3: 20_000_000, r4: 7 };
  const mainPoints = () => Number(mainSave().points ?? 0);
  const earned = () => Number(outpostSave().mainpointsearned ?? 0);

  /** Runs `act` and gives the main points it paid and what the outpost booked. */
  const measure = async (act: () => Promise<YardAnswer>) => {
    const points = mainPoints();
    const booked = earned();
    const answer = await act();
    expect(answer.status).toBe(200);
    return { paid: mainPoints() - points, booked: earned() - booked, answer };
  };

  /** Every step the board counts: what main gained is what the outpost booked. */
  const countedOnce = async (act: () => Promise<YardAnswer>) => {
    const { paid, booked } = await measure(act);
    expect(paid).toBeGreaterThan(0);
    expect(booked).toBe(paid);
  };

  test("the catch-up's finished build, upgrade and fortification are booked", async () => {
    db.rows.set(
      OUTPOST,
      outpostRow({
        savetime: now() - 100,
        buildingdata: {
          "1": { id: 1, t: 112, X: 0, Y: -50, l: 1, cF: 5 },
          "2": { id: 2, t: 15, X: 100, Y: 100, l: 1 },
          "3": { id: 3, t: 20, X: -150, Y: 100, l: 1, cU: 20, cL: 20 },
          "4": { id: 4, t: 21, X: 200, Y: 200, cB: 30, cL: 30 },
        },
      })
    );
    const { paid, booked, answer } = await measure(() => onOutpost(yardStateAction));
    expect((answer.body.completed as unknown[]).length).toBe(3);
    expect(paid).toBeGreaterThan(0);
    expect(booked).toBe(paid);
  });

  test("a build finished by the owner's load (catchUpLockedOutpost) is booked", async () => {
    db.rows.set(
      OUTPOST,
      outpostRow({
        savetime: now() - 100,
        buildingdata: { ...buildings(outpostRow()), "4": { id: 4, t: 21, X: 200, Y: 200, cB: 30, cL: 30 } },
      })
    );
    const points = mainPoints();
    await catchUpLockedOutpost(em as unknown as EntityManager, userOf(), outpostRow() as unknown as Save);
    expect(mainPoints()).toBeGreaterThan(points);
    expect(earned()).toBe(mainPoints() - points);
  });

  test("an instant build, an instant upgrade and a speed-up that finishes are booked", async () => {
    db.rows.set(MAIN, mainRow({ credits: 100_000 }));
    await countedOnce(() => onOutpost(yardInstantBuildAction, { type: 20, x: 250, y: -200 }));
    await countedOnce(() => onOutpost(yardInstantUpgradeAction, { id: 3 }));
    await onOutpost(yardFortifyAction, { id: 1 });
    await countedOnce(() => onOutpost(yardSpeedupAction, { id: 1, item: "SP4" }));
  });

  test("walls: a placed Block, a line of Blocks, a single wall step and a wall upgrade are booked", async () => {
    await countedOnce(() => onOutpost(yardBuildAction, { type: 17, x: 250, y: -200 }));
    await countedOnce(() => onOutpost(yardBuildWallsAction, { type: 17, cells: JSON.stringify([[300, -200], [305, -200]]) }));
    const block = Object.values(buildings(outpostSave())).find((b) => b.t === 17)!;
    await countedOnce(() => onOutpost(yardUpgradeAction, { id: block.id }));
    await countedOnce(() => onOutpost(yardShopBuyAction, { item: "BLK5" }));
  });

  test("a trap's points, a resource pack's and the outpost income are not booked", async () => {
    db.rows.set(MAIN, mainRow({ credits: 100_000, resources: { r1: 0, r2: 0, r3: 0, r4: 0 } }));
    const pack = await measure(() => onOutpost(yardShopBuyAction, { item: "BR23" }));
    expect(pack.paid).toBeGreaterThan(0);
    expect(pack.booked).toBe(0);

    db.rows.set(MAIN, mainRow({ credits: 100_000 }));
    const trap = await measure(() => onOutpost(yardBuildAction, { type: 24, x: 250, y: -200 }));
    expect(trap.paid).toBeGreaterThan(0);
    expect(trap.booked).toBe(0);
    const instantTrap = await measure(() => onOutpost(yardInstantBuildAction, { type: 117, x: 300, y: -200 }));
    expect(instantTrap.paid).toBeGreaterThan(0);
    expect(instantTrap.booked).toBe(0);

    const snappers = Object.fromEntries(
      [10, 11].map((id) => [String(id), { id, t: 1, X: -200 + id * 40, Y: -250, l: 10 }])
    );
    db.rows.set(MAIN, mainRow({ buildingresources: { t: now() - 3600 } }));
    db.rows.set(OUTPOST, outpostRow({ buildingdata: { ...buildings(outpostRow()), ...snappers } }));
    const income = await measure(() => onOutpost(yardStateAction));
    expect(income.paid).toBeGreaterThan(0);
    expect(income.booked).toBe(0);
  });

  test("the main yard's own points are never booked on an outpost", async () => {
    db.rows.set(MAIN, mainRow({ credits: 100_000 }));
    await call(yardInstantBuildAction, { type: 20, x: 200, y: 200 });
    expect(Number(mainSave().points)).toBeGreaterThan(0);
    expect(mainSave().mainpointsearned).toBeUndefined();
    expect(earned()).toBe(0);
  });

  test("a resource kit books only the level-1 build points its prefabs pay when they stand", async () => {
    db.rows.set(MAIN, mainRow({ resources: RICH }));
    const kit = await measure(() => onOutpost(yardStarterKitAction, { kit: 1, pay: "resources" }));
    expect(kit.paid).toBe(0);
    expect(kit.booked).toBe(0);

    outpostSave().savetime = now() - 29 * 24 * 60 * 60;
    const done = await measure(() => onOutpost(yardStateAction));
    expect(done.paid).toBeGreaterThan(0);
    expect(done.booked).toBe(done.paid);
  });

  test("a new kit keeps no more than the core's own fortification paid", async () => {
    const forts = fortifyStepsOf(112, "outpost");
    const corePaid = Math.floor(forts[0]!.slice(0, 5).reduce((a, b) => Number(a) + Number(b), 0) as number / 3);
    db.rows.set(
      OUTPOST,
      outpostRow({
        mainpointsearned: 50_000_000,
        buildingdata: { ...buildings(outpostRow()), "1": { id: 1, t: 112, X: 0, Y: -50, l: 1, fort: 1 } },
      })
    );
    await onOutpost(yardStarterKitAction, { kit: 1, pay: "shiny" });
    expect(earned()).toBe(corePaid);

    // Nothing paid since: a second kit on a bare core keeps nothing more.
    db.rows.set(OUTPOST, { ...outpostSave(), mainpointsearned: 3 });
    await onOutpost(yardStarterKitAction, { kit: 1, pay: "shiny" });
    expect(earned()).toBe(3);
  });
});

describe("the outpost Juicer and Inferno monsters (desk outpost-juice1)", () => {
  const INFERNO = 50;
  const INFERNO_BASEID = "500";
  const CAP = 50_000;
  const JUICER = { id: 5, t: 9, X: 250, Y: -200, l: 1 };
  const purse = (r4: number, r4max = CAP) => ({ r1: 0, r2: 0, r3: 0, r4, r1max: CAP, r2max: CAP, r3max: CAP, r4max });
  const infernoRow = (academy: Row): Row => ({
    basesaveid: INFERNO,
    baseid: INFERNO_BASEID,
    userid: USERID,
    saveuserid: USERID,
    type: "inferno",
    academy,
  });
  const juicerOutpost = (housed: Record<string, number>) =>
    outpostRow({
      buildingdata: { ...buildings(outpostRow()), "5": JUICER },
      monsters: { housed, saved: now() },
    });
  const juiceOnOutpost = (monsters: Record<string, number>) =>
    onOutpost(yardJuiceAction, { monsters: JSON.stringify(monsters) });
  const mainPurse = () => mainSave().iresources as Record<string, number>;
  const housedAt = (row: Row) => (row.monsters as { housed?: Record<string, number> }).housed;
  const report = (answer: YardAnswer) => answer.body.report as Record<string, number>;

  beforeEach(() => {
    db.rows.set(MAIN, mainRow({ baseid_inferno: Number(INFERNO_BASEID), iresources: purse(0) }));
    db.rows.set(INFERNO, infernoRow({ IC1: { level: 3 } }));
    db.rows.set(OUTPOST, juicerOutpost({ IC1: 2, C1: 1 }));
  });

  test("an Inferno monster juices at its Inferno Academy level, its Magma into the main row's purse", async () => {
    const goo = (mainSave().resources as Record<string, number>).r4;
    const answer = await juiceOnOutpost({ IC1: 2, C1: 1 });
    expect(answer.status).toBe(200);
    // As on the main yard: 2 × ceil(2,000 × 0.6) Magma at Inferno level 3.
    expect(hatchCost("IC1", 3)).toBe(2_000);
    expect(report(answer)).toMatchObject({ juiced: { IC1: 2, C1: 1 }, magma: 2_400, magmaLost: 0 });
    expect(mainPurse()).toEqual(purse(2_400));
    // The outpost row keeps no purse of its own; its housing lost the monsters.
    expect(outpostSave().iresources).toBeUndefined();
    expect(housedAt(outpostSave())).toEqual({});
    // The surface monster pays goo into the main pool, as before.
    const pokey = juiceGoo("C1", 1, {}, juicerRate(1));
    expect(report(answer).goo + report(answer).lost).toBe(pokey);
    expect((mainSave().resources as Record<string, number>).r4).toBe(goo + report(answer).goo);
  });

  test("the Inferno purse's cap holds, as on the main yard", async () => {
    db.rows.set(MAIN, mainRow({ baseid_inferno: Number(INFERNO_BASEID), iresources: purse(CAP - 1_000) }));
    const answer = await juiceOnOutpost({ IC1: 2 });
    expect(answer.status).toBe(200);
    expect(report(answer)).toMatchObject({ magma: 1_000, magmaLost: 1_400 });
    expect(mainPurse().r4).toBe(CAP);
    expect(mainPurse().r4max).toBe(CAP);
  });

  test("no Inferno yard: level 1, as on the main yard", async () => {
    db.rows.set(MAIN, mainRow({ iresources: purse(0) }));
    const answer = await juiceOnOutpost({ IC1: 1 });
    expect(answer.status).toBe(200);
    expect(report(answer).magma).toBe(Math.ceil(hatchCost("IC1", 1)! * 0.6));
  });

  test("only surface monsters: no purse written, goo as before", async () => {
    db.rows.set(OUTPOST, juicerOutpost({ C1: 3 }));
    const before = structuredClone(mainPurse());
    const answer = await juiceOnOutpost({ C1: 3 });
    expect(answer.status).toBe(200);
    expect(report(answer)).toMatchObject({ magma: 0, magmaLost: 0 });
    expect(report(answer).goo + report(answer).lost).toBe(juiceGoo("C1", 3, {}, juicerRate(1)));
    expect(mainPurse()).toEqual(before);
  });

  test("a refused juice credits nothing, and a repeat finds the monsters gone", async () => {
    const short = await juiceOnOutpost({ IC1: 3 });
    expect(short.status).toBe(409);
    expect(short.body.reason).toBe("notEnough");
    expect(mainPurse().r4).toBe(0);
    expect(housedAt(outpostSave())).toEqual({ IC1: 2, C1: 1 });

    expect((await juiceOnOutpost({ IC1: 2 })).status).toBe(200);
    const again = await juiceOnOutpost({ IC1: 2 });
    expect(again.status).toBe(409);
    expect(mainPurse().r4).toBe(2_400);
  });
});
