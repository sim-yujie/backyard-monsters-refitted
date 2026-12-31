import { RADIO_TOWER_TYPE, setRadioTowerOn } from "@/game/radio/radioTower";
import { describe, expect, it } from "vitest";
import type { BaseLoadResponse, BuildingData } from "@/api/types";
import { buildableTypesFor } from "@/game/yard/buildCatalogue";
import { readYard, type YardBuilding } from "@/game/yard/yardModel";
import {
  INFERNO_TOWER_STATS,
  OUTPOST_TOWER_STATS,
  TOWER_STATS,
  type TowerLevelStats,
} from "@/game/combat/rules";
import {
  bombResources,
  jamSize,
  buildingInfo,
  burstDamage,
  damagePerSecond,
  townHallUnlocks,
  underHallYardUnlocks,
  unlockText,
} from "./buildingInfo";

/**
 * The per-type info rows (WP1.5: "tower numbers from `TOWER_STATS`").
 *
 * The expected figures are worked by hand from the generated tables, so a
 * regenerated table that changes a number fails here rather than silently
 * changing what the panel says. Cannon Tower level 4 is range 190, damage 80
 * every 40 ticks; level 5 is 200 and 100. Sniper Tower level 1 is 300 and 100
 * every 80 ticks; level 2 is 308 and 210.
 */

const one = (data: Partial<BuildingData> & { t: number }): YardBuilding => {
  const save = {
    error: 0,
    currenttime: 1_000,
    savetime: 1_000,
    buildingdata: { "1": { id: 1, X: 0, Y: 0, ...data } },
  } as unknown as BaseLoadResponse;
  const found = readYard(save).buildings[0];
  if (!found) throw new Error("no building");
  return found;
};

const rowsOf = (data: Partial<BuildingData> & { t: number }) => buildingInfo(one(data)).rows;
const row = (data: Partial<BuildingData> & { t: number }, label: string) =>
  rowsOf(data).find((entry) => entry.label === label);

