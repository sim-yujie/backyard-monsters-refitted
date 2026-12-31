import { costOf, siloCapacity, type CostStep, type YardKind } from "../../../game-data/buildingCosts.js";
import type { BuildingData, BuildingDataMap } from "../../../types/BuildingData.js";
import { OUTPOST_INCOME_WINDOW } from "../../../game-rules/maproom/autobank.js";
import type { JsonObject } from "../../../types/JsonObject.js";
import {
  levelOf,
  sumCosts,
  upgradeSteps,
  yardKindOf,
  type ResourceAmounts,
} from "../../yardplanner/costs.js";
import { bufferCeiling, isHarvester } from "./production.js";

/**
 * The arithmetic behind the economy audit's resource rules: what a yard can
 * have produced, what a removed building hands back, what a pool can hold, what
 * a yard is worth, and what a shiny shortcut costs
 * (`docs/design/economy-save-validation.md` §2.6, §2.7, §2.9, §2.4).
 *
 * Every function here is pure and reads only the generated cost table and a
 * slice of a save, so the audit can be tested without a database, the same
 * bargain `services/yardplanner/costs.ts` makes.
 *
 * The numbers are upper bounds, not simulations. The server does not model the
 * player's clicking, so each allowance answers "could this much have appeared
 * honestly?" and leaves the rest to the rule that reads it.
 */

/** The four resource keys, in wire order. */
export const RESOURCE_KEYS = ["r1", "r2", "r3", "r4"] as const;

/** One of `r1`..`r4`. */
export type ResourceKey = (typeof RESOURCE_KEYS)[number];

/** Zero of each resource. */
export const noAmounts = (): ResourceAmounts => ({ r1: 0, r2: 0, r3: 0, r4: 0 });

/** Adds `add` into `total` in place, for accumulating over a yard. */
export const addAmounts = (total: ResourceAmounts, add: Readonly<ResourceAmounts>): void => {
  total.r1 += add.r1;
  total.r2 += add.r2;
  total.r3 += add.r3;
  total.r4 += add.r4;
};

/** The four resource amounts of one cost step, without its time. */
export const stepAmounts = (step: CostStep): ResourceAmounts => ({
  r1: step[0],
  r2: step[1],
  r3: step[2],
  r4: step[3],
});

/** Anything that is not a finite number reads as zero. */
const numberOf = (raw: unknown): number => {
  const value = Number(raw);
  return Number.isFinite(value) ? value : 0;
};

/** The Wooden Block. */
export const WALL_TYPE = 17;

/**
 * The Stone Block: a legacy row the Flash client rewrites to `t: 17, l: 2` on
 * load (`client/scripts/BASE.as:1523-1526`), so it is priced on type 17's
 * ladder and never on its own single step.
 */
export const LEGACY_WALL_TYPE = 18;

/** The Storage Silo, the only type that adds to the resource caps. */
export const SILO_TYPE = 6;

/**
 * The harvester types and the audit's buffer bound live with the rest of the
 * production arithmetic, which the yard catch-up shares (`production.ts`).
 */
export { bufferCeiling } from "./production.js";

/** The type whose cost ladder prices this one. */
export const pricingType = (type: number): number =>
  type === LEGACY_WALL_TYPE ? WALL_TYPE : type;

/**
 * A building's level for pricing: a legacy Stone Block counts as at least level
 * 2, which is what the Flash conversion makes it, so recycling one refunds two
 * steps of the Block ladder and not one (`services/yardplanner/wallUpgrade.ts:87-90`).
 */
export const pricingLevel = (building: BuildingData): number => {
  const level = levelOf(building);
  if (level <= 0) return 0;
  return Number(building.t) === LEGACY_WALL_TYPE ? Math.max(level, 2) : level;
};

/* -------------------------------------------------------------------------- */
/* Shiny prices                                                               */
/* -------------------------------------------------------------------------- */

/**
 * The shiny price of skipping `seconds` of countdown.
 *
 * `STORE.GetTimeCost` (`client/scripts/STORE.as:162-171`, duplicated verbatim
 * in `BFOUNDATION.FinishNowCost`): free under five minutes, then the lower of a
 * linear term of 20 shiny an hour and a square-root term that caps the growth.
 */
export const timeCost = (seconds: number): number => {
  const time = Math.trunc(numberOf(seconds));
  if (time <= 300) return 0;
  return Math.min(Math.ceil((time * 20) / 60 / 60), Math.trunc(Math.sqrt(time * 0.8)));
};

