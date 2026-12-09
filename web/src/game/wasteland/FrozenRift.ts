import { Assets, Container, Graphics, Sprite, type Texture } from "pixi.js";
import { artUrl } from "@/artUrl";
import { classicLook } from "@/game/classicLook";
import { depthKey, yardToWorld, type YardBounds } from "@/game/yard/YardGrid";
import { RIFT_ART, RIFT_MIRRORED, RIFT_SPOT, type RiftArt, type RiftTake } from "./riftSpot";

export { RIFT_SPOT, RIFT_TAP, riftTake, riftYardMargin } from "./riftSpot";

/** The Frostmaw portal drawn in the yard: its painted take, with a cold glow breathing at its foot (`riftSpot.ts`). */
export class FrozenRift {
  readonly view = new Container();
  private readonly shadow = new Graphics();
  private readonly glow = new Graphics();
  private readonly top = new Sprite();
  private destroyed = false;

  constructor(take: RiftTake, classic: boolean = classicLook()) {
    this.view.eventMode = "none";
    // Its contact shadow, then a cold glow spilling out at its foot.
    this.view.addChild(this.shadow);
    // Soft edges without a filter: rings of falling strength.
    for (let i = 0; i < 5; i++) {
      const k = 1 - i * 0.14;
      this.shadow.ellipse(4, 0, 160 * k, 42 * k).fill({ color: 0x0a1a24, alpha: 0.07 });
    }
    for (let i = 0; i < 4; i++) {
      const k = 1 - i * 0.2;
      this.glow.ellipse(10, 4, 90 * k, 22 * k).fill({ color: 0x7fe0ff, alpha: 0.06 });
    }
    this.top.visible = false;
    this.view.addChild(this.glow, this.top);
    const art = RIFT_ART[take][classic ? "classic" : "modern"];
    // Mirrored round the spot, shadow and glow with it, so the mouth faces the yard (`RIFT_MIRRORED`).
    if (RIFT_MIRRORED.has(take)) this.view.scale.x = -1;
    void this.paint(art);
  }

  /** Puts it at its spot in the yard drawn with `bounds`. */
  place(bounds: YardBounds): void {
    const world = yardToWorld(bounds, RIFT_SPOT.x, RIFT_SPOT.y);
    this.view.position.set(world.x, world.y);
    this.view.zIndex = depthKey(Math.floor(world.x), Math.floor(world.y), 0) * 8;
  }

  /** One frame, `t` seconds in: the cold glow at its foot breathes. */
  pose(t: number): void {
    this.glow.alpha = 0.55 + 0.35 * Math.sin(t * 2.1);
  }

  destroy(): void {
    this.destroyed = true;
    this.view.destroy({ children: true });
  }

  private async paint(art: RiftArt): Promise<void> {
    let texture: Texture;
    try {
      texture = await Assets.load<Texture>(artUrl(`/assets/buildings/frostportal/${art.file}`));
    } catch (error) {
      console.error("The Frostmaw portal's art did not load:", art.file, error);
      return;
    }
    if (this.destroyed) return;
    this.top.texture = texture;
    this.top.position.set(art.x, art.y);
    this.top.visible = true;
  }
}
