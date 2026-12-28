import { isRunning, type ClockYard } from "./types.js";

/** An outpost's one worker: free, or busy until `finishAt` (null when damage holds its job up with no end). */
export type WorkerState = { busy: false } | { busy: true; finishAt: number | null };

/**
 * The worker of a yard already read with `yardAsOf`. A job waiting for a
 * running repair ends its time left after the repair does. A Starter Kit's
 * building builds itself and holds no worker.
 */
export const workerAsOf = (yard: ClockYard): WorkerState => {
  let busy = false;
  let paused = false;
  let finishAt = 0;
  for (const building of Object.values(yard.buildings)) {
    const job = building?.job;
    if (!job || (job.k === "build" && Number(building.prefab) > 0)) continue;
    busy = true;
    if (isRunning(job)) finishAt = Math.max(finishAt, job.e);
    else if (building.repair) finishAt = Math.max(finishAt, building.repair.e + job.left);
    else paused = true;
  }
  return busy ? { busy, finishAt: paused ? null : finishAt } : { busy };
};
