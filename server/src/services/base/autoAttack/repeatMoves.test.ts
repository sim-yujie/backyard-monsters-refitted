import { beforeEach, describe, expect, mock, test } from "bun:test";
import { repeatHoldersLike } from "../../../testing/repeatHolders.js";

/**
 * Repeat attack's plan check reads only what its verdict needs (patch 10.1):
 * `repeatPlanFor` against the planner over every yard read in full
 * (`fullRepeatYards`), for an empire of 300 outposts with a few in range.
 * The rows come from a stand-in entity manager and the attack sessions from
 * an in-memory Redis, both counting what is read.
 */

const ATTACKER = 2505;
const WORLD = "w-1";
const now = () => Math.floor(Date.now() / 1000);

/* ── Redis and rows, in memory, counting reads ──────────────────────────── */

const store = new Map<string, string>();
let redisReads = 0;
/** Redis round trips: one per GET, one per MGET however many keys it names. */
let redisTrips = 0;
const fakeRedis = {
  get: async (key: string) => {
    redisReads += 1;
    redisTrips += 1;
    return store.get(key) ?? null;
  },
  mget: async (...keys: string[]) => {
    redisReads += keys.length;
    redisTrips += 1;
    return keys.map((key) => store.get(key) ?? null);
  },
};

let outpostRows: Record<string, any>[] = [];
/** Each `em.find`: how many rows it asked for, with which options. */
let finds: { asked: number; fields: readonly string[] | undefined; identityMap: boolean }[] = [];
/** Each holder query (`HOLDERS_SQL`): how many outposts it asked about, and how many it named. */
let holderAsks: { asked: number; named: number }[] = [];

mock.module("../../../server.js", () => ({
  redis: fakeRedis,
  postgres: {
    em: {
      find: async (_entity: unknown, where: { baseid?: { $in?: string[] }; saveuserid?: number }, options: any = {}) => {
        finds.push({
          asked: where?.baseid?.$in?.length ?? 0,
          fields: options.fields,
          identityMap: options.disableIdentityMap !== true,
        });
        return outpostRows.filter(
          (row) => where?.baseid?.$in?.includes(row.baseid) && (where.saveuserid === undefined || row.saveuserid === where.saveuserid),
        );
      },
      /** `HOLDERS_SQL` as Postgres answers it: a blob whose text holds a quoted name. */
      execute: async (_sql: string, params: unknown[]) => {
        const found = repeatHoldersLike(outpostRows, params);
        holderAsks.push({ asked: (JSON.parse(String(params[0])) as string[]).length, named: found.length });
        return found;
      },
    },
  },
}));

const { attackSessionKey } = await import("../attackSession.js");
const { fullRepeatYards, labelsOf, repeatPlanFor, sizeOfFor } = await import("./repeatMoves.js");
const { planMoves } = await import("./movePlan.js");

/* ── An empire ──────────────────────────────────────────────────────────── */

/** Monster Housing at level 6, `count` of them. */
const housing = (count: number) =>
  Object.fromEntries(Array.from({ length: count }, (_, index) => [`h${index}`, { id: `h${index}`, t: 15, l: 6 }]));

let userSave: Record<string, any>;
const user = () => ({ userid: ATTACKER, username: "agenttester", alliance_id: null, save: userSave }) as any;

const addOutpost = (index: number, housed: Partial<Record<string, number>>, houses = 1) => {
  const x = 100 + Math.floor(index / 40);
  const y = 100 + (index % 40);
  const baseid = `2000${x}${y}`;
  userSave.outposts = [...userSave.outposts, [x, y, baseid]];
  outpostRows.push({
    baseid,
    basesaveid: 1000 + index,
    saveuserid: ATTACKER,
    type: "outpost",
    worldid: WORLD,
    attackid: 0,
    attacks: [],
    savetime: now(),
    buildingdata: housing(houses),
    buildinghealthdata: {},
    monsters: { housed: { ...housed } },
  });
  return baseid;
};

