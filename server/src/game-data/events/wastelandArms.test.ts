import { describe, expect, test } from "bun:test";
import { wastelandEditorYard } from "../../controllers/tribeEditor/wastelandEditor.js";
import {
  AURORA_BEACON_TYPE,
  FROST_SPIRE_TYPE,
  FROSTMAW_TOWER_TYPES,
  HUSH_TOTEM_TYPE,
  ICE_SPIKE_TRAP_TYPE,
  ICICLE_LANCE_TYPE,
  RIME_WALL_TYPE,
  SNOWBALL_MORTAR_TYPE,
} from "../../game-rules/combat/frostmaw.js";
import { wastelandYardOf } from "../../services/wasteland/wastelandLayouts.js";
import { ringPayout } from "../../services/wasteland/wastelandLoot.js";
import { servedWastelandYard } from "../../services/wasteland/wastelandServe.js";
import { armYard, frostTowersOf, NORMAL_TOWER_FOR, WASTELAND_ARM_TOWERS } from "./wastelandArms.js";
import { WASTELAND_SLOTS } from "./wastelandMap.js";
import { wastelandYards } from "./wastelandYards.js";

/** Owner, 9 Dec 2026: one frost tower per arm for arms 1-5, arm 6 walls and traps, the Ice Throne all five. */

const towersIn = (buildings: Readonly<Record<string, { t?: unknown }>>): number[] =>
  [...new Set(Object.values(buildings).map((one) => Number(one.t)))].filter((t) => FROSTMAW_TOWER_TYPES.includes(t)).sort();

describe("the arm table", () => {
  test("arms 1-5 hold Spire, Beacon, Lance, Mortar, Hush; arm 6 none", () => {
    expect(WASTELAND_ARM_TOWERS).toEqual([FROST_SPIRE_TYPE, AURORA_BEACON_TYPE, ICICLE_LANCE_TYPE, SNOWBALL_MORTAR_TYPE, HUSH_TOTEM_TYPE, null]);
    // Each of the five on exactly one arm.
    expect(WASTELAND_ARM_TOWERS.filter((one) => one !== null).sort()).toEqual([...FROSTMAW_TOWER_TYPES].sort());
  });

  test("a slot's frost towers: its arm's, none on arm 6, all five on the throne", () => {
    for (const slot of WASTELAND_SLOTS) {
      const towers = frostTowersOf(slot);
      if (slot.arm === null) expect([...towers].sort()).toEqual([...FROSTMAW_TOWER_TYPES].sort());
      else if (slot.arm === 5) expect(towers).toEqual([]);
      else expect(towers).toEqual([WASTELAND_ARM_TOWERS[slot.arm]!]);
    }
  });
});

describe("armYard", () => {
  const yard = {
    "0": { t: 14, l: 6, X: 0, Y: 0, id: 0 },
    "1": { t: FROST_SPIRE_TYPE, l: 2, X: 1, Y: 0, id: 1 },
    "2": { t: ICICLE_LANCE_TYPE, X: 2, Y: 0, id: 2 },
    "3": { t: HUSH_TOTEM_TYPE, l: 5, X: 3, Y: 0, id: 3 },
    "4": { t: RIME_WALL_TYPE, X: 4, Y: 0, id: 4 },
    "5": { t: ICE_SPIKE_TRAP_TYPE, X: 5, Y: 0, id: 5 },
  };

  test("keeps the arm's frost tower, walls and traps; the rest stand as their normal towers at twice their level", () => {
    const spireArm = armYard(yard, { arm: 0 });
    expect(spireArm["1"]).toEqual(yard["1"]);
    expect(spireArm["2"]).toEqual({ ...yard["2"], t: 21, l: 2 });
    // Held to the Laser Tower's top level, 8.
    expect(spireArm["3"]).toEqual({ ...yard["3"], t: 23, l: 8 });
    expect(spireArm["4"]).toEqual(yard["4"]);
    expect(spireArm["5"]).toEqual(yard["5"]);
    expect(spireArm["0"]).toEqual(yard["0"]);
  });

  test("arm 6 keeps no frost tower; the throne keeps them all; a right yard comes back equal", () => {
    expect(towersIn(armYard(yard, { arm: 5 }))).toEqual([]);
    expect(armYard(yard, { arm: null })).toEqual(yard);
    const once = armYard(yard, { arm: 2 });
    expect(armYard(once, { arm: 2 })).toEqual(once);
  });

  test("every stand-in is a normal tower within its levels", () => {
    for (const [frost, normal] of Object.entries(NORMAL_TOWER_FOR)) {
      expect(FROSTMAW_TOWER_TYPES).toContain(Number(frost));
      expect(normal.type).toBeLessThan(160);
      expect(armYard({ a: { t: Number(frost), l: 5 } }, { arm: 5 }).a).toEqual({ t: normal.type, l: Math.min(normal.top, 10) });
    }
  });
});

describe("the 43 yards: files, editor and fights agree", () => {
  test("each saved file already holds only its arm's frost tower (the rule changes nothing)", () => {
    const yards = wastelandYards();
    for (const slot of WASTELAND_SLOTS) {
      const saved = yards[slot.index + 1]!;
      expect(armYard(saved.buildingdata, slot)).toEqual(saved.buildingdata as never);
      expect(towersIn(saved.buildingdata)).toEqual([...frostTowersOf(slot)].sort());
    }
  });

  test("the editor opens each yard with the buildings its attack is served", () => {
    for (const slot of WASTELAND_SLOTS) {
      const editor = wastelandEditorYard(slot.index + 1, 2503)!;
      const { yard } = servedWastelandYard(slot, wastelandYardOf(slot, ringPayout(null, slot.ring)), undefined);
      expect(editor.yard.buildingdata).toEqual(yard.buildingdata as Record<string, unknown>);
      expect(editor.frostTowers).toEqual(frostTowersOf(slot));
    }
  });
});
