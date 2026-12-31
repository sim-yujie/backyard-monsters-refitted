import { describe, expect, it } from "vitest";

import {
  BRUKKARG_YARD_POWERS,
  LASER_BURN_SECONDS,
  ROOT_LEVELS,
  ROOT_TOWER_TYPE,
  brukkargPowersOf,
  catapultBomb,
  rootTowerLevelFor,
} from "./brukkarg.js";
import {
  createBattle,
  type AttackEvent,
  type Battle,
  type BattleOptions,
  type BattleVisualEvent,
} from "./engine.js";
import { powerForAbilities } from "./championAbilities.js";
import { raidSpawnsUntilOf, replayAttack } from "./replay.js";
import { BOMBS, CATAPULT_WARN_TICKS, TICKS_PER_SECOND, maxHp } from "./stats.js";
import type { CombatBuildingDataMap, RaidEvent } from "./types.js";
import { buildEngineYard } from "./yard.js";

/** Brukkarg War's powers (owner, 23 Dec 2026, beta 13): `brukkarg.ts`. */

const HALL: CombatBuildingDataMap = {
  "9": { id: 9, t: 14, l: 10, X: -900, Y: -900 },
};

const battleOf = (buildings: CombatBuildingDataMap, options: Partial<BattleOptions> = {}): Battle =>
  createBattle(
    buildEngineYard({
      buildingdata: { ...HALL, ...buildings },
      buildinghealthdata: {},
      resources: { r1: 0, r2: 0, r3: 0, r4: 0 },
      kind: options.raid ? "main" : "tribe",
    }),
    { seed: 3, ...options },
  );

const fling = (monsters: Record<string, number>, x: number, y: number, r = 0): AttackEvent => ({
  kind: "fling",
  t: 0,
  x,
  y,
  r,
  monsters,
});
const champion = (t: number, x: number, y: number, pl = 0): AttackEvent => ({
  kind: "fling",
  t: 0,
  x,
  y,
  r: 0,
  monsters: {},
  champion: { t, l: 6, pl },
});

/** The power level of a Drull with every ability, his Obsidian Hide among them. */
const HIDE = powerForAbilities("G2", 3);

const run = (battle: Battle, ticks: number, each?: () => void): void => {
  for (let step = 0; step < ticks && !battle.over(); step += 1) {
    battle.step();
    each?.();
  }
};

/** Everything `recentEvents` told over `ticks` ticks, once each. */
const eventsOver = (battle: Battle, ticks: number): BattleVisualEvent[] => {
  const seen: BattleVisualEvent[] = [];
  let since = battle.tick;
  run(battle, ticks, () => {
    seen.push(...battle.recentEvents(since));
    since = battle.tick;
  });
  return seen;
};

const held = (battle: Battle) => battle.creeps().filter((creep) => creep.rootedBy !== undefined);

const ROOTS: CombatBuildingDataMap = {
  "1": { id: 1, t: ROOT_TOWER_TYPE, l: 5, X: 0, Y: 0 },
};

