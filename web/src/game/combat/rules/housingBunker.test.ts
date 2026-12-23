import { describe, expect, it } from "vitest";

import { defenderForcesOf } from "./defence.js";
import { createBattle, housedGarrisons, type BattleOptions } from "./engine.js";
import { buildEngineYard } from "./yard.js";
import type { CombatBuildingDataMap } from "./types.js";

/**
 * The Housing Bunker's defenders against Flash (`client/scripts/HOUSINGBUNKER.as`,
 * Inferno plan WP 1.6). A level 1 bunker at the origin is 160 x 160 and scans
 * 500 from the middle of its footprint; its first look is on tick 30.
 */

const yardOf = (buildings: CombatBuildingDataMap) =>
  buildEngineYard({
    buildingdata: buildings,
    buildinghealthdata: {},
    resources: { r1: 100000, r2: 0, r3: 0, r4: 0 },
  });

type Battle = ReturnType<typeof createBattle>;

const run = (battle: Battle, ticks: number): void => {
  for (let step = 0; step < ticks && !battle.over(); step += 1) battle.step();
};

const bunkerYard: CombatBuildingDataMap = {
  "1": { id: 1, t: 128, l: 1, X: 0, Y: 0 },
  "2": { id: 2, t: 1, l: 1, X: 900, Y: 900 },
};

const battleOf = (
  garrison: Record<string, number>,
  flings: ReadonlyArray<{ x: number; y: number; monsters: Record<string, number> }>,
  options: Partial<BattleOptions> = {},
  buildings: CombatBuildingDataMap = bunkerYard,
) => {
  const battle = createBattle(yardOf(buildings), {
    seed: 5,
    bunkers: { 1: garrison },
    ...options,
  });
  for (const fling of flings) battle.apply({ kind: "fling", t: 0, r: 0, ...fling });
  return battle;
};

const defenders = (battle: Battle) => battle.creeps().filter((creep) => creep.friendly);

describe("a Housing Bunker sends everything at once (`HOUSINGBUNKER.as:289-298`)", () => {
  it("sends every monster it holds at the nearest walker on its first look", () => {
    const battle = battleOf({ IC1: 3, IC2: 2 }, [
      { x: 160, y: 160, monsters: { C1: 1 } },
      { x: 420, y: 420, monsters: { C1: 1 } },
    ]);
    const [near] = battle.creeps();
    run(battle, 29);
    expect(defenders(battle)).toHaveLength(0);
    run(battle, 1);
    const out = defenders(battle);
    expect(out.map((creep) => creep.monsterId).sort()).toEqual([
      "IC1",
      "IC1",
      "IC1",
      "IC2",
      "IC2",
    ]);
    for (const creep of out) expect(creep.targetCreep).toBe(near!.id);
    expect(battle.state().bunkers[0]!.sent).toBe(5);
  });

  it("sends nothing at a walker out of its range", () => {
    const battle = battleOf({ IC1: 3 }, [{ x: 700, y: 700, monsters: { C1: 1 } }]);
    run(battle, 30);
    expect(defenders(battle)).toHaveLength(0);
  });

  it("sends nothing while it is being upgraded (`:269`)", () => {
    const battle = battleOf(
      { IC1: 3 },
      [{ x: 160, y: 160, monsters: { C1: 1 } }],
      {},
      {
        ...bunkerYard,
        "1": { id: 1, t: 128, l: 1, X: 0, Y: 0, cU: 100 },
      },
    );
    run(battle, 90);
    expect(defenders(battle)).toHaveLength(0);
  });
});

describe("a Housing Bunker's interceptors (`HOUSINGBUNKER.as:277-288`)", () => {
  it("sends a Balthazar or a Sabnox after each flyer, then the rest at the walker", () => {
    const battle = battleOf({ IC1: 2, IC5: 1, IC7: 1 }, [
      { x: 160, y: 160, monsters: { C1: 1 } },
      { x: 200, y: 200, monsters: { C15: 2 } },
    ]);
    const walker = battle.creeps().find((creep) => creep.monsterId === "C1")!;
    const flyers = battle.creeps().filter((creep) => creep.monsterId === "C15");
    run(battle, 30);
    const out = defenders(battle);
    const on = (id: string) => out.filter((creep) => creep.monsterId === id);
    expect(out).toHaveLength(4);
    for (const creep of on("IC1")) expect(creep.targetCreep).toBe(walker.id);
    const intercepted = [...on("IC5"), ...on("IC7")].map((creep) => creep.targetCreep).sort();
    expect(intercepted).toEqual(flyers.map((creep) => creep.id).sort());
  });

  it("sends only the interceptor when no walker is in range", () => {
    const battle = battleOf({ IC1: 2, IC5: 1 }, [{ x: 200, y: 200, monsters: { C15: 1 } }]);
    run(battle, 30);
    expect(defenders(battle).map((creep) => creep.monsterId)).toEqual(["IC5"]);
  });

  it("ignores flyers when it holds neither (`canTargetAir`, `:167-178`)", () => {
    const battle = battleOf({ IC1: 2 }, [{ x: 200, y: 200, monsters: { C15: 1 } }]);
    run(battle, 90);
    expect(defenders(battle)).toHaveLength(0);
  });

  it("sends no more interceptors than it has flyers in sight", () => {
    const battle = battleOf({ IC5: 3 }, [{ x: 200, y: 200, monsters: { C15: 1 } }]);
    run(battle, 30);
    expect(defenders(battle)).toHaveLength(1);
  });
});

