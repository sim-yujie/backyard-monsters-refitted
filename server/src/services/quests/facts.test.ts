import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import type { EntityManager } from "@mikro-orm/core";

import { AttackPermission } from "../../enums/MapRoom.js";
import type { NeighbourData } from "../../types/NeighbourData.js";
import {
  anyInReach,
  mr1ListAttackable,
  reachBoxes,
  refreshQuestFacts,
  setQuestFactsReader,
  sqlAttackable,
  sqlMr2Attackable,
  type QuestFacts,
  type QuestFactsSave,
} from "./facts.js";
import { utcDay } from "./period.js";
import { emptyQuests, questsJson, readQuests } from "./state.js";

/**
 * The database facts behind "only offer a daily quest that can be done
 * today" (`facts.ts`), without a database: the Map Room 2 reach, the Map
 * Room 1 list, and the once-a-day refresh. The SQL itself runs in
 * `facts.db.test.ts`.
 */

const NOW = Date.parse("2026-12-17T05:00:00Z") / 1000;
const MAP_ROOM = { id: 1, t: 11, x: 0, y: 0, l: 1 };

/** An `em` whose `execute` answers `rows` and records each call. */
const fakeEm = (rows: unknown[] = []) => {
  const calls: { query: string; params: unknown[] }[] = [];
  const em = {
    execute: async (query: string, params: unknown[]) => {
      calls.push({ query, params });
      return rows;
    },
  } as unknown as EntityManager;
  return { em, calls };
};

const mr2Save = (overrides: Partial<QuestFactsSave> = {}): QuestFactsSave => ({
  userid: 501,
  type: "main",
  baseid: "2001100100",
  mapversion: 2,
  worldid: "world-a",
  homebase: ["100", "100"],
  outposts: [],
  flinger: 1,
  buildingdata: { "1": MAP_ROOM },
  ...overrides,
});

/** Flinger levels: the main yard's and each outpost's as given. */
const flingersOf = (levels: Record<string, number>) => async (baseids: readonly string[]) =>
  new Map(baseids.filter((id) => id in levels).map((id) => [id, levels[id]]));

describe("Map Room 2: the boxes the yards reach", () => {
  test("one box around a yard away from the edges", () => {
    expect(reachBoxes([{ x: 100, y: 200, range: 4 }])).toEqual([{ x0: 96, x1: 104, y0: 196, y1: 204 }]);
  });

  test("split where the world wraps", () => {
    expect(reachBoxes([{ x: 2, y: 798, range: 4 }])).toEqual([
      { x0: 798, x1: 799, y0: 794, y1: 799 },
      { x0: 798, x1: 799, y0: 0, y1: 2 },
      { x0: 0, x1: 6, y0: 794, y1: 799 },
      { x0: 0, x1: 6, y0: 0, y1: 2 },
    ]);
  });

  test("no reach, no box", () => {
    expect(reachBoxes([{ x: 5, y: 5, range: 0 }, { x: Number.NaN, y: 5, range: 4 }])).toEqual([]);
  });
});

