import type { EntityManager } from "@mikro-orm/core";

import { Save } from "../../database/models/save.model.js";
import type { User } from "../../database/models/user.model.js";
import { BaseType } from "../../enums/Base.js";
import { Status } from "../../enums/StatusCodes.js";
import { ClientSafeError } from "../../middleware/clientSafeError.js";
import { HccPeekSchema } from "../../schemas/YardSchemas.js";
import { postgres } from "../../server.js";
import { peekOutposts } from "../../services/yard/hccPeek.js";
import { notMainYardErr, yardBadRequestErr } from "../../services/yard/yardErrors.js";
import { getCurrentDateTime } from "../../utils/getCurrentDateTime.js";
import type { KoaController } from "../../utils/KoaController.js";

/**
 * `POST /bm/hcc/peek` (patch 10.1, `services/yard/hccPeek.ts`): the level 3
 * HCC's look at a few of the caller's outposts, caught up in memory. A read:
 * a fresh entity manager that is never flushed, no row locks, nothing
 * written. Refusals as the yard routes spell them: `400 badRequest`,
 * `409 notMainYard`, `409 hccLevel`.
 */
export const runHccPeek = async (
  em: EntityManager,
  user: User,
  rawBody: unknown,
  now = getCurrentDateTime()
): Promise<{ status: number; body: Record<string, unknown> }> => {
  try {
    const parsed = HccPeekSchema.safeParse(rawBody ?? {});
    if (!parsed.success) throw yardBadRequestErr("That request could not be read.", { field: "baseids" });
    const basesaveid = user.save?.basesaveid;
    if (basesaveid == null) throw notMainYardErr();
    const main = await em.findOne(Save, { basesaveid });
    if (!main || main.type !== BaseType.MAIN || main.userid !== user.userid) throw notMainYardErr();
    const rows = await em.find(Save, { baseid: { $in: parsed.data.baseids }, userid: user.userid, type: BaseType.OUTPOST });
    return { status: Status.OK, body: { error: 0, ...peekOutposts(main, rows, parsed.data.baseids, now) } };
  } catch (err) {
    if (!(err instanceof ClientSafeError)) throw err;
    return { status: err.status, body: { error: err.message, ...err.data } };
  }
};

export const hccPeek: KoaController = async (ctx) => {
  // Its own entity manager: what this read loads is never flushed with anything else.
  const answer = await runHccPeek(postgres.em.fork(), ctx.authUser, ctx.request.body);
  ctx.status = answer.status;
  ctx.body = answer.body;
};
