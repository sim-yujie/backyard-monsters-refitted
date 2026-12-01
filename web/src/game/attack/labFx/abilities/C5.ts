import { EYE_RA_ID } from "@/game/combat/rules";
import { defineLabFx } from "../kit";
import { playArea, type AreaKit } from "./area";

/**
 * C5 Eye-ra, "Airburst": its suicide blast does 120, 130 or 140% and reaches
 * every building within 102, 110 or 119 px (`airburstRadius`), falling off
 * with distance. The engine sends a `hit` per building, then
 * `splash{moveId C5, radius, hits}`, then its `death`. Drawn (`area.ts`): a
 * scorched footprint on the ground nearly to the true edge, a detonation
 * star and two scarlet blast-rims, opposite each other, sweeping out to the
 * true edge; from level 2 a pressure
 * ray thrown at the first building it hit; at level 3 the rims flung with
 * sparks. Modern keeps today's fireball under the painted kit (the splash is
 * answered `false` there); Classic loses its yellow rings for the scarlet
 * paint (answered `true`).
 *
 * Colours: Solar Scarlet (neon's plan, made redder after its footage
 * round: rims and ray in the scarlet accent, ink #470604 / Classic #4A140E,
 * so the fireball no longer washes it out). Lighter after the lead's round
 * (1 Dec): a dusty Classic (main #C8644A, accent #E0785A, ink #5A2016), a
 * lighter scorch ink and level 1 as strong as level 2. Pieces: sol's ray, star and scorch
 * (job 1, take A each, neon's picks), the shared shock-arc (takes a and b)
 * and needle.
 */
