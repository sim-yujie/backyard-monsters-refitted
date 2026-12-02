import { describe, expect, it } from "vitest";

import { powerForAbilities } from "./championAbilities.js";
import {
  KORATH_FIREBALL_DIVISOR,
  KORATH_ID,
  KRAMPUS_ID,
  KRAMPUS_SHARD_DELAY_MULTIPLIER,
  KRAMPUS_SHARD_HIT_TICKS,
  krampusShardDamage,
} from "./champions.js";
import { cagedChampions } from "./defence.js";
import { createBattle, type BattleOptions, type BattleVisualEvent } from "./engine.js";
import { CHAMPION_ATTACK_DELAY_DEFAULT, TICKS_PER_SECOND, championAttackDelay, championStat } from "./stats.js";
import { buildEngineYard } from "./yard.js";
import type { CombatBuildingDataMap } from "./types.js";

/**
 * Krampus's Ice Shards' pace (owner, 2 Dec 2026, Review Desk: "can we make
 * krampus ice shard attack slow, but increase damage? so overall DPS remains
 * the same, but with enough time to animate"; pace=x2, timer=own,
 * hit=cluster): a shard every 114 ticks (twice his real 57-tick blow gap) on its own timer, twice the
 * damage, landing 40 ticks (0.5 s) after the shot on the flyer wherever it
 * is. His blows at the ground keep their swing timer; Korath's fireball is
 * untouched.
 */

type Battle = ReturnType<typeof createBattle>;
type Hit = Extract<BattleVisualEvent, { kind: "hit" }>;
type Hurt = Extract<BattleVisualEvent, { kind: "hurt" }>;

/** The Champion Arena's emptied yard (`baiter/arena.ts`): the cage and a Town Hall. */
const ARENA: CombatBuildingDataMap = {
  "1": { id: 1, t: 114, l: 1, X: 0, Y: 0 },
  "2": { id: 2, t: 14, l: 10, X: 400, Y: 400 },
};

const yardOf = (buildings: CombatBuildingDataMap = ARENA) =>
  buildEngineYard({ buildingdata: buildings, buildinghealthdata: {}, resources: { r1: 1_000_000, r2: 0, r3: 0, r4: 0 } });

/** A caged champion `t` at `level` with power `pl`, in the arena. */
const caged = (t: number, level: number, pl = 0, extra: Partial<BattleOptions> = {}): Battle =>
  createBattle(yardOf(), {
    seed: 7,
    levels: { C8: 6, C14: 6, C16: 6, C19: 6 },
    defenderLevels: {},
    defenderChampions: cagedChampions([
      { t, l: level, pl, fb: 0, hp: championStat(`G${t}`, "health", level), status: 0, ft: 0, fd: 0 },
    ]),
    wildChampions: true,
    ...extra,
  });

/** An attacking Fomor (a flyer) with no unlocks, so nothing cuts the hits on it. */
const flingFomor = (battle: Battle, hp?: number): void =>
  battle.apply({
    kind: "fling",
    t: battle.tick,
    x: 250,
    y: 250,
    r: 60,
    monsters: {},
    champion: { t: 3, l: 6, pl: 0, fb: 0, ...(hp ? { hp } : {}) },
  });

interface Log {
  /** The champion's hits at creeps, with whether the target was a flyer. */
  readonly hits: Array<Hit & { flyer: boolean }>;
  readonly hurts: Hurt[];
  readonly deaths: Map<number, number>;
  /** Each creep's yard position by tick, for the flyers. */
  readonly at: Map<string, { ix: number; iy: number }>;
}

