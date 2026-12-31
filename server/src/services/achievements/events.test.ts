import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import type { EntityManager } from "@mikro-orm/core";
import { achievementConfig } from "../../config/AchievementConfig.js";
import {
  attackedPlayer,
  campHallFell,
  KOZU_CAMP_WMID,
  kozuHallFell,
  landedAttackEvents,
  raidStep,
  recordAchievementEvents,
  recordAttackAchievements,
  type DefenderLike,
} from "./events.js";
import { readAchievements } from "./state.js";

/**
 * Map and attack achievement events (issue #204, WP3,
 * `docs/design/achievements.md` §7.2): which landed attacks bring down a
 * Kozu Town Hall, and the short locked transaction that records one, over an
 * in-memory row and a list of bell rows.
 */

type Row = Record<string, unknown>;

/** A record already worked out, so a test sees only its own events. */
const BACKFILLED = { v: 1, s: { thlevel: 3 }, c: { "1": { at: 1, shiny: 5, seen: 1 } }, backfilledAt: 1 };

const db = { row: null as Row | null, bell: [] as Row[], lock: null as unknown, transactions: 0 };

const em = {
  async transactional<T>(cb: (fork: unknown) => Promise<T>): Promise<T> {
    db.transactions += 1;
    let entity: Row | null = null;
    const bell: Row[] = [];
    const fork = {
      async findOne(_entity: unknown, _where: unknown, options: unknown) {
        db.lock = options;
        entity = db.row && structuredClone(db.row);
        return entity;
      },
      async insertMany(_entity: unknown, rows: Row[]) {
        bell.push(...rows);
        return rows.map((_, i) => i + 1);
      },
      async nativeDelete() {},
      getConnection: () => ({ execute: async () => [] }),
      async flush() {},
    };
    const result = await cb(fork);
    if (entity) db.row = structuredClone(entity);
    db.bell.push(...bell);
    return result;
  },
} as unknown as EntityManager;

/** A Kozu camp whose Town Hall is building 0 (`game-data/tribes/v2/kozu.ts`). */
const kozuCamp = (overrides: Row = {}): DefenderLike => ({
  type: "tribe",
  wmid: KOZU_CAMP_WMID,
  buildingdata: {
    "0": { id: 0, t: 14, X: -65, Y: -65, l: 5 },
    "1": { id: 1, t: 6, X: 100, Y: 100, l: 3 },
  } as unknown as DefenderLike["buildingdata"],
  ...overrides,
});

const startingRewards = achievementConfig.rewards;

beforeEach(() => {
  db.row = { basesaveid: 7, userid: 2503, type: "main", credits: 100, outposts: [], achievements: structuredClone(BACKFILLED) };
  db.bell = [];
  db.lock = null;
  db.transactions = 0;
  achievementConfig.rewards = false;
});

afterEach(() => {
  achievementConfig.rewards = startingRewards;
});

describe("kozuHallFell", () => {
  test("Kozu's Map Room 2 camps are wmid 11", () => {
    expect(KOZU_CAMP_WMID).toBe(11);
  });

  test("a Kozu camp's Town Hall standing when the attack began and at 0 after", () => {
    expect(kozuHallFell(kozuCamp(), {}, { "0": 0 })).toBe(true);
    expect(kozuHallFell(kozuCamp(), { "0": 1200 }, { "0": 0, "1": 50 })).toBe(true);
  });

  test("a Town Hall still standing, or a building that is not one, gives nothing", () => {
    expect(kozuHallFell(kozuCamp(), {}, { "0": 1 })).toBe(false);
    expect(kozuHallFell(kozuCamp(), {}, {})).toBe(false);
    expect(kozuHallFell(kozuCamp(), {}, { "1": 0 })).toBe(false);
  });

  test("a Town Hall someone else already flattened gives nothing", () => {
    expect(kozuHallFell(kozuCamp(), { "0": 0 }, { "0": 0 })).toBe(false);
  });

  test("only a Kozu camp: other tribes, outposts and main yards give nothing", () => {
    for (const wmid of [1, 21, 31, 0]) expect(kozuHallFell(kozuCamp({ wmid }), {}, { "0": 0 })).toBe(false);
    expect(kozuHallFell(kozuCamp({ type: "outpost" }), {}, { "0": 0 })).toBe(false);
    expect(kozuHallFell(kozuCamp({ type: "main" }), {}, { "0": 0 })).toBe(false);
  });

  test("an entry with no id is known by its key, as the engine knows it", () => {
    const camp = kozuCamp({ buildingdata: { "4": { t: 14, X: 0, Y: 0, l: 5 } } });
    expect(kozuHallFell(camp, null, { "4": 0 })).toBe(true);
  });
});