/**
 * The shiny price of buying a pile of resources outright.
 *
 * `STORE.GetShinyCostFromTotalResources` (`:183-185`), the curve behind both
 * the instant-build resource term and the `BRTOPUP` shortfall price.
 */
export const shinyCostOfResources = (total: number): number =>
  Math.ceil(Math.pow(Math.sqrt(Math.max(0, numberOf(total)) / 2), 0.75));

/**
 * The shiny price of finishing a whole step on the spot: `IB` over `costs[0]`
 * and `IU` over `costs[from]`.
 *
 * `BFOUNDATION.InstantBuildCost` (`:2085-2096`) and `InstantUpgradeCost`
 * (`:2114-2128`). `r4` is deliberately not counted; the omission is in the
 * client's three copies of this function and copying it is the point.
 */
export const instantCost = (step: CostStep | undefined): number => {
  if (!step) return 0;
  const [r1, r2, r3, , time] = step;
  const resources = shinyCostOfResources(r1 + r2 + r3);
  return Math.trunc((resources + timeCost(time)) * 0.95);
};

/**
 * The shiny price of a `BRTOPUP`: the shortfall, summed over all four
 * resources, run through the same curve
 * (`client/scripts/BUILDINGOPTIONSPOPUP.as:650-690`, which sums `r1`..`r4` and
 * funds exactly the difference before starting the job).
 */
export const topupCost = (shortfall: Readonly<ResourceAmounts>): number =>
  shinyCostOfResources(shortfall.r1 + shortfall.r2 + shortfall.r3 + shortfall.r4);

/* -------------------------------------------------------------------------- */
/* Production                                                                  */
/* -------------------------------------------------------------------------- */

/** One harvester whose submitted buffer is above what it could have produced. */
export interface OverfullHarvester {
  id: number;
  sent: number;
  max: number;
}

/** What the yard's own harvesters could have added to the pool since the last save. */
export interface HarvestReport {
  allowance: ResourceAmounts;
  overfull: OverfullHarvester[];
}

/** A harvester's saved buffer, `st` (`client/scripts/BRESOURCE.as:481-493`). */
const bufferOf = (building: BuildingData | undefined): number =>
  building ? Math.max(0, numberOf(building.st)) : 0;

/**
 * How much of each resource the yard's harvesters could have banked since the
 * stored save (`docs/design/economy-save-validation.md` §2.6).
 *
 * Per harvester: its buffer could have climbed to {@link bufferCeiling}, and
 * whatever is not still sitting in the submitted buffer must have been banked.
 * A harvester that is gone from the submitted yard counts as having banked its
 * whole ceiling, because recycling one does not destroy what it held.
 *
 * The level used is `max(level in S, level in T)`, the most generous reading,
 * so an upgrade that landed this save cannot turn an honest bank into a
 * violation.
 */
export const harvestAllowance = (
  stored: BuildingDataMap | null | undefined,
  submitted: BuildingDataMap | null | undefined,
  elapsed: number
): HarvestReport => {
  const allowance = noAmounts();
  const overfull: OverfullHarvester[] = [];
  const submittedYard = submitted ?? {};

  for (const [key, before] of Object.entries(stored ?? {})) {
    const type = Number(before.t);
    if (!isHarvester(type)) continue;

    const after = submittedYard[key];
    const level = Math.max(levelOf(before), after ? levelOf(after) : 0, 1);
    const ceiling = bufferCeiling(type, level, bufferOf(before), elapsed);
    const remaining = after ? bufferOf(after) : 0;

    if (after && remaining > ceiling) {
      overfull.push({ id: Number(after.id ?? before.id ?? key), sent: remaining, max: ceiling });
    }

    const banked = Math.max(0, ceiling - remaining);
    const resource = `r${type}` as ResourceKey;
    allowance[resource] += banked;
  }

  return { allowance, overfull };
};

/* -------------------------------------------------------------------------- */
/* Outpost income                                                              */
/* -------------------------------------------------------------------------- */

/**
 * At most two days of offline outpost income are paid (`AutoBankManager.as:75-77`):
 * the shared rule's figure (`game-rules/maproom/autobank.ts`).
 */
export { OUTPOST_INCOME_WINDOW };

