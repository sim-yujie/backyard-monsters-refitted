import type { Context } from "koa";
import type { Loaded } from "@mikro-orm/core";
import type { User } from "../../../../database/models/user.model.js";
import type { WorldMapCell } from "../../../../database/models/worldmapcell.model.js";
import { calculateBaseLevel } from "../../../../services/base/calculateBaseLevel.js";
import { getCurrentDateTime } from "../../../../utils/getCurrentDateTime.js";
import { MapRoomCell } from "../../../../enums/MapRoom.js";
import { isAttackActive } from "../../../../services/base/isAttackActive.js";
import { attackHeldUntil } from "../../../../services/base/attackWindow.js";
import { nextHatchAt } from "../../../../services/yard/nextHatch.js";
import { TAKEOVER_DAMAGE } from "../../../../services/maproom/v2/takeoverRules.js";
import { isHostile } from "../../../../services/maproom/v2/hostiles.js";
import { loadArmyOwner, monstersForMap, type ArmyOwner } from "../../../../services/yard/armies.js";

export type UserCellFields =
  | "*"
  | "save.locked"
  | "save.protected"
  | "save.damage"
  | "save.empirevalue"
  | "save.flinger"
  | "save.catapult"
  | "save.resources"
  | "save.monsters"
  | "save.basesaveid"
  | "save.attackid"
  | "save.attacks"
  | "save.starterkit"
  | "save.thlevel";

export type UserCellOwner = Loaded<User, "save", "userid" | "username" | "pic_square" | "alliance_id" | "save.points" | "save.basevalue">;

/**
 * `f`: an own cell's Flinger level as of now (`flingerLevelsNow`, which
 * `getArea` reads for every own cell in view), the level the server's range
 * check uses. The stored column lags until the yard is next written: an
 * outpost's Flinger finished building while nobody opened it read 0 here,
 * so the map called a camp out of range that the server let the player
 * attack (Repeat attack, 15 Nov 2026). The column stands in when the level
 * was not looked up.
 */
const flingerNow = (flingers: unknown, baseid: string, stored: number | undefined): number | undefined => {
  const level = flingers instanceof Map ? flingers.get(baseid) : undefined;
  return typeof level === "number" ? level : stored;
};

/** `wf`: when the own outpost's busy worker is free again, when that is known. */
const workerFinish = (busy: unknown, saveId: number): { wf: number } | undefined => {
  const finishAt = busy instanceof Map ? busy.get(saveId) : undefined;
  return typeof finishAt === "number" ? { wf: finishAt } : undefined;
};

type Cell = Loaded<WorldMapCell, "save", UserCellFields>;

/**
 * Handles the user's homecell & outpost data on the world map.
 *
 * Retrives the current user's homecell details if the cell belongs to them.
 * Otherwise, retrieves the homecell details of all other users on the world map.
 * Data for a homeCell comes from both the world map cell and the user's save data.
 *
 * @param {Context} ctx - The Koa context object.
 * @param {Cell} cell - The world map cell, with the save fields this handler reads.
 * @param {Map<number, UserCellOwner>} cellOwners - Pre-loaded map of user IDs to cell owners.
 */
