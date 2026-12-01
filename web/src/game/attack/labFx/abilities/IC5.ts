import { BALTHAZAR_ID } from "@/game/combat/rules";
import { RecentBursts, burstLength, planBurst, type BurstKit } from "../burst";
import { defineLabFx, ticks, type LabFxContext, type LabFxPlayer } from "../kit";

/**
 * IC5 Balthazar, "Monster Hunter": a ranked Balthazar's blows on monsters do
 * 2x, 3x or 3x (`balthazarMonsterMultiplier`, Lab level 1, 2, 3), attacking
 * or defending; its blows on buildings are unchanged. No event of its own:
 * its `hit` with `creepTargetId >= 0` is the blow on a monster. Drawn: about
 * 200 ms on the struck monster's body, never on a building: a triple-rake
 * claw sweeping through it and an X puncture, jaws clamping from level 2, two
 * splinters flicked on from level 3. The bigger numbers stay as they are.
 */

/**
 * Take B, "Vicious Kinetic", tuned: paint over ink, Modern alone adding a
 * soft glow on the rake. sol's takes (`art-samples/labfx/b/IC5/`), neon's
 * picks (1 Dec 2026): rend take a (three clean rakes), bite take c (bold
 * open jaws), cross take c (a straight needle-X), the shared needle for the
 * splinters. neon's two footage rounds split it into rend then chomp (the
 * rake 0-95 ms in garnet, the X on top and gone by 65 ms, small jaws
 * snapping 70-155 ms), kept the needles close and faded every ink before
 * its paint. Ten pieces at most; the glow
 * gives way to the splinters at level 3.
 */
export const BALTHAZAR_B: BurstKit = {
  floor: { cell: "rend", px: 64 },
  sheet: {
    cells: ["rend", "bite", "cross", "needle"],
    columns: 4,
    oneLook: true,
    reach: { rend: 1.102, bite: 0.954, cross: 1.018, needle: 0.914 },
  },
  pieces: [
    // Rend, then chomp: the rake first (0-95 ms), garnet paint over ink, sweeping 20 px through along the blow;
    // every ink fades before its paint, so nothing lingers as a dark smear.
    { cell: "rend", light: true, tint: "ink", blend: "normal", alpha: 0.95, from: 1, low: true, at: "hit", offset: [-6, 0], size: [48, 48], squash: 0.88, delay: 0, life: 85, hold: 0.55, aim: 0, jitter: 12, push: 20 },
    { cell: "rend", look: "modern", light: true, tint: "main", alpha: 0.4, crowd: 2, thin: 0.3, upTo: 2, from: 1, low: false, at: "hit", offset: [-6, 0], size: [44, 44], squash: 0.8, delay: 0, life: 90, hold: 0.5, aim: 0, jitter: 12, push: 20 },
    { cell: "rend", light: true, tint: "accent", blend: "normal", alpha: 0.95, from: 1, low: true, at: "hit", offset: [-6, 0], size: [44, 44], squash: 0.8, delay: 0, life: 95, hold: 0.68, aim: 0, jitter: 12, push: 20 },
    // The X puncture over it, 22 degrees off upright and 4 px higher, popping 0.65x -> 1.1x, gone by 65 ms.
    { cell: "cross", light: true, tint: "ink", blend: "normal", alpha: 0.9, from: 1, low: false, at: "hit", lift: 4, size: [24, 44], squash: 1.08, delay: 0, life: 50, hold: 0.6, turn: 22, jitter: 6 },
    { cell: "cross", light: true, tint: "core", blend: "normal", alpha: 1, from: 1, low: false, at: "hit", lift: 4, size: [21, 40], delay: 0, life: 65, hold: 0.62, turn: 22, jitter: 6 },
    // Then the jaws snap shut (level 2), upright, 70-155 ms, small and sharp.
    { cell: "bite", light: true, tint: "ink", blend: "normal", alpha: 0.85, from: 2, low: false, at: "hit", size: [44, 37], squash: 0.92, delay: 70, life: 60, hold: 0.58, turn: 0, jitter: 8 },
    { cell: "bite", light: true, tint: "core", blend: "normal", alpha: 0.9, from: 2, low: false, at: "hit", size: [40, 34], squash: 0.85, delay: 70, life: 85, hold: 0.59, turn: 0, jitter: 8 },
    // Two crimson needles whipped 10 -> 36 px out along the blow, braking hard (level 3).
    { cell: "needle", light: true, tint: "ink", blend: "normal", alpha: 0.9, from: 3, low: false, at: "hit", offset: [10, 0], copies: 2, spread: 36, size: [29, 29], squash: 1.1, delay: 15, life: 70, hold: 0.6, aim: 0, push: 26 },
    { cell: "needle", light: true, tint: "accent", blend: "normal", alpha: 1, from: 3, low: false, at: "hit", offset: [10, 0], copies: 2, spread: 36, size: [26, 26], delay: 15, life: 100, hold: 0.6, aim: 0, push: 26 },
  ],
  modern: { main: [0xffd6dc, 0xff5a70], core: [0xffe3e6, 0xff96a3], ink: [0x520612, 0x8f0d21], accent: [0xff334b, 0xd9142b], hit: 0xff5a70 },
  classic: { main: [0xdcc0c4, 0xa65560], core: [0xe6c8cc, 0xd1a1a7], ink: [0x571a22, 0x732630], accent: [0xc44b59, 0xa63643], hit: 0xa65560 },
};