describe("towers", () => {
  it("damage per second is int(damage × 40 / rate), as the original's upgrade text", () => {
    expect(damagePerSecond(80, 40)).toBe(80);
    expect(damagePerSecond(100, 80)).toBe(50);
    expect(damagePerSecond(1100, 80)).toBe(550);
    expect(damagePerSecond(10, 0)).toBe(0);
  });

  it("a Spurtz Cannon's figure counts its whole burst, so the tiers read plain < Gold < Black (owner, 30 Nov 2026)", () => {
    const figures = [136, 151, 137].map((type) => row({ t: type, l: 1 }, "Damage")?.now);
    expect(figures).toEqual([{ text: "777/s" }, { text: "2,400/s" }, { text: "2,652/s" }]);
  });

  it("every tower but the Spurtz Cannons deals its damage once a re-arm: no other figure moves", () => {
    const tables = [TOWER_STATS, OUTPOST_TOWER_STATS, INFERNO_TOWER_STATS] as Record<number, readonly TowerLevelStats[]>[];
    const bursts = tables.flatMap((table) =>
      Object.entries(table).flatMap(([type, ladder]) =>
        ladder.filter((stats) => burstDamage(stats) !== (stats.damage ?? 0)).map(() => Number(type)),
      ),
    );
    expect([...new Set(bursts)].sort((a, b) => a - b)).toEqual([136, 137, 151]);
  });

  it("a Spurtz Cannon on a main yard shows the 2x reload; a tribe camp's shows Flash's (beta 10)", () => {
    // Black Spurtz Cannon, its one level (its top, Flash's level 5, owner 30 Nov 2026):
    // a burst of 55 shells of 410 every 170 ticks, doubled on a player's main
    // yard (MAIN_YARD_SPURTZ_RELOAD); no next level.
    const black = one({ t: 137, l: 1 });
    const damageOf = (wild: boolean) =>
      buildingInfo(black, "main", 0, 0, wild).rows.find((entry) => entry.label === "Damage");
    expect(damageOf(false)).toMatchObject({ label: "Damage", now: { text: "2,652/s" } });
    expect(damageOf(false)?.next).toBeUndefined();
    expect(damageOf(true)).toMatchObject({ label: "Damage", now: { text: "5,305/s" } });
    // Spurtz Cannon, its one level (Flash's level 1): 10 shells of 280 every
    // 72 ticks, doubled on a main yard; a save left at level 5 reads the same.
    expect(row({ t: 136, l: 1 }, "Damage")?.now).toEqual({ text: "777/s" });
    expect(row({ t: 136, l: 5 }, "Damage")?.now).toEqual({ text: "777/s" });
    // Every other tower keeps its table rate on a main yard.
    expect(row({ t: 20, l: 4 }, "Damage")?.now).toEqual({ text: "80/s" });
  });

  it("Cannon Tower 4: range 190 → 200, damage 80/s → 100/s", () => {
    expect(row({ t: 20, l: 4 }, "Range")).toEqual({
      label: "Range",
      now: { text: "190" },
      next: { text: "200" },
    });
    expect(row({ t: 20, l: 4 }, "Damage")).toEqual({
      label: "Damage",
      now: { text: "80/s" },
      next: { text: "100/s" },
    });
  });

  it("Sniper Tower 1: range 300 → 308, damage 50/s → 105/s", () => {
    expect(row({ t: 21, l: 1 }, "Range")?.next).toEqual({ text: "308" });
    expect(row({ t: 21, l: 1 }, "Damage")).toMatchObject({
      now: { text: "50/s" },
      next: { text: "105/s" },
    });
  });

  it("the Siege Works shoots nothing, so it shows no Range, though its stats block has one", () => {
    expect(row({ t: 134, l: 1 }, "Range")).toBeUndefined();
    // A Monster Bunker's range is where it sends its monsters: kept.
    expect(row({ t: 22, l: 1 }, "Range")).toBeDefined();
  });

  it("Tesla Tower: damage per shot and shots per charge, as its own text (#266)", () => {
    expect(row({ t: 25, l: 1 }, "Damage per shot")).toEqual({
      label: "Damage per shot",
      now: { text: "100" },
      next: { text: "120" },
    });
    expect(row({ t: 25, l: 1 }, "Shots per charge")).toEqual({
      label: "Shots per charge",
      now: { text: "10" },
      next: { text: "15" },
    });
    // Level 4 to 5 keeps 25 zaps a charge, so no next value there.
    expect(row({ t: 25, l: 4 }, "Shots per charge")?.next).toBeUndefined();
    expect(row({ t: 25, l: 1 }, "Damage")).toBeUndefined();
  });

  it("never shows a Tesla Tower's upgrade as a downgrade (#266)", () => {
    for (let level = 1; level <= 8; level += 1) {
      for (const entry of rowsOf({ t: 25, l: level })) expect(entry.down, `level ${level} ${entry.label}`).toBeUndefined();
    }
  });

  it("Aerial Defense Tower: damage per shot and shots per salvo, as its own text (#265)", () => {
    expect(row({ t: 115, l: 2 }, "Damage per shot")).toEqual({
      label: "Damage per shot",
      now: { text: "250" },
    });
    expect(row({ t: 115, l: 2 }, "Shots per salvo")).toEqual({
      label: "Shots per salvo",
      now: { text: "4" },
      next: { text: "6" },
    });
    expect(row({ t: 115, l: 4 }, "Damage per shot")?.next).toEqual({ text: "300" });
    expect(row({ t: 115, l: 8 }, "Shots per salvo")).toEqual({
      label: "Shots per salvo",
      now: { text: "16" },
    });
    expect(row({ t: 115, l: 2 }, "Damage")).toBeUndefined();
  });

  it("a tower at its top level has no next value", () => {
    const damage = row({ t: 20, l: 10 }, "Damage");
    expect(damage?.now).toEqual({ text: "200/s" });
    expect(damage?.next).toBeUndefined();
  });

  it("health leads the rows", () => {
    expect(rowsOf({ t: 20, l: 4 })[0]?.label).toBe("Health");
  });

  it("the Champion Cage's own health says it is the cage's, not its champion's", () => {
    expect(rowsOf({ t: 114, l: 1 })[0]).toMatchObject({ label: "Cage health", now: { text: "10,000" } });
  });
});

