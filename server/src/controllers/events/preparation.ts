import type { EntityManager } from "@mikro-orm/postgresql";
import type { Middleware } from "koa";
import z from "zod";
import { Status } from "../../enums/StatusCodes.js";
import { ClientSafeError } from "../../middleware/clientSafeError.js";
import { dominionPositions } from "../../services/dominion/blueprint.js";
import { dominionStart } from "../../services/dominion/roster.js";
import { getCurrentDateTime } from "../../utils/getCurrentDateTime.js";

const coordinate = z.number().int().min(-1300).max(1300);
export const planRequest = z.strictObject({
  startsAt: z.number().int().positive(),
  revision: z.number().int().nonnegative(),
  action: z.preprocess(value => {
    if (typeof value !== "string") return value;
    try { return JSON.parse(value); } catch { return null; }
  }, z.discriminatedUnion("kind", [
    z.strictObject({ kind: z.literal("open") }),
    z.strictObject({ kind: z.literal("layout"), positions: dominionPositions }),
    z.strictObject({ kind: z.literal("champion"), type: z.number().int().min(1).max(7) }),
    z.strictObject({ kind: z.literal("move"), id: z.number().int().nonnegative(), x: coordinate, y: coordinate }),
  ])),
});

export const preparationController = (em: () => EntityManager): Middleware => async ctx => {
  ctx.set("Cache-Control", "private, no-store");
  const body = planRequest.safeParse(ctx.request.body);
  if (!body.success || body.data.startsAt !== dominionStart()) {
    ctx.status = Status.BAD_REQUEST;
    ctx.body = { error: "Invalid season or starting yard command." };
    return;
  }
  const { startsAt, revision, action } = body.data;
  const { PracticeRefusal } = await import("../../services/dominion/world.js");
  const { prepare } = await import("../../services/dominion/preparation.js");
  try {
    const plan = await prepare(em(), ctx.authUser.userid, startsAt, getCurrentDateTime(), revision, action);
    ctx.status = Status.OK;
    ctx.body = { error: 0, plan };
  } catch (err) {
    if (!(err instanceof PracticeRefusal || err instanceof ClientSafeError)) throw err;
    ctx.status = err instanceof ClientSafeError ? err.status : Status.CONFLICT;
    ctx.body = { error: err.message };
  }
};
