import { beforeEach, describe, expect, mock, test } from "bun:test";
import type { Context } from "koa";
import { RULES_VERSION } from "../../../services/defences/rulesVersion.js";
import { Save } from "../../../database/models/save.model.js";
import { World } from "../../../database/models/world.model.js";
import { WorldMapCell } from "../../../database/models/worldmapcell.model.js";
import { Maproom } from "../../../database/models/maproom.model.js";
import { User } from "../../../database/models/user.model.js";
import { AllianceType } from "../../../enums/Alliance.js";
import { bonusesFor } from "../../../services/alliance/allianceBonuses.js";
import { MR1_TRIBES } from "../../../enums/Tribes.js";
import { currentMR1Tribes } from "../../../services/maproom/v1/mr1TribeRules.js";
import { generateBaseId } from "../../../utils/generateBaseId.js";
import { matchesWhere } from "../../../testing/matchesWhere.js";

/**
 * The attack load's Map Room is the attacker's own, not the request's
 * (issue #165): a Map Room 2 player who sends `mapversion` 3 or 1 is range
 * checked all the same, and a refused attack on a camp nobody has attacked
 * yet leaves no save row for it, only the report entry of an out-of-range
 * attempt. Drives `/base/load` over an in-memory stand-in for the rows it
 * reads, with the real range check.
 */

const WORLD = "63349203-5b5a-474d-9537-6f1d888e327a";
const OTHER_WORLD = "3cff3884-0998-419d-bb29-c45808019359";
const ATTACKER = 2505;

type Row = Record<string, unknown>;

let tables: Map<unknown, Row[]>;
let created: Row[];
let flushes: number;
let reports: string[];
let sessionKeys: string[];
/** The attacker's alliance, as `allianceBonusesOfUser` reads it; none by default. */
let alliance: Row | null;
/** The last load's answer. */
let answered: Row;

const matches = (row: Row, where: Row) =>
  Object.entries(where).every(([key, value]) =>
    value !== null && typeof value === "object" && "$in" in value
      ? (value.$in as unknown[]).includes(row[key])
      : row[key] === value
  );

const em = {
  execute: async (sql: string, params: unknown[]) =>
    alliance && sql.includes("JOIN bym.alliance a") && params[0] === ATTACKER ? [alliance] : [],
  findOne: async (entity: unknown, where: Row) =>
    (tables.get(entity) ?? []).find((row) => matches(row, where)) ?? null,
  find: async (entity: unknown, where: Row) => (tables.get(entity) ?? []).filter((row) => matches(row, where)),
  populate: async () => {},
  transactional: async (run: (tx: unknown) => Promise<unknown>) => run(em),
  create: (entity: unknown, data: Row) => {
    if (entity === Save) created.push(data);
    return data;
  },
  persist: () => {},
  // The attack load's claim (`claimAttack.ts`): one conditional write.
  nativeUpdate: async (entity: unknown, where: Row, data: Row) => {
    const hit = (tables.get(entity) ?? []).filter((row) => matchesWhere(row, where));
    for (const row of hit) Object.assign(row, data);
    return hit.length;
  },
  flush: async () => {
    flushes++;
  },
};

// Its bell rows are `notifications.db.test.ts`'s matter: an attack that settles its yard writes one.
const realBell = { ...(await import("../../../services/notifications/notifications.js")) };
mock.module("../../../services/notifications/notifications.js", () => ({ ...realBell, tellFinished: async () => undefined }));
mock.module("../../../server.js", () => ({
  postgres: { em },
  redis: {
    get: async () => null,
    mget: async (...keys: string[]) => keys.map(() => null),
    set: async () => "OK",
    setex: async (key: string) => {
      sessionKeys.push(key);
      return "OK";
    },
    del: async () => 0,
    smembers: async () => [],
  },
}));

// The finaliser that runs first finds nothing to do here, and says so.
mock.module("../../../utils/logger.js", () => ({
  logger: { warn: mock(() => {}), error: mock(() => {}), info: mock(() => {}), debug: mock(() => {}) },
}));

