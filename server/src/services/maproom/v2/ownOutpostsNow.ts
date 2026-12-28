import type { Save } from "../../../database/models/save.model.js";
import { BaseType } from "../../../enums/Base.js";
import { postgres } from "../../../server.js";
import type { BuildingDataMap } from "../../../types/BuildingData.js";
import type { JsonObject } from "../../../types/JsonObject.js";
import { catchUpArmyRow, type ArmyOwner } from "../../yard/armies.js";
import { watchWorker } from "../../yard/clockWatch.js";
import { outpostWorkerAt, replayedWorkerAt } from "./idleWorkers.js";

/**
 * The owner's map for their own outposts (patch 11.8, server lag fix 1): each
 * outpost's army as of now (`m`) and its worker, free or busy until when
 * (`wi`, `wb`, `wf`), read from the outpost's map slice (`save.mapdata`)
 * instead of its whole layout.
 *
 * The slice is `buildingdata` with only the buildings these two rules read
 * (migration `20261225_AddOutpostMapData`, kept by a trigger on every write).
 * Both rules read each building on its own (the countdowns, the housing, the
 * hatcheries), so the same catch-up run on the slice gives exactly what it
 * gives on the whole row, at any moment: the stored countdowns and hatchery
 * clocks are brought forward to `now` here, as before, so a monster that
 * hatched or a job that ran out since the last write shows without anything
 * being written or polled. `mapOutpostsEquivalence.test.ts` holds the two
 * side by side.
 *
 * A row whose slice is missing or of another format is read whole, as before,
 * in the same query, so its layout is always of the same write as its other
 * columns.
 */

/** The slice's format; a slice of any other is not trusted. */
export const MAP_DATA_VERSION = 1;

/** `save.mapdata`: `v` the format, `b` the kept buildings (or a `buildingdata` that is not an object, as it is). */
export interface OutpostMapData {
  v: number;
  b: BuildingDataMap | null;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

/**
 * The `buildingdata` to read for a row from its slice, or undefined when the
 * slice cannot be trusted (missing, another format): then the whole row.
 * {@link MAP_COLUMNS} asks the database the same question ({@link SLICE_OR_LAYOUT}).
 */
export const mapDataBuildings = (value: unknown): { buildingdata: BuildingDataMap | null } | undefined => {
  if (!isObject(value) || value.v !== MAP_DATA_VERSION || !("b" in value)) return undefined;
  return { buildingdata: value.b as BuildingDataMap | null };
};

/**
 * The row's `buildingdata` as {@link mapDataBuildings} picks it, worked out in
 * the query: the slice's buildings when the slice is an object of this format
 * with a `b` (`->` gives SQL NULL only for a missing key, a JSON null `b` is
 * kept as null), the whole layout otherwise. A trusted slice never loads the
 * layout.
 */
const SLICE_OR_LAYOUT = `CASE WHEN jsonb_typeof(mapdata) = 'object' AND mapdata->'v' = '${MAP_DATA_VERSION}'::jsonb AND mapdata->'b' IS NOT NULL
  THEN mapdata->'b' ELSE buildingdata END AS buildingdata`;

/**
 * The columns the map reads off an own outpost: those the army catch-up
 * (`monstersForMapMany`'s) and the worker (`outpostWorkerSaves`'s) read, with
 * the slice in place of the layout where it can be trusted.
 */
const MAP_COLUMNS = `basesaveid, type, savetime, monsters, buildinghealthdata, storedata, academy, resources, outposts, mapversion, points, yardclock, attackid, attacks, ${SLICE_OR_LAYOUT}`;

/** One row of {@link MAP_COLUMNS}, as the database driver gives it. */
type MapRow = Pick<
  Save,
  | "basesaveid"
  | "type"
  | "savetime"
  | "monsters"
  | "buildingdata"
  | "buildinghealthdata"
  | "storedata"
  | "academy"
  | "resources"
  | "outposts"
  | "mapversion"
  | "points"
  | "yardclock"
  | "attackid"
  | "attacks"
>;

/** A Postgres int array literal of the ids. */
const idArray = (ids: readonly number[]): string => `{${ids.join(",")}}`;

/** What the map shows for the viewer's own outposts, by base-save id. */
export interface OwnOutpostsNow {
  /** The army as of now (`m`); a row that is gone is left out. */
  monsters: Map<number, JsonObject | null | undefined>;
  /** Outposts whose one worker is free (`wi`). */
  idle: Set<number>;
  /** Outposts whose worker is busy, and when its job ends (`wb`, `wf`; null when paused). */
  busy: Map<number, number | null>;
}

/**
 * The army and the worker of each of the viewer's own outposts as of `now`:
 * what `monstersForMapMany` and `outpostWorkerSaves` give for them, from one
 * query that reads each outpost's slice rather than its layout (or, with no
 * slice to trust, its layout).
 *
 * Read as plain rows, outside the ORM: they are read, never written (a
 * layout slice must never be written back), and a thousand outposts' entities
 * cost more to build than the catch-up itself.
 *
 * @param basesaveids - The outposts' saves.
 * @param ownerSave - The viewer's main save, read only if some row is not a main yard.
 * @param now - Server seconds.
 */
export const ownOutpostsNow = async (
  basesaveids: readonly number[],
  ownerSave: () => Promise<ArmyOwner>,
  now: number,
): Promise<OwnOutpostsNow> => {
  const answer: OwnOutpostsNow = { monsters: new Map(), idle: new Set(), busy: new Map() };
  const unique = [...new Set(basesaveids)].filter((id) => Number.isSafeInteger(id));
  if (!unique.length) return answer;

  const rows = await postgres.em.execute<MapRow[]>(`SELECT ${MAP_COLUMNS} FROM bym.save WHERE basesaveid = ANY(?::int[])`, [
    idArray(unique),
  ]);
  let viewerMain: Promise<ArmyOwner> | undefined;
  for (const row of rows) {
    const yard = {
      type: row.type,
      savetime: row.savetime,
      monsters: row.monsters,
      buildingdata: row.buildingdata,
      buildinghealthdata: row.buildinghealthdata,
      storedata: row.storedata,
      academy: row.academy,
      resources: row.resources,
      outposts: row.outposts,
      mapversion: row.mapversion,
      points: row.points,
      yardclock: row.yardclock,
      attackid: row.attackid,
      attacks: row.attacks,
    };

    // As `monstersForMapMany`: a main yard is its own owner.
    const owner = row.type === BaseType.MAIN ? (row as ArmyOwner) : await (viewerMain ??= ownerSave());
    answer.monsters.set(row.basesaveid, catchUpArmyRow(yard, owner, now).monsters);

    // As `outpostWorkerSaves`.
    const worker = outpostWorkerAt(yard, now);
    watchWorker(yard, () => replayedWorkerAt(yard, now), now);
    if (worker.busy) answer.busy.set(row.basesaveid, worker.finishAt);
    else answer.idle.add(row.basesaveid);
  }
  return answer;
};
