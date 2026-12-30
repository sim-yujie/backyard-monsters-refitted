import { INFERNO_RAID_LEAVE_SECONDS, INFERNO_RAID_SIZE, INFERNO_RAID_SWAP } from "../../config/InfernoRaidConfig.js";
import { RAID_CHAMPION_LEAVE_SECONDS } from "../../config/RaidThreatConfig.js";
import { Env } from "../../enums/Env.js";
import { BaseType } from "../../enums/Base.js";
import { Tribe } from "../../enums/Tribes.js";
import { monsterStat } from "../../game-rules/combat/stats.js";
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
import type { Save } from "../../database/models/save.model.js";
import { ATTACK_ONLINE_SECONDS, isOnline, type PresenceMarks } from "../user/online.js";
import { championRaider, dropTicks, pickSideBearings, spreadBearings, stagedRaidEvents } from "./raidDrops.js";
import { rankRaidSolutions, raidSolutions } from "./raidDirection.js";
import { raidArmy, raidWalk } from "./raidArmy.js";
import { capRaidArmy, withThreatHealers } from "./raidPlan.js";
import type { RaidPreference } from "./raidPreferences.js";
import {
  RAID_PREFERENCES,
  SESSIONS_BETWEEN_RAIDS,
  boughtProtection,
  raidGapEndsAt,
  readSchedule,
  scheduleColumn,
  startSession,
  yardDamaged,
  type RaidDueSave,
} from "./raidSchedule.js";
import type { OpenRaid, RaidScreen } from "./raidStore.js";
import { clampThreat, raidThreatStep } from "./raidThreat.js";
import { chooseRaidTribe } from "./raidTribe.js";

/**
 * Moloch's raids on the player's own Inferno yard (beta 11, owner grilling
 * of 4 Dec 2026, `docs/design/wild-raids.md` §13): the Inferno's version of
 * the wild monster raid. The same alert, warning, live fight and landing as
 * the surface's (`raidFlow.ts`), with these differences, all here:
 *
 * - Every Inferno yard, from the day it appears: no player level or Map Room gate.
 * - Moloch's own monsters, but the surface's sizing (owner, 30 Dec 2026,
 *   before it a ladder by Inferno level): the army a surface tribe would send
 *   at the yard, swapped to its Inferno counterparts
 *   (`config/InfernoRaidConfig.ts`), at a threat of its own kept on the
 *   Inferno row. The champion is always Korath.
 * - Its own clock: the schedule is the Inferno row's own `aiattacks`, in the
 *   surface's shape (`raidSchedule.ts`), counted on Inferno yard loads, with
 *   the player's one more / same / less choice (kept on the main row and
 *   copied here at each count).
 * - It opens only on a ping that says "Inferno yard, Planner closed". One
 *   open raid per player in Redis (`raidStore.ts`) keeps it apart from a
 *   surface raid and Moloch's cave emergence raid: neither opens while the
 *   other is open.
 * - Stakes as on the surface (`infernoRaidLanding.ts`): 10 Shiny at 90%+,
 *   Bone, Coal, Sulfur and Magma stolen from the unbanked harvesters and the
 *   purse, damaged buildings repairing.
 *
 * This file is pure: no database, no Redis, no clock.
 */

/**
 * The open raid's and `recent`'s tribe for an Inferno raid. Not Moloch's
 * emergence tribe (`MOLOCH_TRIBE`, "moloch"), which has its own warning-less
 * flow; the game names it "Moloch".
 */
export const INFERNO_RAID_TRIBE = "Inferno";

/** Whether a raid (open, or what one landed) is an Inferno raid. */
export const isInfernoRaid = (raid: { readonly tribe?: string } | null | undefined): boolean =>
  raid?.tribe === INFERNO_RAID_TRIBE;

/** Korath's champion type (`RaidChampion.t`: 1 Gorgo, 2 Drull, 3 Fomor, 4 Korath). */
export const KORATH_TYPE = 4;

/** What planning an Inferno raid reads. */
export interface InfernoRaidPlanInput {
  readonly buildingdata: CombatBuildingDataMap;
  readonly buildinghealthdata?: BuildingHealthMap | null;
  /** The purse (`iresources` r1-r4) the raiders may take from. */
  readonly resources?: Partial<ResourceAmounts> | null;
  /** The player's Inferno level, which picks the monsters as the player's level does on the surface. */
  readonly infernoLevel: number;
  /** The Inferno row's own threat (`aiattacks.threat`); absent 0. */
  readonly threat?: number;
  /** The player's more / same / less choice; absent "same". */
  readonly preference?: RaidPreference;
  readonly seed: number;
}

