import { FANG_ID, TICKS_PER_SECOND } from "@/game/combat/rules";
import type { Point } from "@/game/yard/YardGrid";
import { TPS, defineLabFx, type LabFxContext, type LabFxPlayer } from "../kit";
import { FirstSeen, zoomOf, Recent, Throttle, momentLength, planBurst, playBurst, stagger, type BurstKit } from "./lastingKit";

/**
 * C8 Fang, "Venom": each bite of a ranked Fang on a monster adds a stack of
 * venom that, every second, takes stacks x 10/20/30% of the first Fang's
 * damage, for good; buildings never take it (`specialMoves.ts` `venomShare`,
 * `engine.ts` `poison`, only for a ranked Fang's blow on a creep). The screen
 * gets the Fang's `hit` on the monster (its `creepTargetId`) and then the
 * venom's plain `hurt`s; the victim's snapshot carries `poisonStacks`. Drawn:
 * a bite burst on the victim at each venom bite (the fang strike over a dark
 * ink copy, a falling venom drop; level 2 adds a spit spraying on through it,
 * level 3 a rising fume). While poisoned, never on every
 * one-second tick: one small fume rising off it every 1.2 s, staggered by
 * monster, at most 10 at once across the screen. The "poisoned" sticker, which
 * grows with the stacks, stays; there was no ring.
 */

export type VenomKit = BurstKit;

/**
 * Take B, "Vicious Kinetic", tuned: Bile Emerald (neon's plan, 1 Dec 2026).
 * Pieces from sol's takes (`art-samples/labfx/b/C8/`), all painted in light:
 * the bite repainted as two opposed jaw crescents round a hollow middle
 * (bite-2), spit 2b (`spit`), fume 2c (`wisp`), and the venom drop painted in
 * light (bite-2), neon's picks. neon's round on the footage at 100% zoom:
 * bigger and higher over the bitten monster (clear of the bunker it hides
 * against), heavier and darker ink, the spit later and further on than the
 * bite so they never merge, the glow behind the ink in the accent green, and
 * a poisoned monster's fume every 1.2 s (still never on the venom's own
 * one-second beat, and at most 10 on screen).
 * Fix round (labfx-b2-r2): the jaws sat on the victim's head, right under
 * the damage number every Fang bite throws up there, so they read small or
 * not at all; they now bite on its body (z 14, the spit and drop with them),
 * and the painted jaws (92% of their cell) span at least 64 px on screen
 * from their first frame at 100% zoom. A bite that kills its victim (most
 * Pokeys die to one or two) stays where it fell: the pieces followed the
 * victim's view, which goes the moment it dies, so they vanished at once.
 */
/** The share of the bite's cell its painted jaws span across (the sheet's `bite` cell, 176 of 192 px). */
export const BITE_PAINTED = 176 / 192;
export const FANG_B: VenomKit = {
  sheet: {
    cells: ["bite", "spit", "wisp", "drop"],
    columns: 4,
    oneLook: true,
    reach: { bite: 0.949, spit: 0.98, wisp: 0.965, drop: 0.932 },
  },
  pieces: [
    // The bite on the victim: the glow behind it all (Modern), the spit (level 2) a beat later and further on, the jaws, a drop falling off.
    { moment: "bite", cell: "bite", look: "modern", light: true, tint: "main", alpha: 0.3, crowd: 2, thin: 0.3, from: 1, low: false, place: "up", size: [62, 66], floor: 84, z: 14, jitter: 12, delay: 0, life: 240, fadeIn: 15, hold: 0.33 },
    { moment: "bite", cell: "spit", light: true, tint: "ink", blend: "normal", alpha: 0.95, from: 2, low: false, place: "up", face: true, forward: 12, size: [64, 74], squash: 1.12, z: 10, delay: 45, life: 260, hold: 0.4 },
    { moment: "bite", cell: "spit", light: true, tint: "accent", blend: "normal", alpha: 1, from: 2, low: false, place: "up", face: true, forward: 12, size: [54, 62], z: 10, delay: 45, life: 260, hold: 0.4 },
    { moment: "bite", cell: "bite", light: true, tint: "ink", blend: "normal", alpha: 0.95, from: 1, low: true, place: "up", size: [66, 70], floor: 84, squash: 1.12, z: 14, jitter: 12, delay: 0, life: 300, fadeIn: 15, hold: 0.33 },
    { moment: "bite", cell: "bite", light: true, tint: "core", blend: "normal", alpha: 1, from: 1, low: true, place: "up", size: [60, 62], floor: 74, z: 14, jitter: 12, delay: 0, life: 300, fadeIn: 15, hold: 0.33 },
    { moment: "bite", cell: "drop", light: true, tint: "ink", blend: "normal", alpha: 0.95, from: 1, low: false, place: "up", size: [22, 24], squash: 1.12, z: 8, rise: -24, drift: 16, delay: 40, life: 380, hold: 0.6 },
    { moment: "bite", cell: "drop", light: true, tint: "accent", blend: "normal", alpha: 1, from: 1, low: false, place: "up", size: [18, 20], z: 8, rise: -24, drift: 16, delay: 40, life: 380, hold: 0.6 },
    { moment: "bite", cell: "wisp", light: true, tint: "ink", blend: "normal", alpha: 0.8, from: 3, low: false, place: "up", size: [47, 50], squash: 1.1, z: 40, rise: 32, drift: 4, delay: 90, life: 600, hold: 0.4 },
    { moment: "bite", cell: "wisp", light: true, tint: "core", blend: "normal", alpha: 0.9, from: 3, low: false, place: "up", size: [40, 42], z: 40, rise: 32, drift: 4, delay: 90, life: 600, hold: 0.4 },
    // While poisoned: one small fume rising off it, now and then.
    { moment: "fume", cell: "wisp", light: true, tint: "ink", blend: "normal", alpha: 0.8, from: 1, low: true, place: "up", size: [33, 35], squash: 1.1, z: 30, rise: 24, drift: 5, delay: 0, life: 520, fadeIn: 60, hold: 0.45 },
    { moment: "fume", cell: "wisp", light: true, tint: "core", blend: "normal", alpha: 0.9, from: 1, low: true, place: "up", size: [28, 30], z: 30, rise: 24, drift: 5, delay: 0, life: 520, fadeIn: 60, hold: 0.45 },
  ],
  modern: { main: [0x9ae62e, 0x7ae617], core: [0xdcffe6, 0x82f5a8], ink: [0x032410, 0x0d6b2f], accent: [0xb8ff2e, 0x7ae617], hit: 0x4ce68a },
  classic: { main: [0xbfe3ca, 0x5e9970], core: [0xcfe8d5, 0x99cca9], ink: [0x0f2e1a, 0x265e39], accent: [0x99bf4d, 0x7ca138], hit: 0x6b9e7a },
};

