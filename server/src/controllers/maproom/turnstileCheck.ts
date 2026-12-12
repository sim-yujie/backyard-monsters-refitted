import z from "zod";

import type { KoaController } from "../../utils/KoaController.js";
import type { User } from "../../database/models/user.model.js";
import { Status } from "../../enums/StatusCodes.js";
import { turnstileActive } from "../../services/user/botCheckSettings.js";
import { recordPlayTurnstile, verifyPlayToken } from "../../services/user/playTurnstile.js";

/**
 * The invisible Turnstile check's routes (owner, 12 Dec 2026, decisions
 * 16-17; `services/user/playTurnstile.ts`). Record only: neither answer ever
 * says how a token fared, and nothing is blocked or paused.
 *
 * - `POST /api/:apiVersion/bm/presence/turnstile/status`: `{ error: 0, on }`,
 *   whether the dashboard switch is on. Off, the client loads no widget.
 * - `POST /api/:apiVersion/bm/presence/turnstile` `{ token?, reason? }`: one
 *   report. With the switch off it is ignored (`on: false`). On, the token is
 *   checked with Cloudflare and the result counted; no token is `missing`,
 *   whatever `reason` (the client's word for what went wrong, kept with it).
 */

export const turnstileStatus: KoaController = async (ctx) => {
  ctx.status = Status.OK;
  ctx.set("Cache-Control", "no-store");
  ctx.body = { error: 0, on: turnstileActive() };
};

const ReportSchema = z.object({
  token: z.unknown().optional(),
  reason: z.unknown().optional(),
});

/** The client's reason, cut to a short plain word. */
const cleanReason = (raw: unknown): string | undefined => {
  if (typeof raw !== "string") return undefined;
  const word = raw.replace(/[^a-z0-9_-]/gi, "").slice(0, 32);
  return word || undefined;
};

export const turnstileReport: KoaController = async (ctx) => {
  ctx.set("Cache-Control", "no-store");
  ctx.status = Status.OK;
  if (!turnstileActive()) {
    ctx.body = { error: 0, on: false };
    return;
  }
  const parsed = ReportSchema.safeParse(ctx.request.body ?? {});
  const { token, reason } = parsed.success ? parsed.data : { token: undefined, reason: undefined };
  const user: User = ctx.authUser;
  const verdict = await verifyPlayToken(token, ctx.ip);
  await recordPlayTurnstile(user.userid, verdict, Date.now(), cleanReason(reason));
  ctx.body = { error: 0, on: true };
};
