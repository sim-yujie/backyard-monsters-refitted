import { BaseType } from "../../enums/Base.js";
import { isInfernoMonster, hatchCost, INFERNO_LISTED_MONSTERS, LISTED_MONSTERS, maxTrainingLevel } from "../../game-data/monsterCatalogue.js";
import { maxHp } from "../../game-rules/combat/stats.js";
import type { BuildingData, BuildingDataMap, BuildingHealthData } from "../../types/BuildingData.js";
import type { JsonObject } from "../../types/JsonObject.js";
import { HOUSING_MIN_HEALTH } from "../monsters/transferRules.js";
import { harvesterHealth } from "../yard/catchUpHarvesters.js";
import { creditResources } from "../yard/credit.js";
import {
  HATCHERY_TYPE, HCC_TYPE, hatcheryIds, hccLevel, hccLimits, modelOf, planHatcheryAdd, planHatcheryClear, planHatcheryRemove, STACK_SIZE,
  type HatcheryAddReport, type HatcheryClearReport, type HatcheryRemoveReport, type HatcherySave, type HatcheryTarget,
} from "../yard/hatchery.js";
import { checkRemote, planPresetSave, planPresetSend, type Preset, type PresetSendReport } from "../yard/hccPresets.js";
import { HOUSING_TYPE } from "../yard/catchUpMonsters.js";
import { housingCapacity, housingUsedBy } from "../yard/housing.js";
import type { TimelineStep } from "../yard/production.js";
import { damageOf, healthLevelOf, type RepairSave } from "../yard/repair.js";
import { yardKindOf } from "../yardplanner/costs.js";
import { DOMINION_HOME_SEED, practiceHome } from "./layout.js";
import type { Stock, YardArmy } from "./practiceTypes.js";
import { DOMINION_HATCHING_FACTOR, simulateDominionHatching } from "./yard.js";

/**
 * One event yard's Housing, Hatcheries and Control Center, under the Map Room 2
 * rules of `services/yard/`. Everything here works on a single yard. Which
 * yards a player owns, and what an attack takes from them, is `armies.ts`.
 */

/** Every event monster is fully trained. */
export const LEVELS: Readonly<Record<string, number>> =
  Object.fromEntries([...LISTED_MONSTERS, ...INFERNO_LISTED_MONSTERS].map(({ id }) => [id, maxTrainingLevel(id)]));
export const ACADEMY: JsonObject = Object.fromEntries(Object.entries(LEVELS).map(([id, level]) => [id, { level }]));
const LOCKER: JsonObject = Object.fromEntries(LISTED_MONSTERS.map(({ id }) => [id, { t: 2 }]));

/** Inferno monsters can't be hatched. Those already in a stored world keep their levels above. */
const HATCHABLE: ReadonlySet<string> = new Set(LISTED_MONSTERS.map(({ id }) => id));
const checkHatchable = (id: string): void => {
  if (HATCHABLE.has(id)) return;
  throw new Error(Object.hasOwn(LEVELS, id) ? "Inferno monsters can't be hatched in Dominion." : "Choose a monster from the roster.");
};
/** Presets saved before that rule show and send their surface monsters only. */
export const hatchablePreset = (preset: Preset): Preset => preset.filter(([id]) => HATCHABLE.has(id));

/** The buildings and health one yard's army depends on. */
export interface ArmyYard {
  /** `BaseType`: outposts use their own health table and preset list. */
  type: string;
  buildingdata: BuildingDataMap;
  buildinghealthdata: BuildingHealthData;
}

let untouched: BuildingDataMap | undefined;
/** A rival's home that no battle has touched yet. Every home has the same buildings and ids. */
const untouchedHome = (): BuildingDataMap => untouched ??= Object.fromEntries(
  Object.entries(practiceHome(DOMINION_HOME_SEED)).filter(([, { t }]) => [HATCHERY_TYPE, HCC_TYPE, HOUSING_TYPE].includes(t)));

export const homeYard = (home: Pick<RepairSave, "buildingdata" | "buildinghealthdata"> = {}): ArmyYard => ({
  type: BaseType.MAIN, buildingdata: home.buildingdata ?? untouchedHome(), buildinghealthdata: home.buildinghealthdata ?? {},
});

/** First second when a building works again, using the same repair curve as the yard. */
const workingAt = (yard: ArmyYard, key: string, building: BuildingData, from: number, minimum: number): number | null => {
  if (Number(building.cB) > 0) return null;
  const health = harvesterHealth(yard, key, building);
  if (health === undefined || health >= minimum) return from;
  const damage = damageOf(yard, key, building);
  return damage?.repairing ? from + Math.ceil((minimum - damage.health) / damage.rate) : null;
};

