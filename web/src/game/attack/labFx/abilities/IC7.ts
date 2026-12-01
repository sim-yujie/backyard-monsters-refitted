import { SABNOX_BURN_SECONDS, SABNOX_ID, TICKS_PER_SECOND } from "@/game/combat/rules";
import type { Point } from "@/game/yard/YardGrid";
import { TPS, defineLabFx, noise, type LabFxContext, type LabFxPlayer } from "../kit";
import { FirstSeen, zoomOf, Recent, Throttle, momentLength, planBurst, playBurst, stagger, stayWhereFell, type BurstKit } from "./lastingKit";

/**
 * IC7 Sabnox, "Burn": what a ranked Sabnox hits, a building or a monster,
 * burns for 4 s, losing 10/20/30% of the blow a second; a new hit restarts
 * the four seconds, never stacks; a defender's Sabnox burns monsters only
 * (`specialMoves.ts` `sabnoxBurnShare`, `engine.ts` `ignite`). The screen
 * gets the Sabnox's `hit`; a monster's snapshot says `burning` (which
 * Korath's flame and the Descent burn set too, so the effect follows the
 * Sabnox's hits, never the flag alone), and a building nothing. Drawn: an
 * ignition burst on what it hit at each hit (a fire-star over its ink; from
 * level 2 a flame lash curling onto it and a cinder); a burning building
 * keeps gentle flames licking up off it for the four seconds (a second flame
 * and embers at level 3), stopping when it falls; a burning monster only one
 * small cinder every 2 s, never on each second's tick. The monster's
 * "burning" sticker and orange tint stay; there was no ring.
 */

export type BurnKit = BurstKit;

/**
 * Take B, "Vicious Kinetic", tuned: Scorched Crimson-Plum (neon's plan,
 * 1 Dec 2026). Pieces from sol's takes (`art-samples/labfx/b/IC7/`), neon's
 * picks: lash 1d (`lash`; `lashL` its mirror, from `light-1-flip`, a
 * left-right flip of `light-1`'s painting), fire-star 1b (`ignite`), cinder
 * 2f (`cinder`), and a solid roof flame and ember painted per look (`flame`,
 * `ember`; fire-m2 / fire-c, the ember repainted brighter at neon's word so it
 * reads on a dark roof).
 * neon's round on the footage at 100% zoom: a bolder lash and fire-star
 * repainted (`bold`, `bold-flip` its mirror), everything bigger and higher
 * over what burns, heavier ink; the hexes held as planned.
 * labfx-join (neon's fix-first notes): the roof flames 8 px bigger and
 * 120 ms longer, so the licks overlap through the four seconds, and cut the
 * moment the building falls (no tongue left on the rubble). A burst on a
 * monster stays where a killing blow felled it, as Fang's bites do.
 */
