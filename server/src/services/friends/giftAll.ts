import { GIFT_RESOURCES, type GiftResource } from "./giftRules.js";

/**
 * "Gift all" (owner, 13 Nov 2026: "make it easier to send gifts to multiple
 * people"), pure: which resource each friend gets. The database side and the
 * gates are `controllers/friends/giftAll.ts`; each gift is the same as one
 * sent alone (`gift.ts`): the same amount, the same one-a-day key, and free
 * for the sender (owner, 31 Dec 2026), so nobody is left out for want of
 * resources. A friend with wishes gets their first; one with none gets the
 * sender's pick (`fallback`).
 */

export type GiftAmounts = Record<GiftResource, number>;

/** One friend who can take a gift from the sender today. */
export interface GiftAllCandidate {
  readonly userid: number;
  readonly username: string;
  /** Their wishes, best first; empty for none. */
  readonly wishes: readonly GiftResource[];
  /** What one gift to them is worth (`giftAmountOf`). */
  readonly amount: number;
}

/** A gift the batch sends. */
export interface PlannedGift {
  readonly userid: number;
  readonly username: string;
  readonly resource: GiftResource;
  readonly amount: number;
  /** 1 when it is their first wish; 0 when they had none (the sender's pick). */
  readonly wish: number;
}

/**
 * Why a friend the player confirmed is left out of the send: a gift to them
 * already went today, or they cannot take one any more (no longer a friend,
 * blocked, banned).
 */
export type GiftAllSkipReason = "giftSentToday" | "cannotSend";

/** A friend the batch leaves out. */
export interface SkippedGift {
  readonly userid: number;
  readonly username: string;
  readonly reason: GiftAllSkipReason;
  /** Always empty: pages opened before gifts were free read it. */
  readonly lacking: readonly GiftResource[];
  readonly amount: number;
}

export const noGiftAmounts = (): GiftAmounts => ({ r1: 0, r2: 0, r3: 0, r4: 0 });

/** The resource the sender holds most of (the first on a tie): the default pick for friends with no wish. */
export const mostHeld = (held: Readonly<GiftAmounts>): GiftResource =>
  GIFT_RESOURCES.reduce((best, key) => (held[key] > held[best] ? key : best), GIFT_RESOURCES[0]);

/** Each friend's gift, in the order given: their first wish, or `fallback` with none. */
export const planGiftAll = (candidates: readonly GiftAllCandidate[], fallback: GiftResource): PlannedGift[] =>
  candidates.map(({ userid, username, wishes, amount }) => ({
    userid,
    username,
    resource: wishes[0] ?? fallback,
    amount,
    wish: wishes.length > 0 ? 1 : 0,
  }));
