import { describe, expect, mock, test } from "bun:test";
import { memoryRedis } from "../../testing/memoryRedis.js";

/**
 * A wild monster raid's landing on the yard (#226 WP3,
 * `docs/design/wild-raids.md` §6.3), on a hand-made fight outcome: the theft
 * from the bank and the harvesters never below 0, the good defence's Shiny,
 * the repairs, the fired traps and the schedule starting again; and goal N1,
 * "survive a tribe attack" (WP5), which only a good defence counts towards.
 */

mock.module("../../server.js", () => ({
  postgres: { em: {} },
  redis: memoryRedis(),
}));

const { GOOD_DEFENCE_SHINY, landRaid, landedResult } = await import("./raidLanding.js");
const { RAID_PREFERENCES, TROJAN_TRIBE, readSchedule } = await import("./raidSchedule.js");
const { GOALS } = await import("../../game-data/goals.js");
const { goalStatus } = await import("../goals/goalRules.js");
const { readOnboarding } = await import("../onboarding/state.js");
type Outcome = Parameters<typeof landRaid>[1]["outcome"];
type LandingSave = Parameters<typeof landRaid>[0];

const NOW = 1_900_000_000;
const STARTED = NOW - 200;
const NO_LOSS = { r1: 0, r2: 0, r3: 0, r4: 0 };

/** A Town Hall, a twig harvester holding 300, a silo, a fired-able trap and a cannon already repairing. */
const saveOf = (extra: Partial<LandingSave> = {}): LandingSave =>
  ({
    type: "main",
    mapversion: 2,
    wmid: 0,
    buildingdata: {
      "0": { id: 0, t: 14, X: 0, Y: 0, l: 1 },
      "1": { id: 1, t: 1, X: 100, Y: 0, l: 1, st: 300 },
      "2": { id: 2, t: 6, X: 0, Y: 100, l: 1 },
      "3": { id: 3, t: 24, X: 200, Y: 0, l: 1 },
      "4": { id: 4, t: 20, X: 0, Y: 200, l: 1, hp: 100, rE: 1 },
    },
    buildinghealthdata: { "4": 100 },
    resources: { r1: 1000, r2: 50, r3: 0, r4: 0 },
    credits: 100,
    champion: [],
    monsters: {},
    academy: {},
    storedata: {},
    firedtraps: [],
    damage: 0,
    aiattacks: { v: 2, lastattack: 0, nextAttack: STARTED, sessionsSinceLastAttack: 4, attackPreference: 0, recent: [], fight: { id: "r_one", until: NOW + 60 } },
    ...extra,
  }) as LandingSave;

const outcomeOf = (extra: Partial<Outcome> = {}): Outcome => ({
  ticks: 8000,
  health: {},
  damage: 0,
  firedTraps: [],
  destroyedIds: [],
  defenderLoss: { ...NO_LOSS },
  bankLoss: { ...NO_LOSS },
  harvesterLoss: {},
  healthShare: 1,
  bunkerGarrisons: {},
  defenderChampions: [],
  creepsFlung: 10,
  creepsKilled: 10,
  digest: "d",
  ...extra,
});

const land = (save: LandingSave, outcome: Outcome) =>
  landRaid(save, { id: "r_one", tribe: "Kozu", startedAt: STARTED, outcome }, NOW);

