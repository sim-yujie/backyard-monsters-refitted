import type { EntityManager } from "@mikro-orm/postgresql";

import { discordBotSetup, type DiscordBotConfig } from "../../config/DiscordBotConfig.js";
import { MONTHLY_LIMIT_MICROS, OTHERS_LIMIT_MICROS } from "../../config/ServiceAccountConfig.js";
import { escapeLike } from "../friends/friendRules.js";
import { monthOf, readSpent, usedUp, type UsedUp } from "../serviceAccount/budget.js";
import { STATUS_KEY, type BotRedis, type BotStatus } from "./bot.js";
import { SUGGESTION_STATUSES, type SuggestionStatus, type TicketKind } from "./claude.js";
import { releaseCheck, type ReleaseCheck } from "./critical.js";
import { DiscordError, type DiscordRest } from "./rest.js";
import { refreshRecordOf, type Outcome } from "./records.js";
import * as store from "./store.js";
import { readTags, tagOfAnswer, withoutAnswer, type IdeaAnswer } from "./tags.js";
import { channelLink } from "./types.js";

/** What the dashboard shows of the Discord bot, and the owner's clicks (`controllers/admin/discordBot.ts`). */

const iso = (raw: Date | string | number | null): string | null => (raw === null ? null : new Date(raw).toISOString());

/* ── The panel ──────────────────────────────────────────────────────── */

export interface BotPanel {
  readonly on: boolean;
  /** Why it cannot run on this server, or null. */
  readonly notSetUp: string | null;
  /** Null while no server is connected. */
  readonly live: (Omit<BotStatus, "lastEventAt" | "lastReadAt" | "suggestionsPausedUntil"> & { readonly lastEventAt: string | null; readonly lastReadAt: string | null }) | null;
  readonly waiting: { readonly suggestions: number; readonly tickets: number };
  /** Dollars this month (UTC). */
  readonly spent: {
    /** The bot's own: tickets and suggestions. */
    readonly bot: number;
    /** Everything under the shared limit. */
    readonly all: number;
    readonly limit: number;
    /** Reports and suggestions together, and the most they may use. */
    readonly others: number;
    readonly othersLimit: number;
    /** `share`: suggestions wait for next month and tickets are still read; `limit`: neither is read. */
    readonly usedUp: UsedUp | null;
  };
}

/** What the connected server last said, or null: none is connected, or Redis is away. */
export const readLive = async (redis: BotRedis): Promise<BotStatus | null> => {
  try {
    const raw = await redis.send("GET", [STATUS_KEY]);
    return typeof raw === "string" ? (JSON.parse(raw) as BotStatus) : null;
  } catch {
    return null;
  }
};

export const botPanel = async (em: EntityManager, redis: BotRedis, notSetUp: string | null, now: number): Promise<BotPanel> => {
  const { on } = await store.readBot(em);
  const spent = await readSpent(em, now);
  let up = usedUp(spent);
  let live: BotPanel["live"] = null;
  if (on && notSetUp === null) {
    const status = await readLive(redis);
    if (status) {
      const { suggestionsPausedUntil, ...rest } = status;
      live = { ...rest, lastEventAt: iso(status.lastEventAt), lastReadAt: iso(status.lastReadAt) };
      // A question can cost more than the last cents, so the bot may have stopped a little earlier.
      if (status.halt === "limit") up = "limit";
      else if ((suggestionsPausedUntil ?? 0) > now) up ??= "share";
    }
  }
  const [counts] = await em.execute<{ suggestions: string; tickets: string; bot: string | null }[]>(
    `SELECT (SELECT count(*) FROM bym.discord_suggestion WHERE state = 'waiting' AND words_hash IS NULL) AS suggestions,
            (SELECT count(*) FROM bym.discord_ticket WHERE due_at IS NOT NULL) AS tickets,
            (SELECT sum(coalesce(actual_micros, reserved_micros)) FROM bym.service_usage WHERE month = ? AND used_for IN ('discord', 'tickets')) AS bot`,
    [monthOf(now)]
  );
  return {
    on,
    notSetUp,
    live,
    waiting: { suggestions: Number(counts?.suggestions ?? 0), tickets: Number(counts?.tickets ?? 0) },
    spent: {
      bot: Number(counts?.bot ?? 0) / 1e6,
      all: spent.all / 1e6,
      limit: MONTHLY_LIMIT_MICROS / 1e6,
      others: spent.others / 1e6,
      othersLimit: OTHERS_LIMIT_MICROS / 1e6,
      usedUp: up,
    },
  };
};