/** Plays `seconds`, logging the first champion on `friendly`'s side. `each` runs after every step. */
const play = (battle: Battle, friendly: boolean, seconds: number, each: (log: Log, champion: number) => void = () => {}): Log => {
  const log: Log = { hits: [], hurts: [], deaths: new Map(), at: new Map() };
  const flyers = new Set<number>();
  let champion = -1;
  for (let step = 0; step < seconds * TICKS_PER_SECOND && !battle.over(); step += 1) {
    const before = battle.tick;
    battle.step();
    if (champion < 0) champion = battle.creeps().find((c) => c.champion && c.friendly === friendly)?.id ?? -1;
    for (const creep of battle.creeps()) {
      if (!creep.flying) continue;
      flyers.add(creep.id);
      log.at.set(`${creep.id}@${battle.tick}`, { ix: creep.ix, iy: creep.iy });
    }
    for (const event of battle.recentEvents(before)) {
      if (event.kind === "hit" && event.creepId === champion && event.creepTargetId >= 0) {
        log.hits.push({ ...event, flyer: flyers.has(event.creepTargetId) });
      } else if (event.kind === "hurt") {
        log.hurts.push(event);
      } else if (event.kind === "death") {
        log.deaths.set(event.creepId, event.tick);
      }
    }
    each(log, champion);
  }
  return log;
};

const gaps = (ticks: readonly number[]): number[] => ticks.slice(1).map((tick, at) => tick - ticks[at]!);

/** The hurts on `creepId` at `tick`. */
const hurtsAt = (log: Log, creepId: number, tick: number): Hurt[] =>
  log.hurts.filter((hurt) => hurt.creepId === creepId && hurt.tick === tick);

describe("the Ice Shards' numbers (champions.ts)", () => {
  it("deal twice the fireball's quarter: 1924 / 2200 / 2336 at levels 4 / 5 / 6", () => {
    expect([4, 5, 6].map((level) => krampusShardDamage(championStat(KRAMPUS_ID, "damage", level)))).toEqual([
      1924, 2200, 2336,
    ]);
  });

  it("fire every 114 ticks (twice his 57-tick blow gap) and hit 40 ticks (0.5 s) after the shot", () => {
    expect(KRAMPUS_SHARD_DELAY_MULTIPLIER * (CHAMPION_ATTACK_DELAY_DEFAULT + 1)).toBe(114);
    expect(KRAMPUS_SHARD_HIT_TICKS).toBe(40);
  });

  it("keep his damage a second at a flyer what it was: twice the damage, half as often", () => {
    for (const level of [4, 5, 6]) {
      const damage = championStat(KRAMPUS_ID, "damage", level);
      const before = Math.trunc(damage / KORATH_FIREBALL_DIVISOR) / (CHAMPION_ATTACK_DELAY_DEFAULT + 1);
      expect(krampusShardDamage(damage) / 114).toBeCloseTo(before, 10);
    }
  });

  it("leave Korath's fireball a quarter of his damage", () => {
    expect(KORATH_FIREBALL_DIVISOR).toBe(4);
  });
});

