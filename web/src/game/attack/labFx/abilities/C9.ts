import { BRAIN_ID } from "@/game/combat/rules";
import type { Point } from "@/game/yard/YardGrid";
import { planBurst, type BurstKit, type BurstPiece } from "../burst";
import { defineLabFx, ticks, type LabFxContext, type LabFxPlayer } from "../kit";

/**
 * C9 Brain, "Invisibility": a ranked Brain is cloaked while it walks to its
 * target and for 0, 4 or 8 s after it arrives (Lab level 1, 2, 3); towers and
 * defenders leave it alone. No event: the snapshot's `invisible` flag, read
 * each frame. Drawn only at the changes, so nothing hangs round a monster
 * that is meant to be unseen: two veils folding in round it as it cloaks and
 * out as it shows itself; a shimmer crescent with them from level 2; a quiet
 * broken ring on the ground every 2 s while it fights still cloaked (levels
 * 2 and 3, five at most on screen); three shards flung off as it uncloaks at
 * level 3. Its see-through body stays as it is.
 */

/** When a piece shows: as it cloaks, as it uncloaks, or as the quiet ring while it fights cloaked. */
export interface CloakPiece extends BurstPiece {
  readonly moment: "cloak" | "uncloak" | "hush";
}

export interface CloakKit extends BurstKit {
  readonly pieces: readonly CloakPiece[];
}

/**
 * Take B, "Vicious Kinetic", tuned: paint over ink, Modern alone adding a
 * soft glow on the crescent. sol's takes (`art-samples/labfx/b/C9/`), neon's
 * picks (1 Dec 2026): veil-2 take b (repainted after neon's first footage
 * round, which read the first veil as lightning: a broad smooth cloak fold),
 * crescent take a
 * (a taut tapered arc), shard take a (a faceted needle), hush take c (the
 * thinnest, airiest broken ring).
 */
