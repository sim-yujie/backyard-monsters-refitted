import { afterAll, beforeEach, describe, expect, mock, test } from "bun:test";
import { Save } from "../../../../database/models/save.model.js";
import { Truce } from "../../../../database/models/truce.model.js";
import { User } from "../../../../database/models/user.model.js";
import { WorldMapCell } from "../../../../database/models/worldmapcell.model.js";
import { World } from "../../../../database/models/world.model.js";
import type { AttackSession } from "../../../../services/base/attackSession.js";
import { matchesWhere } from "../../../../testing/matchesWhere.js";
import { generateBaseId } from "../../../../utils/generateBaseId.js";
import { WILD_MONSTER_EXPIRATION } from "../../../../services/maproom/wildMonsterExpiry.js";

/**
 * A Map Room 2 wild monster camp heals 12 hours after its last attack
 * (`wildMonsterExpiry.ts`). The map already showed such a camp as healed and
 * opening it regrew it (`baseModeView`), but attacking it straight from the map
 * fought the old, damaged row. The attack load now regrows it too, in place and
 * only once nothing can refuse the attack, never under someone else's attack
 * (`campInPlay.ts`), and with a conditional claim that only one of two attacks
 * at the same moment can win (`regrowCamp.ts`). Drives `baseModeAttack` over the
 * in-memory stand-in of `baseModeAttack.online.test.ts`.
 */

const ATTACKER = 2505;
const WORLD = "world-a";
const ATTACKER_BASEID = "2000241207";
const CAMP_X = 241;
const CAMP_Y = 209;
const CAMP_BASEID = generateBaseId(WORLD, CAMP_X, CAMP_Y);
const CAMP_ROW = 4100;

type Row = Record<string, unknown>;

const now = () => Math.floor(Date.now() / 1000);

let tables: Map<unknown, Row[]>;
let refuseRange: boolean;
/** Conditional claims tried, and how many changed a row. */
let claims: { tried: number; won: number };
/** When set, every attack waits at the range check until this many have arrived. */
let rangeBarrier: { size: number; arrived: number; open: () => void; opened: Promise<void> } | null;
const store = new Map<string, string>();
const sessions = new Map<number, AttackSession>();

interface StandIn {
  findOne: (entity: unknown, where: Row) => Promise<Row | null>;
  find: (entity: unknown, where: Row) => Promise<Row[]>;
  transactional: (run: (tx: StandIn) => Promise<unknown>) => Promise<unknown>;
  create: (entity: unknown, data: Row) => Row;
  persist: () => void;
  nativeUpdate: (entity: unknown, where: Row, data: Row) => Promise<number>;
  assign: (row: Row, data: Row) => Row;
  flush: () => Promise<void>;
}

const em: StandIn = {
  findOne: async (entity, where) => (tables.get(entity) ?? []).find((row) => matchesWhere(row, where)) ?? null,
  find: async (entity, where) => (tables.get(entity) ?? []).filter((row) => matchesWhere(row, where)),
  transactional: async (run) => run(em),
  create: (_entity, data) => data,
  persist: () => {},
  nativeUpdate: async (entity, where, data) => {
    claims.tried += 1;
    const hit = (tables.get(entity) ?? []).filter((row) => matchesWhere(row, where));
    for (const row of hit) Object.assign(row, data);
    claims.won += hit.length;
    return hit.length;
  },
  assign: (row, data) => Object.assign(row, data),
  flush: async () => {},
};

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
  validateRange: async () => {
    if (refuseRange) throw new Error("out of range");
    if (rangeBarrier) {
      rangeBarrier.arrived += 1;
      if (rangeBarrier.arrived >= rangeBarrier.size) rangeBarrier.open();
      await rangeBarrier.opened;
    }
  },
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
const { tribeSaveV2 } = await import("../../../../services/maproom/v2/tribeSaveV2.js");
const { attackSessionKey } = await import("../../../../services/base/attackSession.js");

const attackerRow = (): Row => ({
  basesaveid: 2526,
  baseid: ATTACKER_BASEID,
  userid: ATTACKER,
  saveuserid: ATTACKER,
  type: "main",
  mapversion: 2,
  mr2upgraded: 1,
  worldid: WORLD,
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
});

