import { classicLook } from "@/game/classicLook";
import { runeLevelOf } from "@/game/combat/rules";
import { artUrl } from "../../artUrl";
import { runesIn } from "./brimstoneRunes";
import type { YardKind } from "./buildingCosts";

/**
 * The Brimstone rune's look on the Inferno yard (beta 12; owner, Review Desk
 * 12 Dec 2026, look "A4"): a Sigil Ring, a glowing rune circle burned into the
 * ground under the building, with four level marks on its front arc that
 * light up one per rune level, left to right, so the level reads at a glance.
 * The ring grows a little with the level and gains bands (one thin line at
 * rune 1, three bands at rune 4).
 *
 * Painted by Codex sol, one picture per level and look
 * (`art-samples/brimstone-runes/`). Each is the glow alone on black, drawn
 * with additive light in the yard's rune layer (`YardBuildings.runes`, over
 * the shadows and under every building), so the building covers the ring's
 * back and the front arc with its marks shows in front of it, as a mark on the
 * ground would. Two sizes of each: `l` for the Under Hall's 160 footprint,
 * `s` for the 70 and 80 ones, so neither is shrunk far below its pixels.
 *
 * No letters, ever (owner, 31 Dec 2026): the painted marks looked like Norse
 * runes, several of which hate groups use, so the rings now carry flame drops,
 * dots and small circles (`safe_marks.py`, the `.v2` pictures).
 *
 * Every picture is twice as wide as it is tall (the footprint diamond's
 * ellipse) with the ring's outer edge at {@link RUNE_FILL} of its width, so a
 * ring's on-screen size is the footprint's width times {@link RUNE_REACH}.
 *
 * Each ring stays inside its own footprint (owner, Review Desk 13 Dec 2026:
 * "Smaller", rings overlapped on a crowded yard): the biggest ellipse that
 * fits a footprint diamond is {@link RUNE_MAX_REACH} of its width, and
 * footprints never overlap, so neither do two buildings' rings; side by side
 * at rune 4 their edges just touch (only the faint glow past the edge meets).
 */

const ASSET_ROOT = artUrl("/assets/buildings/brimstonerunes/");

/** The types a rune can go on (the cost tables' Inferno fortify ladders), by picture size. */
const SIZES: Readonly<Record<number, "s" | "l">> = {
  14: "l", // Under Hall
  6: "s", // Resource Pod
  21: "s", // Sharpshooter Tower
  129: "s", // Quake Tower
  130: "s", // Blast Tower
  132: "s", // Magma Tower
};

/** The ring's outer edge across a picture, as a share of the picture's width. */
export const RUNE_FILL = 0.84;

/** The widest ellipse inside a footprint diamond, as a share of its box's width (1/√2). */
export const RUNE_MAX_REACH = Math.SQRT1_2;

/**
 * The ring's outer width as a share of the footprint box's width, by rune 1
 * to 4: each inside {@link RUNE_MAX_REACH} (was 0.86 to 1.04 before 13 Dec).
 */
export const RUNE_REACH: readonly number[] = [0.64, 0.66, 0.68, 0.7];

export interface RuneArt {
  readonly url: string;
  /** The picture's drawn size, world px, centred on the footprint's centre. */
  readonly width: number;
  readonly height: number;
}

/**
 * The ring under a building of `type` whose `fort` is `fort`, in a yard of
 * `kind` with a footprint box `boxWidth` wide, or null: none off the Inferno
 * (there `fort` is Fortify, `fortArt.ts`), none without a rune, none on a
 * type that never takes one. Classic or Modern by the look.
 */
export const runeArtFor = (
  type: number,
  fort: number,
  kind: YardKind | undefined,
  boxWidth: number,
): RuneArt | null => {
  if (!runesIn(kind)) return null;
  const size = SIZES[type];
  const level = runeLevelOf(fort);
  if (!size || level === 0) return null;
  const look = classicLook() ? "classic" : "modern";
  const width = (boxWidth * (RUNE_REACH[level - 1] ?? 1)) / RUNE_FILL;
  return {
    url: `${ASSET_ROOT}sigil${level}-${size}.${look}.v2@2x.webp`,
    width,
    height: width / 2,
  };
};

/**
 * The whole rune layer's alpha `seconds` into a slow pulse: a gentle breath
 * between 0.88 and 1, one every 2.6 s, shallow so the lit marks stay easy to
 * count (sol's note, 13 Dec). One number for every ring, so the pulse
 * costs one property a frame however many runes the yard has.
 */
export const runePulse = (seconds: number): number =>
  0.94 + 0.06 * Math.sin((seconds * 2 * Math.PI) / 2.6);
