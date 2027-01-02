import { RateLimit } from "koa2-ratelimit";
import { Env } from "../enums/Env.js";
import { Status } from "../enums/StatusCodes.js";
import type { Context } from "koa";
import { SPAM_LIMITS, type SpamLimit } from "../config/SpamLimitConfig.js";
import { LINK_REFUSALS } from "../services/discordLink/refusals.js";
import { addressBucket } from "../utils/addressBucket.js";

/**
 * Keys a limiter by account, falling back to IP only for unauthenticated routes.
 *
 * The limiter's prefix is part of the key because koa2-ratelimit keeps every
 * limiter's counters in one shared store and uses a custom keyGenerator's result as
 * the key verbatim; it only adds prefixKey in its default generator. Without the
 * prefix, every limiter keyed by user counts into the same bucket, so browsing the
 * map could rate limit an alliance join request or a username change.
 *
 * @param {string} prefixKey - The limiter's prefixKey, which scopes its counters.
 * @returns {(ctx: Context) => Promise<string>} The key generator for that limiter.
 */
const byUser = (prefixKey: string) => async (ctx: Context) => `${prefixKey}|${ctx.authUser?.userid ?? ctx.ip}`;

/**
 * Rate limit for MR2 getarea - 120 requests per minute per user.
 */
export const getAreaLimiter = RateLimit.middleware({
  interval: { min: 1 },
  max: 120,
  prefixKey: "getarea",
  keyGenerator: byUser("getarea"),
  handler: async (ctx: Context) => {
    ctx.status = Status.TOO_MANY_REQUESTS;
    ctx.body = { error: "Too many area requests. Please slow down." };
  },
});

/**
 * Rate limit for `/worldmapv2/sight` (issue #330) - fetched on entering the
 * map, on Refresh, and whenever a `getarea` `sv` changes, so far fewer times
 * a minute than `getarea` itself.
 */
export const sightLimiter = RateLimit.middleware({
  interval: { min: 1 },
  max: 30,
  prefixKey: "sight",
  keyGenerator: byUser("sight"),
  handler: async (ctx: Context) => {
    ctx.status = Status.TOO_MANY_REQUESTS;
    ctx.body = { error: "Too many sight requests. Please slow down." };
  },
});

/**
 * Rate limit for the unauthenticated public read routes (worlds, leaderboards).
 * Both are Redis cached, so this bounds cache misses rather than the cached
 * path. Keyed by IP because there is no account to key on.
 */
export const publicReadLimiter = RateLimit.middleware({
  interval: { min: 1 },
  max: 30,
  prefixKey: "public-read",
  handler: async (ctx: Context) => {
    ctx.status = Status.TOO_MANY_REQUESTS;
    ctx.body = { error: "Too many requests. Please try again shortly." };
  },
});

/**
 * Rate limit for the MR2 terrain blob - 10 requests per minute per API consumer.
 *
 * Sized so one caller can bootstrap or revalidate every MR2 world inside a
 * single window; 304s pass through the limiter too.
 */
export const terrainLimiter = RateLimit.middleware({
  interval: { min: 1 },
  max: 10,
  prefixKey: "terrain",
  keyGenerator: async (ctx: Context) => `terrain|${ctx.state.apiConsumer ?? ctx.ip}`,
  handler: async (ctx: Context) => {
    ctx.status = Status.TOO_MANY_REQUESTS;
    ctx.body = { error: "Too many terrain requests. Please slow down." };
  },
});

/**
 * Rate limit for the MR2 occupancy snapshot - 10 requests per minute per API consumer.
 *
 * The payload is rebuilt at most once a minute, so anything above that rate is
 * served from cache or answered with a 304.
 */
export const snapshotLimiter = RateLimit.middleware({
  interval: { min: 1 },
  max: 10,
  prefixKey: "snapshot",
  keyGenerator: async (ctx: Context) => `snapshot|${ctx.state.apiConsumer ?? ctx.ip}`,
  handler: async (ctx: Context) => {
    ctx.status = Status.TOO_MANY_REQUESTS;
    ctx.body = { error: "Too many snapshot requests. Please slow down." };
  },
});

/**
 * Rate limit for the MR2 alliance snapshot - 10 requests per minute per API consumer.
 */
export const alliancesLimiter = RateLimit.middleware({
  interval: { min: 1 },
  max: 10,
  prefixKey: "alliances",
  keyGenerator: async (ctx: Context) => `alliances|${ctx.state.apiConsumer ?? ctx.ip}`,
  handler: async (ctx: Context) => {
    ctx.status = Status.TOO_MANY_REQUESTS;
    ctx.body = { error: "Too many alliance requests. Please slow down." };
  },
});

/**
 * Rate limit for the attack log - 30 requests per minute per user (security
 * audit 2026-10-29, M3). Each answer can hold 50 full attack reports.
 */
export const attackLogsLimiter = RateLimit.middleware({
  interval: { min: 1 },
  max: 30,
  prefixKey: "attacklogs",
  keyGenerator: byUser("attacklogs"),
  handler: async (ctx: Context) => {
    ctx.status = Status.TOO_MANY_REQUESTS;
    ctx.body = { error: "Too many attack log requests. Please slow down." };
  },
});

