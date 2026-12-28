import { costOf, type YardKind } from "../../game-data/buildingCosts.js";
import { SERVER_PROP_TYPES } from "../../game-data/buildingFootprints.js";
import type { BuildingData, BuildingDataMap, BuildingHealthData, FiredTrap } from "../../types/BuildingData.js";
import type { JsonObject } from "../../types/JsonObject.js";
import { pricingType, refundOf, type StorageCapSave } from "../base/economy/resourceBudget.js";
import {
  deriveHousingCapacity,
  HOUSING_BUNKER_BUILDING_TYPE,
  housedCounts,
  housingUsed,
} from "../monsters/transferRules.js";
import { hallName, TOWN_HALL_TYPE, yardKindOf, type ResourceAmounts } from "../yardplanner/costs.js";
import { liveFiredTraps } from "../yardplanner/firedTraps.js";
import { MAP_ROOM_TYPE, OBSERVATORY_TYPE, RADIO_TOWER_TYPE } from "./buildingJobs.js";
import { fundPurse, isSurfaceInferno, purseReport } from "./surfaceInferno.js";
import { academyLevels, isMapRoom3Monsters } from "./catchUpMonsters.js";
import { fitCredit } from "./credit.js";
import { storeDecoration, storedCount } from "./decor.js";
import { cullHousing, housingCapacity } from "./housing.js";
import { monsterRealmOf, runningUnlock, LOCKER_TYPE } from "./locker.js";
import { readHoused, readProduction } from "./production.js";
import { yardBadRequestErr, yardRefusedErr } from "./yardErrors.js";
import { siegeHold, siegeRecycleMessage } from "./siege.js";

/**
 * `POST /bm/yard/recycle`: taking a finished building off the yard
 * (`docs/design/yard-buildings.md` §5.4).
 *
 * What comes back (`BFOUNDATION.RecycleB` / `RecycleCost` / `RecycleC`,
 * `client/scripts/BFOUNDATION.as:2549-2666`):
 *
 * - an ordinary building: half of every level's cost paid so far, floored per
 *   resource (`refundOf`), credited under the storage cap like every other
 *   credit (T3). The cap is the one the yard has without the building, so a
 *   Storage Silo's own refund can meet a smaller cap;
 * - a decoration: nothing, and one more of its type in storage,
 *   `researchdata["b<type>"]` (`InventoryManager.buildingStorageAdd`,
 *   `client/scripts/com/monsters/inventory/InventoryManager.as:13-21`); the
 *   two Wild Monster totems also keep their level in `"bl<type>"`;
 * - a used trap: nothing ({@link recycleUsedTrap});
 * - a taunt or gift sign: nothing (`Recycle` → `RecycleC`, `:2521-2524`).
 *   No building type in the Map Room 2 props table is `rewarded`
 *   (`client/scripts/YARD_PROPS.as:7156` is the only mention, `false`), so the
 *   original's "reward buildings refund nothing" branch (`:2636-2638`) has
 *   nothing to act on.
 *
 * Refused, each with its own `reason` (409), in this order:
 *
 * - `isTownHall`: the Town Hall;
 * - `mapRoom`: the Map Room, whose level is the map version (D16) — recycling
 *   it in the original left Map Room 2 (`client/scripts/BUILDING11.as:190-212`);
 * - `observatory`: the Observatory (150), the pass into an alliance;
 * - `radioTower`: the Radio Tower (113; owner, 28 Dec 2026): its own switch turns the alerts off;
 * - `trojanHorse`: the Trojan Horse (building 27), or beta 13's Christmas present — the server places it and
 *   takes it away once it is sprung (`docs/design/trojan-horse.md` §7, #324);
 * - `busy`: a build, upgrade or fortify running (a build is cancelled, not
 *   recycled: WP3.3's `build/cancel`);
 * - `championInCage`: a Champion Cage with a champion in it (`CHAMPIONCAGE.as:898-906`);
 * - `championsFrozen`: a Champion Chamber holding frozen champions (`CHAMPIONCHAMBER.as:92-101`);
 * - `researching`: a Monster Lab researching (`MONSTERLAB.as:248-257`);
 * - `training`: a Monster Academy training (`BUILDING26.as:92-101`);
 * - `hatcheryBusy`: a Hatchery with a monster in production or a queue, or a
 *   Hatchery Control Centre with a queue — the player takes the queue out
 *   first, which refunds it;
 * - `unlocking`: the Monster Locker while an unlock runs (the original cancelled
 *   the unlock as part of the recycle, `BUILDING8.as:104-119`; here the player
 *   cancels it first, which refunds it);
 * - `housingFull`: in the Inferno yard, a Housing Bunker whose housed monsters
 *   would not fit in the bunkers left (`HOUSINGBUNKER.as:69-76`).
 *
 * In the Inferno yard (`type` `inferno`, WP 1.15) the refund is priced from
 * the Inferno table and lands in the Inferno purse (the yard is seen through
 * its owner's main yard, `poolView.ts`), and the Under Hall is refused as the
 * Town Hall is.
 *
 * Recycling a Monster Housing building shrinks housing; if the army no longer
 * fits, the overflow cull runs at once (`housing.ts`, `cullHousing`) and the
 * report lists it. The original refused such a recycle outright
 * (`BUILDING15.as:45-52`); the design shows the cull before the confirmation
 * instead.
 */

