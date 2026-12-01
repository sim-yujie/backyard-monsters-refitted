import { WORMZER_ID } from "@/game/combat/rules";
import { defineLabFx } from "../kit";
import { playArea, type AreaKit } from "./area";

/**
 * C13 Wormzer, "Splash Damage": each swing (once per target in a row)
 * splashes 1x, 2x or 3x its blow on what stands within 100 px of it,
 * falling to a fifth at the edge (`specialMoves.ts`). The engine sends the
 * hurts, then `splash{moveId C13, radius 100, hits}`. Drawn (`area.ts`) as a
 * ground impact: one shock-front ring on the ground, its hard outer front
 * snapping out to the true 100 px edge and holding there before it fades,
 * torn streaks trailing in behind it, never turning; clay grit shooting out
 * to the edge; a crack in the ground running out to the edge toward the
 * first thing it hit; from level 2 an earth clod thrown out to land near the
 * edge, at level 3 a second. Its targets flash softly
 * (Modern). Today's yellow rings go; the small dirt blast every Wormzer
 * makes as it comes up stays.
 *
 * Colours: earth with plum (the lead's call, 1 Dec, after neon's rounds: the
 * plan's pink-plum swirl read as Bandito's whirlwind): pale clay strokes over
 * a plum-black ink, plum the accent; a light warm-plum ink (Modern #4A1D2E,
 * Classic #47202D, at 45%) so a crowd never digs dark holes (neon round 3). Pieces: sol's shock-front ring (take 2 of `C13/front-1`, its
 * outer edge hard and nothing past it, so the front is the true edge), the
 * shared fissure (take b) and needle, sol's clod (take 1, a two-look solid
 * painting). Shock-arcs laid round the ring were tried first and read as a
 * vortex; the shared splat ring's body sat well inside its torn wisps.
 */
export const WORMZER_B: AreaKit = {
  sheet: {
    cells: ["front", "fissure", "grit", "clod"],
    columns: 4,
    reach: { front: 0.926, fissure: 0.959, grit: 0.914, clod: 1.076 },
  },
  hull: {
    front: [[-0.913, -0.224], [-0.784, -0.517], [-0.681, -0.629], [-0.494, -0.788], [-0.21, -0.925], [0.136, -0.934], [0.295, -0.903], [0.557, -0.778], [0.673, -0.672], [0.807, -0.482], [0.912, -0.251], [0.939, -0.021], [0.924, 0.188], [0.846, 0.397], [0.755, 0.556], [0.608, 0.713], [0.399, 0.841], [0.21, 0.902], [0.052, 0.92], [-0.2, 0.915], [-0.472, 0.809], [-0.609, 0.713], [-0.794, 0.518], [-0.931, 0.17]],
    fissure: [[-0.927, 0.031], [-0.906, -0.01], [-0.781, -0.073], [-0.448, -0.229], [0.698, -0.323], [0.719, -0.323], [0.927, -0.312], [0.927, -0.302], [0.917, 0.312], [0.885, 0.312], [-0.573, 0.292], [-0.927, 0.042]],
  },
  pieces: [
    // The crack in the ground, out to the edge toward the first target, never under 70 px on screen.
    { cell: "fissure", light: true, tint: "ink", blend: "normal", alpha: 0.85, from: 1, low: false, plane: "crack", edge: true, floor: 70, scale: 1.12, squash: 2.2, size: [0.55, 1], radial: [0.08, 0.95], delay: 20, life: 420, fadeIn: 25, hold: 0.6 },
    { cell: "fissure", light: true, tint: "core", blend: "normal", alpha: 0.85, from: 1, low: false, plane: "crack", edge: true, floor: 70, squash: 1.95, size: [0.55, 1], radial: [0.08, 0.95], delay: 20, life: 420, fadeIn: 25, hold: 0.6 },
    // The shock-front: one ring on the ground, its hard front snapping out to the true edge and holding there,
    // torn streaks trailing in behind it; never turning. A light ink, so a crowd never digs dark holes (neon's round 3).
    { cell: "front", light: true, tint: "ink", blend: "normal", alpha: 0.45, from: 1, low: true, thin: 0.55, plane: "pool", squash: 1.06, size: [0.8, 1], delay: 0, life: 380, hold: 0.62 },
    { cell: "front", light: true, tint: "core", blend: "normal", alpha: 0.9, from: 1, low: true, thin: 0.55, plane: "pool", size: [0.76, 0.95], delay: 0, life: 380, hold: 0.62 },
    // Clay grit shooting out to the edge.
    { cell: "grit", light: true, tint: "main", blend: "normal", alpha: 0.9, from: 1, low: true, lowCopies: 2, crowd: 3, plane: "fling", copies: 4, size: [27, 30], radial: [0.35, 0.97], delay: 10, life: 200, hold: 0.5 },
    // Earth thrown out to land near the edge.
    { cell: "clod", light: false, tint: "solid", from: 2, low: false, crowd: 3, plane: "toss", size: [16, 16], radial: [0, 1], z: 30, delay: 15, life: 320, hold: 0.75, spin: 300 },
    { cell: "clod", light: false, tint: "solid", from: 3, low: false, crowd: 3, plane: "toss", size: [14, 14], radial: [0, 1], z: 36, delay: 35, life: 320, hold: 0.75, spin: -260 },
  ],
  modern: { main: [0xf3e2c6, 0xd8b48a], core: [0xf3e2c6, 0xd8b48a], ink: [0x4a1d2e, 0x5e2438], accent: [0xc2508e, 0x8e2e66], hit: 0xc2508e },
  classic: { main: [0xd6c6aa, 0x9c8462], core: [0xe0d2ba, 0xbfa483], ink: [0x47202d, 0x5a2a3a], accent: [0xa8657f, 0x7e4560], hit: 0x8e5070 },
};

export const LAB_FX = defineLabFx<AreaKit>({
  id: WORMZER_ID,
  monster: "Wormzer",
  name: "Splash Damage",
  kits: { b: WORMZER_B },
  play: (kit, context) => playArea(kit, { id: WORMZER_ID }, context),
});
