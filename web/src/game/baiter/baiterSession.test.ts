import { describe, expect, it } from "vitest";
import type { BaseLoadResponse } from "@/api/types";
import { AttackSession } from "@/game/attack/AttackSession";
import { championStatWithFood } from "@/game/combat/rules";
import {
  BAITER_CAP,
  TEST_ROSTER,
  allLevel1,
  allMax,
  armySize,
  baiterTarget,
  capOf,
  championLevels,
  championPowerLevels,
  clampArmy,
  clampLevel,
  consumeBaiterRun,
  defaultLevelOf,
  emptyArmy,
  isUnlocked,
  levelsOf,
  maxOf,
  maxUnlocksAt,
  myArmy,
  myLevels,
  picksOf,
  setBaiterRun,
  spaceOf,
  testChampionEntry,
  hasCrystalUnlocks,
  powerOfUnlocks,
  unlocksOf,
  withChampion,
  withoutChampion,
  type TestArmy,
} from "./baiterSession";

/**
 * The test army of the Baiter's defence simulator (issue #22, WP1,
 * `docs/design/baiter-simulator.md` §5.1): any surface monster at any level,
 * made-up champions, a cap by Baiter level, and the target the test hands the
 * attack scene.
 */

const save = {
  error: 0,
  baseid: "3510",
  buildingdata: {},
  academy: { C1: { level: 6 }, C4: { level: 3 } },
  lockerdata: { C1: { t: 2 }, C4: { t: 2 }, C5: { t: 1 } },
  monsters: { housed: { C1: 40, C12: 2, C200: 9 } },
  resources: { r1: 10, r2: 0, r3: 0, r4: 0 },
  attackerbrains: { 1: { tower: 1 } },
} as unknown as BaseLoadResponse;

/** A lone level 1 Cannon Tower: enough yard for a drop to land on. */
const TOWER_YARD = {
  error: 0,
  id: 1,
  baseid: "3510",
  basesaveid: 1,
  worldsize: [800, 800],
  currenttime: 1_700_000_000,
  buildingdata: { "1": { id: 1, t: 20, l: 1, X: 0, Y: 0 } },
  buildinghealthdata: {},
  resources: { r1: 1000, r2: 0, r3: 0, r4: 0 },
} as unknown as BaseLoadResponse;

/** An army of `counts`, each row at `levels[id]` or 1. */
const armyOf = (
  counts: Record<string, number>,
  levels: Record<string, number> = {},
  champions: TestArmy["champions"] = [],
): TestArmy => ({
  monsters: Object.fromEntries(
    TEST_ROSTER.map((id) => [id, { count: counts[id] ?? 0, level: levels[id] ?? 1 }]),
  ),
  champions,
});

describe("the test roster", () => {
  it("is the 18 surface monsters, in the hatchery's order: no Inferno, no Mini (Q2)", () => {
    expect(TEST_ROSTER).toHaveLength(18);
    expect([...TEST_ROSTER].sort()).toEqual(
      [...Array.from({ length: 17 }, (_, index) => `C${index + 1}`), "C19"].sort(),
    );
    expect(TEST_ROSTER).not.toContain("C18");
    expect(TEST_ROSTER.some((id) => id.startsWith("IC"))).toBe(false);
  });

  it("offers locked monsters too, and only tags them (decision 13)", () => {
    expect(isUnlocked(save, "C1")).toBe(true);
    expect(isUnlocked(save, "C5")).toBe(false);
    expect(isUnlocked(save, "C12")).toBe(false);
    const army = clampArmy(armyOf({ C12: 2 }), 4_800);
    expect(picksOf(army)).toEqual({ C12: 2 });
  });
});

describe("the cap (Q1)", () => {
  it("is set by the Baiter's level, 600 to 4,800 housing space (YARD_PROPS.as:1962)", () => {
    expect([1, 2, 3, 4, 5, 6, 7].map(capOf)).toEqual([600, 900, 1_200, 1_500, 2_100, 3_200, 4_800]);
    expect(BAITER_CAP).toHaveLength(7);
    expect(capOf(0)).toBe(600);
    expect(capOf(9)).toBe(4_800);
  });
});

