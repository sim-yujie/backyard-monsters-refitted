import { CanvasSource, Container, Sprite, Texture } from "pixi.js";
import type { LeavingLook } from "./riftLeaving";

/**
 * The squall that takes the Frostmaw portal (`riftLeaving.ts`): soft puffs of
 * snow streaming over it down the wind, thicker and thicker until they hide
 * it, then thinning out, and the mound of snow they leave. Drawn round the portal's spot,
 * world px, over the portal and among the yard's buildings.
 */

/** The middle of the squall over the spot: the painted portal's own middle. */
const MIDDLE = { x: 0, y: -105 } as const;
/** Down the wind, as Frostmaw's storm blows. */
const WIND = { x: 0.956, y: 0.292 } as const;
const WIND_ANGLE = Math.atan2(WIND.y, WIND.x);
/** How far a puff blows, along the wind, and how wide the squall is across it, px either side. */
const ALONG = 330;
const ACROSS = 185;
const PUFFS = 130;
const VEIL_PUFFS = 60;
/** The mound's size, world px. */
const MOUND = { width: 330, height: 120 } as const;
const PUFF_PX = 128;

let puffTexture: Texture | null = null;

/** One soft round puff, white in the middle, nothing at its edge. */
const puff = (): Texture => {
  if (puffTexture) return puffTexture;
  const canvas = document.createElement("canvas");
  canvas.width = PUFF_PX;
  canvas.height = PUFF_PX;
  const context = canvas.getContext("2d");
  if (!context) return Texture.EMPTY;
  const half = PUFF_PX / 2;
  const gradient = context.createRadialGradient(half, half, 0, half, half, half);
  gradient.addColorStop(0, "rgba(255,255,255,1)");
  gradient.addColorStop(0.45, "rgba(255,255,255,0.85)");
  gradient.addColorStop(0.75, "rgba(255,255,255,0.3)");
  gradient.addColorStop(1, "rgba(255,255,255,0)");
  context.fillStyle = gradient;
  context.fillRect(0, 0, PUFF_PX, PUFF_PX);
  puffTexture = new Texture({ source: new CanvasSource({ resource: canvas }) });
  return puffTexture;
};

let moundTexture: Texture | null = null;

/** The snow left where the portal stood: a low uneven mound, lit from the left, soft at its foot. */
const mound = (): Texture => {
  if (moundTexture) return moundTexture;
  const { width, height } = MOUND;
  const canvas = document.createElement("canvas");
  canvas.width = width * 2;
  canvas.height = height * 2;
  const context = canvas.getContext("2d");
  if (!context) return Texture.EMPTY;
  context.scale(2, 2);
  // Its shade on the ground, down and to the right as the yard's own shadows fall.
  context.filter = "blur(9px)";
  context.fillStyle = "rgba(38,52,74,0.42)";
  context.beginPath();
  context.ellipse(width * 0.53, height - 34, width * 0.4, 17, 0.03, 0, Math.PI * 2);
  context.fill();
  /** One heap: its middle, half its width, its top and its foot. */
  const heap = (cx: number, half: number, top: number, foot: number, light: string, shade: string): void => {
    const fill = context.createLinearGradient(cx - half * 0.5, top, cx + half * 0.5, foot);
    fill.addColorStop(0, light);
    fill.addColorStop(1, shade);
    context.fillStyle = fill;
    context.beginPath();
    context.moveTo(cx - half, foot - 22);
    context.bezierCurveTo(cx - half * 0.55, foot - 34, cx - half * 0.45, top, cx - half * 0.05, top);
    context.bezierCurveTo(cx + half * 0.4, top, cx + half * 0.55, foot - 36, cx + half, foot - 20);
    context.bezierCurveTo(cx + half * 0.75, foot, cx - half * 0.7, foot + 4, cx - half, foot - 22);
    context.fill();
  };
  context.filter = "blur(4px)";
  heap(width * 0.7, 88, 46, height - 30, "#dfe9f2", "#8496ae");
  heap(width * 0.29, 92, 54, height - 26, "#eef5fa", "#8d9fb6");
  context.filter = "blur(3px)";
  heap(width * 0.47, 118, 20, height - 14, "#fbfdff", "#8b9db4");
  heap(width * 0.62, 62, 62, height - 12, "#eaf2f8", "#8fa1b8");
  heap(width * 0.36, 48, 72, height - 10, "#f4f9fc", "#97a8bd");
  // The hollows and crusts of drifted snow, only on the snow itself.
  context.globalCompositeOperation = "source-atop";
  context.filter = "blur(2px)";
  for (let i = 0; i < 70; i++) {
    context.fillStyle = noise(i, 11) < 0.5 ? "rgba(255,255,255,0.22)" : "rgba(96,116,144,0.16)";
    context.beginPath();
    context.ellipse(noise(i, 12) * width, 20 + noise(i, 13) * (height - 34), 6 + noise(i, 14) * 16, 2 + noise(i, 15) * 3, 0.2, 0, Math.PI * 2);
    context.fill();
  }
  moundTexture = new Texture({ source: new CanvasSource({ resource: canvas, resolution: 2 }) });
  return moundTexture;
};