/** Types with a refusal of their own. */
const CHAMPION_CAGE_TYPE = 114;
const CHAMPION_CHAMBER_TYPE = 119;
const ACADEMY_TYPE = 26;
const LAB_TYPE = 116;
const HATCHERY_TYPE = 13;
const HOUSING_TYPE = 15;
const HCC_TYPE = 16;


/** Kinds that come off the yard for nothing (`BFOUNDATION.as:2521-2524`). */
const NOTHING_BACK_KINDS: ReadonlySet<string> = new Set(["taunt", "gift"]);

/** Champion statuses (`ChampionBase.as:26-36`). */
const CHAMPION_ACTIVE = 0;
const CHAMPION_FROZEN = 1;
const CHAMPION_EGG = 3;

/** The slice of a save recycling reads. */
export interface RecycleSave extends StorageCapSave {
  buildingdata?: BuildingDataMap | null;
  buildinghealthdata?: BuildingHealthData | null;
  resources?: JsonObject | null;
  /** The Inferno purse, which a main-yard Inferno building's refund goes to. */
  iresources?: JsonObject | null;
  monsters?: JsonObject | null;
  academy?: JsonObject | null;
  lockerdata?: JsonObject | null;
  champion?: unknown;
  researchdata?: JsonObject | null;
  /** The siege weapons: a Siege Factory holding one may not be recycled. */
  siege?: JsonObject | null;
  mapversion?: number;
  /** The used traps, recycled for nothing back. */
  firedtraps?: FiredTrap[] | null;
}

/** `report` of `POST /bm/yard/recycle`. */
export interface RecycleReport {
  id: number;
  t: number;
  /** What came back, after the storage cap. */
  refund: ResourceAmounts;
  /** What the storage cap turned away. */
  lost: ResourceAmounts;
  /** A decoration put in storage: its type and how many of it are stored now. */
  stored: { type: number; count: number } | null;
  /** Monsters removed because housing shrank, per type. */
  culled: Record<string, number>;
  /**
   * A main-yard Inferno building's (Inferno WP 6.1): the Inferno purse after
   * it, which takes the refund up to its caps (`BFOUNDATION.RecycleB`,
   * `client/scripts/BFOUNDATION.as:2556-2567`).
   */
  purse?: ReturnType<typeof purseReport>;
}

/** The champion roster as an array, whatever shape the column holds. */
const championsOf = (raw: unknown): JsonObject[] => {
  let value = raw;
  if (typeof value === "string") {
    try {
      value = JSON.parse(value);
    } catch {
      return [];
    }
  }
  return Array.isArray(value) ? (value.filter((one) => one && typeof one === "object") as JsonObject[]) : [];
};

/** The Chamber's `fz`: its frozen champions, a JSON string in the original (`CHAMPIONCHAMBER.as:313-378`). */
const frozenIn = (building: BuildingData): number => championsOf(building.fz).length;

/** A building type's `kind` in the cost table of a yard of `yard`. */
const kindOf = (type: number, yard: YardKind): string => costOf(pricingType(type), yard)?.kind ?? "";

/**
 * Whether the Inferno yard's housed monsters would still fit without Housing
 * Bunker `key`. Flash refuses that recycle outright
 * (`HOUSINGBUNKER.as:69-76`, `_blockRecycle` when the free space minus the
 * bunker's capacity is below 0); the main yard's Housing culls instead (the
 * file comment).
 */
const bunkerHousesTooMany = (save: RecycleSave, key: string): boolean => {
  const { [key]: _gone, ...rest } = save.buildingdata ?? {};
  const capacity = deriveHousingCapacity({
    buildingData: rest,
    healthData: save.buildinghealthdata,
    inferno: true,
  });
  return housingUsed(housedCounts(save.monsters), academyLevels(save.academy)) > capacity;
};

