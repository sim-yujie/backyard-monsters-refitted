import { BaseType } from "../../enums/Base.js";
import { Reward } from "../../enums/Rewards.js";
import {
  CHAMPION_CATALOGUE,
  MAX_FOOD_BONUS,
  championMaxHealth,
} from "../../game-data/championCatalogue.js";
import { KRALLEN_TYPE } from "../../game-data/events/eventRewards.js";
import {
  INFERNO_LISTED_MONSTERS,
  LISTED_MONSTERS,
  labAbility,
  maxTrainingLevel,
} from "../../game-data/monsterCatalogue.js";
import { MAX_CHAMPION_ABILITIES } from "../../game-rules/combat/index.js";
import { autobankTicks } from "../../game-rules/maproom/autobank.js";
import type { ChampionData } from "../../schemas/ChampionSchema.js";
import type { BuildingDataMap } from "../../types/BuildingData.js";
import { RESOURCE_KEYS, storageCap } from "../base/economy/resourceBudget.js";
import { CRYSTAL_CHAMPION_TYPES, powerLevelFor } from "../events/championCrystals.js";
import { AUTOBANK_POINTS } from "../maproom/v2/autobank.js";
import { earnedAfterKit } from "../maproom/v2/outpostEarned.js";
import type { BuildingJob } from "../yard/catchUpBuildings.js";
import { catchUpHarvesters, type CatchUpHarvestersSave } from "../yard/catchUpHarvesters.js";
import type { RepairJob } from "../yard/catchUpRepairs.js";
import {
  CHAMPION_STATUS,
  entryOf,
  maxHealthOf,
  statusOf,
} from "../yard/champion.js";
import { creditResources } from "../yard/credit.js";
import { simulateProduction, type ProductionInput } from "../yard/production.js";
import {
  kitBuildings,
  kitMonsterRefusal,
  kitShortfall,
  starterKit,
  type StarterKitSave,
} from "../yard/starterKit.js";
import { yardBadRequestErr, yardRefusedErr } from "../yard/yardErrors.js";
import type { ResourceAmounts } from "../yardplanner/costs.js";

export const DOMINION_OUTPOST_STORAGE = 10_000_000;
export const DOMINION_PRODUCTION_FACTOR = 5;
export const DOMINION_HATCHING_FACTOR = 10;
export const DOMINION_CHAMPION_RECOVERY_SECONDS = 3_600;

/** The ordinary main-yard silo ladder and the event's own storage contribution. */
export const dominionStorageCap = (main: BuildingDataMap, ownedOutposts: number): number =>
  storageCap({ buildingdata: main }) + Math.max(0, Math.trunc(ownedOutposts)) * DOMINION_OUTPOST_STORAGE;

/** Fill the separate event stockpile from the starting layout's silo capacity. */
export const dominionStartingResources = (main: BuildingDataMap): ResourceAmounts => {
  const cap = dominionStorageCap(main, 0);
  return { r1: cap, r2: cap, r3: cap, r4: cap };
};

/** Catch up manual-bank buffers at the event rate, retaining the normal health and buffer rules. */
export const advanceDominionHarvesters = (
  yard: Pick<CatchUpHarvestersSave, "buildingdata" | "buildinghealthdata">,
  from: number,
  now: number,
  completed: readonly (BuildingJob | RepairJob)[] = [],
): BuildingDataMap => {
  const copy: CatchUpHarvestersSave = { buildingdata: yard.buildingdata, buildinghealthdata: yard.buildinghealthdata };
  catchUpHarvesters(copy, from, now, completed, "main", DOMINION_PRODUCTION_FACTOR);
  return copy.buildingdata ?? {};
};

/**
 * Settle an interval at a single aggregate MR2 rate, in resources per ten seconds.
 * The caller supplies the rate for the event's owned outposts and settles before
 * a capture or other change to that rate.
 */
export const settleDominionOutpostIncome = (
  resources: Readonly<ResourceAmounts>,
  cap: number,
  rate: Readonly<ResourceAmounts>,
  last: number | undefined,
  now: number,
) => {
  const { owed, t } = autobankTicks(rate, last, now);
  for (const key of RESOURCE_KEYS) owed[key] *= DOMINION_PRODUCTION_FACTOR;

  const pool = { resources: { ...resources } };
  const { credited, overflow } = creditResources(pool, owed, cap);
  const banked = RESOURCE_KEYS.reduce((sum, key) => sum + credited[key], 0);
  return { resources: pool.resources, credited, overflow, paidThrough: t, points: Math.ceil(banked * AUTOBANK_POINTS) };
};

/**
 * Option A starter kits retain their existing levels, fortification and prices.
 * Only placement is immediate. The caller must check event ownership and the
 * usual restrictions on rebuilding a yard before applying this plan.
 */
