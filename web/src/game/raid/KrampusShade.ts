import { Container, Graphics, Sprite } from "pixi.js";
import { MonsterSheetTextures } from "@/game/attack/AttackBattleLayer";
import { anchorOffset, frameRow, sheetColumn, spriteFor, type AnimatedSheet } from "@/game/attack/monsterSprites";
import { depthKey, yardToWorld, type YardBounds } from "@/game/yard/YardGrid";
import {
  KRAMPUS_EYES,
  KRAMPUS_FACING,
  KRAMPUS_LEVEL,
  KRAMPUS_SCALE,
  KRAMPUS_TURNING,
  WATCHER_FADE_IN_SECONDS,
  WATCHER_STAND_SECONDS,
  WATCHER_TURN_SECONDS,
  WATCHER_WALK_SPEED,
  smooth,
  watcherAlpha,
  watcherPhase,
  type WorldPoint,
  type YardPoint,
} from "./frostChain";

/**
 * Krampus in Frostmaw's scene 2 (owner, 10 Dec 2026, desk frostmaw-scenes-r2):
 * beside the shaman outside the yard's north-east border, a DARK SILHOUETTE
 * with glowing eyes, so step 5 still reveals him. Drawn from his own level-6
 * battle sheet (`krampusSprites.ts`: the Classic look's Flash-style sheet,
 * the Modern look's 3D one, `krampus3dTrial.ts`), tinted near black
 * (owner, 10 Dec 2026: "much darker, nearly black", only his shape and eyes
 * reading; {@link shadeTint}), a faint cold rim round the shape so it reads
 * against the storm ({@link RIM_TINT}), and two icy eyes drawn over it like
 * the shaman's. He
 * faces the yard on his stand frame, breathing, then turns away and walks
 * off up his trail with the shaman, his eyes gone as he turns.
 */

/** The silhouette's colour, as a multiply: near black, a breath of the shaman's own hue (Modern slate, Classic plum). */
export const shadeTint = (classic: boolean): number => (classic ? 0x110e12 : 0x0d0f15);

/** His rim: a faint cold edge round the near-black shape, so it reads against the storm (owner, 10 Dec 2026). */
export const RIM_TINT = 0x9fb6d4;
export const RIM_ALPHA = 0.32;
/** The rim's copies, world px off the body (at his scale 1): one each way. */
const RIM_OFFSETS: readonly (readonly [number, number])[] = [
  [-1, 0],
  [1, 0],
  [0, -1],
  [0, 1],
];

const ICE = 0xa8f2ff;

/** His walk loop's frames a second at the art's pace (`WATCHER_WALK_SPEED`): a trot of 4 frames. */
const KRAMPUS_WALK_FPS = 10;

export class KrampusShade {
  readonly view = new Container();
  private readonly figure = new Container();
  private readonly body = new Sprite();
  /** The rim: copies of the body behind it, pale and a pixel off each way. */
  private readonly rim: Sprite[] = RIM_OFFSETS.map(() => new Sprite());
  private readonly rimLayer = new Container();
  private readonly eyes = new Graphics();
  private readonly sheet: AnimatedSheet | undefined = spriteFor("G6", KRAMPUS_LEVEL);
  private bounds: YardBounds | null = null;
  private spot: YardPoint = { x: 0, y: 0 };
  private offset: WorldPoint = { x: 0, y: 0 };

  constructor(
    classic: boolean,
    private readonly textures: MonsterSheetTextures = new MonsterSheetTextures(),
  ) {
    this.view.eventMode = "none";
    this.view.alpha = 0;
    this.body.tint = shadeTint(classic);
    this.body.visible = false;
    for (const copy of this.rim) {
      copy.tint = RIM_TINT;
      this.rimLayer.addChild(copy);
    }
    this.rimLayer.alpha = RIM_ALPHA;
    this.rimLayer.visible = false;
    this.figure.scale.set(KRAMPUS_SCALE);
    this.figure.addChild(this.rimLayer, this.body, this.eyes);
    this.view.addChild(this.figure);
    for (const [x, y] of KRAMPUS_EYES[classic ? "classic" : "modern"]) {
      // A glow wide enough to read through the storm's haze, then the eye and its white-hot core.
      this.eyes.ellipse(x, y, 6.5, 4).fill({ color: 0x38bdf8, alpha: 0.28 });
      this.eyes.circle(x, y, 2.8).fill({ color: ICE, alpha: 0.75 });
      this.eyes.ellipse(x, y, 1.6, 1.1).fill({ color: 0xf0fdff, alpha: 1 });
    }
    if (this.sheet) this.textures.preload(this.sheet);
  }

