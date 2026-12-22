import { BaseType } from "../../enums/Base.js";
import { noAmounts, RESOURCE_KEYS } from "../base/economy/resourceBudget.js";
import { HOUSING_MIN_HEALTH } from "../monsters/transferRules.js";
import { harvesterHealth } from "../yard/catchUpHarvesters.js";
import { CHAMPION_STATUS, entryOf, maxHealthOf, statusOf } from "../yard/champion.js";
import { creditResources } from "../yard/credit.js";
import {
  HATCHERY_TYPE, HCC_TYPE, hccLimits, MAX_ADD, push,
  type HatcheryAddReport, type HatcheryClearReport, type HatcheryRemoveReport,
} from "../yard/hatchery.js";
import { boxesOf, type Preset, type PresetSendReport } from "../yard/hccPresets.js";
import { housingCapacity, housingUsedBy } from "../yard/housing.js";
import { hatchSeconds, readHoused, readProduction, writeProduction, type TimelineStep } from "../yard/production.js";
import { damageOf, healthLevelOf, type RepairSave } from "../yard/repair.js";
import { kitBuildings } from "../yard/starterKit.js";
import { COSTS, maxLevel } from "../../game-data/buildingCosts.js";
import { KRALLEN_TYPE } from "../../game-data/events/eventRewards.js";
import {
  hatchCost, INFERNO_LISTED_MONSTERS, LISTED_MONSTERS, maxTrainingLevel,
} from "../../game-data/monsterCatalogue.js";
import { STARTER_KITS } from "../../game-data/starterKits.js";
import { maxHp } from "../../game-rules/combat/stats.js";
import { autobankTicks } from "../../game-rules/maproom/autobank.js";
import type { ChampionData } from "../../schemas/ChampionSchema.js";
import type { BuildingData, BuildingDataMap } from "../../types/BuildingData.js";
import type { JsonObject } from "../../types/JsonObject.js";
import type { ArmyView, Stock } from "./practiceTypes.js";
import { eventIncome, type EventIncomeSources } from "./income.js";
import { dominionEndsAt } from "./rules.js";
import {
  advanceDominionChampionHealth, DOMINION_HATCHING_FACTOR, DOMINION_PRODUCTION_FACTOR, dominionRoster,
  dominionStartingResources, dominionStorageCap, simulateDominionHatching,
} from "./yard.js";

const LEVELS = Object.fromEntries([...LISTED_MONSTERS, ...INFERNO_LISTED_MONSTERS].map(({ id }) => [id, maxTrainingLevel(id)]));
/** Inferno monsters can't be hatched. Those already in a stored world keep their levels above. */
const HATCHABLE: ReadonlySet<string> = new Set(LISTED_MONSTERS.map(({ id }) => id));
const checkHatchable = (id: string): void => {
  if (HATCHABLE.has(id)) return;
  throw new Error(Object.hasOwn(LEVELS, id) ? "Inferno monsters can't be hatched in Dominion." : "Choose a monster from the roster.");
};
/** Presets saved before that rule show and send their surface monsters only. */
const hatchablePreset = (preset: Preset): Preset => preset.filter(([id]) => HATCHABLE.has(id));
const HALL_LEVEL = maxLevel(14);
const mainQuantity = (type: number) => COSTS[type]?.quantity[HALL_LEVEL] ?? 0;

const mainBuildings = (type: number): BuildingDataMap => Object.fromEntries(
  Array.from({ length: mainQuantity(type) }, (_, index) => {
    const id = index + 1;
    return [id, { id, t: type, l: maxLevel(type), x: 0, y: 0 }];
  })
);

