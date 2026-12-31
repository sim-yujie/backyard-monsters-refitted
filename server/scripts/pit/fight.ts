import {
  buildEngineYard, createBattle, damagePercent, defenderForcesOf, dropObstaclesOf, flingZoneSize, overlappingBuildings, ticks, toCombatYard,
  type BuildingHealthMap, type CombatBuildingDataMap,
} from "../../src/game-rules/combat/index.js";
import { housingSpace } from "../../src/game-data/monsterCatalogue.js";
import type { PitYard } from "./yard.js";

/**
 * One test battle against a pit floor, with the game's own battle engine.
 * Who attacks, with what and how often is `player.ts`'s job.
 */

export interface Attacker {
  /** Housing space of one fling. */
  readonly fling: number;
  readonly levels: Readonly<Record<string, number>>;
}

/** An army by share of the fling's space. */
export type Shares = Readonly<Record<string, number>>;

/** An attack is over after this long, whatever still stands. */
const MOST_TICKS = ticks(300);

export interface Attack {
  /** The monsters sent, by id. */
  readonly army: string;
  readonly side: number;
  readonly split: boolean;
  /** Damage of the whole yard after it, percent. */
  readonly damage: number;
  readonly seconds: number;
}

const dataOf = (yard: PitYard): CombatBuildingDataMap =>
  Object.fromEntries(yard.buildings.map(([t, l, X, Y], id) => [String(id), { t, l, X, Y, id }])) as unknown as CombatBuildingDataMap;

export const rosterOf = (shares: Shares, { fling, levels }: Attacker): Record<string, number> => {
  const roster: Record<string, number> = {};
  let left = fling;
  for (const [id, share] of Object.entries(shares)) {
    const space = housingSpace(id, levels[id]!)!;
    const n = Math.max(0, Math.min(Math.round((fling * share) / space), Math.floor(left / space)));
    if (n) roster[id] = n;
    left -= n * space;
  }
  return roster;
};

/** What earlier attacks left: the buildings' health and the defenders still alive. */
export interface Standing { readonly health: BuildingHealthMap; readonly monsters: Readonly<Record<string, number>> }

/** One battle, coming in from `side` (degrees in yard units), against what earlier attacks left. */
export const attack = (yard: PitYard, attacker: Attacker, army: Shares, side: number, split: boolean, was: Standing, seed: number): { readonly result: Attack; readonly left: Standing } => {
  const buildingdata = dataOf(yard);
  const academy = Object.fromEntries(Object.entries(yard.academy).map(([id, level]) => [id, { level }]));
  const engineYard = buildEngineYard({ buildingdata, buildinghealthdata: was.health, resources: { r1: 0, r2: 0, r3: 0, r4: 0 }, kind: "inferno" });
  const defence = defenderForcesOf({ buildingdata, academy, champion: null, monsters: was.monsters, buildinghealthdata: was.health });
  const { levels } = attacker;
  const battle = createBattle(engineYard, { seed, levels, bunkers: defence.bunkers, defenderLevels: defence.defenderLevels, defenderChampions: defence.defenderChampions });
  const roster = rosterOf(army, attacker);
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
  // The engine waits for the clock once every attacker is dead; nothing changes after that, so look every second.
  while (!battle.over() && battle.tick < MOST_TICKS) {
    battle.step();
    if (battle.tick % ticks(1) === 0 && !battle.state().creepsAlive) break;
  }
  const state = battle.state();
  const damage = damagePercent(toCombatYard({ kind: "inferno", buildingdata, buildinghealthdata: null }), state.health, new Set(state.firedTraps));
  const monsters: Record<string, number> = {};
  for (const roster of Object.values(state.bunkerGarrisons)) for (const [id, n] of Object.entries(roster)) if (n > 0) monsters[id] = (monsters[id] ?? 0) + n;
  // A trap that went off stays gone.
  const health: Record<string, number> = { ...was.health, ...state.health };
  for (const id of state.firedTraps) health[String(id)] = 0;
  return { result: { army: Object.keys(army).join("+"), side, split, damage: Math.round(damage * 10) / 10, seconds: Math.round(state.tick / 80) }, left: { health, monsters } };
};
