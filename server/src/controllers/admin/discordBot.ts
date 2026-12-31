import type Router from "@koa/router";
import type { EntityManager } from "@mikro-orm/postgresql";
import type { Context } from "koa";

import { discordBotSetup, type DiscordBotSetup } from "../../config/DiscordBotConfig.js";
import { Status } from "../../enums/StatusCodes.js";
import { apiVersion } from "../../middleware/apiVersioning.js";
import type { BotRedis } from "../../services/discordBot/bot.js";
import { isIdeaAnswer } from "../../services/discordBot/tags.js";
import {
  applyStatusTag,
  botPanel,
  isSuggestionFilter,
  listOtherTickets,
  listSuggestions,
  type TagRefusal,
} from "../../services/discordBot/dashboard.js";
import { makeDiscordRest, type DiscordRest } from "../../services/discordBot/rest.js";
import { isOutcome, listRecords, refreshRecords, summariseRecords } from "../../services/discordBot/records.js";
import * as store from "../../services/discordBot/store.js";
import { realClock } from "../../services/telegramBridge/outbox.js";
import { logger } from "../../utils/logger.js";
import type { adminOnly as AdminGuard } from "./routes.js";
import { parseBridgeSwitch } from "./telegramBridge.js";

/**
 * The Discord bot on the dashboard (`web/src/admin/discordBot.ts`,
 * `suggestions.ts`; docs/design/discord-bot.md):
 *
 * - `GET  /admin/discordbot`: the switch, the connection, what waits, the spend.
 * - `POST /admin/discordbot { on }`: the off switch, on every server at once.
 * - `GET  /admin/discordbot/suggestions?filter=&sort=&offset=&key=&q=`: the ideas, 50 a page.
 * - `GET  /admin/discordbot/records?outcome=&offset=`: what became of every idea, 100 a page.
 * - `POST /admin/discordbot/suggestions/:id/tag { status }`: puts that status
 *   tag on the post on Discord: the bot's only write there.
 * - `POST /admin/discordbot/suggestions/:id/apart`: this post is another idea.
 * - `GET  /admin/discordbot/tickets?offset=&id=&state=&q=&userid=`: tickets that are no bugs.
 *
 * Owner-only, like every dashboard route (`adminOnly`).
 */

const IDEA_NOTE_MAX = 4_000;
const TAG_WORDS: Readonly<Record<TagRefusal, string>> = {
  switchedOff: "The bot is switched off. Switch it on first.",
  notFound: "This post is not on Discord any more.",
  alreadyTagged: "Its tag on Discord was changed a moment ago. Look at it again first.",
  noSuchTag: "The suggestions channel has no tag with that name.",
  tooManyTags: "This post already has five tags, the most Discord allows.",
  noPermission: "Discord does not let the bot set tags. It needs the Manage Threads permission there.",
  discord: "Discord did not answer. Try again in a moment.",
};

export interface DiscordBotRouteDeps {
  readonly em: () => EntityManager;
  readonly redis: BotRedis;
  /** Tells every server that the switch moved. */
  readonly announce: () => Promise<void>;
  readonly setup?: () => DiscordBotSetup;
  readonly rest?: (setup: NonNullable<DiscordBotSetup["config"]>) => DiscordRest;
}

