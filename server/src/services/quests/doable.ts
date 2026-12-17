import { costOf } from "../../game-data/buildingCosts.js";
import { MAX_FOOD_BONUS } from "../../game-data/championCatalogue.js";
import { RESOURCE_BUILDINGS, type QuestKind } from "../../game-data/quests.js";
import type { BuildingData, BuildingDataMap } from "../../types/BuildingData.js";
import {
  activeChampionIndex,
  CHAMPION_CAGE_TYPE,
  entryOf,
  foodBonusOf,
  levelOf as championLevelOf,
  readChampions,
} from "../yard/champion.js";
import { levelOf, requirementsMet } from "../yardplanner/costs.js";

/**
 * Whether a daily quest can still be done before its day ends (owner,
 * Review Desk quest-feed1, 17 Dec 2026: "Only offer or swap in a quest the
 * player can still do today"). The daily pick and the free swap skip a kind
 * that cannot; every other kind, and the weekly quests, are as before.
 *
 * - **Feed your champion**: a basic champion (not Krallen) in a finished
 *   Champion Cage that is hungry before the day ends (its feed time `ft`),
 *   or one at its top level that can still take a Shiny buff (the Feed
 *   button's Shiny feed works then whether it is hungry or not). A champion
 *   frozen in the Chamber does not count: it is fed only after the player
 *   thaws it, and the cage may hold another (`yard/chamber.ts`).
 * - **Upgrade a resource building / a defensive building**: a harvester / a
 *   tower on the main yard with a next level whose requirements (the Town
 *   Hall level above all) the yard meets now. Money, workers, damage and a
 *   running job are passing, so they do not count against it.
 * - **Send a gift**: a friend who can take one from the player today
 *   ({@link QuestFactsLike.canGift}, read from the database for the swap;
 *   the day's pick reads `hasFriend`, as nobody has been sent one yet).
 * - **Attack a player**: a player's yard in the player's reach
 *   ({@link QuestFactsLike.attackable}, `facts.ts`).
 *
 * Pure.
 */

/** Harvesters and towers whose next level the yard allows now. */
export interface Upgradable {
  resource: boolean;
  defence: boolean;
}

/** What the doable check reads about the player; a field left out is not known, and does not hold a kind back. */
export interface QuestFactsLike {
  /** When the champion can next be fed (unix seconds), 0 any time. */
  feedFrom?: number;
  upgradable?: Upgradable;
  /** A friend who can still take a gift from the player today. */
  canGift?: boolean;
  /** A player's yard in the player's attack reach. */
  attackable?: boolean;
}

/** Whether building type `t` is a defensive building (a tower) for the upgrade quest. */
export const isDefensive = (t: number): boolean => costOf(t)?.kind === "tower";

/** The building of `type` in `buildingdata`, or undefined. */
const firstOfType = (buildingdata: BuildingDataMap | null | undefined, type: number): BuildingData | undefined =>
  Object.values(buildingdata ?? {}).find((building) => Number((building as BuildingData | null)?.t) === type);

/**
 * When the Feed button can next feed the player's champion: unix seconds (its
 * feed time), 0 for any time (top level, a Shiny buff left), or null when it
 * has nothing to feed (no finished cage, no basic champion in it: Krallen,
 * a frozen or a juiced champion, an egg not yet hatched).
 */
export const feedFromOf = (save: { buildingdata?: BuildingDataMap | null; champion?: unknown }): number | null => {
  const cage = firstOfType(save.buildingdata, CHAMPION_CAGE_TYPE);
  if (!cage || Number(cage.cB) > 0) return null;
  const champions = readChampions(save.champion);
  const index = activeChampionIndex(champions);
  if (index < 0) return null;
  const champion = champions[index]!;
  const entry = entryOf(champion)!;
  if (championLevelOf(champion, entry) >= entry.levels && foodBonusOf(champion) < MAX_FOOD_BONUS) return 0;
  const ft = Number(champion.ft);
  return Number.isFinite(ft) ? ft : 0;
};

/**
 * Which upgrade quests the main yard can still be given: a harvester / a tower
 * with a next level (`costs[level]`), its requirements met now. A building
 * being built counts as level 1. One being upgraded counts at its saved
 * level: the day's pick may run in the very request that started the
 * upgrade (the yard action wrapper counts its quests after the action), and
 * that upgrade is the quest done.
 */
export const upgradableOf = (buildingdata: BuildingDataMap | null | undefined): Upgradable => {
  const out: Upgradable = { resource: false, defence: false };
  for (const building of Object.values(buildingdata ?? {})) {
    const t = Number((building as BuildingData | null)?.t);
    const group = RESOURCE_BUILDINGS.includes(t) ? "resource" : isDefensive(t) ? "defence" : null;
    if (group === null || out[group]) continue;
    const row = costOf(t);
    if (!row) continue;
    const level = Number(building.cB) > 0 ? 1 : levelOf(building);
    const step = row.costs[level];
    if (!step || !requirementsMet(step[5], buildingdata)) continue;
    out[group] = true;
    if (out.resource && out.defence) break;
  }
  return out;
};

/** Whether a daily quest of `kind` can be done before `dayEnd` (unix seconds) by a player with these facts. */
export const doableToday = (kind: QuestKind, facts: QuestFactsLike, dayEnd: number): boolean => {
  switch (kind.id) {
    case "feedChampion":
      return facts.feedFrom === undefined || facts.feedFrom < dayEnd;
    case "upgradeResource":
      return facts.upgradable?.resource ?? true;
    case "upgradeDefence":
      return facts.upgradable?.defence ?? true;
    case "friendGift":
      return facts.canGift ?? true;
    case "attackPlayer":
      return facts.attackable ?? true;
    default:
      return true;
  }
};