describe("Map Room 2: a yard in reach, by the attack's own rule", () => {
  const reach = {
    mainBaseid: "m",
    homebase: ["100", "100"],
    flinger: 1,
    outposts: [[300, 300, "o1"]] as [number, number, string][],
    outpostFlingers: new Map([["o1", 1]]),
  };

  test("the main yard's Flinger 1 reaches 4 cells; an outpost's level 1 reaches its own few", () => {
    expect(anyInReach([{ x: 103, y: 100 }], reach)).toBe(true);
    expect(anyInReach([{ x: 110, y: 100 }], reach)).toBe(false);
    expect(anyInReach([{ x: 301, y: 300 }], reach)).toBe(true);
    expect(anyInReach([{ x: 310, y: 300 }, { x: 150, y: 150 }], reach)).toBe(false);
  });

  test("the query asks for other players' yards in the boxes, protection ending today, and the rule decides", async () => {
    const { em, calls } = fakeEm([{ x: 120, y: 100 }]);
    const dayEnd = Date.parse("2026-12-18T00:00:00Z") / 1000;
    // The row is in the box of a Flinger 4 (10 cells) but not 20 cells away.
    expect(await sqlMr2Attackable(em, mr2Save(), dayEnd, flingersOf({ "2001100100": 4 }))).toBe(false);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.params.slice(0, 9)).toEqual(["world-a", 2, 2, 3, 501, "main", "outpost", dayEnd, 90]);
    expect(calls[0]!.params.slice(9, 12)).toEqual([110, 90, 110]);

    const near = fakeEm([{ x: 108, y: 100 }]);
    expect(await sqlMr2Attackable(near.em, mr2Save(), dayEnd, flingersOf({ "2001100100": 4 }))).toBe(true);
  });

  test("no world or no yard to fling from: none, without a query", async () => {
    const { em, calls } = fakeEm([{ x: 100, y: 101 }]);
    expect(await sqlMr2Attackable(em, mr2Save({ worldid: null }), NOW, flingersOf({}))).toBe(false);
    expect(await sqlMr2Attackable(em, mr2Save({ homebase: [] }), NOW, flingersOf({ "2001100100": 0 }))).toBe(false);
    expect(calls).toHaveLength(0);
  });

  test("an outpost far from home reaches with its own Flinger", async () => {
    const { em, calls } = fakeEm([{ x: 501, y: 500 }]);
    const save = mr2Save({ homebase: ["100", "100"], outposts: [[500, 500, "op"]] });
    expect(await sqlMr2Attackable(em, save, NOW, flingersOf({ "2001100100": 1, op: 2 }))).toBe(true);
    // Two boxes: the main yard's and the outpost's.
    expect(calls[0]!.params.length).toBe(8 + 2 * 4 + 1);
  });
});

describe("the attack fact by Map Room", () => {
  test("no Map Room: none, without a query", async () => {
    const { em, calls } = fakeEm();
    expect(await sqlAttackable(em, mr2Save({ buildingdata: {} }), NOW)).toBe(false);
    expect(calls).toHaveLength(0);
  });

  test("Map Room 3: attacks are closed", async () => {
    const { em, calls } = fakeEm();
    expect(await sqlAttackable(em, mr2Save({ mapversion: 3 }), NOW)).toBe(false);
    expect(calls).toHaveLength(0);
  });

  test("Map Room 1: a neighbour on the cached list the level rule allows is enough", async () => {
    const entry = (userid: number, level: number, extra: Partial<NeighbourData> = {}) =>
      ({ userid, baseid: String(userid), level, username: "n", attacksTodayCount: 0, attacksTodayDate: 0, ...extra }) as NeighbourData;
    // Level 20 attacker.
    expect(mr1ListAttackable([entry(7, 20)], 501, 20, NOW)).toBe(true);
    expect(mr1ListAttackable([entry(7, 30)], 501, 20, NOW)).toBe(true);
    expect(mr1ListAttackable([entry(7, 10)], 501, 20, NOW)).toBe(false);
    expect(mr1ListAttackable([entry(7, 10, { vengeance: 1, lastattackfrom: NOW - 3600 })], 501, 20, NOW)).toBe(true);
    expect(mr1ListAttackable([entry(501, 20)], 501, 20, NOW)).toBe(false);
    expect(mr1ListAttackable([], 501, 20, NOW)).toBe(false);
    expect(mr1ListAttackable(null, 501, 20, NOW)).toBe(false);
    expect(AttackPermission.LEVEL_RESTRICTION).toBe(3);
  });

  test("Map Room 1: a cached neighbour answers without the search", async () => {
    const { em, calls } = fakeEm([{ neighbors: [{ userid: 7, level: 1 }] }]);
    expect(await sqlAttackable(em, mr2Save({ mapversion: 1, points: "0", basevalue: "0" }), NOW)).toBe(true);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.query).toContain("bym.maproom");
  });
});