/** `buildingresources` keys are `b<baseid>`; `t` is the last auto-bank timestamp. */
const OUTPOST_KEY = /^b\d+$/;

/**
 * How much of each resource the player's outposts could have auto-banked.
 *
 * `AutoBankManager.autobank` funds `gip.rN * overdrive * seconds / 10`
 * (`:266-268`), where `gip` is the per-outpost figure in `buildingresources`
 * and `overdrive` is 1 or the Production Overdrive power. The figure is the
 * server's own (`services/maproom/v2/autobank.ts`, which also pays the income
 * now); the bound is taken over the **stored** copy and multiplied by
 * `overdriveMax` (§6, item 2): a save cannot raise its own allowance.
 */
export const outpostAllowance = (
  buildingresources: JsonObject | null | undefined,
  elapsed: number,
  overdriveMax: number
): ResourceAmounts => {
  const total = noAmounts();
  if (!buildingresources) return total;

  const seconds = Math.min(Math.max(0, elapsed), OUTPOST_INCOME_WINDOW);
  if (seconds === 0) return total;

  for (const [key, entry] of Object.entries(buildingresources)) {
    if (!OUTPOST_KEY.test(key)) continue;
    if (!entry || typeof entry !== "object") continue;

    const income = entry as Record<string, unknown>;
    for (const resource of RESOURCE_KEYS) {
      const perTick = Math.max(0, numberOf(income[resource]));
      total[resource] += (perTick * seconds * overdriveMax) / 10;
    }
  }

  for (const resource of RESOURCE_KEYS) total[resource] = Math.floor(total[resource]);
  return total;
};

/* -------------------------------------------------------------------------- */
/* Refunds                                                                     */
/* -------------------------------------------------------------------------- */

/**
 * What removing a building hands back
 * (`docs/design/economy-save-validation.md` §2.2).
 *
 * An unfinished building is level 0 and refunds all of `costs[0]`; a finished
 * one refunds half of every step paid so far, floored per resource; a
 * decoration refunds nothing because it returns to `researchdata` instead
 * (`client/scripts/BFOUNDATION.as:2526-2530`, `:2639-2664`).
 *
 * Recycling is the player's right and never a violation, so this only ever
 * feeds the delta budget. An Inferno building is priced from the Inferno table
 * (`kind`), and its refund goes to the Inferno purse (`BFOUNDATION.as:2557`).
 */
export const refundOf = (building: BuildingData, kind: YardKind = "main"): ResourceAmounts => {
  const type = pricingType(Number(building.t));
  const row = costOf(type, kind);
  if (!row) return noAmounts();
  if (row.kind === "decoration") return noAmounts();

  const level = pricingLevel(building);

  if (level <= 0) {
    const first = row.costs[0];
    return first ? stepAmounts(first) : noAmounts();
  }

  const paid = sumCosts(upgradeSteps(type, 0, level, kind));
  return {
    r1: Math.floor(paid.r1 * 0.5),
    r2: Math.floor(paid.r2 * 0.5),
    r3: Math.floor(paid.r3 * 0.5),
    r4: Math.floor(paid.r4 * 0.5),
  };
};

/**
 * What cancelling an in-flight upgrade hands back: the whole step, because the
 * client charges on start and refunds in full on cancel
 * (`client/scripts/BFOUNDATION.as:2401-2432`). An outpost's step is priced from
 * the outpost table (`kind`).
 */
export const cancelRefund = (type: number, from: number, kind: YardKind = "main"): ResourceAmounts => {
  const step = costOf(pricingType(type), kind)?.costs[from];
  return step ? stepAmounts(step) : noAmounts();
};

/* -------------------------------------------------------------------------- */
/* Storage caps and base value                                                 */
/* -------------------------------------------------------------------------- */

/** The pool every yard starts with, before silos (`client/scripts/BASE.as:4720-4723`). */
export const BASE_STORAGE = 10000;

/** Each owned outpost adds this much to every cap (`client/scripts/GLOBAL.as:806`). */
export const OUTPOST_STORAGE = 2000000;

/** The parts of a `Save` the storage cap is derived from. */
export interface StorageCapSave {
  /** `BaseType`: the Inferno yard's Resource Pods hold the Inferno table's figures. */
  type?: string;
  buildingdata?: BuildingDataMap | null;
  storedata?: JsonObject | null;
  outposts?: readonly unknown[] | null;
}

