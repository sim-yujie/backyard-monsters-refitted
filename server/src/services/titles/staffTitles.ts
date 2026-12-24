import type { EntityManager } from "@mikro-orm/postgresql";

import { architectUserId, givenTitleIdsOf } from "../../config/StaffTitleConfig.js";
import { GIVEN_TITLES, STAFF_TITLES, staffTitleById, type GivenTitleDef, type StaffRole, type StaffTitleDef } from "../../game-data/titles.js";
import { isMailModerator } from "../mail/modMail.js";

/**
 * Who holds a staff title now (`game-data/titles.ts` STAFF_TITLES): The
 * Architect is the account `ARCHITECT_USER_ID` names, Warden anyone on the
 * moderators list (`bym.chat_moderator`; a game team account never counts,
 * as with the Mod chip). Asked each time one is listed, picked or shown, so
 * a role that goes takes its title off the player's card at once. One
 * primary-key lookup, and none for a player showing any other title.
 */
const holdsRole = async (em: EntityManager, userid: number, role: StaffRole): Promise<boolean> =>
  role === "owner" ? architectUserId() === userid : isMailModerator(em, userid);

/** The staff titles `userid` holds now. */
export const staffTitlesOf = async (em: EntityManager, userid: number): Promise<StaffTitleDef[]> => {
  const held = await Promise.all(STAFF_TITLES.map((title) => holdsRole(em, userid, title.role)));
  return STAFF_TITLES.filter((_, index) => held[index]);
};

/** Staff title `id` if `userid` holds its role now; null for any other title or none. */
export const heldStaffTitle = async (em: EntityManager, userid: number, id: string): Promise<StaffTitleDef | null> => {
  const title = staffTitleById(id);
  return title && (await holdsRole(em, userid, title.role)) ? title : null;
};

/** The titles given to `userid` by hand (`GIVEN_TITLES`); no query. */
export const givenTitlesOf = (userid: number): GivenTitleDef[] => {
  const held = givenTitleIdsOf(userid);
  return GIVEN_TITLES.filter((title) => held.has(title.id));
};