describe("a fallen Housing Bunker (`HOUSINGBUNKER.as:116-127`)", () => {
  /**
   * Eye-ras, which never fight a defender back, blow up a lone bunker on
   * tick 60; a Pokey off to the side has drawn its defenders out by then.
   */
  const fallen = (garrison: Record<string, number>, busy: boolean) => {
    const battle = battleOf(
      garrison,
      [{ x: 330, y: 330, monsters: { C1: 1 } }],
      { levels: { C5: 6 } },
      {
        "1": { id: 1, t: 128, l: 1, X: 0, Y: 0, ...(busy ? { cU: 100 } : {}) },
        "2": { id: 2, t: 1, l: 1, X: 900, Y: 900 },
      },
    );
    run(battle, 60);
    battle.apply({ kind: "fling", t: 60, x: 120, y: 120, r: 0, monsters: { C5: 30 } });
    let falls = -1;
    for (let step = 0; step < 3000 && !battle.over() && falls < 0; step += 1) {
      battle.step();
      if (battle.state().destroyedIds.includes(1)) falls = battle.tick;
    }
    return { battle, falls };
  };

  it("kills every monster it never sent, counted against it", () => {
    const { battle, falls } = fallen({ IC1: 4, IC2: 1 }, true);
    expect(falls).toBeGreaterThan(0);
    const state = battle.state();
    expect(state.bunkerLosses[1]).toEqual({ IC1: 4, IC2: 1 });
    expect(state.bunkerGarrisons[1]).toEqual({});
  });

  it("kills the ones out fighting too", () => {
    const { battle, falls } = fallen({ IC6: 3 }, false);
    expect(falls).toBeGreaterThan(30);
    const state = battle.state();
    expect(state.bunkers[0]!.sent).toBe(3);
    expect(state.bunkerLosses[1]).toEqual({ IC6: 3 });
    expect(state.bunkerGarrisons[1]).toEqual({});
    battle.step();
    expect(defenders(battle)).toHaveLength(0);
  });
});

describe("what a Housing Bunker still holds, for its pen (`Battle.bunkerPools`)", () => {
  it("holds its whole garrison until it sends any", () => {
    const battle = battleOf({ IC1: 3, IC2: 2 }, [{ x: 160, y: 160, monsters: { C1: 1 } }]);
    run(battle, 29);
    expect(battle.bunkerPools()).toEqual({ 1: { IC1: 3, IC2: 2 } });
  });

  it("drops each defender it sends out", () => {
    const battle = battleOf({ IC1: 2, IC5: 3 }, [{ x: 200, y: 200, monsters: { C15: 1 } }]);
    run(battle, 30);
    expect(defenders(battle)).toHaveLength(1);
    expect(battle.bunkerPools()).toEqual({ 1: { IC1: 2, IC5: 2 } });
  });

  it("leaves out a bunker that has fallen", () => {
    const battle = battleOf({ IC1: 4 }, [{ x: 330, y: 330, monsters: { C1: 1 } }], { levels: { C5: 6 } }, {
      "1": { id: 1, t: 128, l: 1, X: 0, Y: 0, cU: 100 },
      "2": { id: 2, t: 1, l: 1, X: 900, Y: 900 },
    });
    run(battle, 60);
    battle.apply({ kind: "fling", t: 60, x: 120, y: 120, r: 0, monsters: { C5: 30 } });
    expect(battle.bunkerPools()).toEqual({ 1: { IC1: 4 } });
    for (let step = 0; step < 3000 && !battle.state().destroyedIds.includes(1); step += 1) battle.step();
    expect(battle.state().destroyedIds).toContain(1);
    expect(battle.bunkerPools()).toEqual({});
  });
});

