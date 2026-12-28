import { yardKindOf } from "../yardplanner/costs.js";
import { settleJobs, pointsFor, type BuildingJob, type CatchUpBuildingsSave, type StoreItemJob } from "./catchUpBuildings.js";
import type { RepairJob } from "./catchUpRepairs.js";
import { yardAsOf } from "./clock/asOf.js";
import { fullHealth, healthAt } from "./clock/health.js";
import { fromLegacy, toLegacy } from "./clock/legacy.js";
import type { ClockEvent } from "./clock/types.js";

/**
 * The catch-up's repairs and buildings steps on the yard clock
 * (`YARD_CLOCK_STORE`, step 4 of `docs/design/yard-clock.md`): the yard as of
 * `now` in one reading, and what ended told and paid as `catchUpRepairs` and
 * `catchUpBuildings` tell and pay it.
 *
 * It works on the old fields, which a request that changes a yard holds and
 * its rules read and write; `Save.syncYardClock` stores the clock of what they
 * leave in the same write.
 *
 * @param save - The yard, mutated in place; `savetime` is left alone.
 * @param from - The second the old fields count from.
 */
export const catchUpOnClock = (
  save: CatchUpBuildingsSave,
  from: number,
  now: number
): (RepairJob | BuildingJob | StoreItemJob)[] => {
  if (!save.buildingdata) return settleJobs(save, [], now);
  const { type, buildingdata, buildinghealthdata } = save;
  const clock = fromLegacy({ type, buildingdata, buildinghealthdata, savetime: from }, now);
  const { events } = yardAsOf(clock, now);
  const kind = yardKindOf(save);
  const byId = new Map(Object.entries(clock.buildings).map(([key, one]) => [Number(one?.id ?? key), one]));

  const repairs: RepairJob[] = [];
  const jobs: BuildingJob[] = [];
  for (const event of events) {
    if (event.kind === "repair") {
      const building = byId.get(event.id)!;
      const { id, t, at } = event;
      const max = fullHealth(type, building);
      repairs.push({ kind: "repair", id, t, at, detail: { from: healthAt(type, building, from) ?? max, max } });
    } else jobs.push(jobOf(event, event.kind, kind));
  }

  const after = toLegacy(clock, now);
  save.buildingdata = after.buildingdata;
  if (buildinghealthdata || Object.keys(after.buildinghealthdata).length > 0) save.buildinghealthdata = after.buildinghealthdata;
  return [...repairs, ...jobs, ...settleJobs(save, jobs, now)];
};

const jobOf = (event: ClockEvent, kind: BuildingJob["kind"], yard: ReturnType<typeof yardKindOf>): BuildingJob => {
  const { id, t, at, from, level } = event;
  const fort = event.fort ?? 0;
  return {
    kind,
    id,
    t,
    at,
    detail: {
      from,
      level,
      ...(kind === "fortify" && { fort }),
      ...(kind === "fortify" && yard === "inferno" && { rune: fort }),
      points: pointsFor(kind, t, from, yard, fort),
    },
  };
};
