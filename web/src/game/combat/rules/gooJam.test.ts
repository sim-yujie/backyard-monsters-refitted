import { describe, expect, it } from "vitest";

import { powerForAbilities } from "./championAbilities.js";
import { createBattle, type AttackEvent, type Battle } from "./engine.js";
import { BOMBS, JAM_PLAYER_SHARE, TICKS_PER_SECOND, jamSecondsOn } from "./stats.js";
import { canJam, STRONGHOLD_TYPE } from "./targeting.js";
import type { CombatBuildingDataMap, CombatTargetKind } from "./types.js";
import { buildEngineYard } from "./yard.js";

/**
 * The Goo Jam (owner, 22 Dec 2026, beta 13): the Catapult's goo shot stops
 * towers and bunkers for a few seconds.
 */

const byId = (id: string) => BOMBS.find((one) => one.id === id)!;
/** 1.3 s from the drop to the first blob, as putty. */
const LAND = Math.round(1.3 * TICKS_PER_SECOND);

const battleOf = (
  buildings: CombatBuildingDataMap,
  kind: CombatTargetKind = "wild",
  options: Partial<Parameters<typeof createBattle>[1]> = {},
): Battle => {
  const battle = createBattle(
    buildEngineYard({
      // The Town Hall stands far off, with one Pokey at it, so the fight goes on
      // whatever becomes of the monsters by building 1.
      buildingdata: {
        "8": { id: 8, t: 1, l: 5, X: 820, Y: 820 },
        "9": { id: 9, t: 14, l: 10, X: -900, Y: -900 },
        ...buildings,
      },
      buildinghealthdata: {},
      resources: { r1: 100_000, r2: 0, r3: 0, r4: 0 },
      kind,
    }),
    { seed: 3, ...options },
  );
  battle.apply({ kind: "fling", t: 0, x: -820, y: -820, r: 0, monsters: { C1: 1 } });
  return battle;
};

const tower = (t: number, l = 1): CombatBuildingDataMap => ({ "1": { id: 1, t, l, X: 700, Y: 700 } });
/** Pokeys by the harvester, in building 1's range, too weak to bring it down. */
const pokeys: AttackEvent = { kind: "fling", t: 0, x: 770, y: 770, r: 0, monsters: { C1: 8 } };
const jam = (id: string, x = 720, y = 720): AttackEvent => ({ kind: "bomb", t: 0, x, y, id });

const run = (battle: Battle, ticks: number, each?: () => void): void => {
  for (let step = 0; step < ticks && !battle.over(); step += 1) {
    battle.step();
    each?.();
  }
};
const jammed = (battle: Battle): readonly number[] => battle.abilityMarks?.().jammed ?? [];
const shots = (battle: Battle): number => battle.state().towers.find((one) => one.id === 1)?.shots ?? 0;

/** The ticks building 1 spends jammed, running until it is free again. */
const heldFor = (battle: Battle, limit = 60 * TICKS_PER_SECOND): number => {
  let held = 0;
  run(battle, limit, () => {
    if (jammed(battle).includes(1)) held += 1;
  });
  return held;
};

describe("the four sizes (owner, 22 Dec 2026)", () => {
  it("cost 10K, 100K, 5M and 25M goo, one a Catapult level, each longer and wider", () => {
    const sizes = BOMBS.filter((one) => one.jam !== undefined);
    expect(sizes.map((one) => one.id)).toEqual(["gj0", "gj1", "gj2", "gj3"]);
    expect(sizes.map((one) => one.cost)).toEqual([10_000, 100_000, 5_000_000, 25_000_000]);
    expect(sizes.map((one) => one.catapultLevel)).toEqual([1, 2, 3, 4]);
    expect(sizes.map((one) => one.jam)).toEqual([6, 10, 15, 20]);
    expect(sizes.map((one) => one.radius)).toEqual([250, 350, 475, 600]);
    expect(sizes.every((one) => one.resource === 4 && one.damage === 0)).toBe(true);
  });

  it("last in full on wild monsters and half as long on a player", () => {
    expect(JAM_PLAYER_SHARE).toBe(0.5);
    for (const kind of ["wild", "tribe"] as const) expect(jamSecondsOn(byId("gj3"), kind)).toBe(20);
    for (const kind of ["main", "outpost"] as const) expect(jamSecondsOn(byId("gj3"), kind)).toBe(10);
    expect(jamSecondsOn(byId("gj2"), "main")).toBe(7.5);
    expect(jamSecondsOn(byId("pu3"), "wild")).toBe(0);
  });
});

