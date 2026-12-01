import { SLIMEATTIKUS_ID, splitCopyCount } from "@/game/combat/rules";
import type { Point } from "@/game/yard/YardGrid";
import { GROUND_SQUASH, defineLabFx, type LabFxContext, type LabFxPlayer } from "../kit";
import { FirstSeen, zoomOf, Recent, momentLength, planBurst, playBurst, type BurstKit } from "./lastingKit";

/**
 * C17 Slimeattikus, "Split": a ranked Slimeattikus that dies leaves 2/2/3
 * copies of itself at 25/35/35% health and half damage, each up to 60 screen
 * px either way of where it fell; a copy never splits again
 * (`specialMoves.ts` `splitCopyCount`, `engine.ts` `copyOnDeath`; Flash's own
 * Minis still come too). The screen gets only its `death`; the copies show up
 * as new creeps marked `splitCopy`. Drawn: a short flipbook of the slime
 * tearing apart where it died, and a slimy tether stretched from there to
 * each copy as it lands; level 2 adds a splat on the ground and beads of
 * slime thrown off, level 3 the third copy's tether and a needle spray.
 * Today's look stays: the copies at 0.7 size with their "split" sticker.
 */

export type SplitKit = BurstKit;

const FRAMES = ["split0", "split1", "split2", "split3"] as const;

/**
 * Take B, "Vicious Kinetic", tuned: Moss Jade (neon's plan, 1 Dec 2026). Pieces
 * from sol's takes (`art-samples/labfx/b/C17/`), all painted in light (after
 * neon's Octo-ooze round, no solid 3D pieces): neon's picks, the 4-frame
 * flipbook of the tear 1b (`split0`..`split3`, cut at one scale and baseline
 * from `split-1b`, a copy of `split-1`'s second row with faint marks at the
 * frames' common box), the tether and bead repainted taut and tailed at
 * neon's word (`bits-2`), the shared splat ring's double pulse (`ring`) and
 * the shared needle.
 * neon's round on the footage: a darker ink and deeper Moss Jade, the tear
 * smaller and quicker so the copies show, the tether repainted tapered
 * (`tether2`) and quicker.
 */
export const SLIME_B: SplitKit = {
  sheet: {
    cells: [...FRAMES, "tether", "bead", "ring", "needle"],
    columns: 6,
    oneLook: true,
    reach: { split0: 0.963, split1: 0.957, split2: 0.943, split3: 1, tether: 0.97, bead: 0.913, ring: 0.973, needle: 0.914 },
  },
  pieces: [
    // Where it fell: the splat (level 2) under the tear's flipbook, beads and (level 3) a needle thrown off.
    { moment: "death", cell: "ring", light: true, tint: "ink", blend: "normal", alpha: 0.9, crowd: 2, from: 2, low: false, place: "flat", size: [56, 62], delay: 0, life: 300, hold: 0.3 },
    { moment: "death", cell: "ring", light: true, tint: "accent", blend: "normal", alpha: 0.95, crowd: 2, from: 2, low: false, place: "flat", size: [48, 54], delay: 0, life: 300, hold: 0.3 },
    { moment: "death", cell: "split0", frames: FRAMES, light: true, tint: "ink", blend: "normal", alpha: 0.9, from: 1, low: true, place: "up", size: [60, 66], floor: 72, squash: 1.1, z: 10, delay: 0, life: 240, hold: 0.7 },
    { moment: "death", cell: "split0", frames: FRAMES, light: true, tint: "core", blend: "normal", alpha: 0.95, from: 1, low: true, place: "up", size: [52, 58], floor: 64, z: 10, delay: 0, life: 240, hold: 0.7 },
    { moment: "death", cell: "bead", light: true, tint: "ink", blend: "normal", alpha: 0.9, from: 2, low: false, place: "fling", copies: 2, size: [20, 18], squash: 1.1, radial: [8, 40], z: 10, arc: 16, delay: 100, life: 280, hold: 0.6 },
    { moment: "death", cell: "bead", light: true, tint: "core", blend: "normal", alpha: 0.95, from: 2, low: false, place: "fling", copies: 2, size: [17, 15], radial: [8, 40], z: 10, arc: 16, delay: 100, life: 280, hold: 0.6 },
    { moment: "death", cell: "needle", light: true, tint: "ink", blend: "normal", alpha: 0.9, from: 3, low: false, place: "fling", size: [34, 38], radial: [12, 52], z: 22, delay: 130, life: 220, hold: 0.4 },
    { moment: "death", cell: "needle", light: true, tint: "core", blend: "normal", alpha: 0.95, from: 3, low: false, place: "fling", size: [28, 34], radial: [12, 52], z: 22, delay: 130, life: 220, hold: 0.4 },
    // To each copy as it lands: a slimy tether from where it fell.
    { moment: "tether", cell: "tether", light: true, tint: "ink", blend: "normal", alpha: 0.85, from: 1, low: true, place: "span", minSpan: 30, maxSpan: 100, size: [1.1, 1.2], squash: 1.1, delay: 60, life: 180, fadeIn: 30, hold: 0.5 },
    { moment: "tether", cell: "tether", light: true, tint: "core", blend: "normal", alpha: 0.85, from: 1, low: true, place: "span", minSpan: 30, maxSpan: 100, size: [1.0, 1.08], squash: 0.92, delay: 60, life: 180, fadeIn: 30, hold: 0.5 },
  ],
  modern: { main: [0xc9ffd4, 0x2eb85c], core: [0xc9ffd4, 0x9ceb8f], ink: [0x0e331b, 0x236e36], accent: [0x2eb85c, 0x1c7a3b], hit: 0x2eb85c },
  classic: { main: [0xc9e3c3, 0x559e4e], core: [0xc9e3c3, 0xa5cc9d], ink: [0x163a22, 0x2a5234], accent: [0x5fa865, 0x3f7a48], hit: 0x70ba68 },
};

