import { WORMZER_ID } from "@/game/combat/rules";
import { defineLabFx } from "../kit";
import { playArea, type AreaKit } from "./area";

/**
 * C13 Wormzer, "Splash Damage": each swing (once per target in a row)
 * splashes 1x, 2x or 3x its blow on what stands within 100 px of it,
 * falling to a fifth at the edge (`specialMoves.ts`). The engine sends the
 * hurts, then `splash{moveId C13, radius 100, hits}`. Drawn (`area.ts`): torn
 * shock-arcs, each laid on its own ring round its feet at a staggered
 * radius, sweeping out to the true rim: two light ones at level 1, three at
 * level 2 with a bone horn bursting up at its feet, three doubled (an echo
 * inside each) at level 3. Its targets flash softly (Modern). Today's
 * yellow rings go; the small dirt blast every Wormzer makes as it comes up
 * stays.
 *
 * Colours: Plum Terracotta (neon's plan; the inks a shade darker than the
 * plan's, Modern #3B0727 and Classic #3A132D, after neon's footage rounds),
 * kept apart from King Wormzer's volcanic umber; the horn in the bone-ivory
 * accent. Pieces: the shared shock-arc (single take a, echo take c) and
 * sol's horn (take b, neon's pick). neon's round 1 dropped the ground crack
 * and the clod (hidden under buildings, too small) for more arc; round 2
 * made level 1 lighter, so the levels climb.
 */
export const WORMZER_B: AreaKit = {
  sheet: {
    cells: ["tremor", "echo", "horn"],
    columns: 3,
    oneLook: true,
    reach: { tremor: 1.052, echo: 1.063, horn: 1.15 },
  },
  hull: {
    tremor: [[-0.898, 0.177], [-0.844, -0.062], [-0.625, -0.323], [-0.292, -0.533], [0.146, -0.554], [0.323, -0.479], [0.627, -0.314], [0.784, -0.148], [0.868, 0.051], [0.93, 0.5], [0.927, 0.531], [-0.93, 0.541]],
    echo: [[-0.927, 0.208], [-0.835, -0.127], [-0.731, -0.252], [-0.531, -0.396], [-0.312, -0.521], [0.015, -0.579], [0.472, -0.447], [0.698, -0.24], [0.827, -0.096], [0.892, 0.082], [0.93, 0.552], [-0.927, 0.563]],
  },
  pieces: [
    // Shock-arcs, each on its own circle round its feet, torn shards at staggered radii sweeping out to the rim:
    // two light ones at level 1, three at level 2, three doubled (an echo inside each) at level 3 (neon's round 2).
    { cell: "tremor", light: true, tint: "ink", blend: "normal", alpha: 0.76, from: 1, upTo: 1, low: true, plane: "ring", copies: 2, alone: 4, thin: 0.7, scale: 1.1, squash: 1.45, size: [1, 1], radial: [0.45, 1], spread: 0.12, delay: 0, life: 280, hold: 0.25, jitter: 12 },
    { cell: "tremor", light: true, tint: "core", blend: "normal", alpha: 0.76, from: 1, upTo: 1, low: true, plane: "ring", copies: 2, alone: 4, thin: 0.7, squash: 1.3, size: [1, 1], radial: [0.45, 1], spread: 0.12, delay: 0, life: 280, hold: 0.25, jitter: 12 },
    { cell: "tremor", light: true, tint: "ink", blend: "normal", alpha: 0.86, from: 2, upTo: 2, low: true, plane: "ring", copies: 3, lowCopies: 2, alone: 4, thin: 0.7, scale: 1.1, squash: 1.45, size: [1, 1], radial: [0.45, 1], spread: 0.12, delay: 0, life: 280, hold: 0.25, jitter: 12 },
    { cell: "tremor", light: true, tint: "core", blend: "normal", alpha: 0.86, from: 2, upTo: 2, low: true, plane: "ring", copies: 3, lowCopies: 2, alone: 4, thin: 0.7, squash: 1.3, size: [1, 1], radial: [0.45, 1], spread: 0.12, delay: 0, life: 280, hold: 0.25, jitter: 12 },
    { cell: "echo", light: true, tint: "ink", blend: "normal", alpha: 0.95, from: 3, low: true, plane: "ring", copies: 3, lowCopies: 2, alone: 4, thin: 0.7, scale: 1.1, squash: 1.45, size: [1, 1], radial: [0.45, 1], spread: 0.12, delay: 0, life: 280, hold: 0.25, jitter: 12 },
    { cell: "echo", light: true, tint: "core", blend: "normal", alpha: 0.85, from: 3, low: true, plane: "ring", copies: 3, lowCopies: 2, alone: 4, thin: 0.7, squash: 1.3, size: [1, 1], radial: [0.45, 1], spread: 0.12, delay: 0, life: 280, hold: 0.25, jitter: 12 },
    // The bone horn bursting up at its feet (level 2), bone-ivory (the accent) over a dark ink, first to go in a crowd.
    { cell: "horn", light: true, tint: "ink", blend: "normal", alpha: 0.95, from: 2, low: false, crowd: 2, plane: "burst", size: [48, 57], squash: 1.08, z: 0, delay: 10, life: 280, hold: 0.55, jitter: 10 },
    { cell: "horn", light: true, tint: "accent", blend: "normal", alpha: 1, from: 2, low: false, crowd: 2, plane: "burst", size: [42, 50], z: 0, delay: 10, life: 280, hold: 0.55, jitter: 10 },
  ],
  modern: { main: [0xffd0e8, 0xd070a8], core: [0xffe3f0, 0xe8a0c8], ink: [0x3b0727, 0x6e1749], accent: [0xffe3a3, 0xf0c060], hit: 0xd65a9c },
  classic: { main: [0xd9b8c9, 0x9a6a84], core: [0xe3c7d5, 0xcca6b9], ink: [0x3a132d, 0x5a2348], accent: [0xcfb986, 0xb59e69], hit: 0x9a5a7c },
};

export const LAB_FX = defineLabFx<AreaKit>({
  id: WORMZER_ID,
  monster: "Wormzer",
  name: "Splash Damage",
  kits: { b: WORMZER_B },
  play: (kit, context) => playArea(kit, { id: WORMZER_ID }, context),
});