/**
 * Rate limit for the MR2 takeover quote - 60 requests per minute per user.
 *
 * The map asks once per camp or outpost the player selects, and again when
 * the cell changes under the panel, so this is far above normal clicking.
 */
export const takeoverQuoteLimiter = RateLimit.middleware({
  interval: { min: 1 },
  max: 60,
  prefixKey: "takeoverquote",
  keyGenerator: byUser("takeoverquote"),
  handler: async (ctx: Context) => {
    ctx.status = Status.TOO_MANY_REQUESTS;
    ctx.body = { error: "Too many takeover price requests. Please slow down." };
  },
});

/**
 * Rate limit for the alliance browse/search - 30 requests per minute per user.
 */
export const searchAlliancesLimiter = RateLimit.middleware({
  interval: { min: 1 },
  max: 30,
  prefixKey: "searchalliances",
  keyGenerator: byUser("searchalliances"),
  handler: async (ctx: Context) => {
    ctx.status = Status.TOO_MANY_REQUESTS;
    ctx.body = { error: "Too many alliance searches. Please slow down." };
  },
});

/**
 * Rate limit for a leader inviting players - 20 per minute per user.
 */
export const allianceInviteLimiter = RateLimit.middleware({
  interval: { min: 1 },
  max: 20,
  prefixKey: "alliance-invite",
  keyGenerator: byUser("alliance-invite"),
  handler: async (ctx: Context) => {
    ctx.status = Status.TOO_MANY_REQUESTS;
    ctx.body = { error: "Too many alliance invites. Please slow down." };
  },
});

/**
 * Rate limit for a player asking to join an alliance - 10 per minute per user.
 */
export const allianceJoinRequestLimiter = RateLimit.middleware({
  interval: { min: 1 },
  max: 10,
  prefixKey: "alliance-join-request",
  keyGenerator: byUser("alliance-join-request"),
  handler: async (ctx: Context) => {
    ctx.status = Status.TOO_MANY_REQUESTS;
    ctx.body = { error: "Too many join requests. Please slow down." };
  },
});

/**
 * Rate limit for user registration - 3 requests per hour in prod, per minute in dev.
 */
export const registerLimiter = RateLimit.middleware({
  interval: { min: process.env.ENV === Env.PROD ? 60 : 1 },
  max: 3,
  prefixKey: "register",
  handler: async (ctx: Context) => {
    ctx.status = Status.TOO_MANY_REQUESTS;
    ctx.body = {
      error: "Too many accounts were created from your network. Please try again later.",
    };
  },
});

/**
 * Rate limit for username changes - 5 requests per hour per user.
 */
export const changeUsernameLimiter = RateLimit.middleware({
  interval: { min: 60 },
  max: 5,
  prefixKey: "changeusername",
  keyGenerator: byUser("changeusername"),
  handler: async (ctx: Context) => {
    ctx.status = Status.TOO_MANY_REQUESTS;
    ctx.body = {
      error: "Too many username change attempts. Please try again later.",
    };
  },
});

/**
 * Rate limit for login - 30 requests per 5 minutes in prod, 30 per minute in dev,
 * per address, an IPv6 address counted by its /64 (`utils/addressBucket.ts`).
 */
export const loginLimiter = RateLimit.middleware({
  interval: { min: process.env.ENV === Env.PROD ? 5 : 1 },
  max: 30,
  prefixKey: "login",
  keyGenerator: async (ctx: Context) => `login|${addressBucket(ctx.ip)}`,
  handler: async (ctx: Context) => {
    ctx.status = Status.TOO_MANY_REQUESTS;
    ctx.body = { error: "Too many login attempts. Please try again later." };
  },
});

/**
 * Rate limits for forgot-password (issue #316): each request sends an email, so
 * one address can ask for 10 an hour and one email can be sent 3 an hour,
 * whoever asks. Both answer the same for an email with or without an account.
 */
export const forgotPasswordIpLimiter = RateLimit.middleware({
  interval: { min: 60 },
  max: 10,
  prefixKey: "forgot-password-ip",
  handler: async (ctx: Context) => {
    ctx.status = Status.TOO_MANY_REQUESTS;
    ctx.body = { message: "Too many password reset requests. Please try again later." };
  },
});

/** The email as it is looked up: trimmed and lowercased, as the schema does. */
const requestedEmail = (ctx: Context): string => {
  const email = (ctx.request.body as { email?: unknown } | undefined)?.email;
  return typeof email === "string" ? email.trim().toLowerCase() : "";
};

export const forgotPasswordEmailLimiter = RateLimit.middleware({
  interval: { min: 60 },
  max: 3,
  prefixKey: "forgot-password-email",
  keyGenerator: async (ctx: Context) => `forgot-password-email|${requestedEmail(ctx)}`,
  handler: async (ctx: Context) => {
    ctx.status = Status.TOO_MANY_REQUESTS;
    ctx.body = { message: "Too many password reset requests. Please try again later." };
  },
});