  /** Puts his feet at a yard point (yard units) in this yard's world, `offset` world px further on. */
  place(bounds: YardBounds, spot: YardPoint = this.spot, offset: WorldPoint = this.offset): void {
    this.bounds = bounds;
    this.spot = spot;
    this.offset = offset;
    const world = yardToWorld(bounds, spot.x, spot.y);
    const x = world.x + offset.x;
    const y = world.y + offset.y;
    this.view.position.set(x, y);
    this.view.zIndex = depthKey(Math.floor(x), Math.floor(y), 0) * 8;
  }

  /** Moves him `offset` world px from his spot. */
  walkTo(offset: WorldPoint): void {
    if (this.bounds) this.place(this.bounds, this.spot, offset);
    else this.offset = offset;
  }

  /**
   * One frame, `t` seconds since the watchers began to appear: facing the
   * yard on his stand frame while he fades in and stands, turning away, then
   * trotting along `walk` (a unit vector) at `speed` world px a second.
   */
  pose(t: number, walk: WorldPoint, speed: number = WATCHER_WALK_SPEED): void {
    this.view.alpha = watcherAlpha(t);
    const phase = watcherPhase(t);
    let heading = KRAMPUS_FACING;
    let animation: "idle" | "walk" = "idle";
    let tick = 0;
    let eyes = 1;
    if (phase.kind === "walk" || phase.kind === "gone") {
      const since = walkedSeconds(t);
      eyes = 1 - smooth(since / WATCHER_TURN_SECONDS);
      if (since < WATCHER_TURN_SECONDS) heading = KRAMPUS_TURNING;
      else {
        heading = Math.atan2(walk.y, walk.x);
        animation = "walk";
        const cycle = this.sheet?.animations.walk;
        const frame = Math.floor((since - WATCHER_TURN_SECONDS) * KRAMPUS_WALK_FPS * (speed / WATCHER_WALK_SPEED));
        tick = frame * (cycle?.ticksPerFrame ?? 1);
      }
    }
    // Standing, he breathes: his chest rises, as the shaman's cloak does.
    const breath = animation === "idle" ? Math.sin((t * Math.PI * 2) / 3.6) : 0;
    this.figure.scale.set(KRAMPUS_SCALE * (1 - breath * 0.004), KRAMPUS_SCALE * (1 + breath * 0.012));
    this.eyes.alpha = eyes * (0.8 + 0.2 * Math.sin((t * Math.PI * 2) / 2.4));
    this.eyes.visible = eyes > 0.01;
    const sheet = this.sheet;
    if (!sheet) return;
    const cell = this.textures.frame(sheet, sheetColumn(sheet, heading), frameRow(sheet, animation, tick));
    if (!cell) {
      this.body.visible = false;
      this.rimLayer.visible = false;
      return;
    }
    if (this.body.texture !== cell) this.body.texture = cell;
    const anchor = anchorOffset(sheet);
    this.body.position.set(anchor.x, anchor.y);
    this.body.visible = true;
    this.rim.forEach((copy, k) => {
      if (copy.texture !== cell) copy.texture = cell;
      const [dx, dy] = RIM_OFFSETS[k]!;
      copy.position.set(anchor.x + dx, anchor.y + dy);
    });
    this.rimLayer.visible = true;
  }

  /** Whether his sheet is in: until then only his eyes would show, so the scene waits a moment for it. */
  get ready(): boolean {
    const sheet = this.sheet;
    return !sheet || this.textures.frame(sheet, sheetColumn(sheet, KRAMPUS_FACING), frameRow(sheet, "idle", 0)) !== null;
  }

  destroy(): void {
    this.view.destroy({ children: true });
    this.textures.destroy();
  }
}

/** Seconds since the walk began (its turn first), 0 before. */
const walkedSeconds = (t: number): number => Math.max(0, t - WATCHER_FADE_IN_SECONDS - WATCHER_STAND_SECONDS);