describe("a yard's housed monsters in its Housing Bunkers (`HOUSING.as:201-235`)", () => {
  const twoBunkers: CombatBuildingDataMap = {
    "262": { id: 262, t: 128, l: 4, X: 0, Y: 0 },
    "1059": { id: 1059, t: 128, l: 4, X: 300, Y: 0 },
    "5": { id: 5, t: 1, l: 1, X: 0, Y: 300 },
  };

  it("deals them out in turn, monster ids in order, bunkers by id", () => {
    expect(housedGarrisons(twoBunkers, { IC7: 3, IC5: 5 })).toEqual({
      262: { IC5: 3, IC7: 1 },
      1059: { IC5: 2, IC7: 2 },
    });
  });

  it("leaves out a bunker that is down, and anything it does not know", () => {
    expect(housedGarrisons(twoBunkers, { IC1: 3, X9: 2, IC2: 0 }, { "262": 0 })).toEqual({
      1059: { IC1: 3 },
    });
  });

  it("houses nobody on a yard with no Housing Bunker", () => {
    expect(housedGarrisons({ "5": { id: 5, t: 15, l: 1, X: 0, Y: 0 } }, { C1: 10 })).toEqual(
      {},
    );
  });

  it("is what an Inferno yard defends with", () => {
    const forces = defenderForcesOf({
      buildingdata: twoBunkers,
      academy: { IC5: { level: 4 } },
      champion: [],
      monsters: { IC5: 5, IC7: 3 },
      buildinghealthdata: {},
    });
    expect(forces.bunkers).toEqual({ 262: { IC5: 3, IC7: 1 }, 1059: { IC5: 2, IC7: 2 } });
    expect(forces.defenderLevels).toEqual({ IC5: 4 });
  });
});

/**
 * Bug #103: a King Wormzer that walked back into its Housing Bunker came out
 * again as a new one at full health, so an army could wear off its health over
 * and over and never kill it. Flash kept the very monster: an Inferno creature
 * that gets home is not taken off the field (`CreepBase.tickBBunker`,
 * `:1448`), and nothing heals it there.
 */
describe("a wounded defender that goes home (bug #103)", () => {
  const wounded = (options: Partial<BattleOptions> = {}, garrison: Record<string, number> = { IC8: 1 }) => {
    const battle = battleOf(garrison, [{ x: 300, y: 300, monsters: { C1: 3 } }], options);
    const seen = new Map<number, number>();
    const step = (): void => {
      battle.step();
      for (const creep of defenders(battle)) seen.set(creep.id, creep.hp);
    };
    // The Pokeys bite it, fall, and it goes back in.
    for (let at = 0; at < 6000 && !(seen.size > 0 && defenders(battle).length === 0); at += 1) step();
    expect(defenders(battle)).toHaveLength(0);
    return { battle, seen };
  };
  const comesOut = (battle: Battle): ReturnType<typeof defenders> => {
    battle.apply({ kind: "fling", t: battle.tick, x: 300, y: 300, r: 0, monsters: { C1: 1 } });
    for (let at = 0; at < 60 && defenders(battle).length === 0; at += 1) battle.step();
    return defenders(battle);
  };

  it("comes out again with the health it went in with", () => {
    const { battle, seen } = wounded();
    const [left] = [...seen.values()];
    expect(battle.bunkerPools()).toEqual({ 1: { IC8: 1 } });
    const [again] = comesOut(battle);
    expect(again!.monsterId).toBe("IC8");
    expect(left).toBeLessThan(again!.maxHp);
    expect(again!.hp).toBe(left);
  });

  it("leaves the ones that were not hurt whole", () => {
    const { battle, seen } = wounded({}, { IC8: 3 });
    const before = [...seen.values()].sort((one, other) => one - other);
    expect(before[0]).toBeLessThan(before[2]!);
    const after = comesOut(battle).map((creep) => creep.hp).sort((one, other) => one - other);
    expect(after).toEqual(before);
  });

  it("heals at home under the rules before (housedWounds false), as an older attack was fought", () => {
    const { battle, seen } = wounded({ housedWounds: false });
    const [again] = comesOut(battle);
    expect([...seen.values()][0]).toBeLessThan(again!.maxHp);
    expect(again!.hp).toBe(again!.maxHp);
  });

  it("still comes out whole from a Monster Bunker, as Flash spawned it anew (`BUILDING22.as:414`)", () => {
    const monsterBunker: CombatBuildingDataMap = { ...bunkerYard, "1": { id: 1, t: 22, l: 1, X: 0, Y: 0 } };
    const battle = battleOf({ C12: 1 }, [{ x: 200, y: 200, monsters: { C1: 2 } }], {}, monsterBunker);
    let last: { hp: number; maxHp: number } | undefined;
    for (let at = 0; at < 6000 && !(last && defenders(battle).length === 0); at += 1) {
      battle.step();
      last = defenders(battle)[0] ?? last;
    }
    expect(last!.hp).toBeLessThan(last!.maxHp);
    battle.apply({ kind: "fling", t: battle.tick, x: 200, y: 200, r: 0, monsters: { C1: 1 } });
    for (let at = 0; at < 120 && defenders(battle).length === 0; at += 1) battle.step();
    expect(defenders(battle)[0]!.hp).toBe(last!.maxHp);
  });
});