describe("a jammed tower", () => {
  it("holds its fire from the landing until the goo wears off, then shoots again", () => {
    const battle = battleOf(tower(20, 5));
    battle.apply(pokeys);
    run(battle, 2 * TICKS_PER_SECOND);
    expect(shots(battle)).toBeGreaterThan(0);
    battle.apply(jam("gj0"));
    run(battle, LAND - 1);
    expect(jammed(battle)).toEqual([]);
    run(battle, 2);
    expect(jammed(battle)).toEqual([1]);
    const before = shots(battle);
    run(battle, 6 * TICKS_PER_SECOND - 4);
    expect(jammed(battle)).toEqual([1]);
    expect(shots(battle)).toBe(before);
    run(battle, 4 * TICKS_PER_SECOND);
    expect(jammed(battle)).toEqual([]);
    expect(shots(battle)).toBeGreaterThan(before);
  });

  it("can still be hurt", () => {
    const battle = battleOf(tower(20, 5));
    battle.apply(jam("gj3"));
    run(battle, LAND + 2);
    expect(jammed(battle)).toEqual([1]);
    battle.apply({ kind: "bomb", t: 0, x: 720, y: 720, id: "pb1" });
    run(battle, 5 * TICKS_PER_SECOND);
    expect(battle.state().health[1]).toBeGreaterThan(0);
  });

  it("is let go half as soon in another player's yard, with the same reach", () => {
    const wild = battleOf(tower(20, 5));
    const main = battleOf(tower(20, 5), "main");
    for (const battle of [wild, main]) battle.apply(jam("gj1"));
    const seconds = [wild, main].map((battle) => Math.round(heldFor(battle, 15 * TICKS_PER_SECOND) / TICKS_PER_SECOND));
    expect(seconds).toEqual([10, 5]);
    // A drop at the edge: what one reaches, the other does.
    for (const far of [780, 820, 860, 900, 940]) {
      const got = (["wild", "main"] as const).map((kind) => {
        const battle = battleOf(tower(20, 5), kind);
        battle.apply(jam("gj1", far, far));
        run(battle, LAND + 2);
        return jammed(battle).length;
      });
      expect(got[0]).toBe(got[1]);
    }
  });

  it("is out of a small jam's reach where a massive one has it", () => {
    const reach = (id: string): number[] => {
      const battle = battleOf(tower(20, 5));
      battle.apply(jam(id, 850, 850));
      run(battle, LAND + 2);
      return [...jammed(battle)];
    };
    expect(reach("gj0")).toEqual([]);
    expect(reach("gj3")).toEqual([1]);
  });

  it("never adds up with another jam: the later end counts", () => {
    const both = (first: string, second: string, gap: number): number => {
      const battle = battleOf(tower(20, 5));
      battle.apply(jam(first));
      run(battle, LAND + gap);
      battle.apply(jam(second));
      return heldFor(battle) + gap;
    };
    const one = battleOf(tower(20, 5));
    one.apply(jam("gj3"));
    const alone = heldFor(one);
    // 5 s into the 20 s one, a 6 s one changes nothing.
    expect(Math.abs(both("gj3", "gj0", 5 * TICKS_PER_SECOND) - alone)).toBeLessThanOrEqual(1);
  });

  it("never adds up with Gorgo's Ground Slam: slams inside the jam change nothing", () => {
    const heldTo = (gorgo: boolean): { readonly end: number; readonly slammed: number } => {
      // A Spurtz Cannon by a strong Town Hall that keeps Gorgo swinging beside it.
      const battle = battleOf({
        "1": { id: 1, t: 137, l: 1, X: 300, Y: 400 },
        "2": { id: 2, t: 14, l: 10, X: 400, Y: 400 },
      });
      if (gorgo) {
        const champion = { t: 1, l: 6, pl: powerForAbilities("G1", 3) };
        battle.apply({ kind: "fling", t: 0, x: 250, y: 250, r: 60, monsters: {}, champion });
      }
      battle.apply(jam("gj2", 320, 420));
      let end = 0;
      let slammed = 0;
      run(battle, 30 * TICKS_PER_SECOND, () => {
        if (!jammed(battle).includes(1)) return;
        end = battle.tick;
        if (battle.abilityMarks?.().stunned.includes(1)) slammed += 1;
      });
      return { end, slammed };
    };
    const alone = heldTo(false);
    const both = heldTo(true);
    expect(both.slammed).toBeGreaterThan(0);
    expect(both.end).toBe(alone.end);
  });

  it("goes on wearing its Candy Jar down, so jar and jam do not add up", () => {
    const freeAt = (jammedToo: boolean): number => {
      const battle = battleOf(tower(20, 5), "wild", { siege: { jars: 1 } });
      battle.apply(pokeys);
      battle.apply({ kind: "siege", t: 0, x: 700, y: 700, weapon: "jars" });
      if (jammedToo) battle.apply(jam("gj0"));
      let free = 0;
      let covered = false;
      run(battle, 60 * TICKS_PER_SECOND, () => {
        const on = battle.siege().jars.length > 0;
        covered ||= on;
        if (covered && !on && free === 0) free = battle.tick;
      });
      expect(covered).toBe(true);
      return free;
    };
    expect(freeAt(true)).toBe(freeAt(false));
  });
});

