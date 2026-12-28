import z from "zod";
import type { KoaController } from "../../../utils/KoaController.js";
import { User } from "../../../database/models/user.model.js";
import { Save } from "../../../database/models/save.model.js";
import { Message } from "../../../database/models/message.model.js";
import { WorldMapCell } from "../../../database/models/worldmapcell.model.js";
import { postgres } from "../../../server.js";
import { Status } from "../../../enums/StatusCodes.js";
import { BaseType } from "../../../enums/Base.js";
import { MapRoomCell, MapRoomVersion } from "../../../enums/MapRoom.js";
import { getCurrentDateTime } from "../../../utils/getCurrentDateTime.js";
import { inviteClosedErr, mailboxErr, permissionErr } from "../../../errors/errors.js";
import { invitedMovePrice, type MovePayment } from "../../../game-rules/maproom/movePrice.js";
import { isShinyLocked } from "../../../services/user/shinyLock.js";
import { yardClockConfig } from "../../../config/YardClockConfig.js";
import { lockYards, yardIdOf } from "../../../services/base/lockYards.js";
import { yardUnderAttack } from "../../../services/base/yardUnderAttack.js";
import { RELOCATE_COOLDOWN, chargeMove, costsMoreThanShown } from "../../../services/maproom/v2/relocateRules.js";
import { settleLockedOutpost } from "../../yard/yardAction.js";
import { countAfterCommit } from "../../../services/alliance/allianceProgress.js";
import { tellFinished } from "../../../services/notifications/notifications.js";
import { writeOutpostNotice } from "../../../services/maproom/v2/outpostNotices.js";
import { invalidateSight } from "../../../services/maproom/sight/sightService.js";
import {
  INVITE_ACCEPTED,
  INVITE_DECLINED,
  InviteState,
  chargeHost,
  findInviteOutpost,
  findThreadInvite,
  hostShare,
  inviteAcceptRefusal,
  inviteNoticeText,
  invitePriceChanged,
  inviteRefusal,
  inviteState,
  inviteTooDear,
} from "../../../services/mail/inviteRules.js";

/**
 * What Flash posts to answer an invitation (`MapRoom.as:263-273`, `:337-338`).
 * Only the thread and, on accept, how they pay (a positive `shiny` for Shiny)
 * and the price shown are read: the outpost is the invitation's own, and the
 * amounts are the server's. A page from Beta 13 to patch 13.7 never posts
 * `shiny`, and one from before posts no `price`.
 */
const AnswerInviteSchema = z.object({
  threadid: z.coerce.number().int().positive(),
  shiny: z.coerce.number().optional(),
  price: z.coerce.number().nonnegative().optional(),
});

/** The thread's invitation, which must be addressed to the caller. */
const invitationTo = async (userid: number, threadid: number) => {
  const invite = await findThreadInvite(postgres.em, threadid);
  if (!invite) throw mailboxErr();
  if (invite.targetid !== userid) throw permissionErr();
  return invite;
};

/**
 * Accepts an invitation to move (#205, Flash's `migratetofriend`): the
 * caller's main yard moves onto the inviter's Map Room 2 outpost, which is
 * gone, its buildings and housed monsters with it. The caller's own outposts
 * stay theirs, and their old home cell is left to the wild monsters.
 *
 * Everything is checked again here, in one transaction, under locks on both
 * players' main yards and the outpost (`lockYards.ts`, so two players answering
 * each other's invitations at once cannot deadlock):
 *
 * - The invitation still waits (`inviteState`): not answered, withdrawn,
 *   lapsed or void, the outpost still its inviter's. Otherwise 409
 *   `inviteClosedErr`.
 * - The caller is on Map Room 2 in the outpost's world, not in their
 *   relocation cooldown, has a home cell, neither yard is under attack, and
 *   they can pay their share (`invitedMovePrice`) the way they choose now,
 *   which is not more than they were shown (`price`). The inviter can pay
 *   theirs (`hostShare`, the way they chose when sending and at most what they
 *   agreed to then). Otherwise a soft refusal,
 *   `{ error: 1, message, reason, retryat?, price? }`, with nothing written or
 *   charged: the invitation stays open. Alliances no longer matter.
 *
 * On success the outpost is first brought up to now for its inviter
 * (`settleLockedOutpost`), so an upgrade that finished there unseen still pays
 * them; then the invitation is accepted, the caller's cooldown starts, and the
 * inviter is told by the game (`inviteaccepted`). Answers `{ error: 0, coords }`.
 */
