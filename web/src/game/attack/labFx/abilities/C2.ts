import { OCTO_ID } from "@/game/combat/rules";
import type { Point } from "@/game/yard/YardGrid";
import { GROUND_SQUASH, TPS, defineLabFx, type LabFxContext, type LabFxPlayer } from "../kit";
import { FirstSeen, Recent, Throttle, momentLength, planBurst, playBurst, stagger, type BurstKit } from "./lastingKit";

/**
 * C2 Octo-ooze, "Weakening Ooze": whatever kills a ranked Octo-ooze, a tower
 * or the other side's monster, deals 5/10/15% less for 5 s; a new kill
 * starts the time again, never stacks (`specialMoves.ts` `weakenShare`,
 * `engine.ts` `ooze`). The engine sends only the Octo-ooze's `death` (no
 * rank, no killer); the killer shows as `weakened` on its snapshot, or in
 * `battle.weakenedTowers()`, from that same tick. Drawn: a splat of ooze on
 * the ground where it died; the killer, found by its weakening starting
 * then, gets drain chevrons drooping over it, and from level 2 a sludge whip
 * lashing onto it from the death and two ooze globs thrown off; level 3 adds
 * needles of ooze and a second chevron. While the weakening lasts, a weakened
 * monster's or tower's blow (a `hit` with `reduced`, a tower's `shot`) shows
 * one quiet chevron, at most every 1.2 s. The "weakened" sticker and the
 * pale-blue "(-X)" numbers stay as they are; there were no rings to drop.
 */

export type OozeKit = BurstKit;

/**
 * Take B, "Vicious Kinetic", tuned: Abyssal Cerulean (neon's plan, 1 Dec 2026).
 * Pieces (neon's picks of sol's takes, `art-samples/labfx/b/C2/`): the shared
 * splat ring (`crown`), sludge whip 2a (`whip`; `whipL` is its mirror, from
 * `light-2-flip`, a left-right flip of `light-2`'s painting, so it drips down
 * whichever way it lashes), drain chevron 2c (`drain`), the shared needle,
 * and a flung ooze glob painted in light like the rest (`glob`, glob-light;
 * neon's round 1 threw out the solid 3D glob as clashing with the brushwork).
 * neon's round 1 on the footage also set: heavier ink and a deeper core so
 * the strokes never read as a tower's white laser, a wider ring that clears
 * today's goo puddle, longer holds, the chevrons higher over a monster; round
 * 2: the ink fades a little before its stroke (no dark bruise left behind),
 * chevrons clear of the health bar, a wider, lighter level-3 pair, a deeper
 * Classic core so it never sinks into slate stone.
 */
