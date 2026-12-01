import { ICHI_ID } from "@/game/combat/rules";
import type { Point } from "@/game/yard/YardGrid";
import { RecentBursts, burstLength, planBurst, type BurstKit } from "../burst";
import { defineLabFx, ticks, type LabFxContext, type LabFxPlayer } from "../kit";

/**
 * C6 Ichi, "Thorns": each blow that hurts a ranked Ichi sends 7, 10 or 13%
 * (`thornsShare`, Lab level 1, 2, 3) of the health it lost back at whoever
 * struck it. The engine tells it two ways: at a tower, `thorns{creepId: Ichi,
 * buildingId}`; at a monster, the Ichi's own `hurt` and then the striker's
 * `hurt` marked `thorns`, on the same tick. Drawn: a barbed quill flying from
 * Ichi to the striker and a snap on it as it lands, Ichi's spines bristling
 * toward it from level 2, two splinters thrown on from level 3; about 200 ms.
 * The number and its thorn mark stay as they are. One Ichi throws at most
 * one burst every 220 ms (neon), so a hail of tower shots never strobes.
 */

/**
 * Take B, "Vicious Kinetic", tuned: paint over ink, Modern alone adding a
 * soft glow on the quill. sol's takes (`art-samples/labfx/b/C6/`), neon's
 * picks (1 Dec 2026): quill-2 take c and fan-2 take b (repainted chunkier
 * after neon's first footage round: a thick thorn with bold hooked barbs,
 * three wedge thorns), barb take c (a clean barbed dart), the shared star
 * take a laid as pale paint over ink for the snap. neon's last round held
 * each step long enough to read (quill 145 ms, snap 115, fan 140) and gave
 * the snap and splinters their ink. Ten pieces at most.
 */
export const ICHI_B: BurstKit = {
  floor: { cell: "quill", px: 56 },
  sheet: {
    cells: ["quill", "fan", "barb", "snap"],
    columns: 4,
    oneLook: true,
    reach: { quill: 0.912, fan: 0.912, barb: 0.916, snap: 1.204 },
  },
  pieces: [
    // Ichi's spines bristle toward the striker (level 2), tips clear of its body, punching 0.75x -> 1.05x;
    // they give way once three other thorns bursts are close by. Modern: one pale ochre paint;
    // Classic: pale paint over ink (the slot Modern's glow takes).
    { cell: "fan", look: "modern", light: true, tint: "main", blend: "normal", alpha: 1, crowd: 2, from: 2, low: false, at: "from", offset: [11, 0], size: [28, 40], delay: 0, life: 140, hold: 0.54, aim: 0 },
    { cell: "fan", look: "classic", light: true, tint: "ink", blend: "normal", alpha: 0.85, crowd: 2, from: 2, low: false, at: "from", offset: [11, 0], size: [32, 46], squash: 1.08, delay: 0, life: 140, hold: 0.54, aim: 0 },
    { cell: "fan", look: "classic", light: true, tint: "core", blend: "normal", alpha: 1, crowd: 2, from: 2, low: false, at: "from", offset: [11, 0], size: [28, 40], delay: 0, life: 140, hold: 0.54, aim: 0 },
    // The quill, launched 14 px out of Ichi and flying to the striker in 145 ms, a soft ochre glow under it (Modern).
    { cell: "quill", look: "modern", light: true, tint: "main", alpha: 0.3, crowd: 2, thin: 0.3, from: 1, low: false, at: "from", offset: [14, 0], fly: true, size: [47, 47], delay: 0, life: 145, hold: 0.6, aim: 0 },
    { cell: "quill", light: true, tint: "ink", blend: "normal", alpha: 0.92, from: 1, low: true, at: "from", offset: [14, 0], fly: true, size: [50, 50], squash: 1.18, delay: 0, life: 145, hold: 0.76, aim: 0 },
    { cell: "quill", light: true, tint: "core", blend: "normal", alpha: 1, from: 1, low: true, at: "from", offset: [14, 0], fly: true, size: [40, 40], delay: 0, life: 145, hold: 0.76, aim: 0 },
    // The snap on the striker as the quill lands, popping and snapping off.
    { cell: "snap", light: true, tint: "ink", blend: "normal", alpha: 0.88, from: 1, low: true, at: "hit", size: [24, 41], squash: 1.06, delay: 100, life: 115, hold: 0.48 },
    { cell: "snap", light: true, tint: "core", blend: "normal", alpha: 1, from: 1, low: true, at: "hit", size: [20, 34], delay: 100, life: 115, hold: 0.48 },
    // Two splinters shot clear past the striker after impact (level 3).
    { cell: "barb", light: true, tint: "ink", blend: "normal", alpha: 0.9, from: 3, low: false, at: "hit", offset: [10, 0], copies: 2, spread: 60, size: [27, 27], squash: 1.12, delay: 105, life: 140, hold: 0.55, aim: 0, push: 46 },
    { cell: "barb", light: true, tint: "accent", blend: "normal", alpha: 1, from: 3, low: false, at: "hit", offset: [10, 0], copies: 2, spread: 60, size: [22, 22], delay: 105, life: 140, hold: 0.55, aim: 0, push: 46 },
  ],
  modern: { main: [0xfff0c8, 0xe8b84a], core: [0xfff4d4, 0xf5d17f], ink: [0x4d2e05, 0x824f0c], accent: [0xf5a623, 0xd9820b], hit: 0xf5c25a },
  classic: { main: [0xdccda8, 0xa88a55], core: [0xe6d9b8, 0xd4c196], ink: [0x543a1b, 0x6e4e27], accent: [0xc28d42, 0xa6722d], hit: 0xa88a55 },
};

