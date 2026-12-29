import type { EntityManager } from "@mikro-orm/postgresql";

import { CRITICAL_ALERTS_PER_HOUR, TICKET_OVERDUE_MS } from "../../config/DiscordBotConfig.js";
import type { BotStatus } from "./bot.js";
import type { TicketReading, TicketKind } from "./claude.js";
import { channelLink } from "./types.js";
import { cleaner, plainLine } from "./words.js";

/**
 * Critical tickets (owner, 29 Dec 2026): lost progress or Shiny, a player who
 * cannot sign in or play, a bug that can be used to cheat, or many players
 * with the same problem. The bot marks the first three from a ticket's words;
 * the last cannot be seen in one ticket, so only the owner or the lead sets
 * it. They can mark a report from the game too: its id here is `report-12`.
 *
 * An open one blocks a release until the lead sets it to solved or not
 * critical. Nothing on Discord does that: the mark has its own row, which
 * stays when the ticket is closed or deleted. The bot marks a ticket once and
 * never moves a state afterwards.
 */

export const CRITICAL_REASONS = ["lost_progress", "cannot_play", "cheat_bug", "many_players"] as const;
export type CriticalReason = (typeof CRITICAL_REASONS)[number];
export const CRITICAL_STATES = ["open", "solved", "not_critical"] as const;
export type CriticalState = (typeof CRITICAL_STATES)[number];

export const REASON_WORDS: Readonly<Record<CriticalReason, string>> = {
  lost_progress: "Lost progress or Shiny",
  cannot_play: "Cannot sign in or play",
  cheat_bug: "A bug that can be used to cheat",
  many_players: "Many players have the same problem",
};

/** The kinds of ticket each reason can come from. Anything else does not fit together, so it is not believed. */
const FITS: Readonly<Record<Exclude<CriticalReason, "many_players">, readonly TicketKind[]>> = {
  lost_progress: ["bug", "account", "payment"],
  cannot_play: ["bug", "account"],
  cheat_bug: ["bug", "player_report"],
};

export const criticalReasonOf = ({ kind, critical }: Pick<TicketReading, "kind" | "critical">): CriticalReason | null =>
  critical !== "no" && FITS[critical].includes(kind) ? critical : null;

const iso = (raw: Date | string | null): string | null => (raw === null ? null : new Date(raw).toISOString());

/* ── The bot's mark ─────────────────────────────────────────────────── */

/** After a reading: marks a critical ticket, once. One that has a mark only gets the new title and report. */
export const noteReading = async (
  tx: EntityManager,
  channelId: string,
  reading: { reason: CriticalReason | null; title: string; report: number | null },
  now: number
): Promise<void> => {
  if (reading.reason === null) {
    await tx.execute(`UPDATE bym.discord_ticket_critical SET title = ?, bug_report_id = ? WHERE channel_id = ?`, [reading.title, reading.report, channelId]);
    return;
  }
  await tx.execute(
    `INSERT INTO bym.discord_ticket_critical (channel_id, reason, title, bug_report_id, marked_by, marked_at) VALUES (?, ?, ?, ?, 'bot', ?)
     ON CONFLICT (channel_id) DO UPDATE SET title = EXCLUDED.title, bug_report_id = EXCLUDED.bug_report_id`,
    [channelId, reading.reason, reading.title, reading.report, new Date(now)]
  );
};

export const forgetTitle = async (tx: EntityManager, channelId: string): Promise<void> => {
  await tx.execute(`UPDATE bym.discord_ticket_critical SET title = '' WHERE channel_id = ?`, [channelId]);
};

/* ── Telling the owner ──────────────────────────────────────────────── */

export interface Untold {
  readonly channelId: string;
  readonly title: string;
  readonly reason: CriticalReason;
}

const UNTOLD = `state = 'open' AND marked_by = 'bot' AND told_at IS NULL`;

export const hasUntold = async (em: EntityManager): Promise<boolean> =>
  (await em.execute<unknown[]>(`SELECT 1 FROM bym.discord_ticket_critical WHERE ${UNTOLD} LIMIT 1`)).length > 0;

/**
 * The critical tickets the owner has not been told of, marked as told before
 * the message goes, so no ticket is ever told twice. After
 * {@link CRITICAL_ALERTS_PER_HOUR} messages in an hour they wait until
 * `waitUntil` and then go in one message together.
 */
