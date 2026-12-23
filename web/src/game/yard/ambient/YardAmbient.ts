import { Assets, Container, Sprite, Texture } from "pixi.js";
import { artUrl } from "@/artUrl";
import type { Quality } from "@/game/quality";
import type { Season } from "@/game/season";
import { ambientScene, type AmbientScene } from "@/game/sound/ambientScene";
import { seeded } from "../YardSnowfall";
import type { Rect } from "../YardGrid";
import type { Yard } from "../yardModel";
import {
  ambientDetail,
  BUILDING_NIGHT_LIGHTS,
  countAt,
  coverAlpha,
  gradeColour,
  lifeFor,
  lightsLevel,
  stepSnowCover,
  sunLevel,
  type AmbientDetail,
  type Life,
} from "./ambientRules";
import { daylightAt, mixDaylight, type Daylight } from "./dayClock";
import { yardMinutes } from "./yardChoice";
import { yardViewActive } from "./yardView";
import { lightKind, type LightSpot, type TakeArt, type YardLookTake } from "./lookTake";
import { easeMix, snowyGround, WEATHER_MIX, weatherFor, type Weather, type WeatherChoice, type WeatherMix } from "./weather";

/**
 * The living Modern main yard, drawn (owner, 5 Dec 2026; rules in
 * `ambientRules.ts`, looks from the take, `lookTake.ts`).
 *
 * Four layers, placed by `YardRenderer`:
 * - {@link ground}: puddles, the wind's light band and grass tufts, on the
 *   ground under the buildings and monsters.
 * - {@link air}: cloud shadows, butterflies, leaves, rain and birds, over
 *   the buildings, under the yard's badges.
 * - {@link grade}: one multiply sprite over the whole yard, the colour of
 *   the hour and the weather (night blue, dusk warm, rain grey). One quad a
 *   frame: it costs about nothing, so it shows on Low too.
 * - {@link rain}: the falling rain and its splashes, over the grade, so the
 *   drops catch the light at night rather than vanish into it.
 * - {@link glow}: night lights, fireflies and Sunny's rays, added on top of
 *   the grade so they shine through the dark.
 *
 * The weathers (`weather.ts`) are the same pieces turned up or down: Drizzle
 * is fewer, finer, slower drops and smaller puddles; Windy bends the grass
 * hard and blows leaves; Sunny warms the grade and adds a soft wash and slow
 * rays of light (drawn in code); the Snowstorm is denser, wind-driven snow
 * (`YardSnowfall`), a darker, colder grade and the ground slowly turning
 * white ({@link snowCover}, the Christmas snow ground laid over by `YardRenderer`).
 *
 * Built for old phones as `YardSnowfall` is: a fixed set of plain sprites per
 * yard and screen size, made once, then only moved; screen-space pieces (rain,
 * leaves, birds) keep their screen size at any zoom; nothing is made or freed
 * per frame. Off (every layer hidden, nothing updated) unless `setActive(true)`.
 */

/** World px across a yard patch tufts and puddles are scattered over. */
const PATCH = 40;
/** World px of clear ground kept round a building's footprint. */
const TUFT_CLEARANCE = 12;
const PUDDLE_CLEARANCE = 40;
/** World area a take's cloud count is per. */
const CLOUD_AREA = 2_000 * 1_000;
const MAX_CLOUDS = 16;
/** Seconds between weather checks (the clock and the pick move slowly). */
const WEATHER_CHECK = 1;
/** Seconds the light takes to go from the day to the picked time when Daydream opens (owner, 6 Dec 2026). */
export const DAYDREAM_LIGHT_BLEND = 3;
/** Puddles fill in about this many seconds of rain, and dry in the second. */
const PUDDLE_FILL = 60;
const PUDDLE_DRY = 300;
/** Leaves laid per take leaf: a third show in an ordinary wind, all in a gale. */
const LEAF_GALE = 3;
/** Sun rays on High (Medium half). */
const SUN_RAYS = 4;
/** Sunny's added warm light at full sun, and the rays' colour. */
const SUN_WASH = { colour: 0xffd9a0, alpha: 0.08 } as const;
const SUN_RAY = { colour: 0xffe2a8, alpha: 0.42 } as const;

/** A soft ray of light, drawn once: bright down its middle and at its top, fading out at its sides and foot. */
let rayTexture: Texture | null = null;
const sunRayTexture = (): Texture => {
  if (rayTexture) return rayTexture;
  if (typeof document === "undefined") return (rayTexture = Texture.EMPTY);
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 256;
  const context = canvas.getContext("2d");
  if (!context) return (rayTexture = Texture.EMPTY);
  const across = context.createLinearGradient(0, 0, 64, 0);
  across.addColorStop(0, "rgba(255,255,255,0)");
  across.addColorStop(0.3, "rgba(255,255,255,0.75)");
  across.addColorStop(0.5, "rgba(255,255,255,1)");
  across.addColorStop(0.7, "rgba(255,255,255,0.75)");
  across.addColorStop(1, "rgba(255,255,255,0)");
  context.fillStyle = across;
  context.fillRect(0, 0, 64, 256);
  // Fade down its length.
  context.globalCompositeOperation = "destination-in";
  const down = context.createLinearGradient(0, 0, 0, 256);
  down.addColorStop(0, "rgba(0,0,0,1)");
  down.addColorStop(0.6, "rgba(0,0,0,0.6)");
  down.addColorStop(1, "rgba(0,0,0,0)");
  context.fillStyle = down;
  context.fillRect(0, 0, 64, 256);
  return (rayTexture = Texture.from(canvas));
};

export interface AmbientSituation {
  readonly choice: () => WeatherChoice;
  readonly quality: () => Quality;
  readonly reducedMotion: () => boolean;
  readonly reduceEffects: () => boolean;
  readonly groundIsSnow: () => boolean;
  readonly groundIsGrassy: () => boolean;
  readonly now?: () => number;
  /** The weather sounds' sink (`game/sound/ambientSound.ts`). */
  readonly sound?: (take: YardLookTake, scene: AmbientScene) => void;
  readonly silence?: () => void;
}

interface Tuft {
  readonly sprite: Sprite;
  readonly phase: number;
  readonly lean: number;
}

interface Puddle {
  readonly root: Container;
  readonly water: Sprite;
  readonly shine: Sprite;
  readonly rings: readonly Sprite[];
  readonly ringAt: number[];
  readonly scale: number;
  /** 0-1: the lighter the rain, the fewer puddles show (lowest ranks first). */
  readonly rank: number;
}