const SILOS = mainBuildings(6);
const MAIN_CAPACITY = housingCapacity({ buildingdata: mainBuildings(15) }, false);
const HATCHERY_IDS = Object.values(mainBuildings(13)).map(({ id }) => id);
/** An untouched, unmaterialized rival owns the full symmetric opening inventory. */
const PRISTINE_MAIN = Object.fromEntries([1, 2, 3, 4, HATCHERY_TYPE, HCC_TYPE, 15].flatMap((type) =>
  Object.values(mainBuildings(type)).map((building) => {
    const id = -(type * 1000 + building.id);
    return [id, { ...building, id }] as const;
  }),
));
const OUTPOST_CAPACITIES = new Map(STARTER_KITS.map((kit) => {
  const { buildingdata } = kitBuildings(kit, "shiny", {});
  return [kit.id as number, housingCapacity({ buildingdata }, false)];
}));
const MAX_HCC = hccLimits(maxLevel(16));

export interface Economy {
  resources: Stock;
  housed: Record<string, number>;
  champion: ChampionData[];
  points: number;
  lastAt: number;
  incomeAt: number;
  productionPointEighths: number;
  /** Remaining seconds of each working main-yard harvester's cycle. */
  harvestCycles?: Record<number, number>;
  hatchPresets?: Preset[];
  monsters: JsonObject;
}

export const createEconomy = (now: number): Economy => {
  const { champion, monsters } = dominionRoster(1, dominionEndsAt(now));
  return {
    resources: dominionStartingResources(SILOS),
    housed: {}, champion, points: 0, lastAt: now, incomeAt: now, productionPointEighths: 0, monsters,
  };
};

const empireCapacity = (outposts: number, kits?: readonly number[]): number => {
  let capacity = MAIN_CAPACITY;
  for (let i = 0; i < outposts; i++) {
    capacity += OUTPOST_CAPACITIES.get(kits?.[i] ?? 1) ?? 0;
  }
  return capacity;
};

const withHousing = (e: Economy): JsonObject => ({ ...e.monsters, housed: e.housed });

/** First second when a building works again, using the same repair curve as the yard. */
const workingAt = (save: RepairSave, key: string, building: BuildingData, from: number, minimum: number): number | null => {
  if (Number(building.cB) > 0) return null;
  const health = harvesterHealth(save, key, building);
  if (health === undefined || health >= minimum) return from;
  const damage = damageOf(save, key, building);
  return damage?.repairing ? from + Math.ceil((minimum - damage.health) / damage.rate) : null;
};

const productionSpace = (sources: EventIncomeSources, from: number, to: number): TimelineStep[] => {
  let initial = 0;
  const additions = new Map<number, number>();
  const yards = [sources.main, ...sources.outposts.map(post => ({ ...post, type: BaseType.OUTPOST }))];
  for (const yard of yards) {
    for (const [key, building] of Object.entries(yard.buildingdata ?? {})) {
      if (building.t !== 15) continue;
      const at = workingAt(yard, key, building, from, HOUSING_MIN_HEALTH + 1);
      if (at === null || at > to) continue;
      const { hp: _hp, ...whole } = building;
      const capacity = housingCapacity({ buildingdata: { [key]: whole } }, false);
      if (at === from) initial += capacity;
      else additions.set(at, (additions.get(at) ?? 0) + capacity);
    }
  }
  const steps = [{ at: from, value: initial }];
  for (const [at, amount] of [...additions].sort(([a], [b]) => a - b)) {
    initial += amount;
    steps.push({ at, value: initial });
  }
  return steps;
};

const withPristineMain = (sources: EventIncomeSources): EventIncomeSources => ({
  ...sources, main: { ...sources.main, buildingdata: sources.main.buildingdata ?? PRISTINE_MAIN },
});

const hatcheryWork = (sources: EventIncomeSources, from: number) => {
  const byId = Object.entries(sources.main.buildingdata ?? {}).sort(([, a], [, b]) => a.id - b.id);
  const hatcheries = byId.filter(([, b]) => b.t === HATCHERY_TYPE);
  const hcc = byId.find(([, b]) => b.t === HCC_TYPE);
  return {
    hatcheries: HATCHERY_IDS.map((id, index) => {
      const entry = hatcheries[index];
      return {
        id,
        buildingId: entry?.[1].id,
        workingFrom: entry
          ? workingAt(sources.main, entry[0], entry[1], from, Math.ceil(maxHp(HATCHERY_TYPE, healthLevelOf(entry[1])) / 2))
          : null,
      };
    }),
    hccFrom: hcc ? workingAt(sources.main, hcc[0], hcc[1], from, HOUSING_MIN_HEALTH + 1) : null,
  };
};

