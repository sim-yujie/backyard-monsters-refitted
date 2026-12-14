import z from "zod";
import type { KoaController } from "../../utils/KoaController.js";
import { Status } from "../../enums/StatusCodes.js";
import { User } from "../../database/models/user.model.js";
import { Maproom } from "../../database/models/maproom.model.js";
import { postgres } from "../../server.js";
import { BaseType } from "../../enums/Base.js";
import { refuseOldInferno } from "../../services/inferno/infernoGate.js";
import { findOverworldNeighbours } from "../../services/maproom/v1/findOverworldNeighbours.js";
import { updateNeighbourData } from "../../services/maproom/updateNeighbourData.js";
import {
  carryAttackCounters,
  droppedToday,
  levelMovedAway,
  needsAttackableRetry,
  needsNewNeighbours,
} from "../../services/maproom/neighbourCache.js";
import { calculateBaseLevel } from "../../services/base/calculateBaseLevel.js";
import { keepRecentAttackers } from "../../services/maproom/v1/mr1AttackRules.js";
import { withoutSplitPartners } from "../../services/maproom/v1/newcomerSplit.js";
import { splitPartnersOf } from "../../services/maproom/v1/newcomerSplitStore.js";
import type { Save } from "../../database/models/save.model.js";
import type { NeighbourData } from "../../types/NeighbourData.js";

const GetNeighboursSchema = z.object({ type: z.string().optional() });

/**
 * Controller to get neighbours for PvP matchmaking.
 * Branches on the type request body param:
 * 
 * 1. inferno - the Flash Inferno's list, refused for good: the new Inferno's
 *    is `GET /bm/inferno/neighbours` (WP 7.1)
 * 2. absent/other - MR1 overworld neighbours (cached, level-ranged, global)
 *
 * @param {Context} ctx - Koa context object containing authenticated user and request/response
 * @returns {Promise<void>} - Sets response body with neighbour data or error
 */
export const getNeighbours: KoaController = async (ctx) => {
  const { type } = GetNeighboursSchema.parse(ctx.request.body);

  if (type === BaseType.INFERNO) refuseOldInferno(ctx, ctx.authUser, "neighbours inferno");
  return getOverworldNeighbours(ctx);
};

/**
 * Handles neighbour lookups for the MR1 Overworld Map Room.
 *
 * Serves the cached neighbour list if fresh; otherwise re-runs the search.
 * Uses a short 30-minute retry window when fewer than 10 neighbours are cached,
 * and the full 2-week TTL once the list is healthy.
 *
 * @param {Context} ctx - Koa context containing the authenticated user
 * @returns {Promise<void>} - Sets response body with overworld neighbour data
 */
const getOverworldNeighbours: KoaController = async (ctx) => {
  const user: User = ctx.authUser;
  await postgres.em.populate(user, ["save"], { fields: ["save.points", "save.basevalue"] });

  const save = user.save;

  if (!save) {
    ctx.status = Status.OK;
    ctx.body = { error: 0, bases: [] };
    return;
  }

  const neighbours = await overworldNeighbours(user, save);

  ctx.status = Status.OK;
  ctx.body = { error: 0, wmbases: [], bases: neighbours };
};

/**
 * The player's Map Room 1 neighbours, live fields refreshed: the cached list
 * (re-searched when the cache has run out) run through `updateNeighbourData`.
 * Shared by `bm/neighbours/get` and the Map Room 1 read (`getMapRoom1.ts`).
 *
 * The list is also re-searched, once the 30-minute retry has passed, when
 * fewer than 5 of its neighbours can be attacked now (issue #236,
 * `docs/design/bot-neighbours.md` §4.3), and at once when the player's level
 * has moved more than 7 levels from the level the list was built for (owner,
 * 2026-10-23). Every re-search keeps the attack
 * counters of neighbours who stay on the list, and leaves out neighbours
 * dropped today by the 10 attacks a day cap (issue #247) and, for good,
 * anyone split from the player (`v1/newcomerSplit.ts`).
 *
 * @param {User} user - The player.
 * @param {Save} save - Their main save, with at least `points` and `basevalue`.
 * @returns {Promise<NeighbourData[]>} The neighbours.
 */
export const overworldNeighbours = async (user: User, save: Save): Promise<NeighbourData[]> => {
  let maproom = await postgres.em.findOne(Maproom, { userid: user.userid });

  // Initial Map Room 1 creation
  if (!maproom) maproom = await Maproom.setupMapRoomData(postgres.em, user);

  const currentDate = new Date();
  const level = calculateBaseLevel(save.points, save.basevalue);

  // Pairs split for good (`v1/newcomerSplit.ts`): never found, never kept.
  const splitFrom = await splitPartnersOf(postgres.em, user.userid);

  const research = async (cache: Maproom) => {
    const foundNeighbours = await findOverworldNeighbours(postgres.em, user, save, {
      now: currentDate,
      exclude: [...droppedToday(cache.droppedNeighbours, currentDate), ...splitFrom],
    });

    // Whoever attacked the player in the last 14 days stays, so they can be
    // hit back (`keepRecentAttackers`, `v1/mr1AttackRules.ts`), unless the
    // pair is split.
    cache.neighbors = withoutSplitPartners(
      keepRecentAttackers(
        cache.neighbors,
        carryAttackCounters(cache.neighbors, foundNeighbours),
        Math.floor(currentDate.getTime() / 1000)
      ),
      splitFrom
    );
    cache.neighborsLastCalculated = currentDate;
    cache.neighborsLevel = level;
    postgres.em.persist(cache);
    await postgres.em.flush();
  };

  // A list that still names a split partner (written before the split by a
  // request that raced it) loses them now, for good.
  const cleaned = withoutSplitPartners(maproom.neighbors, splitFrom);
  if (cleaned.length !== maproom.neighbors.length) {
    maproom.neighbors = cleaned;
    postgres.em.persist(maproom);
    await postgres.em.flush();
  }

  if (needsNewNeighbours(maproom, currentDate) || levelMovedAway(maproom.neighborsLevel, level)) {
    await research(maproom);
    return updateNeighbourData(maproom.neighbors, BaseType.MAIN, user.userid, user.userid, level);
  }

  const neighbours = await updateNeighbourData(maproom.neighbors, BaseType.MAIN, user.userid, user.userid, level);

  if (!needsAttackableRetry(neighbours, maproom.neighborsLastCalculated, currentDate)) return neighbours;

  await research(maproom);
  return updateNeighbourData(maproom.neighbors, BaseType.MAIN, user.userid, user.userid, level);
};