describe("recordAchievementEvents", () => {
  test("adds the events on the main row read under a row lock; owed while rewards are off", async () => {
    const recorded = await recordAchievementEvents(em, 7, { wm2hall: 1 }, 1_800_000_000);

    expect(db.lock).toMatchObject({ lockMode: expect.anything(), refresh: true });
    expect(recorded?.unlocked).toEqual([{ id: 10, name: "Kozu Crusher", shiny: 10 }]);
    expect(recorded?.paid).toEqual([]);
    expect(readAchievements(db.row!).s.wm2hall).toBe(1);
    expect(readAchievements(db.row!).c["10"]).toEqual({ at: 1_800_000_000, shiny: 10, unpaid: 1 });
    expect(db.row!.credits).toBe(100);
    expect(db.bell).toEqual([]);
  });

  test("with rewards on it pays once: Shiny and one bell row", async () => {
    achievementConfig.rewards = true;
    await recordAchievementEvents(em, 7, { wm2hall: 1 });
    expect(db.row!.credits).toBe(110);
    expect(db.bell).toHaveLength(1);
    expect(db.bell[0]).toMatchObject({ userid: 2503, baseid: null, kind: "achievement" });

    await recordAchievementEvents(em, 7, { wm2hall: 1 });
    expect(db.row!.credits).toBe(110);
    expect(db.bell).toHaveLength(1);
  });

  test("a row that is gone records nothing", async () => {
    db.row = null;
    expect(await recordAchievementEvents(em, 7, { wm2hall: 1 })).toBeNull();
  });
});

describe("landedAttackEvents", () => {
  test("counts each pu3 and the Kozu hall together", () => {
    const attack = {
      attackerBasesaveid: 7,
      defender: kozuCamp(),
      before: {},
      after: { "0": 0 },
      bombs: [{ id: "pu3" }, { id: "tw3" }, { id: "pu3" }],
    };
    expect(landedAttackEvents(attack)).toEqual({ wm2hall: 1, camps: 1, hugerage: 2 });
    expect(landedAttackEvents({ ...attack, defender: {}, bombs: undefined })).toEqual({});
  });

  test("Kozu Hunter (#392): a landed attack that damaged a Kozu camp counts once, Map Room 1 or 2", () => {
    const base = { attackerBasesaveid: 7, before: {}, after: {} };
    expect(landedAttackEvents({ ...base, defender: kozuCamp(), damage: 12 })).toEqual({ kozuattacks: 1 });
    // A Map Room 1 Kozu tribe has no row: the landing says so.
    expect(landedAttackEvents({ ...base, defender: {}, kozuCamp: true, damage: 3 })).toEqual({ kozuattacks: 1 });
    // No damage (opened and left), or not a Kozu camp: nothing.
    expect(landedAttackEvents({ ...base, defender: kozuCamp(), damage: 0 })).toEqual({});
    expect(landedAttackEvents({ ...base, defender: kozuCamp() })).toEqual({});
    expect(landedAttackEvents({ ...base, defender: { ...kozuCamp(), wmid: KOZU_CAMP_WMID + 10 }, damage: 50 })).toEqual({});
    expect(landedAttackEvents({ ...base, defender: { ...kozuCamp(), type: "main" }, damage: 50 })).toEqual({});
  });
});

