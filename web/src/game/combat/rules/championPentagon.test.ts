import { describe, expect, it } from "vitest";

import { GROUND_SLAM_SECONDS, groundSlamTicks, powerForAbilities } from "./championAbilities.js";
import { immuneTo, type ImmuneFighter, type ImmuneTo } from "./champions.js";
import { cagedChampions } from "./defence.js";
import { createBattle, type BattleVisualEvent, type CreepSnapshot } from "./engine.js";
import { CHAMPION_MAX_FOOD_BONUS, TICKS_PER_SECOND, championStat, championStatWithFood } from "./stats.js";
import { buildEngineYard } from "./yard.js";
import type { CombatBuildingDataMap, Roster } from "./types.js";

/**
 * The champion pentagon (owner, 1 Dec 2026, beta 10): at level 6 with every
 * unlock each champion beats two and loses to two, through counters a player
 * can see. Ground Slam stuns 1 s on everything at every level and never
 * Krampus; Krampus has 2.75 times his health and damage; Drull's Obsidian
 * Hide keeps off burn, chill and frostbite; Korath's Burn power keeps off
 * chill and frostbite (`champions.ts` `immuneTo`).
 */

type Battle = ReturnType<typeof createBattle>;

const yardOf = (buildings: CombatBuildingDataMap) =>
  buildEngineYard({
    buildingdata: buildings,
    buildinghealthdata: {},
    resources: { r1: 1_000_000, r2: 0, r3: 0, r4: 0 },
  });

/** Steps up to `ticks` times, handing each tick's new visual events to `seen`; stops when it says so. */
const watch = (
  battle: Battle,
  ticks: number,
  seen: (events: readonly BattleVisualEvent[], battle: Battle) => boolean | void = () => {},
): void => {
  for (let step = 0; step < ticks && !battle.over(); step += 1) {
    const before = battle.tick;
    battle.step();
    if (seen(battle.recentEvents(before), battle) === true) return;
  }
};

/** A champion as a fight reads it: level 6, fed when it can be, with `unlocks` of its three. */
const fighter = (t: number, unlocks = 3, level = 6) => {
  const fb = t === 6 || level < 6 ? 0 : CHAMPION_MAX_FOOD_BONUS;
  const pl = t === 6 ? 0 : powerForAbilities(`G${t}`, unlocks);
  return { t, l: level, pl, fb, hp: championStatWithFood(`G${t}`, "health", level, fb), status: 0, ft: 0, fd: 0 };
};

/** The Champion Arena's emptied yard: the cage and a Town Hall (`baiter/arena.ts`), two ways round. */
const LAYOUTS = [
  { cage: [0, 0], hall: [400, 400] },
  { cage: [0, 0], hall: [-380, 120] },
] as const;
const DROPS = [
  [250, 250],
  [260, -60],
] as const;

/** Champion `attacker` dropped by the cage that champion `defender` waits in. */
const duel = (
  attacker: ReturnType<typeof fighter>,
  defender: ReturnType<typeof fighter>,
  { layout = 0, drop = 0, seed = 7 }: { layout?: number; drop?: number; seed?: number } = {},
): Battle => {
  const at = LAYOUTS[layout]!;
  const yard = yardOf({
    "1": { id: 1, t: 114, l: 1, X: at.cage[0], Y: at.cage[1] },
    "2": { id: 2, t: 14, l: 10, X: at.hall[0], Y: at.hall[1] },
  });
  const battle = createBattle(yard, {
    seed,
    defenderLevels: {},
    defenderChampions: cagedChampions([defender]),
    wildChampions: true,
  });
  const [x, y] = DROPS[drop]!;
  const { t, l, pl, fb } = attacker;
  battle.apply({ kind: "fling", t: 0, x, y, r: 60, monsters: {}, champion: { t, l, pl, fb } });
  return battle;
};

const championOf = (battle: Battle, friendly: boolean): CreepSnapshot | undefined =>
  battle.creeps().find((creep) => creep.champion && creep.friendly === friendly);

