import { AMBIENT_SET } from "@/game/sound/ambientSet";
import { type LightBuilding, type LightSpot, type TakeArt, type YardLookTake } from "../lookTake";

/**
 * The placeholder look: every picture drawn here on a small canvas (nothing
 * downloaded), plain shapes, so the engine can be seen working before the
 * painted takes land. The sounds are the one shipped set, `AMBIENT_SET`
 * (`game/sound/ambientSet.ts`), shared by every take.
 */

/** A canvas `size` x `size` (or `width` x `height`), drawn by `paint`; null with no canvas (tests). */
const drawn =
  (width: number, height: number, paint: (context: CanvasRenderingContext2D) => void): TakeArt =>
  () => {
    if (typeof document === "undefined") return null;
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) return null;
    paint(context);
    return canvas;
  };

/** A soft round glow, white in the middle, gone at the edge. */
const softDot = (size: number, stops: readonly [number, string][]): TakeArt =>
  drawn(size, size, (context) => {
    const half = size / 2;
    const glow = context.createRadialGradient(half, half, 0, half, half, half);
    for (const [at, colour] of stops) glow.addColorStop(at, colour);
    context.fillStyle = glow;
    context.fillRect(0, 0, size, size);
  });

const GLOW = softDot(64, [
  [0, "rgba(255,255,255,1)"],
  [0.25, "rgba(255,255,255,0.55)"],
  [1, "rgba(255,255,255,0)"],
]);

const STREAK = drawn(4, 32, (context) => {
  const fall = context.createLinearGradient(0, 0, 0, 32);
  fall.addColorStop(0, "rgba(210,225,255,0)");
  fall.addColorStop(1, "rgba(225,235,255,0.95)");
  context.fillStyle = fall;
  context.fillRect(1, 0, 2, 32);
});

const ring = (size: number, alpha: number): TakeArt =>
  drawn(size, size / 2, (context) => {
    context.strokeStyle = `rgba(235,245,255,${alpha})`;
    context.lineWidth = Math.max(1.5, size / 24);
    context.beginPath();
    context.ellipse(size / 2, size / 4, size / 2 - 2, size / 4 - 2, 0, 0, Math.PI * 2);
    context.stroke();
  });

const CLOUD = drawn(256, 160, (context) => {
  // A few overlapping soft blobs, dark, for a shadow on the ground.
  const blobs: [number, number, number][] = [
    [90, 85, 70],
    [150, 70, 80],
    [190, 95, 55],
    [120, 105, 60],
  ];
  for (const [x, y, r] of blobs) {
    const glow = context.createRadialGradient(x, y, 0, x, y, r);
    glow.addColorStop(0, "rgba(10,20,40,0.5)");
    glow.addColorStop(1, "rgba(10,20,40,0)");
    context.fillStyle = glow;
    context.fillRect(0, 0, 256, 160);
  }
});

/** A tuft: a few blades, two greens. */
const tuft = (lean: number, tall: number): TakeArt =>
  drawn(32, 32, (context) => {
    const blades = 6;
    for (let index = 0; index < blades; index++) {
      const base = 8 + index * 3.2;
      const top = base + lean + (index - blades / 2) * 1.6;
      context.strokeStyle = index % 2 ? "#4f8a2c" : "#6aa83a";
      context.lineWidth = 2;
      context.lineCap = "round";
      context.beginPath();
      context.moveTo(base, 31);
      context.quadraticCurveTo(base + (top - base) * 0.3, 31 - tall * 0.6, top, 31 - tall + (index % 3) * 3);
      context.stroke();
    }
  });

/** A flower: a stem and a round head. */
const flower = (petals: string): TakeArt =>
  drawn(32, 32, (context) => {
    context.strokeStyle = "#4f8a2c";
    context.lineWidth = 2;
    context.beginPath();
    context.moveTo(16, 31);
    context.lineTo(16, 14);
    context.stroke();
    context.fillStyle = petals;
    for (let index = 0; index < 5; index++) {
      const angle = (index / 5) * Math.PI * 2;
      context.beginPath();
      context.arc(16 + Math.cos(angle) * 4, 11 + Math.sin(angle) * 4, 3.2, 0, Math.PI * 2);
      context.fill();
    }
    context.fillStyle = "#ffe36b";
    context.beginPath();
    context.arc(16, 11, 2.4, 0, Math.PI * 2);
    context.fill();
  });

