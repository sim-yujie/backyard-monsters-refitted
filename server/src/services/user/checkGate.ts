import type { Context } from "koa";

import { solveCheckFirstErr } from "../../errors/errors.js";
import { CHECK_ANSWER_ROUTE, isPending } from "./botChallenge.js";
import { REAL_ACTION_ROUTES, type RealActionRoute } from "./realActions.js";

/**
 * The pause while a picture check waits (owner, 12 Dec 2026, decision 4): an
 * unsolved check stops the player's real game actions (`realActions.ts`:
 * attacks, building, upgrades, training, collecting and the rest) on the
 * server, not only in the client. Looking around, chat and Settings are not
 * real actions and keep working, and the player still reads as offline
 * (`online.ts`), as before.
 *
 * Asked in `middleware/auth.ts` once the player is known and before the route
 * runs, so a refused action changes nothing. Only a real-action route costs
 * anything: one Redis read of the check's flag; every other request is a
 * lookup in a map in memory.
 *
 * Not paused ({@link CHECK_PAUSE_EXEMPT}): the check's own answer, and the
 * routes that only finish what was started before the check came, so a
 * player mid-attack or mid-raid does not lose it: an attack's save, a raid's
 * finish and a wave event's surrender.
 */

export const CHECK_PAUSE_EXEMPT: ReadonlySet<string> = new Set([
  `POST ${CHECK_ANSWER_ROUTE}`,
  // The end of an attack already under way (the web client's and Flash's save).
  "POST /base/save",
  "POST /api/:apiVersion/bm/raid/finish",
  "POST /api/:apiVersion/bm/events/wave/surrender",
]);

const paused = new Map<string, RealActionRoute>(
  REAL_ACTION_ROUTES.map((route) => [`${route.method} ${route.path}`, route] as const).filter(
    ([key]) => !CHECK_PAUSE_EXEMPT.has(key)
  )
);

/**
 * Whether a request to this route waits for the check. A route that is only
 * sometimes an action (an attack load, a truce mail) is asked by its request,
 * which is all its `when` reads.
 */
export const pausedByCheck = (ctx: Context, matchedRoute: string | undefined): boolean => {
  if (matchedRoute === undefined) return false;
  const route = paused.get(`${ctx.method} ${matchedRoute}`);
  return route !== undefined && (route.when?.(ctx) ?? true);
};

/** Throws {@link solveCheckFirstErr} when the route is paused and the player has a check waiting. */
export const refusePausedAction = async (
  ctx: Context,
  userid: number,
  pending: (userid: number) => Promise<boolean> = isPending
): Promise<void> => {
  const matched = (ctx as { _matchedRoute?: string | RegExp })._matchedRoute;
  if (typeof matched !== "string" || !pausedByCheck(ctx, matched)) return;
  if (await pending(userid)) throw solveCheckFirstErr();
};