/**
 * The health row carries the maximum health now and at the next level, for the
 * upgrade plate's "[heart] 17,640 → 26,460" (owner, 18 Dec); the current
 * health is the health block's alone. Cannon and Sniper Towers share the
 * ladder 6,000 / 9,000 / 12,600 / 17,640 / 26,460 … 98,200; a Twig Snapper's
 * runs 500 / 950 / 1,800 … 165,000; type 16 stays at 64,000 from 1 to 2.
 */
describe("maximum health now and next", () => {
  it("a tower's health gains from the HP ladder", () => {
    expect(row({ t: 21, l: 4 }, "Health")).toEqual({
      label: "Health",
      now: { text: "17,640" },
      next: { text: "26,460" },
    });
  });

  it("a resource building's health gains too", () => {
    expect(row({ t: 1, l: 2 }, "Health")).toEqual({ label: "Health", now: { text: "950" }, next: { text: "1,800" } });
  });

  it("is the maximum, never the damaged health now", () => {
    expect(row({ t: 21, l: 4, hp: 5_000 }, "Health")?.now).toEqual({ text: "17,640" });
  });

  it("has no next value at the top level", () => {
    expect(row({ t: 21, l: 10 }, "Health")).toEqual({ label: "Health", now: { text: "98,200" } });
  });

  it("has no next value when the next level keeps the same health", () => {
    expect(row({ t: 16, l: 1 }, "Health")?.next).toBeUndefined();
  });
});

describe("Flinger", () => {
  it("attack range in cells and fling capacity, now and next", () => {
    expect(row({ t: 5, l: 1 }, "Attack range")).toMatchObject({
      now: { text: "4 cells" },
      next: { text: "6 cells" },
    });
    expect(row({ t: 5, l: 1 }, "Fling capacity")).toMatchObject({
      now: { text: "500" },
      next: { text: "1,000" },
    });
    expect(row({ t: 5, l: 4 }, "Attack range")).toEqual({
      label: "Attack range",
      now: { text: "10 cells" },
    });
  });

  it("fling capacity is what one fling carries at each level, 4 the top (patch 10.1)", () => {
    const rooms = [1, 2, 3, 4].map((l) => row({ t: 5, l }, "Fling capacity"));
    expect(rooms.map((entry) => entry?.now)).toEqual([{ text: "500" }, { text: "1,000" }, { text: "1,750" }, { text: "2,250" }]);
    expect(rooms.map((entry) => entry?.next)).toEqual([{ text: "1,000" }, { text: "1,750" }, { text: "2,250" }, undefined]);
  });
});

describe("Catapult", () => {
  it("unlocks twig bombs at 1, pebble at 2, putty at 3", () => {
    expect(bombResources(1)).toEqual(["r1", "r4"]);
    expect(bombResources(2)).toEqual(["r1", "r2", "r4"]);
    expect(bombResources(3)).toEqual(["r1", "r2", "r3", "r4"]);
    expect(row({ t: 51, l: 1 }, "Bombs")).toMatchObject({
      now: { resources: ["r1", "r4"] },
      next: { resources: ["r1", "r2", "r4"] },
    });
  });

  it("level 3 to 4 adds no bomb, so no next value", () => {
    expect(row({ t: 51, l: 3 }, "Bombs")?.next).toBeUndefined();
  });

  it("unlocks a bigger Goo Jam at every level, 4 too (beta 13)", () => {
    expect([0, 1, 2, 3, 4].map(jamSize)).toEqual(["None", "Small, 6 s", "Big, 10 s", "Huge, 15 s", "Massive, 20 s"]);
    expect(row({ t: 51, l: 3 }, "Goo Jam")).toMatchObject({ now: { text: "Huge, 15 s" }, next: { text: "Massive, 20 s" } });
    expect(row({ t: 51, l: 4 }, "Goo Jam")?.next).toBeUndefined();
  });
});

