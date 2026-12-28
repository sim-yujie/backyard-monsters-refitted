import type { EntityManager } from "@mikro-orm/core";
import { takeoverPercent } from "../../../services/alliance/allianceBonuses.js";
import type { KoaController } from "../../../utils/KoaController.js";
import { User } from "../../../database/models/user.model.js";
import { Save } from "../../../database/models/save.model.js";
import { postgres } from "../../../server.js";
import { invalidateWorldsCache } from "../../../services/maproom/knownWorlds.js";
import { invalidateSight } from "../../../services/maproom/sight/sightService.js";
import { WorldMapCell } from "../../../database/models/worldmapcell.model.js";
import { Status } from "../../../enums/StatusCodes.js";
import { BaseType } from "../../../enums/Base.js";
import { MapRoomCell, MapRoomVersion } from "../../../enums/MapRoom.js";
import {
  Operation,
  RESOURCE_KEYS,
  updateResources,
} from "../../../services/base/updateResources.js";
import { buildingsNow } from "../../../services/yard/yardNow.js";
import { getCurrentDateTime } from "../../../utils/getCurrentDateTime.js";
import { validateRange } from "../../../services/maproom/v2/validateRange.js";
import {
  OUTPOST_TAKEN,
  takenNoticeText,
  writeOutpostNotice,
} from "../../../services/maproom/v2/outpostNotices.js";
import { TakeoverCellSchema } from "../../../schemas/TakeoverCellSchema.js";
import { shinyLockedErr, takeoverRefusedErr } from "../../../errors/errors.js";
import { isShinyLocked } from "../../../services/user/shinyLock.js";
import { voidOutpostInvites } from "../../../services/mail/inviteRules.js";
import { quoteTakeover } from "../../../services/maproom/v2/takeoverCost.js";
import { takeoverRefusal } from "../../../services/maproom/v2/takeoverRules.js";
import { withoutYardage } from "../../../services/maproom/v2/campPlot.js";
import { atMostOffered, holdsTakeoverGrant } from "../../../services/maproom/v2/takeoverGrant.js";
import { endTakeoverGrant, readTakeoverGrant } from "../../../services/maproom/v2/takeoverGrantStore.js";
import { settleLockedOutpost } from "../../yard/yardAction.js";
import { tellFinished } from "../../../services/notifications/notifications.js";
import { lockToSettle } from "../../../services/base/lockYards.js";
import { isAttackActive } from "../../../services/base/isAttackActive.js";
import { readAttackSession } from "../../../services/base/attackSessionStore.js";
import { recordAchievements, unseenAchievements } from "../../../services/achievements/record.js";
import type { AchievementEvents } from "../../../services/achievements/evaluate.js";
import { claimWelcome, onMapRoom2, readWelcome, welcomeReady } from "../../../services/events/mr2Welcome.js";
import { countAfterCommit, noteTakeover } from "../../../services/alliance/allianceProgress.js";
import { countTakeover, takeoverPoints } from "../../../services/events/takeoverEvents.js";
import { calculateTribeLevel } from "../../../services/maproom/v2/calculateTribeLevel.js";
import { outpostValue } from "../../../services/maproom/v2/outpostValue.js";
import { Tribes } from "../../../enums/Tribes.js";

/**
 * Locks the taker's main yard, the cell's save and its owner's main yard in `basesaveid` order, the
 * order an attack landing locks its rows in (`attackLanding.ts`). Locked taker, cell, owner, a
 * takeover and a landing on the same outpost (or two takeovers between two players) each held one
 * row the other wanted: Postgres deadlocks (live, 9 and 10 Dec 2026). The owner's main yard is
 * found from the cell as read before the lock; {@link takeoverCell} checks it under the lock.
 *
 * @returns Each locked row by `basesaveid` (absent: gone), the second they were all held at, and the owner's main yard's id, if any.
 */
const lockTakeoverRows = async (em: EntityManager, takerId: number, cellSave: Save) => {
  const ownerMain = cellSave.userid
    ? ((await em.findOne(Save, { userid: cellSave.userid, type: BaseType.MAIN }, { fields: ["basesaveid"] }))?.basesaveid ?? null)
    : null;
  const { locked, now } = await lockToSettle(em, [takerId, cellSave.basesaveid, ownerMain]);
  return { locked, now, ownerUserid: cellSave.userid, ownerMain };
};