/** {@link releaseCheck} on this server as it is now. */
export const releaseCheckNow = async (em: EntityManager, redis: BotRedis, guildId: string, now = Date.now()): Promise<ReleaseCheck> => {
  const { config, off } = discordBotSetup();
  const { on } = await store.readBot(em);
  return releaseCheck(em, guildId, { off, on, readsTickets: (config?.ticketParentIds.size ?? 0) > 0, live: await readLive(redis) }, now);
};

/* ── Suggestions ────────────────────────────────────────────────────── */

/** `open`: at least one post has no status tag yet (nor one like "Done"). `noted`: the owner wrote a note on it. */
export const SUGGESTION_FILTERS = ["open", "all", ...SUGGESTION_STATUSES, "done", "noted"] as const;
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
  /** It has a tag like "Done" there. */
  readonly done: boolean;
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
  /** The version that has it: built after somebody asked, or there before. */
  readonly inGame: { readonly version: string; readonly asked: boolean } | null;
  /** The owner's private note. */
  readonly note: string;
  readonly posts: readonly SuggestionPost[];
}

export interface SuggestionList {
  readonly lines: readonly SuggestionLine[];
  readonly counts: Readonly<Record<SuggestionFilter, number>>;
  readonly more: boolean;
}

const STATUS_NAMES: Readonly<Record<SuggestionStatus, string>> = {
  not_doing: "Not planned",
  already_exists: "Already exists",
  planned: "Planned",
  under_review: "Under review",
};

const PAGE = 50;

/** One row per line of the list. A post not read yet, or taken off its line, is a line by itself. */
const LINES = `SELECT coalesce('g' || group_id, 't' || thread_id) AS key, min(group_id) AS group_id, count(DISTINCT coalesce(author_id, thread_id)) AS players,
    sum(reactions) AS reactions, max(posted_at) AS newest, bool_or(status IS NULL AND NOT marked_done) AS open,
    bool_or(marked_done) AS done, bool_or(owner_note <> '') AS noted,
    ${SUGGESTION_STATUSES.map((status) => `coalesce(bool_or(status = '${status}'), false) AS ${status}`).join(", ")}
  FROM bym.discord_suggestion WHERE state <> 'gone' GROUP BY 1`;

