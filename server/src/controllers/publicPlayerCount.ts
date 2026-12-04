import { postgres, redis } from "../server.js";
import { playerTotals, type PlayerTotals } from "../services/stats/dailyStats.js";
import type { KoaController } from "../utils/KoaController.js";

const CACHE_MS = 60_000;
type PublicPlayerCounts = Pick<PlayerTotals, "active24h" | "active7">;
let cached: { expiresAt: number; counts: Promise<PublicPlayerCounts> } | undefined;

/** Rolling activity counts for the homepage and sign-in screen. */
export const publicPlayerCount: KoaController = async (ctx) => {
  const now = Date.now();
  if (!cached || cached.expiresAt <= now) {
    // Share the refresh across requests and keep retries bounded if the stats stores fail.
    const counts = playerTotals({ em: postgres.em.fork(), redis }, now).then(({ active24h, active7 }) => ({ active24h, active7 }));
    cached = { expiresAt: now + CACHE_MS, counts };
  }
  ctx.body = await cached.counts;
};