describe("landRaid", () => {
  test("a good defence (90% or more) pays exactly 10 Shiny", () => {
    const save = saveOf();
    const result = land(save, outcomeOf({ healthShare: 0.9 }));
    expect(result.defended).toBe(true);
    expect(result.shiny).toBe(GOOD_DEFENCE_SHINY);
    expect(GOOD_DEFENCE_SHINY).toBe(10);
    expect(save.credits).toBe(110);
  });

  test("a wave leaves only the monsters' damage: the catapult's is repaired as it lands, and the fight's own result stands", () => {
    const fought = outcomeOf({ health: { "0": 0, "2": 10, "4": 5 }, damage: 60, healthShare: 0.4, leftWith: { health: { "2": 30, "4": 100 }, damage: 8 } });
    const save = saveOf();
    const result = landRaid(save, { id: "r_wave", tribe: "wave", startedAt: STARTED, outcome: fought }, NOW);
    expect(save.buildinghealthdata).toEqual({ "2": 30, "4": 100 });
    expect(save.damage).toBe(8);
    expect(result.damaged).toEqual([2, 4]);
    expect(save.buildingdata!["0"]!.rE).toBeUndefined();
    expect(result.health).toBe(0.4);
  });

  test("a poor defence pays nothing", () => {
    const save = saveOf();
    const result = land(save, outcomeOf({ healthShare: 0.8999 }));
    expect(result.defended).toBe(false);
    expect(result.shiny).toBe(0);
    expect(save.credits).toBe(100);
  });

  test("a poor defence just short of 90% is never told it held at 90% (B10-09)", () => {
    for (const healthShare of [0.8995, 0.8999, 0.89999]) {
      const save = saveOf();
      const result = land(save, outcomeOf({ healthShare }));
      expect(result.defended).toBe(false);
      // Floored, as the popup floors it: "held at 89%".
      expect(result.health).toBe(0.899);
      expect(readSchedule(save.aiattacks).recent[0]?.health).toBe(0.899);
    }
    // A good defence keeps its share as it was.
    expect(land(saveOf(), outcomeOf({ healthShare: 0.9 })).health).toBe(0.9);
    expect(land(saveOf(), outcomeOf({ healthShare: 0.9567 })).health).toBe(0.956);
  });

  test("theft comes off the bank and the harvester, never below 0", () => {
    const save = saveOf();
    const result = land(
      save,
      outcomeOf({
        bankLoss: { r1: 400, r2: 500, r3: 0, r4: 0 },
        harvesterLoss: { "1": 1000 },
        defenderLoss: { r1: 1400, r2: 500, r3: 0, r4: 0 },
      })
    );
    expect(save.resources).toMatchObject({ r1: 600, r2: 0, r3: 0, r4: 0 });
    expect(save.buildingdata!["1"]!.st).toBe(0);
    expect(result.stolen).toEqual({ r1: 400 + 300, r2: 50, r3: 0, r4: 0 });
  });

  test("a Trojan Horse's fight (tribe wild) steals exactly as a raid's does, even at a good defence, which still pays no Shiny (design §6)", () => {
    const save = saveOf();
    const result = landRaid(
      save,
      {
        id: "r_horse",
        tribe: "wild",
        startedAt: STARTED,
        outcome: outcomeOf({
          healthShare: 0.95,
          bankLoss: { r1: 400, r2: 500, r3: 0, r4: 0 },
          harvesterLoss: { "1": 1000 },
        }),
      },
      NOW
    );
    expect(result.defended).toBe(true);
    expect(result.shiny).toBe(0);
    expect(save.credits).toBe(100);
    expect(save.resources).toMatchObject({ r1: 600, r2: 0, r3: 0, r4: 0 });
    expect(save.buildingdata!["1"]!.st).toBe(0);
    expect(result.stolen).toEqual({ r1: 400 + 300, r2: 50, r3: 0, r4: 0 });
  });

  test("every damaged building is repairing afterwards, its hp in step with the health map", () => {
    const save = saveOf();
    const result = land(save, outcomeOf({ health: { "0": 500, "2": 0, "4": 100 }, damage: 40 }));
    expect(result.damaged).toEqual([0, 2, 4]);
    for (const id of ["0", "2", "4"]) expect(save.buildingdata![id]!.rE).toBe(1);
    expect(save.buildingdata!["0"]!.hp).toBe(500);
    expect(save.buildingdata!["2"]!.hp).toBe(0);
    expect(save.buildingdata!["1"]!.rE).toBeUndefined();
    expect(save.buildinghealthdata).toEqual({ "0": 500, "2": 0, "4": 100 });
    expect(save.damage).toBe(40);
  });

  test("a trap that fired leaves the battle data and stands used, under its own id", () => {
    const save = saveOf();
    // Town Hall 4: room for 20 Booby Traps (Town Hall 1 allows none, and the
    // re-arm list keeps only what the hall has room for, `liveFiredTraps`).
    save.buildingdata!["0"]!.l = 4;
    land(save, outcomeOf({ firedTraps: [3] }));
    expect(save.buildingdata!["3"]).toBeUndefined();
    expect(save.firedtraps).toEqual([expect.objectContaining({ id: 3, t: 24, X: 200, Y: 0 })]);
  });

  test("the wait starts again from the fight's start and the yard's fight lock is lifted", () => {
    const save = saveOf();
    const result = land(save, outcomeOf({ healthShare: 0.95 }));
    const schedule = readSchedule(save.aiattacks);
    expect(schedule.fight).toBeUndefined();
    expect(schedule.lastattack).toBe(STARTED);
    expect(schedule.nextAttack).toBe(STARTED + RAID_PREFERENCES[0].waitSeconds);
    expect(schedule.sessionsSinceLastAttack).toBe(0);
    expect(schedule.lastRaidId).toBe("r_one");
    expect(schedule.recent[0]).toMatchObject({ id: "r_one", tribe: "Kozu", at: STARTED, health: 0.95, shiny: 10 });
    expect(landedResult(save.aiattacks, "r_one")).toMatchObject({
      id: result.id,
      defended: true,
      health: 0.95,
      shiny: 10,
      stolen: result.stolen,
    });
    expect(landedResult(save.aiattacks, "r_other")).toBeNull();
  });
});

