import type { YardLookTake } from "../lookTake";
import { pictures, SOUNDS, spotsBy } from "./paintedTake";

/**
 * Take C, After the Squall. A lush, wet, windswept yard (Codex sol): fast weather, dense glossy teal
 * clumps that bend in gusts, teal and plum butterflies, a fork-tailed swallow,
 * long slanted rain in ribbons with flat fan splashes, many shallow puddles
 * with mossy islands, peach-cored glows with long pools on the wet grass.
 * Numbers from sol's look spec (`art-samples/yard-looks/c0/codex.log`).
 */
const p = pictures("c");

export const TAKE_C: YardLookTake = {
  id: "c",
  name: "C: After the Squall",
  grade: {
    night: 0x4c7a88,
    dusk: 0xdb9cb8,
    duskStrength: 0.5,
    cloudy: 0xbcd3cd,
    rain: 0x9db5b6,
  },
  lights: {
    glow: p.glow,
    size: 96,
    spots: spotsBy({
      window: 0xfee3ae,
      lamp: 0xffc77d,
      harvester: 0xffab5e,
      pool: 0xd6a267,
      fire: 0xff9a3c,
      spread: 1.05,
      core: 0.75,
      poolAlpha: 0.38,
      poolWidth: 3,
    }),
  },
  rain: {
    streak: p.streak,
    splash: p.splash,
    length: 26,
    width: 3,
    pixelsPerDrop: 3_225,
    maxDrops: 300,
    speed: 1_150,
    slant: 0.62,
    alpha: 0.4,
    splashSize: 14,
  },
  clouds: { shadow: p.clouds[0]!, size: 900, count: 6, alpha: 0.37, speed: 37 },
  snow: { flake: p.flake, density: 1.35 },
  grass: {
    tufts: p.tufts,
    flowers: p.flowers,
    size: 22,
    flowerShare: 0.1,
    perPatch: 2.8,
    max: 600,
    sway: 0.34,
    swaySpeed: 1.8,
  },
  wind: { ripple: p.ripple, width: 140, length: 900, alpha: 0.13, speed: 200 },
  critters: {
    butterfly: {
      frames: p.butterfly,
      fps: 15,
      size: 14,
      count: 3,
      speed: 34,
      tints: [0xffffff, 0xe0fff6],
    },
    firefly: { glow: p.firefly, size: 16, count: 8, colour: 0xd8ff6a },
    bird: { frames: p.bird, fps: 8, size: 32, every: 150, speed: 210 },
    leaf: { art: p.leaves, size: 13, count: 9, speed: 220 },
  },
  puddles: { art: p.puddle, shine: p.shine, ring: p.ring, size: 70, count: 14 },
  sounds: SOUNDS,
};
