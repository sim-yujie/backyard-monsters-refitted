import type { YardLookTake } from "../lookTake";
import { pictures, SOUNDS, spotsBy } from "./paintedTake";

/**
 * Take B, Cobalt Watch. A cool cinematic night watch (Codex sol): a deep cobalt night with crisp
 * lantern cores and tight lamp pools, sparse angular grass that keeps the
 * fortress clear, ivory butterflies, long-winged swifts, fine slanted silver
 * rain with pinprick impacts, slate puddles. Night lights: CRISP LANTERNS.
 * Numbers from sol's look spec (`art-samples/yard-looks/c0/codex.log`).
 */
const p = pictures("b");

export const TAKE_B: YardLookTake = {
  id: "b",
  name: "Bluebell (B: Cobalt Watch)",
  grade: {
    night: 0x3f5497,
    dusk: 0xc7a0d4,
    duskStrength: 1,
    cloudy: 0xbec8da,
    // Lighter than sol's 0x8a97b8 (owner, 9 Dec 2026: day rain read almost as night): still cool, but day.
    rain: 0xa9b3c9,
  },
  lights: {
    glow: p.glow,
    size: 80,
    spots: spotsBy({
      window: 0xffe5ae,
      lamp: 0xffae56,
      harvester: 0xffd16d,
      pool: 0xc78036,
      fire: 0xff9a3c,
      spread: 0.8,
      core: 1.05,
      poolAlpha: 1.0,
      poolWidth: 1,
    }),
  },
  rain: {
    streak: p.streak,
    splash: p.splash,
    length: 28,
    width: 2,
    pixelsPerDrop: 2_270,
    maxDrops: 320,
    speed: 1_050,
    slant: 0.45,
    alpha: 0.95,
    splashSize: 10,
  },
  clouds: {
    shadow: p.clouds[0]!,
    size: 1_150,
    count: 4,
    // 0.5 before 9 Dec 2026: the big shadows darkened the rainy day too far.
    alpha: 0.36,
    speed: 29,
  },
  // 0.68 before 9 Dec 2026 (owner: Snow too hard to see in every look).
  snow: { flake: p.flake, density: 1 },
  grass: {
    tufts: p.tufts,
    flowers: p.flowers,
    size: 25,
    flowerShare: 0.06,
    perPatch: 0.8,
    max: 260,
    sway: 0.14,
    swaySpeed: 1.4,
  },
  wind: {
    ripple: p.ripple,
    width: 260,
    length: 2_000,
    alpha: 0.07,
    speed: 140,
  },
  critters: {
    butterfly: {
      frames: p.butterfly,
      fps: 14,
      size: 14,
      count: 2,
      speed: 26,
      tints: [0xffffff, 0xe8f0ff],
    },
    firefly: { glow: p.firefly, size: 10, count: 5, colour: 0xffd860 },
    bird: { frames: p.bird, fps: 5, size: 38, every: 60, speed: 190 },
    leaf: { art: p.leaves, size: 12, count: 3, speed: 170 },
  },
  // The painted water is a bright periwinkle; toned to a muted slate so it sits on the grass (owner, 9 Dec 2026).
  puddles: { art: p.puddle, shine: p.shine, ring: p.ring, size: 90, count: 6, tint: 0x9aa89a, alpha: 0.85 },
  sounds: SOUNDS,
};
