import type { YardLookTake } from "../lookTake";
import { pictures, SOUNDS, spotsBy } from "./paintedTake";

/**
 * Take D, Copper Moon. A quiet violet meadow under a copper moon (Codex sol): warm brass lights
 * with crisp cores and low wide pools against a violet night, olive and ochre
 * clusters with oat seedheads and mauve asters, copper butterflies, a small
 * brown bird, many rust and gold leaves blowing past, coarse short rain with
 * paired droplet splashes, umber puddles.
 * Numbers from sol's look spec (`art-samples/yard-looks/c0/codex.log`).
 */
const p = pictures("d");

export const TAKE_D: YardLookTake = {
  id: "d",
  name: "Russet (D: Copper Moon)",
  grade: {
    night: 0x5c5d9c,
    dusk: 0xf2a283,
    duskStrength: 1,
    cloudy: 0xcdc5d6,
    rain: 0x9c94b2,
  },
  lights: {
    glow: p.glow,
    size: 90,
    spots: spotsBy({
      window: 0xffe8ad,
      lamp: 0xff9f54,
      harvester: 0xf5d982,
      pool: 0xb96f46,
      fire: 0xff9a3c,
      spread: 1.0,
      core: 1.05,
      poolAlpha: 1.7,
      poolWidth: 3,
    }),
  },
  rain: {
    streak: p.streak,
    splash: p.splash,
    length: 15,
    width: 4,
    pixelsPerDrop: 5_880,
    maxDrops: 200,
    speed: 650,
    slant: 0.14,
    alpha: 1,
    splashSize: 14,
  },
  clouds: { shadow: p.clouds[0]!, size: 560, count: 5, alpha: 0.32, speed: 12 },
  snow: { flake: p.flake, density: 1.8 },
  grass: {
    tufts: p.tufts,
    flowers: p.flowers,
    size: 24,
    flowerShare: 0.16,
    perPatch: 1.4,
    max: 420,
    sway: 0.2,
    swaySpeed: 1.1,
  },
  wind: { ripple: p.ripple, width: 160, length: 800, alpha: 0.09, speed: 90 },
  critters: {
    butterfly: {
      frames: p.butterfly,
      fps: 12,
      size: 15,
      count: 3,
      speed: 24,
      tints: [0xffffff, 0xffe8d8],
    },
    firefly: { glow: p.firefly, size: 14, count: 7, colour: 0xffb050 },
    bird: { frames: p.bird, fps: 6, size: 28, every: 85, speed: 130 },
    leaf: { art: p.leaves, size: 13, count: 12, speed: 150 },
  },
  puddles: { art: p.puddle, shine: p.shine, ring: p.ring, size: 100, count: 6 },
  sounds: SOUNDS,
};
