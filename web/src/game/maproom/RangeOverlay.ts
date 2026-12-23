import { Container, Graphics } from "pixi.js";
import { WORLD_HEIGHT, WORLD_WIDTH } from "@/config";
import { mapRoomGrid } from "@/game/HexGrid";
import {
  NEIGHBOUR_EDGES,
  rangeEdges,
  reachableCells,
  type RangeEdge,
  type RangeSource,
} from "./attackRange";
import { RANGE_COLOUR } from "./cellVisuals";
import { liftCorners } from "./ground";
import { LapCopies } from "./lapCopies";
import { LAP_ZERO, lapSize, type Lap } from "./wrap";

/**
 * The player's attack range drawn over the map (issue #177): a line round
 * every cell a flinger of theirs reaches, the cells inside it faintly lit and
 * the rest of the world dimmed.
 *
 * The cells come from `attackRange.ts`, which measures with the rule the
 * Attack button and the server use, so the line cannot promise a cell the
 * button would refuse.
 *
 * Built once per change of the player's flingers, not per frame: the dim is
 * one rectangle over the whole world with the reachable cells cut out of it by
 * an inverse mask, and only the line's width follows the zoom.
 */

/** How dark the out-of-reach world goes, and how bright the inside glows. */
const DIM_COLOUR = 0x05080c;
const DIM_ALPHA = 0.45;
const INSIDE_ALPHA = 0.1;

/** The line is this many screen pixels wide at every zoom. */
const LINE_PX = 3;

export class RangeOverlay {
  readonly container = new Container();

  private readonly dim = new Graphics();
  private readonly hole = new Graphics();
  private readonly inside = new Graphics();
  private readonly line = new Graphics();
  /** The three above on every lap in view: the range goes on across the world's edge (`wrap.ts`). */
  private readonly copies = [this.hole, this.inside, this.line].map(
    (layer) => new LapCopies((index) => (index === 0 ? layer : new Graphics(layer.context))),
  );
  private laps: readonly Lap[] = [LAP_ZERO];

  private edges: RangeEdge[] = [];
  private zoom = 1;
  /** The zoom the line was last stroked for. */
  private lineZoom = 0;
  /** The last sources drawn, as a key, so an unchanged set is not rebuilt. */
  private drawnKey = "";
  private sources: readonly RangeSource[] | null = null;
  /** Set when cells' heights have landed since the range was drawn. */
  private stale = false;

  /**
   * How far each cell is drawn from its spot (`ground.ts`), so the range lies
   * on the raised ground rather than under it. Flat until the renderer sets it.
   */
  liftOf: (col: number, row: number) => number = () => 0;

  constructor() {
    this.container.interactiveChildren = false;
    this.container.visible = false;

    this.fitGrid();
    const [hole, inside, line] = this.copies;
    this.dim.setMask({ mask: hole!.container, inverse: true });

    this.container.addChild(hole!.container, this.dim, inside!.container, line!.container);
  }

  /**
   * Sizes the dim to the world grid, again once the map knows the world's hex
   * shape (`setHexShape`): a cell's width of margin all round, so the dim
   * reaches past the art. Near the world's edge it covers every lap in view.
   */
  fitGrid(): void {
    const bounds = mapRoomGrid.worldBounds(WORLD_WIDTH, WORLD_HEIGHT);
    const size = lapSize();
    const first = this.laps[0] ?? LAP_ZERO;
    const last = this.laps[this.laps.length - 1] ?? LAP_ZERO;
    this.dim
      .clear()
      .rect(
        first.col * size.width - mapRoomGrid.cellWidth,
        first.row * size.height - mapRoomGrid.cellHeight,
        (last.col - first.col) * size.width + bounds.width * 1.1,
        (last.row - first.row) * size.height + bounds.height * 1.1,
      )
      .fill({ color: DIM_COLOUR, alpha: DIM_ALPHA });
  }

  /** Stands the range on the laps in view. Cheap to call every frame. */
  showLaps(laps: readonly Lap[]): void {
    let changed = false;
    for (const copies of this.copies) changed = copies.show(laps) || changed;
    if (!changed) return;
    this.laps = laps;
    this.fitGrid();
  }

  /** Shows the range of these flingers, or hides the overlay for null. */
  show(sources: readonly RangeSource[] | null): void {
    if (!sources) {
      this.container.visible = false;
      return;
    }
    this.container.visible = true;
    this.sources = sources;

    const key = sources.map((one) => `${one.col},${one.row},${one.reach}`).join(";");
    if (key === this.drawnKey) {
      if (this.lineZoom !== this.zoom) this.drawLine();
      return;
    }
    this.drawnKey = key;

    const cells = reachableCells(sources);
    this.hole.clear();
    this.inside.clear();
    const corners: number[] = [];
    for (const cellKey of cells) {
      const col = Math.floor(cellKey / WORLD_HEIGHT);
      const row = cellKey % WORLD_HEIGHT;
      liftCorners(mapRoomGrid.writeCellCorners(col, row, corners), this.liftOf(col, row));
      this.hole.poly(corners.slice());
      this.inside.poly(corners.slice());
    }
    this.hole.fill({ color: 0xffffff });
    this.inside.fill({ color: RANGE_COLOUR, alpha: INSIDE_ALPHA });

    this.edges = rangeEdges(cells);
    this.drawLine();
  }

  /** Cells' heights changed: the range is redrawn on the next `flush`. */
  invalidate(): void {
    this.stale = true;
  }

  /** Redraws the range once if heights landed since it was drawn, at most once a frame. */
  flush(): void {
    if (!this.stale) return;
    this.stale = false;
    if (!this.container.visible || !this.sources) return;
    this.drawnKey = "";
    this.show(this.sources);
  }

  /** The line keeps its screen width as the map zooms. */
  setZoom(zoom: number): void {
    if (zoom === this.zoom) return;
    this.zoom = zoom;
    if (this.container.visible) this.drawLine();
  }

  private drawLine(): void {
    this.lineZoom = this.zoom;
    this.line.clear();
    if (this.edges.length === 0) return;
    const corners: number[] = [];
    for (const { col, row, side } of this.edges) {
      liftCorners(mapRoomGrid.writeCellCorners(col, row, corners), this.liftOf(col, row));
      const [a, b] = NEIGHBOUR_EDGES[side]!;
      this.line.moveTo(corners[a * 2]!, corners[a * 2 + 1]!);
      this.line.lineTo(corners[b * 2]!, corners[b * 2 + 1]!);
    }
    this.line.stroke({
      width: LINE_PX / this.zoom,
      color: RANGE_COLOUR,
      cap: "round",
      join: "round",
    });
  }
}