export const SABNOX_B: BurnKit = {
  sheet: {
    cells: ["lash", "lashL", "ignite", "cinder", "flame", "ember"],
    columns: 6,
    reach: { lash: 0.962, lashL: 0.962, ignite: 1.004, cinder: 0.912, flame: 1.025, ember: 1.274 },
  },
  pieces: [
    // At each hit: the flame lash curling onto it (level 2), the fire-star, cinders.
    { moment: "ignite", cell: "lash", mirror: "lashL", light: true, tint: "ink", blend: "normal", alpha: 0.95, from: 2, low: false, place: "span", minSpan: 38, maxSpan: 46, size: [1.15, 1.25], squash: 1.12, z: 10, delay: 0, life: 280, fadeIn: 15, hold: 0.5 },
    { moment: "ignite", cell: "lash", mirror: "lashL", light: true, tint: "accent", blend: "normal", alpha: 0.9, from: 2, low: false, place: "span", minSpan: 38, maxSpan: 46, size: [1.0, 1.08], squash: 0.95, z: 10, delay: 0, life: 280, fadeIn: 15, hold: 0.5 },
    { moment: "ignite", cell: "ignite", look: "modern", light: true, tint: "main", alpha: 0.35, crowd: 2, thin: 0.3, from: 1, low: false, place: "up", size: [44, 50], floor: 64, z: 24, jitter: 30, delay: 20, life: 220, hold: 0.35 },
    { moment: "ignite", cell: "ignite", light: true, tint: "ink", blend: "normal", alpha: 0.95, from: 1, low: true, place: "up", size: [52, 59], floor: 74, squash: 1.1, z: 24, jitter: 30, delay: 20, life: 260, hold: 0.38 },
    { moment: "ignite", cell: "ignite", light: true, tint: "core", blend: "normal", alpha: 1, from: 1, low: true, place: "up", size: [44, 50], floor: 64, z: 24, jitter: 30, delay: 20, life: 260, hold: 0.38 },
    { moment: "ignite", cell: "cinder", light: true, tint: "ink", blend: "normal", alpha: 0.95, from: 2, low: false, place: "up", copies: 2, spread: 20, size: [21, 23], squash: 1.12, z: 30, rise: 22, drift: 6, delay: 50, life: 350, hold: 0.4 },
    { moment: "ignite", cell: "cinder", light: true, tint: "core", blend: "normal", alpha: 1, from: 2, low: false, place: "up", copies: 2, spread: 20, size: [17, 19], z: 30, rise: 22, drift: 6, delay: 50, life: 350, hold: 0.4 },
    // A burning building: flames licking up off it, embers at level 3.
    { moment: "blaze", cell: "flame", light: false, tint: "solid", alpha: 0.9, from: 1, low: true, place: "up", size: [42, 48], z: 20, rise: 12, drift: 3, delay: 0, life: 500, fadeIn: 80, hold: 0.45 },
    { moment: "blaze", cell: "flame", light: false, tint: "solid", alpha: 0.9, from: 3, low: false, place: "up", size: [38, 44], z: 26, rise: 10, drift: 3, delay: 140, life: 500, fadeIn: 80, hold: 0.45 },
    { moment: "blaze", cell: "ember", light: false, tint: "solid", from: 3, low: false, place: "up", size: [13, 11], z: 28, rise: 22, drift: 10, spin: 160, delay: 60, life: 360, hold: 0.5 },
    // A burning monster: one cinder now and then.
    { moment: "smoulder", cell: "cinder", light: true, tint: "ink", blend: "normal", alpha: 0.95, from: 1, low: true, place: "up", size: [22, 24], squash: 1.12, z: 30, rise: 18, drift: 5, delay: 0, life: 350, hold: 0.4 },
    { moment: "smoulder", cell: "cinder", light: true, tint: "core", blend: "normal", alpha: 1, from: 1, low: true, place: "up", size: [18, 20], z: 30, rise: 18, drift: 5, delay: 0, life: 350, hold: 0.4 },
  ],
  modern: { main: [0xffe8d1, 0xff5e1a], core: [0xffe8d1, 0xffad61], ink: [0x4f0a2b, 0x8a144b], accent: [0xff5e1a, 0xe63900], hit: 0xff7a3d },
  classic: { main: [0xe6d0ba, 0xad4e28], core: [0xe6d0ba, 0xd1ac8a], ink: [0x571d2d, 0x73293e], accent: [0xc9683e, 0xad4e28], hit: 0xc9683e },
};

/** How long a burn lasts, ticks. */
export const BURN_TICKS = SABNOX_BURN_SECONDS * TICKS_PER_SECOND;
/** One target's ignition bursts, at most this often (several Sabnox on one target): 0.5 s. */
export const IGNITE_GAP = Math.round(0.5 * TPS);
/** A burning building's flames are thrown again this often: 320 ms. */
export const BLAZE_GAP = Math.round(0.32 * TPS);
/** A burning monster's cinder, at most this often: 2 s. */
export const SMOULDER_GAP = 2 * TPS;
/** Buildings shown in flames at once across the screen; beyond it they burn unseen (the numbers still show). */
export const BLAZE_MOST = 16;
/** Burning buildings from which each shows its low set (one flame). */
const BLAZE_CROWD = 6;

interface Burn {
  until: number;
  rank: number;
}