/**
 * Rate limit for setting a new password from a reset link (issue #316) - 10
 * per 15 minutes per IP. Each try hashes a password.
 */
export const resetPasswordLimiter = RateLimit.middleware({
  interval: { min: 15 },
  max: 10,
  prefixKey: "reset-password",
  handler: async (ctx: Context) => {
    ctx.status = Status.TOO_MANY_REQUESTS;
    ctx.body = { message: "Too many password reset attempts. Please try again later." };
  },
});

/**
 * Rate limit for auto-attacks (issue #221) - 10 a minute per user, the owner's
 * figure. Each runs a battle replay, and one is in progress at a time besides
 * (`services/base/autoAttack/autoAttack.ts`).
 */
export const autoAttackLimiter = RateLimit.middleware({
  interval: { min: 1 },
  max: 10,
  prefixKey: "autoattack",
  keyGenerator: byUser("autoattack"),
  handler: async (ctx: Context) => {
    ctx.status = Status.TOO_MANY_REQUESTS;
    ctx.body = { error: "Too many auto-attacks. Please wait a minute.", data: { reason: "rateLimited" } };
  },
});

/**
 * Rate limits for the in-game check (#273) - 20 reads and 20 answers a minute
 * per user, each counted on its own. The client asks once per check and a
 * person taps a few times; the picture is kept, not drawn on each read, but
 * a read still sends about 250 KB.
 */
export const botCheckReadLimiter = RateLimit.middleware({
  interval: { min: 1 },
  max: 20,
  prefixKey: "botcheck-read",
  keyGenerator: byUser("botcheck-read"),
  handler: async (ctx: Context) => {
    ctx.status = Status.TOO_MANY_REQUESTS;
    ctx.body = { error: "Too many check requests. Please wait a minute.", data: { reason: "rateLimited" } };
  },
});

/**
 * The invisible Turnstile check's reports and switch reads: the client sends
 * one of each at sign-in and every 30 minutes, a reload or two more. Six a
 * minute per user leaves room for that and stops a flood of `siteverify` calls.
 */
export const turnstileLimiter = RateLimit.middleware({
  interval: { min: 1 },
  max: 6,
  prefixKey: "turnstile-play",
  keyGenerator: byUser("turnstile-play"),
  handler: async (ctx: Context) => {
    ctx.status = Status.TOO_MANY_REQUESTS;
    ctx.body = { error: "Too many requests. Please wait a minute.", data: { reason: "rateLimited" } };
  },
});

export const botCheckAnswerLimiter = RateLimit.middleware({
  interval: { min: 1 },
  max: 20,
  prefixKey: "botcheck-answer",
  keyGenerator: byUser("botcheck-answer"),
  handler: async (ctx: Context) => {
    ctx.status = Status.TOO_MANY_REQUESTS;
    ctx.body = { error: "Too many answers. Please wait a minute.", data: { reason: "rateLimited" } };
  },
});

/**
 * Rate limit for the world map's move tray (beta 9 #7) - 30 a minute per user:
 * it reads every own yard's army when a move starts and after each move.
 */
export const ownArmiesLimiter = RateLimit.middleware({
  interval: { min: 1 },
  max: 30,
  prefixKey: "ownarmies",
  keyGenerator: byUser("ownarmies"),
  handler: async (ctx: Context) => {
    ctx.status = Status.TOO_MANY_REQUESTS;
    ctx.body = { error: "Too many requests. Please slow down." };
  },
});

/**
 * Rate limit for the Repeat attack's place in the battle line (patch 9.1) -
 * 90 a minute per user: the working bar asks about once a second, and only
 * while a Repeat attack is out.
 */
export const autoAttackQueueLimiter = RateLimit.middleware({
  interval: { min: 1 },
  max: 90,
  prefixKey: "autoattackqueue",
  keyGenerator: byUser("autoattackqueue"),
  handler: async (ctx: Context) => {
    ctx.status = Status.TOO_MANY_REQUESTS;
    ctx.body = { error: "Too many requests. Please slow down." };
  },
});

/**
 * Rate limit for the auto-attack plan and its replay - 120 a minute per user:
 * the map asks for a camp's plan each time its panel opens.
 */
export const autoAttackPlanLimiter = RateLimit.middleware({
  interval: { min: 1 },
  max: 120,
  prefixKey: "autoattackplan",
  keyGenerator: byUser("autoattackplan"),
  handler: async (ctx: Context) => {
    ctx.status = Status.TOO_MANY_REQUESTS;
    ctx.body = { error: "Too many requests. Please slow down." };
  },
});

/**
 * Rate limit for the Defences list and its replays (issue #360) - 60 a minute
 * per user: the screen asks for the list each time it opens, and a replay
 * each time Watch is pressed; a replay unzips a whole yard.
 */
