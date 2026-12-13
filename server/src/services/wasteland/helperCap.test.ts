import { describe, expect, test } from "bun:test";

import { THRONE_BASEID, WASTELAND_SLOTS } from "../../game-data/events/wastelandMap.js";
import { countsTowardDamage, damagePercent, healthOf } from "../../game-rules/combat/damagePercent.js";
import { toCombatYard, type BuildingHealthMap, type CombatBuildingData } from "../../game-rules/combat/types.js";
import { helperCappedHealth } from "./helperCap.js";
import { HELPER_MAX_DAMAGE } from "./wasteland.js";
import { wastelandYardOf } from "./wastelandLayouts.js";
import { ringPayout } from "./wastelandLoot.js";

/** A real Wasteland yard's buildings: an outer tip, and the Ice Throne. */
const buildingsOf = (baseid: string) => {
  const slot = WASTELAND_SLOTS.find((one) => one.baseid === baseid)!;
  return wastelandYardOf(slot, ringPayout(null, slot.ring), 7001).buildingdata as Record<string, CombatBuildingData>;
};

const yardOf = (buildingdata: Record<string, CombatBuildingData>) => toCombatYard({ kind: "tribe", buildingdata });

/** Every building that counts flattened: a 100% fight. */
const flattened = (buildingdata: Record<string, CombatBuildingData>): BuildingHealthMap =>
  Object.fromEntries(yardOf(buildingdata).buildings.filter((b) => countsTowardDamage(b, {})).map((b) => [String(b.id), 0]));

describe("a helper's attack held at 89% (owner, 13 Dec 2026)", () => {
  for (const baseid of [WASTELAND_SLOTS[0]!.baseid, THRONE_BASEID]) {
    test(`yard ${baseid}: a fight that flattened it keeps 89%, and nothing stands stronger than the attack found it`, () => {
      const data = buildingsOf(baseid);
      const yard = yardOf(data);
      const after = flattened(data);
      expect(damagePercent(yard, after)).toBe(100);

      const held = helperCappedHealth(data, {}, after);
      expect(held.capped).toBe(true);
      expect(Math.floor(held.damage)).toBe(HELPER_MAX_DAMAGE);
      expect(damagePercent(yard, held.health)).toBeCloseTo(held.damage, 9);
      for (const building of yard.buildings) {
        const kept = healthOf(building, held.health);
        expect(kept).toBeGreaterThanOrEqual(healthOf(building, after));
        expect(kept).toBeLessThanOrEqual(building.maxHp);
      }
      // The fewest buildings stand again: the biggest first, the last only as far as it needs.
      const counted = yard.buildings.filter((b) => countsTowardDamage(b, {}));
      const raised = counted.filter((building) => healthOf(building, held.health) > 0);
      expect(raised.length).toBeGreaterThan(0);
      expect(raised.length).toBeLessThan(counted.length / 2);
    });
  }

  test("from what earlier attacks left: health comes back to at most what the yard had before", () => {
    const data = buildingsOf(WASTELAND_SLOTS[0]!.baseid);
    const yard = yardOf(data);
    const counted = yard.buildings.filter((b) => countsTowardDamage(b, {}));
    // Earlier attacks took the biggest building to a quarter of its health.
    const biggest = [...counted].sort((one, other) => other.maxHp - one.maxHp)[0]!;
    const before: BuildingHealthMap = { [String(biggest.id)]: Math.floor(biggest.maxHp / 4) };
    const held = helperCappedHealth(data, before, flattened(data));
    expect(Math.floor(held.damage)).toBe(HELPER_MAX_DAMAGE);
    expect(held.health[String(biggest.id)]!).toBeLessThanOrEqual(Math.floor(biggest.maxHp / 4));
  });

  test("a fight that stayed under the clear keeps its own health", () => {
    const data = buildingsOf(WASTELAND_SLOTS[0]!.baseid);
    const yard = yardOf(data);
    const first = yard.buildings.find((b) => countsTowardDamage(b, {}))!;
    const after: BuildingHealthMap = { [String(first.id)]: 0 };
    const held = helperCappedHealth(data, {}, after);
    expect(held).toEqual({ health: after, damage: damagePercent(yard, after), capped: false });
  });

  test("the caller's own attack after it can clear: the held yard is one blow from 90%", () => {
    const data = buildingsOf(WASTELAND_SLOTS[0]!.baseid);
    const yard = yardOf(data);
    const held = helperCappedHealth(data, {}, flattened(data));
    // The caller knocks down what was given back: 100%.
    expect(damagePercent(yard, flattened(data))).toBeGreaterThanOrEqual(90);
    expect(damagePercent(yard, held.health)).toBeLessThan(90);
  });
});
