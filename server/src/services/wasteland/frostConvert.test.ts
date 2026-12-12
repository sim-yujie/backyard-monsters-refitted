import { describe, expect, test } from "bun:test";

import { frostTowersOf, ringLevel } from "../../game-data/events/wastelandArms.js";
import { WASTELAND_SLOTS } from "../../game-data/events/wastelandMap.js";
import { wastelandYards } from "../../game-data/events/wastelandYards.js";
import { yardPool } from "../../game-data/events/wastelandYardPools.js";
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
import { frostCounts, frostYardFromLive, keepsBuilding, keptLiveBuildings, type LiveBuilding } from "./frostConvert.js";

const yard: LiveBuilding[] = [
  [1, 4, 300, 300], // Twig Snapper: the ring's level
  [14, 6, 0, 0], // Town Hall: its own level
  [14, 6, 500, 500], // a second Town Hall never comes along
  [20, 7, 100, 0], // Cannon -> Mortar
  [21, 10, 0, 100], // Sniper -> Lance
  [129, 3, -100, 0], // Quake -> Spire
  [132, 2, -200, 0], // Magma -> Hush
  [118, 5, -300, 0], // Railgun -> Beacon
  [136, 1, -400, 0], // Spurtz cannon -> Mortar, as the Cannon
  [25, 3, 100, 100], // Tesla: stays a Tesla
  [23, 2, 200, 100], // Laser: stays a Laser
  [115, 2, 200, 200], // Aerial Defense: stays
  [22, 1, 50, 50], // Monster Bunker: stays a bunker
  [6, 3, 250, 250], // Storage Silo: the ring's level
  [15, 2, 260, 260], // Housing: its own level
  [17, 1, 10.4, 20.6], // Block -> Rime Wall
  [117, 1, 30, 30], // Heavy Trap -> Ice Spike Trap
  [52, 1, 0, 300], // Simple Sign: the player's words, dropped
  [28, 1, 0, 400], // a flag, dropped
  [112, 1, 0, 500], // outpost core, dropped
  [114, 1, 0, 600], // Champion Cage, kept: the yard's Krampus lives in it
  [114, 1, 0, 700], // a second cage, dropped (one Krampus a yard)
];

const THRONE = { ring: 4, arm: null };
const at = (out: ReturnType<typeof frostYardFromLive>, x: number, y: number) => Object.values(out).find((one) => one.X === x && one.Y === y);

