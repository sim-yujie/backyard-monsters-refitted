import { TICKS_PER_SECOND, ZAGNOID_ID } from "@/game/combat/rules";
import type { Point } from "@/game/yard/YardGrid";
import { TPS, defineLabFx, type LabFxContext, type LabFxPlayer } from "../kit";
import { FirstSeen, zoomOf, Recent, Throttle, momentLength, planBurst, playBurst, stagger, type BurstKit } from "./lastingKit";

/**
 * IC2 Zagnoid, "Regeneration": once a second a ranked Zagnoid heals 1, 1.5
 * or 2% of its full health (`specialMoves.ts` `zagnoidHealShare`). The engine
 * sends nothing for it; the effect watches each ranked Zagnoid's health rise
 * while it is hurt. Never on every second's heal: one quiet pulse every 2.2 s
 * at most while it heals, staggered by monster (a living ribbon knitting
 * upward; a glint from level 2), and at level 3, when its health climbs back
 * past a quarter, a half or three quarters, slime welling up off the ground
 * with a rising mint mote. At most 6 pulses showing at once across the
 * screen. Today drew nothing (the health bar fills).
 */

export type RegenKit = BurstKit;

/**
 * Take B, "Vicious Kinetic", tuned: Honey Citrine with a mint accent (neon's
 * plan, 1 Dec 2026). Pieces from sol's takes (`art-samples/labfx/b/IC2/`),
 * neon's picks: ribbon 2a (`ribbon`), glint 1f (`glint`), curl 2c (`curl`) and
 * the mote repainted upright and fatter at neon's word (`mote`, mote-2).
 * neon's round on the footage: one bold S ribbon repainted (`ribbon2`), a
 * dark umber ink and deeper honey so it shows on the yellow Zagnoid, the
 * mote citrine (not mint), the glint clear of the health bar.
 * Fix round (labfx-b2-r2): the pulse was faint beside today's green "+30"
 * heal numbers, which rise off its head: the ribbon now knits up its body
 * (z 8, clear of the numbers), bigger on screen at 100% (68 px, its ink 76;
 * 78 px swamped the Zagnoid, neon),
 * at full strength over a fuller ink margin, a little longer, with a soft
 * Modern glow behind that gives way in a crowd. Hexes unchanged.
 */
export const ZAGNOID_B: RegenKit = {
  sheet: {
    cells: ["ribbon", "glint", "curl", "mote"],
    columns: 4,
    oneLook: true,
    reach: { ribbon: 1.079, glint: 0.917, curl: 1.023, mote: 0.941 },
  },
  pieces: [
    // A pulse while it heals: the ribbon knitting up, a glint beside it (level 2).
    { moment: "pulse", cell: "ribbon", look: "modern", light: true, tint: "main", alpha: 0.3, crowd: 2, thin: 0.3, from: 1, low: false, place: "up", size: [50, 54], floor: 84, z: 8, rise: 22, delay: 0, life: 420, fadeIn: 50, hold: 0.5 },
    { moment: "pulse", cell: "ribbon", light: true, tint: "ink", blend: "normal", alpha: 1, from: 1, low: true, place: "up", size: [46, 50], floor: 76, squash: 1.14, z: 8, rise: 22, delay: 0, life: 420, fadeIn: 50, hold: 0.55 },
    { moment: "pulse", cell: "ribbon", light: true, tint: "core", blend: "normal", alpha: 1, from: 1, low: true, place: "up", size: [38, 42], floor: 68, z: 8, rise: 22, delay: 0, life: 420, fadeIn: 50, hold: 0.55 },
    { moment: "pulse", cell: "glint", look: "modern", light: true, tint: "main", alpha: 0.35, crowd: 2, thin: 0.3, from: 2, low: false, place: "up", forward: 10, size: [22, 24], z: 42, jitter: 25, delay: 90, life: 220, hold: 0.35 },
    { moment: "pulse", cell: "glint", light: true, tint: "ink", blend: "normal", alpha: 0.9, from: 2, low: false, place: "up", forward: 10, size: [26, 28], squash: 1.1, z: 42, jitter: 25, delay: 90, life: 260, hold: 0.4 },
    { moment: "pulse", cell: "glint", light: true, tint: "core", blend: "normal", alpha: 1, from: 2, low: false, place: "up", forward: 10, size: [22, 24], z: 42, jitter: 25, delay: 90, life: 260, hold: 0.4 },
    // Level 3, back past a quarter: slime welling up off the ground, a citrine mote rising.
    { moment: "mend", cell: "curl", light: true, tint: "ink", blend: "normal", alpha: 0.85, from: 3, low: false, place: "up", size: [46, 50], squash: 1.12, z: 4, rise: 8, delay: 0, life: 300, hold: 0.45 },
    { moment: "mend", cell: "curl", light: true, tint: "core", blend: "normal", alpha: 0.95, from: 3, low: false, place: "up", size: [40, 44], z: 4, rise: 8, delay: 0, life: 300, hold: 0.45 },
    { moment: "mend", cell: "mote", light: true, tint: "ink", blend: "normal", alpha: 0.95, from: 3, low: false, place: "up", size: [24, 26], squash: 1.12, z: 20, rise: 30, drift: 4, delay: 60, life: 340, hold: 0.45 },
    { moment: "mend", cell: "mote", light: true, tint: "accent", blend: "normal", alpha: 0.95, from: 3, low: false, place: "up", size: [20, 22], z: 20, rise: 30, drift: 4, delay: 60, life: 340, hold: 0.45 },
  ],
  modern: { main: [0xfff2a6, 0xffb81c], core: [0xfff2a6, 0xffb81c], ink: [0x3b2200, 0x6b4a08], accent: [0xffd43b, 0xffb81c], hit: 0xffd43b },
  classic: { main: [0xe6dfba, 0xa89656], core: [0xece2b0, 0xd4b45a], ink: [0x33260c, 0x52401a], accent: [0xd9bf5a, 0xb89a3e], hit: 0xd4c487 },
};

