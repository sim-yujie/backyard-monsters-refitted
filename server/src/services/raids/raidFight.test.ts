import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { BUILDING_HP } from "../../game-rules/combat/combatStatsData.js";
import { replayRaid } from "../../game-rules/combat/replay.js";
import type { CombatBuildingDataMap, RaidEvent, ResourceAmounts } from "../../game-rules/combat/types.js";
import { RAID_AFTER_LAST_WAVE_SECONDS, RAID_MAX_SECONDS, RAID_QUIET_SECONDS, ticks } from "../../game-rules/combat/stats.js";
import { raidSpawnsUntilOf } from "../../game-rules/combat/replay.js";
import { WAVE_WIN_HEALTH, planWave, waveBeaten } from "../events/waves/wavePlan.js";
import { waveEventByKey } from "../events/waves/waveEvents.js";
import { fightRaid, fightSecondsOf, raidRanks } from "./raidFight.js";
import { planRaid } from "./raidPlan.js";
import { TROJAN_LAST_SPAWN_TICK, trojanArmy, trojanDoorPoint } from "./trojanArmy.js";

/**
 * The raid's fight on the server (#226 WP3): the same battle `replayRaid`
 * fights, plus the split of what was stolen between the bank and each
 * harvester's unbanked amount, and the yard's health share.
 */

const SANDBOX = JSON.parse(
  readFileSync(fileURLToPath(new URL("../../../../web/test/fixtures/baseload-sandbox-yard.json", import.meta.url)), "utf8"),
) as { buildingdata: CombatBuildingDataMap; resources: Partial<ResourceAmounts> };

/** The sandbox with every harvester holding something unbanked, so raiders can drain them. */
const BUILDINGDATA: CombatBuildingDataMap = Object.fromEntries(
  Object.entries(SANDBOX.buildingdata).map(([key, building]) => [
    key,
    [1, 2, 3, 4].includes(Number(building.t)) ? { ...building, st: 4000 } : building,
  ]),
);

const fightFor = (seed: number) => {
  const plan = planRaid({ buildingdata: BUILDINGDATA, resources: SANDBOX.resources, level: 20, preference: 1, seed });
  if (!plan) throw new Error("the sandbox yard always has a raid");
  const input = { buildingdata: BUILDINGDATA, resources: SANDBOX.resources, log: plan.log };
  return { plan, input, outcome: fightRaid(input) };
};

/** The Black Spurtz Cannon, two of which stand in the sandbox. */
const BLACK_SPURTZ = 137;

const SEEDS = [1, 2, 3, 4];
const fights = SEEDS.map(fightFor);

