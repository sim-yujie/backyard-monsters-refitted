import { describe, expect, test } from "bun:test";

import { frostTowersOf, NORMAL_TOWER_FOR } from "../../game-data/events/wastelandArms.js";
import { WASTELAND_SLOTS } from "../../game-data/events/wastelandMap.js";
import { wastelandYards } from "../../game-data/events/wastelandYards.js";
import {
  AURORA_BEACON_TYPE,
  FROST_SPIRE_TYPE,
  FROSTMAW_TOWER_TYPES,
  HUSH_TOTEM_TYPE,
  ICE_SPIKE_TRAP_TYPE,
  ICICLE_LANCE_TYPE,
  isFrostmawTower,
  RIME_WALL_TYPE,
  SNOWBALL_MORTAR_TYPE,
} from "../../game-rules/combat/frostmaw.js";
import { frostBand, frostCounts, frostLevel, frostYardFromLive, keepsBuilding, type LiveBuilding } from "./frostConvert.js";

const yard: LiveBuilding[] = [
  [1, 4, 300, 300], // Twig Snapper: kept as it is
  [14, 6, 0, 0], // Town Hall
  [14, 6, 500, 500], // a second Town Hall never comes along
  [20, 7, 100, 0], // Cannon -> Mortar
  [21, 10, 0, 100], // Sniper -> Lance
  [25, 3, -100, 0], // Tesla -> Spire
  [22, 1, 50, 50], // bunker -> Hush
  [22, 1, 60, 60], // bunker -> Hush
  [22, 1, 400, 400], // third bunker -> Spire
  [115, 2, 200, 200], // Aerial Defense -> Beacon
  [17, 1, 10.4, 20.6], // Block -> Rime Wall
  [117, 1, 30, 30], // Heavy Trap -> Ice Spike Trap
  [52, 1, 0, 300], // Simple Sign: the player's words, dropped
  [28, 1, 0, 400], // a flag, dropped
  [112, 1, 0, 500], // outpost core, dropped
  [114, 1, 0, 600], // Champion Cage, kept: the yard's Krampus lives in it
  [114, 1, 0, 700], // a second cage, dropped (one Krampus a yard)
];

describe("frostYardFromLive", () => {
  const out = frostYardFromLive(yard, 1);
  const list = Object.values(out);
  const typeAt = (x: number, y: number) => list.find((one) => one.X === x && one.Y === y)?.t;

  test("keeps one Town Hall, first, and numbers the buildings afresh", () => {
    expect(list.filter((one) => one.t === 14)).toEqual([{ X: 0, Y: 0, t: 14, l: 6, id: 0 }]);
    expect(Object.keys(out)).toEqual(list.map((one) => String(one.id)));
    expect(list.map((one) => one.id)).toEqual(list.map((_, index) => index));
  });

  test("maps every defence to Frostmaw's by its role", () => {
    expect(typeAt(100, 0)).toBe(SNOWBALL_MORTAR_TYPE);
    expect(typeAt(0, 100)).toBe(ICICLE_LANCE_TYPE);
    expect(typeAt(-100, 0)).toBe(FROST_SPIRE_TYPE);
    expect(typeAt(50, 50)).toBe(HUSH_TOTEM_TYPE);
    expect(typeAt(60, 60)).toBe(HUSH_TOTEM_TYPE);
    expect(typeAt(400, 400)).toBe(FROST_SPIRE_TYPE);
    expect(typeAt(200, 200)).toBe(AURORA_BEACON_TYPE);
    expect(typeAt(10, 21)).toBe(RIME_WALL_TYPE);
    expect(typeAt(30, 30)).toBe(ICE_SPIKE_TRAP_TYPE);
    expect(typeAt(300, 300)).toBe(1);
  });

  test("keeps the yard's first Champion Cage where it stood, and only that one (its Krampus lives there)", () => {
    expect(keepsBuilding(114)).toBe(true);
    const cages = list.filter((one) => one.t === 114);
    expect(cages).toHaveLength(1);
    expect(cages[0]).toMatchObject({ X: 0, Y: 600 });
    expect(cages[0]!.l).toBeUndefined();
  });

  test("drops signs, flags and outpost parts: nothing of the player comes along", () => {
    expect(list).toHaveLength(12);
    expect(keepsBuilding(52)).toBe(false);
    expect(keepsBuilding(28)).toBe(false);
    for (const one of list) expect(Object.keys(one).sort()).toEqual(expect.arrayContaining(["X", "Y", "id", "t"]));
    for (const one of list) for (const key of Object.keys(one)) expect(["X", "Y", "t", "l", "id"]).toContain(key);
  });

  test("a yard with no Aerial Defense or bunker still gets a Beacon and a Hush, nearest the Town Hall", () => {
    const bare = frostYardFromLive(
      [
        [14, 3, 0, 0],
        [20, 2, 50, 0],
        [20, 2, 80, 0],
        [21, 2, 300, 0],
      ],
      1,
    );
    expect(frostCounts(bare)).toEqual({ 14: 1, [AURORA_BEACON_TYPE]: 1, [HUSH_TOTEM_TYPE]: 1, [ICICLE_LANCE_TYPE]: 1 });
  });

  test("tower levels stay in the ring's band", () => {
    expect(frostBand(1)).toEqual([1, 2]);
    expect(frostBand(4)).toEqual([4, 5]);
    expect(frostBand(5)).toEqual([5, 5]);
    expect(frostLevel(10, 1)).toBe(2);
    expect(frostLevel(1, 3)).toBe(3);
    expect(frostLevel(7, 3)).toBe(4);
    expect(frostLevel(1, 5)).toBe(5);
    expect(out["0"]?.l).toBe(6); // the Town Hall keeps its own level
  });

  test("refuses a yard with no Town Hall", () => {
    expect(() => frostYardFromLive([[20, 1, 0, 0]], 1)).toThrow();
  });
});

