import { randomUUID } from "node:crypto";
import type { EntityManager } from "@mikro-orm/postgresql";

import { redis } from "../../server.js";
import { logger } from "../../utils/logger.js";
import { FRIEND_LIMITS } from "./friendRules.js";
import { friendsHelp, helpDayOf } from "./helpFacts.js";

/** Owner, 29 Nov 2026: friends-list help icons may lag by a minute (beta 10). Actions always read real state. */
export const FRIENDS_HELP_SECONDS = 60;

export const friendsHelpKey = (helper: number, now: number): string => `friend-help-list:${helper}:${helpDayOf(now)}`;

type ListHelp = { speedup: boolean; repair: boolean } | null;

interface HelpCopy {
  /** Distinguishes a new copy even when its facts are identical to an older one. */
  token: string;
  expiresAt: number;
  /** -1 for a refused gate; otherwise bit 1 is speedup and bit 2 is repair. */
  help: Record<string, number>;
}

const readCopy = (raw: string | null, now: number): HelpCopy | null => {
  if (raw === null) return null;
  try {
    const copy = JSON.parse(raw) as HelpCopy;
    if (
      typeof copy?.token !== "string" || copy.token.length !== 36 ||
      !Number.isFinite(copy.expiresAt) || copy.expiresAt <= now || copy.expiresAt > now + FRIENDS_HELP_SECONDS ||
      !copy.help || typeof copy.help !== "object" || Array.isArray(copy.help)
    ) return null;
    const entries = Object.entries(copy.help);
    if (entries.length > FRIEND_LIMITS.maxFriends || entries.some(([id, value]) =>
      !/^[1-9]\d*$/.test(id) || !Number.isSafeInteger(Number(id)) || !Number.isInteger(value) || value < -1 || value > 3
    )) return null;
    return copy;
  } catch {
    return null;
  }
};

/**
 * Publish only over the copy read before the SQL, keeping its original TTL.
 * A help/gift that deletes it during the read cannot have it brought back by
 * this request, even in another server process. The test Redis plays the marker.
 */
const UPDATE_COPY_SCRIPT = `-- bymr:update-friends-help
if redis.call('GET', KEYS[1]) ~= ARGV[1] then return 0 end
redis.call('SET', KEYS[1], ARGV[2], 'KEEPTTL')
return 1`;

const warn = (helper: number, error: unknown): void => {
  logger.warn("Friends help copy for user {userid} failed: {error}", {
    userid: helper,
    error: error instanceof Error ? error.message : String(error),
  });
};

/**
 * Only `GET /bm/friends` uses this copy. The list itself and gift flags stay
 * fresh. Missing friends are read at once; removed friends are left out.
 * Adding friends never extends the life of facts already in the copy.
 */
export const cachedFriendsHelp = async (
  em: EntityManager,
  helper: number,
  friendIds: readonly number[],
  now: number
): Promise<Map<number, ListHelp>> => {
  if (friendIds.length === 0) return new Map();
  const key = friendsHelpKey(helper, now);
  let raw: string | null;
  let copy: HelpCopy | null;
  try {
    raw = await redis.get(key);
    copy = readCopy(raw, now);
    if (raw === null) {
      copy = { token: randomUUID(), expiresAt: now + FRIENDS_HELP_SECONDS, help: {} };
      raw = JSON.stringify(copy);
      // Reserve before reading SQL, so post-commit deletion also stops an in-flight fill.
      if (await redis.set(key, raw, "EX", String(FRIENDS_HELP_SECONDS), "NX") !== "OK") copy = null;
    }
  } catch (error) {
    warn(helper, error);
    return friendsHelp(em, helper, friendIds, now);
  }
  if (!copy) return friendsHelp(em, helper, friendIds, now);

  const missing = friendIds.filter((id) => !Object.hasOwn(copy.help, String(id)));
  const computed = missing.length > 0 ? await friendsHelp(em, helper, missing, now) : new Map<number, ListHelp>();
  const out = new Map<number, ListHelp>();
  const help: Record<string, number> = {};
  for (const id of friendIds) {
    const value = computed.get(id);
    const bits = value === undefined ? copy.help[id] : value === null ? -1 : Number(value.speedup) | (Number(value.repair) << 1);
    help[id] = bits;
    out.set(id, bits === -1 ? null : { speedup: (bits & 1) !== 0, repair: (bits & 2) !== 0 });
  }
  if (missing.length > 0) {
    try {
      await redis.send("EVAL", [UPDATE_COPY_SCRIPT, "1", key, raw!, JSON.stringify({ ...copy, help })]);
    } catch (error) {
      warn(helper, error);
    }
  }
  return out;
};

/** After the action commits. Redis trouble cannot fail a help or a gift that already went through. */
export const dropFriendsHelp = async (helper: number, now: number): Promise<void> => {
  try {
    const key = friendsHelpKey(helper, now);
    // A transaction started before midnight can commit after a new day's list was read.
    const currentKey = friendsHelpKey(helper, Date.now() / 1000);
    await redis.del(...(key === currentKey ? [key] : [key, currentKey]));
  } catch (error) {
    warn(helper, error);
  }
};
