import type { EntityManager } from "@mikro-orm/postgresql";

import type { DiscordBotConfig } from "../../config/DiscordBotConfig.js";
import { MONTHLY_LIMIT_MICROS } from "../../config/ServiceAccountConfig.js";
import { spentMicros } from "../serviceAccount/budget.js";
import { STATUS_KEY, type BotRedis, type BotStatus } from "./bot.js";
import { SUGGESTION_STATUSES, type SuggestionStatus, type TicketKind } from "./claude.js";
import { DiscordError, type DiscordRest } from "./rest.js";
import * as store from "./store.js";
import { readTags, statusOfTag } from "./tags.js";
import { channelLink } from "./types.js";

/** What the dashboard shows of the Discord bot, and the owner's clicks (`controllers/admin/discordBot.ts`). */

const iso = (raw: Date | string | number | null): string | null => (raw === null ? null : new Date(raw).toISOString());

/* ── The panel ──────────────────────────────────────────────────────── */

export interface BotPanel {
  readonly on: boolean;
  /** Why it cannot run on this server, or null. */
  readonly notSetUp: string | null;
  /** Null while no server is connected. */
  readonly live: (Omit<BotStatus, "lastEventAt" | "lastReadAt"> & { readonly lastEventAt: string | null; readonly lastReadAt: string | null }) | null;
  readonly waiting: { readonly suggestions: number; readonly tickets: number };
  /** Dollars this month (UTC): the bot's own, and everything under the shared limit. */
  readonly spent: { readonly bot: number; readonly all: number; readonly limit: number };
}

export const botPanel = async (em: EntityManager, redis: BotRedis, notSetUp: string | null, now: number): Promise<BotPanel> => {
  const { on } = await store.readBot(em);
  let live: BotPanel["live"] = null;
  if (on && notSetUp === null) {
    try {
      const raw = await redis.send("GET", [STATUS_KEY]);
      if (typeof raw === "string") {
        const status = JSON.parse(raw) as BotStatus;
        live = { ...status, lastEventAt: iso(status.lastEventAt), lastReadAt: iso(status.lastReadAt) };
      }
    } catch {
      // Redis being away only hides the live line.
    }
  }
  const [counts] = await em.execute<{ suggestions: string; tickets: string; bot: string | null }[]>(
    `SELECT (SELECT count(*) FROM bym.discord_suggestion WHERE state = 'waiting' AND words_hash IS NULL) AS suggestions,
            (SELECT count(*) FROM bym.discord_ticket WHERE due_at IS NOT NULL) AS tickets,
            (SELECT sum(coalesce(actual_micros, reserved_micros)) FROM bym.service_usage WHERE month = ? AND used_for = 'discord') AS bot`,
    [new Date(now).toISOString().slice(0, 7)]
  );
  return {
    on,
    notSetUp,
    live,
    waiting: { suggestions: Number(counts?.suggestions ?? 0), tickets: Number(counts?.tickets ?? 0) },
    spent: { bot: Number(counts?.bot ?? 0) / 1e6, all: (await spentMicros(em, now)) / 1e6, limit: MONTHLY_LIMIT_MICROS / 1e6 },
  };
};

/* ── Suggestions ────────────────────────────────────────────────────── */

/** `open`: at least one post has no status tag yet. */
export const SUGGESTION_FILTERS = ["open", "all", ...SUGGESTION_STATUSES] as const;
export type SuggestionFilter = (typeof SUGGESTION_FILTERS)[number];
export const isSuggestionFilter = (value: unknown): value is SuggestionFilter => (SUGGESTION_FILTERS as readonly unknown[]).includes(value);

export interface SuggestionPost {
  readonly threadId: string;
  readonly title: string;
  readonly url: string;
  readonly postedAt: string;
  readonly category: string;
  /** The owner's tag on Discord. */
  readonly status: SuggestionStatus | null;
  readonly archived: boolean;
  readonly reactions: number;
  /** `waiting` with a summary: read before and looked at again. */
  readonly state: "waiting" | "read" | "failed";
  /** For a post without a status tag: what the bot suggests (null: it is not sure), and why. */
  readonly suggested: { readonly status: SuggestionStatus | null; readonly reason: string; readonly version: string | null } | null;
}

