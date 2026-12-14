import { afterAll, beforeEach, describe, expect, mock, setSystemTime, test } from "bun:test";

import { experiencePoints } from "../../../game-data/stats/experiencePoints.js";
import type { Save } from "../../../database/models/save.model.js";
import type { User } from "../../../database/models/user.model.js";
import type { NeighbourData } from "../../../types/NeighbourData.js";

/**
 * The newcomer split (owner's grilling, 14 Dec 2026): 3 one-sided attacks in
 * 7 days on a newcomer split the pair for good. Runs the real rule, the real
 * store's SQL answered by a stand-in that keeps `attack_logs` and
 * `mr1_split` in memory, and the real re-search and `registerAttacker`.
 * (The SQL itself runs on Postgres in `newcomerSplitStore.db.test.ts`.)
 */

const BULLY = 201;
const NEWBIE = 202;
const OTHER = 203;
const DAY = 24 * 60 * 60;
const NOW = new Date(2026, 11, 14, 20, 0, 0);
const nowSeconds = () => Math.floor(Date.now() / 1000);

const pointsFor = (level: number) => String(experiencePoints[level - 1]);

interface Log {
  attacker: number;
  defender: number;
  type: string;
  at: Date;
}

let logs: Log[];
let splits: { attacker: number; victim: number; attacks: number }[];
let maprooms: Map<number, Record<string, any>>;
let levels: Map<number, number>;

const realRow = (userid: number) => ({
  userid,
  baseid: `${userid}00`,
  points: pointsFor(levels.get(userid) ?? 5),
  basevalue: "0",
  lastupdate_at: new Date("2026-12-01T00:00:00Z"),
  username: `player${userid}`,
  pic_square: null,
});

const execute = async (sql: string, params: any[]): Promise<any[]> => {
  if (sql.includes("FROM bym.attack_logs")) {
    const [attacker, since, defender, type] = params;
    const n = logs.filter((l) => l.attacker === attacker && l.defender === defender && l.type === type && l.at >= since).length;
    return [{ n }];
  }
  if (sql.includes("INSERT INTO bym.mr1_split")) {
    const [attacker, victim, , attacks] = params;
    if (splits.some((s) => s.attacker === attacker && s.victim === victim)) return [];
    splits.push({ attacker, victim, attacks });
    return [{ one: 1 }];
  }
  if (sql.includes("UNION")) {
    const [userid] = params;
    return splits.flatMap((s) =>
      s.attacker === userid ? [{ other: s.victim }] : s.victim === userid ? [{ other: s.attacker }] : [],
    );
  }
  if (sql.includes("FROM bym.mr1_split")) {
    const [a, b] = params;
    const hit = splits.some((s) => (s.attacker === a && s.victim === b) || (s.attacker === b && s.victim === a));
    return hit ? [{ one: 1 }] : [];
  }
  // The real-player search (`findOverworldNeighbours`): everyone not named in
  // the query's parameters, as `NOT IN` would.
  return [BULLY, NEWBIE, OTHER].filter((userid) => !params.includes(userid)).map(realRow);
};

const em = {
  findOne: async (_entity: unknown, where: { userid: number }) => maprooms.get(where.userid) ?? null,
  // The split's own read of both maproom rows; anything else (truces) finds nothing.
  find: async (_entity: unknown, where: { userid?: { $in?: number[] } }) =>
    (where.userid?.$in ?? []).map((id) => maprooms.get(id)).filter(Boolean),
  execute,
  persist: () => {},
  flush: async () => {},
};

mock.module("../../../server.js", () => ({
  postgres: { em },
  redis: { mget: async (...keys: string[]) => keys.map(() => null), get: async () => null },
}));

const { splitOneSidedNewcomer, splitsPair, NEWCOMER_DAYS } = await import("./newcomerSplit.js");
const { registerAttacker } = await import("./registerAttacker.js");
const { overworldNeighbours } = await import("../../../controllers/maproom/getNeighbours.js");

const neighbour = (userid: number, extra: Partial<NeighbourData> = {}): NeighbourData => ({
  userid,
  baseid: `${userid}00`,
  level: levels.get(userid) ?? 5,
  username: `player${userid}`,
  attacksTodayCount: 0,
  attacksTodayDate: 0,
  attacksfrom: 0,
  attacksto: 0,
  retaliatecount: 0,
  ...extra,
});

