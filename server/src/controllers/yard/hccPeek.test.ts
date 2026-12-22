import { incomeProjectionStandIn } from "../../testing/incomeProjection.js";
import { afterAll, afterEach, beforeEach, describe, expect, setSystemTime, test } from "bun:test";
import type { EntityManager } from "@mikro-orm/core";
import type { User } from "../../database/models/user.model.js";
import { runHccPeek } from "./hccPeek.js";
import { yardStateAction } from "./state.js";
import { runYardAction } from "./yardAction.js";
import { memoryWelcomeStore, useWelcomeStore } from "../../services/events/mr2Welcome.js";

/**
 * The level 3 HCC's look (patch 10.1): what it sends for an outpost is what
 * `yard/state` on that outpost would answer at the same moment, for the
 * outpost's own slices; and it writes nothing, not even to the rows it read.
 */

type Row = Record<string, unknown>;

const db = { rows: new Map<number, Row>() };

const matches = (row: Row, where: Row) =>
  Object.entries(where).every(([key, value]) =>
    value !== null && typeof value === "object" && "$in" in value
      ? (value.$in as unknown[]).includes(row[key])
      : row[key] === value
  );

/** The yard routes' stand-in: copies in, copies written back after the callback (as `hccRemote.test.ts`). */
const writeEm = {
  async transactional<T>(cb: (fork: unknown) => Promise<T>): Promise<T> {
    const read = new Map<number, Row>();
    const fork = {
      ...incomeProjectionStandIn((entity, where): Promise<Row[]> => fork.find(entity, where), (_entity, id) => read.get(id)),
      async findOne(_entity: unknown, where: Row) {
        const found = [...db.rows.values()].find((row) => matches(row, where));
        if (!found) return null;
        const id = found.basesaveid as number;
        const entity = structuredClone(db.rows.get(id)!);
        read.set(id, entity);
        return entity;
      },
      async find(_entity: unknown, where: Row) {
        return [...db.rows.values()].filter((row) => matches(row, where)).map((row) => structuredClone(row));
      },
      async flush() {},
    };
    const result = await cb(fork);
    for (const [id, entity] of read) db.rows.set(id, structuredClone(entity));
    return result;
  },
};

/** The look's stand-in hands out the stored rows themselves, so any change to them would show. */
const flushes = { count: 0 };
const readEm = {
  async findOne(_entity: unknown, where: Row) {
    return [...db.rows.values()].find((row) => matches(row, where)) ?? null;
  },
  async find(_entity: unknown, where: Row) {
    return [...db.rows.values()].filter((row) => matches(row, where));
  },
  async flush() {
    flushes.count += 1;
  },
};

const USERID = 2503;
const MAIN = 7;
const OUTPOST = 90;
const OUTPOST_BASEID = "900";
const STALE = 92;
const STALE_BASEID = "902";
const OTHER = 93;
const OTHER_BASEID = "903";
const WORLD = "world-a";
const NOW = 1_796_000_000;

const userOf = (): User =>
  ({ userid: USERID, username: "agenttester", shiny_locked: false, save: { basesaveid: MAIN, baseid: "7" } }) as unknown as User;

const yardRow = (overrides: Row): Row => ({
  userid: USERID,
  saveuserid: USERID,
  mapversion: 2,
  worldid: WORLD,
  wmid: 0,
  attackid: 0,
  attacks: [],
  damage: 0,
  savetime: NOW - 10,
  credits: 1000,
  points: "0",
  flinger: 0,
  catapult: 0,
  buildinghealthdata: {},
  storedata: {},
  monsters: {},
  lockerdata: {},
  academy: {},
  champion: [],
  mushrooms: { l: [], s: NOW },
  researchdata: {},
  outposts: [],
  ...overrides,
});

const hcc = (level: number, extra: Row = {}) => ({ id: 6, t: 16, X: 300, Y: 0, l: level, ...extra });

const mainRow = (level: number): Row =>
  yardRow({
    basesaveid: MAIN,
    baseid: "7",
    type: "main",
    resources: { r1: 0, r2: 0, r3: 0, r4: 1_000_000 },
    buildingdata: {
      "0": { id: 0, t: 14, X: 0, Y: 0, l: 8 },
      "1": { id: 1, t: 13, X: 100, Y: 100, l: 3 },
      "3": { id: 3, t: 6, X: 300, Y: 300, l: 10 },
      "4": { id: 4, t: 15, X: 400, Y: 400, l: 6 },
      ...(level > 0 ? { "6": hcc(level) } : {}),
    },
    lockerdata: { C1: { t: 2 }, C2: { t: 2 } },
    outposts: [
      [241, 208, OUTPOST_BASEID],
      [242, 208, STALE_BASEID],
      [243, 208, OTHER_BASEID],
    ],
  });

