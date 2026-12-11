import { afterEach, beforeEach, describe, expect, mock, setSystemTime, test } from "bun:test";
import { memoryRedis } from "../../testing/memoryRedis.js";
import { experiencePoints } from "../../game-data/stats/experiencePoints.js";

/**
 * The wild monster raid schedule (#226 WP2, `docs/design/wild-raids.md` §4.1
 * and §8.1): Flash's timing, the due rule's gates one by one, the session
 * count on a yard load, and `aiattacks` out of the client's reach.
 */

const strings = new Map<string, string>();
const redis = memoryRedis(strings);

mock.module("../../server.js", () => ({
  postgres: { em: {} },
  redis,
}));

const { Save } = await import("../../database/models/save.model.js");
const {
  FIRST_RAID_DELAY_SECONDS,
  LONG_GAP_SECONDS,
  RAID_MIN_GAP_SECONDS,
  RAID_PREFERENCES,
  RECENT_RAIDS_KEPT,
  boughtProtection,
  countRaidSession,
  parseRaidPreference,
  raidAlreadyApplied,
  raidDueCheck,
  raidDueNow,
  raidGapEndsAt,
  readSchedule,
  recordRaidFinished,
  scheduleColumn,
  setRaidFrequency,
  startSession,
  withRaidOpened,
} = await import("./raidSchedule.js");
const { MIN_HOURS_BETWEEN_TRIBE_RAIDS } = await import("../../config/RaidConfig.js");
const { openRaid, recordRaidScreen } = await import("./raidStore.js");
const { REAL_ACTION_WINDOW_SECONDS } = await import("../user/online.js");

type Facts = Parameters<typeof raidDueCheck>[0];

const USER = 2505;
const NOW = 1_900_000_000;
const DAY = 24 * 60 * 60;
const LEVEL_9_POINTS = String(experiencePoints[8]);

const at = (seconds: number) => setSystemTime(new Date(seconds * 1000));

/** A main yard that is due in every respect: level 9, 4 sessions, its time come, nothing damaged. */
const dueSave = (extra: Record<string, unknown> = {}) => ({
  type: "main",
  mapversion: 2,
  points: LEVEL_9_POINTS,
  basevalue: "0",
  aiattacks: { v: 2, lastattack: NOW - 3 * DAY, nextAttack: NOW - 10, sessionsSinceLastAttack: 4, attackPreference: 0, recent: [] },
  buildingdata: { "1": { x: 0, y: 0, t: 14, id: 1, l: 1 } },
  buildinghealthdata: {},
  ...extra,
});

const dueFacts = (extra: Partial<Facts> = {}): Facts => ({
  save: dueSave(),
  now: NOW,
  marks: { lastSeen: NOW - 5, lastAction: NOW - 30, challengePending: false },
  screen: { where: "yard", planner: false },
  underAttack: false,
  raidOpen: false,
  ...extra,
});

beforeEach(() => {
  redis.clear();
  at(NOW);
});

afterEach(() => setSystemTime());

