import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { createBattle, type BattleOptions, type DefenceBonus } from "./engine.js";
import {
  battleDefence,
  NEIGHBOUR_DEFENCE_BONUS,
  neighbourDefenceBonus,
  parseDefenderForces,
  type DefenderForces,
} from "./defence.js";
import { replayAttack } from "./replay.js";
import { buildEngineYard } from "./yard.js";
import type { CombatBuildingDataMap } from "./types.js";

/**
 * Map Room 2's neighbour defence bonus (`docs/mr2-neighbours.md`): tower
 * damage up and building damage down by the share the count of friendly
 * neighbours gives, and a battle without it exactly the battle it always was.
 */

const yardOf = (buildings: CombatBuildingDataMap) =>
  buildEngineYard({
    buildingdata: buildings,
    buildinghealthdata: {},
    resources: { r1: 100000, r2: 0, r3: 0, r4: 0 },
  });

const run = (battle: ReturnType<typeof createBattle>, ticks: number): void => {
  for (let step = 0; step < ticks && !battle.over(); step += 1) battle.step();
};

/** A level 1 Cannon Tower (damage 20) against one Pokey (200 health, 60 a swing). */
const CANNON: CombatBuildingDataMap = { "1": { id: 1, t: 20, l: 1, X: 0, Y: 0 } };
/** The same tower being upgraded: silent, so the Pokey only swings. */
const SILENT: CombatBuildingDataMap = { "1": { id: 1, t: 20, l: 1, X: 0, Y: 0, cU: 600 } };

const pokeyBattle = (buildings: CombatBuildingDataMap, extra: Partial<BattleOptions> = {}) => {
  const yard = yardOf(buildings);
  const battle = createBattle(yard, { seed: 1, shellBlastsWhereItLands: false, ...extra });
  battle.apply({ kind: "fling", t: 0, x: -100, y: -100, r: 200, monsters: { C1: 1 } });
  return { yard, battle };
};

const checkpointAfter = (buildings: CombatBuildingDataMap, extra: Partial<BattleOptions>, ticks: number) => {
  const { battle } = pokeyBattle(buildings, extra);
  run(battle, ticks);
  return battle.checkpoint();
};

const lost = (yard: ReturnType<typeof yardOf>) => yard.buildings[0]!.maxHp - yard.buildings[0]!.hp;

const FIXTURES = fileURLToPath(new URL("../../../../test/fixtures/combat/", import.meta.url));
const SANDBOX = fileURLToPath(new URL("../../../../test/fixtures/baseload-sandbox-yard.json", import.meta.url));
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const read = (path: string): Record<string, any> => JSON.parse(readFileSync(path, "utf8"));

/** The bench battle on the sandbox yard: four flings, a champion, a bomb. */
const mixedWaves = (
  extra: { defenceBonus?: DefenceBonus; seed?: number } = {},
  firstWave = false,
) => {
  const fixture = read(`${FIXTURES}mixed-waves.json`);
  const sandbox = read(SANDBOX);
  return replayAttack({
    buildingdata: sandbox.buildingdata,
    buildinghealthdata: sandbox.buildinghealthdata,
    resources: sandbox.resources,
    kind: fixture.kind,
    log: firstWave ? { ...fixture.log, events: fixture.log.events.slice(0, 1) } : fixture.log,
    levels: fixture.levels,
    playerLevel: fixture.playerLevel,
    tailTicks: firstWave ? FIRST_WAVE_TICKS : fixture.tailTicks,
    ...extra,
  });
};

/** How long the first wave of the bench battle is fought on its own. */
const FIRST_WAVE_TICKS = 8000;

const FORCES: DefenderForces = { bunkers: {}, defenderLevels: {}, defenderChampions: [] };

describe("switched off: the battle as it always was", () => {
  it.each<[string, BattleOptions["defenceBonus"]]>([
    ["an empty bonus", {}],
    ["a bonus of nothing", { hp: 0, damage: 0 }],
    ["a bonus of -100% or less, which is ignored", { hp: -1, damage: -1.5 }],
  ])("plays the Cannon battle exactly as before with %s", (_name, defenceBonus) => {
    expect(checkpointAfter(CANNON, { defenceBonus: defenceBonus! }, 1500)).toEqual(checkpointAfter(CANNON, {}, 1500));
  });

  it("replays the bench battle to the same digest with no neighbours served", () => {
    const plain = mixedWaves();
    const served = mixedWaves(battleDefence(parseDefenderForces({ ...FORCES })));
    expect(served.digest).toBe(plain.digest);
    expect(served.damage).toBe(plain.damage);
  }, 60_000);

  it("serves no bonus for 0 neighbours, or a count it cannot read", () => {
    for (const neighbours of [undefined, 0, -1, 1.5, Number.NaN]) {
      expect(neighbourDefenceBonus(neighbours)).toBeUndefined();
      expect(battleDefence({ ...FORCES, ...(neighbours === undefined ? {} : { neighbours }) })).toEqual({});
    }
  });

  it("drops a count it cannot read from a stored defence", () => {
    expect(parseDefenderForces({ ...FORCES, neighbours: "3" })?.neighbours).toBeUndefined();
    expect(parseDefenderForces({ ...FORCES, neighbours: 0 })?.neighbours).toBeUndefined();
    expect(parseDefenderForces({ ...FORCES })?.neighbours).toBeUndefined();
  });
});