describe("frostYardFromLive", () => {
  const out = frostYardFromLive(yard, THRONE);
  const list = Object.values(out);

  test("keeps one Town Hall, first, and numbers the buildings afresh", () => {
    expect(list.filter((one) => one.t === 14)).toEqual([{ X: 0, Y: 0, t: 14, l: 6, fort: 4, id: 0 }]);
    expect(Object.keys(out)).toEqual(list.map((one) => String(one.id)));
    expect(list.map((one) => one.id)).toEqual(list.map((_, index) => index));
  });

  test("Cannon, Sniper, Quake, Magma, Railgun turn frost; Tesla, Laser, Aerial Defense and bunkers stay", () => {
    expect(at(out, 100, 0)?.t).toBe(SNOWBALL_MORTAR_TYPE);
    expect(at(out, 0, 100)?.t).toBe(ICICLE_LANCE_TYPE);
    expect(at(out, -100, 0)?.t).toBe(FROST_SPIRE_TYPE);
    expect(at(out, -200, 0)?.t).toBe(HUSH_TOTEM_TYPE);
    expect(at(out, -300, 0)?.t).toBe(AURORA_BEACON_TYPE);
    expect(at(out, -400, 0)?.t).toBe(SNOWBALL_MORTAR_TYPE);
    expect(at(out, 100, 100)?.t).toBe(25);
    expect(at(out, 200, 100)?.t).toBe(23);
    expect(at(out, 200, 200)?.t).toBe(115);
    expect(at(out, 50, 50)?.t).toBe(22);
    expect(at(out, 10, 21)?.t).toBe(RIME_WALL_TYPE);
    expect(at(out, 30, 30)?.t).toBe(ICE_SPIKE_TRAP_TYPE);
  });

  test("drops signs, flags, outpost buildings and a second cage; keeps one cage", () => {
    expect(list.some((one) => [52, 28, 112].includes(one.t))).toBe(false);
    expect(list.filter((one) => one.t === 114)).toHaveLength(1);
    expect(at(out, 0, 600)?.t).toBe(114);
  });

  test("on the throne: frost towers 5, harvesters and silos 10, Tesla/Laser/Aerial 8+F4, bunker 5", () => {
    for (const one of list.filter((b) => isFrostmawTower(b.t))) expect(one.l).toBe(5);
    expect(at(out, 300, 300)).toMatchObject({ t: 1, l: 10 });
    expect(at(out, 250, 250)).toMatchObject({ t: 6, l: 10, fort: 4 });
    expect(at(out, 100, 100)).toMatchObject({ t: 25, l: 8, fort: 4 }); // Tesla: the Throne's 8+F4
    expect(at(out, 200, 100)).toMatchObject({ t: 23, l: 8, fort: 4 });
    expect(at(out, 200, 200)).toMatchObject({ t: 115, l: 8, fort: 4 });
    expect(at(out, 50, 50)).toMatchObject({ t: 22, l: 5 }); // bunker: the Throne's 5, cannot be fortified
    expect(at(out, 50, 50)?.fort).toBeUndefined();
    expect(at(out, 260, 260)).toMatchObject({ t: 15, l: 2 }); // Housing keeps its own
    expect(at(out, 10, 21)?.l).toBeUndefined();
  });

  test("on an arm: only its pair turns frost; the rest stay the tower they were, at their group's level", () => {
    // Drift, arm 3: Lance + Mortar.
    const drift = frostYardFromLive(yard, { ring: 0, arm: 2 });
    expect(at(drift, 100, 0)).toMatchObject({ t: SNOWBALL_MORTAR_TYPE });
    expect(at(drift, 100, 0)?.l).toBeUndefined(); // level 1
    expect(at(drift, -400, 0)?.t).toBe(SNOWBALL_MORTAR_TYPE); // the Spurtz cannon, as the Cannon
    expect(at(drift, 0, 100)?.t).toBe(ICICLE_LANCE_TYPE);
    expect(at(drift, -100, 0)).toMatchObject({ t: 129, l: 2 }); // Quake: Drift 2
    expect(at(drift, -200, 0)).toMatchObject({ t: 132, l: 2 }); // Magma: Drift 2
    expect(at(drift, -300, 0)).toMatchObject({ t: 118, l: 4 }); // Railgun: Drift 4
    expect(at(drift, -300, 0)?.fort).toBeUndefined(); // Drift: none
    expect(at(drift, 100, 100)).toMatchObject({ t: 25, l: 4 }); // Tesla: Drift 4
    expect(at(drift, 50, 50)?.l).toBeUndefined(); // bunker: Drift 1
    expect(at(drift, 300, 300)).toMatchObject({ t: 1, l: 6 }); // Twig Snapper: Drift 6
    // Hollow, arm 5: Hush + Spire.
    const hollow = frostYardFromLive(yard, { ring: 2, arm: 4 });
    expect(at(hollow, -100, 0)).toMatchObject({ t: FROST_SPIRE_TYPE, l: 3 });
    expect(at(hollow, -200, 0)).toMatchObject({ t: HUSH_TOTEM_TYPE, l: 3 });
    expect(at(hollow, 100, 0)).toMatchObject({ t: 20, l: 6, fort: 2 }); // Cannon: Hollow 6+F2
    expect(at(hollow, -400, 0)).toMatchObject({ t: 136 }); // Spurtz: its top is 1
    expect(at(hollow, -400, 0)?.l).toBeUndefined();
    expect(at(hollow, -300, 0)).toMatchObject({ t: 118, l: 6, fort: 2 }); // Railgun: Hollow 6+F2
    expect(at(hollow, 50, 50)).toMatchObject({ t: 22, l: 3 }); // bunker: Hollow 3
  });

  test("never adds a Beacon or Hush a yard does not have", () => {
    const plain: LiveBuilding[] = [[14, 5, 0, 0], [20, 4, 100, 0], [25, 4, 0, 100]];
    expect(frostCounts(frostYardFromLive(plain, THRONE))).toEqual({ 14: 1, [SNOWBALL_MORTAR_TYPE]: 1, 25: 1 });
  });

  test("rounds positions and refuses a yard without a Town Hall", () => {
    expect(at(out, 10, 21)).toBeDefined();
    expect(() => frostYardFromLive([[20, 1, 0, 0]], THRONE)).toThrow();
  });

  test("keepsBuilding: frost-bound, kept kinds and normal defences in; signs, decorations, outposts out", () => {
    for (const type of [17, 20, 21, 22, 23, 25, 115, 118, 129, 132, 1, 6, 14, 114]) expect(keepsBuilding(type)).toBe(true);
    for (const type of [52, 28, 112, 138, 139]) expect(keepsBuilding(type)).toBe(false);
  });
});

describe("the shipped yards", () => {
  test("every fixed yard and every pool yard as dealt holds only its slot's frost towers, at the ring's levels", () => {
    const yards = wastelandYards();
    for (const slot of WASTELAND_SLOTS) {
      const saved = yards[slot.index + 1];
      const buildings = saved ? Object.values(saved.buildingdata) : Object.values(frostYardFromLive(yardPool(slot.ring)[0]!.b, slot));
      for (const one of buildings.filter((b) => isFrostmawTower(b.t))) {
        expect(frostTowersOf(slot)).toContain(one.t);
        expect(one.l ?? 1).toBe(slot.toughness);
      }
      for (const one of buildings.filter((b) => [20, 21, 23, 25, 115, 118].includes(b.t))) {
        expect(one.fort ?? 0).toBe(slot.ring);
        expect(one.l ?? 1).toBe(ringLevel(one.t, slot.ring));
      }
      for (const one of buildings.filter((b) => [22, 129, 132].includes(b.t))) expect(one.l ?? 1).toBe(ringLevel(one.t, slot.ring));
    }
  });

  test("the pools: no names, only buildings; every yard has a Town Hall first", () => {
    for (const ring of [0, 1, 2]) {
      const pool = yardPool(ring);
      expect(pool.length).toBeGreaterThanOrEqual(WASTELAND_SLOTS.filter((slot) => slot.ring === ring).length);
      for (const one of pool) {
        expect(Object.keys(one).sort()).toEqual(["b", "th"]);
        expect(one.b[0]![0]).toBe(14);
        expect(keptLiveBuildings(one.b)).toHaveLength(one.b.length);
      }
    }
    expect(FROSTMAW_TOWER_TYPES).toHaveLength(5);
  });
});
