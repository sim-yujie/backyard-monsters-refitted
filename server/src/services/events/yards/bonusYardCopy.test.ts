import { afterEach, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

import { COSTS } from "../../../game-data/buildingCosts.js";
import { EVENT_YARDS_MAP } from "../../../game-data/tribes/events/index.js";
import { defenderForcesOf, ROOT_TOWER_TYPE } from "../../../game-rules/combat/index.js";
import { anonymousYard, BONUS_YARD_LOOT, bonusCopyOf, clearSourceYards, ensureBonusCopy, sourceChoices, SOURCES_TTL, type SourceYard } from "./bonusYardCopy.js";
import { COPY_YARD_LOOT, LEVELLED } from "./ownYardCopy.js";

/** Brukkarg War's three bonus yards: whose yard, and what of it (owner, 24 Dec 2026, beta 13). */

type Building = Record<string, unknown> & { t: number; l?: number };
type Yard = Record<string, Building>;

const BONUS_IDS = ["916", "917", "918"] as const;
const at = (t: number, l: number, X: number, Y: number, more: object = {}): Building => ({ t, l, X, Y, ...more });
const yardOf = (list: Building[]): Yard => Object.fromEntries(list.map((one, id) => [String(id), { ...one, id }]));
const copyOf = (bonus: number, save: Record<string, unknown>) =>
  bonusCopyOf(bonus, EVENT_YARDS_MAP.get(BONUS_IDS[bonus - 1]!)!, save) as Record<string, any>;

const SANDBOX = JSON.parse(
  readFileSync(new URL("../../../../../web/test/fixtures/baseload-sandbox-yard.json", import.meta.url), "utf8")
) as Record<string, unknown> & { buildingdata: Yard };

describe("whose yard", () => {
  /** `count` yards of Town Hall `townHall`, ids from `first`, each stronger than the one before. */
  const yards = (townHall: number, count: number, first: number): SourceYard[] =>
    Array.from({ length: count }, (_, i) => ({ userid: first + i, townHall, towers: 10 + i }));
  const first = (list: SourceYard[], userid: number, townHall: number, used: number[] = []) =>
    sourceChoices(list, { userid, townHall }, new Set(used))[0]?.map((one) => one.userid).sort((a, b) => a - b);

  test("one Town Hall above the attacker's, without the weakest quarter", () => {
    const list = [...yards(5, 8, 500), ...yards(6, 8, 600), ...yards(7, 8, 700)];
    expect(first(list, 1, 5)).toEqual([602, 603, 604, 605, 606, 607]);
  });

  test("Town Hall 10 meets the ten strongest others, never themselves", () => {
    const list = yards(10, 40, 1000);
    expect(first(list, 1039, 10)).toEqual([1029, 1030, 1031, 1032, 1033, 1034, 1035, 1036, 1037, 1038]);
    // Town Hall 9 meets any of Town Hall 10's but the weakest.
    expect(first(list, 1, 9)).toHaveLength(30);
  });

  test("a different player each time, and one Town Hall down when a level runs out", () => {
    const list = [...yards(6, 2, 600), ...yards(5, 1, 500), ...yards(3, 1, 300)];
    expect(first(list, 1, 5)).toEqual([600, 601]);
    expect(first(list, 1, 5, [600])).toEqual([601]);
    expect(first(list, 1, 5, [600, 601])).toEqual([500]);
    expect(first(list, 1, 5, [600, 601, 500])).toEqual([300]);
    // Everybody used: again the best level first.
    expect(first(list, 1, 5, [600, 601, 500, 300])).toEqual([600, 601]);
    expect(first(list, 500, 5, [600, 601])).toEqual([300]);
  });

  test("nobody at all: no choice", () => {
    expect(sourceChoices([], { userid: 1, townHall: 4 }, new Set())).toEqual([]);
    expect(sourceChoices(yards(4, 1, 1), { userid: 1, townHall: 4 }, new Set())).toEqual([]);
  });
});

describe("what of it", () => {
  test("towers go 1, 2 and 3 levels up, held to their last; the Town Hall stays", () => {
    const save = {
      buildingdata: yardOf([at(14, 7, -65, -65), at(21, 3, 200, 0), at(22, 1, 300, 0), at(25, 99, 200, 200), at(20, COSTS[21]!.costs.length - 1, 300, 200), at(15, 2, -300, 0), at(1, 4, -300, 200)]),
    };
    for (const bonus of [1, 2, 3]) {
      const out = copyOf(bonus, save).buildingdata as Yard;
      expect([out["1"]!.t, out["1"]!.l]).toEqual([20, 3 + bonus]);
      expect(out["2"]!.l).toBe(Math.min(COSTS[22]!.costs.length, 1 + bonus));
      // An old yard's level past the table is left alone.
      expect(out["3"]!.l).toBe(99);
      expect(out["4"]!.l).toBe(COSTS[21]!.costs.length);
      expect([out["0"]!.l, out["5"]!.l, out["6"]!.l]).toEqual([7, 2, 4]);
      expect(Object.values(out).filter((one) => one.t === ROOT_TOWER_TYPE)).toHaveLength(4 + bonus);
    }
  });

  test("a real yard: each tower type within its table, whole and idle, with its own loot", () => {
    for (const bonus of [1, 2, 3]) {
      const out = copyOf(bonus, SANDBOX);
      expect(out.baseid).toBe(BONUS_IDS[bonus - 1]);
      for (const one of Object.values(out.buildingdata as Yard)) {
        if (LEVELLED.has(one.t)) expect(one.l).toBeLessThanOrEqual(COSTS[one.t]!.costs.length);
        for (const field of ["cB", "cU", "cF", "cL", "cP", "hp", "rE", "st"]) expect(one[field]).toBeUndefined();
      }
      expect(out.resources).toMatchObject(BONUS_YARD_LOOT[bonus - 1]!);
    }
    const ladder = [COPY_YARD_LOOT, ...BONUS_YARD_LOOT];
    for (let step = 1; step < ladder.length; step += 1) {
      for (const key of ["r1", "r2", "r3", "r4"] as const) expect(ladder[step]![key]).toBeGreaterThan(ladder[step - 1]![key]);
    }
  });

  test("bunkers and champions still defend", () => {
    const save = {
      buildingdata: yardOf([at(14, 7, -65, -65), at(22, 2, 300, 0, { m: { C5: 4 } }), at(22, 2, 300, 200, { m: { C2: 3, zz: 9 } })]),
      academy: { C5: { level: 4, powerup: 2, finish: "soon" } },
      champion: [{ t: 2, l: 5, hp: 900, fb: 1, pl: 2, status: 0, nm: "Rex" }],
    };
    const out = copyOf(1, save);
    const forces = defenderForcesOf({ buildingdata: out.buildingdata, academy: out.academy, champion: out.champion });
    expect(forces.bunkers).toEqual({ 1: { C5: 4 }, 2: { C2: 3 } });
    expect(forces.defenderLevels).toMatchObject({ C5: 4 });
    expect(forces.defenderChampions).toMatchObject([{ t: 2, l: 5 }]);
  });

  test("odd saves are copied all the same", () => {
    for (const save of [{}, { buildingdata: null }, { buildingdata: { 1: null, x: { t: 20 }, 2: { t: 20 } }, champion: { t: 1 }, academy: [] }]) {
      expect(() => copyOf(3, save as never)).not.toThrow();
    }
  });
});

describe("never whose", () => {
  const MARK = "SECRETNAME";
  /** A yard with the player's mark in every field, known or not. */
  const marked = {
    name: MARK, basename: MARK, userid: 777_001, saveuserid: 777_001, baseid: "777002", fbid: MARK, level: 40,
    lastattackername: MARK, attacks: [{ name: MARK }], player: { name: MARK }, stats: { name: MARK }, alliance: MARK,
    storedata: { ENL: { q: 1 }, note: MARK },
    academy: { C5: { level: 3, by: MARK }, [MARK]: { level: 1 } },
    champion: [{ t: 2, l: 5, hp: 900, status: 0, nm: MARK, s: MARK, h: { x: MARK }, b: MARK }],
    buildingdata: {
      ...yardOf([
        at(14, 7, -65, -65, { nm: MARK, owner: 777_001 }),
        at(21, 3, 200, 0, { msg: MARK }),
        at(22, 2, 300, 0, { m: { C5: 4, [MARK]: 2 } }),
        at(52, 1, 300, 200, { txt: MARK }),
        at(27, 1, 0, 300),
        at(171, 1, -300, 300),
        at(15, 2, -300, 0, { fort: MARK }),
      ]),
      [MARK]: { t: 20, X: 0, Y: 0, l: 1 },
    },
  };

  test("no name, id, sign, parcel or unknown field gets through", () => {
    for (const bonus of [1, 2, 3]) {
      const text = JSON.stringify(copyOf(bonus, marked));
      expect(text).not.toContain(MARK);
      expect(text).not.toContain("77700");
      const types = Object.values(JSON.parse(text).buildingdata as Yard).map((one) => one.t);
      for (const never of [27, 52, 171]) expect(types).not.toContain(never);
    }
  });

  test("beside the template's own fields, only the known parts are the player's", () => {
    const template = EVENT_YARDS_MAP.get("916")! as unknown as Record<string, unknown>;
    const out = copyOf(1, marked);
    const changed = Object.keys(out).filter((key) => JSON.stringify(out[key]) !== JSON.stringify(template[key]));
    expect(changed.sort()).toEqual(["academy", "buildingdata", "champion", "level", "resources"]);
    for (const one of Object.values(anonymousYard(marked).buildingdata as Yard)) {
      for (const [field, value] of Object.entries(one)) if (field !== "m") expect(typeof value).toBe("number");
    }
  });
});

describe("making it", () => {
  afterEach(clearSourceYards);

  const own = { level: 12, buildingdata: yardOf([at(14, 6, -65, -65), at(21, 2, 200, 0)]), storedata: {} };
  const theirs = (level: number) => ({ level, buildingdata: yardOf([at(14, 7, -65, -65), at(21, 5, 200, 0)]), academy: {}, champion: [], storedata: {} });

  /** The database in memory: the list, the yards and the stored copies. */
  const fakeDb = (sources: { userid: number; town_hall: number; towers: number }[] | Error) => {
    const rows = new Map<string, { yard: unknown; source: number | null }>();
    let lists = 0;
    const execute = async (query: string, params: unknown[] = []): Promise<unknown[]> => {
      if (query.includes("last_seen_at")) {
        lists += 1;
        if (sources instanceof Error) throw sources;
        return sources;
      }
      if (query.startsWith("SELECT level")) return [theirs(Number(params[0]))];
      if (query.startsWith("SELECT source_userid")) return [...rows.values()].filter((row) => row.source !== null).map((row) => ({ source_userid: row.source }));
      if (query.startsWith("SELECT yard")) return rows.has(String(params[2])) ? [rows.get(String(params[2]))!] : [];
      if (query.includes("INSERT INTO bym.event_yard_bonus")) {
        const key = String(params[2]);
        if (!rows.has(key)) rows.set(key, { yard: JSON.parse(String(params[3])), source: params[4] as number | null });
        return [];
      }
      throw new Error(`unexpected write or read: ${query}`);
    };
    return { em: { execute } as never, rows, lists: () => lists };
  };

  test("three different players, each copy made once, the list read once an hour", async () => {
    const db = fakeDb([1, 2, 3, 4].map((userid) => ({ userid: 100 + userid, town_hall: 7, towers: 50 })));
    for (const id of BONUS_IDS) await ensureBonusCopy(db.em, 9, "brukwar-1", id, own, 1_000);
    expect(new Set([...db.rows.values()].map((row) => row.source)).size).toBe(3);
    const again = (await ensureBonusCopy(db.em, 9, "brukwar-1", "916", own, 1_000)) as Record<string, any>;
    expect(again).toEqual(db.rows.get("916")!.yard as never);
    expect(db.lists()).toBe(1);
    db.rows.clear();
    await ensureBonusCopy(db.em, 9, "brukwar-1", "916", own, 1_000 + SOURCES_TTL);
    expect(db.lists()).toBe(2);
  });

  test("nobody to copy, or a list that fails: the attacker's own yard, never an error", async () => {
    for (const sources of [[], new Error("down")]) {
      clearSourceYards();
      const db = fakeDb(sources);
      const yard = (await ensureBonusCopy(db.em, 9, "brukwar-1", "917", own, 1_000)) as Record<string, any>;
      expect(yard.level).toBe(12);
      expect(yard.buildingdata["1"]).toMatchObject({ t: 20, l: 4 });
      expect(db.rows.get("917")!.source).toBeNull();
    }
  });
});