interface Flier {
  readonly sprite: Sprite;
  x: number;
  y: number;
  heading: number;
  phase: number;
  readonly speed: number;
  readonly turn: number;
}

interface Drop {
  readonly sprite: Sprite;
  u: number;
  v: number;
  readonly speed: number;
}

interface Leaf {
  readonly sprite: Sprite;
  u: number;
  v: number;
  spin: number;
  phase: number;
  readonly speed: number;
}

interface Light {
  readonly sprite: Sprite;
  readonly alpha: number;
  readonly flicker: boolean;
  readonly phase: number;
}

interface Cloud {
  readonly sprite: Sprite;
  x: number;
  y: number;
}

interface Bird {
  readonly sprite: Sprite;
  x: number;
  y: number;
  dir: number;
  age: number;
}

/** A take's picture as a texture: drawn now, or fetched (`Assets`, through `artUrl`). */
const textures = new Map<TakeArt, Promise<Texture>>();

const loadArt = (art: TakeArt): Promise<Texture> => {
  let made = textures.get(art);
  if (!made) {
    made =
      typeof art === "function"
        ? Promise.resolve(((canvas) => (canvas ? Texture.from(canvas) : Texture.WHITE))(art()))
        : Assets.load<Texture>(artUrl(art)).catch(() => Texture.EMPTY);
    textures.set(art, made);
  }
  return made;
};

/** Every picture a take has, ready. */
interface TakeTextures {
  readonly glow: Texture;
  readonly streak: Texture;
  readonly splash: Texture | null;
  readonly cloud: Texture;
  readonly tufts: readonly Texture[];
  readonly flowers: readonly Texture[];
  readonly ripple: Texture;
  readonly butterfly: readonly Texture[];
  readonly firefly: Texture;
  readonly bird: readonly Texture[];
  readonly leaves: readonly Texture[];
  readonly puddle: Texture;
  readonly shine: Texture;
  readonly ring: Texture;
  /** The take's painted snowflake (null: the snowfall's own drawn dot). */
  readonly flake: Texture | null;
}

const loadTake = async (take: YardLookTake): Promise<TakeTextures> => {
  const all = (list: readonly TakeArt[]): Promise<Texture[]> => Promise.all(list.map(loadArt));
  const [glow, streak, splash, cloud, tufts, flowers, ripple, butterfly, firefly, bird, leaves, puddle, shine, ring, flake] =
    await Promise.all([
      // No building lights (`ambientRules.ts`): their glow is never fetched.
      BUILDING_NIGHT_LIGHTS ? loadArt(take.lights.glow) : Promise.resolve(Texture.EMPTY),
      loadArt(take.rain.streak),
      take.rain.splash ? loadArt(take.rain.splash) : Promise.resolve(null),
      loadArt(take.clouds.shadow),
      all(take.grass.tufts),
      all(take.grass.flowers),
      loadArt(take.wind.ripple),
      all(take.critters.butterfly.frames),
      loadArt(take.critters.firefly.glow),
      all(take.critters.bird.frames),
      all(take.critters.leaf.art),
      loadArt(take.puddles.art),
      loadArt(take.puddles.shine),
      loadArt(take.puddles.ring),
      take.snow.flake ? loadArt(take.snow.flake) : Promise.resolve(null),
    ]);
  return { glow, streak, splash, cloud, tufts, flowers, ripple, butterfly, firefly, bird, leaves, puddle, shine, ring, flake };
};

/** A sprite sized so its texture is `height` px tall (or `width` across), anchored at `ax`, `ay`. */
const sized = (texture: Texture, size: number, ax = 0.5, ay = 0.5, by: "height" | "width" = "height"): Sprite => {
  const sprite = new Sprite(texture);
  sprite.anchor.set(ax, ay);
  const along = by === "height" ? texture.height : texture.width;
  sprite.scale.set(along > 0 ? size / along : 1);
  sprite.eventMode = "none";
  return sprite;
};

const layer = (): Container => {
  const container = new Container();
  container.eventMode = "none";
  container.interactiveChildren = false;
  container.visible = false;
  return container;
};

const clamp01 = (value: number): number => Math.min(1, Math.max(0, value));

/** A world rectangle by its edges: the view, with a margin. */
interface Box {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

const inBox = (box: Box, x: number, y: number): boolean => x >= box.left && x <= box.right && y >= box.top && y <= box.bottom;

/** A whole number from a patch, a layer and a salt: the same every time. */
const patchSeed = (gx: number, gy: number, layer: number, salt: number): number => {
  let t = (Math.imul(gx | 0, 0x27d4eb2d) ^ Math.imul(gy | 0, 0x165667b1) ^ Math.imul(layer + 1, 0x9e3779b9) ^ salt) >>> 0;
  t = Math.imul(t ^ (t >>> 15), 0x85ebca6b) >>> 0;
  t = Math.imul(t ^ (t >>> 13), 0xc2b2ae35) >>> 0;
  return (t ^ (t >>> 16)) >>> 0;
};

/** An open spot: where (yard units) and its own random numbers, for its look. */
export interface OpenSpot {
  readonly x: number;
  readonly y: number;
  readonly random: () => number;
}

/**
 * Spots on the plot `clearance` yard units clear of every footprint: about
 * `share` per 40 x 40 patch (more than 1 is more than one a patch). Each
 * patch decides from its own place, not from a shuffle, so a new or moved
 * building only takes away the spots it now covers: the rest of the grass
 * stays as it was after every save.
 */
export const openSpots = (yard: Yard, clearance: number, share: number, salt: number): OpenSpot[] => {
  const { yardWidth, yardHeight } = yard.bounds;
  const boxes = yard.buildings.map((one) => ({
    left: one.x - clearance,
    top: one.y - clearance,
    right: one.x + one.footprint[0] + clearance,
    bottom: one.y + one.footprint[1] + clearance,
  }));
  const spots: OpenSpot[] = [];
  const layers = Math.ceil(Math.max(0, share));
  for (let gx = -yardWidth / 2; gx < yardWidth / 2; gx += PATCH) {
    for (let gy = -yardHeight / 2; gy < yardHeight / 2; gy += PATCH) {
      for (let layer = 0; layer < layers; layer++) {
        const random = seeded(patchSeed(gx, gy, layer, salt));
        if (random() >= share - layer) continue;
        const x = gx + random() * PATCH;
        const y = gy + random() * PATCH;
        if (boxes.some((box) => x >= box.left && x <= box.right && y >= box.top && y <= box.bottom)) continue;
        spots.push({ x, y, random });
      }
    }
  }
  return spots;
};

/** How many 40 x 40 patches the plot has. */
const patchCount = (yard: Yard): number => Math.max(1, (yard.bounds.yardWidth * yard.bounds.yardHeight) / (PATCH * PATCH));

export class YardAmbient {
  readonly ground = layer();
  readonly air = layer();
  readonly grade = layer();
  readonly rain = layer();
  readonly glow = layer();

