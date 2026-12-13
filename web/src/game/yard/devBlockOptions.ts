import type { TierArt } from "./buildingArtTiers";

/**
 * DEV ONLY, for the owner's pick of the Inferno Block 4-5 look (art/inferno-yard-art, round 2, 13 Dec 2026): with
 * `?blocks=b` (b, c, d or e) in the address of a dev build, an Inferno yard's Blocks (17) at levels 4 and 5 show that
 * option's pictures (`buildings/iwalls/options/`) in place of the wired look ("a", the current Rising Forge, is what
 * shows without the switch). Off in production builds and when the address has no `blocks`. Made by
 * `art-samples/b12-iblock/blocks-r2/make_game.py`; once the owner picks, the pick is wired as the real look and this
 * file and the options folder go.
 * Round 3 (13 Dec 2026, owner: "4 and 5 look too similar"): `?blocks=l1`, `l2` or `l3` shows a whole new ladder,
 * where Blocks 4 and 5 each change material and silhouette (`art-samples/b12-iblock/blocks-r3/make_game.py`).
 * Round 4 (13 Dec 2026, owner: "the tier 3 walls are the coolest. Possible to make it better?"): `?blocks=l3a` or
 * `l3b` shows Ladder 3 polished (`art-samples/b12-iblock/blocks-r4/make_game.py`).
 */
