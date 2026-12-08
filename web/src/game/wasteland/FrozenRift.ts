import { Container, Graphics } from "pixi.js";
import { depthKey, yardToWorld, type YardBounds } from "@/game/yard/YardGrid";
import type { WastelandLook } from "@/ui/wasteland/WastelandScreen";

/**
 * The Frozen Rift (Frostmaw's Christmas event): opens at the yard's north
 * corner once the chain's step 5 has landed, and stays till the event ends.
 * A tap on it opens the Frozen Wasteland's map
 * (`game/yard/plugins/frostChain.ts`).
 *
 * PROTOTYPE drawings, one per map look (neon r1), drawn here with no new
 * art; the owner's pick gets painted art later:
 * - `a` a glacial fissure in the lawn with crystal shards;
 * - `b` a standing ice archway round a cyan vortex;
 * - `c` a flat six-pointed frost mirror, the snowflake's own shape;
 * - `d` a snowdrift breach with a Frostmaw ice-spear banner.
 */

/** Yard units outside the plot's border. */
export const RIFT_OUTSIDE = 50;
/** How far down the north-west border from the top corner, as a share of it. */
export const RIFT_ALONG = 0.25;

/**
 * The rift's spot: just outside the plot's north-west border, a quarter of
 * the way down from the top corner (the diamond's top is `(-w/2, -h/2)`, its
 * left `(-w/2, h/2)`, `YardGrid.yardBounds`). The mirror of the watcher's
 * spot on the north-east border (`raid/frostChain.ts` `watcherSpot`): the
 * top corner itself sits under the HUD and past where the camera may pan.
 */
export const riftSpot = (yardWidth: number, yardHeight: number): { x: number; y: number } => ({
  x: -yardWidth / 2 - RIFT_OUTSIDE,
  y: -yardHeight / 2 + yardHeight * RIFT_ALONG,
});

/** Its tap box round the spot, in world px: wide and tall enough for a finger at any zoom we allow. */
export const RIFT_TAP = { left: -70, right: 70, top: -110, bottom: 40 } as const;

const ICE = 0xbfe9ff;
const CYAN = 0x5fd6ff;
const DEEP = 0x14324f;
const WHITE = 0xffffff;

export class FrozenRift {
  readonly view = new Container();
  private readonly glow = new Graphics();
  private readonly body = new Graphics();
  private readonly spin = new Graphics();

  constructor(private readonly look: WastelandLook) {
    this.view.eventMode = "none";
    this.view.addChild(this.glow, this.body, this.spin);
    this.draw();
  }

  /** Puts it at its spot in the yard drawn with `bounds`. */
  place(bounds: YardBounds): void {
    const spot = riftSpot(bounds.yardWidth, bounds.yardHeight);
    const world = yardToWorld(bounds, spot.x, spot.y);
    this.view.position.set(world.x, world.y);
    this.view.zIndex = depthKey(Math.floor(world.x), Math.floor(world.y), 0) * 8;
  }

  /** One frame, `t` seconds in: the glow breathes, the vortex or runes turn. */
  pose(t: number): void {
    this.glow.alpha = 0.55 + 0.35 * Math.sin(t * 2.1);
    if (this.look === "b") this.spin.rotation = t * 0.9;
    else if (this.look === "c") this.spin.alpha = 0.45 + 0.45 * Math.sin(t * 1.6);
    else if (this.look === "d") this.spin.skew.x = Math.sin(t * 5) * 0.12;
    else this.spin.alpha = 0.5 + 0.4 * Math.sin(t * 3.1);
  }

  destroy(): void {
    this.view.destroy({ children: true });
  }

  private draw(): void {
    const { glow, body, spin } = this;
    switch (this.look) {
      case "a": {
        // A jagged fissure across the lawn, shards along its lips.
        glow.ellipse(0, 0, 74, 30).fill({ color: CYAN, alpha: 0.35 });
        body
          .poly([-62, 4, -40, -6, -22, 2, -4, -10, 14, -2, 34, -12, 60, -4, 36, 6, 16, 2, -2, 10, -24, 6, -42, 10])
          .fill({ color: DEEP })
          .stroke({ color: ICE, width: 2 });
        for (const [x, y, h] of [[-48, 0, 22], [-20, -4, 30], [8, -8, 26], [40, -8, 34], [52, 2, 18]] as const) {
          body.poly([x - 6, y, x, y - h, x + 6, y]).fill({ color: ICE, alpha: 0.9 }).stroke({ color: WHITE, width: 1 });
        }
        spin.poly([-40, 2, -4, -4, 34, -6, 14, 0, -2, 4]).fill({ color: CYAN, alpha: 0.9 });
        break;
      }
      case "b": {
        // A standing ice arch round a turning vortex.
        glow.ellipse(0, -46, 48, 58).fill({ color: CYAN, alpha: 0.3 });
        body.ellipse(0, 4, 56, 16).fill({ color: WHITE, alpha: 0.6 });
        body.poly([-46, 4, -52, -50, -30, -96, 0, -108, 30, -96, 52, -50, 46, 4, 32, 4, 36, -48, 20, -84, 0, -92, -20, -84, -36, -48, -32, 4])
          .fill({ color: ICE })
          .stroke({ color: DEEP, width: 2 });
        spin.position.set(0, -44);
        for (let i = 0; i < 3; i++) spin.circle(0, 0, 30 - i * 9).stroke({ color: i === 1 ? WHITE : CYAN, width: 4, alpha: 0.9 });
        spin.moveTo(-28, 0).lineTo(28, 0).stroke({ color: WHITE, width: 2, alpha: 0.6 });
        break;
      }
      case "c": {
        // A flat six-pointed frost mirror, seen in the yard's tilt.
        glow.ellipse(0, 0, 80, 40).fill({ color: CYAN, alpha: 0.28 });
        const star = (r: number, inner: number): number[] =>
          Array.from({ length: 12 }, (_, i) => {
            const a = (Math.PI / 6) * i;
            const d = i % 2 === 0 ? r : r * inner;
            return [Math.cos(a) * d, Math.sin(a) * d * 0.5];
          }).flat();
        body.poly(star(66, 0.45)).fill({ color: ICE, alpha: 0.95 }).stroke({ color: WHITE, width: 2 });
        body.poly(star(40, 0.5)).fill({ color: DEEP, alpha: 0.85 });
        for (let i = 0; i < 6; i++) {
          const a = (Math.PI / 3) * i;
          spin.moveTo(0, 0).lineTo(Math.cos(a) * 60, Math.sin(a) * 30).stroke({ color: CYAN, width: 3 });
        }
        break;
      }
      default: {
        // A snowdrift breach and a leaning ice-spear banner.
        glow.ellipse(0, 0, 62, 26).fill({ color: CYAN, alpha: 0.3 });
        body.ellipse(0, 2, 60, 20).fill({ color: WHITE, alpha: 0.95 });
        body.ellipse(0, 0, 32, 10).fill({ color: DEEP });
        body.moveTo(28, 4).lineTo(40, -104).stroke({ color: 0x6b4a2b, width: 5 });
        body.poly([40, -104, 46, -122, 34, -106]).fill({ color: ICE });
        spin.position.set(40, -100);
        spin.poly([0, 0, 40, 8, 30, 18, 44, 30, 0, 34]).fill({ color: 0x9fe2ff }).stroke({ color: DEEP, width: 2 });
        break;
      }
    }
  }
}