const immuneEvents = (events: readonly BattleVisualEvent[], what: ImmuneTo, creepId?: number) =>
  events.filter(
    (event) => event.kind === "immune" && event.what === what && (creepId === undefined || event.creepId === creepId),
  );

/** What a champion shows over a fight: the effects it wore at any tick, and the immune pops over it. */
interface Worn {
  burning: boolean;
  chilled: boolean;
  frostbitten: boolean;
  stunned: boolean;
  immune: Record<ImmuneTo, number>;
}

/** Watches `friendly`'s champion (the attacker's when false) for `ticks`, handing it to `each` every tick. */
const wornBy = (
  battle: Battle,
  friendly: boolean,
  ticks: number,
  each: (champion: CreepSnapshot) => void = () => {},
): Worn => {
  const worn: Worn = {
    burning: false,
    chilled: false,
    frostbitten: false,
    stunned: false,
    immune: { burn: 0, chill: 0, frostbite: 0, stun: 0 },
  };
  watch(battle, ticks, (events) => {
    const champion = championOf(battle, friendly);
    if (!champion) return;
    each(champion);
    worn.burning ||= champion.burning === true;
    worn.chilled ||= champion.chilled === true;
    worn.frostbitten ||= champion.frostbitten === true;
    worn.stunned ||= champion.stunned === true;
    for (const what of ["burn", "chill", "frostbite", "stun"] as const) {
      worn.immune[what] += immuneEvents(events, what, champion.id).length;
    }
  });
  return worn;
};

const NOTHING: Worn["immune"] = { burn: 0, chill: 0, frostbite: 0, stun: 0 };

/* ── Who shrugs off what ───────────────────────────────────────────────── */

describe("immuneTo (champions.ts)", () => {
  const champion = (monsterId: string, abilities = 0, power = 0): ImmuneFighter => ({
    monsterId,
    champion: true,
    abilities,
    power,
  });
  const all = (who: ImmuneFighter) =>
    (["burn", "chill", "frostbite", "stun"] as const).filter((what) => immuneTo(what, who));

  it("gives Drull burn, chill and frostbite once Obsidian Hide (his third) is unlocked", () => {
    expect(all(champion("G2", 3, 4))).toEqual(["burn", "chill", "frostbite"]);
    expect(all(champion("G2", 2, 3))).toEqual([]);
    expect(all(champion("G2", 0, 1))).toEqual([]);
  });

  it("gives Korath chill and frostbite with his Burn power, never burn", () => {
    for (const power of [1, 2, 3]) expect(all(champion("G4", 0, power))).toEqual(["chill", "frostbite"]);
    expect(all(champion("G4", 0, 0))).toEqual([]);
  });

  it("makes Krampus Unstoppable and nothing else", () => {
    expect(all(champion("G6"))).toEqual(["stun"]);
  });

  it("gives Gorgo, Fomor and Krallen nothing, whatever they hold", () => {
    for (const id of ["G1", "G3", "G5"]) expect(all(champion(id, 3, 4))).toEqual([]);
  });

  it("is for champions only", () => {
    expect(all({ monsterId: "G2", champion: false, abilities: 3, power: 4 })).toEqual([]);
    expect(all({ monsterId: "G6", champion: false, abilities: 0, power: 0 })).toEqual([]);
  });
});

/* ── Ground Slam: 1 s on everything at every level ─────────────────────── */

/** How many ticks in a row `stunned` holds from the first tick it does (0 when it never does). */
const stunStreak = (battle: Battle, ticks: number, stunned: (battle: Battle) => boolean): number => {
  let streak = 0;
  let started = false;
  watch(battle, ticks, () => {
    if (stunned(battle)) {
      started = true;
      streak += 1;
      return false;
    }
    return started;
  });
  return streak;
};

const LEVELS = [1, 2, 3, 4, 5, 6];