describe("the attack fact in the Inferno (owner, 31 Dec 2026)", () => {
  const saved = process.env.INFERNO_ENABLED;
  beforeEach(() => {
    process.env.INFERNO_ENABLED = "on";
  });
  afterEach(() => {
    if (saved === undefined) delete process.env.INFERNO_ENABLED;
    else process.env.INFERNO_ENABLED = saved;
  });

  /** Map Room 3 closes the Overworld, so only the Inferno can answer. */
  const infernoOnly = (overrides: Partial<QuestFactsSave> = {}) => mr2Save({ mapversion: 3, baseid_inferno: 6000, ...overrides });

  test("a player on the kept Inferno list is enough, for one read of one row", async () => {
    const { em, calls } = fakeEm([{ neighbors: [{ userid: 7, level: 12 }] }]);
    expect(await sqlAttackable(em, infernoOnly(), NOW)).toBe(true);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.query).toContain("bym.maproom_inferno");
    expect(calls[0]!.params).toEqual([501]);
  });

  test("nobody on it, or no list yet: not able", async () => {
    expect(await sqlAttackable(fakeEm([{ neighbors: [] }]).em, infernoOnly(), NOW)).toBe(false);
    expect(await sqlAttackable(fakeEm([{ neighbors: [{ userid: 501 }] }]).em, infernoOnly(), NOW)).toBe(false);
    expect(await sqlAttackable(fakeEm([]).em, infernoOnly(), NOW)).toBe(false);
  });

  test("without an Inferno yard, or with the Inferno off, nothing is read", async () => {
    const none = fakeEm([{ neighbors: [{ userid: 7 }] }]);
    expect(await sqlAttackable(none.em, infernoOnly({ baseid_inferno: 0 }), NOW)).toBe(false);
    process.env.INFERNO_ENABLED = "off";
    expect(await sqlAttackable(none.em, infernoOnly(), NOW)).toBe(false);
    expect(none.calls).toHaveLength(0);
  });

  test("an Overworld yard in reach answers without looking there", async () => {
    const { em, calls } = fakeEm([{ neighbors: [{ userid: 7, level: 1 }] }]);
    expect(await sqlAttackable(em, infernoOnly({ mapversion: 1, points: "0", basevalue: "0" }), NOW)).toBe(true);
    expect(calls).toHaveLength(1);
  });
});

describe("the once-a-day refresh before the pick", () => {
  afterEach(() => setQuestFactsReader(null));

  const facts: QuestFacts = { hasFriend: true, canGift: true, attackable: false };

  test("unset reader (tests, tools): nothing read, nothing written", async () => {
    const save = mr2Save({ dailyquests: null });
    await refreshQuestFacts({} as EntityManager, save, NOW);
    expect(save.dailyquests).toBeNull();
  });

  test("today not picked yet: the facts land on the record", async () => {
    let reads = 0;
    setQuestFactsReader(async () => {
      reads++;
      return facts;
    });
    const save = mr2Save({ dailyquests: questsJson(emptyQuests()) });
    await refreshQuestFacts({} as EntityManager, save, NOW);
    expect(reads).toBe(1);
    expect(readQuests(save.dailyquests)).toMatchObject({ hasFriend: true, attackable: false });
  });

  test("today picked: nothing read", async () => {
    let reads = 0;
    setQuestFactsReader(async () => {
      reads++;
      return facts;
    });
    const picked = questsJson({ ...emptyQuests(), daily: { period: utcDay(NOW), quests: [], bonus: false, swaps: 0 } });
    const save = mr2Save({ dailyquests: picked });
    await refreshQuestFacts({} as EntityManager, save, NOW);
    expect(reads).toBe(0);
    expect(save.dailyquests).toBe(picked);
  });

  test("a failed read leaves the record as it was, and an outpost is never read", async () => {
    setQuestFactsReader(async () => {
      throw new Error("down");
    });
    const before = questsJson(emptyQuests());
    const save = mr2Save({ dailyquests: before });
    await refreshQuestFacts({} as EntityManager, save, NOW);
    expect(save.dailyquests).toBe(before);

    let reads = 0;
    setQuestFactsReader(async () => {
      reads++;
      return facts;
    });
    await refreshQuestFacts({} as EntityManager, mr2Save({ type: "outpost", dailyquests: before }), NOW);
    expect(reads).toBe(0);
  });
});
