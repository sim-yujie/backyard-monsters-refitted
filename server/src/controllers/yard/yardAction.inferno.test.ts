import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { LockMode, type EntityManager } from "@mikro-orm/core";
import type z from "zod";
import type { User } from "../../database/models/user.model.js";
import { costOf, productionOf, siloCapacity } from "../../game-data/buildingCosts.js";
import { INFERNO_REPAIR_TIMES, REPAIR_TIMES } from "../../game-data/repairTimes.js";
import { footprintOf } from "../../game-data/buildingFootprints.js";
import { storeBuffs } from "../../game-rules/combat/defence.js";
import { maxHp } from "../../game-rules/combat/stats.js";
import { baseValueOf, refundOf, storageCap } from "../../services/base/economy/resourceBudget.js";
import { calculateBaseLevel } from "../../services/base/calculateBaseLevel.js";
import { infernoStartBuildingData } from "../../services/inferno/infernoYard.js";
import { currentExpansion } from "../../services/yardplanner/layoutGeometry.js";
import { levelOf, pointsForBuild, pointsForUpgrade } from "../../services/yardplanner/costs.js";
import { workerCount } from "../../services/yardplanner/workers.js";
import { instantBuildPrice, instantUpgradePrice, timeCost } from "../../services/yard/shiny.js";
import type { BuildingData } from "../../types/BuildingData.js";
import { getCurrentDateTime } from "../../utils/getCurrentDateTime.js";
import { yardBankAction } from "./bank.js";
import { yardBuildAction, yardCancelBuildAction, yardInstantBuildAction } from "./build.js";
import { yardCancelFortifyAction, yardFortifyAction } from "./fortify.js";
import { yardInstantUpgradeAction } from "./instantUpgrade.js";
import { yardBunkerRemoveAction } from "./bunker.js";
import { yardMoveAction } from "./move.js";
import { yardRecycleAction } from "./recycle.js";
import { yardRepairAction, yardRepairInstantAction } from "./repair.js";
import { yardShopBuyAction } from "./shopBuy.js";
import { yardSpeedupAction } from "./speedup.js";
import { yardStateAction } from "./state.js";
import { yardCancelUpgradeAction, yardUpgradeAction } from "./upgrade.js";
import { runYardAction, type YardAction, type YardAnswer } from "./yardAction.js";

/**
 * The yard actions on the Inferno yard (`docs/design/inferno.md` §5, WP 1.15),
 * with the database replaced by in-memory rows (as in
 * `yardAction.outpost.test.ts`): a locked read takes the row's lock, held
 * until the transaction ends, so two requests for one player queue on it as
 * `SELECT … FOR UPDATE` makes them; writes land on commit only, all or nothing.
 */

type Row = Record<string, unknown>;

