import { noAmounts, RESOURCE_KEYS } from "../base/economy/resourceBudget.js";
import { CHAMPION_STATUS, entryOf, maxHealthOf, statusOf } from "../yard/champion.js";
import { creditResources } from "../yard/credit.js";
import type { HatcheryAddReport, HatcheryTarget } from "../yard/hatchery.js";
import type { Preset } from "../yard/hccPresets.js";
import { readHoused } from "../yard/production.js";
import { COSTS, maxLevel } from "../../game-data/buildingCosts.js";
import { KRALLEN_TYPE } from "../../game-data/events/eventRewards.js";
import { autobankTicks } from "../../game-rules/maproom/autobank.js";
import type { ChampionData } from "../../schemas/ChampionSchema.js";
import type { BuildingDataMap } from "../../types/BuildingData.js";
import type { JsonObject } from "../../types/JsonObject.js";
import type { ArmyView, Stock } from "./practiceTypes.js";
import { eventHourlyIncome, eventIncome, type EventIncomeSources } from "./income.js";
import { dominionEndsAt } from "./rules.js";
import {
  advanceDominionChampionHealth, DOMINION_PRODUCTION_FACTOR, dominionRoster, dominionStartingResources, dominionStorageCap,
} from "./yard.js";
import {
  advanceHatching, hatchablePreset, homeYard, housingRoom, housingUse, orderHatching, yardProduction,
  type HatchOrder, type HatchResults,
} from "./yardArmy.js";

const HALL_LEVEL = maxLevel(14);
const mainQuantity = (type: number) => COSTS[type]?.quantity[HALL_LEVEL] ?? 0;

const mainBuildings = (type: number): BuildingDataMap => Object.fromEntries(
  Array.from({ length: mainQuantity(type) }, (_, index) => {
    const id = index + 1;
    return [id, { id, t: type, l: maxLevel(type), x: 0, y: 0 }];
  })
);

const SILOS = mainBuildings(6);
/** The harvesters of an untouched, unmaterialized rival. */
const PRISTINE_MAIN = Object.fromEntries([1, 2, 3, 4].flatMap((type) =>
  Object.values(mainBuildings(type)).map((building) => {
    const id = -(type * 1000 + building.id);
    return [id, { ...building, id }] as const;
  }),
));
export interface Economy {
  resources: Stock;
  /** The home yard's Housing. An outpost's army is on its `Site`. */
  housed: Record<string, number>;
  champion: ChampionData[];
  points: number;
  lastAt: number;
  incomeAt: number;
  productionPointEighths: number;
  /** Remaining seconds of each working main-yard harvester's cycle. */
  harvestCycles?: Record<number, number>;
  hatchPresets?: Preset[];
  /** One preset list for every outpost. */
  outPresets?: Preset[];
  /** The home yard's Hatcheries and queues. */
  monsters: JsonObject;
}

export const createEconomy = (now: number): Economy => {
  const { champion, monsters } = dominionRoster(1, dominionEndsAt(now));
  return {
    resources: dominionStartingResources(SILOS),
    housed: {}, champion, points: 0, lastAt: now, incomeAt: now, productionPointEighths: 0, monsters,
  };
};

/** The home yard's army in the shape Map Room 2 stores. */
export const homeMonsters = (e: Economy): JsonObject => ({ ...e.monsters, housed: e.housed });
export const setHomeMonsters = (e: Economy, monsters: JsonObject): void => {
  e.monsters = monsters;
  e.housed = readHoused(monsters);
};

const withPristineMain = (sources: EventIncomeSources): EventIncomeSources => ({
  ...sources, main: { ...sources.main, buildingdata: sources.main.buildingdata ?? PRISTINE_MAIN },
});

