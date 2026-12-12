import { Container, Graphics, Sprite, Texture, TilingSprite } from "pixi.js";
import type { Quality } from "@/game/quality";
import type { Rect } from "./YardGrid";

/**
 * Falling snow over the yard while Christmas runs (owner, 27 Nov 2026: "FULL
 * snow look ... falling snow (OFF on Low quality, halved on Medium)";
 * `winterSkin.ts`).
 *
 * Built for old phones: one container of plain sprites sharing one small
 * texture drawn on a canvas at start (nothing downloaded), a fixed number of
 * flakes for the screen's size (no flakes made or freed while it falls), and
 * per frame only a position each. The flakes live in screen space: each has a
 * place in the view (0 to 1 across and down) and is drawn where that falls in
 * the world rectangle on screen, at a world size that keeps it the same size
 * on screen at any zoom. So panning or zooming never piles snow up or thins
 * it out, and flakes off screen cost nothing.
 *
 * How many: {@link flakeCount}: about one flake per 7,500 screen pixels on
 * High (about 140 on a 1366 x 768 window, 44 on a 390 x 844 phone), half on
 * Medium, none on Low; never more than {@link MAX_FLAKES}. With reduced motion
 * asked for (the system setting) there is none either. The living yard's
 * plain Snow lays more and bigger ones, painted ({@link SNOW_FLAKES}).
 */

/** Screen pixels per flake on High; Medium has half as many flakes. */
const PIXELS_PER_FLAKE = 7_500;
/** The most flakes on any screen. */
export const MAX_FLAKES = 160;
/**
 * The living yard's Snowstorm (owner, 5 Dec 2026): this many times the
 * flakes are laid (never more than {@link MAX_STORM_FLAKES}), falling faster
 * and driven sideways by the wind ({@link YardSnowfall.blow}).
 */
export const STORM_FLAKES = 2.2;
export const MAX_STORM_FLAKES = 352;
/**
 * The living yard's plain Snow (owner, 9 Dec 2026: "only a few small dots",
 * make it clearly visible, calmer than the Snowstorm): this many times the
 * flakes, times the look's own `snow.density`, never more than
 * {@link MAX_SNOW_FLAKES} (below the Snowstorm's count on the same screen,
 * which also falls faster, streaked and blown). Each flake is the look's
 * painted flake, bigger ({@link newFlake} `painted`), or for a look without
 * one the drawn dot made bigger ({@link SNOW_DOT_SIZE}).
 */
export const SNOW_FLAKES = 1.5;
export const MAX_SNOW_FLAKES = 240;
/** x the drawn dot's size in the living yard's Snow (a look with no painted flake). */
export const SNOW_DOT_SIZE = 1.4;
/**
 * Frostmaw's storm (the Christmas chain's steps 1 and 2, owner 8 Dec 2026:
 * "heavy snowstorm"; desk frost-chain-r1: "Make it a real blizzard"): a
 * blizzard, this many times the flakes (never more than
 * {@link MAX_FROST_STORM_FLAKES}), driven hard sideways in gusts
 * ({@link YardSnowfall.blow}), some of them big and close to the eye, under
 * its own air of blowing snow ({@link StormAtmosphere}).
 */
export const FROST_STORM_FLAKES = 5.5;
export const MAX_FROST_STORM_FLAKES = 900;
/** Frostmaw's storm's whitest gust of haze over the yard, 0-1 (the yard still reads through it). */
export const FROST_STORM_HAZE = 0.12;
/**
 * The blizzard's blowing snow: sheets of it streaming across the screen, how
 * thick at the strongest gust, 0-1 ({@link StormAtmosphere}). Two sheets, one
 * on Low.
 */
export const FROST_STORM_SHEETS = 1;
/**
 * The storm's grey-blue dimming of the light where the living yard does not
 * dim it itself (Classic, or a build with the living yard switched off): how dark, 0-1.
 */
export const FROST_STORM_DIM = 0.3;
/** How dark the storm's edges close in (a vignette, clear in the middle): without and with the living yard. */
export const FROST_STORM_EDGE = 0.38;
export const FROST_STORM_EDGE_LIVING = 0.2;

