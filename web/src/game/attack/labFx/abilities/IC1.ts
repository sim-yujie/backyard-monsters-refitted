import { SPURTZ_ID, TICKS_PER_SECOND } from "@/game/combat/rules";
import type { Point } from "@/game/yard/YardGrid";
import { TPS, defineLabFx, type LabFxContext, type LabFxPlayer } from "../kit";
import { FirstSeen, zoomOf, Recent, Throttle, momentLength, planBurst, playBurst, stagger, type BurstKit } from "./lastingKit";

/**
 * IC1 Spurtz, "Fury": for each whole second on the field a ranked Spurtz
 * moves, swings and hits harder, up to +5/8/20% (ranks 1-3), reached at 20 s
 * for every rank (`specialMoves.ts` `spurtzFury`). The engine sends nothing
 * for it, so the effect counts each ranked Spurtz's time from when it first
 * shows. Never a constant aura: a crisp burst as its fury climbs a step - a
 * flame crest surging up off it (level 1 at 10 s and the 20 s peak; levels 2
 * and 3 at 6, 13 and 20 s, with a heat swipe), and at level 3 a ring of flame
 * on the ground at the peak and, from 12 s on, one small rage spark now and
 * then (every 1.4-2 s, at most 6 across the screen). A crowd of Spurtz flung
 * together climbs together: their bursts are staggered by monster and give
 * way to each other, at most 6 step bursts starting in any 0.6 s across the
 * screen and never one crest over or beside another still showing (a crest
 * stands tall, so one a little above another stacks into a tower too); the
 * rest of the crowd skips that step, so twenty crests never stack into one
 * flame tower. Today drew nothing for it.
 */

export type FuryKit = BurstKit;

/**
 * Take B, "Vicious Kinetic", tuned: Blaze Vermilion (neon's plan, 1 Dec 2026).
 * Pieces from sol's takes (`art-samples/labfx/b/IC1/`), neon's picks: flare 1a
 * (`flare`), arc 1b (`arc`), spark 1c (`spark`), crown 2h (`crown`).
 * neon's round on the footage: the crest and swipe repainted bold (`bold`),
 * the crest over its health bar with a flare at its feet, hotter vermilion
 * over a darker ink.
 */
