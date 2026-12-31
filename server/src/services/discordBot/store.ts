import type { EntityManager } from "@mikro-orm/postgresql";

import { KEEP_BUG_AFTER_TICKET_DELETED, SUGGESTION_SETTLE_MS, TICKET_MAX_WAIT_MS } from "../../config/DiscordBotConfig.js";
import type { UsedUp } from "../serviceAccount/budget.js";
import { UNTOUCHED } from "../serviceAccount/reportActions.js";
import type { KnownIdea, SuggestionStatus, TicketReading, TicketKind } from "./claude.js";
import { criticalReasonOf, forgetTitle, noteReading } from "./critical.js";
import { keepRecordOf } from "./records.js";

/**
 * What the bot keeps (`20270205_CreateDiscordBot`). Players' messages and
 * pictures are never stored as they are: only a suggestion's title, Claude's
 * short words, its English of a ticket in another language (`cases/answer.ts`,
 * gone with the words it is made of), counts and states, and the suggestion
 * author's Discord id (to count different players). What is deleted on Discord goes here too, except a
 * critical mark (`critical.ts`) and the one-line record of an idea (`records.ts`).
 */

const iso = (raw: Date | string | null): string | null => (raw === null ? null : new Date(raw).toISOString());

/* ── The switch ─────────────────────────────────────────────────────── */

export interface BotRow {
  readonly on: boolean;
  readonly switchedAt: string | null;
  /** When the bot first went through the whole server; null before. */
  readonly firstListedAt: string | null;
}

export const readBot = async (em: EntityManager): Promise<BotRow> => {
  const [row] = await em.execute<{ on: boolean; switched_at: Date | string | null; first_listed_at: Date | string | null }[]>(
    `SELECT "on", switched_at, first_listed_at FROM bym.discord_bot`
  );
  return { on: row?.on === true, switchedAt: iso(row?.switched_at ?? null), firstListedAt: iso(row?.first_listed_at ?? null) };
};

export const switchBot = async (em: EntityManager, on: boolean): Promise<void> => {
  await em.execute(`UPDATE bym.discord_bot SET "on" = ?, switched_at = now() WHERE "on" <> ?`, [on, on]);
};

export const markListed = async (em: EntityManager, now: number): Promise<void> => {
  await em.execute(`UPDATE bym.discord_bot SET first_listed_at = coalesce(first_listed_at, ?)`, [new Date(now)]);
};

/** True for the first caller of a month: the one that tells the owner. */
export const claimLimitNotice = async (em: EntityManager, month: string, which: UsedUp): Promise<boolean> => {
  const column = which === "share" ? "share_told_month" : "limit_told_month";
  return (await em.execute<unknown[]>(`UPDATE bym.discord_bot SET ${column} = ? WHERE ${column} <> ? RETURNING id`, [month, month])).length > 0;
};

/* ── Suggestions ────────────────────────────────────────────────────── */

export interface SuggestionFacts {
  readonly threadId: string;
  readonly title: string;
  readonly authorId: string | null;
  readonly postedAt: Date;
  readonly category: string;
  /** The owner's own tag, as it is on Discord. */
  readonly status: SuggestionStatus | null;
  /** It has a tag like "Done". */
  readonly done: boolean;
  readonly archived: boolean;
  /** Archived by Discord itself because nobody wrote. */
  readonly quiet: boolean;
}

/** Writes what Discord says about a post. A new one, or one with a new title, waits to be read. */
export const saveSuggestion = async (em: EntityManager, facts: SuggestionFacts): Promise<void> => {
  await em.execute(
    `INSERT INTO bym.discord_suggestion AS s (thread_id, title, author_id, posted_at, category, status, marked_done, archived, went_quiet)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (thread_id) DO UPDATE SET
       state = CASE WHEN s.title <> EXCLUDED.title AND s.state = 'read' THEN 'waiting' ELSE s.state END,
       title = CASE WHEN s.state = 'gone' THEN '' ELSE EXCLUDED.title END, category = EXCLUDED.category, status = EXCLUDED.status,
       marked_done = EXCLUDED.marked_done, archived = EXCLUDED.archived, went_quiet = EXCLUDED.went_quiet`,
    [facts.threadId, facts.title, facts.authorId, facts.postedAt, facts.category, facts.status, facts.done, facts.archived, facts.quiet]
  );
};