describe("the Root Tower", () => {
  it("roots 3 at most for 3 s, who stand still, then lets each be for 4 s", () => {
    const battle = battleOf(ROOTS);
    battle.apply(fling({ C2: 8 }, 150, 150, 20));
    const spans = new Map<number, { from: number; to: number }[]>();
    const stood = new Map<number, { ix: number; iy: number }>();
    let most = 0;
    run(battle, 16 * TICKS_PER_SECOND, () => {
      const now = held(battle);
      most = Math.max(most, now.length);
      for (const creep of now) {
        const list = spans.get(creep.id) ?? [];
        const last = list[list.length - 1];
        if (last && last.to === battle.tick - 1) {
          last.to = battle.tick;
          expect({ ix: creep.ix, iy: creep.iy }).toEqual(stood.get(creep.id));
        } else list.push({ from: battle.tick, to: battle.tick });
        stood.set(creep.id, { ix: creep.ix, iy: creep.iy });
        spans.set(creep.id, list);
      }
    });
    expect(most).toBe(3);
    const all = [...spans.values()];
    expect(all.length).toBeGreaterThan(3);
    for (const list of all) {
      const first = list[0]!;
      expect(Math.abs(first.to - first.from - 3 * TICKS_PER_SECOND)).toBeLessThanOrEqual(1);
      for (let at = 1; at < list.length; at += 1) {
        expect(list[at]!.from - list[at - 1]!.to).toBeGreaterThanOrEqual(4 * TICKS_PER_SECOND);
      }
    }
  });

  it("does no damage, and what it holds still hits what it stands at", () => {
    const battle = battleOf(ROOTS);
    battle.apply(fling({ C2: 3 }, 90, 40));
    run(battle, 6 * TICKS_PER_SECOND);
    let swings = 0;
    let since = battle.tick;
    run(battle, 10 * TICKS_PER_SECOND, () => {
      const caught = new Set(held(battle).map((creep) => creep.id));
      for (const event of battle.recentEvents(since)) {
        if (event.kind === "hit" && caught.has(event.creepId)) swings += 1;
      }
      since = battle.tick;
    });
    expect(swings).toBeGreaterThan(0);
    for (const creep of battle.creeps()) expect(creep.hp).toBe(creep.maxHp);
    expect(battle.state().towers.find((one) => one.id === 1)?.damageDealt).toBe(0);
  });

  it("holds a champion half as long, Krampus never, and never a flyer", () => {
    const caught = (event: AttackEvent): number => {
      const battle = battleOf(ROOTS);
      battle.apply(event);
      let ticks = 0;
      run(battle, 5 * TICKS_PER_SECOND, () => {
        if (held(battle).length > 0) ticks += 1;
      });
      return ticks;
    };
    expect(Math.abs(caught(champion(1, 150, 150)) - 1.5 * TICKS_PER_SECOND)).toBeLessThanOrEqual(1);
    expect(caught(champion(7, 150, 150))).toBe(0);
    // Teratorn and Zafreeti fly.
    expect(caught(fling({ C14: 3 }, 150, 150))).toBe(0);
    expect(caught(fling({ C15: 3 }, 150, 150))).toBe(0);
  });

  it("is stopped by a Goo Jam", () => {
    const battle = battleOf(ROOTS);
    battle.apply({ kind: "bomb", t: 0, x: 20, y: 20, id: "gj0" });
    // Far off, so the fight goes on whatever happens here.
    battle.apply(fling({ C1: 1 }, 900, 900));
    run(battle, 2 * TICKS_PER_SECOND);
    expect(battle.abilityMarks?.().jammed).toEqual([1]);
    battle.apply(fling({ C2: 5 }, 150, 150));
    let caught = 0;
    const count = (): void => {
      caught += held(battle).length;
    };
    run(battle, 4 * TICKS_PER_SECOND, count);
    expect(caught).toBe(0);
    run(battle, 4 * TICKS_PER_SECOND, count);
    expect(caught).toBeGreaterThan(0);
  });

  it("lets go when it falls", () => {
    const battle = battleOf({ "1": { id: 1, t: ROOT_TOWER_TYPE, l: 1, X: 0, Y: 0 } });
    battle.apply(fling({ C2: 3 }, 100, 100));
    run(battle, 2 * TICKS_PER_SECOND);
    expect(held(battle).length).toBe(3);
    battle.apply({ kind: "bomb", t: 0, x: 20, y: 20, id: "pb3" });
    expect(held(battle).length).toBe(0);
  });

  it("goes up with the Town Hall in a copied yard", () => {
    expect([1, 2, 3, 6, 9, 10, 14].map(rootTowerLevelFor)).toEqual([1, 1, 2, 3, 5, 5, 5]);
    expect(maxHp(ROOT_TOWER_TYPE, ROOT_LEVELS)).toBe(90_000);
  });
});

describe("a Twin Tesla", () => {
  const TESLA: CombatBuildingDataMap = { "1": { id: 1, t: 25, l: 1, X: 0, Y: 0 } };
  /** The zaps of the first few seconds: per tick, what each monster lost. */
  const zaps = (count: number, twin: boolean): number[][] => {
    const battle = battleOf(TESLA, twin ? { brukkarg: { twinTesla: true } } : {});
    battle.apply(fling({ C12: count }, 150, 150));
    const byTick = new Map<number, number[]>();
    for (const event of eventsOver(battle, 5 * TICKS_PER_SECOND)) {
      if (event.kind !== "hurt" || event.friendly) continue;
      byTick.set(event.tick, [...(byTick.get(event.tick) ?? []), event.amount]);
    }
    return [...byTick.values()];
  };

  it("zaps two separate monsters at 60% each", () => {
    const found = zaps(4, true);
    expect(found.length).toBeGreaterThan(3);
    // Whole until the monsters reach it; from then on its zaps are worth less, both alike.
    expect(found[0]).toEqual([60, 60]);
    for (const hurt of found) expect(hurt).toEqual([hurt[0], hurt[0]]);
  });

  it("gives a lone monster the whole zap, and a plain Tesla hits one", () => {
    for (const found of [zaps(1, true), zaps(4, false)]) {
      expect(found[0]).toEqual([100]);
      for (const hurt of found) expect(hurt).toHaveLength(1);
    }
  });
});