export const BRAIN_B: CloakKit = {
  floor: { cell: "veil", px: 40 },
  sheet: {
    cells: ["veil", "crescent", "shard", "hush"],
    columns: 4,
    oneLook: true,
    reach: { veil: 0.972, crescent: 1.137, shard: 0.901, hush: 0.932 },
  },
  pieces: [
    // Cloaking: two cloak folds, concave toward the body ( . ), canted and staggered, whipping in from 20 px out
    // (220 ms); the crescent's shimmer with them from level 2.
    { moment: "cloak", cell: "veil", light: true, tint: "ink", blend: "normal", alpha: 0.48, from: 1, low: false, at: "hit", offset: [-20, -2], size: [32, 22], squash: 1.12, delay: 0, life: 210, fadeIn: 40, hold: 0.68, turn: -100, drift: [18, 0] },
    { moment: "cloak", cell: "veil", light: true, tint: "ink", blend: "normal", alpha: 0.48, from: 1, low: false, at: "hit", offset: [20, 2], size: [29, 20], squash: 1.12, delay: 25, life: 210, fadeIn: 40, hold: 0.68, turn: 103, drift: [-18, 0] },
    { moment: "cloak", cell: "veil", light: true, tint: "accent", blend: "normal", alpha: 0.72, from: 1, low: false, at: "hit", offset: [-20, -2], size: [30, 20], squash: 1.08, delay: 0, life: 260, fadeIn: 50, hold: 0.6, turn: -100, drift: [18, 0] },
    { moment: "cloak", cell: "veil", light: true, tint: "accent", blend: "normal", alpha: 0.72, from: 1, low: false, at: "hit", offset: [20, 2], size: [27, 18], squash: 1.08, delay: 25, life: 260, fadeIn: 50, hold: 0.6, turn: 103, drift: [-18, 0] },
    { moment: "cloak", cell: "crescent", light: true, tint: "ink", blend: "normal", alpha: 0.85, from: 2, low: true, at: "hit", size: [42, 36], squash: 1.1, delay: 40, life: 220, hold: 0.4, turn: 180 },
    { moment: "cloak", cell: "crescent", light: true, tint: "core", blend: "normal", alpha: 0.95, from: 2, low: true, at: "hit", size: [38, 32], delay: 40, life: 220, hold: 0.4, turn: 180 },
    { moment: "cloak", cell: "crescent", look: "modern", light: true, tint: "main", alpha: 0.45, from: 2, low: false, at: "hit", size: [38, 32], delay: 40, life: 180, hold: 0.3, turn: 180 },
    // Uncloaking: the folds flung open from the body, 2 -> 22 px out (190 ms; levels 1 and 2), the crescent
    // snapping out (level 2), shards flung off (level 3).
    { moment: "uncloak", cell: "veil", light: true, tint: "ink", blend: "normal", alpha: 0.45, upTo: 2, from: 1, low: false, at: "hit", offset: [-2, -2], size: [26, 34], squash: 1.12, delay: 0, life: 140, hold: 0.4, turn: -100, drift: [-20, 0] },
    { moment: "uncloak", cell: "veil", light: true, tint: "ink", blend: "normal", alpha: 0.45, upTo: 2, from: 1, low: false, at: "hit", offset: [2, 2], size: [24, 31], squash: 1.12, delay: 0, life: 140, hold: 0.4, turn: 103, drift: [20, 0] },
    { moment: "uncloak", cell: "veil", light: true, tint: "accent", blend: "normal", alpha: 0.78, upTo: 2, from: 1, low: false, at: "hit", offset: [-2, -2], size: [24, 32], delay: 0, life: 190, hold: 0.45, turn: -100, drift: [-20, 0] },
    { moment: "uncloak", cell: "veil", light: true, tint: "accent", blend: "normal", alpha: 0.78, upTo: 2, from: 1, low: false, at: "hit", offset: [2, 2], size: [22, 29], delay: 0, life: 190, hold: 0.45, turn: 103, drift: [20, 0] },
    { moment: "uncloak", cell: "crescent", light: true, tint: "ink", blend: "normal", alpha: 0.9, from: 2, low: true, at: "hit", size: [38, 53], squash: 1.1, delay: 0, life: 200, hold: 0.45, turn: 180 },
    { moment: "uncloak", cell: "crescent", light: true, tint: "core", blend: "normal", alpha: 1, from: 2, low: true, at: "hit", size: [34, 48], delay: 0, life: 200, hold: 0.45, turn: 180 },
    { moment: "uncloak", cell: "crescent", look: "modern", light: true, tint: "main", alpha: 0.45, from: 2, low: false, at: "hit", size: [34, 48], delay: 0, life: 160, hold: 0.3, turn: 180 },
    { moment: "uncloak", cell: "shard", light: true, tint: "ink", blend: "normal", alpha: 0.85, from: 3, low: false, at: "hit", copies: 3, spread: 120, size: [26, 26], squash: 1.12, delay: 20, life: 200, hold: 0.4, aim: 0, push: 24 },
    { moment: "uncloak", cell: "shard", light: true, tint: "core", blend: "normal", alpha: 1, from: 3, low: false, at: "hit", copies: 3, spread: 120, size: [24, 24], delay: 20, life: 200, hold: 0.4, aim: 0, push: 24 },
    // While it fights still cloaked: a quiet broken ring on the ground, 28 -> 68 px, over a dark ink ring.
    { moment: "hush", cell: "hush", light: true, tint: "ink", blend: "normal", alpha: 0.55, from: 2, low: false, at: "hit", flat: true, ground: true, size: [30, 66], delay: 0, life: 420, fadeIn: 60, hold: 0.15, turn: 0, jitter: 180, spin: 20 },
    { moment: "hush", cell: "hush", light: true, tint: "core", blend: "normal", alpha: 0.8, from: 2, low: false, at: "hit", flat: true, ground: true, size: [28, 68], delay: 0, life: 450, fadeIn: 50, hold: 0.12, turn: 0, jitter: 180, spin: 20 },
  ],
  modern: { main: [0xe4d8ff, 0x8c6cf0], core: [0xe8deff, 0xb899f5], ink: [0x240a42, 0x45157a], accent: [0x7a5cff, 0x5538e6], hit: 0x8c6cf0 },
  classic: { main: [0xc8bedc, 0x7d6bb8], core: [0xcfc6e3, 0xb5a8d1], ink: [0x36214d, 0x4b3066], accent: [0x7d6bb8, 0x64539e], hit: 0x7d6bb8 },
};