const RIPPLE = drawn(64, 256, (context) => {
  const band = context.createLinearGradient(0, 0, 64, 0);
  band.addColorStop(0, "rgba(255,255,230,0)");
  band.addColorStop(0.5, "rgba(255,255,230,0.8)");
  band.addColorStop(1, "rgba(255,255,230,0)");
  context.fillStyle = band;
  context.fillRect(0, 0, 64, 256);
  // Soft ends.
  context.globalCompositeOperation = "destination-in";
  const ends = context.createLinearGradient(0, 0, 0, 256);
  ends.addColorStop(0, "rgba(0,0,0,0)");
  ends.addColorStop(0.2, "rgba(0,0,0,1)");
  ends.addColorStop(0.8, "rgba(0,0,0,1)");
  ends.addColorStop(1, "rgba(0,0,0,0)");
  context.fillStyle = ends;
  context.fillRect(0, 0, 64, 256);
});

/** A butterfly, wings `open` (0-1); white, tinted per butterfly. */
const butterfly = (open: number): TakeArt =>
  drawn(32, 32, (context) => {
    context.fillStyle = "#ffffff";
    const wing = 3 + open * 9;
    for (const side of [-1, 1]) {
      context.beginPath();
      context.ellipse(16 + side * wing * 0.55, 13, wing * 0.55, 7, 0, 0, Math.PI * 2);
      context.fill();
      context.beginPath();
      context.ellipse(16 + side * wing * 0.45, 21, wing * 0.4, 4.5, 0, 0, Math.PI * 2);
      context.fill();
    }
    context.fillStyle = "#2a2018";
    context.fillRect(15, 9, 2, 15);
  });

const FIREFLY = softDot(32, [
  [0, "rgba(255,255,255,1)"],
  [0.15, "rgba(255,255,255,0.9)"],
  [0.45, "rgba(255,255,255,0.25)"],
  [1, "rgba(255,255,255,0)"],
]);

/** A bird seen from below, wings up (`up`) or down. */
const bird = (up: boolean): TakeArt =>
  drawn(48, 24, (context) => {
    context.strokeStyle = "#1f2430";
    context.lineWidth = 3;
    context.lineCap = "round";
    context.lineJoin = "round";
    context.beginPath();
    const wing = up ? 4 : 18;
    context.moveTo(4, wing);
    context.quadraticCurveTo(14, up ? 2 : 10, 24, 12);
    context.quadraticCurveTo(34, up ? 2 : 10, 44, wing);
    context.stroke();
  });

const leaf = (colour: string): TakeArt =>
  drawn(24, 24, (context) => {
    context.fillStyle = colour;
    context.beginPath();
    context.ellipse(12, 12, 9, 4.5, 0.6, 0, Math.PI * 2);
    context.fill();
    context.strokeStyle = "rgba(60,30,10,0.6)";
    context.lineWidth = 1;
    context.beginPath();
    context.moveTo(5, 7);
    context.lineTo(19, 17);
    context.stroke();
  });

/**
 * A snowflake: six arms, each with a pair of short branches, white over a
 * faint glow, 32 px (owner, 9 Dec 2026: Snow must read as snow in every
 * look, Light too).
 */
const FLAKE = drawn(32, 32, (context) => {
  const glow = context.createRadialGradient(16, 16, 0, 16, 16, 16);
  glow.addColorStop(0, "rgba(255,255,255,0.45)");
  glow.addColorStop(0.5, "rgba(240,248,255,0.15)");
  glow.addColorStop(1, "rgba(240,248,255,0)");
  context.fillStyle = glow;
  context.fillRect(0, 0, 32, 32);
  context.strokeStyle = "rgba(255,255,255,0.95)";
  context.lineCap = "round";
  context.lineWidth = 2.4;
  context.translate(16, 16);
  for (let arm = 0; arm < 6; arm++) {
    context.beginPath();
    context.moveTo(0, 0);
    context.lineTo(0, -12);
    context.moveTo(0, -7);
    context.lineTo(-4, -10);
    context.moveTo(0, -7);
    context.lineTo(4, -10);
    context.stroke();
    context.rotate(Math.PI / 3);
  }
});

const PUDDLE = drawn(128, 64, (context) => {
  const water = context.createRadialGradient(64, 32, 4, 64, 32, 60);
  water.addColorStop(0, "rgba(70,95,120,0.85)");
  water.addColorStop(0.75, "rgba(70,95,120,0.7)");
  water.addColorStop(1, "rgba(70,95,120,0)");
  context.fillStyle = water;
  context.beginPath();
  context.ellipse(64, 32, 62, 30, 0, 0, Math.PI * 2);
  context.fill();
});

