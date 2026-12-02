import {
  RESOURCE_KEYS,
  academyRanks,
  attackReport,
  battleDefence,
  buildEngineYard,
  championByType,
  createBattle,
  damagePercent,
  buildingClass,
  derivedDestroyed,
  felledCount,
  healthOf,
  isWall,
  MUSHROOM_TYPE,
  toCombatYard,
  type Battle,
  type BattleState,
  type BuildingClass,
  type BuildingHealthMap,
  type CombatYard,
  type EngineBuilding,
  type EngineYard,
  type ChampionLesson,
  type CombatBuildingDataMap,
  type CombatTargetKind,
  type DefenderForces,
  type FlingEvent,
  type AttackerReport,
  type FlingLog,
  type ResourceAmounts,
  type Roster,
} from "../../../game-rules/combat/index.js";
import { fightableSiege, siegeLevelsOf } from "../../../game-rules/combat/siege.js";
import { BaseType } from "../../../enums/Base.js";
import type { ChampionData } from "../../../schemas/ChampionSchema.js";
import type { JsonObject } from "../../../types/JsonObject.js";
import { countsOf, subtractHoused, takeFlung } from "../../yard/attackRoster.js";

/**
 * The result of an attack its attacker left without saving (issue #138),
 * worked out by the server from the last checkpoint (`attackCheckpoint.ts`).
 *
 * The web client fights the battle with the shared engine and reports the
 * outcome in its final save (`web/src/game/attack/attackSave.ts`). When that
 * save never comes, this runs the same engine over the same inputs — the
 * defender's yard, the attacker's academy levels, the client's seed and its
 * fling log — up to the tick the client last reported, and derives the same
 * keys the save would have carried, the same way: the engine battle is built
 * as `AttackSession.load` builds it, every event is applied at its own tick
 * as `AttackSession` applied it live, and the damage is summed over the yard
 * as loaded, as the session's readout sums it. The battle ends at that tick:
 * nothing the creeps would have done after it counts, because the attack
 * ended when the attacker left. A Repeat attack, which nobody left, instead
 * fights on to where a hand-played attack would have ended
 * (`AbandonedInput.fightOn`, bug #77).
 *
 * Pure: the caller reads the rows and writes the result (`finaliseAttack.ts`).
 */

/** What the replay needs of the defender's row. */
export interface AbandonedDefender {
  type: string;
  buildingdata: CombatBuildingDataMap | null | undefined;
  buildinghealthdata: BuildingHealthMap | null | undefined;
  /** The pool the attack load served: the owner's for an outpost, the row's own otherwise. */
  resources: Partial<ResourceAmounts> | null | undefined;
  /** The map cell's height, which stretches an outpost's tower range (`cellHeight.ts`). */
  height?: number;
  /**
   * The engine's kind of yard, where the row's `type` does not say it: a Map
   * Room 1 tribe is a `tribe` row fought as `"tribe"` (`AttackSession.combatKind`),
   * not as a Map Room 2 camp (issue #23, C4).
   */
  kind?: CombatTargetKind;
}

/** What the replay needs of the attacker's main save. */
export interface AbandonedAttacker {
  academy: JsonObject | null | undefined;
  champion: ChampionData[] | null | undefined;
  siege: JsonObject | null | undefined;
}