const applyIncome = (e: Economy, produced: Stock, cap: number): number => {
  const amounts = noAmounts();
  for (const key of RESOURCE_KEYS) amounts[key] = produced[key] * DOMINION_PRODUCTION_FACTOR;
  const { credited } = creditResources(e, amounts, cap);
  return Object.values(credited).reduce((total, amount) => total + amount, 0);
};

/**
 * Event production is collected automatically. Pass the yards as they stand
 * at the previous tick, before updating repairs, ownership or layout.
 * Calls at the same instant may omit income when handling a player's order.
 */
export const settle = (
  e: Economy, now: number, outposts: number, kits?: readonly number[], income?: EventIncomeSources,
): void => {
  const through = Math.max(e.lastAt, Math.floor(now));
  const sources = income && withPristineMain(income);
  if (sources && through > e.lastAt) {
    const produced = eventIncome(sources, e.harvestCycles ?? {}, e.lastAt, e.incomeAt, through);
    const cap = dominionStorageCap(SILOS, outposts);
    const main = applyIncome(e, produced.main, cap);
    const outpost = applyIncome(e, produced.outpost, cap);
    e.harvestCycles = produced.cycles;
    e.incomeAt = produced.incomeAt;
    // Carry the fractional points so a refresh cannot mint points.
    const before = Math.ceil(e.productionPointEighths / 8);
    e.productionPointEighths += 4 * main + 3 * outpost;
    e.points += Math.ceil(e.productionPointEighths / 8) - before;
  } else if (through > e.lastAt) {
    // A caller without the event yards cannot backfill that income later.
    e.incomeAt = autobankTicks(noAmounts(), e.incomeAt, through).t;
  }

  const result = simulateDominionHatching({
    monsters: withHousing(e),
    ...(sources ? hatcheryWork(sources, e.lastAt) : {
      hatcheries: HATCHERY_IDS.map((id) => ({ id, workingFrom: e.lastAt })),
      hccFrom: e.lastAt,
    }),
    capacity: sources ? productionSpace(sources, e.lastAt, through) : empireCapacity(outposts, kits),
    levels: LEVELS,
  }, e.lastAt, through);
  e.monsters = result.monsters;
  e.housed = readHoused(e.monsters);
  e.champion = advanceDominionChampionHealth(e.champion, e.lastAt, through);
  e.lastAt = through;
};

/** Add ordered stacks, stopping at the first monster that cannot be afforded or fit. */
const enqueue = (
  e: Economy, stacks: Readonly<Preset>, sources?: EventIncomeSources, allowPartial = true,
): Pick<HatcheryAddReport, "added" | "requested" | "cost" | "stoppedBy"> => {
  const model = readProduction(withHousing(e), HATCHERY_IDS, LEVELS);
  const work = sources && hatcheryWork(withPristineMain(sources), e.lastAt);
  let goo = 0;
  let added = 0;
  let stoppedBy: HatcheryAddReport["stoppedBy"] = null;
  const requested = stacks.reduce((total, [, count]) => total + count, 0);
  outer: for (const [monster, count] of stacks) {
    const level = LEVELS[monster]!;
    const price = hatchCost(monster, level) ?? 0;
    for (let n = 0; n < count; n++) {
      if (goo + price > e.resources.r4) {
        stoppedBy = "goo";
        break outer;
      }
      const idle = model.hcc.length === 0 && model.hatcheries.find(({ id, monster }) =>
        monster === "" && (!work || work.hatcheries[id - 1]?.workingFrom === e.lastAt));
      if (idle) {
        Object.assign(idle, { monster, countdown: hatchSeconds(monster, LEVELS, level), stage: 1, paidLevel: level });
      } else if (!push(model.hcc, monster, level, MAX_HCC.stacks, true, MAX_HCC.size)) {
        stoppedBy = "queue";
        break outer;
      }
      added++;
      goo += price;
    }
  }
  if (stoppedBy && !allowPartial) {
    throw new Error(stoppedBy === "goo" ? "You need more Goo to hatch this batch." : "The hatchery queue is full.");
  }
  if (added) {
    e.resources = { ...e.resources, r4: e.resources.r4 - goo };
    e.monsters = writeProduction(e.monsters, model, e.lastAt);
  }
  return { added, requested, stoppedBy, cost: { r4: goo } };
};