export const suggestionIds = async (em: EntityManager): Promise<string[]> =>
  (await em.execute<{ thread_id: string }[]>(`SELECT thread_id FROM bym.discord_suggestion`)).map((row) => row.thread_id);

/** Open posts already read: their reactions and words may have changed while the bot was away. */
export const openReadSuggestions = async (em: EntityManager): Promise<string[]> =>
  (
    await em.execute<{ thread_id: string }[]>(`SELECT thread_id FROM bym.discord_suggestion WHERE state = 'read' AND NOT archived ORDER BY posted_at DESC`)
  ).map((row) => row.thread_id);

const dropEmptyGroups = (em: EntityManager) =>
  em.execute(`DELETE FROM bym.discord_suggestion_group g WHERE NOT EXISTS (SELECT 1 FROM bym.discord_suggestion s WHERE s.group_id = g.id)`);

/** Both notes, one under the other. */
const joined = (column: string): string => `concat_ws(E'\\n', nullif(${column}, ''), ?::text)`;

/** A post goes: the owner's note on it moves to another post of the idea, or to the idea's record when it was the last. */
const keepNoteOf = async (em: EntityManager, threadId: string): Promise<void> => {
  const [row] = await em.execute<{ owner_note: string; group_id: string | null }[]>(`SELECT owner_note, group_id FROM bym.discord_suggestion WHERE thread_id = ?`, [threadId]);
  if (!row?.owner_note) return;
  await em.execute(`UPDATE bym.discord_suggestion SET owner_note = '' WHERE thread_id = ?`, [threadId]);
  if (row.group_id === null) return;
  const moved = await em.execute<unknown[]>(
    `UPDATE bym.discord_suggestion SET owner_note = ${joined("owner_note")}
      WHERE thread_id = (SELECT thread_id FROM bym.discord_suggestion WHERE group_id = ? AND thread_id <> ? AND state <> 'gone' ORDER BY posted_at, thread_id LIMIT 1) RETURNING 1`,
    [row.owner_note, row.group_id, threadId]
  );
  if (!moved.length) await em.execute(`UPDATE bym.discord_idea_record SET note = ${joined("note")} WHERE group_id = ?`, [row.owner_note, row.group_id]);
};

/** The owner's note on an idea (`g12`, or `t123` for a post not on a line yet); it replaces the one before. False: no such idea. */
export const saveIdeaNote = (em: EntityManager, key: string, note: string): Promise<boolean> =>
  em.transactional(async (tx) => {
    const posts = await tx.execute<{ thread_id: string }[]>(
      `SELECT thread_id FROM bym.discord_suggestion WHERE coalesce('g' || group_id, 't' || thread_id) = ? AND state <> 'gone' ORDER BY posted_at, thread_id FOR UPDATE`,
      [key]
    );
    if (!posts.length) return false;
    for (const [at, post] of posts.entries()) await tx.execute(`UPDATE bym.discord_suggestion SET owner_note = ? WHERE thread_id = ?`, [at === 0 ? note : "", post.thread_id]);
    return true;
  });

/** The thread is gone on Discord. */
export const deleteSuggestion = async (em: EntityManager, threadId: string): Promise<void> => {
  await keepRecordOf(em, threadId);
  await keepNoteOf(em, threadId);
  await em.execute(`DELETE FROM bym.discord_suggestion WHERE thread_id = ?`, [threadId]);
  await dropEmptyGroups(em);
};

/** The opening post was deleted while its thread stays: nothing made from its words is kept but the idea's record. */
export const forgetSuggestionWords = async (em: EntityManager, threadId: string): Promise<void> => {
  await keepRecordOf(em, threadId);
  await keepNoteOf(em, threadId);
  await em.execute(
    `UPDATE bym.discord_suggestion SET state = 'gone', title = '', summary = '', reason = '', suggested_status = NULL, version = NULL,
            author_id = NULL, group_id = NULL, words_hash = NULL WHERE thread_id = ?`,
    [threadId]
  );
  await dropEmptyGroups(em);
};

