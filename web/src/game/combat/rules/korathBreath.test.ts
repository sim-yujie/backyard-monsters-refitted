import { describe, expect, it } from "vitest";

import { powerForAbilities } from "./championAbilities.js";
import {
  KORATH_BREATH_DELAY_MULTIPLIER,
  KORATH_BREATH_HIT_TICKS,
  KORATH_FIREBALL_DIVISOR,
  KORATH_ID,
  enrageMultiplier,
  korathBreathDamage,
  korathBreathDelay,
} from "./champions.js";
import { cagedChampions } from "./defence.js";
import { MONSTER_SPEED_BUFF, createBattle, type BattleOptions, type BattleVisualEvent } from "./engine.js";
import { TICKS_PER_SECOND, championAttackDelay, championStat, championStatWithFood } from "./stats.js";
import { buildEngineYard } from "./yard.js";
import type { CombatBuildingDataMap } from "./types.js";

/**
 * Korath's Breath of Fire pace (owner, 5 Dec 2026, Review Desk
 * korath-breath3d-r2: "Yes, build it now (for beta 11)"): a breath every 130
 * ticks (1.6 times his real 81-tick blow gap, rounded) on its own timer,
 * landing 22 ticks (275 ms) after he breathes on the flyer wherever it is,
 * each dealing what his quarter-damage fireballs dealt over that time, so his
 * damage a second at a flyer is what it was. His punches at the ground keep
 * their swing timer. Krampus's Ice Shards (`krampusShards.test.ts`) are the
 * model.
 */

type Battle = ReturnType<typeof createBattle>;
type Hit = Extract<BattleVisualEvent, { kind: "hit" }>;
type Hurt = Extract<BattleVisualEvent, { kind: "hurt" }>;

/** His blow gap at levels 3 and up: an 80-tick delay plus the tick that swings. */
const BLOW_GAP = championAttackDelay(KORATH_ID, 6) + 1;
/** Every power he has: Burn, Breath of Fire, Fists of Doom. */
const POWER = powerForAbilities(KORATH_ID, 3);

/** The Champion Arena's emptied yard (`baiter/arena.ts`): the cage and a Town Hall. */
const ARENA: CombatBuildingDataMap = {
  "1": { id: 1, t: 114, l: 1, X: 0, Y: 0 },
  "2": { id: 2, t: 14, l: 10, X: 400, Y: 400 },
};

const yardOf = (buildings: CombatBuildingDataMap = ARENA) =>
  buildEngineYard({ buildingdata: buildings, buildinghealthdata: {}, resources: { r1: 1_000_000, r2: 0, r3: 0, r4: 0 } });