  private take: YardLookTake;
  private readonly situation: AmbientSituation;
  private art: TakeTextures | null = null;
  private loading: Promise<void> | null = null;
  private active = false;
  private yard: Yard | null = null;
  private season: Season = "normal";
  private frost = false;
  /** Frostmaw's storm: a Snowstorm whatever the pick (`YardRenderer.setFrostStorm`). */
  private frostStorm = false;
  private detail: AmbientDetail = "full";
  /** What the yard is laid out for: the yard, the detail and the screen. */
  private laidFor = "";
  /** What of the yard the pieces on the ground depend on: its size and its buildings ({@link setYard}). */
  private yardKey = "";
  /** What the clouds, butterflies and fireflies were made for; the same means they fly on over a new layout. */
  private skyFor = "";
  private screenFor = "";

  private readonly tint: Sprite;
  /** Sunny's warm added light over the whole yard. */
  private readonly sunWash: Sprite;
  private rays: { sprite: Sprite; u: number; phase: number }[] = [];
  private tufts: Tuft[] = [];
  private puddles: Puddle[] = [];
  private ripples: Sprite[] = [];
  private clouds: Cloud[] = [];
  private butterflies: Flier[] = [];
  private fireflies: Flier[] = [];
  private drops: Drop[] = [];
  private splashes: { sprite: Sprite; u: number; v: number; age: number }[] = [];
  private leaves: Leaf[] = [];
  private lights: Light[] = [];
  private bird: Bird | null = null;
  private birdWait = 8;

  private clock = 0;
  private sinceWeather = WEATHER_CHECK;
  private weather: Weather = "clear";
  private mix: WeatherMix = WEATHER_MIX.clear;
  private light: Daylight = { night: 0, warmth: 0 };
  /** Whether Daydream was open last frame: normal play shows the day, Daydream the Time pick (`yardChoice.ts`). */
  private daydream = false;
  /** The light as it was when Daydream opened or closed, and the seconds left to ease from it. */
  private lightBlend: { from: Daylight; left: number } | null = null;
  private life: Life = { tufts: 0, butterflies: 0, fireflies: 0, birds: 0, leaves: 0, puddles: false, ripple: 0 };
  private wet = 0;
  /** How far a Snowstorm has whitened the ground, 0-1 ({@link snowCover}). */
  private cover = 0;
  /** The cover starts as the weather has it when the yard opens, rather than whitening from nothing. */
  private primeCover = true;
  /** The grass's sway, run on by the wind (a phase, so a gust speeds it without a jump). */
  private swayPhase = 0;
  private random = seeded(20261205);
  private first = true;
  /** The puddles start full in rain, dry otherwise, rather than filling from nothing. */
  private primeWet = true;

  constructor(take: YardLookTake, situation: AmbientSituation) {
    this.take = take;
    this.situation = situation;
    this.tint = new Sprite(Texture.WHITE);
    this.tint.blendMode = "multiply";
    this.tint.eventMode = "none";
    this.sunWash = new Sprite(Texture.WHITE);
    this.sunWash.blendMode = "add";
    this.sunWash.tint = SUN_WASH.colour;
    this.sunWash.eventMode = "none";
    this.sunWash.visible = false;
    this.grade.addChild(this.tint, this.sunWash);
  }

  /** The weather on show (after Christmas, frost and the pick). */
  get weatherNow(): Weather {
    return this.weather;
  }

  /** How much of each weather part shows now, eased. */
  get mixNow(): WeatherMix {
    return this.mix;
  }

  get daylight(): Daylight {
    return this.light;
  }

  get isActive(): boolean {
    return this.active;
  }

  /** How many sprites each piece has now, for the Quality tests and the frame-time notes. */
  get counts(): Readonly<Record<string, number>> {
    return {
      tufts: this.tufts.length,
      puddles: this.puddles.length,
      clouds: this.clouds.length,
      butterflies: this.butterflies.length,
      fireflies: this.fireflies.length,
      drops: this.drops.length,
      leaves: this.leaves.length,
      lights: this.lights.length,
      rays: this.rays.length,
    };
  }

  /**
   * Whether falling snow shows (the yard's `YardSnowfall`), and how strongly
   * (0-1): the weather's snow, eased.
   */
  get snow(): number {
    return this.active ? this.mix.snow : 0;
  }

  /**
   * How the weather's plain Snow looks (`YardSnowfall.setFlakes`): the take's
   * painted flake once its art has arrived (null: the drawn dot), x how many
   * flakes (`snow.density`), and a key that changes when either does.
   */
  get snowLook(): { readonly flake: Texture | null; readonly density: number; readonly key: string } {
    const flake = this.art?.flake ?? null;
    return { flake, density: this.take.snow.density, key: `${this.take.id}:${flake ? "painted" : "dot"}` };
  }

  /** How much of a Snowstorm blows (0-1), for `YardSnowfall`'s heavier, wind-driven fall. */
  get storm(): number {
    return this.active ? this.mix.storm : 0;
  }

  /**
   * How white a Snowstorm has made the ground, 0-1 (eased for the eye): the
   * Christmas snow ground faded in over the yard's own by `YardRenderer`.
   * Over about a minute in, a minute out (`ambientRules.ts` `stepSnowCover`).
   */
  get snowCover(): number {
    return this.active ? coverAlpha(this.cover) : 0;
  }

  /** The living yard on (the player's own Modern main yard on show) or off. */
  setActive(on: boolean): void {
    if (on === this.active) return;
    this.active = on;
    for (const container of [this.ground, this.air, this.grade, this.rain, this.glow]) container.visible = on;
    if (!on) {
      this.situation.silence?.();
      return;
    }
    this.first = true;
    this.primeWet = true;
    this.primeCover = true;
    this.sinceWeather = WEATHER_CHECK;
    this.loadArt();
  }

  /** The take on show (the take id, for the dev picker and the checks). */
  get takeId(): string {
    return this.take.id;
  }

