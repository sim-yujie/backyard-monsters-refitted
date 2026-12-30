import { RAID_CHAMPION_LEAVE_SECONDS, RAID_MAX_RAIDERS, type RaidThreatStep } from "../../config/RaidThreatConfig.js";
import { Tribe } from "../../enums/Tribes.js";
import { mulberry32 } from "../../game-rules/combat/rng.js";
import { buildEngineYard } from "../../game-rules/combat/yard.js";
import type {
  BuildingHealthMap,
  CombatBuildingDataMap,
  RaidChampion,
  RaidLog,
  ResourceAmounts,
  Roster,
} from "../../game-rules/combat/types.js";
import { RAID_WALK, raidArmy, raidWalk, type RaidArmy } from "./raidArmy.js";
import { rankRaidSolutions, raidSolutions } from "./raidDirection.js";
import { byMonsterNumber, championRaider, dropTicks, pickSideBearings, stagedRaidEvents } from "./raidDrops.js";
import { RAID_PREFERENCES, type RaidPreference } from "./raidPreferences.js";
import { raidThreatStep } from "./raidThreat.js";
import { chooseRaidTribe, type RaidCamp } from "./raidTribe.js";
import {
  FROST_AFTER_CHAIN_PERCENT,
  FROST_CHAMPION_LEVEL,
  FROST_TRIBE,
  KRAMPUS_TYPE,
  type FrostRoll,
  type FrostTribe,
} from "./frostRaid.js";
import { FROST_KRAMPUS_STEP as KRAMPUS_STEP } from "../../game-data/events/frostRaids.js";

export { RAID_LANDING_LIMIT, SWARM_GROUP, SWARM_SPACING_DEGREES, raidLanding } from "./raidDrops.js";

/**
 * The raid planner (#226 WP1, `docs/design/wild-raids.md` §5): from a saved
 * yard, the player's level and their more / same / less choice, the raid Flash
 * would have sent, as a raid log the engine fights (`replayRaid`).
 *
 * Pure: no database, no Redis, no clock. The same input and seed always give
 * the same plan. One stream off the seed draws the tribe's roll (used only
 * with no camps, `raidTribe.ts`), then the routes' scatter (`raidDirection.ts`).
 *
 * Every type lands in a disc `800 + d/2` out on the chosen bearing, `d/2`
 * across, where `d` is its distance from `raidArmy.ts` (`WMATTACK.SpawnA`,
 * `:678-722`). Kozu's swarm lands in threes instead, each three 8 degrees
 * further round than the last, and any one or two left over with the last
 * three (`:691-708`). Flash's loop spawned a whole three while any were left,
 * then the leftovers again, so a count that was not a multiple of three
 * came with three extra; here the swarm is exactly its planned size.
 *
 * The engine's grid stops 1,300 yard units out, and a raider landed off it
 * walks straight through walls until it is on (raid00's WP0 note), so a disc
 * that would reach past the grid is pulled in along its bearing, and only if
 * that is not enough (it would have to sit inside the 800 ring) made smaller
 * (`raidLanding`, now in `raidDrops.ts`).
 *
 * Beta 10 (owner 27 Nov 2026, "Beta 10 threat" in the design): the raid is
 * planned at the player's threat, whose row in `config/RaidThreatConfig.ts`
 * grows it: a bigger army, Vorgs and Zafreetis, more sides (the first the
 * least-defended way in, the others the next least-defended at least 90
 * degrees apart), timed groups, and one random champion. Threat 0 is exactly
 * the raid before beta 10: every new draw from the seed comes after the
 * tribe's and the routes', and one side and one group at tick 0 give the same
 * waves.
 */


/** Vorg and Zafreeti, the flying healers higher threats bring (beta 10). */
export const RAID_VORG = "C16";
export const RAID_ZAFREETI = "C15";

/** How far behind the army's furthest type the healers start, so they follow it in. */
export const HEALER_LEAD = 40;

