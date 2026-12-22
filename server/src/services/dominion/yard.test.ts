import { describe, expect, test } from "bun:test";

import { BaseType } from "../../enums/Base.js";
import { KRALLEN_TYPE } from "../../game-data/events/eventRewards.js";
import { INFERNO_LISTED_MONSTERS, LISTED_MONSTERS, labAbility, maxTrainingLevel } from "../../game-data/monsterCatalogue.js";
import { STARTER_KITS } from "../../game-data/starterKits.js";
import { MAX_CHAMPION_ABILITIES } from "../../game-rules/combat/index.js";
import type { BuildingData, BuildingDataMap } from "../../types/BuildingData.js";
import { storageCap } from "../base/economy/resourceBudget.js";
import { abilitiesOf, CRYSTAL_CHAMPION_TYPES } from "../events/championCrystals.js";
import { CHAMPION_STATUS } from "../yard/champion.js";
import { academyLevels } from "../yard/hatchery.js";
import { readHoused } from "../yard/production.js";
import { prefabSeconds } from "../yard/starterKit.js";
import {
  advanceDominionChampionHealth,
  advanceDominionHarvesters,
  dominionRoster,
  dominionStartingResources,
  dominionStorageCap,
  planDominionStarterKit,
  settleDominionOutpostIncome,
  simulateDominionHatching,
} from "./yard.js";

const T0 = 1_800_000_013;

const building = (id: number, t: number, l = 1): BuildingData => ({ id, t, l, x: 0, y: 0 });
const main: BuildingDataMap = Object.fromEntries(
  Array.from({ length: 6 }, (_, i) => [String(i + 1), building(i + 1, 6, 10)]),
);

describe("Dominion yard economy", () => {
  test("starts with full storage and adds 10M per owned outpost", () => {
    expect(dominionStartingResources(main)).toEqual({ r1: 23_050_000, r2: 23_050_000, r3: 23_050_000, r4: 23_050_000 });
    expect(dominionStorageCap(main, 3)).toBe(53_050_000);
    expect(dominionStorageCap(main, 18)).toBe(203_050_000);
    expect(storageCap({ buildingdata: main, outposts: [1, 2, 3] })).toBe(29_050_000);
  });

  test("main harvesters produce 5× with the normal cycle, buffer and health rules", () => {
    const harvester = { ...building(1, 1, 10), st: 0, pr: 1, cP: 10 };
    const yard = { buildingdata: { 1: harvester } };
    expect(advanceDominionHarvesters(yard, T0, T0 + 25)[1]).toMatchObject({ st: 560, cP: 5 });
    expect(advanceDominionHarvesters(yard, T0, T0 + 86_400)[1]).toMatchObject({ st: 775_018, pr: 0 });
    expect(advanceDominionHarvesters({ ...yard, buildinghealthdata: { 1: 0 } }, T0, T0 + 2_000)[1]?.st).toBe(0);
    expect(harvester.st).toBe(0);
  });

  test("outposts autobank 5× on MR2 whole ticks and earn points on credited production only", () => {
    const resources = { r1: 950, r2: 100, r3: 100, r4: 1_200 };
    const rate = { r1: 74, r2: 74, r3: 74, r4: 74 };
    const report = settleDominionOutpostIncome(resources, 1_000, rate, T0, T0 + 25);
    expect(report).toEqual({
      resources: { r1: 1_000, r2: 840, r3: 840, r4: 1_200 },
      credited: { r1: 50, r2: 740, r3: 740, r4: 0 },
      overflow: { r1: 690, r2: 0, r3: 0, r4: 740 },
      paidThrough: T0 + 20,
      points: 574,
    });
    expect(resources.r1).toBe(950);
    expect(settleDominionOutpostIncome(report.resources, 1_000, rate, report.paidThrough, T0 + 25).points).toBe(0);
  });

  test("every kit builds instantly at the existing kit levels and resource prices", () => {
    const resources = { r1: 203_050_000, r2: 203_050_000, r3: 203_050_000, r4: 3_000_000 };
    const outpost = { type: BaseType.OUTPOST, buildingdata: { 7: building(7, 112) } };
    for (const kit of STARTER_KITS) {
      const plan = planDominionStarterKit(outpost, resources, kit.id, T0);
      expect(plan.doneBy).toBe(T0);
      expect(plan.cost).toEqual({ ...kit.resources, r4: 0 });
      expect(plan.resources.r1).toBe(resources.r1 - kit.resources.r1);
      expect(plan.resources.r4).toBe(resources.r4);
      const placed = Object.values(plan.slices.buildingdata);
      expect(placed).toHaveLength(kit.buildings.length);
      kit.buildings.forEach((row, index) => {
        expect(placed[index]).toMatchObject({ t: row.t, l: row.prefab ?? 1 });
        expect(placed[index]?.fort).toBe(row.fort);
        expect(placed[index]?.cB).toBeUndefined();
        expect(placed[index]?.prefab).toBeUndefined();
      });
    }
    expect(Object.keys(outpost.buildingdata)).toEqual(["7"]);
    expect(prefabSeconds(21, 5)).toBeGreaterThan(0);
  });

  test("refuses a shortfall even with Shiny or an outpost discount on the input", () => {
    const outpost = { type: BaseType.OUTPOST, shiny: 500_000, kitPercent: 99 };
    expect(() => planDominionStarterKit(outpost, dominionStartingResources(main), 2, T0)).toThrow("enough resources");
    expect(() => planDominionStarterKit({ type: BaseType.MAIN }, dominionStartingResources(main), 1, T0)).toThrow("for outposts");
  });

  test("refuses a kit that would replace a live hatchery queue", () => {
    const outpost = { type: BaseType.OUTPOST, monsters: { hcc: [["C1", 1, 6]] } };
    expect(() => planDominionStarterKit(outpost, dominionStartingResources(main), 1, T0)).toThrow("Move the monsters");
  });
});

