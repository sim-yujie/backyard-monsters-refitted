import { VALGOS_ID, VALGOS_WALL_RADIUS, valgosExtraWalls } from "@/game/combat/rules";
import type { Point } from "@/game/yard/YardGrid";
import { RecentBursts, burstLength, planBurst, type BurstKit, type BurstPiece } from "../burst";
import { defineLabFx, ticks, type LabFxBuilding, type LabFxContext, type LabFxPlayer } from "../kit";

/**
 * IC4 Valgos, "Wall Crusher": a ranked attacking Valgos's blow on a wall also
 * lands on the 1, 2 or 3 nearest standing walls (`valgosExtraWalls`, Lab
 * level 1, 2, 3) within {@link VALGOS_WALL_RADIUS} of it, measured between
 * wall middles in YARD units (`engine.ts` `crushWalls`). The engine sends
 * only the first wall's `hit`; the others just lose health. Drawn: a pale
 * fissure from the wall struck to each wall it crushes and a burst of grit on
 * each, an impact arc and flying rubble on the wall struck from level 2.
 * Today nothing shows on the extra walls.
 */

/** Where a piece shows: once on the wall struck, or once per wall it crushes (stretched from the one struck). */
export interface CrushPiece extends BurstPiece {
  readonly moment: "struck" | "chain" | "glow";
}

export interface CrushKit extends BurstKit {
  readonly pieces: readonly CrushPiece[];
}

/**
 * Take B, "Vicious Kinetic", tuned: paint over ink, Modern alone adding a
 * soft glow on the first fissure (level 1 to 2). Shared paintings (the
 * plan's): the fissure (take b) for the cracks, the grittier star (take c)
 * for the grit, the shock arc (take a) for the impact; rubble chips painted
 * for Modern and for Classic (`art-samples/labfx/b/IC4/rubble-m`, `-c`, take
 * a, after neon's footage round). At most ten pieces however many walls it
 * crushes: a fissure (ink and paint) and grit per crushed wall, the arc and
 * the rubble on the wall struck from level 2; at level 3 the third wall gets
 * its fissure without grit, and the glow gives way. The crushed walls light
 * up one after the other, 42 ms apart, down the wall line (neon's second
 * round, which also made the grit smaller and the chips thrown out).
 */
export const VALGOS_B: CrushKit = {
  floor: { cell: "shatter", px: 36 },
  sheet: {
    cells: ["crack", "shatter", "shock", "rubble"],
    columns: 4,
    reach: { crack: 0.959, shatter: 1.211, shock: 1.052, rubble: 0.94 },
  },
  pieces: [
    // On the wall struck (level 2 up): the impact arc, one pale cyan stroke, and chips thrown up and out, spinning.
    { moment: "struck", cell: "shock", light: true, tint: "main", blend: "normal", alpha: 0.95, from: 2, low: false, at: "from", size: [48, 56], squash: 0.62, delay: 0, life: 165, hold: 0.4, aim: -90 },
    { moment: "struck", cell: "rubble", light: false, tint: "solid", alpha: 0.85, from: 2, low: false, at: "from", size: [26, 15], delay: 15, life: 170, hold: 0.41, turn: 0, jitter: 30, spin: 50, drift: [12, -12] },
    // On each crushed wall the grit first (behind the fissure), 8 px up the wall, popping 0.55x -> 1x;
    // then the fissure from the wall struck, stretched between their middles, held bright to 140 ms.
    { moment: "chain", cell: "shatter", light: true, tint: "accent", blend: "normal", alpha: 0.75, from: 1, low: false, at: "hit", lift: 8, size: [20, 36], delay: 0, life: 140, hold: 0.32 },
    { moment: "chain", cell: "crack", light: true, tint: "ink", blend: "normal", alpha: 0.95, from: 1, low: true, at: "mid", span: true, minSpan: 26, maxSpan: 96, size: [1.12, 1.18], squash: 1.0, delay: 0, life: 270, fadeIn: 30, hold: 0.52, aim: 0, jitter: 4 },
    { moment: "chain", cell: "crack", light: true, tint: "core", blend: "normal", alpha: 1, from: 1, low: true, at: "mid", span: true, minSpan: 24, maxSpan: 90, size: [1.05, 1.1], squash: 0.85, delay: 0, life: 270, fadeIn: 30, hold: 0.52, aim: 0, jitter: 4 },
    // The Modern glow under the first fissure only (levels 1 and 2): one piece, however many walls.
    { moment: "glow", cell: "crack", look: "modern", light: true, tint: "main", alpha: 0.5, crowd: 2, from: 1, upTo: 2, low: false, at: "mid", span: true, minSpan: 24, maxSpan: 90, size: [1.05, 1.1], squash: 1.45, delay: 0, life: 220, fadeIn: 30, hold: 0.5, aim: 0 },
  ],
  modern: { main: [0xe8faff, 0x5ccfff], core: [0xe0f8ff, 0x8ce0ff], ink: [0x083854, 0x106391], accent: [0xffb259, 0xe68a2e], hit: 0x8ce0ff },
  classic: { main: [0xc4dce6, 0x6f9bb3], core: [0xc4dce6, 0x9cc6d9], ink: [0x1c4257, 0x2a5a75], accent: [0xc7935a, 0xab7943], hit: 0x6f9bb3 },
};

