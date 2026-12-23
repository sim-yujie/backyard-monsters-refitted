/**
 * What moving a main yard costs on Map Room 2 (Beta 13), shared by the server,
 * which charges it, and the web client, which shows it before the player
 * confirms. One source here and one byte-for-byte copy at
 * `server/src/game-rules/maproom/`, written by
 * `web/tools/sync-combat-rules.mjs`.
 *
 * The price is a base amount of EACH of the four resources, plus 1% of it for
 * every outpost the payer owns, with no upper limit. It is paid in resources
 * only. The outpost being moved onto counts: it is still owned when the move
 * is paid.
 *
 * Pure: no imports, no clock, nothing from either tree.
 */

/** An invitation to move: each side's share before outposts. */
export const INVITE_BASE = 15_000_000;

/** An invitation sent before both sides paid: the invited player alone pays, on this base. */
export const LEGACY_INVITE_BASE = 10_000_000;

/**
 * The player's own move, before outposts, for a player with this many of
 * them. The same for everyone today; a lower base for a few outposts goes here.
 */
export const ownMoveBase = (_outposts: number): number => 30_000_000;

/** `base` of each resource, plus 1% of it for each outpost owned. */
export const priceWithOutposts = (base: number, outposts: number): number =>
  base + (base / 100) * Math.max(0, Math.trunc(outposts) || 0);

/** Moving onto one's own outpost: this much of each resource. */
export const ownMovePrice = (outposts: number): number =>
  priceWithOutposts(ownMoveBase(outposts), outposts);

/** One side's share of an invitation to move, by its own outposts: this much of each resource. */
export const inviteMovePrice = (outposts: number): number =>
  priceWithOutposts(INVITE_BASE, outposts);

/** What the invited player pays: their share, or the whole on an invitation where only they pay. */
export const invitedMovePrice = (bothPay: boolean, outposts: number): number =>
  priceWithOutposts(bothPay ? INVITE_BASE : LEGACY_INVITE_BASE, outposts);

/** "30,300,000 of each resource". */
export const movePriceText = (price: number): string =>
  `${price.toLocaleString("en-US")} of each resource`;

/** Why it costs that: "30M + 1% for each outpost you own". */
export const movePriceReason = (base: number): string =>
  `${base / 1_000_000}M + 1% for each outpost you own`;