/** Room in the yard's Housing from `from` to `to`, as repairs bring buildings back. */
const housingTimeline = (yard: ArmyYard, from: number, to: number): TimelineStep[] => {
  let value = 0;
  const additions = new Map<number, number>();
  for (const [key, building] of Object.entries(yard.buildingdata)) {
    if (building.t !== HOUSING_TYPE) continue;
    const at = workingAt(yard, key, building, from, HOUSING_MIN_HEALTH + 1);
    if (at === null || at > to) continue;
    const { hp: _hp, ...whole } = building;
    const room = housingCapacity({ buildingdata: { [key]: whole } }, false);
    if (at === from) value += room;
    else additions.set(at, (additions.get(at) ?? 0) + room);
  }
  const steps = [{ at: from, value }];
  for (const [at, room] of [...additions].sort(([a], [b]) => a - b)) {
    value += room;
    steps.push({ at, value });
  }
  return steps;
};

/** Room in the Housing that works now. */
export const housingRoom = (yard: ArmyYard): number => housingCapacity(yard, false);
export const housingUse = (housed: Readonly<Record<string, number>>): number => housingUsedBy(housed, LEVELS);

const saveOf = (yard: ArmyYard, monsters: JsonObject): HatcherySave => ({ ...yard, monsters, academy: ACADEMY, lockerdata: LOCKER });

/** When each Hatchery works, in the order they take from the shared queue, and when the Control Center does. */
const hatcheryWork = (yard: ArmyYard, monsters: JsonObject, from: number) => {
  const entries = Object.entries(yard.buildingdata);
  const kind = yardKindOf(yard);
  const hcc = entries.find(([, b]) => b.t === HCC_TYPE);
  return {
    hatcheries: hatcheryIds(saveOf(yard, monsters)).map((id) => {
      const [key, building] = entries.find(([key, b]) => b.t === HATCHERY_TYPE && Number(b.id ?? key) === id)!;
      const half = Math.ceil(maxHp(HATCHERY_TYPE, healthLevelOf(building), kind) / 2);
      return { id, level: Number(building.l) || 1, workingFrom: workingAt(yard, key, building, from, half) };
    }),
    hccFrom: hcc ? workingAt(yard, hcc[0], hcc[1], from, HOUSING_MIN_HEALTH + 1) : null,
  };
};

/** Whether anything is hatching or waiting to. */
export const isHatching = (monsters: JsonObject | undefined): boolean => {
  const waiting = (queue: unknown): boolean => Array.isArray(queue) && queue.length > 0;
  return waiting(monsters?.hcc) || ((monsters?.h ?? []) as [string, number, unknown[]?][])
    .some(([monster, , queue]) => monster !== "" || waiting(queue));
};

/** Hatch from `from` to `to` at the event's speed. A full Housing holds the finished monster until there is room. */
export const advanceHatching = (yard: ArmyYard, monsters: JsonObject, from: number, to: number): JsonObject =>
  simulateDominionHatching({
    monsters, ...hatcheryWork(yard, monsters, from), capacity: housingTimeline(yard, from, to), levels: LEVELS,
  }, from, to).monsters;

/** What hatching orders read and change of a player's economy. */
export interface HatchPurse {
  resources: Stock;
  /** The home yard's presets. */
  hatchPresets?: Preset[];
  /** One list for every outpost. */
  outPresets?: Preset[];
}

export type HatchOrder =
  | { kind: "hatch"; id: string; count: number }
  | { kind: "hatch-remove"; slot: number; count: "all" | number; stacks?: readonly (readonly [string, number])[]; monster?: string }
  | { kind: "hatch-clear" }
  | { kind: "hatch-preset-save"; slot: number; stacks: readonly (readonly [string, number])[] }
  | { kind: "hatch-preset-send"; slot: number };

export interface HatchContext {
  readonly yard: ArmyYard;
  readonly monsters: JsonObject;
  /** The player's home, whose Control Center can run an outpost's. */
  readonly home: ArmyYard;
  /** Storage cap for refunds. */
  readonly cap: number;
  readonly now: number;
  /** A Hatchery's own queue, or the Control Center's. */
  readonly hatchery?: HatcheryTarget;
  /** The order comes from the home Control Center's window. */
  readonly remote?: boolean;
}

export interface HatchResults {
  hatchResult?: HatcheryAddReport;
  hatchRemoveResult?: HatcheryRemoveReport;
  hatchClearResult?: HatcheryClearReport;
  hatchPresetResult?: PresetSendReport;
}

/** The weekend's Hatch Rush belongs to the normal game. */
const NO_RUSH = 0;

const gooPaid = (counts: Readonly<Record<string, number>>): number =>
  Object.entries(counts).reduce((sum, [id, count]) => sum + count * (hatchCost(id, LEVELS[id] ?? 1) ?? 0), 0);

/** Credit a cancelled hatch. Inferno monsters were paid in Goo here, so they return Goo as well. */
const refund = <R extends HatcheryRemoveReport | HatcheryClearReport>(
  purse: HatchPurse, cap: number, plan: { report: R; credit: { r4: number } }, removed: Readonly<Record<string, number>>,
): R => {
  const inferno = Object.fromEntries(Object.entries(removed).filter(([id]) => isInfernoMonster(id)));
  const { credited } = creditResources(purse, { r4: plan.credit.r4 + gooPaid(inferno) }, cap);
  const { magma: _magma, purse: _purse, ...report } = plan.report;
  return { ...report, refund: { r4: credited.r4 } } as R;
};