/** A poisoned monster's fume, at most this often (1.2 s), never on the venom's every-second tick. */
export const FUME_GAP = Math.round(1.2 * TPS);
/** Fumes showing at once across the whole screen. */
export const FUME_MOST = 10;
/** One monster's bite bursts, at most this often (many Fangs on one monster): 0.3 s. */
export const BITE_GAP = Math.round(0.3 * TPS);

/** Fang's venom in one fight. */
export const playFang = (kit: VenomKit, context: LabFxContext): LabFxPlayer => {
  /** The rank of the venom on each poisoned monster (the first ranked Fang's to bite it). */
  const venomOf = new Map<number, number>();
  const bites = new Throttle(BITE_GAP);
  const fumes = new Throttle(FUME_GAP);
  const recentBites = new Recent();
  const recentFumes = new Recent();
  const biteLength = momentLength(kit, "bite");
  const fumeLength = momentLength(kit, "fume");
  /** A victim's feet while it lives, then where it fell: a bite that kills still shows (its view goes at once). */
  const follow = (id: number, at: Point) => {
    let last = at;
    return (): Point | null => {
      last = context.host.creepAt(id) ?? last;
      return last;
    };
  };

  const first = new FirstSeen();
  return {
    event(event) {
      if (event.kind !== "hit" || event.creepTargetId < 0) return false;
      const host = context.host;
      const fang = host.creep(event.creepId);
      if (!fang || fang.monsterId !== FANG_ID || fang.rank < 1) return false;
      const victim = event.creepTargetId;
      const at = host.creepAt(victim);
      if (!at) return false;
      if (!venomOf.has(victim)) venomOf.set(victim, fang.rank);
      if (!bites.allow(victim, event.tick)) return false;
      const crowd = recentBites.near(at, event.tick, 60);
      recentBites.add(at, event.tick + biteLength);
      const specs = planBurst(kit, { zoom: zoomOf(context), moment: "bite", rank: fang.rank, crowd, facing: Math.atan2(at.y - fang.at.y, at.x - fang.at.x), classic: context.classic, low: context.low, seed: event.tick * 31 + victim });
      const pieces = playBurst(context, event.tick, specs, at, follow(victim, at));
      // A first quiet fume no sooner than its gap after the bite, staggered by monster.
      fumes.allow(victim, event.tick, FUME_GAP + stagger(victim, TICKS_PER_SECOND));
      context.record({ move: FANG_ID, rank: fang.rank, hits: 1, strikes: 1, placed: 0, creeps: 1, pieces, tick: event.tick, at });
      return false;
    },
    update(tick) {
      for (const creep of context.host.creeps()) if (creep.monsterId === FANG_ID && creep.rank > 0) first.note(context, FANG_ID, creep.rank, tick, creep.at);
      const host = context.host;
      for (const creep of host.creeps()) {
        const stacks = creep.snapshot?.poisonStacks ?? 0;
        if (stacks <= 0) {
          if (venomOf.delete(creep.id)) fumes.forget(creep.id);
          continue;
        }
        if (recentFumes.count(tick) >= FUME_MOST) continue;
        if (!fumes.allow(creep.id, tick, stagger(creep.id, FUME_GAP))) continue;
        recentFumes.add(creep.at, tick + fumeLength);
        const rank = venomOf.get(creep.id) ?? 1;
        const specs = planBurst(kit, { zoom: zoomOf(context), moment: "fume", rank, classic: context.classic, low: context.low, seed: tick * 17 + creep.id });
        playBurst(context, tick, specs, creep.at, follow(creep.id, creep.at));
      }
    },
    clear() {
      first.clear();
      venomOf.clear();
      bites.clear();
      fumes.clear();
      recentBites.clear();
      recentFumes.clear();
    },
  };
};

export const LAB_FX = defineLabFx<VenomKit>({
  id: FANG_ID,
  monster: "Fang",
  name: "Venom",
  kits: { b: FANG_B },
  play: playFang,
});