export interface SuggestionLine {
  readonly key: string;
  readonly title: string;
  /** Different players who asked. */
  readonly players: number;
  readonly reactions: number;
  readonly posts: readonly SuggestionPost[];
}

export interface SuggestionList {
  readonly lines: readonly SuggestionLine[];
  readonly counts: Readonly<Record<SuggestionFilter, number>>;
  readonly more: boolean;
}

const STATUS_NAMES: Readonly<Record<SuggestionStatus, string>> = {
  not_doing: "Not doing",
  already_exists: "Already exists",
  planned: "Planned",
  under_review: "Under review",
};

const PAGE = 50;

/** One row per line of the list. A post not read yet, or taken off its line, is a line by itself. */
const LINES = `SELECT coalesce('g' || group_id, 't' || thread_id) AS key, min(group_id) AS group_id, count(DISTINCT coalesce(author_id, thread_id)) AS players,
    sum(reactions) AS reactions, max(posted_at) AS newest, bool_or(status IS NULL) AS open,
    ${SUGGESTION_STATUSES.map((status) => `coalesce(bool_or(status = '${status}'), false) AS ${status}`).join(", ")}
  FROM bym.discord_suggestion WHERE state <> 'gone' GROUP BY 1`;

/** The list, most asked for first, or newest first. */
export const listSuggestions = async (
  em: EntityManager,
  guildId: string,
  query: { filter?: SuggestionFilter; sort?: "wanted" | "newest"; offset?: number } = {}
): Promise<SuggestionList> => {
  const filter = query.filter ?? "open";
  const [counts] = await em.execute<Record<string, string>[]>(
    `SELECT count(*) AS "all", ${["open", ...SUGGESTION_STATUSES].map((name) => `count(*) FILTER (WHERE l.${name}) AS ${name}`).join(", ")} FROM (${LINES}) l`
  );
  const rows = await em.execute<{ key: string; players: string; reactions: string }[]>(
    `SELECT l.key, l.players, l.reactions FROM (${LINES}) l ${filter === "all" ? "" : `WHERE l.${filter}`}
      ORDER BY ${query.sort === "newest" ? "l.newest DESC" : "l.players + l.reactions DESC, l.newest DESC"}, l.key LIMIT ${PAGE + 1} OFFSET ?`,
    [Math.max(0, Math.floor(query.offset ?? 0))]
  );
  const page = rows.slice(0, PAGE);
  const posts = page.length
    ? await em.execute<
        {
          key: string;
          group_title: string | null;
          thread_id: string;
          title: string;
          summary: string;
          posted_at: Date | string;
          category: string;
          status: SuggestionStatus | null;
          archived: boolean;
          reactions: number;
          state: "waiting" | "read" | "failed";
          suggested_status: SuggestionStatus | null;
          reason: string;
          version: string | null;
        }[]
      >(
        `SELECT coalesce('g' || s.group_id, 't' || s.thread_id) AS key, g.title AS group_title, s.thread_id, s.title, s.summary, s.posted_at, s.category,
                s.status, s.archived, s.reactions, s.state, s.suggested_status, s.reason, s.version
           FROM bym.discord_suggestion s LEFT JOIN bym.discord_suggestion_group g ON g.id = s.group_id
          WHERE s.state <> 'gone' AND coalesce('g' || s.group_id, 't' || s.thread_id) IN (${page.map(() => "?").join(", ")})
          ORDER BY s.posted_at DESC`,
        page.map((row) => row.key)
      )
    : [];
  const lines = page.map((row): SuggestionLine => {
    const own = posts.filter((post) => post.key === row.key);
    // The owner's word on one post of a line goes for the others too, before anything Claude thinks.
    const decided = own.find((post) => post.status !== null)?.status ?? null;
    return {
      key: row.key,
      title: own[0]?.group_title ?? own[0]?.title ?? "",
      players: Number(row.players),
      reactions: Number(row.reactions),
      posts: own.map((post) => ({
        threadId: post.thread_id,
        title: post.title,
        url: channelLink(guildId, post.thread_id),
        postedAt: iso(post.posted_at)!,
        category: post.category,
        status: post.status,
        archived: post.archived,
        reactions: Number(post.reactions),
        state: post.state,
        suggested:
          post.status !== null || post.summary === ""
            ? null
            : decided
              ? { status: decided, reason: `You gave the same idea the tag "${STATUS_NAMES[decided]}".`, version: null }
              : { status: post.suggested_status, reason: post.reason, version: post.version },
      })),
    };
  });
  const countOf = (name: string) => Number(counts?.[name] ?? 0);
  return {
    lines,
    counts: Object.fromEntries(SUGGESTION_FILTERS.map((name) => [name, countOf(name)])) as Record<SuggestionFilter, number>,
    more: rows.length > PAGE,
  };
};