mock.module("../../../services/base/reportManager.js", () => ({
  logReport: async (_user: unknown, message: string) => {
    reports.push(message);
    await em.flush();
  },
  logAttackViolation: async () => {},
  logBanReport: async () => {},
}));

// Fresh copies of the range check, the attack step and the base load, made
// after this file's own mocks: the query makes each a module of its own, which
// no mock replaces. The query is this file's alone. A copy another file loaded
// first (autoAttack.test.ts uses "?real") keeps the `server.js` that file
// mocked, and its range check then reads that file's rows and lets the attack
// through. On GitHub's file order that failed this file's range tests.
//
// Each copy goes to `mock.module` spread into a plain object. Handed the
// module namespace itself, Bun leaves an earlier file's mock of the same
// module in place: after `takeoverQuote.test.ts` or `takeoverCell.test.ts`
// (whose range stub lets everything through by then), the attack step here
// still got that stub and the out-of-range attacks went ahead (CI run
// 41837356306). A plain object replaces it.
const FRESH = "?real-mapversion";
const REAL_RANGE = `../../../services/maproom/v2/validateRange.ts${FRESH}`;
const realRange = (await import(REAL_RANGE)) as typeof import("../../../services/maproom/v2/validateRange.js");
mock.module("../../../services/maproom/v2/validateRange.js", () => ({ ...realRange }));
const REAL_ATTACK = `./modes/baseModeAttack.ts${FRESH}`;
const realAttack = (await import(REAL_ATTACK)) as typeof import("./modes/baseModeAttack.js");
mock.module("./modes/baseModeAttack.js", () => ({ ...realAttack }));

const REAL_LOAD = `./baseLoad.ts${FRESH}`;
const { baseLoad } = (await import(REAL_LOAD)) as typeof import("./baseLoad.js");
const { BaseLoadSchema } = await import("../../../schemas/BaseLoadSchema.js");
const { mr1TribeSessionKey } = await import("../../../services/maproom/v1/mr1TribeSession.js");
const { playerMapVersion } = await import("../../../services/maproom/playerMapVersion.js");

const campId = (x: number, y: number, world = WORLD) => generateBaseId(world, x, y);

/** Agenttester's main yard: 241,207, Flinger level 2 (6 cells of reach). */
const attackerRow = (extra: Row = {}): Row => ({
  basesaveid: 2526,
  baseid: "2291380241207",
  userid: ATTACKER,
  saveuserid: ATTACKER,
  type: "main",
  mapversion: 2,
  worldid: WORLD,
  homebase: ["241", "207"],
  flinger: 2,
  outposts: [],
  attackid: 0,
  attacks: [],
  protected: 0,
  savetime: Math.floor(Date.now() / 1000) - 10,
  credits: 0,
  points: "0",
  catapult: 0,
  resources: { r1: 1_000, r2: 1_000, r3: 1_000, r4: 1_000 },
  buildingdata: { "0": { id: 0, t: 14, X: 0, Y: 0, l: 10 } },
  buildinghealthdata: {},
  storedata: {},
  monsters: {},
  lockerdata: {},
  academy: {},
  champion: [],
  researchdata: {},
  ...extra,
});

let smartMovingOff = false;

const attackerUser = () => {
  const save = tables.get(Save)!.find((row) => row.userid === ATTACKER);
  return { userid: ATTACKER, username: "agenttester", save, blockedUsers: [], smart_moving_off: smartMovingOff };
};

const load = async (baseid: string, mapversion?: number, extra: Row = {}): Promise<unknown> => {
  const ctx = {
    authUser: attackerUser(),
    meetsDiscordAgeCheck: true,
    request: {
      body: {
        type: "wmattack",
        userid: String(ATTACKER),
        baseid,
        ...(mapversion !== undefined && { mapversion: String(mapversion) }),
        attackData: JSON.stringify({ champions: [], monsters: [] }),
        rules: RULES_VERSION,
        ...extra,
      },
    },
  } as unknown as Context;
  try {
    await baseLoad(ctx, async () => {});
    answered = (ctx as unknown as { body: Row }).body;
    return null;
  } catch (caught) {
    return caught;
  }
};