/** An attack running on a yard: its session in Redis. */
const underAttack = (baseid: string) => {
  const row = outpostRows.find((one) => one.baseid === baseid)!;
  store.set(attackSessionKey(row.basesaveid), JSON.stringify({ attackerid: 1, attackid: 77, startedat: now() }));
};

/** 300 outposts, the first `near` of them in range; `fill(index)` is what each houses. */
const empire = (near: number, fill: (index: number) => Partial<Record<string, number>>, houses = (index: number) => (index < near ? 6 : 1)) => {
  const ids = Array.from({ length: 300 }, (_, index) => addOutpost(index, fill(index), houses(index)));
  return { ids, reaching: ids.slice(0, near) };
};

/** The planner over every yard read in full: the answer before patch 10.1. */
const reference = async (needs: Record<string, number>, reaching: readonly string[], at: number) => {
  const rows = [userSave, ...outpostRows] as any[];
  const yards = await fullRepeatYards(rows, userSave as any, reaching, at);
  const move = planMoves(needs, yards, sizeOfFor(userSave as any));
  return { move, labels: labelsOf(yards, move) };
};

/** `repeatPlanFor` and the reference, with what the first one read. */
const both = async (needs: Record<string, number>, reaching: readonly string[]) => {
  const at = now();
  finds = [];
  holderAsks = [];
  redisReads = 0;
  redisTrips = 0;
  const fast = await repeatPlanFor(user(), needs, reaching, at);
  const whole = finds.filter((find) => find.fields?.includes("buildingdata"));
  const read = {
    /** Rows read with the planner's columns. */
    rows: whole.reduce((sum, find) => sum + find.asked, 0),
    /** Outposts asked about in SQL for whether their blob names a lacking monster; no blob comes back. */
    blobs: holderAsks.reduce((sum, ask) => sum + ask.asked, 0),
    /** Of those, how many the query named. */
    named: holderAsks.reduce((sum, ask) => sum + ask.named, 0),
    /** Every find is a planner-columns read: no blob-only read is left. */
    otherFinds: finds.length - whole.length,
    redis: redisReads,
    redisTrips,
    finds: [...finds],
  };
  const full = await reference(needs, reaching, at);
  return { fast, full, read };
};

beforeEach(() => {
  store.clear();
  outpostRows = [];
  userSave = {
    basesaveid: 6,
    baseid: "1000241207",
    type: "main",
    attackid: 0,
    attacks: [],
    worldid: WORLD,
    mapversion: 2,
    homebase: ["241", "207"],
    savetime: now(),
    buildingdata: housing(2),
    buildinghealthdata: {},
    outposts: [],
    monsters: { housed: { C1: 10 } },
    academy: {},
  };
});

