import { KING_WORMZER_ID } from "@/game/combat/rules";
import { defineLabFx } from "../kit";
import { playArea, type AreaKit } from "./area";

/**
 * IC8 King Wormzer, "Quake Splash": each blow (once per target in a row)
 * splashes the buildings round it, the blow times 1, 2 or 4, within 60, 80
 * or 100 px, falling to a fifth at the edge (`specialMoves.ts`). The engine
 * sends `splash{moveId IC8, radius, hits}`. Drawn (`area.ts`): a magma
 * rupture splitting the ground at its feet (a four-frame flipbook nearly as
 * wide as the true reach, so it grows 60, 80, 100 with the level) and two
 * jagged broken quake-arcs, opposite each other on one outer band, out to
 * the true edge; from level 2 two slag chunks thrown out; at level 3 a
 * towering eruption crown over its feet. Over before its next blow. Today's
 * yellow rings go.
 *
 * After the lead's round (1 Dec, owner rule: effects follow the real reach):
 * the rupture's widest frame and the arcs' pale stroke out to the true edge.
 *
 * Kept apart from Wormzer (C13), which often fights beside it: molten brass
 * and amber over near-black umber, not clay and plum; a flipbook split and
 * broken arcs (shared arc take d), not one ring; slag, not earth.
 * Colours: Volcanic Umber-Brass (neon's plan; the inks darker, #240D04 and
 * Classic #2B1209, and the rupture amber, after neon's footage round).
 * Pieces: sol's rupture (row 2), crown (take 1) and slag (take 1, a two-look
 * solid painting), neon's picks. Round 1 dropped the ink-only fault crack
 * (it read as floating mud) for a second slag chunk.
 */
export const KING_WORMZER_B: AreaKit = {
  sheet: {
    cells: ["rupture1", "rupture2", "rupture3", "rupture4", "arc", "crown", "slag"],
    columns: 6,
    reach: { rupture1: 0.654, rupture2: 0.918, rupture3: 0.959, rupture4: 0.839, arc: 1.047, crown: 0.918, slag: 1.051 },
  },
  hull: {
    arc: [[-0.927, 0.156], [-0.854, -0.104], [-0.823, -0.135], [-0.459, -0.42], [-0.178, -0.516], [0.104, -0.545], [0.646, -0.324], [0.804, -0.137], [0.856, -0.053], [0.909, 0.219], [0.93, 0.521], [-0.927, 0.531]],
  },
  pieces: [
    // The magma rupture at its feet, on the ground, nearly as wide as the true reach: crack, split, eruption, collapse.
    // Its widest frame's farthest paint on the true edge (`checkInsideReach` keeps it there, not past).
    { cell: "rupture1", frames: ["rupture1", "rupture2", "rupture3", "rupture4"], light: true, tint: "ink", blend: "normal", alpha: 0.95, from: 1, low: true, plane: "burst", ground: true, ofReach: true, size: [0.97, 1.04], squash: 1.14, z: 2, delay: 0, life: 380, hold: 0.7 },
    { cell: "rupture1", frames: ["rupture1", "rupture2", "rupture3", "rupture4"], light: true, tint: "main", blend: "normal", alpha: 0.92, from: 1, low: true, plane: "burst", ground: true, ofReach: true, size: [0.91, 0.98], z: 2, delay: 0, life: 380, hold: 0.7 },
    // Two broken quake-arcs, opposite each other on one outer band, born near the true edge and held there: a thin
    // ink (6% over), so the pale stroke itself, not only its ink, reaches the edge.
    { cell: "arc", light: true, tint: "ink", blend: "normal", alpha: 0.95, from: 1, low: true, plane: "ring", copies: 2, scale: 1.06, squash: 1.1, size: [1, 1], radial: [0.88, 1], delay: 0, life: 320, hold: 0.75 },
    { cell: "arc", light: true, tint: "core", blend: "normal", alpha: 0.95, from: 1, low: true, plane: "ring", copies: 2, size: [1, 1], radial: [0.88, 1], delay: 0, life: 320, hold: 0.75 },
    // Slag thrown out (level 2, two chunks), the eruption crown towering over its feet (level 3).
    { cell: "slag", light: false, tint: "solid", from: 2, low: false, plane: "toss", copies: 2, size: [16, 16], radial: [0, 0.85], z: 32, delay: 30, life: 340, hold: 0.7, spin: 300 },
    { cell: "crown", light: true, tint: "ink", blend: "normal", alpha: 0.95, from: 3, low: false, plane: "burst", size: [84, 98], squash: 1.08, z: 40, delay: 10, life: 360, hold: 0.5 },
    { cell: "crown", light: true, tint: "core", blend: "normal", alpha: 0.95, from: 3, low: false, plane: "burst", size: [78, 90], z: 40, delay: 10, life: 360, hold: 0.5 },
  ],
  modern: { main: [0xffe9b8, 0xd97828], core: [0xfff4d6, 0xf5c26b], ink: [0x240d04, 0x4a1e08], accent: [0xff4d1f, 0xd92b00], hit: 0xf5a040 },
  classic: { main: [0xe6d0a8, 0xb56832], core: [0xe6d5ba, 0xd1aa84], ink: [0x2b1209, 0x4a2414], accent: [0xc45635, 0xa63f22], hit: 0xb07a48 },
};

export const LAB_FX = defineLabFx<AreaKit>({
  id: KING_WORMZER_ID,
  monster: "King Wormzer",
  name: "Quake Splash",
  kits: { b: KING_WORMZER_B },
  play: (kit, context) => playArea(kit, { id: KING_WORMZER_ID }, context),
});
