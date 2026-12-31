import { describe, expect, test } from "bun:test";

import { storageCap } from "../base/economy/resourceBudget.js";
import { PIT_FLOORS_OPEN, PIT_MILESTONES, PIT_MONSTER_1, pitFloorLoot } from "../../config/PitConfig.js";
import { designedYard } from "../../game-data/tribes/inferno/designedYards.js";
import { monsterEntry } from "../../game-data/monsterCatalogue.js";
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
  withPitStorage,
  underHallLevelOf,
} from "./pit.js";

/** The Cinder Pit's rules (beta 12, `pit.ts`, `config/PitConfig.ts`). */

const NOW = 1_800_000_000;
const OPEN: InfernoProgressRecord = { ...NO_INFERNO_PROGRESS, pitOpenedAt: NOW - 100 };
const cleared = (count: number): InfernoProgressRecord => ({
  ...OPEN,
  pitDestroyed: Array.from({ length: count }, () => 1),
  pitBest: Array.from({ length: count }, () => 95),
});
const none = { r1: 0, r2: 0, r3: 0, r4: 0 };

describe("pit floors' base ids", () => {
  test("floor 1 is 401, and only 401-700 are floors", () => {
    expect(pitBaseidOf(1)).toBe("401");
    expect(pitFloorOf("401")).toBe(1);
    expect(pitFloorOf("410")).toBe(10);
    expect(pitFloorOf("700")).toBe(300);
    for (const other of ["400", "701", "213", "234", "301", "abc", "", null, "401.5"]) expect(isPitBaseid(other)).toBe(false);
  });

  test("a floor is fought and landed as a Moloch tribe's rowless attack", () => {
    expect(rowlessKindOf("401")).toBe("inferno-tribe");
    expect(rowlessKindOf("214")).toBe("inferno-tribe");
    expect(isPitRowless("214")).toBe(false);
  });
});

describe("the floor files", () => {
  test("floors 1-40 are open, each a Gauntlet yard with an Under Hall", () => {
    expect(PIT_FLOORS_OPEN).toBe(40);
    expect(pitFloorsOpen()).toBe(40);
    for (let floor = 1; floor <= pitFloorsOpen(); floor++) {
      const yard = designedYard("gauntlet", floor)!.yard;
      expect(underHallLevelOf(yard.buildingdata as never)).toBeGreaterThanOrEqual(2);
    }
  });

  // Towers and walls differ from floor to floor with its idea; the test battles
  // that hold the floors in order are in `scripts/pit/maker/make.test.ts`.
  test("their Under Halls never get lower", () => {
    const halls = Array.from({ length: 10 }, (_, i) => underHallLevelOf(designedYard("gauntlet", i + 1)!.yard.buildingdata as never));
    expect(halls).toEqual([...halls].sort((a, b) => a - b));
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
    const kept: InfernoProgressRecord = { ...OPEN, pitYards: { "401": { health: {}, looted: { r1: 40_000, r2: 0, r3: 0, r4: 0 } } } };
    const update = pitProgressAfter(kept, { floor: 1, damage: 90, health: {}, loot: { ...none, r1: 50_000 } }, NOW);
    expect(update.won).toBe(true);
    expect(update.pitDestroyed).toEqual([1]);
    expect(update.pitYards["401"]).toBeUndefined();
    const pool = pitFloorLoot(1).r1;
    expect(update.clearLoot).toEqual({ r1: pool - 90_000, r2: pool, r3: pool, r4: pool });
  });

  test("each milestone monster is the catalogue's pit monster for that very floor (Gobbard, IC9, at 20)", () => {
    for (const one of PIT_MILESTONES.filter((milestone) => milestone.monster)) {
      expect(monsterEntry(one.monster!)?.pitFloor).toBe(one.floor);
    }
    expect(monsterEntry(PIT_MONSTER_1.id)?.name).toBe(PIT_MONSTER_1.name);
  });

  test("milestones: 50 Shiny at 10 and 30, 100 with Gobbard at 20 and with 10% more storage at 40, each once", () => {
    const land = (floor: number, pitRewards = {}) =>
      pitProgressAfter({ ...cleared(floor - 1), pitRewards }, { floor, damage: 95, health: {}, loot: none }, NOW);
    expect([5, 10, 20, 30, 40].map((floor) => land(floor).milestone)).toEqual([
      null,
      { floor: 10, shiny: 50 },
      { floor: 20, shiny: 100, monster: PIT_MONSTER_1.id },
      { floor: 30, shiny: 50 },
      { floor: 40, shiny: 100, storage: 10 },
    ]);
    expect(pitMonsterUnlocks({ ...OPEN, pitRewards: land(20).pitRewards })).toEqual([PIT_MONSTER_1.id]);
    expect(pitMonsterUnlocks({ ...OPEN, pitRewards: land(10).pitRewards })).toEqual([]);
    expect(land(20, land(20).pitRewards).milestone).toBeNull();
  });

  test("storage won in the pit: 10% on top of the Inferno yard's pods and packing, never counted twice", () => {
    const pods = { "1": { id: 1, t: 6, l: 5, x: 0, y: 0 } };
    const cap = (storedata: object, type = "inferno") => storageCap({ type, buildingdata: pods, storedata: storedata as never });
    const won = withPitStorage({ BIP: { q: 2 } }, { "20": NOW, "40": NOW });
    expect(won).toEqual({ BIP: { q: 2 }, PITS: { q: 10 } });
    expect(withPitStorage(won, { "40": NOW })).toEqual(won);
    expect(cap(won)).toBe(Math.floor(cap({ BIP: { q: 2 } }) * 1.1));
    expect(cap(won, "main")).toBe(cap({ BIP: { q: 2 } }, "main"));
  });

  test("what a floor has left never goes below nothing", () => {
    expect(pitLootLeft(1, { r1: 10_000_000 })).toEqual({ r1: 0, r2: 100_000, r3: 100_000, r4: 100_000 });
  });

  test("each floor pays more than the one before, and floors 11 to 20 pay 1.5M to 2.5M (owner)", () => {
    const loot = Array.from({ length: 100 }, (_, i) => pitFloorLoot(i + 1).r1);
    expect(loot.slice(1).every((each, i) => each > loot[i]!)).toBe(true);
    expect([loot[10], loot[19], loot[39]]).toEqual([1_500_000, 2_500_000, 3_000_000]);
  });
});

describe("the pit's view and its stored row", () => {
  test("lists the open floors with their loot and milestones", () => {
    const view = pitViewOf(cleared(2), 4);
    expect(view.open).toBe(true);
    expect(view.raidWaiting).toBe(false);
    expect(view.next).toBe(3);
    expect(view.floors).toHaveLength(pitFloorsOpen());
    expect(view.floors[0]).toMatchObject({ floor: 1, baseid: "401", cleared: true, best: 95, loot: 100_000 });
    expect(view.floors[4]!.milestone).toBeUndefined();
    expect(view.floors[9]!.milestone).toEqual({ shiny: 50 });
    expect(view.floors[19]!.milestone).toEqual({ shiny: 100, monster: PIT_MONSTER_1.id });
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
