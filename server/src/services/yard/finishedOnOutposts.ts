import type { EntityManager as SqlEntityManager } from "@mikro-orm/postgresql";

import { yardClockConfig } from "../../config/YardClockConfig.js";
import { settleDueOutposts } from "../../controllers/yard/yardAction.js";
import { Save } from "../../database/models/save.model.js";
import type { User } from "../../database/models/user.model.js";
import { postgres } from "../../server.js";
import { getCurrentDateTime } from "../../utils/getCurrentDateTime.js";
import { logger } from "../../utils/logger.js";
import { countAfterCommit } from "../alliance/allianceProgress.js";
import { takeOutpostNotices, type OutpostNoticeJob } from "../maproom/v2/outpostNotices.js";
import { cellCoordsFromBaseId } from "../maproom/v2/rangeCheck.js";
import { awayBatches, notifyAndCount, recordNotifications } from "../notifications/notifications.js";
import type { CompletedJob } from "./catchUp.js";
import { dueOutposts } from "./dueYards.js";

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

/** What the owner's main yard load tells them, and their unread count for the bell. */
export interface AwayNotice {
  completed: (CompletedJob | OutpostJob | OutpostNoticeJob)[];
  notifications: number | undefined;
}

/**
 * The one "While you were away" of an owner opening their main yard: what
 * finished in it (`jobs`, already paid by its catch-up), the attacks on them
 * since they last looked, and, with `YARD_CLOCK_AWAY` on, what finished on
 * their outposts since anyone opened those (step 6 of
 * `docs/design/yard-clock.md`). Each outpost's job says where it was
 * (`detail.outpost`), and its building's id is text: ids are per yard, and a
 * page would otherwise point at the main yard's building of that number.
 *
 * The outposts are paid, the attacks marked as told and the notice written in
 * one transaction, so each is told exactly once: two loads at once never both
 * tell one, and a load that fails part-way leaves it all to the next. Never
 * fails the load itself.
 */
export const tellAway = async (user: User, jobs: readonly CompletedJob[]): Promise<AwayNotice> => {
  const due = await dueNow(user);
  // Should the outposts be what fails, the attacks are still told.
  for (const ids of due.length > 0 ? [due, []] : [[]]) {
    try {
      const { completed, moved } = await countAfterCommit(() =>
        postgres.em.transactional(async (tx) => {
          const settled = ids.length > 0 ? await settleDueOutposts(tx, user, ids) : [];
          const told = settled.flatMap(({ baseid, completed: done }) => outpostJobs(baseid, done));
          const all = [...jobs, ...told, ...(await takeOutpostNotices(tx, user.userid))];
          await recordNotifications(tx, user.userid, null, "away", awayBatches(all));
          return { completed: all, moved: settled.filter((outpost) => outpost.flingerMoved).map((outpost) => outpost.baseid) };
        })
      );
      if (moved.length > 0) await sightMoved(user, moved);
      return { completed, notifications: await notifyAndCount(postgres.em, user.userid, null, "away", []) };
    } catch (err) {
      logger.warn(`Main yard load of ${user.userid}: ${ids.length} outposts and the attacks not told, left for the next: ${err}`);
      // What the failed transaction put on the main yard in memory was not kept.
      await postgres.em.findOne(Save, { basesaveid: user.save!.basesaveid }, { refresh: true });
    }
  }
  return { completed: [...jobs], notifications: await notifyAndCount(postgres.em, user.userid, null, "away", jobs) };
};

/** The outposts to finish on this load; none while switched off, or when they cannot be read. */
const dueNow = async (user: User): Promise<number[]> => {
  if (!yardClockConfig.away || !yardClockConfig.store) return [];
  try {
    return await dueOutposts(postgres.em as SqlEntityManager, user.userid, getCurrentDateTime());
  } catch (err) {
    logger.warn(`Due outposts of ${user.userid} not read: ${err}`);
    return [];
  }
};

const sightMoved = async (user: User, yards: string[]): Promise<void> => {
  try {
    // Imported on use, as `baseLoad.ts` does and says why.
    const { invalidateSight } = await import("../maproom/sight/sightService.js");
    await invalidateSight(user, { yards });
  } catch (err) {
    logger.warn(`Sight of ${user.userid} not refreshed after their outposts finished: ${err}`);
  }
};
