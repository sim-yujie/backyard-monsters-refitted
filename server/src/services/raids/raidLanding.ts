import type { Save } from "../../database/models/save.model.js";
import type { ResourceAmounts } from "../../game-rules/combat/index.js";
import { CHRISTMAS_GIFT_TYPE, TROJAN_HORSE_TYPE } from "../../game-data/buildingFootprints.js";
import type { BuildingDataMap, BuildingHealthData } from "../../types/BuildingData.js";
import type { JsonObject } from "../../types/JsonObject.js";
import { buildingDataHandler } from "../../controllers/base/save/handlers/buildingDataHandler.js";
import { buildingDataWithout } from "../base/combat/abandonedAttack.js";
import { countRaidSurvived, markRaidSeen } from "../goals/counters.js";
import { garrisonsAfterBattle } from "../base/combat/bunkerGarrison.js";
import { championsAfterDefence } from "../base/combat/defenderChampion.js";
import { landHousingLoss, lostCount } from "../base/combat/housingLoss.js";
import { storedDamage } from "../base/storedDamage.js";
import { damagedBuildings } from "../yard/repair.js";
import { MOLOCH_TRIBE } from "../inferno/emergenceRaid.js";
import { FROST_TRIBE } from "./frostRaid.js";
import { FROST_KRAMPUS_STEP as KRAMPUS_STEP } from "../../game-data/events/frostRaids.js";
import { INFERNO_RAID_TRIBE } from "./infernoRaid.js";
import { senderName } from "./christmasGiftList.js";
import { isWaveTribe, type WaveResult } from "../events/waves/waveTribe.js";
import type { RaidFightOutcome } from "./raidFight.js";
import {
  readSchedule,
  type RaidSchedule,
  GIFT_TRIBE,
  isTrapTribe,
  recordEmergenceFinished,
  recordGiftFinished,
  recordRaidFinished,
  recordTrojanFinished,
  scheduleColumn,
  TROJAN_TRIBE,
  type RaidRecord,
} from "./raidSchedule.js";

/**
 * Applying a wild monster raid's outcome to the player's yard at finish (#226
 * WP3, `docs/design/wild-raids.md` §6.3): the defender's half of an attack
 * landing, on the caught-up save under its row lock. The outcome is the
 * server's own (`raidFight.ts`, run at the fight's start); nothing comes from
 * the client.
 *
 * - **Traps** that fired are gone and kept in `firedtraps` for re-arming, as
 *   any defence lands them (`buildingDataHandler`).
 * - **Bunkers and the caged champion** as the fight left them
 *   (`garrisonsAfterBattle`, `championsAfterDefence`).
 * - **Health** into `buildinghealthdata` and each building's `hp`, which the
 *   repairs keep in step (`services/yard/repair.ts`); the stored damage
 *   percentage as an attack stores it.
 * - **Housing**: a Housing that fell takes its share of the housed monsters,
 *   as in any defence (Flash's `BUILDING15`, `housingLoss.ts`).
 * - **Repairs** (D3): `rE: 1` on every damaged building not already
 *   repairing, Flash's `CleanUp` (`WMATTACK.as:829-840`); the catch-up heals
 *   them from here.
 * - **Theft** (D3): the bank loses what storage hits and falls took, and each
 *   harvester what it gave up from its unbanked amount (`st`), each clamped
 *   at what is there now, since harvesters kept filling during the fight and
 *   nothing may take the bank below 0. An attack on a main yard lands its
 *   harvesters the same way (`base/combat/defenderLoss.ts`).
 * - **Good defence** (D4, new): a health share of 90% or more pays 10 Shiny
 *   and counts towards goal N1, "survive a tribe attack" (`raidsSurvived`,
 *   WP5, Q7); a poor defence counts nothing.
 * - **First Blood** (goal D1): any raider killed, good defence or not, marks
 *   `onboarding.raidSeen` if the guide's staged raid has not already.
 * - **Schedule**: the wait starts again from the fight's start, and the raid
 *   is kept in `recent` (`recordRaidFinished`), which also lifts the yard's
 *   fight lock.
 *
 * The Trojan Horse's fight lands the same way (`tribe === "wild"`,
 * {@link TROJAN_TRIBE}, `docs/design/trojan-horse.md` §6, issue #326), with
 * three differences: no Shiny and no "survive a tribe attack" credit even at
 * a good defence; the horse (building 27) is gone from `buildingdata`
 * afterwards either way; and the schedule's wait is not retimed
 * (`recordTrojanFinished`) — only the session count resets and the
 * once-per-account flag is marked done.
 *
 * Beta 13's Christmas present lands as the horse does (`tribe === "gift"`,
 * {@link GIFT_TRIBE}, `docs/design/christmas-present.md`), its own prop gone and
 * its own flag marked done (`recordGiftFinished`).
 *
 * Moloch's emergence raid lands the same way too (`tribe === "moloch"`,
 * {@link MOLOCH_TRIBE}, `docs/design/inferno.md` §2.3), with no reward of any
 * kind (owner R5: no Shiny, no goal credit) and the wild raids' schedule left
 * as it was (`recordEmergenceFinished`).
 *
 * Pure apart from mutating the save it is handed.
 */

