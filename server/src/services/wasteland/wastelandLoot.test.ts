import { describe, expect, test } from "bun:test";
import { WASTELAND_LOOT_EACH, WASTELAND_LOOT_GOO } from "../../game-data/events/wastelandNumbers.js";
import { WASTELAND_SLOTS, type WastelandSlot } from "../../game-data/events/wastelandMap.js";
import { replayAbandonedAttack } from "../base/combat/abandonedAttack.js";
import { wastelandYardOf } from "./wastelandLayouts.js";
import { flattenTake, poolForPayout, ringPayout, storageOf, wastelandPool } from "./wastelandLoot.js";
import { servedWastelandYard } from "./wastelandServe.js";

/** Whose map: the draw of Drift, Gate and Hollow is per player. */
const OWNER = 2503;

/**
 * The owner's payout per flattened yard (9 Dec 2026, desk wl-loot-r3): what a
 * player BANKS, each of Twigs, Pebbles and Putty, and Goo. Each yard's pool is
 * set from its own storage buildings (`wastelandLoot.ts`); these tests beat
 * real yards flat in the server's replay and check the bank.
 */

const TOWN_HALL = 14;
const SILO = 6;

describe("the payout table", () => {
  test("by ring, as the map sets it: Drift 3M, Gate 5M, Hollow 4M, Keep 6M, the Ice Throne 8M; Goo 40%", () => {
    const byRing = [0, 1, 2, 3, 4].map((ring) => ringPayout(null, ring));
    expect(byRing.map((one) => one.each)).toEqual([3_000_000, 5_000_000, 4_000_000, 6_000_000, 8_000_000]);
    expect(byRing.map((one) => one.goo)).toEqual([1_200_000, 2_000_000, 1_600_000, 2_400_000, 3_200_000]);
    for (let ring = 0; ring < WASTELAND_LOOT_EACH.length; ring++) {
      expect(WASTELAND_LOOT_GOO[ring]).toBe(WASTELAND_LOOT_EACH[ring]! * 0.4);
    }
  });

  test("a run's own numbers win over the defaults", () => {
    expect(ringPayout({ lootEach: [1, 2, 3, 4, 5], lootGoo: [6, 7, 8, 9, 10] }, 3)).toEqual({ each: 4, goo: 9 });
  });
});

describe("the pool a payout needs", () => {
  test("each fall takes its share of what is left: a Town Hall and 4 silos pay about 23.6%, 5 silos 26.6%", () => {
    expect(flattenTake([TOWN_HALL, SILO, SILO, SILO, SILO], 1, 10_000_000) / 10_000_000).toBeCloseTo(1 - 0.9 * 0.96 ** 4, 4);
    expect(flattenTake([TOWN_HALL, SILO, SILO, SILO, SILO, SILO], 1, 10_000_000) / 10_000_000).toBeCloseTo(1 - 0.9 * 0.96 ** 5, 4);
    // Goo's share is halved on every fall.
    expect(flattenTake([TOWN_HALL, SILO, SILO, SILO, SILO], 4, 10_000_000) / 10_000_000).toBeCloseTo(1 - 0.95 * 0.98 ** 4, 3);
  });

  test("the smallest pool that pays the target; more silos need less", () => {
    const four = [TOWN_HALL, SILO, SILO, SILO, SILO];
    const pool = poolForPayout(four, 1, 3_000_000);
    expect(flattenTake(four, 1, pool)).toBeGreaterThanOrEqual(3_000_000);
    expect(flattenTake(four, 1, pool - 1)).toBeLessThan(3_000_000);
    expect(poolForPayout([...four, SILO], 1, 3_000_000)).toBeLessThan(pool);
    expect(poolForPayout(four, 1, 0)).toBe(0);
  });

  test("every one of the 43 yards, as served, pays its ring's target on paper", () => {
    for (const slot of WASTELAND_SLOTS) {
      const payout = ringPayout(null, slot.ring);
      const { yard } = servedWastelandYard(slot, wastelandYardOf(slot, payout, OWNER), undefined);
      const buildings = yard.buildingdata as Record<string, { t: number }>;
      const storage = storageOf(buildings);
      expect(storage.filter((t) => t === TOWN_HALL)).toHaveLength(1);
      const pool = yard.resources as Record<string, number>;
      expect(pool).toMatchObject(wastelandPool(buildings, payout));
      for (const [resource, target] of [[1, payout.each], [2, payout.each], [3, payout.each], [4, payout.goo]] as const) {
        const take = flattenTake(storage, resource, pool[`r${resource}`]!);
        expect(take).toBeGreaterThanOrEqual(target);
        expect(take).toBeLessThan(target * 1.001);
      }
    }
  });
});

