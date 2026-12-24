import type { YardBuilding } from "@/game/yard/yardModel";

/**
 * The Christmas present, building **170** (beta 13, one time only,
 * `docs/design/christmas-present.md`): waits east of a listed player's main
 * yard with a letter from the tribe they attacked most, and lets a giant
 * Pokey out when it is unwrapped. The server places it, fights the fight and
 * takes it away, as it does the Trojan Horse; these are the bits the yard and
 * the raid scene share, and its words.
 *
 * Mirrors `server/src/game-data/buildingFootprints.ts`'s `CHRISTMAS_GIFT_TYPE`.
 */
export const CHRISTMAS_GIFT_TYPE = 170;

/** The marker a landed present's fight carries in place of a tribe (`raidSchedule.ts` `GIFT_TRIBE`). */
export const GIFT_TRIBE = "gift";

/** What jumps out, for the sheets to fetch early (`raidSheets.ts`). */
export const GIFT_ROSTER: readonly string[] = ["C1"];

/** The present on this yard, or null when it holds none. */
export const findChristmasGift = (buildings: readonly YardBuilding[]): YardBuilding | null =>
  buildings.find((building) => building.type === CHRISTMAS_GIFT_TYPE) ?? null;

/** The letter window's title. */
export const GIFT_TITLE = "A Christmas Present";

/** The letter, the owner's words (24 Dec 2026). */
export const giftLetterText = (playerName: string, tribe: string): string =>
  `Dear ${playerName}, here's a Christmas Present from us. Merry Christmas from the ${tribe} tribe`;

/** Its one button. */
export const UNWRAP_NOW = "Unwrap now";

/** The banner while the wrapping comes off, before the fight's own "Don't Panic!". */
export const GIFT_BANNER = "Surprise! It's a giant Pokey!";
export const GIFT_BANNER_MS = 2_000;

/** The result's headline when the yard held. */
export const GIFT_GOOD_DEFENCE = "You successfully defended your yard from the giant Pokey in your Christmas present";

export const GIFT_UNWRAP_FAILED = "Could not unwrap the present. Try again.";
