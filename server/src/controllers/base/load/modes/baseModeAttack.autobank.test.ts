import { incomeProjectionStandIn } from "../../../../testing/incomeProjection.js";
import { afterEach, beforeEach, describe, expect, mock, setSystemTime, test } from "bun:test";
import { Save } from "../../../../database/models/save.model.js";
import { User } from "../../../../database/models/user.model.js";
import { WorldMapCell } from "../../../../database/models/worldmapcell.model.js";
import type { AttackSession } from "../../../../services/base/attackSession.js";
import { matchesWhere } from "../../../../testing/matchesWhere.js";

/**
 * The attack load autobanks the defender before it snapshots the pool the
 * loot is taken from (issue #179, outposts WP4). Drives `baseModeAttack` over
 * an in-memory stand-in for the rows it reads; the attack session it starts
 * (and its `defenderResources`, the snapshot) is kept to be read back. The
 * stand-in hands out the rows themselves, as an identity map would.
 */

const ATTACKER = 2505;
const OWNER = 77;
const HOUR = 3600;
const OUTPOST_BASEID = "2000241208";
const MAIN_BASEID = "2000245210";

type Row = Record<string, unknown>;

const now = () => Math.floor(Date.now() / 1000);

let tables: Map<unknown, Row[]>;
const store = new Map<string, string>();
const sessions = new Map<number, AttackSession>();

const matches = (row: Row, where: Row): boolean =>
  Object.entries(where).every(([key, value]) =>
    key === "$and"
      ? (value as Row[]).every((part) => matches(row, part))
      : key === "$or"
        ? (value as Row[]).some((part) => matches(row, part))
        : value !== null && typeof value === "object" && "$in" in value
          ? (value.$in as unknown[]).includes(row[key])
          : row[key] === value
  );

interface StandIn extends ReturnType<typeof incomeProjectionStandIn> {
  findOne: (entity: unknown, where: Row) => Promise<Row | null>;
  find: (entity: unknown, where: Row) => Promise<Row[]>;
  transactional: (run: (tx: StandIn) => Promise<unknown>) => Promise<unknown>;
  create: (entity: unknown, data: Row) => Row;
  persist: () => void;
  nativeUpdate: (entity: unknown, where: Row, data: Row) => Promise<number>;
  flush: () => Promise<void>;
  execute: (sql: string, params: unknown[]) => Promise<Row[]>;
}

const em: StandIn = {
  ...incomeProjectionStandIn((entity, where) => em.find(entity, where)),
  findOne: async (entity: unknown, where: Row) =>
    (tables.get(entity) ?? []).find((row) => matches(row, where)) ?? null,
  find: async (entity: unknown, where: Row) => (tables.get(entity) ?? []).filter((row) => matches(row, where)),
  transactional: async (run) => run(em),
  create: (_entity: unknown, data: Row) => data,
  persist: () => {},
  // The attack load's claim (`claimAttack.ts`): one conditional write.
  nativeUpdate: async (entity, where, data) => {
    const hit = (tables.get(entity) ?? []).filter((row) => matchesWhere(row, where));
    for (const row of hit) Object.assign(row, data);
    return hit.length;
  },
  flush: async () => {},
  // A player's main row by user id, to count a quest (the hatch quest, patch 7.8).
  execute: async (sql: string, params: unknown[]) => {
    if (!sql.includes('bym."user"')) throw new Error("no database");
    const main = (tables.get(Save) ?? []).find((row) => row.userid === params[0] && row.type === "main");
    return main ? [{ basesaveid: main.basesaveid }] : [];
  },
};

// Its bell rows are `notifications.db.test.ts`'s matter: an attack that settles its yard writes one.
const realBell = { ...(await import("../../../../services/notifications/notifications.js")) };
mock.module("../../../../services/notifications/notifications.js", () => ({ ...realBell, tellFinished: async () => undefined }));
mock.module("../../../../server.js", () => ({
  postgres: { em },
  redis: {
    get: async (key: string) => store.get(key) ?? null,
    setex: async (key: string, _ttl: number, value: string) => {
      store.set(key, value);
      return "OK";
    },
    del: async (key: string) => (store.delete(key) ? 1 : 0),
  },
}));