export interface AbandonedInput {
  defender: AbandonedDefender;
  attacker: AbandonedAttacker;
  log: FlingLog;
  /** The tick the attacker was last seen at: the checkpoint's. */
  tick: number;
  declareWar: boolean;
  /** The attacker's player level, for the low-level loot bonus (issue #167). */
  playerLevel?: number;
  /**
   * Whether the report says the attacker left the attack: true (the default)
   * for an attack finished from its checkpoint; for a save's own replay, what
   * the save's `left` says (issue #23, C6).
   */
  left?: boolean;
  /**
   * The defence the battle is fought against (issue #195): the one the attack
   * load served, kept in the session. None for a session minted before it,
   * whose client fought none either.
   */
  defence?: DefenderForces;
  /**
   * The Descent yard fought, 1 to 13 (Inferno WP 1.12): from yard 7 the
   * shared engine burns surface monsters (WP 1.21). Absent outside the Descent.
   */
  descentYard?: number;
  /**
   * Events, by their index in the log once in tick order, before which the
   * battle's flattened buildings are noted ({@link AbandonedOutcome.fallenBefore}):
   * Repeat attack's plan check (`autoAttack/planCheck.ts`, beta 9) asks
   * whether a fling would have landed on a building still standing. Changes
   * nothing in the battle.
   */
  fallenBefore?: readonly number[];
  /**
   * Whether Krallen fights by patch 8.6's Flash rules (`BattleOptions.flashKrallen`):
   * false for an attack whose session was minted under older rules, which
   * replays as it was fought. Absent is true, the rules every page plays now.
   */
  flashKrallen?: boolean;
  /**
   * Whether a monster's health stays whole, as Flash's does (`BattleOptions.wholeHealth`):
   * false for an attack whose session was minted under older rules. Absent is true.
   */
  wholeHealth?: boolean;
  /**
   * Whether a Rezghul's zombie rises on a whole full health (patch 9.4,
   * `BattleOptions.wholeZombieHealth`): false for an attack whose session was
   * minted under older rules. Absent is true.
   */
  wholeZombieHealth?: boolean;
  /**
   * Whether Korath fights with no powers (patch 9.6,
   * `BattleOptions.powerlessKorath`): true only for an attack whose session
   * was minted under 9.6's rules. Absent is false: beta 10 gives his powers
   * back, unlocked with event gems.
   */
  powerlessKorath?: boolean;
  /**
   * Whether the battle fights on to where a hand-played attack would have
   * ended, instead of stopping at {@link tick} (bug #77, owner's pick A,
   * patch 9.4): a Repeat attack (`autoAttack.ts`), whose checkpoint says so
   * ({@link AttackCheckpoint.fightOn}). Every event is applied at its own tick
   * as before; the battle then ends, as `AttackSession.checkEnd` ends the
   * attack the player watches, at the first tick after the first event where
   * the camp has fallen (100% damage, or nothing a creep attacks standing),
   * where every event is in and no attacker is alive, or where the engine
   * itself is over (the countdown's retreat). A Retreat ends it at its own
   * tick. {@link tick} is then only the cap. Absent, false: every other
   * landing stops at {@link tick}, as it always has.
   */
  fightOn?: boolean;
}

/** Everything the attack save would have carried, derived. */
export interface AbandonedOutcome {
  /** The tick the battle was run to. */
  tick: number;
  buildinghealthdata: Record<string, number>;
  damage: number;
  destroyed: 0 | 1 | undefined;
  firedTraps: number[];
  /** `attackloot`: the gain, whole units. */
  attackloot: ResourceAmounts;
  /** `resources`: the defender's loss as a negative delta, whole units. */
  defenderDelta: ResourceAmounts;
  /** Monsters flung, per id, from the log. */
  flung: Record<string, number>;
  /** `attackerchampion`, or undefined when the attacker has none. */
  attackerchampion: ChampionData[] | undefined;
  /** The champion types the log flung, whose health the battle decided. */
  championsFlung: number[];
  /** `attackersiege`, or undefined when the attacker has none. */
  attackersiege: JsonObject | undefined;
  attackreport: string;
  /** Each bunker's defenders that died (`BattleState.bunkerLosses`, #130). */
  bunkerLosses: Readonly<Record<number, Readonly<Record<string, number>>>>;
  /** What each bunker holds afterwards (`BattleState.bunkerGarrisons`, #195). */
  bunkerGarrisons: Readonly<Record<number, Readonly<Record<string, number>>>>;
  /** Each caged champion, by type, and its health afterwards: 0 if it died; empty for none (#195, #310). */
  defenderChampions: { t: number; hp: number }[];
  /** What each attacking champion learned, for its brain (`championBrain.ts`, issue #219). */
  lessons?: readonly ChampionLesson[];
  /**
   * For each event {@link AbandonedInput.fallenBefore} names, by its index:
   * the ids of the buildings flattened before it was applied.
   */
  fallenBefore?: Record<string, number[]>;
  /**
   * Each attacking monster type and champion as the battle saw it: level,
   * flung, born on the field, lost (`BattleState.attackers`). Read only by the
   * dashboard's monster counts (`services/stats/monsterUsage.ts`).
   */
  attackers?: readonly AttackerReport[];
}