/** A health share at or above this is a good defence (D4; Flash's popup threshold, `WMATTACK.as:860-865`). */
export const GOOD_DEFENCE_SHARE = 0.9;

/** Shiny a good defence pays (D4). */
export const GOOD_DEFENCE_SHINY = 10;

/** The slice of the main save the landing reads and writes. */
export type RaidLandingSave = Pick<
  Save,
  | "type"
  | "mapversion"
  | "wmid"
  | "buildingdata"
  | "buildinghealthdata"
  | "resources"
  | "credits"
  | "champion"
  | "monsters"
  | "academy"
  | "storedata"
  | "firedtraps"
  | "damage"
  | "aiattacks"
  | "onboarding"
>;

/** What the player is told; `recent` keeps its core. */
export interface RaidResult {
  readonly id: string;
  readonly tribe: string;
  /** Unix seconds the fight started. */
  readonly at: number;
  /** The yard held at least {@link GOOD_DEFENCE_SHARE}. */
  readonly defended: boolean;
  /** The health share, 0 to 1, over the damage percentage's buildings (`raidFight.ts`). */
  readonly health: number;
  /** What the raiders took, bank and harvesters together, as it came off. */
  readonly stolen: ResourceAmounts;
  /** Shiny paid: {@link GOOD_DEFENCE_SHINY} or 0. */
  readonly shiny: number;
  /** Buildings left damaged, all repairing now, in id order. */
  readonly damaged: readonly number[];
  /** Housed monsters lost with fallen Housings. */
  readonly housedLost: number;
  /** A wave event's wave: its own result (`events/waves/waveLanding.ts`). */
  readonly wave?: WaveResult;
  /** The threat this raid came at, and the next raid's (beta 10); wild raids only. */
  readonly threat?: number;
  readonly nextThreat?: number;
  /** The Christmas present's sender by name (beta 13), for its closing letter; a present only. */
  readonly from?: string;
  /**
   * The player's first frost raid (beta 10, `frostRaid.ts`): Frostmaw is
   * revealed before the result. Set on every answer for that raid, a late
   * finish's and the yard load's too.
   */
  readonly reveal?: true;
  /** The Christmas chain's step this raid played, 3-5 (`frostChain.ts`). */
  readonly chainStep?: number;
  /**
   * The winter decoration beating the chain's step 5 (90%+) paid, once ever
   * (`frostRaids.ts` `FROST_PRIZE_DECORATION`): its building type, now in the
   * decorations drawer. Set by the landing's caller (`raidFlow.ts`).
   */
  readonly decoration?: number;
  /** Moloch's raid on the Inferno yard (beta 11, `infernoRaid.ts`): its losses are Bone, Coal, Sulfur and Magma. */
  readonly inferno?: true;
}

/** The raid being landed. */
export interface RaidLandingInput {
  readonly id: string;
  readonly tribe: string;
  /** Unix seconds the fight started. */
  readonly startedAt: number;
  readonly outcome: RaidFightOutcome;
  /** The threat it was planned at (beta 10); absent for a raid planned before, or not a wild one. */
  readonly threat?: number;
  /** The Christmas chain's step it plays, 3-5 (`frostChain.ts`): only step 5 reveals Frostmaw. */
  readonly chainStep?: number;
}

const RESOURCES = ["r1", "r2", "r3", "r4"] as const;
export type ResourceKey = (typeof RESOURCES)[number];

/** A harvester's resource by its type: 1 twigs, 2 pebbles, 3 putty, 4 goo. */
const HARVESTER_RESOURCE: Readonly<Record<number, ResourceKey>> = { 1: "r1", 2: "r2", 3: "r3", 4: "r4" };

const amount = (value: unknown): number => {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
};

/** Every building's `hp` in step with the health map: set where the map has it below full. */
export const withHealth = (buildingdata: BuildingDataMap, health: BuildingHealthData): BuildingDataMap => {
  const out: BuildingDataMap = {};
  for (const [key, building] of Object.entries(buildingdata)) {
    if (!building) continue;
    const hp = health[String(building.id ?? key)];
    out[key] = hp === undefined ? building : { ...building, hp: Math.max(0, Math.floor(Number(hp))) };
  }
  return out;
};

/**
 * Lands a raid on the save, and the schedule with it.
 *
 * @param save - The player's main yard, caught up and locked; mutated.
 * @param raid - The raid and the fight's outcome.
 * @param now - Unix seconds, for the Housing rules.
 */