/** A caged Korath at `level`, fed `fb`, with every power, in the arena. */
const caged = (level: number, fb = 0, extra: Partial<BattleOptions> = {}, hp?: number): Battle =>
  createBattle(yardOf(), {
    seed: 7,
    levels: { C8: 6, C14: 6, C16: 6, C19: 6 },
    defenderLevels: {},
    defenderChampions: cagedChampions([
      {
        t: 4,
        l: level,
        pl: POWER,
        fb,
        hp: hp ?? championStatWithFood(KORATH_ID, "health", level, fb),
        status: 0,
        ft: 0,
        fd: 0,
      },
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
  /** Each flyer's yard position by tick. */
  readonly at: Map<string, { ix: number; iy: number }>;
}

/** Plays `seconds`, logging Korath on `friendly`'s side. `each` runs after every step. */
const play = (battle: Battle, friendly: boolean, seconds: number, each: (log: Log, korath: number) => void = () => {}): Log => {
  const log: Log = { hits: [], hurts: [], deaths: new Map(), at: new Map() };
  const flyers = new Set<number>();
  let korath = -1;
  for (let step = 0; step < seconds * TICKS_PER_SECOND && !battle.over(); step += 1) {
    const before = battle.tick;
    battle.step();
    if (korath < 0) {
      korath = battle.creeps().find((c) => c.monsterId === KORATH_ID && c.friendly === friendly)?.id ?? -1;
    }
    for (const creep of battle.creeps()) {
      if (!creep.flying) continue;
      flyers.add(creep.id);
      log.at.set(`${creep.id}@${battle.tick}`, { ix: creep.ix, iy: creep.iy });
    }
    for (const event of battle.recentEvents(before)) {
      if (event.kind === "hit" && event.creepId === korath && event.creepTargetId >= 0) {
        log.hits.push({ ...event, flyer: flyers.has(event.creepTargetId) });
      } else if (event.kind === "hurt") {
        log.hurts.push(event);
      } else if (event.kind === "death") {
        log.deaths.set(event.creepId, event.tick);
      }
    }
    each(log, korath);
  }
  return log;
};

const gaps = (ticks: readonly number[]): number[] => ticks.slice(1).map((tick, at) => tick - ticks[at]!);

/** The hurts on `creepId` at `tick`. */
const hurtsAt = (log: Log, creepId: number, tick: number): Hurt[] =>
  log.hurts.filter((hurt) => hurt.creepId === creepId && hurt.tick === tick);

/** A breath's damage at `level`, fed `fb`, with plain pace. */
const breathAt = (level: number, fb = 0): number =>
  korathBreathDamage(championStatWithFood(KORATH_ID, "damage", level, fb), 130, BLOW_GAP);

describe("the Breath of Fire's numbers (champions.ts)", () => {
  it("breathes every 130 ticks (1.6 x his 81-tick blow gap, rounded) and hits 22 ticks (275 ms) after", () => {
    expect(BLOW_GAP).toBe(81);
    expect(KORATH_BREATH_DELAY_MULTIPLIER).toBe(1.6);
    expect(korathBreathDelay(BLOW_GAP)).toBe(130);
    expect(KORATH_BREATH_HIT_TICKS).toBe(22);
    expect((KORATH_BREATH_HIT_TICKS * 1000) / TICKS_PER_SECOND).toBe(275);
  });

  it("deals 1524 / 2006 / 2608 a breath unfed at levels 4 / 5 / 6 (950 / 1250 / 1625 a fireball before)", () => {
    expect([4, 5, 6].map((level) => breathAt(level))).toEqual([1524, 2006, 2608]);
  });

  it("keeps his damage a second at a flyer what it was, fed or not, at every pace", () => {
    for (const level of [4, 5, 6]) {
      for (const fb of [0, 1, 2, 3]) {
        const damage = championStatWithFood(KORATH_ID, "damage", level, fb);
        const quarter = Math.trunc(damage / KORATH_FIREBALL_DIVISOR);
        // Plain, the Monster Speed Buff, a level 6 Fomor's enrage, and both.
        for (const boost of [1, MONSTER_SPEED_BUFF, enrageMultiplier(0.6), MONSTER_SPEED_BUFF * enrageMultiplier(0.6)]) {
          const blowGap = Math.trunc(championAttackDelay(KORATH_ID, level) / boost) + 1;
          const gap = korathBreathDelay(blowGap);
          const breath = korathBreathDamage(damage, gap, blowGap);
          // The breath's damage a tick is the fireball's, less under one point of damage a breath.
          expect(quarter / blowGap - breath / gap).toBeGreaterThanOrEqual(0);
          expect(quarter / blowGap - breath / gap).toBeLessThan(1 / gap);
        }
      }
    }
  });
});

describe("a caged Korath's breath at an attacking Fomor", () => {
  it.each([4, 5, 6])("level %i: a breath every 130 ticks, landing 22 ticks later for its whole damage, none on the breath", (level) => {
    const battle = caged(level);
    flingFomor(battle);
    const log = play(battle, true, 15);
    const breath = breathAt(level);
    const shots = log.hits.filter((hit) => hit.flyer);
    expect(shots.length).toBeGreaterThanOrEqual(6);
    expect(new Set(gaps(shots.map((shot) => shot.tick)))).toEqual(new Set([130]));
    for (const shot of shots) {
      // The breath deals nothing on its own tick: no hit amount, no breath-sized wound.
      expect(shot.amount).toBe(0);
      expect(hurtsAt(log, shot.creepTargetId, shot.tick).some((hurt) => hurt.amount === breath)).toBe(false);
      if (shot.tick + KORATH_BREATH_HIT_TICKS > battle.tick) continue;
      expect(hurtsAt(log, shot.creepTargetId, shot.tick + KORATH_BREATH_HIT_TICKS).map((hurt) => hurt.amount)).toContain(breath);
    }
  });

  it("fed: a fed level 6 Korath's breath carries his food bonus (7500 damage: 3009 a breath)", () => {
    const battle = caged(6, 3);
    flingFomor(battle);
    const log = play(battle, true, 6);
    const shot = log.hits.find((hit) => hit.flyer)!;
    expect(breathAt(6, 3)).toBe(Math.trunc((Math.trunc(7500 / 4) * 130) / 81));
    expect(breathAt(6, 3)).toBe(3009);
    expect(hurtsAt(log, shot.creepTargetId, shot.tick + KORATH_BREATH_HIT_TICKS).map((hurt) => hurt.amount)).toContain(3009);
  });

  it("speeds up with his swing: 1.6 x his buffed blow gap (trunc(80 / 1.5) + 1 = 54, so 86) with the Monster Speed Buff", () => {
    const speed: Partial<BattleOptions> = { buffs: { defender: { monsterSpeed: true } } };
    // His blows with the buff, at ground monsters: every 54 ticks.
    const ground = caged(6, 0, speed);
    ground.apply({ kind: "fling", t: 0, x: 150, y: 150, r: 40, monsters: { C19: 4 } });
    const blowGaps = gaps(play(ground, true, 30).hits.filter((hit) => !hit.flyer).map((hit) => hit.tick));
    expect(Math.min(...blowGaps)).toBe(54);
    const battle = caged(6, 0, speed);
    flingFomor(battle);
    const log = play(battle, true, 15);
    const shots = log.hits.filter((hit) => hit.flyer);
    expect(shots.length).toBeGreaterThanOrEqual(8);
    expect(new Set(gaps(shots.map((shot) => shot.tick)))).toEqual(new Set([86]));
    const breath = korathBreathDamage(championStat(KORATH_ID, "damage", 6), 86, 54);
    expect(breath).toBe(2587);
    expect(hurtsAt(log, shots[0]!.creepTargetId, shots[0]!.tick + KORATH_BREATH_HIT_TICKS).map((hurt) => hurt.amount)).toContain(
      breath,
    );
  });

  it("deals the fireballs' damage a second over a long fight", () => {
    // A Fomor with health to spare: only the breaths (and the flame they light) wound it.
    const battle = caged(6);
    flingFomor(battle, 10_000_000);
    const log = play(battle, true, 40);
    const shots = log.hits.filter((hit) => hit.flyer);
    const fomor = shots[0]!.creepTargetId;
    const breath = breathAt(6);
    const landed = log.hurts.filter((hurt) => hurt.creepId === fomor && hurt.amount === breath);
    const first = landed[0]!.tick;
    const last = landed[landed.length - 1]!.tick;
    // Breath damage a tick, landing to landing, against a fireball every 81 ticks before.
    const perTick = ((landed.length - 1) * breath) / (last - first);
    const before = Math.trunc(championStat(KORATH_ID, "damage", 6) / 4) / BLOW_GAP;
    expect(Math.abs(perTick - before) / before).toBeLessThan(0.001);
  });

  it("is wasted on a flyer that dies before it lands", () => {
    // Health for the first breath and three ticks of the flame it lights (every 40 ticks from its landing):
    // the third, 120 ticks after the landing, kills it after the second breath (130 after the first) and
    // before that breath lands (22 later).
    const breath = breathAt(6);
    const flame = championStat(KORATH_ID, "damage", 6) * 0.1;
    const battle = caged(6);
    flingFomor(battle, breath + 3 * flame - 1);
    const log = play(battle, true, 15);
    const shots = log.hits.filter((hit) => hit.flyer);
    expect(shots).toHaveLength(2);
    const fomor = shots[0]!.creepTargetId;
    const died = log.deaths.get(fomor)!;
    expect(died).toBeGreaterThan(shots[1]!.tick);
    expect(died).toBeLessThan(shots[1]!.tick + KORATH_BREATH_HIT_TICKS);
    // Its wounds: the first breath, then the flame; nothing from the second breath.
    expect(log.hurts.filter((hurt) => hurt.creepId === fomor && hurt.amount === breath)).toHaveLength(1);
    expect(log.hurts.filter((hurt) => hurt.creepId === fomor && hurt.tick > died)).toEqual([]);
  });

  it("still lands after he has fallen: one breathed before he dies hits all the same", () => {
    // Little health: Fomor's quick shots kill him soon after his first breath.
    const battle = caged(6, 0, {}, 250);
    flingFomor(battle);
    let korath = -1;
    const log = play(battle, true, 5, (_seen, id) => {
      korath = id;
    });
    const shots = log.hits.filter((hit) => hit.flyer);
    expect(shots).toHaveLength(1);
    const died = log.deaths.get(korath);
    expect(died).toBeGreaterThan(shots[0]!.tick);
    expect(died).toBeLessThan(shots[0]!.tick + KORATH_BREATH_HIT_TICKS);
    expect(hurtsAt(log, shots[0]!.creepTargetId, shots[0]!.tick + KORATH_BREATH_HIT_TICKS).map((hurt) => hurt.amount)).toContain(
      breathAt(6),
    );
  });

  it("is wasted on a flyer that has left the field before it lands", () => {
    const battle = caged(6);
    flingFomor(battle);
    let shot: Hit | undefined;
    const log = play(battle, true, 5, (seen) => {
      if (shot || !seen.hits.some((hit) => hit.flyer)) return;
      shot = seen.hits.find((hit) => hit.flyer);
      // Fomor called back the tick Korath breathed at it.
      battle.apply({ kind: "championRetreat", t: battle.tick, c: 3 });
    });
    expect(shot).toBeDefined();
    expect(log.hurts.filter((hurt) => hurt.creepId === shot!.creepTargetId)).toEqual([]);
  });
});

describe("an attacking Korath's breath", () => {
  /** A bunker of Teratorns by the Town Hall, Bandos that draw them, and Korath beside (`flyerReach.test.ts`). */
  const teratorns = (): Battle => {
    const battle = createBattle(
      yardOf({ ...ARENA, "3": { id: 3, t: 22, l: 3, X: 280, Y: 400 } }),
      { seed: 7, levels: { C8: 6 }, defenderLevels: {}, defenderChampions: [], bunkers: { 3: { C14: 4 } }, wildChampions: true },
    );
    battle.apply({ kind: "fling", t: 0, x: 350, y: 200, r: 60, monsters: { C8: 8 } });
    battle.apply({ kind: "fling", t: 0, x: 100, y: 500, r: 60, monsters: {}, champion: { t: 4, l: 6, pl: POWER, fb: 0 } });
    return battle;
  };

  it("cannot miss: the hit lands 22 ticks later on the same flyer, wherever it has flown", () => {
    const log = play(teratorns(), false, 10);
    const shot = log.hits.find((hit) => hit.flyer);
    expect(shot).toBeDefined();
    const lands = shot!.tick + KORATH_BREATH_HIT_TICKS;
    const hit = hurtsAt(log, shot!.creepTargetId, lands)[0];
    expect(hit).toBeDefined();
    // Where it had flown on to by then, not where it was breathed at.
    const before = log.at.get(`${shot!.creepTargetId}@${lands - 1}`)!;
    expect(Math.hypot(hit!.ix - before.ix, hit!.iy - before.iy)).toBeLessThan(3);
    expect(Math.hypot(hit!.ix - shot!.targetIx, hit!.iy - shot!.targetIy)).toBeGreaterThan(5);
    // Nothing on the breath's tick.
    expect(hurtsAt(log, shot!.creepTargetId, shot!.tick)).toEqual([]);
  });

  it("still lands once he has left the field (called back on the breath's tick)", () => {
    const battle = createBattle(yardOf(), {
      seed: 7,
      levels: {},
      defenderLevels: {},
      defenderChampions: cagedChampions([
        { t: 3, l: 6, pl: 0, fb: 0, hp: championStat("G3", "health", 6), status: 0, ft: 0, fd: 0 },
      ]),
      wildChampions: true,
    });
    battle.apply({ kind: "fling", t: 0, x: 250, y: 250, r: 60, monsters: {}, champion: { t: 4, l: 6, pl: POWER, fb: 0 } });
    let shot: Hit | undefined;
    const log = play(battle, false, 10, (seen) => {
      if (shot) return;
      shot = seen.hits.find((hit) => hit.flyer);
      if (shot) battle.apply({ kind: "championRetreat", t: battle.tick, c: 4 });
    });
    expect(shot).toBeDefined();
    expect(battle.creeps().some((creep) => creep.monsterId === KORATH_ID)).toBe(false);
    expect(hurtsAt(log, shot!.creepTargetId, shot!.tick + KORATH_BREATH_HIT_TICKS).map((hurt) => hurt.amount)).toContain(
      breathAt(6),
    );
  });
});

describe("his punches keep their own timer", () => {
  it("punches ground monsters every 81 ticks as before, the blow landing on the swing", () => {
    const battle = caged(6);
    battle.apply({ kind: "fling", t: 0, x: 150, y: 150, r: 40, monsters: { C19: 4 } });
    const log = play(battle, true, 30);
    const blows = log.hits.filter((hit) => !hit.flyer);
    expect(blows.length).toBeGreaterThanOrEqual(4);
    const steady = gaps(blows.map((blow) => blow.tick));
    expect(steady).toContain(BLOW_GAP);
    expect(Math.min(...steady)).toBe(BLOW_GAP);
    for (const blow of blows) {
      expect(blow.amount).toBeGreaterThan(0);
      expect(hurtsAt(log, blow.creepTargetId, blow.tick).map((hurt) => hurt.amount)).toContain(blow.amount);
    }
  });

  it("neither waits for the other: a breath comes the tick after a punch, and the breaths keep 130 apart", () => {
    const battle = caged(6);
    battle.apply({ kind: "fling", t: 0, x: 100, y: 100, r: 40, monsters: { C14: 1, C8: 6 } });
    const order = play(battle, true, 30).hits.map((hit) => ({ tick: hit.tick, breath: hit.flyer }));
    const after = order.findIndex((hit, at) => at > 0 && hit.breath && !order[at - 1]!.breath);
    expect(after).toBeGreaterThan(0);
    // A shared timer would hold the breath back a whole swing (81 ticks) after the punch.
    expect(order[after]!.tick - order[after - 1]!.tick).toBeLessThan(BLOW_GAP);
    expect(new Set(gaps(order.filter((hit) => hit.breath).map((hit) => hit.tick)))).toEqual(new Set([130]));
  });

  it("neither waits for the other: a punch lands sooner after a breath than a swing's wait", () => {
    // A lone flyer his first breath kills, among Bandos: he turns on them with his swing already wound down.
    const battle = caged(6);
    battle.apply({ kind: "fling", t: 0, x: 150, y: 150, r: 40, monsters: { C16: 1, C8: 6 } });
    const order = play(battle, true, 30).hits.map((hit) => ({ tick: hit.tick, breath: hit.flyer }));
    const after = order.findIndex((hit, at) => at > 0 && !hit.breath && order[at - 1]!.breath);
    expect(after).toBeGreaterThan(0);
    // A shared timer, or a breath that set his swing going again, would hold the punch back 81 ticks or more.
    expect(order[after]!.tick - order[after - 1]!.tick).toBeLessThan(BLOW_GAP);
  });
});
