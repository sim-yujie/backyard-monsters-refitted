import type { EntityManager } from "@mikro-orm/postgresql";
import type { Middleware } from "koa";
import z from "zod";

import { Status } from "../../enums/StatusCodes.js";
import { registerDominion } from "../../services/dominion/roster.js";
import { confirmRegistration, dominionSeason, type DominionSeason } from "../../services/dominion/season.js";
import { getCurrentDateTime } from "../../utils/getCurrentDateTime.js";

const registration = z.strictObject({ startsAt: z.number().int().positive() });

/** Authenticated, account checked and rate limited by the events router. */
export const dominionRegistration = (
  em: () => EntityManager,
  season: () => DominionSeason | null = dominionSeason,
  clock = getCurrentDateTime,
  confirm = confirmRegistration,
): Middleware => async (ctx) => {
  ctx.set("Cache-Control", "private, no-store");
  const body = registration.safeParse(ctx.request.body);
  if (!body.success) {
    ctx.status = Status.BAD_REQUEST;
    ctx.body = { error: "Choose a Monster Dominion season." };
    return;
  }
  const now = clock();
  const current = season();
  const dominion = await registerDominion(em(), ctx.authUser.userid, current?.startsAt ?? null, body.data.startsAt, now,
    current?.registration, (tx) => confirm(tx, body.data.startsAt, now));
  if (!dominion) {
    ctx.status = Status.CONFLICT;
    ctx.body = { error: "Registration is closed for this season." };
    return;
  }
  ctx.status = Status.OK;
  ctx.body = { error: 0, now, dominion };
};
