import { describe, expect, test } from "bun:test";
import { WASTELAND_SLOTS } from "../../game-data/events/wastelandMap.js";
import { WASTELAND_BUNKER_RINGS } from "../../game-data/events/wastelandNumbers.js";
import { ringLevel } from "../../game-data/events/wastelandArms.js";
import { housingSpace, labAbility, maxTrainingLevel } from "../../game-data/monsterCatalogue.js";
import { defenderForcesOf } from "../../game-rules/combat/index.js";
import { replayAbandonedAttack } from "../base/combat/abandonedAttack.js";
import { bunkerCapacity } from "../yard/bunker.js";
import { MAX_RANK, powerupRank, topRank } from "../yard/lab.js";
import { bestLabRank, fillWastelandBunkers, wastelandBunkerAcademy } from "./wastelandBunkers.js";
import { wastelandYardOf } from "./wastelandLayouts.js";
import { ringPayout } from "./wastelandLoot.js";
import { servedWastelandYard } from "./wastelandServe.js";

/** Owner, 11 Dec 2026: "add monsters to the bunkers appropriate to their rings. Outer ring weaker monsters and inner rings higher level." */

const OWNER = 2503;
type Bunker = { t: number; l?: number; m?: Record<string, number> };
const bunkersOf = (buildingdata: unknown): Bunker[] =>
  Object.values(buildingdata as Record<string, Bunker>).filter((one) => one.t === 22);

describe("the ring table", () => {
  test("Drift C1-C5 L2, Gate C1-C8 L3, Hollow C3-C10 L4, Keep C6-C12 + C17 L5, Throne C9-C13 + C17 at the top", () => {
    const ids = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => `C${from + i}`);
    expect(WASTELAND_BUNKER_RINGS.map((ring) => ring.monsters)).toEqual([
      ids(1, 5),
      ids(1, 8),
      ids(3, 10),
      [...ids(6, 12), "C17"],
      [...ids(9, 13), "C17"],
    ]);
    expect([0, 1, 2, 3].map((ring) => Object.values(wastelandBunkerAcademy(ring))[0]!.level)).toEqual([2, 3, 4, 5]);
    for (const [id, { level }] of Object.entries(wastelandBunkerAcademy(4))) expect(level).toBe(maxTrainingLevel(id));
  });
});

describe("the defenders' lab ranks", () => {
  // Owner, 11 Dec 2026: "give them the highest lab abilities they can get at those levels".
  test("rank 1 on Drift, 2 on Gate, 3 from Hollow in: level - 1, held to 3 and the monster's top rank", () => {
    const ranks = [0, 1, 2, 3, 4].map((ring) => Object.values(wastelandBunkerAcademy(ring)).map((entry) => entry.powerup ?? 0));
    expect(ranks.map((ring) => [...new Set(ring)])).toEqual([[1], [2], [3], [3], [3]]);
    for (let ring = 0; ring < 5; ring++) {
      for (const [id, entry] of Object.entries(wastelandBunkerAcademy(ring))) {
        const ability = labAbility(id)!;
        expect(entry.powerup).toBe(Math.min(MAX_RANK, entry.level - 1, topRank(ability)));
        expect(powerupRank(wastelandBunkerAcademy(ring), id)).toBe(entry.powerup!);
      }
    }
  });

  test("no rank for a monster without a lab ability or at level 1", () => {
    expect(bestLabRank("C1", 1)).toBe(0);
    expect(bestLabRank("C1", 2)).toBe(1);
    expect(bestLabRank("C1", 6)).toBe(MAX_RANK);
    expect(bestLabRank("NOPE", 6)).toBe(0);
  });

  test("the served yard's defence carries them as defenderRanks", () => {
    for (const slot of [WASTELAND_SLOTS[0]!, WASTELAND_SLOTS[24]!, WASTELAND_SLOTS[42]!]) {
      const { yard } = servedWastelandYard(slot, wastelandYardOf(slot, ringPayout(null, slot.ring), OWNER), undefined);
      const forces = defenderForcesOf({ buildingdata: yard.buildingdata, academy: (yard as { academy?: unknown }).academy, champion: [] });
      const expected = Object.fromEntries(Object.entries(wastelandBunkerAcademy(slot.ring)).map(([id, entry]) => [id, entry.powerup ?? 0]));
      expect(forces.defenderRanks).toEqual(expected);
    }
  });
});