/** Px over a wall's middle the cracks are drawn: on its face. */
export const WALL_LIFT = 8;
/** Screen px that hold every wall within the engine's yard radius (the farthest: straight across, 60 x 1.414). */
const SCREEN_REACH = Math.ceil(VALGOS_WALL_RADIUS * Math.SQRT2) + 2;
/** Other crushes within this many px (on the ground) make a crowd. */
const CROWD_NEAR = 60;

/**
 * A screen offset (world px) back in yard units, squared: the screen is
 * `x = ix - iy`, `y = (ix + iy) / 2` (`AttackBattleLayer.groundWorld`), so
 * `dix = dy + dx / 2` and `diy = dy - dx / 2`.
 */
export const yardDistanceSquared = (from: Point, to: Point): number => {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dix = dy + dx / 2;
  const diy = dy - dx / 2;
  return dix * dix + diy * diy;
};

/**
 * The walls a rank's blow on `struck` crushes, as the engine picks them: the
 * nearest standing walls whose middles lie within {@link VALGOS_WALL_RADIUS}
 * yard units of its middle, nearest first (whole squared units, then id).
 */
export const crushedWalls = (struck: LabFxBuilding, near: readonly LabFxBuilding[], rank: number): LabFxBuilding[] => {
  const reach = VALGOS_WALL_RADIUS * VALGOS_WALL_RADIUS;
  return near
    .filter((one) => one.wall && one.id !== struck.id)
    .map((one) => ({ one, squared: Math.trunc(yardDistanceSquared(struck.at, one.at) + 1e-6) }))
    .filter(({ squared }) => squared < reach)
    .sort((a, b) => a.squared - b.squared || a.one.id - b.one.id)
    .slice(0, valgosExtraWalls(rank))
    .map(({ one }) => one);
};

/** Valgos's crushes in one fight. */
export const playValgos = (kit: CrushKit, context: LabFxContext): LabFxPlayer => {
  const struckKit: BurstKit = { ...kit, pieces: kit.pieces.filter((piece) => piece.moment === "struck") };
  const chainKit: BurstKit = { ...kit, pieces: kit.pieces.filter((piece) => piece.moment === "chain") };
  /** The third crushed wall (level 3) gets its fissure but no grit: ten pieces at most. */
  const crackOnly: BurstKit = { ...chainKit, pieces: chainKit.pieces.filter((piece) => piece.cell !== "shatter") };
  const stagger = ticks(42);
  const glowKit: BurstKit = { ...kit, pieces: kit.pieces.filter((piece) => piece.moment === "glow") };
  const recent = new RecentBursts();
  const length = ticks(burstLength(kit));
  return {
    event(event) {
      if (event.kind !== "hit" || event.buildingId < 0) return false;
      const host = context.host;
      const valgos = host.creep(event.creepId);
      if (!valgos || valgos.monsterId !== VALGOS_ID || valgos.rank < 1 || valgos.friendly) return false;
      const struck = host.building(event.buildingId);
      if (!struck || !struck.wall) return false;
      const walls = crushedWalls(struck, host.buildingsNear(struck.at, SCREEN_REACH, struck.id), valgos.rank);
      if (walls.length === 0) return false;
      // Low effects: the fissures to the two nearest only (four pieces at most).
      const drawn = context.low ? walls.slice(0, 2) : walls;
      const lift = (at: Point): Point => ({ x: at.x, y: at.y - WALL_LIFT });
      const from = lift(struck.at);
      const crowd = recent.add(struck.at, event.tick, length, CROWD_NEAR);
      const base = { rank: valgos.rank, classic: context.classic, low: context.low, crowd };
      const specs = [
        ...planBurst(struckKit, { zoom: context.host.zoom?.() ?? 1, ...base, from, hit: from, angle: 0, seed: event.tick * 31 + struck.id }).upright,
        ...drawn.flatMap((wall, index) => [
          ...(index === 0 ? planBurst(glowKit, { zoom: context.host.zoom?.() ?? 1, ...base, from, hit: lift(wall.at), seed: 1 }).upright : []),
          ...planBurst(index >= 2 ? crackOnly : chainKit, { zoom: context.host.zoom?.() ?? 1, ...base, from, hit: lift(wall.at), seed: event.tick * 31 + wall.id }).upright.map((spec) => ({
            ...spec,
            delay: (spec.delay ?? 0) + index * stagger,
          })),
        ]),
      ];
      for (const spec of specs) context.emit(event.tick, spec);
      for (const wall of walls) context.flashBuilding(wall.id, event.tick);
      context.record({ move: VALGOS_ID, rank: valgos.rank, hits: walls.length, strikes: walls.length, placed: walls.length, creeps: 0, pieces: specs.length });
      return false;
    },
    clear() {
      recent.clear();
    },
  };
};

export const LAB_FX = defineLabFx<CrushKit>({
  id: VALGOS_ID,
  monster: "Valgos",
  name: "Wall Crusher",
  kits: { b: VALGOS_B },
  play: playValgos,
});
