/**
 * What moving a main yard costs on Map Room 2, shared by the server, which
 * charges it, and the web client, which shows it before the player confirms.
 * One source here and one byte-for-byte copy at
 * `server/src/game-rules/maproom/`, written by
 * `web/tools/sync-combat-rules.mjs`.
 *
 * Flat prices, the same for everyone: an amount of EACH of the four
 * resources, or Shiny instead, as the payer chooses. (Beta 13 to patch 13.7
 * asked 1% more for every outpost owned, in resources only.)
 *
 * Pure: no imports, no clock, nothing from either tree.
 */

/** The two ways to pay for a move. */
export type MovePayment = "resources" | "shiny";

/** What a move costs: this much of each resource, or this much Shiny. */
export type MovePrice = Readonly<Record<MovePayment, number>>;

/** Moving onto one's own outpost (`PopupRelocateMe.as:65-66`). */
export const OWN_MOVE_PRICE: MovePrice = { resources: 30_000_000, shiny: 1_500 };

/** An invitation to move: each side's own share. */
export const INVITE_PRICE: MovePrice = { resources: 15_000_000, shiny: 750 };

/**
 * An invitation sent before both sides paid: the invited player alone pays
 * this (`MapRoom.as:271-272`).
 */
export const LEGACY_INVITE_PRICE: MovePrice = { resources: 10_000_000, shiny: 1_200 };

/** What the invited player pays: their share, or the whole on an invitation where only they pay. */
export const invitedMovePrice = (bothPay: boolean): MovePrice =>
  bothPay ? INVITE_PRICE : LEGACY_INVITE_PRICE;

/** "30,000,000 of each resource" or "1,500 Shiny". */
export const movePriceText = (amount: number, payment: MovePayment = "resources"): string =>
  `${amount.toLocaleString("en-US")} ${payment === "shiny" ? "Shiny" : "of each resource"}`;

/**
 * Whether the player's storage is why they cannot pay: they are short of a
 * resource, and collecting more could never reach the price.
 *
 * @param held - Their pool, `r1`..`r4`.
 * @param storage - The most of each they can store, worked out from their silos and outposts
 *   (`storageCap`, `storageCapOf`; the `r1max` in a save can be out of date). 0 when not known.
 */
export const storageTooSmall = (
  held: Readonly<Record<string, unknown>> | null | undefined,
  price: number,
  storage: number,
): boolean =>
  storage > 0 &&
  storage < price &&
  ["r1", "r2", "r3", "r4"].some((key) => !(Number(held?.[key] ?? 0) >= price));

/** "The move costs 30,000,000 of each resource, but you can store only 23,050,000 of each." */
export const storageBelowText = (what: string, price: number, storage: number): string =>
  `${what} costs ${movePriceText(price)}, but you can store only ` +
  `${storage.toLocaleString("en-US")} of each.`;
