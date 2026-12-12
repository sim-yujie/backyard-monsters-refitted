import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { CombatBuildingDataMap, ResourceAmounts } from "../../game-rules/combat/types.js";
import {
  FROST_AFTER_CHAIN_PERCENT,
  FROST_TRIBE,
  frostChanceAt,
  frostForceAllowed,
  frostRaidsAwake,
  frostRollFor,
  type FrostRoll,
} from "./frostRaid.js";
import { FROST_ARMY_MONSTERS, frostArmy, planRaid, type RaidPlan } from "./raidPlan.js";
import type { FrostWindow } from "../events/eventSchedule/scheduleGame.js";
import { raidView } from "./raidFlow.js";
import type { OpenRaid } from "./raidStore.js";

/** Frostmaw's frost raids (beta 10, owner 29 Nov 2026): the roll, the window, the gate, Krampus. */

const SANDBOX = JSON.parse(
  readFileSync(fileURLToPath(new URL("../../../../web/test/fixtures/baseload-sandbox-yard.json", import.meta.url)), "utf8"),
) as { buildingdata: CombatBuildingDataMap; resources: Partial<ResourceAmounts> };

/** A small yard (a harvester, a silo, a Cannon Tower), for the many-raid checks: the sandbox's raids take ~13 ms each. */
const SMALL: CombatBuildingDataMap = {
  "1": { id: 1, t: 1, l: 5, X: 0, Y: 0, st: 10_000 },
  "2": { id: 2, t: 6, l: 3, X: 120, Y: 0 },
  "3": { id: 3, t: 20, l: 3, X: 0, Y: 120 },
} as unknown as CombatBuildingDataMap;

const plan = (
  seed: number,
  level: number,
  frost?: FrostRoll,
  extra: { threat?: number; frostmawMet?: boolean; chainStep?: number } = {},
  small = false,
): RaidPlan => {
  const planned = planRaid({
    buildingdata: small ? SMALL : SANDBOX.buildingdata,
    resources: small ? { r1: 50_000, r2: 50_000, r3: 0, r4: 0 } : SANDBOX.resources,
    level,
    preference: 0,
    seed,
    ...(frost ? { frost } : {}),
    ...extra,
  });
  if (!planned) throw new Error("the sandbox yard always has a raid");
  return planned;
};

/** Unix seconds for a Singapore (UTC+8) wall-clock time. */
const sgt = (year: number, month: number, day: number, hour = 0, minute = 0): number =>
  Date.UTC(year, month - 1, day, hour - 8, minute) / 1000;

/** A Frostmaw run as the Events page sets one. */
const RUN: FrostWindow = { startsAt: sgt(2026, 12, 19), endsAt: sgt(2027, 1, 2), chance: 50, gapHours: 23, ringDays: [5, 6, 7, 8, 9], lootEach: [3_000_000, 4_000_000, 5_000_000, 6_000_000, 8_000_000], lootGoo: [1_200_000, 1_600_000, 2_000_000, 2_400_000, 3_200_000], helperShiny: 5, helpsPerDay: 5, helperMinDamage: 20 };

describe("when frost raids happen", () => {
  test("only while a Frostmaw run is on, the end excluded; none is set in code (owner, 8 Dec 2026)", () => {
    expect(frostRaidsAwake(sgt(2026, 12, 18, 23, 59), [RUN])).toBe(false);
    expect(frostRaidsAwake(sgt(2026, 12, 19), [RUN])).toBe(true);
    expect(frostRaidsAwake(sgt(2027, 1, 1, 23, 59), [RUN])).toBe(true);
    expect(frostRaidsAwake(sgt(2027, 1, 2), [RUN])).toBe(false);
    expect(frostRaidsAwake(sgt(2026, 12, 25), [])).toBe(false);
  });

  test("a wild raid rolls only after the player's chain, in a run; the test flag forces one at any time", () => {
    const inRun = sgt(2026, 12, 20);
    const before = sgt(2026, 12, 4);
    expect(frostRollFor(inRun, false, false, [RUN])).toBeUndefined();
    expect(frostRollFor(inRun, false, true, [RUN])).toBe("roll");
    expect(frostRollFor(before, false, true, [RUN])).toBeUndefined();
    expect(frostRollFor(before, true, false, [RUN])).toBe("force");
    // No level gate any more: every player.
    expect(frostRollFor(inRun, false, true, [RUN])).toBe("roll");
  });

  test("the after-chain chance is the run's, 50 by default", () => {
    expect(FROST_AFTER_CHAIN_PERCENT).toBe(50);
    expect(frostChanceAt(sgt(2026, 12, 20), [{ ...RUN, chance: 30 }])).toBe(30);
    expect(frostChanceAt(sgt(2026, 12, 4), [RUN])).toBe(50);
  });

  test("the test hook is off on live unless FROST_RAID_TEST=1", () => {
    expect(frostForceAllowed({ ENV: "production" })).toBe(false);
    expect(frostForceAllowed({ ENV: "production", FROST_RAID_TEST: "1" })).toBe(true);
    expect(frostForceAllowed({ ENV: "local" })).toBe(true);
  });
});

