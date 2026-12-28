import { BaseType } from "../../enums/Base.js";
import { Message } from "../../database/models/message.model.js";
import { Save } from "../../database/models/save.model.js";
import { User } from "../../database/models/user.model.js";
import { WorldMapCell } from "../../database/models/worldmapcell.model.js";
import { postgres } from "../../server.js";
import { inviteExistsErr } from "../../errors/errors.js";
import { INVITE_PRICE, type MovePayment } from "../../game-rules/maproom/movePrice.js";
import { chargeMove, costsMoreThanShown, relocateTargetRefusal } from "../maproom/v2/relocateRules.js";
import { isShinyLocked } from "../user/shinyLock.js";
import {
  InviteState,
  invitePriceChanged,
  inviteRefusal,
  inviteSendRefusal,
  inviteTooDear,
  openInviteFilter,
  type InviteSoftRefusal,
} from "./inviteRules.js";

/** What a `migraterequest` message carries once it may be sent: its outpost, and where. */
export interface InviteMessageFields {
  baseid: string;
  worldid: string;
  coords: number[];
  migratestate: InviteState.REQUESTED;
  hostpayment: MovePayment;
  hostprice: number;
}

/**
 * Checks an invitation to move (#205) before `sendmessage` writes it
 * (`inviteRules.ts`):
 *
 * - The outpost is one of the inviter's own Map Room 2 outposts, as they
 *   would need to move onto it themselves (`relocateTargetRefusal`).
 * - The invited player is someone else, on Map Room 2, in the outpost's
 *   world. Being in an alliance no longer matters (design v5 §12).
 * - The inviter's share (`INVITE_PRICE`) is not more than they were shown, and
 *   they can pay it the way they chose right now. It is charged only
 *   when the invitation is accepted, checked again then, and never more than
 *   the price kept here as `hostprice`.
 * - The outpost has no invitation still waiting: `inviteExistsErr`.
 *
 * @param inviterId - The authenticated user's ID
 * @param invitedId - The message's recipient
 * @param baseid - The outpost, as the client names it
 * @param now - Unix seconds
 * @param offer - What the page posted: how they pay (`hostpayment`, resources
 *   when it does not say) and the share it showed (`hostprice`). A page from
 *   Beta 13 to patch 13.7 posts only the second, one from before only the first
 * @returns The soft refusal to send, or the fields the message carries
 */
export const handleInviteRequest = async (
  inviterId: number,
  invitedId: number,
  baseid: string | undefined,
  now: number,
  offer: { hostpayment?: MovePayment; hostprice?: number } = {}
): Promise<{ refusal: InviteSoftRefusal } | { fields: InviteMessageFields }> => {
  const em = postgres.em;

  const inviterMain = await em.findOne(Save, { saveuserid: inviterId, type: BaseType.MAIN });
  // Every cell with this base id, preferring the inviter's world, as `migrateBase` reads it.
  const candidates = baseid ? await em.find(WorldMapCell, { baseid }, { populate: ["save"] }) : [];
  const cell = candidates.find((one) => one.world.uuid === inviterMain?.worldid) ?? candidates[0] ?? null;
  const outpost = cell?.save ?? null;

  const ownsOutpost =
    !!inviterMain &&
    relocateTargetRefusal({
      userid: inviterId,
      worldid: inviterMain.worldid,
      outposts: inviterMain.outposts,
      cell: cell && {
        uid: cell.uid,
        base_type: cell.base_type,
        map_version: cell.map_version,
        worldid: cell.world.uuid,
      },
      save: outpost,
      underAttack: false,
    }) === null;

  const invited = await em.findOne(User, { userid: invitedId }, { populate: ["save"] });

  const refusal = inviteSendRefusal({
    inviterId,
    ownsOutpost,
    outpostWorld: cell?.world.uuid,
    invited: {
      userid: invitedId,
      mapVersion: invited?.save?.mapversion,
      worldid: invited?.save?.worldid,
    },
  });

  if (refusal) return { refusal: inviteRefusal(refusal, "inviter") };

  const payment = offer.hostpayment ?? "resources";
  const price = INVITE_PRICE[payment];
  if (costsMoreThanShown(price, offer.hostprice)) return { refusal: invitePriceChanged(price, payment, "inviter") };

  if (payment === "shiny") {
    const inviter = await em.findOne(User, { userid: inviterId }, { fields: ["shiny_locked"] });
    if (!inviter || isShinyLocked(inviter as User)) return { refusal: inviteRefusal("shinyLocked", "inviter") };
  }

  if (!chargeMove(inviterMain!, payment, price).ok)
    return { refusal: inviteTooDear(price, payment, inviterMain!, "inviter") };

  if (await em.findOne(Message, { ...openInviteFilter(now), baseid: outpost!.baseid })) throw inviteExistsErr();

  return {
    fields: {
      baseid: outpost!.baseid,
      worldid: cell!.world.uuid,
      coords: [cell!.x, cell!.y],
      migratestate: InviteState.REQUESTED,
      hostpayment: payment,
      hostprice: price,
    },
  };
};