describe("levels", () => {
  it("clamp to each monster's own range", () => {
    expect(clampLevel("C1", 0)).toBe(1);
    expect(clampLevel("C1", 9)).toBe(6);
    expect(clampLevel("C1", 3.7)).toBe(3);
  });

  it("start at the player's own academy level, or 1 for a monster never trained", () => {
    expect(defaultLevelOf(save, "C1")).toBe(6);
    expect(defaultLevelOf(save, "C4")).toBe(3);
    expect(defaultLevelOf(save, "C12")).toBe(1);
    const army = emptyArmy(save);
    expect(Object.keys(army.monsters)).toEqual([...TEST_ROSTER]);
    expect(army.monsters.C1).toEqual({ count: 0, level: 6 });
    expect(army.monsters.C12).toEqual({ count: 0, level: 1 });
  });

  it("move together with My levels, All level 1 and All max, keeping the counts", () => {
    const army = armyOf({ C1: 10 }, { C1: 2, C4: 5 });
    expect(levelsOf(allLevel1(army))).toEqual(Object.fromEntries(TEST_ROSTER.map((id) => [id, 1])));
    expect(allMax(army).monsters.C1).toEqual({ count: 10, level: 6 });
    expect(myLevels(army, save).monsters.C1).toEqual({ count: 10, level: 6 });
    expect(myLevels(army, save).monsters.C4).toEqual({ count: 0, level: 3 });
    expect(myLevels(army, save).monsters.C12?.level).toBe(1);
  });
});

describe("size", () => {
  it("counts each row at its own level (MonsterBaiterItem.as:35)", () => {
    // A Pokey takes 10 at level 1 and 7 at level 6; a Bolt 20 at any level.
    expect(spaceOf("C1", 1)).toBe(10);
    expect(spaceOf("C1", 6)).toBe(7);
    expect(armySize(armyOf({ C1: 10, C4: 5 }))).toBe(200);
    expect(armySize(armyOf({ C1: 10, C4: 5 }, { C1: 6 }))).toBe(170);
  });

  it("leaves champions out of it", () => {
    const army = withChampion(armyOf({ C1: 10 }), { t: 1, l: 6, pl: 3 });
    expect(armySize(army)).toBe(100);
  });

  it("says how many more of a monster fit, the other rows as they are", () => {
    expect(maxOf(armyOf({ C4: 5 }), "C1", 600)).toBe(50);
    expect(maxOf(armyOf({ C4: 5 }, { C1: 6 }), "C1", 600)).toBe(71);
    expect(maxOf(armyOf({ C4: 30 }), "C1", 600)).toBe(0);
  });
});

describe("clampArmy", () => {
  it("cuts the army back to the cap in roster order and fills in every row", () => {
    const army = clampArmy({ monsters: { C1: { count: 50, level: 1 }, C4: { count: 20, level: 1 } }, champions: [] }, 600);
    expect(Object.keys(army.monsters)).toEqual([...TEST_ROSTER]);
    expect(picksOf(army)).toEqual({ C1: 50, C4: 5 });
    expect(armySize(army)).toBe(600);
  });

  it("makes counts whole and levels fit", () => {
    const army = clampArmy(armyOf({ C1: 2.9 }, { C1: 99, C4: -3 }), 600);
    expect(army.monsters.C1).toEqual({ count: 2, level: 6 });
    expect(army.monsters.C4?.level).toBe(1);
  });
});

describe("My army", () => {
  it("copies the monsters housed now, at the player's levels, and keeps the champions", () => {
    const army = myArmy(withChampion(armyOf({ C4: 7 }), { t: 2, l: 3, pl: 0 }), save);
    expect(picksOf(army)).toEqual({ C1: 40, C12: 2 });
    expect(army.monsters.C1?.level).toBe(6);
    // Drull hatches at power 1: a pick below it is raised to it.
    expect(army.champions).toEqual([{ t: 2, l: 3, pl: 1 }]);
  });
});