mock.module("../../../../services/maproom/v2/validateRange.js", () => ({
  validateRange: async () => {},
  rangeCheckV2: async () => ({ cell: null, verdict: { ok: true, via: "main" } }),
}));

mock.module("../../../../services/base/attackSessionStore.js", () => ({
  startAttackSession: async (basesaveid: number, session: AttackSession) => {
    sessions.set(basesaveid, session);
  },
  readAttackSession: async (basesaveid: number) => sessions.get(basesaveid) ?? null,
  endAttackSession: async () => {},
}));

const { baseModeAttack } = await import("./baseModeAttack.js");

/** A main yard; the catch-up finds nothing to do on it. */
const mainRow = (basesaveid: number, userid: number, baseid: string, extra: Row = {}): Row => ({
  basesaveid,
  baseid,
  userid,
  saveuserid: userid,
  type: "main",
  mapversion: 2,
  mr2upgraded: 1,
  worldid: "world-a",
  attackid: 0,
  attacks: [],
  protected: 0,
  savetime: now() - 10,
  credits: 0,
  points: "0",
  flinger: 0,
  catapult: 0,
  resources: { r1: 1_000, r2: 1_000, r3: 1_000, r4: 1_000 },
  buildingdata: {
    "0": { id: 0, t: 14, X: 0, Y: 0, l: 10 },
    "1": { id: 1, t: 11, X: 200, Y: 200, l: 2 },
  },
  buildinghealthdata: {},
  storedata: {},
  monsters: {},
  lockerdata: {},
  academy: {},
  champion: [],
  mushrooms: { l: [], s: now() },
  researchdata: {},
  outposts: [],
  ...extra,
});

/** Four level 10 Goo Factories: 224 goo a tick at height 125. */
const gooFactories = () =>
  Object.fromEntries([10, 11, 12, 13].map((id) => [String(id), { id, t: 4, X: id * 40, Y: 0, l: 10 }]));

const outpostRow = (): Row => ({
  basesaveid: 900,
  baseid: OUTPOST_BASEID,
  userid: OWNER,
  saveuserid: OWNER,
  type: "outpost",
  mapversion: 2,
  worldid: "world-a",
  attackid: 0,
  attacks: [],
  protected: 0,
  savetime: now() - 10,
  resources: {},
  buildingdata: { "1": { id: 1, t: 112, X: 0, Y: -50, l: 1 }, ...gooFactories() },
  buildinghealthdata: {},
  storedata: {},
  monsters: {},
  academy: {},
  outposts: [],
});

const defenderMain = () => tables.get(Save)!.find((row) => row.basesaveid === 700)!;

beforeEach(() => {
  store.clear();
  sessions.clear();
  tables = new Map<unknown, Row[]>([
    [
      Save,
      [
        mainRow(2526, ATTACKER, "2000241207"),
        mainRow(700, OWNER, MAIN_BASEID, {
          outposts: [[241, 208, OUTPOST_BASEID]],
          buildingresources: { t: now() - HOUR },
        }),
        outpostRow(),
      ],
    ],
    [
      WorldMapCell,
      [
        { baseid: OUTPOST_BASEID, map_version: 2, x: 241, y: 208, terrainHeight: 125 },
        { baseid: MAIN_BASEID, map_version: 2, x: 245, y: 210, terrainHeight: 125 },
      ],
    ],
    [User, [{ userid: OWNER, username: "owner" }]],
  ]);
});

const attack = async (baseid: string) => {
  const attackerSave = tables.get(Save)!.find((row) => row.basesaveid === 2526)!;
  const user = { userid: ATTACKER, username: "attacker", save: attackerSave } as unknown as User;
  const { save } = await baseModeAttack({ user, baseid, mapversion: 2, attackerLevel: 40 });
  return sessions.get(save.basesaveid);
};

/** An hour of four level 10 Goo Factories at height 125, on the 1,000 held. */
const PAID = 1_000 + 224 * 360;