/** A main save at `level`, its account made `ageDays` days ago. */
const saveOf = (userid: number, ageDays = 3) =>
  ({
    points: pointsFor(levels.get(userid) ?? 5),
    basevalue: "0",
    createtime: nowSeconds() - ageDays * DAY,
  }) as Save;
const user = (userid: number) => ({ userid, save: saveOf(userid) }) as unknown as User;

/** An attack started `daysAgo` days ago, as `createAttackLog` writes it. */
const logAttack = (attacker: number, defender: number, daysAgo = 0) =>
  logs.push({ attacker, defender, type: "main", at: new Date(Date.now() - daysAgo * DAY * 1000) });

/** The bully's attack now: its log row, then the rule, as the attack load runs them. */
const bullyAttacks = (opts: { newbieAgeDays?: number } = {}) => {
  logAttack(BULLY, NEWBIE);
  return splitOneSidedNewcomer(em as any, {
    attackerId: BULLY,
    attackerSave: saveOf(BULLY),
    victimId: NEWBIE,
    victimSave: saveOf(NEWBIE, opts.newbieAgeDays ?? 3),
  });
};

const listOf = (userid: number) => (maprooms.get(userid)!.neighbors as NeighbourData[]).map((e) => e.userid).sort();

const research = async (userid: number) => {
  maprooms.get(userid)!.neighborsLastCalculated = new Date(Date.now() - 60 * 60 * 1000);
  await overworldNeighbours(user(userid), saveOf(userid));
  return listOf(userid);
};

beforeEach(() => {
  setSystemTime(NOW);
  logs = [];
  splits = [];
  levels = new Map([
    [BULLY, 12],
    [NEWBIE, 9],
    [OTHER, 10],
  ]);
  maprooms = new Map([
    [BULLY, { userid: BULLY, neighbors: [neighbour(NEWBIE), neighbour(OTHER)], droppedNeighbours: [], neighborsLevel: 12 }],
    [
      NEWBIE,
      {
        userid: NEWBIE,
        neighbors: [neighbour(BULLY, { vengeance: 1, lastattackfrom: nowSeconds() - DAY }), neighbour(OTHER)],
        droppedNeighbours: [],
        neighborsLevel: 9,
      },
    ],
  ]);
  for (const row of maprooms.values()) row.neighborsLastCalculated = new Date();
});

afterAll(() => setSystemTime());

