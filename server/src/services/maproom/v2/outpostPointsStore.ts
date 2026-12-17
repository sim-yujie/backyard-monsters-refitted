import type { EntityManager } from "@mikro-orm/postgresql";

import type { BuildingDataMap } from "../../../types/BuildingData.js";
import { OUTPOST_POINTS_RULES, storedOutpostPoints, type OutpostTally } from "./outpostPoints.js";

/**
 * The stored outpost points (patch 11.10, owner 17 Dec 2026, option A).
 *
 * Each outpost row keeps its gross points, `outpostPoints(buildingdata)`, in
 * `save.outpostpoints`, beside the rules fingerprint they were worked out
 * under (`save.outpostpointsrules`). The `Save` hook `syncOutpostPoints`
 * writes both whenever the row's `buildingdata` is flushed, so the readers
 * here add whole numbers up in SQL instead of reading and parsing every
 * outpost's layout on the server's one thread (on live the board read about
 * 120 MB of JSON per rebuild).
 *
 * A row is "missing" while its points are NULL (every outpost right after the
 * release, or a row written outside the ORM) or were worked out under other
 * rules (a release changed an outpost cost). Each reader first works the
 * missing rows it is about to sum out ({@link fillOutpostPoints}), a few
 * hundred layouts at a time, then sums. The sums are exactly
 * `tallyOutposts` over the layouts: per outpost
 * `max(0, outpostpoints - max(0, mainpointsearned))`, added up per owner.
 */

/** Layouts read and worked out per round trip while filling missing rows. */
export const FILL_BATCH = 250;

/** The rows {@link fillOutpostPoints} still has to work out: NULL, or on other rules. */
const MISSING = `(s.outpostpoints IS NULL OR s.outpostpointsrules IS DISTINCT FROM ?)`;

interface MissingRow {
  basesaveid: number | string;
  buildingdata: BuildingDataMap | string | null;
}

/**
 * Works out and stores the points of every outpost row that has none (or has
 * them under other rules), {@link FILL_BATCH} layouts per round trip, so the
 * server never parses more than about two megabytes at a time. With `userid`,
 * only that player's outposts.
 *
 * Safe beside live writes: a row is only written while it is still missing,
 * so a flush that stored fresh points (the `Save` hook) between this read and
 * this write is never overwritten with points of an older layout. Walks the
 * rows by id, so it ends even if a row cannot be written.
 *
 * @returns How many rows it wrote.
 */
export const fillOutpostPoints = async (em: EntityManager, userid?: number): Promise<number> => {
  const connection = em.getConnection();
  const byUser = userid === undefined ? "" : "AND s.userid = ?";
  let after = 0;
  let written = 0;
  for (;;) {
    const params: unknown[] = [OUTPOST_POINTS_RULES, after];
    if (userid !== undefined) params.push(userid);
    const rows = await connection.execute<MissingRow[]>(
      `SELECT s.basesaveid, s.buildingdata
         FROM bym.save s
        WHERE s.type = 'outpost' AND ${MISSING} AND s.basesaveid > ? ${byUser}
        ORDER BY s.basesaveid
        LIMIT ${FILL_BATCH}`,
      params,
    );
    if (rows.length === 0) return written;
    const values = rows.map((row) => [Number(row.basesaveid), storedOutpostPoints(row.buildingdata)] as const);
    await connection.execute(
      `UPDATE bym.save s SET outpostpoints = v.points, outpostpointsrules = ?
         FROM (VALUES ${values.map(() => "(?::int, ?::bigint)").join(", ")}) AS v(basesaveid, points)
        WHERE s.basesaveid = v.basesaveid AND s.type = 'outpost' AND ${MISSING}`,
      [OUTPOST_POINTS_RULES, ...values.flat(), OUTPOST_POINTS_RULES],
      "run",
    );
    written += rows.length;
    after = values[values.length - 1]![0];
    if (rows.length < FILL_BATCH) return written;
  }
};

/**
 * Per owner: how many outposts, and their points less what each already paid
 * main (never below 0 per outpost), from the stored column. The board's
 * `OutpostTally`, the same numbers `tallyOutposts` gives from the layouts.
 */
const TALLY_SQL = (byUser: boolean) => `
  SELECT s.userid,
         count(*) AS count,
         COALESCE(sum(GREATEST(0, COALESCE(s.outpostpoints, 0) - GREATEST(0, COALESCE(s.mainpointsearned, 0)))), 0) AS points
    FROM bym.save s
   WHERE s.type = 'outpost' ${byUser ? "AND s.userid = ?" : ""}
   GROUP BY s.userid
`;

const toTallies = (rows: { userid: number | string; count: number | string; points: number | string }[]) =>
  new Map<number, OutpostTally>(rows.map((row) => [Number(row.userid), { count: Number(row.count), points: Number(row.points) }]));

/**
 * Every outpost owner's {@link OutpostTally}, for the board and the daily
 * scan: fills the missing rows first, then one grouped sum over the stored
 * column (no layout is read once every row is filled).
 */
export const outpostTallies = async (em: EntityManager): Promise<Map<number, OutpostTally>> => {
  await fillOutpostPoints(em);
  return toTallies(await em.getConnection().execute(TALLY_SQL(false)));
};

/** One player's {@link OutpostTally} (the profile), or undefined when they hold no outpost. */
export const outpostTallyOf = async (em: EntityManager, userid: number): Promise<OutpostTally | undefined> => {
  await fillOutpostPoints(em, userid);
  return toTallies(await em.getConnection().execute(TALLY_SQL(true), [userid])).get(userid);
};
