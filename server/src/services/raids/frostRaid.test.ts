import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { CombatBuildingDataMap, ResourceAmounts } from "../../game-rules/combat/types.js";
import {
  FROST_RAID_PERCENT,
  FROST_RAIDS_END,
  FROST_RAIDS_START,
  FROST_TRIBE,
  frostForceAllowed,
  frostLevelAllows,
  frostRaidsAwake,
  frostRollFor,
  type FrostRoll,
} from "./frostRaid.js";
import { planRaid, type RaidPlan } from "./raidPlan.js";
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
  extra: { threat?: number; frostmawMet?: boolean } = {},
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

describe("when frost raids happen", () => {
  test("they are awake from 19 Dec 00:00 to 2 Jan 00:00 Singapore time, the end excluded", () => {
    expect(FROST_RAIDS_START).toBe(sgt(2026, 12, 19));
    expect(FROST_RAIDS_END).toBe(sgt(2027, 1, 2));
    expect(frostRaidsAwake(sgt(2026, 12, 18, 23, 59))).toBe(false);
    expect(frostRaidsAwake(sgt(2026, 12, 19))).toBe(true);
    expect(frostRaidsAwake(sgt(2026, 12, 25, 12))).toBe(true);
    expect(frostRaidsAwake(sgt(2027, 1, 1, 23, 59))).toBe(true);
    expect(frostRaidsAwake(sgt(2027, 1, 2))).toBe(false);
    // Beta 10 ships on 4 Dec with them asleep.
    expect(frostRaidsAwake(sgt(2026, 12, 4, 12))).toBe(false);
  });

  test("only a yard above level 40 may have one; the test flag skips the date, never the level", () => {
    const inWindow = sgt(2026, 12, 20);
    const before = sgt(2026, 12, 4);
    expect(frostLevelAllows(40)).toBe(false);
    expect(frostLevelAllows(41)).toBe(true);
    expect(frostRollFor(40, inWindow, false)).toBeUndefined();
    expect(frostRollFor(40, inWindow, true)).toBeUndefined();
    expect(frostRollFor(41, inWindow, false)).toBe("roll");
    expect(frostRollFor(41, before, false)).toBeUndefined();
    expect(frostRollFor(41, before, true)).toBe("force");
  });

  test("the test hook is off on live unless FROST_RAID_TEST=1", () => {
    expect(frostForceAllowed({ ENV: "production" })).toBe(false);
    expect(frostForceAllowed({ ENV: "production", FROST_RAID_TEST: "1" })).toBe(true);
    expect(frostForceAllowed({ ENV: "local" })).toBe(true);
  });
});

describe("the frost roll (planRaid)", () => {
  test("about 5% of eligible raids are frost raids, drawn from the seed", () => {
    let frost = 0;
    const raids = 1000;
    for (let seed = 1; seed <= raids; seed += 1) if (plan(seed, 45, "roll", {}, true).frost) frost += 1;
    const share = (frost / raids) * 100;
    expect(FROST_RAID_PERCENT).toBe(5);
    expect(share).toBeGreaterThan(3);
    expect(share).toBeLessThan(7);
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

  test("a yard at level 40 or below never has one, even forced", () => {
    for (let seed = 1; seed <= 300; seed += 1) {
      expect(plan(seed, 40, "roll", {}, true).frost).toBeUndefined();
      expect(plan(seed, 40, "force", {}, true)).toEqual(plan(seed, 40, undefined, {}, true));
    }
  }, 30_000);

  test("Krampus leads it at level 6; its army is the rolled tribe's, every wave frost, sized by the threat", () => {
    for (const threat of [0, 7, 15]) {
      const normal = plan(11, 45, undefined, { threat });
      const frost = plan(11, 45, "force", { threat });
      expect(frost.frost).toBe(true);
      expect(frost.tribe).toBe(FROST_TRIBE);
      expect(frost.armyTribe).toBe(normal.tribe as never);
      expect(frost.threat).toBe(threat);
      expect(frost.champion?.t).toBe(6);
      expect(frost.champion?.l).toBe(6);
      // The army is the threat's, as a wild raid's.
      expect(frost.army).toEqual(normal.army);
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