describe("economy buildings", () => {
  it("Storage Silo 1: 7,500 → 15,000 added to each resource", () => {
    expect(row({ t: 6, l: 1 }, "Storage added")).toMatchObject({
      now: { amount: 7_500 },
      next: { amount: 15_000 },
    });
  });

  it("Twig Snapper 1: 720 twigs an hour → 1,440, holding 720 → 2,160", () => {
    expect(row({ t: 1, l: 1 }, "Makes")).toMatchObject({
      now: { resource: "r1", amount: 720, suffix: "/h" },
      next: { resource: "r1", amount: 1_440 },
    });
    expect(row({ t: 1, l: 1 }, "Holds")).toMatchObject({
      now: { resource: "r1", amount: 720 },
      next: { resource: "r1", amount: 2_160 },
    });
  });

  it("each harvester makes its own resource", () => {
    expect(row({ t: 4, l: 1 }, "Makes")?.now).toMatchObject({ resource: "r4" });
  });
});

describe("Town Hall", () => {
  it("lists what the next level lets the yard build", () => {
    expect(townHallUnlocks(0).map(unlockText)).toContain("Flinger new");
    expect(townHallUnlocks(0).find((item) => item.name === "Flinger")).toMatchObject({ type: 5, isNew: true });
    expect(townHallUnlocks(1).map(unlockText)).toContain("Storage Silo +1");
    // The Town Hall itself is not something a Town Hall unlocks.
    expect(townHallUnlocks(1).some((item) => item.name.startsWith("Town Hall"))).toBe(false);
  });

  it("lists the Radio Tower only while it is on", () => {
    expect(townHallUnlocks(1).some((item) => item.type === RADIO_TOWER_TYPE)).toBe(false);
    setRadioTowerOn(true);
    expect(townHallUnlocks(1).some((item) => item.type === RADIO_TOWER_TYPE)).toBe(true);
    setRadioTowerOn(false);
  });

  it("lists no Stone Block: a Block is upgraded to stone, with no stone cap", () => {
    // Town Hall 5 (from 4): Blocks rise 120 -> 200, and the legacy Stone Block
    // row's own ladder (40 -> 60) is not a limit anything enforces.
    const unlocks = townHallUnlocks(4);
    expect(unlocks.map(unlockText)).toContain("Block +80");
    expect(unlocks.some((item) => item.type === 18)).toBe(false);
    for (let level = 0; level < 10; level += 1) {
      expect(townHallUnlocks(level).some((item) => item.type === 18)).toBe(false);
    }
  });

  it("lists no Inferno building: the Under Hall sets their counts, not the Town Hall", () => {
    for (let level = 0; level < 10; level += 1) {
      const types = townHallUnlocks(level).map((item) => item.type);
      for (const type of [129, 132, 133, 134]) expect(types).not.toContain(type);
    }
  });

  it("lists the Champion Cage at Town Hall 4", () => {
    expect(townHallUnlocks(3).map(unlockText)).toContain("Champion Cage new");
  });

  it("lists the Champion Chamber at Town Hall 4, as Flash's quantity ladder has it", () => {
    // `YARD_PROPS.as:6533`: quantity [0,0,0,0,1,...], re [[14,1,4],[114,1,1]].
    expect(townHallUnlocks(3).map(unlockText)).toContain("Champion Chamber new");
    for (const level of [0, 1, 2, 4, 5]) {
      expect(townHallUnlocks(level).some((item) => item.type === 119), `from ${level}`).toBe(false);
    }
  });

  it("a Town Hall has no main-yard second list", () => {
    expect(buildingInfo(one({ t: 14, l: 2 })).yardList).toBeNull();
  });

  it("lists only what the build menu offers", () => {
    for (const yard of ["main", "inferno"] as const) {
      const buildable = buildableTypesFor(yard);
      for (let level = 0; level < 10; level += 1) {
        for (const item of townHallUnlocks(level, yard)) expect(buildable.has(item.type)).toBe(true);
      }
    }
  });

  it("the panel titles the list with the next level", () => {
    const info = buildingInfo(one({ t: 14, l: 1 }));
    expect(info.list?.label).toBe("Lv 2 unlocks");
    expect(info.list?.title).toBe("Town Hall 2 unlocks");
    expect(info.list?.items.map(unlockText)).toContain("Storage Silo +1");
  });

  it("a Town Hall at the top has no list", () => {
    expect(buildingInfo(one({ t: 14, l: 10 })).list).toBeNull();
  });
});