/** The web client's name for the kind of yard (`AttackTargetKind`). */
export const combatKindOf = (type: string): CombatTargetKind => {
  if (type === BaseType.TRIBE) return "wild";
  if (type === BaseType.OUTPOST) return "outpost";
  return "main";
};

/** Academy levels as `rosterInRange` reads them (`web/src/game/attack/attackEntry.ts`). */
export const academyLevels = (academy: JsonObject | null | undefined): Record<string, number> => {
  const levels: Record<string, number> = {};
  for (const [id, entry] of Object.entries(academy ?? {})) {
    if (typeof entry?.level === "number") levels[id] = entry.level;
  }
  return levels;
};

/** Events in tick order, ties in the order sent, as `replay.ts` orders them. */
const ordered = (events: readonly FlingEvent[]): FlingEvent[] =>
  events
    .map((event, at) => ({ event, at }))
    .sort((one, other) => (one.event.t === other.event.t ? one.at - other.at : one.event.t - other.event.t))
    .map(({ event }) => event);

const whole = (amounts: ResourceAmounts, sign: 1 | -1): ResourceAmounts => {
  const out = { r1: 0, r2: 0, r3: 0, r4: 0 };
  for (const key of RESOURCE_KEYS) out[key] = sign * Math.floor(Math.max(0, amounts[key]));
  return out;
};

/** What the log says was flung, summed per id (`attackSave.ts` `flungOf`). */
export const flungOf = (events: readonly FlingEvent[]): Record<string, number> => {
  const flung: Record<string, number> = {};
  for (const event of events) {
    if (event.kind !== "fling") continue;
    for (const [id, count] of Object.entries(event.monsters)) {
      if (count > 0) flung[id] = (flung[id] ?? 0) + count;
    }
  }
  return flung;
};

/** The siege inventory less one per siege event (`attackSave.ts` `attackerSiegeAfter`). */
export const siegeAfter = (
  siege: JsonObject | null | undefined,
  events: readonly FlingEvent[]
): JsonObject | undefined => {
  if (!siege) return undefined;
  const out: JsonObject = { ...siege };
  for (const event of events) {
    if (event.kind !== "siege") continue;
    const entry = out[event.weapon];
    if (typeof entry !== "object" || entry === null) continue;
    if (typeof entry.quantity !== "number") continue;
    out[event.weapon] = { ...entry, quantity: Math.max(0, entry.quantity - 1) };
  }
  return out;
};

/**
 * The building classes a creep never attacks on purpose, left out of "is
 * anything still standing" when an attack ends. A copy of the web's
 * `UNTARGETED_CLASSES` (`web/src/game/attack/AttackSession.ts`, from Flash's
 * `ATTACK.as:278`), kept here rather than in the shared rules so the rules
 * version does not move; a test pins the two together.
 */
export const UNTARGETED_CLASSES: ReadonlySet<BuildingClass> = new Set<BuildingClass>([
  "mushroom",
  "wall",
  "trap",
  "enemy",
  "decoration",
  "cage",
]);

/**
 * Whether the camp has fallen as the watched attack reads it
 * (`AttackSession.checkEnd`): 100% damage, or no building a creep attacks
 * left standing.
 */
const campFallen = (yard: CombatYard, state: BattleState): boolean => {
  if (damagePercent(yard, state.health, new Set(state.firedTraps)) >= 100) return true;
  for (const building of yard.buildings) {
    if (UNTARGETED_CLASSES.has(buildingClass(building.type))) continue;
    if (healthOf(building, state.health) > 0) return false;
  }
  return true;
};

/**
 * Asked after every step and every event once the first is in, while a
 * Repeat attack fights on (bug #77): whether a hand-played attack would have
 * ended here. `allIn` says whether every event has been applied.
 */
