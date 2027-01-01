import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import { recordSightAlliances } from "../../../testing/sightAllianceMarks.js";
import { setLiveMarkSink } from "../../../services/maproom/live/liveMarks.js";
import type { Context } from "koa";
import { Save } from "../../../database/models/save.model.js";
import { WorldMapCell } from "../../../database/models/worldmapcell.model.js";

/**
 * Issue #262: the planner's range rings and info panel are only honest about
 * an outpost's range once the client has the cell's height to scale it by.
 * The attack load already sent `cellheight` (issue #179); this drives
 * `/base/load` over an in-memory stand-in for the rows it reads to check
 * that the owner's own build-mode load of their outpost sends it too, and
 * that nothing else starts sending it by accident.
 */

const OWNER = 2505;
const MAIN_BASEID = "2291380241207";
const OUTPOST_BASEID = "2291380300302";

type Row = Record<string, unknown>;

let tables: Map<unknown, Row[]>;
/** Keys `invalidateSightIfFlingerChanged` dropped (issue #329, #330 WP1). */
let delCalls: string[];

// `$and` / `$or` as the neighbour count asks (`loadFriendlyNeighbourCount`),
// and a relation (`world`) by its uuid.
const matches = (row: Row, where: Row): boolean =>
  Object.entries(where).every(([key, value]) => {
    if (key === "$and") return (value as Row[]).every((part) => matches(row, part));
    if (key === "$or") return (value as Row[]).some((part) => matches(row, part));
    const held = row[key];
    return held === value || (typeof held === "object" && held !== null && (held as Row).uuid === value);
  });

const notice = { id: 71, action: "warn", reason: "A notice", until: null, created_at: "2026-11-29T00:00:00Z" };
let noticeReads = 0;
/** The stand-in Wasteland row (patch 11.10): none, the claim open, or the claim open and "Krampus unlocked" due. */
let krampusRow: null | { claim: boolean; notice: boolean } = null;
const em = {
  execute: async (sql: string) => {
    if (sql.includes("FROM bym.moderation_action")) { noticeReads++; return [notice]; }
    if (sql.includes("w.throne_cleared_at IS NOT NULL")) return krampusRow ? [krampusRow] : [];
    return [];
  },
  findOne: async (entity: unknown, where: Row) =>
    (tables.get(entity) ?? []).find((row) => matches(row, where)) ?? null,
  find: async (entity: unknown, where: Row) => (tables.get(entity) ?? []).filter((row) => matches(row, where)),
  populate: async () => {},
  nativeUpdate: async () => 0,
  transactional: async (run: (tx: unknown) => Promise<unknown>) => run(em),
  create: (_entity: unknown, data: Row) => data,
  persist: () => {},
  flush: async () => {},
};

mock.module("../../../server.js", () => ({
  postgres: { em },
  redis: {
    get: async () => null,
    setex: async () => "OK",
    del: async (key: string) => {
      delCalls.push(key);
      return 0;
    },
    smembers: async () => [],
  },
}));

mock.module("../../../utils/logger.js", () => ({
  logger: { warn: mock(() => {}), error: mock(() => {}), info: mock(() => {}), debug: mock(() => {}) },
}));

mock.module("../../../services/base/reportManager.js", () => ({
  logReport: async () => {},
  logAttackViolation: async () => {},
  logBanReport: async () => {},
}));

// The outpost's own catch-up (locks and advances timers) is not what this
// file is testing; it is given its own coverage elsewhere. Standing in for it
// keeps this file about the one thing issue #262 changed: whether `baseLoad`
// asks `combatCellHeight` for the owner's own outpost build load.
// The main yard's stand-in still counts the load's raid session, as the real
// one does in its own write (`countRaidSession`, #226).
mock.module("../../yard/yardRoute.js", () => ({
  catchUpOwnerYard: async (save: unknown) => {
    const { countRaidSession } = await import("../../../services/raids/raidSchedule.js");
    countRaidSession(save as never, Math.floor(Date.now() / 1000));
    return { save, completed: [] };
  },
  catchUpOwnerOutpost: async (_user: unknown, outpost: unknown) => ({ save: outpost, completed: [] }),
}));

const { baseLoad } = await import("./baseLoad.js");
const { mr2NeighbourCoords } = await import("../../../services/maproom/v2/neighbourDefence.js");