describe("the 43 saved yards", () => {
  const yards = wastelandYards();
  /** Saved from the editor's Wasteland mode: the owner's own choices. */
  const edited = (from: string): boolean => from.endsWith("edited");

  test("each slot has its yard, anonymous, with one Town Hall, its arm's frost tower, walls and traps", () => {
    for (const slot of WASTELAND_SLOTS) {
      const saved = yards[slot.index + 1];
      expect(saved).toBeDefined();
      expect(saved!.from).toMatch(/^(live TH\d+ yard|edited)/);
      const counts = frostCounts(saved!.buildingdata);
      expect(counts[14]).toBe(1);
      for (const frost of [RIME_WALL_TYPE, ICE_SPIKE_TRAP_TYPE]) expect(counts[frost] ?? 0).toBeGreaterThan(0);
      // One frost tower type per arm, none on arm 6, all five on the Ice Throne (owner, 9 Dec 2026).
      const allowed = frostTowersOf(slot);
      for (const tower of FROSTMAW_TOWER_TYPES) {
        if (allowed.includes(tower)) expect(counts[tower] ?? 0).toBeGreaterThan(0);
        else expect(counts[tower]).toBeUndefined();
      }
      // A yard the owner edited may hold any normal defence beside Frostmaw's (owner, 9 Dec 2026);
      // a converted one only the stand-ins for the frost towers its arm does not hold.
      if (edited(saved!.from)) continue;
      for (const t of [22, 118, 17, 24, 52]) expect(counts[t]).toBeUndefined();
    }
  });

  test("every yard has its Champion Cage for its Krampus (owner, 11 Dec 2026), and no player's words", () => {
    for (const slot of WASTELAND_SLOTS) {
      const saved = yards[slot.index + 1]!;
      const cages = Object.values(saved.buildingdata).filter((one) => one.t === 114);
      expect(cages).toHaveLength(1);
      expect(saved.from).toMatch(/^live TH\d+ yard(, edited)?$|^edited$/);
    }
  });

  test("tower levels follow each ring's toughness, until the owner sets them", () => {
    for (const slot of WASTELAND_SLOTS) {
      if (edited(yards[slot.index + 1]!.from)) continue;
      const [low, high] = frostBand(slot.toughness);
      for (const one of Object.values(yards[slot.index + 1]!.buildingdata)) {
        const standIn = Object.values(NORMAL_TOWER_FOR).find((normal) => normal.type === one.t);
        if (standIn) {
          // A frost tower the arm does not hold stands as its normal tower at twice its level.
          expect(one.l ?? 1).toBeGreaterThanOrEqual(Math.min(standIn.top, 2 * low));
          expect(one.l ?? 1).toBeLessThanOrEqual(Math.min(standIn.top, 2 * high));
          continue;
        }
        if (!isFrostmawTower(one.t)) continue;
        expect(one.l ?? 1).toBeGreaterThanOrEqual(low);
        expect(one.l ?? 1).toBeLessThanOrEqual(high);
      }
    }
  });

  test("no two yards are the same", () => {
    const seen = new Set(Object.values(yards).map((one) => JSON.stringify(one.buildingdata)));
    expect(seen.size).toBe(43);
  });
});