export const mountAdminDiscordBotRoutes = (
  router: Router,
  admin: string,
  adminOnly: typeof AdminGuard,
  { em, redis, announce, setup = discordBotSetup, rest = ({ token, apiUrl }) => makeDiscordRest({ token, apiUrl, clock: realClock }) }: DiscordBotRouteDeps
): void => {
  const ok = (ctx: Context, body: object): void => {
    ctx.status = Status.OK;
    ctx.set("Cache-Control", "no-store");
    ctx.body = { error: 0, ...body };
  };
  const refuse = (ctx: Context, status: number, error: string, reason: string): void => {
    ctx.status = status;
    ctx.set("Cache-Control", "no-store");
    ctx.body = { error, reason };
  };
  const guildId = (): string => process.env.DISCORD_BOT_GUILD_ID?.trim() || setup().config?.guildId || "0";
  const offset = (ctx: Context): number => {
    const value = Number(ctx.query.offset);
    return Number.isSafeInteger(value) && value > 0 && value < 1_000_000 ? value : 0;
  };
  const words = (ctx: Context): string | undefined => (typeof ctx.query.q === "string" && ctx.query.q.trim() ? ctx.query.q : undefined);
  const threadId = (ctx: Context): string | null => {
    if (/^\d{1,21}$/.test(ctx.params.id ?? "")) return ctx.params.id;
    refuse(ctx, Status.NOT_FOUND, TAG_WORDS.notFound, "notFound");
    return null;
  };
  const panel = async () => ({ bot: await botPanel(em(), redis, setup().off, Date.now()) });

  router.get(`${admin}/discordbot`, apiVersion, adminOnly, async (ctx) => ok(ctx, await panel()));

  router.post(`${admin}/discordbot`, apiVersion, adminOnly, async (ctx) => {
    const on = parseBridgeSwitch(ctx.request.body);
    if (on === null) return refuse(ctx, Status.BAD_REQUEST, "Nothing to change.", "badChange");
    await store.switchBot(em(), on);
    await announce();
    logger.info(`Dashboard: Discord bot switched ${on ? "on" : "off"} by ${ctx.authUser.userid}`);
    ok(ctx, await panel());
  });

  router.get(`${admin}/discordbot/suggestions`, apiVersion, adminOnly, async (ctx) => {
    const list = await listSuggestions(em(), guildId(), {
      filter: isSuggestionFilter(ctx.query.filter) ? ctx.query.filter : "open",
      sort: ctx.query.sort === "newest" ? "newest" : "wanted",
      offset: offset(ctx),
      key: typeof ctx.query.key === "string" && /^[gt]\d{1,21}$/.test(ctx.query.key) ? ctx.query.key : undefined,
      q: words(ctx),
    });
    ok(ctx, { ...list });
  });

  // What became of every idea players had; the lead corrects one through Claude Code (`controllers/lead`).
  router.get(`${admin}/discordbot/records`, apiVersion, adminOnly, async (ctx) => {
    const outcome = isOutcome(ctx.query.outcome) ? ctx.query.outcome : null;
    const [summary, list] = await Promise.all([summariseRecords(em()), listRecords(em(), outcome, offset(ctx))]);
    ok(ctx, { summary, ...list });
  });

  router.post(`${admin}/discordbot/suggestions/:id/tag`, apiVersion, adminOnly, async (ctx) => {
    const id = threadId(ctx);
    if (id === null) return;
    const { status, was = null } = (ctx.request.body ?? {}) as Record<string, unknown>;
    if (!isIdeaAnswer(status) || (was !== null && !isIdeaAnswer(was))) return refuse(ctx, Status.BAD_REQUEST, "Choose one of the status tags.", "badStatus");
    const { config, off } = setup();
    if (!config) return refuse(ctx, Status.CONFLICT, `The Discord bot is ${off}.`, "notSetUp");
    const result = await applyStatusTag(em(), rest(config), config, id, status, was);
    if (!result.ok) return refuse(ctx, result.reason === "notFound" ? Status.NOT_FOUND : Status.CONFLICT, TAG_WORDS[result.reason], result.reason);
    logger.info(`Dashboard: suggestion ${id} tagged ${status} by ${ctx.authUser.userid}`);
    ok(ctx, {});
  });

  // The owner's private note on an idea: never sent to Discord or to Claude.
  router.post(`${admin}/discordbot/suggestions/:id/note`, apiVersion, adminOnly, async (ctx) => {
    const note = (ctx.request.body as Record<string, unknown> | undefined)?.note;
    if (typeof note !== "string" || note.length > IDEA_NOTE_MAX) return refuse(ctx, Status.BAD_REQUEST, `A note has at most ${IDEA_NOTE_MAX} characters.`, "badNote");
    const saved = /^[gt]\d{1,21}$/.test(ctx.params.id ?? "") && (await store.saveIdeaNote(em(), ctx.params.id!, note.trim()));
    if (!saved) return refuse(ctx, Status.NOT_FOUND, TAG_WORDS.notFound, "notFound");
    ok(ctx, {});
  });

  router.post(`${admin}/discordbot/suggestions/:id/apart`, apiVersion, adminOnly, async (ctx) => {
    const id = threadId(ctx);
    if (id === null) return;
    const lines = await store.takeOutOfGroup(em(), id);
    if (!lines) return refuse(ctx, Status.CONFLICT, "This post is already on its own.", "alone");
    await refreshRecords(em(), lines, true);
    ok(ctx, {});
  });

  router.get(`${admin}/discordbot/tickets`, apiVersion, adminOnly, async (ctx) => {
    ok(ctx, { ...(await listOtherTickets(em(), guildId(), {
        offset: offset(ctx),
        id: typeof ctx.query.id === "string" ? ctx.query.id : undefined,
        state: ctx.query.state === "open" || ctx.query.state === "closed" ? ctx.query.state : undefined,
        q: words(ctx),
        userid: /^\d{1,9}$/.test(String(ctx.query.userid)) ? Number(ctx.query.userid) : undefined,
      })) });
  });
};
