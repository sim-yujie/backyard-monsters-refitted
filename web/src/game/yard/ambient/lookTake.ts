import type { AmbientSoundSet } from "@/game/sound/ambientSet";

/**
 * # The living yard's look takes (owner grilling, 5 Dec 2026)
 *
 * ## SHIP SWITCH: on since beta 11 (owner, 9 Dec 2026)
 *
 * Players have the living yard, its "Your yard" rows in Settings and
 * Daydream. The switch is `LIVING_YARD_SHIPPED` in `ship.ts` (every entry
 * point asks `livingYardOn()`); false hides it all from a production build
 * again. The default look is `DEFAULT_TAKE_ID` in `takes/index.ts`
 * (Buttercup, take A). A development build always has it all.
 *
 * ## The player's picks (owner, 5 Dec 2026)
 *
 * Settings > Look and sound > "Your yard" (Modern look only): **Look** Light /
 * Buttercup / Bluebell / Russet (the placeholder, A, B, D; owner's names, 9 Dec 2026), **Time** Real / Dawn / Day / Dusk / Night / Fast, **Weather** Auto
 * / Clear / Sunny / Cloudy / Windy / Drizzle / Rain / Snow / Snowstorm, each
 * kept in this browser and shown at once (`yardChoice.ts`, `weather.ts`).
 *
 * The Modern main yard lives: day and night on the player's own clock, the
 * weather they pick (or Auto), grass that sways, critters, puddles and soft
 * weather sounds (`YardAmbient.ts`, `ambientSound.ts`). The ENGINE (when
 * things show, how many, how they move, Quality and reduced motion, Yard
 * view) never changes between looks; everything that is *seen or heard* comes
 * from one **look take**: a plain object of the shape {@link YardLookTake}.
 *
 * ## What a take supplies
 *
 * | Part              | Art (each a {@link TakeArt})                    | Numbers                                     |
 * | ----------------- | ----------------------------------------------- | ------------------------------------------- |
 * | `grade`           | none: colours                                   | night / dusk / cloud / rain colour grade    |
 * | `lights`          | `glow`: a soft white round glow (NOT SHOWN: building night lights are off, `BUILDING_NIGHT_LIGHTS` in `ambientRules.ts`) | `spots(building)`: where each light sits |
 * | `rain`            | `streak`: one drop streak; `splash`             | drops per screen px, speed, slant, length   |
 * | `clouds`          | `shadow`: a soft dark cloud shadow              | size, count, alpha, drift speed             |
 * | `snow`            | `flake`: one flake (null keeps today's dot)     | `density` (x today's flake count)           |
 * | `grass`           | `tufts[]`, `flowers[]`                          | size, how many per free tile, sway          |
 * | `wind`            | `ripple`: a soft light band                     | width, alpha, speed, how often              |
 * | `critters`        | butterfly `frames[]`, firefly `glow`, bird `frames[]`, leaf `art[]` | size, count, speed, fps |
 * | `puddles`         | `art` (the water), `shine`, `ring` (a ripple)   | size, count, optional water `tint`/`alpha`  |
 * | `sounds`          | an {@link AmbientSoundSet}: every take uses the one shipped set, `AMBIENT_SET` (`game/sound/ambientSet.ts`) | |
 *
 * ## Art files
 *
 * - A {@link TakeArt} is either the address of a file on the game server's
 *   art folder, written `artUrl("/assets/yard-ambient/<take id>/<file>.png")`
 *   (the file lives in `server/public/assets/yard-ambient/<take id>/`; always
 *   through `artUrl()`, so the CDN serves it: `artUrl.test.ts` fails a bare
 *   "/assets/" string), or a function that draws it on a canvas (the
 *   placeholder take, nothing downloaded).
 * - PNG or WebP with transparency, painted at **2x** the size the numbers give
 *   (the engine scales every picture to its `size`, so any resolution works;
 *   2x stays sharp at the yard's closest zoom). Keep each file small: the
 *   biggest (a cloud shadow) at most 512 px, sprites at most 128 px.
 * - Sizes are **world pixels at zoom 1** for things on the ground (tufts,
 *   puddles, clouds, lights, butterflies, fireflies) and **screen pixels** for
 *   things in the air drawn over the screen (rain, snow, leaves, birds).
 * - Lights, fireflies, ripples and shines are drawn **added** (light on top):
 *   paint them white/colour on transparent; the engine tints `glow` per spot.
 *   Cloud shadows are drawn normally: paint them dark on transparent.
 * - Sounds (owner, 5 Dec 2026: ASMR set only): one set shared by every look,
 *   `AMBIENT_SET` in `game/sound/ambientSet.ts` (beds and call sprites in
 *   `server/public/assets/sounds/ambient/shared-asmr/`, ogg + mp3, through
 *   `artUrl()`). A take could carry its own set of the same shape.
 *
 * ## Adding a take (yard-looks: takes A, B, D; C dropped by the owner 5 Dec 2026)
 *
 * 1. Copy `takes/placeholder.ts` to `takes/<id>.ts` (id `a`, `b`, ...), give it
 *    its `id` and `name`, and swap the drawn art for file paths. Anything not
 *    painted can stay as the placeholder's (spread `PLACEHOLDER_TAKE` parts).
 * 2. Add it to the list in `takes/index.ts`. Nothing else in the engine changes.
 * 3. Add it to `LOOK_CHOICES` in `yardChoice.ts` so players can pick it.
 * 4. See it in a development build with the "Look" chip on the own main yard,
 *    or `?yardlook=<id>`; force the time and weather for filming with the chip
 *    or `?yardtime=21:30` and `?yardweather=rain` (any weather in `weather.ts`,
 *    or `auto`). The address switches are ignored in a production build.
 * 5. `npm test -- ambient` checks every listed take's shape (`lookTake.test.ts`).
 */