export const userCell = async (ctx: Context, cell: Cell, cellOwners: Map<number, UserCellOwner>) => {
  const currentUser: User = ctx.authUser;
  const { online: onlineNow, truces, pendingInvites, idleWorkers, busyWorkers, attackers, friends, pinnedFriends, attacked, photos, flingers } =
    ctx.state;

  const mine = currentUser.userid === cell.uid;
  const cellOwner = mine ? currentUser : cellOwners.get(cell.uid);

  const cellSave = cell.save;
  if (!cellSave || !cellOwner?.save) return;

  const currentTime = getCurrentDateTime();

  const homeCell = cell.base_type === MapRoomCell.HOMECELL;
  const outpostCell = cell.base_type === MapRoomCell.OUTPOST;
    
  // The online rule of #271, read for every owner by `getArea` (#275).
  const online = homeCell && onlineNow.has(cell.uid);
  const isUnderAttack = homeCell && isAttackActive(cellSave);
  // The live map (beta 9): while anyone attacks a yard or outpost, when that attack's window
  // closes (`atk`), so the open panel can say "Under attack" and the map can drop it on time
  // without asking again. Only ever on a cell the viewer can see (`getArea` builds no others).
  const attackEnd = isAttackActive(cellSave) ? attackHeldUntil(cellSave.attacks.at(-1)!) : undefined;

  let locked = cellSave.locked;
  if (online || isUnderAttack) locked = 1;
  if (mine) locked = 0;

  const points = cellOwner.save.points;
  const basevalue = cellOwner.save.basevalue;
  const baseLevel = calculateBaseLevel(points, basevalue);

  const isProtected = cellSave.protected > 0 && cellSave.protected > currentTime;

  // The real damage until the owner repairs (`catchUpDamage.ts`), not 0 once
  // damage protection ends: the owner's rule (issue #182 B). The takeover rules
  // read the same stored figure.
  const damage = cellSave.damage;

  const truceExpiry = mine ? undefined : truces.get(cellOwner.userid)?.expires_at;

  // The army as it is now (docs/design/yard-buildings.md §2.3): the stored
  // blob caught up in memory, so the roster the map offers for an attack
  // equals what the next write stores. The owner's academy and buffs are read
  // once per request.
  const monsters = mine ? await ownMonsters(ctx, cellSave, currentUser, currentTime) : undefined;

  return {
    uid: cellOwner.userid,
    b: cell.base_type,
    // The thread of an invitation to move still waiting on this, one of the
    // viewer's own outposts (#205; Flash's `_invitePendingID`), else 0.
    pi: (mine && !homeCell && (pendingInvites as Map<string, number> | undefined)?.get(cell.baseid)) || 0,
    // The viewer's own outpost with its one worker free (#338; Flash's idle
    // `mcWorker`). Absent elsewhere: nobody else sees whether a worker is busy.
    ...(mine && outpostCell && (idleWorkers as Set<number> | undefined)?.has(cellSave.basesaveid) && { wi: 1 }),
    // ... or with it building, upgrading or fortifying (Modern's construction badge).
    ...(mine && outpostCell && (busyWorkers as Map<number, number | null> | undefined)?.has(cellSave.basesaveid) && { wb: 1 }),
    // ... and when that job ends (Unix seconds), so the map takes the badge down then
    // without the yard being opened (owner, 12 Nov 2026). Absent while it is paused.
    ...(mine && outpostCell && workerFinish(busyWorkers, cellSave.basesaveid)),
    bid: cell.baseid,
    aid: cellOwner.alliance_id,
    i: cell.terrainHeight,
    v: cellSave.empirevalue,
    mine: mine ? 1 : 0,
    // Flinger and Catapult levels on the viewer's own cells only (owner
    // decision 2026-10-22): Flash showed anyone's, but someone else's yard
    // keeps its levels hidden on the map as it does in the yard view.
    // The Flinger as of now, as the range check reads it (`flingerNow`).
    ...(mine && { f: flingerNow(flingers, cell.baseid, cellSave.flinger), c: cellSave.catapult }),
    t: truceExpiry,
    // 1 on a base whose owner has ever attacked the viewer: the map's red plate.
    ...(!mine && (attackers as Set<number> | undefined)?.has(cellOwner.userid) && { ak: 1 }),
    n: cellOwner.username,
    fr: !mine && (friends as Set<number> | undefined)?.has(cellOwner.userid) ? 1 : 0,
    // 1 on a friend the viewer pinned to the top of their list (beta 7): the stronger friend marker.
    ...(!mine && (pinnedFriends as Set<number> | undefined)?.has(cellOwner.userid) && { fp: 1 }),
    // 1 on a HOSTILE player's yard or outpost (owner, 8 Nov 2026): an attack between them and the
    // viewer, either way, ever, and no truce running (`hostiles.ts`). The map's red border.
    ...(!mine &&
      isHostile(!!(attacked as Set<number> | undefined)?.has(cellOwner.userid), truces.get(cellOwner.userid), currentTime) && {
        ho: 1,
      }),
    p: isProtected ? 1 : 0,
    ...(attackEnd !== undefined && { atk: attackEnd }),
    // When damage protection ends, unix seconds (#187): Flash sent only `p`,
    // and the map could only say "protected" with no end. Sent while it runs.
    ...(isProtected && { pe: cellSave.protected }),
    // Only the owner's own cells carry live resources and monsters. Every client read of
    // `r`/`m` is gated on the cell being the viewer's own - the 1 Hz production sim bails
    // at `if (!this._mine) return true` (MapRoomCell.as:706), the attack monster roll-up
    // checks `mapRoomCell._mine` (PopupAttackA.as:218), the spend path checks
    // `attackerCell.mine` (BASE.as:2989), and the garrison popups are own-yard only
    // (PopupInfoMine.as:361, PopupMonstersA.as:72). Omitting them makes MapRoomCell.Setup
    // fall back to its zeroed defaults (MapRoomCell.as:375-395, :410-420).
    ...(mine && { r: cellSave.resources, m: monsters || {} }),
    // The live map (beta 9): when the next monster hatches here; the owner's map asks again then.
    ...(mine && nextHatchField(monsters, currentTime)),
    l: baseLevel,
    d: damage >= TAKEOVER_DAMAGE ? 1 : 0,
    lo: locked,
    dm: damage,
    pic_square: cellOwner.pic_square,
    // The owner's uploaded photo others may see, its upload number (`services/profile/visiblePhoto.ts`);
    // null shows the critter. Read once for the whole area by `getArea`.
    photo: (photos as Map<number, number> | undefined)?.get(cellOwner.userid) ?? null,
    // An outpost's Starter Kit (issue #334): everyone's tower reads bronze,
    // silver or gold by it, including a viewer who does not own it, so this
    // is not gated on `mine` the way `r`/`m` are.
    ...(outpostCell && { kit: cellSave.starterkit || 0 }),
    // A home cell's Town Hall level, from the stored column (never the blob),
    // so the map draws that level's hall. 0 = not known: the client falls back.
    ...(homeCell && { th: cellSave.thlevel || 0 }),
  };
};

