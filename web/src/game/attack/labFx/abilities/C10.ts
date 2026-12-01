import { CRABATRON_ID } from "@/game/combat/rules";
import type { Point } from "@/game/yard/YardGrid";
import { RecentBursts, burstLength, planBurst, type BurstKit } from "../burst";
import { defineLabFx, ticks, type LabFxContext, type LabFxPlayer } from "../kit";

/**
 * C10 Crabatron, "Critical Hits": each blow has a 10, 15 or 20% chance
 * (`critChance`, Lab level 1, 2, 3) to do double damage (`CRIT_MULTIPLIER`).
 * The engine marks it two ways: a blow on a building is a `hit` carrying
 * `bonus`; a blow on a monster is the victim's `hurt` carrying `bonus`, then
 * Crabatron's own `hit` (no bonus) on the same tick. Drawn: a short tangerine
 * burst on the impact, about 200 ms, over before his next swing: the pincer
 * cross and an orange flare star, a lance slashed across from level 2, two
 * cinder needles flying on from level 3. The orange "(+X)" and the number's
 * pop stay as they are; the burst sits under the number, on the body or the
 * point of contact.
 */

/**
 * Take B, "Vicious Kinetic", tuned: paint over ink, Modern alone adding a
 * soft glow on the pincer. sol's takes (`art-samples/labfx/b/C10/`), neon's
 * picks (1 Dec 2026): pincer-2 take a (repainted after neon's first footage
 * round: two bold solid jaws, tips crossing, in place of the wispy X), lance take a (a
 * straight double-pointed piercer), the shared star take a tinted with the
 * orange accent (pale would fuse the centre into one blob), the shared
 * needle. neon's two footage rounds set the sizes and timing: the lance
 * 116 px at L3 and 210 ms, the needles thrown from the jaws' rim, the star
 * on top with no ink of its own, the glow at every level. Ten pieces at most
 * (L3, Modern).
 */
export const CRABATRON_B: BurstKit = {
  floor: { cell: "pincer", px: 76 },
  sheet: {
    cells: ["pincer", "lance", "star", "needle"],
    columns: 4,
    oneLook: true,
    reach: { pincer: 0.959, lance: 0.911, star: 1.204, needle: 0.914 },
  },
  pieces: [
    // Every ink first, then the paint over it, so the inks never darken a stroke above.
    // The pincer jaws, turned 82 degrees so they read as jaws clamping from the side (not a bow-tie),
    // at full strength from the first frame, biting shut 1.22x -> 0.94x.
    { cell: "pincer", light: true, tint: "ink", blend: "normal", alpha: 0.95, from: 1, low: true, at: "hit", size: [63, 49], squash: 1.1, delay: 0, life: 250, hold: 0.5, turn: 82, jitter: 8 },
    // The lance slashed across the blow at +-25 degrees, both tips well past the jaws, punched in.
    { cell: "lance", light: true, tint: "ink", blend: "normal", alpha: 0.95, from: 2, low: false, at: "hit", offset: [5, 0], size: [80, 112], squash: 1.36, delay: 0, life: 210, hold: 0.43, aim: 25, mirror: true },
    // Two cinder needles thrown from the jaws' rim, 28 -> 68 px out, on the diagonals.
    { cell: "needle", light: true, tint: "ink", blend: "normal", alpha: 0.95, from: 3, low: false, at: "hit", offset: [28, 0], copies: 2, spread: 90, size: [34, 31], squash: 1.12, delay: 0, life: 250, hold: 0.5, aim: 0, jitter: 10, push: 40 },
    { cell: "pincer", light: true, tint: "core", blend: "normal", alpha: 1, from: 1, low: true, at: "hit", size: [56, 44], delay: 0, life: 250, hold: 0.5, turn: 82, jitter: 8 },
    { cell: "pincer", look: "modern", light: true, tint: "main", alpha: 0.38, crowd: 2, thin: 0.3, from: 1, low: false, at: "hit", size: [74, 58], delay: 0, life: 190, hold: 0.3, turn: 82, jitter: 8 },
    { cell: "lance", light: true, tint: "core", blend: "normal", alpha: 1, from: 2, low: false, at: "hit", offset: [5, 0], size: [70, 98], squash: 1.3, delay: 0, life: 210, hold: 0.43, aim: 25, mirror: true },
    // The flare star on top, turned 45 degrees off the lance, popping 1.18x -> 0.9x (no ink of its own: the jaws' is under it).
    { cell: "star", light: true, tint: "accent", blend: "normal", alpha: 0.95, from: 1, low: false, at: "hit", size: [61, 47], delay: 0, life: 200, hold: 0.45, aim: -45, mirror: true, jitter: 10 },
    { cell: "needle", light: true, tint: "accent", blend: "normal", alpha: 1, from: 3, low: false, at: "hit", offset: [28, 0], copies: 2, spread: 90, size: [30, 27], delay: 0, life: 250, hold: 0.5, aim: 0, jitter: 10, push: 40 },
  ],
  modern: { main: [0xffe2bd, 0xff8a2a], core: [0xfff0d4, 0xffbd6e], ink: [0x5c1e04, 0x9e3a0a], accent: [0xff7a1a, 0xff5200], hit: 0xff9a3c },
  classic: { main: [0xe0c9ac, 0xb87a4a], core: [0xe8d5bc, 0xd6b792], ink: [0x5e2c16, 0x7a3d22], accent: [0xc9783e, 0xad5e28], hit: 0xb87a4a },
};