describe("the attack load autobanks the defender before the loot snapshot", () => {
  test("an outpost: its owner's main pool is paid, and the session keeps the paid pool", async () => {
    const session = await attack(OUTPOST_BASEID);

    expect((defenderMain().resources as Row).r4).toBe(PAID);
    expect(session?.defenderResources).toEqual({ r1: 1_000, r2: 1_000, r3: 1_000, r4: PAID });
  });

  test("a main yard with outposts: paid in its catch-up, before the snapshot", async () => {
    const session = await attack(MAIN_BASEID);

    expect((defenderMain().resources as Row).r4).toBe(PAID);
    expect(session?.defenderResources).toEqual({ r1: 1_000, r2: 1_000, r3: 1_000, r4: PAID });
  });

  test("the attacker's own clock starts too, and pays them nothing without outposts", async () => {
    await attack(OUTPOST_BASEID);
    const attacker = tables.get(Save)!.find((row) => row.basesaveid === 2526)!;
    expect(attacker.resources).toEqual({ r1: 1_000, r2: 1_000, r3: 1_000, r4: 1_000 });
    expect(attacker.buildingresources).toEqual({ t: expect.any(Number) });
  });
});

describe("the attack load serves the defence and keeps it in the session (#195)", () => {
  test("an outpost: its own garrisons, at its owner's main-yard academy levels", async () => {
    const outpost = tables.get(Save)!.find((row) => row.basesaveid === 900)!;
    (outpost.buildingdata as Row)["20"] = { id: 20, t: 22, X: 300, Y: 300, l: 1, m: { C1: 3 } };
    defenderMain().academy = { C1: { level: 4 } };

    const attackerSave = tables.get(Save)!.find((row) => row.basesaveid === 2526)!;
    const user = { userid: ATTACKER, username: "attacker", save: attackerSave } as unknown as User;
    const { save, defenderForces } = await baseModeAttack({
      user,
      baseid: OUTPOST_BASEID,
      mapversion: 2,
      attackerLevel: 40,
    });

    expect(defenderForces).toEqual({ bunkers: { 20: { C1: 3 } }, defenderLevels: { C1: 4 }, defenderChampions: [] });
    expect(sessions.get(save.basesaveid)?.defenderForces).toEqual(defenderForces);
  });

  test("a main yard: the champion at home in its cage, not one that is away", async () => {
    defenderMain().champion = [
      { t: 1, l: 2, hp: 500, pl: 0, status: 1 },
      { t: 3, l: 4, hp: 900, pl: 1, status: 0 },
    ];
    const session = await attack(MAIN_BASEID);
    // At its health as the load's catch-up healed it.
    const champions = session?.defenderForces?.defenderChampions ?? [];
    expect(champions).toHaveLength(1);
    const champion = champions[0];
    expect(champion).toMatchObject({ t: 3, l: 4, pl: 1 });
    expect(champion?.hp).toBeGreaterThanOrEqual(900);
    expect(champion?.hp).toBe(Math.floor((defenderMain().champion as { hp: number }[])[1]!.hp));
  });

  test("a main yard: a Krallen and a basic champion both at home both defend (#310)", async () => {
    defenderMain().champion = [
      { t: 5, l: 5, hp: 9000, pl: 2, status: 0 },
      { t: 3, l: 6, hp: 900, pl: 1, status: 0 },
    ];
    const session = await attack(MAIN_BASEID);
    const champions = session?.defenderForces?.defenderChampions ?? [];
    expect(champions.map((champion) => champion.t)).toEqual([5, 3]);
  });
});

