import { Container } from "pixi.js";
import { LAP_ZERO, lapOffset, lapSize, type Lap } from "./wrap";

/**
 * One map-wide layer (the far raster, the attack range, the outlines) seen on every lap in view
 * (`wrap.ts`): the layer itself, and near the world's edge up to three more objects sharing its
 * picture (one texture or one `GraphicsContext`), so nothing is drawn up or uploaded twice. Away
 * from the edge only the layer itself is there, where it always was.
 */
export class LapCopies {
  readonly container = new Container();
  private readonly copies: Container[] = [];
  private key = "";

  /** `make(index)` gives the layer itself for 0, and another object showing the same picture after. */
  constructor(private readonly make: (index: number) => Container) {
    this.show([LAP_ZERO]);
  }

  /** Stands the layer on these laps. Cheap to call every frame; true when they changed. */
  show(laps: readonly Lap[]): boolean {
    // The lap's size too: it changes once the map knows the world's hex shape.
    const size = lapSize();
    const key = `${size.width}x${size.height}:${laps.map((lap) => `${lap.col},${lap.row}`).join(";")}`;
    if (key === this.key) return false;
    this.key = key;
    while (this.copies.length < laps.length) {
      // Each in a container of its own, so the layer keeps its own place and scale.
      const stand = new Container();
      stand.addChild(this.make(this.copies.length));
      this.copies.push(stand);
      this.container.addChild(stand);
    }
    this.copies.forEach((stand, index) => {
      const lap = laps[index];
      stand.visible = lap !== undefined;
      if (!lap) return;
      const at = lapOffset(lap);
      stand.position.set(at.x, at.y);
    });
    return true;
  }
}
