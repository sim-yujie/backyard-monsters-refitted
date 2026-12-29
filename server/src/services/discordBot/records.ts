import type { EntityManager } from "@mikro-orm/postgresql";

import type { SuggestionStatus } from "./claude.js";
import { releasedAt } from "./gameNotes.js";
import { plainLine } from "./words.js";

/**
 * What became of every idea from #suggestions since the beginning (owner,
 * 29 Dec 2026), for the team only. One row per idea, kept when its posts are
 * deleted on Discord: the idea in one line, dates and counts, never who asked.
 *
 * - `built`: a player asked first and a later version brought it.
 * - `already_there`: the version that has it is older than the first post.
 * - `not_doing`, `open`: as the owner's tags say.
 * - `unclear`: closed without a tag, or tagged as being in the game while no
 *   version is known. Never counted as built; the lead settles it.
 *
 * The bot keeps a row in step with its posts ({@link refreshRecords}) until
 * the lead sets it (`settled_by`).
 */

export const OUTCOMES = ["open", "built", "already_there", "not_doing", "unclear"] as const;
export type Outcome = (typeof OUTCOMES)[number];
export const isOutcome = (value: unknown): value is Outcome => (OUTCOMES as readonly unknown[]).includes(value);

/** Why an idea is unclear: closed without a tag, closed by Discord itself because nobody wrote, or in the game since an unknown version. */
export type Why = "" | "closed" | "quiet" | "no_version";

export interface PostFacts {
  readonly postedAt: Date;
  readonly status: SuggestionStatus | null;
  readonly done: boolean;
  readonly archived: boolean;
  readonly quiet: boolean;
  /** The version Claude found in the release notes, checked by the server. */
  readonly version: string | null;
}

export interface Judged {
  readonly outcome: Outcome;
  readonly why: Why;
  readonly version: string | null;
  readonly builtAt: Date | null;
}

/** Built after the first post, or there before it. */
const byDate = (builtAt: Date, firstPostedAt: Date): "built" | "already_there" => (builtAt > firstPostedAt ? "built" : "already_there");

/** What an idea's posts say, the owner's tags first. */
export const judge = (posts: readonly PostFacts[], firstPostedAt: Date): Judged => {
  const version = posts.find((post) => post.version !== null)?.version ?? null;
  const builtAt = version === null ? null : releasedAt(version);
  const as = (outcome: Outcome, why: Why = ""): Judged => ({ outcome, why, version, builtAt: outcome === "built" || outcome === "already_there" ? builtAt : null });
  const tagged = (status: SuggestionStatus) => posts.some((post) => post.status === status);
  if (tagged("already_exists") || posts.some((post) => post.done)) return builtAt ? as(byDate(builtAt, firstPostedAt)) : as("unclear", "no_version");
  if (tagged("not_doing")) return as("not_doing");
  if (tagged("planned") || tagged("under_review") || posts.some((post) => !post.archived)) return as("open");
  return as("unclear", posts.every((post) => post.quiet) ? "quiet" : "closed");
};

/* ── Keeping step with the posts ────────────────────────────────────── */

interface PostRow {
  group_id: string;
  summary: string;
  author: string;
  posted_at: Date | string;
  status: SuggestionStatus | null;
  marked_done: boolean;
  archived: boolean;
  went_quiet: boolean;
  version: string | null;
  reactions: number;
}

interface RecordRow {
  id: string;
  group_id: string | null;
  idea: string;
  first_posted_at: Date | string;
  players: number;
  reactions: number;
  outcome: Outcome;
  why: Why;
  version: string | null;
  built_at: Date | string | null;
  note: string;
  settled_by: "bot" | "kept" | "lead";
  changed_at: Date | string;
}

const marks = (values: readonly unknown[]): string => values.map(() => "?").join(", ");
const time = (raw: Date | string | null): number | null => (raw === null ? null : new Date(raw).getTime());