/** The vignette's picture: clear in the middle, cold slate at the edges, drawn once. Null with no canvas (tests). */
const edgeTexture = (): Texture | null => {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 128;
  const context = canvas.getContext("2d");
  if (!context) return null;
  const glow = context.createRadialGradient(64, 64, 20, 64, 64, 92);
  glow.addColorStop(0, "rgba(22,34,54,0.04)");
  glow.addColorStop(0.55, "rgba(22,34,54,0.25)");
  glow.addColorStop(1, "rgba(22,34,54,1)");
  context.fillStyle = glow;
  context.fillRect(0, 0, 128, 128);
  return Texture.from(canvas);
};

/**
 * The blowing snow's picture: soft streaks of white drawn out along the wind,
 * 256 px square and seamless (each streak drawn again across every edge it
 * crosses), drawn once. Null with no canvas (tests).
 */
const sheetTexture = (): Texture | null => {
  if (typeof document === "undefined") return null;
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext("2d");
  if (!context) return null;
  const random = seeded(2412);
  for (let index = 0; index < 34; index++) {
    const x = random() * size;
    const y = random() * size;
    const long = 40 + random() * 120;
    const tall = 5 + random() * 16;
    const alpha = 0.1 + random() * 0.22;
    for (const dx of [-size, 0, size]) {
      for (const dy of [-size, 0, size]) {
        context.save();
        context.translate(x + dx, y + dy);
        context.scale(long / tall, 1);
        const glow = context.createRadialGradient(0, 0, 0, 0, 0, tall);
        glow.addColorStop(0, `rgba(255,255,255,${alpha})`);
        glow.addColorStop(0.5, `rgba(250,253,255,${alpha * 0.55})`);
        glow.addColorStop(1, "rgba(250,253,255,0)");
        context.fillStyle = glow;
        context.fillRect(-tall, -tall, tall * 2, tall * 2);
        context.restore();
      }
    }
  }
  return Texture.from(canvas);
};

/** A sheet of blowing snow: its size on screen (x the 256 px picture), its speed (screen px a second) and its gusts' own rhythm. */
const SHEETS = [
  { scale: 1.6, across: 420, down: 55, rate: 0.83, phase: 0.4, alpha: 0.52 },
  { scale: 2.9, across: 760, down: 90, rate: 0.61, phase: 2.1, alpha: 0.34 },
] as const;

/**
 * Frostmaw's storm's air (the Christmas chain, owner 8 Dec 2026; neon's
 * critique r1): the light dimmed grey-blue, the edges closing in, and a thin
 * white haze whose gusts come and go. Over the yard, under the flakes; drawn
 * even when no flake falls (Low, reduced motion), held still then.
 */
export class StormAtmosphere {
  readonly root = new Container();
  private readonly dimLayer = new Graphics();
  private readonly edge = new Sprite();
  private readonly hazeLayer = new Graphics();
  /** The blowing snow's sheets, made the first time a blizzard asks for them. */
  private sheets: TilingSprite[] = [];
  private sheetPicture: Texture | null;
  private dim = 0;
  private edgeAlpha = 0;
  private haze = 0;
  private sheetAlpha = 0;
  private sheetCount = 0;
  private clock = 0;
  /** Where each sheet has blown to, screen px. */
  private readonly blown = SHEETS.map(() => ({ x: 0, y: 0 }));

  /** `texture` and `sheet` stand in for the drawn pictures (tests, where there is no canvas). */
  constructor(texture: Texture | null = null, sheet: Texture | null = null) {
    this.root.eventMode = "none";
    this.root.interactiveChildren = false;
    this.root.visible = false;
    const picture = texture ?? edgeTexture();
    if (picture) this.edge.texture = picture;
    this.sheetPicture = sheet;
    this.root.addChild(this.dimLayer, this.edge, this.hazeLayer);
  }