/** A post's words may have changed: read it again (nothing is asked when they turn out the same). */
export const requeueSuggestion = async (em: EntityManager, threadId: string): Promise<void> => {
  await em.execute(`UPDATE bym.discord_suggestion SET state = 'waiting', attempts = 0 WHERE thread_id = ? AND state <> 'gone'`, [threadId]);
};

export const saveReactions = async (em: EntityManager, threadId: string, reactions: number): Promise<void> => {
  await em.execute(`UPDATE bym.discord_suggestion SET reactions = ? WHERE thread_id = ? AND reactions <> ?`, [reactions, threadId, reactions]);
};

export interface WaitingSuggestion {
  readonly threadId: string;
  readonly title: string;
  readonly category: string;
  /** The owner's tag says the game has it by now. */
  readonly inGame: boolean;
  readonly authorId: string | null;
  readonly groupId: number | null;
  readonly wordsHash: string | null;
  readonly attempts: number;
}

/** Posts due to be read, newest first: what players want now comes before the backlog. */
export const waitingSuggestions = async (em: EntityManager, now: number, limit: number): Promise<WaitingSuggestion[]> =>
  (
    await em.execute<
      { thread_id: string; title: string; category: string; in_game: boolean; author_id: string | null; group_id: string | null; words_hash: string | null; attempts: number }[]
    >(
      `SELECT thread_id, title, category, marked_done OR coalesce(status = 'already_exists', false) AS in_game, author_id, group_id, words_hash, attempts
         FROM bym.discord_suggestion
        WHERE state = 'waiting' AND posted_at <= ? ORDER BY attempts, posted_at DESC LIMIT ?`,
      [new Date(now - SUGGESTION_SETTLE_MS), limit]
    )
  ).map((row) => ({
    threadId: row.thread_id,
    title: row.title,
    category: row.category,
    inGame: row.in_game,
    authorId: row.author_id,
    groupId: row.group_id === null ? null : Number(row.group_id),
    wordsHash: row.words_hash,
    attempts: Number(row.attempts),
  }));

/** Posts never read before that wait now. */
export const countBacklog = async (em: EntityManager): Promise<number> => {
  const [row] = await em.execute<{ n: string }[]>(`SELECT count(*) AS n FROM bym.discord_suggestion WHERE state = 'waiting' AND words_hash IS NULL`);
  return Number(row?.n ?? 0);
};

/** Nothing new in the words: back to how it was. */
export const keepReading = async (em: EntityManager, threadId: string): Promise<void> => {
  await em.execute(`UPDATE bym.discord_suggestion SET state = 'read', attempts = 0 WHERE thread_id = ? AND state = 'waiting'`, [threadId]);
};

export const countSuggestionTry = async (em: EntityManager, threadIds: readonly string[], most: number): Promise<void> => {
  if (threadIds.length === 0) return;
  await em.execute(
    `UPDATE bym.discord_suggestion SET attempts = attempts + 1, state = CASE WHEN attempts + 1 >= ? THEN 'failed' ELSE state END
      WHERE state = 'waiting' AND thread_id IN (${threadIds.map(() => "?").join(", ")})`,
    [most, ...threadIds]
  );
};

/** Every line on the list with the owner's status for it, if any of its posts has one. */
export const knownIdeas = async (em: EntityManager): Promise<KnownIdea[]> =>
  (
    await em.execute<{ id: string; title: string; status: SuggestionStatus | null }[]>(
      `SELECT g.id, g.title,
              (SELECT s.status FROM bym.discord_suggestion s WHERE s.group_id = g.id AND s.status IS NOT NULL ORDER BY s.posted_at DESC LIMIT 1) AS status
         FROM bym.discord_suggestion_group g ORDER BY g.id`
    )
  ).map((row) => ({ id: Number(row.id), line: row.title, status: row.status }));

