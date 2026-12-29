import type { EntityManager } from "@mikro-orm/postgresql";

import { keyWords } from "../discordBot/gameNotes.js";
import { errorFingerprint } from "../errors/errorText.js";
import { keyOf, parseKey, type CaseRef } from "./caseKey.js";
import { pageOf, type CaseSubject } from "./subject.js";

/**
 * Cases about the same fault (docs/design/new-dashboard.md "Repeats"). The
 * server's own signs come first: the same error, the same place in the game,
 * the same telling words. What only looks alike is offered to Claude in the
 * case's one question. The owner can take a case out, which sticks, or put
 * two together.
 */

/** Only open cases this recent are compared, and no more than this many. */
const BACK_MS = 30 * 86_400_000;
const MOST_COMPARED = 200;
/** Offered to Claude. */
const MOST_OFFERED = 6;
/** This many different players in this time: "many players" is suggested as the reason for a critical mark. */
export const MANY_PLAYERS = 5;
export const MANY_BACK_MS = 7 * 86_400_000;

export interface Signs {
  readonly key: string;
  /** Its address on the dashboard ({@link pageOf}). */
  readonly page: string;
  readonly words: ReadonlySet<string>;
  readonly screen: string;
  readonly errors: ReadonlySet<string>;
  /** A short line for Claude, not cleaned yet. */
  readonly line: string;
  readonly username: string | null;
  readonly group: string | null;
}

const signsOf = (key: string, text: string, screen: string, errors: readonly string[], username: string | null, page = key, group: string | null = null): Signs => ({
  key,
  page,
  words: keyWords(text),
  screen: screen.trim().toLowerCase(),
  errors: new Set(errors),
  line: text.replace(/\s+/g, " ").trim().slice(0, 200),
  username,
  group,
});

export const signsOfSubject = (subject: CaseSubject): Signs =>
  signsOf(
    subject.key,
    subject.words,
    subject.screen,
    subject.errors.map((line) => errorFingerprint("report", line, "")),
    subject.player?.username ?? null
  );

/** The other open cases, newest first; those the owner set apart are left out. */
export const readPool = async (em: EntityManager, except: string, now: number): Promise<Signs[]> => {
  const since = new Date(now - BACK_MS);
  const rows = await em.execute<{ key: string; text: string; screen: string; errors: unknown; username: string | null; bug: string | null; group_id: string | null }[]>(
    `SELECT p.*, c.group_id FROM (
       (SELECT 'report-' || r.id AS key, left(r.message, 1500) AS text, r.screen, r.errors, r.username, r.created_at AS at, NULL::bigint AS bug
          FROM bym.bug_report r WHERE r.source = 'game' AND r.status IN ('new', 'working') AND r.created_at > ? ORDER BY r.created_at DESC LIMIT ${MOST_COMPARED})
       UNION ALL
       (SELECT 'ticket-' || t.channel_id, t.title || E'\\n' || t.summary, '', '[]'::jsonb, u.username, coalesce(t.changed_at, t.opened_at), t.bug_report_id
          FROM bym.discord_ticket t LEFT JOIN bym."user" u ON u.userid = t.player_userid
         WHERE t.closed_at IS NULL AND t.title <> '' AND t.opened_at > ? ORDER BY t.opened_at DESC LIMIT ${MOST_COMPARED})
     ) p LEFT JOIN bym.desk_case c ON c.case_key = p.key
     WHERE p.key <> ? AND c.apart IS NOT TRUE ORDER BY p.at DESC LIMIT ${MOST_COMPARED}`,
    [since, since, except]
  );
  return rows.map((row) => {
    const errors = typeof row.errors === "string" ? (JSON.parse(row.errors) as unknown) : row.errors;
    const lines = Array.isArray(errors) ? errors.filter((line): line is string => typeof line === "string") : [];
    return signsOf(row.key, row.text, row.screen, lines.map((line) => errorFingerprint("report", line, "")), row.username, pageOf(row.key, row.bug), row.group_id);
  });
};

export interface Alike {
  readonly signs: Signs;
  readonly score: number;
  /** The server is sure enough to put them together by itself. */
  readonly same: boolean;
}