describe("champions", () => {
  it("take any type at any level and power level in range", () => {
    expect(championLevels(1)).toBe(6);
    expect(championLevels(5)).toBe(5);
    expect(championPowerLevels(1)).toBe(4);
    expect(championPowerLevels(4)).toBe(3);
    expect(championPowerLevels(5)).toBe(2);
    const army = withChampion(armyOf({}), { t: 5, l: 9, pl: 9 });
    expect(army.champions).toEqual([{ t: 5, l: 5, pl: 2 }]);
    expect(withChampion(armyOf({}), { t: 9, l: 1, pl: 0 }).champions).toEqual([]);
  });

  it("follow the attack's rule: one ordinary champion plus Krallen", () => {
    let army = withChampion(armyOf({}), { t: 5, l: 2, pl: 0 });
    army = withChampion(army, { t: 1, l: 4, pl: 1 });
    expect(army.champions.map((one) => one.t)).toEqual([1, 5]);
    army = withChampion(army, { t: 4, l: 2, pl: 0 });
    expect(army.champions.map((one) => one.t)).toEqual([4, 5]);
    expect(withoutChampion(army, 5).champions.map((one) => one.t)).toEqual([4]);
    const clamped = clampArmy(armyOf({}, {}, [{ t: 1, l: 1, pl: 0 }, { t: 2, l: 1, pl: 0 }]), 600);
    expect(clamped.champions.map((one) => one.t)).toEqual([2]);
  });

  it("maps crystal unlocks 0-3 to power 1-4 for Gorgo, Drull and Fomor, 0-3 for Korath; Krallen has none", () => {
    for (const t of [1, 2, 3]) {
      expect([0, 1, 2, 3].map((unlocks) => powerOfUnlocks(t, unlocks))).toEqual([1, 2, 3, 4]);
      expect([1, 2, 3, 4].map((pl) => unlocksOf({ t, pl }))).toEqual([0, 1, 2, 3]);
      expect(hasCrystalUnlocks(t)).toBe(true);
    }
    expect([0, 1, 2, 3].map((unlocks) => powerOfUnlocks(4, unlocks))).toEqual([0, 1, 2, 3]);
    expect(unlocksOf({ t: 4, pl: 3 })).toBe(3);
    expect(hasCrystalUnlocks(4)).toBe(true);
    expect(hasCrystalUnlocks(5)).toBe(false);
    // A player's own Krampus (patch 12.4): his power level is his count, as Korath's.
    expect(hasCrystalUnlocks(7)).toBe(true);
    expect([0, 1, 2, 3].map((unlocks) => powerOfUnlocks(7, unlocks))).toEqual([0, 1, 2, 3]);
    expect([0, 1, 2, 3].map((pl) => unlocksOf({ t: 7, pl }))).toEqual([0, 1, 2, 3]);
    // A remembered pick below the power a champion hatches with is raised to it.
    expect(withChampion(armyOf({}), { t: 3, l: 2, pl: 0 }).champions).toEqual([{ t: 3, l: 2, pl: 1 }]);
    expect(withChampion(armyOf({}), { t: 1, l: 6, pl: 9 }).champions).toEqual([{ t: 1, l: 6, pl: 4 }]);
  });

  it("cap a crystal champion's unlocks at what its level allows: level 3, 4, 5 each unlock one (owner, 20 Dec 2026)", () => {
    expect([1, 2, 3, 4, 5, 6].map(maxUnlocksAt)).toEqual([0, 0, 1, 2, 3, 3]);
    // Level 1 with 3 unlocks has none: Gorgo back to his hatching power 1, Korath to 0.
    expect(withChampion(armyOf({}), { t: 1, l: 1, pl: 4 }).champions).toEqual([{ t: 1, l: 1, pl: 1 }]);
    expect(withChampion(armyOf({}), { t: 4, l: 2, pl: 3 }).champions).toEqual([{ t: 4, l: 2, pl: 0 }]);
    // Level 4 with 3 unlocks keeps 2.
    const four = withChampion(armyOf({}), { t: 2, l: 4, pl: 4 }).champions[0]!;
    expect(four).toEqual({ t: 2, l: 4, pl: 3 });
    expect(unlocksOf(four)).toBe(2);
    expect(withChampion(armyOf({}), { t: 4, l: 4, pl: 3 }).champions).toEqual([{ t: 4, l: 4, pl: 2 }]);
    expect(withChampion(armyOf({}), { t: 3, l: 3, pl: 4 }).champions).toEqual([{ t: 3, l: 3, pl: 2 }]);
    // Level 5 and 6 allow all three.
    expect(withChampion(armyOf({}), { t: 1, l: 5, pl: 4 }).champions).toEqual([{ t: 1, l: 5, pl: 4 }]);
    // A player's own Krampus (patch 12.4) by the same cap, his power his count: level 4 keeps 2, level 2 none.
    expect(withChampion(armyOf({}), { t: 7, l: 4, pl: 3, s: "defensive" }).champions).toEqual([
      { t: 7, l: 4, pl: 2, s: "defensive" },
    ]);
    expect(withChampion(armyOf({}), { t: 7, l: 2, pl: 3 }).champions).toEqual([{ t: 7, l: 2, pl: 0 }]);
    expect(withChampion(armyOf({}), { t: 7, l: 9, pl: 3 }).champions).toEqual([{ t: 7, l: 6, pl: 3 }]);
    // A remembered or sent army is capped too (`clampArmy`, which `testerRunOf` uses).
    const remembered = clampArmy(armyOf({}, {}, [{ t: 1, l: 2, pl: 4 }, { t: 5, l: 1, pl: 2 }]), 600);
    expect(remembered.champions).toEqual([
      { t: 1, l: 2, pl: 1 },
      // Krallen keeps her own power level at any level.
      { t: 5, l: 1, pl: 2 },
    ]);
    // Lowering the level lowers the unlocks; raising it again does not raise them.
    let army = withChampion(armyOf({}), { t: 1, l: 6, pl: 4 });
    army = withChampion(army, { ...army.champions[0]!, l: 3 });
    expect(army.champions[0]).toEqual({ t: 1, l: 3, pl: 2 });
    army = withChampion(army, { ...army.champions[0]!, l: 6 });
    expect(army.champions[0]).toEqual({ t: 1, l: 6, pl: 2 });
  });

  it("keeps a player's own Krampus (7) in a remembered or sent army since patch 12.4, never the raid's (6)", () => {
    const kept = clampArmy(armyOf({}, {}, [{ t: 7, l: 4, pl: 2, s: "offensive" }, { t: 5, l: 1, pl: 0 }]), 600);
    expect(kept.champions).toEqual([
      { t: 7, l: 4, pl: 2, s: "offensive" },
      { t: 5, l: 1, pl: 0 },
    ]);
    expect(clampArmy(armyOf({}, {}, [{ t: 6, l: 6, pl: 0 }]), 600).champions).toEqual([]);
    expect(withChampion(armyOf({}), { t: 6, l: 4, pl: 0 }).champions).toEqual([]);
  });

  it("Krallen has no Mode: her pick, her roster entry and her drop carry none; Drull keeps his (patch 8.7)", () => {
    const picked = withChampion(withChampion(armyOf({ C1: 5 }), { t: 2, l: 5, pl: 1, s: "offensive" }), {
      t: 5,
      l: 5,
      pl: 0,
      s: "offensive",
    });
    expect(picked.champions).toEqual([
      { t: 2, l: 5, pl: 1, s: "offensive" },
      { t: 5, l: 5, pl: 0 },
    ]);
    // An army remembered from before this patch, her Mode still on it, loses it too.
    const remembered = armyOf({ C1: 5 }, {}, [
      { t: 2, l: 5, pl: 1, s: "offensive" },
      { t: 5, l: 5, pl: 0, s: "defensive" },
    ]);
    expect(clampArmy(remembered, 600).champions).toEqual(picked.champions);
    expect(testChampionEntry({ t: 5, l: 5, pl: 0, s: "defensive" })).not.toHaveProperty("s");
    // The own-yard target comes loaded: a lone Cannon Tower for the drop to land beside.
    const target = baiterTarget({ save: TOWER_YARD, army: remembered, baiterLevel: 1 });
    expect(target.roster.champions.map((one) => one.s)).toEqual(["offensive", undefined]);

    // The drop itself: the test's attack flings her with no Mode, whatever was sent.
    const session = new AttackSession({ target, seed: 1 });
    session.start();
    const drull = session.appendFling({ x: -100, y: -100, monsters: {}, champion: { t: 2, l: 5, s: "offensive" } });
    const krallen = session.appendFling({ x: -100, y: -100, monsters: {}, champion: { t: 5, l: 5, s: "defensive" } });
    expect(drull.champion).toMatchObject({ t: 2, s: "offensive" });
    expect(krallen.champion).toMatchObject({ t: 5 });
    expect(krallen.champion).not.toHaveProperty("s");
    expect(session.flingLog().events.map((one) => (one.kind === "fling" ? one.champion?.s : null))).toEqual([
      "offensive",
      undefined,
    ]);
  });

  it("are made up: full health, active and with no learned brain (Q6)", () => {
    const entry = testChampionEntry({ t: 4, l: 3, pl: 2, s: "defensive" });
    expect(entry).toEqual({
      t: 4,
      l: 3,
      pl: 2,
      // Below its top level a champion has no food-bonus ranks to earn yet;
      // the power level adds no health.
      hp: championStatWithFood("G4", "health", 3, 0),
      status: 0,
      ft: 0,
      fd: 0,
      fb: 0,
      s: "defensive",
    });
    expect(entry).not.toHaveProperty("b");
  });

  it("fight fully fed: every food-bonus rank at the top level (owner 2026-10-23)", () => {
    for (const t of [1, 2, 3, 4]) {
      const top = championLevels(t);
      const id = `G${t}`;
      const entry = testChampionEntry({ t, l: top, pl: 0 });
      expect(entry.fb).toBe(3);
      expect(entry.hp).toBe(championStatWithFood(id, "health", top, 3));
      expect(entry.hp).toBeGreaterThan(championStatWithFood(id, "health", top, 0));
    }
    // Gorgo L6 fully fed, as its cage card shows it: 250,000.
    expect(testChampionEntry({ t: 1, l: 6, pl: 0 }).hp).toBe(250_000);
    // Krallen's food-bonus ranks add nothing, so it is unchanged.
    const krallen = testChampionEntry({ t: 5, l: 5, pl: 0 });
    expect(krallen.hp).toBe(championStatWithFood("G5", "health", 5, 0));
  });
});

