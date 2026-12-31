import type { EntityManager } from "@mikro-orm/postgresql";
import z from "zod";

import type { User } from "../../database/models/user.model.js";
import { BaseType } from "../../enums/Base.js";
import { botsAmong } from "../../services/bots/isBot.js";
import { notifyFriend } from "../../services/friends/friendNotifications.js";
import { dropFriendsHelp } from "../../services/friends/friendsHelpCache.js";
import { FRIEND_LIMITS } from "../../services/friends/friendRules.js";
import {
  mostHeld,
  noGiftAmounts,
  planGiftAll,
  type GiftAllCandidate,
  type GiftAmounts,
  type PlannedGift,
  type SkippedGift,
} from "../../services/friends/giftAll.js";
import { GIFT_RESOURCES, giftAmountOf, giftExpiresAt, type GiftResource } from "../../services/friends/giftRules.js";
import { giftedToday, insertGifts } from "../../services/friends/gifts.js";
import { readWishes } from "../../services/friends/giftWishes.js";
import { friendsSince, readSides, type HelpSideRow } from "../../services/friends/helpFacts.js";
import { gateRefusal } from "../../services/friends/helpRules.js";
import { notMainYardErr } from "../../services/yard/yardErrors.js";
import { logger } from "../../utils/logger.js";
import type { FriendsBody } from "./friends.js";
import { countGiftsSent, parsedList, readCaps } from "./gift.js";

/**
 * "Gift all" (owner, 13 Nov 2026): one gift to every friend who can take one
 * from the player today, in one go. Two routes, both answered the same way:
 *
 * - `POST /bm/friends/gifts/all/plan` `{ fallback? }`: what Gift all would
 *   send now, for the confirm step. It only reads.
 * - `POST /bm/friends/gifts/all` `{ fallback?, userids? }`: sends it. The
 *   plan is made again, so the answer is what really went. `userids` (the
 *   friends the player confirmed) limits it to them, so it never sends to
 *   more than the confirm step showed.
 *
 * Gifts cost the sender nothing (owner, 31 Dec 2026: "All gifts free").
 * Nothing in the sender's yard moves, so it is neither locked nor caught up,
 * and an attack or a raid on it stops nothing. Two presses at once still
 * send each friend one gift: the unique key on sender, receiver and day
 * decides, as for a single gift.
 *
 * Who can take a gift is the single gift's gate, unchanged (`gift.ts`):
 * friends, neither a bot, no block either way, neither banned, both level 5
 * and friends for 12 hours, a main yard each, and no gift from the player
 * to them yet today. Each gift is worth what it would be alone (3% of the
 * lower storage cap). `fallback` is the resource for friends with no wish;
 * left out, the one the player holds most of.
 *
 * The answer: `fallback`, `noWish` (how many of the friends have no wish),
 * `gifts` (`{ userid, username, resource, amount, wish }`, plus `giftid`
 * once sent) and `skipped` (`{ userid, username, reason, lacking, amount }`):
 * a player in `userids` who cannot take a gift any more, `giftSentToday`
 * (one went since), or `cannotSend` (no longer a friend, blocked, banned;
 * `username` is empty for one who is no longer a friend). `cost` (always
 * zero) and `resources` (what the yard holds) stay for pages opened before
 * gifts were free.
 *
 * The cost to the server is the same for 1 friend or 100: a fixed number of
 * queries (friends, their gates, today's gifts, the bot rows, the storage
 * caps) and, sending, one insert for all the gifts.
 */

const id = z.coerce.number().int().positive();

export const GiftAllSchema = z
  .object({
    fallback: z.enum(GIFT_RESOURCES).optional(),
    userids: z.preprocess(parsedList, z.array(id).max(FRIEND_LIMITS.maxFriends * 2)).optional(),
  })
  .strict();

/** A friend of the sender as Gift all reads them, in planning order: pinned first, then by name. */
interface FriendRow {
  userid: number;
  username: string;
  wishes: GiftResource[];
}

