import { beforeEach, describe, expect, test } from "bun:test";
import { LockMode, type EntityManager } from "@mikro-orm/core";
import type { User } from "../../database/models/user.model.js";
import { costOf } from "../../game-data/buildingCosts.js";
import { getCurrentDateTime } from "../../utils/getCurrentDateTime.js";
import { yardArmTrapsAction } from "./armTraps.js";
import { yardBuildAction } from "./build.js";
import { yardMoveAction } from "./move.js";
import { yardRecycleAction } from "./recycle.js";
import { runYardAction, type YardAnswer } from "./yardAction.js";

/**
 * Used traps (owner, 22 Dec 2026) through the real wrapper: armed for their
 * build price, once, and never for free; moved, recycled and counted like any
 * building. The database is one in-memory row whose write lock makes
 * concurrent requests wait, as Postgres does (`yardAction.test.ts`).
 */

type Row = Record<string, unknown>;

const db = { row: null as Row | null, tail: Promise.resolve() as Promise<void> };

const em = {
  async transactional<T>(cb: (fork: unknown) => Promise<T>): Promise<T> {
    let release: (() => void) | undefined;
    let entity: Row | null = null;
    const fork = {
      async findOne(_entity: unknown, _where: unknown, options?: { lockMode?: LockMode }) {
        if (options?.lockMode === LockMode.PESSIMISTIC_WRITE) {
          const previous = db.tail;
          db.tail = new Promise<void>((resolve) => (release = resolve));
          await previous;
        }
        entity = db.row && structuredClone(db.row);
        return entity;
      },
      async flush() {},
    };
    try {
      const result = await cb(fork);
      if (entity) db.row = structuredClone(entity);
      return result;
    } finally {
      release?.();
    }
  },
};

const user = { userid: 2503, shiny_locked: false, save: { basesaveid: 7 } } as unknown as User;

const [BOOBY1, BOOBY2] = [
  { t: 24, X: -300, Y: 300, at: 1, id: 41 },
  { t: 24, X: -260, Y: 300, at: 2, id: 42 },
];
const HEAVY = { t: 117, X: 300, Y: 300, at: 3, id: 43 };

/** The build price of a trap, `[r1, r2, r3, r4]`. */
const priceOf = (type: number): number[] => costOf(type, "main")!.costs[0]!.slice(0, 4).map(Number);
const POOL = 1_000_000;
const poolLess = (...types: number[]) => {
  const [r1, r2, r3, r4] = [0, 1, 2, 3].map((i) => POOL - types.reduce((sum, type) => sum + priceOf(type)[i]!, 0));
  return { r1, r2, r3, r4 };
};

const rowOf = (overrides: Row = {}): Row => ({
  basesaveid: 7,
  userid: 2503,
  type: "main",
  attackid: 0,
  attacks: [],
  savetime: getCurrentDateTime(),
  credits: 0,
  points: "100000",
  basevalue: "0",
  tutorialstage: 205,
  flinger: 0,
  catapult: 0,
  resources: { r1: POOL, r2: POOL, r3: POOL, r4: POOL },
  buildingdata: {
    "0": { id: 0, t: 14, X: 0, Y: 0, l: 10 },
    "1": { id: 1, t: 24, X: -220, Y: 300 },
    // Storage enough that no cap gets in the way.
    ...Object.fromEntries([2, 3, 4, 5].map((id) => [String(id), { id, t: 6, X: 100 * id, Y: -400, l: 10 }])),
  },
  buildinghealthdata: { "41": 0, "42": 0, "43": 0 },
  firedtraps: [BOOBY1, BOOBY2, HEAVY],
  storedata: { ENL: { q: 6 } },
  monsters: {},
  lockerdata: {},
  academy: {},
  champion: [],
  mushrooms: { l: [], s: getCurrentDateTime() },
  researchdata: {},
  outposts: [],
  ...overrides,
});

