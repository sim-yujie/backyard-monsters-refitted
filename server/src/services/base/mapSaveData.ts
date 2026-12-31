import { BaseType } from "../../enums/Base.js";
import { Save } from "../../database/models/save.model.js";
import { User } from "../../database/models/user.model.js";
import { FilterFrontendKeys } from "../../utils/FrontendKey.js";
import { finishEndedTimers } from "./advanceBuildingTimers.js";
import { getOutpostOwnerSave } from "./getOutpostOwnerSave.js";
import { isShinyLocked, visibleCredits } from "../user/shinyLock.js";
import { maskYardForViewer, masksFor } from "./viewMask.js";
import { withoutStaleGift } from "../raids/giftFlag.js";
import { getCurrentDateTime } from "../../utils/getCurrentDateTime.js";
import { liveFiredTraps } from "../yardplanner/firedTraps.js";
import { freeMoveEnds } from "../maproom/v2/relocateRules.js";
import { withAccountFreeSpeedups } from "../yard/freeSpeedups.js";
import { watchVisit } from "../yard/clockWatch.js";
import { visitedRow } from "../yard/yardNow.js";
import { yardClockConfig } from "../../config/YardClockConfig.js";

type OwnerSave = Pick<Save, "resources">;

export interface SaveDataOptions {
  /**
   * The yard is served to its attacker once the attack is committed
   * (`baseModeAttack`, or an attack save past its binding check): the battle
   * runs in their game and needs every trap and level. Anyone else who is not
   * the owner gets the masked yard (`viewMask.ts`).
   */
  readonly attack?: boolean;
}

/**
 * State that belongs to the player rather than to any one of their yards. Served from
 * the main save whenever a player looks at a base they own, so an outpost reports the
 * same credits, resources and progress as the main yard rather than a stale copy.
 *
 * @param {User} user - The viewer, whose no-shiny setting decides what credits reads
 * @param {Save} userSave - The viewer's main yard save
 */
const mapOwnerState = (user: User, userSave: Save) => ({
  credits: visibleCredits(user, userSave.credits),
  fan: userSave.fan,
  resources: userSave.resources,
  lockerdata: userSave.lockerdata,
  academy: userSave.academy,
  outposts: userSave.outposts,
  quests: userSave.quests,
  stats: userSave.stats,
  points: userSave.points,
  basevalue: userSave.basevalue,
  buildingresources: userSave.buildingresources,
  rewards: userSave.rewards,
  homebase: userSave.homebase,
  // The HCC's presets (beta 9): the owner's alone, from the main row in every yard.
  ...(userSave.hccpresets != null && { hccpresets: userSave.hccpresets }),
  // The one free move onto an own outpost (patch 13.1), while it can be used.
  freemoveuntil: freeMoveEnds(userSave.freemoveuntil, getCurrentDateTime()),
});

/**
 * Resolves the outpost owner, then shapes the save for the client.
 *
 * @param {Save} save - The save being sent
 * @param {User} user - The requesting user, who may or may not own it
 * @param {SaveDataOptions} options - Whether this is a committed attack's load
 * @returns {Promise<Partial<Save>>} The frontend-visible fields
 */
export const mapSaveData = async (save: Save, user: User, options: SaveDataOptions = {}): Promise<Partial<Save>> => {
  const ownerSave = await getOutpostOwnerSave(save, user);

  return buildSaveData(save, user, ownerSave, options);
};

/**
 * Shapes a save for the client.
 *
 * The single place a Save is shaped for the wire, so every rule about who sees what
 * lives here instead of being spread across the endpoints. The two branches are the
 * same rule seen from either side: player-level state lives on the main save, and an
 * outpost reports it rather than owning a copy. Owners read it off their own save,
 * everyone else reads it off the owner's.
 *
 * Call this directly only when the owner save is already in hand; otherwise use
 * mapSaveData, which resolves it first.
 *
 * @param {Save} save - The save being sent
 * @param {User} user - The requesting user, who may or may not own it
 * @param {OwnerSave | null} ownerSave - The owner's main save when `save` is an outpost, null otherwise
 * @param {SaveDataOptions} options - Whether this is a committed attack's load
 * @returns {Partial<Save>} The frontend-visible fields
 */