describe("the attack load freezes both sides' shop boosts (beta.4)", () => {
  // The clock stands still on a whole second, so "seconds left" can't tick from
  // 3,600 to 3,599 between setting a boost and the load reading it (CI 11 Nov).
  beforeEach(() => setSystemTime(new Date(Math.floor(Date.now() / 1000) * 1000 + 100)));
  afterEach(() => setSystemTime());

  const running = () => ({ q: 1, s: now() - 60, e: now() + 3_600 });
  const over = () => ({ q: 1, s: now() - 90_000, e: now() - 60 });

  test("the defender's own, and the attacker's monster boosts off their main yard", async () => {
    defenderMain().storedata = { TOD: running(), MOD: running(), MDOD: over(), POD: running() };
    const attackerSave = tables.get(Save)!.find((row) => row.basesaveid === 2526)!;
    attackerSave.storedata = { TOD: running(), MSOD: running(), MDOD: running(), MOD: over() };

    const session = await attack(MAIN_BASEID);

    // Each as the whole seconds it has left, so it can run out mid-battle.
    expect(session?.defenderForces?.buffs).toEqual({
      defender: { towerDamage: 3_600, monsterDamage: 3_600 },
      // Their Tower Overdrive stays home: an attacker brings no towers.
      attacker: { monsterArmour: 3_600, monsterSpeed: 3_600 },
    });
  });

  test("an outpost defends with its own Tower Overdrive, not its main yard's", async () => {
    defenderMain().storedata = { TOD: running(), MOD: running() };
    const session = await attack(OUTPOST_BASEID);
    expect(session?.defenderForces?.buffs).toBeUndefined();

    sessions.clear();
    const outpost = tables.get(Save)!.find((row) => row.basesaveid === 900)!;
    outpost.storedata = { TOD: running() };
    outpost.attackid = 0;
    const again = await attack(OUTPOST_BASEID);
    expect(again?.defenderForces?.buffs).toEqual({ defender: { towerDamage: 3_600 } });
  });

  test("no boosts anywhere: the defence is served as before", async () => {
    const session = await attack(MAIN_BASEID);
    expect(session?.defenderForces).not.toHaveProperty("buffs");
  });
});

describe("Map Room 2's neighbour defence bonus (docs/mr2-neighbours.md)", () => {
  /** The outpost's cell as its owner's, with one more of the owner's outposts next to it. */
  const ringOutpost = () => {
    const cells = tables.get(WorldMapCell)!;
    Object.assign(cells.find((row) => row.baseid === OUTPOST_BASEID)!, { uid: OWNER, base_type: 3 });
    // (241, 208) is an odd column: (241, 207) above it is a neighbour.
    cells.push({ baseid: "2000241207x", map_version: 2, world: "world-a", x: 241, y: 207, uid: OWNER, base_type: 3, terrainHeight: 125 });
    // Someone else's, also next to it: not a friend.
    cells.push({ baseid: "2000242208x", map_version: 2, world: "world-a", x: 242, y: 208, uid: 999, base_type: 3, terrainHeight: 125 });
  };
  const saved = process.env.MR2_NEIGHBOUR_BONUS;
  const restore = () => {
    if (saved === undefined) delete process.env.MR2_NEIGHBOUR_BONUS;
    else process.env.MR2_NEIGHBOUR_BONUS = saved;
  };

  test("switched off (the default): the defence is served exactly as before, with no count", async () => {
    delete process.env.MR2_NEIGHBOUR_BONUS;
    try {
      ringOutpost();
      const session = await attack(OUTPOST_BASEID);
      expect(session?.defenderForces).toEqual({ bunkers: {}, defenderLevels: {}, defenderChampions: [] });
    } finally {
      restore();
    }
  });

  test("switched on: the owner's own neighbouring outpost is counted, served and kept", async () => {
    process.env.MR2_NEIGHBOUR_BONUS = "on";
    try {
      ringOutpost();
      const session = await attack(OUTPOST_BASEID);
      expect(session?.defenderForces).toEqual({
        bunkers: {},
        defenderLevels: {},
        defenderChampions: [],
        neighbours: 1,
      });
    } finally {
      restore();
    }
  });

  test("switched on, with no friend next to it: nothing is added", async () => {
    process.env.MR2_NEIGHBOUR_BONUS = "on";
    try {
      const session = await attack(MAIN_BASEID);
      expect(session?.defenderForces).not.toHaveProperty("neighbours");
    } finally {
      restore();
    }
  });
});