describe("reading aiattacks", () => {
  test("nothing stored reads as a fresh schedule", () => {
    for (const raw of [null, undefined, {}, "junk", []]) {
      expect(readSchedule(raw)).toEqual({
        v: 2,
        lastattack: 0,
        sessionsSinceLastAttack: 0,
        attackPreference: 0,
        recent: [],
        threat: 0,
      });
    }
  });

  test("a Flash-era value keeps its numbers, loses its queued raid and keeps the Trojan's s1", () => {
    // `WMATTACK.as:255`, Flash's own example, with `nextAttack` written as Flash did (with a fraction).
    const flash = {
      sessionsSinceLastAttack: 45,
      attackPreference: 0,
      queued: { attack: { C10: 27, C7: 13 }, warned: 1, degrees: 180, attackTime: 1284677486 },
      lastattack: 1284676962,
      nextAttack: 1284612571.734,
      s1: [1, 1284676962, 1],
    };
    expect(readSchedule(flash)).toEqual({
      v: 2,
      lastattack: 1284676962,
      nextAttack: 1284612571,
      sessionsSinceLastAttack: 45,
      attackPreference: 0,
      recent: [],
      s1: [1, 1284676962, 1],
      threat: 0,
    });
  });

  test("numeric strings, out-of-range preferences and negative counts are tidied", () => {
    const schedule = readSchedule({ lastattack: "1703676451", sessionsSinceLastAttack: -3, attackPreference: 7 });
    expect(schedule.lastattack).toBe(1703676451);
    expect(schedule.sessionsSinceLastAttack).toBe(0);
    expect(schedule.attackPreference).toBe(1);
    expect(readSchedule({ attackPreference: "-1" }).attackPreference).toBe(-1);
  });

  test("recent keeps well-formed entries, newest 10", () => {
    const entries = Array.from({ length: 12 }, (_, i) => ({ id: `r_${i}`, at: i, tribe: "Kozu", health: 1, stolen: { r1: "5" }, shiny: 10 }));
    const schedule = readSchedule({ recent: [{ nope: 1 }, ...entries] });
    expect(schedule.recent).toHaveLength(RECENT_RAIDS_KEPT);
    expect(schedule.recent[0]).toEqual({ id: "r_0", at: 0, tribe: "Kozu", health: 1, stolen: { r1: 5 }, shiny: 10 });
  });
});

describe("Flash's timing", () => {
  test("each session adds one", () => {
    const schedule = readSchedule({ lastattack: NOW - DAY, nextAttack: NOW + DAY, sessionsSinceLastAttack: 2 });
    expect(startSession(schedule, NOW)).toMatchObject({ sessionsSinceLastAttack: 3, nextAttack: NOW + DAY });
  });

  test("the first raid ever is due 60 seconds into the session", () => {
    expect(startSession(readSchedule({}), NOW).nextAttack).toBe(NOW + FIRST_RAID_DELAY_SECONDS);
  });

  test("a last raid over 4 days ago makes the next due 60 seconds into the session, renewed each load", () => {
    const old = readSchedule({ lastattack: NOW - LONG_GAP_SECONDS - 1, nextAttack: NOW - DAY, sessionsSinceLastAttack: 9 });
    expect(startSession(old, NOW).nextAttack).toBe(NOW + 60);
    expect(startSession(startSession(old, NOW), NOW + 500).nextAttack).toBe(NOW + 560);
    // Exactly 4 days is not "over".
    const edge = readSchedule({ lastattack: NOW - LONG_GAP_SECONDS, nextAttack: NOW - DAY });
    expect(startSession(edge, NOW).nextAttack).toBe(NOW - DAY);
  });

  test("with no time set, the preference's wait after the last raid", () => {
    const last = NOW - DAY;
    expect(startSession(readSchedule({ lastattack: last, attackPreference: 1 }), NOW).nextAttack).toBe(last + 2 * DAY);
    expect(startSession(readSchedule({ lastattack: last, attackPreference: 0 }), NOW).nextAttack).toBe(last + 3 * DAY);
    expect(startSession(readSchedule({ lastattack: last, attackPreference: -1 }), NOW).nextAttack).toBe(last + 4 * DAY);
  });

  test("more / same / less set 2 / 3 / 4 days after the last raid, with Flash's size", () => {
    const schedule = readSchedule({ lastattack: NOW - DAY, nextAttack: NOW + 5 });
    expect(setRaidFrequency(schedule, 1)).toMatchObject({ attackPreference: 1, nextAttack: NOW + DAY });
    expect(setRaidFrequency(schedule, 0)).toMatchObject({ attackPreference: 0, nextAttack: NOW + 2 * DAY });
    expect(setRaidFrequency(schedule, -1)).toMatchObject({ attackPreference: -1, nextAttack: NOW + 3 * DAY });
    expect(RAID_PREFERENCES).toEqual({
      [-1]: { waitSeconds: 4 * DAY, amplifier: 0.5 },
      0: { waitSeconds: 3 * DAY, amplifier: 1 },
      1: { waitSeconds: 2 * DAY, amplifier: 1.3 },
    });
  });

  test("a preference with no raid yet leaves the time to the 4-day rule", () => {
    expect(setRaidFrequency(readSchedule({ nextAttack: NOW + 60 }), 1)).toMatchObject({ nextAttack: NOW + 60 });
  });

  test("the frequency popup's answers", () => {
    expect([parseRaidPreference("more"), parseRaidPreference("same"), parseRaidPreference("less")]).toEqual([1, 0, -1]);
    expect([parseRaidPreference(1), parseRaidPreference(0), parseRaidPreference(-1)]).toEqual([1, 0, -1]);
    expect([parseRaidPreference("x"), parseRaidPreference(2), parseRaidPreference(undefined)]).toEqual([null, null, null]);
  });

  test("a finished raid restarts the wait from the fight's start and is applied once", () => {
    const before = readSchedule({ lastattack: NOW - 5 * DAY, sessionsSinceLastAttack: 7, attackPreference: 1 });
    const record = { id: "r_a", at: NOW - 100, tribe: "Legionnaire", health: 0.93, stolen: { r1: 40 }, shiny: 10 };
    const after = recordRaidFinished(before, record);
    expect(after).toMatchObject({
      lastattack: NOW - 100,
      nextAttack: NOW - 100 + 2 * DAY,
      sessionsSinceLastAttack: 0,
      attackPreference: 1,
      lastRaidId: "r_a",
      recent: [record],
    });
    expect(raidAlreadyApplied(after, "r_a")).toBe(true);
    expect(raidAlreadyApplied(after, "r_b")).toBe(false);
    // The column round-trips.
    expect(readSchedule(JSON.parse(JSON.stringify(after)))).toEqual(after);
  });
});

