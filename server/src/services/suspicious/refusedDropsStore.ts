import { redis } from "../../server.js";
import { logger } from "../../utils/logger.js";
import { REFUSED_DROPS_TTL_SECONDS, hashOf, refusedDropsKey, refusedDropsOf, type RefusedDropsDay } from "./refusedDrops.js";

/** The Redis side of {@link refusedDropsKey}'s counts (`refusedDrops.ts`). */

const utcDay = (nowMs: number): string => new Date(nowMs).toISOString().slice(0, 10);

/** Notes an attack's refused drops. A Redis failure is logged, never thrown. */
export const noteRefusedDrops = async (
  userid: number,
  attackid: number,
  drops: number,
  nowMs: number = Date.now()
): Promise<void> => {
  if (!(drops > 0)) return;
  const key = refusedDropsKey(utcDay(nowMs));
  try {
    await redis.send("HSET", [key, `${userid}:${attackid}`, String(drops)]);
    await redis.send("EXPIRE", [key, String(REFUSED_DROPS_TTL_SECONDS)]);
  } catch (err) {
    logger.warn(`Refused drops not kept for userid ${userid}: ${err}`);
  }
};

/** Every player's refused drops for one UTC day (`YYYY-MM-DD`). */
export const readRefusedDropsDay = async (day: string): Promise<Record<string, RefusedDropsDay>> =>
  refusedDropsOf(hashOf(await redis.send("HGETALL", [refusedDropsKey(day)])));
