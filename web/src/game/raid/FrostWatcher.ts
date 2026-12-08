import { Assets, Container, Graphics, Sprite, type Texture } from "pixi.js";
import { depthKey, yardToWorld, type YardBounds } from "@/game/yard/YardGrid";
import { WATCHER_ART, type Footprint, type WatcherLook, type YardPoint } from "./frostChain";

/**
 * The Frostmaw watcher and its footprints, drawn on the main yard (the
 * Christmas chain's step 2, owner 8 Dec 2026, `frostChain.ts`). Neither is a
 * building of the save: both stand among the buildings as guests
 * (`YardRenderer.standAmongBuildings`), outside the plot's top corner, so far
 * behind every building.
 *
 * Until helper frost-chain-art's concepts are in the game
 * (`frostChain.ts` `WATCHER_ART`), the watcher is a PLACEHOLDER drawn in code:
 * a tall dark cloaked shape with two icy glowing eyes.
 */

/** The placeholder's height, world px (about a level 6 tower). */
const HEIGHT = 168;
const ICE = 0xa8f2ff;

/** The drawn placeholder: cloak, hood, eyes and their glow, feet at (0, 0). */
const drawPlaceholder = (cloak: Graphics, eyes: Graphics): void => {
  const h = HEIGHT;
  // The cloak: wide at the hem, ragged, narrowing to the shoulders and a pointed hood.
  cloak
    .moveTo(-36, 0)
    .lineTo(-28, -6)
    .lineTo(-22, 1)
    .lineTo(-12, -5)
    .lineTo(-3, 2)
    .lineTo(8, -5)
    .lineTo(18, 1)
    .lineTo(27, -6)
    .lineTo(36, 0)
    .bezierCurveTo(30, -50, 26, -96, 24, -h * 0.72)
    .bezierCurveTo(22, -h * 0.84, 14, -h * 0.95, 2, -h)
    .bezierCurveTo(-12, -h * 0.95, -22, -h * 0.84, -24, -h * 0.72)
    .bezierCurveTo(-26, -96, -30, -50, -36, 0)
    .closePath()
    .fill({ color: 0x0b1018, alpha: 0.96 });
  // The hood's opening: a darker hollow the eyes look out of.
  cloak.ellipse(0, -h * 0.82, 11, 15).fill({ color: 0x000000, alpha: 0.9 });
  // A thin icy rim down one side, so it reads against the dark of a storm.
  cloak
    .moveTo(24, -h * 0.72)
    .bezierCurveTo(26, -96, 30, -50, 36, 0)
    .stroke({ color: 0x7fa6c4, width: 2, alpha: 0.35 });
  for (const x of [-5.5, 5.5]) {
    eyes.circle(x, -h * 0.83, 13).fill({ color: ICE, alpha: 0.1 });
    eyes.circle(x, -h * 0.83, 7).fill({ color: ICE, alpha: 0.28 });
    eyes.ellipse(x, -h * 0.83, 3.4, 2).fill({ color: 0xf4feff, alpha: 1 });
  }
};

export class FrostWatcher {
  readonly view = new Container();
  private readonly body = new Container();
  private readonly shadow = new Graphics();
  private readonly cloak = new Graphics();
  private readonly eyes = new Graphics();
  private readonly art = new Sprite();
  private bounds: YardBounds | null = null;
  private point: YardPoint = { x: 0, y: 0 };
  private destroyed = false;

  constructor(look: WatcherLook) {
    this.view.eventMode = "none";
    this.view.alpha = 0;
    this.shadow.ellipse(0, 0, 34, 11).fill({ color: 0x000000, alpha: 0.28 });
    drawPlaceholder(this.cloak, this.eyes);
    this.body.addChild(this.cloak, this.eyes);
    this.view.addChild(this.shadow, this.body, this.art);
    const url = WATCHER_ART[look];
    if (url) void this.paint(url);
  }