describe("recordAttackAchievements", () => {
  const landed = (defender: DefenderLike, after: Row = { "0": 0 }) => ({ attackerBasesaveid: 7, defender, before: {}, after });

  test("a Kozu Town Hall brought down unlocks Kozu Crusher on the attacker's main row", async () => {
    expect(await recordAttackAchievements(em, landed(kozuCamp()))).toBe(true);
    expect(readAchievements(db.row!).c["10"]).toMatchObject({ shiny: 10 });
  });

  test("any other landing opens no transaction at all", async () => {
    // Another tribe's camp with its Town Hall still up.
    expect(await recordAttackAchievements(em, landed(kozuCamp({ wmid: 1 }), { "0": 300 }))).toBe(false);
    expect(await recordAttackAchievements(em, landed(kozuCamp(), { "0": 300 }))).toBe(false);
    expect(db.transactions).toBe(0);
    expect(readAchievements(db.row!).s.wm2hall).toBe(0);
  });

  test("a biggest Putty bomb unlocks Huge Rage once, on any camp, and pays its Shiny", async () => {
    achievementConfig.rewards = true;
    const rage = { ...landed({}, {}), bombs: [{ id: "tw1" }, { id: "pu3" }] };
    expect(await recordAttackAchievements(em, rage)).toBe(true);
    expect(readAchievements(db.row!).s.hugerage).toBe(1);
    expect(readAchievements(db.row!).c["9"]).toMatchObject({ shiny: 10 });
    expect(db.row!.credits).toBe(110);

    expect(await recordAttackAchievements(em, rage)).toBe(true);
    expect(readAchievements(db.row!).s.hugerage).toBe(2);
    expect(db.row!.credits).toBe(110);
    expect(db.bell).toHaveLength(1);
  });

  test("smaller bombs, or none, record nothing", async () => {
    expect(await recordAttackAchievements(em, { ...landed({}, {}), bombs: [{ id: "pu2" }, { id: "pb3" }] })).toBe(false);
    expect(await recordAttackAchievements(em, { ...landed({}, {}), bombs: null })).toBe(false);
    expect(db.transactions).toBe(0);
  });

  test("a failure is logged, never thrown: the attack has landed", async () => {
    const failing = {
      transactional: async () => {
        throw new Error("lock timeout");
      },
    } as unknown as EntityManager;
    expect(await recordAttackAchievements(failing, landed(kozuCamp()))).toBe(false);
  });
});

describe("Tribe Buster and Warpath: any tribe's camp (beta 13)", () => {
  test("a camp of any tribe counts when its Town Hall falls in this attack, a player's yard never", () => {
    for (const wmid of [1, 11, 21, 31]) expect(campHallFell(kozuCamp({ wmid }), {}, { "0": 0 })).toBe(true);
    expect(campHallFell(kozuCamp({ wmid: 1 }), { "0": 0 }, { "0": 0 })).toBe(false);
    expect(campHallFell(kozuCamp({ wmid: 1 }), {}, { "0": 5 })).toBe(false);
    expect(campHallFell(kozuCamp({ type: "main" }), {}, { "0": 0 })).toBe(false);
  });

  test("the 100th unlocks Tribe Buster, the 500th Warpath, each paid once", async () => {
    achievementConfig.rewards = true;
    const camp = { attackerBasesaveid: 7, defender: kozuCamp({ wmid: 1 }), before: {}, after: { "0": 0 } };
    for (const [had, id, pays] of [[98, "30", 10], [498, "31", 25]] as const) {
      db.row = {
        ...db.row,
        credits: 100,
        achievements: { ...BACKFILLED, rev: 13, s: { camps: had }, c: id === "31" ? { ...BACKFILLED.c, "30": { at: 1, shiny: 10 } } : BACKFILLED.c },
      };
      await recordAttackAchievements(em, camp);
      expect(readAchievements(db.row!).c[id]).toBeUndefined();
      await recordAttackAchievements(em, camp);
      expect(readAchievements(db.row!).c[id]).toMatchObject({ shiny: pays });
      await recordAttackAchievements(em, camp);
      expect(db.row!.credits).toBe(100 + pays);
    }
  });
});

