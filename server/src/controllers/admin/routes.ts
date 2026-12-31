import type Router from "@koa/router";
import type { Context } from "koa";

import { chatReportAward, isAdminUser } from "../../config/AdminConfig.js";
import { Env } from "../../enums/Env.js";
import { Status } from "../../enums/StatusCodes.js";
import { apiVersion } from "../../middleware/apiVersioning.js";
import { verifyUserAuth } from "../../middleware/auth.js";
import { postgres, redis } from "../../server.js";
import { addWatchWord, HIT_DAYS, parseWatchWord, readHits, readWatchWords, removeWatchWord } from "../../services/chat/watchWords.js";
import { makeAdminGuard } from "../../services/admin/adminGuard.js";
import {
  getBugReport,
  getBugReportImage,
  isBugReportFilter,
  listBugReports,
  parseTicketUpdate,
  updateBugReportTicket,
  type BugReportImageKind,
} from "../../services/admin/bugReportsAdmin.js";
import { parseAttackLogQuery, playerAttackLog } from "../../services/admin/attackLogAdmin.js";
import { flaggedPlayer, listFlaggedPlayers } from "../../services/admin/flaggedPlayers.js";
import { pendingChecks, sendBotCheck } from "../../services/suspicious/botCheckAdmin.js";
import { flushPlayCounters } from "../../services/suspicious/playStore.js";
import { listScans, nextDailyAt, readScan, runScanNow, scanNowRunning, type ScanDeps } from "../../services/suspicious/scan.js";
import { giveShiny, listShinyAwards, parseShinyAward, searchPlayers } from "../../services/admin/shinyAwards.js";
import { parseTeamText, replyToReport } from "../../services/admin/supportMail.js";
import { errorTotals, readErrorList } from "../../services/errors/errorStore.js";
import { ERROR_BUCKETS, type ErrorBucket } from "../../services/errors/errorSort.js";
import { getCurrentDateTime } from "../../utils/getCurrentDateTime.js";
import { adminHealthReport } from "../../services/health/adminHealth.js";
import { mountAdminEventScheduleRoutes } from "./eventSchedule.js";
import { mountAdminMonsterMadnessRoutes } from "./monsterMadness.js";
import { mountAdminWaveEventRoutes } from "./waveEvents.js";
import { mountAdminDominionRoutes } from "./dominion.js";
import { mountAdminWeekendRoutes } from "./weekend.js";
import { mountAdminFrostRaidRoutes } from "./frostRaid.js";
import { mountAdminInfernoRaidRoutes } from "./infernoRaid.js";
import { mountAdminMaintenanceRoutes } from "./maintenance.js";
import { CONTROL_CHANNEL as DISCORD_BOT_CONTROL } from "../../services/discordBot/bot.js";
import { mountAdminDiscordLinkRoutes } from "./discordLink.js";
import { mountAdminDeskRoutes } from "./desk.js";
import { mountAdminCaseRoutes } from "./cases.js";
import { mountAdminMoreRoutes } from "./more.js";
import { heldSchedule } from "../../services/events/eventSchedule/scheduleCache.js";
import { autoFundOn } from "../../services/serverFund/autoFund.js";
import { serverFundConfig } from "../../config/ServerFundConfig.js";
import { mountAdminRepairRoutes } from "./repairs.js";
import { draftLock } from "../../services/cases/view.js";
import { listRepairs } from "../../services/repairs/record.js";
import { mayEmailReset } from "../../middleware/rateLimiters.js";
import { clearAllLoginFailures } from "../../services/auth/loginBackoff.js";
import { newResetToken, sendEmailChanged, sendResetLink } from "../../services/auth/resetEmail.js";
import { markHelped } from "../../services/friends/helpedMark.js";
import { invalidateSightIfFlingerClockChanged } from "../../services/maproom/sight/sightService.js";
import { notifyAndCount } from "../../services/notifications/notifications.js";
import { mountAdminDiscordBotRoutes } from "./discordBot.js";
import { mountAdminServiceAccountRoutes } from "./serviceAccount.js";
import { mountAdminBotCheckSwitchRoutes } from "./botCheckSwitches.js";
import { mountAdminPepeEmojiRoutes } from "./pepeEmojis.js";
import { mountAdminEverydayWastelandRoutes } from "./everydayWasteland.js";
import { mountAdminTelegramBridgeRoutes } from "./telegramBridge.js";
import { mountAdminBanWaveRoutes } from "./banWave.js";
import { mountAdminStarFigureRoutes } from "./starFigures.js";
import { mountAdminPlayerWatchRoutes } from "./playerWatch.js";
import { mountAdminBotCheckReplayRoutes } from "./botCheckReplays.js";
import { flushMouseCounts } from "../../services/watch/mouseCounts.js";
import { daysBetween, readDailyStats, statsOverview, type StatsDeps } from "../../services/stats/dailyStats.js";
import {
  MONSTER_PERIODS,
  cachedChampionOwnership,
  cachedMonsterStats,
  type MonsterPeriod,
} from "../../services/stats/monsterUsageStats.js";
import { LOG_BASE, LOG_DIR, logger } from "../../utils/logger.js";
import { getOrCreateChatToken } from "../../chat/chatChannels.js";
import { publishModeration, publishModeratorsChanged, publishWatchWordsChanged } from "../../chat/chatControl.js";
import {
  CHANNELS,
  GLOBAL_CHAT_CHANNEL,
  INFERNO_CHAT_CHANNEL,
  LEGACY_MR1_CHAT_CHANNEL,
  countryChannelFor,
} from "../../config/ChatConfig.js";
import { ChatControlType } from "../../enums/Chat.js";
import { MapRoomVersion } from "../../enums/MapRoom.js";
import { endAllSessions } from "../../services/auth/sessions.js";
import { dropPinsOfBanned } from "../../chat/chatPins.js";
import { dismissChatFlags, listChatFlags, readChatLog } from "../../services/admin/chatWatchAdmin.js";
import {
  actOnCase,
  awardReporters,
  getChatCase,
  listChatCases,
  parseCaseAction,
  parseCaseAward,
} from "../../services/admin/chatCases.js";
import {
  addModerator,
  listModerators,
  parseModeratorAdd,
  removeModerator,
  type ModeratorEffects,
} from "../../services/admin/chatModerators.js";
import { listModConversations, parseModMailQuery, readModConversation } from "../../services/mail/modMail.js";
import { listModSteps } from "../../services/admin/modSteps.js";
import { actOnInboxPlayer, listClosed, listInbox, moderatePlayer, parseInboxAction } from "../../services/admin/moderationInbox.js";
import {
  listChatReports,
  parseModeration,
  playerModeration,
  type ModerationEffects,
  type ModerationKind,
} from "../../services/admin/moderation.js";
import {
  adminAllianceAction,
  allianceAdminLog,
  dismissAllianceReports,
  listAllianceReports,
  type AllianceAdminAction,
} from "../../services/alliance/allianceModeration.js";

