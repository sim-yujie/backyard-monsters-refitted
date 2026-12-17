import type { EntityManager } from "@mikro-orm/core";
import type { EntityManager as SqlEntityManager } from "@mikro-orm/postgresql";
import type { JsonObject } from "../../types/JsonObject.js";
import type { Save } from "../../database/models/save.model.js";
import type { BuildingDataMap } from "../../types/BuildingData.js";
import { HCC_MAX_LEVEL, HCC_TYPE, hccLevel, hccStillBuilding, numberOf, type HatcherySave } from "./hatchery.js";
import { caughtUpCopy, plainCopy } from "./hccPeek.js";
import { yardRefusedErr } from "./yardErrors.js";

/**
 * The main yard's level 3 HCC's yard list (beta 9, `POST
 * /bm/yard/hatchery/outposts`): each of the player's outposts, whether it has
 * an HCC of its own (only those are run from home, owner 21 Nov) and how many
 * monsters its queue and its hatcheries hold, as the outpost was last saved
 * (its catch-up runs when it is opened).
 *
 * Except for an outpost whose HCC still had a build countdown when it was
 * saved (patch 10.1): the countdown only moves when the row is caught up, so
 * an HCC finished while the player was away read "No HCC" until they went
 * there. Such a row is caught up on a copy in memory ({@link caughtUpCopy},
 * the HCC look's own) and listed from the copy, its level and its queue.
 * Nothing is written and nothing locked: the row itself is still caught up
 * and written when it is first opened or acted on.
 */

/** One outpost on the list. */
export interface HccOutpost {
  baseid: string;
  /** Its HCC's level, 0 without a finished one. */
  hcc: number;
  /** Monsters waiting in its HCC's queue plus those in its hatcheries, as last saved (caught up for an HCC that was building). */
  queued: number;
}

/** `report` of `POST /bm/yard/hatchery/outposts`. */
export interface HccOutpostsReport {
  yards: HccOutpost[];
}

/** Monsters a `monsters` blob holds in queues and hatcheries. */
const queuedIn = (monsters: JsonObject | null | undefined): number => {
  const stacks = (raw: unknown): number =>
    Array.isArray(raw) ? raw.reduce((sum: number, stack) => sum + (Array.isArray(stack) ? Math.max(0, numberOf(stack[1])) : 0), 0) : 0;
  let total = stacks(monsters?.hcc);
  const h: unknown[] = Array.isArray(monsters?.h) ? monsters.h : [];
  for (const entry of h) {
    if (!Array.isArray(entry)) continue;
    if (typeof entry[0] === "string" && entry[0] !== "") total += 1;
    total += stacks(entry[2]);
  }
  return Math.floor(total);
};

/**
 * The list, in the main yard's `outposts` order. `409 hccLevel` unless the
 * main yard's HCC is at level 3.
 */
export const planHccOutposts = (
  main: HatcherySave & { outposts?: [number, number, string][] | null },
  rows: readonly (HatcherySave & { baseid?: string | number | bigint })[]
): HccOutpostsReport => {
  const have = hccLevel(main);
  if (have < HCC_MAX_LEVEL) {
    throw yardRefusedErr(
      "hccLevel",
      "Upgrade your Hatchery Control Centre to level 3 to run your outposts from home.",
      { need: HCC_MAX_LEVEL, have }
    );
  }
  const byId = new Map(rows.map((row) => [String(row.baseid), row]));
  const yards: HccOutpost[] = [];
  for (const [, , id] of main.outposts ?? []) {
    const row = byId.get(String(id));
    if (!row) continue;
    yards.push({ baseid: String(id), hcc: hccLevel(row), queued: queuedIn(row.monsters) });
  }
  return { yards };
};

/** An outpost as the list reads it ({@link hccListRows}): its HCC entries and its queues, nothing else. */
export interface HccListRow {
  baseid: string;
  worldid: string | null;
  buildingdata: BuildingDataMap | null;
  monsters: JsonObject | null;
}

/**
 * The list's read, cut down in Postgres (17 Dec 2026, database-read audit):
 * of each outpost's `buildingdata` only the HCC entries, of its `monsters`
 * only `hcc` and `h`, the two things {@link planHccOutposts} and
 * {@link hccBuildingIds} read. A player with 1,163 outposts read ~8 MB of
 * whole rows here, inside the yard action's transaction and its flush.
 *
 * The SQL test on `t` is loose (any `t` whose text holds "16"); the exact
 * test stays `hccLevel`'s, in JavaScript. A `buildingdata` that is not an
 * object comes back whole, as before. Plain rows, never entities: nothing
 * enters the identity map and the request's flush never diffs them.
 */
export const HCC_LIST_SQL = `
  SELECT s.baseid, s.worldid,
         CASE WHEN jsonb_typeof(s.buildingdata) = 'object'
              THEN COALESCE((SELECT jsonb_object_agg(b.key, b.value) FROM jsonb_each(s.buildingdata) AS b
                             WHERE strpos(b.value ->> 't', ?) > 0), '{}'::jsonb)
              ELSE s.buildingdata END AS buildingdata,
         CASE WHEN s.monsters IS NULL THEN NULL
              ELSE jsonb_build_object('hcc', s.monsters -> 'hcc', 'h', s.monsters -> 'h') END AS monsters
  FROM bym.save s
  WHERE s.baseid IN (SELECT jsonb_array_elements_text(?::jsonb)) AND s.userid = ? AND s.type = 'outpost'`;

/** The player's outposts `baseids` names, as the list reads them ({@link HCC_LIST_SQL}). */
export const hccListRows = (em: EntityManager, userid: number, baseids: readonly string[]): Promise<HccListRow[]> =>
  baseids.length === 0
    ? Promise.resolve([])
    : (em as unknown as SqlEntityManager).execute<HccListRow[]>(HCC_LIST_SQL, [String(HCC_TYPE), JSON.stringify(baseids), userid]);

/** The baseids of the rows whose HCC still had a build countdown when saved: the ones the list catches up. */
export const hccBuildingIds = (rows: readonly (HatcherySave & { baseid?: string | number | bigint })[]): string[] =>
  rows.filter(hccStillBuilding).map((row) => String(row.baseid));

/**
 * `rows` with each one in `full` (whole rows of those {@link hccBuildingIds}
 * named) replaced by a copy caught up to `now` over `main`. Neither `rows`,
 * `full` nor `main` is changed.
 *
 * The copies share one copy of the main row (an 86 KB row copied once, not
 * once per outpost): what one outpost's catch-up leaves in the pool (its
 * resources, points) the next one sees, but the list reads only each
 * outpost's own HCC and queues, which the pool does not move.
 */
export const withHccsCaughtUp = <Row extends HatcherySave & { baseid?: string | number | bigint }>(
  rows: readonly Row[],
  full: readonly Save[],
  main: Save,
  now: number
): (Row | Save)[] => {
  if (full.length === 0) return [...rows];
  const byId = new Map(full.map((row) => [String(row.baseid), row]));
  const pool = plainCopy(main);
  return rows.map((row) => {
    const whole = byId.get(String(row.baseid));
    return whole && hccStillBuilding(whole) ? caughtUpCopy(whole, pool, now) : row;
  });
};