/** The camp's row as its last attack left it: 60% damaged, saved `age` seconds ago. */
const damagedCamp = (age: number): Row => ({
  ...(tribeSaveV2(CAMP_BASEID, WORLD) as unknown as Row),
  basesaveid: CAMP_ROW,
  damage: 60,
  destroyed: 0,
  savetime: now() - age,
  attackid: 0,
  attacks: [],
  protected: 0,
});

const seed = (camp: Row) => {
  tables = new Map<unknown, Row[]>([
    [Save, [attackerRow(), camp]],
    [
      WorldMapCell,
      [
        { baseid: ATTACKER_BASEID, map_version: 2, x: 241, y: 207, terrainHeight: 125 },
        { baseid: CAMP_BASEID, map_version: 2, x: CAMP_X, y: CAMP_Y, terrainHeight: 125 },
      ],
    ],
    [World, [{ uuid: WORLD }]],
    [User, [{ userid: ATTACKER, username: "alice" }]],
    [Truce, []],
  ]);
};

const attack = () => {
  const own = tables.get(Save)!.find((row) => row.saveuserid === ATTACKER && row.type === "main")!;
  const user = { userid: ATTACKER, username: "alice", save: own } as unknown as User;
  return baseModeAttack({ user, baseid: CAMP_BASEID, mapversion: 2, attackerLevel: 40 });
};

beforeEach(() => {
  store.clear();
  sessions.clear();
  refuseRange = false;
  claims = { tried: 0, won: 0 };
  rangeBarrier = null;
});

/* mock.module stays registered for later files in a plain `bun test`: leave the stand-in in range. */
afterAll(() => {
  refuseRange = false;
  rangeBarrier = null;
});

describe("attacking a wild monster camp straight from the map (camp healing)", () => {
  test("a camp attacked within its 12 hours is fought as its last attack left it", async () => {
    const camp = damagedCamp(60 * 60);
    seed(camp);

    const { save } = await attack();

    expect(save as unknown).toBe(camp);
    expect(save.damage).toBe(60);
    expect(claims.tried).toBe(0);
  });

  test("a camp past its 12 hours is fought fresh: its row is reset in place", async () => {
    const camp = damagedCamp(WILD_MONSTER_EXPIRATION + 60);
    seed(camp);

    const { save } = await attack();

    expect(save as unknown).toBe(camp);
    expect(save.basesaveid).toBe(CAMP_ROW);
    expect(save.baseid).toBe(CAMP_BASEID);
    expect(save.worldid).toBe(WORLD);
    expect(save.damage ?? 0).toBe(0);
    expect(save.destroyed ?? 0).toBe(0);
    expect(save.wmid).toBe(camp.wmid as number);
    // Fresh for the expiry rule at once, so nothing regrows it under this attack.
    expect(save.savetime).toBeGreaterThanOrEqual(now() - 5);
    expect(tables.get(Save)!.filter((row) => row.baseid === CAMP_BASEID)).toHaveLength(1);
    // Its session is on the row, so a second attacker sees the camp in play.
    expect(sessions.has(CAMP_ROW)).toBe(true);
  });

  test("a destroyed camp heals the same way", async () => {
    const camp = { ...damagedCamp(WILD_MONSTER_EXPIRATION + 60), damage: 100, destroyed: 1 };
    seed(camp);

    const { save } = await attack();

    expect(save as unknown).toBe(camp);
    expect(save.damage ?? 0).toBe(0);
    expect(save.destroyed ?? 0).toBe(0);
  });

  test("an attack refused for range leaves the expired row alone", async () => {
    const camp = damagedCamp(WILD_MONSTER_EXPIRATION + 60);
    seed(camp);
    refuseRange = true;

    const before = camp.savetime;
    await expect(attack()).rejects.toThrow("out of range");
    expect(claims.tried).toBe(0);
    expect(camp.damage).toBe(60);
    expect(camp.savetime).toBe(before);
  });

  test("an expired camp still under someone's attack is refused, not regrown under them", async () => {
    const camp = damagedCamp(WILD_MONSTER_EXPIRATION + 60);
    seed(camp);
    store.set(attackSessionKey(CAMP_ROW), "{}");

    await expect(attack()).rejects.toThrow();
    expect(claims.tried).toBe(0);
    expect(camp.damage).toBe(60);
  });

  test("two attacks on the same healed camp at once: one regrows it, the other fights that camp", async () => {
    const camp = damagedCamp(WILD_MONSTER_EXPIRATION + 60);
    seed(camp);
    // Both have read the expired row and passed the in-play check before
    // either regrows it: the race the conditional claim is there for.
    let open = () => {};
    const opened = new Promise<void>((resolve) => (open = resolve));
    rangeBarrier = { size: 2, arrived: 0, open, opened };

    const [first, second] = await Promise.all([attack(), attack()]);

    expect(claims).toEqual({ tried: 2, won: 1 });
    expect(first.save as unknown).toBe(camp);
    expect(second.save as unknown).toBe(camp);
    expect(camp.damage ?? 0).toBe(0);
    expect(tables.get(Save)!.filter((row) => row.baseid === CAMP_BASEID)).toHaveLength(1);
  });
});