/**
 * The owner's dashboard API (`docs/design/admin-dashboard-api.md`); every
 * route is behind the owner-only check (`services/admin/adminGuard.ts`):
 * anyone not in `ADMIN_USER_IDS` gets a plain 404. `app.routes.ts` calls
 * this once. Nothing here goes through `logRequest`.
 */

/** The owner-only check, also in front of the announcements' dashboard routes (`controllers/announcements/routes.ts`). */
export const adminOnly = makeAdminGuard(verifyUserAuth, (userid) => isAdminUser(userid), (ctx) => {
  if (ctx.authUser) logger.warn(`Dashboard: refused user ${ctx.authUser.userid} on ${ctx.method} ${ctx.path}`);
});

const statsDeps = (): StatsDeps => ({
  em: postgres.em.fork(),
  redis,
  logDir: process.env.ENV === Env.LOCAL ? null : LOG_DIR,
  logBase: LOG_BASE,
});

/** What the Suspicious play scans read with (`services/suspicious/scan.ts`); the server's daily scan uses the same. */
export const suspiciousDeps = (): ScanDeps => ({
  em: () => postgres.em.fork(),
  flush: async () => {
    await flushPlayCounters();
    await flushMouseCounts();
  },
});

const ok = (ctx: Context, body: Record<string, unknown>): void => {
  ctx.status = Status.OK;
  ctx.set("Cache-Control", "no-store");
  ctx.body = { error: 0, ...body };
};

const refuse = (ctx: Context, status: number, message: string, reason: string): void => {
  ctx.status = status;
  ctx.set("Cache-Control", "no-store");
  ctx.body = { error: message, reason };
};

const NO_REPLY_WORDS = {
  discord: "This report came from a Discord ticket. Answer the player on Discord.",
  signedOut: "This report was sent signed out, so there is no player to write to in the game.",
  noPlayer: "This player's account is gone.",
} as const;

const AWARD_REFUSAL_WORDS = {
  noPlayer: "There is no such player.",
  noMainYard: "This player has no yard yet, so there is nowhere to put the Shiny.",
  notTheirReport: "That bug report is not from this player.",
} as const;

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_DAYS = 400;

/** A whole number from the query string, or undefined. */
const intOf = (raw: unknown): number | undefined => {
  const value = Number(Array.isArray(raw) ? raw[0] : raw);
  return Number.isSafeInteger(value) ? value : undefined;
};

const MODERATION_REFUSAL_WORDS = {
  noPlayer: "There is no such player.",
  gameTeam: "That is a game team account.",
  notBanned: "This player is not banned.",
  notMuted: "This player is not muted.",
  longerBan: "This player is already banned for longer.",
} as const;

const MODERATOR_REFUSAL_WORDS = {
  noPlayer: "There is no player with that name or account number.",
  gameTeam: "That is a game team account: its lines already show GM.",
  already: "That player is already a moderator.",
  notModerator: "That player is not a moderator.",
} as const;

const moderatorEffects: ModeratorEffects = { changed: publishModeratorsChanged };

const CASE_REFUSAL_WORDS = {
  notFound: "There is no such case.",
  closed: "This case is already closed.",
  noPlayer: "This player's account is gone.",
  gameTeam: "That is a game team account.",
} as const;

const INBOX_REFUSAL_WORDS = {
  changed: "Something new came in for this player since you opened them. Look again before deciding.",
  nothingOpen: "Nothing is open for this player any more.",
  noPlayer: "This player's account is gone.",
  gameTeam: "That is a game team account.",
} as const;

/** What a ban, mute or warning does outside the database; the game's Reports window for moderators uses it too. */
export const moderationEffects: ModerationEffects = {
  endSessions: endAllSessions,
  kickFromChat: async (userId, until, text, banReason) => {
    await dropPinsOfBanned(userId);
    await publishModeration({ type: ChatControlType.Kick, userId, until, text, banReason });
  },
  muteInChat: (userId, until) => publishModeration({ type: ChatControlType.Mute, userId, until }),
  nudge: (userId) => publishModeration({ type: ChatControlType.Notice, userId }),
};

/** The dashboard chat panel's rooms: every world room, and the owner's country room. */
const GLOBAL_ROOMS: readonly { channel: string; label: string }[] = [
  // Map Room 1 and 2 share one room since patch 6.6; Map Room 1's old room stays readable.
  { channel: GLOBAL_CHAT_CHANNEL, label: "Global (Map Room 1 and 2)" },
  { channel: CHANNELS[MapRoomVersion.V3]!, label: "Map Room 3" },
  { channel: LEGACY_MR1_CHAT_CHANNEL, label: "Map Room 1 (before patch 6.6)" },
  { channel: INFERNO_CHAT_CHANNEL, label: "Inferno" },
];