/** Px over a monster's feet the burst sits: on its body, under the number. */
export const CRIT_BODY_LIFT = 6;
/** A blow on a building lands this share of the way from its middle to the striker, lifted as the spark is. */
const CONTACT_SHARE = 0.45;
const CONTACT_LIFT = 10;
/** Other crits within this many px (on the ground) make a crowd. */
const CROWD_NEAR = 45;
/** How far a Crabatron may stand from his victim and still be taken for the striker, px. */
const STRIKER_NEAR = 90;

/** Where a blow on a building is drawn landing: between its middle and the striker (as `AttackBattleLayer.onHit`'s spark). */
export const contactPoint = (middle: Point, striker: Point): Point => ({
  x: middle.x + (striker.x - middle.x) * CONTACT_SHARE,
  y: middle.y + (striker.y - middle.y) * CONTACT_SHARE - CONTACT_LIFT,
});

/** Crabatron's crits in one fight. */
export const playCrabatron = (kit: BurstKit, context: LabFxContext): LabFxPlayer => {
  const recent = new RecentBursts();
  const length = ticks(burstLength(kit));
  /** Crits on monsters waiting for their striker's `hit` on the same tick, by victim. */
  let waiting = new Map<number, { tick: number; feet: Point }>();

  const draw = (tick: number, from: Point, hit: Point, rank: number, victim: number): void => {
    const crowd = recent.add(hit, tick, length, CROWD_NEAR);
    const specs = planBurst(kit, { zoom: context.host.zoom?.() ?? 1,
      from,
      hit,
      rank: Math.max(1, rank),
      classic: context.classic,
      low: context.low,
      seed: tick * 31 + victim,
      crowd,
    });
    for (const spec of specs.upright) context.emit(tick, spec);
    for (const spec of specs.flat) context.emitFlat(tick, spec);
    context.record({ move: CRABATRON_ID, rank, hits: 1, strikes: 0, placed: 0, creeps: victim >= 0 ? 1 : 0, pieces: specs.upright.length + specs.flat.length });
  };

  /** A crit on a monster: from its striker when known, else the nearest Crabatron of the other side. */
  const onMonster = (tick: number, victim: number, feet: Point, striker: { at: Point; rank: number } | null): void => {
    let from = striker;
    if (!from) {
      const friendly = context.host.creep(victim)?.friendly ?? false;
      let best = STRIKER_NEAR;
      for (const one of context.host.creeps()) {
        if (one.monsterId !== CRABATRON_ID || one.friendly === friendly) continue;
        const far = Math.hypot(one.at.x - feet.x, one.at.y - feet.y);
        if (far < best) {
          best = far;
          from = { at: one.at, rank: one.rank };
        }
      }
    }
    const hit = { x: feet.x, y: feet.y - CRIT_BODY_LIFT };
    const origin = from ? { x: from.at.x, y: from.at.y - CRIT_BODY_LIFT } : hit;
    draw(tick, origin, hit, from?.rank ?? 1, victim);
  };

  const flush = (): void => {
    for (const [victim, crit] of waiting) onMonster(crit.tick, victim, crit.feet, null);
    waiting = new Map();
  };

  return {
    event(event) {
      if (event.kind === "hurt") {
        if ((event.bonus ?? 0) <= 0) return false;
        // Crabatron's own hit follows on this tick and names him.
        const feet = context.host.creepAt(event.creepId) ?? context.host.ground(event.ix, event.iy);
        waiting.set(event.creepId, { tick: event.tick, feet });
        return false;
      }
      if (event.kind !== "hit") return false;
      if (event.creepTargetId >= 0) {
        const crit = waiting.get(event.creepTargetId);
        if (!crit || crit.tick !== event.tick) return false;
        waiting.delete(event.creepTargetId);
        const striker = context.host.creep(event.creepId);
        const at = striker?.at ?? context.host.ground(event.ix, event.iy);
        onMonster(event.tick, event.creepTargetId, crit.feet, { at, rank: striker?.rank ?? 1 });
        return false;
      }
      if ((event.bonus ?? 0) <= 0 || event.buildingId < 0) return false;
      const striker = context.host.creep(event.creepId);
      const from = striker?.at ?? context.host.ground(event.ix, event.iy);
      const middle = context.host.building(event.buildingId)?.at ?? context.host.ground(event.targetIx, event.targetIy);
      draw(event.tick, { x: from.x, y: from.y - CONTACT_LIFT }, contactPoint(middle, from), striker?.rank ?? 1, -1);
      return false;
    },
    // A crit on a monster whose striker sent no hit (a defender's blow): drawn after the frame's events.
    update() {
      if (waiting.size > 0) flush();
    },
    clear() {
      waiting = new Map();
      recent.clear();
    },
  };
};

export const LAB_FX = defineLabFx<BurstKit>({
  id: CRABATRON_ID,
  monster: "Crabatron",
  name: "Critical Hits",
  kits: { b: CRABATRON_B },
  play: playCrabatron,
});
