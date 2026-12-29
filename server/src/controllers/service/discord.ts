import type Router from "@koa/router";
import type { EntityManager } from "@mikro-orm/postgresql";
import type { Context, Middleware } from "koa";

import { discordBotSetup } from "../../config/DiscordBotConfig.js";
import { Status } from "../../enums/StatusCodes.js";
import type { BotRedis } from "../../services/discordBot/bot.js";
import {
  cleanFinding,
  CRITICAL_REASONS,
  CRITICAL_STATES,
  MAX_FINDING,
  openCritical,
  REASON_WORDS,
  releaseCheck,
  setCritical,
  setFinding,
  ticketsSince,
  type CriticalReason,
  type CriticalState,
  type TicketRefusal,
} from "../../services/discordBot/critical.js";
import { isSuggestionFilter, listSuggestions, readLive } from "../../services/discordBot/dashboard.js";
import { isOutcome, listRecords, setRecord, summariseRecords, type RecordChange, type RecordRefusal } from "../../services/discordBot/records.js";
import { readBot } from "../../services/discordBot/store.js";
import { holdMode, logAction } from "../../services/serviceAccount/account.js";

/**
 * What the limited key can do with the Discord bot's findings (owner,
 * 29 Dec 2026), under `/api/:apiVersion/service/discord`:
 *
 * - `GET release-check`: whether a critical ticket is open, and whether the bot can know.
 * - `GET tickets?since=&offset=`: tickets with the player's game name, and every open critical one.
 * - `POST tickets/:id/critical { state, reason?, note? }`
 * - `POST tickets/:id/finding { finding }`: plain text for the owner on the dashboard.
 * - `GET ideas?filter=&sort=&offset=`: the Suggestions page's list.
 * - `GET records?outcome=&offset=`, `GET records/summary`: which ideas were built.
 * - `POST records/:id { set, version?, on?, note? }`
 *
 * Nothing here reaches Discord or a player: the key cannot set a tag (the
 * owner does that on the dashboard), switch the bot or start a reading.
 * Reading needs the service account on "suggest" or "on", writing "on"; each
 * write is one transaction with its log line.
 */

interface Tools {
  readonly em: () => EntityManager;
  readonly redis: BotRedis;
  readonly ok: (ctx: Context, body: Record<string, unknown>) => void;
  readonly refuse: (ctx: Context, status: number, message: string, reason: string) => void;
  readonly mayRead: (ctx: Context) => Promise<boolean>;
}

type Refusal = TicketRefusal | RecordRefusal | "switchedOff" | "suggestOnly";

const REFUSALS: Readonly<Record<Refusal, string>> = {
  switchedOff: "The owner has switched the service account off.",
  suggestOnly: "The service account is on suggest only, so it changes nothing.",
  notFound: "There is no such ticket or record.",
  needsReason: `Say why it is critical: ${CRITICAL_REASONS.join(", ")}.`,
  needsNote: "Add a short note on why it no longer blocks a release.",
  notMarked: "This ticket was never critical, so it cannot be solved. Use not_critical.",
  unknownVersion: "This server does not know that version. Give the day it went live too.",
  postsGone: "Its posts are gone from Discord, so the bot cannot decide it again.",
};

/** The day or time a version went live: a real one, not later than now. Null for nothing sent, undefined for a wrong one. */
const dayOf = (raw: unknown, now: number): Date | null | undefined => {
  if (raw === undefined) return null;
  if (typeof raw !== "string" || !/^\d{4}-\d{2}-\d{2}(T[\d:.]+Z)?$/.test(raw)) return undefined;
  const at = new Date(raw);
  return Number.isNaN(at.getTime()) || at.getTime() > now ? undefined : at;
};

const recordChange = (body: Record<string, unknown>, now: number): RecordChange | null => {
  const { set, version, note = "" } = body;
  const on = dayOf(body.on, now);
  if (typeof note !== "string" || on === undefined) return null;
  if (set === "in_game") return typeof version === "string" && /^\d+(\.\d+){0,3}$/.test(version) ? { set, version, on, note } : null;
  if (set === "open" || set === "not_doing") return { set, note };
  return set === "auto" ? { set } : null;
};