describe("a caged Krampus's Ice Shards at an attacking Fomor", () => {
  it.each([
    [4, 1924],
    [5, 2200],
    [6, 2336],
  ])("level %i: a shard every 114 ticks, each hitting for %i 40 ticks after the shot, none on the shot", (level, shard) => {
    const battle = caged(6, level);
    flingFomor(battle);
    const log = play(battle, true, 15);
    const shots = log.hits.filter((hit) => hit.flyer);
    expect(shots.length).toBeGreaterThanOrEqual(8);
    expect(new Set(gaps(shots.map((shot) => shot.tick)))).toEqual(new Set([114]));
    for (const shot of shots) {
      // The shot deals nothing on its own tick: no hit amount, no shard-sized wound.
      expect(shot.amount).toBe(0);
      expect(hurtsAt(log, shot.creepTargetId, shot.tick).some((hurt) => hurt.amount === shard)).toBe(false);
      if (shot.tick + KRAMPUS_SHARD_HIT_TICKS > battle.tick) continue;
      expect(hurtsAt(log, shot.creepTargetId, shot.tick + KRAMPUS_SHARD_HIT_TICKS).map((hurt) => hurt.amount)).toContain(
        shard,
      );
    }
  });

  it("speeds up with his swing: twice his buffed blow gap (2 x 38 = 76) with the Monster Speed Buff", () => {
    const speed: Partial<BattleOptions> = { buffs: { defender: { monsterSpeed: true } } };
    // His blows with the buff, at ground monsters: every trunc(56 / 1.5) + 1 = 38 ticks.
    const ground = caged(6, 6, 0, speed);
    ground.apply({ kind: "fling", t: 0, x: 150, y: 150, r: 40, monsters: { C19: 4 } });
    const blowGaps = gaps(play(ground, true, 30).hits.filter((hit) => !hit.flyer).map((hit) => hit.tick));
    expect(Math.min(...blowGaps)).toBe(38);
    const battle = caged(6, 6, 0, speed);
    flingFomor(battle);
    const shots = play(battle, true, 15).hits.filter((hit) => hit.flyer);
    expect(shots.length).toBeGreaterThanOrEqual(8);
    expect(new Set(gaps(shots.map((shot) => shot.tick)))).toEqual(new Set([2 * 38]));
  });

  it("is wasted on a flyer that dies before it lands", () => {
    // 2500 health: the first shard (2336) leaves 164, its frostbite (701 a second) kills it 80 ticks after
    // it landed, between the second shot (114 after the first) and that shot's hit (40 later).
    const battle = caged(6, 6);
    flingFomor(battle, 2500);
    const log = play(battle, true, 15);
    const shots = log.hits.filter((hit) => hit.flyer);
    expect(shots).toHaveLength(2);
    const fomor = shots[0]!.creepTargetId;
    const died = log.deaths.get(fomor);
    expect(died).toBeGreaterThan(shots[1]!.tick);
    expect(died).toBeLessThan(shots[1]!.tick + KRAMPUS_SHARD_HIT_TICKS);
    // Its wounds: the first shard, then the frostbite that killed it; nothing from the second.
    expect(log.hurts.filter((hurt) => hurt.creepId === fomor).map((hurt) => [hurt.tick, Math.round(hurt.amount)])).toEqual([
      [shots[0]!.tick + KRAMPUS_SHARD_HIT_TICKS, 2336],
      [died, 164],
    ]);
  });

  it("still lands after he has fallen: one fired before he dies hits all the same", () => {
    // 400 health: Fomor's quick shots kill him 23 ticks after his first shard.
    const battle = createBattle(yardOf(), {
      seed: 7,
      levels: {},
      defenderLevels: {},
      defenderChampions: cagedChampions([{ t: 6, l: 6, pl: 0, fb: 0, hp: 400, status: 0, ft: 0, fd: 0 }]),
      wildChampions: true,
    });
    flingFomor(battle);
    let krampus = -1;
    const log = play(battle, true, 5, (_seen, champion) => {
      krampus = champion;
    });
    const shots = log.hits.filter((hit) => hit.flyer);
    expect(shots).toHaveLength(1);
    const died = log.deaths.get(krampus);
    expect(died).toBeGreaterThan(shots[0]!.tick);
    expect(died).toBeLessThan(shots[0]!.tick + KRAMPUS_SHARD_HIT_TICKS);
    expect(hurtsAt(log, shots[0]!.creepTargetId, shots[0]!.tick + KRAMPUS_SHARD_HIT_TICKS).map((hurt) => hurt.amount)).toContain(
      2336,
    );
  });

  it("is wasted on a flyer that has left the field before it lands", () => {
    const battle = caged(6, 6);
    flingFomor(battle);
    let shot: Hit | undefined;
    const log = play(battle, true, 5, (seen) => {
      if (shot || !seen.hits.some((hit) => hit.flyer)) return;
      shot = seen.hits.find((hit) => hit.flyer);
      // Fomor called back the tick Krampus shot it.
      battle.apply({ kind: "championRetreat", t: battle.tick, c: 3 });
    });
    expect(shot).toBeDefined();
    expect(log.hurts.filter((hurt) => hurt.creepId === shot!.creepTargetId)).toEqual([]);
  });
});

