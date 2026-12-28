import { fullHealth } from "../services/yard/clock/health.js";
import { isRunning, type ClockYard } from "../services/yard/clock/types.js";
import type { BuildingData, BuildingDataMap, BuildingHealthData } from "../types/BuildingData.js";
import type { seeded } from "./outpostIncome.js";

/** Generated yard rows with timers in every state, for the yard clock's tests. */

export const T0 = 1_800_000_000;
const DAY = 86_400;

export type Rand = ReturnType<typeof seeded>;

/** Harvesters, towers, a wall, Housing, a Hatchery, the Control Centre, a Flinger. */
const TYPES = [1, 2, 3, 4, 5, 9, 13, 15, 16, 17, 20, 21, 22, 23, 25] as const;
export const COUNTDOWN = ["cU", "cB", "cF"] as const;

export interface Row {
  type: string;
  savetime: number;
  buildingdata: BuildingDataMap;
  buildinghealthdata: BuildingHealthData;
}

export const generate = (rand: Rand): Row => {
  const type = rand.pick(["main", "outpost", "outpost", "inferno"]);
  const buildingdata: BuildingDataMap = {};
  const buildinghealthdata: BuildingHealthData = rand.chance(0.2) ? { "999": 0 } : {};
  const count = rand.int(3, 25);
  for (let id = 1; id <= count; id++) {
    const building: BuildingData = { id, t: rand.pick(TYPES), x: 0, y: 0, X: id * 100, Y: 0 };
    if (rand.chance(0.8)) building.l = rand.int(1, 4);
    if (rand.chance(0.15)) building.fort = rand.int(1, 2);
    if (rand.chance(0.6)) {
      const field = rand.pick(COUNTDOWN);
      building[field] = rand.pick([1, 60, rand.int(2, 4_000), rand.int(4_000, 14 * DAY)]);
      if (field !== "cF" || rand.chance(0.2)) building.cL = Number(building[field]) + rand.int(0, 500);
      if (field === "cB") {
        delete building.l;
        if (rand.chance(0.5)) building.prefab = rand.int(1, 5);
      } else if (rand.chance(0.2)) building.wd = 20;
      if (rand.chance(0.2)) building.hl = [rand.int(1, 99)];
    }
    if (rand.chance(0.4)) {
      const full = fullHealth(type, building);
      const health = rand.pick([0, rand.int(0, full), rand.int(0, full), full, full + 50]);
      const where = rand.int(0, 2);
      if (where !== 0) building.hp = health;
      if (where !== 1) buildinghealthdata[String(id)] = health;
    }
    if (rand.chance(0.25)) building.rE = 1;
    buildingdata[String(id)] = building;
  }
  return { type, savetime: T0, buildingdata, buildinghealthdata };
};

/** Read times after `from`: at random, and at, just before and just after the seconds things end. */
export const moments = (rand: Rand, yard: ClockYard, from: number, count: number): number[] => {
  const ends = Object.values(yard.buildings).flatMap(({ job, repair }) => [
    ...(isRunning(job) ? [job.e] : []),
    ...(repair ? [repair.e, repair.e + (job && !isRunning(job) ? job.left : 0)] : []),
  ]);
  return Array.from({ length: count }, () =>
    ends.length > 0 && rand.chance(0.6)
      ? rand.pick(ends) + rand.int(-1, 1)
      : from + rand.pick([0, rand.int(0, 4_000), rand.int(0, 20 * DAY)])
  )
    .map((at) => Math.max(from, at))
    .sort((a, b) => a - b);
};