export interface SuggestionReading {
  readonly threadId: string;
  readonly line: string;
  readonly status: SuggestionStatus | null;
  readonly version: string | null;
  readonly reason: string;
  readonly wordsHash: string;
  /** A line it joins, or null for one of its own. */
  readonly join: number | null;
}

/** Stores a reading and puts the post on its line; answers the line. A post that already has a line keeps it, and one the owner took out joins none. */
export const saveReading = (em: EntityManager, reading: SuggestionReading, now: number): Promise<number | null> =>
  em.transactional(async (tx) => {
    const [row] = await tx.execute<{ group_id: string | null; keep_apart: boolean }[]>(
      `SELECT group_id, keep_apart FROM bym.discord_suggestion WHERE thread_id = ? AND state <> 'gone' FOR UPDATE`,
      [reading.threadId]
    );
    if (!row) return null;
    let group = row.group_id === null ? null : Number(row.group_id);
    if (group === null && reading.join !== null && !row.keep_apart) {
      const [found] = await tx.execute<{ id: string }[]>(`SELECT id FROM bym.discord_suggestion_group WHERE id = ? FOR UPDATE`, [reading.join]);
      if (found) group = Number(found.id);
    }
    if (group === null) {
      const [made] = await tx.execute<{ id: string }[]>(`INSERT INTO bym.discord_suggestion_group (title, created_at) VALUES (?, ?) RETURNING id`, [
        reading.line,
        new Date(now),
      ]);
      group = Number(made!.id);
    } else {
      // A line with only this post on it says what the post says now.
      await tx.execute(
        `UPDATE bym.discord_suggestion_group SET title = ? WHERE id = ?
           AND NOT EXISTS (SELECT 1 FROM bym.discord_suggestion s WHERE s.group_id = ? AND s.thread_id <> ?)`,
        [reading.line, group, group, reading.threadId]
      );
    }
    await tx.execute(
      `UPDATE bym.discord_suggestion SET state = 'read', attempts = 0, summary = ?, suggested_status = ?, version = ?, reason = ?,
              words_hash = ?, group_id = ?, read_at = ? WHERE thread_id = ?`,
      [reading.line, reading.status, reading.version, reading.reason, reading.wordsHash, group, new Date(now), reading.threadId]
    );
    return group;
  });

/** The owner's click: this post is not the same idea. It gets its own line, for good. Answers both lines, or null when there is nothing to take apart. */
export const takeOutOfGroup = (em: EntityManager, threadId: string): Promise<[from: number, to: number] | null> =>
  em.transactional(async (tx) => {
    const [row] = await tx.execute<{ title: string; group_id: string; posts: string }[]>(
      `SELECT s.title, s.group_id, (SELECT count(*) FROM bym.discord_suggestion o WHERE o.group_id = s.group_id) AS posts
         FROM bym.discord_suggestion s WHERE s.thread_id = ? AND s.group_id IS NOT NULL FOR UPDATE`,
      [threadId]
    );
    if (!row || Number(row.posts) < 2) return null;
    const [made] = await tx.execute<{ id: string }[]>(`INSERT INTO bym.discord_suggestion_group (title) VALUES (?) RETURNING id`, [
      // The player's own title: Claude's line for it is the one it was wrongly put under.
      row.title,
    ]);
    await tx.execute(`UPDATE bym.discord_suggestion SET group_id = ?, keep_apart = true WHERE thread_id = ?`, [made!.id, threadId]);
    return [Number(row.group_id), Number(made!.id)];
  });

export const saveOwnerStatus = async (em: EntityManager, threadId: string, status: SuggestionStatus | null, done: boolean): Promise<void> => {
  await em.execute(`UPDATE bym.discord_suggestion SET status = ?, marked_done = ? WHERE thread_id = ?`, [status, done, threadId]);
};

export const hasSuggestion = async (em: EntityManager, threadId: string): Promise<boolean> =>
  (await em.execute<unknown[]>(`SELECT 1 FROM bym.discord_suggestion WHERE thread_id = ? AND state <> 'gone'`, [threadId])).length > 0;