/** A steady "random" 0-1 for puff `index`, so the squall is the same each time. */
const noise = (index: number, salt: number): number => {
  const x = Math.sin(index * 127.1 + salt * 311.7) * 43758.5453;
  return x - Math.floor(x);
};

interface Puff {
  readonly sprite: Sprite;
  /** Across the wind, -1 to 1: thick in the middle, thin at the sides. */
  readonly across: number;
  /** Where in its flight it is at the start, 0-1, and how long a flight takes, seconds. */
  readonly phase: number;
  readonly flight: number;
  readonly size: number;
  /** It blows once the squall is this strong, 0-1. */
  readonly from: number;
  /** How far its flight reaches and how solid it is: the squall's own, or the storm's wide, thin veil over the whole screen. */
  readonly spread: number;
  readonly solid: number;
}

const ease = (t: number): number => t * t * (3 - 2 * t);
const clamp = (t: number): number => Math.max(0, Math.min(1, t));

export class RiftSnow {
  readonly view = new Container();
  private readonly puffs: Puff[] = [];
  private readonly mound = new Sprite(mound());

  /** @param still - The calm scene: the cloud hangs still, and leaves no mound. */
  constructor(private readonly still: boolean) {
    this.view.eventMode = "none";
    this.mound.anchor.set(0.5, 0.78);
    this.mound.position.set(0, 14);
    this.mound.visible = false;
    this.view.addChild(this.mound);
    // The calm cloud is the squall alone, thinner.
    for (let i = 0; i < PUFFS + (still ? 0 : VEIL_PUFFS); i++) {
      const veil = i >= PUFFS;
      const sprite = new Sprite(puff());
      sprite.anchor.set(0.5);
      sprite.rotation = WIND_ANGLE;
      sprite.tint = [0xffffff, 0xe6eff7, 0xcfddea][Math.floor(noise(i, 5) * 3)]!;
      sprite.alpha = 0;
      this.view.addChild(sprite);
      this.puffs.push({
        sprite,
        across: noise(i, 1) + noise(i, 2) - 1,
        phase: noise(i, 3),
        flight: 1.3 + noise(i, 4) * 0.9,
        size: 0.75 + noise(i, 6) * 0.7,
        // The veil's puffs last, spread over the whole flight.
        from: veil ? 0.25 + noise(i, 8) * 0.4 : (i / PUFFS) * 0.8,
        spread: veil ? 3.4 : 1,
        solid: veil ? 0.42 : 0.8,
      });
    }
  }

  /** The squall at `t` seconds, looking `look`. */
  pose(t: number, look: LeavingLook): void {
    this.mound.visible = !this.still && look.drift > 0;
    this.mound.scale.set(0.8 + 0.2 * look.drift, Math.max(0.01, 0.25 + 0.75 * look.drift));
    this.mound.alpha = Math.min(1, look.drift * 1.5);
    // Slow to come, so the portal is seen going.
    const strength = look.gather ** 2 * (1 - look.blow);
    for (const one of this.puffs) {
      const { sprite } = one;
      const flown = this.still ? one.phase : (t / one.flight + one.phase) % 1;
      const along = (flown - 0.5) * 2 * ALONG * one.spread * (1 - one.across * one.across * 0.4);
      const side = one.across * ACROSS * one.spread;
      sprite.position.set(MIDDLE.x + WIND.x * along - WIND.y * side, MIDDLE.y + WIND.y * along + WIND.x * side);
      const grown = one.size * (0.8 + flown * 0.5) * (one.spread > 1 ? 2.6 : 1);
      sprite.scale.set(grown * (this.still ? 2.2 : 1.9), grown * (this.still ? 1.5 : 0.95));
      // Thin where it comes from and where it goes, thick over the portal.
      const thick = Math.sin(Math.PI * flown) ** 1.5 * (1 - one.across * one.across);
      sprite.alpha = (this.still ? 0.16 : one.solid) * thick * (this.still ? ease(strength) : ease(clamp((strength - one.from) / 0.2)));
    }
  }

  destroy(): void {
    this.view.destroy({ children: true });
  }
}
