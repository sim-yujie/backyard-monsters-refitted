import { BaseType } from "../../enums/Base.js";
import { INFERNO_LISTED_MONSTERS, LISTED_MONSTERS, labAbility, maxTrainingLevel } from "../../game-data/monsterCatalogue.js";
import {
  ATTACK_COUNTDOWN_SECONDS,
  BOMBS,
  GRID_CELL,
  GRID_HEIGHT,
  GRID_WIDTH,
  LandFeature,
  RETREAT_GRACE_SECONDS,
  academyLevels,
  academyRanks,
  championByType,
  defenderForcesOf,
  dropObstaclesOf,
  dropRadius,
  flingCost,
  flingerPayload,
  overlappingBuildings,
  ticks,
  type CombatBuildingDataMap,
  type CombatTargetKind,
  type DefenderForces,
  type FlingEvent,
  type FlingDrop,
  type FlingLog,
  type LandFeatureId,
  type ResourceAmounts,
} from "../../game-rules/combat/index.js";
import type { ChampionData } from "../../schemas/ChampionSchema.js";
import type { BuildingHealthData } from "../../types/BuildingData.js";
import { MAX_CHECKPOINT_EVENTS } from "../base/attackCheckpoint.js";
import {
  replayAbandonedAttack,
  type AbandonedInput,
  type AbandonedOutcome,
} from "../base/combat/abandonedAttack.js";
import { bombSpendOf, type BombAttacker, type BombSpend } from "../base/combat/bombSpend.js";
import { championRoomOf } from "../base/combat/flingRoom.js";
import { championsAfterDefence } from "../base/combat/defenderChampion.js";
import type { CatapultShot, Drop, LiveFlingEvent } from "./practiceTypes.js";

const ACADEMY = Object.fromEntries([...LISTED_MONSTERS, ...INFERNO_LISTED_MONSTERS].map(({ id }) => [
  id, { level: maxTrainingLevel(id), powerup: labAbility(id)?.costs.length ?? 0 },
]));
const LEVELS = academyLevels(ACADEMY);
const RANKS = academyRanks(ACADEMY);
export const DOMINION_BATTLE_TICK_LIMIT = ticks(ATTACK_COUNTDOWN_SECONDS + RETREAT_GRACE_SECONDS);

/** Max-level MR2 flinger. Each deployment in the practice list is one fling. */
export const dominionFlingPayload = flingerPayload();

type DominionYardKind = Extract<CombatTargetKind, "main" | "outpost" | "wild">;

export interface DominionBattleDefender {
  readonly buildingdata: CombatBuildingDataMap;
  readonly buildinghealthdata?: BuildingHealthData | null;
  readonly academy?: unknown;
  readonly champion?: readonly ChampionData[] | null;
  readonly resources?: Partial<ResourceAmounts> | null;
  readonly kind?: DominionYardKind;
  readonly height?: number;
  readonly land?: LandFeatureId;
}

/** A monster or champion drop in Cartesian yard units, before isometric projection. */
export type DominionDeployment = Readonly<Drop>;

export interface DominionBattleInput {
  /** Seed assigned by the server, carried by the replay. */
  readonly seed: number;
  readonly defender: DominionBattleDefender;
  readonly attackerChampions: readonly ChampionData[];
  /** The caller checks these against the attacker's event housing before running the battle. */
  readonly deployments: readonly DominionDeployment[];
  /** What one fling carries, from the best Flinger in reach. A complete one by default. */
  readonly flingRoom?: number;
  readonly bombs?: readonly Readonly<CatapultShot>[];
  /** Level and purse from the attacker's event yard at the start of the attack. */
  readonly catapult?: Readonly<BombAttacker>;
}

const normalizedYard = ({ buildingdata, buildinghealthdata }: DominionBattleDefender) => {
  const health = { ...buildinghealthdata };
  const buildings = Object.fromEntries(Object.entries(buildingdata).map(([key, building]) => {
    const { hp, ...fields } = building;
    const id = String(building.id ?? key);
    if (health[id] === undefined && typeof hp === "number" && Number.isFinite(hp)) health[id] = hp;
    return [key, { ...fields, X: building.X ?? building.x, Y: building.Y ?? building.y }];
  }));
  return { buildingdata: buildings, buildinghealthdata: health };
};

const inBounds = (value: number, cells: number): boolean =>
  Number.isFinite(value) && Math.abs(value) < cells * GRID_CELL / 2;

const atTick = (at = 0): number => {
  if (!Number.isSafeInteger(at) || at < 0 || at >= ATTACK_COUNTDOWN_SECONDS) {
    throw new RangeError("Choose an action time from 0 to 299 seconds.");
  }
  return ticks(at);
};