/**
 * Brings the records of these lines in step with their posts. `exact`: a post
 * was taken off a line, so the first date may move later; otherwise a deleted
 * post keeps its date.
 */
export const refreshRecords = async (em: EntityManager, groupIds: readonly number[], exact = false): Promise<void> => {
  if (groupIds.length === 0) return;
  const posts = await em.execute<PostRow[]>(
    `SELECT group_id, summary, coalesce(author_id, thread_id) AS author, posted_at, status, marked_done, archived, went_quiet, version, reactions
       FROM bym.discord_suggestion WHERE group_id IN (${marks(groupIds)}) AND state <> 'gone' ORDER BY posted_at, thread_id`,
    [...groupIds]
  );
  const known = new Map(
    (await em.execute<RecordRow[]>(`SELECT * FROM bym.discord_idea_record WHERE group_id IN (${marks(groupIds)})`, [...groupIds])).map((row) => [Number(row.group_id), row])
  );
  const lines = Map.groupBy(posts, (post) => Number(post.group_id));
  for (const [group, own] of lines) {
    const old = known.get(group);
    const idea = own.find((post) => post.summary !== "")?.summary ?? old?.idea;
    if (!idea) continue;
    const oldest = new Date(own[0]!.posted_at);
    const first = old && !exact && new Date(old.first_posted_at) < oldest ? new Date(old.first_posted_at) : oldest;
    const judged = judge(
      own.map((post) => ({ postedAt: new Date(post.posted_at), status: post.status, done: post.marked_done, archived: post.archived, quiet: post.went_quiet, version: post.version })),
      first
    );
    const settled = old && old.settled_by !== "bot" ? old : null;
    const settledAt = settled?.built_at ? new Date(settled.built_at) : null;
    const next = {
      idea,
      first,
      players: new Set(own.map((post) => post.author)).size,
      reactions: own.reduce((sum, post) => sum + Number(post.reactions), 0),
      // An older post joined: what counted as "already there" may have been asked for after all, and the other way round.
      outcome: settled ? (settledAt ? byDate(settledAt, first) : settled.outcome) : judged.outcome,
      why: settled ? settled.why : judged.why,
      version: settled ? settled.version : judged.version,
      builtAt: settled ? settledAt : judged.builtAt,
    };
    const same =
      old &&
      old.idea === next.idea &&
      time(old.first_posted_at) === next.first.getTime() &&
      Number(old.players) === next.players &&
      Number(old.reactions) === next.reactions &&
      old.outcome === next.outcome &&
      old.why === next.why &&
      old.version === next.version &&
      time(old.built_at) === (next.builtAt?.getTime() ?? null);
    if (same) continue;
    // The lead may have settled it since it was read: then this change is dropped.
    await em.execute(
      `INSERT INTO bym.discord_idea_record AS r (group_id, idea, first_posted_at, players, reactions, outcome, why, version, built_at)
       SELECT g.id, ?, ?, ?, ?, ?, ?, ?, ? FROM bym.discord_suggestion_group g WHERE g.id = ?
       ON CONFLICT (group_id) DO UPDATE SET idea = EXCLUDED.idea, first_posted_at = EXCLUDED.first_posted_at, players = EXCLUDED.players,
         reactions = EXCLUDED.reactions, outcome = EXCLUDED.outcome, why = EXCLUDED.why, version = EXCLUDED.version, built_at = EXCLUDED.built_at,
         changed_at = now() WHERE r.settled_by = ?`,
      [next.idea, next.first, next.players, next.reactions, next.outcome, next.why, next.version, next.builtAt, group, old?.settled_by ?? "bot"]
    );
  }
};

/** The same for the line one post is on. */
export const refreshRecordOf = async (em: EntityManager, threadId: string): Promise<void> => {
  const [row] = await em.execute<{ group_id: string | null }[]>(`SELECT group_id FROM bym.discord_suggestion WHERE thread_id = ?`, [threadId]);
  if (row?.group_id) await refreshRecords(em, [Number(row.group_id)]);
};