/** The player id in the path, or null after answering 404. */
const playerId = (ctx: Context): number | null => {
  const id = intOf(ctx.params.id);
  if (id === undefined || id < 1) {
    refuse(ctx, Status.NOT_FOUND, MODERATION_REFUSAL_WORDS.noPlayer, "noPlayer");
    return null;
  }
  return id;
};

/** The report id in the path, or null after answering 404. */
const reportId = (ctx: Context): number | null => {
  const id = intOf(ctx.params.id);
  if (id === undefined || id < 1) {
    refuse(ctx, Status.NOT_FOUND, "There is no such bug report.", "notFound");
    return null;
  }
  return id;
};

export const mountAdminRoutes = (router: Router): void => {
  const admin = "/api/:apiVersion/admin";

  router.get(`${admin}/me`, apiVersion, adminOnly, (ctx) => {
    ok(ctx, { admin: true, userid: ctx.authUser.userid, username: ctx.authUser.username });
  });

  // The new dashboard's own routes: its live line, Now and a player's page (`desk.ts`).
  mountAdminDeskRoutes(router, admin, adminOnly, {
    em: () => postgres.em.fork(),
    redis: { send: (command, args) => redis.send(command, args) },
    socketHost: () => process.env.CHAT_WS_HOST || null,
  });

  // The owner's repairs for one player, and a critical ticket's mark (`repairs.ts`).
  mountAdminRepairRoutes(router, admin, adminOnly, {
    em: () => postgres.em.fork(),
    isGameTeam: (userid) => isAdminUser(userid),
    account: {
      endSessions: async (user) => {
        await endAllSessions(user);
        await publishModeration({ type: ChatControlType.SignedOut, userId: user.userid });
      },
      clearLoginFailures: clearAllLoginFailures,
      mayEmailReset,
      newResetToken,
      sendResetLink,
      sendEmailChanged,
    },
    afterYard: async (user, answer, completed) => {
      await invalidateSightIfFlingerClockChanged(user, answer.flingerBefore, answer.flingerAfter, answer.flingerYard);
      if (answer.outpost !== undefined) await notifyAndCount(postgres.em.fork(), user.userid, answer.outpost, "jobs", completed);
    },
    // The open game reads its yard again at its next presence ping (30 s), as after a friend's help.
    showNow: (userid) => markHelped(userid, getCurrentDateTime()),
  });

  // Weekend events' old panel, on the events schedule since 30 Nov 2026 (`weekend.ts`).
  mountAdminWeekendRoutes(router, admin, adminOnly, () => postgres.em.fork());
  // Monster Dominion's season: date, registration, on and off (`dominion.ts`).
  mountAdminDominionRoutes(router, admin, adminOnly, () => postgres.em.fork());

  // Maintenance switch: only the owner signs in, countdown for the rest (`maintenance.ts`).
  mountAdminMaintenanceRoutes(router, admin, adminOnly, () => postgres.em.fork());
  // The service account's switch, spend and log (owner, 22 Dec 2026, `serviceAccount.ts`).
  mountAdminServiceAccountRoutes(router, admin, adminOnly, () => postgres.em.fork());

  // The Discord bot: suggestions, other tickets, its switch (owner, 26 Dec 2026, `discordBot.ts`).
  mountAdminDiscordBotRoutes(router, admin, adminOnly, {
    em: () => postgres.em.fork(),
    redis: { send: (command, args) => redis.send(command, args) },
    announce: async () => void (await redis.publish(DISCORD_BOT_CONTROL, String(Date.now()))),
  });

  // "Connect Discord": its switch and figures (owner, 27 Dec 2026, `discordLink.ts`).
  mountAdminDiscordLinkRoutes(router, admin, adminOnly, () => postgres.em.fork());

  // The new dashboard's cases: facts, Claude's suggestion, repeats, handing over (`cases.ts`).
  mountAdminCaseRoutes(router, admin, adminOnly, {
    em: () => postgres.em.fork(),
    wakeBot: async () => void (await redis.publish(DISCORD_BOT_CONTROL, String(Date.now())).catch(() => undefined)),
  });

  // The new dashboard's More menu and the record of everything done (`more.ts`).
  mountAdminMoreRoutes(router, admin, adminOnly, {
    em: () => postgres.em.fork(),
    schedule: () => heldSchedule().doc,
    autoFund: () => autoFundOn(serverFundConfig()),
  });

  // The bot checks' on/off switches, on the Suspicious play tab (`botCheckSwitches.ts`).
  mountAdminBotCheckSwitchRoutes(router, admin, adminOnly, () => postgres.em.fork());
  // The global chat's Telegram bridge switch and state, on the Chat page (`telegramBridge.ts`).
  mountAdminTelegramBridgeRoutes(router, admin, adminOnly, () => postgres.em.fork());
  mountAdminPepeEmojiRoutes(router, admin, adminOnly, () => postgres.em.fork());
  // The everyday Frozen Wasteland's switch, on the Events page (`everydayWasteland.ts`).
  mountAdminEverydayWastelandRoutes(router, admin, adminOnly, () => postgres.em.fork());

  // The picture checks' cursor replays (beta 12, `botCheckReplays.ts`).
  mountAdminBotCheckReplayRoutes(router, admin, adminOnly, () => postgres.em.fork());

  // The bot ban wave, on the Suspicious play tab (`banWave.ts`, patch 11.7).
  mountAdminBanWaveRoutes(router, admin, adminOnly, () => postgres.em.fork(), moderationEffects);

  // The in-game constellation star editor (`starFigures.ts`): local test game only, 404 on live.
  mountAdminStarFigureRoutes(router, admin, adminOnly, () => postgres.em.fork());
  // The Events page: every built event's dates and numbers in one schedule (`eventSchedule.ts`).
  mountAdminEventScheduleRoutes(router, admin, adminOnly, () => postgres.em.fork(), () => ({ em: postgres.em.fork(), redis }));
  // Monster Madness's old panel: read-only since the events schedule (`monsterMadness.ts`).
  mountAdminMonsterMadnessRoutes(router, admin, adminOnly, () => postgres.em.fork());
  // Frostmaw's frost raid test hook, off on live (`frostRaid.ts`).
  mountAdminFrostRaidRoutes(router, admin, adminOnly, () => postgres.em.fork());
  mountAdminInfernoRaidRoutes(router, admin, adminOnly, () => postgres.em.fork());
  // Wave events' old panel: read-only since the events schedule (`waveEvents.ts`).
  mountAdminWaveEventRoutes(router, admin, adminOnly, () => postgres.em.fork());
  // Player watch and the mouse check's switch (owner 12 Dec 2026, `playerWatch.ts`).
  mountAdminPlayerWatchRoutes(router, admin, adminOnly, {
    em: () => postgres.em.fork(),
    send: (command, args) => redis.send(command, args),
    publish: (channel, message) => redis.publish(channel, message),
    socketHost: () => process.env.CHAT_WS_HOST || null,
  });

  router.get(`${admin}/stats/overview`, apiVersion, adminOnly, async (ctx) => {
    const days = Math.min(MAX_DAYS, Math.max(1, intOf(ctx.query.days) ?? 30));
    ok(ctx, { ...(await statsOverview(statsDeps(), days)) });
  });

  // The Monsters tab (owner, 23 Nov 2026): which monsters players fling and
  // which camps they attack, over 7 days, 30 days or all of it, and who owns
  // which champion now. Both cached a few minutes (`monsterUsageStats.ts`).
  router.get(`${admin}/stats/monsters`, apiVersion, adminOnly, async (ctx) => {
    const asked = typeof ctx.query.period === "string" ? ctx.query.period : "30";
    const period: MonsterPeriod = (MONSTER_PERIODS as readonly string[]).includes(asked) ? (asked as MonsterPeriod) : "30";
    const em = postgres.em.fork();
    const [stats, champions] = await Promise.all([cachedMonsterStats(em, period), cachedChampionOwnership(postgres.em.fork())]);
    ok(ctx, { stats, champions });
  });

  router.get(`${admin}/stats/daily`, apiVersion, adminOnly, async (ctx) => {
    const now = Date.now();
    const to = typeof ctx.query.to === "string" && DAY.test(ctx.query.to) ? ctx.query.to : new Date(now - DAY_MS).toISOString().slice(0, 10);
    const from =
      typeof ctx.query.from === "string" && DAY.test(ctx.query.from)
        ? ctx.query.from
        : new Date(Date.parse(`${to}T00:00:00Z`) - 29 * DAY_MS).toISOString().slice(0, 10);
    if (from > to || daysBetween(from, to).length > MAX_DAYS) {
      refuse(ctx, Status.BAD_REQUEST, `Ask for at most ${MAX_DAYS} days, from before to.`, "badRange");
      return;
    }
    ok(ctx, { from, to, days: await readDailyStats(postgres.em.fork(), from, to) });
  });

  router.get(`${admin}/bugreports`, apiVersion, adminOnly, async (ctx) => {
    const filter = isBugReportFilter(ctx.query.filter) ? ctx.query.filter : "all";
    const page = await listBugReports(postgres.em.fork(), {
      before: intOf(ctx.query.before),
      limit: intOf(ctx.query.limit),
      filter,
      q: typeof ctx.query.q === "string" ? ctx.query.q : undefined,
      userid: intOf(ctx.query.userid),
      source: ctx.query.source === "game" || ctx.query.source === "discord" ? ctx.query.source : undefined,
    });
    ok(ctx, { ...page });
  });

  router.get(`${admin}/bugreports/:id`, apiVersion, adminOnly, async (ctx) => {
    const id = reportId(ctx);
    if (id === null) return;
    // `peek`: the new dashboard reading again by itself. What the owner has not looked at stays unread.
    const report = await getBugReport(postgres.em.fork(), id, ctx.query.peek !== "1");
    if (!report) return refuse(ctx, Status.NOT_FOUND, "There is no such bug report.", "notFound");
    ok(ctx, { report });
  });

  for (const kind of ["screenshot", "picture"] as const satisfies readonly BugReportImageKind[]) {
    router.get(`${admin}/bugreports/:id/${kind}`, apiVersion, adminOnly, async (ctx) => {
      const id = reportId(ctx);
      if (id === null) return;
      const image = await getBugReportImage(postgres.em.fork(), id, kind);
      if (!image) return refuse(ctx, Status.NOT_FOUND, `This report has no ${kind}.`, "notFound");
      ctx.status = Status.OK;
      ctx.type = image.type;
      ctx.set("Cache-Control", "private, no-store");
      ctx.set("X-Content-Type-Options", "nosniff");
      ctx.body = image.bytes;
    });
  }

  router.post(`${admin}/bugreports/:id/ticket`, apiVersion, adminOnly, async (ctx) => {
    const id = reportId(ctx);
    if (id === null) return;
    const update = parseTicketUpdate(ctx.request.body);
    if (!update.ok) return refuse(ctx, Status.BAD_REQUEST, update.message, "badTicket");
    const report = await updateBugReportTicket(postgres.em.fork(), id, update.value, ctx.authUser.userid);
    if (!report) return refuse(ctx, Status.NOT_FOUND, "There is no such bug report.", "notFound");
    ok(ctx, { report });
  });

  // Replies and Shiny (dashboard support tools): written to the player in the
  // game's mail as "The game team".
  router.post(`${admin}/bugreports/:id/reply`, apiVersion, adminOnly, async (ctx) => {
    const id = reportId(ctx);
    if (id === null) return;
    const body = (ctx.request.body ?? {}) as Record<string, unknown>;
    const text = parseTeamText(body.message);
    if (!text.ok) return refuse(ctx, Status.BAD_REQUEST, text.message, "badReply");
    const em = postgres.em.fork();
    // Claude's own draft, unchanged, while it says something that is not so yet.
    const locked = await draftLock(em, { kind: "report", id }, text.text, await listRepairs(em, { reportId: id }));
    if (locked) return refuse(ctx, Status.CONFLICT, locked, "draftLocked");
    const outcome = await replyToReport(em, id, text.text, ctx.authUser.userid, getCurrentDateTime());
    if (outcome === "notFound") return refuse(ctx, Status.NOT_FOUND, "There is no such bug report.", "notFound");
    if (outcome !== "sent") return refuse(ctx, Status.CONFLICT, NO_REPLY_WORDS[outcome], outcome);
    ok(ctx, { report: await getBugReport(em, id) });
  });

  router.get(`${admin}/players`, apiVersion, adminOnly, async (ctx) => {
    const query = typeof ctx.query.q === "string" ? ctx.query.q : "";
    ok(ctx, { players: await searchPlayers(postgres.em.fork(), query) });
  });

  router.get(`${admin}/shiny`, apiVersion, adminOnly, async (ctx) => {
    ok(ctx, { ...(await listShinyAwards(postgres.em.fork(), { before: intOf(ctx.query.before), limit: intOf(ctx.query.limit) })) });
  });

  router.post(`${admin}/shiny`, apiVersion, adminOnly, async (ctx) => {
    const award = parseShinyAward(ctx.request.body);
    if (!award.ok) return refuse(ctx, Status.BAD_REQUEST, award.message, "badAward");
    const em = postgres.em.fork();
    const done = await giveShiny(em, award.value, ctx.authUser.userid, getCurrentDateTime());
    if (done.outcome !== "given" && done.outcome !== "already") {
      return refuse(ctx, Status.CONFLICT, AWARD_REFUSAL_WORDS[done.outcome], done.outcome);
    }
    const fromReport = award.value.bugReportId;
    ok(ctx, {
      award: done.award,
      already: done.outcome === "already",
      ...(fromReport !== null && { report: await getBugReport(em, fromReport) }),
    });
  });

  // Moderation (services/admin/moderation.ts): chat reports, a player's log,
  // warn, mute and ban, and the chat panel's sign-in to the chat server.
  router.get(`${admin}/chatreports`, apiVersion, adminOnly, async (ctx) => {
    ok(ctx, { ...(await listChatReports(postgres.em.fork(), { before: intOf(ctx.query.before), limit: intOf(ctx.query.limit) })) });
  });

  // Chat report cases (services/admin/chatCases.ts): every report of the same
  // line, and every reported line of a player not yet acted on, as one case.
  router.get(`${admin}/chatcases`, apiVersion, adminOnly, async (ctx) => {
    ok(ctx, {
      ...(await listChatCases(postgres.em.fork(), {
        status: ctx.query.status === "closed" ? "closed" : "open",
        offset: intOf(ctx.query.offset),
        limit: intOf(ctx.query.limit),
      })),
    });
  });

  // One case, open or closed (the inbox shows an open case's evidence).
  router.get(`${admin}/chatcases/:id`, apiVersion, adminOnly, async (ctx) => {
    const id = intOf(ctx.params.id);
    const view = id === undefined || id < 1 ? null : await getChatCase(postgres.em.fork(), id);
    if (!view) return refuse(ctx, Status.CONFLICT, CASE_REFUSAL_WORDS.notFound, "notFound");
    ok(ctx, { case: view, award: chatReportAward() });
  });

  router.post(`${admin}/chatcases/:id/act`, apiVersion, adminOnly, async (ctx) => {
    const id = intOf(ctx.params.id);
    if (id === undefined || id < 1) return refuse(ctx, Status.NOT_FOUND, CASE_REFUSAL_WORDS.notFound, "notFound");
    const action = parseCaseAction(ctx.request.body);
    if (!action.ok) return refuse(ctx, Status.BAD_REQUEST, action.message, "badRequest");
    const done = await actOnCase(postgres.em.fork(), id, action.value, ctx.authUser.userid, moderationEffects);
    if (done.outcome !== "done") {
      const status = done.outcome === "notFound" ? Status.NOT_FOUND : Status.CONFLICT;
      return refuse(ctx, status, CASE_REFUSAL_WORDS[done.outcome], done.outcome);
    }
    ok(ctx, { case: done.case });
  });

  router.post(`${admin}/chatcases/:id/award`, apiVersion, adminOnly, async (ctx) => {
    const id = intOf(ctx.params.id);
    if (id === undefined || id < 1) return refuse(ctx, Status.NOT_FOUND, CASE_REFUSAL_WORDS.notFound, "notFound");
    const award = parseCaseAward(ctx.request.body);
    if (!award.ok) return refuse(ctx, Status.BAD_REQUEST, award.message, "badAward");
    const done = await awardReporters(postgres.em.fork(), id, award.value, ctx.authUser.userid);
    if (done.outcome !== "done") return refuse(ctx, Status.NOT_FOUND, CASE_REFUSAL_WORDS.notFound, "notFound");
    ok(ctx, { case: done.case, given: done.given, already: done.already, failed: done.failed });
  });

  // Automatic chat flags and the chat log (services/admin/chatWatchAdmin.ts).
  router.get(`${admin}/chatflags`, apiVersion, adminOnly, async (ctx) => {
    const userid = intOf(ctx.query.userid);
    ok(ctx, {
      ...(await listChatFlags(postgres.em.fork(), {
        sort: ctx.query.sort === "serious" ? "serious" : "latest",
        slursOnly: ctx.query.slurs === "1",
        userid: userid !== undefined && userid > 0 ? userid : undefined,
        offset: intOf(ctx.query.offset),
        limit: intOf(ctx.query.limit),
        lines: intOf(ctx.query.lines),
      })),
    });
  });

  router.post(`${admin}/chatflags/:id/dismiss`, apiVersion, adminOnly, async (ctx) => {
    const id = playerId(ctx);
    if (id === null) return;
    const upTo = intOf((ctx.request.body as { upTo?: unknown } | undefined)?.upTo);
    if (upTo === undefined || upTo < 1) return refuse(ctx, Status.BAD_REQUEST, "Say which flags to dismiss.", "badRequest");
    const dismissed = await dismissChatFlags(postgres.em.fork(), id, upTo, ctx.authUser.userid);
    ok(ctx, { dismissed });
  });

  router.get(`${admin}/chatlog`, apiVersion, adminOnly, async (ctx) => {
    const text = (raw: unknown): string | undefined => (typeof raw === "string" && raw.trim() ? raw : undefined);
    const userid = intOf(ctx.query.userid);
    ok(ctx, {
      ...(await readChatLog(postgres.em.fork(), {
        userid: userid !== undefined && userid > 0 ? userid : undefined,
        player: text(ctx.query.player),
        q: text(ctx.query.q),
        channel: text(ctx.query.channel),
        until: intOf(ctx.query.until),
        flagged: ctx.query.flagged === "1",
        before: intOf(ctx.query.before),
        limit: intOf(ctx.query.limit),
      })),
    });
  });

  router.get(`${admin}/players/:id/moderation`, apiVersion, adminOnly, async (ctx) => {
    const id = playerId(ctx);
    if (id === null) return;
    const player = await playerModeration(postgres.em.fork(), id);
    if (!player) return refuse(ctx, Status.NOT_FOUND, MODERATION_REFUSAL_WORDS.noPlayer, "noPlayer");
    ok(ctx, { player });
  });

  // A player's attack log (services/admin/attackLogAdmin.ts): attacks they
  // made and attacks on them, with who they attack most and who attacks them
  // most. Read-only; every read is on one side's attack_logs index.
  router.get(`${admin}/players/:id/attacks`, apiVersion, adminOnly, async (ctx) => {
    const request = parseAttackLogQuery(ctx.params.id, ctx.query);
    if (!request.ok) return refuse(ctx, Status.BAD_REQUEST, request.message, "badRequest");
    const log = await playerAttackLog(postgres.em.fork(), request.value);
    if (!log) return refuse(ctx, Status.BAD_REQUEST, "There is no player with that account number.", "noPlayer");
    ok(ctx, { log });
  });

  // The Flagged list (services/admin/flaggedPlayers.ts): players the cheat
  // checks caught, from `bym.report`, newest first; and one player's entries.
  // Read-only.
  router.get(`${admin}/flagged`, apiVersion, adminOnly, async (ctx) => {
    ok(ctx, { players: await listFlaggedPlayers(postgres.em.fork()) });
  });

  router.get(`${admin}/flagged/:id`, apiVersion, adminOnly, async (ctx) => {
    const id = playerId(ctx);
    if (id === null) return;
    const detail = await flaggedPlayer(postgres.em.fork(), id);
    if (!detail) return refuse(ctx, Status.NOT_FOUND, "That player has not been flagged.", "notFlagged");
    ok(ctx, { ...detail });
  });

  // Suspicious play (services/suspicious/): the newest scan (or one by id)
  // with the recent scans; Scan now (today so far); and Send bot check on one
  // player. Report only: nothing here acts on a player by itself.
  router.get(`${admin}/suspicious`, apiVersion, adminOnly, async (ctx) => {
    const id = intOf(ctx.query.scan);
    const em = postgres.em.fork();
    const scan = await readScan(em, id !== undefined && id > 0 ? id : null);
    const pending = scan ? await pendingChecks(redis, Object.keys(scan.result.players).map(Number)) : [];
    ok(ctx, { scan, scans: await listScans(em), pending, running: scanNowRunning(), nextDailyAt: new Date(nextDailyAt()).toISOString() });
  });

  router.post(`${admin}/suspicious/scan`, apiVersion, adminOnly, async (ctx) => {
    const ran = await runScanNow(suspiciousDeps(), ctx.authUser.userid);
    if (ran.busy) return refuse(ctx, Status.CONFLICT, "A scan is already running. Try again in a moment.", "busy");
    const em = postgres.em.fork();
    const scan = await readScan(em, ran.row.id);
    const pending = scan ? await pendingChecks(redis, Object.keys(scan.result.players).map(Number)) : [];
    ok(ctx, { scan, scans: await listScans(em), pending, running: false, nextDailyAt: new Date(nextDailyAt()).toISOString() });
  });

  router.post(`${admin}/suspicious/botcheck/:id`, apiVersion, adminOnly, async (ctx) => {
    const id = playerId(ctx);
    if (id === null) return;
    const why = (ctx.request.body as { why?: unknown } | undefined)?.why;
    const sent = await sendBotCheck(postgres.em.fork(), redis, id, ctx.authUser.userid, typeof why === "string" ? why : "");
    if (sent.outcome === "noPlayer") return refuse(ctx, Status.NOT_FOUND, "There is no such player.", "noPlayer");
    if (sent.outcome === "alreadyPending") {
      return refuse(ctx, Status.CONFLICT, `${sent.username} already has a bot check waiting.`, "alreadyPending");
    }
    ok(ctx, { sent: true, username: sent.username });
  });

  router.post(`${admin}/players/:id/:kind`, apiVersion, adminOnly, async (ctx) => {
    const id = playerId(ctx);
    if (id === null) return;
    const kind = ctx.params.kind as ModerationKind;
    if (!["warn", "mute", "unmute", "ban", "unban"].includes(kind)) {
      return refuse(ctx, Status.NOT_FOUND, "There is no such step.", "notFound");
    }
    const request = parseModeration(kind, ctx.request.body);
    if (!request.ok) return refuse(ctx, Status.BAD_REQUEST, request.message, "badRequest");
    const em = postgres.em.fork();
    // A warning, pause or ban also closes the player's open chat case and word-filter lines.
    const { done, closed } = await moderatePlayer(em, id, request.value, ctx.authUser.userid, moderationEffects);
    if (done.outcome !== "done") {
      const status = done.outcome === "noPlayer" ? Status.NOT_FOUND : Status.CONFLICT;
      return refuse(ctx, status, MODERATION_REFUSAL_WORDS[done.outcome], done.outcome);
    }
    ok(ctx, { player: await playerModeration(em, id), closed });
  });

  // The moderation inbox (services/admin/moderationInbox.ts): one row per
  // player with open items from every source; one step closes them all.
  // Refusals are 400/409, never 404 for a known route (the page reads a 404
  // as signed out).
  router.get(`${admin}/inbox`, apiVersion, adminOnly, async (ctx) => {
    const source = ctx.query.source === "reports" || ctx.query.source === "filter" ? ctx.query.source : "all";
    const userid = intOf(ctx.query.userid);
    ok(ctx, {
      ...(await listInbox(postgres.em.fork(), {
        source,
        userid: userid !== undefined && userid > 0 ? userid : undefined,
        offset: intOf(ctx.query.offset),
        limit: intOf(ctx.query.limit),
      })),
    });
  });

  // The Closed list: decisions of the last 30 days, a reported line the word
  // filter also caught counted once.
  router.get(`${admin}/inbox/closed`, apiVersion, adminOnly, async (ctx) => {
    const userid = intOf(ctx.query.userid);
    ok(ctx, {
      ...(await listClosed(postgres.em.fork(), {
        userid: userid !== undefined && userid > 0 ? userid : undefined,
        offset: intOf(ctx.query.offset),
        limit: intOf(ctx.query.limit),
      })),
    });
  });

  router.post(`${admin}/inbox/:id/act`, apiVersion, adminOnly, async (ctx) => {
    const id = playerId(ctx);
    if (id === null) return;
    const parsed = parseInboxAction(ctx.request.body);
    if (!parsed.ok) return refuse(ctx, Status.BAD_REQUEST, parsed.message, "badRequest");
    const done = await actOnInboxPlayer(
      postgres.em.fork(),
      id,
      parsed.value.action,
      parsed.value.seen,
      ctx.authUser.userid,
      moderationEffects,
    );
    if (done.outcome !== "done") return refuse(ctx, Status.CONFLICT, INBOX_REFUSAL_WORDS[done.outcome], done.outcome);
    ok(ctx, { closed: done.closed, player: done.player });
  });

  // Chat moderators (services/admin/chatModerators.ts): a blue [Mod] badge in
  // chat, nothing more. Refusals are 400/409, never 404 (the page reads a 404
  // as signed out).
  // Alliance reports and admin actions (services/alliance/allianceModeration.ts,
  // design v5 §13): open reports one row per alliance; rename to
  // "#Alliance {id}", clear the ad, or disband; each logged and closing the
  // alliance's open reports. A gone alliance is a 409, not a 404.
  router.get(`${admin}/alliancereports`, apiVersion, adminOnly, async (ctx) => {
    ok(ctx, {
      reports: await listAllianceReports(postgres.em.fork(), {
        offset: intOf(ctx.query.offset),
        limit: intOf(ctx.query.limit),
        alliance: intOf(ctx.query.alliance),
      }),
    });
  });

  router.get(`${admin}/alliances/:id/log`, apiVersion, adminOnly, async (ctx) => {
    const id = intOf(ctx.params.id);
    if (id === undefined || id < 1) return refuse(ctx, Status.BAD_REQUEST, "There is no such alliance.", "noAlliance");
    ok(ctx, { log: await allianceAdminLog(postgres.em.fork(), id) });
  });

  router.post(`${admin}/alliances/:id/:kind`, apiVersion, adminOnly, async (ctx) => {
    const id = intOf(ctx.params.id);
    if (id === undefined || id < 1) return refuse(ctx, Status.BAD_REQUEST, "There is no such alliance.", "noAlliance");
    const kinds: Record<string, AllianceAdminAction | "dismiss"> = {
      rename: "rename",
      clearad: "clear_ad",
      disband: "disband",
      dismiss: "dismiss",
    };
    const kind = kinds[ctx.params.kind ?? ""];
    if (!kind) return refuse(ctx, Status.BAD_REQUEST, "There is no such step.", "badRequest");
    const em = postgres.em.fork();
    if (kind === "dismiss") {
      ok(ctx, { closed: await dismissAllianceReports(em, id, ctx.authUser.userid) });
      return;
    }
    const done = await adminAllianceAction(em, id, ctx.authUser.userid, kind);
    if (done.outcome === "nameTaken") {
      return refuse(
        ctx,
        Status.CONFLICT,
        `Another alliance already has the name "${done.name}", so this one was not renamed. Disband or rename that one first.`,
        "nameTaken"
      );
    }
    if (done.outcome !== "done") return refuse(ctx, Status.CONFLICT, "That alliance no longer exists.", "noAlliance");
    ok(ctx, { closed: done.closed });
  });

  router.get(`${admin}/moderators`, apiVersion, adminOnly, async (ctx) => {
    ok(ctx, { moderators: await listModerators(postgres.em.fork()) });
  });

  // Moderators' bans and mutes (services/admin/modSteps.ts), newest first.
  // Undo and Make permanent are the player steps above (players/:id/unban|unmute|ban).
  router.get(`${admin}/modsteps`, apiVersion, adminOnly, async (ctx) => {
    const offset = intOf(ctx.query.offset);
    ok(ctx, { ...(await listModSteps(postgres.em.fork(), { offset: offset !== undefined && offset > 0 ? offset : 0 })) });
  });

  router.post(`${admin}/moderators`, apiVersion, adminOnly, async (ctx) => {
    const request = parseModeratorAdd(ctx.request.body);
    if (!request.ok) return refuse(ctx, Status.BAD_REQUEST, request.message, "badRequest");
    const done = await addModerator(postgres.em.fork(), request.value.player, ctx.authUser.userid, moderatorEffects);
    if (done.outcome === "noPlayer") return refuse(ctx, Status.BAD_REQUEST, MODERATOR_REFUSAL_WORDS.noPlayer, "noPlayer");
    if (done.outcome !== "added") return refuse(ctx, Status.CONFLICT, MODERATOR_REFUSAL_WORDS[done.outcome], done.outcome);
    ok(ctx, { moderator: done.moderator });
  });

  // The chat filter's watched words (services/chat/watchWords.ts; owner 24 Nov
  // 2026): the Chat filter tab lists them with their hits in the last 7 days,
  // adds and removes them; the chat server picks a change up at once.
  router.get(`${admin}/watchwords`, apiVersion, adminOnly, async (ctx) => {
    const [words, hits] = await Promise.all([readWatchWords(postgres.em.fork()), readHits(redis, Date.now()).catch(() => ({}))]);
    ok(ctx, { words: words.map((word) => ({ ...word, hits: word.kind === "context" ? null : ((hits as Record<string, number>)[word.word] ?? 0) })), days: HIT_DAYS });
  });

  router.post(`${admin}/watchwords`, apiVersion, adminOnly, async (ctx) => {
    const request = parseWatchWord(ctx.request.body);
    if (!request.ok) return refuse(ctx, Status.BAD_REQUEST, request.message, "badRequest");
    const done = await addWatchWord(postgres.em.fork(), request.value, ctx.authUser.userid);
    if (done.outcome === "already") return refuse(ctx, Status.CONFLICT, "That word is already on the list.", "already");
    await publishWatchWordsChanged();
    ok(ctx, { word: { ...done.row, hits: done.row.kind === "context" ? null : 0 } });
  });

  router.post(`${admin}/watchwords/:id/remove`, apiVersion, adminOnly, async (ctx) => {
    const id = intOf(ctx.params.id);
    const removed = id !== undefined && id > 0 && (await removeWatchWord(postgres.em.fork(), id, ctx.authUser.userid));
    if (!removed) return refuse(ctx, Status.CONFLICT, "That word is no longer on the list.", "gone");
    await publishWatchWordsChanged();
    ok(ctx, { removed: id });
  });

  router.post(`${admin}/moderators/:id/remove`, apiVersion, adminOnly, async (ctx) => {
    const id = intOf(ctx.params.id);
    if (id === undefined || id < 1) return refuse(ctx, Status.BAD_REQUEST, MODERATOR_REFUSAL_WORDS.notModerator, "notModerator");
    const removed = await removeModerator(postgres.em.fork(), id, ctx.authUser.userid, moderatorEffects);
    if (!removed) return refuse(ctx, Status.CONFLICT, MODERATOR_REFUSAL_WORDS.notModerator, "notModerator");
    ok(ctx, { removed: id });
  });

  // Moderator mail (services/mail/modMail.ts): every conversation a moderator
  // is in, the newest first, searched by moderator and/or player (name or
  // #number); and one conversation whole, both sides. The log is a copy
  // nothing else deletes, so it outlasts the mail itself.
  router.get(`${admin}/modmail`, apiVersion, adminOnly, async (ctx) => {
    ok(ctx, await listModConversations(postgres.em.fork(), parseModMailQuery(ctx.query as Record<string, unknown>)));
  });

  router.get(`${admin}/modmail/:threadid`, apiVersion, adminOnly, async (ctx) => {
    const threadid = intOf(ctx.params.threadid);
    const conversation =
      threadid !== undefined && threadid > 0 ? await readModConversation(postgres.em.fork(), threadid) : null;
    if (!conversation) return refuse(ctx, Status.NOT_FOUND, "No moderator mail in that conversation.", "notFound");
    ok(ctx, { conversation });
  });

  router.post(`${admin}/chat/session`, apiVersion, adminOnly, async (ctx) => {
    const server = process.env.CHAT_WS_HOST;
    if (!server) return refuse(ctx, Status.CONFLICT, "Chat is switched off on this server.", "noChat");
    const country = countryChannelFor(ctx.authUser.country);
    ok(ctx, {
      server,
      userId: ctx.authUser.userid,
      token: await getOrCreateChatToken(ctx.authUser.userid),
      rooms: [...GLOBAL_ROOMS, ...(country ? [{ channel: country, label: ctx.authUser.country! }] : [])],
    });
  });

  router.get(`${admin}/errors`, apiVersion, adminOnly, async (ctx) => {
    const source = ctx.query.source === "browser" || ctx.query.source === "server" ? ctx.query.source : undefined;
    const sort = ctx.query.sort === "count" ? "count" : "last";
    const sinceDays = intOf(ctx.query.sinceDays);
    // Needs action, Watch or Noise (`services/errors/errorSort.ts`); all three when left out.
    const bucket = ERROR_BUCKETS.find((b) => b === ctx.query.bucket) as ErrorBucket | undefined;
    const em = postgres.em.fork();
    const { groups, buckets } = await readErrorList(em, {
      source,
      bucket,
      sort,
      limit: intOf(ctx.query.limit),
      ...(sinceDays !== undefined && sinceDays > 0 && { since: new Date(Date.now() - sinceDays * DAY_MS) }),
    });
    ok(ctx, { groups, buckets, totals: await errorTotals(em) });
  });

  // Server health and open alerts (docs/alerts.md). It never throws: a failed
  // part (the database down, say) is reported as failed.
  router.get(`${admin}/health`, apiVersion, adminOnly, async (ctx) => {
    ok(ctx, { ...(await adminHealthReport({ sql: (query) => postgres.em.fork().execute(query), redis })) });
  });
};