/** The cases most like this one, best first. */
export const alikeTo = (one: Signs, pool: readonly Signs[]): Alike[] => {
  const seen = new Map<string, number>();
  for (const other of pool) for (const word of other.words) seen.set(word, (seen.get(word) ?? 0) + 1);
  // A word half of all reports have says little.
  const weight = (word: string): number => Math.log(1 + (pool.length + 1) / ((seen.get(word) ?? 0) + 1));
  return pool
    .map((other): Alike => {
      const shared = [...one.words].filter((word) => other.words.has(word));
      const smaller = Math.max(1, Math.min(one.words.size, other.words.size));
      const sameError = [...one.errors].some((kind) => other.errors.has(kind));
      const samePlace = one.screen !== "" && one.screen === other.screen;
      const part = shared.length / smaller;
      const same = (sameError && (samePlace || shared.length >= 2)) || (shared.length >= 4 && part >= (samePlace ? 0.5 : 0.7));
      const score = shared.reduce((sum, word) => sum + weight(word), 0) + (sameError ? 4 : 0) + (samePlace && shared.length > 0 ? 1 : 0);
      return { signs: other, score, same };
    })
    .filter(({ score, same }) => same || score >= 1.5)
    .sort((a, b) => Number(b.same) - Number(a.same) || b.score - a.score)
    .slice(0, MOST_OFFERED);
};

/**
 * What is offered to Claude: the most alike, then the newest others, one of
 * each group. A report in another language shares no words with the rest, so
 * only Claude can see that it is about the same.
 */
export const offered = (alike: readonly Alike[], pool: readonly Signs[]): Signs[] => {
  const list = alike.map(({ signs }) => signs);
  const groups = new Set(list.map((one) => one.group));
  for (const one of pool) {
    if (list.length >= MOST_OFFERED) break;
    if (list.includes(one) || (one.group !== null && groups.has(one.group))) continue;
    list.push(one);
    groups.add(one.group);
  }
  return list;
};

/* ── The groups ─────────────────────────────────────────────────────── */

const ref = (key: string): CaseRef => {
  const parsed = parseKey(key);
  if (!parsed) throw new Error(`Not a case: ${key}`);
  return parsed;
};

/** Makes sure a case has its row. False when its report or ticket is gone. */
export const ensureCase = async (em: EntityManager, one: CaseRef): Promise<boolean> => {
  const rows =
    one.kind === "report"
      ? await em.execute<unknown[]>(
          `INSERT INTO bym.desk_case (case_key, bug_report_id) SELECT ?, id FROM bym.bug_report WHERE id = ? AND source = 'game' ON CONFLICT (case_key) DO UPDATE SET case_key = EXCLUDED.case_key RETURNING case_key`,
          [keyOf(one), one.id]
        )
      : await em.execute<unknown[]>(
          `INSERT INTO bym.desk_case (case_key, ticket_id) SELECT ?, channel_id FROM bym.discord_ticket WHERE channel_id = ? ON CONFLICT (case_key) DO UPDATE SET case_key = EXCLUDED.case_key RETURNING case_key`,
          [keyOf(one), one.id]
        );
  return rows.length > 0;
};

/** Every change to groups waits for this, so two at once cannot leave a case in half of each. */
const lockGroups = (tx: EntityManager) => tx.execute(`SELECT pg_advisory_xact_lock(hashtext('desk_case_group'))`);

const groupsOf = async (tx: EntityManager, keys: readonly string[]) =>
  new Map(
    (
      await tx.execute<{ case_key: string; group_id: string | null; apart: boolean }[]>(
        `SELECT case_key, group_id, apart FROM bym.desk_case WHERE case_key IN (${keys.map(() => "?").join(", ")})`,
        [...keys]
      )
    ).map((row) => [row.case_key, { group: row.group_id === null ? null : Number(row.group_id), apart: row.apart }])
  );

/**
 * Puts two cases together, and with them the groups they are in. By the
 * server or Claude only when neither was set apart, and by Claude only when
 * the first has no group yet; the owner's press always counts.
 */
