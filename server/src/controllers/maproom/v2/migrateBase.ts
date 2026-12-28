import type { KoaController } from "../../../utils/KoaController.js";
import { User } from "../../../database/models/user.model.js";
import { postgres } from "../../../server.js";
import { WorldMapCell } from "../../../database/models/worldmapcell.model.js";
import { Status } from "../../../enums/StatusCodes.js";
import { BaseType } from "../../../enums/Base.js";
import { getCurrentDateTime } from "../../../utils/getCurrentDateTime.js";
import { joinOrCreateWorld } from "../../../services/maproom/v2/joinOrCreateWorld.js";
import { leaveWorld } from "../../../services/maproom/v2/leaveWorld.js";
import { invalidateSight } from "../../../services/maproom/sight/sightService.js";
import { MapRoomCell, MapRoomVersion } from "../../../enums/MapRoom.js";
import { movePriceChangedErr, moveStorageErr, relocateRefusedErr } from "../../../errors/errors.js";
import { MigrateBaseSchema } from "../../../schemas/MigrateBaseSchema.js";
import { storageCap } from "../../../services/base/economy/resourceBudget.js";
import { OWN_MOVE_PRICE, storageTooSmall, type MovePayment } from "../../../game-rules/maproom/movePrice.js";
import { isShinyLocked } from "../../../services/user/shinyLock.js";
import { yardUnderAttack } from "../../../services/base/yardUnderAttack.js";
import { voidOutpostInvites } from "../../../services/mail/inviteRules.js";
import { readTakeoverGrant } from "../../../services/maproom/v2/takeoverGrantStore.js";
import {
  RELOCATE_COOLDOWN,
  chargeMove,
  costsMoreThanShown,
  freeMoveEnds,
  mainYardHealth,
  randomRelocateRefusal,
  relocateTargetRefusal,
} from "../../../services/maproom/v2/relocateRules.js";
import { countAfterCommit } from "../../../services/alliance/allianceProgress.js";
import { lockToSettle } from "../../../services/base/lockYards.js";
import { tellFinished } from "../../../services/notifications/notifications.js";
import { outpostJobs } from "../../../services/yard/finishedOnOutposts.js";
import { catchUpLockedYard, settleLockedOutpost } from "../../yard/yardAction.js";

/**
 * Handles user base migration.
 *
 * `type=random` is the Flash "your empire was overrun" move (`PopupLostMainBase.as`):
 * the player leaves their world and is placed in a new one, free of charge. It
 * follows Flash's gate for that popup (`randomRelocateRefusal`, the owner's
 * answer D): no alliance, no outposts, and the main yard, caught up to now as
 * a load would, below 10% of its health. Only a Map Room 2 player may take it.
 *
 * `type=outpost` moves the main yard onto one of the player's own Map Room 2
 * outposts (`PopupRelocateMe.as`), destroying the outpost. The server checks
 * the outpost is the caller's, in the caller's world, and that neither it nor
 * the main yard is under attack (WP7), then charges its own flat price
 * (`game-rules/maproom/movePrice.ts`) on the locked main yard row. A positive
 * `shiny` only says the Shiny button was pressed, and the posted `price` is
 * only what the player was shown: when the move costs more by now it is
 * refused with the new price (`movePriceChangedErr`) and nothing is charged.
 * Pages left open are charged today's price: one from Beta 13 to patch 13.7
 * names a higher one, and one from before names none. The outposts' income is paid up to now first, so the player
 * can spend what the map shows them.
 *
 * A player with a free move (patch 13.1, `Save.freemoveuntil`) pays nothing
 * and does not wait for the cooldown, whatever price their page showed; every
 * other check holds. The move uses it up and starts the cooldown as usual.
 *
 * Every write lands in one
 * transaction, under locks on the main yard row and then the outpost's, so a
 * second copy of the request waits and then meets the cooldown the first one
 * set.
 *
 * Flash's `RelocateSuccess` drops `GLOBAL._mapOutpost[0]` from its own list
 * whichever outpost was used (`PopupRelocateMe.as:134`). That is the client's
 * bookkeeping and is not copied: the server removes exactly the outpost named
 * by `baseid` from `Save.outposts`, and the client's list is rebuilt from the
 * server on the next load.
 *
 * @param {Object} ctx - The Koa context object
 * @returns {Promise<void>} A promise that resolves once the base migration is complete.
 */

