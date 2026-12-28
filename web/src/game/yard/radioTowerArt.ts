import type { TierArt } from "./buildingArtTiers";

/**
 * The Radio Tower's (type 113) Modern look: Flash's tower repainted part for
 * part (owner, 28 Dec 2026: painted, "a static tower with no animation"),
 * whole, damaged and destroyed. The wooden board stands on the same spot in all
 * three, where Flash's does (corners 40 either side of the origin, its front
 * corner 61 below it), so nothing moves when the state changes. Still, as
 * Flash's is; the Classic look keeps Flash's pictures.
 */
export const RADIO_TOWER_TYPE = 113;

export const RADIO_TOWER_ART: Readonly<Record<number, readonly TierArt[]>> = {
  [RADIO_TOWER_TYPE]: [
    { from: 1, top: ["top.t1@2x.webp", -41, -79], shadow: ["shadow.t1.jpg", -41, 19], lift: 0,
      damaged: { top: ["top.t1.damaged@2x.webp", -41, -79], shadow: ["shadow.t1.damaged.jpg", -41, 19] },
      destroyed: { top: ["top.t1.destroyed@2x.webp", -41, 11], shadow: ["shadow.t1.destroyed.jpg", -41, 11] } },
  ],
};
