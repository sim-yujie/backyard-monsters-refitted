import { Assets, Container, Graphics, Rectangle, Sprite, Texture } from "pixi.js";
import { depthKey, yardToWorld, type YardBounds } from "@/game/yard/YardGrid";
import {
  krampusPrintFiles,
  layTrail,
  printFiles,
  trailCopies,
  trailLayout,
  trailLength,
  trailStride,
  watcherAlpha,
  watcherFiles,
  watcherFrame,
  WATCHER_WALK_SECONDS,
  type LaidTrail,
  type TrailArt,
  type WorldPoint,
  type YardPoint,
} from "./frostChain";

/**
 * The Frostmaw watcher and its footprints, drawn on the main yard (the
 * Christmas chain's step 2, owner 8 Dec 2026, `frostChain.ts`), in helper
 * frost-chain-art's art (`server/public/assets/frostmaw/`: the owner's picks,
 * watcher A and footprints B). Neither is a building
 * of the save: both stand among the buildings as guests
 * (`YardRenderer.standAmongBuildings`). The prints lie under everything, as
 * the ground does; the watcher sorts by where its feet are.
 *
 * A look whose art did not load draws a placeholder in code: a tall dark
 * cloaked shape with two icy eyes, and no prints.
 */

/** A watcher look's art, loaded: its frames (as many as its json says), their shadows, and its loops. */
export interface WatcherArt {
  readonly frames: readonly Texture[];
  readonly shadows: readonly Texture[];
  /** The feet in a frame, @2x px from its top left. */
  readonly anchor: readonly [number, number];
  /** A frame's shadow's top left from the feet, 1x px. */
  readonly shadowOffset: readonly [number, number];
  readonly idle: readonly number[];
  readonly walk: readonly number[];
  /** The frame held while it turns, left out of the walk loop; null when the art has none. */
  readonly turn: number | null;
}

interface WatcherJson {
  frame: [number, number];
  anchor: [number, number];
  frames: number;
  idle: number[];
  walk: number[];
  turn?: number;
  shadow: { file: string; frame: [number, number]; offset: [number, number] };
}

/**
 * A strip cut into its frames, `width` x `height` file px each. Pixi reads an
 * `@2x` file at resolution 2, so a frame's rectangle is in its halved units,
 * and the frames come out at game size without scaling.
 */
const strip = (texture: Texture, width: number, height: number, count: number): Texture[] => {
  const r = texture.source.resolution || 1;
  return Array.from({ length: count }, (_, k) => new Texture({ source: texture.source, frame: new Rectangle((k * width) / r, 0, width / r, height / r) }));
};

/** Loads a watcher look; null when its art cannot be had (the placeholder is drawn then). */
export const loadWatcherArt = async (classic: boolean): Promise<WatcherArt | null> => {
  try {
    const files = watcherFiles(classic);
    const json = (await (await fetch(files.json)).json()) as WatcherJson;
    const [frames, shadows] = await Promise.all([
      Assets.load<Texture>(files.strip),
      Assets.load<Texture>(`${files.shadowDir}${json.shadow.file}`),
    ]);
    return {
      frames: strip(frames, json.frame[0], json.frame[1], json.frames),
      shadows: strip(shadows, json.shadow.frame[0], json.shadow.frame[1], json.frames),
      anchor: json.anchor,
      shadowOffset: json.shadow.offset,
      idle: json.idle,
      walk: json.walk,
      turn: typeof json.turn === "number" ? json.turn : null,
    };
  } catch (error) {
    console.error("The Frostmaw watcher's art did not load:", error);
    return null;
  }
};

/** The placeholder's height, world px (the art's 110). */
const HEIGHT = 112;
const ICE = 0xa8f2ff;

