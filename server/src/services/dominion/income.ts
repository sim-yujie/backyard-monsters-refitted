import { LandFeature, landFeatureOf, maxHp } from "../../game-rules/combat/index.js";
import { AUTOBANK_TICK, OUTPOST_INCOME_WINDOW, autobankTicks } from "../../game-rules/maproom/autobank.js";
import type { BuildingData } from "../../types/BuildingData.js";
import { canProduce, harvesterRates, isHarvester, runHarvester } from "../base/economy/production.js";
import { noAmounts, RESOURCE_KEYS, type ResourceKey } from "../base/economy/resourceBudget.js";
import { incomeHeight, outpostIncome, outpostTimeline } from "../maproom/v2/autobank.js";
import { counting, harvesterHealth } from "../yard/catchUpHarvesters.js";
import { damageOf, type RepairSave } from "../yard/repair.js";
import { levelOf } from "../yardplanner/costs.js";
import type { Stock } from "./practiceTypes.js";

type YardIncomeSource = Pick<RepairSave, "buildingdata" | "buildinghealthdata">;

export interface EventIncomeSources {
  /** Snapshots at the start of the interval, before catchUpRepairs. */
  main: YardIncomeSource;
  outposts: readonly (YardIncomeSource & { height: number; land?: number | "forest" | "rocks" | "marsh" })[];
}

type Cycles = Record<number, number>;

const terrainOf = (terrain: EventIncomeSources["outposts"][number]["land"]) => {
  if (terrain === "forest") return LandFeature.FOREST;
  if (terrain === "rocks") return LandFeature.ROCKS;
  if (terrain === "marsh") return LandFeature.MARSH;
  return landFeatureOf(terrain);
};

/**
 * A main harvester pays whole cycles, including while its health changes.
 * Keep its countdown between requests, without filling a manual collection
 * buffer. A stopped harvester starts a fresh cycle once it can work again.
 */
const mainHarvester = (
  yard: YardIncomeSource,
  key: string,
  building: BuildingData,
  from: number,
  now: number,
  countdown: number | undefined,
) => {
  const type = Number(building.t);
  const level = levelOf(building);
  const max = maxHp(type, level);
  const health = harvesterHealth(yard, key, building);
  const damage = damageOf(yard, key, building);
  const start = Math.max(from, now - OUTPOST_INCOME_WINDOW);
  let remaining = start === from ? countdown : undefined;
  let produced = 0;
  let at = start;

  if (damage?.repairing) {
    const readyAt = from + Math.max(0, Math.ceil((damage.max / 2 - damage.health) / damage.rate));
    const repairedAt = from + Math.ceil((damage.max - damage.health) / damage.rate);
    if (start < readyAt) {
      remaining = undefined;
      at = readyAt;
    }
    // Recompute a damaged harvester's cycle length when each cycle starts.
    // Only repairs can take this path, and they finish within an hour.
    while (at < now && at < repairedAt) {
      const rate = harvesterRates(type, level, damage.health + (at - from) * damage.rate, max)!;
      remaining ??= rate.cycle;
      const steps = Math.min(remaining, now - at, repairedAt - at);
      at += steps;
      remaining -= steps;
      if (remaining === 0) {
        produced += rate.produce;
        remaining = undefined;
      }
    }
    if (at > now || now < repairedAt) return { produced, remaining };
  } else if (!canProduce(health, max)) {
    return { produced: 0, remaining: undefined };
  }
  const rate = harvesterRates(type, level, damage?.repairing ? undefined : health, max)!;
  const buffer = runHarvester(
    { stored: produced, countdown: remaining ?? null },
    { ...rate, capacity: Infinity },
    now - at,
  );
  return { produced: buffer.stored, remaining: buffer.countdown ?? undefined };
};

const HOUR = 3600;

/**
 * What the yards make in an hour as they stand at `now`, before the event
 * multiplier: for the resource bar, never for paying. A harvester being built
 * or too damaged makes nothing.
 */
export const eventHourlyIncome = (sources: EventIncomeSources): Stock => {
  const hour = noAmounts();
  for (const [key, building] of Object.entries(sources.main.buildingdata ?? {})) {
    if (!isHarvester(building.t) || counting(building)) continue;
    const type = Number(building.t);
    const level = levelOf(building);
    const max = maxHp(type, level);
    const health = harvesterHealth(sources.main, key, building);
    if (!canProduce(health, max)) continue;
    const rate = harvesterRates(type, level, health, max)!;
    hour[`r${type}` as ResourceKey] += rate.produce * HOUR / rate.cycle;
  }
  for (const post of sources.outposts) {
    const rate = outpostIncome(post, incomeHeight(post.height), terrainOf(post.land));
    for (const key of RESOURCE_KEYS) hour[key] += rate[key] * HOUR / AUTOBANK_TICK;
  }
  return hour;
};

/** Base production owed by source, before the event multiplier and stockpile cap. */
export const eventIncome = (
  sources: EventIncomeSources,
  cycles: Readonly<Cycles>,
  from: number,
  incomeAt: number,
  now: number,
) => {
  const main = noAmounts();
  const outpost = noAmounts();
  const nextCycles: Cycles = {};
  for (const [key, building] of Object.entries(sources.main.buildingdata ?? {})) {
    if (!isHarvester(building.t) || counting(building)) continue;
    const { produced, remaining } = mainHarvester(sources.main, key, building, from, now, cycles[building.id]);
    main[`r${building.t}` as ResourceKey] += produced;
    if (remaining !== undefined) nextCycles[building.id] = remaining;
  }

  const { t, ticks } = autobankTicks(noAmounts(), incomeAt, now);
  const first = t - ticks * AUTOBANK_TICK;
  if (ticks > 0) {
    for (const post of sources.outposts) {
      const { rate, changes } = outpostTimeline(
        { buildingdata: post.buildingdata, buildinghealthdata: post.buildinghealthdata, savetime: from },
        incomeHeight(post.height), terrainOf(post.land), now,
      );
      const earned: Stock = { ...rate };
      for (const key of RESOURCE_KEYS) earned[key] *= ticks;
      for (const { at, delta } of changes) {
        const earlier = Math.min(ticks, Math.max(0, Math.floor((at - first) / AUTOBANK_TICK)));
        for (const key of RESOURCE_KEYS) earned[key] -= earlier * delta[key];
      }
      for (const key of RESOURCE_KEYS) outpost[key] += earned[key];
    }
  }
  return { main, outpost, cycles: nextCycles, incomeAt: t };
};
