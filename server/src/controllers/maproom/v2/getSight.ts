import { z } from "zod";

import type { KoaController } from "../../../utils/KoaController.js";
import { User } from "../../../database/models/user.model.js";
import { devConfig } from "../../../config/GameConfig.js";
import { Status } from "../../../enums/StatusCodes.js";
import { mapRoomDisabledErr } from "../../../errors/errors.js";
import { getPlayerSight, getPlayerSightView } from "../../../services/maproom/sight/sightService.js";

/** `have`: the `sv` of the sight the map holds, "" for none. Left out by pages from before it existed. */
const getSightSchema = z.object({ have: z.string().max(100).optional() });

/**
 * `POST /worldmapv2/sight` (issue #330, `docs/design/fog-of-war.md` §5.2):
 * the caller's Map Room 2 fog of war sight, so the client can draw the fog
 * edge and the minimap without waiting on individual `getarea` zones, and skip
 * a zone entirely outside it with no request at all.
 *
 * With `have`, only what changed since that sight (`SightChanges`,
 * `game-rules/maproom/sightCells.ts`): next to nothing when it is still the
 * caller's sight, the whole of it in short form when the server does not know
 * the one they hold. Without, the whole lists of circles and cells, as every
 * answer was before: a page opened then keeps working.
 *
 * Everything this returns is already visible to the caller, or was until the
 * change that takes it away, so nothing here leaks a cell `getarea` would not
 * show them.
 *
 * @param {Context} ctx - The Koa request/response context object.
 * @returns {Promise<void>} A promise that resolves when the sight is sent.
 */
export const getSight: KoaController = async (ctx) => {
  if (!devConfig.maproom) throw mapRoomDisabledErr();

  const { have } = getSightSchema.parse(ctx.request.body ?? {});
  const user: User = ctx.authUser;
  ctx.status = Status.OK;

  if (have !== undefined) {
    ctx.body = { error: 0, ...(await getPlayerSightView(user)).since(have) };
    return;
  }

  const { sv, sources, revealed } = await getPlayerSight(user);
  ctx.body = { error: 0, sv, sources, revealed };
};
