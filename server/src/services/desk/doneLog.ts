import type { EntityManager } from "@mikro-orm/postgresql";

/**
 * "Everything done" (30 Dec 2026): one record of what was done to players and
 * the game, from the tables that already keep it: repairs, bans and other
 * steps, Shiny, bug reports, alliances, event changes, and what the service
 * account did by itself.
 *
 * Newest first, a page at a time. Each table is read by its own time index
 * for one page's worth of rows and the pages are merged, so the cost does not
 * grow with the tables. The cursor names the last row shown, so a row written
 * meanwhile neither repeats nor hides another.
 */

/** In the order rows of the very same moment are shown. */
export const DONE_KINDS = ["repairs", "players", "shiny", "reports", "alliances", "events", "automatic"] as const;
export type DoneKind = (typeof DONE_KINDS)[number];
export const isDoneKind = (value: unknown): value is DoneKind => (DONE_KINDS as readonly unknown[]).includes(value);

export const DONE_PAGE = 40;

export interface DoneRow {
  readonly kind: DoneKind;
  readonly id: number;
  readonly at: string;
  /** Who did it; null for the game itself or a removed account. */
  readonly byId: number | null;
  readonly byName: string | null;
  /** The player it was done to, or null. */
  readonly userid: number | null;
  readonly username: string | null;
  /** The table's own word: `ban`, `rename`, `cancel`... */
  readonly action: string;
  /** Plain words: the reason, the title, the summary. */
  readonly text: string;
  readonly amount: number | null;
  readonly until: string | null;
  readonly reportId: number | null;
}

export interface DonePage {
  readonly rows: readonly DoneRow[];
  /** For `before`; null on the last page. */
  readonly next: string | null;
}

export interface DoneCursor {
  /** The database's own text for the time: microseconds, which an ISO string from here would lose. */
  readonly at: string;
  readonly kind: DoneKind;
  readonly id: number;
}

const CURSOR = /^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{6})Z~([a-z]+)~(\d{1,15})$/;

export const parseCursor = (raw: unknown): DoneCursor | null => {
  const [, at, kind, id] = (typeof raw === "string" && CURSOR.exec(raw)) || [];
  return at && isDoneKind(kind) && !Number.isNaN(Date.parse(`${at.slice(0, 23)}Z`)) ? { at: `${at}Z`, kind, id: Number(id) } : null;
};

/** Each kind: its table, its time column, and what it says. `t` is the table. */
const SOURCES: Record<DoneKind, { table: string; at: string; by: string; player: string; columns: string; where?: string }> = {
  repairs: {
    table: "player_repair",
    at: "repaired_at",
    by: "t.repaired_by",
    player: "t.userid",
    columns: `t.kind AS action, t.title AS text, t.reason AS more, NULL::int AS amount, NULL::timestamptz AS until, t.bug_report_id AS report_id`,
    // Shiny given back is in both tables under one press: shown once, as Shiny.
    where: `t.kind <> 'shiny'`,
  },
  players: {
    table: "moderation_action",
    at: "created_at",
    by: "t.admin_id",
    player: "t.userid",
    columns: `t.action, t.reason AS text, NULL AS more, NULL::int AS amount, t.until, NULL::bigint AS report_id`,
  },
  shiny: {
    table: "shiny_award",
    at: "awarded_at",
    by: "t.awarded_by",
    player: "t.userid",
    columns: `'shiny' AS action, t.reason AS text, NULL AS more, t.amount, NULL::timestamptz AS until, t.bug_report_id AS report_id`,
  },
  reports: {
    table: "bug_report_change",
    at: "changed_at",
    by: "t.changed_by",
    player: "(SELECT r.userid FROM bym.bug_report r WHERE r.id = t.bug_report_id)",
    columns: `coalesce(t.new_status, 'note') AS action, coalesce(t.notes, '') AS text, NULL AS more, NULL::int AS amount, NULL::timestamptz AS until, t.bug_report_id AS report_id`,
  },
  alliances: {
    table: "alliance_admin_action",
    at: "created_at",
    by: "t.admin_id",
    player: "NULL::int",
    columns: `t.action, t.alliance_name AS text, t.detail AS more, NULL::int AS amount, NULL::timestamptz AS until, NULL::bigint AS report_id`,
  },
  events: {
    table: "event_schedule_log",
    at: "at",
    by: "t.by_user",
    player: "NULL::int",
    columns: `t.action, t.summary AS text, NULL AS more, NULL::int AS amount, NULL::timestamptz AS until, NULL::bigint AS report_id`,
  },
  automatic: {
    table: "service_account_log",
    at: "at",
    by: "NULL::int",
    player: "NULL::int",
    columns: `t.action, t.summary AS text, NULL AS more, NULL::int AS amount, NULL::timestamptz AS until, t.bug_report_id AS report_id`,
  },
};

