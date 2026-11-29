import { MapRoomVersion } from "../../enums/MapRoom.js";
import { Status } from "../../enums/StatusCodes.js";
import { postgres, redis } from "../../server.js";
import { isKnownWorld } from "../../services/maproom/knownWorlds.js";
import { MR2_LEADERBOARD_SQL, MR3_LEADERBOARD_SQL, mr3LeaderboardParams } from "../../services/leaderboard/mapRoomBoards.js";
import type { KoaController } from "../../utils/KoaController.js";

interface MR2Leaderboard {
  username: string;
  pic_square: string | null;
  outpost_count: string;
}

interface MR3Leaderboard {
  username: string;
  pic_square: string | null;
  stronghold_count: string;
  outpost_count: string;
}

/**
 * Time-to-live (TTL) for leaderboard cache in Redis.
 * Two hours (7200 seconds).
 */
const LB_CACHE_TTL = 7200;

/**
 * Controller to handle the retrieval of leaderboards for a specific world.
 *
 * Supports Map Room 2 and Map Room 3 via the `mapversion` query parameter.
 * - MR2: ranks players by outpost count from the save table.
 * - MR3: ranks players by stronghold and resource outpost count from world_map_cell.
 *
 * First checks if the leaderboard data is cached in Redis.
 * If not, it queries the database for the leaderboard data,
 * caches the result in Redis, and then returns the data to the client.
 * Discord tags are not sent (beta.4); the `_nodiscord` cache key keeps a
 * build cached before that from being served. Banned players are on neither
 * board (owner, 29 Nov 2026), as on the empire board; one banned after a
 * board was cached leaves it when the cache runs out ({@link LB_CACHE_TTL}).
 *
 * The queries are in `services/leaderboard/mapRoomBoards.ts`.
 *
 * @param {Context} ctx - The Koa context object, which includes the request body.
 * @returns {Promise<void>} - A promise that resolves when the controller is complete.
 */
export const getLeaderboards: KoaController = async (ctx) => {
  const { worldid, mapversion } = ctx.query;

  if (!worldid || !mapversion) {
    ctx.status = Status.BAD_REQUEST;
    ctx.body = { error: "worldid and mapversion are required" };
    return;
  }

  const version = Number(mapversion);

  if (version !== MapRoomVersion.V2 && version !== MapRoomVersion.V3) {
    ctx.status = Status.BAD_REQUEST;
    ctx.body = { error: "Unsupported map version" };
    return;
  }

  const worldExists = await isKnownWorld(worldid);

  if (!worldExists) {
    ctx.status = Status.BAD_REQUEST;
    ctx.body = { error: "Unknown worldid" };
    return;
  }

  const cacheKey = `leaderboards_${worldid}_v${version}_nodiscord`;
  const cachedData = await redis.get(cacheKey);

  if (cachedData) {
    ctx.status = Status.OK;
    ctx.body = { leaderboard: JSON.parse(cachedData) };
    return;
  }

  const leaderboard: MR2Leaderboard[] | MR3Leaderboard[] =
    version === MapRoomVersion.V3
      ? await postgres.em.getConnection().execute<MR3Leaderboard[]>(MR3_LEADERBOARD_SQL, mr3LeaderboardParams(String(worldid)))
      : await postgres.em.getConnection().execute<MR2Leaderboard[]>(MR2_LEADERBOARD_SQL, [worldid]);

  await redis.setex(cacheKey, LB_CACHE_TTL, JSON.stringify(leaderboard));

  ctx.status = Status.OK;
  ctx.body = { leaderboard };
};