describe("the attack load ends the attacker's bought protection, notice and all (#200)", () => {
  test.each([
    ["a player's main yard", MAIN_BASEID],
    ["a player's outpost", OUTPOST_BASEID],
  ])("attacking %s drops the attacker's PRO entry with its protection", async (_what, baseid) => {
    const attackerSave = tables.get(Save)!.find((row) => row.basesaveid === 2526)!;
    attackerSave.protected = now() + 86_400;
    attackerSave.storedata = { PRO1: { q: 1, s: now(), e: now() + 86_400 }, BST: { q: 1, e: now() + 600 } };

    await attack(baseid);

    expect(attackerSave.protected).toBe(0);
    expect(attackerSave.storedata).toEqual({ BST: { q: 1, e: expect.any(Number) } });
  });
});

describe("the hatch quest at the attack load (patch 7.8)", () => {
  /** A daily set holding one "hatch N of `monster`" quest at 0, for today. */
  const hatchQuest = (monster: string, need: number) => ({
    v: 1,
    daily: {
      period: new Date(now() * 1000).toISOString().slice(0, 10),
      swaps: 0,
      bonus: false,
      quests: [{ slot: 0, kind: "hatchMonster", variant: monster, need, have: 0, claimed: false, rewards: [] }],
    },
  });
  const hatchHave = () => (defenderMain().dailyquests as { daily: { quests: { have: number }[] } }).daily.quests[0]!.have;

  test("a defending outpost's monsters that finished hatching count once, on its owner's quests", async () => {
    const { catchUpArmyRow } = await import("../../../../services/yard/armies.js");
    const { jobQuestEvents } = await import("../../../../services/quests/hooks.js");
    defenderMain().dailyquests = hatchQuest("C1", 50);
    // The outpost's hatchery finished a queue of 4 Pokeys since its last catch-up.
    const outpost = tables.get(Save)!.find((row) => row.basesaveid === 900)!;
    Object.assign(outpost.buildingdata as Row, {
      "20": { id: 20, t: 15, X: 100, Y: 100, l: 6 },
      "21": { id: 21, t: 15, X: 160, Y: 100, l: 6 },
      "9": { id: 9, t: 13, X: 100, Y: 160, l: 3 },
    });
    outpost.monsters = { saved: now() - 600, housed: { C1: 10 }, h: [["", 0, [["C1", 4, 3]]]], hid: [9], hstage: [0], hcc: [] };

    await attack(OUTPOST_BASEID);

    expect((outpost.monsters as { housed: unknown }).housed).toEqual({ C1: 14 });
    expect(hatchHave()).toBe(4);
    // Written with the attack, so the next catch-up of the outpost finds none of them.
    expect(jobQuestEvents(catchUpArmyRow(outpost as never, defenderMain() as never, now()).jobs)).toEqual({});
  });
});

describe("the attack load's levels for Inferno monsters (beta 10)", () => {
  test("an Inferno monster brought up through the Cavern fights at its Inferno Academy level", async () => {
    const attackerSave = tables.get(Save)!.find((row) => row.basesaveid === 2526)!;
    attackerSave.baseid_inferno = 7001;
    attackerSave.academy = { C1: { level: 4 } };
    attackerSave.monsters = { housed: { C1: 5, IC2: 4 } };
    // Housing to keep them and a Flinger to send them.
    attackerSave.buildingdata = {
      ...(attackerSave.buildingdata as Row),
      "2": { id: 2, t: 15, X: 400, Y: 0, l: 3 },
      "3": { id: 3, t: 5, X: 0, Y: 400, l: 3 },
    };
    tables.get(Save)!.push({ basesaveid: 7002, baseid: "7001", userid: ATTACKER, type: "inferno", academy: { IC2: { level: 3 } } });
    attackerSave.homebase = ["241", "207"];
    attackerSave.flinger = 3;

    const session = await attack(OUTPOST_BASEID);

    expect(session?.entryHoused).toEqual({ "2000241207": { C1: 5, IC2: 4 } });
    // Before beta 10 the surface read the main Academy only, so IC2 fought at level 1.
    expect(session?.attackerAcademy).toEqual({ C1: 4, IC2: 3 });
  });
});