export type HandEndWatch = (allIn: boolean) => boolean;

/**
 * Makes a battle's {@link HandEndWatch}, given the battle, the yard as loaded
 * and the engine's own yard, whose buildings the battle changes in place.
 */
export type HandEndWatchMaker = (battle: Battle, yard: CombatYard, engineYard: EngineYard) => HandEndWatch;

/**
 * Whether a hand-played attack would have ended here (bug #77): the ends of
 * `AttackSession.checkEnd` once the player has acted. Patch 9.5's watch: the
 * same answer as patch 9.4's on every call (the battle over, or
 * {@link campFallen} on the whole state, or every event in and
 * `state().creepsAlive` 0, asked every tick; kept frozen in
 * `testing/repeatBattles.ts` as the reference), for a fraction of the cost.
 * Patch 9.4 built the whole battle state
 * (`battle.state()`: every report, copied and sorted) and summed the damage
 * on every tick of the fight, which doubled a Repeat attack's server time
 * (1 Dec 2026: 151 ms per 1,000 ticks against 13-19 on 9.3). This asks only
 * what can have changed:
 *
 * - **The camp falls** ({@link campFallen}) only when the set of buildings
 *   whose health reads 0 changes (walls and mushrooms aside, which it never
 *   reads). Both of its tests read health only as
 *   "0 or not": 100% damage means every building in the sum reads 0 (the
 *   sum's other side, at most a few million, is far too small for a
 *   rounding to reach 100 with any health left), and "nothing standing" is
 *   that set again; which traps count is that set too (a fired trap reads 0).
 *   A building reads 0 in `state().health` exactly when it has fired, or is
 *   below its full health with a whole part of 0 (`healthMap` in the
 *   engine), so this reads that off the engine's own buildings, which the
 *   battle changes in place, and runs the whole check only on a step where
 *   that set moved. Between such steps its answer cannot change.
 * - **The army is gone** is counted only once every event is in, as 9.4 asks
 *   it: off `battle.creeps()` with `state().creepsAlive`'s own rule (an
 *   attacker, not friendly, with health above 0; both list the same creeps,
 *   one marked gone but not yet cleared off the field included), or off
 *   `state().creepsAlive` itself on a crowded field.
 * - **The engine is over** is asked every time, as before; it is one read.
 *
 * Nothing here changes the battle: every read is a copy.
 */
export const cheapWatch: HandEndWatchMaker = (battle, yard, engineYard) => {
  // Only the buildings either test reads: a wall or a mushroom is in neither
  // (not in the sum, not one a creep attacks), and the yard's walls fall all
  // through a fight.
  const read = new Set<number>();
  for (const building of yard.buildings) {
    const inSum = building.type !== MUSHROOM_TYPE && !isWall(building.type);
    if (inSum || !UNTARGETED_CLASSES.has(buildingClass(building.type))) read.add(building.id);
  }
  const buildings = engineYard.buildings.filter((building) => read.has(building.id));
  /** 1 for each engine building whose `state().health` entry reads 0 now. */
  const readsZero = new Uint8Array(buildings.length);
  /** {@link campFallen} as last worked out; null before the first ask. */
  let fallen: boolean | null = null;
  /** Creeps on the field at the last count of the army. */
  let field = 0;
  const zeroSetMoved = (): boolean => {
    let moved = false;
    for (let at = 0; at < buildings.length; at += 1) {
      const building = buildings[at] as EngineBuilding;
      const zero = building.fired || (building.hp < building.maxHp && Math.trunc(building.hp) <= 0) ? 1 : 0;
      if (zero !== readsZero[at]) {
        readsZero[at] = zero;
        moved = true;
      }
    }
    return moved;
  };
  return (allIn) => {
    if (battle.over()) return true;
    if (zeroSetMoved() || fallen === null) fallen = campFallen(yard, battle.state());
    if (fallen) return true;
    if (!allIn) return false;
    // Two exact counts, the cheaper for the field's size: a copy of each
    // creep costs more than the whole state once there are many.
    if (field > CREEPS_FOR_STATE) {
      field = battle.state().creepsAlive;
      return field === 0;
    }
    const creeps = battle.creeps();
    field = creeps.length;
    for (const creep of creeps) {
      if (!creep.friendly && creep.hp > 0) return false;
    }
    return true;
  };
};

