import type { Context } from "koa";

import { ATTACK_MODES } from "../../enums/Base.js";
import { MessageType } from "../../enums/MessageType.js";

/**
 * The routes that count as a real game action (#271), in one place.
 *
 * A player counts as online, and so cannot be attacked, only while they have
 * done one of these in the last ten minutes (`online.ts`). The owner's rule:
 * real server-side game actions count (collect, build, upgrade, hatch,
 * attack, planner apply and the like); being there does not. Since 3 Nov
 * every action that changes the game counts (owner: an active player must
 * never be disconnected): the Inferno's attacks and transfers, truce
 * requests, and friends' help and gifts too. None of these count
 * ({@link NOT_REAL_ACTION_ROUTES}):
 *
 * - the `/presence` ping, and every load or poll a client sends while it sits
 *   still: `/base/load` outside an attack, the yard's `state`, Map Room 1's
 *   re-read, Map Room 2's cells and quotes, notifications, attack logs;
 * - an attack's `/base/checkpoint`, sent by itself every few seconds (the
 *   attack's start and its save count), and its `/base/leave`, sent as the
 *   page goes;
 * - reading (a mail thread, another yard), marking something seen, reports,
 *   tutorial tips, and the account's own settings and sign-in;
 * - writes that change no game state and so could be repeated for nothing
 *   (security review, 3 Nov): saved layouts and templates, Map Room
 *   bookmarks, alliance work, friend requests, mail (owner, 3 Nov: "mail
 *   like chat") and world chat (not an HTTP route at all). They keep the player connected, as they are input, but
 *   do not renew the protection.
 *
 * A test holds every write route in `app.routes.ts` and the friends routes
 * to one list or the other, so a new feature's actions cannot be left out
 * by accident, as the Inferno's, the Layout saves and the friends' were
 * (3 Nov: players disconnected while playing).
 *
 * Only a success counts: a 2xx answer whose body carries no error. The
 * middleware (`middleware/realAction.ts`) matches each request's method and
 * route pattern, as `app.routes.ts` writes it, against this list.
 */

export interface RealActionRoute {
  readonly method: "GET" | "POST" | "PUT" | "DELETE";
  /** The pattern as `app.routes.ts` registers it. */
  readonly path: string;
  /**
   * Narrows a route that is only sometimes an action. The middleware asks once
   * the route has answered, so it may read the request or the answer.
   */
  readonly when?: (ctx: Context) => boolean;
}

/** The yard prefix, `POST /api/:apiVersion/bm/yard/<path>` (`controllers/yard/index.ts`). */
export const YARD_ROUTE_PREFIX = "/api/:apiVersion/bm/yard/";

/** Every yard route that is a real action. */
export const REAL_ACTION_YARD_PATHS: readonly string[] = [
  "upgrade",
  "upgrade/cancel",
  "speedup",
  "upgrade/instant",
  "shop/buy",
  "locker/start",
  "locker/cancel",
  "locker/finish",
  "locker/instant",
  "hatchery/add",
  "hatchery/remove",
  "hatchery/clear",
  "hatchery/finish",
  "hatchery/preset/send",
  // Collecting: the bank and the mushrooms.
  "bank",
  "mushroom/pick",
  "build",
  "build/cancel",
  "build/instant",
  "build/walls",
  "academy/train",
  "academy/cancel",
  "academy/finish",
  "academy/instant",
  "repair",
  "repair/instant",
  "recycle",
  "traps/arm",
  "juice",
  "bunker/fill",
  "bunker/remove",
  "lab/start",
  "lab/cancel",
  "lab/finish",
  "lab/instant",
  "champion/raise",
  "champion/crystal",
  "champion/cancel-egg",
  "champion/feed",
  "champion/evolve",
  "champion/heal",
  "champion/rename",
  "champion/stance",
  "champion/forget",
  "champion/juice",
  "champion/freeze",
  "champion/thaw",
  "fortify",
  "fortify/cancel",
  "starterkit",
  "decor/place",
  "decor/buy",
  "move",
  "goals/claim",
  "goals/baiter-start",
  "goals/baiter-run",
  "guide/advance",
  "guide/finish",
  "guide/army",
  "guide/skip",
  "events/ladder/claim",
  // A battle event clear's prize, picked (beta 10, `controllers/yard/clearPick.ts`).
  "events/clear/pick",
  "quests/claim",
  "quests/bonus/claim",
  // Claim All, when it claimed one of the above (YARD_WHEN below).
  "quests/claim-all",
  "events/claim-all",
  "siege/lab/start",
  "siege/lab/cancel",
  "siege/lab/finish",
  "siege/lab/instant",
  "siege/factory/start",
  "siege/factory/cancel",
  "siege/factory/finish",
  "siege/factory/instant",
];