describe("Raider and Warlord: one player, once a UTC day (beta 13)", () => {
  const DAY = 86_400;
  const hit = (overrides: Partial<Parameters<typeof attackedPlayer>[0]> = {}) => ({
    attackerBasesaveid: 7,
    defender: { type: "main", saveuserid: 900, buildingdata: {} } as DefenderLike,
    before: {},
    after: {},
    damageBefore: 0,
    damageAfter: 12,
    ...overrides,
  });

  test("a landed attack that damaged a player's main yard or outpost names its owner", () => {
    expect(attackedPlayer(hit())).toBe(900);
    expect(attackedPlayer(hit({ defender: { type: "outpost", saveuserid: 900 } }))).toBe(900);
    // No new damage, a tribe, or nobody's yard.
    expect(attackedPlayer(hit({ damageAfter: 0 }))).toBeNull();
    expect(attackedPlayer(hit({ damageBefore: 40, damageAfter: 40 }))).toBeNull();
    expect(attackedPlayer(hit({ defender: kozuCamp({ saveuserid: 900 }) }))).toBeNull();
    expect(attackedPlayer(hit({ defender: { type: "outpost", saveuserid: 0 } }))).toBeNull();
    expect(attackedPlayer(hit({ kozuCamp: true }))).toBeNull();
  });

  test("the tracker takes each player once, and starts again the next UTC day", () => {
    const now = 20_000 * DAY + DAY - 1;
    const first = raidStep(undefined, 900, now)!;
    expect(first).toEqual({ raidDay: 20_000, raided: [900] });
    expect(raidStep(first, 900, now)).toBeNull();
    expect(raidStep(first, 901, now)?.raided).toEqual([900, 901]);
    expect(raidStep(first, 900, now + 1)).toEqual({ raidDay: 20_001, raided: [900] });
    // The other trackers are kept.
    expect(raidStep({ login: 5, streak: 2 }, 900, now)).toMatchObject({ login: 5, streak: 2 });
  });

  test("attacking the same player all day counts once; the attacker's own yard never", async () => {
    for (let i = 0; i < 3; i += 1) await recordAttackAchievements(em, hit());
    expect(readAchievements(db.row!).s.playerattacks).toBe(1);
    await recordAttackAchievements(em, hit({ defender: { type: "main", saveuserid: 901 } }));
    expect(readAchievements(db.row!).s.playerattacks).toBe(2);
    await recordAttackAchievements(em, hit({ defender: { type: "main", saveuserid: 2503 } }));
    expect(readAchievements(db.row!).s.playerattacks).toBe(2);
  });

  test("the 50th pays Raider and the 200th Warlord, once each", async () => {
    achievementConfig.rewards = true;
    const now = 20_000 * DAY;
    for (const [had, id, pays] of [[48, "32", 15], [198, "33", 25]] as const) {
      db.row = {
        ...db.row,
        credits: 100,
        achievements: { ...BACKFILLED, rev: 13, s: { playerattacks: had }, c: id === "33" ? { ...BACKFILLED.c, "32": { at: 1, shiny: 15 } } : BACKFILLED.c },
      };
      await recordAchievementEvents(em, 7, {}, now, 900);
      expect(readAchievements(db.row!).c[id]).toBeUndefined();
      await recordAchievementEvents(em, 7, {}, now, 901);
      expect(readAchievements(db.row!).c[id]).toMatchObject({ shiny: pays });
      await recordAchievementEvents(em, 7, {}, now, 902);
      expect(db.row!.credits).toBe(100 + pays);
    }
  });
});