export const planDominionStarterKit = (
  outpost: Omit<StarterKitSave, "resources">,
  resources: Readonly<ResourceAmounts>,
  kitId: number,
  now: number,
) => {
  if (outpost.type !== BaseType.OUTPOST) throw yardRefusedErr("notOutpost", "Starter Kits are for outposts.");
  const kit = starterKit(kitId);
  if (!kit) throw yardBadRequestErr("There is no such Starter Kit.", { kit: kitId });
  const missing = kitShortfall(resources, kit);
  if (missing.r1 || missing.r2 || missing.r3) {
    throw yardRefusedErr("shortfall", "You don't have enough resources to afford this Starter Kit.", {
      shortfall: { ...missing, r4: 0 },
    });
  }

  const before = outpost.buildingdata ?? {};
  // The normal kit builder's instantaneous layout mode is named for its usual payment.
  // It returns buildings only. All event costs come from the kit's resource price below.
  const { buildingdata } = kitBuildings(kit, "shiny", before);
  const refusal = kitMonsterRefusal(outpost, buildingdata);
  if (refusal) throw refusal;

  const cost = { ...kit.resources, r4: 0 };
  const remaining = { ...resources };
  for (const key of RESOURCE_KEYS) remaining[key] -= cost[key];
  return {
    resources: remaining,
    slices: {
      buildingdata,
      buildinghealthdata: {},
      monsters: { ...outpost.monsters, h: [], hid: [], hstage: [], hcount: 0, hcc: [] },
      starterkit: kit.id,
      mainpointsearned: earnedAfterKit(outpost.mainpointsearned, before),
    },
    cost,
    doneBy: now,
  };
};

/** Event queues keep the ordinary monster costs and housing limits. */
export const simulateDominionHatching = (input: Omit<ProductionInput, "overdrive" | "rush">, from: number, to: number) =>
  simulateProduction(
    { ...input, rush: undefined, overdrive: [{ start: Math.floor(from), end: Math.floor(to), power: DOMINION_HATCHING_FACTOR }] },
    from,
    to,
  );

/** Starting unlocks are constructed from data tables, independent of the account's yard. */
export const dominionRoster = (activeChampionType: number, endsAt: number) => {
  if (!CRYSTAL_CHAMPION_TYPES.includes(activeChampionType)) {
    throw yardBadRequestErr("Choose one of the five regular champions.", { type: activeChampionType });
  }
  const allMonsters = [...LISTED_MONSTERS, ...INFERNO_LISTED_MONSTERS];
  const lockerdata = Object.fromEntries(allMonsters.map(({ id }) => [id, { t: 2 }]));
  const academy = Object.fromEntries(allMonsters.map(({ id }) => [
    id,
    { level: maxTrainingLevel(id), powerup: labAbility(id)?.costs.length ?? 0 },
  ]));
  const abilities = Object.fromEntries(CRYSTAL_CHAMPION_TYPES.map((type) => [type, MAX_CHAMPION_ABILITIES]));
  const rewards = { [Reward.CHAMPION_ABILITIES]: { value: abilities } };
  const champion: ChampionData[] = CHAMPION_CATALOGUE.map((entry) => ({
    t: entry.t,
    l: entry.levels,
    hp: championMaxHealth(entry, entry.levels, MAX_FOOD_BONUS),
    ft: endsAt,
    fd: 0,
    fb: MAX_FOOD_BONUS,
    pl: powerLevelFor(rewards, entry.t, entry.powerLevel),
    status: entry.t === activeChampionType || entry.t === KRALLEN_TYPE ? CHAMPION_STATUS.ACTIVE : CHAMPION_STATUS.FROZEN,
  }));

  return { lockerdata, academy, rewards, champion, monsters: { housed: {} } };
};

/** Recover the active pair from combat damage. Inactive champions keep their recorded health. */
export const advanceDominionChampionHealth = (
  champions: readonly ChampionData[],
  from: number,
  now: number,
): ChampionData[] => {
  const elapsed = Math.max(0, Math.floor(now) - Math.floor(from));
  return champions.map((champion) => {
    const entry = entryOf(champion);
    if (!entry || statusOf(champion) !== CHAMPION_STATUS.ACTIVE || elapsed === 0) return { ...champion };
    const max = maxHealthOf(champion, entry);
    // Use whole seconds on a fixed clock so splitting a read never loses fractional health.
    const second = Math.floor(from) % DOMINION_CHAMPION_RECOVERY_SECONDS;
    const accrued = (time: number) => Math.floor(time * max / DOMINION_CHAMPION_RECOVERY_SECONDS);
    return { ...champion, hp: Math.min(max, champion.hp + accrued(second + elapsed) - accrued(second)) };
  });
};