export const EYE_RA_B: AreaKit = {
  sheet: {
    cells: ["rim", "rim2", "ray", "star", "scorch"],
    columns: 5,
    oneLook: true,
    reach: { rim: 1.052, rim2: 1.063, ray: 0.928, star: 0.992, scorch: 0.949 },
  },
  hull: {
    rim: [[-0.898, 0.177], [-0.844, -0.062], [-0.625, -0.323], [-0.292, -0.533], [0.146, -0.554], [0.323, -0.479], [0.627, -0.314], [0.784, -0.148], [0.868, 0.051], [0.93, 0.5], [0.927, 0.531], [-0.93, 0.541]],
    rim2: [[-0.927, 0.521], [-0.917, -0.167], [-0.865, -0.229], [-0.573, -0.562], [-0.125, -0.573], [-0.094, -0.573], [0.656, -0.531], [0.917, -0.333], [0.927, 0.5], [0.927, 0.542], [-0.917, 0.562], [-0.927, 0.562]],
    scorch: [[-0.894, -0.318], [-0.39, -0.868], [-0.124, -0.898], [0.342, -0.856], [0.93, -0.353], [0.955, 0.27], [0.733, 0.552], [0.396, 0.863], [0.072, 0.882], [-0.458, 0.821], [-0.866, 0.404], [-0.966, 0.162]],
  },
  pieces: [
    // The scorched footprint, under everything, nearly to the true edge: a dusty char under an ember paint, never a dark hole
    // (a light ink, the ember strong); level 1 as strong as level 2 (`RANK_ALPHA` 0.85 x 1.12).
    { cell: "scorch", light: true, tint: "ink", blend: "normal", alpha: 0.6 * 1.12, from: 1, upTo: 1, low: false, crowd: 3, plane: "pool", ground: true, squash: 1.08, size: [0.7, 0.96], delay: 0, life: 560, hold: 0.55 },
    { cell: "scorch", light: true, tint: "main", blend: "normal", alpha: 0.85 * 1.12, from: 1, upTo: 1, low: false, crowd: 3, plane: "pool", ground: true, size: [0.66, 0.9], delay: 0, life: 560, hold: 0.55 },
    { cell: "scorch", light: true, tint: "ink", blend: "normal", alpha: 0.6, from: 2, low: false, crowd: 3, plane: "pool", ground: true, squash: 1.08, size: [0.7, 0.96], delay: 0, life: 560, hold: 0.55 },
    { cell: "scorch", light: true, tint: "main", blend: "normal", alpha: 0.85, from: 2, low: false, crowd: 3, plane: "pool", ground: true, size: [0.66, 0.9], delay: 0, life: 560, hold: 0.55 },
    // The blast-rims, opposite each other, out to the true edge: torn to level 2, flung with sparks at level 3; level 1 at level 2's strength.
    { cell: "rim", light: true, tint: "ink", blend: "normal", alpha: 0.9 * 1.12, from: 1, upTo: 1, low: true, plane: "ring", copies: 2, scale: 1.1, squash: 1.4, size: [1, 1], radial: [0.35, 1], delay: 0, life: 420, hold: 0.45 },
    { cell: "rim", light: true, tint: "accent", blend: "normal", alpha: 1.12, from: 1, upTo: 1, low: true, plane: "ring", copies: 2, squash: 1.25, size: [1, 1], radial: [0.35, 1], delay: 0, life: 420, hold: 0.45 },
    { cell: "rim", light: true, tint: "ink", blend: "normal", alpha: 0.9, from: 2, upTo: 2, low: true, plane: "ring", copies: 2, scale: 1.1, squash: 1.4, size: [1, 1], radial: [0.35, 1], delay: 0, life: 420, hold: 0.45 },
    { cell: "rim", light: true, tint: "accent", blend: "normal", alpha: 1, from: 2, upTo: 2, low: true, plane: "ring", copies: 2, squash: 1.25, size: [1, 1], radial: [0.35, 1], delay: 0, life: 420, hold: 0.45 },
    { cell: "rim2", light: true, tint: "ink", blend: "normal", alpha: 0.9, from: 3, low: true, plane: "ring", copies: 2, scale: 1.1, squash: 1.4, size: [1, 1], radial: [0.35, 1], delay: 0, life: 420, hold: 0.45 },
    { cell: "rim2", light: true, tint: "accent", blend: "normal", alpha: 1, from: 3, low: true, plane: "ring", copies: 2, squash: 1.25, size: [1, 1], radial: [0.35, 1], delay: 0, life: 420, hold: 0.45 },
    // The detonation star at the heart, a beat after the blast so Modern's fireball frames it.
    { cell: "star", light: true, tint: "ink", blend: "normal", alpha: 0.95, from: 1, low: true, plane: "burst", size: [70, 82], squash: 1.04, z: 14, delay: 30, life: 240, hold: 0.4 },
    { cell: "star", light: true, tint: "core", blend: "normal", alpha: 1, from: 1, low: true, plane: "burst", size: [64, 75], z: 14, delay: 30, life: 240, hold: 0.4 },
    // A pressure ray driven out at the first building struck (level 2).
    { cell: "ray", light: true, tint: "ink", blend: "normal", alpha: 1, from: 2, low: false, plane: "fling", size: [66, 74], squash: 1.14, radial: [0.1, 0.95], delay: 15, life: 320, hold: 0.4 },
    { cell: "ray", light: true, tint: "accent", blend: "normal", alpha: 1, from: 2, low: false, plane: "fling", size: [61, 68], radial: [0.1, 0.95], delay: 15, life: 320, hold: 0.4 },
  ],
  modern: { main: [0xc9361c, 0x9e2a16], core: [0xffd0b3, 0xffa070], ink: [0x470604, 0x7a120a], accent: [0xff5230, 0xe03a1c], hit: 0xff6a3a },
  classic: { main: [0xc8644a, 0xa84e38], core: [0xe0a382, 0xc88262], ink: [0x5a2016, 0x742c20], accent: [0xe0785a, 0xc45e42], hit: 0xb35a3a },
};

export const LAB_FX = defineLabFx<AreaKit>({
  id: EYE_RA_ID,
  monster: "Eye-ra",
  name: "Airburst",
  kits: { b: EYE_RA_B },
  // Modern keeps its real fireball under the kit; Classic's rings give way to it.
  play: (kit, context) => playArea(kit, { id: EYE_RA_ID, once: true, replaces: (shown) => shown.classic }, context),
});
