import { Status } from "../../enums/StatusCodes.js";
import { User } from "../../database/models/user.model.js";
import { requireAllianceMember } from "../../services/alliance/allianceAccess.js";
import { getAllianceMembers } from "../../services/alliance/allianceMembers.js";
import { AllianceAction, can } from "../../services/alliance/permissions.js";
import type { KoaController } from "../../utils/KoaController.js";

/**
 * Returns a list of alliance members associated with the authenticated user's alliance for the Members tab.
 * The Leader and Officers also get each member's activity (helped today, outposts held);
 * a plain Member's list carries no `activity` at all (owner, 9 Dec 2026).
 *
 * @param {Context} ctx - Koa context.
 */
export const myAllianceMembers: KoaController = async (ctx) => {
  const user: User = ctx.authUser;
  const alliance = await requireAllianceMember(user);

  const activity = can(user.alliance_role, AllianceAction.VIEW_MEMBER_ACTIVITY);
  const members = await getAllianceMembers(alliance.id, { activity });

  ctx.status = Status.OK;
  ctx.body = { error: 0, members };
};