describe("Under Hall (WP 1.19)", () => {
  it("lists the Inferno table's unlocks by the Inferno's names", () => {
    const unlocks = townHallUnlocks(1, "inferno");
    const items = unlocks.map((item) => item.name);
    expect(unlocks.map(unlockText)).toContain("Bone Cruncher +1");
    expect(unlocks.map(unlockText)).toContain("Sharpshooter +1");
    expect(unlocks.map(unlockText)).toContain("Booby Trap new");
    // Not the surface list: no Twig Snapper, no Storage Silo, no Monster Locker.
    expect(items.some((item) => item.startsWith("Twig Snapper"))).toBe(false);
    expect(items.some((item) => item.startsWith("Storage Silo"))).toBe(false);
    expect(items.some((item) => item.startsWith("Monster Locker"))).toBe(false);
  });

  it("the panel titles the list with the Under Hall's next level", () => {
    const info = buildingInfo(one({ t: 14, l: 1 }), "inferno");
    expect(info.list?.title).toBe("Under Hall 2 unlocks");
    expect(info.list?.items.map(unlockText)).toContain("Magma Pump +1");
  });

  it("lists the main yard's Inferno buildings its next level allows more of", () => {
    // Main table quantity, read at the Under Hall level: Quake Tower
    // [0,1,1,2,2,4,...], Magma Tower [0,1,1,1,2,...], Siege Factory and
    // Siege Works [0,1,...]: one from Under Hall 1, so no upgrade lists them.
    expect(underHallYardUnlocks(1).map(unlockText)).toEqual([]);
    expect(underHallYardUnlocks(2).map(unlockText)).toEqual(["Quake Tower +1"]);
    expect(underHallYardUnlocks(3).map(unlockText)).toEqual(["Magma Tower +1"]);
    expect(underHallYardUnlocks(4).map(unlockText)).toEqual(["Quake Tower +2"]);
    expect(underHallYardUnlocks(5).map(unlockText)).toEqual([]);
    expect(underHallYardUnlocks(0).map(unlockText)).toEqual([
      "Quake Tower new",
      "Magma Tower new",
      "Siege Factory new",
      "Siege Works new",
    ]);
    for (const item of underHallYardUnlocks(2)) expect(item.yard).toBe("main");
  });

  it("the panel's second list is the main yard's, only when it has something", () => {
    const info = buildingInfo(one({ t: 14, l: 2 }), "inferno");
    expect(info.yardList).toMatchObject({ label: "Main yard", title: "Under Hall 3 unlocks on your main yard" });
    expect(info.yardList?.items.map(unlockText)).toEqual(["Quake Tower +1"]);
    expect(buildingInfo(one({ t: 14, l: 1 }), "inferno").yardList).toBeNull();
  });
});