describe("Repeat attack's putty fee: the attack load's beforeCommit hook (owner, 20 Nov 2026)", () => {
  const withHook = (beforeCommit: (attackerSave: Save) => void) => {
    const own = tables.get(Save)!.find((row) => row.saveuserid === ATTACKER && row.type === "main")!;
    const user = { userid: ATTACKER, username: "alice", save: own } as unknown as User;
    return baseModeAttack({ user, baseid: CAMP_BASEID, mapversion: 2, attackerLevel: 40, beforeCommit });
  };

  test("runs after every refusal and before the attack is written; its charge is in the session's pool", async () => {
    const camp = damagedCamp(60 * 60);
    seed(camp);
    const seen: { attackid: unknown; sessions: number }[] = [];
    const flush = em.flush;
    let flushesAtHook = -1;
    let flushes = 0;
    em.flush = async () => {
      flushes += 1;
    };
    try {
      await withHook((attackerSave) => {
        seen.push({ attackid: camp.attackid, sessions: sessions.size });
        flushesAtHook = flushes;
        attackerSave.resources = { ...(attackerSave.resources as object), r3: 400 } as Save["resources"];
      });
    } finally {
      em.flush = flush;
    }
    // Not yet under attack, no session, and the attack's own flush still to
    // come (the catch-ups before it flush their own rows).
    expect(seen).toEqual([{ attackid: 0, sessions: 0 }]);
    expect(flushes).toBeGreaterThan(flushesAtHook);
    expect(camp.attackid).not.toBe(0);
    // The pool the Catapult's shots are priced against holds the charge.
    expect(sessions.get(CAMP_ROW)?.attackerResources?.r3).toBe(400);
  });

  test("a hook that refuses leaves the camp free and no session", async () => {
    const camp = damagedCamp(60 * 60);
    seed(camp);
    await expect(
      withHook(() => {
        throw new Error("not enough putty");
      })
    ).rejects.toThrow("not enough putty");
    expect(camp.attackid).toBe(0);
    expect(sessions.size).toBe(0);
  });

  test("with no hook (a hand-played attack) the pool is untouched", async () => {
    const camp = damagedCamp(60 * 60);
    seed(camp);
    await attack();
    expect(sessions.get(CAMP_ROW)?.attackerResources?.r3).toBe(1_000);
  });
});

/*
 * The shield (owner, 15 Dec 2026: "warn for camps too"): a Map Room 2 camp's
 * attack ends the attacker's own damage protection, as a player's does, which
 * is why the page asks first (`web/src/game/attack/ownShield.ts`,
 * `attackEndsShield`). An attack refused before it starts keeps it.
 */
describe("attacking a Map Room 2 camp ends the attacker's shield", () => {
  const shielded = () => {
    const own = tables.get(Save)!.find((row) => row.saveuserid === ATTACKER && row.type === "main")!;
    own.protected = now() + 7 * 24 * 60 * 60;
    return own;
  };

  test("the attack starts: the shield is gone", async () => {
    seed(damagedCamp(60 * 60));
    const own = shielded();
    await attack();
    expect(own.protected).toBe(0);
  });

  test("refused for range: the shield stays", async () => {
    seed(damagedCamp(60 * 60));
    const own = shielded();
    const until = own.protected;
    refuseRange = true;
    await expect(attack()).rejects.toThrow("out of range");
    expect(own.protected).toBe(until);
  });
});