export const joinCases = (em: EntityManager, key: string, other: string, by: "server" | "claude" | "owner"): Promise<boolean> =>
  em.transactional(async (tx) => {
    if (key === other) return false;
    await lockGroups(tx);
    if (!(await ensureCase(tx, ref(key))) || !(await ensureCase(tx, ref(other)))) return false;
    const found = await groupsOf(tx, [key, other]);
    const [one, two] = [found.get(key)!, found.get(other)!];
    if (by !== "owner" && (one.apart || two.apart)) return false;
    if (by === "claude" && one.group !== null) return false;
    if (one.group !== null && one.group === two.group) return true;
    let group = two.group ?? one.group;
    if (group === null) group = Number((await tx.execute<{ id: string }[]>(`SELECT nextval('bym.desk_case_group') AS id`))[0]!.id);
    await tx.execute(
      `UPDATE bym.desk_case SET group_id = ?, apart = false, grouped_by = CASE WHEN case_key = ? OR group_id IS NULL THEN ? ELSE grouped_by END
        WHERE case_key IN (?, ?) ${one.group !== null ? "OR group_id = ?" : ""}`,
      [group, key, by, key, other, ...(one.group !== null ? [one.group] : [])]
    );
    return true;
  });

/** The owner's "Not the same": the case leaves its group and is never put in one by itself again. */
export const splitCase = (em: EntityManager, key: string): Promise<boolean> =>
  em.transactional(async (tx) => {
    await lockGroups(tx);
    const one = (await groupsOf(tx, [key])).get(key);
    if (!one || one.group === null) return false;
    await tx.execute(`UPDATE bym.desk_case SET group_id = NULL, grouped_by = '', apart = true WHERE case_key = ?`, [key]);
    await tx.execute(`UPDATE bym.desk_case SET group_id = NULL, grouped_by = '' WHERE group_id = ? AND (SELECT count(*) FROM bym.desk_case WHERE group_id = ?) = 1`, [one.group, one.group]);
    return true;
  });

export interface GroupMember {
  readonly key: string;
  /** Its address on the dashboard ({@link pageOf}). */
  readonly page: string;
  readonly userid: number | null;
  readonly username: string | null;
  /** The first of the player's words, or the ticket's title. */
  readonly line: string;
  readonly at: string;
  readonly open: boolean;
  /** The team already wrote to them. */
  readonly answered: boolean;
  readonly by: "server" | "claude" | "owner";
  /** An in-game report of a player who can still be written to. */
  readonly canWrite: boolean;
}

/** The other cases of this one's group, newest first. */
export const groupOf = async (em: EntityManager, key: string): Promise<GroupMember[]> => {
  const rows = await em.execute<Record<string, any>[]>(
    `SELECT c.case_key, t.bug_report_id AS bug, c.grouped_by, coalesce(r.userid, t.player_userid) AS userid, u.username, left(coalesce(r.message, t.title), 400) AS line,
            coalesce(r.created_at, t.opened_at) AS at, coalesce(r.status IN ('new', 'working'), t.closed_at IS NULL) AS open,
            coalesce(r.mail_thread_id IS NOT NULL, false) AS answered, (r.id IS NOT NULL AND u.userid IS NOT NULL) AS can_write
       FROM bym.desk_case one JOIN bym.desk_case c ON c.group_id = one.group_id AND c.case_key <> one.case_key
       LEFT JOIN bym.bug_report r ON r.id = c.bug_report_id
       LEFT JOIN bym.discord_ticket t ON t.channel_id = c.ticket_id
       LEFT JOIN bym."user" u ON u.userid = coalesce(r.userid, t.player_userid)
      WHERE one.case_key = ? ORDER BY coalesce(r.created_at, t.opened_at) DESC, c.case_key LIMIT 100`,
    [key]
  );
  return rows.map((row) => ({
    key: row.case_key,
    page: pageOf(row.case_key, row.bug),
    userid: row.userid === null ? null : Number(row.userid),
    username: row.username,
    line: (row.line as string).split("\n").find((part) => part.trim() !== "")?.trim().slice(0, 140) ?? "",
    at: new Date(row.at).toISOString(),
    open: row.open === true,
    answered: row.answered === true,
    by: row.grouped_by,
    canWrite: row.can_write === true,
  }));
};

/** How many different players the group has, this case's own included; a case without a known player counts as one. */
export const playersIn = (own: { userid: number | null; key: string; at: number }, members: readonly GroupMember[], since = 0): number =>
  new Set(
    [{ key: own.key, userid: own.userid, at: new Date(own.at).toISOString() }, ...members].filter((one) => Date.parse(one.at) >= since).map((one) => one.userid ?? one.key)
  ).size;
