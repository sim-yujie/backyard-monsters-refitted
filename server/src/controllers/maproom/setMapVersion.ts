import z from "zod";

import { User } from "../../database/models/user.model.js";
import type { KoaController } from "../../utils/KoaController.js";
import { postgres } from "../../server.js";
import { joinOrCreateWorld } from "../../services/maproom/v2/joinOrCreateWorld.js";
import { leaveWorld } from "../../services/maproom/v2/leaveWorld.js";
import { invalidatePlayerSight } from "../../services/maproom/sight/sightService.js";
import { FilterFrontendKeys } from "../../utils/FrontendKey.js";
import { MapRoomVersion } from "../../enums/MapRoom.js";
import { Status } from "../../enums/StatusCodes.js";
import { Env } from "../../enums/Env.js";
import { extractTownHall } from "../../utils/extractTownHall.js";
import {
  cannotLeaveMapRoom2Err,
  discordAgeErr,
  mapRoom3ClosedErr,
  mustLeaveAllianceToChangeWorldErr,
  townHallLevelErr,
} from "../../errors/errors.js";
import { Maproom } from "../../database/models/maproom.model.js";
import { clearPendingInvites } from "../../services/alliance/allianceInvites.js";
import { MAX_RESOURCE_CAPACITY } from "../../config/MapRoom2Config.js";
import { RESOURCE_KEYS } from "../../services/base/updateResources.js";
import { onMapRoom2, recordMr2Join } from "../../services/events/mr2Welcome.js";
import { getCurrentDateTime } from "../../utils/getCurrentDateTime.js";
import { logger } from "../../utils/logger.js";
import { buildingsNow } from "../../services/yard/yardNow.js";

/**
 * Schema for validating the request body when setting the map version.
 */
const SetMapVersionSchema = z.object({
  version: z.string().transform((version) => parseInt(version)),
});

/**
 * Sets the player's Map Room version and performs the associated world transition.
 *
 * - NONE: Leaves the current MR2 world and resets mapversion to V1.
 * - V1:   Sets mapversion to 1, no world ops.
 *
 * A save on Map Room 2 cannot go back: NONE and V1 are refused for it
 * (`cannotLeaveMapRoom2Err`, owner decision 2026-09-30) before anything is
 * touched. The Flash client sent NONE when an upgraded Map Room was recycled
 * (`client/scripts/BUILDING11.as:216-226`); the revamp refuses that recycle too.
 * - V2:   Requires Town Hall level 6. Joins or creates an MR2 world and marks mr2upgraded.
 *         A save already in a Map Room 2 world keeps its world and home cell.
 * - V3:   Refused (`mapRoom3ClosedErr`, security audit 2026-10-29, C1). Map
 *         Room 3 took an attack's cost and result from the client, and the web
 *         client never had it. A save already on it can still leave with NONE.
 *
 * @param {Context} ctx - The Koa context object
 * @returns {Promise<void>} - A promise that resolves when the controller is complete.
 */
export const setMapVersion: KoaController = async (ctx) => {
  const user: User = ctx.authUser;
  await postgres.em.populate(user, ["save"]);

  const save = user.save!;

  const { version } = SetMapVersionSchema.parse(ctx.request.body);

  if (version === MapRoomVersion.V3) throw mapRoom3ClosedErr();

  if (!ctx.meetsDiscordAgeCheck) throw discordAgeErr();

  const backToMapRoom1 = version === MapRoomVersion.NONE || version === MapRoomVersion.V1;
  if (backToMapRoom1 && save.mapversion === MapRoomVersion.V2) throw cannotLeaveMapRoom2Err();

  switch (version) {
    case MapRoomVersion.NONE: {
      // Leaving the world leaves the alliance too: `leaveWorld` does it first.
      await clearPendingInvites(user.userid);

      if (save.mapversion === MapRoomVersion.V3 && save.resources) {
        for (const key of RESOURCE_KEYS) {
          if (Number(save.resources[key]) > MAX_RESOURCE_CAPACITY)
            save.resources[key] = MAX_RESOURCE_CAPACITY;
        }
      }

      save.mapversion = MapRoomVersion.V1;
      await leaveWorld(user, save);
      // Leaving with no follow-up join (unlike the V2 case below, whose
      // `joinOrCreateWorld` invalidates its own): the old Map Room 2 sight
      // is gone (issue #329, #330 WP1). The alliance's sight was invalidated
      // when `leaveWorld` took the player out of it.
      await invalidatePlayerSight(user.userid);
      break;
    }

    case MapRoomVersion.V1:
      save.mapversion = MapRoomVersion.V1;
      break;

    case MapRoomVersion.V2: {
      if (save.mapversion === MapRoomVersion.V3) break;

      // Already in a Map Room 2 world: nothing to do. A repeat request (an old
      // Flash client, or one made by hand) used to send the player through
      // `joinOrCreateWorld` again, which picks a random world and gives a new
      // home cell there, leaving the old one behind (upstream 7e200bb81).
      if (save.mapversion === MapRoomVersion.V2 && save.worldid) break;

      // Kept: `joinOrCreateWorld` may place a player already on Map Room 2 in
      // another world without `leaveWorld`, which would strand their alliance.
      if (user.alliance_id) throw mustLeaveAllianceToChangeWorldErr();

      await clearPendingInvites(user.userid);

      const townHall = extractTownHall(buildingsNow(save) ?? {});

      if (!save.mr2upgraded && (!townHall || townHall.l < 6)) throw townHallLevelErr();

      const joining = !onMapRoom2(save);

      await joinOrCreateWorld(user, save);
      save.mr2upgraded = true;
      save.mapversion = MapRoomVersion.V2;

      // A first move to Map Room 2 starts the "New to Map Room 2" 10 days
      // (`services/events/mr2Welcome.ts`); once ever. Forgiving: the move
      // itself must not fail over it.
      if (joining) {
        try {
          await recordMr2Join(postgres.em, user.userid, getCurrentDateTime());
        } catch (error) {
          logger.warn("Could not start the Map Room 2 welcome for {userid}: {error}", {
            userid: user.userid,
            error: String(error),
          });
        }
      }

      const maproom1 = await postgres.em.findOne(Maproom, { userid: user.userid });

      if (maproom1) postgres.em.remove(maproom1);
      break;
    }
  }
  postgres.em.persist(save);
  await postgres.em.flush();

  const filteredSave = FilterFrontendKeys(save);

  const baseurl =
    process.env.ENV === Env.PROD
      ? `${process.env.BASE_URL}/base/`
      : `${process.env.BASE_URL}:${process.env.PORT}/base/`;

  ctx.status = Status.OK;
  ctx.body = {
    error: 0,
    id: filteredSave.basesaveid,
    baseurl,
    ...filteredSave,
  };
};