/**
 * The packing multiplier from Improved Packing Skills, clamped to two decimals
 * exactly as the client clamps it (`client/scripts/STORE.as:2520-2524`).
 */
export const packingMultiplier = (storedata: JsonObject | null | undefined): number => {
  const bought = Math.max(0, numberOf(storedata?.BIP?.q));
  return Math.trunc((1 + 0.1 * bought) * 100) / 100;
};

/**
 * The Inferno yard's `storedata` entry for storage won in the Cinder Pit, `{ q }`
 * in whole percent (owner, 31 Dec 2026). It has no end, so it never expires,
 * and no shop sells it. The page reads it by the same name (`recycle.ts`).
 */
export const PIT_STORAGE_KEY = "PITS";

/** `capacity` with the storage won in the pit on top. */
const withPitPercent = (capacity: number, storedata: JsonObject | null | undefined): number =>
  Math.floor((capacity * (100 + Math.max(0, numberOf(storedata?.[PIT_STORAGE_KEY]?.q)))) / 100);

/**
 * The derived cap for every resource
 * (`client/scripts/BASE.as:4705-4828`; spec `docs/specs/base-building.md:655-679`).
 *
 * A silo still counting its build down is level 0 and adds nothing, which
 * {@link levelOf} already says.
 *
 * The Inferno yard (`isMainYardOrInfernoMainYard`) counts its Resource Pods
 * at the Inferno table's capacities and no outposts, and its purse, the main
 * save's `iresources`, has this one cap for all four resources. Its Improved
 * Packing Skills are its own `storedata`'s, as in Flash, where the multiplier
 * comes from the loaded yard's store data (`STORE.Data`, `BASE.as:1082`;
 * the Inferno shop sells `BIP` too, `STORE.as:210`).
 */
export const storageCap = (save: StorageCapSave): number => {
  const kind = yardKindOf(save);
  let capacity = BASE_STORAGE;

  for (const building of Object.values(save.buildingdata ?? {})) {
    if (Number(building?.t) !== SILO_TYPE) continue;
    const level = levelOf(building);
    if (level <= 0) continue;
    capacity += siloCapacity(level, kind === "inferno" ? "inferno" : "main");
  }

  const packed = Math.floor(capacity * packingMultiplier(save.storedata));
  if (kind === "inferno") return withPitPercent(packed, save.storedata);
  const outposts = Array.isArray(save.outposts) ? save.outposts.length : 0;

  return packed + outposts * OUTPOST_STORAGE;
};

/**
 * The kinds that do not count towards base value
 * (`client/scripts/BASE.as:4830-4859`).
 */
const BASE_VALUE_EXCLUDED = new Set(["decoration", "enemy", "immovable", "trap"]);

/**
 * The yard's base value: a tenth of the time and resources of the last step
 * every finished building completed, rounded up
 * (`client/scripts/BASE.as:4830-4859`).
 *
 * `basevalue` drives the empire level alongside `points`
 * (`services/base/calculateBaseLevel.ts:11-20`), which is why the server
 * derives it rather than storing whatever arrives. `kind` picks the price
 * table: an Inferno yard is valued at the Inferno prices, as Flash's
 * `_buildingProps` there are `INFERNOYARDPROPS`.
 */
export const baseValueOf = (buildingdata: BuildingDataMap | null | undefined, kind: YardKind = "main"): number => {
  let total = 0;

  for (const building of Object.values(buildingdata ?? {})) {
    const type = pricingType(Number(building.t));
    const row = costOf(type, kind);
    if (!row || BASE_VALUE_EXCLUDED.has(row.kind)) continue;

    const level = pricingLevel(building);
    if (level <= 0) continue;

    const step = row.costs[Math.min(level, row.costs.length) - 1];
    if (!step) continue;

    total += step[4] + step[0] + step[1] + step[2] + step[3];
  }

  return Math.ceil(0.1 * total);
};

/* -------------------------------------------------------------------------- */
/* Slack                                                                       */
/* -------------------------------------------------------------------------- */

/**
 * The rounding allowance on a production term: 1% of it, and never less than
 * one unit (§6, item 6).
 *
 * Production is integer per cycle and {@link bufferCeiling} already adds a
 * whole cycle, so this only has to cover the client's per-tick rounding. It is
 * far too small to hide a real gain.
 */
export const slackFor = (production: number): number =>
  Math.max(1, Math.floor(0.01 * Math.max(0, production)));