const BATCH = 500;

/** All of them, after the whole list was gone through. */
export const refreshAllRecords = async (em: EntityManager): Promise<void> => {
  for (let after = 0; ; ) {
    const rows = await em.execute<{ id: string }[]>(`SELECT id FROM bym.discord_suggestion_group WHERE id > ? ORDER BY id LIMIT ${BATCH}`, [after]);
    const ids = rows.map((row) => Number(row.id));
    await refreshRecords(em, ids);
    if (ids.length < BATCH) return;
    after = ids.at(-1)!;
  }
};

/** Before a post is deleted: when its tag is why an idea counts as in the game, that stays so without it. */
export const keepRecordOf = async (em: EntityManager, threadId: string): Promise<void> => {
  await em.execute(
    `UPDATE bym.discord_idea_record r SET settled_by = 'kept' FROM bym.discord_suggestion s
      WHERE s.thread_id = ? AND s.group_id = r.group_id AND r.settled_by = 'bot' AND r.outcome IN ('built', 'already_there')
        AND (s.status = 'already_exists' OR s.marked_done)`,
    [threadId]
  );
};

/* ── The lead's side ────────────────────────────────────────────────── */

export interface IdeaRecord {
  readonly id: number;
  /** Its line on the Suggestions page; null once every post is gone. */
  readonly key: string | null;
  readonly idea: string;
  readonly firstPostedAt: string;
  readonly players: number;
  readonly reactions: number;
  readonly outcome: Outcome;
  readonly why: Why;
  /** For an unclear or open idea: only what the bot found, not counted. */
  readonly version: string | null;
  readonly builtAt: string | null;
  readonly note: string;
  readonly settledBy: "bot" | "kept" | "lead";
}

const recordOf = (row: RecordRow): IdeaRecord => ({
  id: Number(row.id),
  key: row.group_id === null ? null : `g${row.group_id}`,
  idea: row.idea,
  firstPostedAt: new Date(row.first_posted_at).toISOString(),
  players: Number(row.players),
  reactions: Number(row.reactions),
  outcome: row.outcome,
  why: row.why,
  version: row.version,
  builtAt: row.built_at === null ? null : new Date(row.built_at).toISOString(),
  note: row.note,
  settledBy: row.settled_by,
});

const PAGE = 100;

/** Most wanted first. Unclear ones a person closed come before those that only went quiet. */
export const listRecords = async (em: EntityManager, outcome: Outcome | null, offset = 0): Promise<{ records: IdeaRecord[]; more: boolean }> => {
  const rows = await em.execute<RecordRow[]>(
    `SELECT * FROM bym.discord_idea_record ${outcome ? "WHERE outcome = ?" : ""}
      ORDER BY why = 'quiet', players + reactions DESC, id LIMIT ${PAGE + 1} OFFSET ?`,
    outcome ? [outcome, offset] : [offset]
  );
  return { records: rows.slice(0, PAGE).map(recordOf), more: rows.length > PAGE };
};

/** `in_game`: with its version, the dates say whether it was built after somebody asked. `auto`: the bot decides again. */
export type RecordChange =
  | { readonly set: "in_game"; readonly version: string; readonly on: Date | null; readonly note: string }
  | { readonly set: "open" | "not_doing"; readonly note: string }
  | { readonly set: "auto" };

export type RecordRefusal = "notFound" | "unknownVersion" | "postsGone";

