import type { ArtRow } from "./buildingArtData";
import type { TierArt } from "./buildingArtTiers";
import { ROOT_FOOTPRINT, ROOT_HP, ROOT_TOWER_NAME, ROOT_TOWER_TYPE } from "@/game/combat/rules/brukkarg";

/**
 * The pictures of the rooting tower, "Strangler Vine" in the game (`brukkarg.ts`, type 170), the same in both looks
 * and at every level. It stands only in Brukkarg War's yards 903 to 905.
 *
 * PLACEHOLDER, until the painted tower is picked. To swap it: save the painted
 * files over `server/public/assets/buildings/roottower/` (or change the names
 * here), put each picture's top-left corner here, measured from the
 * footprint's top corner in world px, then run
 * `web/tools/building-copies/make_copies.py` for the smaller copies. The
 * placeholder is drawn by `web/tools/root-tower/make_placeholder.py`.
 */
const FOLDER = "buildings/roottower/";
const LEFT = -42;
const TOP = -62;

export const ROOT_TOWER_ROWS: readonly ArtRow[] = [
  [ROOT_TOWER_TYPE, ROOT_TOWER_NAME, FOLDER, [
    [1, ["top.t1@2x.webp", LEFT, TOP], ["top.t1.damaged@2x.webp", LEFT, TOP], ["top.t1.destroyed@2x.webp", LEFT, TOP], ["shadow.t1.jpg", LEFT, TOP], ["shadow.t1.damaged.jpg", LEFT, TOP], ["shadow.t1.destroyed.jpg", LEFT, TOP]],
  ], ROOT_HP, ROOT_FOOTPRINT],
];

const LOOKS: readonly TierArt[] = [
  { from: 1,
    top: ["top.t1@2x.webp", LEFT, TOP],
    shadow: ["shadow.t1.jpg", LEFT, TOP],
    lift: 0,
    damaged: { top: ["top.t1.damaged@2x.webp", LEFT, TOP], shadow: ["shadow.t1.damaged.jpg", LEFT, TOP] },
    destroyed: { top: ["top.t1.destroyed@2x.webp", LEFT, TOP], shadow: ["shadow.t1.destroyed.jpg", LEFT, TOP] } },
];

export const ROOT_TOWER_ART: Readonly<Record<number, readonly TierArt[]>> = { [ROOT_TOWER_TYPE]: LOOKS };
/** The Classic look's own: today the same pictures. */
export const ROOT_TOWER_CLASSIC_ART: Readonly<Record<number, readonly TierArt[]>> = { [ROOT_TOWER_TYPE]: LOOKS };
