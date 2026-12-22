import { BUILD_CATALOGUE, BuildCategory } from "@/game/yard/buildCatalogue";
import { TOWN_HALL_TYPE, type YardBuilding } from "@/game/yard/yardModel";
import { HARVESTER_TYPES } from "@/game/yard/harvest";
import { HOUSING_TYPE } from "@/game/monsters/housing";
import { LOCKER_TYPE, lockerRows, type LockerContext } from "@/game/monsters/lockerModel";
import { isBatchType, upgradeOffer, type PanelContext } from "@/ui/yard/buildingActions";

/**
 * The one building most worth upgrading now, for the login tip.
 *
 * Only a building whose Upgrade button could be pressed this moment counts:
 * whole, not on a job, paid for by what the stores hold, its Town Hall need
 * met, a worker free. Of those, the first group with one wins:
 *
 * 1. the Town Hall: it opens the most;
 * 2. the Monster Locker, once it has nothing left to unlock at its level;
 * 3. a Storage Silo, while a store is at least 80% full (Flash's own rule);
 * 4. Monster Housing: room for a bigger army;
 * 5. a tower;
 * 6. a resource building.
 *
 * Inside a group the lowest level goes first (the weakest gains the most),
 * then the cheapest. Left out: walls and traps (upgraded in batches), the Map
 * Room (its upgrade changes maps), Inferno buildings (another purse), and
 * hatcheries, academies and the lab, whose work an upgrade stops.
 */

export type WorthContext = PanelContext & LockerContext;

export interface WorthUpgrading {
  readonly building: YardBuilding;
  readonly from: number;
  readonly to: number;
}

const SILO_TYPE = 6;
/** Flash's "storageupgrade" tip: a store this full wants a bigger silo. */
export const FULL_STORE = 0.8;

const TOWERS: ReadonlySet<number> = new Set(
  (BUILD_CATALOGUE.find((one) => one.id === BuildCategory.DEFENSIVE)?.types ?? []).filter((type) => !isBatchType(type)),
);

const storeFull = ({ resources, caps }: WorthContext): boolean =>
  (["r1", "r2", "r3", "r4"] as const).some((key) => {
    const cap = caps?.[key] ?? 0;
    return cap > 0 && Number(resources[key] ?? 0) >= FULL_STORE * cap;
  });

const lockerSpent = (context: WorthContext): boolean => {
  const states = lockerRows(context).map((row) => row.state.kind);
  return states.includes("locked") && !states.includes("available") && !states.includes("unlocking");
};

/** The building's group, 0 first; null for one the prompt never proposes. */
const groupOf = (type: number, full: boolean, spent: boolean): number | null => {
  if (type === TOWN_HALL_TYPE) return 0;
  if (type === LOCKER_TYPE) return spent ? 1 : null;
  if (type === SILO_TYPE) return full ? 2 : null;
  if (type === HOUSING_TYPE) return 3;
  if (TOWERS.has(type)) return 4;
  if (HARVESTER_TYPES.has(type)) return 5;
  return null;
};

export const worthUpgrading = (context: WorthContext): WorthUpgrading | null => {
  if (context.yard.foreign) return null;
  const full = storeFull(context);
  const spent = lockerSpent(context);
  const found = context.yard.buildings.flatMap((building) => {
    const group = building.level >= 1 ? groupOf(building.type, full, spent) : null;
    if (group === null) return [];
    const offer = upgradeOffer(building, context);
    if (!offer || offer.gate !== null || offer.inferno) return [];
    const { r1, r2, r3, r4 } = offer.cost;
    return [{ building, from: offer.from, to: offer.to, rank: [group, offer.from, r1 + r2 + r3 + r4, building.id] }];
  });
  found.sort((a, b) => {
    const at = a.rank.findIndex((value, i) => value !== b.rank[i]);
    return at < 0 ? 0 : (a.rank[at] ?? 0) - (b.rank[at] ?? 0);
  });
  const best = found[0];
  return best ? { building: best.building, from: best.from, to: best.to } : null;
};