describe("the table", () => {
  it("rises with every neighbour, by no more each time, to +15% at six", () => {
    expect(NEIGHBOUR_DEFENCE_BONUS).toEqual([0, 0.05, 0.09, 0.11, 0.13, 0.14, 0.15]);
    for (let n = 1; n <= 6; n += 1) {
      expect(NEIGHBOUR_DEFENCE_BONUS[n]!).toBeGreaterThan(NEIGHBOUR_DEFENCE_BONUS[n - 1]!);
      if (n >= 2) {
        const step = NEIGHBOUR_DEFENCE_BONUS[n]! - NEIGHBOUR_DEFENCE_BONUS[n - 1]!;
        const before = NEIGHBOUR_DEFENCE_BONUS[n - 1]! - NEIGHBOUR_DEFENCE_BONUS[n - 2]!;
        expect(step).toBeLessThanOrEqual(before + 1e-9);
      }
    }
  });

  it("boosts building health and tower damage alike", () => {
    expect(neighbourDefenceBonus(1)).toEqual({ hp: 0.05, damage: 0.05 });
    expect(neighbourDefenceBonus(6)).toEqual({ hp: 0.15, damage: 0.15 });
    // More than six cannot happen on a hex grid; it reads as six.
    expect(neighbourDefenceBonus(9)).toEqual({ hp: 0.15, damage: 0.15 });
  });

  it("keeps a served count through the attack session and into the battle", () => {
    const forces = parseDefenderForces({ ...FORCES, neighbours: 2 });
    expect(forces?.neighbours).toBe(2);
    expect(battleDefence(forces).defenceBonus).toEqual({ hp: 0.09, damage: 0.09 });
  });
});

describe("switched on", () => {
  it("puts 21 on the Cannon's first shot with one neighbour, int(20 x 1.05)", () => {
    const { battle } = pokeyBattle(CANNON, { defenceBonus: { damage: 0.05 } });
    let hurt: number | undefined;
    for (let step = 0; step < 400 && hurt === undefined; step += 1) {
      battle.step();
      hurt = battle.recentEvents(0).find((event) => event.kind === "hurt")?.amount;
    }
    expect(hurt).toBe(21);
  });

  it("stacks on Tower Overdrive: int(20 x 1.25 x 1.15) = 28", () => {
    const { battle } = pokeyBattle(CANNON, {
      defenceBonus: { damage: 0.15 },
      buffs: { defender: { towerDamage: true } },
    });
    let hurt: number | undefined;
    for (let step = 0; step < 400 && hurt === undefined; step += 1) {
      battle.step();
      hurt = battle.recentEvents(0).find((event) => event.kind === "hurt")?.amount;
    }
    expect(hurt).toBe(28);
  });

  it("makes a building take 1 / 1.05 of each swing", () => {
    const plain = pokeyBattle(SILENT);
    const tough = pokeyBattle(SILENT, { defenceBonus: { hp: 0.05 } });
    run(plain.battle, 1500);
    run(tough.battle, 1500);
    const swings = lost(plain.yard) / 60;
    expect(swings).toBeGreaterThan(0);
    // Health stays whole, as Flash's `SecNum` keeps it: each swing takes its
    // share rounded (60 / 1.05 = 57.1 takes 57).
    expect(lost(tough.yard)).toBe(swings * Math.round(60 / 1.05));
    // Its health ceiling stays where it was: only the damage shrinks.
    expect(tough.yard.buildings[0]!.maxHp).toBe(plain.yard.buildings[0]!.maxHp);
  });

  it("leaves the attacker's Pokey hitting as hard when only tower damage is boosted", () => {
    const plain = pokeyBattle(SILENT);
    const boosted = pokeyBattle(SILENT, { defenceBonus: { damage: 0.15 } });
    run(plain.battle, 1500);
    run(boosted.battle, 1500);
    expect(lost(boosted.yard)).toBe(lost(plain.yard));
  });

  it("does less to the sandbox yard in the bench battle with six neighbours", () => {
    const plain = mixedWaves();
    const ringed = mixedWaves({ defenceBonus: neighbourDefenceBonus(6)! });
    expect(ringed.digest).not.toBe(plain.digest);
    // One seed can go either way on a yard with Spurtz Cannons (the fixture's
    // own did after beta 10's rebalance), so it is judged over three. And on
    // its first wave alone: the whole battle ends near 56% or near 67% from
    // seed to seed, a swing far larger than the bonus, and since creeps
    // stopped cutting wall corners (owner, 9 Dec 2026) that swing hid the
    // bonus even over 24 seeds. The first wave does less every seed.
    const seeds = [1, 2, 3];
    const total = (extra: { defenceBonus?: DefenceBonus }) =>
      seeds.reduce((sum, seed) => sum + mixedWaves({ ...extra, seed }, true).damage, 0);
    expect(total({ defenceBonus: neighbourDefenceBonus(6)! })).toBeLessThan(total({}));
  }, 120_000);
});
