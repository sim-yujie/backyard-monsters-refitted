import type Router from "@koa/router";
import type { Context } from "koa";

import { Status } from "../../enums/StatusCodes.js";
import { apiVersion } from "../../middleware/apiVersioning.js";
import { verifyUserAuth } from "../../middleware/auth.js";
import { eventsLimiter } from "../../middleware/rateLimiters.js";
import { postgres } from "../../server.js";
import { RADIO_REFUSALS } from "../../services/radio/refusals.js";
import { changeRadio, OFF_VIEW, RadioChangeSchema, radioView, type RadioChange } from "../../services/radio/settings.js";
import { radioOn } from "../../services/radio/state.js";
import { getCurrentDateTime } from "../../utils/getCurrentDateTime.js";

/**
 * The Radio Tower's window (`services/radio/settings.ts`):
 *
 * - `GET  /player/radio`: everything it shows, `{ radio }`.
 * - `POST /player/radio { on?, kinds?, daily?, quiet?, tz? }`: saves what changed.
 * - `POST /player/radio/test { tz? }`: sends the test message (again).
 *
 * While it is off they say so at once: no body is read, nothing is counted and
 * no database is asked. Each answers `{ radio }`. A refusal is a 409 with `reason` and the player's
 * words, or a 429 after ten test messages in an hour (`settings.ts` counts them). None waits for Discord: the window asks again while `test` is "sending".
 */
export const mountRadioRoutes = (router: Router): void => {
  const path = "/api/:apiVersion/player/radio";

  const whileOn = async (ctx: Context, next: () => Promise<unknown>): Promise<unknown> => {
    if (radioOn()) return next();
    ctx.set("Cache-Control", "no-store");
    const reading = ctx.method === "GET";
    ctx.status = reading ? Status.OK : Status.CONFLICT;
    ctx.body = reading ? { error: 0, radio: OFF_VIEW } : { error: RADIO_REFUSALS.off, reason: "off" };
    return undefined;
  };
  const answer = async (ctx: Context): Promise<void> => {
    ctx.status = Status.OK;
    ctx.set("Cache-Control", "no-store");
    ctx.body = { error: 0, radio: await radioView(postgres.em.fork(), ctx.authUser.userid, getCurrentDateTime()) };
  };
  const change = async (ctx: Context, what: RadioChange & { test?: boolean }): Promise<void> => {
    await postgres.em.populate(ctx.authUser, ["save"]);
    const reason = await changeRadio(postgres.em.fork(), ctx.authUser.userid, ctx.authUser.save, what, getCurrentDateTime());
    if (!reason) return answer(ctx);
    ctx.status = reason === "tooOften" ? Status.TOO_MANY_REQUESTS : Status.CONFLICT;
    ctx.set("Cache-Control", "no-store");
    ctx.body = { error: RADIO_REFUSALS[reason], reason };
  };

  router.get(path, apiVersion, verifyUserAuth, whileOn, eventsLimiter, answer);
  router.post(path, apiVersion, verifyUserAuth, whileOn, eventsLimiter, (ctx) => change(ctx, RadioChangeSchema.parse(ctx.request.body)));
  router.post(`${path}/test`, apiVersion, verifyUserAuth, whileOn, eventsLimiter, (ctx) =>
    change(ctx, { ...RadioChangeSchema.pick({ tz: true }).parse(ctx.request.body ?? {}), test: true })
  );
};
