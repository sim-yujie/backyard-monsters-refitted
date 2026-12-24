import type { ArtLevel } from "./buildingArtData";
import type { TierArt } from "./buildingArtTiers";

/**
 * The Christmas present that stands outside a yard (beta 13, one time only):
 * a neatly wrapped red box with a gold bow, on a wooden cart with a tow rope
 * (owner, 24 Dec 2026: nothing on it hints at the trap). Painted by Codex
 * (`art-samples/christmas-gift/`, `make_cart.py`), about the Trojan Horse's
 * size and standing on its footprint as the horse does.
 *
 * "Destroyed" is the box after it is unwrapped: torn open and empty, its lid
 * leaning on the back. The cart stands on the same spot in both, so one can
 * take the other's place. The two looks share their shadows.
 */

/** Its folder, for its art row. */
export const CHRISTMAS_GIFT_FOLDER = "buildings/christmasgift/";

/** The Classic look, as an art row's levels. */
export const CHRISTMAS_GIFT_LEVELS: readonly ArtLevel[] = [
  [1, ["closed@2x.png", -73, -73], null, ["open@2x.png", -73, -84],
    ["closed-shadow.jpg", -69, 3], null, ["open-shadow.jpg", -69, 3]],
];

/** The Modern look. */
export const CHRISTMAS_GIFT_MODERN_ART: readonly TierArt[] = [
  { from: 1, top: ["closed.modern@2x.webp", -73, -76], shadow: ["closed-shadow.jpg", -69, 3], lift: 0,
    destroyed: { top: ["open.modern@2x.webp", -73, -86], shadow: ["open-shadow.jpg", -69, 3] } },
];