export const OCTO_B: OozeKit = {
  sheet: {
    cells: ["crown", "whip", "whipL", "drain", "needle", "glob"],
    columns: 6,
    oneLook: true,
    reach: { crown: 0.936, whip: 0.933, whipL: 0.933, drain: 1.253, needle: 0.914, glob: 1.109 },
  },
  pieces: [
    // Where it died: the splat laid on the ground (over today's goo puddle, not under it), globs and (level 3) a needle thrown off it.
    { moment: "death", cell: "crown", light: true, tint: "ink", blend: "normal", alpha: 0.78, from: 1, low: true, place: "flat", size: [70, 100], grow: [1, 1.12, 1.25], delay: 0, life: 270, hold: 0.24 },
    { moment: "death", cell: "crown", light: true, tint: "core", blend: "normal", alpha: 0.95, from: 1, low: true, place: "flat", size: [64, 92], grow: [1, 1.12, 1.25], delay: 0, life: 320, hold: 0.24 },
    { moment: "death", cell: "crown", look: "modern", light: true, tint: "main", alpha: 0.25, crowd: 2, thin: 0.3, from: 1, low: false, place: "flat", size: [64, 92], grow: [1, 1.12, 1.25], delay: 0, life: 260, hold: 0.2 },
    { moment: "death", cell: "glob", light: true, tint: "ink", blend: "normal", alpha: 0.6, from: 2, low: false, place: "fling", copies: 2, size: [21, 19], squash: 1.06, radial: [8, 50], z: 6, arc: 18, delay: 10, life: 340, hold: 0.6, aim: 180 },
    { moment: "death", cell: "glob", light: true, tint: "core", blend: "normal", alpha: 1, from: 2, low: false, place: "fling", copies: 2, size: [20, 18], radial: [8, 50], z: 6, arc: 18, delay: 10, life: 340, hold: 0.6, aim: 180 },
    { moment: "death", cell: "needle", light: true, tint: "ink", blend: "normal", alpha: 0.92, from: 3, low: false, place: "fling", size: [32, 36], radial: [12, 62], z: 8, delay: 20, life: 220, hold: 0.4 },
    { moment: "death", cell: "needle", light: true, tint: "accent", blend: "normal", alpha: 0.95, from: 3, low: false, place: "fling", size: [28, 32], radial: [12, 62], z: 8, delay: 20, life: 220, hold: 0.4 },
    // On the killer: the sludge whip lashing onto it from the death (level 2 on).
    { moment: "lash", cell: "whip", mirror: "whipL", light: true, tint: "ink", blend: "normal", alpha: 0.78, from: 2, low: false, place: "span", minSpan: 48, maxSpan: 92, size: [1.1, 1.2], squash: 1.1, delay: 30, life: 230, fadeIn: 40, hold: 0.56 },
    { moment: "lash", cell: "whip", mirror: "whipL", light: true, tint: "core", blend: "normal", alpha: 1, from: 2, low: false, place: "span", minSpan: 48, maxSpan: 92, size: [1.0, 1.08], squash: 0.92, delay: 30, life: 280, fadeIn: 40, hold: 0.56 },
    { moment: "lash", cell: "whip", mirror: "whipL", look: "modern", light: true, tint: "main", alpha: 0.25, crowd: 2, thin: 0.3, from: 2, low: false, place: "span", minSpan: 48, maxSpan: 92, size: [1.0, 1.08], squash: 0.92, delay: 30, life: 230, fadeIn: 40, hold: 0.45 },
    // Over the killer: its strength drained (a fanned pair of smaller chevrons at level 3).
    { moment: "drain", cell: "drain", light: true, tint: "ink", blend: "normal", alpha: 0.92, from: 1, low: true, place: "up", size: [32, 35], squash: 1.08, z: 6, rise: -12, delay: 70, life: 550, hold: 0.6 },
    { moment: "drain", cell: "drain", light: true, tint: "core", blend: "normal", alpha: 1, from: 1, low: true, place: "up", size: [27, 30], z: 6, rise: -12, delay: 70, life: 550, hold: 0.6 },
    { moment: "drain", cell: "drain", light: true, tint: "ink", blend: "normal", alpha: 0.78, from: 3, low: false, place: "up", copies: 2, spread: 40, size: [15, 17], squash: 1.08, z: 12, rise: -10, delay: 130, life: 480, hold: 0.55 },
    { moment: "drain", cell: "drain", light: true, tint: "accent", blend: "normal", alpha: 0.78, from: 3, low: false, place: "up", copies: 2, spread: 40, size: [13, 15], z: 12, rise: -10, delay: 130, life: 480, hold: 0.55 },
    // While weakened: one quiet chevron when its weakened blow lands.
    { moment: "sap", cell: "drain", light: true, tint: "ink", blend: "normal", alpha: 0.85, from: 1, low: true, place: "up", size: [31, 33], squash: 1.08, z: 4, rise: -8, delay: 0, life: 420, hold: 0.5 },
    { moment: "sap", cell: "drain", light: true, tint: "core", blend: "normal", alpha: 0.8, from: 1, low: true, place: "up", size: [28, 30], z: 4, rise: -8, delay: 0, life: 420, hold: 0.5 },
  ],
  modern: { main: [0xd6ecff, 0x3888f0], core: [0xe0f0ff, 0x4d9eff], ink: [0x091e3d, 0x143f7a], accent: [0x5ea8ff, 0x3888f0], hit: 0x96c8ff },
  classic: { main: [0xb8cbe0, 0x547ba6], core: [0xc6d8eb, 0x68a8e0], ink: [0x0d1d33, 0x1e3554], accent: [0x6b94bf, 0x3e88d4], hit: 0x6b94bf },
};