export const defencesLimiter = RateLimit.middleware({
  interval: { min: 1 },
  max: 60,
  prefixKey: "defences",
  keyGenerator: byUser("defences"),
  handler: async (ctx: Context) => {
    ctx.status = Status.TOO_MANY_REQUESTS;
    ctx.body = { error: "Too many requests. Please slow down." };
  },
});

/**
 * Rate limit for the leaderboard (beta.4) - 30 a minute per user. The panel
 * asks once each time it opens, and the board is cached, so this bounds the
 * rare rebuild rather than the read.
 */
export const leaderboardLimiter = RateLimit.middleware({
  interval: { min: 1 },
  max: 30,
  prefixKey: "leaderboard",
  keyGenerator: byUser("leaderboard"),
  handler: async (ctx: Context) => {
    ctx.status = Status.TOO_MANY_REQUESTS;
    ctx.body = { error: "Too many requests. Please slow down." };
  },
});

/**
 * Rate limit for reporting chat lines (issue #282) - 10 per 15 minutes per user:
 * enough to report a spammer's run of lines, not enough to flood the table.
 */
export const chatReportLimiter = RateLimit.middleware({
  interval: { min: 15 },
  max: 10,
  prefixKey: "chat-report",
  keyGenerator: byUser("chat-report"),
  handler: async (ctx: Context) => {
    ctx.status = Status.TOO_MANY_REQUESTS;
    ctx.body = { error: "You have sent a lot of reports. Please wait a few minutes.", reason: "rateLimited" };
  },
});

/**
 * Builds a spam limiter (issue #323) from its entry in `SPAM_LIMITS`, keyed by
 * player. Limiters given the same prefix share one count.
 *
 * @param {string} prefixKey - Scopes the limiter's counters.
 * @param {SpamLimit} limit - How many in how many minutes.
 * @param {(ctx: Context) => void} handler - Answers a refused request.
 * @param {(ctx: Context) => boolean} skip - True for a request this limiter does not count.
 */
const spamLimiter = (
  prefixKey: string,
  limit: SpamLimit,
  handler: (ctx: Context) => void,
  skip?: (ctx: Context) => boolean
) =>
  RateLimit.middleware({
    interval: { min: limit.minutes },
    max: limit.max,
    prefixKey,
    keyGenerator: byUser(prefixKey),
    ...(skip && { skip: async (ctx: Context) => skip(ctx) }),
    handler: async (ctx: Context) => handler(ctx),
  });

/**
 * A mail refusal: `message` is what the web mailbox shows (`sendRefusal`),
 * `error` what Flash reads.
 */
const mailRefusal = (text: string) => (ctx: Context) => {
  ctx.status = Status.TOO_MANY_REQUESTS;
  ctx.body = { error: text, message: text, reason: "rateLimited" };
};

/** The `type` of a `sendmessage` body: "message", "trucerequest", ... */
const mailType = (ctx: Context): unknown => (ctx.request.body as { type?: unknown } | undefined)?.type;

const isTruceRequest = (ctx: Context) => mailType(ctx) === "trucerequest";

const truceRefusal = mailRefusal("You have proposed a lot of truces. Please wait a while before proposing another.");

/** Mail sent or replied to; a truce request is counted by the truce limit instead. */
export const playerMailLimiter = spamLimiter(
  "player-mail",
  SPAM_LIMITS.playerMail,
  mailRefusal("You have sent a lot of mail. Please wait a while before sending more."),
  isTruceRequest
);

/** A truce proposed from a yard (`requesttruce`). */
export const truceRequestLimiter = spamLimiter("truce-request", SPAM_LIMITS.truceRequest, truceRefusal);

/** A truce proposed in a thread (`sendmessage` "trucerequest"), counted with `truceRequestLimiter`. */
export const mailTruceRequestLimiter = spamLimiter(
  "truce-request",
  SPAM_LIMITS.truceRequest,
  truceRefusal,
  (ctx) => !isTruceRequest(ctx)
);

export const threadReportLimiter = spamLimiter(
  "thread-report",
  SPAM_LIMITS.threadReport,
  mailRefusal("You have reported a lot of threads. Please wait a while before reporting more.")
);

/** Alliances created and edited, counted together. */
export const allianceCreateEditLimiter = spamLimiter("alliance-create-edit", SPAM_LIMITS.allianceCreateEdit, (ctx) => {
  ctx.status = Status.TOO_MANY_REQUESTS;
  ctx.body = { error: "You have changed alliances a lot. Please wait a while and try again.", reason: "rateLimited" };
});

/**
 * Rate limit for the friends search (issue #368, `docs/design/friends.md`
 * §7.7) - 30 a minute per user: the Find tab searches as the player types.
 */
export const friendSearchLimiter = RateLimit.middleware({
  interval: { min: 1 },
  max: 30,
  prefixKey: "friend-search",
  keyGenerator: byUser("friend-search"),
  handler: async (ctx: Context) => {
    ctx.status = Status.TOO_MANY_REQUESTS;
    ctx.body = { error: "Too many searches. Please slow down.", reason: "rateLimited" };
  },
});