describe("fightRaid", () => {
  test("fights the very battle replayRaid fights", () => {
    for (const { input, outcome } of fights) {
      const replayed = replayRaid(input);
      expect(outcome.digest).toBe(replayed.digest);
      expect(outcome.ticks).toBe(replayed.ticks);
      expect(outcome.health).toEqual(replayed.health);
      expect(outcome.defenderLoss).toEqual(replayed.defenderLoss);
      expect(outcome.damage).toBe(replayed.damage);
      expect([...outcome.firedTraps]).toEqual([...replayed.firedTraps]);
    }
  });

  test("what was stolen is the bank's part and the harvesters' together", () => {
    for (const { outcome } of fights) {
      const fromHarvesters: Record<string, number> = { r1: 0, r2: 0, r3: 0, r4: 0 };
      for (const [id, gave] of Object.entries(outcome.harvesterLoss)) {
        const type = Number(BUILDINGDATA[id]?.t);
        fromHarvesters[`r${type}`]! += gave;
        expect(gave).toBeGreaterThan(0);
        expect(gave).toBeLessThanOrEqual(4000);
      }
      for (const key of ["r1", "r2", "r3", "r4"] as const) {
        expect(outcome.bankLoss[key] + fromHarvesters[key]!).toBe(outcome.defenderLoss[key]);
      }
    }
    expect(fights.some(({ outcome }) => Object.keys(outcome.harvesterLoss).length > 0)).toBe(true);
  });

  test("the health share is what the attack's damage percentage leaves, in 0..1", () => {
    for (const { outcome } of fights) {
      expect(outcome.healthShare).toBeCloseTo(1 - outcome.damage / 100, 12);
      expect(outcome.healthShare).toBeGreaterThanOrEqual(0);
      expect(outcome.healthShare).toBeLessThanOrEqual(1);
    }
    const untouched = fightRaid({ ...fights[0]!.input, log: { v: 1, seed: 1, events: [] } });
    expect(untouched.healthShare).toBe(1);
    expect(untouched.harvesterLoss).toEqual({});
  });

  test("a yard left holding exactly 90% has a share of exactly 0.9, a good defence (B10-09)", () => {
    // The sandbox without one 500 hp harvester: its counted health is
    // 3,043,350, and a tenth of it gone off the Town Hall leaves exactly 90%,
    // which `1 - damage / 100` read as 0.8999999999999999. Its two Black
    // Spurtz Cannons count at Flash's level 1 health (16,500), pinned here:
    // since beta 10 each has one level at a fixed strength (owner, 30 Nov
    // 2026), which would move the total off the case this test guards.
    const table = BUILDING_HP as Record<number, readonly number[]>;
    const saved = table[BLACK_SPURTZ];
    table[BLACK_SPURTZ] = [16_500];
    try {
      const { "1": _dropped, ...buildingdata } = BUILDINGDATA;
      const hall = Object.values(buildingdata).find((building) => Number(building.t) === 14)!;
      const untouched = fightRaid({ buildingdata, resources: SANDBOX.resources, log: { v: 1, seed: 1, events: [] } });
      expect(untouched.healthShare).toBe(1);

      const held = fightRaid({
        buildingdata,
        buildinghealthdata: { [String(hall.id)]: 600_000 - 304_335 },
        resources: SANDBOX.resources,
        log: { v: 1, seed: 1, events: [] },
      });
      expect(held.damage).toBeCloseTo(10, 9);
      // The landing's good-defence line (`GOOD_DEFENCE_SHARE`, 0.9) is met.
      expect(held.healthShare).toBe(0.9);
    } finally {
      if (saved) table[BLACK_SPURTZ] = saved;
    }
  });

  test("the fight's length is its ticks at 80 a second", () => {
    expect(fightSecondsOf({ ticks: 800 })).toBe(10);
    for (const { outcome } of fights) expect(fightSecondsOf(outcome)).toBeLessThanOrEqual(600);
  });
});

