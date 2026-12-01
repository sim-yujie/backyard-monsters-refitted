import { BLINK_HOPS, BOLT_ID } from "@/game/combat/rules";
import type { Point } from "@/game/yard/YardGrid";
import { RecentBursts, burstLength, planBurst, type BurstKit, type BurstPiece } from "../burst";
import { defineLabFx, ticks, type LabFxContext, type LabFxPlayer } from "../kit";

/**
 * C3 Bolt, "Teleportation": when the end of its route is within 150, 300 or
 * 450 px (and 5, 10 or 15 waypoints; Lab level 1, 2, 3), a ranked Bolt
 * blinks there in {@link BLINK_HOPS} hops, about 0.14 s, untargetable. The
 * engine sends `blink{hop 1..10, ix, iy}` at each hop. Drawn in place of
 * today's 16 px blue ring per hop: a torn lightning streak along the path
 * every second hop, an X-flash where it lands, a torn crescent snap at the
 * launch and the landing from level 2, forked sparks crackling beside the
 * path from level 3. Its see-through flickering body stays as it is.
 */

/** When in the blink a piece shows: at the launch (hop 1), along the path, beside it, or at the landing (the last hop). */
export interface BlinkPiece extends BurstPiece {
  readonly moment: "launch" | "path" | "spark" | "land";
}

export interface BlinkKit extends BurstKit {
  readonly pieces: readonly BlinkPiece[];
}

/**
 * Take B, "Vicious Kinetic", tuned: paint over ink, Modern alone adding a
 * soft glow on the streak and the landing flash. sol's takes
 * (`art-samples/labfx/b/C3/`), neon's picks (1 Dec 2026): tear take a (a
 * crisp single-spine zigzag), claw take d (a notched torn crescent), spike
 * take b (a forked Z-dart), knot take a (a hot core with sharp X spikes).
 * neon's two footage rounds: the X-flash on top of a small, late landing
 * crescent, the sparks short and tight. The lead's third round (1 Dec 2026)
 * overrides neon's "gone within ~120 ms": a blink must read at 100% zoom at
 * least as clearly as today's chain of rings, so the streaks join up along
 * the whole path and are still up, fading, when the X-flash fires (about
 * 0.3 s); the X-flash is at least 110 px wide on screen and held ~0.24 s; the
 * landing crescent 1.4x (neon's third round).
 */
export const BOLT_B: BlinkKit = {
  floor: { cell: "knot", px: 110 },
  sheet: {
    cells: ["tear", "claw", "spike", "knot"],
    columns: 4,
    oneLook: true,
    reach: { tear: 0.916, claw: 1.004, spike: 0.934, knot: 1.184 },
  },
  pieces: [
    // The launch: a small crescent snap 12 px behind the start, horns toward the leap (level 2).
    { moment: "launch", cell: "claw", light: true, tint: "ink", blend: "normal", alpha: 0.65, from: 2, low: false, at: "from", offset: [-12, 0], size: [22, 25], squash: 1.1, delay: 0, life: 78, hold: 0.3, aim: 0, drift: [8, 0] },
    { moment: "launch", cell: "claw", light: true, tint: "core", blend: "normal", alpha: 0.65, from: 2, low: false, at: "from", offset: [-12, 0], size: [20, 23], delay: 0, life: 78, hold: 0.3, aim: 0, drift: [8, 0] },
    // The streak, stretched from two hops back to this one and a little past, so the streaks join into one torn
    // line along the whole path; thick enough to read at 100% and still up when the Bolt lands (~0.3 s).
    { moment: "path", cell: "tear", look: "modern", light: true, tint: "main", alpha: 0.7, crowd: 2, thin: 0.3, from: 1, low: false, at: "mid", span: true, minSpan: 56, maxSpan: 130, size: [1.25, 1.25], squash: 1.45, delay: 0, life: 300, hold: 0.5, aim: 0, jitter: 6 },
    { moment: "path", cell: "tear", light: true, tint: "ink", blend: "normal", alpha: 0.95, from: 1, low: true, at: "mid", span: true, minSpan: 56, maxSpan: 130, size: [1.3, 1.3], squash: 1.3, delay: 0, life: 320, hold: 0.55, aim: 0, jitter: 6 },
    { moment: "path", cell: "tear", light: true, tint: "core", blend: "normal", alpha: 1, from: 1, low: true, at: "mid", span: true, minSpan: 52, maxSpan: 124, size: [1.2, 1.2], squash: 1.15, delay: 0, life: 320, hold: 0.55, aim: 0, jitter: 6 },
    // Short forked sparks tight beside the path, 8 px off it on alternating sides (level 3).
    { moment: "spark", cell: "spike", light: true, tint: "ink", blend: "normal", alpha: 0.85, from: 3, low: false, at: "hit", offset: [0, 8], size: [22, 22], squash: 1.1, delay: 0, life: 68, hold: 0.3, aim: 155, mirror: true, push: 4 },
    { moment: "spark", cell: "spike", light: true, tint: "accent", blend: "normal", alpha: 0.85, from: 3, low: false, at: "hit", offset: [0, 8], size: [20, 20], delay: 0, life: 68, hold: 0.3, aim: 155, mirror: true, push: 4 },
    // The landing: a soft cobalt glow (Modern), a braking crescent 22 px ahead 28 ms later (level 2; 1.4x
    // neon's third round), and the X-flash on top of all of it (at least 110 px on screen, held ~0.1 s, gone by 0.24 s).
    { moment: "land", cell: "knot", look: "modern", light: true, tint: "main", alpha: 0.45, crowd: 2, thin: 0.3, from: 1, low: false, at: "hit", size: [102, 80], delay: 0, life: 200, hold: 0.4, turn: 0, jitter: 15 },
    { moment: "land", cell: "claw", light: true, tint: "ink", blend: "normal", alpha: 0.75, from: 2, low: false, at: "hit", offset: [22, 0], size: [38, 43], squash: 1.1, delay: 28, life: 190, hold: 0.4, aim: 180, drift: [11, 0] },
    { moment: "land", cell: "claw", light: true, tint: "core", blend: "normal", alpha: 0.75, from: 2, low: false, at: "hit", offset: [22, 0], size: [35, 41], delay: 28, life: 190, hold: 0.4, aim: 180, drift: [11, 0] },
    { moment: "land", cell: "knot", light: true, tint: "ink", blend: "normal", alpha: 0.95, from: 1, low: true, at: "hit", size: [75, 54], squash: 1.08, delay: 0, life: 240, hold: 0.45, turn: 0, jitter: 15 },
    { moment: "land", cell: "knot", light: true, tint: "core", blend: "normal", alpha: 1, from: 1, low: true, at: "hit", size: [69, 50], delay: 0, life: 240, hold: 0.45, turn: 0, jitter: 15 },
  ],
  modern: { main: [0xe8eeff, 0x6f8cff], core: [0xe0e7ff, 0x9bb0ff], ink: [0x111659, 0x202a99], accent: [0x4df2ff, 0x00c8ff], hit: 0x6f8cff },
  classic: { main: [0xc4cbe6, 0x6f7bb3], core: [0xcbd2eb, 0xaeb9de], ink: [0x252a5e, 0x363d7a], accent: [0x66b8c7, 0x4d9dad], hit: 0x6f7bb3 },
};

