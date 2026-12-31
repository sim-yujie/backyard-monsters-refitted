import type { EntityManager } from "@mikro-orm/core";

import type { User } from "../../database/models/user.model.js";
import { Status } from "../../enums/StatusCodes.js";
import { postgres } from "../../server.js";
import { requireInfernoEnabled, requireInfernoNext } from "../../services/inferno/infernoGate.js";
import { readInfernoProgress } from "../../services/inferno/infernoProgress.js";
import { findInfernoYard } from "../../services/inferno/infernoTribeMap.js";
import { pitViewOf, underHallLevelOf, type PitView } from "../../services/inferno/pit.js";
import type { KoaController } from "../../utils/KoaController.js";
import { buildingsNow } from "../../services/yard/yardNow.js";

/**
 * `GET /bm/inferno/pit` (beta 12, `services/inferno/pit.ts`): the Cinder Pit
 * for the pit's window: sealed or open, the raid's tries, and each open
 * floor (cleared, best damage, loot, milestone). The Inferno load carries
 * the same view as `pit`; the window reads it afresh. `409 noInfernoYard`
 * without an Inferno yard.
 */
export const readPit = async (em: EntityManager, user: User): Promise<{ error: 0; pit: PitView }> => {
  await em.populate(user, ["save"]);
  const yard = await findInfernoYard(em, user, user.save!);
  const progress = await readInfernoProgress(em, user.userid);
  return { error: 0, pit: pitViewOf(progress, underHallLevelOf(buildingsNow(yard))) };
};

export const infernoPit: KoaController = async (ctx) => {
  requireInfernoEnabled();
  // The pit is the Inferno's next part (beta 12): closed while `INFERNO_NEXT` is off.
  requireInfernoNext();
  ctx.status = Status.OK;
  ctx.body = await readPit(postgres.em, ctx.authUser);
};