/** Beats `slot`'s yard flat in the server's replay: flyers from four corners, the yard's Krampus defending. */
const flatten = (slot: WastelandSlot, owner: number = OWNER) => {
  const payout = ringPayout(null, slot.ring);
  const { yard, krampus } = servedWastelandYard(slot, wastelandYardOf(slot, payout, owner), undefined);
  const corners = [[-700, -700], [700, -700], [700, 700], [-700, 700]] as const;
  const events = corners.map(([x, y], index) => ({ kind: "fling" as const, t: 40 + index * 4, x, y, r: 100, monsters: { C14: 400 } }));
  const outcome = replayAbandonedAttack({
    defender: {
      type: "tribe",
      kind: "tribe",
      buildingdata: yard.buildingdata as never,
      buildinghealthdata: {},
      resources: yard.resources as never,
    },
    attacker: { academy: { C14: { level: 6 } }, champion: [], siege: null },
    log: { v: 1, seed: 11, events },
    tick: 420 * 80,
    declareWar: false,
    left: false,
    playerLevel: 60,
    frostmaw: true,
    fightOn: true,
    defence: { bunkers: {}, defenderLevels: {}, defenderChampions: [krampus] },
  });
  const buildings = yard.buildingdata as Record<string, { t: number }>;
  const storage = Object.keys(buildings).filter((id) => [TOWN_HALL, SILO].includes(buildings[id]!.t));
  return { payout, outcome, storage, silos: storage.length - 1 };
};

/** Within 5% (owner's tolerance in the brief): the replay's actual credit, hits and falls together. */
const within = (credited: number, target: number) => {
  expect(credited).toBeGreaterThan(target * 0.95);
  expect(credited).toBeLessThan(target * 1.05);
};

describe("a yard beaten flat in the replay banks its ring's payout", () => {
  const cases: [string, number][] = [
    ["a Drift yard (yard 1)", 1],
    ["a Gate yard (yard 19)", 19],
    ["a Hollow yard (yard 25)", 25],
    ["a Keep (yard 37)", 37],
    ["the Ice Throne, his Krampus defending (yard 43)", 43],
  ];
  for (const [name, n] of cases) {
    test(name, () => {
      const slot = WASTELAND_SLOTS[n - 1]!;
      const { payout, outcome, storage } = flatten(slot);
      // Every storage building fell (all a flatten pays from: a yard file's harvesters hold nothing).
      for (const id of storage) expect(outcome.buildinghealthdata[id]).toBe(0);
      expect(outcome.damage).toBeGreaterThanOrEqual(99);
      within(outcome.attackloot.r1, payout.each);
      within(outcome.attackloot.r2, payout.each);
      within(outcome.attackloot.r3, payout.each);
      within(outcome.attackloot.r4, payout.goo);
    }, 120_000);
  }

  test("Hollow yards with 5 and 6 silos pay the same", () => {
    const silosOf = (slot: WastelandSlot, owner: number) =>
      Object.values(wastelandYardOf(slot, ringPayout(null, slot.ring), owner).buildingdata as Record<string, { t: number }>).filter(
        (one) => one.t === SILO,
      ).length;
    const hollow = WASTELAND_SLOTS.filter((slot) => slot.ring === 2);
    const first = hollow[0]!;
    const fewer = silosOf(first, OWNER);
    const other = hollow.find((slot) => silosOf(slot, OWNER) !== fewer)!;
    const a = flatten(first);
    const b = flatten(other);
    expect(a.silos).not.toBe(b.silos);
    expect(Math.abs(a.outcome.attackloot.r1 - b.outcome.attackloot.r1)).toBeLessThan(0.02 * a.payout.each);
  }, 120_000);
});