describe("an attacking Krampus's Ice Shards", () => {
  /** A bunker of Teratorns by the Town Hall, Bandos that draw them, and Krampus beside (`flyerReach.test.ts`). */
  const teratorns = (): Battle => {
    const battle = createBattle(
      yardOf({ ...ARENA, "3": { id: 3, t: 22, l: 3, X: 280, Y: 400 } }),
      { seed: 7, levels: { C8: 6 }, defenderLevels: {}, defenderChampions: [], bunkers: { 3: { C14: 4 } }, wildChampions: true },
    );
    battle.apply({ kind: "fling", t: 0, x: 350, y: 200, r: 60, monsters: { C8: 8 } });
    battle.apply({ kind: "fling", t: 0, x: 100, y: 500, r: 60, monsters: {}, champion: { t: 6, l: 6, pl: 0, fb: 0 } });
    return battle;
  };

  it("cannot miss: the hit lands 40 ticks later on the same flyer, wherever it has flown", () => {
    const log = play(teratorns(), false, 10);
    const shot = log.hits.find((hit) => hit.flyer);
    expect(shot).toBeDefined();
    const lands = shot!.tick + KRAMPUS_SHARD_HIT_TICKS;
    // The shard found it 40 ticks later (and killed it: a Teratorn has less health than a shard)...
    const hit = hurtsAt(log, shot!.creepTargetId, lands)[0];
    expect(hit).toBeDefined();
    expect(log.deaths.get(shot!.creepTargetId)).toBe(lands);
    // ...where it had flown on to, not where it was shot at: by it on the tick before, far from the shot's point.
    const before = log.at.get(`${shot!.creepTargetId}@${lands - 1}`)!;
    expect(Math.hypot(hit!.ix - before.ix, hit!.iy - before.iy)).toBeLessThan(3);
    expect(Math.hypot(hit!.ix - shot!.targetIx, hit!.iy - shot!.targetIy)).toBeGreaterThan(10);
    // Nothing on the shot tick.
    expect(hurtsAt(log, shot!.creepTargetId, shot!.tick)).toEqual([]);
  });

  it("still lands once he has left the field (called back on the shot's tick)", () => {
    const battle = createBattle(yardOf(), {
      seed: 7,
      levels: {},
      defenderLevels: {},
      defenderChampions: cagedChampions([
        { t: 3, l: 6, pl: 0, fb: 0, hp: championStat("G3", "health", 6), status: 0, ft: 0, fd: 0 },
      ]),
      wildChampions: true,
    });
    battle.apply({ kind: "fling", t: 0, x: 250, y: 250, r: 60, monsters: {}, champion: { t: 6, l: 6, pl: 0, fb: 0 } });
    let shot: Hit | undefined;
    const log = play(battle, false, 10, (seen) => {
      if (shot) return;
      shot = seen.hits.find((hit) => hit.flyer);
      if (shot) battle.apply({ kind: "championRetreat", t: battle.tick, c: 6 });
    });
    expect(shot).toBeDefined();
    expect(battle.creeps().some((creep) => creep.monsterId === KRAMPUS_ID)).toBe(false);
    expect(hurtsAt(log, shot!.creepTargetId, shot!.tick + KRAMPUS_SHARD_HIT_TICKS).map((hurt) => hurt.amount)).toContain(
      2336,
    );
  });
});

describe("his blows keep their own timer", () => {
  it("strikes ground monsters every 57 ticks as before, the blow landing on the swing", () => {
    const battle = caged(6, 6);
    battle.apply({ kind: "fling", t: 0, x: 150, y: 150, r: 40, monsters: { C14: 1, C19: 4 } });
    const log = play(battle, true, 30);
    const blows = log.hits.filter((hit) => !hit.flyer);
    expect(blows.length).toBeGreaterThanOrEqual(4);
    const steady = gaps(blows.map((blow) => blow.tick));
    // At the same foe the swing timer is today's: 56 ticks then the swing (57 apart); never faster.
    expect(steady).toContain(CHAMPION_ATTACK_DELAY_DEFAULT + 1);
    expect(Math.min(...steady)).toBe(CHAMPION_ATTACK_DELAY_DEFAULT + 1);
    for (const blow of blows) {
      expect(blow.amount).toBeGreaterThan(0);
      expect(hurtsAt(log, blow.creepTargetId, blow.tick).map((hurt) => hurt.amount)).toContain(blow.amount);
    }
  });

  it("neither waits for the other: a shard flies the tick after a blow", () => {
    const battle = caged(6, 6);
    battle.apply({ kind: "fling", t: 0, x: 150, y: 150, r: 40, monsters: { C14: 1, C8: 6 } });
    const log = play(battle, true, 30);
    const order = log.hits.map((hit) => ({ tick: hit.tick, shard: hit.flyer }));
    const after = order.findIndex((hit, at) => at > 0 && hit.shard && !order[at - 1]!.shard);
    expect(after).toBeGreaterThan(0);
    // A shared timer would hold the shard back a whole swing (57 ticks) after the blow.
    expect(order[after]!.tick - order[after - 1]!.tick).toBeLessThan(CHAMPION_ATTACK_DELAY_DEFAULT);
    // And the shards still keep their 114 between them.
    expect(new Set(gaps(order.filter((hit) => hit.shard).map((hit) => hit.tick)))).toEqual(new Set([114]));
  });

  it("neither waits for the other: a blow lands sooner after a shard than a swing's wait", () => {
    // A lone flyer his first shard kills, among Bandos: he turns on them with his swing already wound down.
    const battle = caged(6, 6);
    battle.apply({ kind: "fling", t: 0, x: 100, y: 100, r: 40, monsters: { C16: 1, C8: 6 } });
    const order = play(battle, true, 30).hits.map((hit) => ({ tick: hit.tick, shard: hit.flyer }));
    const after = order.findIndex((hit, at) => at > 0 && !hit.shard && order[at - 1]!.shard);
    expect(after).toBeGreaterThan(0);
    // A shared timer, or a shard that set his swing going again, would hold the blow back 57 ticks or more.
    expect(order[after]!.tick - order[after - 1]!.tick).toBeLessThan(CHAMPION_ATTACK_DELAY_DEFAULT + 1);
  });
});

