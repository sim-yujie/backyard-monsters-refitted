import { describe, expect, test } from "bun:test";

import { PIT_FLOORS_OPEN, PIT_MILESTONES, PIT_MONSTER_1, pitFloorLoot } from "../../config/PitConfig.js";
import { designedYard } from "../../game-data/tribes/inferno/designedYards.js";
import { monsterEntry } from "../../game-data/monsterCatalogue.js";
import { INFERNO_COSTS } from "../../game-data/buildingCosts.js";
import { isPitBaseid as isPitRowless } from "./pit.js";
import { rowlessKindOf } from "../base/rowlessCheckpoint.js";
import { NO_INFERNO_PROGRESS, progressRecordOf, type InfernoProgressRecord } from "./infernoProgress.js";
import {
  isPitBaseid,
  nextPitFloor,
  pitBaseidOf,
  pitFloorOf,
  pitFloorsOpen,
  pitLootLeft,
  pitMonsterUnlocks,
  pitProgressAfter,
  pitRaidWaiting,
  pitRefusal,
  pitViewOf,
  underHallLevelOf,
} from "./pit.js";

/** Moloch's Pit's rules (beta 12, `pit.ts`, `config/PitConfig.ts`). */

const NOW = 1_800_000_000;
const OPEN: InfernoProgressRecord = { ...NO_INFERNO_PROGRESS, pitOpenedAt: NOW - 100 };
const cleared = (count: number): InfernoProgressRecord => ({
  ...OPEN,
  pitDestroyed: Array.from({ length: count }, () => 1),
  pitBest: Array.from({ length: count }, () => 95),
});
const none = { r1: 0, r2: 0, r3: 0, r4: 0 };

describe("pit floors' base ids", () => {
  test("floor 1 is 401, and only 401-450 are floors", () => {
    expect(pitBaseidOf(1)).toBe("401");
    expect(pitFloorOf("401")).toBe(1);
    expect(pitFloorOf("410")).toBe(10);
    expect(pitFloorOf("450")).toBe(50);
    for (const other of ["400", "451", "213", "234", "301", "abc", "", null, "401.5"]) expect(isPitBaseid(other)).toBe(false);
  });

  test("a floor is fought and landed as a Moloch tribe's rowless attack", () => {
    expect(rowlessKindOf("401")).toBe("inferno-tribe");
    expect(rowlessKindOf("214")).toBe("inferno-tribe");
    expect(isPitRowless("214")).toBe(false);
  });
});

describe("the floor files", () => {
  test("floors 1-10 are open at launch, each a Gauntlet yard with an Under Hall", () => {
    expect(PIT_FLOORS_OPEN).toBe(10);
    expect(pitFloorsOpen()).toBe(10);
    for (let floor = 1; floor <= 10; floor++) {
      const yard = designedYard("gauntlet", floor)!.yard;
      expect(underHallLevelOf(yard.buildingdata as never)).toBeGreaterThanOrEqual(2);
    }
  });

  // Walls counted up to what the floor's Under Hall allows: a closed wall gap
  // (`wallGaps.ts`) can put a real yard a few blocks over it (floor 9).
  test("they rise in difficulty: towers and walls never fewer than the floor before", () => {
    let towers = 0;
    let walls = 0;
    for (let floor = 1; floor <= 10; floor++) {
      const rows = Object.values(designedYard("gauntlet", floor)!.yard.buildingdata as Record<string, { t: number; l?: number }>);
      const power = rows.filter((b) => [21, 129, 130, 132].includes(b.t)).reduce((sum, b) => sum + (b.l ?? 1), 0);
      const hall = rows.find((b) => b.t === 14)?.l ?? 1;
      const wallCount = Math.min(rows.filter((b) => b.t === 17).length, INFERNO_COSTS[17]!.quantity[hall]!);
      expect(power).toBeGreaterThanOrEqual(towers);
      expect(wallCount).toBeGreaterThanOrEqual(walls);
      towers = power;
      walls = wallCount;
    }
  });
});