/** Px over a monster's feet, and a tower's middle, that the chevrons and the whip's end sit at. */
export const CREEP_LIFT = 48;
export const TOWER_LIFT = 40;
/** A weakened blow's quiet chevron, at most this often per monster or tower: 1.2 s. */
export const SAP_GAP = Math.round(1.2 * TPS);
/** Ticks after a death its killer must show weakened by (it is the same tick; a frame may span a few at 2x). */
const KILLER_WAIT = 8;
/** A killer whose weakening was already on (a second kill refreshes it): the nearest weakened one this close, px. */
const REFRESH_CREEP = 70;
const REFRESH_TOWER = 320;

/** A ranked Octo-ooze's death, waiting for its killer. */
export interface Death {
  readonly at: Point;
  readonly rank: number;
  readonly tick: number;
  readonly friendly: boolean;
}

/** One killer as the effect finds it. */
export interface Killer {
  readonly kind: "creep" | "tower";
  readonly id: number;
  readonly at: Point;
  /** A monster's side (a tower's is the defence's: `true`). */
  readonly friendly: boolean;
}

/** The killer of a death: newly weakened ones first, nearest the death; else an already-weakened one close by. */
export const pickKiller = (death: Death, fresh: readonly Killer[], weakened: readonly Killer[]): Killer | null => {
  // Only the other side's monster or tower can have killed it.
  const foes = (list: readonly Killer[]): Killer[] => list.filter((one) => one.friendly !== death.friendly);
  const far = (one: Killer): number => Math.hypot(one.at.x - death.at.x, (one.at.y - death.at.y) / GROUND_SQUASH);
  const nearest = (list: readonly Killer[]): Killer | null => list.reduce<Killer | null>((best, one) => (best && far(best) <= far(one) ? best : one), null);
  const first = nearest(foes(fresh));
  if (first) return first;
  const again = nearest(foes(weakened).filter((one) => far(one) <= (one.kind === "creep" ? REFRESH_CREEP : REFRESH_TOWER)));
  return again;
};