/**
 * Past this many creeps on the field, {@link cheapWatch} counts the army off
 * `battle.state()` rather than `battle.creeps()`: a creep's copy costs about
 * 0.3-0.4 µs and the state 5-30 µs (measured 1 Dec 2026). Speed only: both
 * counts are `state().creepsAlive`'s.
 */
const CREEPS_FOR_STATE = 40;

/**
 * Replays an abandoned attack to the tick its attacker was last seen at.
 *
 * @param input - The rows as stored, the checkpointed log and its tick.
 * @returns What the attack save would have written.
 */
export const replayAbandonedAttack = (
  input: AbandonedInput,
  watchMaker: HandEndWatchMaker = cheapWatch
): AbandonedOutcome => {
  const { defender, attacker, log, declareWar } = input;
  const kind = defender.kind ?? combatKindOf(defender.type);
  const buildingdata = defender.buildingdata ?? {};
  // Only the siege weapons the attacker held, each at its Lab level (Inferno WP 6.8).
  const events = fightableSiege(ordered(log.events), attacker.siege);
  const siege = siegeLevelsOf(attacker.siege);
  const lastEvent = events.reduce((last, event) => Math.max(last, Math.floor(event.t)), 0);
  const end = Math.max(Math.floor(input.tick), lastEvent);

  const engineYard = buildEngineYard({
    buildingdata,
    buildinghealthdata: defender.buildinghealthdata ?? null,
    resources: defender.resources ?? null,
    kind,
    height: defender.height ?? null,
  });
  const battle = createBattle(
    engineYard,
    {
      seed: log.seed,
      levels: academyLevels(attacker.academy),
      // The Lab ranks the attack froze (issue #352): off the same academy as the levels.
      ranks: academyRanks(attacker.academy),
      ...(Object.keys(siege).length > 0 && { siege }),
      declareWar,
      ...(input.playerLevel !== undefined && { playerLevel: input.playerLevel }),
      ...battleDefence(input.defence),
      ...(input.descentYard !== undefined && { descentYard: input.descentYard }),
      ...(input.flashKrallen === false && { flashKrallen: false }),
      ...(input.wholeHealth === false && { wholeHealth: false }),
      ...(input.wholeZombieHealth === false && { wholeZombieHealth: false }),
      ...(input.powerlessKorath === true && { powerlessKorath: true }),
      // Each attacking champion's lesson for its brain (issue #219); reads only.
      learn: true,
    }
  );

  const combatYard = toCombatYard({
    kind,
    buildingdata,
    buildinghealthdata: defender.buildinghealthdata ?? null,
  });

  // A Repeat attack fights on to where a hand-played one would have ended
  // (bug #77): tick by tick, checked after every step and every event once
  // the first is in, as the watched attack checks it; never past `end`.
  const fightOn = input.fightOn === true;
  const watch: HandEndWatch = fightOn ? watchMaker(battle, combatYard, engineYard) : () => false;
  let ended = false;
  const runTo = (target: number, allIn: boolean): void => {
    if (!fightOn) {
      battle.runTo(target);
      return;
    }
    while (!ended && battle.tick < target && !battle.over()) {
      battle.step();
      ended = watch(allIn);
    }
  };

  const championsFlung = new Set<number>();
  const watched = new Set(input.fallenBefore ?? []);
  const fallenBefore: Record<string, number[]> = {};
  for (const [index, event] of events.entries()) {
    // The first event is never skipped: nothing ends an attack before it.
    if (index > 0) runTo(Math.max(0, Math.floor(event.t)), false);
    else battle.runTo(Math.max(0, Math.floor(event.t)));
    if (ended) break;
    if (watched.has(index)) fallenBefore[String(index)] = [...battle.state().destroyedIds];
    battle.apply(event);
    if (event.kind === "fling" && event.champion) championsFlung.add(event.champion.t);
    if (!fightOn) continue;
    // A Retreat ends the attack at its own tick, as the watched one ends.
    if (event.kind === "retreat") ended = true;
    else ended = watch(index === events.length - 1);
    if (ended) break;
  }
  // With no event at all nothing ends it but the engine, as with no drop by hand.
  if (events.length === 0) battle.runTo(end);
  else runTo(end, true);

  const state = battle.state();
  const percent = damagePercent(combatYard, state.health, new Set(state.firedTraps));
  const damage = Math.round(percent * 100) / 100;

  // Each flung champion's health as the battle left it, a death as 0
  // (`AttackSession.championsHpAfter`); an unflung champion is untouched.
  const champions = attacker.champion ?? [];
  const attackerchampion =
    champions.length === 0
      ? undefined
      : champions.map((champion) => {
          if (!championsFlung.has(champion.t)) return { ...champion };
          const id = championByType(champion.t);
          const hp = id === undefined ? undefined : state.championsHp[id];
          return { ...champion, hp: Math.max(0, Math.floor(hp ?? 0)) };
        });

  const loot = whole(state.loot, 1);

  return {
    tick: state.tick,
    buildinghealthdata: { ...state.health },
    damage,
    destroyed: derivedDestroyed(damage, kind),
    firedTraps: [...state.firedTraps],
    attackloot: loot,
    defenderDelta: whole(state.defenderLoss, -1),
    flung: flungOf(log.events),
    attackerchampion,
    championsFlung: [...championsFlung].sort((one, other) => one - other),
    attackersiege: siegeAfter(attacker.siege, log.events),
    // In the web client's words (the shared `report.ts`), from this replay.
    attackreport: attackReport(log.events, {
      tick: state.tick,
      left: input.left ?? true,
      damagePercent: percent,
      buildingsDestroyed: felledCount(combatYard, state.destroyedIds),
      loot,
      defenderChampionsFell: state.defenderChampions.filter((caged) => caged.hp === 0).length,
    }),
    bunkerLosses: state.bunkerLosses,
    bunkerGarrisons: state.bunkerGarrisons,
    defenderChampions: state.defenderChampions.map((caged) => ({ t: caged.t, hp: caged.hp })),
    lessons: state.lessons ?? [],
    ...(watched.size > 0 && { fallenBefore }),
    attackers: state.attackers,
  };
};

