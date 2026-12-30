import { buildingDataHandler } from "../../controllers/base/save/handlers/buildingDataHandler.js";
import type { Save } from "../../database/models/save.model.js";
import { RESOURCE_KEYS, type ResourceAmounts } from "../../game-rules/combat/index.js";
import type { BuildingDataMap, BuildingHealthData } from "../../types/BuildingData.js";
import type { JsonObject } from "../../types/JsonObject.js";
import { buildingDataWithout } from "../base/combat/abandonedAttack.js";
import { garrisonsAfterBattle } from "../base/combat/bunkerGarrison.js";
import { housedDefenders } from "../base/combat/defenderForces.js";
import { storedDamage } from "../base/storedDamage.js";
import { housedAfterBattle, monsterBunkersOnly } from "../inferno/infernoPvp.js";
import { lootPurse } from "../yard/surfaceInferno.js";
import { damagedBuildings } from "../yard/repair.js";
import { INFERNO_RAID_TRIBE } from "./infernoRaid.js";
import {
  GOOD_DEFENCE_SHARE,
  GOOD_DEFENCE_SHINY,
  stealFromHarvesters,
  withHealth,
  type RaidLandingInput,
  type RaidResult,
} from "./raidLanding.js";
import { readSchedule, recordEmergenceFinished, recordRaidFinished, scheduleColumn, type RaidRecord } from "./raidSchedule.js";
import { threatAfter } from "./raidThreat.js";
import { pitRaidWon } from "./pitRaid.js";

/**
 * An Inferno raid landed (beta 11, `infernoRaid.ts`, `docs/design/wild-raids.md`
 * §13): the surface's landing (`raidLanding.ts` `landRaid`) on the Inferno's
 * two rows. Changes both rows in place, for the caller to flush under their
 * locks (main row, then Inferno row).
 *
 * On the Inferno yard's row: the fight's health and fired traps; the Monster
 * Bunkers' garrisons and the housed monsters the Housing Bunkers lost (as a
 * player's attack on it lands them, `infernoPlayerLanding.ts`); every damaged
 * building set repairing; Bone, Coal, Sulfur and Magma taken out of the
 * harvesters' unbanked buffers; the raid kept in its own schedule.
 *
 * On the main row: what the raiders took from the purse (`iresources`,
 * never more than it holds), and the 10 Shiny of a 90%+ defence (Shiny is
 * the player's, kept on the main row). The Inferno row's own threat moves
 * one step by the defence, as the surface's does (`threatAfter`); the main
 * row's schedule and threat are not touched.
 */
export const landInfernoRaid = (
  main: Pick<Save, "iresources" | "credits">,
  yard: Pick<Save, "type" | "buildingdata" | "buildinghealthdata" | "monsters" | "damage" | "aiattacks">,
  raid: RaidLandingInput,
  _now: number
): RaidResult => {
  const { outcome } = raid;
  const before = { ...(yard.buildinghealthdata ?? {}) };

  buildingDataHandler(buildingDataWithout(yard.buildingdata as JsonObject, outcome.firedTraps), yard as Save);
  const health: BuildingHealthData = { ...outcome.health };
  yard.buildingdata = withHealth(
    garrisonsAfterBattle(yard.buildingdata, {
      buildinghealthdata: health,
      bunkerGarrisons: monsterBunkersOnly(yard.buildingdata, outcome.bunkerGarrisons),
    }),
    health
  );
  const housed = housedAfterBattle({
    buildingdata: yard.buildingdata,
    housed: housedDefenders(yard.monsters),
    before,
    after: health,
    garrisons: outcome.bunkerGarrisons,
  });
  yard.monsters = { ...(yard.monsters ?? {}), housed: housed.housed } as Save["monsters"];
  const housedLost = Object.values(housed.lost).reduce((sum, count) => sum + count, 0);
  yard.buildinghealthdata = health;
  yard.damage = storedDamage(outcome.damage) ?? yard.damage;

  const buildingdata: BuildingDataMap = { ...yard.buildingdata };
  const damaged: number[] = [];
  for (const damage of damagedBuildings(yard)) {
    damaged.push(damage.id);
    if (!damage.repairing) buildingdata[damage.key] = { ...buildingdata[damage.key]!, rE: 1 };
  }
  const harvested = stealFromHarvesters(buildingdata, outcome.harvesterLoss);
  yard.buildingdata = harvested.buildingdata;

  const looted = lootPurse(main.iresources, outcome.bankLoss);
  main.iresources = looted.iresources;
  const stolen: ResourceAmounts = { r1: 0, r2: 0, r3: 0, r4: 0 };
  for (const key of RESOURCE_KEYS) stolen[key] = harvested.stolen[key] + looted.lost[key];

  const defended = outcome.healthShare >= GOOD_DEFENCE_SHARE;
  const shiny = defended ? GOOD_DEFENCE_SHINY : 0;
  if (shiny > 0) main.credits = (Number(main.credits) || 0) + shiny;

  const share = Math.floor(outcome.healthShare * 1000) / 1000;
  const record: RaidRecord = {
    id: raid.id,
    at: raid.startedAt,
    tribe: INFERNO_RAID_TRIBE,
    health: share,
    stolen: { ...stolen },
    shiny,
    defended,
    ...(raid.threat !== undefined ? { threat: raid.threat } : {}),
  };
  const schedule = readSchedule(yard.aiattacks);
  const nextThreat = threatAfter(schedule.threat, defended);
  yard.aiattacks = scheduleColumn({ ...recordRaidFinished(schedule, record), threat: nextThreat });

  return {
    id: raid.id,
    tribe: INFERNO_RAID_TRIBE,
    at: raid.startedAt,
    defended,
    health: share,
    stolen,
    shiny,
    damaged,
    housedLost,
    threat: raid.threat ?? schedule.threat,
    nextThreat,
    inferno: true,
  };
};

