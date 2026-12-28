import { yardClockConfig } from "../../config/YardClockConfig.js";
import { settleDueOutposts } from "../../controllers/yard/yardAction.js";
import type { User } from "../../database/models/user.model.js";
import { postgres } from "../../server.js";
import { getCurrentDateTime } from "../../utils/getCurrentDateTime.js";
import { logger } from "../../utils/logger.js";
import { cellCoordsFromBaseId } from "../maproom/v2/rangeCheck.js";
import type { CompletedJob } from "./catchUp.js";

/** One job as the main yard's notice takes it, in the load's `completed` list. */
export interface OutpostJob {
  kind: CompletedJob["kind"];
  id: string;
  t: number | null;
  at: number;
  /** As the catch-up says it, and `outpost`, the cell it was on. */
  detail: Record<string, unknown>;
}

/** An outpost with more different jobs of a kind than this is told as a number. */
const NAMED = 3;

/**
 * One outpost's jobs as the notice tells them. The same thing several times
 * is one job with its `count`, and an outpost where much was built (a Starter
 * Kit is over 150 buildings) is only "165 buildings": a notice of many outposts stays
 * short to read and to store.
 */
export const outpostJobs = (baseid: string, completed: readonly CompletedJob[]): OutpostJob[] => {
  const cell = cellCoordsFromBaseId(baseid);
  const outpost = cell && { outpost: [cell.x, cell.y] };
  const kinds = new Map<string, Map<string, OutpostJob & { count: number }>>();
  for (const job of completed) {
    const { level, fort, rune } = job.detail as { level?: number; fort?: number; rune?: number };
    // Hatched and lost monsters come counted, one entry a type; anything without a building is its own.
    const same = job.kind === "hatch" || job.t === null ? `${job.id}` : JSON.stringify([job.t, level, fort, rune]);
    const jobs = kinds.get(job.kind) ?? new Map<string, OutpostJob & { count: number }>();
    kinds.set(job.kind, jobs);
    const told = jobs.get(same);
    if (told) {
      told.count++;
      told.at = job.at;
    } else jobs.set(same, { kind: job.kind, id: String(job.id), t: job.t, at: job.at, detail: { ...job.detail, ...outpost }, count: 1 });
  }
  return [...kinds].flatMap(([kind, jobs]) => {
    const told = [...jobs.values()];
    const buildings = told.every((job) => job.t !== null);
    if (buildings && told.length > NAMED) {
      const count = told.reduce((sum, job) => sum + job.count, 0);
      const at = Math.max(...told.map((job) => job.at));
      return [{ kind: kind as CompletedJob["kind"], id: `${count} buildings`, t: null, at, detail: { count, ...outpost } }];
    }
    return told.map(({ count, ...job }) => (count > 1 ? { ...job, detail: { ...job.detail, count } } : job));
  });
};

/**
 * What finished on the player's outposts since anyone opened them, for the
 * main yard's one "While you were away" (step 6 of
 * `docs/design/yard-clock.md`). Each job says which outpost it was on
 * (`detail.outpost`), and its building's id is text: ids are per yard, and a
 * page would otherwise point at the main yard's building of that number.
 *
 * Never fails the load: what could not be finished now is when the outpost is
 * opened, as without this.
 */
export const finishedOnOutposts = async (user: User): Promise<OutpostJob[]> => {
  if (!yardClockConfig.away || !yardClockConfig.store) return [];
  try {
    const settled = await settleDueOutposts(postgres.em, user, getCurrentDateTime());
    const moved = settled.filter((outpost) => outpost.flingerMoved).map((outpost) => outpost.baseid);
    if (moved.length > 0) {
      // Imported on use, as `baseLoad.ts` does and says why.
      const { invalidateSight } = await import("../maproom/sight/sightService.js");
      await invalidateSight(user, { yards: moved });
    }
    return settled.flatMap(({ baseid, completed }) => outpostJobs(baseid, completed));
  } catch (err) {
    logger.warn(`Outposts of ${user.userid} not finished on their main yard's load: ${err}`);
    return [];
  }
};