/* ── Tickets ────────────────────────────────────────────────────────── */

/** Notes a ticket channel. `due`: read it now. A closed ticket that opens again counts as open. */
export const saveTicket = async (em: EntityManager, channelId: string, openedAt: Date, closed: boolean, due: Date | null): Promise<void> => {
  await em.execute(
    `INSERT INTO bym.discord_ticket AS t (channel_id, opened_at, closed_at, due_at, first_due_at) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (channel_id) DO UPDATE SET
       closed_at = CASE WHEN EXCLUDED.closed_at IS NULL THEN NULL ELSE coalesce(t.closed_at, EXCLUDED.closed_at) END,
       due_at = coalesce(t.due_at, EXCLUDED.due_at), first_due_at = coalesce(t.first_due_at, EXCLUDED.first_due_at)`,
    [channelId, openedAt, closed ? new Date() : null, due, due]
  );
};

export const closeTicket = async (em: EntityManager, channelId: string, now: number): Promise<void> => {
  await em.execute(`UPDATE bym.discord_ticket SET closed_at = ? WHERE channel_id = ? AND closed_at IS NULL`, [new Date(now), channelId]);
};

export const ticketIds = async (em: EntityManager, open = false): Promise<string[]> =>
  (await em.execute<{ channel_id: string }[]>(`SELECT channel_id FROM bym.discord_ticket ${open ? "WHERE closed_at IS NULL" : ""}`)).map((row) => row.channel_id);

/** A player wrote (or something was deleted): read the ticket once they are quiet, but never later than {@link TICKET_MAX_WAIT_MS} after the first new message. */
export const ticketHeard = async (em: EntityManager, channelId: string, now: number, quietMs: number, deleted = false): Promise<void> => {
  await em.execute(
    `UPDATE bym.discord_ticket SET words_deleted = words_deleted OR ?, first_due_at = coalesce(first_due_at, ?),
            due_at = least(?::timestamptz, coalesce(first_due_at, ?) + ?::int * interval '1 millisecond'), failed = false, attempts = 0
      WHERE channel_id = ?`,
    [deleted, new Date(now), new Date(now + quietMs), new Date(now), TICKET_MAX_WAIT_MS, channelId]
  );
};

export interface DueTicket {
  readonly channelId: string;
  readonly dueAt: Date;
  readonly attempts: number;
  readonly wordsHash: string | null;
  /** A message in it was deleted since it was read. */
  readonly wordsDeleted: boolean;
  readonly picturesRead: readonly string[];
  readonly pictures: string;
  readonly kind: TicketKind | null;
}

const list = (raw: unknown): string[] => {
  const value = typeof raw === "string" ? (JSON.parse(raw) as unknown) : raw;
  return Array.isArray(value) ? value.map(String) : [];
};

export const nextDueTicket = async (em: EntityManager, now: number): Promise<DueTicket | null> => {
  const [row] = await em.execute<
    { channel_id: string; due_at: Date | string; attempts: number; words_hash: string | null; words_deleted: boolean; pictures_read: unknown; pictures: string; kind: TicketKind | null }[]
  >(
    `SELECT channel_id, due_at, attempts, words_hash, words_deleted, pictures_read, pictures, kind FROM bym.discord_ticket
      WHERE due_at <= ? ORDER BY due_at LIMIT 1`,
    [new Date(now)]
  );
  return row
    ? {
        channelId: row.channel_id,
        dueAt: new Date(row.due_at),
        attempts: Number(row.attempts),
        wordsHash: row.words_hash,
        wordsDeleted: row.words_deleted,
        picturesRead: list(row.pictures_read),
        pictures: row.pictures,
        kind: row.kind,
      }
    : null;
};

/** The next moment a ticket and a suggestion are due; null while none waits. */
export const nextDueAt = async (em: EntityManager): Promise<{ ticket: number | null; suggestion: number | null }> => {
  const [row] = await em.execute<{ ticket: Date | string | null; post: Date | string | null }[]>(
    `SELECT (SELECT min(due_at) FROM bym.discord_ticket) AS ticket,
            (SELECT min(posted_at) FROM bym.discord_suggestion WHERE state = 'waiting') AS post`
  );
  return {
    ticket: row?.ticket ? new Date(row.ticket).getTime() : null,
    suggestion: row?.post ? new Date(row.post).getTime() + SUGGESTION_SETTLE_MS : null,
  };
};