export const mountServiceDiscordRoutes = (router: Router, service: string, guard: readonly Middleware[], { em, redis, ok, refuse, mayRead }: Tools): void => {
  const base = `${service}/discord`;
  const guildId = (): string => process.env.DISCORD_BOT_GUILD_ID?.trim() || "0";
  const offset = (ctx: Context): number => {
    const value = Number(ctx.query.offset);
    return Number.isSafeInteger(value) && value > 0 && value < 1_000_000 ? value : 0;
  };
  const bodyOf = (ctx: Context): Record<string, unknown> => (ctx.request.body ?? {}) as Record<string, unknown>;
  const refused = (ctx: Context, reason: Refusal): void => refuse(ctx, reason === "notFound" ? Status.NOT_FOUND : Status.CONFLICT, REFUSALS[reason], reason);
  const channelId = (ctx: Context): string | null => {
    if (/^\d{1,21}$/.test(ctx.params.id ?? "")) return ctx.params.id;
    refused(ctx, "notFound");
    return null;
  };

  /** One change with its log line, or neither. `run` answers the line, or why not. */
  const write = async (ctx: Context, action: string, run: (tx: EntityManager, now: number) => Promise<{ summary: string } | { reason: Refusal }>): Promise<void> => {
    const now = Date.now();
    const result = await em().transactional(async (tx) => {
      const mode = await holdMode(tx);
      if (mode !== "on") return { reason: mode === "off" ? ("switchedOff" as const) : ("suggestOnly" as const) };
      const done = await run(tx, now);
      if ("summary" in done) await logAction(tx, { actor: "key", action, summary: done.summary, now });
      return done;
    });
    if ("summary" in result) ok(ctx, { summary: result.summary });
    else refused(ctx, result.reason);
  };

  router.get(`${base}/release-check`, ...guard, async (ctx) => {
    if (!(await mayRead(ctx))) return;
    const { config, off } = discordBotSetup();
    const { on } = await readBot(em());
    const bot = { off, on, readsTickets: (config?.ticketParentIds.size ?? 0) > 0, live: await readLive(redis) };
    ok(ctx, { check: await releaseCheck(em(), guildId(), bot, Date.now()) });
  });

  router.get(`${base}/tickets`, ...guard, async (ctx) => {
    if (!(await mayRead(ctx))) return;
    const since = new Date(typeof ctx.query.since === "string" ? ctx.query.since : NaN);
    if (Number.isNaN(since.getTime())) return refuse(ctx, Status.BAD_REQUEST, "since must be a time.", "badSince");
    ok(ctx, { critical: await openCritical(em(), guildId()), ...(await ticketsSince(em(), guildId(), since, offset(ctx))) });
  });

  router.post(`${base}/tickets/:id/critical`, ...guard, async (ctx) => {
    const id = channelId(ctx);
    if (id === null) return;
    const { state, reason, note } = bodyOf(ctx);
    if (!(CRITICAL_STATES as readonly unknown[]).includes(state)) return refuse(ctx, Status.BAD_REQUEST, `state must be one of ${CRITICAL_STATES.join(", ")}.`, "badState");
    if (reason !== undefined && !(CRITICAL_REASONS as readonly unknown[]).includes(reason)) return refuse(ctx, Status.BAD_REQUEST, REFUSALS.needsReason, "badReason");
    if (note !== undefined && typeof note !== "string") return refuse(ctx, Status.BAD_REQUEST, "note must be text.", "badNote");
    const why = reason as CriticalReason | undefined;
    await write(ctx, "critical", async (tx, now) => {
      const no = await setCritical(tx, id, { state: state as CriticalState, ...(why && { reason: why }), ...(note && { note }) }, now);
      if (no) return { reason: no };
      const words = { open: `marked critical${why ? ` (${REASON_WORDS[why].toLowerCase()})` : ""}`, solved: "critical, now solved", not_critical: "not critical" };
      return { summary: `Discord ticket ${id}: ${words[state as CriticalState]}.` };
    });
  });

  router.post(`${base}/tickets/:id/finding`, ...guard, async (ctx) => {
    const id = channelId(ctx);
    if (id === null) return;
    const { finding } = bodyOf(ctx);
    const text = typeof finding === "string" ? cleanFinding(finding) : null;
    if (text === null) return refuse(ctx, Status.BAD_REQUEST, `finding must be text of at most ${MAX_FINDING} characters.`, "badFinding");
    await write(ctx, "finding", async (tx, now) => {
      const no = await setFinding(tx, id, text, now);
      return no ? { reason: no } : { summary: `Discord ticket ${id}: ${text ? "put a finding on it" : "took the finding off"}.` };
    });
  });

  router.get(`${base}/ideas`, ...guard, async (ctx) => {
    if (!(await mayRead(ctx))) return;
    const list = await listSuggestions(em(), guildId(), {
      filter: isSuggestionFilter(ctx.query.filter) ? ctx.query.filter : "open",
      sort: ctx.query.sort === "newest" ? "newest" : "wanted",
      offset: offset(ctx),
    });
    ok(ctx, { ...list });
  });

  router.get(`${base}/records/summary`, ...guard, async (ctx) => {
    if (await mayRead(ctx)) ok(ctx, { summary: await summariseRecords(em()) });
  });

  router.get(`${base}/records`, ...guard, async (ctx) => {
    if (await mayRead(ctx)) ok(ctx, { ...(await listRecords(em(), isOutcome(ctx.query.outcome) ? ctx.query.outcome : null, offset(ctx))) });
  });

  router.post(`${base}/records/:id`, ...guard, async (ctx) => {
    const id = Number(ctx.params.id);
    if (!Number.isSafeInteger(id) || id <= 0) return refused(ctx, "notFound");
    const change = recordChange(bodyOf(ctx), Date.now());
    if (!change) return refuse(ctx, Status.BAD_REQUEST, "set must be in_game (with its version), open, not_doing or auto; on must be a past day.", "badRecord");
    await write(ctx, "record", async (tx, now) => {
      const result = await setRecord(tx, id, change, now);
      if (!result.ok) return { reason: result.reason };
      const { outcome, version } = result.record;
      const words = {
        built: `built in ${version}, after a player asked`,
        already_there: `already in the game since ${version} when it was asked`,
        open: "open",
        not_doing: "not doing",
        unclear: "unclear",
      };
      return { summary: `Idea record ${id}: ${words[outcome]}.` };
    });
  });
};