const dropOf = (
  { id, count, x, y, at }: DominionDeployment,
  champions: readonly ChampionData[],
  room = dominionFlingPayload,
): FlingDrop => {
  if (!Number.isSafeInteger(count) || count < 1 || !inBounds(x, GRID_WIDTH) || !inBounds(y, GRID_HEIGHT)) {
    throw new RangeError("Choose a positive whole number of monsters and a point inside the yard.");
  }
  const event = { kind: "fling" as const, t: atTick(at), x, y };
  let armed: Omit<FlingDrop, "r">;
  if (Object.hasOwn(LEVELS, id)) {
    armed = { ...event, monsters: { [id]: count } };
  } else {
    const champion = champions.find((entry) => championByType(entry.t) === id && entry.status === 0 && entry.hp > 0);
    if (!champion || count !== 1) throw new RangeError("Choose an available monster or active champion.");
    const { t, l, pl, fb, hp, s } = champion;
    armed = { ...event, monsters: {}, champion: { t, l, pl, fb, s, hp } };
  }
  const cost = flingCost(armed, LEVELS);
  if (cost > room) throw new RangeError("The deployment exceeds the flinger's capacity.");
  return { ...armed, r: dropRadius(cost) };
};

/** The shared drop rule, for choosing legal drop spots before building a practice plan. */
export const dominionDropAllowed = (
  defender: DominionBattleDefender,
  deployment: DominionDeployment,
  attackerChampions: readonly ChampionData[] = [],
): boolean => {
  try {
    const drop = dropOf(deployment, attackerChampions);
    const normalized = normalizedYard(defender);
    const obstacles = dropObstaclesOf(normalized.buildingdata, normalized.buildinghealthdata, [], defender.kind);
    return overlappingBuildings(drop, 2 * drop.r, obstacles).length === 0;
  } catch (err) {
    if (err instanceof RangeError) return false;
    throw err;
  }
};

interface PlannedAction {
  readonly event: FlingEvent;
  /** Index into the submitted list for this action's kind. */
  readonly index: number;
  /** Damage bombs clear the way and a Goo Jam stops the defences first. Putty goes after newly flung attackers. */
  readonly order: number;
}

interface PreparedBattle {
  readonly run: AbandonedInput;
  readonly actions: readonly PlannedAction[];
  readonly catapult: Readonly<BombAttacker>;
}

const bombOf = ({ id, x, y, at }: Readonly<CatapultShot>, index: number): PlannedAction => {
  if (!inBounds(x, GRID_WIDTH) || !inBounds(y, GRID_HEIGHT)) {
    throw new RangeError("Choose a Catapult target inside the yard.");
  }
  return {
    event: { kind: "bomb", id, x, y, t: atTick(at) },
    index,
    order: BOMBS.find((bomb) => bomb.id === id)?.resource === 3 ? 2 : 0,
  };
};

const checkBombPlan = (log: FlingLog, catapult: Readonly<BombAttacker>): void => {
  const detail = bombSpendOf(log, catapult).violations[0]?.detail;
  if (!detail) return;
  switch (detail.reason) {
    case "catapultLevel": throw new RangeError("Your Catapult does not unlock this shot.");
    case "secondBomb": throw new RangeError("Only one Catapult shot of each resource is allowed per attack.");
    case "unaffordable": throw new RangeError("You need more resources to fire this Catapult shot.");
    default: throw new RangeError("Choose a Catapult shot from the roster.");
  }
};

const prepareBattle = ({
  defender, seed, deployments, attackerChampions, bombs = [], catapult = { catapultLevel: 0, resources: null }, flingRoom,
}: DominionBattleInput): PreparedBattle => {
  if (!Number.isSafeInteger(seed) || seed < 0 || seed > 0xffffffff) throw new RangeError("Invalid combat seed.");
  if (deployments.length + bombs.length === 0 || deployments.length + bombs.length > MAX_CHECKPOINT_EVENTS) {
    throw new RangeError("Invalid attack plan length.");
  }
  if (bombs.length > 4) throw new RangeError("At most four Catapult shots are allowed per attack.");

  const championsSent = new Set<number>();
  const actions: PlannedAction[] = deployments.map((deployment, index) => {
    const event = dropOf(deployment, attackerChampions, flingRoom);
    if (event.champion) {
      if (championsSent.has(event.champion.t)) throw new RangeError("A champion can be deployed once per battle.");
      championsSent.add(event.champion.t);
    }
    return { event, index, order: 1 };
  });
  actions.push(...bombs.map(bombOf));
  actions.sort((a, b) => a.event.t - b.event.t || a.order - b.order || a.index - b.index);
  const log: FlingLog = { v: 1, seed, events: actions.map(({ event }) => event) };
  if (bombs.length > 0) checkBombPlan(log, catapult);

  const kind = defender.kind ?? "main";
  const type = kind === "wild" ? BaseType.TRIBE : kind === "outpost" ? BaseType.OUTPOST : BaseType.MAIN;
  const yard = normalizedYard(defender);
  const run: AbandonedInput = {
    defender: { ...yard, kind, type, height: defender.height, resources: defender.resources },
    attacker: { academy: ACADEMY, champion: [...attackerChampions], siege: null },
    defence: dominionDefenderForces(defender, yard),
    log,
    tick: DOMINION_BATTLE_TICK_LIMIT,
    declareWar: false,
    fightOn: true,
    checkDrops: true,
    checkBombTargets: bombs.length > 0,
    trackApplied: true,
    left: false,
  };
  return { run, actions, catapult };
};

