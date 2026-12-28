import type { EntityManager } from "@mikro-orm/core";

import { logger } from "../../utils/logger.js";
import { recordNotifications } from "../notifications/notifications.js";
import { signalFriend } from "../radio/signal.js";

/**
 * The `friend` notifications (`docs/design/friends.md` §6.1, issue #368): one
 * row in the bell's list per event, its payload the only entry of the row's
 * `jobs`. WP1 writes `request` (to the player asked) and `accepted` (to both
 * players); later packages add `gift`, `helpSpeedup` and `helpRepair`; beta 13 adds
 * `fame` (any player's, with its `reason`; `services/fame/fame.ts`).
 *
 * A decline writes nothing: it is silent to the sender (§3.1).
 */

/** What a `friend` row carries: the event, and the other player. */
export interface FriendNotice {
  event: "request" | "accepted" | "gift" | "helpSpeedup" | "helpRepair" | "baiterInvite" | "baiterTest" | "fame";
  userid: number;
  username: string;
  [detail: string]: unknown;
}

/**
 * Writes one `friend` row for a player, then prunes their list as every
 * write does (`recordNotifications`). Never throws: the friends answer matters more than its bell
 * line, so a failure is logged. Run it after the friends transaction has
 * committed, never inside it.
 */
export const notifyFriend = (em: EntityManager, userid: number, notice: FriendNotice, now: Date = new Date()): Promise<void> =>
  notifyFriendOfAll(em, userid, [notice], now);

/**
 * Writes one `friend` row per notice for a player, as {@link notifyFriend}
 * would one by one, in one insert and one prune (Help all's helps in one
 * friend's yard). Never throws.
 */
export const notifyFriendOfAll = async (
  em: EntityManager,
  userid: number,
  notices: readonly FriendNotice[],
  now: Date = new Date(),
): Promise<void> => {
  if (notices.length === 0) return;
  try {
    // As every write: a player who turned "Friends and gifts" off gets it
    // stored already read, never shown (`notificationCategories.ts`).
    await recordNotifications(em.fork(), userid, null, "friend", notices.map((notice) => [notice]), now);
  } catch (err) {
    logger.warn("Friend notification for user {userid} failed: {error}", {
      userid,
      error: err instanceof Error ? err.message : String(err),
    });
  }
  // The Radio Tower's alerts on Discord, for those who switched friends on (`services/radio/signal.ts`).
  const at = Math.floor(now.getTime() / 1000);
  for (const { event, username } of notices) await signalFriend(em.fork(), userid, { news: event, name: username }, at);
};