export const migrateToFriend: KoaController = async (ctx) => {
  const { threadid, shiny, price: shown } = AnswerInviteSchema.parse(ctx.request.body);
  const user: User = ctx.authUser;

  const invite = await invitationTo(user.userid, threadid);

  const payment: MovePayment = (shiny ?? 0) > 0 ? "shiny" : "resources";

  await postgres.em.populate(user, ["save"]);
  const invitedId = user.save?.basesaveid;
  if (!invitedId) throw mailboxErr();

  const outcome = await countAfterCommit(() => postgres.em.transactional(async (em) => {
    const now = getCurrentDateTime();

    const inviterMainId = (await em.findOne(Save, { saveuserid: invite.userid, type: BaseType.MAIN }))?.basesaveid;
    if (!inviterMainId) return { closed: true as const };

    const outpostId = invite.baseid ? await yardIdOf(em, { baseid: invite.baseid, type: BaseType.OUTPOST }) : null;
    const locked = await lockYards(em, [invitedId, inviterMainId, outpostId]);
    const invitedMain = locked.get(invitedId);
    const inviterMain = locked.get(inviterMainId);
    if (!invitedMain || !inviterMain) return { closed: true as const };

    // Read again under the locks: a second copy of this request waits above, then finds it answered.
    const current = await em.findOne(Message, { id: invite.id }, { refresh: true });
    if (!current?.baseid) return { closed: true as const };

    const candidates = await em.find(WorldMapCell, { baseid: current.baseid }, { populate: ["save"] });
    const cell = candidates.find((one) => one.world.uuid === current.worldid) ?? candidates[0] ?? null;
    const outpost = cell?.save ? (locked.get(cell.save.basesaveid) ?? null) : null;

    if (inviteState(current, outpost, now) !== InviteState.REQUESTED || !cell || !outpost)
      return { closed: true as const };

    const homeCell = await em.findOne(WorldMapCell, {
      baseid: invitedMain.baseid,
      uid: user.userid,
      world: invitedMain.worldid ?? "",
      map_version: MapRoomVersion.V2,
      base_type: MapRoomCell.HOMECELL,
    });

    const refusal = inviteAcceptRefusal({
      invited: {
        userid: user.userid,
        mapVersion: invitedMain.mapversion,
        worldid: invitedMain.worldid,
      },
      outpostWorld: cell.world.uuid,
      cantMoveTill: invitedMain.cantmovetill,
      underAttack: (await yardUnderAttack(invitedMain)) || (await yardUnderAttack(outpost)),
      hasHomeCell: homeCell !== null,
      now,
    });

    if (refusal) return { refusal: inviteRefusal(refusal, "invitee", now, invitedMain.cantmovetill ?? undefined) };

    const price = invitedMovePrice(!!current.hostpayment)[payment];
    if (costsMoreThanShown(price, shown)) return { refusal: invitePriceChanged(price, payment, "invitee") };
    if (payment === "shiny" && isShinyLocked(user)) return { refusal: inviteRefusal("shinyLocked", "invitee") };

    const charge = chargeMove(invitedMain, payment, price);
    if (!charge.ok) return { refusal: inviteTooDear(price, payment, invitedMain, "invitee") };

    // The inviter's share: at most what they agreed to when sending.
    const share = hostShare(current);
    if (share) {
      const inShiny = share.payment === "shiny";
      const host = inShiny ? await em.findOne(User, { userid: current.userid }, { fields: ["shiny_locked"] }) : null;
      const locked = inShiny && (!host || isShinyLocked(host as User));
      const paid = chargeHost(inviterMain, share, locked);
      if (!paid) return { refusal: inviteRefusal("hostCantPay", "invitee") };
      inviterMain.credits = paid.credits;
      inviterMain.resources = paid.resources;
    }

    invitedMain.credits = charge.credits;
    invitedMain.resources = charge.resources;

    // The outpost is about to go: what finished there since it was last saved is the inviter's.
    const finished = yardClockConfig.attacks ? await settleLockedOutpost(em, inviterMain, outpost, now) : [];

    // The home cell takes the outpost's place; its old spot is left to the wild monsters.
    homeCell!.x = cell.x;
    homeCell!.y = cell.y;
    homeCell!.terrainHeight = cell.terrainHeight;

    invitedMain.homebase = [cell.x.toString(), cell.y.toString()];
    invitedMain.cantmovetill = now + RELOCATE_COOLDOWN;

    inviterMain.outposts = inviterMain.outposts.filter(([, , id]) => String(id) !== String(outpost.baseid));
    if (inviterMain.buildingresources) delete inviterMain.buildingresources[`b${outpost.baseid}`];

    current.migratestate = InviteState.ACCEPTED;

    em.persist([homeCell!, invitedMain, inviterMain, current]);
    em.remove([outpost, cell]);
    await em.flush();

    await writeOutpostNotice(em, {
      ownerId: current.userid,
      byUserId: user.userid,
      type: INVITE_ACCEPTED,
      text: inviteNoticeText(user.username, cell, true),
      cell: { x: cell.x, y: cell.y },
      baseid: outpost.baseid,
      now,
    });

    await tellFinished(em, current.userid, String(outpost.baseid), finished);

    return { coords: [cell.x, cell.y] };
  }));

  if ("closed" in outcome) throw inviteClosedErr();

  if (!("refusal" in outcome)) {
    // The invitee's main yard just moved onto the outpost's cell, and the
    // inviter lost the outpost: both change each player's own sight
    // (issue #329, #330 WP1). The inviter's own `User` was never loaded
    // here, only their `Save`, so `invalidateSight` is handed their id.
    await Promise.all([invalidateSight(user), invalidateSight(invite.userid)]);
  }

  ctx.status = Status.OK;
  ctx.body = "refusal" in outcome ? outcome.refusal : { error: 0, coords: outcome.coords };
};