const resultOf = (defender: DominionBattleDefender, prepared: PreparedBattle, outcome: AbandonedOutcome) => {
  const { run, actions, catapult } = prepared;
  const accepted = (outcome.appliedEventIndices ?? []).map((index) => actions[index]!);
  const attackers = outcome.attackers ?? [];
  const flung = Object.fromEntries(attackers
    .filter((row) => !row.champion && row.sent > 0)
    .map((row) => [row.monsterId, row.sent]));
  const replay: FlingLog & {
    readonly tick: number;
    readonly levels: typeof LEVELS;
    readonly ranks: typeof RANKS;
    readonly defence: NonNullable<AbandonedInput["defence"]>;
  } = {
    ...run.log,
    events: accepted.map(({ event }) => event),
    tick: outcome.tick,
    levels: LEVELS,
    ranks: RANKS,
    defence: run.defence!,
  };
  const bombSpend: BombSpend["spend"] = bombSpendOf(replay, catapult).spend;
  return {
    damage: outcome.damage,
    destroyed: outcome.destroyed,
    buildinghealthdata: outcome.buildinghealthdata,
    loot: outcome.attackloot,
    defenderDelta: outcome.defenderDelta,
    harvesterLoss: outcome.harvesterLoss,
    attackerChampions: outcome.attackerchampion ?? [],
    defenderChampions: championsAfterDefence(defender.champion, outcome.defenderChampions) ?? [],
    firedTraps: outcome.firedTraps,
    bunkerGarrisons: outcome.bunkerGarrisons,
    flung,
    attackers,
    report: outcome.attackreport,
    tick: outcome.tick,
    refusedDrops: (outcome.refusedDrops ?? []).map((drop) => ({ ...drop, index: actions[drop.index]!.index })),
    refusedBombs: (outcome.refusedBombs ?? []).map((bomb) => ({ ...bomb, index: actions[bomb.index]!.index })),
    acceptedDrops: accepted.filter(({ event }) => event.kind === "fling").map(({ index }) => index),
    acceptedBombs: accepted.filter(({ event }) => event.kind === "bomb").map(({ index }) => index),
    bombSpend,
    replay,
  };
};

/** Synchronous deterministic simulation for local tools and batching in a practice worker. */
export const simulateDominionBattle = (input: DominionBattleInput) => {
  const prepared = prepareBattle(input);
  return resultOf(input.defender, prepared, replayAbandonedAttack(prepared.run));
};

export type DominionBattleResult = ReturnType<typeof simulateDominionBattle>;

/** Use the existing replay workers when serving interactive requests. */
export const simulateDominionBattleInWorker = async (input: DominionBattleInput): Promise<DominionBattleResult> => {
  const prepared = prepareBattle(input);
  const { replayAbandonedInWorker } = await import("../base/combat/replayRunner.js");
  return resultOf(input.defender, prepared, await replayAbandonedInWorker(prepared.run));
};

export const dominionDefenderForces = (defender: DominionBattleDefender, yard = normalizedYard(defender)): DefenderForces => {
  // Native Map Room 2 applies land bonuses to its camps and outposts.
  const land = defender.kind === "wild" || defender.kind === "outpost" ? defender.land : undefined;
  const forces = defenderForcesOf({
    ...yard,
    academy: defender.kind === "wild" ? defender.academy : ACADEMY,
    champion: defender.champion,
  });
  return land !== undefined && land !== LandFeature.OPEN ? { ...forces, land } : forces;
};

type LiveCombatLog = FlingLog & { readonly events: readonly Exclude<FlingEvent, { kind: "siege" }>[] };

