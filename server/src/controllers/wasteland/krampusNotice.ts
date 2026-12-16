import { Status } from "../../enums/StatusCodes.js";
import { postgres } from "../../server.js";
import { markKrampusNoticeSeen } from "../../services/wasteland/krampusNotice.js";
import { getCurrentDateTime } from "../../utils/getCurrentDateTime.js";
import type { KoaController } from "../../utils/KoaController.js";

/**
 * `POST /bm/wasteland/krampus/seen` (patch 11.10): the player has been shown
 * "Krampus unlocked", so the main yard's load stops asking for it
 * (`krampusnotice`). Answers `{ error: 0, marked }`; again is no harm.
 */
export const krampusNoticeSeen: KoaController = async (ctx) => {
  const marked = await markKrampusNoticeSeen(postgres.em.fork(), ctx.authUser.userid, getCurrentDateTime());
  ctx.status = Status.OK;
  ctx.body = { error: 0, marked };
};