export const setRecord = async (
  tx: EntityManager,
  id: number,
  change: RecordChange,
  now: number
): Promise<{ readonly ok: true; readonly record: IdeaRecord } | { readonly ok: false; readonly reason: RecordRefusal }> => {
  const [row] = await tx.execute<RecordRow[]>(`SELECT * FROM bym.discord_idea_record WHERE id = ? FOR UPDATE`, [id]);
  if (!row) return { ok: false, reason: "notFound" };
  if (change.set === "auto") {
    if (row.group_id === null) return { ok: false, reason: "postsGone" };
    await tx.execute(`UPDATE bym.discord_idea_record SET settled_by = 'bot', note = '' WHERE id = ?`, [id]);
    await refreshRecords(tx, [Number(row.group_id)]);
  } else {
    const builtAt = change.set === "in_game" ? (change.on ?? releasedAt(change.version)) : null;
    if (change.set === "in_game" && builtAt === null) return { ok: false, reason: "unknownVersion" };
    await tx.execute(
      `UPDATE bym.discord_idea_record SET outcome = ?, why = '', version = ?, built_at = ?, note = ?, settled_by = 'lead', changed_at = ? WHERE id = ?`,
      [
        change.set === "in_game" ? byDate(builtAt!, new Date(row.first_posted_at)) : change.set,
        change.set === "in_game" ? change.version : null,
        builtAt,
        plainLine(change.note, 300),
        new Date(now),
        id,
      ]
    );
  }
  const [after] = await tx.execute<RecordRow[]>(`SELECT * FROM bym.discord_idea_record WHERE id = ?`, [id]);
  return { ok: true, record: recordOf(after!) };
};

export interface RecordSummary {
  readonly since: string | null;
  readonly counts: Readonly<Record<Outcome, number>>;
  /** Open ideas whose posts were all deleted; not in `counts.open`. */
  readonly openGone: number;
  readonly unclear: Readonly<Record<Exclude<Why, "">, number>>;
  /** Days from the first post to the release, for ideas built after somebody asked. */
  readonly waitDays: { readonly typical: number; readonly shortest: number; readonly longest: number } | null;
  readonly mostWanted: { readonly built: readonly IdeaRecord[]; readonly open: readonly IdeaRecord[] };
  /** Posts not read yet, or that Claude could not read: in no count above. */
  readonly unreadPosts: number;
}

export const summariseRecords = async (em: EntityManager): Promise<RecordSummary> => {
  const [row] = await em.execute<Record<string, any>[]>(
    `SELECT min(first_posted_at) AS since, ${OUTCOMES.map((name) => `count(*) FILTER (WHERE outcome = '${name}') AS ${name}`).join(", ")},
            count(*) FILTER (WHERE outcome = 'open' AND group_id IS NULL) AS open_gone,
            ${(["closed", "quiet", "no_version"] as const).map((why) => `count(*) FILTER (WHERE outcome = 'unclear' AND why = '${why}') AS why_${why}`).join(", ")},
            percentile_cont(0.5) WITHIN GROUP (ORDER BY wait) AS typical, min(wait) AS shortest, max(wait) AS longest,
            (SELECT count(*) FROM bym.discord_suggestion WHERE state IN ('waiting', 'failed') AND group_id IS NULL) AS unread
       FROM (SELECT *, CASE WHEN outcome = 'built' THEN extract(epoch FROM built_at - first_posted_at)::float8 / 86400 END AS wait FROM bym.discord_idea_record) r`
  );
  const n = (name: string) => Number(row?.[name] ?? 0);
  const top = async (where: string) =>
    (await em.execute<RecordRow[]>(`SELECT * FROM bym.discord_idea_record WHERE ${where} ORDER BY players + reactions DESC, id LIMIT 5`)).map(recordOf);
  const days = (name: string) => Math.round(n(name) * 10) / 10;
  return {
    since: row?.since ? new Date(row.since).toISOString() : null,
    counts: { open: n("open") - n("open_gone"), built: n("built"), already_there: n("already_there"), not_doing: n("not_doing"), unclear: n("unclear") },
    openGone: n("open_gone"),
    unclear: { closed: n("why_closed"), quiet: n("why_quiet"), no_version: n("why_no_version") },
    waitDays: row?.typical == null ? null : { typical: days("typical"), shortest: days("shortest"), longest: days("longest") },
    mostWanted: { built: await top(`outcome = 'built'`), open: await top(`outcome = 'open' AND group_id IS NOT NULL`) },
    unreadPosts: n("unread"),
  };
};