/**
 * Rate limit for the friends lists (issue #368): the list, the requests, the
 * suggestions and the blocked list - 60 a minute per user, counted together.
 * The client reads them on open, on a friend notification and every few minutes.
 */
export const friendsReadLimiter = RateLimit.middleware({
  interval: { min: 1 },
  max: 60,
  prefixKey: "friends-read",
  keyGenerator: byUser("friends-read"),
  handler: async (ctx: Context) => {
    ctx.status = Status.TOO_MANY_REQUESTS;
    ctx.body = { error: "Too many requests. Please slow down.", reason: "rateLimited" };
  },
});

/** A friends refusal for a spam limit: `message` for the web client, `error` as elsewhere. */
const friendsRefusal = (text: string) => (ctx: Context) => {
  ctx.status = Status.TOO_MANY_REQUESTS;
  ctx.body = { error: text, message: text, reason: "rateLimited" };
};

/** Friend requests sent (issue #368). */
export const friendRequestLimiter = spamLimiter(
  "friend-request",
  SPAM_LIMITS.friendRequest,
  friendsRefusal("You have sent a lot of friend requests. Please wait a while before sending more.")
);

/** Friend requests answered or cancelled, friends removed, players blocked or unblocked (issue #368). */
export const friendActionLimiter = spamLimiter(
  "friend-action",
  SPAM_LIMITS.friendAction,
  friendsRefusal("You have done that a lot. Please wait a while and try again.")
);

/** Practice commands and map reads are independent of the Events page budget. */
export const dominionPracticeLimiter = RateLimit.middleware({
  interval: { min: 1 },
  max: 120,
  prefixKey: "dominion-practice",
  keyGenerator: byUser("dominion-practice"),
  handler: async (ctx: Context) => {
    ctx.status = Status.TOO_MANY_REQUESTS;
    ctx.body = { error: "Please wait a moment before your next practice action." };
  },
});

const discordLinkRefusal = (ctx: Context) => {
  ctx.status = Status.TOO_MANY_REQUESTS;
  ctx.body = { error: LINK_REFUSALS.tooOften, reason: "tooOften" };
};

/** "Connect Discord": tries started, and returns from Discord handed in (each a few calls to Discord). */
export const discordLinkStartLimiter = spamLimiter("discord-link-start", SPAM_LIMITS.discordLink, discordLinkRefusal);
export const discordLinkFinishLimiter = spamLimiter("discord-link-finish", SPAM_LIMITS.discordLink, discordLinkRefusal);
export const discordLinkCodeLimiter = spamLimiter("discord-link-code", SPAM_LIMITS.discordLinkCode, discordLinkRefusal);

/**
 * Rate limit for the Events page's reads and the "What's new" record
 * (`controllers/events/eventsState.ts`): 30 a minute per user, counted
 * together. The client reads the events when the yard opens, when the page
 * opens and after a claim.
 */
export const eventsLimiter = RateLimit.middleware({
  interval: { min: 1 },
  max: 30,
  prefixKey: "events",
  keyGenerator: byUser("events"),
  handler: async (ctx: Context) => {
    ctx.status = Status.TOO_MANY_REQUESTS;
    ctx.body = { error: "Too many requests. Please slow down.", reason: "rateLimited" };
  },
});

/**
 * Bug reports sent (`controllers/bugReports/submitBugReport.ts`), signed in
 * by account, signed out by IP. Counted before the Turnstile check, so a
 * script cannot keep Cloudflare busy; the daily cap is the table's own count.
 */
export const bugReportLimiter = spamLimiter("bug-report", SPAM_LIMITS.bugReport, (ctx) => {
  const text = "You have sent a lot of reports. Please wait a while before sending another.";
  ctx.status = Status.TOO_MANY_REQUESTS;
  ctx.body = { error: text, message: text, reason: "bugReportLimit" };
});

/**
 * Browser error batches (`controllers/errors/clientErrors.ts`), signed in by
 * account, signed out by IP. Over the limit the client stops sending until the
 * page is reloaded.
 */
export const clientErrorLimiter = spamLimiter("client-errors", SPAM_LIMITS.clientErrors, (ctx) => {
  ctx.status = Status.TOO_MANY_REQUESTS;
  ctx.body = { error: "Too many error reports.", reason: "rateLimited" };
});

/**
 * The game page's safety-rule reports (`middleware/cspReport.ts`, patch 11.7),
 * by address (anyone may post them, signed in or not). Over the limit the
 * report is answered like any other and dropped.
 */
export const cspReportLimiter = RateLimit.middleware({
  interval: { min: SPAM_LIMITS.cspReports.minutes },
  max: SPAM_LIMITS.cspReports.max,
  prefixKey: "csp-report",
  keyGenerator: async (ctx: Context) => `csp-report|${addressBucket(ctx.ip)}`,
  handler: async (ctx: Context) => {
    ctx.status = Status.NO_CONTENT;
  },
});

/**
 * Map Room 2 open timings (`controllers/maproom/clientTiming.ts`): 4 a minute
 * per account. The client sends at most two a page load, so only a reload
 * loop or a script meets this.
 */