describe("a Burning Laser", () => {
  const LASER: CombatBuildingDataMap = { "1": { id: 1, t: 23, l: 1, X: 0, Y: 0 } };
  const burning: Partial<BattleOptions> = { brukkarg: { burningLaser: true } };
  const burnsOn = (
    options: Partial<BattleOptions>,
    event: AttackEvent,
    buildings = LASER,
  ): boolean => {
    const battle = battleOf(buildings, options);
    battle.apply(event);
    let lit = false;
    run(battle, 6 * TICKS_PER_SECOND, () => {
      lit ||= battle.creeps().some((creep) => creep.burning === true);
    });
    return lit;
  };

  it("leaves what it hit on fire; a plain Laser does not", () => {
    expect(burnsOn(burning, fling({ C12: 1 }, 110, 110))).toBe(true);
    expect(burnsOn({}, fling({ C12: 1 }, 110, 110))).toBe(false);
  });

  it("burns for a quarter of the beam over 4 s, never more, then goes out", () => {
    // The tower falls right after its first beam, so nothing lights it again.
    const battle = battleOf(LASER, burning);
    battle.apply(fling({ C12: 1 }, 110, 110));
    let fired = -1;
    let since = 0;
    const hurts: { tick: number; amount: number }[] = [];
    run(battle, 15 * TICKS_PER_SECOND, () => {
      for (const event of battle.recentEvents(since)) {
        if (event.kind === "shot" && fired < 0) {
          fired = event.tick;
          battle.apply({ kind: "bomb", t: 0, x: 20, y: 20, id: "pb3" });
        }
        if (event.kind === "hurt") hurts.push({ tick: event.tick, amount: event.amount });
      }
      since = battle.tick;
    });
    expect(fired).toBeGreaterThan(0);
    const last = fired + 101;
    const total = hurts.filter((one) => one.tick <= last).reduce((sum, one) => sum + one.amount, 0);
    const after = hurts.filter((one) => one.tick > last).map((one) => one.amount);
    expect(after.length).toBeGreaterThanOrEqual(LASER_BURN_SECONDS - 1);
    expect(after.length).toBeLessThanOrEqual(LASER_BURN_SECONDS);
    // Every second is the same strength: it does not grow.
    expect(new Set(after.map((one) => Math.round(one))).size).toBe(1);
    expect(after[0]! * LASER_BURN_SECONDS).toBeLessThanOrEqual(total / 4 + 1);
    expect(after[0]! * LASER_BURN_SECONDS).toBeGreaterThan(total / 8);
    expect(battle.creeps()[0]?.burning ?? false).toBe(false);
  });

  it("cannot light a Drull whose Obsidian Hide shrugs burns off", () => {
    // Strong ones, with a Town Hall between them, so he stays in their reach.
    const strong: CombatBuildingDataMap = {
      "1": { id: 1, t: 23, l: 8, X: 0, Y: 0 },
      "2": { id: 2, t: 14, l: 10, X: 90, Y: 0 },
      "3": { id: 3, t: 23, l: 8, X: 0, Y: 90 },
    };
    expect(burnsOn(burning, champion(2, 110, 110, 0), strong)).toBe(true);
    expect(burnsOn(burning, champion(2, 110, 110, HIDE), strong)).toBe(false);
  });
});