describe("his swing winds on while he shoots flyers", () => {
  it("turned back on the ground after a blow and some shards, he strikes as soon as he is on his foe", () => {
    // A blow at a Bando, then shards at the Teratorn till it falls, then the Bandos again.
    const battle = caged(6, 6, 0, { seed: 1 });
    battle.apply({ kind: "fling", t: 0, x: 200, y: 200, r: 40, monsters: { C14: 1, C8: 6 } });
    const flyers = new Set<number>();
    /** The ticks he stood swinging at a ground foe, from his snapshot. */
    const atGround: number[] = [];
    const log = play(battle, true, 30, (_seen, champion) => {
      for (const creep of battle.creeps()) if (creep.flying) flyers.add(creep.id);
      const krampus = battle.creeps().find((creep) => creep.id === champion);
      if (krampus?.state === "attacking" && krampus.targetCreep >= 0 && !flyers.has(krampus.targetCreep)) {
        atGround.push(battle.tick);
      }
    });
    const order = log.hits.map((hit) => ({ tick: hit.tick, shard: hit.flyer }));
    // Blow, shard(s), blow.
    const back = order.findIndex((hit, at) => at > 1 && !hit.shard && order[at - 1]!.shard);
    expect(back).toBeGreaterThan(1);
    const shardsFrom = order.findIndex((hit) => hit.shard);
    expect(order[shardsFrom - 1]!.shard).toBe(false);
    // The shards outlasted a swing's wait, so his swing is wound down by the time he is back.
    expect(order[back - 1]!.tick - order[shardsFrom - 1]!.tick).toBeGreaterThan(CHAMPION_ATTACK_DELAY_DEFAULT + 1);
    // He strikes on the first tick he stands at his ground foe again: no 56 ticks of swing left over.
    const arrived = atGround.find((tick) => tick > order[back - 1]!.tick)!;
    expect(order[back]!.tick).toBe(arrived);
  });
});

describe("Korath's fireball is untouched", () => {
  it("hits a flyer for a quarter of his damage on the swing, on his swing timer (81 ticks apart)", () => {
    const battle = caged(4, 6, powerForAbilities(KORATH_ID, 3));
    flingFomor(battle);
    const log = play(battle, true, 10);
    const shots = log.hits.filter((hit) => hit.flyer);
    expect(shots.length).toBeGreaterThanOrEqual(4);
    expect(new Set(gaps(shots.map((shot) => shot.tick)))).toEqual(new Set([championAttackDelay(KORATH_ID, 6) + 1]));
    const quarter = Math.trunc(championStat(KORATH_ID, "damage", 6) / 4);
    for (const shot of shots) {
      expect(shot.amount).toBe(quarter);
      expect(hurtsAt(log, shot.creepTargetId, shot.tick).map((hurt) => hurt.amount)).toContain(quarter);
    }
  });
});