  /**
   * How strong each part is, 0-1; all 0 hides it. `sheets` is the blowing
   * snow's thickness and `sheetCount` how many sheets blow (0-2: one on Low).
   */
  set(dim: number, edge: number, haze: number, sheets = 0, sheetCount: number = SHEETS.length): void {
    this.dim = Math.min(1, Math.max(0, dim));
    this.edgeAlpha = Math.min(1, Math.max(0, edge));
    this.haze = Math.min(1, Math.max(0, haze));
    this.sheetAlpha = Math.min(1, Math.max(0, sheets));
    this.sheetCount = this.sheetAlpha > 0 ? Math.min(SHEETS.length, Math.max(0, Math.round(sheetCount))) : 0;
    if (this.sheetCount > this.sheets.length) this.laySheets();
    this.root.visible = this.dim > 0 || this.edgeAlpha > 0 || this.haze > 0 || this.sheetCount > 0;
  }

  /** How many sheets of blowing snow show now. */
  get sheetsShown(): number {
    return this.sheets.filter((sheet) => sheet.visible).length;
  }

  private laySheets(): void {
    this.sheetPicture ??= sheetTexture();
    const picture = this.sheetPicture;
    if (!picture) return;
    while (this.sheets.length < SHEETS.length) {
      const sheet = new TilingSprite({ texture: picture, width: 1, height: 1 });
      sheet.visible = false;
      this.sheets.push(sheet);
      this.root.addChild(sheet);
    }
  }

  /**
   * One frame over the world rectangle on screen (`screenWidth` px wide);
   * `still` holds the gusts and the blowing snow (reduced motion).
   */
  update(visible: Rect, deltaSeconds: number, still = false, screenWidth = 0): void {
    if (!this.root.visible || visible.width <= 0) return;
    const step = still ? 0 : Math.min(deltaSeconds, 0.1);
    this.clock += step;
    const t = this.clock;
    const gust = still ? 0.85 : 0.72 + 0.28 * Math.sin(t * 0.9) * Math.sin(t * 0.37 + 1);
    const { x, y, width, height } = visible;
    // The sheets keep their screen size at any zoom, and blow across the screen, not the world.
    const worldPerPixel = screenWidth > 0 ? width / screenWidth : 1;
    this.sheets.forEach((sheet, index) => {
      const look = SHEETS[index]!;
      sheet.visible = index < this.sheetCount;
      if (!sheet.visible) return;
      const at = this.blown[index]!;
      // A gust drives the sheet faster as it thickens.
      const wave = still ? 0.6 : 0.5 + 0.5 * Math.sin(t * look.rate + look.phase) * Math.sin(t * look.rate * 0.47 + look.phase * 2);
      at.x = (at.x + look.across * (0.7 + 0.6 * wave) * step) % (256 * look.scale);
      at.y = (at.y + look.down * step) % (256 * look.scale);
      sheet.position.set(x, y);
      sheet.width = width;
      sheet.height = height;
      sheet.tileScale.set(look.scale * worldPerPixel);
      sheet.tilePosition.set(at.x * worldPerPixel, at.y * worldPerPixel);
      sheet.alpha = this.sheetAlpha * look.alpha * (0.35 + 0.65 * wave);
    });
    this.dimLayer.clear();
    if (this.dim > 0) this.dimLayer.rect(x, y, width, height).fill({ color: 0x1c2b45, alpha: this.dim });
    this.edge.position.set(x, y);
    this.edge.width = width;
    this.edge.height = height;
    this.edge.alpha = this.edgeAlpha * (0.9 + 0.1 * gust);
    this.hazeLayer.clear();
    if (this.haze > 0) this.hazeLayer.rect(x, y, width, height).fill({ color: 0xe6f1ff, alpha: this.haze * gust });
  }

  destroy(): void {
    this.root.destroy({ children: true });
    this.sheetPicture?.destroy(true);
    this.sheetPicture = null;
  }
}