describe("goal N1, survive a tribe attack (WP5)", () => {
  const N1 = GOALS.find((goal) => goal.id === "N1")!;

  /** A guided-start player past CR1, so N1 shows; `goals` and `counters` as given. */
  const playerSave = (goals: Record<string, unknown> = {}, counters: Record<string, unknown> = {}) =>
    saveOf({
      onboarding: {
        v: 1,
        guide: { state: "done" },
        goals: { CR1: { done: STARTED - 100, claimed: STARTED - 50 }, ...goals },
        counters: { mushrooms: 3, ...counters },
      },
    });

  const n1 = (save: LandingSave) => goalStatus(N1, save, readOnboarding(save));

  test("N1 counts raids survived, nothing else", () => {
    expect(N1.condition).toEqual({ kind: "counter", counter: "raidsSurvived", target: 1 });
    expect(N1.name).toBe("Survive a Tribe Attack");
  });

  test("a good defence completes N1", () => {
    const save = playerSave();
    expect(n1(save)).toBe("open");
    land(save, outcomeOf({ healthShare: 0.9 }));
    const onboarding = readOnboarding(save);
    expect(onboarding.counters.raidsSurvived).toBe(1);
    // The rest of the record stays as it was.
    expect(onboarding.counters.mushrooms).toBe(3);
    expect(onboarding.goals.CR1).toEqual({ done: STARTED - 100, claimed: STARTED - 50 });
    expect(n1(save)).toBe("ready");
  });

  test("a poor defence does not", () => {
    const save = playerSave();
    land(save, outcomeOf({ healthShare: 0.8999 }));
    expect(readOnboarding(save).counters.raidsSurvived).toBe(0);
    expect(n1(save)).toBe("open");
  });

  test("a Baiter practice run no longer counts", () => {
    expect(n1(playerSave({}, { baiterRuns: 3 }))).toBe("open");
  });

  test("a player who already finished N1 keeps it, even after a poor defence", () => {
    const finished = playerSave({ N1: { done: STARTED - 10 } }, { baiterRuns: 1 });
    const claimed = playerSave({ N1: { done: STARTED - 10, claimed: STARTED - 5 } }, { baiterRuns: 1 });
    for (const save of [finished, claimed]) land(save, outcomeOf({ healthShare: 0.5 }));
    expect(n1(finished)).toBe("ready");
    expect(n1(claimed)).toBe("claimed");
  });
});

describe("Moloch's emergence raid (tribe moloch, docs/design/inferno.md §2.3, owner R5)", () => {
  const landMoloch = (save: LandingSave, outcome: Outcome) =>
    landRaid(save, { id: "r_moloch", tribe: "moloch", startedAt: STARTED, outcome }, NOW);

  test("a good defence pays no Shiny and no goal credit", () => {
    const save = saveOf({ onboarding: { v: 1, guide: { state: "done" }, goals: {}, counters: {} } });
    const result = landMoloch(save, outcomeOf({ healthShare: 0.98 }));
    expect(result.defended).toBe(true);
    expect(result.shiny).toBe(0);
    expect(save.credits).toBe(100);
    expect(readOnboarding(save).counters.raidsSurvived ?? 0).toBe(0);
  });

  test("it steals and damages as any raid does", () => {
    const save = saveOf();
    const result = landMoloch(save, outcomeOf({ healthShare: 0.4, bankLoss: { r1: 400, r2: 0, r3: 0, r4: 0 }, health: { "2": 0 } }));
    expect(result.defended).toBe(false);
    expect(save.resources).toMatchObject({ r1: 600 });
    expect(result.damaged).toContain(2);
  });

  test("the wild raids' timetable is left as it was; the fight lock is lifted and the raid kept in recent", () => {
    const save = saveOf();
    const before = readSchedule(save.aiattacks);
    landMoloch(save, outcomeOf({ healthShare: 0.95 }));
    const schedule = readSchedule(save.aiattacks);
    expect(schedule.fight).toBeUndefined();
    expect(schedule.lastattack).toBe(before.lastattack);
    expect(schedule.nextAttack).toBe(before.nextAttack);
    expect(schedule.sessionsSinceLastAttack).toBe(before.sessionsSinceLastAttack);
    expect(schedule.attackPreference).toBe(before.attackPreference);
    expect(schedule.lastRaidId).toBe("r_moloch");
    expect(schedule.recent[0]).toMatchObject({ id: "r_moloch", tribe: "moloch", shiny: 0 });
    expect(landedResult(save.aiattacks, "r_moloch")).toMatchObject({ tribe: "moloch", shiny: 0, defended: true });
  });
});