  /**
   * Shows another look take (the player's Look pick, in Settings or on the dev chip):
   * everything laid again with its art once it has arrived; the grade
   * changes at once.
   */
  setTake(take: YardLookTake): void {
    if (take === this.take) return;
    this.take = take;
    this.art = null;
    this.loading = null;
    this.clearAll();
    this.laidFor = "";
    this.showPick();
    if (this.active) this.loadArt();
  }

  /** The time and weather show as they are now on the next frame, without easing (a dev pick changed). */
  snap(): void {
    this.first = true;
    this.primeWet = true;
    this.sinceWeather = WEATHER_CHECK;
  }

  private loadArt(): void {
    const take = this.take;
    this.loading ??= loadTake(take).then((art) => {
      // Another take was picked while this one loaded.
      if (this.take !== take) return;
      this.art = art;
      this.laidFor = "";
      this.screenFor = "";
    });
  }

  setSeason(season: Season): void {
    if (season === this.season) return;
    this.season = season;
    this.laidFor = "";
    this.sinceWeather = WEATHER_CHECK;
  }

  setFrost(on: boolean): void {
    if (on === this.frost) return;
    this.frost = on;
    this.laidFor = "";
    this.sinceWeather = WEATHER_CHECK;
  }

  /** Frostmaw's storm on or off: the weather turns to a Snowstorm at once, whatever the pick. */
  setStorm(on: boolean): void {
    if (on === this.frostStorm) return;
    this.frostStorm = on;
    this.laidFor = "";
    this.sinceWeather = WEATHER_CHECK;
  }

  /**
   * The yard on show changed (every save shows it again): the tufts, puddles
   * and lights are laid again only if a building came, went, moved or changed
   * level. A picked mushroom or present leaves everything as it is.
   */
  setYard(yard: Yard | null): void {
    this.yard = yard;
    this.yardKey = yard
      ? `${yard.bounds.width}x${yard.bounds.height}:${yard.buildings.map((one) => `${one.type},${one.x},${one.y},${one.level}`).join(";")}`
      : "";
  }

  /**
   * The player picked a Weather or a Look (Settings): the yard shows it on the
   * next frame, as a page load would, everything laid again and the weather,
   * the puddles and a Snowstorm's lying snow as they are, not eased in. The
   * ease ({@link WEATHER_EASE_SECONDS}) is for Auto's own drift: on a pick it
   * took half a minute to arrive, so the change looked like it waited for a
   * reload (owner, 9 Dec 2026).
   */
  showPick(): void {
    this.refresh();
    this.snap();
    this.primeCover = true;
  }

  /** Lays everything out again on the next frame (Quality, ground or weather pick changed). */
  refresh(): void {
    this.laidFor = "";
    this.screenFor = "";
    this.sinceWeather = WEATHER_CHECK;
  }

  /**
   * One frame: `visible` is the world rectangle on screen, `screenWidth` and
   * `screenHeight` its size in screen px.
   */
  update(visible: Rect, screenWidth: number, screenHeight: number, deltaSeconds: number): void {
    if (!this.active) return;
    const step = Math.min(Math.max(deltaSeconds, 0), 0.1);
    this.clock += step;
    this.checkWeather(step);
    // The grade shows at once, before any picture has arrived.
    this.drawGrade(visible);
    const art = this.art;
    const yard = this.yard;
    if (!art || !yard || visible.width <= 0 || screenWidth <= 0 || screenHeight <= 0) return;

    const detail = ambientDetail(this.situation.quality(), this.situation.reducedMotion(), this.situation.reduceEffects());
    const snowy = this.groundSnowed();
    const layoutKey = `${this.yardKey}:${detail}:${snowy}:${this.situation.groundIsGrassy()}`;
    if (layoutKey !== this.laidFor) {
      const skyKey = `${yard.bounds.width}x${yard.bounds.height}:${detail}`;
      // "" is a new look, take or ground: everything goes. Else a building changed, and the sky flies on.
      const keepSky = this.laidFor !== "" && this.skyFor === skyKey;
      this.laidFor = layoutKey;
      this.skyFor = skyKey;
      this.detail = detail;
      if (keepSky) this.clearGround();
      else this.clearAll();
      this.layYard(art, yard, !keepSky);
    }
    const screenKey = `${Math.round(screenWidth)}x${Math.round(screenHeight)}:${detail}`;
    if (screenKey !== this.screenFor) {
      this.screenFor = screenKey;
      this.layScreen(art, screenWidth, screenHeight);
    }

    const worldPerPixel = visible.width / screenWidth;
    // Pieces off the screen are not drawn (Pixi draws every visible sprite, on screen or not).
    const margin = Math.max(visible.width, visible.height) * 0.08 + this.take.lights.size * 2;
    const view = { left: visible.x - margin, top: visible.y - margin, right: visible.x + visible.width + margin, bottom: visible.y + visible.height + margin };
    this.drawLights(view);
    // What grows on the grass goes under a Snowstorm's snow.
    this.ground.alpha = 1 - coverAlpha(this.cover);
    if (detail === "still") return;
    this.drawRays(visible, step);
    this.drawTufts(view, step);
    this.drawRipples(visible, step);
    this.drawPuddles(step, view);
    this.drawClouds(yard, step);
    this.drawFliers(this.butterflies, this.life.butterflies, visible, step, worldPerPixel, false);
    this.drawFliers(this.fireflies, this.life.fireflies, visible, step, worldPerPixel, true);
    this.drawRain(visible, screenWidth, screenHeight, step, worldPerPixel);
    this.drawLeaves(visible, screenWidth, screenHeight, step, worldPerPixel);
    this.drawBird(art, visible, screenWidth, screenHeight, step, worldPerPixel);
  }

  destroy(): void {
    this.situation.silence?.();
    this.clearAll();
    for (const container of [this.ground, this.air, this.grade, this.rain, this.glow]) container.destroy({ children: true });
  }

  /* ── Weather and light ─────────────────────────────────────────────── */

  private snowyGround(): boolean {
    return snowyGround(this.season === "christmas", this.frost, this.situation.groundIsSnow());
  }

  /** Snowy ground, or a Snowstorm's snow lying full: nothing is laid on the grass. */
  private groundSnowed(): boolean {
    return this.snowyGround() || this.cover >= 1;
  }

