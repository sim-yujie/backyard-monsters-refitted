import z from "zod";

import { Status } from "../../enums/StatusCodes.js";
import { leaveAttack } from "../../services/base/ownAttacks.js";
import type { KoaController } from "../../utils/KoaController.js";

const LeaveAttackSchema = z.object({
  basesaveid: z.coerce.number().int().min(0),
  baseid: z.string().max(20).default(""),
  attackid: z.coerce.number().int().positive(),
});

/**
 * `POST /base/leave`: the attack page is going and has no result to save
 * (`services/base/ownAttacks.ts`). Sent once, as a request that outlives the
 * page, so the yard attacked is free at once.
 */
export const leaveAttackRoute: KoaController = async (ctx) => {
  const left = await leaveAttack(ctx.authUser.userid, LeaveAttackSchema.parse(ctx.request.body));
  ctx.status = Status.OK;
  ctx.body = { error: 0, left };
};