describe("goal D1, First Blood: a real raid with a raider killed (Flash's kills: 1)", () => {
  const D1 = GOALS.find((goal) => goal.id === "D1")!;

  /** A player who skipped the guide, so never watched the staged raid. */
  const skipperSave = (extra: Record<string, unknown> = {}) =>
    saveOf({ onboarding: { v: 1, guide: { state: "skipped" }, goals: {}, counters: {}, ...extra } });

  const d1 = (save: LandingSave) => goalStatus(D1, save, readOnboarding(save));

  test("a skipper's First Blood stays open until a raid", () => {
    expect(D1.name).toBe("First Blood");
    expect(d1(skipperSave())).toBe("open");
  });

  test("a raid with one raider killed completes it, even a poor defence", () => {
    const save = skipperSave();
    land(save, outcomeOf({ healthShare: 0.3, creepsKilled: 1 }));
    expect(readOnboarding(save).raidSeen).toBe(NOW);
    expect(readOnboarding(save).counters.raidsSurvived).toBe(0);
    expect(d1(save)).toBe("ready");
  });

  test("a raid that killed nothing does not", () => {
    const save = skipperSave();
    land(save, outcomeOf({ healthShare: 0.2, creepsKilled: 0 }));
    expect(readOnboarding(save).raidSeen).toBeUndefined();
    expect(d1(save)).toBe("open");
  });

  test("the staged raid's time is kept", () => {
    const save = skipperSave({ raidSeen: 123 });
    land(save, outcomeOf({ creepsKilled: 4 }));
    expect(readOnboarding(save).raidSeen).toBe(123);
  });

  test("a good defence already counted before this fix completes it", () => {
    expect(d1(skipperSave({ counters: { raidsSurvived: 1 } }))).toBe("ready");
  });

  test("Moloch and the Trojan Horse give no goal credit", () => {
    for (const tribe of ["moloch", TROJAN_TRIBE]) {
      const save = skipperSave();
      landRaid(save, { id: "r_x", tribe, startedAt: STARTED, outcome: outcomeOf({ creepsKilled: 5 }) }, NOW);
      expect(readOnboarding(save).raidSeen).toBeUndefined();
    }
  });
});

/** Beta 10: the threat moves with a wild raid's landing, and only a wild raid's. */
describe("landRaid: the threat", () => {
  const at = (threat: number) => saveOf({ aiattacks: { ...(saveOf().aiattacks as object), threat } as never });

  test("a good defence raises the next threat, a poor one lowers it; the result says both", () => {
    const good = at(5);
    const won = landRaid(good, { id: "r_one", tribe: "Kozu", startedAt: STARTED, outcome: outcomeOf({ healthShare: 0.95 }), threat: 5 }, NOW);
    expect(won.threat).toBe(5);
    expect(won.nextThreat).toBe(6);
    expect(readSchedule(good.aiattacks).threat).toBe(6);
    expect(readSchedule(good.aiattacks).recent[0]!.threat).toBe(5);

    const poor = at(5);
    const lost = landRaid(poor, { id: "r_one", tribe: "Kozu", startedAt: STARTED, outcome: outcomeOf({ healthShare: 0.5 }), threat: 5 }, NOW);
    expect(lost.nextThreat).toBe(4);
    expect(readSchedule(poor.aiattacks).threat).toBe(4);
  });

  test("the Trojan Horse and Moloch leave it, and say nothing of it", () => {
    for (const tribe of [TROJAN_TRIBE, "moloch"]) {
      const save = at(5);
      const result = landRaid(save, { id: "r_one", tribe, startedAt: STARTED, outcome: outcomeOf({ healthShare: 1 }) }, NOW);
      expect(readSchedule(save.aiattacks).threat).toBe(5);
      expect(result.threat).toBeUndefined();
      expect(result.nextThreat).toBeUndefined();
    }
  });
});