/** Ticks after a death its copies must land by (the same step; a frame may span a few at 2x). */
const COPY_WAIT = 8;
/** How far from where it fell a copy may land, px on the ground (60 screen px either way, diagonal). */
export const COPY_REACH = 90;

/** A ranked Slimeattikus's death, waiting for its copies. */
interface Split {
  readonly at: Point;
  readonly rank: number;
  readonly tick: number;
  readonly friendly: boolean;
  /** Copies still to come. */
  left: number;
}

/** Slimeattikus's splits in one fight. */
export const playSlime = (kit: SplitKit, context: LabFxContext): LabFxPlayer => {
  /** Ranked Slimeattikus seen (never a copy), by creep id: their rank. */
  const ranked = new Map<number, number>();
  /** Every creep seen so far, so a copy is new when it first shows. */
  const seen = new Set<number>();
  let splits: Split[] = [];
  const recent = new Recent();
  const deathLength = momentLength(kit, "death");

  const first = new FirstSeen();
  return {
    event(event) {
      if (event.kind !== "death" || event.monsterId !== SLIMEATTIKUS_ID) return false;
      const rank = ranked.get(event.creepId) ?? 0;
      ranked.delete(event.creepId);
      if (rank < 1) return false;
      const at = context.host.ground(event.ix, event.iy);
      const crowd = recent.near(at, event.tick, 80);
      recent.add(at, event.tick + deathLength);
      const specs = planBurst(kit, { zoom: zoomOf(context), moment: "death", rank, crowd, classic: context.classic, low: context.low, seed: event.tick * 31 + event.creepId });
      const pieces = playBurst(context, event.tick, specs, at);
      splits.push({ at, rank, tick: event.tick, friendly: event.friendly, left: splitCopyCount(rank) });
      context.record({ move: SLIMEATTIKUS_ID, rank, hits: splitCopyCount(rank), strikes: 0, placed: 0, creeps: 0, pieces, tick: event.tick, at });
      return false;
    },
    update(tick) {
      for (const creep of context.host.creeps())
        if (creep.monsterId === SLIMEATTIKUS_ID && creep.rank > 0) first.note(context, SLIMEATTIKUS_ID, creep.rank, tick, creep.at);
      const host = context.host;
      const fresh: { id: number; at: Point; friendly: boolean }[] = [];
      for (const creep of host.creeps()) {
        if (seen.has(creep.id)) continue;
        if (!creep.snapshot) continue;
        seen.add(creep.id);
        if (creep.monsterId !== SLIMEATTIKUS_ID) continue;
        if (creep.snapshot.splitCopy) fresh.push({ id: creep.id, at: creep.at, friendly: creep.friendly });
        else if (creep.rank > 0) ranked.set(creep.id, creep.rank);
      }
      // Ranks can come after a creep is first seen (a snapshot without one): keep them fresh.
      for (const creep of host.creeps()) {
        if (creep.monsterId === SLIMEATTIKUS_ID && creep.rank > 0 && !creep.snapshot?.splitCopy) ranked.set(creep.id, creep.rank);
      }
      for (const copy of fresh) {
        const far = (split: Split): number => Math.hypot(copy.at.x - split.at.x, (copy.at.y - split.at.y) / GROUND_SQUASH);
        const split = splits
          .filter((one) => one.left > 0 && one.friendly === copy.friendly && far(one) <= COPY_REACH * 1.2)
          .sort((one, other) => far(one) - far(other))[0];
        if (!split) continue;
        split.left -= 1;
        const specs = planBurst(kit, { zoom: zoomOf(context),
          moment: "tether",
          rank: split.rank,
          from: { x: split.at.x - copy.at.x, y: split.at.y - copy.at.y + 10 },
          lift: 10,
          classic: context.classic,
          low: context.low,
          seed: tick * 17 + copy.id,
        });
        const pieces = playBurst(context, tick, specs, copy.at, () => host.creepAt(copy.id));
        context.record({ move: SLIMEATTIKUS_ID, rank: split.rank, hits: 0, strikes: 1, placed: 0, creeps: 1, pieces, tick, at: copy.at });
      }
      splits = splits.filter((one) => one.left > 0 && tick - one.tick <= COPY_WAIT);
    },
    clear() {
      first.clear();
      ranked.clear();
      seen.clear();
      splits = [];
      recent.clear();
    },
  };
};

export const LAB_FX = defineLabFx<SplitKit>({
  id: SLIMEATTIKUS_ID,
  monster: "Slimeattikus",
  name: "Split",
  kits: { b: SLIME_B },
  play: playSlime,
});