describe("Ground Slam", () => {
  it("lasts 1 s at every level (owner, 1 Dec 2026; was 1.5-3 s)", () => {
    expect(GROUND_SLAM_SECONDS).toEqual([1, 1, 1, 1, 1, 1]);
    for (const level of LEVELS) expect(groundSlamTicks(level)).toBe(TICKS_PER_SECOND);
  });

  const ONE_SECOND = TICKS_PER_SECOND;

  it.each(LEVELS)("stuns a tower 1 s at level %i", (level) => {
    const battle = createBattle(
      yardOf({
        "1": { id: 1, t: 14, l: 10, X: 400, Y: 400 },
        "2": { id: 2, t: 20, l: 4, X: 300, Y: 400 },
        "3": { id: 3, t: 20, l: 4, X: 400, Y: 300 },
      }),
      { seed: 3 },
    );
    battle.apply({ kind: "fling", t: 0, x: 250, y: 250, r: 60, monsters: {}, champion: { t: 1, l: level, pl: 4 } });
    const streak = stunStreak(battle, 8000, (current) => (current.abilityMarks?.().stunned.length ?? 0) > 0);
    expect(streak).toBe(ONE_SECOND);
  });

  it.each(LEVELS)("stuns a monster 1 s at level %i", (level) => {
    const battle = createBattle(
      yardOf({
        "1": { id: 1, t: 114, l: 1, X: 0, Y: 0 },
        "3": { id: 3, t: 14, l: 10, X: 160, Y: 160 },
      }),
      { seed: 4, levels: { C1: 6 }, defenderChampions: [{ t: 1, l: level, hp: championStat("G1", "health", level), pl: 4 }] },
    );
    battle.apply({ kind: "fling", t: 0, x: 200, y: 200, r: 30, monsters: { C1: 20 } });
    const streak = stunStreak(battle, 8000, (current) =>
      current.creeps().some((creep) => !creep.friendly && !creep.champion && creep.stunned),
    );
    expect(streak).toBe(ONE_SECOND);
  });

  it.each(LEVELS)("stuns a champion 1 s at level %i", (level) => {
    // A Drull of his level with no unlocks, so Gorgo lives to his 4th blow.
    const battle = duel(fighter(2, 0, level), fighter(1, 3, level));
    const streak = stunStreak(battle, 8000, (current) => championOf(current, false)?.stunned === true);
    expect(streak).toBe(ONE_SECOND);
  });

  it("never stuns Krampus, attacking or defending: he shows an immune pop instead", () => {
    const attacking = wornBy(duel(fighter(6, 0), fighter(1)), false, 6000);
    expect(attacking.stunned).toBe(false);
    expect(attacking.immune.stun).toBeGreaterThan(0);
    const defending = wornBy(duel(fighter(1), fighter(6, 0)), true, 6000);
    expect(defending.stunned).toBe(false);
    expect(defending.immune.stun).toBeGreaterThan(0);
  });
});

/* ── Krampus x2.75 ─────────────────────────────────────────────────────── */

describe("Krampus's health and damage (x2.75, owner 1 Dec 2026)", () => {
  it("is 2.75 times the old ladders, whole", () => {
    const was = { health: [17000, 30000, 42000, 50000, 56000, 62000], damage: [800, 950, 1150, 1400, 1600, 1700] };
    for (const stat of ["health", "damage"] as const) {
      LEVELS.forEach((level, at) => {
        const now = championStat("G6", stat, level);
        expect(Number.isInteger(now)).toBe(true);
        expect(Math.abs(now - was[stat][at]! * 2.75)).toBeLessThanOrEqual(0.5);
      });
    }
    expect([championStat("G6", "health", 6), championStat("G6", "damage", 6)]).toEqual([170_500, 4_675]);
  });
});

/* ── Drull's Obsidian Hide ─────────────────────────────────────────────── */