const readFriends = async (em: EntityManager, userid: number): Promise<FriendRow[]> => {
  const rows = await em.execute<{ userid: number | string; username: string; gift_wishes: string | null }[]>(
    `SELECT u.userid, u.username, u.gift_wishes
       FROM bym.friend f JOIN bym."user" u ON u.userid = f.friend_userid
      WHERE f.userid = ?
      ORDER BY f.pinned_at NULLS LAST, lower(u.username), u.userid`,
    [userid]
  );
  return rows.map((row) => ({ userid: Number(row.userid), username: row.username, wishes: readWishes(row.gift_wishes) }));
};

interface GiftAllResult {
  fallback: GiftResource;
  gifts: (PlannedGift & { giftid?: number })[];
  skipped: SkippedGift[];
  cost: GiftAmounts;
  resources: GiftAmounts;
  /** How many of the friends who can take a gift have no wish: the ones `fallback` is for. */
  noWish: number;
}

/** What the player's main yard holds, as last saved; not a main yard is refused. */
const mainResources = async (em: EntityManager, basesaveid: number): Promise<GiftAmounts> => {
  const [row] = await em.execute<{ resources: Record<string, unknown> | null }[]>(
    `SELECT resources FROM bym.save WHERE basesaveid = ? AND type = ?`,
    [basesaveid, BaseType.MAIN]
  );
  if (!row) throw notMainYardErr();
  const held = noGiftAmounts();
  for (const key of GIFT_RESOURCES) held[key] = Number(row.resources?.[key]) || 0;
  return held;
};

/** The plan: who gets what, and who of the confirmed is left out and why. */
const planFor = async (
  em: EntityManager,
  mine: HelpSideRow & { basesaveid: number },
  picked: GiftResource | undefined,
  only: ReadonlySet<number> | null,
  now: number
): Promise<GiftAllResult> => {
  const held = await mainResources(em, mine.basesaveid);
  const fallback = picked ?? mostHeld(held);
  const { candidates, left } = await giftableFriends(em, mine, mine.basesaveid, only, now);
  return {
    fallback,
    gifts: planGiftAll(candidates, fallback),
    // A confirmed friend who cannot take a gift any more is said, not silently dropped.
    skipped: left,
    cost: noGiftAmounts(),
    resources: held,
    noWish: candidates.filter((friend) => friend.wishes.length === 0).length,
  };
};

/** How many friends are told at once after the send (each telling is its own short write). */
const NOTICES_AT_ONCE = 5;

/**
 * Plans Gift all and, when `send`, sends it.
 *
 * @param user - The sender (`ctx.authUser`).
 * @param body - `{ fallback?, userids? }`.
 * @param now - Unix seconds.
 * @param send - False for the confirm step's plan.
 */
export const giftAllAnswer = async (
  em: EntityManager,
  user: User,
  body: unknown,
  now: number,
  send: boolean
): Promise<FriendsBody> => {
  const { fallback: picked, userids } = GiftAllSchema.parse(body ?? {});
  const from = user.userid;
  const only = userids ? new Set(userids) : null;

  const sender = async (on: EntityManager) => {
    const mine = (await readSides(on, [from])).get(from);
    if (!mine?.basesaveid) throw notMainYardErr();
    return { ...mine, basesaveid: mine.basesaveid };
  };

  if (!send) {
    // The plan only reads, on a manager of its own: nothing to flush.
    const read = em.fork();
    return { error: 0, ...(await planFor(read, await sender(read), picked, only, now)) };
  }

  const done = await em.transactional(async (tx): Promise<GiftAllResult & { senderName: string; senderBasesaveid: number }> => {
    const mine = await sender(tx);
    const plan = await planFor(tx, mine, picked, only, now);
    // Each gift as one sent alone, written together, always in the same order so two sends at once
    // wait for each other rather than deadlock; one that loses the race to another send today is skipped.
    const written = await insertGifts(
      tx,
      from,
      plan.gifts
        .map((gift) => ({ to: gift.userid, resource: gift.resource, amount: gift.amount }))
        .sort((a, b) => a.to - b.to),
      now,
      giftExpiresAt(now)
    );
    const gifts: GiftAllResult["gifts"] = [];
    const skipped = [...plan.skipped];
    for (const gift of plan.gifts) {
      const sent = written.get(gift.userid);
      if (sent) gifts.push({ ...gift, giftid: sent.giftid });
      else skipped.push({ userid: gift.userid, username: gift.username, reason: "giftSentToday", lacking: [], amount: gift.amount });
    }
    return { ...plan, gifts, skipped, senderName: mine.username, senderBasesaveid: mine.basesaveid };
  });

  await dropFriendsHelp(from, now);
  const { senderName, senderBasesaveid, ...result } = done;
  const when = new Date(now * 1000);
  for (let at = 0; at < result.gifts.length; at += NOTICES_AT_ONCE) {
    await Promise.all(
      result.gifts
        .slice(at, at + NOTICES_AT_ONCE)
        .map((gift) =>
          notifyFriend(
            em,
            gift.userid,
            { event: "gift", userid: from, username: senderName, giftid: gift.giftid, resource: gift.resource, amount: gift.amount },
            when
          )
        )
    );
  }
  // Each gift counts, as when sent one at a time.
  if (result.gifts.length > 0) await countGiftsSent(em, senderBasesaveid, result.gifts.length, now);
  logger.info(`Gift all by ${from}: sent ${result.gifts.length}, skipped ${result.skipped.length}, fallback ${result.fallback}`);
  return { error: 0, ...result };
};

