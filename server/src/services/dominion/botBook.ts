import { KRALLEN_TYPE } from "../../game-data/events/eventRewards.js";
import { hatchCost } from "../../game-data/monsterCatalogue.js";
import { championByType, flingZoneSize, ticks } from "../../game-rules/combat/index.js";
import type { BuildingDataMap } from "../../types/BuildingData.js";
import { planNeeds, type AttackPlan, type PlanNeeds } from "../base/autoAttack/attackPlan.js";
import { bombSpendOf } from "../base/combat/bombSpend.js";
import { biggestFling } from "../base/combat/flingRoom.js";
import { RESOURCE_KEYS } from "../base/economy/resourceBudget.js";
import { practiceTarget, type BotTarget } from "./botTargets.js";
import type { TrialResult } from "./botTrials.js";
import { practiceDropPoints } from "./layout.js";
import type { Stock } from "./practiceTypes.js";
import { LEVELS } from "./yardArmy.js";

/**
 * The attacks the bots know: real players' saved Repeat attacks, without
 * names, each with what it did when tried in Dominion's own battle
 * (`botTrials.ts`). `botBookStore.ts` keeps them in the database and fills
 * this book. They are as private as a player's own plans: never send one to a
 * browser, log it or write it into the repository.
 */

export interface StudiedAttack {
  readonly target: BotTarget;
  readonly plan: AttackPlan;
  readonly result: TrialResult;
}

export interface BookEntry extends StudiedAttack {
  readonly needs: PlanNeeds;
  /** What the army costs to hatch again. */
  readonly goo: number;
  /** What its Catapult shots cost. */
  readonly shots: Stock;
  /** Its biggest fling. */
  readonly room: number;
  /** What one such attack is worth, for putting a target's attacks in order. */
  readonly score: number;
}

/** A resource is worth this many points to somebody who builds with it: the Ultra Kit's price against its points. */
export const POINTS_PER_RESOURCE = 0.6;
/** Goo runs out first when every attack of the day is used, so a cheap army counts for more than its price. */
const GOO_VALUE = 1.5;
/**
 * What a champion's whole health is worth. It takes an hour to come back, and
 * a day's attacks leave about a sixth of it for each.
 */
export const CHAMPION_HEALTH_VALUE = 30_000_000;

const gooOf = (monsters: Readonly<Record<string, number>>): number =>
  Object.entries(monsters).reduce((sum, [id, count]) => sum + count * (hatchCost(id, LEVELS[id] ?? 1) ?? 0), 0);
const sum = (stock: Stock): number => RESOURCE_KEYS.reduce((total, key) => total + stock[key], 0);

const entryFor = (studied: StudiedAttack): BookEntry => {
  const needs = planNeeds(studied.plan);
  const goo = gooOf(needs.monsters);
  const shots = bombSpendOf({ events: studied.plan.events }, { catapultLevel: 9, resources: null }).spend as Stock;
  const { loot, champions, win } = studied.result;
  const spent = goo * GOO_VALUE + sum(shots) * POINTS_PER_RESOURCE + Object.values(champions).reduce((a, b) => a + b, 0) * CHAMPION_HEALTH_VALUE;
  return {
    ...studied, needs, goo, shots, room: biggestFling({ events: studied.plan.events }, LEVELS),
    score: sum(loot) * (1 + POINTS_PER_RESOURCE) + win * 5_000_000 - spent,
  };
};

/** The best of each champion and an even spread of the rest: enough for every kind of bot, and a small book. */
const BEST_PER_CHAMPION = 8;
const SPREAD = 32;

const shorten = (entries: readonly BookEntry[]): BookEntry[] => {
  const sorted = [...entries].sort((a, b) => b.score - a.score);
  const kept = new Set<BookEntry>();
  const perChampion = new Map<string, number>();
  for (const entry of sorted) {
    const champions = entry.needs.champions.filter((type) => type !== KRALLEN_TYPE).join();
    const have = perChampion.get(champions) ?? 0;
    if (have >= BEST_PER_CHAMPION) continue;
    perChampion.set(champions, have + 1);
    kept.add(entry);
  }
  for (let i = 0; i < SPREAD; i++) {
    const entry = sorted[Math.floor((i / SPREAD) * sorted.length)];
    if (entry) kept.add(entry);
  }
  return sorted.filter((entry) => kept.has(entry));
};