describe("the swamp mist", () => {
  const MIST = 0.05;
  const TEN = 10 * TICKS_PER_SECOND;
  /** What each monster id lost over 31 s in a yard that never shoots, by its bites. */
  const bites = (event: AttackEvent, options: Partial<BattleOptions> = { brukkarg: { mist: MIST } }) => {
    const battle = battleOf({ "1": { id: 1, t: 1, l: 10, X: 800, Y: 800 } }, options);
    battle.apply(event);
    const max = battle.creeps()[0]!.maxHp;
    const hurts = eventsOver(battle, 3 * TEN + 5).filter((one) => one.kind === "hurt");
    return { max, hurts, ids: battle.creeps().map((creep) => creep.monsterId), battle };
  };

  it("takes its share of full health every 10 s, flyers, Inferno monsters and champions too", () => {
    for (const event of [
      fling({ C12: 1 }, 0, 0),
      fling({ C14: 1 }, 0, 0),
      fling({ IC1: 1 }, 0, 0),
      champion(1, 0, 0),
      // Obsidian Hide keeps burns off, not this.
      champion(2, 0, 0, HIDE),
      // Korath is at home in the fire, not in the swamp.
      champion(4, 0, 0),
    ]) {
      const { max, hurts, battle } = bites(event);
      expect(hurts.map((one) => one.tick)).toEqual([TEN, 2 * TEN, 3 * TEN]);
      for (const one of hurts) {
        expect(one.kind === "hurt" && one.amount).toBeGreaterThan(0);
        expect(one.kind === "hurt" && one.amount).toBeLessThanOrEqual(max * MIST + 1e-6);
      }
      expect(battle.creeps()[0]!.misted).toBe(true);
    }
    const plain = bites(fling({ C12: 1 }, 0, 0));
    for (const one of plain.hurts) expect(one.kind === "hurt" && one.amount).toBeCloseTo(plain.max * MIST);
  });

  it("leaves Slimeattikus and his Minis alone, and is in no other yard", () => {
    for (const id of ["C17", "C18"]) {
      const { hurts, battle } = bites(fling({ [id]: 1 }, 0, 0));
      expect(hurts).toEqual([]);
      expect(battle.creeps()[0]!.misted).toBeUndefined();
    }
    expect(bites(fling({ C12: 1 }, 0, 0), {}).hurts).toEqual([]);
  });

  it("never poisons the yard's own defenders", () => {
    const battle = battleOf(
      { "1": { id: 1, t: 22, l: 3, X: 0, Y: 0 } },
      { brukkarg: { mist: MIST }, bunkers: { 1: { C12: 1 } } },
    );
    battle.apply(fling({ C17: 1 }, 150, 150));
    const friendly = new Set<number>();
    run(battle, 25 * TICKS_PER_SECOND, () => {
      for (const creep of battle.creeps()) {
        if (!creep.friendly) continue;
        friendly.add(creep.id);
        expect(creep.misted).toBeUndefined();
      }
    });
    expect(friendly.size).toBeGreaterThan(0);
  });

  it("burns beside a Burning Laser rather than instead of it", () => {
    const LASER: CombatBuildingDataMap = { "1": { id: 1, t: 23, l: 1, X: 0, Y: 0 } };
    const lost = (options: Partial<BattleOptions>): number => {
      const battle = battleOf(LASER, options);
      battle.apply(fling({ C12: 1 }, 110, 110));
      run(battle, TEN + 1);
      const creep = battle.creeps()[0]!;
      return creep.maxHp - creep.hp;
    };
    const both = lost({ brukkarg: { burningLaser: true, mist: MIST } });
    expect(both).toBeGreaterThan(lost({ brukkarg: { burningLaser: true } }));
    expect(both).toBeGreaterThan(lost({ brukkarg: { mist: MIST } }));
  });
});

describe("his traps", () => {
  /** Traps side by side, so whoever lands among them trips one. */
  const traps = (t: number): CombatBuildingDataMap =>
    Object.fromEntries(
      Array.from({ length: 49 }, (_, i) => [
        String(i + 100),
        { id: i + 100, t, l: 1, X: (i % 7) * 20 - 60, Y: Math.floor(i / 7) * 20 - 60 },
      ]),
    );
  const TRAP: CombatBuildingDataMap = { "1": { id: 1, t: 24, l: 1, X: 0, Y: 0 } };
  const ROOTS = { brukkarg: { rootTraps: true } } as const;
  /** Ticks each creep was held, by id. */
  const holds = (battle: Battle, ticks = 5 * TICKS_PER_SECOND): Map<number, number> => {
    const out = new Map<number, number>();
    run(battle, ticks, () => {
      for (const creep of held(battle)) out.set(creep.id, (out.get(creep.id) ?? 0) + 1);
    });
    return out;
  };

  it("hold every monster on foot they leave alive for 3 s, though the trap is gone", () => {
    const battle = battleOf(TRAP, ROOTS);
    battle.apply(fling({ C12: 5 }, 10, 10));
    const ticks = [...holds(battle).values()];
    expect(ticks).toHaveLength(5);
    for (const one of ticks) expect(Math.abs(one - 3 * TICKS_PER_SECOND)).toBeLessThanOrEqual(1);
  });

  it("never hold a monster the blast kills", () => {
    const battle = battleOf(traps(24), ROOTS);
    battle.apply(fling({ C1: 20, C12: 1 }, 10, 10));
    const rooted = new Set<number>();
    const dead = new Set<number>();
    run(battle, 5 * TICKS_PER_SECOND, () => {
      for (const event of battle.recentEvents(battle.tick - 1)) {
        if (event.kind === "root") rooted.add(event.creepId);
      }
      const alive = new Set(battle.creeps().map((creep) => creep.id));
      for (const creep of held(battle)) expect(creep.hp).toBeGreaterThan(0);
      for (const id of rooted) if (!alive.has(id)) dead.add(id);
    });
    // The Pokeys fall to the first blast; the D.A.V.E. outlives it and is held.
    expect(battle.creeps()).toHaveLength(1);
    expect(rooted.size).toBe(1);
    expect(dead.size).toBe(0);
  });

  it("hold a champion half as long", () => {
    const battle = battleOf(traps(117), ROOTS);
    battle.apply(champion(1, 10, 10));
    const ticks = [...holds(battle).values()];
    expect(ticks).toHaveLength(1);
    expect(Math.abs(ticks[0]! - 1.5 * TICKS_PER_SECOND)).toBeLessThanOrEqual(1);
  });

  it("hold no flyer, and nobody in any other yard", () => {
    const flyers = battleOf(traps(24), ROOTS);
    flyers.apply(fling({ C14: 3, C12: 1 }, 10, 10));
    const caught = holds(flyers);
    expect(caught.size).toBe(1);
    const plain = battleOf(traps(24), { brukkarg: { twinTesla: true } });
    plain.apply(fling({ C12: 5 }, 10, 10));
    expect(holds(plain).size).toBe(0);
  });
});

