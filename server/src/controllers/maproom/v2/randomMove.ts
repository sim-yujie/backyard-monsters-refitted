import type { EntityManager } from "@mikro-orm/core";
import type { KoaController } from "../../../utils/KoaController.js";
import { User } from "../../../database/models/user.model.js";
import { Save } from "../../../database/models/save.model.js";
import { World } from "../../../database/models/world.model.js";
import { WorldMapCell } from "../../../database/models/worldmapcell.model.js";
import { postgres } from "../../../server.js";
import { Status } from "../../../enums/StatusCodes.js";
import { BaseType } from "../../../enums/Base.js";
import { MapRoomCell, MapRoomVersion } from "../../../enums/MapRoom.js";
import { randomMoveRefusedErr } from "../../../errors/errors.js";
import { yardUnderAttack, yardsUnderAttack } from "../../../services/base/yardUnderAttack.js";
import { tellFinished } from "../../../services/notifications/notifications.js";
import { outpostJobs } from "../../../services/yard/finishedOnOutposts.js";
import { countAfterCommit } from "../../../services/alliance/allianceProgress.js";
import { lockManyYards } from "../../../services/base/lockYards.js";
import { isPlayerAttacking } from "../../../services/base/playerAttacking.js";
import { voidInvitesFrom } from "../../../services/mail/inviteRules.js";
import { findFreeCell } from "../../../services/maproom/v2/findFreeCell.js";
import { invalidateWorldsCache } from "../../../services/maproom/knownWorlds.js";
import { invalidateSight } from "../../../services/maproom/sight/sightService.js";
import { markCellRows, type CellRowLike } from "../../../services/maproom/live/liveMarks.js";
import {
  randomMoveAvailableAt,
  randomMoveRefusal,
} from "../../../services/maproom/v2/randomMoveRules.js";
import { catchUpLockedYard, settleOutposts } from "../../yard/yardAction.js";

/** How often a move is started over because something changed before it had its locks. */
const TRIES = 5;

/** A free land cell in the yard's world, or null when there is no world or none was found. */
const freeCellNear = async (save: Save) => {
  const world = save.worldid ? await postgres.em.findOne(World, { uuid: save.worldid }) : null;
  if (!world) return null;
  return findFreeCell(world, postgres.em).catch(() => null);
};

/**
 * "Move to a random spot" (`POST /worldmapv2/randommove`, issue #366): the
 * caller's Map Room 2 main yard moves to a random free land cell in the same
 * world, free, once a week (`randomMoveRules.ts`). The owner's decisions of
 * 2026-10-19; Flash had nothing like it.
 *
 * Every outpost the caller holds is lost with the move: its save and its map
 * cell are deleted, as leaving a world deletes them (`leaveWorld.ts`), so the
 * map draws a fresh wild monster camp there again, generated from the world's
 * seed like any untouched land cell, for anyone to attack and take over. Its
 * buildings and the monsters living on it go with it, and invitations to move
 * onto it are void. Before that, the outposts' income is paid up to now by the
 * main yard's catch-up, as a load would pay it.
 *
 * The home cell row keeps its id and moves (`migrateBase.ts` moves it the same
 * way), so the old spot is free land again. The alliance is untouched.
 *
 * Refused while an attack runs on the main yard or an outpost, whose save
 * would land on a yard that moved or no longer exists, and while the caller
 * is in an attack of their own. Every write lands in one transaction under
 * locks on the main yard row and each outpost's (`lockYards.ts`), so a second copy of the request
 * waits and then meets the cooldown the first one set. What can be looked up
 * before (the outposts, the free cell) is, so the locks are held for the
 * writes; what no longer holds once they are given starts it over.
 *
 * Answers `{ coords, outpostsLost, randommoveat }`.
 */