/** Octo-ooze's ooze in one fight. */
export const playOcto = (kit: OozeKit, context: LabFxContext): LabFxPlayer => {
  /** Ranked Octo-oozes seen, by creep id: their Lab rank (the death event carries none). */
  const octos = new Map<number, number>();
  /** Weakened monsters and towers last frame, and the rank of the ooze on each. */
  let weakCreeps = new Set<number>();
  let weakTowers = new Set<number>();
  const oozedBy = new Map<string, number>();
  let deaths: Death[] = [];
  const sap = new Throttle(SAP_GAP);
  const recent = new Recent();
  const deathLength = momentLength(kit, "death");

  const creepFollow = (id: number) => (): Point | null => context.host.creepAt(id);

  const lashKiller = (death: Death, killer: Killer, tick: number): number => {
    const host = context.host;
    const lift = killer.kind === "creep" ? CREEP_LIFT : TOWER_LIFT;
    const seed = tick * 31 + killer.id;
    const from = { x: death.at.x - killer.at.x, y: death.at.y - killer.at.y + lift };
    let thrown = 0;
    for (const moment of ["lash", "drain"]) {
      const specs = planBurst(kit, {
        moment,
        rank: death.rank,
        classic: context.classic,
        low: context.low,
        seed,
        lift,
        ...(moment === "lash" ? { from } : {}),
      });
      thrown += playBurst(context, tick, specs, killer.at, killer.kind === "creep" ? creepFollow(killer.id) : undefined);
    }
    oozedBy.set(`${killer.kind}${killer.id}`, death.rank);
    context.record({ move: OCTO_ID, rank: death.rank, hits: 0, strikes: 1, placed: killer.kind === "tower" ? 1 : 0, creeps: killer.kind === "creep" ? 1 : 0, pieces: thrown, tick, at: killer.at });
    if (killer.kind === "creep") context.flashCreep(killer.id, tick, kit.modern.hit);
    else if (host.building(killer.id)) context.flashBuilding(killer.id, tick);
    return thrown;
  };

  const sapCue = (key: string, at: Point, tick: number, follow?: () => Point | null): void => {
    const rank = oozedBy.get(key) ?? 1;
    if (!sap.allow(key, tick)) return;
    const lift = key.startsWith("creep") ? CREEP_LIFT : TOWER_LIFT;
    const specs = planBurst(kit, { moment: "sap", rank, classic: context.classic, low: context.low, seed: tick, lift });
    playBurst(context, tick, specs, at, follow);
  };

  const first = new FirstSeen();
  return {
    event(event) {
      const host = context.host;
      if (event.kind === "death" && event.monsterId === OCTO_ID) {
        const rank = octos.get(event.creepId) ?? 0;
        octos.delete(event.creepId);
        if (rank < 1) return false;
        const at = host.ground(event.ix, event.iy);
        const crowd = recent.near(at, event.tick, 70);
        recent.add(at, event.tick + deathLength);
        const specs = planBurst(kit, { moment: "death", rank, crowd, classic: context.classic, low: context.low, seed: event.tick * 31 + event.creepId });
        const pieces = playBurst(context, event.tick, specs, at);
        deaths.push({ at, rank, tick: event.tick, friendly: event.friendly });
        context.record({ move: OCTO_ID, rank, hits: 1, strikes: 0, placed: 0, creeps: 0, pieces, tick: event.tick, at });
        return false;
      }
      // A weakened monster's blow, or a weakened tower's shot: one quiet chevron.
      if (event.kind === "hit" && (event.reduced ?? 0) > 0 && weakCreeps.has(event.creepId)) {
        const at = host.creepAt(event.creepId);
        if (at) sapCue(`creep${event.creepId}`, at, event.tick, creepFollow(event.creepId));
      } else if (event.kind === "shot" && weakTowers.has(event.towerId)) {
        const tower = host.building(event.towerId);
        if (tower?.standing) sapCue(`tower${event.towerId}`, tower.at, event.tick);
      }
      return false;
    },
    update(tick) {
      for (const creep of context.host.creeps()) if (creep.monsterId === OCTO_ID && creep.rank > 0) first.note(context, OCTO_ID, creep.rank, tick, creep.at);
      const host = context.host;
      const nowCreeps = new Set<number>();
      const fresh: Killer[] = [];
      const weakened: Killer[] = [];
      for (const creep of host.creeps()) {
        if (creep.monsterId === OCTO_ID && creep.rank > 0) octos.set(creep.id, creep.rank);
        if (!creep.snapshot?.weakened) continue;
        nowCreeps.add(creep.id);
        const one: Killer = { kind: "creep", id: creep.id, at: creep.at, friendly: creep.friendly };
        (weakCreeps.has(creep.id) ? weakened : fresh).push(one);
      }
      const nowTowers = new Set<number>(host.battle()?.weakenedTowers() ?? []);
      for (const id of nowTowers) {
        const tower = host.building(id);
        if (!tower) continue;
        const one: Killer = { kind: "tower", id, at: tower.at, friendly: true };
        (weakTowers.has(id) ? weakened : fresh).push(one);
      }
      for (const id of weakCreeps)
        if (!nowCreeps.has(id)) {
          sap.forget(`creep${id}`);
          oozedBy.delete(`creep${id}`);
        }
      for (const id of weakTowers)
        if (!nowTowers.has(id)) {
          sap.forget(`tower${id}`);
          oozedBy.delete(`tower${id}`);
        }
      weakCreeps = nowCreeps;
      weakTowers = nowTowers;
      // Each death waiting for its killer takes the nearest newly weakened one (or a refreshed one).
      const waiting: Death[] = [];
      for (const death of deaths) {
        const killer = pickKiller(death, fresh, weakened);
        if (killer) {
          fresh.splice(fresh.indexOf(killer), 1);
          lashKiller(death, killer, tick);
          // The weakening's own quiet cue waits a moment, staggered, before its first.
          sap.allow(`${killer.kind}${killer.id}`, tick, SAP_GAP + stagger(killer.id, 20));
        } else if (tick - death.tick <= KILLER_WAIT) waiting.push(death);
      }
      deaths = waiting;
    },
    clear() {
      first.clear();
      octos.clear();
      weakCreeps = new Set();
      weakTowers = new Set();
      oozedBy.clear();
      deaths = [];
      sap.clear();
      recent.clear();
    },
  };
};

export const LAB_FX = defineLabFx<OozeKit>({
  id: OCTO_ID,
  monster: "Octo-ooze",
  name: "Weakening Ooze",
  kits: { b: OCTO_B },
  play: playOcto,
});