/** Every surface monster uses the event's Goo balance. */
export const hatch = (
  e: Economy, id: string, count: number, now: number, outposts: number, kits?: readonly number[], sources?: EventIncomeSources,
  allowPartial = false,
): HatcheryAddReport => {
  checkHatchable(id);
  if (!Number.isSafeInteger(count) || count < 1 || count > MAX_ADD) throw new Error(`Choose between 1 and ${MAX_ADD} monsters.`);
  settle(e, now, outposts, kits, sources);
  return { hatchery: "hcc", monster: id, ...enqueue(e, [[id, count]], sources, allowPartial) };
};

const refundHatching = (e: Economy, goo: number, outposts: number, sources?: EventIncomeSources): { r4: number } => {
  const cap = dominionStorageCap(sources?.main.buildingdata ?? SILOS, outposts);
  return { r4: creditResources(e, { r4: goo }, cap).credited.r4 };
};

/** Remove the selected stack or cancel a hatch in the actual home building. */
export const removeHatching = (
  e: Economy,
  { hatchery, slot, count, monster: expected }: {
    hatchery: "hcc" | number; slot: number; count: "all" | number; monster?: string;
  },
  kits: readonly number[],
  sources: EventIncomeSources,
): HatcheryRemoveReport => {
  const model = readProduction(withHousing(e), HATCHERY_IDS, LEVELS);
  const changed = () => new Error("The hatchery changed. Refresh and try again.");
  let monster: string;
  let removed: number;
  let level: number;
  if (hatchery === "hcc") {
    const stack = model.hcc[slot - 1];
    if (!stack || (expected !== undefined && stack[0] !== expected)) throw changed();
    if (count !== "all" && (!Number.isSafeInteger(count) || count < 1)) throw new Error("Choose a positive count.");
    [monster, , level] = stack;
    removed = count === "all" ? stack[1] : Math.min(count, stack[1]);
    stack[1] -= removed;
    if (stack[1] === 0) model.hcc.splice(slot - 1, 1);
  } else {
    const index = hatcheryWork(sources, e.lastAt).hatcheries.findIndex(h => h.buildingId === hatchery);
    const line = model.hatcheries[index];
    if (slot !== 0 || !line?.monster || (expected !== undefined && line.monster !== expected)) throw changed();
    ({ monster, paidLevel: level } = line);
    removed = 1;
    Object.assign(line, { monster: "", countdown: 0, stage: 0, paidLevel: 0 });
  }
  e.monsters = writeProduction(e.monsters, model, e.lastAt);
  if (slot === 0) settle(e, e.lastAt, kits.length, kits, sources);
  const refund = refundHatching(e, removed * (hatchCost(monster, level) ?? 0), kits.length, sources);
  return { hatchery, slot, monster, removed, refund };
};

/** Clear only waiting stacks, as in the main yard's Control Center. */
export const clearHatching = (e: Economy, outposts: number, sources?: EventIncomeSources): HatcheryClearReport => {
  const model = readProduction(withHousing(e), HATCHERY_IDS, LEVELS);
  if (!model.hcc.length) throw new Error("Nothing is waiting in that queue.");
  const removed: Record<string, number> = {};
  let goo = 0;
  for (const [monster, count, level] of model.hcc.splice(0)) {
    removed[monster] = (removed[monster] ?? 0) + count;
    goo += count * (hatchCost(monster, level) ?? 0);
  }
  e.monsters = writeProduction(e.monsters, model, e.lastAt);
  return { hatchery: "hcc", removed, refund: refundHatching(e, goo, outposts, sources) };
};