/** At a full storm: x fall speed, and screen px a second blown sideways. */
const STORM_PACE = 1.5;
const STORM_DRIFT = 150;
/** At Frostmaw's blizzard: the same, harder, and the wind's own gusts (x 0.7 to x 1.3 the drift). */
const BLIZZARD_PACE = 2.3;
const BLIZZARD_DRIFT = 430;
/** One flake in this many of a blizzard is big and near the eye, blurred and quick ({@link newFlake}). */
const BLIZZARD_NEAR_EVERY = 9;

/** How many flakes a `width` x `height` screen gets at `level`. */
export const flakeCount = (width: number, height: number, level: Quality): number => {
  if (level === "low" || width <= 0 || height <= 0) return 0;
  const high = Math.min(MAX_FLAKES, Math.round((width * height) / PIXELS_PER_FLAKE));
  return level === "medium" ? Math.round(high / 2) : high;
};

/** One flake: its place in the view (0 to 1), its fall speed and size in screen px, its sway. */
export interface Flake {
  u: number;
  v: number;
  /** Screen px a second, down. */
  readonly fall: number;
  /** Screen px, across. */
  readonly size: number;
  /** Sway: how far (screen px) and how fast (radians a second), and where in its swing. */
  readonly swayBy: number;
  readonly swayRate: number;
  phase: number;
}

/** A small seeded generator (mulberry32), so a test sees the same snow every time. */
export const seeded = (seed: number): (() => number) => {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
};

/**
 * A new flake. Three depths: far flakes small, slow and bright enough to read
 * over snow; near ones bigger, quicker and softer, so they never blot out a
 * tower or salt a dark wall (neon rounds 1 and 2, 27 Nov 2026: near flakes at
 * most about 55% opaque; on a phone-wide screen 3 to 7 px, else 4 to 11).
 */
export const newFlake = (random: () => number, narrow: boolean, near = false, painted = false): Flake & { readonly alpha: number } => {
  const depth = random();
  if (painted) {
    // The living yard's Snow: a painted flake big enough to read as one (9 to 19 px, 7 to 13 on a phone), slow and calm.
    return {
      u: random(),
      v: random(),
      fall: 20 + depth * 40,
      size: narrow ? 7 + depth * depth * 6 : 9 + depth * depth * 10,
      alpha: 0.95 - depth * depth * 0.3,
      swayBy: 8 + random() * 16,
      swayRate: 0.5 + random() * 0.9,
      phase: random() * Math.PI * 2,
    };
  }
  if (near) {
    // A blizzard's near flake: big, soft and faint, so it blurs past without hiding what is under it.
    return {
      u: random(),
      v: random(),
      fall: 70 + depth * 40,
      size: narrow ? 10 + depth * 8 : 15 + depth * 13,
      alpha: 0.22 + depth * 0.12,
      swayBy: 10 + random() * 16,
      swayRate: 0.5 + random() * 0.8,
      phase: random() * Math.PI * 2,
    };
  }
  return {
    u: random(),
    v: random(),
    fall: 22 + depth * 46,
    size: narrow ? 3 + depth * depth * 4 : 4 + depth * depth * 7,
    alpha: 0.9 - depth * depth * 0.35,
    swayBy: 6 + random() * 14,
    swayRate: 0.6 + random() * 1.1,
    phase: random() * Math.PI * 2,
  };
};

/**
 * Moves a flake on by `step` seconds on a `screenWidth` x `screenHeight`
 * screen and gives its place across the view now (0 to 1, with its sway); a
 * flake that fell off the bottom starts again at the top, somewhere new.
 */
export const moveFlake = (
  flake: Flake,
  step: number,
  screenWidth: number,
  screenHeight: number,
  random: () => number,
  pace = 1,
  drift = 0,
): number => {
  flake.v += (flake.fall * pace * step) / screenHeight;
  flake.u += (drift * step) / screenWidth;
  if (flake.u > 1) flake.u -= 1;
  flake.phase += flake.swayRate * step;
  if (flake.v > 1.02) {
    flake.v -= 1.04;
    flake.u = random();
  }
  const swayU = (Math.sin(flake.phase) * flake.swayBy) / screenWidth;
  return (((flake.u + swayU) % 1) + 1) % 1;
};