/**
 * A picture a take supplies: the address of a file on the game server's art,
 * `artUrl("/assets/yard-ambient/<take>/<file>.png")`, or a function that draws it on a canvas (null where there is no canvas:
 * tests). See the file's top for sizes.
 */
export type TakeArt = string | (() => HTMLCanvasElement | null);

/** What a take's light rule is told about one building. */
export interface LightBuilding {
  readonly type: number;
  readonly level: number;
  /** Footprint in yard units. */
  readonly footprint: readonly [width: number, height: number];
  /** The building's picture box, world pixels. */
  readonly box: { readonly x: number; readonly y: number; readonly width: number; readonly height: number };
  /** The footprint's centre on the ground, world pixels. */
  readonly centreX: number;
  readonly centreY: number;
  /** A rough kind for the light rule ({@link lightKind}). */
  readonly kind: LightKind;
}

/**
 * Buildings sorted for the night lights: a harvester glows from inside, a
 * house or works shows lit windows, a tower a small lamp up top, a torch
 * burns, and walls, traps and most decorations stay dark.
 */
export type LightKind = "harvester" | "townHall" | "house" | "tower" | "torch" | "dark";

/** One light: where (world px), its colour, how big (x `lights.size`) and bright. */
export interface LightSpot {
  readonly x: number;
  readonly y: number;
  readonly colour: number;
  readonly scale: number;
  /** 0-1: how bright at full night. */
  readonly alpha: number;
  /** Whether it flickers (fire), else it breathes slowly. */
  readonly flicker?: boolean;
}

export interface YardLookTake {
  /** Short id for `?yardlook=` ("placeholder", "a", "b", ...). */
  readonly id: string;
  /** A name for the picker and the report. */
  readonly name: string;

  /**
   * The colour grade over the whole yard (not the HUD), as multiply colours:
   * white is "as painted". Day is white; full night is `night`; around
   * sunset and sunrise `dusk` is mixed in by `duskStrength`; cloud and rain
   * darken the day toward `cloudy` / `rain`.
   */
  readonly grade: {
    readonly night: number;
    readonly dusk: number;
    readonly duskStrength: number;
    readonly cloudy: number;
    readonly rain: number;
  };

  /** Night lights: one glow picture, placed and tinted per building by `spots`. */
  readonly lights: {
    readonly glow: TakeArt;
    /** World px across of a glow at scale 1. */
    readonly size: number;
    readonly spots: (building: LightBuilding) => readonly LightSpot[];
  };