/**
 * What the raiders took out of the harvesters' unbanked buffers (`st`), by
 * the fight's `harvesterLoss`: never more than a harvester held. The yard's
 * harvesters are types 1-4 on the surface and in the Inferno alike (Twigs to
 * Goo, Bone to Magma), so each loss counts as `r1`-`r4`.
 */
export const stealFromHarvesters = (
  before: BuildingDataMap,
  harvesterLoss: Readonly<Record<string, number>>
): { buildingdata: BuildingDataMap; stolen: Record<ResourceKey, number> } => {
  const buildingdata: BuildingDataMap = { ...before };
  const keyOfId = new Map(Object.entries(buildingdata).map(([key, building]) => [String(building?.id ?? key), key]));
  const stolen: Record<ResourceKey, number> = { r1: 0, r2: 0, r3: 0, r4: 0 };
  for (const [id, gave] of Object.entries(harvesterLoss)) {
    const key = keyOfId.get(id);
    const building = key === undefined ? undefined : buildingdata[key];
    const resource = building ? HARVESTER_RESOURCE[Number(building.t)] : undefined;
    if (key === undefined || !building || !resource) continue;
    const held = Math.max(0, amount(building.st));
    const taken = Math.min(held, Math.max(0, Math.trunc(gave)));
    if (taken <= 0) continue;
    buildingdata[key] = { ...building, st: held - taken };
    stolen[resource] += taken;
  }
  return { buildingdata, stolen };
};

/** `buildingdata` with the prop a fight was sprung from gone, once it has landed (`trojan-horse.md` §6). */
const withoutProp = (buildingdata: BuildingDataMap, type: number): BuildingDataMap => {
  const next: BuildingDataMap = {};
  for (const [key, building] of Object.entries(buildingdata)) {
    if (Number(building?.t) !== type) next[key] = building;
  }
  return next;
};