export const SPURTZ_B: FuryKit = {
  sheet: {
    cells: ["flare", "arc", "spark", "crown"],
    columns: 4,
    oneLook: true,
    reach: { flare: 1.11, arc: 1.052, spark: 1.282, crown: 1.009 },
  },
  pieces: [
    // A step up: a flare at its feet, the crest surging up over its health bar, a heat swipe (level 2 on).
    { moment: "step", cell: "arc", light: true, tint: "ink", blend: "normal", alpha: 0.95, from: 2, low: false, place: "up", size: [56, 64], squash: 1.12, z: 22, jitter: 20, delay: 30, life: 260, hold: 0.45 },
    { moment: "step", cell: "arc", light: true, tint: "accent", blend: "normal", alpha: 0.9, from: 2, low: false, place: "up", size: [48, 54], z: 22, jitter: 20, delay: 30, life: 260, hold: 0.45 },
    { moment: "step", cell: "flare", light: true, tint: "ink", blend: "normal", alpha: 0.9, from: 1, low: true, place: "up", size: [40, 44], squash: 1.12, z: 6, delay: 0, life: 200, hold: 0.4 },
    { moment: "step", cell: "flare", light: true, tint: "core", blend: "normal", alpha: 0.95, from: 1, low: true, place: "up", size: [34, 38], z: 6, delay: 0, life: 200, hold: 0.4 },
    { moment: "step", cell: "flare", look: "modern", light: true, tint: "main", alpha: 0.35, crowd: 2, thin: 0.3, from: 1, low: false, place: "up", size: [52, 58], floor: 64, z: 40, rise: 22, delay: 40, life: 300, fadeIn: 30, hold: 0.33 },
    { moment: "step", cell: "flare", light: true, tint: "ink", blend: "normal", alpha: 0.95, from: 1, low: true, place: "up", size: [62, 68], floor: 74, squash: 1.12, z: 40, rise: 22, delay: 40, life: 360, fadeIn: 30, hold: 0.33 },
    { moment: "step", cell: "flare", light: true, tint: "core", blend: "normal", alpha: 0.95, from: 1, low: true, place: "up", size: [52, 58], floor: 64, z: 40, rise: 22, delay: 40, life: 360, fadeIn: 30, hold: 0.33 },
    // The 20 s peak, level 3: a ring of flame on the ground round it.
    { moment: "peak", cell: "crown", light: true, tint: "ink", blend: "normal", alpha: 0.95, crowd: 3, from: 3, low: false, place: "flat", size: [56, 70], delay: 40, life: 340, hold: 0.4 },
    { moment: "peak", cell: "crown", light: true, tint: "accent", blend: "normal", alpha: 0.95, crowd: 3, from: 3, low: false, place: "flat", size: [48, 62], delay: 40, life: 340, hold: 0.4 },
    // From 12 s at level 3: a small rage spark now and then.
    { moment: "rage", cell: "spark", light: true, tint: "ink", blend: "normal", alpha: 0.95, from: 3, low: true, place: "up", size: [26, 28], squash: 1.12, z: 34, rise: 16, drift: 10, delay: 0, life: 260, hold: 0.45 },
    { moment: "rage", cell: "spark", light: true, tint: "accent", blend: "normal", alpha: 1, from: 3, low: true, place: "up", size: [22, 24], z: 34, rise: 16, drift: 10, delay: 0, life: 260, hold: 0.45 },
  ],
  modern: { main: [0xffcc4d, 0xff3b14], core: [0xffcc4d, 0xff3b14], ink: [0x3d0804, 0x611405], accent: [0xff6a1a, 0xff2e0a], hit: 0xff6a2e },
  classic: { main: [0xe8dab5, 0xad4228], core: [0xe8c48a, 0xc95b3e], ink: [0x3d1410, 0x612419], accent: [0xc95b3e, 0xad4228], hit: 0xc95b3e },
};

/** Seconds on the field its fury steps up at, by Lab rank (1, 2, 3); the last is the 20 s peak. */
export const FURY_STEPS: readonly (readonly number[])[] = [[10, 20], [6, 13, 20], [6, 13, 20]];
/** Seconds its fury takes to reach its most, every rank (+5/8/20% at 0.25/0.4/1% a second). */
export const FURY_PEAK_SECONDS = 20;
/** From this many seconds at level 3, the odd rage spark. */
export const RAGE_FROM_SECONDS = 12;
/** A rage spark every 1.4 s, plus up to 0.6 s staggered by monster. */
export const RAGE_GAP = Math.round(1.4 * TPS);
const RAGE_SPREAD = Math.round(0.6 * TPS);
/** Rage sparks showing at once across the whole screen. */
export const RAGE_MOST = 6;
/** A step's burst is staggered by monster across this many ticks, so a crowd flung together never fires on one beat. */
const STEP_SPREAD = Math.round(0.6 * TPS);
/** Step bursts starting in any `STEP_WINDOW` across the whole screen; a Spurtz over it skips that step. */
export const STEP_MOST = 6;
export const STEP_WINDOW = Math.round(0.6 * TPS);
/**
 * A crest still showing this close (world px across, and up or down: it
 * stands tall) makes a Spurtz skip its step, so crests never stack.
 */
export const STACK_ACROSS = 56;
export const STACK_UP = 100;