describe("the frost roll (planRaid)", () => {
  test("about half of the after-chain raids are frost raids, drawn from the seed", () => {
    let frost = 0;
    const raids = 600;
    for (let seed = 1; seed <= raids; seed += 1) if (plan(seed, 45, "roll", {}, true).frost) frost += 1;
    const share = (frost / raids) * 100;
    expect(share).toBeGreaterThan(44);
    expect(share).toBeLessThan(56);
    // The same seed always gives the same answer.
    for (let seed = 1; seed <= 50; seed += 1) {
      expect(plan(seed, 45, "roll", {}, true).frost).toBe(plan(seed, 45, "roll", {}, true).frost);
    }
  }, 30_000);

  test("a raid that rolls no frost is exactly the raid planned without the roll", () => {
    let checked = 0;
    for (let seed = 1; checked < 20; seed += 1) {
      const rolled = plan(seed, 45, "roll", { threat: 12 });
      if (rolled.frost) continue;
      expect(rolled).toEqual(plan(seed, 45, undefined, { threat: 12 }));
      checked += 1;
    }
  });

  test("any level may have one now", () => {
    expect(plan(3, 12, "force", {}, true).frost).toBe(true);
  });

  test("Krampus leads it at level 6; its army is the rolled tribe's in frost monsters, every wave frost, sized by the threat", () => {
    for (const threat of [0, 7, 15]) {
      const normal = plan(11, 45, undefined, { threat });
      const frost = plan(11, 45, "force", { threat });
      expect(frost.frost).toBe(true);
      expect(frost.tribe).toBe(FROST_TRIBE);
      expect(frost.armyTribe).toBe(normal.tribe as never);
      expect(frost.threat).toBe(threat);
      expect(frost.champion?.t).toBe(6);
      expect(frost.champion?.l).toBe(6);
      // The army is the threat's, as a wild raid's, turned to frost monsters.
      expect(frost.army).toEqual(frostArmy(normal.army, {}).army);
      for (const monster of Object.keys(frost.army)) expect(FROST_ARMY_MONSTERS).toContain(monster);
      const size = (army: Record<string, number>): number => Object.values(army).reduce((a, b) => a + b, 0);
      expect(size(frost.army)).toBe(size(normal.army));
      expect(frost.sides).toEqual(normal.sides as number[]);
      const waves = frost.log.events.filter((event) => !event.retreat);
      expect(waves.length).toBeGreaterThan(0);
      for (const wave of waves) expect(wave.frost).toBe(true);
      const krampus = frost.log.events.filter((event) => event.champion);
      expect(krampus).toHaveLength(1);
      expect(krampus[0]!.champion).toMatchObject({ t: 6, l: 6 });
      // None of the plain raid's waves is frost.
      for (const wave of normal.log.events) expect(wave.frost).toBeUndefined();
    }
  });

  test("it warns as a mystery until the player has met Frostmaw", () => {
    expect(plan(11, 45, "force").mystery).toBe(true);
    expect(plan(11, 45, "force", { frostmawMet: true }).mystery).toBeUndefined();
    expect(plan(11, 45, undefined, { frostmawMet: true }).mystery).toBeUndefined();
  });
});

describe("the chain's raid steps (planRaid with chainStep)", () => {
  test("steps 3 and 4 are frost mysteries with no champion; step 5 brings Krampus at level 6", () => {
    for (const threat of [0, 8, 15]) {
      for (const step of [3, 4]) {
        const raid = plan(11, 45, undefined, { threat, chainStep: step });
        expect(raid.frost).toBe(true);
        expect(raid.tribe).toBe(FROST_TRIBE);
        expect(raid.mystery).toBe(true);
        expect(raid.chainStep).toBe(step);
        expect(raid.threat).toBe(threat);
        expect(raid.champion).toBeUndefined();
        expect(raid.log.events.some((event) => event.champion)).toBe(false);
        for (const monster of Object.keys(raid.army)) expect(FROST_ARMY_MONSTERS).toContain(monster);
      }
      const five = plan(11, 45, undefined, { threat, chainStep: 5 });
      expect(five.mystery).toBe(true);
      expect(five.champion).toMatchObject({ t: 6, l: 6 });
    }
  });

  test("a chain step is a mystery even for a player who met Frostmaw", () => {
    expect(plan(11, 45, undefined, { chainStep: 4, frostmawMet: true }).mystery).toBe(true);
  });
});

describe("frostArmy", () => {
  test("turns each raider into its frost twin, one for one, keeping the nearer start", () => {
    const turned = frostArmy({ C2: 4, C6: 1, C12: 2, C15: 3, C4: 5, C7: 1 }, { C2: 100, C6: 40, C4: 25, C7: 30 });
    expect(turned.army).toEqual({ C6: 5, C10: 2, C16: 3, C8: 6 });
    expect(turned.distances).toEqual({ C6: 40, C8: 25 });
  });
});

describe("the alert's view of a frost raid (raidView)", () => {
  const open = (planned: RaidPlan): OpenRaid => ({
    id: "r_frost",
    phase: "warning",
    tribe: planned.tribe,
    plan: planned,
    seed: 11,
    attackAt: 1000,
    warned: 0,
  });

  test("says frost and mystery, and Krampus as its champion", () => {
    const view = raidView(open(plan(11, 45, "force", { threat: 3 })));
    expect(view.tribe).toBe("Frost");
    expect(view.frost).toBe(true);
    expect(view.mystery).toBe(true);
    expect(view.champion).toEqual({ t: 6, l: 6 });
    expect(view.threat).toBe(3);
  });

  test("an open one has no mystery; a plain raid neither", () => {
    const met = raidView(open(plan(11, 45, "force", { frostmawMet: true })));
    expect(met.frost).toBe(true);
    expect(met.mystery).toBeUndefined();
    const plain = raidView(open(plan(11, 45)));
    expect(plain.frost).toBeUndefined();
    expect(plain.mystery).toBeUndefined();
  });
});