const run = (action: Parameters<typeof runYardAction>[2], body: Row): Promise<YardAnswer> =>
  runYardAction(em as unknown as EntityManager, user, action, body);
const arm = (...ids: number[]) => run(yardArmTrapsAction, { ids: JSON.stringify(ids) });
const buildings = () => db.row!.buildingdata as Record<string, Row>;
const fired = () => (db.row!.firedtraps as { id: number }[]).map((trap) => trap.id);

beforeEach(() => {
  db.row = rowOf();
  db.tail = Promise.resolve();
});

describe("POST /bm/yard/traps/arm", () => {
  test("arms one on its spot under its own id for its build price, and answers the used traps left", async () => {
    const answer = await arm(41);
    expect(answer.status).toBe(200);
    expect(answer.body.report).toMatchObject({ armed: [41] });
    expect(buildings()["41"]).toEqual({ id: 41, t: 24, X: -300, Y: 300 });
    expect((db.row!.buildinghealthdata as Row)["41"]).toBeUndefined();
    expect(db.row!.resources).toMatchObject(poolLess(24));
    expect(fired()).toEqual([42, 43]);
    expect((answer.body.firedtraps as { id: number }[]).map((one) => one.id)).toEqual([42, 43]);
  });

  test("arms all, both kinds, for the sum", async () => {
    expect((await arm(41, 42, 43)).status).toBe(200);
    expect(db.row!.resources).toMatchObject(poolLess(24, 24, 117));
    expect(fired()).toEqual([]);
  });

  test("two devices at once, and the same id twice: charged once", async () => {
    const [first, second] = await Promise.all([arm(41, 41), arm(41)]);
    expect([first.status, second.status]).toEqual([200, 409]);
    expect(second.body.reason).toBe("notUsed");
    expect(db.row!.resources).toMatchObject(poolLess(24));
  });

  test("arm all beside a tap on one: that one is skipped, not charged again", async () => {
    const [, all] = await Promise.all([arm(41), arm(41, 42, 43)]);
    expect(all.body.report).toMatchObject({ armed: [42, 43] });
    expect(db.row!.resources).toMatchObject(poolLess(24, 24, 117));
  });

  test("an armed trap, a building or an unknown id is refused, and nothing is charged", async () => {
    for (const id of [1, 5, 999]) expect((await arm(id)).body.reason).toBe("notUsed");
    expect(db.row!.resources).toMatchObject(poolLess());
  });

  test("short of the whole price arms nothing (as Re-arm did), while one alone can still be armed", async () => {
    const [r1, r2, r3, r4] = priceOf(24);
    db.row = rowOf({ resources: { r1, r2, r3, r4 } });
    const all = await arm(41, 42);
    expect(all.status).toBe(409);
    expect(all.body.reason).toBe("shortfall");
    expect(fired()).toEqual([41, 42, 43]);
    expect(buildings()["41"]).toBeUndefined();
    expect((await arm(41)).status).toBe(200);
    expect(db.row!.resources).toMatchObject({ r1: 0, r2: 0, r3: 0, r4: 0 });
  });

  test("refused while the yard is under attack, and nothing is written", async () => {
    db.row = rowOf({ attackid: 42, attacks: [{ starttime: getCurrentDateTime() - 30 }] });
    const before = structuredClone(db.row);
    const answer = await arm(41);
    expect(answer.status).toBe(409);
    expect(answer.body.reason).toBe("underAttack");
    expect(db.row).toEqual(before);
  });

  test("400s ids that are not a list of building ids", async () => {
    for (const ids of [undefined, "", "41", "[]", '["a"]', "[-1]"]) {
      expect((await run(yardArmTrapsAction, { ids })).status).toBe(400);
    }
  });

  test("a yard from before Beta 13: ids given on load are the ones that arm", async () => {
    db.row = rowOf({ firedtraps: [{ t: 24, X: -300, Y: 300, at: 1 }], buildinghealthdata: {} });
    const shown = (await run(yardMoveAction, { id: "1", x: "-200", y: "300" })).body.firedtraps as { id: number }[];
    expect(shown).toHaveLength(1);
    expect((await arm(shown[0]!.id)).status).toBe(200);
    expect(fired()).toEqual([]);
  });
});

