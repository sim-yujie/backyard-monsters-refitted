import {
  buildEngineYard, createBattle, damagePercent, defenderForcesOf, dropObstaclesOf, flingZoneSize, overlappingBuildings, ticks, toCombatYard,
  type BuildingHealthMap, type CombatBuildingDataMap,
} from "../../src/game-rules/combat/index.js";
import { housingSpace } from "../../src/game-data/monsterCatalogue.js";
import type { PitYard } from "./yard.js";

/**
 * Test battles against a pit floor, with the game's own battle engine. A
 * simple attacker tries several armies from eight sides, keeps the best
 * attack, and goes on against what is left (damage and lost defenders carry
 * over, as in the pit) until 90% is destroyed.
 *
 * It is no clever player: it cannot aim at one tower or time a second drop
 * well. A good player does better, so read its number of attacks as the top
 * end, and the spread between armies and sides as how much a choice matters.
 */

export interface Attacker {
  /** Housing space of one fling. */
  readonly fling: number;
  readonly level: number;
}

/** The player a floor is made for (the owner's 50-floor plan, floors 1-30). */
export const attackerFor = (floor: number): Attacker =>
  floor <= 5 ? { fling: 520, level: 2 } : floor <= 10 ? { fling: 780, level: 3 } : floor <= 17 ? { fling: 1140, level: 3 } : { fling: floor <= 25 ? 1500 : 2250, level: 4 };

/** The plan's army space to clear a floor, first and last floor of each five. */
const PLAN = [[400, 800], [700, 1300], [1000, 1800], [1400, 2400], [1800, 2800], [2200, 3600]] as const;

/**
 * How many attacks the simple attacker below may need: the plan's army space
 * for the floor over the player's fling, from the nearest whole attack to one
 * more than it fills, because a player aims better. This is a wide check; how
 * hard a floor is next to its neighbours is `STRENGTH`'s job.
 */
export const attacksFor = (floor: number): { readonly least: number; readonly most: number } => {
  const [first, last] = PLAN[Math.min(PLAN.length - 1, Math.floor((floor - 1) / 5))]!;
  const space = first + ((last - first) * ((floor - 1) % 5)) / 4;
  const flings = space / attackerFor(floor).fling;
  return { least: Math.max(1, Math.round(flings)), most: Math.ceil(flings - 0.1) + 1 };
};

/** Armies by share of the fling's space. */
export const ARMIES: Readonly<Record<string, Readonly<Record<string, number>>>> = {
  "small and fast (Spurtz, Zagnoid)": { IC1: 0.6, IC2: 0.4 },
  "wall breakers (Valgos, Malphus)": { IC4: 0.6, IC3: 0.4 },
  "fire (Sabnox behind Valgos)": { IC7: 0.6, IC4: 0.4 },
  "flyers (Balthazar)": { IC5: 1 },
  "heavy (Grokus, Malphus)": { IC6: 0.7, IC3: 0.3 },
  "diggers (King Wormzer, Zagnoid)": { IC8: 0.7, IC2: 0.3 },
};
/** Bearings in yard units, degrees. */
export const SIDES = [0, 45, 90, 135, 180, 225, 270, 315] as const;

/** An attack is over after this long, whatever still stands. */
const MOST_TICKS = ticks(300);

export interface Attack {
  readonly army: string;
  readonly side: number;
  readonly split: boolean;
  /** Damage of the whole yard after it, percent. */
  readonly damage: number;
  readonly seconds: number;
}

export interface FightReport {
  readonly floor: number;
  readonly attacker: Attacker;
  /** Attacks to 90%, or null when it never got there in six. */
  readonly attacks: number | null;
  readonly best: readonly Attack[];
  /** The first attack's damage: the best side of each army. */
  readonly byArmy: Readonly<Record<string, number>>;
  /** The best army's damage from each side. */
  readonly bySide: Readonly<Record<string, number>>;
}

const dataOf = (yard: PitYard): CombatBuildingDataMap =>
  Object.fromEntries(yard.buildings.map(([t, l, X, Y], id) => [String(id), { t, l, X, Y, id }])) as unknown as CombatBuildingDataMap;

const rosterOf = (shares: Readonly<Record<string, number>>, { fling, level }: Attacker): Record<string, number> => {
  const roster: Record<string, number> = {};
  let left = fling;
  for (const [id, share] of Object.entries(shares)) {
    const space = housingSpace(id, level)!;
    const n = Math.max(0, Math.min(Math.round((fling * share) / space), Math.floor(left / space)));
    if (n) roster[id] = n;
    left -= n * space;
  }
  return roster;
};

interface Standing { readonly health: BuildingHealthMap; readonly monsters: Readonly<Record<string, number>> }