describe("filling the bunkers", () => {
  const yard = {
    a: { t: 22, l: 5, id: 1 },
    b: { t: 22, l: 2, id: 2 },
    c: { t: 20, l: 6, id: 3 },
  };

  test("every bunker full to its capacity with the ring's monsters, nothing else touched", () => {
    for (let ring = 0; ring < 5; ring++) {
      const academy = wastelandBunkerAcademy(ring);
      const out = fillWastelandBunkers(yard, ring, "test");
      expect(out.c).toEqual(yard.c);
      for (const key of ["a", "b"] as const) {
        const m = (out[key] as Bunker).m!;
        expect(Object.keys(m).length).toBeGreaterThan(0);
        for (const id of Object.keys(m)) expect(Object.keys(academy)).toContain(id);
        const used = Object.entries(m).reduce((sum, [id, count]) => sum + count * housingSpace(id, academy[id]!.level)!, 0);
        const room = bunkerCapacity(yard[key].l);
        expect(used).toBeLessThanOrEqual(room);
        const smallest = Math.min(...Object.keys(academy).map((id) => housingSpace(id, academy[id]!.level)!));
        expect(used + smallest).toBeGreaterThan(room);
      }
    }
  });

  test("a bunker at its ring's own level (Drift 1 ... Ice Throne 5) is filled within its capacity", () => {
    for (let ring = 0; ring < 5; ring++) {
      const level = ringLevel(22, ring);
      expect(level).toBe(ring + 1);
      const academy = wastelandBunkerAcademy(ring);
      for (let seed = 0; seed < 20; seed++) {
        const m = (fillWastelandBunkers({ a: { t: 22, l: level, id: 1 } }, ring, `ring:${seed}`).a as Bunker).m!;
        const used = Object.entries(m).reduce((sum, [id, count]) => sum + count * housingSpace(id, academy[id]!.level)!, 0);
        expect(used).toBeGreaterThan(0);
        expect(used).toBeLessThanOrEqual(bunkerCapacity(level));
      }
    }
  });

  test("the same yard holds the same mix every time; another yard a different one", () => {
    expect(fillWastelandBunkers(yard, 2, "pool:2:7")).toEqual(fillWastelandBunkers(yard, 2, "pool:2:7"));
    const mixes = new Set(Array.from({ length: 20 }, (_, i) => JSON.stringify(fillWastelandBunkers(yard, 2, `pool:2:${i}`).a)));
    expect(mixes.size).toBeGreaterThan(1);
  });

  test("a served yard: bunkers full, the ring's levels as its academy, the same on the next visit", () => {
    for (const slot of [WASTELAND_SLOTS[0]!, WASTELAND_SLOTS[24]!, WASTELAND_SLOTS[38]!]) {
      const payout = ringPayout(null, slot.ring);
      const first = wastelandYardOf(slot, payout, OWNER);
      expect(first.buildingdata).toEqual(wastelandYardOf(slot, payout, OWNER).buildingdata);
      expect((first as { academy?: unknown }).academy).toEqual(wastelandBunkerAcademy(slot.ring));
      for (const bunker of bunkersOf(first.buildingdata)) expect(Object.keys(bunker.m ?? {}).length).toBeGreaterThan(0);
    }
  });
});

describe("in a Wasteland attack", () => {
  test("the bunker defenders come out and fight at the ring's levels and lab ranks", () => {
    // Yard 39, the Keep of arm 3: four Monster Bunkers.
    const slot = WASTELAND_SLOTS[38]!;
    const payout = ringPayout(null, slot.ring);
    const { yard, krampus } = servedWastelandYard(slot, wastelandYardOf(slot, payout, OWNER), undefined);
    expect(bunkersOf(yard.buildingdata).length).toBeGreaterThan(0);
    const forces = defenderForcesOf({ buildingdata: yard.buildingdata, academy: (yard as { academy?: unknown }).academy, champion: [] });
    expect(Object.keys(forces.bunkers).length).toBe(bunkersOf(yard.buildingdata).length);
    for (const [id, level] of Object.entries(forces.defenderLevels)) expect(level).toBe(wastelandBunkerAcademy(3)[id]!.level);
    for (const [id, rank] of Object.entries(forces.defenderRanks ?? {})) expect(rank).toBe(wastelandBunkerAcademy(3)[id]!.powerup!);

    const corners = [[-700, -700], [700, -700], [700, 700], [-700, 700]] as const;
    const events = corners.map(([x, y], index) => ({ kind: "fling" as const, t: 40 + index * 4, x, y, r: 100, monsters: { C12: 60 } }));
    const outcome = replayAbandonedAttack({
      defender: { type: "tribe", kind: "tribe", buildingdata: yard.buildingdata as never, buildinghealthdata: {}, resources: yard.resources as never },
      attacker: { academy: { C12: { level: 6 } }, champion: [], siege: null },
      log: { v: 1, seed: 11, events },
      tick: 420 * 80,
      declareWar: false,
      left: false,
      playerLevel: 60,
      frostmaw: true,
      fightOn: true,
      defence: { bunkers: forces.bunkers, defenderLevels: forces.defenderLevels, defenderRanks: forces.defenderRanks, defenderChampions: [krampus] },
    });
    const lost = Object.values(outcome.bunkerLosses).reduce((sum, losses) => sum + Object.values(losses).reduce((a, b) => a + b, 0), 0);
    expect(lost).toBeGreaterThan(0);
  }, 120_000);
});
