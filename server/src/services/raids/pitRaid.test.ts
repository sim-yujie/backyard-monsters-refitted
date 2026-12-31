import { describe, expect, test } from "bun:test";

import { PIT_RAID_BEARING, PIT_RAID_LEVEL, PIT_RAID_SPACE, PIT_RAID_UNDER_HALL, PIT_RAID_WAVES } from "../../config/PitConfig.js";
import { INFERNO_COSTS } from "../../game-data/buildingCosts.js";
import { HOUSING_BUNKER_BUILDING_TYPE, HOUSING_BUNKER_CAPACITY } from "../monsters/transferRules.js";
import { bucketCost } from "../../game-rules/combat/index.js";
import { INFERNO_RAID_TRIBE } from "./infernoRaid.js";
import { dropTicks } from "./raidDrops.js";
import { isPitRaidPlan, pitRaidArmy, pitRaidEvents, pitRaidWon, planPitRaid } from "./pitRaid.js";

/** The Cinder Pit raid's plan (beta 12, `pitRaid.ts`). */

describe("the pit raid's army", () => {
  test("is the same for every yard and seed: three waves, 520 space at level 2", () => {
    const army = pitRaidArmy();
    expect(army).toEqual({ IC1: 9, IC2: 7, IC3: 4, IC4: 2, IC7: 2 });
    expect(PIT_RAID_WAVES).toHaveLength(3);
    const levels = Object.fromEntries(Object.keys(army).map((id) => [id, PIT_RAID_LEVEL]));
    expect(bucketCost(army, levels)).toBe(520);
    expect(bucketCost(army, levels)).toBe(PIT_RAID_SPACE);
    expect(planPitRaid(1, 30).army).toEqual(planPitRaid(99, 3).army);
  });

  test("is as big as the Inferno housing at Under Hall 3: its Compounds at the top level UH3 allows", () => {
    const compound = INFERNO_COSTS[HOUSING_BUNKER_BUILDING_TYPE]!;
    const count = compound.quantity[PIT_RAID_UNDER_HALL]!;
    // The levels whose step needs no Under Hall above 3.
    let level = 0;
    for (const step of compound.costs) {
      if (step[5].some(([type, , hall]) => type === 14 && hall > PIT_RAID_UNDER_HALL)) break;
      level++;
    }
    expect([count, level]).toEqual([1, 3]);
    expect(count * HOUSING_BUNKER_CAPACITY[level - 1]!).toBe(PIT_RAID_SPACE);
  });

  test("lands each wave from the north at its time, at level 2, and sends the rest home after", () => {
    const events = pitRaidEvents();
    const waves = events.filter((event) => Object.keys(event.monsters).length > 0);
    const times = [...new Set(waves.map((event) => event.t))];
    expect(times).toEqual(PIT_RAID_WAVES.map((wave) => dropTicks(wave.at)));
    for (const event of waves) {
      expect(event.level).toBe(PIT_RAID_LEVEL);
      // North: the top of the Yard Planner, yard -y, on the middle of that edge.
      expect(Math.abs(event.x)).toBeLessThan(Math.abs(event.y) / 4);
      expect(event.y).toBeLessThan(0);
    }
    const sent: Record<string, number> = {};
    for (const event of waves) for (const [id, count] of Object.entries(event.monsters)) sent[id] = (sent[id] ?? 0) + count;
    expect(sent).toEqual(pitRaidArmy() as Record<string, number>);
    expect(events.at(-1)!.t).toBeGreaterThan(times.at(-1)!);
    expect(Object.keys(events.at(-1)!.monsters)).toHaveLength(0);
  });

  test("its plan is an Inferno raid's, marked pit", () => {
    const plan = planPitRaid(42, 18);
    expect(plan).toMatchObject({ tribe: INFERNO_RAID_TRIBE, inferno: true, pit: true, bearing: PIT_RAID_BEARING, sides: [PIT_RAID_BEARING] });
    expect(plan.log.seed).toBe(42);
    expect(isPitRaidPlan(plan)).toBe(true);
    expect(isPitRaidPlan({ inferno: true })).toBe(false);
    expect(isPitRaidPlan(null)).toBe(false);
  });

  test("is won with 90% of the yard standing", () => {
    expect(pitRaidWon(0.9)).toBe(true);
    expect(pitRaidWon(1)).toBe(true);
    expect(pitRaidWon(0.899)).toBe(false);
  });
});
