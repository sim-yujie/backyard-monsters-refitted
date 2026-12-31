import type { EntityManager } from "@mikro-orm/postgresql";

import { isAvatarPath } from "../../game-data/avatars.js";
import { photoColumn, photoJoin, photoOf } from "../profile/visiblePhoto.js";

/**
 * A player's picture on the owner's dashboard: the one the game shows for
 * them (`services/profile/visiblePhoto.ts`), but a photo with an open report
 * is left out too, so a photo that waits for the owner's decision is only on
 * its own case. Sent is the critter they picked and the photo's upload
 * number, never the photo itself.
 */
export interface OwnerPicture {
  /** "/avatars/owl.webp", or null: the page shows the critter the game gives them. */
  readonly pic: string | null;
  /** The visible photo's upload number, or null for the critter. */
  readonly photo: number | null;
}

/** The picture of each of `userids`, in one query. */
export const ownerPictures = async (em: EntityManager, userids: readonly number[]): Promise<Map<number, OwnerPicture>> => {
  if (userids.length === 0) return new Map();
  const rows = await em.execute<{ userid: number | string; pic_square: string | null; photo: number | string | null; reported: boolean }[]>(
    `SELECT u.userid, u.pic_square, ${photoColumn("p", "u")},
            EXISTS (SELECT 1 FROM bym.photo_report r WHERE r.reported_id = u.userid AND r.resolved_at IS NULL) AS reported
       FROM bym."user" u ${photoJoin("p", "u")}
      WHERE u.userid IN (${userids.map(() => "?").join(", ")})`,
    [...userids]
  );
  return new Map(rows.map((row) => [Number(row.userid), { pic: isAvatarPath(row.pic_square) ? row.pic_square : null, photo: row.reported ? null : photoOf(row.photo) }]));
};