/** One of the attacker's cells: its base id and its whole housing blob. */
export interface SourceCell {
  baseid: string;
  m: JsonObject;
}

/**
 * Takes what was flung out of the attacker's cells, first cell first, the way
 * `monsterUpdateOf` does (`web/src/game/attack/attackSave.ts`), but over the
 * housing as stored now rather than as the client loaded it. The same
 * subtraction the attack save uses (`services/yard/attackRoster.ts`), so the
 * two ways an attack can end spend monsters alike.
 *
 * @param cells - The source cells, in the checkpoint's order, caught up to now.
 * @param flung - Monsters flung, per id.
 * @returns Each cell's new blob, and anything the cells could not pay for.
 */
export const spendFlung = (
  cells: readonly SourceCell[],
  flung: Roster
): { updates: SourceCell[]; unpaid: Record<string, number> } => {
  const { taken, unpaid } = takeFlung(
    cells.map((cell) => ({ baseid: cell.baseid, housed: countsOf(cell.m["housed"]) })),
    flung
  );
  const updates = cells.map((cell) => ({ baseid: cell.baseid, m: subtractHoused(cell.m, taken[cell.baseid]) }));
  return { updates, unpaid };
};

/** `buildingdata` as the save would send it: the stored map less the traps that fired. */
export const buildingDataWithout = (
  buildingdata: JsonObject | null | undefined,
  firedTraps: readonly number[]
): JsonObject => {
  const fired = new Set(firedTraps.map(String));
  const out: JsonObject = {};
  for (const [key, building] of Object.entries(buildingdata ?? {})) {
    if (!fired.has(key)) out[key] = building;
  }
  return out;
};