/** Px over the struck monster's feet the burst sits: its body. */
const BODY_LIFT = 8;
/** Other bursts within this many px (on the ground) make a crowd. */
const CROWD_NEAR = 45;
/** One monster takes at most one burst this often, ms, however many Balthazars bite it. */
export const HUNT_GAP_MS = 160;

/** Balthazar's hunts in one fight. */
export const playBalthazar = (kit: BurstKit, context: LabFxContext): LabFxPlayer => {
  const recent = new RecentBursts();
  const length = ticks(burstLength(kit));
  const gap = ticks(HUNT_GAP_MS);
  /** Each struck monster's last burst, tick. */
  let last = new Map<number, number>();
  return {
    event(event) {
      if (event.kind !== "hit" || event.creepTargetId < 0 || event.amount <= 0) return false;
      const host = context.host;
      const hunter = host.creep(event.creepId);
      if (!hunter || hunter.monsterId !== BALTHAZAR_ID || hunter.rank < 1) return false;
      const before = last.get(event.creepTargetId);
      if (before !== undefined && event.tick - before < gap) return false;
      last.set(event.creepTargetId, event.tick);
      if (last.size > 256) for (const [id, at] of last) if (event.tick - at >= gap) last.delete(id);
      const feet = host.creepAt(event.creepTargetId) ?? host.ground(event.targetIx, event.targetIy);
      const hit = { x: feet.x, y: feet.y - BODY_LIFT };
      const from = { x: hunter.at.x, y: hunter.at.y - BODY_LIFT };
      const crowd = recent.add(feet, event.tick, length, CROWD_NEAR);
      const specs = planBurst(kit, { zoom: context.host.zoom?.() ?? 1,
        from,
        hit,
        rank: hunter.rank,
        classic: context.classic,
        low: context.low,
        seed: event.tick * 31 + event.creepTargetId,
        crowd,
      });
      for (const spec of specs.upright) context.emit(event.tick, spec);
      for (const spec of specs.flat) context.emitFlat(event.tick, spec);
      context.record({ move: BALTHAZAR_ID, rank: hunter.rank, hits: 1, strikes: 0, placed: 0, creeps: 1, pieces: specs.upright.length + specs.flat.length });
      return false;
    },
    clear() {
      last = new Map();
      recent.clear();
    },
  };
};

export const LAB_FX = defineLabFx<BurstKit>({
  id: BALTHAZAR_ID,
  monster: "Balthazar",
  name: "Monster Hunter",
  kits: { b: BALTHAZAR_B },
  play: playBalthazar,
});