/** One Zagnoid's pulse, at most this often while it heals: 2.2 s (it heals every 1 s). */
export const PULSE_GAP = Math.round(2.2 * TPS);
/** Pulses showing at once across the whole screen. */
export const PULSE_MOST = 6;
/** The health shares whose climb back past them, at level 3, wells slime up. */
export const MEND_MARKS = [0.25, 0.5, 0.75] as const;

/** Zagnoid's regeneration in one fight. */
export const playZagnoid = (kit: RegenKit, context: LabFxContext): LabFxPlayer => {
  /** Each ranked Zagnoid's health last frame. */
  const health = new Map<number, number>();
  const pulses = new Throttle(PULSE_GAP);
  const recent = new Recent();
  const pulseLength = momentLength(kit, "pulse");
  const follow = (id: number) => (): Point | null => context.host.creepAt(id);

  const first = new FirstSeen();
  return {
    update(tick) {
      for (const creep of context.host.creeps())
        if (creep.monsterId === ZAGNOID_ID && creep.rank > 0) first.note(context, ZAGNOID_ID, creep.rank, tick, creep.at);
      const host = context.host;
      const alive = new Set<number>();
      for (const creep of host.creeps()) {
        const snapshot = creep.snapshot;
        if (creep.monsterId !== ZAGNOID_ID || creep.rank < 1 || !snapshot) continue;
        alive.add(creep.id);
        const before = health.get(creep.id);
        health.set(creep.id, snapshot.hp);
        if (before === undefined || snapshot.hp <= before || snapshot.maxHp <= 0) continue;
        // Its health rose: a heal (a hurt the same second can hide one; the next shows).
        const crossed = MEND_MARKS.some((mark) => before < mark * snapshot.maxHp && snapshot.hp >= mark * snapshot.maxHp);
        const pulse = recent.count(tick) < PULSE_MOST && pulses.allow(creep.id, tick, stagger(creep.id, TICKS_PER_SECOND));
        if (!pulse && !(crossed && creep.rank >= 3)) continue;
        const seed = tick * 31 + creep.id;
        let pieces = 0;
        for (const moment of [...(pulse ? ["pulse"] : []), ...(crossed ? ["mend"] : [])]) {
          const specs = planBurst(kit, { zoom: zoomOf(context), moment, rank: creep.rank, classic: context.classic, low: context.low, seed });
          pieces += playBurst(context, tick, specs, creep.at, follow(creep.id));
        }
        if (pieces === 0) continue;
        recent.add(creep.at, tick + pulseLength);
        context.record({ move: ZAGNOID_ID, rank: creep.rank, hits: crossed ? 1 : 0, strikes: 0, placed: 0, creeps: 1, pieces, tick, at: creep.at });
      }
      for (const id of health.keys()) {
        if (!alive.has(id)) {
          health.delete(id);
          pulses.forget(id);
        }
      }
    },
    clear() {
      first.clear();
      health.clear();
      pulses.clear();
      recent.clear();
    },
  };
};

export const LAB_FX = defineLabFx<RegenKit>({
  id: ZAGNOID_ID,
  monster: "Zagnoid",
  name: "Regeneration",
  kits: { b: ZAGNOID_B },
  play: playZagnoid,
});