/** Throws the refusal for a building that may not be recycled now, if any. */
const refuse = (save: RecycleSave, building: BuildingData, id: number, now: number): void => {
  const type = Number(building.t);
  const yard = yardKindOf(save);
  const refused = (reason: string, message: string) => yardRefusedErr(reason, message, { id });

  if (type === TOWN_HALL_TYPE) throw refused("isTownHall", `The ${hallName(yard)} cannot be recycled.`);
  if (type === MAP_ROOM_TYPE) {
    throw refused("mapRoom", "The Map Room cannot be recycled: its level is your map.");
  }
  // The pass into an alliance (alliances phase 0): one per yard, 36 hours to build.
  if (type === OBSERVATORY_TYPE) {
    throw refused("observatory", "The Observatory cannot be recycled: it is your pass into an alliance.");
  }
  if (type === RADIO_TOWER_TYPE) {
    throw refused("radioTower", "The Radio Tower cannot be recycled. Turn its alerts off inside it.");
  }
  // The server placed it and the server takes it away once it is sprung
  // (design §7 "Save protection", issue #324).
  if (SERVER_PROP_TYPES.has(type)) throw refused("trojanHorse", "That cannot be recycled.");
  if (Boolean(building.cB) || Boolean(building.cU) || Boolean(building.cF)) {
    throw refused("busy", "Finish or cancel this building's job first.");
  }

  const champions = championsOf(save.champion);
  if (
    type === CHAMPION_CAGE_TYPE &&
    champions.some((champion) => Number(champion.status ?? CHAMPION_ACTIVE) === CHAMPION_ACTIVE)
  ) {
    throw refused("championInCage", "Your champion lives in this cage. It cannot be recycled.");
  }
  if (type === CHAMPION_CAGE_TYPE && champions.some((champion) => Number(champion.status) === CHAMPION_EGG)) {
    throw refused("eggInCage", "An egg is hatching in this cage. Cancel it first.");
  }
  if (
    type === CHAMPION_CHAMBER_TYPE &&
    (frozenIn(building) > 0 || champions.some((champion) => Number(champion.status) === CHAMPION_FROZEN))
  ) {
    throw refused("championsFrozen", "Thaw the champions in this chamber first.");
  }
  if (type === LAB_TYPE && (building.upg || Number(building.upt) > now)) {
    throw refused("researching", "The Lab is researching. Cancel the research first.");
  }
  if (type === ACADEMY_TYPE && (building.upg || academyTraining(save, now))) {
    throw refused("training", "The Academy is training. Cancel the training first.");
  }
  // The Siege Lab researching, the Siege Factory making or holding a weapon
  // (`SiegeLab.Recycle`, `SiegeFactory.Recycle`, Inferno WP 6.3).
  const siege = siegeHold(building, save.siege);
  if (siege) throw yardRefusedErr("siegeBusy", siegeRecycleMessage(siege.hold), { id, ...siege });
  if (type === HATCHERY_TYPE || type === HCC_TYPE) {
    const production = readProduction(save.monsters, type === HATCHERY_TYPE ? [id] : [], {});
    const busy =
      type === HCC_TYPE
        ? production.hcc.length > 0
        : production.hatcheries.some((hatchery) => hatchery.monster !== "" || hatchery.queue.length > 0);
    if (busy) {
      throw refused(
        "hatcheryBusy",
        type === HCC_TYPE
          ? "Take the monsters out of the queue first."
          : "Take the monsters out of this hatchery first."
      );
    }
  }
  if (type === LOCKER_TYPE && runningUnlock(save.lockerdata, monsterRealmOf(save))) {
    throw refused("unlocking", "Cancel the unlock first.");
  }
  if (yard === "inferno" && type === HOUSING_BUNKER_BUILDING_TYPE && bunkerHousesTooMany(save, String(id))) {
    throw refused("housingFull", "Your monsters would have nowhere to live. Make room for them first.");
  }
};

/**
 * Whether any monster is training, when this yard has a single academy: the
 * training entry does not say which academy holds it, and the academy's own
 * `upg` is only written by Phase 4.
 */
const academyTraining = (save: RecycleSave, now: number): boolean => {
  const academies = Object.values(save.buildingdata ?? {}).filter(
    (building) => Number(building?.t) === ACADEMY_TYPE
  );
  if (academies.length !== 1) return false;
  return Object.values(save.academy ?? {}).some(
    (entry) => Number((entry as JsonObject | null)?.time) > now
  );
};

/** The Housing Expansion running at `now` (`storedata.EXH`). */
const expansionAt = (save: RecycleSave, now: number): boolean =>
  Number((save.storedata?.EXH as JsonObject | undefined)?.e) > now;

/**
 * The cull that removing Housing building `key` would run: what housing is
 * left, and the army that fits it. Measured as the catch-up measures it
 * (every Housing still standing, health above 0).
 */