/** The list, most asked for first, or newest first; `key`: that line alone. */
export const listSuggestions = async (
  em: EntityManager,
  guildId: string,
  query: { filter?: SuggestionFilter; sort?: "wanted" | "newest"; offset?: number; key?: string; q?: string } = {}
): Promise<SuggestionList> => {
  const filter = query.filter ?? "open";
  const [counts] = await em.execute<Record<string, string>[]>(
    `SELECT count(*) AS "all", ${SUGGESTION_FILTERS.filter((name) => name !== "all").map((name) => `count(*) FILTER (WHERE l.${name}) AS ${name}`).join(", ")} FROM (${LINES}) l`
  );
  const where = filter === "all" ? [] : [`l.${filter}`];
  const params: unknown[] = [];
  if (query.key !== undefined) {
    where.push("l.key = ?");
    params.push(query.key);
  }
  const words = query.q?.trim().slice(0, 100);
  if (words) {
    const like = `%${escapeLike(words)}%`;
    where.push(`l.key IN (SELECT coalesce('g' || s.group_id, 't' || s.thread_id) FROM bym.discord_suggestion s
      LEFT JOIN bym.discord_suggestion_group g ON g.id = s.group_id WHERE s.title ILIKE ? OR s.summary ILIKE ? OR g.title ILIKE ? OR s.owner_note ILIKE ?)`);
    params.push(like, like, like, like);
  }
  const rows = await em.execute<{ key: string; players: string; reactions: string }[]>(
    `SELECT l.key, l.players, l.reactions FROM (${LINES}) l ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
      ORDER BY ${query.sort === "newest" ? "l.newest DESC" : "l.players + l.reactions DESC, l.newest DESC"}, l.key LIMIT ${PAGE + 1} OFFSET ?`,
    [...params, Math.max(0, Math.floor(query.offset ?? 0))]
  );
  const page = rows.slice(0, PAGE);
  const posts = page.length
    ? await em.execute<
        {
          key: string;
          group_title: string | null;
          outcome: Outcome | null;
          built_version: string | null;
          marked_done: boolean;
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
          owner_note: string;
        }[]
      >(
        `SELECT coalesce('g' || s.group_id, 't' || s.thread_id) AS key, g.title AS group_title, r.outcome, r.version AS built_version, s.marked_done, s.thread_id, s.title, s.summary, s.posted_at, s.category,
                s.status, s.archived, s.reactions, s.state, s.suggested_status, s.reason, s.version, s.owner_note
           FROM bym.discord_suggestion s LEFT JOIN bym.discord_suggestion_group g ON g.id = s.group_id
                LEFT JOIN bym.discord_idea_record r ON r.group_id = s.group_id
          WHERE s.state <> 'gone' AND coalesce('g' || s.group_id, 't' || s.thread_id) IN (${page.map(() => "?").join(", ")})
          ORDER BY s.posted_at DESC`,
        page.map((row) => row.key)
      )
    : [];
  const lines = page.map((row): SuggestionLine => {
    const own = posts.filter((post) => post.key === row.key);
    // The owner's word on one post of a line goes for the others too, before anything Claude thinks.
    const decided = own.find((post) => post.status !== null)?.status ?? null;
    const done = own.some((post) => post.marked_done);
    const { outcome = null, built_version: version = null } = own[0] ?? {};
    return {
      key: row.key,
      title: own[0]?.group_title ?? own[0]?.title ?? "",
      players: Number(row.players),
      reactions: Number(row.reactions),
      inGame: version !== null && (outcome === "built" || outcome === "already_there") ? { version, asked: outcome === "built" } : null,
      note: own.map((post) => post.owner_note).filter(Boolean).reverse().join("\n"),
      posts: own.map((post) => ({
        threadId: post.thread_id,
        title: post.title,
        url: channelLink(guildId, post.thread_id),
        postedAt: iso(post.posted_at)!,
        category: post.category,
        status: post.status,
        done: post.marked_done,
        archived: post.archived,
        reactions: Number(post.reactions),
        state: post.state,
        suggested:
          post.status !== null || post.marked_done || post.summary === ""
            ? null
            : decided
              ? { status: decided, reason: `You gave the same idea the tag "${STATUS_NAMES[decided]}".`, version: null }
              : done
                ? { status: "already_exists", reason: "You marked the same idea as done.", version: null }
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
 * The owner's click: puts an answer's tag on a post, in place of the one the
 * dashboard showed (`was`; null: none). The post is read from Discord first,
 * so an answer set there a moment ago stays, and its topic tags are kept.
 */
export const applyStatusTag = async (
  em: EntityManager,
  rest: DiscordRest,
  config: DiscordBotConfig,
  threadId: string,
  answer: IdeaAnswer,
  was: IdeaAnswer | null = null
): Promise<{ readonly ok: true } | { readonly ok: false; readonly reason: TagRefusal }> => {
  const refuse = (reason: TagRefusal) => ({ ok: false as const, reason });
  if (!(await store.readBot(em)).on) return refuse("switchedOff");
  if (!config.suggestionsId || !(await store.hasSuggestion(em, threadId))) return refuse("notFound");
  try {
    const thread = await rest.channel(threadId);
    if (thread.parent_id !== config.suggestionsId) return refuse("notFound");
    const available = (await rest.channel(config.suggestionsId)).available_tags ?? [];
    const applied = thread.applied_tags ?? [];
    const { status: now, done } = readTags(applied, available);
    const onDiscord = done ? "done" : now;
    if (onDiscord !== was && onDiscord !== answer) {
      await store.saveOwnerStatus(em, threadId, now, done);
      return refuse("alreadyTagged");
    }
    const tag = tagOfAnswer(answer, available);
    if (!tag) return refuse("noSuchTag");
    const topics = withoutAnswer(applied, available);
    if (topics.length >= 5) return refuse("tooManyTags");
    const tags = [...topics, tag.id];
    if (tags.length !== applied.length || !applied.includes(tag.id)) await rest.setTags(threadId, tags, thread.thread_metadata?.archived === true);
  } catch (error) {
    if (!(error instanceof DiscordError)) throw error;
    if (error.status === 404) {
      await store.deleteSuggestion(em, threadId);
      return refuse("notFound");
    }
    return refuse(error.status === 403 ? "noPermission" : "discord");
  }
  await store.saveOwnerStatus(em, threadId, answer === "done" ? null : answer, answer === "done");
  await refreshRecordOf(em, threadId);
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
  /** The critical mark; null when it has none or was found not to be critical. */
  readonly critical: "open" | "solved" | null;
  /** The lead's facts and proposed fix, plain text. */
  readonly finding: string;
  /** Whose ticket it is in the game, when that is certain. */
  readonly player: { readonly userid: number; readonly username: string } | null;
}

export interface OtherTicketQuery {
  readonly offset?: number;
  /** Only this ticket. */
  readonly id?: string;
  /** Open or closed on Discord; both when left out. */
  readonly state?: "open" | "closed";
  /** Words in the title, the summary or the player's name. */
  readonly q?: string;
  readonly userid?: number;
}

/** Tickets that are no bug reports, open ones first, newest news first. */
export const listOtherTickets = async (em: EntityManager, guildId: string, { offset = 0, id, state, q, userid }: OtherTicketQuery = {}): Promise<{ tickets: OtherTicket[]; more: boolean }> => {
  const where: string[] = [];
  const params: unknown[] = [];
  const also = (condition: string, ...values: unknown[]): void => {
    where.push(` AND ${condition}`);
    params.push(...values);
  };
  if (id !== undefined) also("t.channel_id = ?", id);
  if (state) also(`t.closed_at IS ${state === "open" ? "" : "NOT "}NULL`);
  if (userid !== undefined) also("t.player_userid = ?", userid);
  const words = q?.trim().slice(0, 100);
  if (words) {
    const like = `%${escapeLike(words)}%`;
    also("(t.title ILIKE ? OR t.summary ILIKE ? OR u.username ILIKE ?)", like, like, like);
  }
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
      critical: OtherTicket["critical"];
      finding: string;
      userid: number | null;
      username: string | null;
    }[]
  >(
    `SELECT t.channel_id, t.kind, t.title, t.summary, t.sure, t.failed, t.opened_at, t.changed_at, t.closed_at, t.finding, u.userid, u.username,
            (SELECT c.state FROM bym.discord_ticket_critical c WHERE c.channel_id = t.channel_id AND c.state <> 'not_critical') AS critical
       FROM bym.discord_ticket t LEFT JOIN bym."user" u ON u.userid = t.player_userid
      WHERE ((t.kind IS NOT NULL AND t.kind <> 'bug') OR (t.failed AND t.bug_report_id IS NULL))${where.join("")}
      ORDER BY t.closed_at IS NOT NULL, coalesce(t.changed_at, t.opened_at) DESC, t.channel_id LIMIT ${PAGE + 1} OFFSET ?`,
    [...params, Math.max(0, Math.floor(offset))]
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
      critical: row.critical,
      finding: row.finding,
      player: row.userid === null || row.username === null ? null : { userid: Number(row.userid), username: row.username },
    })),
    more: rows.length > PAGE,
  };
};