export const migrateBase: KoaController = async (ctx) => {
  const { baseid, shiny, type, price: shown } = MigrateBaseSchema.parse(ctx.request.body);

  const currentUser: User = ctx.authUser;

  await postgres.em.populate(currentUser, ["save"]);

  const userSave = currentUser.save!;
  const currentTime = getCurrentDateTime();

  // Within the cooldown only a free move onto an own outpost goes on, to be checked again under the lock.
  const mayBeFree = type !== BaseType.RANDOM && freeMoveEnds(userSave.freemoveuntil, currentTime) !== null;

  if (!mayBeFree && userSave.cantmovetill && userSave.cantmovetill > currentTime) {
    ctx.status = Status.OK;
    ctx.body = {
      error: 0,
      cantMoveTill: userSave.cantmovetill,
      currenttime: currentTime,
    };
    return;
  }

  // User is relocating due to their empire being overrun.
  if (type === BaseType.RANDOM) {
    // Repairs that finished while the player was away count, as on their load.
    const { save: mainYard } = await catchUpLockedYard(postgres.em, userSave);

    const refusal = randomRelocateRefusal({
      mapVersion: mainYard.mapversion,
      allianceId: currentUser.alliance_id,
      outpostCount: mainYard.outposts.length,
      health: mainYardHealth(mainYard),
      underAttack: await yardUnderAttack(mainYard),
    });

    if (refusal) throw relocateRefusedErr(refusal);

    await leaveWorld(currentUser, userSave);
    // Invalidates the caller's sight itself (a new world, a new home cell —
    // issue #329, #330 WP1).
    await joinOrCreateWorld(currentUser, userSave, postgres.em, true);

    ctx.status = Status.OK;
    ctx.body = { error: 0 };
    return;
  }

  const payment: MovePayment = (shiny ?? 0) > 0 ? "shiny" : "resources";

  await catchUpLockedYard(postgres.em, userSave);

  const outcome = await countAfterCommit(() => postgres.em.transactional(async (em) => {
    // Every cell with this base id, preferring the caller's world, so a base id
    // from another world is refused as such rather than as missing.
    const candidates = await em.find(WorldMapCell, { baseid }, { populate: ["save"] });
    const outpostCell =
      candidates.find((cell) => cell.world.uuid === userSave.worldid) ?? candidates[0] ?? null;
    const outpostSave = outpostCell?.save ?? null;

    // Both yards, in the one order (`lockYards.ts`): an outpost can be older than its owner's main yard.
    const { locked, now } = await lockToSettle(em, [userSave.basesaveid, outpostSave?.basesaveid ?? null]);
    const save = locked.get(userSave.basesaveid) ?? null;

    if (!save || save.type !== BaseType.MAIN || save.userid !== currentUser.userid || !save.worldid)
      throw relocateRefusedErr("noHomeCell");

    const free = freeMoveEnds(save.freemoveuntil, now) !== null;

    if (!free && save.cantmovetill && save.cantmovetill > now)
      return { cantMoveTill: save.cantmovetill, currenttime: now };

    const homeCell = await em.findOne(WorldMapCell, {
      baseid: save.baseid,
      uid: currentUser.userid,
      world: save.worldid,
      map_version: MapRoomVersion.V2,
      base_type: MapRoomCell.HOMECELL,
    });

    if (!homeCell) throw relocateRefusedErr("noHomeCell");

    const lockedOutpost = outpostSave ? (locked.get(outpostSave.basesaveid) ?? null) : null;

    // Either yard under attack: the attack's save would land on a yard that has
    // moved or no longer exists.
    const underAttack =
      (await yardUnderAttack(save)) || (lockedOutpost !== null && (await yardUnderAttack(lockedOutpost)));
    // The destroyer's 10-minute takeover chance on it still runs (desk card pvp-war1).
    const grant = lockedOutpost ? await readTakeoverGrant(lockedOutpost.basesaveid) : null;
    // Their own, already used, is no one's chance.
    const takeoverOpen = grant !== null && grant.attackerid !== currentUser.userid && grant.expiresAt > now;

    const refusal = relocateTargetRefusal({
      userid: currentUser.userid,
      worldid: save.worldid,
      outposts: save.outposts,
      cell: outpostCell && {
        uid: outpostCell.uid,
        base_type: outpostCell.base_type,
        map_version: outpostCell.map_version,
        worldid: outpostCell.world.uuid,
      },
      save: outpostSave,
      underAttack,
      takeoverOpen,
    });

    if (refusal || !outpostCell || !outpostSave) throw relocateRefusedErr(refusal ?? "notFound");

    if (free) {
      save.freemoveuntil = null;
    } else {
      const price = OWN_MOVE_PRICE[payment];

      if (costsMoreThanShown(price, shown)) throw movePriceChangedErr(price, payment);

      if (payment === "shiny" && isShinyLocked(currentUser)) throw relocateRefusedErr("shinyLocked");

      const charge = chargeMove(save, payment, price);

      if (!charge.ok) {
        const storage = storageCap(save);
        throw charge.reason === "notEnoughResources" && storageTooSmall(save.resources, price, storage)
          ? moveStorageErr(price, storage)
          : relocateRefusedErr(charge.reason);
      }

      save.credits = charge.credits;
      save.resources = charge.resources;
    }

    // What finished on the outpost is paid before it goes (owner, 28 Dec 2026): it is the mover's.
    const finished = lockedOutpost ? await settleLockedOutpost(em, save, lockedOutpost, now) : [];

    const [outpostX, outpostY] = [outpostCell.x, outpostCell.y];

    // The home cell takes the outpost's place; its old spot is left to the wild monsters.
    homeCell.x = outpostX;
    homeCell.y = outpostY;
    homeCell.terrainHeight = outpostCell.terrainHeight;

    save.homebase = [outpostX.toString(), outpostY.toString()];
    save.cantmovetill = now + RELOCATE_COOLDOWN;

    // Exactly the outpost used, whatever Flash drops from its own list (see above).
    save.outposts = save.outposts.filter(([, , id]) => String(id) !== String(outpostSave.baseid));

    if (save.buildingresources) delete save.buildingresources[`b${outpostSave.baseid}`];

    // An invitation to move onto this outpost (#205) is void with it.
    await voidOutpostInvites(em, outpostSave.baseid);

    em.persist([homeCell, save]);
    em.remove([outpostSave, outpostCell]);
    await em.flush();
    await tellFinished(em, currentUser.userid, null, outpostJobs(String(outpostSave.baseid), finished));

    return { coords: [outpostX, outpostY] };
  }));

  // The main yard just moved onto the outpost's cell, and the outpost it
  // used is gone: both change the caller's own sight (issue #329, #330 WP1).
  // A no-op on the cooldown-rejection branch above, which returns before
  // anything moves.
  if (!("cantMoveTill" in outcome)) await invalidateSight(currentUser);

  ctx.status = Status.OK;
  ctx.body = { error: 0, ...outcome };
};