/**
 * Declines an invitation to move (#205, Flash's `rejectmigratetofriend`). It
 * must still wait for its answer (409 `inviteClosedErr` otherwise); the
 * inviter is told by the game (`invitedeclined`) and keeps the outpost.
 */
export const rejectMigrateToFriend: KoaController = async (ctx) => {
  const { threadid } = AnswerInviteSchema.parse(ctx.request.body);
  const user: User = ctx.authUser;

  const invite = await invitationTo(user.userid, threadid);
  const now = getCurrentDateTime();
  const outpost = await findInviteOutpost(postgres.em, invite.baseid);

  if (inviteState(invite, outpost, now) !== InviteState.REQUESTED) throw inviteClosedErr();

  invite.migratestate = InviteState.REJECTED;
  postgres.em.persist(invite);
  await postgres.em.flush();

  const [x, y] = invite.coords ?? [];
  if (Number.isInteger(x) && Number.isInteger(y)) {
    await writeOutpostNotice(postgres.em, {
      ownerId: invite.userid,
      byUserId: user.userid,
      type: INVITE_DECLINED,
      text: inviteNoticeText(user.username, { x: x!, y: y! }, false),
      cell: { x: x!, y: y! },
      baseid: invite.baseid!,
      now,
    });
  }

  ctx.status = Status.OK;
  ctx.body = { error: 0 };
};