/** What the planner is handed. */
export interface RaidPlanInput {
  readonly buildingdata: CombatBuildingDataMap;
  readonly buildinghealthdata?: BuildingHealthMap | null;
  /** The bank, for what a silo or Town Hall is worth to Abunakki and Dreadnaut. */
  readonly resources?: Partial<ResourceAmounts> | null;
  /** The player's level, which picks the monsters. */
  readonly level: number;
  readonly preference: RaidPreference;
  /** The raid's own seed. */
  readonly seed: number;
  /** The player's Map Room 1 camps, which pick the tribe (`raidTribe.ts`); none on Map Room 2. */
  readonly camps?: readonly RaidCamp[] | null;
  /** The player's raid threat (`raidThreat.ts`); absent 0, the raid before beta 10. */
  readonly threat?: number;
  /**
   * Whether this raid may be one of Frostmaw's frost raids (`frostRaid.ts`
   * `frostRollFor`): `roll` draws the after-chain chance from the seed,
   * `force` makes it one. Absent: none, and no draw.
   */
  readonly frost?: FrostRoll;
  /** Of every hundred raids that roll, how many are frost raids (the run's after-chain chance); `FROST_AFTER_CHAIN_PERCENT` when absent. */
  readonly frostPercent?: number;
  /** The player has met Frostmaw already: a frost raid warns openly, not as "???". */
  readonly frostmawMet?: boolean;
  /**
   * One of the Christmas chain's raid steps, 3-5 (`frostChain.ts`): a frost
   * raid outright, always a mystery, at the {@link threat} given (the caller
   * moves it by the step, `chainStepThreat`); Krampus at level 6 leads step 5
   * only, and steps 3 and 4 bring no champion.
   */
  readonly chainStep?: number;
}

/** A planned raid. */
export interface RaidPlan {
  /** The tribe that raids: one of the four, or "Frost" for Frostmaw's frost raid. */
  readonly tribe: Tribe | FrostTribe;
  /** Degrees the raid comes in on, 0 to 337.5. */
  readonly bearing: number;
  /** The building the route was planned to (the first target). */
  readonly targetId: number;
  /** Tower fire along the chosen route (0: no tower covers it). */
  readonly damageTaken: number;
  readonly army: Roster;
  readonly log: RaidLog;
  /** The threat it was planned at (beta 10); absent on a raid planned before. */
  readonly threat?: number;
  /** Every side it lands from, the first {@link bearing} (beta 10). */
  readonly sides?: readonly number[];
  /** The wild champion it brings, if any (beta 10). */
  readonly champion?: RaidChampion;
  /**
   * One of Frostmaw's frost raids (`frostRaid.ts`): {@link tribe} is
   * `"Frost"`, every wave is frost, and Krampus leads it at level 6.
   */
  readonly frost?: true;
  /** A frost raid's warning is a mystery ("???", silhouettes): the player has not met Frostmaw yet. */
  readonly mystery?: true;
  /** A frost raid's army is planned as this tribe's (its routes), then turned to frost monsters ({@link frostArmy}). */
  readonly armyTribe?: Tribe;
  /** The Christmas chain's step this raid plays, 3-5 (`frostChain.ts`); the landing counts it. */
  readonly chainStep?: number;
  /** That chain's run: its start, unix seconds (set by the opener, `raidFlow.ts` `openFrostChainRaid`). */
  readonly chainRun?: number;
}

/**
 * The frost tribe's monsters (owner, 8 Dec 2026: "the 8 frost-skin
 * monsters"): the ones with a frost look (web `monsterSkins.ts`
 * `FROST_MONSTERS`), with their frost abilities (`frost.ts`).
 */
export const FROST_ARMY_MONSTERS: readonly string[] = ["C1", "C5", "C6", "C8", "C9", "C10", "C14", "C16"];

/**
 * Each other raider turned into the frost monster closest to its part in a
 * raid (`raidArmy.ts`'s roles): tanks to Ichi (C6) and Crabatron (C10),
 * damage to Fang (C8) and Teratorn (C14, frostballs), looters and fodder to
 * Brain (C9), Zafreeti's healing to Vorg (C16). One for one, so the army's
 * size is the threat's.
 */