export const landRaid = (save: RaidLandingSave, raid: RaidLandingInput, now: number): RaidResult => {
  const { outcome } = raid;
  // Sprung from a prop on the yard: the Trojan Horse, or beta 13's Christmas present.
  const isTrap = isTrapTribe(raid.tribe);
  const isMoloch = raid.tribe === MOLOCH_TRIBE;
  // A wave event's wave lands as Moloch's does, and steals nothing (owner, 27 Nov 2026).
  const isWave = isWaveTribe(raid.tribe);
  const healthBefore = save.buildinghealthdata;

  // A wave costs only repairs (owner, 27 Nov 2026): its fired traps stay armed, its
  // bunkers keep their defenders, the caged champion its health, and no housed
  // monster is lost with a fallen Housing.
  const firedTraps = isWave ? [] : outcome.firedTraps;
  buildingDataHandler(buildingDataWithout(save.buildingdata as JsonObject, firedTraps), save as Save);
  // A wave's catapult damage is repaired at once, for nothing (owner, 24 Dec 2026).
  const left = (isWave ? outcome.leftWith : undefined) ?? outcome;
  const health: BuildingHealthData = { ...left.health };
  if (isWave) for (const id of outcome.firedTraps) delete health[String(id)];
  save.buildingdata = withHealth(
    isWave
      ? ((save.buildingdata ?? {}) as BuildingDataMap)
      : garrisonsAfterBattle(save.buildingdata, { buildinghealthdata: health, bunkerGarrisons: outcome.bunkerGarrisons }),
    health
  );
  save.buildinghealthdata = health;
  if (!isWave) save.champion = championsAfterDefence(save.champion, outcome.defenderChampions) ?? save.champion;
  save.damage = storedDamage(left.damage) ?? save.damage;
  const housing = isWave ? null : landHousingLoss(save, { before: healthBefore, after: health }, save, now);

  const buildingdata: BuildingDataMap = { ...save.buildingdata };
  const damaged: number[] = [];
  for (const damage of damagedBuildings(save)) {
    damaged.push(damage.id);
    if (!damage.repairing) buildingdata[damage.key] = { ...buildingdata[damage.key]!, rE: 1 };
  }

  const harvested = stealFromHarvesters(buildingdata, isWave ? {} : outcome.harvesterLoss);
  const stolen: Record<ResourceKey, number> = harvested.stolen;
  save.buildingdata = harvested.buildingdata;

  const resources: JsonObject = { ...(save.resources ?? {}) };
  for (const key of isWave ? [] : RESOURCES) {
    const held = Math.max(0, amount(resources[key]));
    const taken = Math.min(held, Math.max(0, Math.trunc(outcome.bankLoss[key])));
    if (taken <= 0) continue;
    resources[key] = held - taken;
    stolen[key] += taken;
  }
  save.resources = resources;
  if (isTrap) {
    const prop = raid.tribe === GIFT_TRIBE ? CHRISTMAS_GIFT_TYPE : TROJAN_HORSE_TYPE;
    save.buildingdata = withoutProp(save.buildingdata as BuildingDataMap, prop);
  }

  const defended = outcome.healthShare >= GOOD_DEFENCE_SHARE;
  const rewarded = defended && !isTrap && !isMoloch && !isWave;
  const shiny = rewarded ? GOOD_DEFENCE_SHINY : 0;
  if (shiny > 0) save.credits = amount(save.credits) + shiny;
  if (rewarded) save.onboarding = countRaidSurvived(save);
  // Goal D1, "First Blood": one raider killed, as Flash's `kills: 1`
  // (`markRaidSeen`). Not for the Trojan Horse or Moloch, which earn no goal
  // credit (above).
  if (!isTrap && !isMoloch && !isWave && outcome.creepsKilled > 0) {
    const seen = markRaidSeen(save, now);
    if (seen) save.onboarding = seen;
  }

  // Floored, as the result's "held at N%" floors it, so a yard short of 90%
  // is never told it held at 90% (B10-09).
  const share = Math.floor(outcome.healthShare * 1000) / 1000;
  const record: RaidRecord = {
    id: raid.id,
    at: raid.startedAt,
    tribe: raid.tribe,
    health: share,
    stolen: { ...stolen },
    shiny,
    defended,
    ...(raid.threat !== undefined ? { threat: raid.threat } : {}),
    ...(raid.chainStep !== undefined ? { chainStep: raid.chainStep } : {}),
  };
  const schedule = readSchedule(save.aiattacks);
  const finished =
    raid.tribe === GIFT_TRIBE
      ? recordGiftFinished(schedule, record, now)
      : raid.tribe === TROJAN_TRIBE
        ? recordTrojanFinished(schedule, record, now)
        : isMoloch || isWave
          ? recordEmergenceFinished(schedule, record)
          : recordRaidFinished(schedule, record);
  // A frost raid lands as a wild raid (its prize, its loss, no threat step).
  // The chain's step 5 reveals Frostmaw (owner, 8 Dec 2026), its steps 3 and
  // 4 never; a frost raid outside the chain (the test hook's) reveals him the
  // first time, as beta 10 did.
  const reveal =
    raid.tribe === FROST_TRIBE &&
    (raid.chainStep !== undefined ? raid.chainStep >= KRAMPUS_STEP : schedule.frostmaw === undefined);
  const next = reveal ? { ...finished, frostmaw: { at: now, raidId: raid.id } } : finished;
  save.aiattacks = scheduleColumn(next);
  // A wave event's wave is no wild raid: no threat on it.
  const wild = !isTrap && !isMoloch && !isWave;

  return {
    id: raid.id,
    tribe: raid.tribe,
    at: raid.startedAt,
    defended,
    health: share,
    stolen: { ...stolen },
    shiny,
    damaged,
    housedLost: housing ? lostCount(housing) : 0,
    ...(wild ? { threat: raid.threat ?? schedule.threat, nextThreat: next.threat } : {}),
    ...(reveal ? { reveal: true as const } : {}),
    ...giftSender(raid.tribe, schedule),
    ...(raid.chainStep !== undefined ? { chainStep: raid.chainStep } : {}),
  };
};

/** A landed present's sender by name, for its closing letter; nothing for any other raid. */
const giftSender = (tribe: string, schedule: RaidSchedule): { readonly from?: string } =>
  tribe === GIFT_TRIBE && schedule.gift ? { from: senderName(schedule.gift.tribe) } : {};

/** A raid already landed, as `recent` kept it, for a finish sent twice. */
export const landedResult = (aiattacks: unknown, raidId: string): RaidResult | null => {
  const schedule = readSchedule(aiattacks);
  const record = schedule.recent.find((entry) => entry.id === raidId);
  if (!record) return null;
  return {
    id: record.id,
    tribe: record.tribe,
    at: record.at,
    defended: record.defended ?? record.shiny > 0,
    health: record.health,
    stolen: { r1: 0, r2: 0, r3: 0, r4: 0, ...record.stolen },
    shiny: record.shiny,
    damaged: [],
    housedLost: 0,
    // The frost raid that showed Frostmaw still reveals him to a late finish.
    ...(schedule.frostmaw?.raidId === raidId ? { reveal: true as const } : {}),
    ...giftSender(record.tribe, schedule),
    // The chain's step, so steps 3 and 4 still hide Frostmaw on a late finish (owner, 10 Dec 2026).
    ...(record.chainStep !== undefined ? { chainStep: record.chainStep } : {}),
    // An Inferno raid's record is kept on the Inferno row (`infernoRaidLanding.ts`).
    ...(record.tribe === INFERNO_RAID_TRIBE ? { inferno: true as const } : {}),
  };
};