const db = {
  rows: new Map<number, Row>(),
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

const matches = (row: Row, where: Row) => Object.entries(where).every(([key, value]) => row[key] === value);

const em = {
  async transactional<T>(cb: (fork: unknown) => Promise<T>): Promise<T> {
    const releases: (() => void)[] = [];
    const read = new Map<number, Row>();
    const fork = {
      async findOne(_entity: unknown, where: Row, options?: { lockMode?: LockMode }) {
        const found = [...db.rows.values()].find((row) => matches(row, where));
        if (!found) return null;
        const id = found.basesaveid as number;
        const locking = options?.lockMode === LockMode.PESSIMISTIC_WRITE;
        if (locking) {
          releases.push(await acquire(id));
          db.locked.push(id);
        }
        const entity = structuredClone(db.rows.get(id)!);
        read.set(id, entity);
        const hook = db.hold.get(id);
        if (hook && locking) {
          db.hold.delete(id);
          await hook();
        }
        return entity;
      },
      async find() {
        return [];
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
const INFERNO = 95;
const INFERNO_BASEID = "950";
const OTHER_INFERNO = 96;
const OTHER_BASEID = "960";

const userOf = (): User =>
  ({
    userid: USERID,
    username: "agenttester",
    shiny_locked: false,
    save: { basesaveid: MAIN, baseid: "7" },
  }) as unknown as User;

const now = () => getCurrentDateTime();

const PURSE = { r1: 60_000, r2: 60_000, r3: 60_000, r4: 60_000 };
const POOL = { r1: 1_000_000, r2: 1_000_000, r3: 1_000_000, r4: 1_000_000 };

const mainRow = (overrides: Row = {}): Row => ({
  basesaveid: MAIN,
  baseid: "7",
  baseid_inferno: Number(INFERNO_BASEID),
  userid: USERID,
  saveuserid: USERID,
  type: "main",
  mapversion: 2,
  worldid: "world-a",
  attackid: 0,
  attacks: [],
  savetime: now() - 10,
  credits: 1000,
  points: "100",
  flinger: 0,
  catapult: 0,
  resources: { ...POOL },
  iresources: { ...PURSE },
  buildingdata: { "0": { id: 0, t: 14, X: 0, Y: 0, l: 10 } },
  buildinghealthdata: {},
  // Main-yard store data: bought workers and packing that are not the Inferno's.
  storedata: { BEW: { q: 4 }, BIP: { q: 5 } },
  monsters: {},
  lockerdata: {},
  academy: {},
  champion: [],
  mushrooms: { l: [], s: now() },
  researchdata: {},
  outposts: [],
  ...overrides,
});

/** The Inferno yard with Flash's start layout: Under Hall 1, two harvesters, two Resource Pods. */
const infernoRow = (overrides: Row = {}): Row => ({
  basesaveid: INFERNO,
  baseid: INFERNO_BASEID,
  userid: USERID,
  saveuserid: USERID,
  type: "inferno",
  attackid: 0,
  attacks: [],
  savetime: now() - 10,
  credits: 0,
  points: "0",
  flinger: 0,
  catapult: 0,
  resources: {},
  iresources: {},
  buildingdata: infernoStartBuildingData(),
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

const call = (action: YardAction<z.ZodType, unknown>, body: Row = {}): Promise<YardAnswer> =>
  runYardAction(em as unknown as EntityManager, userOf(), action, body);

const inInferno = (action: YardAction<z.ZodType, unknown>, body: Row = {}) =>
  call(action, { ...body, baseid: INFERNO_BASEID });

const mainSave = () => db.rows.get(MAIN)!;
const infernoSave = () => db.rows.get(INFERNO)!;
const buildings = (row: Row) => row.buildingdata as Record<string, Row>;
/** The purse's amounts; its caps are {@link caps}. */
const purse = () => {
  const { r1max: _r1, r2max: _r2, r3max: _r3, r4max: _r4, ...amounts } = mainSave().iresources as Record<string, number>;
  return amounts;
};
/** The main yard's Inferno caps, as the main save's `iresources` holds them. */
const caps = () => {
  const { r1max, r2max, r3max, r4max } = mainSave().iresources as Record<string, number>;
  return { r1max, r2max, r3max, r4max };
};
const body = (answer: YardAnswer) => answer.body as Row & { report: Row };

/** The Inferno table's step, as `r1`..`r4`. */
const stepOf = (type: number, level = 0) => {
  const [r1, r2, r3, r4, time] = costOf(type, "inferno")!.costs[level]!;
  return { r1, r2, r3, r4, time };
};

/** Flash's Inferno start cap: 10,000 plus two level 3 Resource Pods. */
const START_CAP = 10_000 + 2 * siloCapacity(3, "inferno");

const SHARPSHOOTER = 21;
const HOUSING_BUNKER = 128;

let infernoEnv: string | undefined;

beforeEach(() => {
  infernoEnv = process.env.INFERNO_ENABLED;
  process.env.INFERNO_ENABLED = "on";
  db.rows = new Map([
    [MAIN, mainRow()],
    [INFERNO, infernoRow()],
    [OTHER_INFERNO, infernoRow({ basesaveid: OTHER_INFERNO, baseid: OTHER_BASEID, userid: 99, saveuserid: 99 })],
  ]);
  db.locked = [];
  db.tails = new Map();
  db.hold = new Map();
});

afterEach(() => {
  if (infernoEnv === undefined) delete process.env.INFERNO_ENABLED;
  else process.env.INFERNO_ENABLED = infernoEnv;
});

describe("which yard a request acts on", () => {
  test("the Inferno baseid locks the main row first, then the Inferno row", async () => {
    const answer = await inInferno(yardStateAction);
    expect(answer.status).toBe(200);
    expect(db.locked).toEqual([MAIN, INFERNO]);
    const state = body(answer);
    // The purse, with the caps the action wrote for the main yard (`syncInfernoCap`).
    expect(state.resources).toEqual({
      ...PURSE,
      r1max: START_CAP,
      r2max: START_CAP,
      r3max: START_CAP,
      r4max: START_CAP,
    });
    expect(state.caps).toEqual({ r1: START_CAP, r2: START_CAP, r3: START_CAP, r4: START_CAP });
    expect(state.workers).toEqual({ total: 1, busy: 0 });
    // Its catch-up's alerts name the Inferno yard, not the main yard (Notice Board in the Inferno, 15 Dec 2026).
    expect(answer.outpost).toBe(INFERNO_BASEID);
  });

  test("while the new Inferno is switched off: 403 infernoOff, nothing read past the main row", async () => {
    process.env.INFERNO_ENABLED = "off";
    const answer = await inInferno(yardStateAction);
    expect(answer.status).toBe(403);
    expect(body(answer).reason).toBe("infernoOff");
    expect(db.locked).toEqual([MAIN]);
  });

  test("another player's Inferno yard: 403 notYourYard", async () => {
    const answer = await call(yardStateAction, { baseid: OTHER_BASEID });
    expect(answer.status).toBe(403);
    expect(body(answer).reason).toBe("notYourYard");
  });

  test("a main save naming someone else's Inferno row: 403 notYourYard", async () => {
    db.rows.set(MAIN, mainRow({ baseid_inferno: Number(OTHER_BASEID) }));
    const answer = await call(yardStateAction, { baseid: OTHER_BASEID });
    expect(answer.status).toBe(403);
    expect(body(answer).reason).toBe("notYourYard");
  });

  test("an Inferno yard being attacked: 409 underAttack", async () => {
    db.rows.set(INFERNO, infernoRow({ attackid: 5, attacks: [{ starttime: now() - 30 }] }));
    const answer = await inInferno(yardStateAction);
    expect(answer.status).toBe(409);
    expect(body(answer).reason).toBe("underAttack");
  });

  test("a route not checked for the Inferno refuses: 409 notInInferno, nothing written", async () => {
    const before = structuredClone(infernoSave());
    for (const [action, request] of [
      // The Monster Bunker's routes: the Inferno has none (its Housing Bunkers are its housing).
      [yardBunkerRemoveAction, { bunker: 7, monster: "IC1", count: 1 }],
    ] as const) {
      const answer = await inInferno(action as YardAction<z.ZodType, unknown>, request);
      expect(answer.status).toBe(409);
      expect(body(answer).reason).toBe("notInInferno");
    }
    expect(infernoSave()).toEqual(before);
  });
});

describe("building in the Inferno", () => {
  test("a Sharpshooter is priced from the Inferno table and paid from the Inferno purse", async () => {
    const step = stepOf(SHARPSHOOTER);
    const answer = await inInferno(yardBuildAction, { type: SHARPSHOOTER, x: 200, y: 200 });
    expect(answer.status).toBe(200);
    expect(purse()).toEqual({
      r1: PURSE.r1 - step.r1,
      r2: PURSE.r2 - step.r2,
      r3: PURSE.r3 - step.r3,
      r4: PURSE.r4 - step.r4,
    });
    // The surface pool is untouched.
    expect(mainSave().resources).toEqual(POOL);
    const built = Object.values(buildings(infernoSave())).find((b) => b.t === SHARPSHOOTER)!;
    expect(built).toMatchObject({ X: 200, Y: 200, cB: step.time });
    // Nothing lands on the main yard's buildings.
    expect(Object.keys(buildings(mainSave()))).toEqual(["0"]);
  });

  test("a type not in the Inferno menu: 400 notBuildable", async () => {
    // The Flinger is a surface building.
    const answer = await inInferno(yardBuildAction, { type: 5, x: 200, y: 200 });
    expect(answer.status).toBe(400);
    expect(body(answer).reason).toBe("notBuildable");
  });

  test("Under Hall gating: none without an Under Hall, and only as many as its level allows", async () => {
    const noHall = infernoStartBuildingData();
    delete noHall["1"];
    db.rows.set(INFERNO, infernoRow({ buildingdata: noHall }));
    const none = await inInferno(yardBuildAction, { type: SHARPSHOOTER, x: 200, y: 200 });
    expect(none.status).toBe(409);
    expect(body(none).reason).toBe("townHall");
    expect(body(none).error).toBe("You need an Under Hall before you can build anything.");

    // An Under Hall at level 1 allows two Sharpshooters (`INFERNOYARDPROPS.as:1764`).
    const two = {
      ...infernoStartBuildingData(),
      "6": { id: 6, t: SHARPSHOOTER, X: 200, Y: 200, l: 1 },
      "7": { id: 7, t: SHARPSHOOTER, X: 260, Y: 200, l: 1 },
    } as unknown as Record<string, BuildingData>;
    db.rows.set(INFERNO, infernoRow({ buildingdata: two }));
    const third = await inInferno(yardBuildAction, { type: SHARPSHOOTER, x: 200, y: 300 });
    expect(third.status).toBe(409);
    expect(body(third).reason).toBe("limit");
    expect(body(third).limit).toEqual({ have: 2, allowed: 2, next: 2 });
    expect(body(third).error).toBe("You already have 2. Upgrade your Under Hall to level 2 to build more.");
  });

  test("one worker, whatever the main yard bought", async () => {
    expect((await inInferno(yardBuildAction, { type: SHARPSHOOTER, x: 200, y: 200 })).status).toBe(200);
    const second = await inInferno(yardBuildAction, { type: SHARPSHOOTER, x: 200, y: 300 });
    expect(second.status).toBe(409);
    expect(body(second).reason).toBe("workers");
    expect(body(second).workers).toEqual({ total: 1, busy: 1 });
  });

  test("the Under Hall's Inferno footprint (160 x 160) blocks a spot the surface one would not", async () => {
    // The start Under Hall stands at (-100, 0): 130 wide on the surface, 160 here.
    const answer = await inInferno(yardBuildAction, { type: SHARPSHOOTER, x: -100, y: 140 });
    expect(answer.status).toBe(409);
    expect(body(answer).reason).toBe("placement");
    expect(body(answer)).toMatchObject({ placement: "overlap", with: 1 });
  });

  test("short of Inferno resources: 409 shortfall, though the surface pool could pay", async () => {
    db.rows.set(MAIN, mainRow({ iresources: { r1: 10, r2: 10, r3: 10, r4: 10 } }));
    const answer = await inInferno(yardBuildAction, { type: SHARPSHOOTER, x: 200, y: 200 });
    expect(answer.status).toBe(409);
    expect(body(answer).reason).toBe("shortfall");
    expect(mainSave().resources).toEqual(POOL);
  });

  test("cancelling refunds the Inferno build price into the purse", async () => {
    await inInferno(yardBuildAction, { type: SHARPSHOOTER, x: 200, y: 200 });
    const id = Object.values(buildings(infernoSave())).find((b) => b.t === SHARPSHOOTER)!.id;
    const answer = await inInferno(yardCancelBuildAction, { id });
    expect(answer.status).toBe(200);
    expect(purse()).toEqual(PURSE);
    expect(buildings(infernoSave())[String(id)]).toBeUndefined();
  });

  test("a finished build's points land on the Inferno row, not the main one", async () => {
    const pending = {
      ...infernoStartBuildingData(),
      "6": { id: 6, t: SHARPSHOOTER, X: 200, Y: 200, cB: 5, cL: 5 },
    } as unknown as Record<string, BuildingData>;
    db.rows.set(INFERNO, infernoRow({ buildingdata: pending, savetime: now() - 60 }));
    const answer = await inInferno(yardStateAction);
    expect(answer.status).toBe(200);
    expect(buildings(infernoSave())["6"]!.cB).toBeUndefined();
    expect(Number(infernoSave().points)).toBeGreaterThan(0);
    expect(mainSave().points).toBe("100");
  });
});

describe("the Inferno yard's own level (beta 10)", () => {
  test("an Inferno answer carries the Inferno level beside the main one, which stays the account's", async () => {
    db.rows.set(MAIN, mainRow({ points: "900000000", basevalue: "0" }));
    const answer = await inInferno(yardStateAction);
    expect(answer.status).toBe(200);
    const worth = baseValueOf(buildings(infernoSave()) as never, "inferno");
    // The stored 0 started from what is built, on the Inferno row only.
    expect(infernoSave().basevalue).toBe(String(worth));
    expect(mainSave().basevalue).toBe("0");
    expect(body(answer).infernopoints).toBe(worth);
    expect(body(answer).infernolevel).toBe(calculateBaseLevel("0", String(worth)));
    // The main level, for chat, the profile and the map, is unchanged.
    expect(body(answer).playerlevel).toBe(calculateBaseLevel("900000000", "0"));
    expect(body(answer).infernolevel).not.toBe(body(answer).playerlevel);
  });

  test("a main-yard answer carries no Inferno level", async () => {
    const answer = await call(yardStateAction);
    expect(answer.status).toBe(200);
    expect(body(answer).infernolevel).toBeUndefined();
    expect(body(answer).infernopoints).toBeUndefined();
  });

  test("recycling never takes the Inferno level down", async () => {
    await inInferno(yardStateAction);
    const peak = infernoSave().basevalue;
    const before = body(await inInferno(yardStateAction)).infernolevel;
    const answer = await inInferno(yardRecycleAction, { id: 4 });
    expect(answer.status).toBe(200);
    // The buildings are worth less now; the stored value is not.
    expect(baseValueOf(buildings(infernoSave()) as never, "inferno")).toBeLessThan(Number(peak));
    expect(infernoSave().basevalue).toBe(peak);
    expect(body(answer).infernolevel).toBe(before);
  });
});

describe("upgrading in the Inferno", () => {
  test("an upgrade charges the Inferno table's next step; cancelling gives it back", async () => {
    const step = stepOf(1, 1);
    const answer = await inInferno(yardUpgradeAction, { id: 2 });
    expect(answer.status).toBe(200);
    expect(purse()).toEqual({
      r1: PURSE.r1 - step.r1,
      r2: PURSE.r2 - step.r2,
      r3: PURSE.r3 - step.r3,
      r4: PURSE.r4 - step.r4,
    });
    expect(buildings(infernoSave())["2"]!.cU).toBe(step.time);

    const cancel = await inInferno(yardCancelUpgradeAction, { id: 2 });
    expect(cancel.status).toBe(200);
    expect(purse()).toEqual(PURSE);
  });
});

describe("recycling in the Inferno", () => {
  test("half the Inferno levels' cost back into the purse, clamped to the Inferno cap", async () => {
    db.rows.set(MAIN, mainRow({ iresources: { r1: 0, r2: 0, r3: 0, r4: 0 } }));
    const owed = refundOf(buildings(infernoSave())["2"] as unknown as BuildingData, "inferno");
    const answer = await inInferno(yardRecycleAction, { id: 2 });
    expect(answer.status).toBe(200);
    expect(purse()).toEqual({ ...owed });
    expect(buildings(infernoSave())["2"]).toBeUndefined();

    // Over the cap: a pool already above it stays where it is.
    db.rows.set(MAIN, mainRow({ iresources: { r1: START_CAP, r2: 0, r3: 0, r4: 0 } }));
    db.rows.set(INFERNO, infernoRow());
    await inInferno(yardRecycleAction, { id: 3 });
    expect(purse().r1).toBe(START_CAP);
  });

  test("a Resource Pod recycled lowers the main yard's Inferno caps", async () => {
    const answer = await inInferno(yardRecycleAction, { id: 4 });
    expect(answer.status).toBe(200);
    const one = 10_000 + siloCapacity(3, "inferno");
    expect(caps()).toEqual({ r1max: one, r2max: one, r3max: one, r4max: one });
  });

  test("the Under Hall cannot be recycled", async () => {
    const answer = await inInferno(yardRecycleAction, { id: 1 });
    expect(answer.status).toBe(409);
    expect(body(answer).reason).toBe("isTownHall");
    expect(body(answer).error).toBe("The Under Hall cannot be recycled.");
  });

  test("a Housing Bunker whose monsters would have nowhere to live: 409 housingFull", async () => {
    const yard = {
      ...infernoStartBuildingData(),
      "6": { id: 6, t: HOUSING_BUNKER, X: 200, Y: 200, l: 1 },
    } as unknown as Record<string, BuildingData>;
    db.rows.set(INFERNO, infernoRow({ buildingdata: yard, monsters: { housed: { C1: 1 } } }));
    const answer = await inInferno(yardRecycleAction, { id: 6 });
    expect(answer.status).toBe(409);
    expect(body(answer).reason).toBe("housingFull");

    db.rows.set(INFERNO, infernoRow({ buildingdata: yard }));
    expect((await inInferno(yardRecycleAction, { id: 6 })).status).toBe(200);
  });
});

describe("moving a building (POST /bm/yard/move)", () => {
  test("only X and Y change, on the Inferno row", async () => {
    // A Resource Pod: no buffer for the catch-up to fill.
    const before = buildings(infernoSave())["4"]!;
    const answer = await inInferno(yardMoveAction, { id: 4, x: 200, y: -200 });
    expect(answer.status).toBe(200);
    expect(body(answer).report).toEqual({ id: 4, x: 200, y: -200 });
    expect(buildings(infernoSave())["4"]).toEqual({ ...before, X: 200, Y: -200 });
    expect(purse()).toEqual(PURSE);
  });

  test("onto another building: 409 placement; off the plot: outOfBounds; an unknown id: 400", async () => {
    const onto = await inInferno(yardMoveAction, { id: 2, x: 130, y: 0 });
    expect(onto.status).toBe(409);
    expect(body(onto)).toMatchObject({ reason: "placement", placement: "overlap", with: 4 });

    const off = await inInferno(yardMoveAction, { id: 2, x: 3000, y: 0 });
    expect(off.status).toBe(409);
    expect(body(off)).toMatchObject({ reason: "placement", placement: "outOfBounds" });

    const unknown = await inInferno(yardMoveAction, { id: 77, x: 200, y: 200 });
    expect(unknown.status).toBe(400);
  });

  test("a building may move onto its own old footprint (it does not block itself)", async () => {
    const answer = await inInferno(yardMoveAction, { id: 1, x: -110, y: 10 });
    expect(answer.status).toBe(200);
  });

  test("the Trojan Horse never moves", async () => {
    const yard = { "0": { id: 0, t: 14, X: 0, Y: 0, l: 10 }, "9": { id: 9, t: 27, X: 300, Y: 300 } };
    db.rows.set(MAIN, mainRow({ buildingdata: yard }));
    const answer = await call(yardMoveAction, { id: 9, x: 200, y: 200 });
    expect(answer.status).toBe(409);
    expect(body(answer).reason).toBe("immobile");
  });

  test("works on the main yard too", async () => {
    const answer = await call(yardMoveAction, { id: 0, x: 100, y: 100 });
    expect(answer.status).toBe(200);
    expect(buildings(mainSave())["0"]).toMatchObject({ X: 100, Y: 100 });
  });
});

describe("the catch-up an Inferno action runs", () => {
  test("is the Inferno's: harvesters fill at the Inferno rates", async () => {
    const bone = productionOf(1, "inferno")!;
    db.rows.set(INFERNO, infernoRow({ savetime: now() - 100 }));
    await inInferno(yardStateAction);
    // Ten 10-second cycles of 2 Bone (`INFERNOYARDPROPS.as:22`), give or take the clock's second.
    const st = Number(buildings(infernoSave())["2"]!.st);
    expect(st).toBeGreaterThanOrEqual(10 * bone.produce[0]!);
    expect(st).toBeLessThanOrEqual(11 * bone.produce[0]!);
    // Nothing banked: the purse waits for the bank (WP 1.16).
    expect(purse()).toEqual(PURSE);
  });

  test("a Resource Pod it finishes raises the main yard's Inferno caps", async () => {
    const pods = infernoStartBuildingData() as unknown as Record<string, Row>;
    pods["6"] = { id: 6, t: 6, l: 0, X: 200, Y: 200, cB: 5, cL: 5 };
    db.rows.set(INFERNO, infernoRow({ savetime: now() - 100, buildingdata: pods }));
    await inInferno(yardStateAction);
    const three = START_CAP + siloCapacity(1, "inferno");
    expect(caps()).toEqual({ r1max: three, r2max: three, r3max: three, r4max: three });
    expect(purse()).toEqual(PURSE);
  });
});

describe("the Inferno tables the rules read", () => {
  test("storage cap: Inferno Resource Pods, the yard's own packing, no outposts", () => {
    const yard = { type: "inferno", buildingdata: infernoStartBuildingData() };
    expect(storageCap(yard)).toBe(START_CAP);
    expect(storageCap({ ...yard, storedata: { BIP: { q: 2 } } })).toBe(Math.floor(START_CAP * 1.2));
    expect(storageCap({ ...yard, outposts: [[1, 2, "3"]] })).toBe(START_CAP);
  });

  test("footprints: the Under Hall is 160 x 160 and the Academy 80 x 80 in the Inferno", () => {
    expect(footprintOf(14, "inferno")).toMatchObject({ w: 160, h: 160 });
    expect(footprintOf(26, "inferno")).toMatchObject({ w: 80, h: 80 });
    expect(footprintOf(14)).toMatchObject({ w: 130, h: 130 });
  });

  test("the Inferno counts its own bought workers; the expansion is the Inferno shop's ENLI", () => {
    expect(workerCount({}, "inferno")).toBe(1);
    expect(workerCount({ BEW: { q: 4 } }, "inferno")).toBe(5);
    expect(workerCount({ BEW: { q: 9 } }, "inferno")).toBe(5);
    expect(workerCount({ BEW: { q: 4 } }, "outpost")).toBe(1);
    expect(currentExpansion({ ENL: { q: 3 } }, "inferno")).toBe(0);
    expect(currentExpansion({ ENLI: { q: 2 } }, "inferno")).toBe(2);
    expect(currentExpansion({ ENLI: { q: 2 } })).toBe(0);
  });

  test("a recycle refund is half the Inferno levels' price", () => {
    const pod = { id: 4, t: 6, l: 3 } as unknown as BuildingData;
    const steps = costOf(6, "inferno")!.costs.slice(0, 3);
    const half = (i: number) => Math.floor(steps.reduce((sum, step) => sum + Number(step[i]), 0) / 2);
    expect(refundOf(pod, "inferno")).toEqual({ r1: half(0), r2: half(1), r3: half(2), r4: half(3) });
  });
});

// WP 1.16: banking, repairs, Shiny finishes and fortification on the Inferno yard.

const INFERNO_CANNON = 130;
const WALL = 17;
const TRAP = 24;

/** The Inferno start layout with the Under Hall at `uhLevel`, plus `extra`. */
const layout = (uhLevel: number, extra: Record<string, Row> = {}) =>
  ({
    ...infernoStartBuildingData(),
    "1": { id: 1, t: 14, X: -100, Y: 0, l: uhLevel },
    ...extra,
  }) as unknown as Record<string, BuildingData>;

/** The Inferno yard with these buildings, saved just now so nothing produces or heals. */
const yardWith = (buildingdata: Record<string, BuildingData>, overrides: Row = {}) =>
  db.rows.set(INFERNO, infernoRow({ buildingdata, savetime: now(), ...overrides }));

/** The start layout with the harvesters' buffers holding `bone` and `coal`. */
const withBuffers = (bone: number, coal = 0) => {
  const yard = layout(1);
  yard["2"] = { ...yard["2"]!, st: bone } as BuildingData;
  yard["3"] = { ...yard["3"]!, st: coal } as BuildingData;
  return yard;
};

const infernoPoints = () => Number(infernoSave().points);

describe("banking in the Inferno (POST /bm/yard/bank)", () => {
  test("a harvester's Bone goes into the Inferno purse; half its amount in points on the Inferno row", async () => {
    yardWith(withBuffers(500));
    const answer = await inInferno(yardBankAction, { ids: "[2]" });
    expect(answer.status).toBe(200);
    expect(purse()).toEqual({ ...PURSE, r1: PURSE.r1 + 500 });
    expect(buildings(infernoSave())["2"]!.st).toBe(0);
    // Flash sets the tutorial to its end stage in the Inferno (`BASE.as:1072-1074`): half points.
    expect(infernoPoints()).toBe(250);
    expect(mainSave().points).toBe("100");
    expect(mainSave().resources).toEqual(POOL);
    // The surface bank goals (BK1-BK4) do not count it; the Inferno quests' IBK1-IBK4 do (WP 4.1).
    const counters = (mainSave().onboarding as { counters: Record<string, number> }).counters;
    expect(counters.bestBank).toBe(0);
    expect(counters.infernoBestBank).toBe(500);
    expect(infernoSave().onboarding).toBeUndefined();
  });

  test("Collect all banks both harvesters", async () => {
    yardWith(withBuffers(300, 200));
    const answer = await inInferno(yardBankAction, { all: 1 });
    expect(answer.status).toBe(200);
    expect(purse()).toEqual({ ...PURSE, r1: PURSE.r1 + 300, r2: PURSE.r2 + 200 });
  });

  test("only up to the Inferno cap; the rest stays in the buffer", async () => {
    db.rows.set(MAIN, mainRow({ iresources: { ...PURSE, r1: START_CAP - 100 } }));
    yardWith(withBuffers(500));
    const answer = await inInferno(yardBankAction, { ids: "[2]" });
    expect(answer.status).toBe(200);
    expect(purse().r1).toBe(START_CAP);
    expect(buildings(infernoSave())["2"]!.st).toBe(400);
    expect((body(answer).report.banked as Row).r1).toBe(100);
    expect((body(answer).report.leftInBuffers as Row).r1).toBe(400);
  });

  test("a purse already over the cap is left where it is", async () => {
    db.rows.set(MAIN, mainRow({ iresources: { ...PURSE, r1: START_CAP + 5000 } }));
    yardWith(withBuffers(500));
    await inInferno(yardBankAction, { ids: "[2]" });
    expect(purse().r1).toBe(START_CAP + 5000);
    expect(buildings(infernoSave())["2"]!.st).toBe(500);
  });
});

describe("repairing in the Inferno", () => {
  test("repair times come from the Inferno props table", () => {
    expect(INFERNO_REPAIR_TIMES[HOUSING_BUNKER]).toEqual([100, 200, 300, 400, 500, 600]);
    expect(REPAIR_TIMES[HOUSING_BUNKER]).toBeUndefined();
    expect(INFERNO_REPAIR_TIMES[INFERNO_CANNON]).toEqual([360, 720, 1440, 2880, 5760, 11520, 23000]);
  });

  const BUNKER_MAX = maxHp(HOUSING_BUNKER, 1, "inferno");
  const damagedBunker = (extra: Row = {}) =>
    layout(1, { "6": { id: 6, t: HOUSING_BUNKER, X: 200, Y: 200, l: 1, hp: 1000, ...extra } });

  test("repair starts a free repair on the damaged building", async () => {
    yardWith(damagedBunker(), { buildinghealthdata: { "6": 1000 } });
    const answer = await inInferno(yardRepairAction, { ids: "[6]" });
    expect(answer.status).toBe(200);
    expect(buildings(infernoSave())["6"]!.rE).toBe(1);
    expect(mainSave().credits).toBe(1000);
    expect(purse()).toEqual(PURSE);
  });

  test("the catch-up heals at the Inferno rate: a Housing Bunker heals in 100 s, not an hour", async () => {
    const rate = Math.ceil(BUNKER_MAX / 100);
    expect(rate).toBeGreaterThan(Math.ceil(BUNKER_MAX / 3600));
    yardWith(damagedBunker({ rE: 1 }), { buildinghealthdata: { "6": 1000 }, savetime: now() - 50 });
    await inInferno(yardStateAction);
    const health = (infernoSave().buildinghealthdata as Record<string, number>)["6"]!;
    // 50 seconds of healing, give or take the clock's second.
    expect(health).toBeGreaterThanOrEqual(1000 + 50 * rate);
    expect(health).toBeLessThanOrEqual(1000 + 51 * rate);
  });

  test("repair now: a few seconds left is free, and the building is whole", async () => {
    // (max - 1000) / rate seconds left, under the 5 free minutes.
    expect(Math.trunc((BUNKER_MAX - 1000) / Math.ceil(BUNKER_MAX / 100))).toBeLessThanOrEqual(300);
    yardWith(damagedBunker({ rE: 1 }), { buildinghealthdata: { "6": 1000 } });
    const answer = await inInferno(yardRepairInstantAction);
    expect(answer.status).toBe(200);
    expect(mainSave().credits).toBe(1000);
    const bunker = buildings(infernoSave())["6"]!;
    expect(bunker.hp).toBeUndefined();
    expect(bunker.rE).toBeUndefined();
    expect(infernoSave().buildinghealthdata).toEqual({});
  });
});

describe("the account's free speed-ups in the Inferno (owner, 9 Dec 2026)", () => {
  /** Inferno Cannons building, by id, each with this many seconds left. */
  const building = (left: Record<string, number>) =>
    layout(
      1,
      Object.fromEntries(
        Object.entries(left).map(([id, seconds], i) => [
          id,
          { id: Number(id), t: INFERNO_CANNON, X: 200 + 80 * i, Y: 200, cB: seconds, cL: seconds },
        ])
      )
    );
  /** The main yard keeping these free speed-ups, beside its own store data. */
  const keeping = (free: Row) => db.rows.set(MAIN, mainRow({ storedata: { BEW: { q: 4 }, BIP: { q: 5 }, ...free } }));
  const mainStore = () => mainSave().storedata as Row;
  const spend = (id: number, item = "SP2") => inInferno(yardSpeedupAction, { id, item });

  test("a free −1 h kept on the main yard finishes a short Inferno job; the main count goes down by one", async () => {
    keeping({ FREESP2: { q: 2 } });
    yardWith(building({ "6": 1500 }));
    const answer = await spend(6);

    expect(answer.status).toBe(200);
    expect(body(answer).report).toMatchObject({ item: "SP2", credits: 0, free: true, freeLeft: 1, remaining: 0 });
    expect(mainStore().FREESP2).toEqual({ q: 1 });
    // The rest of the main yard's store is untouched, and no Shiny is taken.
    expect(mainStore().BEW).toEqual({ q: 4 });
    expect(mainSave().credits).toBe(1000);
    expect(levelOf(buildings(infernoSave())["6"] as unknown as BuildingData)).toBe(1);
    // Nothing is kept on the Inferno row: it stays the main yard's.
    // Only the beta 12 grant's mark (`compoundGrant.ts`).
    expect(infernoSave().storedata).toEqual({ CPD6: expect.anything() });
    // The answer shows the account's count, not the main yard's other store data.
    expect(body(answer).storedata).toEqual({ FREESP2: { q: 1 }, CPD6: expect.anything() });
  });

  test("a free −2 h takes two hours off a long Inferno job", async () => {
    keeping({ FREESP3: { q: 1 } });
    yardWith(building({ "6": 10_000 }));
    const answer = await spend(6, "SP3");

    expect(answer.status).toBe(200);
    expect(body(answer).report).toMatchObject({ item: "SP3", credits: 0, free: true, freeLeft: 0 });
    expect(mainStore().FREESP3).toEqual({ q: 0 });
    expect(mainSave().credits).toBe(1000);
    const left = Number(buildings(infernoSave())["6"]!.cB);
    expect(left).toBeLessThanOrEqual(10_000 - 7200);
    expect(left).toBeGreaterThan(10_000 - 7200 - 5);
  });

  test("each request spends exactly one; with none left a short job is refused again", async () => {
    keeping({ FREESP2: { q: 2 } });
    yardWith(building({ "6": 1500, "7": 1500, "8": 1500 }));

    expect((await spend(6)).status).toBe(200);
    expect(mainStore().FREESP2).toEqual({ q: 1 });
    expect((await spend(7)).status).toBe(200);
    expect(mainStore().FREESP2).toEqual({ q: 0 });

    const refused = await spend(8);
    expect(refused.status).toBe(409);
    expect(body(refused).reason).toBe("itemRefused");
    expect(mainStore().FREESP2).toEqual({ q: 0 });
    expect(mainSave().credits).toBe(1000);
    expect(buildings(infernoSave())["8"]!.cB).toBeDefined();
  });

  test("none kept: the bought −1 h keeps its rule, refused under an hour and 20 Shiny over it", async () => {
    yardWith(building({ "6": 1500, "7": 5000 }));
    const short = await spend(6);
    expect(short.status).toBe(409);
    expect(body(short).reason).toBe("itemRefused");

    const long = await spend(7);
    expect(long.status).toBe(200);
    expect(body(long).report).toMatchObject({ item: "SP2", credits: 20 });
    expect(mainSave().credits).toBe(1000 - 20);
    expect(mainStore().FREESP2).toBeUndefined();
  });

  test("two requests at the same time with one kept: one is free, the other refused, never spent twice", async () => {
    keeping({ FREESP2: { q: 1 } });
    yardWith(building({ "6": 1500, "7": 1500 }));

    // The first request holds the main row while the second queues behind it.
    let releaseMain!: () => void;
    const mainHeld = new Promise<void>((resolve) => (releaseMain = resolve));
    db.hold.set(MAIN, () => mainHeld);
    const first = spend(6);
    const second = spend(7);
    await Promise.resolve();
    releaseMain();

    const answers = await Promise.all([first, second]);
    expect(answers.map((answer) => answer.status).sort()).toEqual([200, 409]);
    expect(mainStore().FREESP2).toEqual({ q: 0 });
    expect(mainSave().credits).toBe(1000);
    const finished = ["6", "7"].filter((id) => buildings(infernoSave())[id]!.cB === undefined);
    expect(finished).toHaveLength(1);
  });

  test("two at once with two kept: both free, the count goes down by exactly two", async () => {
    keeping({ FREESP2: { q: 2 } });
    yardWith(building({ "6": 1500, "7": 1500 }));
    const answers = await Promise.all([spend(6), spend(7)]);

    expect(answers.map((answer) => answer.status)).toEqual([200, 200]);
    expect(answers.map((answer) => (body(answer).report as Row).freeLeft).sort()).toEqual([0, 1]);
    expect(mainStore().FREESP2).toEqual({ q: 0 });
    expect(mainSave().credits).toBe(1000);
  });

  test("one on the main yard and one in the Inferno at the same time share the one count", async () => {
    keeping({ FREESP2: { q: 1 } });
    const main = mainRow({ storedata: { BEW: { q: 4 }, FREESP2: { q: 1 } } });
    (main.buildingdata as Record<string, Row>)["5"] = { id: 5, t: 20, X: 100, Y: 100, l: 1, cU: 1500, cL: 1500 };
    db.rows.set(MAIN, main);
    yardWith(building({ "6": 1500 }));

    const answers = await Promise.all([call(yardSpeedupAction, { id: 5, item: "SP2" }), spend(6)]);
    expect(answers.map((answer) => answer.status).sort()).toEqual([200, 409]);
    expect(mainStore().FREESP2).toEqual({ q: 0 });
    expect(mainSave().credits).toBe(1000);
  });

  test("the Inferno's answers show the main yard's count", async () => {
    keeping({ FREESP2: { q: 3 }, FREESP3: { q: 1 } });
    yardWith(layout(1), { storedata: { BEW: { q: 2 } } });
    const state = body(await inInferno(yardStateAction)).storedata;
    expect(state).toEqual({ BEW: { q: 2 }, FREESP2: { q: 3 }, FREESP3: { q: 1 }, CPD6: expect.anything() });
  });
});

describe("Shiny finishes in the Inferno", () => {
  test("speed-up finishes an Inferno Cannon for the player's Shiny; the Inferno table's points", async () => {
    yardWith(layout(1, { "6": { id: 6, t: INFERNO_CANNON, X: 200, Y: 200, cB: 900, cL: 900 } }));
    const answer = await inInferno(yardSpeedupAction, { id: 6, item: "SP4" });
    expect(answer.status).toBe(200);
    expect(mainSave().credits).toBe(1000 - timeCost(900));
    const cannon = buildings(infernoSave())["6"]!;
    expect(levelOf(cannon as unknown as BuildingData)).toBe(1);
    expect(cannon.cB).toBeUndefined();
    // The Inferno Cannon has no main-table row: these points are the Inferno table's.
    expect(infernoPoints()).toBe(pointsForBuild(costOf(INFERNO_CANNON, "inferno")!.costs[0]!));
    expect(infernoPoints()).toBeGreaterThan(0);
    expect(mainSave().points).toBe("100");
  });

  test("instant build prices from the Inferno table", async () => {
    yardWith(layout(1));
    const answer = await inInferno(yardInstantBuildAction, { type: INFERNO_CANNON, x: 200, y: 200 });
    expect(answer.status).toBe(200);
    expect(mainSave().credits).toBe(1000 - instantBuildPrice(INFERNO_CANNON, "inferno"));
    expect(infernoPoints()).toBe(pointsForBuild(costOf(INFERNO_CANNON, "inferno")!.costs[0]!));
    const cannon = Object.values(buildings(infernoSave())).find((b) => b.t === INFERNO_CANNON)!;
    expect(cannon).toMatchObject({ X: 200, Y: 200 });
    expect(levelOf(cannon as unknown as BuildingData)).toBe(1);
    expect(purse()).toEqual(PURSE);
  });

  test("instant upgrade: gated by the Under Hall, priced from the Inferno table", async () => {
    const cannon = { "6": { id: 6, t: INFERNO_CANNON, X: 200, Y: 200, l: 1 } };
    yardWith(layout(1, cannon));
    const gated = await inInferno(yardInstantUpgradeAction, { id: 6 });
    expect(gated.status).toBe(409);
    expect(mainSave().credits).toBe(1000);

    yardWith(layout(2, cannon));
    const answer = await inInferno(yardInstantUpgradeAction, { id: 6 });
    expect(answer.status).toBe(200);
    expect(mainSave().credits).toBe(1000 - instantUpgradePrice(INFERNO_CANNON, 1, "inferno"));
    expect(buildings(infernoSave())["6"]!.l).toBe(2);
    expect(infernoPoints()).toBe(pointsForUpgrade(costOf(INFERNO_CANNON, "inferno")!.costs[1]!));
  });
});

describe("fortifying in the Inferno", () => {
  test("only Brimstone runes (beta 12): a harvester refuses 400 notFortifiable, the rune buildings want Under Hall 7, and no fortification to cancel", async () => {
    const yard = layout(2, { "6": { id: 6, t: SHARPSHOOTER, X: 200, Y: 200, l: 1 } });
    yardWith(yard);
    const before = structuredClone(infernoSave());
    const harvester = await inInferno(yardFortifyAction, { id: 2 });
    expect(harvester.status).toBe(400);
    expect(body(harvester).reason).toBe("notFortifiable");
    // The Under Hall, a Resource Pod and a Sharpshooter take runes, from Under Hall 7.
    for (const id of [1, 4, 6]) {
      const answer = await inInferno(yardFortifyAction, { id });
      expect(answer.status).toBe(409);
      expect(body(answer).reason).toBe("townHall");
    }
    const cancel = await inInferno(yardCancelFortifyAction, { id: 6 });
    expect(cancel.status).toBe(409);
    expect(body(cancel).reason).toBe("notFortifying");
    expect(buildings(infernoSave())).toEqual(buildings(before));
    expect(purse()).toEqual(PURSE);
  });
});

describe("walls and traps in the Inferno", () => {
  for (const type of [WALL, TRAP]) {
    test(`type ${type}: built at once from the Inferno purse once the Under Hall allows it`, async () => {
      yardWith(layout(1));
      const refused = await inInferno(yardBuildAction, { type, x: 200, y: 200 });
      expect(refused.status).toBe(409);
      expect(purse()).toEqual(PURSE);

      yardWith(layout(2));
      const step = stepOf(type);
      const answer = await inInferno(yardBuildAction, { type, x: 200, y: 200 });
      expect(answer.status).toBe(200);
      const built = Object.values(buildings(infernoSave())).find((b) => b.t === type)!;
      expect(levelOf(built as unknown as BuildingData)).toBe(1);
      expect(built.cB).toBeUndefined();
      expect(purse()).toEqual({
        r1: PURSE.r1 - step.r1,
        r2: PURSE.r2 - step.r2,
        r3: PURSE.r3 - step.r3,
        r4: PURSE.r4 - step.r4,
      });
      expect(infernoPoints()).toBe(pointsForBuild(costOf(type, "inferno")!.costs[0]!));
    });
  }

  test("a trap does not upgrade on its own: the Yard Planner re-arms it, as on the main yard (owner decision 2026-10-29)", async () => {
    yardWith(layout(3, { "7": { id: 7, t: TRAP, X: 300, Y: 200, l: 1 } }));
    const before = structuredClone(infernoSave());
    const answer = await inInferno(yardUpgradeAction, { id: 7 });
    expect(answer.status).toBe(400);
    expect(body(answer).reason).toBe("useBatchRoute");
    expect(infernoSave().buildingdata).toEqual(before.buildingdata);
    expect(purse()).toEqual(PURSE);
  });

  test("a wall upgrades one at a time like any building, paid from the Inferno purse (owner, beta 8)", async () => {
    yardWith(layout(3, { "6": { id: 6, t: WALL, X: 200, Y: 200, l: 1 } }));
    const answer = await inInferno(yardUpgradeAction, { id: 6 });
    expect(answer.status).toBe(200);
    expect(buildings(infernoSave())["6"]).toMatchObject({ t: WALL, l: 2 });
    const [r1, r2, r3, r4] = costOf(WALL, "inferno")!.costs[1]!;
    expect(purse()).toEqual({ r1: PURSE.r1 - r1, r2: PURSE.r2 - r2, r3: PURSE.r3 - r3, r4: PURSE.r4 - r4 });
    expect(infernoPoints()).toBeGreaterThan(0);
  });
});

const YARD_PLANNER = 10;

describe("the Yard Planner in the Inferno (owner decision 2026-10-29)", () => {
  const RICH = { r1: 600_000, r2: 600_000, r3: 600_000, r4: 600_000 };
  /** Three level 6 Resource Pods: room for the planner's 250,000 Bone and Coal. */
  const pods = {
    "20": { id: 20, t: 6, X: 300, Y: -300, l: 6 },
    "21": { id: 21, t: 6, X: 300, Y: -200, l: 6 },
    "22": { id: 22, t: 6, X: 300, Y: -100, l: 6 },
  };
  const withoutStartPods = (uhLevel: number) => {
    const yard = layout(uhLevel, pods) as Record<string, Row>;
    for (const [key, one] of Object.entries(yard)) if (one.t === 6 && !(key in pods)) delete yard[key];
    return yard as unknown as Record<string, BuildingData>;
  };

  test("waits for Under Hall 3, then is built from the Inferno purse at Flash's price: 250,000 Bone and Coal, 12 hours", async () => {
    db.rows.set(MAIN, mainRow({ iresources: { ...RICH } }));
    yardWith(withoutStartPods(2));
    const gated = await inInferno(yardBuildAction, { type: YARD_PLANNER, x: 200, y: 200 });
    expect(gated.status).toBe(409);
    expect(body(gated)).toMatchObject({ reason: "townHall", townHall: { have: 2, need: 3 } });
    expect(purse()).toEqual(RICH);

    yardWith(withoutStartPods(3));
    const step = stepOf(YARD_PLANNER);
    expect(step).toEqual({ r1: 250_000, r2: 250_000, r3: 0, r4: 0, time: 43_200 });
    const answer = await inInferno(yardBuildAction, { type: YARD_PLANNER, x: 200, y: 200 });
    expect(answer.status).toBe(200);
    expect(purse()).toEqual({ ...RICH, r1: RICH.r1 - 250_000, r2: RICH.r2 - 250_000 });
    // The main yard's pool is untouched.
    expect(mainSave().resources).toEqual(POOL);
    const built = Object.values(buildings(infernoSave())).find((b) => b.t === YARD_PLANNER)!;
    expect(built.cB).toBeDefined();
  });

  test("one per Inferno yard", async () => {
    db.rows.set(MAIN, mainRow({ iresources: { ...RICH } }));
    yardWith({ ...withoutStartPods(6), "30": { id: 30, t: YARD_PLANNER, X: 200, Y: 200, l: 1 } } as unknown as Record<string, BuildingData>);
    const answer = await inInferno(yardBuildAction, { type: YARD_PLANNER, x: -300, y: 300 });
    expect(answer.status).toBe(409);
    expect(body(answer)).toMatchObject({ reason: "limit", limit: { have: 1, allowed: 1 } });
    expect(purse()).toEqual(RICH);
  });
});

// WP 1.17: workers and the Inferno shop.

const buy = (item: string) => inInferno(yardShopBuyAction, { item });
const infernoStore = () => infernoSave().storedata as Record<string, Row>;

describe("buying workers in the Inferno (owner decision I3)", () => {
  test("1 free, then 250 / 500 / 1,000 / 2,000 Shiny from the shared purse; sold out at 5", async () => {
    db.rows.set(MAIN, mainRow({ credits: 5000 }));
    let credits = 5000;
    for (const [n, price] of [250, 500, 1000, 2000].entries()) {
      const answer = await buy("BEW");
      expect(answer.status).toBe(200);
      expect(body(answer).report).toMatchObject({ item: "BEW", credits: price, q: n + 1, endsAt: null });
      credits -= price;
      expect(mainSave().credits).toBe(credits);
    }
    expect(infernoStore().BEW).toEqual({ q: 4 });
    expect(workerCount(infernoStore(), "inferno")).toBe(5);

    const fifth = await buy("BEW");
    expect(fifth.status).toBe(409);
    expect(body(fifth).reason).toBe("soldOut");
    expect(mainSave().credits).toBe(1250);

    const state = body(await inInferno(yardStateAction));
    expect(state.workers).toEqual({ total: 5, busy: 0 });
  });

  test("the Inferno's ladder is its own: the main yard's workers do not count there, and stay the main yard's", async () => {
    const answer = await buy("BEW");
    expect(body(answer).report).toMatchObject({ credits: 250, q: 1 });
    expect(mainSave().storedata).toEqual({ BEW: { q: 4 }, BIP: { q: 5 } });
    expect(mainSave().credits).toBe(750);
    expect(infernoSave().credits).toBe(0);
    // The main yard's own ladder is still sold out, and leaves the Inferno's alone.
    const main = await call(yardShopBuyAction, { item: "BEW" });
    expect(main.status).toBe(409);
    expect(body(main).reason).toBe("soldOut");
    expect(infernoStore().BEW).toEqual({ q: 1 });
  });

  test("a bought worker runs a second build at once", async () => {
    await buy("BEW");
    expect((await inInferno(yardBuildAction, { type: SHARPSHOOTER, x: 200, y: 200 })).status).toBe(200);
    expect((await inInferno(yardBuildAction, { type: SHARPSHOOTER, x: 200, y: 300 })).status).toBe(200);
    expect(body(await inInferno(yardStateAction)).workers).toEqual({ total: 2, busy: 2 });
  });

  test("Shiny is shared: short of it, 409 credits and nothing written", async () => {
    db.rows.set(MAIN, mainRow({ credits: 249 }));
    const before = structuredClone(infernoSave());
    const short = await buy("BEW");
    expect(short.status).toBe(409);
    expect(body(short).reason).toBe("credits");
    expect(infernoSave()).toEqual(before);
    expect(mainSave().credits).toBe(249);
  });
});

describe("the Inferno shop (STORE.as:210)", () => {
  test("only the Inferno store's items are sold there: 400 notForSale for the rest", async () => {
    for (const item of ["BST", "ENL", "POD", "CLOD", "HOD", "EXH", "TOD", "MOD", "BLK2", "BLK4", "BR11", "BR43"]) {
      const answer = await buy(item);
      expect(answer.status).toBe(400);
      expect(body(answer).reason).toBe("notForSale");
    }
    expect(infernoStore()).toEqual({});
    expect(mainSave().credits).toBe(1000);
  });

  test("its resource packs (BR13I) fill the Inferno purse to the Inferno cap (issue #393)", async () => {
    db.rows.set(MAIN, mainRow({ iresources: { ...PURSE, r1: START_CAP - 100 } }));
    const answer = await buy("BR13I");
    expect(answer.status).toBe(200);
    expect(body(answer).report).toMatchObject({ item: "BR13I", amount: 100, credits: 5, inferno: true });
    expect(purse().r1).toBe(START_CAP);
    expect(mainSave().credits).toBe(995);
    expect(infernoStore()).toEqual({ CPD6: expect.anything() });
  });

  test("the Inferno's own items are not sold on the main yard", async () => {
    for (const item of ["ENLI", "BLK2I", "BLK3I", "HODI", "HOD2I", "HOD3I", "EXHI", "TODI"]) {
      const answer = await call(yardShopBuyAction, { item });
      expect(answer.status).toBe(400);
      expect(body(answer).reason).toBe("notForSale");
    }
    expect(mainSave().credits).toBe(1000);
  });

  test("More Yardage (ENLI): 50 to 250 in five steps, on the Inferno row", async () => {
    db.rows.set(MAIN, mainRow({ credits: 2000 }));
    for (const [n, price] of [50, 100, 150, 200, 250].entries()) {
      expect(body(await buy("ENLI")).report).toMatchObject({ credits: price, q: n + 1 });
    }
    expect(currentExpansion(infernoStore(), "inferno")).toBe(5);
    expect(body(await buy("ENLI")).reason).toBe("soldOut");
    expect(mainSave().credits).toBe(2000 - 750);
  });

  test("Improved Packing Skills (BIP) is the Inferno yard's own and raises the Inferno cap", async () => {
    const answer = await buy("BIP");
    expect(body(answer).report).toMatchObject({ credits: 50, q: 1 });
    expect(infernoStore().BIP).toEqual({ q: 1 });
    expect(mainSave().storedata).toEqual({ BEW: { q: 4 }, BIP: { q: 5 } });
    const caps = body(await inInferno(yardStateAction)).caps as Record<string, number>;
    expect(caps.r1).toBeGreaterThan(START_CAP);
  });

  test("Granite Blocks (BLK2I) raise every Block for 3 Shiny each, at any Under Hall level (beta 8)", async () => {
    const walls = {
      "6": { id: 6, t: WALL, X: 200, Y: 200, l: 1 },
      "7": { id: 7, t: WALL, X: 240, Y: 200, l: 1 },
    };
    yardWith(layout(2, walls));
    const answer = await buy("BLK2I");
    expect(answer.status).toBe(200);
    expect(body(answer).report).toMatchObject({ item: "BLK2I", credits: 6, tier: 2, blocks: 2 });
    expect(mainSave().credits).toBe(1000 - 6);
    expect(buildings(infernoSave())["6"]).toMatchObject({ l: 2 });
    expect(buildings(infernoSave())["7"]).toMatchObject({ l: 2 });
    expect(infernoPoints()).toBe(2 * pointsForUpgrade(costOf(WALL, "inferno")!.costs[1]!));
    expect(purse()).toEqual(PURSE);
    expect(body(await buy("BLK2I")).reason).toBe("nothingToUpgrade");
  });

  test("Forged Steel Blocks (BLK3I) cost 3 + 6 from level 1, at any Under Hall level (beta 8)", async () => {
    const walls = { "6": { id: 6, t: WALL, X: 200, Y: 200, l: 1 } };
    yardWith(layout(1, walls));
    expect(body(await buy("BLK3I")).report).toMatchObject({ credits: 9, tier: 3, blocks: 1 });
    expect(buildings(infernoSave())["6"]).toMatchObject({ l: 3 });
  });

  test("the Inferno's Hatchery Overdrives (HODI, HOD2I, HOD3I): 30 / 50 / 100, an hour, one at a time", async () => {
    const first = await buy("HODI");
    expect(body(first).report).toMatchObject({ item: "HODI", credits: 30, q: 1 });
    const entry = infernoStore().HODI!;
    expect(Number(entry.e) - Number(entry.s)).toBe(3600);
    const second = await buy("HOD3I");
    expect(second.status).toBe(409);
    expect(body(second).reason).toBe("alreadyActive");
    expect(body(second)).toMatchObject({ item: "HODI" });
    expect(mainSave().credits).toBe(970);
  });

  test("Housing Expansion (EXHI): 375, a day, not bought again while it runs", async () => {
    expect(body(await buy("EXHI")).report).toMatchObject({ credits: 375, q: 1 });
    expect(body(await buy("EXHI")).reason).toBe("alreadyActive");
    expect(mainSave().credits).toBe(625);
  });

  test("Tower Overdrive (TODI): 600, a day, restarted when bought again; the yard's towers defend with it", async () => {
    db.rows.set(MAIN, mainRow({ credits: 1200 }));
    expect(body(await buy("TODI")).report).toMatchObject({ credits: 600, q: 1 });
    expect(body(await buy("TODI")).report).toMatchObject({ credits: 600, q: 1 });
    expect(mainSave().credits).toBe(0);
    expect(storeBuffs(infernoStore(), now(), "defender")).toEqual({ towerDamage: 86_400 });
    expect(storeBuffs(infernoStore(), now(), "attacker")).toBeUndefined();
  });

  test("damage protection (PRO1) protects the Inferno yard, not the main yard", async () => {
    const t = now();
    const answer = await buy("PRO1");
    expect(answer.status).toBe(200);
    expect(body(answer).report).toMatchObject({ item: "PRO1", credits: 32, q: 1 });
    expect(Number(infernoSave().protected)).toBeGreaterThanOrEqual(t + 86400);
    expect(Number(mainSave().protected ?? 0)).toBe(0);
    expect(mainSave().credits).toBe(968);
  });
});
