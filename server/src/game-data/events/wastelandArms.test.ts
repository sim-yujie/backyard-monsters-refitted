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
import {
  armYard,
  canFortify,
  frostTowersOf,
  NORMAL_TOWER_FOR,
  ringFortification,
  ringFrostLevel,
  ringLevel,
  WASTELAND_ARM_PAIRS,
} from "./wastelandArms.js";
import { isPoolRing, WASTELAND_SLOTS } from "./wastelandMap.js";
import { wastelandYards } from "./wastelandYards.js";

/** Owner, 11 Dec 2026: two frost tower types per arm, the Ice Throne all five; rings even by level. */

/** The served yard's buildings without the bunkers' defenders (filled when served, `wastelandBunkers.ts`). */
const withoutDefenders = (buildingdata: unknown): Record<string, unknown> =>
  Object.fromEntries(
    Object.entries(buildingdata as Record<string, Record<string, unknown>>).map(([key, { m: _m, ...rest }]) => [key, rest]),
  );

const towersIn = (buildings: Readonly<Record<string, { t?: unknown }>>): number[] =>
  [...new Set(Object.values(buildings).map((one) => Number(one.t)))].filter((t) => FROSTMAW_TOWER_TYPES.includes(t)).sort();

describe("the arm pairs", () => {
  test("arm 1 Spire + Beacon, 2 Beacon + Lance, 3 Lance + Mortar, 4 Mortar + Hush, 5 Hush + Spire, 6 Hush + Beacon", () => {
    expect(WASTELAND_ARM_PAIRS).toEqual([
      [FROST_SPIRE_TYPE, AURORA_BEACON_TYPE],
      [AURORA_BEACON_TYPE, ICICLE_LANCE_TYPE],
      [ICICLE_LANCE_TYPE, SNOWBALL_MORTAR_TYPE],
      [SNOWBALL_MORTAR_TYPE, HUSH_TOTEM_TYPE],
      [HUSH_TOTEM_TYPE, FROST_SPIRE_TYPE],
      [HUSH_TOTEM_TYPE, AURORA_BEACON_TYPE],
    ]);
  });

  test("a slot's frost towers: its arm's two, all five on the throne", () => {
    for (const slot of WASTELAND_SLOTS) {
      const towers = frostTowersOf(slot);
      if (slot.arm === null) expect(towers).toEqual(FROSTMAW_TOWER_TYPES);
      else expect(towers).toEqual(WASTELAND_ARM_PAIRS[slot.arm]!);
    }
  });

  test("a frost tower stands as the normal tower it is made from", () => {
    expect(NORMAL_TOWER_FOR).toEqual({
      [FROST_SPIRE_TYPE]: 129, // Quake
      [AURORA_BEACON_TYPE]: 118, // Railgun
      [ICICLE_LANCE_TYPE]: 21, // Sniper
      [SNOWBALL_MORTAR_TYPE]: 20, // Cannon
      [HUSH_TOTEM_TYPE]: 132, // Magma
    });
  });
});

describe("levels and fortification by ring", () => {
  test("normal towers, harvesters and silos: 6 Drift, 7 Gate, 8 Hollow, 9 Keep, 10 Throne, held to their top", () => {
    expect([0, 1, 2, 3, 4].map((ring) => ringLevel(20, ring))).toEqual([6, 7, 8, 9, 10]); // Cannon, top 10
    expect([0, 1, 2, 3, 4].map((ring) => ringLevel(6, ring))).toEqual([6, 7, 8, 9, 10]); // Storage Silo
    expect([0, 1, 2, 3, 4].map((ring) => ringLevel(1, ring))).toEqual([6, 7, 8, 9, 10]); // Twig Snapper
    expect([0, 1, 2, 3, 4].map((ring) => ringLevel(25, ring))).toEqual([6, 7, 8, 8, 8]); // Tesla, top 8
    expect([0, 1, 2, 3, 4].map((ring) => ringLevel(129, ring))).toEqual([6, 6, 6, 6, 6]); // Quake, top 6
  });

  test("frost towers stand at the ring's toughness", () => {
    expect([0, 1, 2, 3, 4].map(ringFrostLevel)).toEqual([1, 2, 3, 4, 5]);
  });

  test("fortification 0 Drift ... 4 Throne, only on what the game lets fortify", () => {
    expect([0, 1, 2, 3, 4].map((ring) => ringFortification(14, ring))).toEqual([0, 1, 2, 3, 4]); // Town Hall
    for (const type of [6, 14, 20, 21, 23, 25, 115, 118]) expect(canFortify(type)).toBe(true);
    for (const type of [1, 4, 17, 22, 114, 129, 132, ...FROSTMAW_TOWER_TYPES]) {
      expect(canFortify(type)).toBe(false);
      expect(ringFortification(type, 4)).toBe(0);
    }
  });
});