export const FROST_ARMY_SWAP: Readonly<Record<string, string>> = {
  C2: "C6",
  C3: "C9",
  C4: "C8",
  C7: "C8",
  C11: "C14",
  C12: "C10",
  C13: "C6",
  C15: "C16",
};

/**
 * An army and its start distances turned to frost monsters
 * ({@link FROST_ARMY_SWAP}); a type the swap does not know, and not a frost
 * one, becomes Pokey (C1). Two types turned into one add up, and keep the
 * nearer start. Pure.
 */
export const frostArmy = (
  army: Roster,
  distances: Readonly<Record<string, number>>
): { army: Roster; distances: Record<string, number> } => {
  const out: Record<string, number> = {};
  const near: Record<string, number> = {};
  for (const [monster, count] of Object.entries(army)) {
    if (!(count > 0)) continue;
    const frost = FROST_ARMY_MONSTERS.includes(monster) ? monster : (FROST_ARMY_SWAP[monster] ?? "C1");
    out[frost] = (out[frost] ?? 0) + count;
    const distance = distances[monster];
    if (distance !== undefined) near[frost] = near[frost] === undefined ? distance : Math.min(near[frost]!, distance);
  }
  return { army: out, distances: near };
};


/**
 * The healers a threat adds: `share` of the tribe's army, rounded up (at least
 * one when the share is above 0).
 */
const healers = (share: number, armySize: number): number => (share > 0 ? Math.max(1, Math.ceil(share * armySize)) : 0);

/** A tribe's army with the threat's Vorgs and Zafreetis, who start behind it. */
export const withThreatHealers = (
  tribeArmy: RaidArmy,
  step: Pick<RaidThreatStep, "vorgShare" | "zafreetiShare">
): { monsters: Record<string, number>; distances: Record<string, number> } => {
  const armySize = Object.values(tribeArmy.monsters).reduce((sum, count) => sum + count, 0);
  const monsters: Record<string, number> = { ...tribeArmy.monsters };
  const distances: Record<string, number> = { ...tribeArmy.distances };
  const behind = Math.max(RAID_WALK, ...Object.values(tribeArmy.distances)) + HEALER_LEAD;
  for (const [monster, share] of [
    [RAID_VORG, step.vorgShare],
    [RAID_ZAFREETI, step.zafreetiShare],
  ] as const) {
    const count = armySize > 0 ? healers(share, armySize) : 0;
    if (count <= 0) continue;
    monsters[monster] = (monsters[monster] ?? 0) + count;
    distances[monster] ??= behind;
  }
  return { monsters, distances };
};

/**
 * An army held to {@link RAID_MAX_RAIDERS}: over it, every type scaled down in
 * proportion so the whole is the cap (largest remainders round up, ties to
 * the lower monster number), and at least one of a type that had any.
 */
export const capRaidArmy = (army: Roster, cap = RAID_MAX_RAIDERS): Roster => {
  const total = Object.values(army).reduce((sum, count) => sum + Math.max(0, count), 0);
  if (total <= cap) return army;
  const types = Object.keys(army)
    .filter((monster) => (army[monster] ?? 0) > 0)
    .sort(byMonsterNumber);
  const exact = types.map((monster) => ((army[monster] ?? 0) * cap) / total);
  const counts = exact.map((share) => Math.floor(share));
  let left = cap - counts.reduce((sum, count) => sum + count, 0);
  const order = types
    .map((_, at) => at)
    .sort((one, other) => exact[other]! - counts[other]! - (exact[one]! - counts[one]!) || one - other);
  for (const at of order) {
    if (left <= 0) break;
    counts[at]! += 1;
    left -= 1;
  }
  return Object.fromEntries(types.map((monster, at) => [monster, Math.max(1, counts[at]!)]));
};

