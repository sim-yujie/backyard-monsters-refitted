import { describe, expect, it } from "vitest";

import {
  createBattle,
  type BattleOptions,
  type CreepSnapshot,
} from "./engine.js";
import { replayAttack, type ReplayInput } from "./replay.js";
import { TICKS_PER_SECOND } from "./stats.js";
import { buildEngineYard } from "./yard.js";

/**
 * A Rezghul zombie's full health is whole (patch 9.4, owner's option 1,
 * `BattleOptions.wholeZombieHealth`).
 *
 * A level 2 Rezghul raises a zombie on 1.1 times its full health. For an
 * Ichi L6 that is 2800 x 1.1 = 3080.0000000000005 in floating point, while
 * whole health (patch 8.7) set its health to 3080: the zombie stood "wounded"
 * by 4.5e-13 for ever, so Vorgs kept healing it for nothing, about 7 swings a
 * second, and left monsters that were really hurt alone. The full health is
 * now rounded as it rises, as a split copy's is, so the zombie stands on full.
 * An attack started under older rules replays with the fraction, as fought.
 */

const ICHI = "C6";
const VORG = "C16";
const REZGHUL = "C19";

const yardInput = {
  buildingdata: {
    // Four level 6 Cannon Towers (ground only, so the Vorgs live) round a harvester.
    "1": { id: 1, t: 20, l: 6, X: 0, Y: 0 },
    "2": { id: 2, t: 20, l: 6, X: 100, Y: 0 },
    "3": { id: 3, t: 20, l: 6, X: 0, Y: 100 },
    "5": { id: 5, t: 20, l: 6, X: 100, Y: 100 },
    "4": { id: 4, t: 1, l: 1, X: 150, Y: 150 },
  },
  buildinghealthdata: {},
  resources: { r1: 100000, r2: 0, r3: 0, r4: 0 },
};

const yardOf = () => buildEngineYard(yardInput);

interface Run {
  /** Every zombie as it first showed. */
  readonly zombies: CreepSnapshot[];
  /** Vorg heal swings that changed nothing (under half a health point). */
  readonly emptyHeals: number;
  /** Vorg heal swings that healed something. */
  readonly realHeals: number;
}

/** Ichi L6 x8, Vorg L4 x6 and a Rezghul at `rezghul`, flung by the harvester, for 120 s (seed 2). */
const fight = (rezghul: number, options: Partial<BattleOptions> = {}): Run => {
  const battle = createBattle(yardOf(), {
    seed: 2,
    levels: { [ICHI]: 6, [VORG]: 4, [REZGHUL]: rezghul },
    ...options,
  });
  battle.apply({
    kind: "fling",
    t: 0,
    x: 150,
    y: 150,
    r: 0,
    monsters: { [ICHI]: 8, [VORG]: 6, [REZGHUL]: 1 },
  });
  const zombies: CreepSnapshot[] = [];
  const seen = new Set<number>();
  const counted = new WeakSet<object>();
  let emptyHeals = 0;
  let realHeals = 0;
  for (
    let step = 0;
    step < 120 * TICKS_PER_SECOND && !battle.over();
    step += 1
  ) {
    battle.step();
    const creeps = battle.creeps();
    const byId = new Map(creeps.map((c) => [c.id, c]));
    for (const c of creeps) {
      if (c.zombie && !seen.has(c.id)) {
        seen.add(c.id);
        zombies.push(c);
      }
    }
    for (const event of battle.recentEvents(battle.tick - 3)) {
      if (event.kind !== "hit" || counted.has(event)) continue;
      counted.add(event);
      if (byId.get(event.creepId)?.monsterId !== VORG) continue;
      if (Math.abs(event.amount) < 0.5) emptyHeals += 1;
      else realHeals += 1;
    }
  }
  return { zombies, emptyHeals, realHeals };
};

describe("a Rezghul zombie rises on a whole full health (patch 9.4)", () => {
  it("a level 2 Rezghul raises an Ichi L6 on exactly 3080 of 3080", () => {
    const run = fight(2);
    const ichi = run.zombies.filter((z) => z.monsterId === ICHI);
    expect(ichi.length).toBeGreaterThan(0);
    for (const zombie of ichi) {
      expect(zombie.maxHp).toBe(3080);
      expect(zombie.hp).toBe(3080);
    }
    for (const zombie of run.zombies) {
      expect(Number.isInteger(zombie.maxHp)).toBe(true);
      expect(zombie.hp).toBe(zombie.maxHp);
    }
  });

  it("the Vorgs make no empty heal and still heal the hurt", () => {
    const run = fight(2);
    expect(run.emptyHeals).toBe(0);
    expect(run.realHeals).toBeGreaterThan(0);
  });

  it("a level 3 Rezghul (x1.2, already whole) is unchanged", () => {
    const run = fight(3);
    for (const zombie of run.zombies) expect(zombie.hp).toBe(zombie.maxHp);
    expect(run.emptyHeals).toBe(0);
  });
});

describe("an attack started under older rules replays with the fraction, as fought", () => {
  it("rules before 9.4 (wholeZombieHealth false): 3080.0000000000005 full, 3080 health, empty heals", () => {
    const run = fight(2, { wholeZombieHealth: false });
    const ichi = run.zombies.filter((z) => z.monsterId === ICHI);
    expect(ichi.length).toBeGreaterThan(0);
    for (const zombie of ichi) {
      expect(zombie.maxHp).toBe(2800 * 1.1);
      expect(zombie.maxHp).not.toBe(3080);
      expect(zombie.hp).toBe(3080);
    }
    expect(run.emptyHeals).toBeGreaterThan(0);
  });

  it("rules before 8.7 (wholeHealth false) keep the fraction on both, whatever the new flag says", () => {
    const run = fight(2, { wholeHealth: false });
    const ichi = run.zombies.filter((z) => z.monsterId === ICHI);
    expect(ichi.length).toBeGreaterThan(0);
    for (const zombie of ichi) {
      expect(zombie.maxHp).toBe(2800 * 1.1);
      expect(zombie.hp).toBe(2800 * 1.1);
    }
  });
});

describe("the replay passes the rule on (`ReplayInput.wholeZombieHealth`)", () => {
  const input: ReplayInput = {
    ...yardInput,
    log: {
      v: 1,
      seed: 2,
      events: [
        {
          kind: "fling",
          t: 0,
          x: 150,
          y: 150,
          r: 0,
          monsters: { [ICHI]: 8, [VORG]: 6, [REZGHUL]: 1 },
        },
      ],
    },
    levels: { [ICHI]: 6, [VORG]: 4, [REZGHUL]: 2 },
  };

  it("false replays the rules before 9.4; absent or true, these", () => {
    const now = replayAttack(input);
    const old = replayAttack({ ...input, wholeZombieHealth: false });
    expect(replayAttack({ ...input, wholeZombieHealth: true })).toEqual(now);
    expect(old).not.toEqual(now);
  });
});