/** Beta 10: wild champions and groups landing over time. */
describe("fightRaid: beta 10 raids", () => {
  const champion = (t: number, l = 3) => ({
    kind: "raid" as const,
    t: 0,
    x: 900,
    y: 0,
    r: 50,
    monsters: {},
    champion: { t, l, pl: 1, leave: 120 * 80 },
  });

  test("each wild champion lands, fights and leaves when its time is up, not at the cap", () => {
    for (const t of [1, 2, 3, 4]) {
      const input = { buildingdata: BUILDINGDATA, resources: SANDBOX.resources, log: { v: 1 as const, seed: 9, events: [champion(t)] } };
      const outcome = fightRaid(input);
      expect(outcome.creepsFlung).toBe(1);
      // It hurt the yard.
      expect(outcome.healthShare).toBeLessThan(1);
      // Over by the time it leaves (120 s), or sooner when it fell.
      expect(fightSecondsOf(outcome)).toBeLessThanOrEqual(120.1);
      const replayed = replayRaid(input);
      expect(outcome.digest).toBe(replayed.digest);
      expect(outcome.ticks).toBe(replayed.ticks);
    }
  }, 60_000);

  test("the yard's caged champion fights a wild one", () => {
    const events = [champion(1, 1)];
    const alone = fightRaid({ buildingdata: BUILDINGDATA, resources: SANDBOX.resources, log: { v: 1, seed: 9, events } });
    const guarded = fightRaid({
      buildingdata: BUILDINGDATA,
      resources: SANDBOX.resources,
      log: { v: 1, seed: 9, events },
      defence: { bunkers: {}, defenderLevels: {}, defenderChampions: [{ t: 4, l: 6, hp: 1_000_000, pl: 3 }] },
    });
    expect(guarded.defenderChampions).toHaveLength(1);
    // The caged Korath took hits from the wild Gorgo, so the fight went otherwise.
    expect(guarded.digest).not.toBe(alone.digest);
    expect(guarded.defenderChampions[0]!.hp).toBeLessThan(1_000_000);
  });

  test("a raid does not end between groups: the later one still lands", () => {
    // One Pokey now, which the towers kill; another group 30 s later.
    const events: RaidEvent[] = [
      { kind: "raid" as const, t: 0, x: 900, y: 0, r: 20, monsters: { C1: 1 } },
      { kind: "raid" as const, t: 2400, x: -900, y: 0, r: 20, monsters: { C2: 3 } },
    ];
    const input = { buildingdata: BUILDINGDATA, resources: SANDBOX.resources, log: { v: 1 as const, seed: 3, events } };
    const outcome = fightRaid(input);
    expect(outcome.creepsFlung).toBe(4);
    expect(outcome.ticks).toBeGreaterThan(2400);
    const replayed = replayRaid(input);
    expect(outcome.digest).toBe(replayed.digest);
    expect(outcome.ticks).toBe(replayed.ticks);
  });

  test("the retreat wave sends every raider home and ends the raid then", () => {
    const events: RaidEvent[] = [
      { kind: "raid", t: 0, x: 900, y: 0, r: 60, monsters: { C10: 40 } },
      { kind: "raid", t: 800, x: 0, y: 0, r: 0, monsters: {}, retreat: true },
    ];
    const input = { buildingdata: BUILDINGDATA, resources: SANDBOX.resources, log: { v: 1 as const, seed: 4, events } };
    const outcome = fightRaid(input);
    expect(outcome.creepsFlung).toBe(40);
    expect(outcome.creepsKilled).toBeLessThan(40);
    expect(outcome.ticks).toBeGreaterThanOrEqual(800);
    expect(outcome.ticks).toBeLessThanOrEqual(802);
    expect(outcome.digest).toBe(replayRaid(input).digest);
  });

  test("a top-threat raid fights the same on the server as in its replay", () => {
    for (const seed of [1, 2]) {
      const plan = planRaid({ buildingdata: BUILDINGDATA, resources: SANDBOX.resources, level: 30, preference: 0, seed, threat: 12 });
      if (!plan) throw new Error("the sandbox yard always has a raid");
      const input = { buildingdata: BUILDINGDATA, resources: SANDBOX.resources, log: plan.log };
      const outcome = fightRaid(input);
      const flung = Object.values(plan.army).reduce((a, b) => a + b, 0) + (plan.champion ? 1 : 0);
      expect(outcome.creepsFlung).toBe(flung);
      expect(outcome.digest).toBe(replayRaid(input).digest);
    }
    // Two 400-raider fights, each twice: a few seconds on a CI runner.
  }, 60_000);
});

/**
 * The raid timer (owner's pick A, desk raidtimer1, 20 Dec 2026; engine
 * fidelity note 17) on every raid fought on the player's own yard: a wild
 * raid (one wave or timed groups), a wave event's wave, the Trojan Horse's
 * army, a frost raid and Moloch's raid on the Inferno yard all go through
 * `fightRaid`, so all end at the latest 3 minutes after their last wave.
 */
