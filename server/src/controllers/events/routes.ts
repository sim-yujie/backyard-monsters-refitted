import type Router from "@koa/router";

import { Status } from "../../enums/StatusCodes.js";
import { apiVersion } from "../../middleware/apiVersioning.js";
import { verifyAccountStatus, verifyUserAuth } from "../../middleware/auth.js";
import { logRequest } from "../../middleware/logRequest.js";
import { eventsLimiter, dominionPracticeLimiter } from "../../middleware/rateLimiters.js";
import { postgres } from "../../server.js";
import { sqlProgressStore } from "../../services/events/progressStore.js";
import { getCurrentDateTime } from "../../utils/getCurrentDateTime.js";
import { weekendCheckinState } from "../../services/events/weekendCoins.js";
import { weekendState } from "../../services/events/weekendSchedule.js";
import { weekendSettings } from "../../services/events/weekendSettings.js";
import { preparationController } from "./preparation.js";
import { practiceController } from "./practice.js";
import { dominionRegistration } from "./dominion.js";
import { eventsAnswer, whatsNewSeenAnswer } from "./eventsState.js";
import { eventYardsAnswer } from "../../services/events/yards/yardEventGate.js";
import { brukwarBoard } from "../../services/events/yards/brukwarScore.js";
import { yardEventRuns, yardRunId } from "../../services/events/yards/yardEventRun.js";
import { BRUKWAR_WAVES_PER_YARD } from "../../game-data/events/yardEvents.js";
import { eventYardOrder } from "../../game-data/tribes/events/index.js";

/**
 * Mounts the Events page's read, the weekend event's read and the "What's
 * new" record (`eventsState.ts`); `app.routes.ts` calls this once. The claims are yard
 * actions (`controllers/yard/events.ts`).
 */
export const mountEventsRoutes = (router: Router): void => {
  const api = "/api/:apiVersion";

  router.get(`${api}/bm/events`, apiVersion, verifyUserAuth, verifyAccountStatus, eventsLimiter, async (ctx) => {
    // The main yard says who may take part and Krallen's level.
    await postgres.em.populate(ctx.authUser, ["save"]);
    ctx.status = Status.OK;
    ctx.set("Cache-Control", "private, no-store");
    ctx.body = await eventsAnswer(postgres.em, sqlProgressStore, ctx.authUser, getCurrentDateTime());
  });
  router.post(
    `${api}/bm/events/dominion/register`,
    apiVersion, verifyUserAuth, verifyAccountStatus, eventsLimiter,
    dominionRegistration(() => postgres.em)
  );
  router.post(
    `${api}/bm/events/dominion/practice`,
    apiVersion, verifyUserAuth, verifyAccountStatus, dominionPracticeLimiter,
    practiceController(() => postgres.em)
  );
  router.post(
    `${api}/bm/events/dominion/play`,
    apiVersion, verifyUserAuth, verifyAccountStatus, dominionPracticeLimiter,
    practiceController(() => postgres.em, true)
  );
  router.post(
    `${api}/bm/events/dominion/prepare`,
    apiVersion, verifyUserAuth, verifyAccountStatus, dominionPracticeLimiter,
    preparationController(() => postgres.em)
  );
  // The weekend event on now and the next one (`services/events/weekendSchedule.ts`),
  // with the server's clock, and the player's check-in for the one on now
  // (`services/events/weekendCoins.ts`; left out when none runs or the coin
  // tables cannot be read): the Events card and the pop-up read it.
  router.get(`${api}/bm/weekend`, apiVersion, verifyUserAuth, verifyAccountStatus, eventsLimiter, async (ctx) => {
    const now = getCurrentDateTime();
    const checkin = await weekendCheckinState(postgres.em.fork(), ctx.authUser.userid, now).catch(() => null);
    ctx.status = Status.OK;
    ctx.set("Cache-Control", "no-store");
    ctx.body = { error: 0, now, ...weekendState(weekendSettings(), now), ...(checkin && { checkin }) };
  });
  // The Brukkarg attack event on now (beta 10): its yards with the player's
  // progress, which to attack next and what it waits for
  // (`services/events/yards/yardEventGate.ts`); `event: null` when none runs.
  router.get(`${api}/bm/events/yards`, apiVersion, verifyUserAuth, verifyAccountStatus, eventsLimiter, async (ctx) => {
    await postgres.em.populate(ctx.authUser, ["save"]);
    const now = getCurrentDateTime();
    ctx.status = Status.OK;
    ctx.set("Cache-Control", "no-store");
    ctx.body = { error: 0, now, event: await eventYardsAnswer(postgres.em, ctx.authUser.userid, ctx.authUser.save, now) };
  });
  // Brukkarg War's leaderboard (beta 12): the run on now, or the last one
  // (its board stays readable after it ends); `board: null` when none ran.
  router.get(`${api}/bm/events/brukwar/board`, apiVersion, verifyUserAuth, verifyAccountStatus, eventsLimiter, async (ctx) => {
    const now = getCurrentDateTime();
    const runs = yardEventRuns().filter((run) => run.event === "brukwar" && run.startsAt <= now);
    const run = runs.find((one) => now < one.endsAt) ?? runs.sort((a, b) => b.startsAt - a.startsAt)[0];
    ctx.status = Status.OK;
    ctx.set("Cache-Control", "no-store");
    if (!run) {
      ctx.body = { error: 0, now, board: null };
      return;
    }
    const totalWaves = BRUKWAR_WAVES_PER_YARD * eventYardOrder("brukwar").length;
    const board = await brukwarBoard(postgres.em, ctx.authUser.userid, yardRunId(run), totalWaves, now);
    ctx.body = { error: 0, now, board: { ...board, endsAt: run.endsAt, live: now < run.endsAt } };
  });
  router.post(`${api}/bm/whatsnew/seen`, apiVersion, verifyUserAuth, verifyAccountStatus, eventsLimiter, logRequest, async (ctx) => {
    ctx.status = Status.OK;
    ctx.body = await whatsNewSeenAnswer(postgres.em, ctx.authUser, ctx.request.body);
  });
};
