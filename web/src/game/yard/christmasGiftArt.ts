import type { ArtLevel } from "./buildingArtData";
import type { TierArt } from "./buildingArtTiers";

/**
 * The Christmas present that stands outside a yard (beta 13, one time only):
 * a big red box with a gold bow, air holes and a few Pokey spikes through its
 * paper. Painted by Codex (`art-samples/christmas-gift/`), about the Trojan
 * Horse's size and standing on its footprint as the horse does.
 *
 * "Destroyed" is the box after it is unwrapped: torn open and empty, its lid
 * leaning on the back. The box stands on the same spot in both, so one can
 * take the other's place. The two looks share their shadows.
 */

/** Its folder, for its art row. */
export const CHRISTMAS_GIFT_FOLDER = "buildings/christmasgift/";

/** The Classic look, as an art row's levels. */
export const CHRISTMAS_GIFT_LEVELS: readonly ArtLevel[] = [
  [1, ["closed@2x.png", -71, -69], null, ["open@2x.png", -73, -76],
    ["closed-shadow.jpg", -72, 4], null, ["open-shadow.jpg", -72, 4]],
];

/** The Modern look. */
export const CHRISTMAS_GIFT_MODERN_ART: readonly TierArt[] = [
  { from: 1, top: ["closed.modern@2x.webp", -71, -70], shadow: ["closed-shadow.jpg", -72, 4], lift: 0,
    destroyed: { top: ["open.modern@2x.webp", -73, -76], shadow: ["open-shadow.jpg", -72, 4] } },
];