describe("Dominion starting roster", () => {
  test("unlocks all listed monsters, labs and champions with empty housing", () => {
    const roster = dominionRoster(7, T0 + 14 * 86_400);
    for (const { id } of [...LISTED_MONSTERS, ...INFERNO_LISTED_MONSTERS]) {
      expect(roster.lockerdata[id]).toEqual({ t: 2 });
      expect(roster.academy[id]).toEqual({ level: maxTrainingLevel(id), powerup: labAbility(id)?.costs.length ?? 0 });
    }
    expect(readHoused(roster.monsters)).toEqual({});
    expect(roster.champion.map(({ t, l }) => [t, l])).toEqual([[1, 6], [2, 6], [3, 6], [4, 6], [5, 5], [7, 6]]);
    expect(roster.champion.filter(({ status }) => status === CHAMPION_STATUS.ACTIVE).map(({ t }) => t)).toEqual([KRALLEN_TYPE, 7]);
    for (const type of CRYSTAL_CHAMPION_TYPES) expect(abilitiesOf(roster.rewards, type)).toBe(MAX_CHAMPION_ABILITIES);
    expect(() => dominionRoster(KRALLEN_TYPE, T0 + 14 * 86_400)).toThrow("regular champions");
  });

  test("hatches D.A.V.E. in four minutes and keeps the normal housing limit", () => {
    const { academy } = dominionRoster(1, T0 + 14 * 86_400);
    const input = {
      monsters: { hcc: [["C12", 1, 6]] },
      hatcheries: [{ id: 1, workingFrom: T0 }],
      hccFrom: T0,
      capacity: 160,
      levels: academyLevels(academy),
    };
    expect(readHoused(simulateDominionHatching(input, T0, T0 + 239).monsters)).toEqual({});
    expect(simulateDominionHatching(input, T0, T0 + 240).events).toEqual([
      { kind: "hatched", at: T0 + 240, hatchery: 1, monster: "C12" },
    ]);
    expect(simulateDominionHatching({ ...input, capacity: 159 }, T0, T0 + 240).events[0]?.kind).toBe("stalled");
  });

  test("recovers the active pair in one hour and preserves food bonuses and frozen champion health", () => {
    const endsAt = T0 + 14 * 86_400;
    const full = dominionRoster(7, endsAt).champion;
    const injured = full.map((champion) => ({ ...champion, hp: 0 }));
    const partial = advanceDominionChampionHealth(injured, T0, T0 + 187);
    const healed = advanceDominionChampionHealth(injured, T0, T0 + 3_600);
    expect(advanceDominionChampionHealth(partial, T0 + 187, T0 + 3_600)).toEqual(healed);
    expect(healed).toEqual(full.map((champion) => ({
      ...champion,
      hp: champion.status === CHAMPION_STATUS.ACTIVE ? champion.hp : 0,
    })));
  });
});