describe("the due rule", () => {
  test("due when every gate is open", () => {
    expect(raidDueCheck(dueFacts())).toBeNull();
  });

  test("only a main yard", () => {
    expect(raidDueCheck(dueFacts({ save: dueSave({ type: "outpost" }) }))).toBe("notMainYard");
    expect(raidDueCheck(dueFacts({ save: dueSave({ type: "inferno" }) }))).toBe("notMainYard");
  });

  test("only Map Room 1 or 2", () => {
    expect(raidDueCheck(dueFacts({ save: dueSave({ mapversion: 1 }) }))).toBeNull();
    expect(raidDueCheck(dueFacts({ save: dueSave({ mapversion: 3 }) }))).toBe("mapRoom");
  });

  test("guide: none while Bob's guided start is still to run or running (owner, 11 Dec 2026)", () => {
    const guide = (state: string) => dueSave({ onboarding: { v: 1, guide: { state, step: "collect" } } } as never);
    expect(raidDueCheck(dueFacts({ save: guide("pending") }))).toBe("guide");
    expect(raidDueCheck(dueFacts({ save: guide("active") }))).toBe("guide");
    expect(raidDueCheck(dueFacts({ save: guide("done") }))).toBeNull();
    expect(raidDueCheck(dueFacts({ save: guide("skipped") }))).toBeNull();
    // A legacy save (no record) is never held.
    expect(raidDueCheck(dueFacts({ save: dueSave({ onboarding: null } as never) }))).toBeNull();
  });

  test("level 9 and up", () => {
    const level8 = String(experiencePoints[8]! - 1);
    expect(raidDueCheck(dueFacts({ save: dueSave({ points: level8 }) }))).toBe("level");
  });

  test("4 sessions since the last raid", () => {
    const save = dueSave();
    const aiattacks = { ...(save.aiattacks as object), sessionsSinceLastAttack: 3 };
    expect(raidDueCheck(dueFacts({ save: { ...save, aiattacks } }))).toBe("sessions");
  });

  test("not before its time; with no time set, the preference's wait after the last raid", () => {
    const save = dueSave();
    const base = save.aiattacks as Record<string, unknown>;
    expect(raidDueCheck(dueFacts({ save: { ...save, aiattacks: { ...base, nextAttack: NOW + 1 } } }))).toBe("notYet");
    expect(raidDueCheck(dueFacts({ save: { ...save, aiattacks: { ...base, nextAttack: NOW } } }))).toBeNull();

    const { nextAttack: _, ...unset } = base;
    expect(raidDueCheck(dueFacts({ save: { ...save, aiattacks: { ...unset, lastattack: NOW - 3 * DAY } } }))).toBeNull();
    expect(raidDueCheck(dueFacts({ save: { ...save, aiattacks: { ...unset, lastattack: NOW - 2 * DAY } } }))).toBe("notYet");
    // Never a raid and no session to set a time: not yet.
    expect(raidDueCheck(dueFacts({ save: { ...save, aiattacks: { ...unset, lastattack: 0 } } }))).toBe("notYet");
  });

  test("no protection the player bought: it pauses raids, free protection does not (owner, 2026-10-23)", () => {
    const shop = (item: string, e: number) => ({ [item]: { q: 1, s: NOW - 60, e } });
    for (const item of ["PRO1", "PRO2", "PRO3"]) {
      const save = dueSave({ protected: NOW + 3600, storedata: shop(item, NOW + 3600) });
      expect(raidDueCheck(dueFacts({ save }))).toBe("protected");
    }
    // After being attacked, or a new player's: protected, but nothing bought.
    expect(raidDueCheck(dueFacts({ save: dueSave({ protected: NOW + 3600, storedata: {} }) }))).toBeNull();
    // Bought, but over: the yard is no longer protected.
    expect(raidDueCheck(dueFacts({ save: dueSave({ protected: NOW - 1, storedata: shop("PRO1", NOW - 1) }) }))).toBeNull();
    // Another shop item is not protection.
    expect(raidDueCheck(dueFacts({ save: dueSave({ protected: NOW + 3600, storedata: shop("TOD", NOW + 3600) }) }))).toBeNull();
  });

  test("boughtProtection reads Flash's sanctuary: protected now with a protection item still running", () => {
    expect(boughtProtection({ protected: NOW + 10, storedata: { PRO2: { e: NOW + 10 } } }, NOW)).toBe(true);
    // The Flash save path's entry ends with its own item, before protection stacked on free time.
    expect(boughtProtection({ protected: NOW + 10_000, storedata: { PRO1: { e: NOW + 10 } } }, NOW)).toBe(true);
    expect(boughtProtection({ protected: NOW + 10_000, storedata: { PRO1: { e: NOW - 10 } } }, NOW)).toBe(false);
    expect(boughtProtection({ protected: NOW + 10, storedata: { PRO3: {} } }, NOW)).toBe(true);
    expect(boughtProtection({ protected: NOW, storedata: { PRO3: { e: NOW + 10 } } }, NOW)).toBe(false);
    expect(boughtProtection({ protected: null, storedata: null }, NOW)).toBe(false);
  });

  test("at least 3 hours since the last raid opened, landed or cancelled (owner, 2026-10-19)", () => {
    expect(MIN_HOURS_BETWEEN_TRIBE_RAIDS).toBe(3);
    expect(RAID_MIN_GAP_SECONDS).toBe(3 * 60 * 60);
    const save = dueSave();
    const base = save.aiattacks as Record<string, unknown>;
    const opened = (lastOpenedAt: number) => dueFacts({ save: { ...save, aiattacks: { ...base, lastOpenedAt } } });
    // A raid opened a minute ago and called off: still due by its time, held back by the gap.
    expect(raidDueCheck(opened(NOW - 60))).toBe("tooSoon");
    expect(raidDueCheck(opened(NOW - RAID_MIN_GAP_SECONDS + 1))).toBe("tooSoon");
    expect(raidDueCheck(opened(NOW - RAID_MIN_GAP_SECONDS))).toBeNull();
    // A schedule from before `lastOpenedAt` was kept counts from the last landed raid.
    const legacy = { ...base, lastattack: NOW - 60, nextAttack: NOW - 10 };
    expect(raidDueCheck(dueFacts({ save: { ...save, aiattacks: legacy } }))).toBe("tooSoon");
    expect(raidGapEndsAt(readSchedule(legacy))).toBe(NOW - 60 + RAID_MIN_GAP_SECONDS);
  });

  test("the gap's mark is kept, and read back from the column", () => {
    const schedule = withRaidOpened(readSchedule(dueSave().aiattacks), NOW);
    expect(schedule.lastOpenedAt).toBe(NOW);
    expect(readSchedule(JSON.parse(JSON.stringify(schedule))).lastOpenedAt).toBe(NOW);
    // A session and a landed raid both keep it.
    expect(startSession(schedule, NOW + 5).lastOpenedAt).toBe(NOW);
    expect(recordRaidFinished(schedule, { id: "r", at: NOW + 300, tribe: "kozu", health: 1, stolen: {}, shiny: 10 }).lastOpenedAt).toBe(NOW);
    expect(readSchedule({ lastOpenedAt: "junk" }).lastOpenedAt).toBeUndefined();
  });

  test("nothing damaged or repairing (owner, Q5)", () => {
    const damaged = dueSave({ buildinghealthdata: { "1": 10 } });
    expect(raidDueCheck(dueFacts({ save: damaged }))).toBe("damaged");
    const repairing = dueSave({ buildingdata: { "1": { x: 0, y: 0, t: 14, id: 1, l: 1, hp: 10, rE: 1 } } });
    expect(raidDueCheck(dueFacts({ save: repairing }))).toBe("damaged");
  });

  test("not under attack, and not while a raid is open", () => {
    expect(raidDueCheck(dueFacts({ underAttack: true }))).toBe("underAttack");
    expect(raidDueCheck(dueFacts({ raidOpen: true }))).toBe("raidOpen");
  });

  test("online by #271's rule with the attack load's minute", () => {
    expect(raidDueCheck(dueFacts({ marks: { lastSeen: NOW - 61, lastAction: NOW, challengePending: false } }))).toBe("offline");
    expect(raidDueCheck(dueFacts({ marks: { lastSeen: null, lastAction: NOW, challengePending: false } }))).toBe("offline");
    const idle = { lastSeen: NOW, lastAction: NOW - REAL_ACTION_WINDOW_SECONDS - 1, challengePending: false };
    expect(raidDueCheck(dueFacts({ marks: idle }))).toBe("offline");
    expect(raidDueCheck(dueFacts({ marks: { lastSeen: NOW, lastAction: NOW, challengePending: true } }))).toBe("offline");
  });

  test("only on the yard with the Planner closed; a ping that said nothing never gets one", () => {
    expect(raidDueCheck(dueFacts({ screen: { where: "yard", planner: true } }))).toBe("screen");
    expect(raidDueCheck(dueFacts({ screen: { where: "other", planner: false } }))).toBe("screen");
    expect(raidDueCheck(dueFacts({ screen: null }))).toBe("screen");
  });

  test("protection does not stop a raid (owner, Q6)", () => {
    expect(raidDueCheck(dueFacts({ save: dueSave({ protected: 1, protectedUntil: NOW + DAY }) }))).toBeNull();
  });

  test("raidDueNow reads presence, screen and open raid from Redis", async () => {
    const save = dueSave({ attackid: 0, attacks: [] }) as unknown as InstanceType<typeof Save>;
    expect(await raidDueNow(USER, save, NOW)).toBe("offline");

    await redis.setex(`last-seen:main:${USER}`, 120, String(NOW));
    await redis.setex(`last-action:${USER}`, 600, String(NOW));
    expect(await raidDueNow(USER, save, NOW)).toBe("screen");

    await recordRaidScreen(USER, { where: "yard", planner: false });
    expect(await raidDueNow(USER, save, NOW)).toBeNull();

    await openRaid(USER, { id: "r_1", phase: "warning", tribe: "Kozu", plan: null, seed: 1, attackAt: NOW + 300, warned: 0 }, NOW);
    expect(await raidDueNow(USER, save, NOW)).toBe("raidOpen");

    const attacked = dueSave({ attackid: 9, attacks: [{ starttime: NOW - 10 }] }) as unknown as InstanceType<typeof Save>;
    expect(await raidDueNow(USER, attacked, NOW)).toBe("underAttack");
  });
});

