import type { EntityManager } from "@mikro-orm/postgresql";

/**
 * Player watch's rows (migration `20261222_CreatePlayerWatch`; owner's
 * bot-check grilling, 12 Dec 2026, decision 12): the watches the owner
 * started from the dashboard and each one's feed. Raw SQL, no entity.
 *
 * A watch runs until the owner presses Stop; a stopped one and its feed are
 * kept {@link WATCH_KEEP_DAYS} days and then deleted by the Suspicious play
 * scan's daily clean-up (`scan.ts` `pruneSuspiciousPlay` calls
 * {@link prunePlayerWatches}).
 */

/** Days a stopped watch and its feed are kept. */
export const WATCH_KEEP_DAYS = 14;
/** Most feed lines one read returns (a watch on a very busy player is read newest first up to this). */
export const FEED_READ_MAX = 5_000;
/** Watches listed on the dashboard. */
export const WATCH_LIST_MAX = 100;

const DAY_MS = 86_400_000;

/** One line of a watch's feed, as stored and as pushed. */
export interface WatchEvent {
  /** When, Unix milliseconds. */
  readonly at: number;
  /**
   * `action` (a real action), `attacked` (an attack on their main yard
   * landed), `map` (a look at the map: an area, a yard, a takeover price;
   * not a real action, beta 12, `watchMap.ts`).
   */
  readonly kind: "action" | "attacked" | "map";
  /** The route, `POST /api/:apiVersion/bm/yard/build`; empty for an attack. */
  readonly route: string;
  /** For an attack: who attacked. */
  readonly detail: string;
  /** phone, tablet, pc, script, other (`detectors.ts` `deviceKind`); empty for an attack. */
  readonly device: string;
  /** Keyed hashes of the device (network + agent) and the network, stable for the watch. */
  readonly dev: string;
  readonly net: string;
  /** How the action was pressed: `m1` mouse moved first, `m0` mouse did not, `t` touch, "" unknown. */
  readonly input: string;
}

export interface WatchRow {
  readonly id: number;
  readonly userid: number;
  readonly username: string;
  readonly startedBy: number;
  readonly startedAt: string;
  readonly stoppedAt: string | null;
  readonly stoppedBy: number | null;
  /** Feed lines so far. */
  readonly events: number;
  /** When a stopped watch is deleted, ISO; null while it runs. */
  readonly deleteAt: string | null;
}

type Num = number | string | null;
const n = (value: Num | undefined): number => (value === null || value === undefined ? 0 : Number(value));
const iso = (value: Date | string | null): string | null =>
  value === null ? null : (typeof value === "string" ? new Date(value) : value).toISOString();

interface WatchSqlRow {
  id: Num;
  userid: Num;
  username: string | null;
  started_by: Num;
  started_at: Date | string;
  stopped_at: Date | string | null;
  stopped_by: Num;
  events: Num;
}

const toWatchRow = (row: WatchSqlRow): WatchRow => {
  const stoppedAt = iso(row.stopped_at);
  return {
    id: n(row.id),
    userid: n(row.userid),
    username: row.username ?? `#${n(row.userid)}`,
    startedBy: n(row.started_by),
    startedAt: iso(row.started_at)!,
    stoppedAt,
    stoppedBy: row.stopped_by === null ? null : n(row.stopped_by),
    events: n(row.events),
    deleteAt: stoppedAt ? new Date(Date.parse(stoppedAt) + WATCH_KEEP_DAYS * DAY_MS).toISOString() : null,
  };
};

const WATCH_SELECT = `
  SELECT w.id, w.userid, u.username, w.started_by, w.started_at, w.stopped_at, w.stopped_by,
         (SELECT count(*) FROM bym.player_watch_event e WHERE e.watch_id = w.id) AS events
    FROM bym.player_watch w LEFT JOIN bym."user" u ON u.userid = w.userid`;

/** The running watches, player id to watch id: what every server keeps in memory (`watchState.ts`). */
export const loadRunningWatches = async (em: EntityManager): Promise<Map<number, number>> => {
  const rows = await em.execute<{ id: Num; userid: Num }[]>(`SELECT id, userid FROM bym.player_watch WHERE stopped_at IS NULL`);
  return new Map(rows.map((row) => [n(row.userid), n(row.id)]));
};

export type StartOutcome =
  | { readonly outcome: "started" | "alreadyRunning"; readonly watch: WatchRow }
  | { readonly outcome: "noPlayer" };