/** Px over a monster's feet the burst aims: its body. */
const BODY_LIFT = 6;
/** Px over a tower's middle the snap lands (under the number). */
const TOWER_LIFT = 14;
/** One Ichi throws at most one burst this often, ms. */
export const THORNS_GAP_MS = 220;
/** Other thorns within this many px (on the ground) make a crowd. */
const CROWD_NEAR = 45;

/** Ichi's thorns in one fight. */
export const playIchi = (kit: BurstKit, context: LabFxContext): LabFxPlayer => {
  const recent = new RecentBursts();
  const length = ticks(burstLength(kit));
  const gap = ticks(THORNS_GAP_MS);
  /** Each Ichi's last burst, tick. */
  let last = new Map<number, number>();
  /** The last ranked Ichi hurt this tick: a monster's thorns hurt follows it. */
  let hurtIchi: { tick: number; id: number } | null = null;

  const draw = (tick: number, ichiId: number, target: Point, seed: number): void => {
    const ichi = context.host.creep(ichiId);
    if (!ichi || ichi.rank < 1) return;
    const before = last.get(ichiId);
    if (before !== undefined && tick - before < gap) return;
    last.set(ichiId, tick);
    const from = { x: ichi.at.x, y: ichi.at.y - BODY_LIFT };
    const crowd = recent.add(target, tick, length, CROWD_NEAR);
    const specs = planBurst(kit, { zoom: context.host.zoom?.() ?? 1, from, hit: target, rank: ichi.rank, classic: context.classic, low: context.low, seed, crowd });
    for (const spec of specs.upright) context.emit(tick, spec);
    for (const spec of specs.flat) context.emitFlat(tick, spec);
    context.record({ move: ICHI_ID, rank: ichi.rank, hits: 1, strikes: 0, placed: 0, creeps: 0, pieces: specs.upright.length + specs.flat.length });
  };

  return {
    event(event) {
      if (event.kind === "thorns") {
        const middle = context.host.building(event.buildingId)?.at ?? context.host.ground(event.ix, event.iy);
        draw(event.tick, event.creepId, { x: middle.x, y: middle.y - TOWER_LIFT }, event.tick * 31 + event.buildingId);
        return false;
      }
      if (event.kind !== "hurt") return false;
      if (event.thorns === true) {
        if (!hurtIchi || hurtIchi.tick !== event.tick) return false;
        const feet = context.host.creepAt(event.creepId) ?? context.host.ground(event.ix, event.iy);
        draw(event.tick, hurtIchi.id, { x: feet.x, y: feet.y - BODY_LIFT }, event.tick * 31 + event.creepId);
        return false;
      }
      const hurt = context.host.creep(event.creepId);
      if (hurt && hurt.monsterId === ICHI_ID && hurt.rank > 0) hurtIchi = { tick: event.tick, id: event.creepId };
      return false;
    },
    clear() {
      last = new Map();
      hurtIchi = null;
      recent.clear();
    },
  };
};

export const LAB_FX = defineLabFx<BurstKit>({
  id: ICHI_ID,
  monster: "Ichi",
  name: "Thorns",
  kits: { b: ICHI_B },
  play: playIchi,
});