const checkPresetSlot = (slot: number): void => {
  if (!Number.isSafeInteger(slot) || slot < 0 || slot >= MAX_HCC.presets) throw new Error("Choose an available preset.");
};

/** Event presets belong to the seat's one production queue. */
export const saveHatchPreset = (e: Economy, slot: number, stacks: Preset): void => {
  checkPresetSlot(slot);
  const preset: Preset = [];
  for (const [id, count] of stacks) {
    checkHatchable(id);
    if (!Number.isSafeInteger(count) || count < 1) {
      throw new Error("Choose a monster and a positive count.");
    }
    const last = preset.at(-1);
    if (last?.[0] === id) last[1] += count;
    else preset.push([id, count]);
  }
  if (boxesOf(preset, MAX_HCC.size) > MAX_HCC.stacks) {
    throw new Error(`A preset holds at most ${MAX_HCC.stacks} stacks of ${MAX_HCC.size}.`);
  }
  const presets = Array.from({ length: MAX_HCC.presets }, (_, index) => hatchablePreset(e.hatchPresets?.[index] ?? []));
  presets[slot] = preset;
  e.hatchPresets = presets;
};

export const sendHatchPreset = (e: Economy, slot: number, sources?: EventIncomeSources): PresetSendReport => {
  checkPresetSlot(slot);
  const preset = hatchablePreset(e.hatchPresets?.[slot] ?? []);
  if (!preset.length) throw new Error("That preset is empty.");
  return { list: "home", slot, skipped: [], ...enqueue(e, preset, sources) };
};

/** The caller spends the event's daily switch after this validated change succeeds. */
export const switchChampion = (e: Economy, type: number): void => {
  const next = e.champion.find(({ t }) => t === type && t !== KRALLEN_TYPE);
  if (!next) throw new Error("Choose a regular champion. Krallen is already available.");
  if (statusOf(next) === CHAMPION_STATUS.ACTIVE) throw new Error("This champion is already active.");
  e.champion = e.champion.map((champion) => ({
    ...champion,
    status: champion.t === type || champion.t === KRALLEN_TYPE ? CHAMPION_STATUS.ACTIVE : CHAMPION_STATUS.FROZEN,
  }));
};

export const armyView = (e: Economy, outposts: number, kits?: readonly number[], income?: EventIncomeSources): ArmyView => {
  const model = readProduction(withHousing(e), HATCHERY_IDS, LEVELS);
  const sources = income && withPristineMain(income);
  const production = sources && hatcheryWork(sources, e.lastAt);
  const work = production?.hatcheries;
  const queue = model.hatcheries.filter(({ monster }) => monster !== "").map((h) => {
    const begins = work ? work[h.id - 1]?.workingFrom : e.lastAt;
    return {
      id: h.monster,
      count: 1,
      readyAt: begins == null ? 0 : begins + Math.ceil(h.countdown / DOMINION_HATCHING_FACTOR),
    };
  });
  for (const [id, count] of model.hcc) queue.push({ id, count, readyAt: 0 });
  return {
    housed: { ...e.housed },
    capacity: sources ? productionSpace(sources, e.lastAt, e.lastAt)[0]!.value : empireCapacity(outposts, kits),
    used: housingUsedBy(e.housed, LEVELS),
    hccWorking: !production || production.hccFrom === e.lastAt,
    ...(e.hatchPresets && { hatchPresets: e.hatchPresets.map(hatchablePreset) }),
    hatcheries: model.hatcheries.map(h => {
      const status = work?.[h.id - 1];
      return {
        ...(status?.buildingId !== undefined && { id: status.buildingId }),
        working: !work || status?.workingFrom === e.lastAt,
        occupied: h.monster !== "",
      };
    }),
    queue,
    champions: e.champion.map((champion) => {
      const { t, l, hp } = champion;
      const entry = entryOf(champion);
      return { t, l, hp, maxHp: entry ? maxHealthOf(champion, entry) : hp, active: statusOf(champion) === CHAMPION_STATUS.ACTIVE };
    }),
  };
};