  /** Puts it at a yard point (yard units) in this yard's world. */
  place(bounds: YardBounds, point: YardPoint = this.point): void {
    this.bounds = bounds;
    this.point = point;
    const world = yardToWorld(bounds, point.x, point.y);
    this.view.position.set(world.x, world.y);
    this.view.zIndex = depthKey(world.x, world.y, 0) * 8;
  }

  /** Moves it along its walk. */
  moveTo(point: YardPoint): void {
    if (this.bounds) this.place(this.bounds, point);
    else this.point = point;
  }

  /**
   * One frame: `seconds` since it appeared, `alpha` its fade. It breathes
   * (a slow rise and fall), its cloak sways, its eyes pulse; walking, it
   * bobs a little at each stride.
   */
  pose(seconds: number, alpha: number, walking: boolean): void {
    this.view.alpha = alpha;
    const breath = Math.sin((seconds * Math.PI * 2) / 4.2);
    this.body.scale.set(1 - breath * 0.006, 1 + breath * 0.014);
    this.body.skew.x = Math.sin((seconds * Math.PI * 2) / 3.1) * 0.025;
    this.body.y = walking ? -Math.abs(Math.sin(seconds * Math.PI * 1.6)) * 3 : 0;
    this.eyes.alpha = 0.8 + 0.2 * Math.sin((seconds * Math.PI * 2) / 2.3);
    this.art.scale.y = this.body.scale.y;
  }

  destroy(): void {
    this.destroyed = true;
    this.view.destroy({ children: true });
  }

  /** A concept's picture in place of the placeholder, feet at the bottom middle. */
  private async paint(url: string): Promise<void> {
    let texture: Texture;
    try {
      texture = await Assets.load<Texture>(url);
    } catch (error) {
      console.error("The Frostmaw watcher's art did not load:", url, error);
      return;
    }
    if (this.destroyed) return;
    this.art.texture = texture;
    this.art.anchor.set(0.5, 1);
    this.body.visible = false;
  }
}

/** The watcher's footprints: dark, frost-rimmed prints on the ground, the first `count` of them shown. */
export class FrostFootprints {
  readonly view = new Container();
  private readonly marks = new Graphics();
  private prints: readonly Footprint[] = [];
  private count = 0;
  private bounds: YardBounds | null = null;

  constructor() {
    this.view.eventMode = "none";
    this.view.addChild(this.marks);
  }

  /** The prints in this yard's world, the first `count` shown. */
  show(bounds: YardBounds, prints: readonly Footprint[], count: number = prints.length): void {
    if (bounds === this.bounds && prints === this.prints && count === this.count) return;
    this.bounds = bounds;
    this.prints = prints;
    this.count = Math.max(0, Math.min(prints.length, count));
    this.marks.clear();
    if (this.count === 0 || prints.length === 0) return;
    // Behind every building: the prints' farthest point (the walk's end) sets the depth.
    const back = yardToWorld(bounds, prints[0]!.x, prints[0]!.y);
    this.view.zIndex = depthKey(back.x, back.y, 0) * 8 - 1;
    for (const print of prints.slice(0, this.count)) {
      const at = yardToWorld(bounds, print.x, print.y);
      // A print on the ground, flattened by the yard's tilt.
      // Toe toward the walk's way on the screen: up and to the left.
      const tx = -5.5;
      const ty = -4.5;
      this.marks.ellipse(at.x, at.y, 6.5, 3.4).fill({ color: 0x1b2638, alpha: 0.6 });
      this.marks.ellipse(at.x + tx, at.y + ty, 5, 2.6).fill({ color: 0x1b2638, alpha: 0.6 });
      this.marks.ellipse(at.x + tx / 2, at.y + ty / 2 + 0.6, 9.5, 5).stroke({ color: 0xd8f4ff, width: 1.2, alpha: 0.4 });
    }
  }

  destroy(): void {
    this.view.destroy({ children: true });
  }
}