describe("the session count on a yard load", () => {
  // Under the row lock and flushed by the load's catch-up
  // (`catchUpLockedYard`, `yardAction.test.ts`).
  test("writes a Flash-era value back in the server's shape", () => {
    const row: Record<string, unknown> = { basesaveid: 7, type: "main", aiattacks: { sessionsSinceLastAttack: 2, lastattack: NOW - DAY, attackPreference: 1, queued: {} } };

    countRaidSession(row as never, NOW);

    expect(row.aiattacks).toEqual({
      v: 2,
      lastattack: NOW - DAY,
      nextAttack: NOW + DAY,
      sessionsSinceLastAttack: 3,
      attackPreference: 1,
      recent: [],
      // Beta 10's launch threat is written back with it.
      threat: 0,
    });
  });

  test("leaves anything but a main yard alone", () => {
    const row: Record<string, unknown> = { basesaveid: 8, type: "outpost", aiattacks: {} };
    countRaidSession(row as never, NOW);
    expect(row.aiattacks).toEqual({});
  });
});

describe("the column", () => {
  test("a client save can never write aiattacks", () => {
    expect(Save.saveKeys).not.toContain("aiattacks");
    expect(Save.attackSaveKeys).not.toContain("aiattacks");
  });
});

describe("Frostmaw's flags (beta 10, frostRaid.ts)", () => {
  test("met Frostmaw and the test hook's flag survive a read and a write", () => {
    const stored = {
      v: 2,
      lastattack: 10,
      recent: [],
      threat: 3,
      frostmaw: { at: 1_900_000_000, raidId: "r_frost" },
      frostForce: true,
    };
    const schedule = readSchedule(stored);
    expect(schedule.frostmaw).toEqual({ at: 1_900_000_000, raidId: "r_frost" });
    expect(schedule.frostForce).toBe(true);
    const again = readSchedule(scheduleColumn(schedule));
    expect(again.frostmaw).toEqual(schedule.frostmaw);
    expect(again.frostForce).toBe(true);
  });

  test("anything else at those keys reads as never met and not forced", () => {
    for (const frostmaw of [null, 3, "yes", { at: 5 }, { raidId: 7, at: 5 }]) {
      expect(readSchedule({ v: 2, frostmaw }).frostmaw).toBeUndefined();
    }
    expect(readSchedule({ v: 2, frostForce: "true" }).frostForce).toBeUndefined();
    expect(readSchedule({}).frostmaw).toBeUndefined();
  });

  test("a frost raid's record leaves the threat where it was", () => {
    const schedule = readSchedule({ v: 2, recent: [], threat: 4 });
    const record = { id: "r_f", at: 1, tribe: "Frost", health: 1, stolen: {}, shiny: 10, defended: true };
    expect(recordRaidFinished(schedule, record).threat).toBe(4);
    expect(recordRaidFinished(schedule, { ...record, tribe: "Kozu" }).threat).toBe(5);
  });
});
