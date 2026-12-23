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

/** The player's own move, before outposts: the same for everyone, few outposts or many. */
export const OWN_MOVE_BASE = 30_000_000;

/** `base` of each resource, plus 1% of it for each outpost owned. */
export const priceWithOutposts = (base: number, outposts: number): number =>
  base + (base / 100) * Math.max(0, Math.trunc(outposts) || 0);

/** Moving onto one's own outpost: this much of each resource. */
export const ownMovePrice = (outposts: number): number =>
  priceWithOutposts(OWN_MOVE_BASE, outposts);

/** One side's share of an invitation to move, by its own outposts: this much of each resource. */
export const inviteMovePrice = (outposts: number): number =>
  priceWithOutposts(INVITE_BASE, outposts);

/** What the invited player pays: their share, or the whole on an invitation where only they pay. */
export const invitedMovePrice = (bothPay: boolean, outposts: number): number =>
  priceWithOutposts(bothPay ? INVITE_BASE : LEGACY_INVITE_BASE, outposts);

/** "30,300,000 of each resource". */
export const movePriceText = (price: number): string =>
  `${price.toLocaleString("en-US")} of each resource`;

/**
 * Why a price on this base is what it is, naming the outposts counted in it:
 * "30M + 1% for each of your 11 outposts".
 */
export const movePriceReason = (base: number, price: number): string => {
  const outposts = Math.round((price - base) / (base / 100));
  const each =
    outposts < 1
      ? "each outpost you own"
      : outposts === 1
        ? "your 1 outpost"
        : `each of your ${outposts.toLocaleString("en-US")} outposts`;
  return `${base / 1_000_000}M + 1% for ${each}`;
};

/**
 * What the player can store, when that is why they cannot pay: the smallest
 * storage among the resources they are short of, if it is below the price.
 * Null when they can pay, or only need to collect more.
 *
 * @param held - Their pool: `r1`..`r4` and the most each may reach by collecting, `r1max`..`r4max`.
 */
export const storageBelowPrice = (
  held: Readonly<Record<string, unknown>> | null | undefined,
  price: number,
): number | null => {
  const caps = ["r1", "r2", "r3", "r4"]
    .filter((key) => !(Number(held?.[key] ?? 0) >= price))
    .map((key) => Number(held?.[`${key}max`] ?? 0))
    .filter((cap) => cap > 0 && cap < price);
  return caps.length > 0 ? Math.min(...caps) : null;
};

/** "The move costs 33,300,000 of each resource, but you can store only 23,050,000 of each." */
export const storageBelowText = (what: string, price: number, storage: number): string =>
  `${what} costs ${movePriceText(price)}, but you can store only ` +
  `${storage.toLocaleString("en-US")} of each.`;
