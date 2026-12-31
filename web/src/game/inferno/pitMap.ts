import { artUrl } from "@/artUrl";

/**
 * The Cinder Pit's map (beta 12, round 2: owner, desk pit-pick, 13 Dec 2026:
 * "Its meant to be a game. Do it drawing based similar to the inferno
 * descent"). Codex sol painted three takes and ranked them; this is its first,
 * "The Spiral Well": a well cut open, a stair spiralling down past the ten
 * floors' landings to Gobbard's cage at the bottom. Every ten floors have their
 * own painting (owner, 1 Jan 2027), in Modern and Classic, the landings on the
 * same spots in all.
 *
 * Spots are pixels on the 1024 x 1536 painting; the window draws the map at
 * its own width and places each floor's badge by percentage.
 */

export const PIT_MAP_SIZE = { width: 1024, height: 1536 } as const;

/** The depths with their own painting: floors 1-10, 11-20 (bone halls), 21-30 (black glass), 31-40 (the furnace). */
export const PIT_DEPTHS = 4;

/** The painting of a depth (0 = floors 1-10) in the look in use; below the last one it repeats. */
export const pitMapArt = (classic: boolean, depth = 0): string => {
  const at = Math.min(Math.max(depth, 0), PIT_DEPTHS - 1);
  return artUrl(`${import.meta.env.BASE_URL}ui/pit/pit-map-${at > 0 ? `${at + 1}-` : ""}${classic ? "classic" : "modern"}.webp`);
};

/** The floor badge's picture for a state and look (painted by sol; the number is drawn over it). */
export const pitBadgeArt = (state: "next" | "cleared" | "locked", classic: boolean): string =>
  artUrl(`${import.meta.env.BASE_URL}ui/pit/badge-${state}-${classic ? "classic" : "modern"}.webp`);

/** The middle of each floor's landing, floor 1 first. */
export const PIT_FLOOR_SPOTS: readonly { readonly x: number; readonly y: number }[] = [
  { x: 285, y: 238 },
  { x: 772, y: 348 },
  { x: 262, y: 465 },
  { x: 765, y: 562 },
  { x: 270, y: 678 },
  { x: 772, y: 780 },
  { x: 247, y: 870 },
  { x: 772, y: 982 },
  { x: 307, y: 1102 },
  { x: 750, y: 1177 },
];

/** Gobbard's shape behind the cage's bars, cut to {@link PIT_CAGE_BOX}. */
export const pitCageArt = (classic: boolean): string => artUrl(`${import.meta.env.BASE_URL}ui/pit/pit-cage-${classic ? "classic" : "modern"}.webp`);

/** Where {@link pitCageArt} lies on the painting. */
export const PIT_CAGE_BOX = { x: 370, y: 1290, width: 290, height: 180 } as const;

/** Gobbard's cage at the bottom. */
export const PIT_LAIR_SPOT = { x: 512, y: 1350 } as const;

/** A spot as CSS percentages of the map. */
export const pitSpotPercent = (spot: { readonly x: number; readonly y: number }): { left: string; top: string } => ({
  left: `${+((spot.x / PIT_MAP_SIZE.width) * 100).toFixed(3)}%`,
  top: `${+((spot.y / PIT_MAP_SIZE.height) * 100).toFixed(3)}%`,
});
