import { describe, expect, test } from "bun:test";

import { GOAL_MENU, GOAL_POINTS, STEP_PRICES } from "../../config/AllianceConfig.js";
import { AllianceType } from "../../enums/Alliance.js";
import { goalAmounts, goalMenuFor, goalPoints, goalTarget, isGoalOnMenu } from "./allianceProgress.js";
import { composeShout } from "./shoutText.js";
import { AllianceMessageType } from "../../enums/Alliance.js";

/** The goal rules of 12 Nov 2026 (owner): what counts, targets, points. */
describe("alliance goal rules", () => {
  test("Hatch monsters is off the menu (owner, 12 Nov 2026): hatching counts towards no goal, an old goal's shout says nothing", () => {
    expect(GOAL_MENU.some((g) => g.kind === "hatch")).toBe(false);
    for (const type of [AllianceType.MIDAS, AllianceType.CONQUEST, AllianceType.FORTRESS]) {
      expect(goalMenuFor(type).some((g) => g.kind === "hatch")).toBe(false);
    }
    expect(isGoalOnMenu("hatch")).toBe(false);
    expect(isGoalOnMenu("tribeDestroy")).toBe(true);
    expect(goalAmounts({ hatch: 3, "hatch:C1": 3, "hatch:C12": 1 })).toEqual({});
    expect(goalAmounts({ hatch: 3, tribeDestroy: 1 })).toEqual({ tribeDestroy: 1 });
    // An old "goal set" / "goal reached" line for it has nothing to say, so the feed leaves it out.
    expect(composeShout(AllianceMessageType.GOAL_SET, "Gil", JSON.stringify({ kind: "hatch", tier: "easy" }))).toBe("");
    expect(composeShout(AllianceMessageType.GOAL_DONE, "Gil", JSON.stringify({ kind: "hatch", tier: "easy", points: 15 }))).toBe("");
    expect(composeShout(AllianceMessageType.GOAL_SET, "Gil", JSON.stringify({ kind: "loot", tier: "easy" }))).toBe(
      "Gil set a goal: Loot resources (Easy)."
    );
  });

  test("win attacks on players: only attackWin:player counts, never a plain attackWin (camps, bots)", () => {
    expect(goalAmounts({ attackWin: 1 })).toEqual({});
    expect(goalAmounts({ attackWin: 1, "attackWin:player": 1 })).toEqual({ attackWin: 1 });
  });

  test("a cancelled upgrade comes back as -1; other negative counts are ignored", () => {
    expect(goalAmounts({ upgradeResource: 1 })).toEqual({ upgrade: 1 });
    expect(goalAmounts({ upgradeDefence: -1 })).toEqual({ upgrade: -1 });
    expect(goalAmounts({ upgradeResource: 1, upgradeDefence: -1 })).toEqual({});
    expect(goalAmounts({ catapultHit: -2, lootR1: -5 })).toEqual({});
    expect(goalAmounts({ lootR1: 5, lootR4: 7, catapultHit: 2 })).toEqual({ loot: 12, catapultHit: 2 });
  });

  test("the final targets per type (owner, 19 Dec 2026, desk goal-audit1); no member-count scaling", () => {
    const menu = (type: AllianceType) =>
      Object.fromEntries(
        goalMenuFor(type).map((g) => [g.kind, (["easy", "medium", "hard"] as const).map((t) => goalTarget(type, g, t))])
      );
    expect(menu(AllianceType.MIDAS)).toEqual({
      tribeDestroy: [200, 2_750, 4_000],
      takeover: [60, 800, 1_200],
      hold: [90, 1_200, 1_800],
      attackWin: [25, 50, 100],
      defenceWin: [10, 20, 40],
      dailyQuests: [100, 250, 450],
      loot: [450_000_000, 6_000_000_000, 45_000_000_000],
      catapultHit: [900, 18_000, 45_000],
      upgrade: [90, 1_200, 4_500],
      harvest: [2_000_000_000, 20_000_000_000, 40_000_000_000],
    });
    expect(menu(AllianceType.CONQUEST)).toEqual({
      tribeDestroy: [400, 5_500, 8_000],
      takeover: [120, 1_600, 2_400],
      hold: [180, 2_400, 3_600],
      attackWin: [50, 100, 200],
      defenceWin: [20, 40, 80],
      dailyQuests: [200, 500, 900],
      loot: [900_000_000, 12_000_000_000, 90_000_000_000],
      catapultHit: [1_800, 36_000, 90_000],
      upgrade: [180, 2_400, 9_000],
      kitRebuild: [12, 160, 1_000],
    });
    expect(menu(AllianceType.FORTRESS)).toEqual({
      tribeDestroy: [800, 11_000, 16_000],
      takeover: [240, 3_200, 4_800],
      hold: [360, 4_800, 7_200],
      attackWin: [100, 200, 400],
      defenceWin: [40, 80, 160],
      dailyQuests: [400, 1_000, 1_800],
      loot: [1_800_000_000, 24_000_000_000, 180_000_000_000],
      catapultHit: [3_600, 72_000, 180_000],
      upgrade: [360, 4_800, 18_000],
      outpostDefended: [120, 1_600, 6_400],
    });
    // A full Midas council (15) finishing 5 daily quests a day for 7 days can reach Hard (525).
    expect(goalTarget(AllianceType.MIDAS, GOAL_MENU.find((g) => g.kind === "dailyQuests")!, "hard")).toBeLessThanOrEqual(15 * 5 * 7);
    // The points did not move.
    expect(GOAL_POINTS).toEqual({ easy: 15, medium: 37, hard: 70 });
    expect(goalPoints(AllianceType.CONQUEST, "hard")).toBe(140);
    expect(goalPoints(AllianceType.FORTRESS, "easy")).toBe(60);
  });

  test("the whole Midas sky takes about 24 weeks of 5 Medium goals and 13 of 5 Hard (owner, 19 Nov 2026)", () => {
    const sky = 4 * STEP_PRICES.reduce((sum, p) => sum + p, 0);
    expect(sky).toBe(4320);
    expect(Math.ceil(sky / (5 * goalPoints(AllianceType.MIDAS, "medium")))).toBe(24);
    expect(Math.ceil(sky / (5 * goalPoints(AllianceType.MIDAS, "hard")))).toBe(13);
  });
});