/** Spurtz's fury in one fight. */
export const playSpurtz = (kit: FuryKit, context: LabFxContext): LabFxPlayer => {
  /** Ranked Spurtz: the tick each first showed, and the steps already shown. */
  const spurtz = new Map<number, { born: number; shown: number; rank: number }>();
  const rage = new Throttle(RAGE_GAP);
  const recentSteps = new Recent();
  /** Step bursts started lately, each kept for `STEP_WINDOW`: the screen-wide cap. */
  const startedSteps = new Recent();
  /** Crests showing now, where they stand (their monster's feet when thrown). */
  let crests: { x: number; y: number; until: number }[] = [];
  const stacks = (at: Point, tick: number): boolean => {
    crests = crests.filter((one) => one.until > tick);
    return crests.some((one) => Math.abs(one.x - at.x) < STACK_ACROSS && Math.abs(one.y - at.y) < STACK_UP);
  };
  const recentRage = new Recent();
  const stepLength = momentLength(kit, "step");
  const rageLength = momentLength(kit, "rage");
  const follow = (id: number) => (): Point | null => context.host.creepAt(id);

  const first = new FirstSeen();
  return {
    update(tick) {
      for (const creep of context.host.creeps())
        if (creep.monsterId === SPURTZ_ID && creep.rank > 0) first.note(context, SPURTZ_ID, creep.rank, tick, creep.at);
      const host = context.host;
      const alive = new Set<number>();
      for (const creep of host.creeps()) {
        if (creep.monsterId !== SPURTZ_ID || creep.rank < 1 || !creep.snapshot) continue;
        alive.add(creep.id);
        let one = spurtz.get(creep.id);
        if (!one) {
          one = { born: tick, shown: 0, rank: creep.rank };
          spurtz.set(creep.id, one);
        }
        const seconds = (tick - one.born - stagger(creep.id, STEP_SPREAD)) / TICKS_PER_SECOND;
        const steps = FURY_STEPS[creep.rank - 1] ?? FURY_STEPS[2]!;
        // A step up: its burst once, when its seconds pass it (the last is the peak).
        while (one.shown < steps.length && seconds >= steps[one.shown]!) {
          const peak = one.shown === steps.length - 1;
          one.shown += 1;
          const crowd = recentSteps.near(creep.at, tick, 70);
          // A crowd: past the caps it skips this step (never shown later as a train).
          if (startedSteps.count(tick) >= STEP_MOST || stacks(creep.at, tick)) continue;
          startedSteps.add(creep.at, tick + STEP_WINDOW);
          crests.push({ x: creep.at.x, y: creep.at.y, until: tick + stepLength });
          recentSteps.add(creep.at, tick + stepLength);
          const seed = tick * 31 + creep.id;
          let pieces = 0;
          for (const moment of peak ? ["step", "peak"] : ["step"]) {
            const specs = planBurst(kit, { zoom: zoomOf(context), moment, rank: creep.rank, crowd, classic: context.classic, low: context.low, seed });
            pieces += playBurst(context, tick, specs, creep.at, follow(creep.id));
          }
          context.record({ move: SPURTZ_ID, rank: creep.rank, hits: one.shown, strikes: 0, placed: peak ? 1 : 0, creeps: 1, pieces, tick, at: creep.at });
        }
        // Level 3, from 12 s: the odd rage spark, at most 6 across the screen.
        if (creep.rank >= 3 && seconds >= RAGE_FROM_SECONDS && recentRage.count(tick) < RAGE_MOST) {
          if (rage.allow(creep.id, tick, stagger(creep.id, RAGE_SPREAD))) {
            recentRage.add(creep.at, tick + rageLength);
            const specs = planBurst(kit, { zoom: zoomOf(context), moment: "rage", rank: creep.rank, classic: context.classic, low: context.low, seed: tick * 7 + creep.id });
            playBurst(context, tick, specs, creep.at, follow(creep.id));
          }
        }
      }
      for (const id of spurtz.keys()) {
        if (!alive.has(id) && !host.creepAt(id)) {
          spurtz.delete(id);
          rage.forget(id);
        }
      }
    },
    clear() {
      first.clear();
      spurtz.clear();
      rage.clear();
      recentSteps.clear();
      startedSteps.clear();
      crests = [];
      recentRage.clear();
    },
  };
};

export const LAB_FX = defineLabFx<FuryKit>({
  id: SPURTZ_ID,
  monster: "Spurtz",
  name: "Fury",
  kits: { b: SPURTZ_B },
  play: playSpurtz,
});
