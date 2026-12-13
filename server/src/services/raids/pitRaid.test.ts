import { describe, expect, test } from "bun:test";

import { PIT_RAID_BEARING, PIT_RAID_LEVEL, PIT_RAID_WAVES } from "../../config/PitConfig.js";
import { bucketCost } from "../../game-rules/combat/index.js";
import { INFERNO_RAID_TRIBE } from "./infernoRaid.js";
import { dropTicks } from "./raidDrops.js";
import { isPitRaidPlan, pitRaidArmy, pitRaidEvents, pitRaidWon, planPitRaid } from "./pitRaid.js";

/** Moloch's pit raid's plan (beta 12, `pitRaid.ts`). */

describe("the pit raid's army", () => {
  test("is the same for every yard and seed: three waves, 320 space at level 2", () => {
    const army = pitRaidArmy();
    expect(army).toEqual({ IC1: 6, IC2: 5, IC3: 3, IC4: 1, IC7: 1 });
    const levels = Object.fromEntries(Object.keys(army).map((id) => [id, PIT_RAID_LEVEL]));
    expect(bucketCost(army, levels)).toBe(320);
    expect(planPitRaid(1, 30).army).toEqual(planPitRaid(99, 3).army);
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