/** Beta 10: Frostmaw's frost raids land as wild raids, never move the threat, and reveal him once. */
describe("landRaid: a frost raid", () => {
  const at = (threat: number, extra: Record<string, unknown> = {}) =>
    saveOf({ aiattacks: { ...(saveOf().aiattacks as object), threat, ...extra } as never });
  const frost = (save: LandingSave, healthShare: number, id = "r_one") =>
    landRaid(save, { id, tribe: "Frost", startedAt: STARTED, outcome: outcomeOf({ healthShare }), threat: 5 }, NOW);

  test("pays a wild raid's prize: 10 Shiny for a 90%+ defence, none for less", () => {
    const won = at(5);
    expect(frost(won, 0.95).shiny).toBe(GOOD_DEFENCE_SHINY);
    expect(won.credits).toBe(100 + GOOD_DEFENCE_SHINY);
    expect(readOnboarding(won).counters.raidsSurvived).toBe(1);
    const lost = at(5);
    expect(frost(lost, 0.5).shiny).toBe(0);
    expect(lost.credits).toBe(100);
  });

  test("never moves the threat, won or lost; the result says it stays", () => {
    for (const share of [1, 0.95, 0.5, 0]) {
      const save = at(5);
      const result = frost(save, share);
      expect(readSchedule(save.aiattacks).threat).toBe(5);
      expect(result.threat).toBe(5);
      expect(result.nextThreat).toBe(5);
    }
  });

  test("starts the wild raids' wait again, as a wild raid does", () => {
    const save = at(5);
    frost(save, 0.95);
    const schedule = readSchedule(save.aiattacks);
    expect(schedule.lastattack).toBe(STARTED);
    expect(schedule.nextAttack).toBe(STARTED + RAID_PREFERENCES[0].waitSeconds);
    expect(schedule.recent[0]).toMatchObject({ id: "r_one", tribe: "Frost", shiny: 10, defended: true });
  });

  test("the first one reveals Frostmaw, won or lost, and the player is marked as having met him", () => {
    for (const share of [1, 0.2]) {
      const save = at(5);
      const result = frost(save, share);
      expect(result.reveal).toBe(true);
      expect(readSchedule(save.aiattacks).frostmaw).toEqual({ at: NOW, raidId: "r_one" });
      // A late finish, answered from `recent`, reveals him too.
      expect(landedResult(save.aiattacks, "r_one")?.reveal).toBe(true);
    }
  });

  test("a later one reveals nothing, and the first meeting is kept", () => {
    const save = at(5, { frostmaw: { at: 123, raidId: "r_first" } });
    const result = frost(save, 0.95, "r_two");
    expect(result.reveal).toBeUndefined();
    expect(readSchedule(save.aiattacks).frostmaw).toEqual({ at: 123, raidId: "r_first" });
    expect(landedResult(save.aiattacks, "r_two")?.reveal).toBeUndefined();
  });

  test("the chain's steps 3 and 4 keep their step, a late finish too, so the result still hides Frostmaw; step 5 reveals him (owner, 10 Dec 2026)", () => {
    for (const step of [3, 4]) {
      const save = at(5);
      const result = landRaid(save, { id: "r_one", tribe: "Frost", startedAt: STARTED, outcome: outcomeOf({ healthShare: 0.95 }), threat: 5, chainStep: step }, NOW);
      expect(result).toMatchObject({ chainStep: step });
      expect(result.reveal).toBeUndefined();
      expect(landedResult(save.aiattacks, "r_one")).toMatchObject({ chainStep: step });
      expect(landedResult(save.aiattacks, "r_one")?.reveal).toBeUndefined();
    }
    const save = at(5);
    const last = landRaid(save, { id: "r_one", tribe: "Frost", startedAt: STARTED, outcome: outcomeOf({ healthShare: 0.95 }), threat: 5, chainStep: 5 }, NOW);
    expect(last).toMatchObject({ chainStep: 5, reveal: true });
    expect(landedResult(save.aiattacks, "r_one")).toMatchObject({ chainStep: 5, reveal: true });
  });

  test("a wild raid of another tribe reveals nothing", () => {
    const save = at(5);
    const result = landRaid(save, { id: "r_one", tribe: "Kozu", startedAt: STARTED, outcome: outcomeOf({ healthShare: 1 }), threat: 5 }, NOW);
    expect(result.reveal).toBeUndefined();
    expect(readSchedule(save.aiattacks).frostmaw).toBeUndefined();
  });
});
