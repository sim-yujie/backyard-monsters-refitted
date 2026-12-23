import { Geometry } from "pixi.js";
import { lapSize, lapsIn, LAP_ZERO, type Lap } from "../wrap";
import type { CellRange } from "../zones";

/**
 * The quad a painted layer's shader draws on: the world with a margin, as before, and near the
 * world's edge every lap in view (`wrap.ts`). The shaders work in view positions and read each
 * cell's facts at its real cell, so one quad draws both sides of the edge with no seam.
 */
export class LapQuad {
  readonly geometry: Geometry;
  private key = "0,0,0,0";

  constructor(
    private readonly x0: number,
    private readonly y0: number,
    private readonly x1: number,
    private readonly y1: number,
  ) {
    this.geometry = new Geometry({
      attributes: { aPosition: this.corners(LAP_ZERO, LAP_ZERO) },
      indexBuffer: [0, 1, 2, 0, 2, 3],
    });
  }

  /** Covers the laps a range of view cells touches; cheap to call every frame. */
  cover(range: CellRange): void {
    const laps = lapsIn(range);
    const first = laps[0] ?? LAP_ZERO;
    const last = laps[laps.length - 1] ?? LAP_ZERO;
    const key = `${first.col},${first.row},${last.col},${last.row}`;
    if (key === this.key) return;
    this.key = key;
    const buffer = this.geometry.getBuffer("aPosition");
    buffer.data = new Float32Array(this.corners(first, last));
  }

  private corners(first: Lap, last: Lap): number[] {
    const size = lapSize();
    const x0 = this.x0 + first.col * size.width;
    const y0 = this.y0 + first.row * size.height;
    const x1 = this.x1 + last.col * size.width;
    const y1 = this.y1 + last.row * size.height;
    return [x0, y0, x1, y0, x1, y1, x0, y1];
  }
}