export const takeUntold = (em: EntityManager, now: number): Promise<{ tickets: Untold[]; waitUntil: number | null }> =>
  em.transactional(async (tx) => {
    const HOUR = 3_600_000;
    const sent = await tx.execute<{ told_at: Date | string }[]>(
      `SELECT DISTINCT told_at FROM bym.discord_ticket_critical WHERE told_at > ? ORDER BY told_at`,
      [new Date(now - HOUR)]
    );
    if (sent.length >= CRITICAL_ALERTS_PER_HOUR) return { tickets: [], waitUntil: new Date(sent[0]!.told_at).getTime() + HOUR };
    const rows = await tx.execute<{ channel_id: string; title: string; reason: CriticalReason }[]>(
      `UPDATE bym.discord_ticket_critical SET told_at = ? WHERE ${UNTOLD} RETURNING channel_id, title, reason`,
      [new Date(now)]
    );
    return { tickets: rows.map((row) => ({ channelId: row.channel_id, title: row.title, reason: row.reason })), waitUntil: null };
  });

/** The message did not go out: these wait again. */
export const giveBack = async (em: EntityManager, tickets: readonly Untold[]): Promise<void> => {
  await em.execute(
    `UPDATE bym.discord_ticket_critical SET told_at = NULL WHERE channel_id IN (${tickets.map(() => "?").join(", ")})`,
    tickets.map((ticket) => ticket.channelId)
  );
};

const LISTED = 10;

/** The owner's message: the bot's own short title, the reason and the link; nothing a player could have made a link of. */
export const criticalMessage = (tickets: readonly Untold[], guildId: string): string => {
  const title = (ticket: Untold) =>
    ticket.title.replace(/\S*:\/\/\S*|\b[\w-]+(?:\.[\w-]+)*\.[a-z]{2,}\b(?:\/\S*)?/gi, "[link]") || "The player deleted their messages";
  const one = (ticket: Untold) => `${title(ticket)}\n${REASON_WORDS[ticket.reason]}. ${channelLink(guildId, ticket.channelId)}`;
  if (tickets.length === 1) return `Critical Discord ticket: ${one(tickets[0]!)}`;
  const more = tickets.length - LISTED;
  return [`${tickets.length} critical Discord tickets:`, ...tickets.slice(0, LISTED).map(one), ...(more > 0 ? [`And ${more} more.`] : [])].join("\n\n");
};

/* ── What the lead reads ────────────────────────────────────────────── */

export interface CriticalMark {
  readonly state: CriticalState;
  readonly reason: CriticalReason | null;
  readonly note: string;
  readonly markedBy: "bot" | "lead" | "owner";
  readonly markedAt: string;
  readonly setAt: string | null;
}

export interface LeadTicket {
  readonly id: string;
  /** "" for a report from the game (its id is `report-12`), which the owner or the lead can mark too. */
  readonly url: string;
  /** Null: not read. */
  readonly kind: TicketKind | null;
  readonly title: string;
  readonly summary: string;
  readonly pictures: string;
  readonly sure: boolean;
  /** Claude gave no usable answer: look on Discord. */
  readonly failed: boolean;
  readonly waiting: boolean;
  readonly openedAt: string | null;
  readonly changedAt: string | null;
  readonly closedAt: string | null;
  /** Deleted on Discord; only the critical mark is left. */
  readonly gone: boolean;
  readonly bugReportId: number | null;
  /** The player's account, when that is certain. */
  readonly player: { readonly userid: number; readonly username: string } | null;
  readonly finding: string;
  readonly critical: CriticalMark | null;
}

interface TicketRow {
  id: string;
  gone: boolean;
  kind: TicketKind | null;
  title: string | null;
  summary: string | null;
  pictures: string | null;
  sure: boolean | null;
  failed: boolean | null;
  due_at: Date | string | null;
  opened_at: Date | string | null;
  changed_at: Date | string | null;
  closed_at: Date | string | null;
  bug_report_id: string | null;
  finding: string | null;
  userid: number | null;
  username: string | null;
  state: CriticalState | null;
  reason: CriticalReason | null;
  note: string;
  marked_by: "bot" | "lead" | "owner";
  marked_at: Date | string;
  set_at: Date | string | null;
}

const COLUMNS = `coalesce(t.channel_id, c.channel_id) AS id, t.channel_id IS NULL AND (c.channel_id NOT LIKE 'report-%' OR c.bug_report_id IS NULL) AS gone, t.kind, coalesce(nullif(t.title, ''), c.title) AS title,
  t.summary, t.pictures, t.sure, t.failed, t.due_at, t.opened_at, t.changed_at, t.closed_at, coalesce(t.bug_report_id, c.bug_report_id) AS bug_report_id,
  t.finding, u.userid, u.username, c.state, c.reason, c.note, c.marked_by, c.marked_at, c.set_at`;
const TICKETS = `bym.discord_ticket t LEFT JOIN bym.discord_ticket_critical c ON c.channel_id = t.channel_id LEFT JOIN bym."user" u ON u.userid = t.player_userid`;
const MARKS = `bym.discord_ticket_critical c LEFT JOIN bym.discord_ticket t ON t.channel_id = c.channel_id LEFT JOIN bym."user" u ON u.userid = t.player_userid`;