/**
 * The yard routes that are not: reads, a tip or an achievement pop-up
 * marked seen, and the daily login-calendar claim (a reward for turning up,
 * which is being there, not playing). A test holds every yard route to one
 * list or the other, so a new route needs a decision.
 */
export const NOT_REAL_ACTION_YARD_PATHS: readonly string[] = [
  "state",
  "goals/state",
  "tips/seen",
  "achievements/state",
  "achievements/seen",
  "events/calendar/claim",
  // The weekend event's daily check-in: turning up, as the calendar.
  "events/weekend/checkin",
  // The Frozen Wasteland's Ice Throne prize, as an event claim.
  "wasteland/krampus/claim",
  // The Rookie Pass's daily coupon (turning up, as the calendar) and the
  // starter checklist's Discord tap (no game state).
  "events/rookie/claim",
  "events/checklist/discord",
  // The quest window's read, its login card (as the event calendar) and the daily swap.
  "quests/state",
  "quests/login/claim",
  "quests/swap",
  // The Notice Board's read, "opened" and "seen" (beta 12): looking, not playing.
  "noticeboard/state",
  "noticeboard/opened",
  "noticeboard/seen",
  // The HCC's preset edits and its level 3 yard list (beta 9): setting up, not playing.
  "hatchery/preset/save",
  "hatchery/outposts",
];

/** An in-game check's answer (#273) counts only when it was right. */
const isSolvedCheck = (ctx: Context): boolean => (ctx.body as { solved?: unknown } | undefined)?.solved === true;

/**
 * A mail that proposes a truce in a thread. Other mail is like world chat
 * (owner, 3 Nov: "mail like chat"): input, not a game action.
 */
const isTruceMail = (ctx: Context): boolean =>
  (ctx.request.body as { type?: unknown } | undefined)?.type === MessageType.TRUCE_REQUEST;

/** An attack load: the attack's start. Any other load is not an action. */
const isAttackLoad = (ctx: Context): boolean => {
  const body = ctx.request.body as { type?: unknown } | undefined;
  return typeof body?.type === "string" && ATTACK_MODES.has(body.type);
};

/** What a Claim All's answer says it claimed. */
const claimedKeys = (ctx: Context): string[] =>
  (ctx.body as { report?: { claimed?: string[] } } | undefined)?.report?.claimed ?? [];

/**
 * Claim All counts as its single claims do: a quest, a bonus or a ladder tier
 * is an action; the login card, a calendar day, the weekend check-in and the
 * Rookie Pass's coupon are turning up.
 */
const YARD_WHEN: Readonly<Record<string, (ctx: Context) => boolean>> = {
  "quests/claim-all": (ctx) => claimedKeys(ctx).some((key) => key !== "login"),
  "events/claim-all": (ctx) => claimedKeys(ctx).some((key) => key.startsWith("tier:")),
};