describe("the newcomer split rule", () => {
  test("the 3rd one-sided attack in 7 days splits the pair: off both lists, recorded once", async () => {
    logAttack(BULLY, NEWBIE, 5);
    logAttack(BULLY, NEWBIE, 2);
    expect(await bullyAttacks()).toBe(true);

    expect(splits).toEqual([{ attacker: BULLY, victim: NEWBIE, attacks: 3 }]);
    expect(listOf(BULLY)).toEqual([OTHER]);
    expect(listOf(NEWBIE)).toEqual([OTHER]);
  });

  test("the first two attacks split nothing", async () => {
    expect(await bullyAttacks()).toBe(false);
    expect(await bullyAttacks()).toBe(false);
    expect(splits).toEqual([]);
    expect(listOf(NEWBIE)).toEqual([BULLY, OTHER]);
  });

  test("3 attacks when the newcomer attacked back in those 7 days: no split", async () => {
    logAttack(BULLY, NEWBIE, 5);
    logAttack(NEWBIE, BULLY, 4);
    logAttack(BULLY, NEWBIE, 2);
    expect(await bullyAttacks()).toBe(false);
    expect(splits).toEqual([]);
  });

  test("a hit back 8 days ago does not count as attacking back in the window", async () => {
    logAttack(NEWBIE, BULLY, 8);
    logAttack(BULLY, NEWBIE, 5);
    logAttack(BULLY, NEWBIE, 2);
    expect(await bullyAttacks()).toBe(true);
  });

  test("a gap of 2 levels: no split", async () => {
    levels.set(BULLY, 11);
    logAttack(BULLY, NEWBIE, 5);
    logAttack(BULLY, NEWBIE, 2);
    expect(await bullyAttacks()).toBe(false);
    expect(splits).toEqual([]);
  });

  test("a gap of exactly 3 levels: split", async () => {
    logAttack(BULLY, NEWBIE, 5);
    logAttack(BULLY, NEWBIE, 2);
    expect(levels.get(BULLY)! - levels.get(NEWBIE)!).toBe(3);
    expect(await bullyAttacks()).toBe(true);
  });

  test("a 14-day-old account is no newcomer: no split", async () => {
    logAttack(BULLY, NEWBIE, 5);
    logAttack(BULLY, NEWBIE, 2);
    expect(await bullyAttacks({ newbieAgeDays: NEWCOMER_DAYS })).toBe(false);
    expect(splits).toEqual([]);
  });

  test("a 13-day-old account still is", async () => {
    logAttack(BULLY, NEWBIE, 5);
    logAttack(BULLY, NEWBIE, 2);
    expect(await bullyAttacks({ newbieAgeDays: 13.9 })).toBe(true);
  });

  test("3 attacks spread over 8 days: no split", async () => {
    logAttack(BULLY, NEWBIE, 8);
    logAttack(BULLY, NEWBIE, 4);
    expect(await bullyAttacks()).toBe(false);
    expect(splits).toEqual([]);
  });

  test("attacks on the newcomer's outposts or by someone else do not count", async () => {
    logs.push({ attacker: BULLY, defender: NEWBIE, type: "outpost", at: new Date() });
    logAttack(OTHER, NEWBIE, 1);
    logAttack(BULLY, NEWBIE, 1);
    expect(await bullyAttacks()).toBe(false);
  });

  test("the pure rule: every condition is needed", () => {
    const base = {
      victimCreatedAt: nowSeconds() - 3 * DAY,
      attackerLevel: 12,
      victimLevel: 9,
      attacksOnVictim: 3,
      attacksBack: 0,
      now: new Date(),
    };
    expect(splitsPair(base)).toBe(true);
    expect(splitsPair({ ...base, attacksOnVictim: 2 })).toBe(false);
    expect(splitsPair({ ...base, attacksBack: 1 })).toBe(false);
    expect(splitsPair({ ...base, attackerLevel: 11 })).toBe(false);
    expect(splitsPair({ ...base, victimCreatedAt: nowSeconds() - 14 * DAY })).toBe(false);
    expect(splitsPair({ ...base, victimCreatedAt: 0 })).toBe(false);
  });
});

describe("after a split", () => {
  const split = async () => {
    logAttack(BULLY, NEWBIE, 5);
    logAttack(BULLY, NEWBIE, 2);
    expect(await bullyAttacks()).toBe(true);
  };

  test("the newcomer's vengeance on the attacker is gone with their entry", async () => {
    expect(maprooms.get(NEWBIE)!.neighbors.find((e: NeighbourData) => e.userid === BULLY)?.vengeance).toBe(1);
    await split();
    expect(maprooms.get(NEWBIE)!.neighbors.find((e: NeighbourData) => e.userid === BULLY)).toBeUndefined();
  });

  test("a re-search never puts either back, nor keeps the attacker as a recent one", async () => {
    await split();
    expect(await research(BULLY)).toEqual([OTHER]);
    expect(await research(NEWBIE)).toEqual([OTHER]);
  });

  test("still split once the newcomer stops being new (a month on)", async () => {
    await split();
    setSystemTime(new Date(NOW.getTime() + 30 * DAY * 1000));
    expect(await research(BULLY)).toEqual([OTHER]);
    expect(await research(NEWBIE)).toEqual([OTHER]);
  });

  test("registerAttacker never adds the attacker back to the newcomer's list", async () => {
    await split();
    // The attack in progress when the split happened (and any other that
    // reached it) registers: nothing comes back.
    await registerAttacker(user(BULLY), user(NEWBIE));
    expect(listOf(NEWBIE)).toEqual([OTHER]);
    expect(listOf(BULLY)).toEqual([OTHER]);
  });

  test("a stale list that still names a partner loses them on its next read", async () => {
    await split();
    maprooms.get(BULLY)!.neighbors.push(neighbour(NEWBIE));
    await overworldNeighbours(user(BULLY), saveOf(BULLY));
    expect(listOf(BULLY)).toEqual([OTHER]);
  });

  test("a 4th attack does not split again", async () => {
    await split();
    expect(await bullyAttacks()).toBe(false);
    expect(splits).toHaveLength(1);
  });
});
