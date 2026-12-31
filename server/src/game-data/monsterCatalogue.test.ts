import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import {
  hatchCost,
  INFERNO_MONSTER_CATALOGUE,
  isListed,
  LAB_ABILITIES,
  LISTED_MONSTERS,
  MONSTER_CATALOGUE,
  monsterEntry,
  trainingStep,
} from "./monsterCatalogue.js";
import { monsterStats } from "./stats/monsterStats.js";

/**
 * The generated monster catalogue, from the server's side.
 *
 * `web/src/game/monsters/monsterCatalogue.test.ts` checks the helpers and the
 * generator's tripwires; this file makes the sync assertion from the other
 * direction (so a forgotten regeneration fails both suites) and cross-checks
 * the economy numbers against the server's own stat table, which the attack
 * gate trusts (`server/src/services/maproom/validateAttack.ts`).
 */

const lf = (path: URL): string => readFileSync(path, "utf8").replace(/\r\n/g, "\n");

describe("monsterCatalogue", () => {
  test("is the same file as the web client's copy", () => {
    const web = new URL("../../../web/src/game/monsters/monsterCatalogue.ts", import.meta.url);
    const server = new URL("./monsterCatalogue.ts", import.meta.url);
    expect(lf(server)).toBe(lf(web));
  });

  test("holds C1 to C19, eighteen of them listed", () => {
    expect(MONSTER_CATALOGUE.map((entry) => entry.id)).toEqual(
      Array.from({ length: 19 }, (_, k) => `C${k + 1}`)
    );
    expect(LISTED_MONSTERS.length).toBe(18);
    expect(isListed("C18")).toBe(false);
    for (const id of ["C16", "C17", "C19"]) expect(isListed(id)).toBe(true);
    expect(LAB_ABILITIES.length).toBe(15);
  });

  test("agrees with monsterStats on every economy number", () => {
    for (const entry of [...MONSTER_CATALOGUE, ...INFERNO_MONSTER_CATALOGUE]) {
      const stats = monsterStats[entry.id];
      expect(stats, entry.id).toBeDefined();
      expect(entry.resource, entry.id).toBe(stats.resource);
      expect(entry.time, entry.id).toBe(stats.time);
      expect(entry.trainingCosts, entry.id).toEqual(stats.trainingCosts);
      expect(entry.cResource, entry.id).toEqual(stats.props.cResource);
      expect(entry.cTime, entry.id).toEqual(stats.props.cTime);
      expect(entry.cStorage, entry.id).toEqual(stats.props.cStorage);
    }
  });

  test("answers the lookups the yard routes will make", () => {
    expect(monsterEntry("C1")?.resource).toBe(4000);
    expect(monsterEntry("C1")?.time).toBe(600);
    expect(monsterEntry("C200")).toBeUndefined();
    expect(hatchCost("C19", 3)).toBe(600000);
    expect(trainingStep("C15", 4)).toEqual([12600000, 136 * 3600]);
    expect(trainingStep("C15", 5)).toBeUndefined();
  });

  test("holds the Inferno roster IC1 to IC8 (Inferno WP 2.1) and Gobbard, IC9 (beta 12)", () => {
    expect(INFERNO_MONSTER_CATALOGUE.map((entry) => entry.id)).toEqual(
      Array.from({ length: 9 }, (_, k) => `IC${k + 1}`)
    );
    // Gobbard is the Cinder Pit's floor 20 reward, level 1 only.
    expect(monsterEntry("IC9")?.pitFloor).toBe(20);
    expect(trainingStep("IC9", 1)).toBeUndefined();
    expect(monsterEntry("IC5")?.resource).toBe(614400);
    expect(monsterEntry("IC7")?.level).toBe(3);
    expect(trainingStep("IC8", 5)).toEqual([19248000, 1555200]);
    expect(hatchCost("IC4", 2)).toBe(35000);
  });
});