const applyIncome = (e: Economy, produced: Stock, cap: number): number => {
  const amounts = noAmounts();
  for (const key of RESOURCE_KEYS) amounts[key] = produced[key] * DOMINION_PRODUCTION_FACTOR;
  const { credited } = creditResources(e, amounts, cap);
  return Object.values(credited).reduce((total, amount) => total + amount, 0);
};

/** Resources made in an hour by all the seat's yards, for the resource bar. */
export const hourlyIncome = (sources: EventIncomeSources): Stock => {
  const hour = eventHourlyIncome(withPristineMain(sources));
  for (const key of RESOURCE_KEYS) hour[key] = Math.round(hour[key] * DOMINION_PRODUCTION_FACTOR);
  return hour;
};

/**
 * Event production is collected automatically, and the home yard hatches.
 * Outposts hatch in `advanceEconomy`. Pass the yards as they stand at the
 * previous tick, before updating repairs, ownership or layout. Calls at the
 * same instant may omit income when handling a player's order.
 */
export const settle = (e: Economy, now: number, income?: EventIncomeSources): void => {
  const through = Math.max(e.lastAt, Math.floor(now));
  const sources = income && withPristineMain(income);
  if (sources && through > e.lastAt) {
    const produced = eventIncome(sources, e.harvestCycles ?? {}, e.lastAt, e.incomeAt, through);
    const cap = dominionStorageCap(SILOS, sources.outposts.length);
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

  setHomeMonsters(e, advanceHatching(homeYard(income?.main), homeMonsters(e), e.lastAt, through));
  e.champion = advanceDominionChampionHealth(e.champion, e.lastAt, through);
  e.lastAt = through;
};

/** One hatching order at the home yard, paid from the event's Goo. */
export const orderAtHome = (
  e: Economy, order: HatchOrder, sources?: EventIncomeSources,
  { hatchery, partial = true }: { hatchery?: HatcheryTarget; partial?: boolean } = {},
): HatchResults => {
  const home = homeYard(sources?.main);
  const cap = dominionStorageCap(sources?.main.buildingdata ?? SILOS, sources?.outposts.length ?? 0);
  const { monsters, ...results } = orderHatching(
    e, { yard: home, home, monsters: homeMonsters(e), cap, now: e.lastAt, hatchery }, order, partial);
  setHomeMonsters(e, monsters);
  return results;
};

/** Every surface monster uses the event's Goo balance. */
export const hatch = (
  e: Economy, id: string, count: number, now: number, sources?: EventIncomeSources, partial = false,
): HatcheryAddReport => {
  settle(e, now, sources);
  return orderAtHome(e, { kind: "hatch", id, count }, sources, { partial }).hatchResult!;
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

/** The home yard's army. Every own yard, this one included, is in the view's `armies`. */
export const armyView = (e: Economy, sources?: EventIncomeSources): ArmyView => {
  const home = homeYard(sources?.main);
  const { hatcheries, hcc } = yardProduction(home, homeMonsters(e), e.lastAt);
  return {
    housed: { ...e.housed },
    capacity: housingRoom(home),
    used: housingUse(e.housed),
    hccWorking: hcc?.working ?? false,
    ...(e.hatchPresets && { hatchPresets: e.hatchPresets.map(hatchablePreset) }),
    ...(e.outPresets && { outPresets: e.outPresets }),
    hatcheries: hatcheries.map(({ id, working, hatching }) => ({ id, working, occupied: hatching !== null })),
    queue: [
      ...hatcheries.flatMap(({ hatching }) => hatching ? [{ id: hatching.id, count: 1, readyAt: hatching.readyAt }] : []),
      ...(hcc?.queue ?? []).map(({ id, count }) => ({ id, count, readyAt: 0 })),
    ],
    champions: e.champion.map((champion) => {
      const { t, l, hp } = champion;
      const entry = entryOf(champion);
      return { t, l, hp, maxHp: entry ? maxHealthOf(champion, entry) : hp, active: statusOf(champion) === CHAMPION_STATUS.ACTIVE };
    }),
  };
};
