import { WORLD_HEIGHT, WORLD_WIDTH } from "@/config";
import type { OffsetCell } from "@/game/HexGrid";
import { RELATION_ALLIANCE_COLOUR, RELATION_ATTACKER_COLOUR } from "@/game/maproom/cellVisuals";
import type { CellRange } from "@/game/maproom/zones";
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
  private readonly wraps: boolean;

  private home: OffsetCell | null = null;
  private selected: OffsetCell | null = null;
  private viewport: CellRange | null = null;
  /** The tilted view's trapezoid, in cells; drawn instead of the rectangle when set. */
  private viewShape: readonly { col: number; row: number }[] | null = null;
  /** The viewer's fog of war sight (#331), painted as filled circles instead of the old "loaded zones" shading. */
  private sources: readonly SightSource[] = [];
  private visibleCells: readonly OffsetCell[] | null = null;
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
    this.wraps = options.worldSize !== undefined;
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

  /** The viewer's fog of war sight (#331): own and alliance circles, two tints. */
  setSight(sources: readonly SightSource[]): void {
    this.sources = sources;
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
    // zones" shading: own and alliance circles in two tints, so it is
    // obvious which parts of the world are visible and whose sight it is.
    context.globalAlpha = 0.35;
    if (this.visibleCells) {
      context.fillStyle = palette.accent;
      for (const cell of this.visibleCells) {
        context.fillRect(cell.col * this.scale, cell.row * this.scale, this.scale, this.scale);
      }
    } else {
      for (const source of this.sources) {
        this.circle(source, source.kind === "own" ? palette.accent : palette.ally);
      }
    }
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
      this.viewShape.forEach((corner, index) => {
        const x = clampTo(corner.col * this.scale, SIZE);
        const y = clampTo(corner.row * this.scale, SIZE);
        if (index === 0) context.moveTo(x, y);
        else context.lineTo(x, y);
      });
      context.closePath();
      context.stroke();
    } else if (this.viewport) {
      context.strokeStyle = palette.text;
      context.lineWidth = 1.5;
      const { minCol, maxCol, minRow, maxRow } = this.viewport;
      const cols: [number, number][] = this.wraps ? wrappedSpan(minCol, maxCol, this.width) : [[minCol, maxCol + 1]];
      const rows: [number, number][] = this.wraps ? wrappedSpan(minRow, maxRow, this.height) : [[minRow, maxRow + 1]];
      for (const [left, right] of cols) {
        for (const [top, bottom] of rows) {
          const width = Math.max((right - left) * this.scale, 3);
          const height = Math.max((bottom - top) * this.scale, 3);
          context.strokeRect(left * this.scale, top * this.scale, width, height);
        }
      }
    }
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
    const edge = this.wraps ? wrapInt : clampInt;
    this.cursor = {
      col: edge(from.col + dx * step, this.width),
      row: edge(from.row + dy * step, this.height),
    };
    this.element.setAttribute("aria-label", `${LABEL} Marker at ${this.cursor.col}, ${this.cursor.row}.`);
    this.dirty = true;
    this.draw();
  }

  /** The middle of the viewport's rectangle, or the world's before there is one. */
  private viewportCentre(): OffsetCell {
    const view = this.viewport;
    if (!view) return { col: Math.floor(this.width / 2), row: Math.floor(this.height / 2) };
    const edge = this.wraps ? wrapInt : clampInt;
    return {
      col: edge((view.minCol + view.maxCol) / 2, this.width),
      row: edge((view.minRow + view.maxRow) / 2, this.height),
    };
  }

  private dot(cell: OffsetCell, colour: string, radius: number): void {
    this.context.beginPath();
    this.context.arc(cell.col * this.scale, cell.row * this.scale, radius, 0, Math.PI * 2);
    this.context.fillStyle = colour;
    this.context.fill();
  }

  /** One sight circle (#331): cell-space treated as square, same simplification the old "loaded zones" patches used. */
  private circle(source: SightSource, colour: string): void {
    this.context.beginPath();
    this.context.arc(
      source.x * this.scale,
      source.y * this.scale,
      Math.max(source.reach * this.scale, 1),
      0,
      Math.PI * 2,
    );
    this.context.fillStyle = colour;
    this.context.fill();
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

const wrapInt = (value: number, size: number): number =>
  ((Math.floor(value) % size) + size) % size;

const wrappedSpan = (min: number, max: number, size: number): [number, number][] => {
  const width = max - min + 1;
  if (width >= size) return [[0, size]];
  const start = wrapInt(min, size);
  const end = start + width;
  return end <= size ? [[start, end]] : [[start, size], [0, end - size]];
};

/** Keeps a view box corner on the minimap, half a line inside its edge. */
const clampTo = (at: number, size: number): number => Math.min(size - 0.75, Math.max(0.75, at));

const sameCorners = (
  a: readonly { col: number; row: number }[] | null,
  b: readonly { col: number; row: number }[] | null,
): boolean =>
  a === b ||
  (!!a && !!b && a.length === b.length && a.every((corner, i) => corner.col === b[i]!.col && corner.row === b[i]!.row));