const OPTIONS: Readonly<Record<string, { modern: readonly TierArt[]; classic: readonly TierArt[] }>> = {
  // OPTIONS-DATA (make_game.py)
  // B Furnace Grille
  b: {
    modern: [
      { from: 4, top: ["options/top.b4@2x.webp", -20, -25], shadow: ["shadow.3d4.jpg", -21, -4], lift: 0, destroyed: { top: ["top.3d4.destroyed@2x.webp", -20, -6], shadow: ["shadow.3d4.destroyed.jpg", -17, 7] } },
      { from: 5, top: ["options/top.b5@2x.webp", -20, -26], shadow: ["shadow.3d4.jpg", -21, -4], lift: 0, destroyed: { top: ["top.3d4.destroyed@2x.webp", -20, -6], shadow: ["shadow.3d4.destroyed.jpg", -17, 7] } },
    ],
    classic: [
      { from: 4, top: ["options/top.kb4.png", -20, -25], shadow: ["shadow.3.v2.jpg", -20, -1], lift: 0, destroyed: { top: ["top.k4.destroyed.png", -20, -6], shadow: ["shadow.3.v2.jpg", -20, -1] } },
      { from: 5, top: ["options/top.kb5.png", -20, -26], shadow: ["shadow.3.v2.jpg", -20, -1], lift: 0, destroyed: { top: ["top.k4.destroyed.png", -20, -6], shadow: ["shadow.3.v2.jpg", -20, -1] } },
    ],
  },
  // C Iron Bastion
  c: {
    modern: [
      { from: 4, top: ["options/top.c4@2x.webp", -20, -27], shadow: ["shadow.3d4.jpg", -21, -4], lift: 0, destroyed: { top: ["top.3d4.destroyed@2x.webp", -20, -6], shadow: ["shadow.3d4.destroyed.jpg", -17, 7] } },
      { from: 5, top: ["options/top.c5@2x.webp", -21, -32], shadow: ["shadow.3d4.jpg", -21, -4], lift: 0, destroyed: { top: ["top.3d4.destroyed@2x.webp", -20, -6], shadow: ["shadow.3d4.destroyed.jpg", -17, 7] } },
    ],
    classic: [
      { from: 4, top: ["options/top.kc4.png", -20, -27], shadow: ["shadow.3.v2.jpg", -20, -1], lift: 0, destroyed: { top: ["top.k4.destroyed.png", -20, -6], shadow: ["shadow.3.v2.jpg", -20, -1] } },
      { from: 5, top: ["options/top.kc5.png", -21, -32], shadow: ["shadow.3.v2.jpg", -20, -1], lift: 0, destroyed: { top: ["top.k4.destroyed.png", -20, -6], shadow: ["shadow.3.v2.jpg", -20, -1] } },
    ],
  },
  // D Hall Forge
  d: {
    modern: [
      { from: 4, top: ["options/top.d4@2x.webp", -20, -26], shadow: ["shadow.3d4.jpg", -21, -4], lift: 0, destroyed: { top: ["top.3d4.destroyed@2x.webp", -20, -6], shadow: ["shadow.3d4.destroyed.jpg", -17, 7] } },
      { from: 5, top: ["options/top.d5@2x.webp", -20, -31], shadow: ["shadow.3d4.jpg", -21, -4], lift: 0, destroyed: { top: ["top.3d4.destroyed@2x.webp", -20, -6], shadow: ["shadow.3d4.destroyed.jpg", -17, 7] } },
    ],
    classic: [
      { from: 4, top: ["options/top.kd4.png", -20, -26], shadow: ["shadow.3.v2.jpg", -20, -1], lift: 0, destroyed: { top: ["top.k4.destroyed.png", -20, -6], shadow: ["shadow.3.v2.jpg", -20, -1] } },
      { from: 5, top: ["options/top.kd5.png", -20, -31], shadow: ["shadow.3.v2.jpg", -20, -1], lift: 0, destroyed: { top: ["top.k4.destroyed.png", -20, -6], shadow: ["shadow.3.v2.jpg", -20, -1] } },
    ],
  },
  // E Ember Obsidian
  e: {
    modern: [
      { from: 4, top: ["options/top.e4@2x.webp", -19, -26], shadow: ["shadow.3d4.jpg", -21, -4], lift: 0, destroyed: { top: ["top.3d4.destroyed@2x.webp", -20, -6], shadow: ["shadow.3d4.destroyed.jpg", -17, 7] } },
      { from: 5, top: ["options/top.e5@2x.webp", -20, -29], shadow: ["shadow.3d4.jpg", -21, -4], lift: 0, destroyed: { top: ["top.3d4.destroyed@2x.webp", -20, -6], shadow: ["shadow.3d4.destroyed.jpg", -17, 7] } },
    ],
    classic: [
      { from: 4, top: ["options/top.ke4.png", -19, -26], shadow: ["shadow.3.v2.jpg", -20, -1], lift: 0, destroyed: { top: ["top.k4.destroyed.png", -20, -6], shadow: ["shadow.3.v2.jpg", -20, -1] } },
      { from: 5, top: ["options/top.ke5.png", -20, -29], shadow: ["shadow.3.v2.jpg", -20, -1], lift: 0, destroyed: { top: ["top.k4.destroyed.png", -20, -6], shadow: ["shadow.3.v2.jpg", -20, -1] } },
    ],
  },
  // LADDERS-DATA (blocks-r3/make_game.py)
  // Ladder 1: Bone to Magma (round 3)
  l1: {
    modern: [
      { from: 4, top: ["options/top.l14@2x.webp", -20, -28], shadow: ["shadow.3d4.jpg", -21, -4], lift: 0, destroyed: { top: ["top.3d4.destroyed@2x.webp", -20, -6], shadow: ["shadow.3d4.destroyed.jpg", -17, 7] } },
      { from: 5, top: ["options/top.l15@2x.webp", -20, -28], shadow: ["shadow.3d4.jpg", -21, -4], lift: 0, destroyed: { top: ["top.3d4.destroyed@2x.webp", -20, -6], shadow: ["shadow.3d4.destroyed.jpg", -17, 7] } },
    ],
    classic: [
      { from: 4, top: ["options/top.kl14.png", -20, -28], shadow: ["shadow.3.v2.jpg", -20, -1], lift: 0, destroyed: { top: ["top.k4.destroyed.png", -20, -6], shadow: ["shadow.3.v2.jpg", -20, -1] } },
      { from: 5, top: ["options/top.kl15.png", -20, -28], shadow: ["shadow.3.v2.jpg", -20, -1], lift: 0, destroyed: { top: ["top.k4.destroyed.png", -20, -6], shadow: ["shadow.3.v2.jpg", -20, -1] } },
    ],
  },
  // Ladder 2: Teal stone to Red-hot iron (round 3)
  l2: {
    modern: [
      { from: 4, top: ["options/top.l24@2x.webp", -20, -24], shadow: ["shadow.3d4.jpg", -21, -4], lift: 0, destroyed: { top: ["top.3d4.destroyed@2x.webp", -20, -6], shadow: ["shadow.3d4.destroyed.jpg", -17, 7] } },
      { from: 5, top: ["options/top.l25@2x.webp", -19, -27], shadow: ["shadow.3d4.jpg", -21, -4], lift: 0, destroyed: { top: ["top.3d4.destroyed@2x.webp", -20, -6], shadow: ["shadow.3d4.destroyed.jpg", -17, 7] } },
    ],
    classic: [
      { from: 4, top: ["options/top.kl24.png", -20, -24], shadow: ["shadow.3.v2.jpg", -20, -1], lift: 0, destroyed: { top: ["top.k4.destroyed.png", -20, -6], shadow: ["shadow.3.v2.jpg", -20, -1] } },
      { from: 5, top: ["options/top.kl25.png", -19, -27], shadow: ["shadow.3.v2.jpg", -20, -1], lift: 0, destroyed: { top: ["top.k4.destroyed.png", -20, -6], shadow: ["shadow.3.v2.jpg", -20, -1] } },
    ],
  },
  // Ladder 3: Deepstone to Sunforge (round 3)
  l3: {
    modern: [
      { from: 4, top: ["options/top.l34@2x.webp", -19, -27], shadow: ["shadow.3d4.jpg", -21, -4], lift: 0, destroyed: { top: ["top.3d4.destroyed@2x.webp", -20, -6], shadow: ["shadow.3d4.destroyed.jpg", -17, 7] } },
      { from: 5, top: ["options/top.l35@2x.webp", -19, -25], shadow: ["shadow.3d4.jpg", -21, -4], lift: 0, destroyed: { top: ["top.3d4.destroyed@2x.webp", -20, -6], shadow: ["shadow.3d4.destroyed.jpg", -17, 7] } },
    ],
    classic: [
      { from: 4, top: ["options/top.kl34.png", -19, -27], shadow: ["shadow.3.v2.jpg", -20, -1], lift: 0, destroyed: { top: ["top.k4.destroyed.png", -20, -6], shadow: ["shadow.3.v2.jpg", -20, -1] } },
      { from: 5, top: ["options/top.kl35.png", -19, -25], shadow: ["shadow.3.v2.jpg", -20, -1], lift: 0, destroyed: { top: ["top.k4.destroyed.png", -20, -6], shadow: ["shadow.3.v2.jpg", -20, -1] } },
    ],
  },
  // TAKES-DATA (blocks-r4/make_game.py)
  // Ladder 3 polished, l3a, take C: Verdigris Deepstone to Obsidian Sunforge, second pass, round 4
  l3a: {
    modern: [
      { from: 4, top: ["options/top.l3a4@2x.webp", -19, -27], shadow: ["shadow.3d4.jpg", -21, -4], lift: 0, destroyed: { top: ["top.3d4.destroyed@2x.webp", -20, -6], shadow: ["shadow.3d4.destroyed.jpg", -17, 7] } },
      { from: 5, top: ["options/top.l3a5@2x.webp", -20, -27], shadow: ["shadow.3d4.jpg", -21, -4], lift: 0, destroyed: { top: ["top.3d4.destroyed@2x.webp", -20, -6], shadow: ["shadow.3d4.destroyed.jpg", -17, 7] } },
    ],
    classic: [
      { from: 4, top: ["options/top.kl3a4.png", -19, -27], shadow: ["shadow.3.v2.jpg", -20, -1], lift: 0, destroyed: { top: ["top.k4.destroyed.png", -20, -6], shadow: ["shadow.3.v2.jpg", -20, -1] } },
      { from: 5, top: ["options/top.kl3a5.png", -20, -27], shadow: ["shadow.3.v2.jpg", -20, -1], lift: 0, destroyed: { top: ["top.k4.destroyed.png", -20, -6], shadow: ["shadow.3.v2.jpg", -20, -1] } },
    ],
  },
  // Ladder 3 polished, l3b, take B: Banded Deepstone to Red Sunforge, second pass, round 4
  l3b: {
    modern: [
      { from: 4, top: ["options/top.l3b4@2x.webp", -19, -28], shadow: ["shadow.3d4.jpg", -21, -4], lift: 0, destroyed: { top: ["top.3d4.destroyed@2x.webp", -20, -6], shadow: ["shadow.3d4.destroyed.jpg", -17, 7] } },
      { from: 5, top: ["options/top.l3b5@2x.webp", -20, -25], shadow: ["shadow.3d4.jpg", -21, -4], lift: 0, destroyed: { top: ["top.3d4.destroyed@2x.webp", -20, -6], shadow: ["shadow.3d4.destroyed.jpg", -17, 7] } },
    ],
    classic: [
      { from: 4, top: ["options/top.kl3b4.png", -19, -28], shadow: ["shadow.3.v2.jpg", -20, -1], lift: 0, destroyed: { top: ["top.k4.destroyed.png", -20, -6], shadow: ["shadow.3.v2.jpg", -20, -1] } },
      { from: 5, top: ["options/top.kl3b5.png", -20, -25], shadow: ["shadow.3.v2.jpg", -20, -1], lift: 0, destroyed: { top: ["top.k4.destroyed.png", -20, -6], shadow: ["shadow.3.v2.jpg", -20, -1] } },
    ],
  },
};

let asked: string | null | undefined;

const option = (): string | null => {
  if (!import.meta.env.DEV || typeof location === "undefined") return null;
  if (asked === undefined) asked = new URLSearchParams(location.search).get("blocks")?.toLowerCase() ?? null;
  return asked;
};

/** The dev switch's Block picture for `level` (4 or 5) in the given look, or null when the switch is off. */
export const devBlockOption = (level: number, classic: boolean): TierArt | null => {
  const pick = option();
  const looks = pick ? OPTIONS[pick] : undefined;
  if (!looks || level < 4) return null;
  let chosen: TierArt | null = null;
  for (const tier of classic ? looks.classic : looks.modern) if (tier.from <= level) chosen = tier;
  return chosen;
};