  private checkWeather(step: number): void {
    this.sinceWeather += step;
    const now = this.situation.now?.() ?? Date.now();
    // The light every frame (a sum or two), so a Fast clock moves smoothly rather than in steps.
    // Normal play shows the day; Daydream the Time pick (`yardMinutes`), eased in when it opens.
    const daydream = yardViewActive();
    if (daydream !== this.daydream) {
      this.daydream = daydream;
      this.lightBlend = this.first ? null : { from: this.light, left: DAYDREAM_LIGHT_BLEND };
    }
    const light = daylightAt(yardMinutes(now));
    const blend = this.lightBlend;
    if (blend && !this.first) {
      blend.left -= step;
      this.light = mixDaylight(blend.from, light, 1 - Math.max(0, blend.left) / DAYDREAM_LIGHT_BLEND);
      if (blend.left <= 0) this.lightBlend = null;
    } else {
      this.lightBlend = null;
      this.light = light;
    }
    if (this.sinceWeather >= WEATHER_CHECK) {
      this.sinceWeather = 0;
      this.weather = weatherFor({
        choice: this.situation.choice(),
        now: new Date(now),
        christmas: this.season === "christmas",
        frost: this.frost,
        storm: this.frostStorm,
      });
    }
    const target = WEATHER_MIX[this.weather];
    // The first frame shows the weather as it is, not easing in from clear.
    this.mix = this.first ? target : easeMix(this.mix, target, step);
    this.first = false;
    const storming = this.weather === "snowstorm";
    this.cover = this.primeCover ? (storming ? 1 : 0) : stepSnowCover(this.cover, storming, step);
    this.primeCover = false;
    this.life = lifeFor(this.light, this.mix, this.snowyGround(), this.situation.groundIsGrassy(), this.cover);
    // The sounds follow the same eased mix and light (`ambientScene`): beds glide, birds fade through dusk.
    const scene = ambientScene({ light: this.light, mix: this.mix, month: new Date(now).getMonth(), snowyGround: this.snowyGround() });
    this.situation.sound?.(this.take, scene);
  }

  private drawGrade(visible: Rect): void {
    const colour = gradeColour(this.take.grade, this.light, this.mix);
    this.tint.visible = colour !== 0xffffff;
    this.tint.tint = colour;
    // A little over the edges, so a zoom or pan between frames never shows a seam.
    const padX = visible.width * 0.1;
    const padY = visible.height * 0.1;
    this.tint.position.set(visible.x - padX, visible.y - padY);
    this.tint.width = visible.width + padX * 2;
    this.tint.height = visible.height + padY * 2;
    // Sunny: a warm added light, as cheap as the grade, so on Low too.
    const sun = sunLevel(this.light, this.mix);
    this.sunWash.visible = sun > 0.01;
    if (!this.sunWash.visible) return;
    this.sunWash.alpha = SUN_WASH.alpha * sun;
    this.sunWash.position.copyFrom(this.tint.position);
    this.sunWash.width = this.tint.width;
    this.sunWash.height = this.tint.height;
  }

  /* ── Laying out ────────────────────────────────────────────────────── */

  private clearAll(): void {
    for (const container of [this.ground, this.air, this.rain, this.glow]) {
      for (const child of container.removeChildren()) child.destroy({ children: true });
    }
    this.tufts = [];
    this.puddles = [];
    this.ripples = [];
    this.clouds = [];
    this.butterflies = [];
    this.fireflies = [];
    this.lights = [];
    this.drops = [];
    this.splashes = [];
    this.leaves = [];
    this.rays = [];
    this.bird = null;
    this.screenFor = "";
  }

  /** Takes away what lies on the ground and the buildings' lights; the clouds, the bugs and the rain stay. */
  private clearGround(): void {
    for (const child of this.ground.removeChildren()) child.destroy({ children: true });
    for (const light of this.lights) light.sprite.destroy();
    this.tufts = [];
    this.puddles = [];
    this.ripples = [];
    this.lights = [];
  }