/** Px over Brain's feet the cloak is drawn: its body. */
export const CLOAK_BODY_LIFT = 12;
/** A quiet ring this often while it fights cloaked, ms. */
export const HUSH_EVERY_MS = 2000;
/** At most this many quiet rings on screen at once. */
export const HUSH_MAX = 5;

const momentKit = (kit: CloakKit, moment: CloakPiece["moment"]): BurstKit => ({
  ...kit,
  pieces: kit.pieces.filter((piece) => piece.moment === moment),
});

/** Brain's cloak in one fight, read from the monsters each frame. */
export const playBrain = (kit: CloakKit, context: LabFxContext): LabFxPlayer => {
  const kits = { cloak: momentKit(kit, "cloak"), uncloak: momentKit(kit, "uncloak"), hush: momentKit(kit, "hush") };
  const hushTicks = ticks(HUSH_EVERY_MS);
  const hushLife = ticks(Math.max(...kits.hush.pieces.map((piece) => piece.delay + piece.life)));
  /** Each ranked Brain: cloaked or not last frame, its last quiet ring. */
  let brains = new Map<number, { cloaked: boolean; hush: number }>();
  /** Quiet rings on screen, until when. */
  let rings: number[] = [];

  const draw = (part: BurstKit, tick: number, id: number, rank: number, feet: Point, flat: boolean): number => {
    const body = flat ? feet : { x: feet.x, y: feet.y - CLOAK_BODY_LIFT };
    const specs = planBurst(part, { zoom: context.host.zoom?.() ?? 1, from: body, hit: body, angle: 0, rank, classic: context.classic, low: context.low, seed: tick * 31 + id });
    const follow = (): Point | null => {
      const at = context.host.creepAt(id);
      return at ? { x: at.x - feet.x, y: at.y - feet.y } : null;
    };
    for (const spec of specs.upright) context.emit(tick, { ...spec, follow });
    for (const spec of specs.flat) context.emitFlat(tick, spec);
    const pieces = specs.upright.length + specs.flat.length;
    if (pieces > 0) context.record({ move: BRAIN_ID, rank, hits: 0, strikes: 0, placed: 0, creeps: 1, pieces, tick, at: feet });
    return pieces;
  };

  return {
    update(tick) {
      const seen = new Set<number>();
      for (const creep of context.host.creeps()) {
        if (creep.monsterId !== BRAIN_ID || creep.rank < 1 || !creep.snapshot) continue;
        seen.add(creep.id);
        const cloaked = creep.snapshot.invisible === true;
        const before = brains.get(creep.id);
        const state = { cloaked, hush: before?.hush ?? -Infinity };
        if (before && cloaked !== before.cloaked) {
          draw(cloaked ? kits.cloak : kits.uncloak, tick, creep.id, creep.rank, creep.at, false);
          state.hush = tick;
        } else if (!before && cloaked) {
          draw(kits.cloak, tick, creep.id, creep.rank, creep.at, false);
          state.hush = tick;
        } else if (cloaked && creep.snapshot.state === "attacking" && tick - state.hush >= hushTicks) {
          rings = rings.filter((until) => until > tick);
          if (rings.length < HUSH_MAX && draw(kits.hush, tick, creep.id, creep.rank, creep.at, true) > 0) {
            rings.push(tick + hushLife);
          }
          state.hush = tick;
        }
        brains.set(creep.id, state);
      }
      // Gone (dead or walked off): forgotten, with no uncloak drawn.
      for (const id of [...brains.keys()]) if (!seen.has(id)) brains.delete(id);
    },
    clear() {
      brains = new Map();
      rings = [];
    },
  };
};

export const LAB_FX = defineLabFx<CloakKit>({
  id: BRAIN_ID,
  monster: "Brain",
  name: "Invisibility",
  kits: { b: BRAIN_B },
  play: playBrain,
});