describe("what a jam stops", () => {
  // Every tower type: the yard's, the outposts', the Inferno's and both Spurtz Cannons.
  it.each([20, 21, 23, 25, 115, 118, 129, 130, 132, 136, 137])("tower type %i holds its fire", (type) => {
    const battle = battleOf(tower(type, 5));
    battle.apply(jam("gj3"));
    run(battle, LAND + 2);
    battle.apply(pokeys);
    battle.apply({ ...pokeys, monsters: { C15: 3 } } as AttackEvent);
    expect(jammed(battle)).toEqual([1]);
    const before = shots(battle);
    run(battle, 15 * TICKS_PER_SECOND);
    expect(jammed(battle)).toEqual([1]);
    expect(shots(battle)).toBe(before);
    // The same tower without goo does shoot at them.
    const free = battleOf(tower(type, 5));
    free.apply(pokeys);
    free.apply({ ...pokeys, monsters: { C15: 3 } } as AttackEvent);
    run(free, 15 * TICKS_PER_SECOND);
    expect(shots(free)).toBeGreaterThan(0);
  });

  it("is not the Stronghold, a harvester, a tower being built, or a trap", () => {
    expect(canJam({ type: STRONGHOLD_TYPE, level: 1, kind: "tower", busy: false }, "outpost")).toBe(false);
    expect(canJam({ type: 1, level: 1, kind: "tower", busy: false }, "wild")).toBe(false);
    expect(canJam({ type: 20, level: 1, kind: "tower", busy: true }, "wild")).toBe(false);
    expect(canJam({ type: 24, level: 1, kind: "trap", busy: false }, "wild")).toBe(false);
    expect(canJam({ type: 20, level: 1, kind: "tower", busy: false }, "wild")).toBe(true);
  });

  it.each([22, 128])("bunker type %i keeps its door shut and sends nobody till the goo wears off", (type) => {
    const battle = battleOf(tower(type), "wild", { bunkers: { 1: type === 22 ? { C1: 4 } : { IC1: 4 } } });
    const sent = (): number => battle.state().bunkers.find((one) => one.id === 1)?.sent ?? 0;
    battle.apply(jam("gj0"));
    run(battle, LAND + 1);
    battle.apply(pokeys);
    run(battle, 5 * TICKS_PER_SECOND);
    expect(jammed(battle)).toEqual([1]);
    expect(sent()).toBe(0);
    run(battle, 6 * TICKS_PER_SECOND);
    expect(sent()).toBeGreaterThan(0);
  });

  it("leaves the monsters already out of a bunker fighting", () => {
    const battle = battleOf(tower(128), "wild", { bunkers: { 1: { IC1: 4 } } });
    battle.apply(pokeys);
    run(battle, 40);
    const out = battle.creeps().filter((one) => one.friendly);
    expect(out).toHaveLength(4);
    battle.apply(jam("gj3"));
    const spots = new Map<number, string>();
    run(battle, LAND + 10);
    for (const one of battle.creeps()) spots.set(one.id, `${one.ix},${one.iy},${one.hp}`);
    run(battle, 2 * TICKS_PER_SECOND);
    const still = battle.creeps().filter((one) => one.friendly);
    expect(still.length === 0 || still.some((one) => spots.get(one.id) !== `${one.ix},${one.iy},${one.hp}`)).toBe(true);
  });
});