/**
 * Controller to handle the takeover of a cell on the world map via shiny or resources.
 *
 * Retrieve the cell that is being taken over, by querying it with the baseid from the client.
 * To transfer ownership, update properties on the user, user's save, the cell and the associated cell save.
 * The previous owner's outposts are updated to reflect the takeover.
 *
 * Who may take what over is Flash's test, which the server used to leave to the
 * client (issue #182): `takeoverRules.ts` refuses a main yard, the taker's own
 * yard, a yard that is not destroyed (a wild camp past its 12-hour regeneration
 * counts as rebuilt), one under damage protection, locked or under attack, and
 * a taker at the outpost cap. A player outpost is taken only by the attacker
 * holding its one-time grant (`takeoverGrant.ts`, the owner's rule), which the
 * takeover consumes. The checks and every write run in one transaction
 * with the taker's main yard, the target and the previous owner's main yard
 * locked, so two takers cannot both pay for the same cell.
 *
 * The takeover counts towards the taker's achievements in the same
 * transaction, and the answer carries `achievements`, the paid unlocks not
 * yet shown (issue #204).
 *
 * While an event that counts takeovers is on (Monster Madness,
 * `services/events/takeoverEvents.ts`), the outpost's points are added after
 * the transaction, priced from the outpost as it was before, and the answer
 * carries `eventPoints`, what each such event counted.
 *
 * @param {Context} ctx - The Koa context object.
 * @throws Will throw an error if the base or base type is invalid.
 */