/**
 * Carry out one hatching order with the normal planners. Throws the refusal
 * before anything is paid.
 */
export const orderHatching = (
  purse: HatchPurse, context: HatchContext, order: HatchOrder, partial = true,
): { monsters: JsonObject } & HatchResults => {
  const { yard, monsters, home, cap, now, remote = false } = context;
  const save = {
    ...saveOf(yard, monsters), resources: purse.resources as unknown as JsonObject, poolCap: cap,
    hccpresets: { home: (purse.hatchPresets ?? []).map(hatchablePreset), out: purse.outPresets ?? [] } as unknown as JsonObject,
  };
  const main = saveOf(home, {});
  const target = context.hatchery ?? "hcc";
  checkRemote(save, main, remote);
  const pay = (cost: number) => { if (cost) purse.resources = { ...purse.resources, r4: purse.resources.r4 - cost }; };

  switch (order.kind) {
    case "hatch": {
      checkHatchable(order.id);
      if (!Number.isSafeInteger(order.count)) throw new Error("Choose a whole number of monsters.");
      const plan = planHatcheryAdd(save, target, order.id, order.count, now, 0, NO_RUSH);
      const { report } = plan;
      if (report.stoppedBy && !partial) {
        throw new Error(report.stoppedBy === "goo" ? "You need more Goo to hatch this batch." : "The hatchery queue is full.");
      }
      pay(report.cost.r4);
      return { monsters: plan.slices?.monsters ?? monsters, hatchResult: report };
    }
    case "hatch-remove": {
      const { hatcheries, hcc } = modelOf(save).model;
      const line = hatcheries.find(({ id }) => id === target);
      const named = order.slot === 0 ? line?.monster : (target === "hcc" ? hcc : line?.queue)?.[order.slot - 1]?.[0];
      // Never cancel another monster if the slot changed since it was drawn.
      if (!named || (order.monster !== undefined && named !== order.monster)) {
        throw new Error("The hatchery changed. Refresh and try again.");
      }
      if (order.count !== "all" && (!Number.isSafeInteger(order.count) || order.count < 1)) throw new Error("Choose a positive count.");
      const plan = planHatcheryRemove(save, target, order.slot, order.count, now, NO_RUSH, order.stacks);
      const { monster, removed, monsters } = plan.report;
      return { monsters: plan.slices.monsters, hatchRemoveResult: refund(purse, cap, plan, monsters ?? { [monster]: removed }) };
    }
    case "hatch-clear": {
      const plan = planHatcheryClear(save, target, now);
      return { monsters: plan.slices.monsters, hatchClearResult: refund(purse, cap, plan, plan.report.removed) };
    }
    case "hatch-preset-save": {
      for (const [id, count] of order.stacks) {
        checkHatchable(id);
        if (!Number.isSafeInteger(count) || count < 1) throw new Error("Choose a monster and a positive count.");
      }
      const { hccpresets } = planPresetSave(save, main, order.slot, order.stacks, remote).slices;
      const lists = hccpresets as unknown as { home: Preset[]; out: Preset[] };
      if (yard.type === BaseType.MAIN) purse.hatchPresets = lists.home;
      else purse.outPresets = lists.out;
      return { monsters };
    }
    case "hatch-preset-send": {
      const plan = planPresetSend(save, main, order.slot, remote, now, 0, NO_RUSH);
      pay(plan.report.cost.r4);
      return { monsters: plan.slices?.monsters ?? monsters, hatchPresetResult: plan.report };
    }
  }
};

/** What the yard houses and hatches, as its owner sees it. */
export const yardProduction = (yard: ArmyYard, monsters: JsonObject, now: number): Pick<YardArmy, "hatcheries" | "hcc"> => {
  const save = saveOf(yard, monsters);
  const { model } = modelOf(save);
  const { hatcheries, hccFrom } = hatcheryWork(yard, monsters, now);
  const level = hccLevel(save);
  const limits = hccLimits(level);
  const stacks = (queue: readonly (readonly [string, number, ...unknown[]])[]) => queue.map(([id, count]) => ({ id, count }));
  return {
    hatcheries: hatcheries.map(({ id, level: hatcheryLevel, workingFrom }, index) => {
      const { monster, countdown, stage, queue } = model.hatcheries[index]!;
      return {
        id, level: hatcheryLevel, working: workingFrom === now,
        hatching: monster === "" ? null : {
          id: monster,
          readyAt: workingFrom === null ? 0 : workingFrom + Math.ceil(countdown / DOMINION_HATCHING_FACTOR),
          ...(stage === 2 && { stalled: true as const }),
        },
        queue: stacks(queue), stacks: 1 + hatcheryLevel, size: STACK_SIZE,
      };
    }),
    hcc: level === 0 ? null : {
      level, working: hccFrom === now, queue: stacks(model.hcc), stacks: limits.stacks, size: limits.size, presets: limits.presets,
    },
  };
};
