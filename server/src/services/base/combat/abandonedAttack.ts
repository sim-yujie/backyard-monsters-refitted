import {
  BOMBS,
  RESOURCE_KEYS,
  sessionEnd,
  academyRanks,
  attackReport,
  battleDefence,
  blastTouching,
  bombBlast,
  bombReaches,
  buildEngineYard,
  canJam,
  championByType,
  createBattle,
  damagePercent,
  derivedDestroyed,
  dropObstaclesOf,
  felledCount,
  flingZoneSize,
  overlappingBuildings,
  propsSizeOf,
  puttyReach,
  screenOf,
  toCombatYard,
  type Battle,
  type BrukkargPowers,
  type BuildingHealthMap,
  type CombatYard,
  type EngineYard,
  type ChampionLesson,
  type CombatBuildingDataMap,
  type CombatTargetKind,
  type DefenderForces,
  type DropObstacle,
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
   * A Frostmaw yard of the Frozen Wasteland (`BattleOptions.frostmaw`): the
   * warm bonus, and a caged champion with no cage defends from the Town Hall
   * (the Ice Throne's Krampus). Absent anywhere else.
   */
  frostmaw?: boolean;
  /**
   * What the ordinary towers of a Brukkarg War yard can do
   * (`BattleOptions.brukkarg`). Absent anywhere else.
   */
  brukkarg?: BrukkargPowers;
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
   * Whether an attacker on foot keeps out of walls when it turns on a
   * defender (patch 10.2, owner's fix B, `BattleOptions.wallStopsChase`):
   * false for an attack whose session was minted under older rules, which
   * replays as it was fought. Absent is true.
   */
  wallStopsChase?: boolean;
  /**
   * Whether a building holds the pathing cells whose corner lies in its
   * footprint and a creep on foot never cuts a wall's corner (owner, 9 Dec
   * 2026, `BattleOptions.footprintCells`): false for an attack whose session
   * was minted under older rules, which replays as it was fought. Absent is
   * true.
   */
  footprintCells?: boolean;
  /**
   * Whether Fomor's "Aerial Defense first" habit is real (patch 11.4, owner's
   * pick A, `BattleOptions.fomorAerialFirst`): false for an attack whose
   * session was minted under older rules, which replays as it was fought.
   * Absent is true.
   */
  fomorAerialFirst?: boolean;
  /**
   * Whether a Defensive Fomor stays with the biggest group while nobody is
   * hurt (patch 13.3, `BattleOptions.fomorStays`): false for an attack whose
   * session was minted under older rules, which replays as it was fought.
   * Absent is true.
   */
  fomorStays?: boolean;
  /**
   * Whether a player's own Krampus fights with the abilities his crystals
   * unlocked (patch 12.4, `BattleOptions.krampusCrystals`): false for an
   * attack whose session was minted under older rules, which fights him by
   * his level as it was fought. Absent is true.
   */
  krampusCrystals?: boolean;
  /**
   * Whether a Housing Bunker's defender that walks back in keeps its health
   * (bug #103, `BattleOptions.housedWounds`): false for an attack whose
   * session was minted under older rules, which heals it there as it was
   * fought. Absent is true.
   */
  housedWounds?: boolean;
  /**
   * Whether an attack on an outpost takes only what its owner's bank holds
   * (owner, 22 Dec 2026, `BattleOptions.outpostBank`): false for an attack
   * whose session was minted under older rules, which pays its producers'
   * stock out whatever the bank held, as it was fought. Absent is true.
   */
  outpostBank?: boolean;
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
   * tick. {@link tick} is then only the cap. Absent, false: a final save's
   * replay, and an attack its attacker left, which stop at {@link tick}: what
   * it would still have won is lost (owner, 28 Dec 2026; from patch 10.2 until
   * then every attack landed from its checkpoint fought on this way too).
   */
  fightOn?: boolean;
  /**
   * Whether each fling's drop spot is held to the rule the game's own
   * tap-to-drop meets (patch 11.4, owner's fix 1 on desk card sec-audit,
   * 13 Dec 2026; {@link refusedDropOf}). `battleReplayInput` sets it for
   * every attack a player's log lands (`battle.ts`), all but a Repeat
   * attack's own plan, which `autoAttack/planCheck.ts` held to the same rule
   * against the camp's fresh layout before it ran. Absent, not checked: a
   * plan check's own battle, a baiter test.
   */
  checkDrops?: boolean;
  /** Hold planned bombs to the attack screen's live targeting rules at their own tick. */
  checkBombTargets?: boolean;
  /** Record the original log indices of actions actually applied, for planned attacks. */
  trackApplied?: boolean;
  /**
   * Whom a refused drop is noted against in the Suspicious play report
   * (`replayRunner.ts`): the attacker and the attack. Absent, nobody.
   */
  dropsBy?: { userid: number; attackid: number };
}

/** A fling the replay did not fight: its spot was on a standing building. */
export interface RefusedDrop {
  /** Its index in {@link AbandonedInput.log}'s events. */
  index: number;
  t: number;
  x: number;
  y: number;
  /** The standing buildings its drop zone touched, by id. */
  buildings: number[];
}

export interface RefusedBomb {
  readonly index: number;
  readonly id: string;
  readonly t: number;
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
  /**
   * The part of that loss each producer gave up out of its own unbanked
   * amount (`st`), by building id, whole units. On a main yard, a Map Room 2
   * camp or an Inferno yard only, whose landings read it (`defenderLoss.ts`;
   * `producerLoot.ts`, bug #119); absent when none gave any.
   */
  harvesterLoss?: Readonly<Record<string, number>>;
  /** Monsters flung, per id, from the log. */
  flung: Record<string, number>;
  /** `attackerchampion`, or undefined when the attacker has none. */
  attackerchampion: ChampionData[] | undefined;
  /** The champion types the log flung, whose health the battle decided. */
  championsFlung: number[];
  /** `attackersiege`, or undefined when the attacker has none. */
  attackersiege: JsonObject | undefined;
  attackreport: string;
  /** Buildings brought down, as the report counts them. */
  felled?: number;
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
   * The flings not fought because they landed on a standing building
   * ({@link refusedDropOf}), in log order; absent when there were none, as
   * with every honest attack.
   */
  refusedDrops?: RefusedDrop[];
  /** Planned bombs that could not reach a standing building or live attacking monster. */
  refusedBombs?: RefusedBomb[];
  /** Original log indices for actions that actually played, when requested. */
  appliedEventIndices?: number[];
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
 * `AttackSession.checkEnd` once the player has acted, read off the counts the
 * engine keeps as it fights (`Battle.endFacts`, `sessionEnd.ts`), the same
 * rule the attack screen ends a hand-played attack by. It replaces patch
 * 9.5's `cheapWatch` (and 9.4's whole `battle.state()` on every tick, kept
 * frozen in `testing/repeatBattles.ts` as the reference the Repeat parity
 * test asks it against on every call): no copy, no sum, nothing allocated.
 */
export const engineWatch: HandEndWatchMaker = (battle) => (allIn) =>
  sessionEnd(battle.endFacts(), battle.over(), true, allIn) !== undefined;

export { UNTARGETED_CLASSES } from "../../../game-rules/combat/index.js";

/**
 * The standing buildings a fling's drop zone touches, by id: empty where the
 * game's own tap-to-drop would have taken it (patch 11.4, owner's fix 1 on
 * desk card sec-audit, 13 Dec 2026). Before it the server never looked at
 * where a fling landed, so a crafted log could drop an army on the Town Hall.
 *
 * The rule is the shared one (`game-rules/combat/dropZone.ts`) the web client
 * refuses a tap with (`AttackInput.judgeDrop`, its "ground" case) and Repeat
 * holds a saved plan to (`autoAttack/planCheck.ts`): the drop zone
 * ({@link flingZoneSize}, from the event's payload at the attacker's academy
 * levels, never larger than the bucket ring the client judged with) may not
 * overlap a building of the yard as served ({@link dropObstaclesOf}: traps,
 * decorations and buildings at no health never block) that the battle has
 * not flattened yet. The client stamps a fling with its live battle's tick
 * and applies it at once, reading the fallen buildings off that battle; the
 * replay runs to the same tick before it applies the fling, so both see the
 * same `destroyedIds`. Same code, same numbers: no tolerance.
 *
 * @param standing - The yard's obstacles before the battle.
 * @param fallen - The battle's `destroyedIds` now; read only when needed.
 */
export const refusedDropOf = (
  event: Extract<FlingEvent, { kind: "fling" }>,
  standing: readonly DropObstacle[],
  levels: Record<string, number>,
  fallen: () => readonly number[]
): number[] => {
  const hits = overlappingBuildings({ x: event.x, y: event.y }, flingZoneSize(event, levels), standing);
  if (hits.length === 0) return [];
  // A building the battle has flattened by now is open ground again.
  const down = new Set(fallen());
  return hits.filter((hit) => !down.has(hit.id)).map((hit) => hit.id);
};

const bombCanLand = (
  event: Extract<FlingEvent, { kind: "bomb" }>,
  standing: readonly DropObstacle[],
  battle: Battle,
  yard: EngineYard,
): boolean => {
  const spec = BOMBS.find((bomb) => bomb.id === event.id);
  if (!spec) return false;
  if (spec.jam !== undefined) {
    // A Goo Jam has to stop a standing tower or bunker: the engine's own test, as the attack screen's `jamHits`.
    const centre = screenOf(event.x, event.y);
    return yard.buildings.some((building) => building.hp > 0 && canJam(building, yard.kind) &&
      bombReaches(spec, building.sx - centre.x, building.sy + building.middle - centre.y, propsSizeOf(building.type)));
  }
  if (spec.resource === 3) {
    return battle.creeps().some((creep) => !creep.friendly && creep.hp > 0 &&
      Math.hypot(creep.ix - event.x, creep.iy - event.y) <= puttyReach(spec));
  }
  const targets = blastTouching(event, bombBlast(spec), standing).filter((building) =>
    building.kind !== "enemy" && building.kind !== "immovable");
  if (targets.length === 0) return false;
  const fallen = new Set(battle.state().destroyedIds);
  return targets.some(({ id }) => !fallen.has(id));
};

/**
 * Replays an abandoned attack to the tick its attacker was last seen at.
 *
 * @param input - The rows as stored, the checkpointed log and its tick.
 * @returns What the attack save would have written.
 */
export const replayAbandonedAttack = (
  input: AbandonedInput,
  watchMaker: HandEndWatchMaker = engineWatch
): AbandonedOutcome => {
  const { defender, attacker, log, declareWar } = input;
  const kind = defender.kind ?? combatKindOf(defender.type);
  const buildingdata = defender.buildingdata ?? {};
  // Only the siege weapons the attacker held, each at its Lab level (Inferno WP 6.8).
  const events = fightableSiege(ordered(log.events), attacker.siege);
  const siege = siegeLevelsOf(attacker.siege);
  const lastEvent = events.reduce((last, event) => Math.max(last, Math.floor(event.t)), 0);
  const levels = academyLevels(attacker.academy);
  const end = Math.max(Math.floor(input.tick), lastEvent);

  const engineYard = buildEngineYard({
    buildingdata,
    buildinghealthdata: defender.buildinghealthdata ?? null,
    resources: defender.resources ?? null,
    kind,
    height: defender.height ?? null,
  });
  // The battle empties the engine yard's producers in place.
  const storedBefore = new Map(engineYard.buildings.map((building) => [building.id, building.stored]));
  const battle = createBattle(
    engineYard,
    {
      seed: log.seed,
      levels,
      // The Lab ranks the attack froze (issue #352): off the same academy as the levels.
      ranks: academyRanks(attacker.academy),
      ...(Object.keys(siege).length > 0 && { siege }),
      declareWar,
      ...(input.playerLevel !== undefined && { playerLevel: input.playerLevel }),
      ...battleDefence(input.defence),
      ...(input.descentYard !== undefined && { descentYard: input.descentYard }),
      ...(input.frostmaw === true && { frostmaw: true }),
      ...(input.brukkarg && { brukkarg: input.brukkarg }),
      ...(input.flashKrallen === false && { flashKrallen: false }),
      ...(input.wholeHealth === false && { wholeHealth: false }),
      ...(input.wholeZombieHealth === false && { wholeZombieHealth: false }),
      ...(input.powerlessKorath === true && { powerlessKorath: true }),
      ...(input.wallStopsChase === false && { wallStopsChase: false }),
      ...(input.footprintCells === false && { footprintCells: false }),
      ...(input.fomorAerialFirst === false && { fomorAerialFirst: false }),
      ...(input.fomorStays === false && { fomorStays: false }),
      ...(input.krampusCrystals === false && { krampusCrystals: false }),
      ...(input.housedWounds === false && { housedWounds: false }),
      ...(input.outpostBank === false && { outpostBank: false }),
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
  // Each fling's spot, held to the game's drop rule at its own tick (patch
  // 11.4, `refusedDropOf`); one on a standing building is not fought.
  const checkDrops = input.checkDrops === true;
  const checkBombs = input.checkBombTargets === true;
  const standing = checkDrops || checkBombs ? dropObstaclesOf(buildingdata, defender.buildinghealthdata ?? null, [], kind) : [];
  const logIndex = new Map(log.events.map((event, at) => [event, at] as const));
  const refusedDrops: RefusedDrop[] = [];
  const refusedBombs: RefusedBomb[] = [];
  const appliedEventIndices = input.trackApplied ? [] as number[] : undefined;
  let applied = 0;
  for (const [index, event] of events.entries()) {
    // The first event fought is never skipped: nothing ends an attack before it.
    if (applied > 0) runTo(Math.max(0, Math.floor(event.t)), false);
    else battle.runTo(Math.max(0, Math.floor(event.t)));
    if (ended || (appliedEventIndices && battle.over())) break;
    if (watched.has(index)) fallenBefore[String(index)] = [...battle.state().destroyedIds];
    if (checkDrops && event.kind === "fling") {
      const buildings = refusedDropOf(event, standing, levels, () => battle.state().destroyedIds);
      if (buildings.length > 0) {
        refusedDrops.push({ index: logIndex.get(event) ?? -1, t: event.t, x: event.x, y: event.y, buildings });
        continue;
      }
    }
    if (checkBombs && event.kind === "bomb" && !bombCanLand(event, standing, battle, engineYard)) {
      refusedBombs.push({ index: logIndex.get(event) ?? -1, id: event.id, t: event.t });
      continue;
    }
    battle.apply(event);
    appliedEventIndices?.push(logIndex.get(event) ?? -1);
    applied += 1;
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
  const felled = felledCount(combatYard, state.destroyedIds);

  const harvesterLoss: Record<string, number> = {};
  for (const building of kind === "inferno" || kind === "main" || kind === "wild" ? engineYard.buildings : []) {
    const gave = Math.trunc((storedBefore.get(building.id) ?? 0) - building.stored);
    if (building.kind === "resource" && gave > 0) harvesterLoss[String(building.id)] = gave;
  }

  return {
    tick: state.tick,
    buildinghealthdata: { ...state.health },
    damage,
    destroyed: derivedDestroyed(damage, kind),
    firedTraps: [...state.firedTraps],
    attackloot: loot,
    defenderDelta: whole(state.defenderLoss, -1),
    ...(Object.keys(harvesterLoss).length > 0 && { harvesterLoss }),
    flung: flungOf(log.events),
    attackerchampion,
    championsFlung: [...championsFlung].sort((one, other) => one - other),
    attackersiege: siegeAfter(attacker.siege, log.events),
    // In the web client's words (the shared `report.ts`), from this replay:
    // a refused fling was never fought, so it is not reported either.
    attackreport: attackReport(appliedEventIndices
      ? appliedEventIndices.map((index) => log.events[index]!)
      : withoutRefusedDrops(log, refusedDrops).events, {
      tick: state.tick,
      left: input.left ?? true,
      damagePercent: percent,
      buildingsDestroyed: felled,
      loot,
      defenderChampionsFell: state.defenderChampions.filter((caged) => caged.hp === 0).length,
    }),
    felled,
    bunkerLosses: state.bunkerLosses,
    bunkerGarrisons: state.bunkerGarrisons,
    defenderChampions: state.defenderChampions.map((caged) => ({ t: caged.t, hp: caged.hp })),
    lessons: state.lessons ?? [],
    ...(watched.size > 0 && { fallenBefore }),
    ...(refusedDrops.length > 0 && { refusedDrops }),
    ...(refusedBombs.length > 0 && { refusedBombs }),
    ...(appliedEventIndices && { appliedEventIndices }),
    attackers: state.attackers,
  };
};

/**
 * A log without the flings its replay refused ({@link AbandonedOutcome.refusedDrops}),
 * as the battle was fought: what a defence replay plays back and a report
 * tells. The log itself when nothing was refused.
 */
export const withoutRefusedDrops = (log: FlingLog, refused: readonly RefusedDrop[] | undefined): FlingLog => {
  if (!refused || refused.length === 0) return log;
  const out = new Set(refused.map((drop) => drop.index));
  return { ...log, events: log.events.filter((_, at) => !out.has(at)) };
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
 * @returns Each cell's new blob, what each cell gave (only cells that gave
 *   something), and anything the cells could not pay for.
 */
export const spendFlung = (
  cells: readonly SourceCell[],
  flung: Roster
): { updates: SourceCell[]; unpaid: Record<string, number>; taken: Record<string, Record<string, number>> } => {
  const { taken, unpaid } = takeFlung(
    cells.map((cell) => ({ baseid: cell.baseid, housed: countsOf(cell.m["housed"]) })),
    flung
  );
  const updates = cells.map((cell) => ({ baseid: cell.baseid, m: subtractHoused(cell.m, taken[cell.baseid]) }));
  return { updates, unpaid, taken };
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
