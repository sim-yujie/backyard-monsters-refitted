import { afterEach, describe, expect, test } from "bun:test";
import { wastelandYardOf } from "../../services/wasteland/wastelandLayouts.js";
import { ringPayout } from "../../services/wasteland/wastelandLoot.js";
import { servedWastelandYard } from "../../services/wasteland/wastelandServe.js";
import { ringSize, WASTELAND_SLOTS } from "./wastelandMap.js";
import { drawnPoolIndex, drawOrder, setYardPoolForTests, yardPool, type PoolYard } from "./wastelandYardPools.js";
import { ignoreShippedWastelandYards } from "./wastelandYards.js";

/** Owner, 11 Dec 2026: Drift, Gate and Hollow random per player, fixed per player, no repeats, different mixes. */

afterEach(() => {
  for (const ring of [0, 1, 2]) setYardPoolForTests(ring, undefined);
  ignoreShippedWastelandYards(false);
});

const ringDraw = (owner: number, ring: number): (number | null)[] =>
  WASTELAND_SLOTS.filter((slot) => slot.ring === ring).map((slot) => drawnPoolIndex(owner, slot));

describe("the per-player draw", () => {
  test("the shipped pools are big enough for their rings", () => {
    expect(yardPool(0).length).toBeGreaterThanOrEqual(ringSize(0));
    expect(yardPool(1).length).toBeGreaterThanOrEqual(ringSize(1));
    expect(yardPool(2).length).toBeGreaterThanOrEqual(ringSize(2));
    expect(yardPool(3)).toEqual([]);
    expect(yardPool(4)).toEqual([]);
  });

  test("is the same every time for one player", () => {
    for (const owner of [1, 2503, 99_999]) {
      for (const ring of [0, 1, 2]) expect(ringDraw(owner, ring)).toEqual(ringDraw(owner, ring));
    }
  });

  test("never deals one yard twice on one map", () => {
    for (let owner = 1; owner <= 300; owner++) {
      for (const ring of [0, 1, 2]) {
        const drawn = ringDraw(owner, ring);
        expect(new Set(drawn).size).toBe(drawn.length);
        for (const index of drawn) expect(index).not.toBeNull();
      }
    }
  });

  test("gives different players different mixes", () => {
    const mixes = new Set<string>();
    for (let owner = 1; owner <= 300; owner++) mixes.add(JSON.stringify([0, 1, 2].map((ring) => ringDraw(owner, ring))));
    expect(mixes.size).toBe(300);
    // And spreads the pool: every Drift yard is dealt to someone among 300 players.
    const dealt = new Set<number>();
    for (let owner = 1; owner <= 300; owner++) for (const index of ringDraw(owner, 0)) dealt.add(index!);
    expect(dealt.size).toBe(yardPool(0).length);
  });

  test("a pool smaller than its ring goes round again rather than failing", () => {
    expect(drawOrder(7, 0, 4, 6)).toHaveLength(6);
    expect(new Set(drawOrder(7, 0, 4, 6).slice(0, 4)).size).toBe(4);
    expect(drawOrder(7, 0, 0, 6)).toEqual([]);
  });
});

describe("serving per player", () => {
  test("each player fights the yard they are dealt; the same player always the same yard", () => {
    const slot = WASTELAND_SLOTS[0]!;
    const payout = ringPayout(null, slot.ring);
    const one = wastelandYardOf(slot, payout, 11);
    const again = wastelandYardOf(slot, payout, 11);
    expect(again.buildingdata).toEqual(one.buildingdata);
    const others = [12, 13, 14, 15].map((owner) => JSON.stringify(wastelandYardOf(slot, payout, owner).buildingdata));
    expect(others.some((other) => other !== JSON.stringify(one.buildingdata))).toBe(true);
    expect(one.baseid).toBe(slot.baseid);
  });

  test("the Keeps and the Ice Throne are the same for everyone", () => {
    for (const slot of WASTELAND_SLOTS.filter((one) => one.ring >= 3)) {
      const payout = ringPayout(null, slot.ring);
      expect(wastelandYardOf(slot, payout, 11).buildingdata).toEqual(wastelandYardOf(slot, payout, 12).buildingdata);
    }
  });

  test("damage kept on a dealt yard lands on the same buildings next time", () => {
    const slot = WASTELAND_SLOTS[20]!; // a Gate
    const payout = ringPayout(null, slot.ring);
    const fresh = wastelandYardOf(slot, payout, 42);
    const ids = Object.keys(fresh.buildingdata as object);
    const kept = { health: { [ids[1]!]: 0, [ids[2]!]: 5 }, looted: { r1: 0, r2: 0, r3: 0, r4: 0 }, monsters: { G6: 1234 } };
    const served = servedWastelandYard(slot, wastelandYardOf(slot, payout, 42), kept);
    expect(served.yard.buildingdata).toEqual(fresh.buildingdata);
    expect(served.yard.buildinghealthdata).toEqual(kept.health);
    expect(served.krampusHp).toBe(1234);
    expect(served.krampus.l).toBe(3); // Gate's Krampus
  });

  test("a test pool is dealt from, and without the data files a pooled slot falls back to the placeholder", () => {
    const tiny: PoolYard[] = Array.from({ length: 20 }, (_, i) => ({ th: 6, b: [[14, 6, i * 10, 0], [114, 1, 100, 100], [20, 3, 200, 0]] }));
    setYardPoolForTests(0, tiny);
    const yard = wastelandYardOf(WASTELAND_SLOTS[0]!, ringPayout(null, 0), 5);
    expect(Object.keys(yard.buildingdata as object)).toHaveLength(3);
    setYardPoolForTests(0, undefined);
    ignoreShippedWastelandYards(true);
    expect(yardPool(0)).toEqual([]);
    expect(Object.keys(wastelandYardOf(WASTELAND_SLOTS[0]!, ringPayout(null, 0), 5).buildingdata as object).length).toBeGreaterThan(3);
  });
});