  /** The world-space pieces: tufts, puddles, the ripple, lights and, with `sky`, clouds, butterflies, fireflies. */
  private layYard(art: TakeTextures, yard: Yard, sky: boolean): void {
    const take = this.take;
    const detail = this.detail;
    const { bounds } = yard;
    const toWorld = (x: number, y: number): { x: number; y: number } => ({
      x: x - y + bounds.originX,
      y: (x + y) * 0.5 + bounds.originY,
    });

    if (detail !== "still") {
      const snowy = this.groundSnowed();
      // Puddles first, under the tufts.
      if (!snowy) {
        const share = (detail === "half" ? 0.5 : 1) * (take.puddles.count / patchCount(yard));
        for (const spot of openSpots(yard, PUDDLE_CLEARANCE, share, 0x70dd1e)) {
          const at = toWorld(spot.x, spot.y);
          const root = new Container();
          root.position.set(at.x, at.y);
          const scale = 0.7 + spot.random() * 0.6;
          const water = sized(art.puddle, take.puddles.size * scale, 0.5, 0.5, "width");
          // A look may tone its water down to its grass (Bluebell, owner 9 Dec 2026).
          water.tint = take.puddles.tint ?? 0xffffff;
          water.alpha = take.puddles.alpha ?? 1;
          const shine = sized(art.shine, take.puddles.size * scale, 0.5, 0.5, "width");
          shine.blendMode = "add";
          const rings = [0, 1].map(() => {
            const ring = sized(art.ring, take.puddles.size * scale * 0.5, 0.5, 0.5, "width");
            ring.blendMode = "add";
            ring.position.set((spot.random() - 0.5) * take.puddles.size * scale * 0.4, (spot.random() - 0.5) * take.puddles.size * scale * 0.15);
            return ring;
          });
          root.addChild(water, shine, ...rings);
          root.alpha = 0;
          this.ground.addChild(root);
          this.puddles.push({ root, water, shine, rings, ringAt: [spot.random(), spot.random() + 0.5], scale, rank: spot.random() });
        }
      }
      // The wind's band of light, two of them a way apart.
      if (!snowy && this.situation.groundIsGrassy()) {
        for (let index = 0; index < 2; index++) {
          const band = sized(art.ripple, take.wind.length, 0.5, 0.5);
          band.width = take.wind.width;
          band.height = take.wind.length;
          band.rotation = -1.05;
          band.blendMode = "add";
          band.position.set(bounds.width * (index === 0 ? 0.2 : 0.7), bounds.height * 0.5);
          this.ground.addChild(band);
          this.ripples.push(band);
        }
      }
      // Tufts and flowers on open grass.
      if (!snowy && this.situation.groundIsGrassy() && art.tufts.length > 0) {
        const share = (detail === "half" ? 0.5 : 1) * Math.min(take.grass.perPatch, take.grass.max / patchCount(yard));
        // Back to front, so a nearer tuft overlaps a farther one.
        const placed = openSpots(yard, TUFT_CLEARANCE, share, 0x67a55)
          .map((spot) => ({ ...toWorld(spot.x, spot.y), random: spot.random }))
          .sort((a, b) => a.y - b.y);
        for (const at of placed) {
          const flower = art.flowers.length > 0 && at.random() < take.grass.flowerShare;
          const list = flower ? art.flowers : art.tufts;
          const texture = list[Math.floor(at.random() * list.length)]!;
          const sprite = sized(texture, take.grass.size * (0.75 + at.random() * 0.5), 0.5, 1);
          if (at.random() < 0.5) sprite.scale.x *= -1;
          sprite.position.set(at.x, at.y);
          this.ground.addChild(sprite);
          this.tufts.push({ sprite, phase: at.x * 0.006 + at.y * 0.011, lean: 0.7 + at.random() * 0.6 });
        }
      }
    }
    if (detail !== "still" && sky) {
      // Cloud shadows, over the whole yard.
      const clouds = Math.min(MAX_CLOUDS, countAt((take.clouds.count * bounds.width * bounds.height) / CLOUD_AREA, detail));
      for (let index = 0; index < clouds; index++) {
        const sprite = sized(art.cloud, take.clouds.size * (0.7 + this.random() * 0.6), 0.5, 0.5, "width");
        sprite.alpha = 0;
        this.air.addChild(sprite);
        this.clouds.push({ sprite, x: this.random() * bounds.width, y: this.random() * bounds.height });
      }
      // Butterflies and fireflies wander near the view.
      const bug = take.critters.butterfly;
      for (let index = 0; index < countAt(bug.count, detail); index++) {
        const sprite = sized(art.butterfly[0]!, bug.size);
        sprite.tint = bug.tints[index % Math.max(1, bug.tints.length)] ?? 0xffffff;
        sprite.visible = false;
        this.air.addChild(sprite);
        this.butterflies.push(this.newFlier(sprite, bug.speed, 2.2));
      }
      const fly = take.critters.firefly;
      for (let index = 0; index < countAt(fly.count, detail); index++) {
        const sprite = sized(art.firefly, fly.size);
        sprite.tint = fly.colour;
        sprite.blendMode = "add";
        sprite.visible = false;
        this.glow.addChild(sprite);
        this.fireflies.push(this.newFlier(sprite, 9 + this.random() * 8, 1.2));
      }
    }

    // Night lights, on every detail: none while the owner has them off (`BUILDING_NIGHT_LIGHTS`).
    for (const building of BUILDING_NIGHT_LIGHTS ? yard.buildings : []) {
      const kind = lightKind(building.type);
      if (kind === "dark") continue;
      const spots: readonly LightSpot[] = take.lights.spots({
        type: building.type,
        level: building.level,
        footprint: building.footprint,
        box: building.box,
        centreX: building.centreX,
        centreY: building.centreY,
        kind,
      });
      for (const spot of spots) {
        const sprite = sized(art.glow, take.lights.size * spot.scale, 0.5, 0.5, "width");
        sprite.tint = spot.colour;
        sprite.blendMode = "add";
        sprite.position.set(spot.x, spot.y);
        sprite.alpha = 0;
        this.glow.addChild(sprite);
        this.lights.push({ sprite, alpha: spot.alpha, flicker: spot.flicker === true, phase: this.random() * 10 });
      }
    }
  }

  private newFlier(sprite: Sprite, speed: number, turn: number): Flier {
    return { sprite, x: Number.NaN, y: Number.NaN, heading: this.random() * Math.PI * 2, phase: this.random() * 10, speed: speed * (0.7 + this.random() * 0.6), turn };
  }

  /** The screen-space pieces: rain, splashes, leaves; counted for the screen's size. */
  private layScreen(art: TakeTextures, width: number, height: number): void {
    for (const drop of this.drops) drop.sprite.destroy();
    for (const splash of this.splashes) splash.sprite.destroy();
    for (const leaf of this.leaves) leaf.sprite.destroy();
    for (const ray of this.rays) ray.sprite.destroy();
    this.drops = [];
    this.splashes = [];
    this.leaves = [];
    this.rays = [];
    if (this.detail === "still") return;
    for (let index = 0; index < countAt(SUN_RAYS, this.detail); index++) {
      const sprite = new Sprite(sunRayTexture());
      sprite.anchor.set(0.5, 0);
      sprite.blendMode = "add";
      sprite.tint = SUN_RAY.colour;
      sprite.eventMode = "none";
      sprite.visible = false;
      this.glow.addChild(sprite);
      this.rays.push({ sprite, u: (index + 0.3 + this.random() * 0.4) / countAt(SUN_RAYS, this.detail), phase: this.random() * 10 });
    }
    const rain = this.take.rain;
    const drops = countAt(Math.round(Math.min(rain.maxDrops, (width * height) / rain.pixelsPerDrop)), this.detail);
    for (let index = 0; index < drops; index++) {
      const sprite = sized(art.streak, rain.length);
      sprite.alpha = rain.alpha * (0.6 + this.random() * 0.4);
      sprite.visible = false;
      this.rain.addChild(sprite);
      this.drops.push({ sprite, u: this.random(), v: this.random(), speed: rain.speed * (0.8 + this.random() * 0.4) });
    }
    if (art.splash) {
      for (let index = 0; index < Math.round(drops / 10); index++) {
        const sprite = sized(art.splash, rain.splashSize, 0.5, 0.5, "width");
        sprite.visible = false;
        this.rain.addChild(sprite);
        this.splashes.push({ sprite, u: this.random(), v: this.random(), age: this.random() });
      }
    }
    const leaf = this.take.critters.leaf;
    for (let index = 0; index < countAt(leaf.count * LEAF_GALE, this.detail); index++) {
      const texture = art.leaves[index % Math.max(1, art.leaves.length)];
      if (!texture) break;
      const sprite = sized(texture, leaf.size);
      sprite.visible = false;
      this.air.addChild(sprite);
      this.leaves.push({ sprite, u: this.random(), v: this.random(), spin: this.random() * 6, phase: this.random() * 6, speed: leaf.speed * (0.7 + this.random() * 0.6) });
    }
  }

  /* ── Per frame ─────────────────────────────────────────────────────── */