describe("the pit raid's gate", () => {
  test("waits from Under Hall 3 while the pit is sealed", () => {
    expect(pitRaidWaiting(NO_INFERNO_PROGRESS, 2)).toBe(false);
    expect(pitRaidWaiting(NO_INFERNO_PROGRESS, 3)).toBe(true);
    // Yards already past hall 3 get it too (owner 5 Dec).
    expect(pitRaidWaiting(NO_INFERNO_PROGRESS, 6)).toBe(true);
    expect(pitRaidWaiting(OPEN, 6)).toBe(false);
  });

  test("reads the Under Hall's level", () => {
    expect(underHallLevelOf({ a: { t: 14, l: 3 }, b: { t: 21, l: 6 } })).toBe(3);
    expect(underHallLevelOf({ a: { t: 14 } })).toBe(1);
    expect(underHallLevelOf({})).toBe(0);
  });
});

describe("which floor may be attacked", () => {
  test("none while sealed; then the next one only", () => {
    expect(pitRefusal(NO_INFERNO_PROGRESS, "401", 10)).toBe("pitSealed");
    expect(pitRefusal(OPEN, "401", 10)).toBeNull();
    expect(pitRefusal(OPEN, "402", 10)).toBe("notNextFloor");
    expect(pitRefusal(cleared(1), "402", 10)).toBeNull();
    expect(pitRefusal(cleared(1), "401", 10)).toBe("notNextFloor");
    expect(pitRefusal(OPEN, "214", 10)).toBe("notPitFloor");
    expect(pitRefusal(OPEN, "411", 10)).toBe("floorClosed");
    expect(pitRefusal(cleared(10), "410", 10)).toBe("pitDone");
    expect(nextPitFloor(cleared(3), 10)).toBe(4);
    expect(nextPitFloor(cleared(10), 10)).toBeNull();
  });
});

describe("a landed floor attack", () => {
  test("below 90% keeps the floor as the fight left it, and its loot given", () => {
    const update = pitProgressAfter(OPEN, { floor: 1, damage: 64.9, health: { "3": 120 }, loot: { ...none, r1: 1000 }, monsters: { IC1: 2 } }, NOW);
    expect(update.won).toBe(false);
    expect(update.pitDestroyed).toEqual([0]);
    expect(update.pitBest).toEqual([64]);
    expect(update.pitYards["401"]).toEqual({ health: { "3": 120 }, looted: { r1: 1000, r2: 0, r3: 0, r4: 0 }, monsters: { IC1: 2 } });
    expect(update.clearLoot).toEqual(none);
    expect(update.milestone).toBeNull();

    // The next attack goes on from there; best damage never falls.
    const again = pitProgressAfter({ ...OPEN, pitBest: update.pitBest, pitYards: update.pitYards }, { floor: 1, damage: 30, health: {}, loot: { ...none, r1: 500 } }, NOW);
    expect(again.pitBest).toEqual([64]);
    expect(again.pitYards["401"]!.looted.r1).toBe(1500);
    expect(again.pitYards["401"]!.monsters).toEqual({ IC1: 2 });
  });

  test("90% clears it, pays the rest of its loot once and forgets what it kept", () => {
    const kept: InfernoProgressRecord = { ...OPEN, pitYards: { "401": { health: {}, looted: { r1: 100_000, r2: 0, r3: 0, r4: 0 } } } };
    const update = pitProgressAfter(kept, { floor: 1, damage: 90, health: {}, loot: { ...none, r1: 50_000 } }, NOW);
    expect(update.won).toBe(true);
    expect(update.pitDestroyed).toEqual([1]);
    expect(update.pitYards["401"]).toBeUndefined();
    const pool = pitFloorLoot(1).r1;
    expect(update.clearLoot).toEqual({ r1: pool - 150_000, r2: pool, r3: pool, r4: pool });
  });

  test("each milestone monster is the catalogue's pit monster for that very floor (Gobbard, IC9, at 10)", () => {
    for (const one of PIT_MILESTONES.filter((milestone) => milestone.monster)) {
      expect(monsterEntry(one.monster!)?.pitFloor).toBe(one.floor);
    }
    expect(monsterEntry(PIT_MONSTER_1.id)?.name).toBe(PIT_MONSTER_1.name);
  });

  test("floor 5 and floor 10 pay their milestones once; floor 10 unlocks Gobbard (new Inferno monster 1)", () => {
    const five = pitProgressAfter(cleared(4), { floor: 5, damage: 100, health: {}, loot: none }, NOW);
    expect(five.milestone).toEqual(PIT_MILESTONES.find((one) => one.floor === 5)!);
    expect(five.pitRewards).toEqual({ "5": NOW });

    const ten = pitProgressAfter({ ...cleared(9), pitRewards: five.pitRewards }, { floor: 10, damage: 95, health: {}, loot: none }, NOW);
    expect(ten.milestone?.monster).toBe(PIT_MONSTER_1.id);
    expect(ten.milestone?.shiny).toBe(50);
    expect(pitMonsterUnlocks({ ...OPEN, pitRewards: ten.pitRewards })).toEqual([PIT_MONSTER_1.id]);
    expect(pitMonsterUnlocks({ ...OPEN, pitRewards: five.pitRewards })).toEqual([]);

    // Never twice.
    const twice = pitProgressAfter({ ...cleared(9), pitRewards: ten.pitRewards }, { floor: 10, damage: 95, health: {}, loot: none }, NOW);
    expect(twice.milestone).toBeNull();
  });

  test("what a floor has left never goes below nothing", () => {
    expect(pitLootLeft(1, { r1: 10_000_000 })).toEqual({ r1: 0, r2: 150_000, r3: 150_000, r4: 150_000 });
    expect(pitFloorLoot(6).r1).toBe(300_000);
  });
});