describe("a used trap in the player's own yard", () => {
  test("counts toward the limit: it cannot be bought again, and arming frees nothing", async () => {
    const allowed = costOf(24, "main")!.quantity[10]!;
    const row = rowOf();
    const data = row.buildingdata as Row;
    // Armed traps up to two under the limit; the two used Booby Traps fill it.
    for (let i = 0; i < allowed - 3; i++) {
      data[String(100 + i)] = { id: 100 + i, t: 24, X: -600 + (i % 50) * 20, Y: 400 + Math.floor(i / 50) * 20 };
    }
    db.row = row;
    const refused = await run(yardBuildAction, { type: "24", x: "-300", y: "-300" });
    expect(refused.status).toBe(409);
    expect(refused.body).toMatchObject({ reason: "limit", limit: { have: allowed, allowed } });
    expect(refused.body.error).toContain("2 of them are used");
    expect((await arm(41, 42)).status).toBe(200);
    expect((await run(yardBuildAction, { type: "24", x: "-300", y: "-300" })).body.reason).toBe("limit");
  });

  test("holds its ground until it is moved, and stays used when it moves", async () => {
    const on = { type: "24", x: "-300", y: "300" };
    expect((await run(yardBuildAction, on)).body.reason).toBe("placement");
    expect((await run(yardMoveAction, { id: "41", x: "-300", y: "340" })).status).toBe(200);
    expect(db.row!.firedtraps).toContainEqual({ ...BOOBY1, Y: 340 });
    expect(buildings()["41"]).toBeUndefined();
    expect((await run(yardBuildAction, on)).status).toBe(200);
    // And it cannot be put on a building.
    expect((await run(yardMoveAction, { id: "42", x: "0", y: "0" })).body.reason).toBe("placement");
  });

  test("recycling it gives nothing back, and arming first never pays", async () => {
    const before = structuredClone(db.row!.resources);
    const used = (await run(yardRecycleAction, { id: "41" })).body.report as { refund: Row };
    expect(used.refund).toEqual({ r1: 0, r2: 0, r3: 0, r4: 0 });
    expect(db.row!.resources).toEqual(before);
    expect(fired()).toEqual([42, 43]);

    db.row = rowOf();
    await arm(41);
    const armed = (await run(yardRecycleAction, { id: "41" })).body.report as { refund: Row };
    expect(Number(armed.refund.r1)).toBeGreaterThan(0);
    // Armed for the full price, back for half: the pool is lower, never higher.
    const pool = db.row!.resources as Record<string, number>;
    expect(Object.values(pool).reduce((sum, n) => sum + n, 0)).toBeLessThan(4 * POOL);

    // Gone for good: recycled twice gives nothing twice.
    expect((await run(yardRecycleAction, { id: "41" })).status).toBe(400);
  });

  test("points and base value: a trap going off takes none away", async () => {
    // Armed first, then the same yard with that trap used.
    const armedRow = rowOf({ firedtraps: [] });
    (armedRow.buildingdata as Row)["41"] = { id: 41, t: 24, X: -300, Y: 300 };
    db.row = armedRow;
    await run(yardMoveAction, { id: "1", x: "-200", y: "300" });
    const { points, basevalue } = db.row!;
    delete buildings()["41"];
    db.row!.firedtraps = [BOOBY1];
    const after = await run(yardMoveAction, { id: "1", x: "-220", y: "300" });
    expect(after.status).toBe(200);
    expect(db.row!.points).toBe(points as string);
    expect(db.row!.basevalue).toBe(basevalue as string);
  });
});