describe("fightRaid: the raid timer", () => {
  /** Town Halls (94,000 health each at level 5) with nothing to defend them: raiders chew for minutes. */
  const HALLS: CombatBuildingDataMap = {
    "1": { id: 1, t: 14, l: 5, X: 0, Y: 0 },
    "2": { id: 2, t: 14, l: 5, X: 200, Y: 0 },
    "3": { id: 3, t: 14, l: 5, X: -200, Y: 0 },
    "4": { id: 4, t: 14, l: 5, X: 0, Y: 200 },
    "5": { id: 5, t: 14, l: 5, X: 0, Y: -200 },
  };
  const CAP = ticks(RAID_AFTER_LAST_WAVE_SECONDS);
  const fight = (events: readonly RaidEvent[], extra: Partial<Parameters<typeof fightRaid>[0]> = {}) => {
    const input = { buildingdata: HALLS, resources: {}, log: { v: 1 as const, seed: 5, events: [...events] }, ...extra };
    const outcome = fightRaid(input);
    // The client plays the same fight back to the same tick.
    expect(outcome.ticks).toBe(replayRaid({ ...input, raidSpawnsUntil: input.raidSpawnsUntil }).ticks);
    return outcome;
  };
  const chewer = (t = 0, x = 300): RaidEvent => ({ kind: "raid", t, x, y: 0, r: 20, monsters: { C3: 1 } });

  test("a wild raid's leftover still chewing ends 3 minutes after its wave, its raider leaving", () => {
    const outcome = fight([chewer()]);
    expect(outcome.ticks).toBe(CAP);
    expect(outcome.raidersLeft).toBe(1);
    expect(outcome.healthShare).toBeLessThan(1);
  });

  test("a raid that lands in timed groups counts from its last group", () => {
    const outcome = fight([chewer(0), chewer(ticks(30), -300)]);
    expect(outcome.ticks).toBe(ticks(30) + CAP);
    expect(outcome.raidersLeft).toBe(2);
  });

  test("a raid that is over by itself ends as before, with no raider left", () => {
    const outcome = fightRaid({ buildingdata: { "1": { id: 1, t: 1, l: 1, X: 0, Y: 0 } }, resources: {}, log: { v: 1, seed: 5, events: [chewer()] } });
    expect(outcome.ticks).toBeLessThan(CAP);
    expect(outcome.raidersLeft).toBe(0);
  });

  test("a wave event's wave the timer ends with raiders left is beaten: the defender held out", () => {
    // Owner, desk raidtimer2 "wmi = won" (20 Dec 2026).
    const plan = planWave({ event: waveEventByKey("wmi1")!, wave: 3, quarter: 0 })!;
    const outcome = fight(plan.events, { raidSpawnsUntil: plan.lastSpawnTick });
    expect(outcome.ticks).toBeLessThanOrEqual(plan.lastSpawnTick + CAP);
    expect(outcome.raidersLeft).toBeGreaterThan(0);
    expect(outcome.healthShare).toBeGreaterThan(WAVE_WIN_HEALTH);
    expect(waveBeaten(outcome)).toBe(true);
  });

  test("a wave the quiet minute ends, its raider hurting nothing, is beaten", () => {
    const outcome = fight([{ kind: "raid", t: 0, x: 6000, y: 0, r: 20, monsters: { C1: 1 } }]);
    expect(outcome.ticks).toBe(ticks(RAID_QUIET_SECONDS));
    expect(outcome.raidersLeft).toBe(1);
    expect(waveBeaten(outcome)).toBe(true);
  });

  test("a wave over by itself is still decided by the yard's 10%, as before", () => {
    // Its raider flattens the lone building and leaves nothing to fight.
    const flattened = fightRaid({ buildingdata: { "1": { id: 1, t: 1, l: 1, X: 0, Y: 0 } }, resources: {}, log: { v: 1, seed: 5, events: [chewer()] } });
    expect(flattened.ticks).toBeLessThan(CAP);
    expect(flattened.raidersLeft).toBe(0);
    expect(flattened.healthShare).toBe(0);
    expect(waveBeaten(flattened)).toBe(false);
  });

  test("a wave that runs to the 10-minute backstop with raiders left is still lost", () => {
    // Waves due until 590 s: neither timer can end it before the backstop.
    const outcome = fight([chewer()], { raidSpawnsUntil: ticks(590) });
    expect(outcome.ticks).toBe(ticks(RAID_MAX_SECONDS));
    expect(outcome.raidersLeft).toBe(1);
    expect(outcome.healthShare).toBeGreaterThan(WAVE_WIN_HEALTH);
    expect(waveBeaten(outcome)).toBe(false);
  });

  test("the Trojan Horse's army ends at the latest 3 minutes after its last spawn", () => {
    const door = trojanDoorPoint(-300, 300);
    const events = trojanArmy({ horseX: door.x, horseY: door.y, empirePoints: 0 });
    const outcome = fight(events, { raidSpawnsUntil: TROJAN_LAST_SPAWN_TICK });
    expect(outcome.ticks).toBeGreaterThan(TROJAN_LAST_SPAWN_TICK);
    expect(outcome.ticks).toBeLessThanOrEqual(TROJAN_LAST_SPAWN_TICK + CAP);
  });

  test("a frost raid (Krampus leads it) ends at the latest 3 minutes after its last wave", () => {
    const plan = planRaid({ buildingdata: HALLS, resources: {}, level: 30, preference: 0, seed: 3, frost: "force" });
    if (!plan) throw new Error("a yard of Town Halls always has a raid");
    expect(plan.frost).toBe(true);
    const outcome = fight(plan.log.events);
    expect(outcome.ticks).toBeLessThanOrEqual(raidSpawnsUntilOf(plan.log.events) + CAP);
  });

  test("Moloch's raid on the Inferno yard is a raid like any other", () => {
    const outcome = fight([chewer()], { kind: "inferno" });
    expect(outcome.ticks).toBeLessThanOrEqual(CAP);
    expect(outcome.ticks).toBeGreaterThan(ticks(RAID_QUIET_SECONDS));
  });

  test("a raider that only walks, hurting nothing, ends the raid a quiet minute after it landed", () => {
    const outcome = fight([{ kind: "raid", t: 0, x: 6000, y: 0, r: 20, monsters: { C1: 1 } }]);
    expect(outcome.ticks).toBe(ticks(RAID_QUIET_SECONDS));
    expect(outcome.raidersLeft).toBe(1);
    expect(outcome.healthShare).toBe(1);
  });
});