/** Starts a watch on a player; one already running is answered as it is. */
export const startWatch = async (em: EntityManager, userid: number, by: number): Promise<StartOutcome> => {
  const [player] = await em.execute<{ userid: Num }[]>(`SELECT userid FROM bym."user" WHERE userid = ?`, [userid]);
  if (!player) return { outcome: "noPlayer" };
  const inserted = await em.execute<{ id: Num }[]>(
    `INSERT INTO bym.player_watch (userid, started_by) VALUES (?, ?)
     ON CONFLICT (userid) WHERE stopped_at IS NULL DO NOTHING RETURNING id`,
    [userid, by],
  );
  const [row] = await em.execute<WatchSqlRow[]>(`${WATCH_SELECT} WHERE w.userid = ? AND w.stopped_at IS NULL`, [userid]);
  return { outcome: inserted.length ? "started" : "alreadyRunning", watch: toWatchRow(row!) };
};

/** Stops a running watch; null when there is no such running watch. */
export const stopWatch = async (em: EntityManager, id: number, by: number): Promise<WatchRow | null> => {
  const stopped = await em.execute<{ id: Num }[]>(
    `UPDATE bym.player_watch SET stopped_at = now(), stopped_by = ? WHERE id = ? AND stopped_at IS NULL RETURNING id`,
    [by, id],
  );
  if (!stopped.length) return null;
  return readWatchRow(em, id);
};

export const readWatchRow = async (em: EntityManager, id: number): Promise<WatchRow | null> => {
  const [row] = await em.execute<WatchSqlRow[]>(`${WATCH_SELECT} WHERE w.id = ?`, [id]);
  return row ? toWatchRow(row) : null;
};

/** Running watches first, then stopped ones, newest first. */
export const listWatches = async (em: EntityManager, limit = WATCH_LIST_MAX): Promise<WatchRow[]> =>
  (
    await em.execute<WatchSqlRow[]>(
      `${WATCH_SELECT} ORDER BY (w.stopped_at IS NULL) DESC, coalesce(w.stopped_at, w.started_at) DESC, w.id DESC LIMIT ?`,
      [limit],
    )
  ).map(toWatchRow);

interface EventSqlRow {
  at_ms: Num;
  kind: string;
  route: string;
  detail: string;
  device: string;
  dev: string;
  net: string;
  input: string;
}

const toEvent = (row: EventSqlRow): WatchEvent => ({
  at: n(row.at_ms),
  kind: row.kind === "attacked" || row.kind === "map" ? row.kind : "action",
  route: row.route,
  detail: row.detail,
  device: row.device,
  dev: row.dev,
  net: row.net,
  input: row.input,
});

/** A watch's feed, oldest first (the newest {@link FEED_READ_MAX} at most). */
export const readWatchFeed = async (em: EntityManager, id: number, max = FEED_READ_MAX): Promise<WatchEvent[]> =>
  (
    await em.execute<EventSqlRow[]>(
      `SELECT * FROM (
         SELECT at_ms, kind, route, detail, device, dev, net, input, id FROM bym.player_watch_event
          WHERE watch_id = ? ORDER BY at_ms DESC, id DESC LIMIT ?
       ) x ORDER BY at_ms, id`,
      [id, max],
    )
  ).map(toEvent);

/** Adds one line to a watch's feed. */
export const storeWatchEvent = async (em: EntityManager, watchId: number, event: WatchEvent): Promise<void> => {
  await em.execute(
    `INSERT INTO bym.player_watch_event (watch_id, at_ms, kind, route, detail, device, dev, net, input)
     SELECT ?, ?, ?, left(?, 120), left(?, 120), left(?, 8), left(?, 16), left(?, 16), left(?, 2)
      WHERE EXISTS (SELECT 1 FROM bym.player_watch WHERE id = ?)`,
    [watchId, event.at, event.kind, event.route, event.detail, event.device, event.dev, event.net, event.input, watchId],
  );
};

/** Deletes watches stopped more than {@link WATCH_KEEP_DAYS} days ago, with their feeds; returns how many. */
export const prunePlayerWatches = async (em: EntityManager, nowMs = Date.now()): Promise<number> => {
  const gone = await em.execute<{ id: Num }[]>(
    `DELETE FROM bym.player_watch WHERE stopped_at IS NOT NULL AND stopped_at < ? RETURNING id`,
    [new Date(nowMs - WATCH_KEEP_DAYS * DAY_MS)],
  );
  return gone.length;
};
