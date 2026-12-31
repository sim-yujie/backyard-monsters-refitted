import { describe, expect, test } from "bun:test";

import { COPY_ROOT_TOWERS, ROOT_TOWER_TYPE, brukkargPowersOf } from "../../../game-rules/combat/brukkarg.js";
import { defenderForcesOf } from "../../../game-rules/combat/defence.js";
import { replayAttack } from "../../../game-rules/combat/replay.js";
import { ticks } from "../../../game-rules/combat/stats.js";
import type { CombatBuildingDataMap, ResourceAmounts } from "../../../game-rules/combat/types.js";
import { COSTS } from "../../buildingCosts.js";
import { footprintOf } from "../../buildingFootprints.js";
import { MR1_TRIBE_IDS } from "../v1/index.js";
import { brukkargBases } from "./brukkarg.js";
import { BRUKKARG_LAYOUTS } from "./brukkargLayouts.js";
import { creatureCarnageBases } from "./creatureCarnage.js";
import { EVENT_YARDS_MAP, EVENT_OF_YARD, eventYardOrder, isCopyYardId, isEventYardId } from "./index.js";

/**
 * The Brukkarg event yards ported from upstream (bruk-port, beta 10): every
 * template is a yard the combat engine can fight, with the defence the attack
 * start would serve (bunker monsters at the yard's own academy), and nothing
 * in it this game removed.
 */

type Building = { t: number; l?: number; m?: Record<string, number> };
const buildingsOf = (yard: { buildingdata?: unknown }): Building[] =>
  Object.values((yard.buildingdata ?? {}) as Record<string, Building>);

const ALL = [...creatureCarnageBases, ...brukkargBases];

describe("event yard ids", () => {
  test("ten Carnage yards 906-915, four Brukkarg yards 901-904, the copy yard 905", () => {
    expect(eventYardOrder("carnage")).toEqual(["906", "907", "908", "909", "910", "911", "912", "913", "914", "915"]);
    expect(eventYardOrder("brukwar")).toEqual(["901", "902", "903", "904", "905", "916", "917", "918"]);
    expect(isCopyYardId("905")).toBe(true);
    expect(isCopyYardId("904")).toBe(false);
    expect(EVENT_OF_YARD.get("910")).toBe("carnage");
    expect(EVENT_OF_YARD.get("905")).toBe("brukwar");
  });

  test("clash with no other yard: below the player sequence's 1000, apart from every other tribe", () => {
    for (const id of EVENT_YARDS_MAP.keys()) {
      expect(Number(id)).toBeGreaterThan(900);
      expect(Number(id)).toBeLessThan(1000);
      expect(MR1_TRIBE_IDS.has(id)).toBe(false);
    }
    expect(isEventYardId("214")).toBe(false);
    expect(isEventYardId(906)).toBe(true);
  });

  test("Creature Carnage yards are Town Hall 3 with no bunker defenders", () => {
    creatureCarnageBases.forEach((yard) => {
      const hall = buildingsOf(yard).find((b) => b.t === 14);
      expect(hall?.l).toBe(3);
      expect(buildingsOf(yard).some((b) => b.m)).toBe(false);
    });
  });

  test("no Radio Tower (113, removed from this game) in any yard", () => {
    for (const yard of ALL) expect(buildingsOf(yard).some((b) => b.t === 113)).toBe(false);
  });
});

/** The Booby Traps of each fortress (owner, 31 Dec 2026: a few, to teach that his traps hold monsters). */
const TRAPS: Readonly<Record<string, number>> = { "901": 8, "902": 8, "903": 8, "904": 10 };