const SHINE = drawn(128, 64, (context) => {
  const glint = context.createLinearGradient(20, 10, 100, 50);
  glint.addColorStop(0, "rgba(255,255,255,0)");
  glint.addColorStop(0.5, "rgba(220,235,255,0.6)");
  glint.addColorStop(1, "rgba(255,255,255,0)");
  context.fillStyle = glint;
  context.beginPath();
  context.ellipse(60, 28, 40, 12, -0.2, 0, Math.PI * 2);
  context.fill();
});

/** Warm window yellow, a harvester's green glow, a fire's orange. */
const WINDOW = 0xffc46b;
const HARVEST = 0x9dff7a;
const FIRE = 0xff9a3c;
const LAMP = 0xfff0c0;

/**
 * Where the placeholder puts lights: windows on the lower half of a house or
 * works, the Town Hall lit wide, a lamp on a tower's top, a glow round a
 * harvester, a flame on a torch.
 */
export const placeholderSpots = (building: LightBuilding): LightSpot[] => {
  const { box, centreX, centreY } = building;
  const midX = box.x + box.width / 2;
  // A building's size, 1 for a small tower's footprint.
  const size = Math.max(0.6, Math.min(2.2, building.footprint[0] / 70));
  switch (building.kind) {
    case "harvester":
      return [{ x: midX, y: box.y + box.height * 0.5, colour: HARVEST, scale: 0.8 * size, alpha: 0.32 }];
    case "townHall":
      return [
        { x: midX, y: box.y + box.height * 0.6, colour: WINDOW, scale: 0.7 * size, alpha: 0.55 },
        { x: centreX, y: centreY, colour: WINDOW, scale: 1.4 * size, alpha: 0.16 },
      ];
    case "house":
      return [
        { x: midX, y: box.y + box.height * 0.62, colour: WINDOW, scale: 0.45 * size, alpha: 0.6 },
        { x: centreX, y: centreY, colour: WINDOW, scale: 1.1 * size, alpha: 0.12 },
      ];
    case "tower":
      return [{ x: midX, y: box.y + box.height * 0.25, colour: LAMP, scale: 0.35, alpha: 0.7 }];
    case "torch":
      return [{ x: midX, y: box.y + box.height * 0.18, colour: FIRE, scale: 0.6, alpha: 0.85, flicker: true }];
    default:
      return [];
  }
};

export const PLACEHOLDER_TAKE: YardLookTake = {
  id: "placeholder",
  name: "Light (code-drawn placeholder)",
  grade: {
    night: 0x3c4c88,
    dusk: 0xffb88a,
    duskStrength: 0.55,
    cloudy: 0xc8ccd8,
    rain: 0xa8b0c4,
  },
  lights: { glow: GLOW, size: 90, spots: placeholderSpots },
  rain: {
    streak: STREAK,
    length: 30,
    width: 2,
    pixelsPerDrop: 4_500,
    maxDrops: 260,
    speed: 900,
    slant: 0.22,
    alpha: 0.55,
    splash: ring(32, 0.7),
    splashSize: 14,
  },
  clouds: { shadow: CLOUD, size: 900, count: 6, alpha: 0.75, speed: 26 },
  snow: { flake: FLAKE, density: 1 },
  grass: {
    tufts: [tuft(-3, 18), tuft(2, 22), tuft(5, 16)],
    flowers: [flower("#f5f5ff"), flower("#ff9ad0"), flower("#c79bff")],
    size: 24,
    flowerShare: 0.18,
    perPatch: 1.4,
    max: 900,
    sway: 0.28,
    swaySpeed: 1.3,
  },
  wind: { ripple: RIPPLE, width: 220, length: 1400, alpha: 0.11, speed: 120 },
  critters: {
    butterfly: {
      frames: [butterfly(1), butterfly(0.55), butterfly(0.1), butterfly(0.55)],
      fps: 14,
      size: 14,
      count: 7,
      speed: 26,
      tints: [0xffffff, 0xffd84a, 0xff9ad0, 0x9ad8ff],
    },
    firefly: { glow: FIREFLY, size: 16, count: 26, colour: 0xd8ff6a },
    bird: { frames: [bird(true), bird(false)], fps: 5, size: 30, every: 35, speed: 140 },
    leaf: { art: [leaf("#c98a2e"), leaf("#a5c43a"), leaf("#d4652a")], size: 14, count: 10, speed: 160 },
  },
  puddles: { art: PUDDLE, shine: SHINE, ring: ring(64, 0.6), size: 90, count: 16 },
  sounds: AMBIENT_SET,

};