/** Px over Bolt's feet the blink is drawn: its body. */
export const BLINK_BODY_LIFT = 12;
/** Other blinks within this many px (on the ground) make a crowd. */
const CROWD_NEAR = 60;

/** The pieces of one moment, as a kit of their own. */
const momentKit = (kit: BlinkKit, moment: BlinkPiece["moment"]): BurstKit => ({
  ...kit,
  pieces: kit.pieces.filter((piece) => piece.moment === moment),
});

/** Which hops draw a streak: every second one, every fourth in a crowd or on low effects; the landing always. */
export const streakHop = (hop: number, sparse: boolean): boolean =>
  hop === BLINK_HOPS || (sparse ? hop % 4 === 0 : hop % 2 === 0);

/** Which hops throw sparks beside the path (level 3): the odd ones between launch and landing. */
export const sparkHop = (hop: number): boolean => hop > 1 && hop < BLINK_HOPS && hop % 2 === 1;

/** Bolt's blinks in one fight. */
export const playBolt = (kit: BlinkKit, context: LabFxContext): LabFxPlayer => {
  const kits = {
    launch: momentKit(kit, "launch"),
    path: momentKit(kit, "path"),
    spark: momentKit(kit, "spark"),
    land: momentKit(kit, "land"),
  };
  const recent = new RecentBursts();
  const length = ticks(burstLength(kit));
  /** Each blinking Bolt's points so far (launch first), its rank and its crowd. */
  let blinks = new Map<number, { points: Point[]; rank: number; crowd: number }>();

  const throwPieces = (part: BurstKit, tick: number, from: Point, hit: Point, rank: number, crowd: number, seed: number): number => {
    const specs = planBurst(part, { zoom: context.host.zoom?.() ?? 1, from, hit, rank, classic: context.classic, low: context.low, seed, crowd });
    for (const spec of specs.upright) context.emit(tick, spec);
    for (const spec of specs.flat) context.emitFlat(tick, spec);
    return specs.upright.length + specs.flat.length;
  };

  return {
    event(event) {
      if (event.kind !== "blink") return false;
      const host = context.host;
      const ground = host.ground(event.ix, event.iy);
      const at = { x: ground.x, y: ground.y - BLINK_BODY_LIFT };
      let blink = blinks.get(event.creepId);
      if (event.hop <= 1 || !blink) {
        const bolt = host.creep(event.creepId);
        const feet = bolt?.at ?? ground;
        const crowd = recent.add(feet, event.tick, length, CROWD_NEAR);
        blink = { points: [{ x: feet.x, y: feet.y - BLINK_BODY_LIFT }], rank: Math.max(1, bolt?.rank ?? 1), crowd };
        blinks.set(event.creepId, blink);
      }
      const { points, rank, crowd } = blink;
      const seed = event.tick * 31 + event.creepId * 7 + event.hop;
      const launch = points[0]!;
      let pieces = 0;
      if (event.hop <= 1) pieces += throwPieces(kits.launch, event.tick, launch, at, rank, crowd, seed);
      const sparse = crowd >= 3 || context.low;
      if (streakHop(event.hop, sparse)) {
        const back = points[Math.max(0, points.length - (sparse ? 4 : 2))]!;
        pieces += throwPieces(kits.path, event.tick, back, at, rank, crowd, seed);
      }
      if (sparkHop(event.hop) && crowd < 3) {
        const last = points[points.length - 1]!;
        pieces += throwPieces(kits.spark, event.tick, last, at, rank, crowd, seed);
      }
      points.push(at);
      if (event.hop >= BLINK_HOPS) {
        pieces += throwPieces(kits.land, event.tick, launch, at, rank, crowd, seed);
        blinks.delete(event.creepId);
      }
      context.record({ move: BOLT_ID, rank, hits: event.hop, strikes: 0, placed: 0, creeps: 0, pieces, tick: event.tick, at });
      return true;
    },
    clear() {
      blinks = new Map();
      recent.clear();
    },
  };
};

export const LAB_FX = defineLabFx<BlinkKit>({
  id: BOLT_ID,
  monster: "Bolt",
  name: "Teleportation",
  kits: { b: BOLT_B },
  play: playBolt,
});