describe("the Brukkarg fortresses (Refitted's layouts, `brukkargLayouts.ts`)", () => {
  test("Town Halls 6, 7, 8 and 10, every building of the layout one this game has, at a level it has", () => {
    expect(brukkargBases.map((yard) => buildingsOf(yard).find((b) => b.t === 14)?.l)).toEqual([6, 7, 8, 10]);
    for (const yard of brukkargBases) {
      const vines = buildingsOf(yard).filter((b) => b.t === ROOT_TOWER_TYPE).length;
      const layout = BRUKKARG_LAYOUTS[yard.baseid as string]!;
      // 903's layout has no Champion Cage, and a champion fights only from one.
      const cage = layout.some(([type]) => type === 114) ? 0 : 1;
      expect(buildingsOf(yard).filter((b) => b.t === 114)).toHaveLength(1);
      expect(buildingsOf(yard).length - vines - cage - TRAPS[yard.baseid as string]!).toBe(layout.length);
      for (const b of buildingsOf(yard)) {
        if (b.t === ROOT_TOWER_TYPE) continue;
        expect({ t: b.t, known: Boolean(COSTS[b.t]) }).toEqual({ t: b.t, known: true });
        expect(b.l!).toBeLessThanOrEqual(Math.max(1, COSTS[b.t]!.costs.length));
      }
    }
  });

  test("each yard has the towers its powers are about, and Root Towers stand in 903 and 904 alone (owner, 23 Dec 2026)", () => {
    const count = (yard: (typeof ALL)[number], type: number) => buildingsOf(yard).filter((b) => b.t === type).length;
    expect(brukkargBases.map((yard) => count(yard, ROOT_TOWER_TYPE))).toEqual([0, 0, 2, 3]);
    for (const yard of brukkargBases) {
      const powers = brukkargPowersOf(yard.baseid);
      if (powers?.twinTesla) expect(count(yard, 25)).toBeGreaterThan(0);
      if (powers?.burningLaser) expect(count(yard, 23)).toBeGreaterThan(0);
    }
    // A power stays once it has shown, and every yard has one Root Tower more (owner, 24 Dec 2026).
    const run = ["901", "902", "903", "904", "905", "916", "917", "918"];
    expect(run.map((id) => brukkargPowersOf(id)?.twinTesla === true)).toEqual(run.map(() => true));
    expect(run.map((id) => brukkargPowersOf(id)?.burningLaser === true)).toEqual(run.map((id) => id !== "901"));
    expect(run.slice(4).map((id) => COPY_ROOT_TOWERS[id])).toEqual([4, 5, 6, 7]);
    for (const yard of creatureCarnageBases) {
      expect(count(yard, ROOT_TOWER_TYPE)).toBe(0);
      expect(brukkargPowersOf(yard.baseid)).toBeUndefined();
    }
  });

  test("each has a few traps, and they hold monsters in every one of his yards (owner, 31 Dec 2026)", () => {
    for (const yard of brukkargBases) {
      expect(buildingsOf(yard).filter((b) => b.t === 24)).toHaveLength(TRAPS[yard.baseid as string]!);
    }
    for (const id of eventYardOrder("brukwar")) expect(brukkargPowersOf(id)?.rootTraps).toBe(true);
  });

  test("no two buildings overlap", () => {
    for (const yard of brukkargBases) {
      const rects = Object.values(yard.buildingdata as Record<string, { X: number; Y: number; t: number }>).map((b) => ({
        ...b,
        ...footprintOf(b.t),
      }));
      for (let i = 0; i < rects.length; i += 1) {
        for (let j = i + 1; j < rects.length; j += 1) {
          const a = rects[i]!;
          const b = rects[j]!;
          const overlap = a.X < b.X + b.w && b.X < a.X + a.w && a.Y < b.Y + b.h && b.Y < a.Y + a.h;
          expect(overlap ? `${yard.baseid}: ${a.t}@${a.X},${a.Y} on ${b.t}@${b.X},${b.Y}` : "").toBe("");
        }
      }
    }
  });
});

describe("every event yard fights", () => {
  const forcesOf = (yard: (typeof ALL)[number]) =>
    defenderForcesOf({
      buildingdata: yard.buildingdata,
      academy: yard.academy,
      champion: yard.champion ?? [],
      storedata: undefined,
      now: 1_800_000_000,
      monsters: yard.monsters,
      buildinghealthdata: {},
    } as never);

  test("Brukkarg yards' bunkers defend, at the yard's academy", () => {
    for (const yard of brukkargBases) {
      const forces = forcesOf(yard);
      const garrisoned = Object.values(forces.bunkers).reduce(
        (sum, roster) => sum + Object.values(roster).reduce((a, b) => a + (b ?? 0), 0),
        0
      );
      expect(garrisoned).toBeGreaterThan(0);
      expect(Object.keys(forces.defenderLevels).length).toBeGreaterThan(0);
    }
  });

  test("each Brukkarg yard cages a champion at full health (beta 12)", () => {
    for (const yard of brukkargBases) {
      const [caged] = forcesOf(yard).defenderChampions;
      expect(caged?.l).toBeGreaterThan(0);
      expect(caged?.hp).toBeGreaterThan(0);
    }
    expect(forcesOf(creatureCarnageBases[0]!).defenderChampions).toEqual([]);
  });

  test("a big army flung at each yard fights to a result without throwing", () => {
    for (const yard of ALL) {
      const forces = forcesOf(yard);
      const out = replayAttack({
        buildingdata: yard.buildingdata as unknown as CombatBuildingDataMap,
        resources: yard.resources as unknown as Partial<ResourceAmounts>,
        kind: "tribe",
        levels: { C5: 6, C7: 6 },
        playerLevel: 20,
        bunkers: forces.bunkers,
        defenderLevels: forces.defenderLevels,
        defenderChampions: forces.defenderChampions,
        tailTicks: ticks(120),
        log: {
          v: 1,
          seed: 7,
          events: [
            { kind: "fling", t: 0, x: 500, y: 0, r: 100, monsters: { C5: 30 } },
            { kind: "fling", t: 20, x: -500, y: 0, r: 100, monsters: { C7: 60 } },
          ],
        },
      });
      expect(out.damage).toBeGreaterThanOrEqual(0);
      expect(out.damage).toBeLessThanOrEqual(100);
      // Its champion took the field: a caged one with no Champion Cage in the yard never does.
      expect(out.defenderChampions.map((one) => one.t)).toEqual(forces.defenderChampions.map((one) => one.t));
    }
  });
});
