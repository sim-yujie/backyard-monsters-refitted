import type { EntityManager } from "@mikro-orm/postgresql";

import { eventsForcedOn } from "../../../config/GameConfig.js";
import type { EventDefinition } from "../../../game-data/events/events.js";
import { WINNER_PLACES, winnerTitleOfRun } from "../../../game-data/winnerTitles.js";
import { logger } from "../../../utils/logger.js";
import { heldSchedule } from "../../events/eventSchedule/scheduleCache.js";
import { liveEvents } from "../../events/liveEvents.js";
import { claimsUntil, eventWindow } from "../../events/schedule.js";
import { readPlaces, type RankedRun } from "./standings.js";
import { recordWinners, settledRunIds } from "./winnerStore.js";

/**
 * Settles the winner titles (`game-data/winnerTitles.ts`): each run of an
 * event on its own, once, when nothing can change its scores any more
 * ({@link settlesAt}).
 *
 * It rides the events schedule's own refresh, once a minute on every server
 * (`eventSchedule/scheduleCache.ts` `startScheduleRefresh`). The schedule
 * lists every run since the first, so the first refresh after the release
 * settles all the events that ended before it, by the same code; a server
 * that was down when an event ended catches up when it starts.
 *
 * COST: the settled runs' ids are read once when the server starts. After
 * that a minute with nothing to settle is a look through the schedule in
 * memory and no query. No player's request ever settles anything.
 */

/**
 * A fight begun before the end still counts when it lands: at once, or, for a
 * wave left half-way, when its player comes back to their yard. A day covers
 * nearly all of them; later ones still pay their prizes but win no place.
 */
export const LAST_FIGHTS_SECONDS = 24 * 60 * 60;
/** Frostmaw's fights land within minutes, and his next run wipes the throne clears, so he does not wait a day. */
export const LAST_THRONE_FIGHTS_SECONDS = 60 * 60;

export interface DueRun extends RankedRun {
  readonly settlesAt: number;
}

/** When a run's places become final: its claims closed and its last fights landed. */
const settlesAt = (event: EventDefinition, window: { startsAt: number; endsAt: number }, throne: boolean): number =>
  Math.max(claimsUntil(event, window), window.endsAt + (throne ? LAST_THRONE_FIGHTS_SECONDS : LAST_FIGHTS_SECONDS));

/** The runs with a winner title whose places are final by `now`, oldest first. Pure. */
export const dueRuns = (events: readonly EventDefinition[], now: number, forced: ReadonlySet<string> = new Set()): DueRun[] => {
  const runs = events.flatMap((event) => {
    const won = winnerTitleOfRun(event.id);
    // A run forced on for local testing starts again every day: it never ends.
    if (!won || forced.has(event.id)) return [];
    const window = eventWindow(event, now, forced);
    if (window.endsAt <= window.startsAt) return [];
    return [{ id: event.id, ...window, settlesAt: settlesAt(event, window, won.events.ranking === "throne"), superseded: false }];
  });
  return runs
    .filter((run) => now >= run.settlesAt)
    .map((run) => ({
      ...run,
      superseded: runs.some(
        (other) => other.startsAt > run.startsAt && other.startsAt <= now && winnerTitleOfRun(other.id)!.title === winnerTitleOfRun(run.id)!.title,
      ),
    }))
    .sort((a, b) => a.settlesAt - b.settlesAt);
};

/** Settles one run; true when this call did it. */
export const settleRun = async (em: EntityManager, run: RankedRun): Promise<boolean> => {
  const won = winnerTitleOfRun(run.id);
  if (!won) return false;
  const winners = await recordWinners(em, { id: run.id, titleId: won.title.id, label: won.events.label, endedAt: run.endsAt }, (tx) =>
    readPlaces(tx, run, won.events.ranking, WINNER_PLACES),
  );
  if (!winners) return false;
  logger.info("Winners of {run} settled: {places}", {
    event: "event-winners-settled",
    run: run.id,
    titleId: won.title.id,
    places: winners.map((one) => `#${one.place} ${one.userid} (${one.score}${one.proven ? "" : ", tie not proven"})`).join(", ") || "nobody",
  });
  return true;
};

/** The runs this server knows are settled; null until read. */
let known: Set<string> | null = null;

/** Forgets them (tests). */
export const forgetSettledRuns = (): void => {
  known = null;
};

/** Settles every run that is due. One that fails is logged and tried again the next minute. */
export const settleDueWinners = async (
  em: EntityManager,
  now: number,
  events: readonly EventDefinition[] = liveEvents(),
): Promise<string[]> => {
  known ??= new Set(await settledRunIds(em));
  const settled: string[] = [];
  for (const run of dueRuns(events, now, eventsForcedOn(process.env))) {
    if (known.has(run.id)) continue;
    try {
      if (await settleRun(em.fork(), run)) settled.push(run.id);
      known.add(run.id);
    } catch (error) {
      logger.error(`Winners of ${run.id} could not be settled: ${String(error)}`);
    }
  }
  return settled;
};

/**
 * The schedule refresh's hook. Only on the stored schedule: the built-in one,
 * used while the database cannot be read, may hold other dates.
 */
export const settleWinnersOnRefresh = async (em: EntityManager, now: number): Promise<void> => {
  if (heldSchedule(now).source === "stored") await settleDueWinners(em, now);
};