describe("the pit's view and its stored row", () => {
  test("lists the open floors with their loot and milestones", () => {
    const view = pitViewOf(cleared(2), 4);
    expect(view.open).toBe(true);
    expect(view.raidWaiting).toBe(false);
    expect(view.next).toBe(3);
    expect(view.floors).toHaveLength(10);
    expect(view.floors[0]).toMatchObject({ floor: 1, baseid: "401", cleared: true, best: 95, loot: 150_000 });
    expect(view.floors[4]!.milestone).toMatchObject({ shiny: 25, decoration: "pitLantern" });
    expect(view.floors[9]!.milestone).toMatchObject({ shiny: 50, monster: PIT_MONSTER_1.id });
    expect(pitViewOf(NO_INFERNO_PROGRESS, 3)).toMatchObject({ open: false, raidWaiting: true, next: null });
  });

  test("a stored row reads its pit safely", () => {
    const record = progressRecordOf({
      userid: 1,
      pit_opened_at: new Date(NOW * 1000),
      pit_raid: { tries: 2, lastAt: NOW, best: 0.84 },
      pit_destroyed: [1, 1, "x"],
      pit_best: [100, 92.7, 40],
      pit_yards: { "403": { health: { "1": 50 }, looted: { r1: 7 } }, bad: 3 },
      pit_rewards: { "5": NOW },
    } as never);
    expect(record.pitOpenedAt).toBe(NOW);
    expect(record.pitRaid).toEqual({ tries: 2, lastAt: NOW, best: 0.84 });
    expect(record.pitDestroyed).toEqual([1, 1, 0]);
    expect(record.pitBest).toEqual([100, 92, 40]);
    expect(record.pitYards).toEqual({ "403": { health: { "1": 50 }, looted: { r1: 7, r2: 0, r3: 0, r4: 0 } } });
    expect(record.pitRewards).toEqual({ "5": NOW });
    expect(progressRecordOf(null).pitRaid).toEqual({ tries: 0, lastAt: null, best: 0 });
  });
});
