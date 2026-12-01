import { POKEY_ID } from "@/game/combat/rules";
import type { Point } from "@/game/yard/YardGrid";
import { TPS, defineLabFx, type LabFxContext, type LabFxPlayer } from "../kit";
import { FirstSeen, zoomOf, Recent, Throttle, momentLength, planBurst, playBurst, stagger, type BurstKit } from "./lastingKit";

/**
 * C1 Pokey, "Swarm": while 5 or more Pokeys of its side swing at one target,
 * each ranked one swings 10/20/30% faster; the engine checks it every tick
 * (`specialMoves.ts` `SWARM_SIZE`, `swarmSpeedShare`) and sends nothing for
 * it, only the snapshot's `swarming`. Drawn: when a Pokey's swarm starts, a
 * snap of quills round it (a star burst and quill swipes); while it lasts, a
 * quiet speed cue now and then, trailing behind it (level 2 a rush chevron, level 3 a quill
 * dart too), staggered by Pokey. A swarm is five or more Pokeys on one
 * target, so the cues are held per target: the first two Pokeys to join
 * show their full snap, the next ones only its low set, and the lasting cue
 * comes from at most 4 Pokeys per target, at most one cue per target every
 * 0.3 s, so thirty Pokeys never buzz into pink noise. The "swarming" sticker
 * stays; there was no ring.
 */

export type SwarmKit = BurstKit;

/**
 * Take B, "Vicious Kinetic", tuned: Raspberry Rose (neon's plan, 1 Dec 2026;
 * kept clear of Fink's pink by a deep berry ink and a rose core). Pieces from
 * sol's takes (`art-samples/labfx/b/C1/`), neon's picks: quill arc 1a
 * (`quill`), the chevron and a short-rayed star repainted bold at neon's word
 * (`chev2`), and the shared needle.
 * neon's round on the footage: a deeper raspberry over a near-black ink (clear
 * of Fink's pink), a short sharp snap, one swipe in a crowd, the cues a
 * little on along the swing.
 * Fix round (labfx-b2-r2): the cues were small at 100% zoom; every piece now
 * has an on-screen floor (the snap's star 56 px, its swipes 58, the rush
 * chevron 46 and quill dart 44, each ink copy by the same share), 200% as
 * before; and the lasting cues trail just behind the Pokey, low on its body,
 * since on along its swing they sat under the damage numbers its target
 * throws up.
 */
export const POKEY_B: SwarmKit = {
  sheet: {
    cells: ["quill", "chevron", "needle", "star"],
    columns: 4,
    oneLook: true,
    reach: { quill: 0.949, chevron: 1.167, needle: 0.914, star: 1.002 },
  },
  pieces: [
    // The swarm snaps on: a star burst over the hit sparks and two quill swipes whipping round it (one in a crowd).
    { moment: "snap", cell: "star", light: true, tint: "ink", blend: "normal", alpha: 0.95, from: 1, low: false, place: "up", size: [34, 40], floor: 64, squash: 1.1, z: 24, jitter: 40, delay: 0, life: 190, hold: 0.45 },
    { moment: "snap", cell: "star", light: true, tint: "accent", blend: "normal", alpha: 1, from: 1, low: false, place: "up", size: [28, 34], floor: 56, z: 24, jitter: 40, delay: 0, life: 190, hold: 0.45 },
    { moment: "snap", cell: "quill", look: "modern", light: true, tint: "main", alpha: 0.35, crowd: 2, thin: 0.3, from: 1, low: false, place: "flat", copies: 2, size: [36, 42], floor: 58, delay: 20, life: 170, hold: 0.4, spin: 160 },
    { moment: "snap", cell: "quill", light: true, tint: "ink", blend: "normal", alpha: 0.95, from: 1, low: true, place: "flat", copies: 2, size: [42, 48], floor: 66, delay: 20, life: 190, hold: 0.5, spin: 160 },
    { moment: "snap", cell: "quill", light: true, tint: "core", blend: "normal", alpha: 1, from: 1, low: true, place: "flat", copies: 2, size: [36, 42], floor: 58, delay: 20, life: 190, hold: 0.5, spin: 160 },
    // While it lasts: a speed cue trailing just behind it, low on its body (level 2 a chevron, level 3 a quill dart too).
    { moment: "rush", cell: "chevron", light: true, tint: "ink", blend: "normal", alpha: 0.95, from: 2, low: true, place: "up", face: true, forward: -14, size: [30, 33], floor: 54, squash: 1.12, z: 6, delay: 0, life: 200, hold: 0.45 },
    { moment: "rush", cell: "chevron", light: true, tint: "core", blend: "normal", alpha: 0.95, from: 2, low: true, place: "up", face: true, forward: -14, size: [24, 28], floor: 46, z: 6, delay: 0, life: 200, hold: 0.45 },
    { moment: "rush", cell: "needle", light: true, tint: "ink", blend: "normal", alpha: 0.95, from: 3, low: false, place: "up", face: true, forward: -6, aim: 18, size: [34, 40], floor: 52, squash: 1.12, z: 10, delay: 50, life: 200, hold: 0.4 },
    { moment: "rush", cell: "needle", light: true, tint: "accent", blend: "normal", alpha: 0.95, from: 3, low: false, place: "up", face: true, forward: -6, aim: 18, size: [28, 34], floor: 44, z: 10, delay: 50, life: 200, hold: 0.4 },
  ],
  modern: { main: [0xffd6e0, 0xc9184a], core: [0xffd6e0, 0xf27a9c], ink: [0x380518, 0x5c0a26], accent: [0xc9184a, 0xa3123b], hit: 0xc9184a },
  classic: { main: [0xe8c4d4, 0xa8395e], core: [0xecc8d6, 0xd08aa4], ink: [0x3a0d1f, 0x5c1b36], accent: [0xb83a62, 0x9a2c50], hit: 0xb83a62 },
};