export const clientTimingLimiter = RateLimit.middleware({
  interval: { min: 1 },
  max: 4,
  prefixKey: "client-timing",
  keyGenerator: byUser("client-timing"),
  handler: async (ctx: Context) => {
    ctx.status = Status.TOO_MANY_REQUESTS;
    ctx.body = { error: "Too many timing reports.", reason: "rateLimited" };
  },
});

/**
 * The game's announcement reads and "Got it" (`controllers/announcements/routes.ts`):
 * 30 a minute per user. The client reads them once a yard visit and from the
 * Account menu.
 */
export const announcementsLimiter = RateLimit.middleware({
  interval: { min: 1 },
  max: 30,
  prefixKey: "announcements",
  keyGenerator: byUser("announcements"),
  handler: async (ctx: Context) => {
    ctx.status = Status.TOO_MANY_REQUESTS;
    ctx.body = { error: "Too many requests. Please slow down.", reason: "rateLimited" };
  },
});

/**
 * An announcement's pictures (`controllers/announcements/routes.ts`), which
 * need no sign-in: 120 a minute per IP. Browsers keep them a day.
 */
export const announcementImageLimiter = RateLimit.middleware({
  interval: { min: 1 },
  max: 120,
  prefixKey: "announcement-images",
  handler: async (ctx: Context) => {
    ctx.status = Status.TOO_MANY_REQUESTS;
    ctx.body = { error: "Too many requests. Please try again shortly." };
  },
});

/** Outpost renames, pins and label reads (`controllers/outposts/labelRoutes.ts`): 60 a minute per user. */
export const outpostLabelLimiter = RateLimit.middleware({
  interval: { min: 1 },
  max: 60,
  prefixKey: "outpost-label",
  keyGenerator: byUser("outpost-label"),
  handler: async (ctx: Context) => {
    ctx.status = Status.TOO_MANY_REQUESTS;
    ctx.body = { error: "Too many changes. Please slow down.", reason: "rateLimited" };
  },
});

/** A player's answer when a blueprint limiter is full (`controllers/yardplanner/blueprintRoutes.ts`). */
const blueprintRefusal = (error: string) => async (ctx: Context) => {
  ctx.status = Status.TOO_MANY_REQUESTS;
  ctx.body = { error, reason: "rateLimited" };
};

/** Blueprint codes made: 5 a minute per user, so nobody fills the table (owner, 18 Dec 2026). */
export const blueprintCreateLimiter = RateLimit.middleware({
  interval: { min: 1 },
  max: 5,
  prefixKey: "blueprint-create",
  keyGenerator: byUser("blueprint-create"),
  handler: blueprintRefusal("You made a lot of codes. Please wait a minute."),
});

/** Blueprint codes pasted or taken off the list: 30 a minute per user (also stops guessing codes). */
export const blueprintWriteLimiter = RateLimit.middleware({
  interval: { min: 1 },
  max: 30,
  prefixKey: "blueprint-write",
  keyGenerator: byUser("blueprint-write"),
  handler: blueprintRefusal("Too many codes. Please wait a minute."),
});

/** Blueprint lists and codes read: 60 a minute per user. */
export const blueprintReadLimiter = RateLimit.middleware({
  interval: { min: 1 },
  max: 60,
  prefixKey: "blueprint-read",
  keyGenerator: byUser("blueprint-read"),
  handler: blueprintRefusal("Too many requests. Please slow down."),
});

/** A player's answer when a profile limiter is full (`controllers/profile/routes.ts`). */
const profileRefusal = (error: string) => async (ctx: Context) => {
  ctx.status = Status.TOO_MANY_REQUESTS;
  ctx.body = { error, reason: "rateLimited" };
};

/** Profiles opened: 60 a minute per user. */
export const profileReadLimiter = RateLimit.middleware({
  interval: { min: 1 },
  max: 60,
  prefixKey: "profile-read",
  keyGenerator: byUser("profile-read"),
  handler: profileRefusal("Too many requests. Please slow down."),
});

/** Card changes (title, banner, bio, a Fame star) and photo removals, counted together: 40 every 15 minutes per user. */
export const profileWriteLimiter = RateLimit.middleware({
  interval: { min: 15 },
  max: 40,
  prefixKey: "profile-write",
  keyGenerator: byUser("profile-write"),
  handler: profileRefusal("You have changed your profile a lot. Please wait a few minutes."),
});

/** Pinning achievements to the showcase (beta 13): each tap saves, so it has its own count, apart from the bio's. */
export const showcaseLimiter = RateLimit.middleware({
  interval: { min: 15 },
  max: 40,
  prefixKey: "showcase",
  keyGenerator: byUser("showcase"),
  handler: profileRefusal("You have changed your showcase a lot. Please wait a few minutes."),
});

/**
 * Photo uploads: 10 an hour per user. Only one a day is stored; this caps
 * how often a refused or broken upload makes the server decode a picture.
 */
