import { GROKUS_ID } from "@/game/combat/rules";
import { defineLabFx } from "../kit";
import { playArea, type AreaKit } from "./area";

/**
 * IC6 Grokus, "Shockwave": each blow it lands also deals 30, 45 or 60% of
 * it, in full, to every other building within 60, 70 or 80 px of it
 * (`specialMoves.ts`). The engine sends `splash{moveId IC6, radius, hits}`
 * after the blow. Drawn (`area.ts`): two heavy pale tide-crest arcs, each on
 * its own ring round its feet, sweeping fast out to the true rim (which
 * grows with the level) and holding there, and a short coral slam at its
 * feet; from level 2 a coral shard shot at the first building it struck, at
 * level 3 a second at the next. Over before its next blow; two of the
 * buildings it struck flash (Modern). Today's yellow rings go.
 *
 * Colours: Kraken Marine-Coral (neon's plan; the inks a shade darker and the
 * corals a touch hotter, after neon's footage rounds; neon's sea-green core
 * was not taken, as it sits on Fink's teal). Pieces: the shared shock-arc
 * (take b, its needle sparks set it apart from Wormzer's plain arcs), sol's coral spike (job 2 take A, neon's pick) and slam (repainted
 * in round 1 as chunky wedges round a hollow middle). Round 1 dropped the
 * abyss churn (it never showed under the buildings), round 2 the spray
 * needle (it never read) for a second shard.
 */
export const GROKUS_B: AreaKit = {
  sheet: {
    cells: ["tide", "star", "spike"],
    columns: 3,
    oneLook: true,
    reach: { tide: 1.063, star: 0.913, spike: 0.913 },
  },
  hull: {
    tide: [[-0.927, 0.521], [-0.917, -0.167], [-0.865, -0.229], [-0.573, -0.562], [-0.125, -0.573], [-0.094, -0.573], [0.656, -0.531], [0.917, -0.333], [0.927, 0.5], [0.927, 0.542], [-0.917, 0.562], [-0.927, 0.562]],
  },
  pieces: [
    // The tide-crests sweeping out to the rim, fast then holding (neon's round 2): from 0.55 of the reach at level 1, 0.5 after.
    { cell: "tide", light: true, tint: "ink", blend: "normal", alpha: 0.95, from: 1, upTo: 1, low: true, plane: "ring", copies: 2, scale: 1.32, squash: 1.75, size: [1, 1], radial: [0.55, 1], delay: 0, life: 420, hold: 0.65 },
    { cell: "tide", light: true, tint: "core", blend: "normal", alpha: 1, from: 1, upTo: 1, low: true, plane: "ring", copies: 2, squash: 1.5, size: [1, 1], radial: [0.55, 1], delay: 0, life: 420, hold: 0.65 },
    { cell: "tide", light: true, tint: "ink", blend: "normal", alpha: 0.95, from: 2, low: true, plane: "ring", copies: 2, scale: 1.32, squash: 1.75, size: [1, 1], radial: [0.5, 1], delay: 0, life: 420, hold: 0.65 },
    { cell: "tide", light: true, tint: "core", blend: "normal", alpha: 1, from: 2, low: true, plane: "ring", copies: 2, squash: 1.5, size: [1, 1], radial: [0.5, 1], delay: 0, life: 420, hold: 0.65 },
    // The slam at its feet in coral, apart from the pale arcs: faint in a crowd, gone from five.
    { cell: "star", light: true, tint: "ink", blend: "normal", alpha: 0.95, from: 1, low: true, crowd: 4, thin: 0.5, plane: "burst", size: [42, 48], squash: 1.06, z: 6, delay: 0, life: 200, hold: 0.45, jitter: 6 },
    { cell: "star", light: true, tint: "accent", blend: "normal", alpha: 0.9, from: 1, low: true, crowd: 4, thin: 0.5, plane: "burst", size: [38, 44], z: 6, delay: 0, life: 200, hold: 0.45, jitter: 6 },
    // A coral shard shot at the first building struck (level 2), a second at the next one (level 3).
    { cell: "spike", light: true, tint: "ink", blend: "normal", alpha: 0.95, from: 2, low: false, plane: "fling", size: [41, 45], squash: 1.15, radial: [0.4, 0.95], delay: 20, life: 190, hold: 0.5 },
    { cell: "spike", light: true, tint: "accent", blend: "normal", alpha: 1, from: 2, low: false, plane: "fling", size: [36, 40], radial: [0.4, 0.95], delay: 20, life: 190, hold: 0.5 },
    { cell: "spike", light: true, tint: "ink", blend: "normal", alpha: 0.95, from: 3, low: false, plane: "fling", target: 1, size: [35, 38], squash: 1.15, radial: [0.4, 0.95], delay: 40, life: 190, hold: 0.5 },
    { cell: "spike", light: true, tint: "accent", blend: "normal", alpha: 1, from: 3, low: false, plane: "fling", target: 1, size: [31, 34], radial: [0.4, 0.95], delay: 40, life: 190, hold: 0.5 },
  ],
  modern: { main: [0xbfe6ff, 0x4fa3db], core: [0xd9f0ff, 0x82c5ed], ink: [0x082034, 0x12406a], accent: [0xff4757, 0xe6293b], hit: 0x5fb8f0 },
  classic: { main: [0xb5ccda, 0x6a8fa8], core: [0xc2d8e6, 0x9abbd1], ink: [0x0d202e, 0x1c3a4e], accent: [0xe0525e, 0xb8454f], hit: 0x6a8fa8 },
};

export const LAB_FX = defineLabFx<AreaKit>({
  id: GROKUS_ID,
  monster: "Grokus",
  name: "Shockwave",
  kits: { b: GROKUS_B },
  // It strikes a ring of buildings every blow: two of them flash, so a crowd never bleaches the yard (neon's round 1).
  play: (kit, context) => playArea(kit, { id: GROKUS_ID, flashMost: 2 }, context),
});