describe("Drull with Obsidian Hide", () => {
  it("is not chilled or frostbitten by Krampus (aura and blows), only once the hide is unlocked", () => {
    const hide = wornBy(duel(fighter(2, 3), fighter(6, 0)), false, 4000);
    expect(hide).toMatchObject({ chilled: false, frostbitten: false });
    expect(hide.immune.chill).toBeGreaterThan(0);
    expect(hide.immune.frostbite).toBeGreaterThan(0);
    const bare = wornBy(duel(fighter(2, 2), fighter(6, 0)), false, 4000);
    expect(bare).toMatchObject({ chilled: true, frostbitten: true, immune: NOTHING });
  });

  it("does not catch Korath's flame, only once the hide is unlocked", () => {
    const hide = wornBy(duel(fighter(2, 3), fighter(4, 1)), false, 4000);
    expect(hide.burning).toBe(false);
    expect(hide.immune.burn).toBeGreaterThan(0);
    const bare = wornBy(duel(fighter(2, 2), fighter(4, 1)), false, 4000);
    expect(bare).toMatchObject({ burning: true, immune: NOTHING });
  });

  /** Drull dropped on a Town Hall within reach of a bunker of `bunker`. */
  const intoBunker = (unlocks: number, bunker: Roster, extra: Partial<Parameters<typeof createBattle>[1]> = {}): Worn => {
    const battle = createBattle(
      yardOf({
        "1": { id: 1, t: 22, l: 1, X: 0, Y: 0 },
        "2": { id: 2, t: 14, l: 10, X: 200, Y: 200 },
      }),
      { seed: 3, bunkers: { 1: bunker }, ...extra },
    );
    battle.apply({ kind: "fling", t: 0, x: 220, y: 220, r: 0, monsters: {}, champion: { t: 2, l: 6, pl: powerForAbilities("G2", unlocks) } });
    return wornBy(battle, false, 30 * TICKS_PER_SECOND);
  };

  it("does not catch a ranked Sabnox's burn", () => {
    const sabnox = { IC7: 2 };
    const hide = intoBunker(3, sabnox, { defenderRanks: { IC7: 3 } });
    expect(hide.burning).toBe(false);
    expect(hide.immune.burn).toBeGreaterThan(0);
    expect(intoBunker(2, sabnox, { defenderRanks: { IC7: 3 } })).toMatchObject({ burning: true, immune: NOTHING });
  });

  it("is not frostbitten by a frost Fang", () => {
    const hide = intoBunker(3, { C8: 4 }, { frostDefenders: true });
    expect(hide.frostbitten).toBe(false);
    expect(hide.immune.frostbite).toBeGreaterThan(0);
    expect(intoBunker(2, { C8: 4 }, { frostDefenders: true })).toMatchObject({ frostbitten: true, immune: NOTHING });
  });

  it("is not chilled by a frost Teratorn's frostball", () => {
    const hide = intoBunker(3, { C14: 2 }, { frostDefenders: true });
    expect(hide.chilled).toBe(false);
    expect(hide.immune.chill).toBeGreaterThan(0);
    expect(intoBunker(2, { C14: 2 }, { frostDefenders: true })).toMatchObject({ chilled: true, immune: NOTHING });
  });

  it("takes nothing from the Descent's yard burn, and shows no flame", () => {
    /** Drull's lowest health over 25 s on a lone Town Hall, at Descent yard `yard` (none: 0). */
    const after = (unlocks: number, yard: number) => {
      const battle = createBattle(yardOf({ "1": { id: 1, t: 14, l: 10, X: 0, Y: 0 } }), {
        seed: 3,
        ...(yard ? { descentYard: yard } : {}),
      });
      battle.apply({ kind: "fling", t: 0, x: 60, y: 60, r: 10, monsters: {}, champion: { t: 2, l: 6, pl: powerForAbilities("G2", unlocks) } });
      let lowest = Infinity;
      const worn = wornBy(battle, false, 25 * TICKS_PER_SECOND, (drull) => {
        lowest = Math.min(lowest, drull.hp);
      });
      return { hp: lowest, worn };
    };
    const full = championStat("G2", "health", 6);
    expect(after(3, 0).hp).toBe(full);
    const hide = after(3, 13);
    expect(hide.hp).toBe(full);
    expect(hide.worn.burning).toBe(false);
    // A burn every 10 s on the field, each blocked.
    expect(hide.worn.immune.burn).toBeGreaterThanOrEqual(1);
    // Without the hide he burns (Bloodthirst heals it back as he bites).
    const bare = after(2, 13);
    expect(bare.hp).toBeLessThan(full);
    expect(bare.worn.burning).toBe(true);
  });
});

