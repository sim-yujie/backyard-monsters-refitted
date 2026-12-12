import { Container, Graphics, Text } from "pixi.js";
import { depthKey, yardToWorld, type YardBounds } from "@/game/yard/YardGrid";
import { pitCentreFor } from "./pitText";

/**
 * Moloch's Pit on the Inferno yard (beta 12), north of the plot.
 *
 * ┌──────────────────────────────────────────────────────────────────────┐
 * │ PLACEHOLDER LOOK: plain shapes until the owner picks the pit's art   │
 * │ on the desk (neon art-directs, sol paints, Modern and Classic).      │
 * │ Swap `paint` for the picked art's sprites; the spot, tap and states  │
 * │ stay.                                                                │
 * └──────────────────────────────────────────────────────────────────────┘
 *
 * Sealed: a rock lid with glowing cracks. Open: a dark shaft with lava light.
 * Like the cave it is no building of the save, so it stands among the
 * buildings as a guest (`YardRenderer.standAmongBuildings`).
 */
export class PitSprite {
  readonly view = new Container();
  private readonly art = new Graphics();
  /** Its name over it, so it reads as a place to tap (astra r1). */
  private readonly label = new Text({
    text: "",
    // The yard's own label face (`YardJobBars`); sharp when zoomed in.
    style: { fontFamily: "Titan One, sans-serif", fontSize: 22, fill: 0xffe2b8, stroke: { color: 0x2a0f08, width: 5 } },
    resolution: 2,
  });
  private bounds: YardBounds | null = null;
  private open = false;

  constructor(open: boolean) {
    this.view.eventMode = "none";
    this.label.anchor.set(0.5, 1);
    this.label.position.set(0, -92);
    this.view.addChild(this.art, this.label);
    this.setOpen(open);
  }

  /** Puts the pit on the grass: its spot in this yard's world. */
  place(bounds: YardBounds): void {
    if (bounds === this.bounds) return;
    this.bounds = bounds;
    const spot = pitCentreFor(bounds.yardWidth, bounds.yardHeight);
    const centre = yardToWorld(bounds, spot.x, spot.y);
    this.view.position.set(centre.x, centre.y);
    // Far behind every building, as the cave.
    this.view.zIndex = depthKey(centre.x, centre.y, 0) * 8;
  }

  setOpen(open: boolean): void {
    this.open = open;
    this.label.text = open ? "Moloch's Pit" : "Moloch's Pit · sealed";
    this.paint();
  }

  /** Whether a world point is on the pit's picture. */
  contains(worldX: number, worldY: number): boolean {
    const x = worldX - this.view.x;
    const y = worldY - this.view.y;
    // The ellipse of the rim, a little generous for fingers.
    return (x * x) / (175 * 175) + ((y + 10) * (y + 10)) / (100 * 100) <= 1;
  }

  destroy(): void {
    this.view.destroy({ children: true });
  }

  private paint(): void {
    const g = this.art;
    g.clear();
    // Ground shadow and scorched ring.
    g.ellipse(0, 6, 170, 88).fill({ color: 0x120604, alpha: 0.55 });
    // Rocky rim: a few broken stones round the mouth.
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2;
      const x = Math.cos(a) * 140;
      const y = Math.sin(a) * 72 - 6;
      const s = 18 + ((i * 7) % 11);
      g.ellipse(x, y, s * 1.25, s * 0.8).fill(i % 2 ? 0x3a2a24 : 0x4a362c);
    }
    g.ellipse(0, -6, 128, 64).fill(0x2b1c17);
    if (this.open) {
      // The shaft: dark, with lava light far down.
      g.ellipse(0, -2, 112, 54).fill(0x070202);
      g.ellipse(0, 8, 74, 32).fill({ color: 0xff5a1a, alpha: 0.35 });
      g.ellipse(0, 12, 42, 18).fill({ color: 0xffb347, alpha: 0.55 });
      // A ledge path down the near side.
      g.moveTo(-90, 18).lineTo(-30, 30).lineTo(30, 20).stroke({ color: 0x5a4034, width: 6, alpha: 0.9 });
    } else {
      // The lid: a stone slab with glowing cracks.
      g.ellipse(0, -6, 112, 54).fill(0x5c4a40);
      g.ellipse(0, -10, 96, 44).fill(0x6b574b);
      const cracks: [number, number][][] = [
        [[-70, -10], [-30, -2], [0, -18], [36, -4], [78, -14]],
        [[-10, -40], [-4, -18], [8, 6], [0, 28]],
        [[30, -32], [24, -10], [50, 10]],
      ];
      for (const line of cracks) {
        g.moveTo(line[0]![0], line[0]![1]);
        for (const [x, y] of line.slice(1)) g.lineTo(x, y);
        g.stroke({ color: 0xff6a1f, width: 4, alpha: 0.9 });
      }
      // Moloch's seal in the middle.
      g.circle(0, -10, 16).stroke({ color: 0xffa03a, width: 3, alpha: 0.95 });
    }
  }
}