/**
 * The pit raid landed on the Inferno row (as `landInfernoRaid`, less the
 * theft and the Shiny): the fight's health and fired traps, the Monster
 * Bunkers' garrisons and the housed monsters lost, every damaged building
 * set repairing; the raid kept in `recent` without touching the clock.
 * The caller writes the pit's progress (`raidFlow.ts`).
 */
export const landPitRaid = (
  yard: Pick<Save, "type" | "buildingdata" | "buildinghealthdata" | "monsters" | "damage" | "aiattacks">,
  raid: RaidLandingInput
): RaidResult & { readonly pit: { readonly won: boolean } } => {
  const { outcome } = raid;
  const before = { ...(yard.buildinghealthdata ?? {}) };

  buildingDataHandler(buildingDataWithout(yard.buildingdata as JsonObject, outcome.firedTraps), yard as Save);
  const health: BuildingHealthData = { ...outcome.health };
  yard.buildingdata = withHealth(
    garrisonsAfterBattle(yard.buildingdata, {
      buildinghealthdata: health,
      bunkerGarrisons: monsterBunkersOnly(yard.buildingdata, outcome.bunkerGarrisons),
    }),
    health
  );
  const housed = housedAfterBattle({
    buildingdata: yard.buildingdata,
    housed: housedDefenders(yard.monsters),
    before,
    after: health,
    garrisons: outcome.bunkerGarrisons,
  });
  yard.monsters = { ...(yard.monsters ?? {}), housed: housed.housed } as Save["monsters"];
  const housedLost = Object.values(housed.lost).reduce((sum, count) => sum + count, 0);
  yard.buildinghealthdata = health;
  yard.damage = storedDamage(outcome.damage) ?? yard.damage;

  const buildingdata: BuildingDataMap = { ...yard.buildingdata };
  const damaged: number[] = [];
  for (const damage of damagedBuildings(yard)) {
    damaged.push(damage.id);
    if (!damage.repairing) buildingdata[damage.key] = { ...buildingdata[damage.key]!, rE: 1 };
  }
  yard.buildingdata = buildingdata;

  const won = pitRaidWon(outcome.healthShare);
  const share = Math.floor(outcome.healthShare * 1000) / 1000;
  const stolen = { r1: 0, r2: 0, r3: 0, r4: 0 };
  const record: RaidRecord = {
    id: raid.id,
    at: raid.startedAt,
    tribe: INFERNO_RAID_TRIBE,
    health: share,
    stolen: { ...stolen },
    shiny: 0,
    defended: won,
  };
  yard.aiattacks = scheduleColumn(recordEmergenceFinished(readSchedule(yard.aiattacks), record));

  return {
    id: raid.id,
    tribe: INFERNO_RAID_TRIBE,
    at: raid.startedAt,
    defended: won,
    health: share,
    stolen,
    shiny: 0,
    damaged,
    housedLost,
    inferno: true,
    pit: { won },
  };
};