/* ── Korath's Inner fire ───────────────────────────────────────────────── */

describe("Korath with his Burn power", () => {
  it("is not chilled or frostbitten by Krampus; without the power he is", () => {
    const fire = wornBy(duel(fighter(4, 1), fighter(6, 0)), false, 4000);
    expect(fire).toMatchObject({ chilled: false, frostbitten: false });
    expect(fire.immune.chill).toBeGreaterThan(0);
    expect(fire.immune.frostbite).toBeGreaterThan(0);
    expect(fire.immune.burn).toBe(0);
    const cold = wornBy(duel(fighter(4, 0), fighter(6, 0)), false, 4000);
    expect(cold).toMatchObject({ chilled: true, frostbitten: true, immune: NOTHING });
  });
});

/* ── The pentagon, as the Champion Arena fights it ─────────────────────── */

const NAME: Readonly<Record<number, string>> = { 1: "Gorgo", 2: "Drull", 4: "Korath", 6: "Krampus", 3: "Fomor" };

/** The eight pairs the owner's pentagon decides by fighting (Fomor's two wins: no one reaches a flyer). */
const PENTAGON: readonly (readonly [number, number])[] = [
  [1, 2],
  [1, 4],
  [2, 4],
  [2, 6],
  [4, 6],
  [4, 3],
  [6, 3],
  [6, 1],
];

/** Fights until one falls (or 300 s); the winner's side and the health each kept, as a share. */
const fightOut = (battle: Battle, attacker: number, defender: number) => {
  watch(battle, 300 * TICKS_PER_SECOND, (_events, current) => {
    const state = current.state();
    return (state.championsHp[`G${attacker}`] ?? 0) <= 0 || (state.defenderChampions[0]?.hp ?? 0) <= 0;
  });
  const state = battle.state();
  const a = (state.championsHp[`G${attacker}`] ?? 0) / fighter(attacker, attacker === 6 ? 0 : 3).hp;
  const d = (state.defenderChampions[0]?.hp ?? 0) / fighter(defender, defender === 6 ? 0 : 3).hp;
  return { a, d };
};

describe("the champion pentagon at level 6 with every unlock (Champion Arena fights)", { timeout: 60_000 }, () => {
  const full = (t: number) => fighter(t, t === 6 ? 0 : 3);
  it.each(PENTAGON.map(([w, l]) => [NAME[w], NAME[l], w, l] as const))(
    "%s beats %s, attacking and defending",
    (_w, _l, winner, loser) => {
      for (let layout = 0; layout < LAYOUTS.length; layout += 1) {
        for (let drop = 0; drop < DROPS.length; drop += 1) {
          const attacking = fightOut(duel(full(winner), full(loser), { layout, drop }), winner, loser);
          expect(attacking.d, `${NAME[winner]} attacking, layout ${layout}, drop ${drop}`).toBe(0);
          expect(attacking.a).toBeGreaterThan(0.05);
          const defending = fightOut(duel(full(loser), full(winner), { layout, drop }), loser, winner);
          expect(defending.a, `${NAME[winner]} defending, layout ${layout}, drop ${drop}`).toBe(0);
          expect(defending.d).toBeGreaterThan(0.05);
        }
      }
    },
  );
});