describe("the hand-off and the attack target", () => {
  const run = {
    save,
    army: withChampion(armyOf({ C1: 20, C4: 5 }, { C1: 3 }), { t: 1, l: 2, pl: 1 }),
    baiterLevel: 2,
  };

  it("hands one run from the yard to the scene, once", () => {
    setBaiterRun(run);
    expect(consumeBaiterRun()).toBe(run);
    expect(consumeBaiterRun()).toBeNull();
  });

  it("fights on the own yard with its defenders, against the test army and nothing else (Q7)", () => {
    const defended = {
      ...save,
      buildingdata: { "5": { id: 5, t: 22, l: 1, X: 0, Y: 0, m: { C1: 4 } } },
      champion: [{ t: 2, l: 3, hp: 800, pl: 1, status: 0, fd: 0, ft: 0, fb: 0 }],
    } as unknown as BaseLoadResponse;
    const target = baiterTarget({ ...run, save: defended });
    expect(target).toMatchObject({ baseid: "3510", kind: "wild", name: "Wild monsters" });
    // The yard defends itself as in a real attack (#195): garrisons, its own levels, the caged champion.
    expect((target.load as { defenderforces?: unknown }).defenderforces).toEqual({
      bunkers: { 5: { C1: 4 } },
      defenderLevels: { C1: 6, C4: 3 },
      defenderChampions: [{ t: 2, l: 3, hp: 800, pl: 1, fb: 0 }],
    });
    expect(target.roster).toEqual({
      monsters: { C1: 20, C4: 5 },
      levels: { ...Object.fromEntries(TEST_ROSTER.map((id) => [id, 1])), C1: 3 },
      champions: [testChampionEntry({ t: 1, l: 2, pl: 1 })],
      flingerLevel: 0,
      catapultLevel: 0,
      sources: [],
      siege: null,
      resources: null,
    });
  });

  it("an Inferno monster in a main yard's bunker defends at its Inferno level and rank (beta 12, inferno-ranks1)", () => {
    const defended = {
      ...save,
      type: "main",
      buildingdata: { "5": { id: 5, t: 22, l: 1, X: 0, Y: 0, m: { IC1: 4, C1: 2 } } },
      // The main Academy never trains an Inferno monster; the load sends its Inferno
      // level and Infernal Lab rank, whatever the Descent (no `infernohatch` here).
      infernoacademy: { IC1: { level: 3, powerup: 2 }, IC2: { level: 1 } },
    } as unknown as BaseLoadResponse;
    const target = baiterTarget({ ...run, save: defended });
    const forces = (target.load as { defenderforces?: { defenderLevels?: unknown; defenderRanks?: unknown } })
      .defenderforces;
    expect(forces?.defenderLevels).toEqual({ C1: 6, C4: 3, IC1: 3, IC2: 1 });
    expect(forces?.defenderRanks).toEqual({ IC1: 2 });
  });

  it("fights at the player's own Monster Lab ranks, whatever level a row is set to (#352)", () => {
    const researched = {
      ...save,
      academy: { C1: { level: 6 }, C4: { level: 3, powerup: 2 } },
    } as unknown as BaseLoadResponse;
    expect(baiterTarget({ ...run, save: researched }).roster.ranks).toEqual({ C4: 2 });
    expect(baiterTarget(run).roster).not.toHaveProperty("ranks");
  });

  it("leaves the load's frozen champion brains behind, so a test champion is a fresh one (Q6)", () => {
    const target = baiterTarget(run);
    expect(target.load).not.toHaveProperty("attackerbrains");
    expect(save.attackerbrains).toBeDefined();
  });
});
