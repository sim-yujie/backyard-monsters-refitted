import { WORLD_HEIGHT, WORLD_WIDTH } from "@/config";
import type { OffsetCell } from "@/game/HexGrid";
import { RELATION_ALLIANCE_COLOUR, RELATION_ATTACKER_COLOUR } from "@/game/maproom/cellVisuals";
import { lapsIn, wrapInto } from "@/game/maproom/wrap";
import type { CellRange } from "@/game/maproom/zones";
import { cellNumber } from "@/game/maproom/rules/sightCells";
import type { SightSource } from "@/api/types";

/**
 * A world-scale locator.
 *
 * Drawn in *cell* space rather than world-pixel space, so the canvas is square
 * even though the hex grid is 1.5 times wider than it is tall. That makes the
 * viewport rectangle an actual rectangle and a click an exact cell, which is
 * the whole job: show where you are in 800 x 800 and let you go somewhere else.
 *
 * Colours are read from the CSS custom properties rather than hardcoded, so the
 * light theme works without a second palette here.
 */

const SIZE = 176;

/** Cells the keyboard marker moves per arrow press, and with Shift held. */
const KEY_STEP = 10;
const KEY_STEP_BIG = 50;

const ARROWS: Readonly<Record<string, readonly [number, number]>> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

/** How strongly the sight's two tints cover the ground. */
const OWN_TINT = 0.35;
const ALLY_TINT = 0.6;

/** The share of lit cells under each of the map's `size` x `size` pixels, 0 to 1, row by row. */
export const litShare = (cells: Uint8Array, size: number): Float32Array => {
  const lit = new Float32Array(size * size);
  const all = new Float32Array(size * size);
  for (let x = 0; x < WORLD_WIDTH; x++) {
    const px = Math.floor((x * size) / WORLD_WIDTH);
    for (let y = 0; y < WORLD_HEIGHT; y++) {
      const at = Math.floor((y * size) / WORLD_HEIGHT) * size + px;
      all[at]! += 1;
      lit[at]! += cells[cellNumber(x, y)]!;
    }
  }
  return lit.map((count, at) => count / Math.max(1, all[at]!));
};

export interface MinimapOptions {
  /** Called with the cell the player clicked. */
  onJump: (cell: OffsetCell) => void;
  /** Square world width in cells. Defaults to regular Map Room 2. */
  worldSize?: number;
}

export class Minimap {
  readonly element: HTMLCanvasElement;

  private readonly context: CanvasRenderingContext2D;
  private readonly scale: number;
  private readonly width: number;
  private readonly height: number;
  private readonly keyStep: number;
  /** Dominion's small world: the view may cover all of it. */
  private readonly small: boolean;

  private home: OffsetCell | null = null;
  private selected: OffsetCell | null = null;
  private viewport: CellRange | null = null;
  /** The tilted view's trapezoid, in cells; drawn instead of the rectangle when set. */
  private viewShape: readonly { col: number; row: number }[] | null = null;
  /** The viewer's own sight circles (#331), painted instead of the old "loaded zones" shading. */
  private sources: readonly SightSource[] = [];
  private visibleCells: readonly OffsetCell[] | null = null;
  /** The cells the alliance lights, and their picture at the map's size (made once per sight and colour). */
  private allyCells: Uint8Array | null = null;
  private allyPicture: { cells: Uint8Array; colour: string; canvas: HTMLCanvasElement } | null = null;
  /** The player's own outposts (#331): a dot each, like home's but smaller. */
  private outposts: readonly OffsetCell[] = [];
  /** Revealed attacker bases (#331): the player's own bases and outposts are never in this list (the scene already subtracts them). */
  private attackers: readonly OffsetCell[] = [];
  /**
   * The keyboard's marker (issue #153): where Enter or Space jumps to. It
   * starts on the viewport's centre each time the map takes focus, and the
   * arrow keys move it.
   */
  private cursor: OffsetCell | null = null;
  private dirty = true;