export const cullAfterRemoving = (
  save: RecycleSave,
  key: string,
  now: number
): { capacity: number; housed: Record<string, number>; culled: Record<string, number> } => {
  const { [key]: _gone, ...rest } = save.buildingdata ?? {};
  const capacity = housingCapacity(
    { buildingdata: rest, buildinghealthdata: save.buildinghealthdata },
    expansionAt(save, now),
    0
  );
  const { housed, culled } = cullHousing(readHoused(save.monsters), capacity, academyLevels(save.academy));
  return { capacity, housed, culled };
};

/** What a recycle writes on the save. */
interface RecycleSlices {
  buildingdata: BuildingDataMap;
  buildinghealthdata: BuildingHealthData;
  firedtraps?: FiredTrap[];
  researchdata?: JsonObject;
  monsters?: JsonObject;
  iresources?: JsonObject;
}

/**
 * Recycles a used trap: nothing back (owner, 22 Dec 2026). With the usual half,
 * recycling it and building a new one would cost half of arming it.
 */
const recycleUsedTrap = (save: RecycleSave, id: number) => {
  const used = liveFiredTraps(save);
  const { t } = used.find((trap) => trap.id === id)!;
  const fit = fitCredit(save, {});
  const report: RecycleReport = { id, t, refund: fit.credited, lost: fit.overflow, stored: null, culled: {} };
  const slices: RecycleSlices = {
    buildingdata: save.buildingdata ?? {},
    buildinghealthdata: save.buildinghealthdata ?? {},
    firedtraps: used.filter((trap) => trap.id !== id),
  };
  return { report, slices, credit: undefined };
};

/**
 * Recycles one building.
 *
 * @param save - The caught-up main yard (read only).
 * @param id - The building.
 * @param now - The request's moment.
 * @throws 400 `badRequest` for an id not in the yard; the 409s listed above.
 */
export const planRecycle = (save: RecycleSave, id: number, now: number) => {
  const key = String(id);
  const building = save.buildingdata?.[key];
  if (!building && liveFiredTraps(save).some((trap) => trap.id === id)) return recycleUsedTrap(save, id);
  if (!building) throw yardBadRequestErr("That building is not in your yard.", { id });
  refuse(save, building, id, now);

  const type = Number(building.t);
  const yard = yardKindOf(save);
  const kind = kindOf(type, yard);

  const { [key]: _gone, ...buildingdata } = save.buildingdata ?? {};
  const buildinghealthdata: BuildingHealthData = { ...(save.buildinghealthdata ?? {}) };
  delete buildinghealthdata[key];

  let stored: RecycleReport["stored"] = null;
  let researchdata: JsonObject | undefined;
  if (kind === "decoration") {
    researchdata = storeDecoration(save.researchdata, building);
    stored = { type, count: storedCount(researchdata, type) };
  }

  const owed = kind === "decoration" || NOTHING_BACK_KINDS.has(kind) ? undefined : refundOf(building, yard);
  // The cap the credit meets is the one without this building (the wrapper
  // applies the slices first), so work the report out against that yard.
  const fit = fitCredit({ ...save, buildingdata }, owed ?? {});

  let monsters: JsonObject | undefined;
  let culled: Record<string, number> = {};
  if (type === HOUSING_TYPE && save.mapversion !== 3 && !isMapRoom3Monsters(save.monsters)) {
    const cull = cullAfterRemoving(save, key, now);
    culled = cull.culled;
    if (Object.keys(culled).length > 0) {
      monsters = { ...(save.monsters ?? {}), housed: cull.housed, space: cull.capacity };
    }
  }

  const slices: RecycleSlices = {
    buildingdata,
    buildinghealthdata,
    ...(researchdata && { researchdata }),
    ...(monsters && { monsters }),
  };
  // A main-yard Inferno building's refund goes to the Inferno purse, up to its caps.
  const purse = owed && isSurfaceInferno(save, type) ? fundPurse(save.iresources, owed) : null;
  const report: RecycleReport = purse
    ? {
        id,
        t: type,
        refund: purse.credited,
        lost: {
          r1: (owed?.r1 ?? 0) - purse.credited.r1,
          r2: (owed?.r2 ?? 0) - purse.credited.r2,
          r3: (owed?.r3 ?? 0) - purse.credited.r3,
          r4: (owed?.r4 ?? 0) - purse.credited.r4,
        },
        stored,
        culled,
        purse: purseReport(purse.iresources),
      }
    : { id, t: type, refund: fit.credited, lost: fit.overflow, stored, culled };
  return {
    report,
    slices: { ...slices, ...(purse && { iresources: purse.iresources }) },
    ...(owed && !purse && { credit: owed }),
  };
};