describe("armYard", () => {
  const yard = {
    a: { t: FROST_SPIRE_TYPE, l: 4 },
    b: { t: AURORA_BEACON_TYPE, l: 4 },
    c: { t: ICICLE_LANCE_TYPE, l: 4 },
    d: { t: SNOWBALL_MORTAR_TYPE, l: 4 },
    e: { t: HUSH_TOTEM_TYPE, l: 4 },
    w: { t: RIME_WALL_TYPE },
    p: { t: ICE_SPIKE_TRAP_TYPE },
    h: { t: 14, l: 8, fort: 3 },
  };

  test("keeps the arm's two frost towers, walls and traps; the rest stand as their normal towers at the ring's level", () => {
    const keep = { arm: 0, ring: 3 }; // Keep, arm 1: Spire + Beacon
    const out = armYard(yard, keep);
    expect(out.a).toEqual(yard.a);
    expect(out.b).toEqual(yard.b);
    expect(out.c).toEqual({ t: 21, l: 9, fort: 3 }); // Sniper, Keep level 9, fortified 3
    expect(out.d).toEqual({ t: 20, l: 9, fort: 3 }); // Cannon
    expect(out.e).toEqual({ t: 132, l: 6 }); // Magma: top 6, cannot be fortified
    expect(out.w).toEqual(yard.w);
    expect(out.p).toEqual(yard.p);
    expect(out.h).toEqual(yard.h);
  });

  test("the throne keeps all five; a right yard comes back equal", () => {
    expect(armYard(yard, { arm: null, ring: 4 })).toEqual(yard);
    for (let arm = 0; arm < 6; arm++) {
      const once = armYard(yard, { arm, ring: 2 });
      expect(armYard(once, { arm, ring: 2 })).toEqual(once);
      expect(towersIn(once)).toEqual([...WASTELAND_ARM_PAIRS[arm]!].sort());
    }
  });
});

describe("the fixed yards: files, editor and fights agree", () => {
  test("only the Keeps and the Ice Throne have files; each already holds only its arm's frost towers", () => {
    const yards = wastelandYards();
    expect(Object.keys(yards).map(Number).sort((a, b) => a - b)).toEqual([37, 38, 39, 40, 41, 42, 43]);
    for (const slot of WASTELAND_SLOTS.filter((one) => !isPoolRing(one.ring))) {
      const saved = yards[slot.index + 1]!;
      expect(armYard(saved.buildingdata, slot)).toEqual(saved.buildingdata as never);
      for (const t of towersIn(saved.buildingdata)) expect(frostTowersOf(slot)).toContain(t);
      expect(saved.from).toMatch(/^live TH\d+ yard/);
    }
  });

  test("the editor opens each fixed yard with the buildings its attack is served", () => {
    for (const slot of WASTELAND_SLOTS.filter((one) => !isPoolRing(one.ring))) {
      const editor = wastelandEditorYard(slot.index + 1, 2503)!;
      const { yard } = servedWastelandYard(slot, wastelandYardOf(slot, ringPayout(null, slot.ring), 2503), undefined);
      expect(editor.yard.buildingdata).toEqual(withoutDefenders(yard.buildingdata));
      expect(editor.frostTowers).toEqual(frostTowersOf(slot));
    }
  });

  test("the editor opens a pooled yard, view only, as that player's attack is served it", () => {
    for (const slot of WASTELAND_SLOTS.filter((one) => isPoolRing(one.ring))) {
      const editor = wastelandEditorYard(slot.index + 1, 2503)!;
      expect(editor.viewOnly).toBe(true);
      const { yard } = servedWastelandYard(slot, wastelandYardOf(slot, ringPayout(null, slot.ring), 2503), undefined);
      expect(editor.yard.buildingdata).toEqual(withoutDefenders(yard.buildingdata));
    }
  });
});