/** A swarming Pokey's speed cue, every 0.7 s plus up to 0.25 s staggered by Pokey. */
export const RUSH_GAP = Math.round(0.7 * TPS);
const RUSH_SPREAD = Math.round(0.25 * TPS);
/** One target's speed cues, at most this often across all its Pokeys. */
export const TARGET_GAP = Math.round(0.3 * TPS);
/** Pokeys per target that cue while they swarm. */
export const CUERS_MOST = 4;
/** Pokeys per target whose swarm snaps on in full; the rest snap their low set. */
export const SNAPS_FULL = 2;
/** One Pokey's snap, at most this often (it may drop out of the swarm and back in any tick): 3 s. */
export const SNAP_GAP = 3 * TPS;
/** A target's swarm counts as new again after this long with no Pokey joining. */
const SNAP_RESET = 2 * TPS;

/** Pokey's swarm in one fight. */
export const playPokey = (kit: SwarmKit, context: LabFxContext): LabFxPlayer => {
  /** Pokeys swarming last frame, by id: their target's key. */
  let swarming = new Map<number, string>();
  /** Per target: Pokeys that snapped on lately (and when), and its cueing Pokeys. */
  const targets = new Map<string, { snaps: number; last: number; cuers: Set<number> }>();
  const rush = new Throttle(RUSH_GAP);
  const snaps = new Throttle(SNAP_GAP);
  const perTarget = new Throttle(TARGET_GAP);
  const recent = new Recent();
  const snapLength = momentLength(kit, "snap");
  const follow = (id: number) => (): Point | null => context.host.creepAt(id);

  const first = new FirstSeen();
  return {
    update(tick) {
      for (const creep of context.host.creeps()) if (creep.monsterId === POKEY_ID && creep.rank > 0) first.note(context, POKEY_ID, creep.rank, tick, creep.at);
      const host = context.host;
      const now = new Map<number, string>();
      for (const creep of host.creeps()) {
        const snapshot = creep.snapshot;
        if (creep.monsterId !== POKEY_ID || creep.rank < 1 || !snapshot?.swarming) continue;
        const key = snapshot.targetCreep >= 0 ? `c${snapshot.targetCreep}` : `b${snapshot.targetBuilding}`;
        now.set(creep.id, key);
        let target = targets.get(key);
        if (!target) {
          target = { snaps: 0, last: tick, cuers: new Set() };
          targets.set(key, target);
        }
        const toward = (): number => {
          const at =
            snapshot.targetCreep >= 0
              ? host.creepAt(snapshot.targetCreep)
              : snapshot.targetBuilding >= 0
                ? (host.building(snapshot.targetBuilding)?.at ?? null)
                : null;
          return at ? Math.atan2(at.y - creep.at.y, at.x - creep.at.x) : 0;
        };
        // The engine re-checks the swarm every tick, so a Pokey can drop out and back in: it snaps at most every 3 s.
        if (swarming.get(creep.id) !== key && snaps.allow(creep.id, tick)) {
          // Its swarm snaps on: in full for the first two at a target, the low set after.
          if (tick - target.last > SNAP_RESET) target.snaps = 0;
          target.last = tick;
          target.snaps += 1;
          if (target.cuers.size < CUERS_MOST) target.cuers.add(creep.id);
          const crowd = Math.max(recent.near(creep.at, tick, 50), target.snaps > SNAPS_FULL ? 3 : 0);
          recent.add(creep.at, tick + snapLength);
          const specs = planBurst(kit, { zoom: zoomOf(context), moment: "snap", rank: creep.rank, crowd, facing: toward(), classic: context.classic, low: context.low, seed: tick * 31 + creep.id });
          const pieces = playBurst(context, tick, specs, creep.at, follow(creep.id));
          // The next cue waits its gap, staggered by Pokey.
          rush.allow(creep.id, tick, RUSH_GAP + stagger(creep.id, RUSH_SPREAD));
          context.record({ move: POKEY_ID, rank: creep.rank, hits: 1, strikes: target.snaps, placed: 0, creeps: 1, pieces, tick, at: creep.at });
          continue;
        }
        // While it lasts: a quiet speed cue from at most 4 Pokeys a target, one a target every 0.3 s.
        if (creep.rank < 2 || !target.cuers.has(creep.id)) continue;
        if (!rush.allow(creep.id, tick)) continue;
        if (!perTarget.allow(key, tick)) continue;
        const specs = planBurst(kit, { zoom: zoomOf(context), moment: "rush", rank: creep.rank, facing: toward(), classic: context.classic, low: context.low, seed: tick * 7 + creep.id });
        playBurst(context, tick, specs, creep.at, follow(creep.id));
      }
      // Pokeys that left the swarm free their place as a cuer.
      for (const [id, key] of swarming) {
        if (now.get(id) === key) continue;
        targets.get(key)?.cuers.delete(id);
        rush.forget(id);
      }
      for (const [key, target] of targets) if (target.cuers.size === 0 && tick - target.last > SNAP_RESET) targets.delete(key);
      swarming = now;
    },
    clear() {
      first.clear();
      swarming = new Map();
      targets.clear();
      rush.clear();
      snaps.clear();
      perTarget.clear();
      recent.clear();
    },
  };
};

export const LAB_FX = defineLabFx<SwarmKit>({
  id: POKEY_ID,
  monster: "Pokey",
  name: "Swarm",
  kits: { b: POKEY_B },
  play: playPokey,
});
