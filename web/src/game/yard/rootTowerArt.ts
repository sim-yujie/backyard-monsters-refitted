import type { ArtRow } from "./buildingArtData";
import type { TierArt, TierStrike } from "./buildingArtTiers";
import { ROOT_FOOTPRINT, ROOT_HP, ROOT_TOWER_NAME, ROOT_TOWER_TYPE } from "@/game/combat/rules/brukkarg";

/**
 * The pictures of the Strangler Vine (`brukkarg.ts`, type 170), Brukkarg's own
 * tower in yards 903 to 905: one look for all its levels, painted for Modern
 * (`t1`) and Classic (`c1`). Sizes, offsets and speeds are in
 * `web/tools/root-tower/README.md`.
 */
const FOLDER = "buildings/stranglervine/";

/**
 * Its throw: lean back, wind up, whip out, hit, held, and three cells back up.
 * On the hit's first tick the vines burst up round the monster (`RootsFx`).
 */
const strike = (file: string, x: number, y: number, height: number): TierStrike => ({
  strip: [file, x, y, 84, height, 8],
  ticks: [3, 2, 2, 3, 3, 2, 3, 2],
  hitCell: 3,
});

const RUIN = ["shadow.t1.destroyed.jpg", -41, 38] as const;
const WORN = ["shadow.t1.damaged.jpg", -40, 20] as const;

const MODERN: TierArt = {
  from: 1,
  top: ["top.t1@2x.webp", -41, -81],
  shadow: ["shadow.t1.jpg", -40, 12],
  lift: 0,
  anim: {
    strip: ["anim.t1@2x.webp", -31, -83, 70, 64, 24],
    body: ["body.t1@2x.webp", -41, -81],
    strike: strike("fire.t1@2x.webp", -41, -84, 88),
    calm: true,
  },
  damaged: { top: ["top.t1.damaged@2x.webp", -41, -55], shadow: WORN },
  destroyed: { top: ["top.t1.destroyed@2x.webp", -42, 7], shadow: RUIN },
};

const CLASSIC: TierArt = {
  from: 1,
  top: ["top.c1@2x.webp", -41, -80],
  shadow: ["shadow.t1.jpg", -40, 12],
  lift: 0,
  anim: {
    strip: ["anim.c1@2x.webp", -31, -83, 70, 64, 24],
    body: ["body.c1@2x.webp", -41, -80],
    strike: strike("fire.c1@2x.webp", -40, -85, 90),
    calm: true,
  },
  damaged: { top: ["top.c1.damaged@2x.webp", -41, -54], shadow: WORN },
  destroyed: { top: ["top.c1.destroyed@2x.webp", -42, 7], shadow: RUIN },
};

/** Both looks throw at the same speed. */
export const VINE_STRIKE = MODERN.anim!.strike!;

export const ROOT_TOWER_ART: Readonly<Record<number, readonly TierArt[]>> = { [ROOT_TOWER_TYPE]: [MODERN] };
export const ROOT_TOWER_CLASSIC_ART: Readonly<Record<number, readonly TierArt[]>> = { [ROOT_TOWER_TYPE]: [CLASSIC] };

/** Its row in the building tables, which has no Flash art to fall back on: the Modern stills. */
export const ROOT_TOWER_ROWS: readonly ArtRow[] = [
  [ROOT_TOWER_TYPE, ROOT_TOWER_NAME, FOLDER, [
    [1, MODERN.top, MODERN.damaged!.top, MODERN.destroyed!.top, MODERN.shadow!, WORN, RUIN],
  ], ROOT_HP, ROOT_FOOTPRINT],
];
