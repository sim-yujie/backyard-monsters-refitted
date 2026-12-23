import { Status } from "../../enums/StatusCodes.js";
import { postgres } from "../../server.js";
import { fameBoard } from "../../services/fame/fameBoard.js";
import type { KoaController } from "../../utils/KoaController.js";

/**
 * `GET /api/:apiVersion/leaderboards/fame`: this month's "Most helpful" list,
 * the top 100 and the caller's own row (`services/fame/fameBoard.ts`).
 */
export const getFameBoard: KoaController = async (ctx) => {
  ctx.status = Status.OK;
  ctx.set("Cache-Control", "no-store");
  ctx.body = { error: 0, ...(await fameBoard(postgres.em.fork(), ctx.authUser.userid)) };
};