/**
 * The sender's friends who can take a gift from them today, in planning
 * order, each with what a gift to them is worth. The gate is the single
 * gift's (`sendGiftAnswer`), friend by friend, read for all of them at once.
 * With a confirmed list (`only`), `left` names each confirmed player who
 * cannot take one: gifted today since, or no longer open to a gift.
 */
const giftableFriends = async (
  tx: EntityManager,
  mine: HelpSideRow,
  senderBasesaveid: number,
  only: ReadonlySet<number> | null,
  now: number
): Promise<{ candidates: GiftAllCandidate[]; left: SkippedGift[] }> => {
  const from = mine.userid;
  const friends = (await readFriends(tx, from)).filter((friend) => !only || only.has(friend.userid));
  const ids = friends.map((friend) => friend.userid);
  const [sides, since, gifted, bots] = await Promise.all([
    readSides(tx, ids),
    friendsSince(tx, from, ids),
    giftedToday(tx, from, ids, now),
    botsAmong([from, ...ids], tx),
  ]);

  const open: { friend: FriendRow; basesaveid: number }[] = [];
  const left: SkippedGift[] = [];
  const leave = (userid: number, username: string, reason: SkippedGift["reason"]) => {
    // Only a confirmed list reports who dropped out; the plan just leaves them out.
    if (only) left.push({ userid, username, reason, lacking: [], amount: 0 });
  };
  for (const friend of friends) {
    const theirs = sides.get(friend.userid);
    const friendedAt = since.get(friend.userid) ?? null;
    if (gifted.has(friend.userid)) leave(friend.userid, friend.username, "giftSentToday");
    else if (
      !theirs?.basesaveid ||
      friendedAt === null ||
      bots.has(from) ||
      bots.has(friend.userid) ||
      gateRefusal({ helper: mine, owner: theirs, friendsSince: friendedAt }, now)
    ) {
      leave(friend.userid, friend.username, "cannotSend");
    } else open.push({ friend, basesaveid: theirs.basesaveid });
  }
  // Confirmed, and not a friend any more: the client still has their name from the plan.
  const listed = new Set(ids);
  for (const userid of only ?? []) if (!listed.has(userid)) leave(userid, "", "cannotSend");
  if (open.length === 0) return { candidates: [], left };

  const caps = await readCaps(tx, [senderBasesaveid, ...open.map((entry) => entry.basesaveid)]);
  const senderCap = caps.get(senderBasesaveid) ?? 0;
  const candidates = open.map(({ friend, basesaveid }) => ({
    userid: friend.userid,
    username: friend.username,
    wishes: friend.wishes,
    amount: giftAmountOf(senderCap, caps.get(basesaveid) ?? 0),
  }));
  return { candidates, left };
};