const mainSave = (extra: Row = {}): Row => ({
  basesaveid: 2526,
  baseid: MAIN_BASEID,
  userid: OWNER,
  saveuserid: OWNER,
  type: "main",
  mapversion: 2,
  worldid: "63349203-5b5a-474d-9537-6f1d888e327a",
  homebase: ["241", "207"],
  flinger: 2,
  outposts: [[300, 302, OUTPOST_BASEID]],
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

const outpostSave = (extra: Row = {}): Row => ({
  basesaveid: 9001,
  baseid: OUTPOST_BASEID,
  userid: OWNER,
  saveuserid: OWNER,
  type: "outpost",
  mapversion: 2,
  worldid: "63349203-5b5a-474d-9537-6f1d888e327a",
  attackid: 0,
  attacks: [],
  savetime: Math.floor(Date.now() / 1000) - 10,
  resources: { r1: 0, r2: 0, r3: 0, r4: 0 },
  buildingdata: { "0": { id: 0, t: 112, X: 0, Y: 0, l: 1 } },
  buildinghealthdata: {},
  storedata: {},
  monsters: {},
  lockerdata: {},
  academy: {},
  champion: [],
  researchdata: {},
  ...extra,
});

const ownerUser = () => {
  const save = tables.get(Save)!.find((row) => row.userid === OWNER && row.type === "main");
  return { userid: OWNER, username: "agenttester", save, last_seen_at: new Date(), blockedUsers: [] };
};

const load = async (baseid: string): Promise<Record<string, unknown>> => {
  const ctx = {
    authUser: ownerUser(),
    meetsDiscordAgeCheck: true,
    request: {
      body: {
        type: "build",
        userid: String(OWNER),
        baseid,
        mapversion: "2",
      },
    },
  } as unknown as Context;
  await baseLoad(ctx, async () => {});
  return (ctx as unknown as { body: Record<string, unknown> }).body;
};

beforeEach(() => {
  tables = new Map<unknown, Row[]>([
    [Save, [mainSave(), outpostSave()]],
    [WorldMapCell, [{ baseid: OUTPOST_BASEID, map_version: 2, terrainHeight: 250 }]],
  ]);
  delCalls = [];
  noticeReads = 0;
});

describe("the owner's own outpost build load serves the cell height (#262)", () => {
  test("sends cellheight for the outpost's own build-mode load", async () => {
    const response = await load(OUTPOST_BASEID);

    expect(response.cellheight).toBe(250);
  });

  test("a cell below the terrain floor is still served as given, unadjusted here", async () => {
    tables.set(WorldMapCell, [{ baseid: OUTPOST_BASEID, map_version: 2, terrainHeight: 40 }]);

    const response = await load(OUTPOST_BASEID);

    expect(response.cellheight).toBe(40);
  });

  test("the main yard's own build load sends no cellheight: the terrain never scales it", async () => {
    const response = await load(MAIN_BASEID);

    expect(response.cellheight).toBeUndefined();
  });

  test("an outpost with no map cell on record sends no cellheight", async () => {
    tables.set(WorldMapCell, []);

    const response = await load(OUTPOST_BASEID);

    expect(response.cellheight).toBeUndefined();
  });
});

/**
 * The outpost view's bonus chips: the owner's own outpost build load sends
 * the cell's friendly neighbours as `cellneighbours`, the count an attack
 * would freeze into its defence (`docs/mr2-neighbours.md`).
 */
describe("the owner's own outpost build load serves its friendly neighbours", () => {
  const WORLD = "63349203-5b5a-474d-9537-6f1d888e327a";
  const AT = { x: 301, y: 302 };
  const outpostCell = (): Row => ({
    baseid: OUTPOST_BASEID,
    map_version: 2,
    terrainHeight: 250,
    ...AT,
    uid: OWNER,
    base_type: 3,
    world: { uuid: WORLD },
  });
  const around = mr2NeighbourCoords(AT.x, AT.y);
  const cellAt = (at: { x: number; y: number }, uid: number): Row => ({
    ...at,
    map_version: 2,
    uid,
    base_type: 3,
    world: { uuid: WORLD },
  });
  let previous: string | undefined;

  beforeEach(() => {
    previous = process.env.MR2_NEIGHBOUR_BONUS;
    process.env.MR2_NEIGHBOUR_BONUS = "on";
  });

  afterEach(() => {
    if (previous === undefined) delete process.env.MR2_NEIGHBOUR_BONUS;
    else process.env.MR2_NEIGHBOUR_BONUS = previous;
  });

  test("counts the owner's own cells around it, not another player's", async () => {
    tables.set(WorldMapCell, [outpostCell(), cellAt(around[0]!, OWNER), cellAt(around[3]!, OWNER), cellAt(around[1]!, 77)]);

    const response = await load(OUTPOST_BASEID);

    expect(response.cellneighbours).toBe(2);
  });

  test("an outpost with no friend next to it sends 0: the bonus is on, none applies", async () => {
    tables.set(WorldMapCell, [outpostCell(), cellAt(around[1]!, 77)]);

    const response = await load(OUTPOST_BASEID);

    expect(response.cellneighbours).toBe(0);
  });

  test("an outpost with no map cell on record sends none", async () => {
    tables.set(WorldMapCell, []);

    const response = await load(OUTPOST_BASEID);

    expect(response.cellneighbours).toBeUndefined();
  });

  test("the neighbour bonus switched off sends none", async () => {
    process.env.MR2_NEIGHBOUR_BONUS = "off";
    tables.set(WorldMapCell, [outpostCell(), cellAt(around[0]!, OWNER)]);

    const response = await load(OUTPOST_BASEID);

    expect(response.cellneighbours).toBeUndefined();
  });

  test("the main yard's own build load sends none", async () => {
    tables.set(WorldMapCell, [outpostCell(), cellAt(around[0]!, OWNER)]);

    const response = await load(MAIN_BASEID);

    expect(response.cellneighbours).toBeUndefined();
  });
});

/** The outpost view's bonus panel, folded or open: the account's one choice, on every outpost's own load. */
describe("the owner's own outpost build load says whether the bonus panel is folded", () => {
  const loadAs = async (baseid: string, folded: boolean | undefined): Promise<Record<string, unknown>> => {
    const ctx = {
      authUser: { ...ownerUser(), ...(folded === undefined ? {} : { outpost_bonus_collapsed: folded }) },
      meetsDiscordAgeCheck: true,
      request: { body: { type: "build", userid: String(OWNER), baseid, mapversion: "2" } },
    } as unknown as Context;
    await baseLoad(ctx, async () => {});
    return (ctx as unknown as { body: Record<string, unknown> }).body;
  };

  test("folded on the account: folded on the outpost", async () => {
    expect((await loadAs(OUTPOST_BASEID, true)).outpostbonuscollapsed).toBe(true);
  });

  test("open, or never chosen: open", async () => {
    expect((await loadAs(OUTPOST_BASEID, false)).outpostbonuscollapsed).toBe(false);
    expect((await loadAs(OUTPOST_BASEID, undefined)).outpostbonuscollapsed).toBe(false);
  });

  test("the main yard's load never says", async () => {
    expect((await loadAs(MAIN_BASEID, true)).outpostbonuscollapsed).toBeUndefined();
  });
});

// Not #262's, but the same two loads: only the main yard's counts towards
// the next wild monster raid (#226, `services/raids/raidSchedule.ts`).
describe("a wild monster raid session (#226)", () => {
  const sessions = (type: string) =>
    (tables.get(Save)!.find((row) => row.type === type)!.aiattacks as Row | undefined)?.sessionsSinceLastAttack;

  test("the main yard's own build load is one more session", async () => {
    await load(MAIN_BASEID);
    await load(MAIN_BASEID);

    expect(sessions("main")).toBe(2);
  });

  test("an outpost's build load is not", async () => {
    await load(OUTPOST_BASEID);

    expect(sessions("main")).toBeUndefined();
    expect(sessions("outpost")).toBeUndefined();
  });
});

/**
 * The owner's own build-mode load heals `flinger`/`catapult` from whatever
 * `buildingdata` now says (`syncDerivedLevels`, issue #94), which this file's
 * catch-up stand-ins never touch themselves — so the before/after capture
 * around them (`baseLoad.ts`'s own `flingerBefore` comment) sees that heal
 * too, same as a real Flinger upgrade finishing would (issue #329, #330 WP1).
 */
describe("owner's own load: sight cache invalidation (#329, #330 WP1)", () => {
  test("a main yard's flinger healing from a stale value invalidates the owner's own cache", async () => {
    // The fixture's main yard has no Flinger building at all, so the true,
    // derived level is 0 — different from the stale `flinger: 2` it starts at.
    await load(MAIN_BASEID);

    expect(delCalls).toEqual([`sight:${OWNER}`]);
  });

  test("a main yard whose stored flinger already matches its buildings invalidates nothing", async () => {
    tables.set(Save, [mainSave({ flinger: 0 }), outpostSave()]);

    await load(MAIN_BASEID);

    expect(delCalls).toEqual([]);
  });

  test("...and the owner's alliance too, if they have one", async () => {
    const owner = ownerUser();
    tables.set(Save, [mainSave(), outpostSave()]);
    const ctx = {
      authUser: { ...owner, alliance_id: 11 },
      meetsDiscordAgeCheck: true,
      request: { body: { type: "build", userid: String(OWNER), baseid: MAIN_BASEID, mapversion: "2" } },
    } as unknown as Context;
    const allies = recordSightAlliances();
    await baseLoad(ctx, async () => {});

    expect(delCalls).toContain(`sight:${OWNER}`);
    expect(allies).toContain(11);
  });

  test("an outpost build load with no flinger change invalidates nothing", async () => {
    tables.set(Save, [mainSave(), outpostSave({ flinger: 0 })]);

    await load(OUTPOST_BASEID);

    expect(delCalls).toEqual([]);
  });

  test("an outpost build load that heals the owner's flinger invalidates (cached under the owner, not the outpost)", async () => {
    tables.set(Save, [mainSave(), outpostSave({ flinger: 3 })]);

    await load(OUTPOST_BASEID);

    expect(delCalls).toEqual([`sight:${OWNER}`]);
  });
});


test("wave status is included on the own main yard only", async () => {
  const { setWaveRuns } = await import("../../../services/events/waves/waveRuns.js");
  setWaveRuns([]);
  expect(await load(MAIN_BASEID)).toHaveProperty("wave", null);
  expect(await load(OUTPOST_BASEID)).not.toHaveProperty("wave");
});


test("the loaded wave status matches the status route's reader during a run", async () => {
  const { setWaveRuns } = await import("../../../services/events/waves/waveRuns.js");
  const { readWaveStatus } = await import("../../../services/events/waves/waveFight.js");
  const { memoryWaveProgressStore, useWaveProgressStore } = await import("../../../services/events/waves/waveProgress.js");
  const previous = useWaveProgressStore(memoryWaveProgressStore());
  const now = Math.floor(Date.now() / 1000);
  setWaveRuns([{ event: "wmi1", startsAt: now - 60, endsAt: now + 600 }]);
  try {
    const expected = await readWaveStatus(em as never, OWNER, now);
    expect(expected).not.toBeNull();
    expect((await load(MAIN_BASEID)).wave).toEqual(expected);
    expect(await load(OUTPOST_BASEID)).not.toHaveProperty("wave");
  } finally {
    setWaveRuns([]);
    useWaveProgressStore(previous);
  }
});


test("the own main yard carries announcement and notice fields; an outpost does not", async () => {
  const main = await load(MAIN_BASEID);
  expect(typeof main.announcementMarker).toBe("string");
  expect(main.moderationNotice).toMatchObject({ id: 71, kind: "warn", text: "A notice" });
  expect(noticeReads).toBe(1);
  const outpost = await load(OUTPOST_BASEID);
  expect(outpost).not.toHaveProperty("announcementMarker");
  expect(outpost).not.toHaveProperty("moderationNotice");
  expect(noticeReads).toBe(1);
});

afterEach(() => setLiveMarkSink(null));


test("the own main yard says Krampus's claim is open and asks for \"Krampus unlocked\" while due; an outpost never does (patch 11.10)", async () => {
  const main = await load(MAIN_BASEID);
  expect(main).not.toHaveProperty("krampusnotice");
  expect(main).not.toHaveProperty("krampusclaim");
  expect(main).not.toHaveProperty("krampusunlocked");
  krampusRow = { claim: true, notice: true };
  try {
    expect(await load(MAIN_BASEID)).toMatchObject({ krampusnotice: true, krampusclaim: true, krampusunlocked: true });
    const outpost = await load(OUTPOST_BASEID);
    expect(outpost).not.toHaveProperty("krampusnotice");
    expect(outpost).not.toHaveProperty("krampusclaim");
    // Shown already, still unclaimed (no room yet): the game claims him again on this load.
    krampusRow = { claim: true, notice: false };
    const later = await load(MAIN_BASEID);
    expect(later).toHaveProperty("krampusclaim", true);
    expect(later).not.toHaveProperty("krampusnotice");
  } finally {
    krampusRow = null;
  }
});