describe("on an outpost (#191)", () => {
  const onOutpost = (data: Partial<BuildingData> & { t: number }) => {
    const save = {
      error: 0,
      currenttime: 1_000,
      savetime: 1_000,
      type: "outpost",
      buildingdata: { "1": { id: 1, X: 0, Y: 0, ...data } },
    } as unknown as BaseLoadResponse;
    return buildingInfo(readYard(save).buildings[0]!, "outpost").rows;
  };
  const label = (rows: ReturnType<typeof onOutpost>, name: string) => rows.find((entry) => entry.label === name);

  it("an outpost's Flinger carries the same fling room as the main yard's, 4 the top (patch 10.1)", () => {
    const rooms = [1, 2, 3, 4].map((l) => label(onOutpost({ t: 5, l }), "Fling capacity"));
    expect(rooms.map((entry) => entry?.now)).toEqual([{ text: "500" }, { text: "1,000" }, { text: "1,750" }, { text: "2,250" }]);
    expect(rooms[3]?.next).toBeUndefined();
  });

  it("stops at the outpost's level cap: a level 6 Laser has no next level there", () => {
    expect(label(onOutpost({ t: 23, l: 6 }), "Damage")?.next).toBeUndefined();
    expect(row({ t: 23, l: 6 }, "Damage")?.next).toBeDefined();
  });

  it("reads the core's 200,000 health from the outpost table", () => {
    expect(label(onOutpost({ t: 112, l: 1 }), "Health")?.now).toEqual({ text: "200,000" });
  });

  it("an outpost tower's health gains on the outpost's own ladder, and stops at its cap", () => {
    expect(label(onOutpost({ t: 23, l: 5 }), "Health")).toMatchObject({ now: { text: "34,400" }, next: { text: "60,200" } });
    expect(label(onOutpost({ t: 23, l: 6 }), "Health")?.next).toBeUndefined();
  });

  it("gives an outpost Flinger one cell a level", () => {
    expect(label(onOutpost({ t: 5, l: 2 }), "Attack range")).toMatchObject({
      now: { text: "2 cells" },
      next: { text: "3 cells" },
    });
    expect(row({ t: 5, l: 2 }, "Attack range")?.now).toEqual({ text: "6 cells" });
  });

  it("shows an autobanking harvester's rate but no buffer", () => {
    const rows = onOutpost({ t: 1, l: 3 });
    expect(label(rows, "Makes")).toBeDefined();
    expect(label(rows, "Holds")).toBeUndefined();
    expect(row({ t: 1, l: 3 }, "Holds")).toBeDefined();
  });

  it("reads the outpost table's range, not the main yard's (#262)", () => {
    // The Laser Tower's level 6: the main table's 175, the outpost table's 172.
    expect(label(onOutpost({ t: 23, l: 6 }), "Range")?.now).toEqual({ text: "172" });
    expect(row({ t: 23, l: 6 }, "Range")?.now).toEqual({ text: "175" });
  });

  it("stretches the Range row by the outpost's cell height, as the engine does (#262)", () => {
    const stretched = buildingInfo(
      readYard({
        error: 0,
        currenttime: 1_000,
        savetime: 1_000,
        type: "outpost",
        buildingdata: { "1": { id: 1, X: 0, Y: 0, t: 23, l: 6 } },
      } as unknown as BaseLoadResponse).buildings[0]!,
      "outpost",
      250,
    ).rows;
    // int(250 * 172 / 125) = 344: twice the table's 172 at the average height.
    expect(stretched.find((entry) => entry.label === "Range")?.now).toEqual({ text: "344" });
  });
});

describe("the Hatchery Control Centre's levels (beta 9)", () => {
  it("level 1 shows its queue and presets and what level 2 brings", () => {
    expect(row({ t: 16, l: 1 }, "Queue")).toEqual({ label: "Queue", now: { text: "7 × 20" }, next: { text: "10 × 20" } });
    expect(row({ t: 16, l: 1 }, "Presets")).toEqual({ label: "Presets", now: { text: "2" }, next: { text: "4" } });
    expect(row({ t: 16, l: 2 }, "Runs outposts")).toEqual({ label: "Runs outposts", now: { text: "No" }, next: { text: "From home" } });
  });

  it("level 3 is the top; an outpost's HCC goes to level 2 and runs no outposts", () => {
    expect(row({ t: 16, l: 3 }, "Queue")).toEqual({ label: "Queue", now: { text: "10 × 30" } });
    const outpost = buildingInfo(one({ t: 16, l: 1 }), "outpost").rows;
    expect(outpost.find((entry) => entry.label === "Presets")).toEqual({ label: "Presets", now: { text: "2" }, next: { text: "4" } });
    expect(outpost.find((entry) => entry.label === "Runs outposts")).toBeUndefined();
    expect(buildingInfo(one({ t: 16, l: 1 }), "inferno").rows.find((entry) => entry.label === "Queue")).toBeUndefined();
  });
});