  /** Falling rain, over the screen. */
  readonly rain: {
    readonly streak: TakeArt;
    /** Screen px long and wide of one streak. */
    readonly length: number;
    readonly width: number;
    /** Screen pixels per drop on High (Medium has half); never more than `maxDrops`. */
    readonly pixelsPerDrop: number;
    readonly maxDrops: number;
    /** Screen px a second, down. */
    readonly speed: number;
    /** Sideways drift per px fallen at full wind (0.2 = 20%). */
    readonly slant: number;
    readonly alpha: number;
    /** A splash on the ground, screen px; null for none. */
    readonly splash: TakeArt | null;
    readonly splashSize: number;
  };

  /** Cloud shadows drifting across the yard (cloudy and rain). */
  readonly clouds: {
    readonly shadow: TakeArt;
    /** World px across. */
    readonly size: number;
    /** Shadows per 2000 x 1000 world px of yard on High (Medium half; at most 16). */
    readonly count: number;
    readonly alpha: number;
    /** World px a second at full wind. */
    readonly speed: number;
  };

  /** Falling snow (the Snow weather and Christmas); `flake` null keeps today's drawn dot. */
  readonly snow: {
    readonly flake: TakeArt | null;
    /** x today's flake count (`YardSnowfall.flakeCount`). */
    readonly density: number;
  };

  /** Grass tufts and flowers on open grass (never under buildings). */
  readonly grass: {
    readonly tufts: readonly TakeArt[];
    readonly flowers: readonly TakeArt[];
    /** World px tall. */
    readonly size: number;
    /** 0-1: share of flowers among them. */
    readonly flowerShare: number;
    /** Tufts per free 40 x 40-unit patch of plot on High (Medium half), at most `max` (also before halving). */
    readonly perPatch: number;
    readonly max: number;
    /** Lean at full wind, radians of skew, and sways a second. */
    readonly sway: number;
    readonly swaySpeed: number;
  };

  /** A band of light rolling over the grass with the wind. */
  readonly wind: {
    readonly ripple: TakeArt;
    /** World px wide (across its travel) and long. */
    readonly width: number;
    readonly length: number;
    readonly alpha: number;
    /** World px a second at full wind. */
    readonly speed: number;
  };

  readonly critters: {
    /** By day, in fine weather. `frames` loop at `fps`; each one tinted from `tints`. */
    readonly butterfly: {
      readonly frames: readonly TakeArt[];
      readonly fps: number;
      readonly size: number;
      readonly count: number;
      readonly speed: number;
      readonly tints: readonly number[];
    };
    /** At night, in fine weather. */
    readonly firefly: { readonly glow: TakeArt; readonly size: number; readonly count: number; readonly colour: number };
    /** Now and then by day, across the screen. */
    readonly bird: {
      readonly frames: readonly TakeArt[];
      readonly fps: number;
      /** Screen px across. */
      readonly size: number;
      /** Seconds between birds, about. */
      readonly every: number;
      /** Screen px a second. */
      readonly speed: number;
    };
    /** Blown past in wind (cloudy, rain). Screen px. */
    readonly leaf: { readonly art: readonly TakeArt[]; readonly size: number; readonly count: number; readonly speed: number };
  };

  /** Rain puddles on open grass: fill while it rains, ripple, dry after. */
  readonly puddles: {
    readonly art: TakeArt;
    readonly shine: TakeArt;
    readonly ring: TakeArt;
    /** World px across. */
    readonly size: number;
    readonly count: number;
    /**
     * Multiplies the water's painted colours (0xRRGGBB), to tone a puddle
     * down to its grass; none (or white) keeps them as painted.
     */
    readonly tint?: number;
    /** How opaque the water is, 0-1; none is 1. */
    readonly alpha?: number;
  };

  /** The beds and calls (`game/sound/ambientSet.ts`). */
  readonly sounds: AmbientSoundSet;
}

/* ── Light kinds ─────────────────────────────────────────────────────────── */

const HARVESTERS = new Set([1, 2, 3, 4]);
const TOWN_HALLS = new Set([14, 112]);
/** Buildings with rooms: windows lit at night. */
const HOUSES = new Set([5, 6, 8, 9, 11, 12, 13, 15, 16, 19, 22, 26, 58, 65, 113, 114, 116, 119, 127, 133, 134, 138, 139, 150]);
const TOWERS = new Set([20, 21, 23, 25, 115, 118, 129, 132, 136, 137, 140, 151]);
const TORCHES = new Set([71]);

