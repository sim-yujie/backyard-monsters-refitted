import { describe, expect, test } from "bun:test";

import { WASTELAND_SLOTS, wastelandSlotOf } from "../../game-data/events/wastelandMap.js";
import { catalogueEntry } from "../../game-data/events/eventCatalogue.js";
import type { FrostWindow } from "../events/eventSchedule/scheduleGame.js";
import type { FrostChainRecord } from "../raids/frostChain.js";
import { NO_WASTELAND } from "./wasteland.js";
import { isKnownLayout, wastelandLayoutFor, wastelandSlotLayout, wastelandYardOf } from "./wastelandLayouts.js";
import { ringPayout, wastelandPool } from "./wastelandLoot.js";
import { frostTowersOf } from "../../game-data/events/wastelandArms.js";
import { WASTELAND_CLEAR_PRIZES } from "../../game-data/events/wastelandNumbers.js";
import { wastelandPrizeKey } from "./wastelandFight.js";

const RUN_START_FOR_KEY = 1_797_609_600;
import { wastelandView } from "./wastelandView.js";

/** Whose map: the draw of Drift, Gate and Hollow is per player. */
const OWNER = 2503;

const DAY = 86_400;
const START = 1_797_609_600;
const RUN: FrostWindow = {
  startsAt: START,
  endsAt: START + 14 * DAY,
  chance: 50,
  gapHours: 23,
  ringDays: [5, 6, 7, 8, 9],
  lootEach: [3_000_000, 4_000_000, 5_000_000, 6_000_000, 8_000_000], lootGoo: [1_200_000, 1_600_000, 2_000_000, 2_400_000, 3_200_000],
  helperShiny: 5,
  helpsPerDay: 5,
  helperMinDamage: 20,
};
const DONE: FrostChainRecord = { runStart: START, step: 5, lastAt: START, riftOpenAt: START, prizeAt: null };

describe("the clear prizes (owner, 11 Dec 2026)", () => {
  test("Drift 10 and Gate 15 Glimmers; Hollow 1, Keep 3 and the Ice Throne 10 Shiny: 270 Glimmers and 40 Shiny a map", () => {
    expect(WASTELAND_CLEAR_PRIZES).toEqual([
      { glimmers: 10, shiny: 0 },
      { glimmers: 15, shiny: 0 },
      { glimmers: 0, shiny: 1 },
      { glimmers: 0, shiny: 3 },
      { glimmers: 0, shiny: 10 },
    ]);
    const map = WASTELAND_SLOTS.map((slot) => WASTELAND_CLEAR_PRIZES[slot.ring]!);
    expect(map.reduce((sum, one) => sum + one.glimmers, 0)).toBe(270);
    expect(map.reduce((sum, one) => sum + one.shiny, 0)).toBe(40);
    expect(wastelandPrizeKey(RUN_START_FOR_KEY, "301")).toBe(`wasteland:${RUN_START_FOR_KEY}:301`);
  });
});

describe("layouts and loot", () => {
  test("every slot's layout: Keeps and the Throne their own saved yard, Drift, Gate and Hollow the one each player is dealt", () => {
    for (const slot of WASTELAND_SLOTS) {
      expect(slot.layoutId).toBe(slot.ring <= 2 ? `pool:${slot.ring}` : `frost:${slot.index + 1}`);
      expect(isKnownLayout(slot.layoutId)).toBe(true);
      const buildings = Object.values(wastelandSlotLayout(slot, OWNER).buildingdata ?? {}) as { t: number }[];
      expect(buildings.length).toBeGreaterThan(40);
      expect(buildings.filter((one) => one.t === 14)).toHaveLength(1);
      expect(buildings.filter((one) => one.t === 114)).toHaveLength(1);
      // A few small live TH6 yards have no walls; every fixed yard has Rime Walls.
      if (slot.ring > 2) expect(buildings.some((one) => one.t === 165)).toBe(true);
      // Only its arm's two frost towers (`wastelandArms.ts`); the throne all five.
      const towers = new Set(buildings.map((one) => one.t).filter((t) => t >= 160 && t <= 164));
      for (const t of towers) expect(frostTowersOf(slot)).toContain(t);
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
    const yard = wastelandYardOf(throne, payout, OWNER);
    expect(yard.baseid).toBe("343");
    const resources = yard.resources as Record<string, number>;
    expect(resources).toMatchObject(wastelandPool(yard.buildingdata as Record<string, { t?: unknown }>, payout));
    // A pool far bigger than what a flatten pays: only part of it is taken.
    expect(resources.r1).toBeGreaterThan(payout.each * 3);
    expect(resources.r1max).toBeGreaterThanOrEqual(resources.r1!);
    (yard.buildingdata as Record<string, unknown>)["0"] = null;
    expect((wastelandYardOf(throne, payout, OWNER).buildingdata as Record<string, unknown>)["0"]).not.toBeNull();
  });
});

describe("the dashboard", () => {
  test("the Frostmaw run's Wasteland numbers have defaults within their limits", () => {
    const entry = catalogueEntry("frostmaw");
    for (const key of ["ringDays", "lootEach", "lootGoo", "helperShiny", "helpsPerDay", "helperMinDamage"]) {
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