  constructor(options: MinimapOptions) {
    this.width = options.worldSize ?? WORLD_WIDTH;
    this.height = options.worldSize ?? WORLD_HEIGHT;
    this.scale = SIZE / this.width;
    this.keyStep = options.worldSize === undefined ? KEY_STEP : 1;
    this.small = options.worldSize !== undefined;
    this.element = document.createElement("canvas");
    this.element.className = "minimap";
    this.element.width = SIZE;
    this.element.height = SIZE;
    this.element.style.width = `${SIZE}px`;
    this.element.style.height = `${SIZE}px`;
    this.element.tabIndex = 0;
    this.element.title = "Click to jump";
    this.element.setAttribute("role", "button");
    this.element.setAttribute("aria-label", LABEL);

    const context = this.element.getContext("2d");
    if (!context) throw new Error("Could not get a 2D context for the minimap");
    this.context = context;

    this.element.addEventListener("pointerdown", (event) => {
      const rect = this.element.getBoundingClientRect();
      const cell = {
        col: clampInt((event.clientX - rect.left) * this.width / rect.width, this.width),
        row: clampInt((event.clientY - rect.top) * this.height / rect.height, this.height),
      };
      options.onJump(cell);
    });

    this.element.addEventListener("focus", () => {
      this.cursor = this.viewportCentre();
      this.dirty = true;
      this.draw();
    });
    this.element.addEventListener("blur", () => {
      this.cursor = null;
      this.element.setAttribute("aria-label", LABEL);
      this.dirty = true;
      this.draw();
    });
    this.element.addEventListener("keydown", (event) => {
      const arrow = ARROWS[event.key];
      if (arrow) {
        event.preventDefault();
        this.moveCursor(arrow[0], arrow[1], event.shiftKey ? Math.min(KEY_STEP_BIG, Math.ceil(this.width / 8)) : this.keyStep);
        return;
      }
      if (event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault();
      options.onJump(this.cursor ?? this.viewportCentre());
    });
  }

  setHome(cell: OffsetCell | null): void {
    this.home = cell;
    this.dirty = true;
  }

  setSelected(cell: OffsetCell | null): void {
    this.selected = cell;
    this.dirty = true;
  }

  setViewport(range: CellRange): void {
    this.viewport = range;
    this.dirty = true;
  }

  /**
   * The view box as four corners in cells, clockwise from top-left, when the
   * view is not a rectangle: the tilted map (MR2 look plan step 4) sees a
   * trapezoid, wider at the far top. Null goes back to the rectangle.
   */
  setViewShape(corners: readonly { col: number; row: number }[] | null): void {
    if (sameCorners(corners, this.viewShape)) return;
    this.viewShape = corners;
    this.dirty = true;
  }

  /** The viewer's fog of war sight (#331), two tints: their own circles, and every cell the alliance lights. */
  setSight(sources: readonly SightSource[], allyCells: Uint8Array | null = null): void {
    if (sources === this.sources && allyCells === this.allyCells) return;
    this.sources = sources;
    this.allyCells = allyCells;
    this.dirty = true;
  }

  /** Dominion already has the complete, server-projected sight of its small world. */
  setVisibleCells(cells: readonly OffsetCell[]): void {
    this.visibleCells = cells;
    this.dirty = true;
  }

  /** The player's own outposts (#331), each a small dot beside home's. */
  setOutposts(outposts: readonly OffsetCell[]): void {
    this.outposts = outposts;
    this.dirty = true;
  }

  /** Revealed attacker bases (#331): own bases and outposts already excluded by the caller. */
  setAttackers(cells: readonly OffsetCell[]): void {
    this.attackers = cells;
    this.dirty = true;
  }

  /** Repaints if anything changed. Cheap enough to call every frame. */
  draw(): void {
    if (!this.dirty) return;
    this.dirty = false;

    const palette = this.palette();
    const context = this.context;

    context.clearRect(0, 0, SIZE, SIZE);
    context.fillStyle = palette.ground;
    context.fillRect(0, 0, SIZE, SIZE);

    // The viewer's fog of war sight (#331), instead of the old "loaded
    // zones" shading: own circles and alliance ground in two tints, so it is
    // obvious which parts of the world are visible and whose sight it is.
    if (this.visibleCells) {
      context.globalAlpha = OWN_TINT;
      context.fillStyle = palette.accent;
      for (const cell of this.visibleCells) {
        context.fillRect(cell.col * this.scale, cell.row * this.scale, this.scale, this.scale);
      }
    } else if (this.allyCells) {
      context.globalAlpha = ALLY_TINT;
      context.drawImage(this.allyGround(this.allyCells, palette.ally), 0, 0);
    }
    context.globalAlpha = OWN_TINT;
    if (!this.visibleCells) for (const source of this.sources) this.circle(source, palette.accent);
    context.globalAlpha = 1;

    context.strokeStyle = palette.border;
    context.lineWidth = 1;
    context.strokeRect(0.5, 0.5, SIZE - 1, SIZE - 1);

    if (this.home) this.dot(this.home, palette.accent, 3);
    for (const outpost of this.outposts) this.dot(outpost, palette.accent, 2);
    for (const cell of this.attackers) this.dot(cell, palette.attacker, 2.5);
    if (this.selected) this.dot(this.selected, palette.text, 2.5);
    if (this.cursor) this.marker(this.cursor, palette.accent);

    if (this.viewShape && this.viewShape.length > 2) {
      context.strokeStyle = palette.text;
      context.lineWidth = 1.5;
      context.beginPath();
      // Near the world's edge the box shows in two parts, at a corner in four: the same shape once
      // for each lap it reaches, cut off by the square's sides.
      for (const lap of lapsIn(boxOf(this.viewShape))) {
        this.viewShape.forEach((corner, index) => {
          const x = (corner.col - lap.col * WORLD_WIDTH) * this.scale;
          const y = (corner.row - lap.row * WORLD_HEIGHT) * this.scale;
          if (index === 0) context.moveTo(x, y);
          else context.lineTo(x, y);
        });
        context.closePath();
      }
      this.tint(palette.text, () => context.fill());
      context.stroke();
    } else if (this.viewport) {
      context.strokeStyle = palette.text;
      context.lineWidth = 1.5;
      for (const box of this.viewBoxes(this.viewport)) {
        const width = Math.max(box.width * this.scale, 3);
        const height = Math.max(box.height * this.scale, 3);
        this.tint(palette.text, () => context.fillRect(box.col * this.scale, box.row * this.scale, width, height));
        context.strokeRect(box.col * this.scale, box.row * this.scale, width, height);
      }
    }
  }

  /** The view's rectangle in cells, in parts where it crosses the world's edge (the canvas cuts off a lap's rest). */
  private viewBoxes(view: CellRange): { col: number; row: number; width: number; height: number }[] {
    if (this.small) {
      const rows = wrappedSpan(view.minRow, view.maxRow, this.height);
      return wrappedSpan(view.minCol, view.maxCol, this.width).flatMap(([left, right]) =>
        rows.map(([top, bottom]) => ({ col: left, row: top, width: right - left, height: bottom - top })),
      );
    }
    return lapsIn(view).map((lap) => ({
      col: view.minCol - lap.col * this.width,
      row: view.minRow - lap.row * this.height,
      width: view.maxCol - view.minCol + 1,
      height: view.maxRow - view.minRow + 1,
    }));
  }

  /** The view box's faint fill: in four corners the outlines alone read as a frame round the middle. */
  private tint(colour: string, fill: () => void): void {
    this.context.fillStyle = colour;
    this.context.globalAlpha = 0.3;
    fill();
    this.context.globalAlpha = 1;
  }

  mount(container: HTMLElement): this {
    container.append(this.element);
    return this;
  }

  destroy(): void {
    this.element.remove();
  }

  /** The keyboard marker: a ring with a cross, so it reads apart from the dots. */
  private marker(cell: OffsetCell, colour: string): void {
    const x = cell.col * this.scale;
    const y = cell.row * this.scale;
    const context = this.context;
    context.strokeStyle = colour;
    context.lineWidth = 1.5;
    context.beginPath();
    context.arc(x, y, 6, 0, Math.PI * 2);
    context.moveTo(x - 9, y);
    context.lineTo(x + 9, y);
    context.moveTo(x, y - 9);
    context.lineTo(x, y + 9);
    context.stroke();
  }

  private moveCursor(dx: number, dy: number, step: number): void {
    const from = this.cursor ?? this.viewportCentre();
    this.cursor = {
      col: wrapInt(from.col + dx * step, this.width),
      row: wrapInt(from.row + dy * step, this.height),
    };
    this.element.setAttribute("aria-label", `${LABEL} Marker at ${this.cursor.col}, ${this.cursor.row}.`);
    this.dirty = true;
    this.draw();
  }

  /** The middle of the viewport's rectangle, or the world's before there is one. */
  private viewportCentre(): OffsetCell {
    const view = this.viewport;
    if (!view) return { col: Math.floor(this.width / 2), row: Math.floor(this.height / 2) };
    return {
      col: wrapInt((view.minCol + view.maxCol) / 2, this.width),
      row: wrapInt((view.minRow + view.maxRow) / 2, this.height),
    };
  }

  private dot(cell: OffsetCell, colour: string, radius: number): void {
    this.context.beginPath();
    this.context.arc(cell.col * this.scale, cell.row * this.scale, radius, 0, Math.PI * 2);
    this.context.fillStyle = colour;
    this.context.fill();
  }

  /** The alliance's ground as a picture, each pixel as solid as its share of lit cells. */
  private allyGround(cells: Uint8Array, colour: string): HTMLCanvasElement {
    if (this.allyPicture?.cells === cells && this.allyPicture.colour === colour) return this.allyPicture.canvas;
    const canvas = document.createElement("canvas");
    canvas.width = SIZE;
    canvas.height = SIZE;
    const context = canvas.getContext("2d")!;
    context.fillStyle = colour;
    context.fillRect(0, 0, SIZE, SIZE);
    const picture = context.getImageData(0, 0, SIZE, SIZE);
    litShare(cells, SIZE).forEach((share, at) => {
      picture.data[at * 4 + 3] = Math.round(share * 255);
    });
    context.putImageData(picture, 0, 0);
    this.allyPicture = { cells, colour, canvas };
    return canvas;
  }

  /** One sight circle (#331): cell-space treated as square, same simplification the old "loaded zones" patches used. */
  private circle(source: SightSource, colour: string): void {
    const { x, y, reach } = source;
    this.context.fillStyle = colour;
    // Sight goes on across the world's edge, so a circle cut off there shows its rest on the other side.
    for (const lap of lapsIn({ minCol: x - reach, maxCol: x + reach, minRow: y - reach, maxRow: y + reach })) {
      this.context.beginPath();
      this.context.arc(
        (x - lap.col * WORLD_WIDTH) * this.scale,
        (y - lap.row * WORLD_HEIGHT) * this.scale,
        Math.max(reach * this.scale, 1),
        0,
        Math.PI * 2,
      );
      this.context.fill();
    }
  }

  /** Current token values, so a theme switch is picked up on the next repaint. */
  private palette(): {
    ground: string;
    border: string;
    accent: string;
    text: string;
    /** An alliance-mate's sight circle, `cellVisuals.ts`'s `RELATION_ALLIANCE_COLOUR` (#331) — not a theme token, like every other relation colour the map draws. */
    ally: string;
    /** A revealed attacker's dot, `RELATION_ATTACKER_COLOUR` (#331). */
    attacker: string;
  } {
    const style = getComputedStyle(document.documentElement);
    const token = (name: string, fallback: string): string =>
      style.getPropertyValue(name).trim() || fallback;

    return {
      // The opaque ground: the card and tray surfaces are see-through washes.
      ground: token("--colour-surface-base", "#0f141c"),
      border: token("--colour-border", "rgb(255 255 255 / 9%)"),
      accent: token("--colour-accent", "#3dd6f5"),
      text: token("--colour-text", "#edf1f5"),
      ally: cssColour(RELATION_ALLIANCE_COLOUR),
      attacker: cssColour(RELATION_ATTACKER_COLOUR),
    };
  }
}

/** A Pixi-style numeric colour as a CSS hex string, the same conversion `CellPanel.ts`/`HoverCard.ts` use. */
const cssColour = (colour: number): string => `#${colour.toString(16).padStart(6, "0")}`;

const LABEL =
  "World map. Click to jump to a place, or move the marker with the arrow keys (Shift for bigger steps) and press Enter.";

const clampInt = (value: number, size: number): number =>
  Math.min(Math.max(Math.floor(value), 0), size - 1);

const wrapInt = (value: number, size: number): number => wrapInto(Math.floor(value), size);

const wrappedSpan = (min: number, max: number, size: number): [number, number][] => {
  const width = max - min + 1;
  if (width >= size) return [[0, size]];
  const start = wrapInt(min, size);
  const end = start + width;
  return end <= size ? [[start, end]] : [[start, size], [0, end - size]];
};

/** The cells a view shape spans. */
const boxOf = (corners: readonly { col: number; row: number }[]): CellRange => ({
  minCol: Math.min(...corners.map(({ col }) => col)),
  maxCol: Math.max(...corners.map(({ col }) => col)),
  minRow: Math.min(...corners.map(({ row }) => row)),
  maxRow: Math.max(...corners.map(({ row }) => row)),
});

const sameCorners = (
  a: readonly { col: number; row: number }[] | null,
  b: readonly { col: number; row: number }[] | null,
): boolean =>
  a === b ||
  (!!a && !!b && a.length === b.length && a.every((corner, i) => corner.col === b[i]!.col && corner.row === b[i]!.row));