describe("the table of yards", () => {
  it("keeps each power from the yard that first shows it (owner)", () => {
    expect(BRUKKARG_YARD_POWERS).toEqual({
      "901": { twinTesla: true, rootTraps: true },
      "902": { twinTesla: true, burningLaser: true, rootTraps: true, mist: 0.02 },
      "903": { twinTesla: true, burningLaser: true, rootTraps: true, mist: 0.03 },
      "904": { twinTesla: true, burningLaser: true, rootTraps: true, mist: 0.04 },
      "905": { twinTesla: true, burningLaser: true, rootTraps: true, mist: 0.025 },
      // The bonus yards (owner, 24 Dec 2026): exactly as the fifth.
      "916": { twinTesla: true, burningLaser: true, rootTraps: true, mist: 0.025 },
      "917": { twinTesla: true, burningLaser: true, rootTraps: true, mist: 0.025 },
      "918": { twinTesla: true, burningLaser: true, rootTraps: true, mist: 0.025 },
    });
    expect(brukkargPowersOf(904)?.mist).toBe(0.04);
    // Creature Carnage, a player's yard, nothing at all.
    for (const other of ["906", "915", "1234", "constructor", undefined, null]) {
      expect(brukkargPowersOf(other)).toBeUndefined();
    }
  });
});

