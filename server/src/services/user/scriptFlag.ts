import type { Context } from "koa";

import { genericLoadErr, signedOutErr } from "../../errors/errors.js";
import { logBotCheck } from "./botCheckLog.js";
import { scriptFlagBlockActive } from "./botCheckSettings.js";

/**
 * The script-flag block (owner, 12 Dec 2026, decisions 6 and 7): a browser
 * that says a script drives it (`navigator.webdriver === true`, as Playwright,
 * Puppeteer and Selenium browsers do) cannot sign in to the live game.
 *
 * The web client reports the flag on every request in the
 * {@link SCRIPT_FLAG_HEADER} header (`web/src/api/http.ts`); the server
 * decides. Asked at sign-in (`controllers/auth/login.ts`, password or saved
 * token alike) and on every signed-in request (`middleware/auth.ts`), which
 * costs a header read: a game already open when the flag turns up is signed
 * out, and its sign-in is then refused.
 *
 * Only on the live game, with the dashboard switch on
 * (`botCheckSettings.ts` {@link scriptFlagBlockActive}): local and test
 * servers never block, so our own Playwright tests and the layout check keep
 * working.
 *
 * The player sees only a generic error ({@link genericLoadErr}); nothing says
 * why. Every refused sign-in is logged (userid, time, browser agent) in the
 * bot-check log (`botCheckLog.ts`, event `blocked`, rule `script-flag`) and so
 * in the Suspicious play report; a refused in-game request at most once per
 * player every {@link REQUEST_LOG_EVERY_MS}, so a tab that keeps asking cannot
 * flood the log.
 */

/** The header the web client sends, e.g. `X-Bym-Client: wd=1`. */
export const SCRIPT_FLAG_HEADER = "x-bym-client";
export const SCRIPT_FLAG_RULE = "script-flag";
export const REQUEST_LOG_EVERY_MS = 10 * 60_000;
/** The longest browser agent kept in a log row. */
export const AGENT_MAX = 200;

/** Whether the request says its browser is driven by a script. */
export const reportsScriptFlag = (ctx: Pick<Context, "get">): boolean =>
  /(?:^|[;,\s])wd=1(?:$|[;,\s])/.test(ctx.get(SCRIPT_FLAG_HEADER) ?? "");

const agentOf = (ctx: Pick<Context, "get">): string => (ctx.get("user-agent") || "none").slice(0, AGENT_MAX);

const lastRequestLog = new Map<number, number>();

/** For tests: forget when each player's refused request was last logged. */
export const forgetScriptFlagLogs = (): void => lastRequestLog.clear();

/**
 * At sign-in, once the player is known: refuses a script-flagged browser with
 * the generic error, and logs it.
 */
export const refuseScriptFlagSignIn = async (
  ctx: Pick<Context, "get">,
  userid: number,
  active: boolean = scriptFlagBlockActive(),
  nowMs: number = Date.now()
): Promise<void> => {
  if (!active || !reportsScriptFlag(ctx)) return;
  await logBotCheck({
    at: Math.floor(nowMs / 1000),
    userid,
    event: "blocked",
    rule: SCRIPT_FLAG_RULE,
    detail: `sign-in refused: the browser reports it is controlled by a script (navigator.webdriver); agent: ${agentOf(ctx)}`,
  });
  throw genericLoadErr();
};

/**
 * On a signed-in request: a script-flagged browser is signed out (the game's
 * usual "signed out" screen), and its next sign-in is refused.
 */
export const refuseScriptFlagRequest = async (
  ctx: Pick<Context, "get">,
  userid: number,
  active: boolean = scriptFlagBlockActive(),
  nowMs: number = Date.now()
): Promise<void> => {
  if (!active || !reportsScriptFlag(ctx)) return;
  const last = lastRequestLog.get(userid);
  if (last === undefined || nowMs - last >= REQUEST_LOG_EVERY_MS) {
    // Kept small: one entry per blocked player, dropped once the map is large.
    if (lastRequestLog.size > 10_000) lastRequestLog.clear();
    lastRequestLog.set(userid, nowMs);
    await logBotCheck({
      at: Math.floor(nowMs / 1000),
      userid,
      event: "blocked",
      rule: SCRIPT_FLAG_RULE,
      detail: `in-game request refused and signed out: the browser reports it is controlled by a script; agent: ${agentOf(ctx)}`,
    });
  }
  throw signedOutErr();
};