/** The drawn placeholder: a hooded, cloaked shape and its eyes, feet at (0, 0). */
const drawPlaceholder = (cloak: Graphics, eyes: Graphics): void => {
  const h = HEIGHT;
  cloak
    .moveTo(-30, 0)
    .lineTo(-22, -5)
    .lineTo(-14, 1)
    .lineTo(-4, -4)
    .lineTo(6, 1)
    .lineTo(16, -5)
    .lineTo(30, 0)
    .bezierCurveTo(26, -40, 24, -62, 22, -h * 0.7)
    .lineTo(13, -h * 0.75)
    .bezierCurveTo(12, -h * 0.9, 8, -h * 0.97, 0, -h)
    .bezierCurveTo(-8, -h * 0.97, -12, -h * 0.9, -13, -h * 0.75)
    .lineTo(-22, -h * 0.7)
    .bezierCurveTo(-24, -62, -26, -40, -30, 0)
    .closePath()
    .fill({ color: 0x111a29, alpha: 0.92 });
  cloak.ellipse(0, -h * 0.84, 8, 10).fill({ color: 0x05080f, alpha: 0.95 });
  eyes.ellipse(0, -h * 0.84, 16, 9).fill({ color: 0x38bdf8, alpha: 0.18 });
  for (const x of [-4, 4]) {
    eyes.circle(x, -h * 0.84, 4).fill({ color: ICE, alpha: 0.55 });
    eyes.ellipse(x, -h * 0.84, 2.4, 1.5).fill({ color: 0xf0fdff, alpha: 1 });
  }
};

export class FrostWatcher {
  readonly view = new Container();
  private readonly shadow = new Sprite();
  private readonly body = new Sprite();
  private readonly cloak = new Graphics();
  private readonly eyes = new Graphics();
  private readonly drawn = new Container();
  private bounds: YardBounds | null = null;
  private spot: YardPoint = { x: 0, y: 0 };
  private offset: WorldPoint = { x: 0, y: 0 };

  constructor(private readonly art: WatcherArt | null) {
    this.view.eventMode = "none";
    this.view.alpha = 0;
    if (art) {
      // The anchor is in @2x px; a frame's size is its game size (half).
      this.body.anchor.set(art.anchor[0] / 2 / (art.frames[0]?.width || 1), art.anchor[1] / 2 / (art.frames[0]?.height || 1));
      this.view.addChild(this.shadow, this.body);
    } else {
      const shadow = new Graphics().ellipse(0, 0, 30, 9).fill({ color: 0x050a12, alpha: 0.45 });
      drawPlaceholder(this.cloak, this.eyes);
      this.drawn.addChild(this.cloak, this.eyes);
      this.view.addChild(shadow, this.drawn);
    }
  }

  /** Puts its feet at a yard point (yard units) in this yard's world, `offset` world px further on. */
  place(bounds: YardBounds, spot: YardPoint = this.spot, offset: WorldPoint = this.offset): void {
    this.bounds = bounds;
    this.spot = spot;
    this.offset = offset;
    const world = yardToWorld(bounds, spot.x, spot.y);
    const x = world.x + offset.x;
    const y = world.y + offset.y;
    this.view.position.set(x, y);
    // The buildings' own key (`YardBuildings.resortByDepth`), at its feet.
    this.view.zIndex = depthKey(Math.floor(x), Math.floor(y), 0) * 8;
  }

  /** Moves it `offset` world px from its spot. */
  walkTo(offset: WorldPoint): void {
    if (this.bounds) this.place(this.bounds, this.spot, offset);
    else this.offset = offset;
  }

  /** One frame, `t` seconds since it began to appear, walking at `speed` world px a second: its art frame and opacity. */
  pose(t: number, speed?: number): void {
    this.view.alpha = watcherAlpha(t);
    const art = this.art;
    if (art) {
      const k = watcherFrame(t, art.idle, art.walk, WATCHER_WALK_SECONDS, art.turn, speed) - 1;
      const frame = art.frames[k];
      if (frame) this.body.texture = frame;
      const shadow = art.shadows[k];
      if (shadow) {
        this.shadow.texture = shadow;
        this.shadow.position.set(art.shadowOffset[0], art.shadowOffset[1]);
      }
      return;
    }
    // The placeholder breathes and sways.
    const breath = Math.sin((t * Math.PI * 2) / 4.2);
    this.drawn.scale.set(1 - breath * 0.006, 1 + breath * 0.014);
    this.drawn.skew.x = Math.sin((t * Math.PI * 2) / 3.1) * 0.025;
    this.eyes.alpha = 0.75 + 0.25 * Math.sin((t * Math.PI * 2) / 2.4);
  }