beforeEach(() => {
  smartMovingOff = false;
  created = [];
  flushes = 0;
  reports = [];
  sessionKeys = [];
  alliance = null;
  answered = {};
  tables = new Map<unknown, Row[]>([
    [Save, [attackerRow()]],
    [World, [{ uuid: WORLD, map_version: 2 }, { uuid: OTHER_WORLD, map_version: 3 }]],
    [WorldMapCell, []],
  ]);
});

describe("the attack load takes the attacker's Map Room, not the request's (#165)", () => {
  const FAR_CAMP = campId(300, 300);

  for (const forged of [3, 1, 2, undefined]) {
    test(`an out-of-range camp is refused when the request says ${forged ?? "nothing"}`, async () => {
      const refusal = (await load(FAR_CAMP, forged)) as Error;

      expect(refusal).toBeInstanceOf(Error);
      expect(refusal.message).toBe("No outposts owned, and main base is out of range.");
      expect(created).toEqual([]);
    });
  }

  test("a Map Room 1 attacker cannot reach a Map Room 2 camp, and nothing is written", async () => {
    tables.set(Save, [attackerRow({ mapversion: 1, worldid: null, homebase: null })]);

    const refusal = (await load(FAR_CAMP, 1)) as Error & { data?: Row };

    expect(refusal.data).toEqual({ reason: "baseNotFound" });
    expect(created).toEqual([]);
    expect(flushes).toBe(0);
  });

  test("a base on another world is out of reach, even at the attacker's door", async () => {
    const foreign = campId(242, 207, OTHER_WORLD);
    tables.get(Save)!.push({ basesaveid: 5, baseid: foreign, type: "tribe", worldid: OTHER_WORLD, attacks: [] });

    const refusal = (await load(foreign, 2)) as Error & { data?: Row };

    expect(refusal.data).toEqual({ reason: "baseNotFound" });
  });

  test("a new camp is known only by this world's base id for its cell", async () => {
    const refusal = (await load(campId(242, 207, OTHER_WORLD), 2)) as Error & { data?: Row };

    expect(refusal.data).toEqual({ reason: "baseNotFound" });
    expect(created).toEqual([]);
  });
});

describe("an attack refused for range leaves no camp row (#165)", () => {
  test("out of reach of a nearby outpost: the report entry is written, and no camp row", async () => {
    // An outpost two cells from the camp, whose level 1 Flinger reaches one.
    const outpost = campId(300, 302);
    tables.set(Save, [
      attackerRow({ outposts: [[300, 302, outpost]] }),
      { basesaveid: 900, baseid: outpost, type: "outpost", worldid: WORLD, flinger: 1 },
    ]);

    const refusal = (await load(campId(300, 300), 3)) as Error;

    expect(refusal.message).toBe("No outposts are within attack range.");
    expect(reports).toEqual([`agenttester attacked out of range base: ${campId(300, 300)}`]);
    expect(flushes).toBe(1);
    expect(created).toEqual([]);
  });

  test("a camp in range is still given its row, once the range check has passed", async () => {
    const near = campId(243, 209);

    await load(near, 3);

    expect(created.map((row) => row.baseid)).toEqual([near]);
    expect(created[0]!.worldid).toBe(WORLD);
  });
});

/**
 * The battle-rules stamp (owner's fix 1, Desk 8, 23 Nov 2026): an attack load
 * from a page with other battle rules, or none, is refused before anything is
 * read, minted or written; a page with this server's rules attacks as before.
 */
describe("an attack load from a page with older battle rules", () => {
  const near = campId(243, 209);

  for (const [what, rules] of [
    ["older rules", "0ba3fde8701104af"],
    ["no stamp (a page from before the fix)", undefined],
  ] as const) {
    test(`is refused with New version on ${what}, and nothing is written`, async () => {
      const refusal = (await load(near, 2, { rules })) as Error & { data?: Row };

      expect(refusal.data).toEqual({ reason: "newVersion" });
      expect(refusal.message).toBe("New version — reload the page.");
      expect(created).toEqual([]);
      expect(sessionKeys).toEqual([]);
      expect(reports).toEqual([]);
      expect(flushes).toBe(0);
    });
  }

  test("this server's rules attack as before", async () => {
    expect(await load(near, 2, { rules: RULES_VERSION })).toBeNull();
    expect(created.map((row) => row.baseid)).toEqual([near]);
  });
});

