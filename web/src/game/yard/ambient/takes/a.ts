import type { YardLookTake } from "../lookTake";
import { pictures, SOUNDS, spotsBy } from "./paintedTake";

/**
 * Take A, Honeyglass Hollow. A warm storybook garden (Codex sol): honeyed windows and soft light pools
 * that feather into the grass, dense plump tufts and cream daisies, rounded
 * apricot butterflies, a rust songbird, pearly rain with round splash crowns,
 * moss-edged puddles mirroring a warm sky. Night lights: SOFT BLOOM.
 * Numbers from sol's look spec (`art-samples/yard-looks/c0/codex.log`).
 */
const p = pictures("a");

export const TAKE_A: YardLookTake = {
  id: "a",
  name: "Buttercup (A: Honeyglass Hollow)",
  grade: {
    night: 0x67789f,
    dusk: 0xffb08a,
    duskStrength: 1,
    cloudy: 0xddd5c8,
    rain: 0xaea79e,
  },
  lights: {
    glow: p.glow,
    size: 100,
    spots: spotsBy({
      window: 0xffd087,
      lamp: 0xffb65d,
      harvester: 0xffcd69,
      pool: 0xe3a54d,
      fire: 0xff9a3c,
      spread: 1.3,
      core: 0.75,
      poolAlpha: 1.6,
      poolWidth: 2,
    }),
  },
  rain: {
    streak: p.streak,
    splash: p.splash,
    length: 20,
    width: 3,
    pixelsPerDrop: 3_850,
    maxDrops: 240,
    speed: 720,
    slant: 0.21,
    alpha: 1,
    splashSize: 16,
  },
  clouds: { shadow: p.clouds[0]!, size: 700, count: 5, alpha: 0.38, speed: 17 },
  snow: { flake: p.flake, density: 1.05 },
  grass: {
    tufts: p.tufts,
    flowers: p.flowers,
    size: 24,
    flowerShare: 0.22,
    perPatch: 2.2,
    max: 520,
    sway: 0.2,
    swaySpeed: 0.9,
  },
  wind: { ripple: p.ripple, width: 320, length: 1400, alpha: 0.12, speed: 80 },
  critters: {
    butterfly: {
      frames: p.butterfly,
      fps: 12,
      size: 15,
      count: 5,
      speed: 22,
      tints: [0xffffff, 0xfff0dc, 0xffe2c8],
    },
    firefly: { glow: p.firefly, size: 18, count: 12, colour: 0xffc04a },
    bird: { frames: p.bird, fps: 6, size: 28, every: 120, speed: 120 },
    leaf: { art: p.leaves, size: 13, count: 4, speed: 140 },
  },
  puddles: { art: p.puddle, shine: p.shine, ring: p.ring, size: 80, count: 8 },
  sounds: SOUNDS,
};