describe("repeatPlanFor: a big empire, a few yards in range", () => {
  test("the yards in range hold the army: only they are read, no attack session", async () => {
    const { reaching } = empire(3, (index) => (index < 3 ? { C1: 40, C2: 5 } : { C1: 200 }));
    const { fast, full, read } = await both({ C1: 100, C2: 10 }, reaching);
    expect(fast).toEqual(full);
    expect(fast.move.kind).toBe("ready");
    expect(read.rows).toBe(3);
    expect(read.blobs).toBe(0);
    expect(read.redis).toBe(0);
    // Only the columns the planner reads, outside the identity map.
    expect(read.finds[0]!.fields).toContain("buildingdata");
    expect(read.finds[0]!.fields).not.toContain("quests");
    expect(read.finds.every((find) => !find.identityMap)).toBe(true);
  });

  test("monsters must move in: the other yards' blobs are read, in full only those holding what is lacking", async () => {
    // Every 50th yard out of range holds C2; the rest hold only C1, which the yards in range have enough of.
    const { ids, reaching } = empire(2, (index) => (index < 2 ? { C1: 60 } : index % 50 === 0 ? { C2: 4 } : { C1: 30 }));
    const { fast, full, read } = await both({ C1: 100, C2: 10 }, reaching);
    expect(fast).toEqual(full);
    expect(fast.move.kind).toBe("moves");
    // The 2 yards in range, then SQL asks about the other 298 and names the 5 C2 holders (yards 50, 100, ... 250),
    // read in full. No outpost's blob comes back.
    expect(read.blobs).toBe(298);
    expect(read.named).toBe(5);
    expect(read.otherFinds).toBe(0);
    expect(read.rows).toBe(2 + 5);
    // Sessions: the 2 yards in range and the 5 C2 holders; not the main yard, which holds no C2. One MGET.
    expect(read.redis).toBe(7);
    expect(read.redisTrips).toBe(1);
    expect(Object.keys(fast.labels).sort()).toEqual(Object.keys(full.labels).sort());
    expect(ids.length).toBe(300);
  });

  test("a source under attack is passed over, as before", async () => {
    const { ids, reaching } = empire(2, (index) => (index < 2 ? {} : index === 50 || index === 51 ? { C2: 10 } : {}));
    underAttack(ids[50]!);
    const { fast, full } = await both({ C2: 10 }, reaching);
    expect(fast).toEqual(full);
    if (fast.move.kind !== "moves") throw new Error(`expected moves, got ${fast.move.kind}`);
    expect(fast.move.moves.map((move) => move.from)).toEqual([ids[51]]);
  });

  test("a yard in range under attack takes nothing in, as before", async () => {
    const { ids, reaching } = empire(2, (index) => (index === 10 ? { C2: 10 } : {}));
    underAttack(ids[0]!);
    const { fast, full } = await both({ C2: 10 }, reaching);
    expect(fast).toEqual(full);
    if (fast.move.kind !== "moves") throw new Error(`expected moves, got ${fast.move.kind}`);
    expect(fast.move.moves.map((move) => move.to)).toEqual([ids[1]]);
  });

  test("short even counting every yard", async () => {
    const { reaching } = empire(4, () => ({ C1: 1 }));
    const { fast, full } = await both({ C1: 100, C5: 3 }, reaching);
    expect(fast).toEqual(full);
    expect(fast.move.kind).toBe("short");
  });

  test("no room in range for what must move in", async () => {
    // The one yard in range is full (its army culled to its one Housing); the Eye-ras lie far away.
    const { reaching } = empire(
      1,
      (index) => (index === 0 ? { C1: 10_000 } : index === 200 ? { C5: 4 } : {}),
      () => 1,
    );
    const { fast, full } = await both({ C5: 4 }, reaching);
    expect(fast).toEqual(full);
    expect(fast.move.kind).toBe("housing");
  });

  test("a monster kept under its legacy name (C100, read as C12) still counts as held", async () => {
    const { ids, reaching } = empire(1, (index) => (index === 120 ? { C100: 3 } : {}));
    const { fast, full } = await both({ C12: 3 }, reaching);
    expect(fast).toEqual(full);
    if (fast.move.kind !== "moves") throw new Error(`expected moves, got ${fast.move.kind}`);
    expect(fast.move.moves).toEqual([{ from: ids[120], to: ids[0], monsters: { C12: 3 } }]);
  });

  test("a monster hatching out of range counts as held once it has hatched", async () => {
    // The blob names C2 only in a hatchery's work, not among the housed: it is read in full all the same.
    const { reaching } = empire(1, (index) => (index === 33 ? { C1: 1 } : {}));
    const row = outpostRows[33]!;
    row.monsters = { ...row.monsters, h: [["C2", 0, [], 1]], hid: [7], hstage: [2] };
    finds = [];
    const { fast, full, read } = await both({ C2: 1 }, reaching);
    expect(fast).toEqual(full);
    expect(read.rows).toBe(1 + 1);
  });

  test("the main yard in range, outposts far: the main yard is a yard in range", async () => {
    const { reaching } = empire(0, (index) => (index === 7 ? { C1: 500 } : {}));
    const { fast, full, read } = await both({ C1: 10 }, [userSave.baseid, ...reaching]);
    expect(fast).toEqual(full);
    expect(fast.move.kind).toBe("ready");
    expect(read.rows).toBe(0);
  });
});