/** SQL: no longer due, unless a player wrote while it was being read. */
const SETTLED = `words_deleted = words_deleted AND due_at <> ?, due_at = CASE WHEN due_at = ? THEN NULL ELSE due_at END, first_due_at = CASE WHEN due_at = ? THEN NULL ELSE first_due_at END`;

export const settleTicket = async (em: EntityManager, ticket: DueTicket): Promise<void> => {
  await em.execute(`UPDATE bym.discord_ticket SET ${SETTLED}, attempts = 0 WHERE channel_id = ?`, [ticket.dueAt, ticket.dueAt, ticket.dueAt, ticket.channelId]);
};

/** One more failed reading: tried again at `retryAt`, or shown unread after the last. */
export const ticketTryFailed = async (em: EntityManager, ticket: DueTicket, most: number, retryAt: number): Promise<void> => {
  if (ticket.attempts + 1 >= most) {
    await em.execute(`UPDATE bym.discord_ticket SET ${SETTLED}, failed = true, changed_at = now() WHERE channel_id = ?`, [ticket.dueAt, ticket.dueAt, ticket.dueAt, ticket.channelId]);
  } else {
    await em.execute(`UPDATE bym.discord_ticket SET attempts = attempts + 1, due_at = ? WHERE channel_id = ? AND due_at = ?`, [new Date(retryAt), ticket.channelId, ticket.dueAt]);
  }
};

/** Deletes a Discord bug report the owner has not touched. Answers whether it did. */
const dropUntouchedReport = async (tx: EntityManager, id: number): Promise<boolean> =>
  (await tx.execute<unknown[]>(`DELETE FROM bym.bug_report r WHERE r.id = ? AND r.source = 'discord' AND ${UNTOUCHED} RETURNING r.id`, [id])).length > 0;

/** Stores what a ticket is about; a bug is on the bug report list too. */
export const saveTicketReading = (
  em: EntityManager,
  ticket: DueTicket,
  answer: TicketReading,
  wordsHash: string,
  picturesRead: readonly string[],
  now: number
): Promise<void> =>
  em.transactional(async (tx) => {
    const reason = criticalReasonOf(answer);
    const [row] = await tx.execute<{ bug_report_id: string | null }[]>(
      `SELECT bug_report_id FROM bym.discord_ticket WHERE channel_id = ? FOR UPDATE`,
      [ticket.channelId]
    );
    // Deleted on Discord while Claude read it: nothing is kept.
    if (!row) return;
    let report = row.bug_report_id === null ? null : Number(row.bug_report_id);
    let { kind } = answer;
    if (kind !== "bug" && report !== null) {
      // Once the owner has worked on it, it stays a bug report.
      if (await dropUntouchedReport(tx, report)) report = null;
      else kind = "bug";
    }
    if (kind === "bug") {
      const words = `${answer.title}\n\n${answer.summary}`;
      if (report === null) {
        const [made] = await tx.execute<{ id: string }[]>(
          `INSERT INTO bym.bug_report (message, source, created_at) VALUES (?, 'discord', ?) RETURNING id`,
          [words, new Date(now)]
        );
        report = Number(made!.id);
      } else await tx.execute(`UPDATE bym.bug_report SET message = ? WHERE id = ?`, [words, report]);
    }
    await tx.execute(
      `UPDATE bym.discord_ticket SET ${SETTLED}, attempts = 0, failed = false, words_hash = ?, pictures_read = ?::jsonb, kind = ?, title = ?,
              summary = ?, pictures = ?, sure = ?, bug_report_id = ?, changed_at = ? WHERE channel_id = ?`,
      [
        ticket.dueAt,
        ticket.dueAt,
        ticket.dueAt,
        wordsHash,
        JSON.stringify(picturesRead),
        kind,
        answer.title,
        answer.summary,
        answer.pictures,
        answer.sure,
        report,
        new Date(now),
        ticket.channelId,
      ]
    );
    await noteReading(tx, ticket.channelId, { reason, title: answer.title, report }, now);
  });

