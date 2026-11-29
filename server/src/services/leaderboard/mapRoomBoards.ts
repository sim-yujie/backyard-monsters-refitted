import { EnumYardType } from "../../enums/EnumYardType.js";
import { MapRoomVersion } from "../../enums/MapRoom.js";

/**
 * The Map Room 2 and 3 outpost boards' queries, for
 * `controllers/leaderboards/getLeaderboards.ts` (which caches what they
 * give). Kept here, away from `server.ts`, so a database test can run them.
 *
 * Banned players are on neither board (owner, 29 Nov 2026), as on the empire
 * board (`empireBoard.ts`).
 */

/**
 * The Map Room 3 board: players by strongholds and resource outposts held in
 * one world, top 25. Banned players are left out. Takes {@link mr3LeaderboardParams}.
 */
export const MR3_LEADERBOARD_SQL = `
  SELECT
    u.username,
    u.pic_square,
    COUNT(*) FILTER (WHERE wmc.base_type = ?) AS stronghold_count,
    COUNT(*) FILTER (WHERE wmc.base_type = ?) AS outpost_count
  FROM bym.world_map_cell wmc
  JOIN bym.user u ON u.userid = wmc.uid
  WHERE wmc.world_id = ?
    AND wmc.map_version = ?
    AND wmc.base_type IN (?, ?)
    AND wmc.destroyed_at IS NULL
    AND u.banned = false
  GROUP BY u.userid, u.username, u.pic_square
  ORDER BY (COUNT(*) FILTER (WHERE wmc.base_type = ?) + COUNT(*) FILTER (WHERE wmc.base_type = ?)) DESC
  LIMIT 25
`;

export const mr3LeaderboardParams = (worldid: string): unknown[] => [
  EnumYardType.STRONGHOLD,
  EnumYardType.RESOURCE,
  worldid,
  MapRoomVersion.V3,
  EnumYardType.STRONGHOLD,
  EnumYardType.RESOURCE,
  EnumYardType.STRONGHOLD,
  EnumYardType.RESOURCE,
];

/**
 * The Map Room 2 board: players by outposts held in one world, top 100.
 * Banned players are left out. Takes `[worldid]`.
 */
export const MR2_LEADERBOARD_SQL = `
  SELECT u.username, u.pic_square, sub.outpost_count
  FROM bym.user u
  JOIN (
      SELECT s.userid, COUNT(*) AS outpost_count
      FROM bym.save s
      WHERE s.type = 'outpost' AND s.worldid = ?
      GROUP BY s.userid
  ) AS sub ON u.userid = sub.userid
  WHERE u.banned = false
  ORDER BY sub.outpost_count DESC
  LIMIT 100
`;