export const randomMove: KoaController = async (ctx) => {
  const currentUser: User = ctx.authUser;

  await postgres.em.populate(currentUser, ["save"]);

  const userSave = currentUser.save;
  if (!userSave) throw randomMoveRefusedErr("noHomeCell");

  // Builds and repairs that finished while the player was away land, and the
  // outposts' income is paid up to now, while the outposts still stand.
  await catchUpLockedYard(postgres.em, userSave);

  const attacking = await isPlayerAttacking(currentUser.userid);

  // The live map (beta 9): outposts this removes around the ORM, marked once it commits.
  let removed: CellRowLike[] = [];

  const outpostsNow = async (em: EntityManager) =>
    new Set(
      (await em.find(Save, { userid: currentUser.userid, type: BaseType.OUTPOST }, { fields: ["basesaveid"], disableIdentityMap: true }))
        .map((outpost) => outpost.basesaveid)
    );

  const attempt = async () => {
    const held = await outpostsNow(postgres.em);
    const target = await freeCellNear(userSave);
    return countAfterCommit(() => postgres.em.transactional(async (em) => {
      // The main yard and every outpost, in the one order (`lockYards.ts`); read below, under the locks.
      const now = await lockManyYards(em, [userSave.basesaveid, ...held]);

      const save = await em.findOne(Save, { basesaveid: userSave.basesaveid }, { refresh: true });

      if (!save || save.type !== BaseType.MAIN || save.userid !== currentUser.userid)
        throw randomMoveRefusedErr("noHomeCell");

      // One taken or lost while waiting: a lock taken now could be out of the order. With the main yard held none can change.
      const standing = await outpostsNow(em);
      if (standing.size !== held.size || [...standing].some((id) => !held.has(id))) return null;

      const homeCell = save.worldid
        ? await em.findOne(
            WorldMapCell,
            {
              baseid: save.baseid,
              uid: currentUser.userid,
              world: save.worldid,
              map_version: MapRoomVersion.V2,
              base_type: MapRoomCell.HOMECELL,
            },
            { populate: ["world"] }
          )
        : null;

      // Locked above. Only the columns the
      // attack check and the delete read, as plain rows: a player can own 1,000 outposts.
      const outposts = await em.find(
        Save,
        { userid: currentUser.userid, type: BaseType.OUTPOST },
        {
          fields: ["basesaveid", "baseid", "attackid", "attacks"],
          disableIdentityMap: true,
        }
      );

      // Their attack sessions in one Redis round trip.
      const outpostUnderAttack = (await yardsUnderAttack(outposts)).some(Boolean);

      const refusal = randomMoveRefusal({
        mapVersion: save.mapversion,
        hasHomeCell: homeCell !== null,
        randomMoveAt: save.randommoveat,
        now,
        underAttack: await yardUnderAttack(save),
        outpostUnderAttack,
        attacking,
      });

      if (refusal === "coolingDown")
        throw randomMoveRefusedErr(refusal, {
          availableAt: randomMoveAvailableAt(save.randommoveat),
          currenttime: now,
        });
      if (refusal || !homeCell) throw randomMoveRefusedErr(refusal ?? "noHomeCell");

      if (!target) throw randomMoveRefusedErr("noFreeCell");
      if (await em.findOne(WorldMapCell, { world: homeCell.world, x: target.x, y: target.y }, { fields: ["cellid"] })) return null;

      // The outposts go back to the wild monsters (see above).
      const outpostCells = await em.find(WorldMapCell, {
        uid: currentUser.userid,
        world: homeCell.world,
        map_version: MapRoomVersion.V2,
        base_type: MapRoomCell.OUTPOST,
      });
      const outpostsLost = new Set([
        ...outposts.map((outpost) => outpost.baseid),
        ...outpostCells.map((cell) => cell.baseid),
      ]).size;

      // What finished on them since they were last saved is still the player's.
      const finished = await settleOutposts(em, save, outposts.map((outpost) => outpost.basesaveid), now, { leaving: true });

      await voidInvitesFrom(em, currentUser.userid);
      if (outposts.length > 0)
        await em.nativeDelete(Save, { basesaveid: { $in: outposts.map((outpost) => outpost.basesaveid) } });
      if (outpostCells.length > 0)
        await em.nativeDelete(WorldMapCell, { cellid: { $in: outpostCells.map((cell) => cell.cellid) } });
      removed = outpostCells;

      homeCell.x = target.x;
      homeCell.y = target.y;
      homeCell.terrainHeight = target.terrainHeight;

      save.homebase = [target.x.toString(), target.y.toString()];
      save.outposts = [];
      // Only the autobank's clock is kept: the per-outpost entries go with them.
      if (save.buildingresources) {
        for (const key of Object.keys(save.buildingresources)) {
          if (key.startsWith("b")) delete save.buildingresources[key];
        }
      }
      save.randommoveat = now;

      em.persist([homeCell, save]);
      await em.flush();
      // In one notice for them all, each job with the place it was on: the outposts are gone.
      await tellFinished(em, currentUser.userid, null, finished.flatMap(({ baseid, completed }) => outpostJobs(baseid, completed)));

      return { coords: [target.x, target.y], outpostsLost, randommoveat: now };
    }));
  };

  let outcome = await attempt();
  for (let tries = 1; !outcome && tries < TRIES; tries++) outcome = await attempt();
  if (!outcome) throw new Error(`Random move of ${currentUser.userid}: their outposts or the cell changed ${TRIES} times`);
  markCellRows(removed);

  // A new home cell and no outposts: the caller's sight (and their alliance's
  // union) is built from what is gone, as after `joinOrCreateWorld`.
  await invalidateWorldsCache();
  await invalidateSight(currentUser);

  ctx.status = Status.OK;
  ctx.body = { error: 0, ...outcome };
};