export type TagRefusal = "switchedOff" | "notFound" | "alreadyTagged" | "noSuchTag" | "tooManyTags" | "noPermission" | "discord";

/**
 * The owner's click: puts a status tag on a post that has none. The post is
 * read from Discord first, so a tag the owner set there a moment ago stays,
 * and its other tags are kept.
 */
export const applyStatusTag = async (
  em: EntityManager,
  rest: DiscordRest,
  config: DiscordBotConfig,
  threadId: string,
  status: SuggestionStatus
): Promise<{ readonly ok: true } | { readonly ok: false; readonly reason: TagRefusal }> => {
  const refuse = (reason: TagRefusal) => ({ ok: false as const, reason });
  if (!(await store.readBot(em)).on) return refuse("switchedOff");
  if (!config.suggestionsId || !(await store.hasSuggestion(em, threadId))) return refuse("notFound");
  try {
    const thread = await rest.channel(threadId);
    if (thread.parent_id !== config.suggestionsId) return refuse("notFound");
    const available = (await rest.channel(config.suggestionsId)).available_tags ?? [];
    const applied = thread.applied_tags ?? [];
    const now = readTags(applied, available).status;
    if (now !== null) {
      await store.saveOwnerStatus(em, threadId, now);
      return refuse("alreadyTagged");
    }
    const tag = available.find((candidate) => statusOfTag(candidate) === status);
    if (!tag) return refuse("noSuchTag");
    if (applied.length >= 5) return refuse("tooManyTags");
    await rest.setTags(threadId, [...applied, tag.id], thread.thread_metadata?.archived === true);
  } catch (error) {
    if (!(error instanceof DiscordError)) throw error;
    if (error.status === 404) {
      await store.deleteSuggestion(em, threadId);
      return refuse("notFound");
    }
    return refuse(error.status === 403 ? "noPermission" : "discord");
  }
  await store.saveOwnerStatus(em, threadId, status);
  return { ok: true };
};

/* ── Tickets that are not bugs ──────────────────────────────────────── */

export interface OtherTicket {
  readonly channelId: string;
  readonly url: string;
  readonly kind: Exclude<TicketKind, "bug"> | null;
  readonly title: string;
  readonly summary: string;
  readonly sure: boolean;
  /** Claude could not read it: the owner looks on Discord. */
  readonly failed: boolean;
  readonly openedAt: string;
  readonly changedAt: string | null;
  readonly closedAt: string | null;
}

/** Tickets that are no bug reports, open ones first, newest news first. */
export const listOtherTickets = async (em: EntityManager, guildId: string, offset = 0): Promise<{ tickets: OtherTicket[]; more: boolean }> => {
  const rows = await em.execute<
    {
      channel_id: string;
      kind: OtherTicket["kind"];
      title: string;
      summary: string;
      sure: boolean;
      failed: boolean;
      opened_at: Date | string;
      changed_at: Date | string | null;
      closed_at: Date | string | null;
    }[]
  >(
    `SELECT channel_id, kind, title, summary, sure, failed, opened_at, changed_at, closed_at FROM bym.discord_ticket
      WHERE (kind IS NOT NULL AND kind <> 'bug') OR (failed AND bug_report_id IS NULL)
      ORDER BY closed_at IS NOT NULL, coalesce(changed_at, opened_at) DESC, channel_id LIMIT ${PAGE + 1} OFFSET ?`,
    [Math.max(0, Math.floor(offset))]
  );
  return {
    tickets: rows.slice(0, PAGE).map((row) => ({
      channelId: row.channel_id,
      url: channelLink(guildId, row.channel_id),
      kind: row.kind,
      title: row.title,
      summary: row.summary,
      sure: row.sure,
      failed: row.failed,
      openedAt: iso(row.opened_at)!,
      changedAt: iso(row.changed_at),
      closedAt: iso(row.closed_at),
    })),
    more: rows.length > PAGE,
  };
};