let book: ReadonlyMap<BotTarget, readonly BookEntry[]> = new Map();

/** Attacks that do little are left out: nobody keeps a plan that fails. */
const WORTH_KEEPING = 30;
/** Nobody has a cheap army for a full main yard, so theirs are kept from less damage on. */
const WORTH_KEEPING_MAIN = 10;

export const setBotBook = (studied: readonly StudiedAttack[]): void => {
  const targets = new Map<BotTarget, BookEntry[]>();
  for (const attack of studied) {
    if (attack.result.damage < (attack.target === "main" ? WORTH_KEEPING_MAIN : WORTH_KEEPING)) continue;
    const entries = targets.get(attack.target);
    if (entries) entries.push(entryFor(attack));
    else targets.set(attack.target, [entryFor(attack)]);
  }
  book = new Map([...targets].map(([target, entries]) => [target, shorten(entries)]));
};

/** How many attacks the book holds, for the log and the dashboard. */
export const botBookSize = (): number => [...book.values()].reduce((total, entries) => total + entries.length, 0);

/** Every attack studied for a yard, the best first. Falls back to a few plain armies nobody has to copy. */
export const attacksFor = (target: BotTarget): readonly BookEntry[] => book.get(target) ?? plainAttacks(target);

// Without a book

interface PlainArmy {
  readonly troops: readonly (readonly [id: string, count: number])[];
  readonly champion: boolean;
}

/** The bots' armies from before the book: they work on most yards, at a high price. */
const PLAIN_ARMIES: readonly PlainArmy[] = [
  { troops: [["C12", 7]], champion: false },
  { troops: [["C12", 7]], champion: true },
  { troops: [["C12", 7], ["C5", 5], ["C11", 6]], champion: true },
  { troops: [["C12", 6], ["C14", 8], ["C16", 3]], champion: true },
  { troops: [["C12", 7], ["C6", 10], ["C10", 10]], champion: true },
];
const SECOND = ticks(1);
const plain = new Map<BotTarget, readonly BookEntry[]>();

const plainAttacks = (target: BotTarget): readonly BookEntry[] => {
  const known = plain.get(target);
  if (known) return known;
  const yard = practiceTarget(target);
  // One set of spots for all of them, with room for the biggest drop.
  const biggest = [...PLAIN_ARMIES.flatMap(({ troops }) => troops.map(([id, count]) => ({ monsters: { [id]: count } }))), { monsters: {}, champion: { t: 1, l: 1 } }]
    .sort((a, b) => flingZoneSize(b, LEVELS) - flingZoneSize(a, LEVELS))[0]!;
  const spots = yard ? practiceDropPoints(yard.buildingdata as BuildingDataMap, biggest, LEVELS, {}, yard.kind) : [];
  const entries = !yard ? [] : PLAIN_ARMIES.flatMap(({ troops, champion }, index) =>
    // A bot without a book uses whichever regular champion it has.
    (champion ? [1, 2, 3, 4, 7] : [0]).flatMap((type) => {
      const events: AttackPlan["events"][number][] = troops.flatMap(([id, count], step) => {
        const spot = spots[(index + step) % spots.length];
        return spot ? [{ kind: "fling" as const, t: step * 14 * SECOND, r: 0, monsters: { [id]: count }, ...spot }] : [];
      });
      if (type && championByType(type)) {
        const spot = spots[index % spots.length];
        if (spot) events.push({ kind: "fling", t: 35 * SECOND, r: 0, monsters: {}, champion: { t: type, l: 1 }, ...spot });
      }
      const stock = yard.resources as Stock;
      const damage = target === "main" ? 20 : 95;
      const share = target === "main" ? 0.02 : yard.kind === "wild" ? 0.25 : 0.028;
      const loot = Object.fromEntries(RESOURCE_KEYS.map((key) => [key, Math.round(stock[key] * share)])) as unknown as Stock;
      return [entryFor({
        target, plan: { v: 1, tick: 0, events: events.sort((a, b) => a.t - b.t) },
        result: { damage, win: target === "main" ? 0 : 0.8, loot, champions: type ? { [type]: 0.3 } : {} },
      })];
    })).sort((a, b) => b.score - a.score);
  plain.set(target, entries);
  return entries;
};
