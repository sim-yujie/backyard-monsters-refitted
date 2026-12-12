import type { Context, Next } from "koa";

import { answeredOk, isRealActionRequest } from "../services/user/realActions.js";
import { observeMouseClick, pressInputOf, type MouseCheckDeps, type PressInput } from "../services/watch/mouseCheck.js";
import { noteMousePress } from "../services/watch/mouseCounts.js";
import { noteWatchedAction } from "../services/watch/watchFeed.js";
import { mouseCheckOn, watchIdOf } from "../services/watch/watchState.js";
import { logger } from "../utils/logger.js";

/** The query parameter a press rides on (`web/src/api/pointerSignal.ts`): `m1`, `m0` or `t`. */
export const PRESS_PARAM = "pi";

export interface PlayerWatchHooks {
  readonly noteMouse: (userid: number, atMs: number, input: PressInput) => void;
  readonly noteWatched: typeof noteWatchedAction;
  readonly watched: (userid: number) => boolean;
  readonly mouseOn: () => boolean;
  /** The mouse check's Redis and bot check; loaded on first use, so a test never reaches the server's Redis. */
  readonly mouseCheck: () => Promise<MouseCheckDeps>;
}

const serverMouseCheck = async (): Promise<MouseCheckDeps> => {
  const [{ redis }, { raiseCheck }, { challengeKey }] = await Promise.all([
    import("../server.js"),
    import("../services/user/botChallenge.js"),
    import("../services/user/online.js"),
  ]);
  return {
    send: (command, args) => redis.send(command, args),
    pending: async (userid) => (await redis.get(challengeKey(userid))) !== null,
    raise: raiseCheck,
  };
};

const defaultHooks: PlayerWatchHooks = {
  noteMouse: noteMousePress,
  noteWatched: noteWatchedAction,
  watched: (userid) => watchIdOf(userid) !== undefined,
  mouseOn: mouseCheckOn,
  mouseCheck: serverMouseCheck,
};

/**
 * Player watch and the mouse signal (owner's bot-check grilling, 12 Dec
 * 2026; `services/watch/`), after each answered request:
 *
 * - a real action (`realActions.ts`) pressed with the mouse or by touch
 *   (`?pi=`) is counted for the Suspicious play report (`mouseCounts.ts`),
 *   and, once the dashboard's mouse switch is on, watched for the mouse check
 *   (`mouseCheck.ts`);
 * - a real action of a watched player goes on the watch's feed
 *   (`watchFeed.ts`).
 *
 * A request with no `pi` from a player nobody watches costs one Map lookup.
 * Mounted beside `playTracker` (`server.ts`), outside `ErrorInterceptor`, so
 * it sees the answer the client got. It never waits on a store and never throws.
 */
export const playerWatchTracker =
  (hooks: PlayerWatchHooks = defaultHooks) =>
  async (ctx: Context, next: Next): Promise<void> => {
    await next();
    try {
      const userid = (ctx as { authUser?: { userid?: unknown } }).authUser?.userid;
      if (typeof userid !== "number") return;
      const input = ctx.querystring.includes(`${PRESS_PARAM}=`) ? pressInputOf(ctx.query[PRESS_PARAM]) : "";
      const watched = hooks.watched(userid);
      if (input === "" && !watched) return;
      const matched = (ctx as { _matchedRoute?: string | RegExp })._matchedRoute;
      if (typeof matched !== "string" || !isRealActionRequest(ctx, matched) || !answeredOk(ctx)) return;
      const atMs = Date.now();
      hooks.noteMouse(userid, atMs, input);
      if ((input === "m0" || input === "m1") && hooks.mouseOn()) {
        void hooks
          .mouseCheck()
          .then((deps) => observeMouseClick(deps, userid, input === "m1", atMs))
          .catch((err) => logger.warn(`Mouse check not run for user ${userid}: ${err}`));
      }
      if (watched) hooks.noteWatched(userid, `${ctx.method} ${matched}`, atMs, ctx.ip, ctx.get("user-agent") || undefined, input);
    } catch (err) {
      // A lost line only thins one report or one feed.
      logger.warn(`Player watch not noted: ${err}`);
    }
  };