export const photoUploadLimiter = RateLimit.middleware({
  interval: { min: 60 },
  max: 10,
  prefixKey: "photo-upload",
  keyGenerator: byUser("photo-upload"),
  handler: profileRefusal("Too many uploads. Please wait a while."),
});

/** "Report inappropriate image": 10 every 15 minutes per user, like chat reports. */
export const photoReportLimiter = RateLimit.middleware({
  interval: { min: 15 },
  max: 10,
  prefixKey: "photo-report",
  keyGenerator: byUser("photo-report"),
  handler: profileRefusal("You have sent a lot of reports. Please wait a few minutes."),
});

/**
 * Profile photos, which need no sign-in: 600 a minute per IP. Browsers keep
 * each one a day, so a player asks once per photo. Since photos show on every
 * list (13 Nov 2026) one player opening the leaderboard, the friends window
 * and an alliance roster can ask for 100 or so in a minute, and several
 * players can share one address (a household, a school, a mobile carrier),
 * so the limit leaves room for a handful of them. Each request is one read
 * by primary key; a refused one shows the critter, never a broken picture.
 */
export const PROFILE_PHOTOS_PER_MINUTE = 600;
export const profilePhotoLimiter = RateLimit.middleware({
  interval: { min: 1 },
  max: PROFILE_PHOTOS_PER_MINUTE,
  prefixKey: "profile-photos",
  handler: profileRefusal("Too many requests. Please try again shortly."),
});

/**
 * Rate limit for drawing a line of wall Blocks (`POST /bm/yard/build/walls`) -
 * 30 lines per minute per user. Each line is one request however long it is,
 * and drawing one takes a press, a drag and the tick, so this is far above
 * normal play; it stops a script hammering the save lock.
 */
export const wallLineLimiter = RateLimit.middleware({
  interval: { min: 1 },
  max: 30,
  prefixKey: "wallline",
  keyGenerator: byUser("wallline"),
  handler: async (ctx: Context) => {
    ctx.status = Status.TOO_MANY_REQUESTS;
    ctx.body = { error: "Too many wall lines at once. Please slow down.", reason: "rateLimited" };
  },
});

/**
 * The Messages tab and "See all attacks" (beta 13): the list, a conversation
 * and its older pages, counted together. Opening the tab asks once or twice
 * and each message that arrives while it is open once, so 90 a minute is far
 * above use.
 */
export const conversationLimiter = RateLimit.middleware({
  interval: { min: 1 },
  max: 90,
  prefixKey: "conversations",
  keyGenerator: byUser("conversations"),
  handler: async (ctx: Context) => {
    ctx.status = Status.TOO_MANY_REQUESTS;
    ctx.body = { error: "Too many requests. Please slow down.", reason: "rateLimited" };
  },
});

/**
 * The live mail check (`/player/mailstatus`, owner, beta 7): asked on a chat
 * nudge or every 45 s or so without chat, so 20 a minute is far above use.
 */
export const mailStatusLimiter = RateLimit.middleware({
  interval: { min: 1 },
  max: 20,
  prefixKey: "mail-status",
  keyGenerator: byUser("mail-status"),
  handler: async (ctx: Context) => {
    ctx.status = Status.TOO_MANY_REQUESTS;
    ctx.body = { error: "Too many requests. Please slow down.", reason: "rateLimited" };
  },
});

/**
 * The game's Reports window for moderators (`/mod/...`, owner 12 Nov 2026):
 * the button's count every couple of minutes, the list, a player, the chat
 * around a line and the steps. 60 a minute is far above a moderator's use.
 */
export const modReportsLimiter = RateLimit.middleware({
  interval: { min: 1 },
  max: 60,
  prefixKey: "mod-reports",
  keyGenerator: byUser("mod-reports"),
  handler: async (ctx: Context) => {
    ctx.status = Status.TOO_MANY_REQUESTS;
    ctx.body = { error: "Too many requests. Please slow down.", reason: "rateLimited" };
  },
});

/** A moderator finding a player to write to (`/player/mail/findplayer`): 20 a minute. */
export const mailFindPlayerLimiter = RateLimit.middleware({
  interval: { min: 1 },
  max: 20,
  prefixKey: "mail-find-player",
  keyGenerator: byUser("mail-find-player"),
  handler: async (ctx: Context) => {
    ctx.status = Status.TOO_MANY_REQUESTS;
    ctx.body = { error: "Too many searches. Please slow down.", message: "Too many searches. Please slow down.", reason: "rateLimited" };
  },
});

const baiterTooMany = async (ctx: Context) => {
  ctx.status = Status.TOO_MANY_REQUESTS;
  ctx.body = { error: "Too many requests. Please slow down.", reason: "rateLimited" };
};

/**
 * Rate limits for friend tests of a yard (beta 9 feature #4,
 * `controllers/baiter/routes.ts`), per user, each counted on its own: the
 * Baiter window's reads and a test replay's fetch, 60 a minute; invites and
 * cancels, 30 a minute; starting a test, 20 a minute; and a finished test,
 * which the server fights again in a worker, 10 a minute.
 */
