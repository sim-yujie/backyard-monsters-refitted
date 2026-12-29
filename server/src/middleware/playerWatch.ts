import type { Context, Next } from "koa";

import { answeredOk, isRealActionRequest } from "../services/user/realActions.js";
import { observeMouseClick, type MouseCheckDeps, type PressInput } from "../services/watch/mouseCheck.js";
import { noteMousePress, type CountedNote } from "../services/watch/mouseCounts.js";
import { pageSorter, writeNoteOf, type NoNoteKind, type WriteNote } from "../services/watch/noNote.js";
import { logNoPress, type LogLine } from "../services/watch/noPressLog.js";
import { noteLooked } from "../services/desk/deskLook.js";
import { noteWatchedAction, noteWatchedMap } from "../services/watch/watchFeed.js";
import { MAP_TIMELINE_ROUTES, mapLineOf, type MapLine } from "../services/watch/watchMap.js";
import { mouseCheckOn, watchIdOf } from "../services/watch/watchState.js";
import { logger } from "../utils/logger.js";
import { PAGE_BUILD_PARAM, pageBuildOf } from "./pageBuild.js";

/** The query parameter a press rides on (`web/src/api/pointerSignal.ts`): `m1`, `m0`, `t`, or `n` (none fresh). */
export const PRESS_PARAM = "pi";

export interface PlayerWatchHooks {
  readonly noteMouse: (userid: number, atMs: number, input: CountedNote) => void;
  /** A write with the game's `n` note: its page build sends notes (`watch/noNote.ts`). */
  readonly learnBuild: (build: string | null, atMs: number) => void;
  /** How a real action with no note from this build is counted. */
  readonly sortNoNote: (build: string | null, atMs: number) => NoNoteKind;
  readonly noteWatched: typeof noteWatchedAction;
  /** A watched player's look at the map (beta 12, `watch/watchMap.ts`). */
  readonly noteMap: typeof noteWatchedMap;
  readonly watched: (userid: number) => boolean;
  readonly mouseOn: () => boolean;
  /** The mouse check's Redis and bot check; loaded on first use, so a test never reaches the server's Redis. */
  readonly mouseCheck: () => Promise<MouseCheckDeps>;
  /** The no-press log's lines (`watch/noPressLog.ts`). */
  readonly logLine: LogLine;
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
  learnBuild: (build, atMs) => pageSorter.learn(build, atMs),
  sortNoNote: (build, atMs) => pageSorter.sort(build, atMs),
  noteWatched: noteWatchedAction,
  noteMap: noteWatchedMap,
  watched: (userid) => watchIdOf(userid) !== undefined,
  mouseOn: mouseCheckOn,
  mouseCheck: serverMouseCheck,
  logLine: (message, properties) => logger.info(message, properties),
};

/**
 * Player watch and the mouse signal (owner's bot-check grilling, 12 Dec
 * 2026; `services/watch/`), after each answered request:
 *
 * - a real action (`realActions.ts`) pressed with the mouse or by touch
 *   (`?pi=`) is counted for the Suspicious play report (`mouseCounts.ts`),
 *   and, once the dashboard's mouse switch is on, watched for the mouse check
 *   (`mouseCheck.ts`);
 * - a real action sent with no note at all (patch 11.7: the game notes every
 *   write) is counted quietly for the bot ban wave, apart for a tab from
 *   before 11.7 (`noNote.ts`). Nothing is refused and no check is raised;
 * - a real action of a watched player goes on the watch's feed
 *   (`watchFeed.ts`), an attack start or takeover with its target named;
 * - a watched player's looks at the map (areas, yards, takeover prices;
 *   beta 12, `watchMap.ts`) go on the feed too, by their own path: they
 *   stay "not real actions" for every other rule;
 * - a write with no press (`n`) that is a real action or opens a camp, and
 *   every Repeat attack, is one log line (`noPressLog.ts`, patch 11.8).
 *
 * A read (GET) from a player nobody watches costs one Map lookup; a write one
 * route lookup more.
 * Mounted beside `playTracker` (`server.ts`), outside `ErrorInterceptor`, so
 * it sees the answer the client got. It never waits on a store and never throws.
 */
export const playerWatchTracker =
  (hooks: PlayerWatchHooks = defaultHooks) =>
  async (ctx: Context, next: Next): Promise<void> => {
    // When a Repeat attack arrived (the no-press log): one clock read a request.
    const arrivedMs = Date.now();
    await next();
    try {
      const userid = (ctx as { authUser?: { userid?: unknown } }).authUser?.userid;
      if (typeof userid !== "number") return;
      // Every real action is a write (POST), and the game notes every write it sends.
      const note: WriteNote | "" =
        ctx.method !== "POST" ? "" : ctx.querystring.includes(`${PRESS_PARAM}=`) ? writeNoteOf(ctx.query[PRESS_PARAM]) : "none";
      // Their page is open on the owner's dashboard: it reads them again.
      if (ctx.method === "POST" && answeredOk(ctx)) noteLooked(userid);
      const watched = hooks.watched(userid);
      if (note === "" && !watched) return;
      const build = note === "n" || note === "none" ? pageBuildOf(ctx.query[PAGE_BUILD_PARAM]) : null;
      const atMs = Date.now();
      if (note === "n") hooks.learnBuild(build, atMs);
      const matched = (ctx as { _matchedRoute?: string | RegExp })._matchedRoute;
      // The map timeline: only for a watched player, so nobody else pays for it.
      let map: MapLine | null = null;
      if (watched && typeof matched === "string" && MAP_TIMELINE_ROUTES.has(`${ctx.method} ${matched}`) && answeredOk(ctx)) {
        map = mapLineOf(`${ctx.method} ${matched}`, ctx.request.body as Record<string, unknown> | undefined, ctx.body);
        if (map?.kind === "map") {
          hooks.noteMap(userid, `${ctx.method} ${matched}`, map, atMs, ctx.ip, ctx.get("user-agent") || undefined);
        }
      }
      if (typeof matched !== "string") return;
      const realAction = isRealActionRequest(ctx, matched);
      if (note !== "") {
        logNoPress(hooks.logLine, ctx, { userid, route: matched, note, realAction, ok: answeredOk(ctx), arrivedMs, nowMs: atMs });
      }
      if (!realAction || !answeredOk(ctx)) return;
      const input: PressInput = note === "m1" || note === "m0" || note === "t" ? note : "";
      if (note !== "") hooks.noteMouse(userid, atMs, note === "none" ? hooks.sortNoNote(build, atMs) : note);
      if ((input === "m0" || input === "m1") && hooks.mouseOn()) {
        void hooks
          .mouseCheck()
          .then((deps) => observeMouseClick(deps, userid, input === "m1", atMs))
          .catch((err) => logger.warn(`Mouse check not run for user ${userid}: ${err}`));
      }
      if (watched) {
        hooks.noteWatched(userid, `${ctx.method} ${matched}`, atMs, ctx.ip, ctx.get("user-agent") || undefined, input, undefined, map ?? undefined);
      }
    } catch (err) {
      // A lost line only thins one report or one feed.
      logger.warn(`Player watch not noted: ${err}`);
    }
  };