interface Raw {
  id: string | number;
  at_text: string;
  by_id: number | null;
  by_name: string | null;
  userid: number | null;
  username: string | null;
  action: string;
  text: string;
  more: string | null;
  amount: number | null;
  until: Date | string | null;
  report_id: string | number | null;
}

const readKind = async (em: EntityManager, kind: DoneKind, before: DoneCursor | null, limit: number): Promise<(DoneRow & { key: string })[]> => {
  const { table, at, by, player, columns, where } = SOURCES[kind];
  const conditions = where ? [where] : [];
  const params: unknown[] = [];
  if (before) {
    const order = DONE_KINDS.indexOf(kind) - DONE_KINDS.indexOf(before.kind);
    if (order === 0) {
      conditions.push(`(t."${at}", t.id) < (?::timestamptz, ?)`);
      params.push(before.at, before.id);
    } else {
      conditions.push(`t."${at}" ${order > 0 ? "<=" : "<"} ?::timestamptz`);
      params.push(before.at);
    }
  }
  const rows = await em.execute<Raw[]>(
    `SELECT d.*, b.username AS by_name, p.username AS username
       FROM (SELECT t.id, to_char(t."${at}" AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS at_text,
                    ${by} AS by_id, ${player} AS userid, ${columns}
               FROM bym."${table}" t ${conditions.length ? `WHERE ${conditions.join(" AND ")}` : ""}
              ORDER BY t."${at}" DESC, t.id DESC LIMIT ?) d
       LEFT JOIN bym."user" b ON b.userid = d.by_id
       LEFT JOIN bym."user" p ON p.userid = d.userid`,
    [...params, limit]
  );
  return rows.map((row) => ({
    kind,
    id: Number(row.id),
    key: row.at_text,
    at: `${row.at_text.slice(0, 23)}Z`,
    byId: row.by_id,
    byName: row.by_name,
    userid: row.userid,
    username: row.username,
    action: row.action,
    text: [row.text, row.more].filter(Boolean).join(kind === "alliances" ? ": " : ". "),
    amount: row.amount,
    until: row.until === null ? null : new Date(row.until).toISOString(),
    reportId: row.report_id === null ? null : Number(row.report_id),
  }));
};

export const readDone = async (em: EntityManager, kind: DoneKind | null, before: DoneCursor | null, page = DONE_PAGE): Promise<DonePage> => {
  const lists = await Promise.all((kind ? [kind] : DONE_KINDS).map((one) => readKind(em, one, before, page + 1)));
  const all = lists
    .flat()
    .sort((a, b) => (a.key === b.key ? DONE_KINDS.indexOf(a.kind) - DONE_KINDS.indexOf(b.kind) || b.id - a.id : a.key < b.key ? 1 : -1));
  const shown = all.slice(0, page);
  const last = shown.at(-1);
  return {
    rows: shown.map(({ key: _key, ...row }) => row),
    next: last && all.length > page ? `${last.key}~${last.kind}~${last.id}` : null,
  };
};