/**
 * Plan a raid, or null when the yard has nothing a raid could head for (no
 * harvester, storage, tower or other attackable building standing).
 */
export const planRaid = (input: RaidPlanInput): RaidPlan | null => {
  const rng = mulberry32(input.seed);
  const tribe = chooseRaidTribe(rng, input.level, input.camps ?? null);
  const yard = buildEngineYard({
    buildingdata: input.buildingdata,
    buildinghealthdata: input.buildinghealthdata ?? null,
    resources: input.resources ?? null,
    kind: "main",
  });
  const ranked = rankRaidSolutions(tribe, raidSolutions(tribe, yard, rng));
  const solution = ranked[0];
  if (!solution) return null;

  const threat = Math.max(0, Math.floor(input.threat ?? 0));
  const step = raidThreatStep(threat);
  const effect = RAID_PREFERENCES[input.preference];
  const target = solution.target;
  const tribeArmy = raidArmy(tribe, {
    types: yard.buildings.map((building) => building.type),
    level: input.level,
    amplifier: effect.amplifier * step.size,
    damageTaken: solution.damageTaken,
    resourcesGained: solution.resourcesGained,
    walk: raidWalk(Math.hypot(solution.entry.x - target.sx, solution.entry.y - target.sy)),
  });

  // The healers trail the army in; the whole is held to the cap.
  const { monsters: withHealers, distances } = withThreatHealers(tribeArmy, step);
  const capped = capRaidArmy(withHealers);

  // New draws only from here, so threat 0 keeps the seed's old raid.
  const sides = pickSideBearings(
    ranked.map((way) => way.bearing),
    step.sides,
  );
  const chainStep = input.chainStep;
  const threatChampion =
    step.championLevel > 0 && chainStep === undefined
      ? championRaider(rng, step.championLevel, step.championPower, undefined, dropTicks(RAID_CHAMPION_LEAVE_SECONDS))
      : undefined;
  // Frostmaw's frost raid: drawn last, and only when it may be one, so every
  // other raid keeps its seed's draws. Krampus at level 6 leads it in place
  // of the threat's champion; a chain step is one outright, with Krampus at
  // step 5 only.
  const frost =
    chainStep !== undefined ||
    (input.frost !== undefined &&
      (input.frost === "force" || rng.int(100) < (input.frostPercent ?? FROST_AFTER_CHAIN_PERCENT)));
  const krampus = frost && (chainStep === undefined || chainStep >= KRAMPUS_STEP);
  const champion = krampus
    ? championRaider(
        rng,
        FROST_CHAMPION_LEVEL,
        step.championPower,
        [KRAMPUS_TYPE],
        dropTicks(RAID_CHAMPION_LEAVE_SECONDS),
      )
    : frost
      ? undefined
      : threatChampion;
  // The frost tribe's monsters only (owner, 8 Dec 2026).
  const turned = frost ? frostArmy(capped, distances) : null;
  const army = turned ? turned.army : capped;
  const startDistances = turned ? turned.distances : distances;
  const mystery = frost && (chainStep !== undefined || !input.frostmawMet);

  return {
    tribe: frost ? FROST_TRIBE : tribe,
    bearing: solution.bearing,
    targetId: target.id,
    damageTaken: solution.damageTaken,
    army,
    log: {
      v: 1,
      seed: input.seed,
      events: stagedRaidEvents({
        bearings: sides,
        army,
        distances: startDistances,
        drops: step.drops,
        dropGapTicks: dropTicks(step.dropGapSeconds),
        swarm: tribe === Tribe.KOZU,
        strength: step.strength,
        ...(frost ? { frost: true } : {}),
        ...(champion ? { champion } : {}),
        retreatAfterTicks: dropTicks(step.retreatSeconds),
      }),
    },
    threat,
    sides,
    ...(champion ? { champion } : {}),
    ...(frost ? { frost: true as const, armyTribe: tribe, ...(mystery ? { mystery: true as const } : {}) } : {}),
    ...(chainStep !== undefined ? { chainStep } : {}),
  };
};