/** The light kind of a building type. */
export const lightKind = (type: number): LightKind =>
  HARVESTERS.has(type)
    ? "harvester"
    : TOWN_HALLS.has(type)
      ? "townHall"
      : HOUSES.has(type)
        ? "house"
        : TOWERS.has(type)
          ? "tower"
          : TORCHES.has(type)
            ? "torch"
            : "dark";

/** A take's shape problems, for the take test: an empty list is a good take. */
export const takeProblems = (take: YardLookTake): string[] => {
  const problems: string[] = [];
  const art = (name: string, value: unknown): void => {
    if (typeof value === "function") return;
    if (typeof value !== "string" || !/\/assets\/yard-ambient\/[a-z0-9-]+\/[\w@.-]+\.(png|webp)(\?.*)?$/.test(value)) {
      problems.push(`${name}: not a drawn picture or an artUrl of /assets/yard-ambient/<take>/<file>.png|webp`);
    }
  };
  if (!/^[a-z0-9-]+$/.test(take.id)) problems.push("id: lower-case letters, digits and dashes only");
  art("lights.glow", take.lights.glow);
  art("rain.streak", take.rain.streak);
  if (take.rain.splash !== null) art("rain.splash", take.rain.splash);
  art("clouds.shadow", take.clouds.shadow);
  if (take.snow.flake !== null) art("snow.flake", take.snow.flake);
  if (take.grass.tufts.length === 0) problems.push("grass.tufts: at least one");
  take.grass.tufts.forEach((one, index) => art(`grass.tufts[${index}]`, one));
  take.grass.flowers.forEach((one, index) => art(`grass.flowers[${index}]`, one));
  art("wind.ripple", take.wind.ripple);
  if (take.critters.butterfly.frames.length === 0) problems.push("critters.butterfly.frames: at least one");
  take.critters.butterfly.frames.forEach((one, index) => art(`critters.butterfly.frames[${index}]`, one));
  art("critters.firefly.glow", take.critters.firefly.glow);
  if (take.critters.bird.frames.length === 0) problems.push("critters.bird.frames: at least one");
  take.critters.bird.frames.forEach((one, index) => art(`critters.bird.frames[${index}]`, one));
  if (take.critters.leaf.art.length === 0) problems.push("critters.leaf.art: at least one");
  take.critters.leaf.art.forEach((one, index) => art(`critters.leaf.art[${index}]`, one));
  art("puddles.art", take.puddles.art);
  art("puddles.shine", take.puddles.shine);
  art("puddles.ring", take.puddles.ring);
  const sound = (name: string, file: { ogg: string; mp3: string }): void => {
    for (const [format, path] of [
      ["ogg", file.ogg],
      ["mp3", file.mp3],
    ] as const) {
      const shape = new RegExp(`/assets/sounds/ambient/[a-z0-9-]+/[\\w.-]+\\.${format}(\\?.*)?$`); // art path, not fetched
      if (!shape.test(path)) problems.push(`sounds.${name}.${format}: not a /assets/sounds/ambient/<set>/<file>.${format} path`);
    }
  };
  for (const [name, loop] of Object.entries(take.sounds.beds)) {
    sound(`beds.${name}`, loop);
    if (!(loop.volume >= 0 && loop.volume <= 1)) problems.push(`sounds.beds.${name}.volume: 0-1`);
  }
  for (const [name, sprite] of Object.entries(take.sounds.calls)) {
    sound(`calls.${name}`, sprite);
    if (sprite.calls.length === 0) problems.push(`sounds.calls.${name}: at least one call`);
  }
  const numbers: [string, number][] = [
    ["lights.size", take.lights.size],
    ["rain.pixelsPerDrop", take.rain.pixelsPerDrop],
    ["clouds.size", take.clouds.size],
    ["grass.size", take.grass.size],
    ["puddles.size", take.puddles.size],
  ];
  for (const [name, value] of numbers) if (!(value > 0)) problems.push(`${name}: above 0`);
  return problems;
};