describe("Brukkarg's catapult in a wave", () => {
  const brukwar = waveEventByKey("brukwar")!;
  const waveOf = (wave: number) => {
    const plan = planWave({ event: brukwar, wave, quarter: 0, townHall: 8 })!;
    return fightRaid({ buildingdata: SANDBOX.buildingdata, resources: SANDBOX.resources, log: { v: 1, seed: 5, events: plan.events }, raidSpawnsUntil: plan.lastSpawnTick });
  };

  test("the yard is left with the monsters' damage only, and the wave is judged on all of it", () => {
    expect(waveOf(10).leftWith).toBeUndefined();
    const { health, damage, healthShare, leftWith } = waveOf(21);
    expect(leftWith!.damage).toBeLessThan(damage);
    expect(healthShare).toBeCloseTo(1 - damage / 100, 1);
    let spared = 0;
    for (const [id, hp] of Object.entries(health)) {
      const left = leftWith!.health[id];
      if (left !== undefined) expect(left).toBeGreaterThanOrEqual(hp);
      if (left !== hp) spared += 1;
    }
    expect(spared).toBeGreaterThan(0);
    for (const id of Object.keys(leftWith!.health)) expect(health[id]).toBeDefined();
  });
});

describe("a wave's ranked Pokeys (Brukkarg War's harder waves)", () => {
  const pokeys = (rank?: number): RaidEvent => ({ kind: "raid", t: 0, x: 0, y: 0, r: 0, monsters: { C1: 5 }, level: 3, ...(rank ? { rank } : {}) });
  test("their rank reaches the battle, so they can swarm; no other raid names a rank", () => {
    expect(raidRanks([pokeys(1), pokeys()])).toEqual({ C1: 1 });
    expect(raidRanks([pokeys()])).toEqual({});
    expect(raidRanks([{ ...pokeys(2), monsters: { C2: 5 } }])).toEqual({});
  });
});