/** Sabnox's burns in one fight. */
export const playSabnox = (kit: BurnKit, context: LabFxContext): LabFxPlayer => {
  const buildings = new Map<number, Burn>();
  const monsters = new Map<number, Burn>();
  const ignites = new Throttle(IGNITE_GAP);
  const blaze = new Throttle(BLAZE_GAP);
  const smoulder = new Throttle(SMOULDER_GAP);
  const recent = new Recent();
  const igniteLength = momentLength(kit, "ignite");
  /** A monster's feet while it lives, then where it fell: an ignition that kills still shows. */
  const follow = (id: number, at: Point) => stayWhereFell(context, id, at);
  /** A burning building's spot while it stands; gone with it (a piece whose point is gone hides at once). */
  const whileStanding = (id: number, spot: Point) => (): Point | null => (context.host.building(id)?.standing ? spot : null);

  const first = new FirstSeen();
  return {
    event(event) {
      if (event.kind !== "hit") return false;
      const host = context.host;
      const sabnox = host.creep(event.creepId);
      if (!sabnox || sabnox.monsterId !== SABNOX_ID || sabnox.rank < 1) return false;
      let at: Point | null = null;
      let key: string;
      let lift = 0;
      if (event.creepTargetId >= 0) {
        // Its feet, or where the engine says it stood (a killing blow's victim may be gone from the screen).
        at = host.creepAt(event.creepTargetId) ?? host.ground(event.targetIx, event.targetIy);
        key = `c${event.creepTargetId}`;
        monsters.set(event.creepTargetId, { until: event.tick + BURN_TICKS, rank: sabnox.rank });
        smoulder.allow(event.creepTargetId, event.tick, SMOULDER_GAP + stagger(event.creepTargetId, TICKS_PER_SECOND));
      } else {
        // A defender's Sabnox burns monsters only.
        const building = event.buildingId >= 0 && !sabnox.friendly ? host.building(event.buildingId) : null;
        if (!building?.standing) return false;
        at = building.at;
        key = `b${event.buildingId}`;
        lift = 14;
        buildings.set(event.buildingId, { until: event.tick + BURN_TICKS, rank: sabnox.rank });
      }
      if (!ignites.allow(key, event.tick)) return false;
      const crowd = recent.near(at, event.tick, 60);
      recent.add(at, event.tick + igniteLength);
      const specs = planBurst(kit, { zoom: zoomOf(context),
        moment: "ignite",
        rank: sabnox.rank,
        crowd,
        lift,
        from: { x: sabnox.at.x - at.x, y: sabnox.at.y - at.y + lift },
        classic: context.classic,
        low: context.low,
        seed: event.tick * 31 + event.creepId,
      });
      const pieces = playBurst(context, event.tick, specs, at, event.creepTargetId >= 0 ? follow(event.creepTargetId, at) : undefined);
      context.record({ move: SABNOX_ID, rank: sabnox.rank, hits: 1, strikes: 1, placed: event.creepTargetId >= 0 ? 0 : 1, creeps: event.creepTargetId >= 0 ? 1 : 0, pieces, tick: event.tick, at });
      return false;
    },
    update(tick) {
      for (const creep of context.host.creeps())
        if (creep.monsterId === SABNOX_ID && creep.rank > 0) first.note(context, SABNOX_ID, creep.rank, tick, creep.at);
      const host = context.host;
      // Burning buildings: flames until the four seconds are up or it falls.
      let shown = 0;
      const burning = [...buildings].filter(([id, burn]) => {
        if (burn.until > tick && host.building(id)?.standing) return true;
        buildings.delete(id);
        blaze.forget(id);
        return false;
      });
      for (const [id, burn] of burning) {
        if (shown >= BLAZE_MOST) break;
        shown += 1;
        if (!blaze.allow(id, tick, stagger(id, BLAZE_GAP))) continue;
        const building = host.building(id)!;
        // The flame licks up from a different spot on the roof each time.
        const spot = { x: building.at.x + (noise(id, tick) - 0.5) * 28, y: building.at.y - 10 - noise(tick, id) * 14 };
        const specs = planBurst(kit, { zoom: zoomOf(context), moment: "blaze", rank: burn.rank, crowd: burning.length >= BLAZE_CROWD ? 3 : 0, classic: context.classic, low: context.low, seed: tick * 13 + id });
        playBurst(context, tick, specs, spot, whileStanding(id, spot));
      }
      // Burning monsters: one small cinder every 2 s while the flag says so.
      for (const [id, burn] of monsters) {
        const creep = host.creep(id);
        if (!creep || burn.until <= tick || !creep.snapshot?.burning) {
          monsters.delete(id);
          smoulder.forget(id);
          continue;
        }
        if (!smoulder.allow(creep.id, tick)) continue;
        const specs = planBurst(kit, { zoom: zoomOf(context), moment: "smoulder", rank: burn.rank, classic: context.classic, low: context.low, seed: tick * 7 + creep.id });
        playBurst(context, tick, specs, creep.at, follow(creep.id, creep.at));
      }
    },
    clear() {
      first.clear();
      buildings.clear();
      monsters.clear();
      ignites.clear();
      blaze.clear();
      smoulder.clear();
      recent.clear();
    },
  };
};

export const LAB_FX = defineLabFx<BurnKit>({
  id: SABNOX_ID,
  monster: "Sabnox",
  name: "Burn",
  kits: { b: SABNOX_B },
  play: playSabnox,
});
