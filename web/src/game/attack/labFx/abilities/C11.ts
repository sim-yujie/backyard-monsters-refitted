import { PROJECT_X_ID } from "@/game/combat/rules";
import { defineLabFx } from "../kit";
import { playArea, type AreaKit } from "./area";

/**
 * C11 Project X, "Acid Spores": when it dies, acid of 1x, 2x or 3x its
 * damage within 60 px, falling to a fifth at the edge: the other side's
 * ground monsters, and buildings if it attacked (`specialMoves.ts`). The
 * engine sends its `death`, then `splash{moveId C11, radius 60, hits}`.
 * Drawn (`area.ts`): a spore pod rupturing (a four-frame flipbook: swell,
 * burst, froth, wisps) over an acid splat ring filling the true reach; from
 * level 2 two slime globs thrown; at level 3 two violet spore pods and a
 * spore dart at the first thing it hit. Today's 60 px yellow rings go; its
 * death splat stays. After neon's footage round: the ring pops right out to
 * the true edge over a darker ink (#1E3302 / Classic #25360C), the glow sits
 * behind the rupture and faint, the slime and pods land out past the burst.
 * Lead's fix round (1 Dec): the ring was hidden under walls and death smoke
 * on the ground layer; it now draws in the layer over the smoke (`top`).
 *
 * Colours: Radioactive Chartreuse with violet (neon's plan). Pieces: sol's
 * rupture (row 2), slime (take 2) and pod (take 3), two-look solid
 * paintings, neon's picks; the shared splat ring (take a) and needle.
 */
export const PROJECT_X_B: AreaKit = {
  sheet: {
    cells: ["spore1", "spore2", "spore3", "spore4", "pool", "dart", "slime", "pod"],
    columns: 6,
    reach: { spore1: 0.445, spore2: 1.174, spore3: 1.112, spore4: 0.869, pool: 0.936, dart: 0.914, slime: 1.028, pod: 0.98 },
  },
  hull: {
    pool: [[-0.846, -0.28], [-0.694, -0.612], [-0.51, -0.74], [0.142, -0.796], [0.633, -0.672], [0.807, -0.388], [0.93, -0.043], [0.688, 0.594], [0.47, 0.681], [0.011, 0.775], [-0.656, 0.615], [-0.934, 0.228]],
  },
  pieces: [
    // The acid splat ring, laid flat but drawn over the walls, death splats and smoke (under the numbers), popping out to the true 60 px edge (120 x 60 on screen) and holding there at full
    // strength over a heavy ink, born nearly full size (neon's last round); level 1 as strong as the others (`RANK_ALPHA` 0.85).
    { cell: "pool", light: true, tint: "ink", blend: "normal", alpha: 1 / 0.85, from: 1, upTo: 1, low: true, crowd: 3, plane: "pool", top: true, squash: 1.08, size: [0.9, 1], delay: 0, life: 600, hold: 0.7 },
    { cell: "pool", light: true, tint: "core", blend: "normal", alpha: 1 / 0.85, from: 1, upTo: 1, low: true, crowd: 3, plane: "pool", top: true, size: [0.85, 0.94], delay: 0, life: 600, hold: 0.7 },
    { cell: "pool", light: true, tint: "ink", blend: "normal", alpha: 1, from: 2, low: true, crowd: 3, plane: "pool", top: true, squash: 1.08, size: [0.9, 1], delay: 0, life: 600, hold: 0.7 },
    { cell: "pool", light: true, tint: "core", blend: "normal", alpha: 1, from: 2, low: true, crowd: 3, plane: "pool", top: true, size: [0.85, 0.94], delay: 0, life: 600, hold: 0.7 },
    // A soft burst of light behind the rupture (Modern only), then the spore pod rupturing: swell, burst, froth, wisps.
    { cell: "spore2", look: "modern", light: true, tint: "main", alpha: 0.25, from: 1, low: false, crowd: 2, thin: 0.3, plane: "burst", size: [56, 60], z: 14, delay: 30, life: 160, hold: 0.4 },
    { cell: "spore1", frames: ["spore1", "spore2", "spore3", "spore4"], light: true, tint: "ink", blend: "normal", alpha: 0.95, from: 1, low: true, plane: "burst", size: [50, 78], squash: 0.86, z: 14, delay: 0, life: 400, hold: 0.62 },
    { cell: "spore1", frames: ["spore1", "spore2", "spore3", "spore4"], light: true, tint: "core", blend: "normal", alpha: 1, from: 1, low: true, plane: "burst", size: [46, 72], squash: 0.8, z: 14, delay: 0, life: 400, hold: 0.62 },
    // Slime thrown out past the burst (level 2), violet spore pods and a dart (level 3).
    { cell: "slime", light: false, tint: "solid", from: 2, low: false, plane: "toss", copies: 2, size: [20, 20], radial: [0, 0.95], z: 26, delay: 40, life: 380, hold: 0.7, spin: 120 },
    { cell: "pod", light: false, tint: "solid", from: 3, low: false, plane: "toss", copies: 2, size: [20, 22], radial: [0, 1], z: 34, delay: 60, life: 440, hold: 0.7, spin: 360 },
    { cell: "dart", light: true, tint: "accent", blend: "normal", alpha: 1, from: 3, low: false, plane: "fling", size: [34, 36], squash: 0.7, radial: [0.27, 0.95], delay: 30, life: 240, hold: 0.45 },
  ],
  modern: { main: [0xb8f040, 0x9ce61e], core: [0xe6fa9e, 0xc8f060], ink: [0x1e3302, 0x3a5a06], accent: [0xd45eff, 0xa82ee6], hit: 0xb6f03a },
  classic: { main: [0xc8d88c, 0x8fa850], core: [0xd9e3a6, 0xbecf74], ink: [0x25360c, 0x3a4f1a], accent: [0xa864bf, 0x8c4ba3], hit: 0x8fa850 },
};

export const LAB_FX = defineLabFx<AreaKit>({
  id: PROJECT_X_ID,
  monster: "Project X",
  name: "Acid Spores",
  kits: { b: PROJECT_X_B },
  play: (kit, context) => playArea(kit, { id: PROJECT_X_ID, once: true }, context),
});