const outpostRow = (basesaveid: number, baseid: string, overrides: Row = {}): Row =>
  yardRow({
    basesaveid,
    baseid,
    type: "outpost",
    credits: 0,
    resources: {},
    buildingdata: {
      "1": { id: 1, t: 112, X: 0, Y: -50, l: 1 },
      "2": { id: 2, t: 15, X: 100, Y: 100, l: 6 },
      "3": { id: 3, t: 13, X: -150, Y: 100, l: 3 },
      "6": hcc(1),
    },
    ...overrides,
  });

const setUp = (home = 3) => {
  db.rows = new Map([
    [MAIN, mainRow(home)],
    // Two hours since it was last caught up, with a queue to hand out.
    [OUTPOST, outpostRow(OUTPOST, OUTPOST_BASEID, { savetime: NOW - 7200, monsters: { hcc: [["C1", 40, 1], ["C2", 10, 1]] } })],
    // Its HCC's build ran out an hour ago and nobody has opened it since.
    [
      STALE,
      outpostRow(STALE, STALE_BASEID, {
        savetime: NOW - 7200,
        buildingdata: {
          "1": { id: 1, t: 112, X: 0, Y: -50, l: 1 },
          "3": { id: 3, t: 13, X: -150, Y: 100, l: 3, cU: 600, cL: 900 },
          "6": hcc(1, { cB: 3600, cL: 90000, prefab: 1 }),
        },
      }),
    ],
    [OTHER, outpostRow(OTHER, OTHER_BASEID, { userid: 99, saveuserid: 99 })],
  ]);
};

const peek = (baseids: string, home = readEm) =>
  runHccPeek(home as unknown as EntityManager, userOf(), { baseids }, NOW);

const realWelcome = useWelcomeStore(memoryWelcomeStore(0));
afterAll(() => useWelcomeStore(realWelcome));

beforeEach(() => {
  setSystemTime(new Date(NOW * 1000));
  flushes.count = 0;
  setUp();
});

afterEach(() => {
  setSystemTime();
});

/** The keys a look sends: `yard/state`'s, without the player's pool. */
const OWN_KEYS = [
  "savetime",
  "currenttime",
  "workers",
  "protected",
  "buildingdata",
  "buildinghealthdata",
  "storedata",
  "monsters",
  "champion",
  "mushrooms",
  "researchdata",
  "firedtraps",
].sort();

describe("POST /bm/hcc/peek", () => {
  test("each outpost is what yard/state would answer for it now, its own slices only", async () => {
    const look = await peek(`${OUTPOST_BASEID},${STALE_BASEID}`);
    expect(look.status).toBe(200);
    const yards = look.body.yards as Record<string, Row>;
    expect(Object.keys(yards)).toEqual([OUTPOST_BASEID, STALE_BASEID]);
    for (const baseid of [OUTPOST_BASEID, STALE_BASEID]) {
      expect(Object.keys(yards[baseid]).sort()).toEqual(OWN_KEYS);
      const state = await runYardAction(writeEm as unknown as EntityManager, userOf(), yardStateAction, { baseid });
      expect(state.status).toBe(200);
      const expected = Object.fromEntries(OWN_KEYS.map((key) => [key, state.body[key]]));
      expect(yards[baseid]).toEqual(expected);
    }
  });

  test("the catch-up really ran: the ended build and upgrade are done, the queue handed out", async () => {
    const yards = (await peek(`${STALE_BASEID},${OUTPOST_BASEID}`)).body.yards as Record<string, Row>;
    const stale = yards[STALE_BASEID].buildingdata as Record<string, Row>;
    expect(stale["6"].cB).toBeUndefined();
    expect(stale["3"].cU).toBeUndefined();
    expect(stale["3"].l).toBe(4);
    expect(yards[OUTPOST_BASEID].savetime).toBe(NOW);
    expect((yards[OUTPOST_BASEID].monsters as Row).hcc).not.toEqual([["C1", 40, 1], ["C2", 10, 1]]);
  });

  test("nothing is written: the rows it read are unchanged and nothing is flushed", async () => {
    const before = structuredClone([...db.rows.values()]);
    expect((await peek(`${OUTPOST_BASEID},${STALE_BASEID}`)).status).toBe(200);
    expect([...db.rows.values()]).toEqual(before);
    expect(flushes.count).toBe(0);
  });

  test("another player's outpost and one not in the list are left out", async () => {
    const yards = (await peek(`${OTHER_BASEID},12345,${OUTPOST_BASEID}`)).body.yards as Record<string, Row>;
    expect(Object.keys(yards)).toEqual([OUTPOST_BASEID]);
  });

  test("refused below level 3 and for a malformed or too long list", async () => {
    setUp(2);
    const low = await peek(OUTPOST_BASEID);
    expect([low.status, low.body.reason]).toEqual([409, "hccLevel"]);
    setUp(3);
    expect((await peek("abc")).status).toBe(400);
    expect((await peek("")).status).toBe(400);
    expect((await peek("1,2,3,4,5")).status).toBe(400);
    expect((await peek(`[${OUTPOST_BASEID}]`)).status).toBe(200);
  });
});