  private drawLights(view: Box): void {
    const level = lightsLevel(this.light, this.mix);
    const still = this.detail === "still";
    for (const light of this.lights) {
      light.sprite.visible = level > 0.001 && inBox(view, light.sprite.x, light.sprite.y);
      if (!light.sprite.visible) continue;
      let alpha = light.alpha * level;
      if (!still) {
        const t = this.clock + light.phase;
        alpha *= light.flicker ? 0.78 + 0.12 * Math.sin(t * 13) + 0.1 * Math.sin(t * 7.3) : 0.92 + 0.08 * Math.sin(t * 0.9);
      }
      light.sprite.alpha = alpha;
    }
  }

  /** Sunny's rays: long soft slanting beams over the yard, breathing and drifting slowly. Screen-sized at any zoom. */
  private drawRays(visible: Rect, step: number): void {
    const sun = sunLevel(this.light, this.mix);
    for (const ray of this.rays) {
      ray.sprite.visible = sun > 0.02;
      if (!ray.sprite.visible) continue;
      ray.phase += step;
      ray.u = (ray.u + step * 0.004) % 1.2;
      const across = visible.x + (ray.u - 0.1) * visible.width;
      ray.sprite.position.set(across, visible.y - visible.height * 0.15);
      ray.sprite.rotation = 0.42;
      ray.sprite.width = visible.width * 0.2;
      ray.sprite.height = visible.height * 1.45;
      ray.sprite.alpha = SUN_RAY.alpha * sun * (0.7 + 0.3 * Math.sin(ray.phase * 0.35));
    }
  }

  private drawTufts(view: Box, step: number): void {
    const grass = this.take.grass;
    const wind = this.mix.wind;
    // A gale bends the grass further and waves it quicker.
    this.swayPhase += step * grass.swaySpeed * (1 + this.mix.gust * 0.8);
    const bend = 1 + this.mix.gust * 1.3;
    const t = this.swayPhase;
    for (const tuft of this.tufts) {
      tuft.sprite.visible = inBox(view, tuft.sprite.x, tuft.sprite.y);
      if (!tuft.sprite.visible) continue;
      // A slow lean with the wind, and a quicker wave rolling over the yard.
      const wave = Math.sin(t * 2 + tuft.phase) * 0.6 + Math.sin(t * 3.7 + tuft.phase * 1.7) * 0.25;
      tuft.sprite.skew.x = -grass.sway * tuft.lean * bend * (wind * 0.55 + wind * wave * 0.6);
    }
  }

  private drawRipples(visible: Rect, step: number): void {
    const strength = this.life.ripple;
    const wind = this.take.wind;
    for (const band of this.ripples) {
      band.visible = strength > 0.02;
      if (!band.visible) continue;
      band.alpha = Math.min(1, wind.alpha * strength);
      const pace = 0.4 + this.mix.wind + this.mix.gust * 0.8;
      band.x += wind.speed * pace * step;
      band.y += wind.speed * 0.3 * pace * step;
      // Past the view's right or bottom: back in on the left, somewhere new.
      if (band.x - wind.length * 0.4 > visible.x + visible.width || band.y - wind.length * 0.4 > visible.y + visible.height) {
        band.x = visible.x - wind.length * 0.4;
        band.y = visible.y + this.random() * visible.height;
      } else if (band.x < visible.x - wind.length * 1.5) {
        band.x = visible.x - wind.length * 0.4;
      }
    }
  }

  private drawPuddles(step: number, view: Box): void {
    // Rain fills them; Drizzle only part way (fewer, smaller puddles).
    const target = this.mix.rain > 0.2 ? clamp01(this.mix.rain * 1.2) : 0;
    this.wet = this.primeWet
      ? target
      : this.wet < target
        ? Math.min(target, this.wet + step / PUDDLE_FILL)
        : Math.max(target, this.wet - step / PUDDLE_DRY);
    this.primeWet = false;
    const show = this.life.puddles ? this.wet : 0;
    const share = 0.3 + 0.7 * show;
    for (const puddle of this.puddles) {
      puddle.root.visible = show > 0.01 && puddle.rank < share && inBox(view, puddle.root.x, puddle.root.y);
      if (!puddle.root.visible) continue;
      puddle.root.alpha = Math.min(1, show * 2);
      // Grows as it fills, shrinks as it dries.
      const grow = 0.55 + 0.45 * show;
      puddle.root.scale.set(grow);
      puddle.shine.alpha = 0.6 * (1 - this.light.night * 0.5) * (1 - this.mix.cloud * 0.4);
      for (let index = 0; index < puddle.rings.length; index++) {
        const ring = puddle.rings[index]!;
        ring.visible = this.mix.rain > 0.1;
        if (!ring.visible) continue;
        const at = (puddle.ringAt[index]! + step / 1.1) % 1;
        puddle.ringAt[index] = at;
        ring.scale.set(((this.take.puddles.size * puddle.scale * 0.5) / Math.max(1, ring.texture.width)) * (0.2 + at * 0.9));
        ring.alpha = (1 - at) * this.mix.rain;
      }
    }
  }

  private drawClouds(yard: Yard, step: number): void {
    const cloud = this.take.clouds;
    // The shadows, not the overcast: a Snowstorm is all cloud and casts none.
    const strength = this.mix.shade;
    const { width, height } = yard.bounds;
    for (const one of this.clouds) {
      one.sprite.visible = strength > 0.02;
      if (!one.sprite.visible) continue;
      const pace = 0.3 + this.mix.wind + this.mix.gust;
      one.x += cloud.speed * pace * step;
      one.y += cloud.speed * 0.35 * pace * step;
      const span = cloud.size;
      if (one.x > width + span) one.x -= width + span * 2;
      if (one.y > height + span) one.y -= height + span * 2;
      one.sprite.position.set(one.x, one.y);
      one.sprite.alpha = cloud.alpha * strength * (1 - this.light.night * 0.7);
    }
  }

