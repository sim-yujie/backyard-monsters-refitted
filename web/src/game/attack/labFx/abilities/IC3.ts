import { MALPHUS_ID } from "@/game/combat/rules";
import { RecentBursts, burstLength, planBurst, type BurstKit } from "../burst";
import { defineLabFx, noise, ticks, type LabFxContext, type LabFxPlayer } from "../kit";

/**
 * IC3 Malphus, "Dodge": a ranked Malphus dodges any hit (a tower's shot, a
 * blow, a trap, a splash, thorns) at 10, 20 or 30% (`malphusDodgeChance`,
 * Lab level 1, 2, 3); a burn's or venom's tick always lands. The engine sends
 * `dodge{creepId, ix, iy}`. Drawn: about 200 ms on its body, under the pale
 * gold "Dodge" (which stays as it is): a crescent slash of the sidestep
 * drifting 14 px, a parry glint on the flank it slipped away from, its
 * afterimage left behind from level 2, two gilt needles flicked off the glint
 * from level 3. One Malphus throws at most one every 150 ms (neon), so a
 * hail of shots never strobes.
 */

/**
 * Take B, "Vicious Kinetic", tuned: paint over ink, Modern alone adding a
 * soft glow on the slash. sol's takes (`art-samples/labfx/b/IC3/`), neon's
 * picks (1 Dec 2026): slash take b (a bold crescent with a double-whip
 * tail), blur take b (three staggered wisps), glint take a (a heavy tilted
 * 4-point star) laid as pale paint over ink, keeping the gold for the word
 * and the needles. neon's footage round spread the three apart (afterimage 20 px
 * behind, slash 6 -> 22 px ahead, glint on the shoulder it left) and held
 * them long enough to read; its last round faded the afterimage before the
 * slash, mirrored the tilt for a dodge to the left and lowered it onto the
 * crouched body. Nine pieces at most.
 */
export const MALPHUS_B: BurstKit = {
  floor: { cell: "slash", px: 64 },
  sheet: {
    cells: ["slash", "blur", "glint", "needle"],
    columns: 4,
    oneLook: true,
    reach: { slash: 0.932, blur: 0.926, glint: 1.063, needle: 0.914 },
  },
  pieces: [
    // The afterimage, left 12 px behind where it stood (level 2): faint, gone before the slash.
    { cell: "blur", light: true, tint: "ink", blend: "normal", alpha: 0.3, from: 2, low: false, at: "hit", offset: [-12, 0], size: [29, 29], squash: 1.12, delay: 0, life: 170, hold: 0.24, aim: 0 },
    { cell: "blur", light: true, tint: "core", blend: "normal", alpha: 0.32, from: 2, low: false, at: "hit", offset: [-12, 0], size: [26, 26], delay: 0, life: 170, hold: 0.24, aim: 0 },
    // The slash of the sidestep from the first frame, tilted 8 degrees up into it (either way), drifting 4 -> 12 px.
    { cell: "slash", light: true, tint: "ink", blend: "normal", alpha: 0.95, from: 1, low: true, at: "hit", offset: [4, 0], size: [48, 48], squash: 1.16, delay: 0, life: 240, hold: 0.5, aim: -8, mirror: true, push: 8 },
    { cell: "slash", look: "modern", light: true, tint: "main", alpha: 0.32, crowd: 2, thin: 0.3, from: 1, low: false, at: "hit", offset: [4, 0], size: [58, 58], squash: 1.1, delay: 0, life: 220, hold: 0.5, aim: -8, mirror: true, push: 8 },
    { cell: "slash", light: true, tint: "core", blend: "normal", alpha: 1, from: 1, low: true, at: "hit", offset: [4, 0], size: [45, 45], squash: 1.1, delay: 0, life: 240, hold: 0.5, aim: -8, mirror: true, push: 8 },
    // The glint where the blow glanced by: the rear shoulder, overlapping the slash's peak.
    { cell: "glint", light: true, tint: "ink", blend: "normal", alpha: 0.9, from: 1, low: false, at: "hit", offset: [-10, 0], lift: 2, size: [28, 28], squash: 1.08, delay: 0, life: 190, fadeIn: 20, hold: 0.42, turn: 40, jitter: 8 },
    { cell: "glint", light: true, tint: "core", blend: "normal", alpha: 1, from: 1, low: false, at: "hit", offset: [-10, 0], lift: 2, size: [26, 26], delay: 0, life: 190, fadeIn: 20, hold: 0.42, turn: 40, jitter: 8 },
    // Two gilt needles flicked off the glint, +-30 degrees off the rear axis, clear of the afterimage (level 3).
    { cell: "needle", light: true, tint: "accent", blend: "normal", alpha: 0.92, from: 3, low: false, at: "hit", offset: [-14, 0], lift: 2, copies: 2, spread: 60, size: [16, 16], delay: 10, life: 190, hold: 0.42, aim: 180, push: 26 },
  ],
  modern: { main: [0xf2f0c8, 0xc8c46a], core: [0xf5f4da, 0xd9d696], ink: [0x2a3812, 0x4d6622], accent: [0xffe066, 0xe6bc2e], hit: 0xe6e08a },
  classic: { main: [0xd2d0b4, 0x9c9a6e], core: [0xdedcc4, 0xc7c49b], ink: [0x394224, 0x4f5c35], accent: [0xccb666, 0xb39d4d], hit: 0x9c9a6e },
};

/** Px over Malphus's feet the burst sits: its body, under "Dodge". */
export const DODGE_BODY_LIFT = 5;
/** One Malphus throws at most one burst this often, ms. */
export const DODGE_GAP_MS = 150;
/** Other dodges within this many px (on the ground) make a crowd. */
const CROWD_NEAR = 45;

/** Malphus's dodges in one fight. */
export const playMalphus = (kit: BurstKit, context: LabFxContext): LabFxPlayer => {
  const recent = new RecentBursts();
  const length = ticks(burstLength(kit));
  const gap = ticks(DODGE_GAP_MS);
  let last = new Map<number, number>();
  return {
    event(event) {
      if (event.kind !== "dodge") return false;
      const malphus = context.host.creep(event.creepId);
      const rank = Math.max(1, malphus?.rank ?? 1);
      const before = last.get(event.creepId);
      if (before !== undefined && event.tick - before < gap) return false;
      last.set(event.creepId, event.tick);
      const feet = malphus?.at ?? context.host.ground(event.ix, event.iy);
      const body = { x: feet.x, y: feet.y - DODGE_BODY_LIFT };
      const seed = event.tick * 31 + event.creepId;
      // A sidestep left or right on screen.
      const angle = noise(seed, 9) < 0.5 ? 0 : Math.PI;
      const crowd = recent.add(feet, event.tick, length, CROWD_NEAR);
      const specs = planBurst(kit, { zoom: context.host.zoom?.() ?? 1, mirror: angle !== 0, from: body, hit: body, angle, rank, classic: context.classic, low: context.low, seed, crowd });
      for (const spec of specs.upright) context.emit(event.tick, spec);
      for (const spec of specs.flat) context.emitFlat(event.tick, spec);
      context.record({ move: MALPHUS_ID, rank, hits: 1, strikes: 0, placed: 0, creeps: 1, pieces: specs.upright.length + specs.flat.length });
      return false;
    },
    clear() {
      last = new Map();
      recent.clear();
    },
  };
};

export const LAB_FX = defineLabFx<BurstKit>({
  id: MALPHUS_ID,
  monster: "Malphus",
  name: "Dodge",
  kits: { b: MALPHUS_B },
  play: playMalphus,
});