  destroy(): void {
    this.view.destroy({ children: true });
  }
}

/** A footprints look's art, loaded. */
export interface PrintArt {
  readonly trail: Texture;
  readonly singles: readonly Texture[];
  readonly layout: ReturnType<typeof trailLayout>;
  /** The trail picture's width, world px. */
  readonly width: number;
}

/** Loads a footprints look, the shaman's or (scene 2) Krampus's; null when its art cannot be had (no prints are drawn then). */
export const loadPrintArt = async (classic: boolean, krampus = false): Promise<PrintArt | null> => {
  try {
    const files = krampus ? krampusPrintFiles(classic) : printFiles(classic);
    const json = (await (await fetch(files.json)).json()) as TrailArt;
    const [trail, ...singles] = await Promise.all([
      Assets.load<Texture>(files.trail),
      ...json.prints.map((print) => Assets.load<Texture>(`${files.dir}${print.file}`)),
    ]);
    return { trail: trail!, singles, layout: trailLayout(json), width: json.trail[0] / 2 };
  } catch (error) {
    console.error("The Frostmaw footprints' art did not load:", error);
    return null;
  }
};

/** A print look laid end to end often enough for a walk near the art's pace ({@link trailCopies}). */
export const laidTrailOf = (art: PrintArt): LaidTrail =>
  layTrail(art.layout, trailCopies(trailLength(art.layout, art.width), trailStride(art.layout)), art.width);

/** Under every building and monster, as the ground is. */
const GROUND_Z = -(2 ** 52);

/**
 * A watcher's footprints at its spot: the single prints one by one as it
 * walks off them, then the whole trail (also on every later visit), the
 * trail's picture laid as often as {@link LaidTrail} says. A look with no
 * single prints fades its trail in once it has walked off.
 */
export class FrostFootprints {
  readonly view = new Container();
  private readonly trails: Sprite[] = [];
  private readonly singles: Sprite[] = [];

  constructor(
    art: PrintArt,
    private readonly laid: LaidTrail = laidTrailOf(art),
  ) {
    this.view.eventMode = "none";
    this.view.zIndex = GROUND_Z;
    // `@2x` files load at resolution 2: drawn at game size as they are.
    for (const origin of laid.origins) {
      const trail = new Sprite(art.trail);
      trail.position.set(origin.x, origin.y);
      trail.visible = false;
      this.trails.push(trail);
      this.view.addChild(trail);
    }
    for (const print of laid.prints) {
      const sprite = new Sprite(art.singles[print.index]);
      sprite.position.set(print.x, print.y);
      sprite.visible = false;
      this.singles.push(sprite);
      this.view.addChild(sprite);
    }
  }

  /** World px from the first print to the last. */
  get length(): number {
    return this.laid.length;
  }

  /** At its walker's spot in this yard's world. */
  place(bounds: YardBounds, spot: YardPoint): void {
    const world = yardToWorld(bounds, spot.x, spot.y);
    this.view.position.set(world.x, world.y);
  }

  /** The prints it has walked off, `walked` world px along its walk; `done` shows the whole trail. */
  show(walked: number, done: boolean): void {
    if (done || this.singles.length === 0) {
      for (const sprite of this.singles) sprite.visible = false;
      // A trail with no single prints shows once it has walked off (it would show ahead of its feet).
      for (const trail of this.trails) trail.visible = done;
      return;
    }
    for (const trail of this.trails) trail.visible = false;
    // A print shows once its foot has lifted: a stride behind.
    this.laid.prints.forEach((print, index) => {
      this.singles[index]!.visible = walked >= print.along + 14;
    });
  }

  destroy(): void {
    this.view.destroy({ children: true });
  }
}
