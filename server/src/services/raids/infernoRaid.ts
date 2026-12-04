import {
  INFERNO_RAID_KORATH_LEAVE_SECONDS,
  INFERNO_RAID_STEPS,
  type InfernoRaidStep,
} from "../../config/InfernoRaidConfig.js";
import { Env } from "../../enums/Env.js";
import { BaseType } from "../../enums/Base.js";
import { Tribe } from "../../enums/Tribes.js";
import { mulberry32 } from "../../game-rules/combat/rng.js";
import { buildEngineYard } from "../../game-rules/combat/yard.js";
import type {
  BuildingHealthMap,
  CombatBuildingDataMap,
  RaidChampion,
  RaidEvent,
  RaidLog,
  ResourceAmounts,
  Roster,
} from "../../game-rules/combat/types.js";
import type { Save } from "../../database/models/save.model.js";
import { ATTACK_ONLINE_SECONDS, isOnline, type PresenceMarks } from "../user/online.js";
import { championRaider, dropTicks, pickSideBearings, spreadBearings, stagedRaidEvents } from "./raidDrops.js";
import { rankRaidSolutions, raidSolutions } from "./raidDirection.js";
import { capRaidArmy } from "./raidPlan.js";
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

/**
 * Moloch's raids on the player's own Inferno yard (beta 11, owner grilling
 * of 4 Dec 2026, `docs/design/wild-raids.md` §13): the Inferno's version of
 * the wild monster raid. The same alert, warning, live fight and landing as
 * the surface's (`raidFlow.ts`), with these differences, all here:
 *
 * - Every Inferno yard, from the day it appears: no player level or Map Room gate.
 * - No threat. The size is the ladder's row for the player's Inferno level
 *   (`config/InfernoRaidConfig.ts`): Moloch's IC monsters, sides, timed drop
 *   groups and, at the top, a wild Korath.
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

/** The ladder's row for an Inferno level: the last whose `level` is at or below it, else the first. */
export const infernoRaidStep = (infernoLevel: number): InfernoRaidStep => {
  const level = Number.isFinite(infernoLevel) ? Math.floor(infernoLevel) : 0;
  let chosen = INFERNO_RAID_STEPS[0] as InfernoRaidStep;
  for (const step of INFERNO_RAID_STEPS) if (step.level <= level) chosen = step;
  return chosen;
};

/** What planning an Inferno raid reads. */
export interface InfernoRaidPlanInput {
  readonly buildingdata: CombatBuildingDataMap;
  readonly buildinghealthdata?: BuildingHealthMap | null;
  /** The purse (`iresources` r1-r4) the raiders may take from. */
  readonly resources?: Partial<ResourceAmounts> | null;
  readonly infernoLevel: number;
  readonly seed: number;
}

/** An Inferno raid's plan, as the open raid keeps it; read as a `RaidPlan` by the flow. */
export interface InfernoRaidPlan {
  readonly tribe: typeof INFERNO_RAID_TRIBE;
  readonly inferno: true;
  /** The Inferno level it was sized for, and the ladder row's level. */
  readonly infernoLevel: number;
  readonly step: number;
  readonly bearing: number;
  readonly targetId: number;
  readonly damageTaken: number;
  readonly army: Roster;
  readonly log: RaidLog;
  readonly sides: readonly number[];
  readonly champion?: RaidChampion;
}

/** The tribe whose way in the raid takes: Dreadnaut's, which heads for the loot (`raidDirection.ts`). */
const WAY_IN_TRIBE = Tribe.DREADNAUT;

/** The raiders' level on every wave with monsters (`RaidEvent.level`); Korath's own wave keeps his. */
const withTier = (events: readonly RaidEvent[], tier: number): RaidEvent[] =>
  events.map((event) =>
    Object.keys(event.monsters).length > 0 ? { ...event, level: Math.max(1, Math.min(6, Math.floor(tier))) } : event
  );

/**
 * The raid for an Inferno yard: the ladder's row for its level, coming in
 * from the side the surface's planner would pick (the safest way to the
 * loot, `raidSolutions`) and as many others as the row says. Null for a
 * yard with nothing standing to raid.
 */
export const planInfernoRaid = (input: InfernoRaidPlanInput): InfernoRaidPlan | null => {
  const rng = mulberry32(input.seed);
  const step = infernoRaidStep(input.infernoLevel);
  const yard = buildEngineYard({
    buildingdata: input.buildingdata,
    buildinghealthdata: input.buildinghealthdata ?? null,
    resources: input.resources ?? null,
    kind: "inferno",
  });
  const ranked = rankRaidSolutions(WAY_IN_TRIBE, raidSolutions(WAY_IN_TRIBE, yard, rng));
  const solution = ranked[0];
  if (!solution) return null;

  const army = capRaidArmy({ ...step.army });
  const picked = pickSideBearings(
    ranked.map((way) => way.bearing),
    step.sides
  );
  // Too few ways in for the row's sides (a tiny yard): spread round the first.
  const sides = picked.length >= step.sides ? picked : spreadBearings(solution.bearing, step.sides);
  const champion =
    step.korath > 0
      ? championRaider(rng, step.korath, step.power, [KORATH_TYPE], dropTicks(INFERNO_RAID_KORATH_LEAVE_SECONDS))
      : undefined;
  const events = stagedRaidEvents({
    bearings: sides,
    army,
    drops: step.drops,
    dropGapTicks: dropTicks(step.gap),
    ...(champion ? { champion } : {}),
    retreatAfterTicks: dropTicks(step.leave),
  });
  return {
    tribe: INFERNO_RAID_TRIBE,
    inferno: true,
    infernoLevel: Math.max(0, Math.floor(input.infernoLevel)),
    step: step.level,
    bearing: solution.bearing,
    targetId: solution.target.id,
    damageTaken: solution.damageTaken,
    army,
    log: { v: 1, seed: input.seed, events: withTier(events, step.tier) },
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