export const takeoverCell: KoaController = async (ctx) => {
  // `resources` is still accepted by the schema for wire compatibility, but the client's
  // figure is no longer trusted - the cost is recomputed below.
  const { baseid, shiny } = TakeoverCellSchema.parse(ctx.request.body);

  const currentUser: User = ctx.authUser;

  // The posted `shiny` only says which of PopupTakeover's two buttons was pressed.
  const useShiny = (shiny ?? 0) > 0;

  if (useShiny && isShinyLocked(currentUser)) throw shinyLockedErr();

  await postgres.em.populate(currentUser, ["save"]);

  const userSave = currentUser.save!;

  const cell = await postgres.em.findOne(
    WorldMapCell,
    { baseid, world: userSave.worldid, map_version: MapRoomVersion.V2 },
    { populate: ["save", "world"] }
  );

  if (!cell || !cell.save) throw takeoverRefusedErr("notFound");

  await validateRange(currentUser, MapRoomVersion.V2, { attackCell: cell });

  // "New to Map Room 2" (`services/events/mr2Welcome.ts`), read before the
  // transaction: a failed read only means no discount, never a failed takeover.
  // The transaction claims it again, atomically, before charging the cheap price.
  const wildCamp = cell.base_type === MapRoomCell.WM;
  const readAt = getCurrentDateTime();
  const welcomeOpen =
    wildCamp && welcomeReady(await readWelcome(postgres.em, currentUser.userid, onMapRoom2(userSave), readAt), "takeover", readAt);

  const result = await countAfterCommit(() => postgres.em.transactional(async (em) => {
    const rows = await lockTakeoverRows(em, userSave.basesaveid, cell.save!);
    const taker = rows.locked.get(userSave.basesaveid) ?? null;
    const cellSave = rows.locked.get(cell.save!.basesaveid) ?? null;

    // Changed hands between the read and the lock: the owner to pay is not among the locked rows. The next try is.
    if (!taker || !cellSave || cellSave.userid !== rows.ownerUserid) throw takeoverRefusedErr("notFound");

    const { now } = rows;
    const underAttack =
      isAttackActive(cellSave) || (await readAttackSession(cellSave.basesaveid)) !== null;

    const grant = await readTakeoverGrant(cellSave.basesaveid);

    const refusal = takeoverRefusal({
      takerId: currentUser.userid,
      outpostCount: taker.outposts.length,
      now,
      cell,
      save: cellSave,
      underAttack,
      holdsGrant: holdsTakeoverGrant(grant, currentUser.userid, now),
    });

    if (refusal) throw takeoverRefusedErr(refusal);

    // The price used to be whatever the client posted in `resources` / `shiny`, which
    // made every takeover free for anyone willing to edit the request. Recompute the
    // client's own formula here (see takeoverCost.ts for the citations) and charge that
    // instead. Neither client path can produce a zero price - both floor above a
    // million - so a request that omits both fields is charged the resource cost rather
    // than taking the cell for nothing.
    // The client branches on the cell payload's `b` field, which is base_type, so match it.
    //
    // A wild camp paid for in resources while the player's "New to Map Room 2"
    // takeover is ready today gets the cheap price and uses that day's takeover.
    // Paying Shiny is the usual price, so it leaves the takeover for later
    // (owner, 11 Nov: "Paying shiny should not count as it is not discounted").
    // The claim is one conditional UPDATE in this transaction, so a refusal
    // below rolls it back and two takeovers cannot both have it.
    const welcome = welcomeOpen && !useShiny && (await claimWelcome(em, currentUser.userid, "takeover", now));

    // Priced with what has finished by now, and never above what the attacker was offered.
    const standing = buildingsNow(cellSave, now);
    const alliancePercent = await takeoverPercent(em, currentUser.userid, wildCamp ? null : cellSave.saveuserid);
    const priced = (buildingdata: Save["buildingdata"]) =>
      quoteTakeover({ cell, isWildMonster: wildCamp, buildingdata, takerHomebase: taker.homebase, welcome, alliancePercent });

    // A chance made before the server kept the offer with it: they were shown the price of the row as stored.
    const offered = grant && !grant.offered ? { ...grant, offered: priced(cellSave.buildingdata) } : grant;
    const { resources: cost, shiny: shinyCost } = wildCamp ? priced(standing) : atMostOffered(priced(standing), offered);

    if (useShiny) {
      if (taker.credits < shinyCost) throw takeoverRefusedErr("notEnoughShiny");

      taker.credits = taker.credits - shinyCost;
    } else {
      const ownedResources = taker.resources ?? {};

      if (RESOURCE_KEYS.some((key) => Number(ownedResources[key] ?? 0) < cost))
        throw takeoverRefusedErr("notEnoughResources");

      taker.resources = updateResources(
        { r1: cost, r2: cost, r3: cost, r4: cost },
        ownedResources,
        Operation.SUBTRACT
      );
    }

    // What the outpost scores in a takeover event, read before it changes
    // hands: a wild camp by its level, as it is priced; an outpost by the
    // empire value of the buildings it has now.
    const points = takeoverPoints({
      tribe: wildCamp,
      level: wildCamp ? calculateTribeLevel(cell.x, cell.y, Tribes[(cell.x + cell.y) % Tribes.length]!) : 0,
      empireValue: wildCamp ? 0 : outpostValue(standing),
    });

    // Clean up previous owner's save if the cell was player-owned
    const previousOwner = rows.ownerMain === null ? null : (rows.locked.get(rows.ownerMain) ?? null);

    // Achievements (issue #204, `docs/design/achievements.md` §7.2): a wild
    // camp counts towards "Camp Crusher", a player's outpost "Empire Builder".
    const events: AchievementEvents =
      cellSave.type === BaseType.TRIBE ? { wmoutpost: 1 } : previousOwner ? { playeroutpost: 1 } : {};

    // The points of a finished job go to whoever owned the yard at the second it ended (owner, 28 Dec
    // 2026): what ended by now is the old owner's, what still runs will be the new owner's.
    const finished =
      previousOwner && cellSave.type === BaseType.OUTPOST
        ? await settleLockedOutpost(em, previousOwner, cellSave, now)
        : [];

    if (previousOwner) {
      previousOwner.outposts = previousOwner.outposts.filter(
        ([x, y, id]) => !(x === cell.x && y === cell.y && String(id) === String(baseid))
      );

      if (previousOwner.buildingresources)
        delete previousOwner.buildingresources[`b${baseid}`];

      // Its previous owner's invitation to move onto it (#205) is void.
      await voidOutpostInvites(em, baseid);

      em.persist(previousOwner);

      // The previous owner is told who took it (outposts WP8, #187), in the
      // same transaction as the takeover.
      await writeOutpostNotice(em, {
        ownerId: previousOwner.userid,
        byUserId: currentUser.userid,
        type: OUTPOST_TAKEN,
        text: takenNoticeText(currentUser.username, cell),
        cell,
        baseid,
        now,
      });
    }

    const twelveHours = 12 * 60 * 60;

    // Transfer ownership of the save
    cellSave.saveuserid = currentUser.userid;
    cellSave.userid = taker.userid;
    cellSave.homebaseid = taker.homebaseid;
    cellSave.mapversion = MapRoomVersion.V2;
    cellSave.name = taker.name;
    cellSave.worldid = taker.worldid;
    cellSave.createtime = now;
    cellSave.protected = now + twelveHours;
    cellSave.attacks = [];
    cellSave.resources = {};
    cellSave.tutorialstage = 205;
    cellSave.monsters = {};
    // The main points the outpost paid its old owner stay theirs (patch 8.1):
    // the new owner's board counts everything that stands on it.
    cellSave.mainpointsearned = 0;

    cellSave.takeoverDate = new Date();
    // Traps that went off before are not the new owner's to arm (bug 125).
    cellSave.firedtraps = [];

    if (cellSave.type === BaseType.TRIBE) {
      cellSave.type = BaseType.OUTPOST;
      cellSave.buildingdata = {};
      // A camp saved by the tribe yard editor carries its large plot as
      // yardage (`campPlot.ts`); the outpost starts on its own, like any other.
      cellSave.storedata = withoutYardage(cellSave.storedata);
      cellSave.wmid = 0;
    }

    // Update cell
    cell.uid = currentUser.userid;
    cell.base_type = MapRoomCell.OUTPOST;

    // Evaluated on the taker's locked main row before the outpost joins their
    // list, so a first-ever evaluation's backfill (§8) does not take this
    // takeover for an outpost they already had: it is a live unlock.
    // Landlord (#392) reads the outposts held, this one included.
    await recordAchievements(em, taker, now, { ...events, outposts: (taker.outposts?.length ?? 0) + 1 });

    // Update user
    taker.outposts.push([cell.x, cell.y, baseid]);

    const originCell = cell.x === 0 && cell.y === 0;
    if (originCell) cell.world.name = `${currentUser.username} Server`;

    em.persist([cellSave, cell, taker]);
    await em.flush();
    if (previousOwner) await tellFinished(em, previousOwner.userid, String(baseid), finished);

    return { grant, originCell, achievements: unseenAchievements(taker), previousOwnerId: previousOwner?.userid, points, now };
  }));

  const { grant, originCell: isOriginCell, achievements, previousOwnerId, points, now } = result;

  // Spent: the chance was one takeover.
  if (grant) await endTakeoverGrant(grant);

  // Takeover events (Monster Madness): after the commit, never failing the takeover.
  const eventPoints = await countTakeover(postgres.em, currentUser.userid, userSave, String(baseid), points, now);

  if (isOriginCell) await invalidateWorldsCache();

  // The taker's own sight just grew a base, and the previous owner (a wild
  // monster camp has none) lost one, both outside a flinger's reach rule —
  // and, since `outposts` is what changed, each one's alliance union too
  // (issue #329, `docs/design/fog-of-war.md` §9).
  await Promise.all(
    [
      // A cell changed hands; no Flinger moved: the union reads only the yard new to the taker.
      invalidateSight(currentUser, "bases"),
      ...(previousOwnerId !== undefined ? [invalidateSight(previousOwnerId, "bases")] : []),
    ],
  );

  // The "Take over outposts" weekly goal (design v5 §16): not from an alliance mate.
  await noteTakeover(postgres.em, currentUser.userid, previousOwnerId);

  ctx.status = Status.OK;
  // The paid unlocks not yet shown, as yard answers carry them (§9.3).
  ctx.body = {
    error: 0,
    ...(achievements.length > 0 && { achievements }),
    ...(eventPoints.length > 0 && { eventPoints }),
  };
};