export const baiterReadLimiter = RateLimit.middleware({
  interval: { min: 1 },
  max: 60,
  prefixKey: "baiter-read",
  keyGenerator: byUser("baiter-read"),
  handler: baiterTooMany,
});

export const baiterInviteLimiter = RateLimit.middleware({
  interval: { min: 1 },
  max: 30,
  prefixKey: "baiter-invite",
  keyGenerator: byUser("baiter-invite"),
  handler: baiterTooMany,
});

export const baiterStartLimiter = RateLimit.middleware({
  interval: { min: 1 },
  max: 20,
  prefixKey: "baiter-start",
  keyGenerator: byUser("baiter-start"),
  handler: baiterTooMany,
});

export const baiterFinishLimiter = RateLimit.middleware({
  interval: { min: 1 },
  max: 10,
  prefixKey: "baiter-finish",
  keyGenerator: byUser("baiter-finish"),
  handler: baiterTooMany,
});

const waveTooMany = async (ctx: Context) => {
  ctx.status = Status.TOO_MANY_REQUESTS;
  ctx.body = { error: "Too many requests. Please slow down.", reason: "rateLimited" };
};

/**
 * Rate limits for the wave event's routes (ticket B10-03), per user, each
 * counted on its own. The wave's state is read when the yard opens and every
 * two minutes (`web/src/game/yard/plugins/waves.ts`), so 30 a minute is far
 * above it. "Next wave" and Surrender each fight the wave in a replay worker
 * the whole server shares, and a player presses them once per wave: 10 a
 * minute.
 */
export const waveReadLimiter = RateLimit.middleware({
  interval: { min: 1 },
  max: 30,
  prefixKey: "wave-read",
  keyGenerator: byUser("wave-read"),
  handler: waveTooMany,
});

export const waveNextLimiter = RateLimit.middleware({
  interval: { min: 1 },
  max: 10,
  prefixKey: "wave-next",
  keyGenerator: byUser("wave-next"),
  handler: waveTooMany,
});

/** The answer to Brukkarg's talk: one write, pressed once per talk. */
export const waveAnswerLimiter = RateLimit.middleware({
  interval: { min: 1 },
  max: 20,
  prefixKey: "wave-answer",
  keyGenerator: byUser("wave-answer"),
  handler: waveTooMany,
});

export const waveSurrenderLimiter = RateLimit.middleware({
  interval: { min: 1 },
  max: 10,
  prefixKey: "wave-surrender",
  keyGenerator: byUser("wave-surrender"),
  handler: waveTooMany,
});

/**
 * Rate limit for `POST /bm/raid/frostchain/seen` (patch 11.1) - 10 a minute
 * per user. The yard sends it once when a Frostmaw scene's watchers fade in,
 * or once on a load that finds this browser saw a scene the server has not
 * heard of. Shared with `POST /bm/wasteland/helped/seen` (patch 11.9) and
 * `POST /bm/wasteland/thanks/seen` (patch 11.10), each sent once when the
 * Wasteland's "who helped" or thank-you note shows.
 */
export const frostSeenLimiter = RateLimit.middleware({
  interval: { min: 1 },
  max: 10,
  prefixKey: "frost-seen",
  keyGenerator: byUser("frost-seen"),
  handler: async (ctx: Context) => {
    ctx.status = Status.TOO_MANY_REQUESTS;
    ctx.body = { error: "Too many requests. Please slow down.", data: { reason: "rateLimited" } };
  },
});

/** `POST /bm/login-tip/claim`, `/shown` and `/quiet` (beta 13), each sent about once a login. */
export const loginTipLimiter = RateLimit.middleware({
  interval: { min: 1 },
  max: 10,
  prefixKey: "login-tip",
  keyGenerator: byUser("login-tip"),
  handler: async (ctx: Context) => {
    ctx.status = Status.TOO_MANY_REQUESTS;
    ctx.body = { error: "Too many requests. Please slow down.", data: { reason: "rateLimited" } };
  },
});

/**
 * The service account's limited key (`controllers/service/routes.ts`): 60 a
 * minute per address, counted before the key is checked. Over it the answer
 * is the same plain 404 as for a wrong key, so it gives nothing away.
 */
export const serviceKeyLimiter = RateLimit.middleware({
  interval: { min: 1 },
  max: 60,
  prefixKey: "service-key",
  headers: false,
  handler: async (ctx: Context) => {
    ctx.status = Status.NOT_FOUND;
    ctx.body = "Not Found";
  },
});

/**
 * Counts one password reset email to `email` against the same limit as the
 * game's own "Forgot password?" ({@link forgotPasswordEmailLimiter}), for the
 * owner's press on the dashboard.
 *
 * @returns {Promise<boolean>} False when this address had its 3 in the last hour.
 */
export const mayEmailReset = async (email: string): Promise<boolean> => {
  let allowed = false;
  const ctx = { request: { body: { email } }, state: {}, set: () => undefined } as unknown as Context;
  await forgotPasswordEmailLimiter(ctx, async () => void (allowed = true));
  return allowed;
};