/** Freeze the charges and champion equipment from this attack's roster, not the browser's log. */
export function liveFlingLog(
  seed: number, events: readonly LiveFlingEvent[], tick: number, housed: Readonly<Record<string, number>>,
  champions: readonly ChampionData[], catapult: Readonly<BombAttacker>, room = dominionFlingPayload,
): LiveCombatLog {
  if (!Number.isSafeInteger(tick) || tick < 0 || tick > DOMINION_BATTLE_TICK_LIMIT || events.length > MAX_CHECKPOINT_EVENTS) {
    throw new RangeError("Invalid attack checkpoint.");
  }
  const left = new Map(Object.entries(housed));
  const sent = new Set<number>();
  const recalled = new Set<number>();
  let previous = 0;
  let retreated = false;
  const actions: LiveCombatLog["events"] = events.map(event => {
    const { t } = event;
    if (retreated || !Number.isSafeInteger(t) || t < previous || t > tick) {
      throw new RangeError("The attack log goes back in time or continues past retreat.");
    }
    previous = t;
    if (event.kind === "retreat") {
      if (t !== tick) throw new RangeError("The attack must end on its retreat tick.");
      retreated = true;
      return { kind: "retreat", t };
    }
    if (event.kind === "championRetreat") {
      if (!sent.has(event.c) || recalled.has(event.c)) throw new RangeError("This champion cannot retreat.");
      recalled.add(event.c);
      return { kind: "championRetreat", t, c: event.c };
    }
    if (!inBounds(event.x, GRID_WIDTH) || !inBounds(event.y, GRID_HEIGHT) || t >= ticks(ATTACK_COUNTDOWN_SECONDS)) {
      throw new RangeError("The order is outside the yard or the deployment window.");
    }
    if (event.kind === "bomb") return { kind: "bomb", t, x: event.x, y: event.y, id: event.id };
    const monsters = Object.fromEntries(Object.entries(event.monsters).sort(([a], [b]) => a.localeCompare(b)).filter(([id, count]) => {
      if (!Object.hasOwn(LEVELS, id) || !Number.isSafeInteger(count) || count < 0 || count > (left.get(id) ?? 0)) {
        throw new RangeError("The army still needs more monsters in housing.");
      }
      left.set(id, (left.get(id) ?? 0) - count);
      return count > 0;
    }));
    let champion: FlingDrop["champion"];
    if (event.champion) {
      const selected = champions.find(entry => entry.t === event.champion!.t && entry.status === 0 && entry.hp > 0);
      if (!selected || sent.has(selected.t)) throw new RangeError("Choose an available champion.");
      sent.add(selected.t);
      const { t, l, pl, fb, s, hp } = selected;
      champion = { t, l, pl, fb, s: event.champion.s ?? s, hp };
    } else if (!Object.keys(monsters).length) {
      throw new RangeError("Choose a monster or champion to deploy.");
    }
    // A champion takes its own room first, as in Map Room 2.
    if (flingCost({ monsters }, LEVELS) + championRoomOf(champion) > room) {
      throw new RangeError("The deployment exceeds the flinger's capacity.");
    }
    const payload = { monsters, ...(champion && { champion }) };
    return { kind: "fling", t, x: event.x, y: event.y, r: dropRadius(flingCost(payload, LEVELS)), ...payload };
  });
  const log: LiveCombatLog = { v: 1, seed, events: actions };
  checkBombPlan(log, catapult);
  return log;
}

/** Simulate the exact native clock, including same-tick orders and both kinds of retreat. */
export async function replayDominionLive(
  defender: DominionBattleDefender, attackerChampions: ChampionData[], catapult: BombAttacker,
  log: FlingLog, tick: number, fightOn: boolean, defence: DefenderForces,
): Promise<DominionBattleResult> {
  const kind = defender.kind ?? "main";
  const type = kind === "wild" ? BaseType.TRIBE : kind === "outpost" ? BaseType.OUTPOST : BaseType.MAIN;
  const yard = normalizedYard(defender);
  const run: AbandonedInput = {
    defender: { ...yard, kind, type, height: defender.height, resources: defender.resources },
    attacker: { academy: ACADEMY, champion: attackerChampions, siege: null },
    defence,
    log, tick, declareWar: false, fightOn, checkDrops: true, checkBombTargets: true, trackApplied: true, left: false,
  };
  const actions = log.events.map((event, index) => ({ event, index, order: 0 }));
  const { replayAbandonedInWorker } = await import("../base/combat/replayRunner.js");
  return resultOf(defender, { actions, catapult, run }, await replayAbandonedInWorker(run));
}