/** `m` for one of the viewer's own cells, caught up; the stored blob if the row cannot be read. */
const ownMonsters = async (
  ctx: Context,
  cellSave: NonNullable<Cell["save"]>,
  currentUser: User,
  now: number
) => {
  const basesaveid = cellSave.basesaveid;
  const mainId = currentUser.save?.basesaveid;
  if (!basesaveid) return cellSave.monsters;

  // `getArea` reads every own cell's army in one query up front
  // (`monstersForMapMany`); a row it did not find falls back to the blob, as below.
  const preloaded = ctx.state.ownMonsters;
  if (preloaded instanceof Map) return preloaded.get(basesaveid) ?? cellSave.monsters;

  const owner = (): Promise<ArmyOwner> => {
    ctx.state.armyOwner ??= mainId ? loadArmyOwner(mainId) : Promise.resolve(null);
    return ctx.state.armyOwner as Promise<ArmyOwner>;
  };

  return (await monstersForMap(basesaveid, owner, now)) ?? cellSave.monsters;
};

/** `nh` for an own cell whose hatcheries are counting down; nothing otherwise. */
const nextHatchField = (monsters: unknown, now: number): { nh: number } | undefined => {
  const at = nextHatchAt(monsters as Parameters<typeof nextHatchAt>[0], now);
  return at === undefined ? undefined : { nh: at };
};
