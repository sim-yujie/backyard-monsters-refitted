import { describe, expect, test } from "bun:test";

import { WASTELAND_SLOTS, wastelandSlotOf } from "../../game-data/events/wastelandMap.js";
import { catalogueEntry } from "../../game-data/events/eventCatalogue.js";
import type { FrostWindow } from "../events/eventSchedule/scheduleGame.js";
import type { FrostChainRecord } from "../raids/frostChain.js";
import { NO_WASTELAND } from "./wasteland.js";
import { isKnownLayout, wastelandLayoutFor, wastelandYardOf } from "./wastelandLayouts.js";
import { ringPayout, wastelandPool } from "./wastelandLoot.js";
import { frostTowersOf } from "../../game-data/events/wastelandArms.js";
import { wastelandView } from "./wastelandView.js";

const DAY = 86_400;
const START = 1_797_609_600;
const RUN: FrostWindow = {
  startsAt: START,
  endsAt: START + 14 * DAY,
  chance: 50,
  gapHours: 23,
  ringDays: [5, 6, 7, 8, 9],
  lootEach: [3_000_000, 5_000_000, 4_000_000, 6_000_000, 8_000_000], lootGoo: [1_200_000, 2_000_000, 1_600_000, 2_400_000, 3_200_000],
  helperShiny: 5,
  helpsPerDay: 5,
};
const DONE: FrostChainRecord = { runStart: START, step: 5, lastAt: START, riftOpenAt: START, prizeAt: null };

describe("layouts and loot", () => {
  test("every slot's layout is its own saved Wasteland yard, with one Town Hall and Frostmaw's defences", () => {
    for (const slot of WASTELAND_SLOTS) {
      expect(slot.layoutId).toBe(`frost:${slot.index + 1}`);
      expect(isKnownLayout(slot.layoutId)).toBe(true);
      const buildings = Object.values(wastelandLayoutFor(slot.layoutId).buildingdata ?? {}) as { t: number }[];
      expect(buildings.length).toBeGreaterThan(100);
      expect(buildings.filter((one) => one.t === 14)).toHaveLength(1);
      for (const frost of [165, 166]) expect(buildings.some((one) => one.t === frost)).toBe(true);
      // Its arm's frost tower and no other (`wastelandArms.ts`); the throne all five.
      const towers = new Set(buildings.map((one) => one.t).filter((t) => t >= 160 && t <= 164));
      expect([...towers].sort()).toEqual([...frostTowersOf(slot)].sort());
    }
  });

  test("an unknown layout id falls back to the Abunakki level 43 camp", () => {
    expect(isKnownLayout("frost:99")).toBe(false);
    expect(wastelandLayoutFor("frost:99").buildingdata).toEqual(wastelandLayoutFor("mr2:abunaki:43").buildingdata);
  });

  test("a served yard carries its own base id and a pool set for its ring's payout, never shared between calls", () => {
    const throne = wastelandSlotOf("343")!;
    const payout = ringPayout(null, throne.ring);
    expect(payout).toEqual({ each: 8_000_000, goo: 3_200_000 });
    const yard = wastelandYardOf(throne, payout);
    expect(yard.baseid).toBe("343");
    const resources = yard.resources as Record<string, number>;
    expect(resources).toMatchObject(wastelandPool(yard.buildingdata as Record<string, { t?: unknown }>, payout));
    // A pool far bigger than what a flatten pays: only part of it is taken.
    expect(resources.r1).toBeGreaterThan(payout.each * 3);
    expect(resources.r1max).toBeGreaterThanOrEqual(resources.r1!);
    (yard.buildingdata as Record<string, unknown>)["0"] = null;
    expect((wastelandYardOf(throne, payout).buildingdata as Record<string, unknown>)["0"]).not.toBeNull();
  });
});

describe("the dashboard", () => {
  test("the Frostmaw run's Wasteland numbers have defaults within their limits", () => {
    const entry = catalogueEntry("frostmaw");
    for (const key of ["ringDays", "lootEach", "lootGoo", "helperShiny", "helpsPerDay"]) {
      const field = entry.numbers.find((one) => one.key === key)!;
      expect(field).toBeDefined();
      const value = entry.defaults[key]!;
      const values = Array.isArray(value) ? value : [value];
      if (field.parts) expect(values).toHaveLength(field.parts.length);
      for (const one of values) {
        expect(one).toBeGreaterThanOrEqual(field.min);
        expect(one).toBeLessThanOrEqual(field.max);
      }
    }
  });
});

describe("the map screen's answer", () => {
  const now = START + 4 * DAY + 60;
  test("lists 43 yards with their status, and the rings' opening times", () => {
    const view = wastelandView({ window: RUN, now, chain: DONE, record: { ...NO_WASTELAND, runStart: START }, owner: null, friendCalls: [] });
    expect(view.on).toBe(true);
    expect(view.riftOpen).toBe(true);
    expect(view.yards).toHaveLength(43);
    expect(view.yards.filter((yard) => yard.status === "open")).toHaveLength(18);
    expect(view.yards.filter((yard) => yard.status === "waiting")).toHaveLength(25);
    expect(view.rings.map((ring) => ring.opensAt)).toEqual([4, 5, 6, 7, 8].map((day) => START + day * DAY));
    expect(view.yards.find((yard) => yard.baseid === "319")!.fedBy).toEqual(["301", "302", "303"]);
    expect(view.throne).toEqual({ cleared: false, claimed: false, claimable: false });
  });

  test("shows a kept yard's damage", () => {
    const record = { ...NO_WASTELAND, runStart: START, yards: { "305": { health: {}, looted: { r1: 0, r2: 0, r3: 0, r4: 0 }, damage: 42 } } };
    const view = wastelandView({ window: RUN, now, chain: DONE, record, owner: null, friendCalls: [] });
    expect(view.yards.find((yard) => yard.baseid === "305")!.damage).toBe(42);
  });

  test("after the run: closed, no yards", () => {
    const view = wastelandView({ window: RUN, now: RUN.endsAt, chain: DONE, record: NO_WASTELAND, owner: null, friendCalls: [] });
    expect(view).toMatchObject({ on: false, riftOpen: false, yards: [], rings: [] });
  });
});