export const REAL_ACTION_ROUTES: readonly RealActionRoute[] = [
  // Attacks: the start (an attack load) and the save that ends one. A Flash
  // yard save goes through /base/save as well, and is the Flash player's work.
  { method: "POST", path: "/base/load", when: isAttackLoad },
  { method: "POST", path: "/api/:apiVersion/bm/base/load", when: isAttackLoad },
  { method: "POST", path: "/base/save" },
  // Moving the main yard.
  { method: "POST", path: "/base/migrate" },
  { method: "POST", path: "/base/migratetofriend" },
  { method: "POST", path: "/base/rejectmigratetofriend" },
  { method: "POST", path: "/worldmapv2/randommove" },
  // Map Room 2: taking over, auto-attacking, sending monsters.
  { method: "POST", path: "/worldmapv2/takeoverCell" },
  { method: "POST", path: "/worldmapv2/declinetakeover" },
  { method: "POST", path: "/worldmapv2/autoattack" },
  { method: "POST", path: "/worldmapv2/transferassets" },
  // The world map's move tray (beta 9 #7): one move of several pairs.
  { method: "POST", path: "/worldmapv2/transferbatch" },
  // The Yard Planner's writes to the yard.
  { method: "POST", path: "/api/:apiVersion/bm/yardplanner/apply" },
  { method: "POST", path: "/api/:apiVersion/bm/yardplanner/walls/upgrade" },
  { method: "POST", path: "/api/:apiVersion/bm/yardplanner/traps/rearm" },
  // The Inferno: an attack's start (its save is /base/save) and sending monsters down.
  { method: "POST", path: "/api/:apiVersion/bm/inferno/attack/start" },
  { method: "POST", path: "/api/:apiVersion/bm/inferno/transfer" },
  // Truce requests (owner, 3 Nov): rate-limited, and bot-watched as any action.
  // Plain mail is not one (owner: "mail like chat").
  { method: "POST", path: "/api/:apiVersion/player/requesttruce" },
  { method: "POST", path: "/api/:apiVersion/player/sendmessage", when: isTruceMail },
  // Friends: help in their yard, and gifts.
  { method: "POST", path: "/api/:apiVersion/bm/friends/help" },
  { method: "POST", path: "/api/:apiVersion/bm/friends/help/all" },
  { method: "POST", path: "/api/:apiVersion/bm/friends/gift" },
  { method: "POST", path: "/api/:apiVersion/bm/friends/gifts/all" },
  { method: "POST", path: "/api/:apiVersion/bm/friends/gifts/collect" },
  // Alliance trades move resources between yards (beta 7, design v5 §12a).
  // A request takes what it offers from the yard; cancel gives it back; accept swaps.
  { method: "POST", path: "/alliance/trade/post" },
  { method: "POST", path: "/alliance/trade/cancel" },
  { method: "POST", path: "/alliance/trade/accept" },
  // The "Stay protected?" prompt's tap (#275): the player said they are there.
  { method: "POST", path: "/api/:apiVersion/bm/presence/stay" },
  // A wild monster raid on the player's yard (#226): every answer to it, so watching one keeps them online.
  { method: "POST", path: "/api/:apiVersion/bm/raid/engage" },
  { method: "POST", path: "/api/:apiVersion/bm/raid/prepare" },
  { method: "POST", path: "/api/:apiVersion/bm/raid/start" },
  // The Trojan Horse's spring (#306 WP3, issue #326): a click, same as the raid routes above.
  { method: "POST", path: "/api/:apiVersion/bm/raid/trojan" },
  { method: "POST", path: "/api/:apiVersion/bm/raid/gift" },
  { method: "POST", path: "/api/:apiVersion/bm/raid/finish" },
  // A wave event's "Next wave" (beta 10): a click, same as the raid routes above.
  { method: "POST", path: "/api/:apiVersion/bm/events/wave/next" },
  { method: "POST", path: "/api/:apiVersion/bm/events/wave/answer" },
  { method: "POST", path: "/api/:apiVersion/bm/events/wave/surrender" },
  { method: "POST", path: "/api/:apiVersion/bm/raid/frequency" },
  // The Frozen Wasteland's Call for help: a click that asks friends in.
  { method: "POST", path: "/api/:apiVersion/bm/wasteland/help" },
  // And its attack's start (its save is /base/save), as the Inferno's.
  { method: "POST", path: "/api/:apiVersion/bm/wasteland/attack/start" },
  // And the player's answer to Frostmaw after one (owner, 13 Dec 2026): a click that can anger him.
  { method: "POST", path: "/api/:apiVersion/bm/wasteland/answer" },
  // The in-game check (#273), answered right: the player is there after all.
  { method: "POST", path: "/api/:apiVersion/bm/presence/check/answer", when: isSolvedCheck },
  // Yard actions.
  ...REAL_ACTION_YARD_PATHS.map((path): RealActionRoute => ({
    method: "POST",
    path: `${YARD_ROUTE_PREFIX}${path}`,
    ...(YARD_WHEN[path] && { when: YARD_WHEN[path] }),
  })),
];