export const buildSaveData = (
  save: Save,
  user: User,
  ownerSave: OwnerSave | null,
  options: SaveDataOptions = {}
): Partial<Save> => {
  const filteredSave = FilterFrontendKeys(save);

  // A Christmas present whose week is over (beta 13) stays on the row until its
  // owner next loads, but nobody sees it any more (`raids/giftFlag.ts`). Not an
  // attack's yard: the page and the server's replay must fight the same list.
  if (!options.attack && "buildingdata" in filteredSave) {
    filteredSave.buildingdata = withoutStaleGift(filteredSave.buildingdata, save.aiattacks, getCurrentDateTime());
  }

  // The owner's re-arm list, less what the yard has since answered: a trap
  // rebuilt by hand on the spot, or a yard back at its cap (`liveFiredTraps`).
  if (save.userid === user.userid && "firedtraps" in filteredSave) {
    filteredSave.firedtraps = liveFiredTraps(save);
  }

  const isOwner = save.type !== BaseType.INFERNO && save.userid === user.userid;

  if (isOwner && user.save) {
    Object.assign(filteredSave, mapOwnerState(user, user.save));
    // An own outpost shows the account's free speed-ups, kept on the main yard.
    if (save.type === BaseType.OUTPOST && "storedata" in filteredSave) {
      filteredSave.storedata = withAccountFreeSpeedups(filteredSave.storedata, user.save.storedata);
    }
    // And the player's Inferno purse, kept on the main row: the outpost
    // Juicer pays Inferno monsters' Magma into it, up to its cap (desk
    // outpost-juice1), and previews that cap.
    if (save.type === BaseType.OUTPOST) filteredSave.iresources = user.save.iresources;
    return filteredSave;
  }

  if (ownerSave) filteredSave.resources = ownerSave.resources;

  // The wild monster raid schedule is the owner's alone (#302): only their own
  // yard loads fill it, so a bot, which never loads its yard, would show an
  // empty one where a real player shows theirs (#245).
  if (!isOwner) filteredSave.aiattacks = {};

  // The list of traps that fired is the account's own: only the owner's
  // planner reads it (to offer putting them back), and it says where traps
  // stood. Anyone viewing, helping or attacking the yard gets none. Nor is
  // the owner's Shiny count anyone else's business.
  if (save.userid !== user.userid) {
    filteredSave.firedtraps = [];
    filteredSave.credits = 0;
    // A trap that just went off leaves its id at zero health: only what the yard lists is sent.
    const { buildinghealthdata: health, buildingdata: listed } = filteredSave;
    if (health && listed) {
      const ids = new Set(Object.entries(listed).map(([key, building]) => String(building?.id ?? key)));
      filteredSave.buildinghealthdata = Object.fromEntries(Object.entries(health).filter(([id]) => ids.has(id)));
    }
  }

  // A visitor sees what has finished since the yard was last written as finished (report 135): the row
  // itself is brought up to date only when its owner opens it. Not an attack's yard, which the attack's
  // own start has seen to (`catchUpArmiesForAttack`): the page and the server fight the same list.
  if (!options.attack && filteredSave.buildingdata && Number(save.savetime) > 0 && masksFor(save, user.userid)) {
    const now = getCurrentDateTime();
    const { buildingdata } = filteredSave;
    const finished = () => finishEndedTimers(buildingdata, save.buildinghealthdata, now - save.savetime);
    // With `YARD_CLOCK_VISITS` on, a repair that has ended counts too, and a yard under attack stands as at its start.
    if (yardClockConfig.visits) {
      const { type, savetime, createtime, attackid, attacks, yardclock } = save;
      const { buildinghealthdata } = filteredSave;
      const row = { type, savetime, createtime, attackid, attacks, yardclock, buildingdata, buildinghealthdata };
      Object.assign(filteredSave, visitedRow(row, now));
    } else filteredSave.buildingdata = finished();
    watchVisit(save, finished, now);
  }

  // Someone only looking at a player's yard gets no traps and no levels
  // (owner report 2026-10-22, `viewMask.ts`); its committed attacker gets all.
  if (!options.attack && masksFor(save, user.userid)) maskYardForViewer(filteredSave, save);

  const shinyLocked = isShinyLocked(user);
  
  if (shinyLocked) filteredSave.credits = 0;

  return filteredSave;
};