/**
 * Smart moving (beta 9, `smartMove.ts`): "Move & attack" sends the moves' key
 * with the attack load. Its refusals come before any move; the moves and
 * their undo have their own tests (`autoAttack.test.ts`).
 */
describe("an attack load with smart moves", () => {
  const near = campId(243, 209);
  const KEY = "1000244208>2291380241207:C1=90";

  test("from a page with older battle rules: New version before anything moves or is written", async () => {
    const refusal = (await load(near, 2, { rules: "0ba3fde8701104af", smartmoves: KEY })) as Error & { data?: Row };
    expect(refusal.data).toEqual({ reason: "newVersion" });
    expect(created).toEqual([]);
    expect(sessionKeys).toEqual([]);
    expect(flushes).toBe(0);
  });

  test("with the account's Smart moving off: refused, nothing moved or written", async () => {
    smartMovingOff = true;
    const refusal = (await load(near, 2, { smartmoves: KEY })) as Error & { data?: Row };
    expect(refusal.data).toEqual({ reason: "smartMoveOff" });
    expect(created).toEqual([]);
    expect(sessionKeys).toEqual([]);
    expect(flushes).toBe(0);
  });

  test("the key is a short string or nothing", () => {
    const body = { type: "wmattack", userid: "1", baseid: near };
    expect(BaseLoadSchema.parse({ ...body, smartmoves: KEY }).smartmoves).toBe(KEY);
    expect(BaseLoadSchema.parse(body).smartmoves).toBeUndefined();
    expect(() => BaseLoadSchema.parse({ ...body, smartmoves: "" })).toThrow();
    expect(() => BaseLoadSchema.parse({ ...body, smartmoves: "x".repeat(4_001) })).toThrow();
  });
});

describe("what the landing adds to the loot, served for the battle's counter", () => {
  const NEAR_CAMP = campId(243, 209);

  test("a Map Room 2 camp's extra, without an alliance", async () => {
    expect(await load(NEAR_CAMP, 2)).toBeNull();
    expect(answered.lootextras).toEqual({ camp: 15 });
  });

  test("the army the replay holds the attack to is served, as the session keeps it", async () => {
    expect(await load(NEAR_CAMP, 2)).toBeNull();
    expect(answered.attackerhoused).toEqual({ [String(attackerRow().baseid)]: expect.any(Object) });
  });

  for (const type of [AllianceType.MIDAS, AllianceType.CONQUEST]) {
    test(`a ${type} member's alliance change with it`, async () => {
      alliance = { type, stars: {} };
      const { loot } = bonusesFor(type, {});
      expect(loot).not.toBe(0);
      expect(await load(NEAR_CAMP, 2)).toBeNull();
      expect(answered.lootextras).toEqual({ alliance: loot, camp: 15 });
    });
  }
});

describe("a Map Room 1 account on a world keeps Map Room 1 (#165)", () => {
  // Like the Town Hall 1 account userid 1: `mapversion` 1, `mr2upgraded`
  // false, and a `worldid` all the same, as every seeded player has.
  const mr1Attacker = () =>
    attackerRow({ mapversion: 1, mr2upgraded: false, buildingdata: { "0": { id: 0, t: 14, X: 0, Y: 0, l: 1 } } });

  test("its own Map Room 1 tribe attack loads", async () => {
    const tribe = String(currentMR1Tribes(1, MR1_TRIBES)[0]!.template.baseid);
    tables.set(Save, [mr1Attacker()]);
    tables.set(Maproom, [{ userid: ATTACKER, tribedata: [] }]);

    // The request says 2, as a client on the wrong screen would.
    expect(await load(tribe, 2)).toBeNull();
    expect(sessionKeys).toContain(mr1TribeSessionKey(ATTACKER, tribe));
  });

  test("it cannot reach a Map Room 2 player's main yard, as a player who switched back to 1 would try", async () => {
    const neighbour = campId(243, 207);
    tables.set(Save, [
      mr1Attacker(),
      { basesaveid: 700, baseid: neighbour, userid: 77, saveuserid: 77, type: "main", mapversion: 2, worldid: WORLD, attacks: [] },
    ]);

    const refusal = (await load(neighbour, 1)) as Error & { data?: Row };

    expect(refusal.data).toEqual({ reason: "baseNotFound" });
    expect(flushes).toBe(0);
  });

  test("it cannot reach a Map Room 2 camp on its world, even next door", async () => {
    tables.set(Save, [mr1Attacker()]);

    const refusal = (await load(campId(242, 207), 2)) as Error & { data?: Row };

    expect(refusal.data).toEqual({ reason: "baseNotFound" });
    expect(created).toEqual([]);
  });
});