/** An Inferno raid's plan, as the open raid keeps it; read as a `RaidPlan` by the flow. */
export interface InfernoRaidPlan {
  readonly tribe: typeof INFERNO_RAID_TRIBE;
  readonly inferno: true;
  /** The Inferno level it was planned for. */
  readonly infernoLevel: number;
  /** The threat it was planned at; absent on the pit raid, and on a raid planned before 30 Dec 2026. */
  readonly threat?: number;
  /** The surface tribe whose way of raiding it follows. */
  readonly style?: Tribe;
  readonly bearing: number;
  readonly targetId: number;
  readonly damageTaken: number;
  readonly army: Roster;
  readonly log: RaidLog;
  readonly sides: readonly number[];
  readonly champion?: RaidChampion;
}

/**
 * A surface army and its start distances as Moloch's monsters
 * ({@link INFERNO_RAID_SWAP}), each kind filling the housing space of the one
 * it stands in for (at least one of a kind that had any). The distances are
 * how far a kind walks to arrive with the others, so they follow its speed.
 * Two kinds turned into one add up and keep the nearer start. Pure.
 */
export const infernoArmy = (
  army: Roster,
  distances: Readonly<Record<string, number>>
): { army: Roster; distances: Record<string, number> } => {
  const space: Record<string, number> = {};
  const near: Record<string, number> = {};
  for (const [monster, count] of Object.entries(army)) {
    if (!(count > 0)) continue;
    const swap = INFERNO_RAID_SWAP[monster] ?? "IC1";
    space[swap] = (space[swap] ?? 0) + count * monsterStat(monster, "cStorage", 1);
    const distance = distances[monster];
    if (distance === undefined) continue;
    const walk = (distance * monsterStat(swap, "speed", 1)) / monsterStat(monster, "speed", 1);
    near[swap] = near[swap] === undefined ? walk : Math.min(near[swap]!, walk);
  }
  const out = Object.entries(space).map(
    ([monster, room]) => [monster, Math.max(1, Math.round(room / monsterStat(monster, "cStorage", 1)))] as const
  );
  return { army: Object.fromEntries(out), distances: near };
};

/**
 * The raid for an Inferno yard: the surface's planner (`raidPlan.ts`
 * `planRaid`) on the Inferno yard, with the same draws in the same order, its
 * army swapped to Moloch's monsters. They fight at the player's own Inferno
 * Academy levels, as the surface's raiders do at the player's. Null for a
 * yard with nothing standing to raid.
 */
export const planInfernoRaid = (input: InfernoRaidPlanInput): InfernoRaidPlan | null => {
  const rng = mulberry32(input.seed);
  const infernoLevel = Number.isFinite(input.infernoLevel) ? Math.max(0, Math.floor(input.infernoLevel)) : 0;
  const threat = clampThreat(input.threat ?? 0);
  const step = raidThreatStep(threat);
  const style = chooseRaidTribe(rng, infernoLevel, null);
  const yard = buildEngineYard({
    buildingdata: input.buildingdata,
    buildinghealthdata: input.buildinghealthdata ?? null,
    resources: input.resources ?? null,
    kind: "inferno",
  });
  const ranked = rankRaidSolutions(style, raidSolutions(style, yard, rng));
  const solution = ranked[0];
  if (!solution) return null;

  const { target, entry } = solution;
  const surface = withThreatHealers(
    raidArmy(style, {
      types: yard.buildings.map((building) => building.type),
      level: infernoLevel,
      amplifier: RAID_PREFERENCES[input.preference ?? 0].amplifier * step.size * INFERNO_RAID_SIZE,
      damageTaken: solution.damageTaken,
      resourcesGained: solution.resourcesGained,
      walk: raidWalk(Math.hypot(entry.x - target.sx, entry.y - target.sy)),
    }),
    step
  );
  const swapped = infernoArmy(surface.monsters, surface.distances);
  const army = capRaidArmy(swapped.army);
  const picked = pickSideBearings(
    ranked.map((way) => way.bearing),
    step.sides
  );
  // Too few ways in for the threat's sides (a tiny yard): spread round the first.
  const sides = picked.length >= step.sides ? picked : spreadBearings(solution.bearing, step.sides);
  const champion =
    step.championLevel > 0
      ? championRaider(rng, step.championLevel, step.championPower, [KORATH_TYPE], dropTicks(RAID_CHAMPION_LEAVE_SECONDS))
      : undefined;
  return {
    tribe: INFERNO_RAID_TRIBE,
    inferno: true,
    infernoLevel,
    threat,
    style,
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
        distances: swapped.distances,
        drops: step.drops,
        dropGapTicks: dropTicks(step.dropGapSeconds),
        swarm: style === Tribe.KOZU,
        strength: step.strength,
        ...(champion ? { champion } : {}),
        retreatAfterTicks: dropTicks(Math.max(step.retreatSeconds, INFERNO_RAID_LEAVE_SECONDS)),
      }),
    },
    sides,
    ...(champion ? { champion } : {}),
  };
};