const ticketOf = (row: TicketRow, guildId: string): LeadTicket => ({
  id: row.id,
  url: row.id.startsWith("report-") ? "" : channelLink(guildId, row.id),
  kind: row.kind,
  title: row.title ?? "",
  summary: row.summary ?? "",
  pictures: row.pictures ?? "",
  sure: row.sure ?? true,
  failed: row.failed ?? false,
  waiting: row.due_at !== null,
  openedAt: iso(row.opened_at),
  changedAt: iso(row.changed_at),
  closedAt: iso(row.closed_at),
  gone: row.gone,
  bugReportId: row.bug_report_id === null ? null : Number(row.bug_report_id),
  player: row.userid === null || row.username === null ? null : { userid: Number(row.userid), username: row.username },
  finding: row.finding ?? "",
  critical:
    row.state === null
      ? null
      : { state: row.state, reason: row.reason, note: row.note, markedBy: row.marked_by, markedAt: iso(row.marked_at)!, setAt: iso(row.set_at) },
});

const PAGE = 100;

/** Every open critical ticket, longest open first, whatever its age and also when it is gone from Discord. */
export const openCritical = async (em: EntityManager, guildId: string): Promise<LeadTicket[]> =>
  (await em.execute<TicketRow[]>(`SELECT ${COLUMNS} FROM ${MARKS} WHERE c.state = 'open' ORDER BY c.marked_at LIMIT 500`)).map((row) => ticketOf(row, guildId));

/** Tickets opened or with news since a time, newest first. */
export const ticketsSince = async (em: EntityManager, guildId: string, since: Date, offset = 0): Promise<{ tickets: LeadTicket[]; more: boolean }> => {
  const rows = await em.execute<TicketRow[]>(
    `SELECT ${COLUMNS} FROM ${TICKETS} WHERE coalesce(t.changed_at, t.opened_at) >= ? OR t.opened_at >= ?
      ORDER BY coalesce(t.changed_at, t.opened_at) DESC, t.channel_id LIMIT ${PAGE + 1} OFFSET ?`,
    [since, since, offset]
  );
  return { tickets: rows.slice(0, PAGE).map((row) => ticketOf(row, guildId)), more: rows.length > PAGE };
};

/* ── What the lead sets ─────────────────────────────────────────────── */

export type TicketRefusal = "notFound" | "needsReason" | "needsNote" | "notMarked";

const MAX_NOTE = 300;
export const MAX_FINDING = 1500;

/** The player's name is not kept in words that outlive the ticket's row. */
const nameOf = async (tx: EntityManager, channelId: string): Promise<string[]> =>
  (
    await tx.execute<{ username: string }[]>(
      `SELECT u.username FROM bym.discord_ticket t JOIN bym."user" u ON u.userid = t.player_userid WHERE t.channel_id = ?`,
      [channelId]
    )
  ).map((row) => row.username);

/** Moves a ticket's critical state, or marks one the bot did not. `tx`: a transaction. */
export const setCritical = async (
  tx: EntityManager,
  channelId: string,
  change: { state: CriticalState; reason?: CriticalReason; note?: string },
  now: number,
  by: "lead" | "owner" = "lead"
): Promise<TicketRefusal | null> => {
  const [mark] = await tx.execute<{ reason: CriticalReason | null }[]>(`SELECT reason FROM bym.discord_ticket_critical WHERE channel_id = ? FOR UPDATE`, [channelId]);
  // A report from the game has no title of its own, and none of its player's words are kept here.
  const [, report] = /^report-(\d+)$/.exec(channelId) ?? [];
  const [ticket] = await tx.execute<{ title: string; bug_report_id: string | null }[]>(
    report ? `SELECT 'Bug report ' || id AS title, id AS bug_report_id FROM bym.bug_report WHERE id = ? AND source = 'game'` : `SELECT title, bug_report_id FROM bym.discord_ticket WHERE channel_id = ?`,
    [report ?? channelId]
  );
  if (!mark && !ticket) return "notFound";
  if (!mark && change.state === "solved") return "notMarked";
  if (change.state === "open" && !change.reason && !mark?.reason) return "needsReason";
  const note = plainLine(change.note ?? "", MAX_NOTE, cleaner(await nameOf(tx, channelId)));
  // Unblocking a release always says why.
  if (change.state !== "open" && !note) return "needsNote";
  const at = new Date(now);
  await tx.execute(
    `INSERT INTO bym.discord_ticket_critical AS c (channel_id, state, reason, title, note, marked_by, marked_at, set_at, bug_report_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (channel_id) DO UPDATE SET state = EXCLUDED.state, reason = coalesce(EXCLUDED.reason, c.reason), note = EXCLUDED.note, set_at = EXCLUDED.set_at`,
    [channelId, change.state, change.reason ?? null, ticket?.title ?? "", note, by, at, at, ticket?.bug_report_id ?? null]
  );
  return null;
};