/** Every word a player wrote in the ticket is deleted: so is what was made from them. The row stays while the channel does. */
export const forgetTicketWords = (em: EntityManager, channelId: string): Promise<void> =>
  em.transactional(async (tx) => {
    const [row] = await tx.execute<{ bug_report_id: string | null }[]>(`SELECT bug_report_id FROM bym.discord_ticket WHERE channel_id = ? FOR UPDATE`, [channelId]);
    if (!row) return;
    if (row.bug_report_id !== null && !(await dropUntouchedReport(tx, Number(row.bug_report_id)))) {
      await tx.execute(`UPDATE bym.bug_report SET message = 'The player deleted their messages.' WHERE id = ?`, [row.bug_report_id]);
    }
    await tx.execute(
      `UPDATE bym.discord_ticket SET kind = NULL, title = '', summary = '', pictures = '', pictures_read = '[]'::jsonb, words_hash = NULL,
              bug_report_id = NULL, failed = false, words_deleted = false, player_userid = NULL, finding = '', finding_at = NULL WHERE channel_id = ?`,
      [channelId]
    );
    await forgetTitle(tx, channelId);
    // What Claude and the lead made of those words goes too; that it was handed over stays.
    await tx.execute(
      `UPDATE bym.desk_case SET ask_state = 'none', why = '', due_at = NULL, by_owner = false, answer = NULL, group_id = NULL, hand_facts = NULL, hand_note = '', hand_words = '' WHERE ticket_id = ?`,
      [channelId]
    );
  });

/** The ticket is gone on Discord ({@link KEEP_BUG_AFTER_TICKET_DELETED} says what stays of a bug). A critical mark stays as it is. */
export const deleteTicket = (em: EntityManager, channelId: string): Promise<void> =>
  em.transactional(async (tx) => {
    const [row] = await tx.execute<{ bug_report_id: string | null }[]>(`DELETE FROM bym.discord_ticket WHERE channel_id = ? RETURNING bug_report_id`, [channelId]);
    if (row?.bug_report_id && !KEEP_BUG_AFTER_TICKET_DELETED) await tx.execute(`DELETE FROM bym.bug_report WHERE id = ?`, [row.bug_report_id]);
  });

/** The game names of the accounts linked to these Discord accounts, to take out of the text. */
export const gameNamesOf = async (em: EntityManager, discordIds: readonly string[]): Promise<string[]> => {
  const ids = [...new Set(discordIds)];
  if (ids.length === 0) return [];
  const rows = await em.execute<{ username: string }[]>(
    `SELECT username FROM bym."user" WHERE discord_id IN (${ids.map(() => "?").join(", ")})`,
    ids
  );
  return rows.map((row) => row.username);
};

/**
 * The accounts a ticket's player may have: the one linked to their Discord
 * account, and those with a name they gave as their own.
 */
export const accountsOf = async (
  em: EntityManager,
  discordId: string | null,
  names: readonly string[]
): Promise<{ readonly userid: number; readonly username: string }[]> => {
  if (discordId === null && names.length === 0) return [];
  const rows = await em.execute<{ userid: number; username: string }[]>(
    `SELECT userid, username FROM bym."user" WHERE discord_id = ? ${names.length ? `OR lower(username) IN (${names.map(() => "lower(?)").join(", ")})` : ""} LIMIT 10`,
    [discordId, ...names]
  );
  return rows.map((row) => ({ userid: Number(row.userid), username: row.username }));
};

/** Whose ticket it is; null when nothing or more than one account fits. */
export const saveTicketPlayer = async (em: EntityManager, channelId: string, userid: number | null): Promise<void> => {
  await em.execute(`UPDATE bym.discord_ticket SET player_userid = ? WHERE channel_id = ? AND player_userid IS DISTINCT FROM ?`, [userid, channelId, userid]);
};