/** Whether an open raid is to be fought on the Inferno yard. */
export const raidOnInferno = (raid: Pick<OpenRaid, "tribe" | "plan">): boolean =>
  isInfernoRaid(raid) || (raid.plan as { inferno?: unknown } | null | undefined)?.inferno === true;

/** Why no Inferno raid is due; the gates in the order they are checked. */
export type InfernoRaidNotDue =
  | "notInfernoYard"
  | "sessions"
  | "notYet"
  | "tooSoon"
  | "protected"
  | "damaged"
  | "underAttack"
  | "raidOpen"
  | "offline"
  | "screen";

/** Everything the Inferno due rule needs, read beforehand. */
export interface InfernoRaidDueFacts {
  /** The Inferno yard's row: its own schedule in `aiattacks`. */
  readonly save: RaidDueSave;
  readonly now: number;
  readonly marks: PresenceMarks;
  /** The last presence ping's screen, or null when it said none (or expired). */
  readonly screen: RaidScreen | null;
  /** A real player's attack on the Inferno yard. */
  readonly underAttack: boolean;
  /** Any raid open for the player in Redis: a surface raid, an Inferno raid or Moloch's emergence raid. */
  readonly raidOpen: boolean;
}

/**
 * The Inferno due rule: null when a raid is due now, else the first gate
 * that holds it back. The surface's gates (`raidDueCheck`) less the main
 * yard's own (Map Room, player level), on the Inferno row:
 *
 * 1. The row is an Inferno yard.
 * 2. At least 4 Inferno yard loads since its last raid.
 * 3. Its time has come, and the minimum gap since the last one opened.
 * 4. No protection bought on it; nothing in it damaged or repairing.
 * 5. Not under a player's attack, and no raid of any kind open.
 * 6. Online, and the last ping said "Inferno yard, Planner closed".
 */
export const infernoRaidDueCheck = (facts: InfernoRaidDueFacts): InfernoRaidNotDue | null => {
  const { save, now } = facts;
  if (save.type !== BaseType.INFERNO) return "notInfernoYard";
  const schedule = readSchedule(save.aiattacks);
  if (schedule.sessionsSinceLastAttack < SESSIONS_BETWEEN_RAIDS) return "sessions";
  const dueAt =
    schedule.nextAttack ??
    (schedule.lastattack > 0 ? schedule.lastattack + RAID_PREFERENCES[schedule.attackPreference].waitSeconds : null);
  if (dueAt === null || now < dueAt) return "notYet";
  if (now < raidGapEndsAt(schedule)) return "tooSoon";
  if (boughtProtection(save, now)) return "protected";
  if (yardDamaged(save)) return "damaged";
  if (facts.underAttack) return "underAttack";
  if (facts.raidOpen) return "raidOpen";
  if (!isOnline(facts.marks, now, ATTACK_ONLINE_SECONDS)) return "offline";
  if (facts.screen?.where !== "inferno" || facts.screen.planner) return "screen";
  return null;
};

/**
 * Counts a session on the owner's load of their Inferno yard, on the row the
 * load has locked and will flush: the surface's `startSession` on the
 * Inferno row's own schedule, with the player's more / same / less choice
 * copied from the main row first. Lifts the row's fight lock but `keepFight`'s.
 */
export const countInfernoRaidSession = (
  locked: Pick<Save, "type" | "aiattacks">,
  preference: RaidPreference,
  now: number,
  keepFight?: string
): void => {
  if (locked.type !== BaseType.INFERNO) return;
  const schedule = { ...readSchedule(locked.aiattacks), attackPreference: preference };
  locked.aiattacks = scheduleColumn(startSession(schedule, now, keepFight));
};

/**
 * Whether the Inferno raid test hook may run (`POST admin/inferno-raid`,
 * `raid/dev/due { inferno: true }`): on a local server, or with
 * `INFERNO_RAID_TEST=1` set on the server. Off on live.
 */
export const infernoRaidForceAllowed = (env: NodeJS.ProcessEnv = process.env): boolean =>
  env.ENV === Env.LOCAL || env.INFERNO_RAID_TEST === "1";