/**
 * The write routes outside the yard that are not real actions, as
 * "METHOD pattern": sign-in and the account's own settings, reads and polls,
 * "seen" marks, reports, and DEV tools. A test holds every POST, PUT and
 * DELETE route in `app.routes.ts` and the friends routes to this list or
 * {@link REAL_ACTION_ROUTES}, so a new route needs a decision.
 */
export const NOT_REAL_ACTION_ROUTES: readonly string[] = [
  // Sign-in and the account's own settings.
  "POST /api/:apiVersion/player/getinfo",
  "POST /api/:apiVersion/player/logout",
  "POST /api/:apiVersion/player/register",
  "POST /api/:apiVersion/player/forgotPassword",
  "POST /api/:apiVersion/player/reset-password",
  "POST /api/:apiVersion/player/changeusername",
  "POST /api/:apiVersion/player/settings",
  "POST /api/:apiVersion/player/sound",
  // The Look and sound choices, sent by the game itself at load (owner's dashboard, 4 Nov 2026).
  "POST /api/:apiVersion/player/look",
  "POST /api/:apiVersion/player/avatar",
  "POST /api/:apiVersion/player/block",
  "POST /api/:apiVersion/player/unblock",
  "POST /api/:apiVersion/player/unmute",
  // Writes that change no game state, so a script could repeat them for
  // nothing (security review, 3 Nov): they keep the player connected, as
  // input does, but do not renew the protection.
  "PUT /api/:apiVersion/bm/yardplanner/layouts/:slot",
  "DELETE /api/:apiVersion/bm/yardplanner/layouts/:slot",
  "POST /api/:apiVersion/bm/yardplanner/savetemplate",
  "POST /api/:apiVersion/bm/yardplanner/deletetemplate",
  "POST /api/:apiVersion/player/savebookmarks",
  // A game-team warning or chat pause marked seen (moderation, 3 Nov).
  "POST /api/:apiVersion/bm/moderation/notice/:id/seen",
  "POST /api/:apiVersion/bm/friends/request",
  "POST /api/:apiVersion/bm/friends/request/answer",
  "POST /api/:apiVersion/bm/friends/request/cancel",
  "POST /api/:apiVersion/bm/friends/remove",
  // The player's gift wish list (beta 7): a setting, changes no game state.
  "POST /api/:apiVersion/bm/friends/wishes",
  // Deleting received gifts (owner, 9 Nov 2026) gives nothing and changes no yard.
  "POST /api/:apiVersion/bm/friends/gifts/delete",
  // Gift all's preview (13 Nov 2026) only reads: it sends nothing and changes no yard.
  "POST /api/:apiVersion/bm/friends/gifts/all/plan",
  // Pinning a friend to the top of the list (beta 7) only sorts it.
  "POST /api/:apiVersion/bm/friends/pin",
  "POST /alliance/createalliance",
  "POST /alliance/editalliance",
  "POST /alliance/leavealliance",
  "POST /alliance/requestjoin",
  "POST /alliance/inviteuser",
  "POST /alliance/changeinvitestatus",
  "POST /alliance/kickmember",
  "POST /alliance/promotemember",
  "POST /alliance/changerelationship",
  "POST /alliance/deletemessages",
  // Alliances phase 0 (10 Nov 2026): type switch, ranks, takeover, rename, report.
  "POST /alliance/changetype",
  "POST /alliance/setrank",
  "POST /alliance/takeover",
  "POST /alliance/rename",
  "POST /alliance/report",
  // Alliances phase 2: stars and weekly goals (alliance work, not yard play).
  "POST /alliance/lightstar",
  "POST /alliance/suggeststar",
  "POST /alliance/setgoal",
  "POST /alliance/removegoal",
  // Reads, looks and polls a client sends while the player sits still.
  "POST /base/updatesaved",
  "POST /base/checkpoint",
  "POST /base/leave",
  "POST /api/:apiVersion/bm/base/updatesaved",
  "POST /api/:apiVersion/bm/getnewmap",
  "POST /api/:apiVersion/bm/neighbours/get",
  "POST /api/:apiVersion/bm/inferno/load",
  "POST /api/:apiVersion/bm/inferno/view",
  // The level 3 HCC's look-ahead at nearby outposts (patch 10.1): the Hatch tab
  // sends it by itself, locks and writes nothing, so it is a read, as hatchery/outposts.
  "POST /api/:apiVersion/bm/hcc/peek",
  "POST /api/:apiVersion/bm/presence",
  "POST /api/:apiVersion/bm/presence/check",
  // The invisible Turnstile check (record only): the switch and a token report, never play.
  "POST /api/:apiVersion/bm/presence/turnstile/status",
  "POST /api/:apiVersion/bm/presence/turnstile",
  "POST /api/:apiVersion/player/getmessagethread",
  "POST /api/:apiVersion/player/conversation",
  // A moderator looking up a player to mail (beta 7).
  "POST /api/:apiVersion/player/mail/findplayer",
  "POST /alliance/searchalliances",
  "POST /worldmapv2/getarea",
  // The live map's re-asks of changed zones (beta 9): a read, often with nobody touching anything.
  "POST /worldmapv2/getareas",
  "POST /worldmapv2/sight",
  "POST /worldmapv2/takeoverquote",
  "POST /worldmapv2/autoattackplan",
  // Smart moving's offer on Attack (beta 9): a read; the moves ride the attack load.
  "POST /worldmapv2/smartmove",
  // The move tray reading every own yard's army (beta 9 #7): a read.
  "POST /worldmapv2/ownarmies",
  "POST /worldmapv2/setmapversion",
  // Marked seen.
  "POST /api/:apiVersion/bm/inferno/korath/seen",
  "POST /api/:apiVersion/bm/wasteland/krampus/seen",
  "POST /api/:apiVersion/bm/wasteland/everyday/gone",
  "POST /api/:apiVersion/bm/login-tip/claim",
  "POST /api/:apiVersion/bm/login-tip/shown",
  "POST /api/:apiVersion/bm/login-tip/quiet",
  "POST /api/:apiVersion/bm/raid/frostchain/seen",
  "POST /api/:apiVersion/bm/wasteland/helped/seen",
  "POST /api/:apiVersion/bm/wasteland/thanks/seen",
  "POST /api/:apiVersion/bm/notifications/read",
  "POST /api/:apiVersion/bm/notifications/readall",
  // Reports.
  "POST /api/:apiVersion/bm/chat/report",
  "POST /api/:apiVersion/player/reportmessage",
  "POST /api/:apiVersion/player/reportmessagethread",
  "POST /api/:apiVersion/bugreport",
  "POST /api/:apiVersion/bugreport/guest",
  "POST /api/:apiVersion/clienterrors",
  "POST /api/:apiVersion/clienterrors/guest",
  "POST /api/:apiVersion/clienttiming",
  // DEV only.
  "POST /api/:apiVersion/bm/presence/check/dev",
  "POST /api/:apiVersion/bm/raid/dev/due",
  "POST /api/:apiVersion/bm/raid/dev/trojan",
  "POST /api/:apiVersion/bm/raid/dev/gift",
  "POST /api/:apiVersion/bm/raid/dev/frostchain",
  "POST /api/:apiVersion/bm/wasteland/dev/attack",
];

const byRoute = new Map(REAL_ACTION_ROUTES.map((route) => [`${route.method} ${route.path}`, route]));

/** Whether a request to this route counts; asked once it has answered (see `when`). */
export const isRealActionRequest = (ctx: Context, matchedRoute: string | undefined): boolean => {
  if (matchedRoute === undefined) return false;
  const route = byRoute.get(`${ctx.method} ${matchedRoute}`);
  return route !== undefined && (route.when?.(ctx) ?? true);
};

/** Whether the answer is a success: 2xx, and no `error` other than 0 in the body. */
export const answeredOk = (ctx: Context): boolean => {
  if (ctx.status < 200 || ctx.status >= 300) return false;
  const body = ctx.body as { error?: unknown } | null | undefined;
  if (body === null || body === undefined || typeof body !== "object") return true;
  const error = body.error;
  return error === undefined || error === null || error === 0 || error === "0" || error === false;
};