/** Puts the lead's facts and proposed fix on a ticket (empty takes them off). They go with the ticket's row. */
export const setFinding = async (tx: EntityManager, channelId: string, finding: string, now: number): Promise<TicketRefusal | null> =>
  (
    await tx.execute<unknown[]>(`UPDATE bym.discord_ticket SET finding = ?, finding_at = ? WHERE channel_id = ? RETURNING channel_id`, [
      finding,
      finding ? new Date(now) : null,
      channelId,
    ])
  ).length > 0
    ? null
    : "notFound";

/** A finding as it is stored: plain text with its line breaks, or null when it is too long. */
export const cleanFinding = (raw: string): string | null => {
  const text = raw
    .replace(/\r\n?/g, "\n")
    .replace(/[^\P{C}\n]/gu, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return text.length <= MAX_FINDING ? text : null;
};

/* ── Before a release ───────────────────────────────────────────────── */

export interface ReleaseCheck {
  /** `unknown`: nothing critical is known, but the bot may have missed some. */
  readonly verdict: "clear" | "blocked" | "unknown";
  readonly critical: readonly LeadTicket[];
  /** Why the bot may have missed tickets, in plain words. */
  readonly doubts: readonly string[];
  /** Tickets nobody has judged: Claude could not read them. */
  readonly unread: readonly { readonly id: string; readonly url: string }[];
  /** When the answer changes by itself, because a ticket will have waited too long to be read; null: it does not. */
  readonly changesAt: string | null;
}

/** Why the bot may not know of every ticket, or null. */
const lineDoubt = (off: string | null, on: boolean, readsTickets: boolean, live: BotStatus | null): string | null => {
  if (off !== null) return `The Discord bot is off: ${off}.`;
  if (!on) return "The Discord bot is switched off.";
  if (!readsTickets) return "The Discord bot is not set up to read tickets.";
  if (!live) return "No game server is connected to Discord.";
  if (live.state !== "connected") return "The Discord bot is not connected to Discord.";
  if (!live.ticketsSeen) return "The Discord bot has not gone through all the tickets.";
  return null;
};

export const releaseCheck = async (
  em: EntityManager,
  guildId: string,
  bot: { readonly off: string | null; readonly on: boolean; readonly readsTickets: boolean; readonly live: BotStatus | null },
  now: number
): Promise<ReleaseCheck> => {
  const critical = await openCritical(em, guildId);
  // A ticket with a critical state was judged, whatever the bot could read of it.
  const pending = await em.execute<{ channel_id: string; failed: boolean; never_read: boolean; first_due_at: Date | string | null }[]>(
    `SELECT t.channel_id, t.failed, t.words_hash IS NULL AS never_read, t.first_due_at FROM bym.discord_ticket t
      WHERE (t.failed OR t.due_at IS NOT NULL) AND NOT EXISTS (SELECT 1 FROM bym.discord_ticket_critical c WHERE c.channel_id = t.channel_id)
      ORDER BY t.opened_at`
  );
  const unread = pending.filter((row) => row.failed);
  const waiting = pending.filter((row) => !row.failed);
  const late = waiting.filter((row) => row.first_due_at !== null && new Date(row.first_due_at).getTime() < now - TICKET_OVERDUE_MS);
  const nextLate = waiting
    .filter((row) => !late.includes(row) && row.first_due_at !== null)
    .map((row) => new Date(row.first_due_at!).getTime() + TICKET_OVERDUE_MS)
    .sort((a, b) => a - b)[0];
  const line = lineDoubt(bot.off, bot.on, bot.readsTickets, bot.live);
  const stuck = bot.live?.halt ? waiting.length : late.length;
  // One read before and heard from again was judged once; one never read may be anything.
  const fresh = stuck ? 0 : waiting.filter((row) => row.never_read).length;
  const doubts = [
    line,
    stuck ? `${stuck === 1 ? "One ticket waits" : `${stuck} tickets wait`} to be read and the bot is not getting to ${stuck === 1 ? "it" : "them"}.` : null,
    fresh ? `${fresh === 1 ? "A new ticket is" : `${fresh} new tickets are`} about to be read. Ask again in ten minutes.` : null,
    unread.length ? `The bot could not read ${unread.length === 1 ? "one ticket" : `${unread.length} tickets`}.` : null,
  ].filter((doubt) => doubt !== null);
  return {
    verdict: critical.length ? "blocked" : doubts.length ? "unknown" : "clear",
    critical,
    doubts,
    unread: unread.map((row) => ({ id: row.channel_id, url: channelLink(guildId, row.channel_id) })),
    changesAt: nextLate === undefined ? null : new Date(nextLate + 1000).toISOString(),
  };
};