/** The flake picture: a soft white dot, 16 px, drawn once. Null where there is no canvas (tests). */
const flakeTexture = (): Texture | null => {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = 16;
  canvas.height = 16;
  const context = canvas.getContext("2d");
  if (!context) return null;
  const glow = context.createRadialGradient(8, 8, 0, 8, 8, 8);
  glow.addColorStop(0, "rgba(255,255,255,1)");
  glow.addColorStop(0.45, "rgba(255,255,255,0.85)");
  glow.addColorStop(1, "rgba(255,255,255,0)");
  context.fillStyle = glow;
  context.fillRect(0, 0, 16, 16);
  return Texture.from(canvas);
};

/**
 * How the living yard's plain Snow looks ({@link YardSnowfall.setFlakes}):
 * the look's painted flake, or null for the drawn dot, made bigger.
 */
export interface SnowLook {
  readonly flake: Texture | null;
}

export class YardSnowfall {
  /** Over the buildings and monsters, under the yard's badges and labels. */
  readonly root = new Container();
  private flakes: (Flake & { readonly sprite: Sprite })[] = [];
  private texture: Texture | null;
  /** The living yard's Snow look the flakes were laid with (null: the Christmas dot). */
  private look: SnowLook | null = null;
  /** The laid flakes' picture's width in px: a flake's size is drawn over it. */
  private unit = 16;
  /** The laid flakes are painted ones (they turn gently as they fall). */
  private painted = false;
  private readonly random = seeded(1225);
  /** The Snowstorm's blow (0-1): how many of the laid flakes show, how fast they fall and drift. */
  private storm = 0;
  private stormLaid = false;
  /** Frostmaw's blizzard ({@link blow}): harder, gusting, with near flakes. */
  private blizzard = false;
  private laidBlizzard = false;
  private clock = 0;
  /** A passing gust's extra push, 1 for none ({@link gust}). */
  private surge = 1;
  private surgeLeft = 0;

  /** `texture` stands in for the drawn dot (tests, where there is no canvas). */
  constructor(texture: Texture | null = null) {
    this.texture = texture;
    this.root.eventMode = "none";
    this.root.interactiveChildren = false;
    this.root.visible = false;
  }

  /**
   * How hard a Snowstorm blows, 0 (ordinary snow) to 1. Lay the flakes with
   * `stormLaid` true for a storm (x {@link STORM_FLAKES}): at 0 only the
   * ordinary share of them shows, so a storm easing in or out needs no new flakes.
   */
  blow(storm: number, stormLaid: boolean, blizzard = false): void {
    this.storm = Math.min(1, Math.max(0, storm));
    this.stormLaid = stormLaid;
    this.blizzard = blizzard;
  }

  /** A gust passes for `seconds`: the snow blows harder (x1.35 drift, x1.15 fall), easing back. */
  gust(seconds: number): void {
    this.surgeLeft = Math.max(this.surgeLeft, seconds);
  }

  /** How many flakes fall now. */
  get count(): number {
    return this.flakes.length;
  }

  /**
   * Snow on (`count` flakes) or off (0); `narrow` for a phone-wide screen; `look` for the living
   * yard's plain Snow ({@link SnowLook}). Keeps the flakes it has when nothing changed, so calling
   * it each time the yard redraws costs nothing.
   */
  setFlakes(count: number, narrow = false, blizzard = false, look: SnowLook | null = null): void {
    if (count === this.flakes.length && blizzard === this.laidBlizzard && look?.flake === this.look?.flake && !look === !this.look) {
      this.root.visible = count > 0;
      return;
    }
    this.clear();
    this.laidBlizzard = blizzard;
    this.look = look;
    if (count <= 0) return;
    this.texture ??= flakeTexture();
    const painted = look?.flake ?? null;
    const texture = painted ?? this.texture;
    if (!texture) return;
    this.painted = painted !== null;
    // A flake's size is screen px across its picture; the drawn dot is 16 px, made bigger for the living yard's Snow.
    this.unit = painted ? Math.max(1, painted.width) : look ? 16 / SNOW_DOT_SIZE : 16;
    for (let index = 0; index < count; index++) {
      const flake = newFlake(this.random, narrow, blizzard && index % BLIZZARD_NEAR_EVERY === BLIZZARD_NEAR_EVERY - 1, this.painted);
      const sprite = new Sprite(texture);
      sprite.anchor.set(0.5);
      sprite.alpha = flake.alpha;
      this.root.addChild(sprite);
      this.flakes.push({ ...flake, sprite });
    }
    this.root.visible = true;
  }