describe("Map Room 3 is closed (security audit 2026-10-29, C1)", () => {
  const NEAR_CAMP = campId(243, 209);
  const negativeCost = {
    resources: JSON.stringify({ resources: [-1_000_000_000, -1_000_000_000, -1_000_000_000] }),
    shiny: JSON.stringify({ shiny: -1_000_000 }),
  };

  test("the load's schema has no attack cost: a sent one is dropped", () => {
    const parsed = BaseLoadSchema.parse({
      type: "wmattack",
      userid: "1",
      baseid: NEAR_CAMP,
      attackcost: negativeCost.resources,
    });

    expect("attackcost" in parsed).toBe(false);
  });

  for (const [what, attackcost] of Object.entries(negativeCost)) {
    test(`a negative ${what} attack cost pays nothing on a Map Room 2 attack`, async () => {
      expect(await load(NEAR_CAMP, 3, { attackcost })).toBeNull();

      const save = attackerUser().save!;
      expect(save.resources).toEqual({ r1: 1_000, r2: 1_000, r3: 1_000, r4: 1_000 });
      expect(save.credits).toBe(0);
    });
  }

  for (const [what, attackcost] of Object.entries(negativeCost)) {
    test(`a save still on Map Room 3 starts no attack, with a negative ${what} cost or none`, async () => {
      tables.set(Save, [attackerRow({ mapversion: 3 })]);

      for (const extra of [{ attackcost }, {}]) {
        const refusal = (await load(NEAR_CAMP, 3, extra)) as Error & { data?: Row };

        expect(refusal.data).toEqual({ reason: "mapRoom3Closed" });
      }
      const save = attackerUser().save!;
      expect(save.resources).toEqual({ r1: 1_000, r2: 1_000, r3: 1_000, r4: 1_000 });
      expect(save.credits).toBe(0);
      expect(save.attackid).toBe(0);
      expect(created).toEqual([]);
      expect(flushes).toBe(0);
      expect(sessionKeys).toEqual([]);
    });
  }
});

describe("playerMapVersion", () => {
  test("the save's own Map Room decides, not its world", () => {
    expect(playerMapVersion({ mapversion: 1 })).toBe(1);
    expect(playerMapVersion({ mapversion: 2 })).toBe(2);
    expect(playerMapVersion({ mapversion: 3 })).toBe(3);
  });

  test("a player with no save yet is new, and on Map Room 1", () => {
    expect(playerMapVersion(null)).toBe(1);
  });
});

describe("the attack load kept for a defence replay (issue #359)", () => {
  const neighbour = campId(243, 207);
  const playerYard = (extra: Row = {}): Row => ({
    ...attackerRow(),
    basesaveid: 700,
    baseid: neighbour,
    userid: 77,
    saveuserid: 77,
    homebase: ["243", "207"],
    ...extra,
  });

  test("an attack on another player's Map Room 2 main yard keeps its load", async () => {
    tables.set(Save, [attackerRow(), playerYard()]);
    tables.set(User, [{ userid: 77, username: "neighbour" }]);

    expect(await load(neighbour, 2)).toBeNull();

    expect(sessionKeys).toContain("defence-replay-load:700");
  });

  test("an attack on a camp keeps none", async () => {
    await load(campId(243, 209), 2);

    expect(created).toHaveLength(1);
    expect(sessionKeys.some((key) => key.startsWith("defence-replay-load:"))).toBe(false);
  });
});