  private drawFliers(fliers: Flier[], presence: number, visible: Rect, step: number, worldPerPixel: number, firefly: boolean): void {
    const bug = this.take.critters.butterfly;
    const margin = visible.width * 0.08;
    for (const flier of fliers) {
      const sprite = flier.sprite;
      sprite.visible = presence > 0.02;
      if (!sprite.visible) continue;
      const outside =
        !Number.isFinite(flier.x) ||
        flier.x < visible.x - margin ||
        flier.x > visible.x + visible.width + margin ||
        flier.y < visible.y - margin ||
        flier.y > visible.y + visible.height + margin;
      if (outside) {
        flier.x = visible.x + this.random() * visible.width;
        flier.y = visible.y + this.random() * visible.height;
      }
      flier.phase += step;
      flier.heading += (Math.sin(flier.phase * flier.turn) + (this.random() - 0.5)) * step * flier.turn;
      // Speeds are screen-ish px a second, so a critter looks the same pace at any zoom; it keeps its world size.
      const pace = flier.speed * Math.min(2, Math.max(0.5, worldPerPixel));
      flier.x += Math.cos(flier.heading) * pace * step;
      flier.y += Math.sin(flier.heading) * pace * 0.6 * step;
      if (firefly) {
        sprite.position.set(flier.x, flier.y + Math.sin(flier.phase * 1.3) * 6);
        sprite.alpha = presence * clamp01(0.35 + 0.65 * Math.sin(flier.phase * 2.1 + flier.speed));
      } else {
        const frames = this.art?.butterfly ?? [];
        if (frames.length > 0) sprite.texture = frames[Math.floor(flier.phase * bug.fps) % frames.length]!;
        sprite.position.set(flier.x, flier.y + Math.sin(flier.phase * 4) * 5);
        sprite.alpha = presence;
        sprite.scale.x = Math.abs(sprite.scale.x) * (Math.cos(flier.heading) < 0 ? -1 : 1);
      }
    }
  }

  private drawRain(visible: Rect, width: number, height: number, step: number, worldPerPixel: number): void {
    const rain = this.take.rain;
    const strength = this.mix.rain;
    const on = strength > 0.02;
    const slant = rain.slant * this.mix.wind;
    const angle = -Math.atan(slant);
    // Lighter rain (Drizzle, or rain coming and going): fewer drops, shorter, finer and slower.
    const shown = Math.min(1, strength * 1.15);
    const fine = 0.55 + 0.45 * Math.min(1, strength);
    const pace = 0.7 + 0.3 * Math.min(1, strength);
    for (let index = 0; index < this.drops.length; index++) {
      const drop = this.drops[index]!;
      drop.sprite.visible = on && index < this.drops.length * shown;
      if (!drop.sprite.visible) continue;
      drop.v += (drop.speed * pace * step) / height;
      drop.u += (drop.speed * pace * slant * step) / width;
      if (drop.v > 1.05) {
        drop.v -= 1.1;
        drop.u = this.random();
      }
      drop.u = ((drop.u % 1) + 1) % 1;
      drop.sprite.position.set(visible.x + drop.u * visible.width, visible.y + drop.v * visible.height);
      drop.sprite.rotation = angle;
      const size = (rain.length / Math.max(1, drop.sprite.texture.height)) * worldPerPixel * fine;
      drop.sprite.scale.set(size * (0.6 + 0.4 * fine), size);
      // Over the grade: softer at night, but still catching the light.
      drop.sprite.alpha = rain.alpha * Math.min(1, 0.4 + strength) * (1 - this.light.night * 0.45);
    }
    for (let index = 0; index < this.splashes.length; index++) {
      const splash = this.splashes[index]!;
      splash.sprite.visible = on && index < this.splashes.length * shown;
      if (!splash.sprite.visible) continue;
      splash.age += step / 0.45;
      if (splash.age >= 1) {
        splash.age -= 1;
        splash.u = this.random();
        splash.v = 0.1 + this.random() * 0.9;
      }
      splash.sprite.position.set(visible.x + splash.u * visible.width, visible.y + splash.v * visible.height);
      splash.sprite.scale.set(((rain.splashSize / Math.max(1, splash.sprite.texture.width)) * (0.3 + splash.age)) * worldPerPixel * fine);
      splash.sprite.alpha = (1 - splash.age) * strength * 0.8;
    }
  }

  private drawLeaves(visible: Rect, width: number, height: number, step: number, worldPerPixel: number): void {
    const leafArt = this.take.critters.leaf;
    const presence = this.life.leaves;
    // A third of them in an ordinary wind, all of them (and quicker) in a gale.
    const shown = (1 + (LEAF_GALE - 1) * this.mix.gust) / LEAF_GALE;
    const pace = 0.5 + this.mix.wind + this.mix.gust * 1.2;
    for (let index = 0; index < this.leaves.length; index++) {
      const leaf = this.leaves[index]!;
      leaf.sprite.visible = presence > 0.02 && index < this.leaves.length * shown;
      if (!leaf.sprite.visible) continue;
      leaf.phase += step;
      leaf.u += (leaf.speed * pace * step) / width;
      leaf.v += ((Math.sin(leaf.phase * 1.7) * 40 + 25) * step) / height;
      if (leaf.u > 1.05 || leaf.v > 1.05) {
        leaf.u = -0.05;
        leaf.v = this.random() * 0.8;
      }
      leaf.spin += step * 4;
      leaf.sprite.position.set(visible.x + leaf.u * visible.width, visible.y + leaf.v * visible.height);
      leaf.sprite.rotation = leaf.spin;
      const size = (leafArt.size / Math.max(1, leaf.sprite.texture.height)) * worldPerPixel;
      leaf.sprite.scale.set(size * Math.cos(leaf.phase * 3), size);
      leaf.sprite.alpha = presence;
    }
  }

  private drawBird(art: TakeTextures, visible: Rect, width: number, height: number, step: number, worldPerPixel: number): void {
    const spec = this.take.critters.bird;
    if (!this.bird) {
      this.birdWait -= step;
      if (this.birdWait > 0 || this.life.birds < 0.3 || art.bird.length === 0) return;
      const sprite = sized(art.bird[0]!, spec.size, 0.5, 0.5, "width");
      this.air.addChild(sprite);
      const dir = this.random() < 0.5 ? 1 : -1;
      this.bird = { sprite, x: dir > 0 ? -0.1 : 1.1, y: 0.1 + this.random() * 0.35, dir, age: 0 };
    }
    const bird = this.bird;
    bird.age += step;
    bird.x += (bird.dir * spec.speed * step) / width;
    bird.y -= (spec.speed * 0.12 * step) / height;
    const frame = art.bird[Math.floor(bird.age * spec.fps) % art.bird.length]!;
    bird.sprite.texture = frame;
    const scale = (spec.size / Math.max(1, frame.width)) * worldPerPixel;
    bird.sprite.scale.set(scale * bird.dir, scale);
    bird.sprite.position.set(visible.x + bird.x * visible.width, visible.y + bird.y * visible.height);
    bird.sprite.alpha = this.life.birds;
    if (bird.x < -0.15 || bird.x > 1.15) {
      bird.sprite.destroy();
      this.bird = null;
      this.birdWait = spec.every * (0.6 + this.random() * 0.8);
    }
  }
}