  /**
   * One frame: `visible` is the world rectangle on screen, `screenWidth` and
   * `screenHeight` its size in screen px, `deltaSeconds` the frame's length.
   */
  update(visible: Rect, screenWidth: number, screenHeight: number, deltaSeconds: number): void {
    if (this.flakes.length === 0 || visible.width <= 0 || screenWidth <= 0 || screenHeight <= 0) return;
    // World px per screen px, so a flake keeps its screen size at any zoom.
    const worldPerPixel = visible.width / screenWidth;
    // A long pause (a hidden tab) must not throw every flake to the bottom.
    const step = Math.min(deltaSeconds, 0.1);
    const storm = this.storm;
    const shown = this.stormLaid ? ((1 + (STORM_FLAKES - 1) * storm) / STORM_FLAKES) * this.flakes.length : this.flakes.length;
    this.surgeLeft = Math.max(0, this.surgeLeft - step);
    // Eased in and out, never a step (neon r2).
    const k = Math.min(1, this.surgeLeft);
    this.surge = 1 + 0.35 * k * k * (3 - 2 * k);
    this.clock += step;
    // The blizzard's wind comes in gusts of its own, never steady.
    const t = this.clock;
    const wind = this.blizzard ? 1 + 0.3 * Math.sin(t * 0.7) * Math.sin(t * 0.29 + 0.8) : 1;
    const pace = (1 + ((this.blizzard ? BLIZZARD_PACE : STORM_PACE) - 1) * storm) * (1 + (this.surge - 1) * 0.43);
    const drift = (this.blizzard ? BLIZZARD_DRIFT * wind : STORM_DRIFT) * storm * this.surge;
    const stretch = this.blizzard ? 2.4 : 1.15;
    for (let index = 0; index < this.flakes.length; index++) {
      const flake = this.flakes[index]!;
      flake.sprite.visible = index < shown;
      if (!flake.sprite.visible) continue;
      const u = moveFlake(flake, step, screenWidth, screenHeight, this.random, pace, drift);
      flake.sprite.position.set(visible.x + u * visible.width, visible.y + flake.v * visible.height);
      const base = (flake.size / this.unit) * worldPerPixel;
      if (storm > 0) {
        // Blown snow streaks along the wind: turned to its path, the nearer flakes drawn out longest.
        const depth = Math.min(1, Math.max(0, (flake.fall - 22) / 46));
        flake.sprite.rotation = Math.atan2(flake.fall * pace, drift);
        // A blizzard's near flake (faster than any other) blurs past, drawn out less.
        const pull = flake.fall > 68 ? 1.3 : stretch;
        flake.sprite.scale.set(base * (1 + pull * storm * depth), base * (1 - 0.22 * storm));
      } else {
        // A painted flake turns a little to and fro with its sway; the dot has nothing to turn.
        flake.sprite.rotation = this.painted ? Math.sin(flake.phase * 0.7) * 0.45 : 0;
        flake.sprite.scale.set(base);
      }
    }
  }

  /** Takes every flake away (the texture stays for the next fall). */
  clear(): void {
    for (const flake of this.flakes) flake.sprite.destroy();
    this.flakes = [];
    this.painted = false;
    this.root.visible = false;
  }

  destroy(): void {
    this.clear();
    if (this.texture !== Texture.WHITE) this.texture?.destroy(true);
    this.texture = null;
    this.root.destroy({ children: true });
  }
}