describe("Brukkarg's catapult", () => {
  const shot = (id: string, t = 0): RaidEvent => ({
    kind: "raid",
    t,
    x: 0,
    y: 0,
    r: 0,
    monsters: {},
    shot: id,
  });
  const pokey: RaidEvent = { kind: "raid", t: 0, x: 900, y: 900, r: 0, monsters: { C12: 1 } };
  const cannon = (id: number, X: number, Y: number, l = 10) => ({ id, t: 20, l, X, Y });
  /** Two Cannons in the west, three in the east. */
  const YARD: CombatBuildingDataMap = {
    "1": cannon(1, -400, 0),
    "2": cannon(2, -400, 80),
    "3": cannon(3, 300, 0),
    "4": cannon(4, 300, 80),
    "5": cannon(5, 380, 0),
  };
  const raid = (buildings: CombatBuildingDataMap): Battle =>
    battleOf(buildings, { raid: true, raidSpawnsUntil: 3_000 });

  it("is a real Catapult shot by the Town Hall hit", () => {
    const row = (kind: "twig" | "pebble" | "goo") =>
      [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((hall) => catapultBomb(kind, hall)).join(" ");
    expect(row("twig")).toBe("tw0 tw0 tw1 tw1 tw1 tw1 tw2 tw2 tw2 tw2");
    expect(row("pebble")).toBe("pb0 pb0 pb1 pb1 pb1 pb1 pb2 pb2 pb3 pb3");
    expect(row("goo")).toBe("gj0 gj0 gj1 gj1 gj1 gj1 gj2 gj2 gj3 gj3");
    for (const id of `${row("twig")} ${row("pebble")} ${row("goo")}`.split(" ")) {
      expect(BOMBS.some((bomb) => bomb.id === id)).toBe(true);
    }
  });

  it("marks the biggest group of towers, and lands there 3 s later at its real damage", () => {
    const battle = raid(YARD);
    battle.apply(pokey);
    battle.apply(shot("pb1"));
    const [aim] = battle.catapultShots!();
    expect(aim).toMatchObject({ id: "pb1", aimedAt: 0, firesAt: 3 * TICKS_PER_SECOND });
    run(battle, CATAPULT_WARN_TICKS - 1);
    expect(battle.state().health).toEqual({});
    run(battle, 1);
    // 9,000 in 200 pieces of 45, a tower taking nine tenths of each: 40.
    for (const id of [3, 4, 5]) expect(battle.state().health[id]).toBe(maxHp(20, 10) - 8_000);
    for (const id of [1, 2]) expect(battle.state().health[id]).toBeUndefined();
  });

  it("gives back its own damage after the wave, never the monsters'", () => {
    const alone = raid(YARD);
    alone.apply(pokey);
    alone.apply(shot("pb1"));
    run(alone, CATAPULT_WARN_TICKS);
    expect(Object.keys(alone.state().health)).toEqual(["3", "4", "5"]);
    expect(alone.healthWithoutCatapult!()).toEqual({});

    const battle = raid(YARD);
    battle.apply({ ...pokey, x: 420, y: 60, monsters: { C12: 6 } });
    let ran = 0;
    while (!battle.state().health[5] && ran < 3_000) ran += (run(battle, 1), 1);
    run(battle, 40);
    const byMonsters = battle.state().health;
    expect(byMonsters[5]).toBeLessThan(maxHp(20, 10));
    expect(battle.healthWithoutCatapult!()).toEqual(byMonsters);
    battle.apply(shot("pb1"));
    run(battle, CATAPULT_WARN_TICKS);
    const { health } = battle.state();
    const left = battle.healthWithoutCatapult!();
    expect(left[5]).toBeLessThanOrEqual(byMonsters[5]!);
    expect(left[5]! - health[5]!).toBe(8_000);
    expect(health[4]).toBeLessThan(maxHp(20, 10));
  });

  it("aims a second shot at the biggest group still standing then", () => {
    const weak: CombatBuildingDataMap = Object.fromEntries(
      Object.entries(YARD).map(([key, one]) => [key, { ...one, l: 1 }]),
    );
    const battle = raid(weak);
    battle.apply(pokey);
    battle.apply(shot("pb3"));
    run(battle, 5 * TICKS_PER_SECOND);
    expect(battle.state().destroyedIds).toEqual([3, 4, 5]);
    battle.apply(shot("pb3"));
    run(battle, 5 * TICKS_PER_SECOND);
    expect(battle.state().destroyedIds).toEqual([1, 2, 3, 4, 5]);
    // Nothing left to aim at: he holds his fire.
    battle.apply(shot("pb3"));
    expect(battle.catapultShots!()).toHaveLength(2);
  });

  it("jams half as long, as in any player's yard", () => {
    const battle = raid(YARD);
    battle.apply(pokey);
    battle.apply(shot("gj1"));
    let jammed = 0;
    run(battle, 20 * TICKS_PER_SECOND, () => {
      if (battle.abilityMarks!().jammed!.includes(3)) jammed += 1;
    });
    expect(Math.round(jammed / TICKS_PER_SECOND)).toBe(5);
  });

  it("holds the raid open until it is fired, and replays to the same end", () => {
    const events: RaidEvent[] = [
      { ...pokey, x: 330, y: 60, monsters: { C1: 1 } },
      shot("tw1", 800),
      shot("pb1", 1_600),
    ];
    expect(raidSpawnsUntilOf(events)).toBe(1_600 + CATAPULT_WARN_TICKS);
    const buildingdata = { ...HALL, ...YARD };
    const replay = () => replayAttack({ buildingdata, log: { v: 1, seed: 9, events }, raid: true });
    const one = replay();
    expect(one.ticks).toBeGreaterThan(1_600 + CATAPULT_WARN_TICKS);
    expect(Object.keys(one.health).length).toBeGreaterThan(0);
    expect(replay().digest).toBe(one.digest);
  });

  it("never fires in an attack", () => {
    const battle = battleOf(YARD);
    battle.apply(shot("pb3"));
    expect(battle.catapultShots!()).toEqual([]);
  });
});