const attack = (yard: PitYard, attacker: Attacker, army: string, side: number, split: boolean, was: Standing, seed: number) => {
  const buildingdata = dataOf(yard);
  const academy = Object.fromEntries(Object.entries(yard.academy).map(([id, level]) => [id, { level }]));
  const engineYard = buildEngineYard({ buildingdata, buildinghealthdata: was.health, resources: { r1: 0, r2: 0, r3: 0, r4: 0 }, kind: "inferno" });
  const defence = defenderForcesOf({ buildingdata, academy, champion: null, monsters: was.monsters, buildinghealthdata: was.health });
  const levels = Object.fromEntries(["IC1", "IC2", "IC3", "IC4", "IC5", "IC6", "IC7", "IC8"].map((id) => [id, attacker.level]));
  const battle = createBattle(engineYard, { seed, levels, bunkers: defence.bunkers, defenderLevels: defence.defenderLevels, defenderChampions: defence.defenderChampions });
  const roster = rosterOf(ARMIES[army]!, attacker);
  // Split: the first kind lands first and takes the fire, the rest 8 seconds later.
  const drops = split && Object.keys(roster).length > 1 ? Object.entries(roster).map(([id, n]) => ({ [id]: n })) : [roster];
  const way = { x: Math.cos((side * Math.PI) / 180), y: Math.sin((side * Math.PI) / 180) };
  drops.forEach((monsters, i) => {
    const t = i * ticks(8);
    battle.runTo(t);
    const size = flingZoneSize({ monsters }, levels);
    const obstacles = dropObstaclesOf(buildingdata, battle.state().health, battle.state().destroyedIds, "inferno");
    // As close as the game lets it drop, coming in from outside.
    let far = 1000;
    while (far > 0 && !overlappingBuildings({ x: way.x * (far - 20), y: way.y * (far - 20) }, size, obstacles).length) far -= 20;
    battle.apply({ kind: "fling", t, x: Math.round(way.x * far), y: Math.round(way.y * far), r: size / 2, monsters });
  });
  while (!battle.over() && battle.tick < MOST_TICKS) battle.step();
  const state = battle.state();
  const damage = damagePercent(toCombatYard({ kind: "inferno", buildingdata, buildinghealthdata: null }), state.health, new Set(state.firedTraps));
  const monsters: Record<string, number> = {};
  for (const roster of Object.values(state.bunkerGarrisons)) for (const [id, n] of Object.entries(roster)) if (n > 0) monsters[id] = (monsters[id] ?? 0) + n;
  // A trap that went off stays gone.
  const health: Record<string, number> = { ...was.health, ...state.health };
  for (const id of state.firedTraps) health[String(id)] = 0;
  return { result: { army, side, split, damage: Math.round(damage * 10) / 10, seconds: Math.round(state.tick / 80) }, left: { health, monsters } };
};

/** Fights a floor until it falls. `quick` tries fewer sides, for use inside a maker's own loop. */
export const fightFloor = (yard: PitYard, options: { quick?: boolean; attacker?: Attacker } = {}): FightReport => {
  const attacker = options.attacker ?? attackerFor(yard.floor);
  const sides = options.quick ? SIDES.filter((_, i) => i % 2 === 0) : SIDES;
  const best: Attack[] = [];
  const byArmy: Record<string, number> = {};
  const bySide: Record<string, number> = {};
  let was: Standing = { health: {}, monsters: yard.monsters };
  while (best.length < 6) {
    const tries = Object.keys(ARMIES).flatMap((army) => sides.map((side) => attack(yard, attacker, army, side, false, was, yard.seed + best.length)));
    tries.sort((a, b) => b.result.damage - a.result.damage);
    // The best few again as two drops.
    tries.push(...tries.slice(0, 3).map(({ result }) => attack(yard, attacker, result.army, result.side, true, was, yard.seed + best.length)));
    tries.sort((a, b) => b.result.damage - a.result.damage);
    if (best.length === 0) {
      for (const { result } of tries) byArmy[result.army] = Math.max(byArmy[result.army] ?? 0, result.damage);
      for (const { result } of tries) if (result.army === tries[0]!.result.army) bySide[result.side] = Math.max(bySide[result.side] ?? 0, result.damage);
    }
    const top = tries[0]!;
    if (best.length && top.result.damage <= best.at(-1)!.damage) break;
    best.push(top.result);
    was = top.left;
    if (top.result.damage >= 90) return { floor: yard.floor, attacker, attacks: best.length, best, byArmy, bySide };
  }
  return { floor: yard.floor, attacker, attacks: null, best, byArmy, bySide };
};

/* ── One yardstick for every floor ──────────────────────────────────── */

/** The yardstick's steps: army space, each 6% more than the one before. */
const stepSpace = (step: number): number => Math.round(150 * 1.06 ** step);
const STEPS = 80;

/**
 * How hard a yard is, whatever its floor: the housing space one fling of level
 * 3 monsters needs to destroy 90% of it, with the best armies from the best of
 * four sides. The number of attacks (`fightFloor`) cannot tell two
 * floors apart that both take two, and its attacker grows with the floors; this one can.
 */
export const strengthOf = (yard: PitYard): number => {
  let low = 0;
  let high = STEPS;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (fallsTo(yard, stepSpace(middle))) high = middle;
    else low = middle + 1;
  }
  return stepSpace(low);
};

/**
 * Whether flings of this much space, as `strengthOf` measures it, destroy 90%:
 * in three of the 24 battles, so one lucky landing decides nothing.
 */
export const fallsTo = (yard: PitYard, fling: number): boolean => {
  let won = 0;
  for (const army of Object.keys(ARMIES))
    for (const side of [0, 90, 180, 270])
      if (attack(yard, { fling, level: 3 }, army, side, false, { health: {}, monsters: yard.monsters }, 1).result.damage >= 90 && ++won === 3) return true;
  return false;
};

/**
 * The strength each floor is made to have. It only ever rises. The old bands
 * asked floors 3-5 for two attacks of a small army and floors 6-7 for one of a
 * bigger one, so 3-5 came out harder.
 */
const STRENGTH = [180, 215, 300, 420, 570, 700, 830, 980, 1150, 1350, 1550, 1770, 2010, 2230, 2450, 2690, 2950, 3300, 3700, 4150] as const;
export const strengthFor = (floor: number): number => STRENGTH[floor - 1] ?? Math.round(STRENGTH.at(-1)! * 1.05 ** (floor - STRENGTH.length));
