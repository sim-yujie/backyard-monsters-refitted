import type { Layout, LayoutPayload } from "@/api/types";
import type { Camera } from "@/game/Camera";
import type { Point, Rect } from "../YardGrid";
import type { Yard } from "../yardModel";
import type { YardRenderer, YardView } from "../YardRenderer";
import type { SpotCheck } from "../BuildPlacement";
import { buildingName } from "../buildingArt";
import { isWall } from "@/game/combat/rules/damagePercent";
import type { LinePlan, PlannedCell } from "../wallLine";
import { buildChecklist, type Checklist } from "./checklist";
import {
  CommandStack,
  compositeCommand,
  moveCommand,
  storeCommand,
  type MoveEntry,
  type StoreEntry,
} from "./commands";
import { planLoad, payloadFor, type LoadResult } from "./layout";
import { rectFromCorners } from "./marquee";
import { snap, type PlanNode } from "./placement";
import { Grab, PlannerInput, type ViewportInsets } from "./PlannerInput";
import { inHandMarks } from "./inHand";
import { PlannerView } from "./PlannerView";
import type { CompareDiff } from "./PlannerOverlay";
import { Plan, PlaceBlock, type AbsorbResult } from "./plan";
import { PlannerWallLine } from "./plannerWallLine";
import { plannerAction } from "./shortcuts";
import type { PlannerWallsState, WallMode } from "./wallMode";
import { allWallIds, boxPick, isPickableWall, togglePick, wallsOnly } from "./wallPick";

/** The clock a double-tap is timed by. */
const now = (): number => (typeof performance === "undefined" ? Date.now() : performance.now());

/** Nothing selected, moved or faulted: what compare shows of the planner's own marks. */
const EMPTY: ReadonlySet<number> = new Set();

/**
 * Planner mode: the state a yard is in while it is being rearranged.
 *
 * Holds the plan, the selection, the tool, the undo stack and the live drag or
 * carry. `PlannerView` is the only thing here that touches the renderer, `Plan`
 * is the only thing that touches geometry, and `shortcuts.ts` is the only thing
 * that reads a key. What is left is the decisions: what a press means, when a
 * click becomes a carry, when an edit becomes a command, and when the plan is
 * dirty.
 *
 * A carried selection is a drag that outlives the button: the plan keeps it
 * lifted, every pointer move retests the drop, and a refused drop keeps it in
 * hand rather than snapping it back — the original's `stopDragBuilding`
 * behaviour, which is what makes walls quick to lay.
 *
 * The scene wires it up and the DOM panels read `state()`; neither knows how a
 * drag works and this knows nothing about either.
 */

export const PlannerTool = {
  SELECT: "select",
  BOX: "box",
} as const;
export type PlannerTool = (typeof PlannerTool)[keyof typeof PlannerTool];

/** What a preview has to put back when it is dismissed. */
interface PreviewState {
  readonly x: number;
  readonly y: number;
  /** In the drawer: a half-finished layout can lift buildings off or put them down. */
  readonly stored: boolean;
}

export interface PlannerState {
  readonly tool: PlannerTool;
  readonly selectionCount: number;
  readonly movedCount: number;
  readonly dirty: boolean;
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  readonly undoLabel: string | null;
  readonly redoLabel: string | null;
  readonly slot: number | null;
  readonly slotName: string;
  /** True while a drag is over an illegal spot. */
  readonly dragInvalid: boolean;
  /** True while the selection follows the pointer, waiting for a click to drop. */
  readonly carrying: boolean;
  /** How many buildings are in the drawer rather than on the plot. */
  readonly storedCount: number;
  /** How many of those are not decorations: what blocks Apply and a slot save (#128). */
  readonly unplacedCount: number;
  /**
   * True while a building out of the drawer follows the pointer.
   *
   * A kind of carry, and `carrying` is true with it, but the bar words it
   * differently: nothing is being moved, something is being put down for the
   * first time, and Escape returns it to the drawer rather than to the yard.
   */
  readonly placing: boolean;
  /** Which drawing of the yard is showing. */
  readonly view: YardView;
  /**
   * True whenever the plan is being looked at rather than edited: a layout
   * preview is up, or the whole session is read-only.
   *
   * One flag for both because everything that reads it — Apply's disabled
   * state, the slot label, the summary's last word — wants the same answer for
   * both causes. `readOnly` below says which cause it is, for the bar that has
   * to word it differently.
   */
  readonly previewing: boolean;
  /**
   * True when this session can never be edited (design §8, Q5: the yard is not
   * the player's own, or it is not loaded in build mode).
   *
   * Unlike a preview this cannot be dismissed, so the bar drops the edit
   * controls rather than disabling them one by one.
   */
  readonly readOnly: boolean;
  /**
   * True while Upgrade walls is picking walls (owner, 2026-11-04): a box and a
   * tap pick walls only, nothing moves, and Escape leaves the mode.
   */
  readonly wallPicking: boolean;
  /**
   * A wall line being drawn from the drawer (owner, 16 Nov 2026), or null.
   * While it is up nothing is in hand: taps put corners down, a drag pans.
   */
  readonly line: PlannerLineState | null;
  /** Walls being put down, either way (Row or Single), or null. */
  readonly walls: PlannerWallsState | null;
}

/** Where a Planner wall line stands, for the bar (`plannerWallLine.ts`). */
export interface PlannerLineState {
  readonly type: number;
  readonly level: number;
  /** Corners put down (↶ takes the last one away). */
  readonly anchors: number;
  /** Green Blocks: what ✓ Place puts down, live stretch included. */
  readonly place: number;
  /** Red Blocks: off the plot or on a building, skipped. */
  readonly blocked: number;
  /** Grey Blocks: past the walls left on the stack, not placed. */
  readonly short: number;
  /** Walls left on the stack in the drawer. */
  readonly stock: number;
  /** A double-tap ended the line: what is drawn is what ✓ places. */
  readonly finished: boolean;
}

/** The Blocks a line preview draws, for the overlay. */
export interface LineVisual {
  readonly type: number;
  readonly cells: LinePlan["cells"];
  readonly anchors: readonly Point[];
}

/**
 * The undo tooltip for a storage change: "Store · 12 buildings", "Place
 * Sniper Tower".
 *
 * One building is named, several are counted. A player undoing a store of
 * twelve wants to know it was twelve; a player undoing one wants to know which.
 */
const storeLabel = (verb: string, count: number, plan: Plan, id?: number): string => {
  if (count === 1) {
    const type = id === undefined ? -1 : (plan.get(id)?.type ?? -1);
    const name = buildingName(type);
    return name ? `${verb} ${name}` : `${verb} building`;
  }
  return `${verb} · ${count} buildings`;
};

export class PlannerSession {
  readonly plan: Plan;

  private readonly view: PlannerView;
  private readonly input: PlannerInput;
  private readonly stack: CommandStack;
  private readonly onChange: () => void;
  private readonly onViewToggle: () => void;
  private readonly onFind: (() => void) | undefined;
  private readonly onRanges: (() => void) | undefined;
  private readonly onTap: (() => void) | undefined;
  /**
   * Set for the life of the session: this plan may be read, never changed.
   *
   * Enforced here rather than by the bar hiding buttons, because the keyboard
   * and the pointer reach the plan without going near the bar.
   */
  private readonly readOnly: boolean;

  private tool: PlannerTool = PlannerTool.SELECT;
  private selection = new Set<number>();
  private moved = new Set<number>();
  private faulted = new Set<number>();
  private marquee: Rect | null = null;
  private pressWorld: Point | null = null;
  private dragDelta = { dx: 0, dy: 0 };
  private dragInvalid = false;
  private slot: number | null = null;
  private slotName = "";
  /** Positions to restore when a preview is dismissed. */
  private preview: Map<number, PreviewState> | null = null;
  /**
   * The building being carried out of the drawer, and the cells it is hovering
   * over, or null.
   *
   * It stays *stored* in the plan for the whole gesture: only the drop commits
   * it. That is what keeps every other path — validate, absorb, a checklist
   * opened mid-carry — looking at a plan where the building is simply in the
   * drawer, rather than at one where it is half on the plot.
   */
  private placing: { id: number; x: number; y: number; ok: boolean } | null = null;
  /**
   * Upgrade walls' picking mode, or false (owner, 2026-11-04).
   *
   * The pick *is* the selection, so the yard outlines it the way it outlines
   * any selection and the bar's cost cells follow it; what changes is what a
   * press does. A box adds the walls it touches to the pick and ignores
   * everything else, a click or tap on a wall takes it in or out, and nothing
   * can be moved, nudged or stored until the mode ends. With the Box
   * tool on (the mode turns it on) every drag is a box, mouse or finger, with
   * no Shift; with Select, a drag on bare ground pans as usual, which is a
   * phone's way to scroll the yard between boxes.
   */
  private wallPick = false;
  /** The pick a box started from, which the box adds to while it is drawn. */
  private pickBase: ReadonlySet<number> | null = null;
  private readonly onWallPickCancel: (() => void) | undefined;
  /**
   * The wall line being drawn from the drawer, or null (owner, 16 Nov 2026).
   * Unlike {@link placing} nothing is in hand: the press goes to the camera
   * and a click or tap that did not travel puts a corner down.
   */
  private line: PlannerWallLine | null = null;
  /** Row or Single: what taking a wall out of the drawer starts ({@link setWallMode}). */
  private walls: WallMode = "row";
  /** The stored walls drawn at the line's green Blocks, to hide again on the next draw. */
  private lineGhosts: number[] = [];
  /**
   * The yard as the server last described it.
   *
   * Held so a panel that needs the yard as well as the plan can ask the
   * session for it.
   * Replaced wholesale by `rebase`.
   */
  private yard: Yard;
  private readonly drawerRemoves: boolean;

  constructor(options: {
    yard: Yard;
    renderer: YardRenderer;
    camera: Camera;
    canvas: HTMLCanvasElement;
    onChange: () => void;
    /** Tab was pressed: the scene owns the camera, so it does the switch. */
    onViewToggle: () => void;
    /**
     * F was pressed: the scene owns the panels, so it opens the search box.
     *
     * Optional so a harness — or a scene that has no search panel yet — can
     * leave it out; the key is still swallowed, because the alternative is the
     * browser's own find bar opening over the yard.
     */
    onFind?: () => void;
    /**
     * R was pressed: show or hide the tower range discs.
     *
     * The scene owns the overlays and remembers whether they are on, so the
     * session only forwards the key — the same arrangement Tab and F have.
     */
    onRanges?: () => void;
    /**
     * A finger tapped the yard (F14), on a building or off one.
     *
     * The scene keeps a phone's sheets off the yard while a building is moved,
     * and a tap is the player asking for them back (`shownSheet`). Called
     * before the tap's own refresh, so that refresh draws the sheet it brings.
     */
    onTap?: () => void;
    /**
     * Escape while walls are being picked, with no box being drawn: the scene
     * owns the panel the mode runs in, so it is the one that ends it.
     */
    onWallPickCancel?: () => void;
    /**
     * Opens the plan for reading only (design §8, Q5).
     *
     * Selection, search, the two views and the cost cells all still work —
     * they answer questions about the yard and change nothing. What is refused
     * is every path that could move a building: a drag, a carry, a nudge, undo
     * and redo, and a layout load, which is downgraded to a preview.
     */
    readOnly?: boolean;
    /**
     * How far the planner's bars cut into the viewport, for the edge scroll a
     * held building sets off near them (#45). Absent, the whole canvas counts.
     */
    insets?: ViewportInsets;
    /**
     * Apply takes out of the yard whatever is left in the drawer, instead of
     * refusing: the tribe yard editor's (LOCAL only), where the plan designs
     * the yard ({@link buildChecklist}).
     */
    drawerRemoves?: boolean;
  }) {
    this.drawerRemoves = options.drawerRemoves === true;
    this.onChange = options.onChange;
    this.onViewToggle = options.onViewToggle;
    this.onFind = options.onFind;
    this.onRanges = options.onRanges;
    this.onTap = options.onTap;
    this.onWallPickCancel = options.onWallPickCancel;
    this.readOnly = options.readOnly ?? false;
    this.yard = options.yard;
    this.plan = Plan.fromYard(options.yard);
    this.view = new PlannerView({ renderer: options.renderer, plan: this.plan });

    this.stack = new CommandStack({ onChange: () => this.onChange() });
    this.input = new PlannerInput({
      camera: options.camera,
      canvas: options.canvas,
      ...(options.insets ? { insets: options.insets } : {}),
      handlers: {
        claim: (world, shift) => this.claim(world, shift),
        wouldClaim: (world, shift) => this.wouldClaim(world, shift),
        tap: (world, shift) => this.tap(world, shift),
        move: (world, grab) => this.onMove(world, grab),
        release: (world, grab, travelled) => this.onRelease(world, grab, travelled),
        clickEmpty: (shift, world) => {
          if (this.line) {
            this.lineTap(world);
            return;
          }
          // Picking walls, a click off them keeps the pick: Clear is a button.
          if (!shift && !this.wallPick) this.clearSelection();
        },
        cancel: () => this.cancel(),
        grabChanged: () => this.refresh(),
        key: (event) => this.onKey(event),
        // F14: two fingers tapped together, the touch spelling of Ctrl+Z.
        twoFingerTap: () => this.undo(),
        hover: (world) => this.lineHover(world),
        secondary: () => {
          if (!this.line) return false;
          // A right-click takes the last corner away; with none, the line ends.
          if (!this.undoCorner()) this.endLine();
          return true;
        },
      },
    });
  }

  attach(): void {
    this.input.attach();
    // Decorations still in storage (#128) start in the drawer: not drawn.
    this.view.syncStored();
    this.view.resort();
    this.refresh();
  }

  /** Leaves planner mode, putting every sprite back where the save had it. */
  detach(): void {
    this.input.detach();
    this.plan.cancelMove();
    this.view.reset();
  }

  state(): PlannerState {
    return {
      tool: this.tool,
      selectionCount: this.selection.size,
      movedCount: this.moved.size,
      dirty: !this.stack.isClean,
      canUndo: this.stack.canUndo,
      canRedo: this.stack.canRedo,
      undoLabel: this.stack.undoLabel,
      redoLabel: this.stack.redoLabel,
      slot: this.slot,
      slotName: this.slotName,
      dragInvalid: this.dragInvalid,
      carrying: this.input.isCarrying,
      storedCount: this.plan.storedCount,
      unplacedCount: this.plan.unplacedIds().length,
      placing: this.placing !== null,
      previewing: this.preview !== null || this.readOnly,
      readOnly: this.readOnly,
      view: this.view.view,
      wallPicking: this.wallPick,
      line: this.lineState(),
      walls: this.wallsState(),
    };
  }

  /* ── Tools and selection ────────────────────────────────────────────── */

  setTool(tool: PlannerTool): void {
    if (this.tool === tool) return;
    // Choosing a tool is one of the ways out of a run of placements (#57):
    // the building in hand goes back to the drawer before the tool changes.
    if (this.placing) this.abandonPlacement();
    if (this.line) this.endLine();
    this.tool = tool;
    this.refresh();
  }

  selectOnly(ids: Iterable<number>): void {
    // Picking walls, Find's rows pick the walls among what they name.
    this.selection = this.wallPick
      ? wallsOnly(ids, (id) => this.plan.get(id))
      : new Set([...ids].filter((id) => this.plan.get(id)?.fixed === false));
    this.refresh();
  }

  /* ── Upgrade walls: picking ─────────────────────────────────────────── */

  /** True while Upgrade walls is picking walls. */
  get wallPicking(): boolean {
    return this.wallPick;
  }

  /**
   * Starts or ends wall picking (owner, 2026-11-04).
   *
   * Starting keeps the walls of the current selection, so a player who chose
   * walls the old way (Find, a box, Shift-clicks) finds them already picked;
   * everything else drops out. Ending leaves the pick selected, for the scene
   * to clear or keep.
   */
  setWallPick(on: boolean): void {
    if (this.readOnly && on) return;
    if (this.wallPick === on) return;
    if (this.placing) this.abandonPlacement();
    if (this.line) this.endLine();
    if (this.input.isGrabbing) this.cancel();
    this.wallPick = on;
    this.pickBase = null;
    if (on) {
      this.selection = wallsOnly(this.selection, (id) => this.plan.get(id));
      this.faulted.clear();
    }
    this.refresh();
  }

  /** Select all: every wall on the plot. */
  pickAllWalls(): void {
    this.selection = new Set(allWallIds(this.plan.buildings()));
    this.refresh();
  }

  /** How many walls stand on the plot: none greys out Upgrade walls. */
  wallCount(): number {
    return allWallIds(this.plan.buildings()).length;
  }

  clearSelection(): void {
    if (this.selection.size === 0) return;
    this.selection.clear();
    this.faulted.clear();
    this.refresh();
  }

  /** The current selection, for the inspector and the tests. */
  selectedIds(): number[] {
    return [...this.selection];
  }

  /**
   * The selected buildings themselves, for the cost summary and the batch
   * panels.
   *
   * An id with no node is dropped rather than reported: `rebase` can remove a
   * building the server no longer has while it is still selected, and a caller
   * adding up costs wants the buildings, not the gaps.
   */
  selectedNodes(): PlanNode[] {
    const nodes: PlanNode[] = [];
    for (const id of this.selection) {
      const node = this.plan.get(id);
      if (node) nodes.push(node);
    }
    return nodes;
  }

  /**
   * The one selected building, or null when the selection is empty or plural.
   *
   * What the inspector opens on (`planner-upgrades.md` §5.2): one building
   * gets the ladder, a multi-selection gets the cost table instead.
   */
  selectedNode(): PlanNode | null {
    if (this.selection.size !== 1) return null;
    const [id] = this.selection;
    return (id === undefined ? undefined : this.plan.get(id)) ?? null;
  }

  /* ── The yard ───────────────────────────────────────────────────────── */

  /** The yard the plan is measured against. */
  yardModel(): Yard {
    return this.yard;
  }

  /* ── Storage ────────────────────────────────────────────────────────── */

  /** Buildings in the drawer, for the inventory panel. */
  storedNodes(): PlanNode[] {
    return this.plan.storedNodes();
  }

  /**
   * Lifts the selection off the yard and into the drawer (issue #50).
   *
   * One command however many buildings it takes, so storing a marquee of
   * twelve towers is one Ctrl+Z. Mushrooms and anything else fixed are left
   * where they are rather than refusing the whole action: a marquee cannot
   * help catching one, and refusing would make the tool useless in exactly the
   * yards it is for.
   *
   * Returns how many were stored, which is what the caller needs to decide
   * whether to say anything.
   */
  store(ids: Iterable<number> = this.selection): number {
    if (this.readOnly) return 0;
    // Copied before anything else: the default is the live selection, and the
    // gesture this is about to drop can empty it.
    const targets = [...ids];
    if (this.input.isGrabbing) this.cancel();

    const entries = this.plan.store(targets);
    if (entries.length === 0) return 0;
    this.recordStore(
      entries,
      storeLabel("Store", entries.length, this.plan, entries[0]?.id),
    );
    return entries.length;
  }

  /**
   * Clears the yard: everything not fixed goes into the drawer.
   *
   * One command, like any other store, so a 575-building clear is one Ctrl+Z
   * rather than 575. The confirmation belongs to the caller: this is the edit,
   * not the question.
   */
  clearYard(): number {
    if (this.readOnly) return 0;
    return this.store(this.plan.buildings().map((node) => node.id));
  }

  /**
   * The stack the building in hand came off, or null when nothing is being
   * placed.
   *
   * The drawer marks that row as armed and turns a second click on it into a
   * stop (#57). Type and level, not an id: the id in hand changes with every
   * drop while the row stays the same.
   */
  armedStack(): { type: number; level: number } | null {
    if (this.line) return { type: this.line.type, level: this.line.level };
    const node = this.placing ? this.plan.get(this.placing.id) : undefined;
    return node ? { type: node.type, level: node.level } : null;
  }

  /**
   * Takes a building out of the drawer and puts it in the player's hand.
   *
   * The same carry a click on a placed building starts, with one difference:
   * the building is nowhere, so it follows the pointer by its own centre
   * rather than by the offset a press gave it. Nothing is committed until the
   * drop, and a refused drop keeps it in hand exactly as a refused move does.
   *
   * The row stays armed after the drop (#57): while the drawer holds another
   * building of the same type and level, the next one is in hand at once, so
   * a run of buildings is one click each rather than two (walls are drawn
   * as a line instead, {@link startLine}, owner 16 Nov 2026). See
   * {@link dropPlacement} for how the run ends.
   *
   * Returns false when there is nothing to place: a read-only session, or an
   * id the drawer does not hold.
   */
  startPlacing(id: number): boolean {
    if (this.readOnly || this.wallPick) return false;
    const node = this.plan.get(id);
    if (!node || !node.stored) return false;

    if (this.input.isGrabbing) this.cancel();
    // A wall is drawn as a line, corner to corner (owner, 16 Nov 2026); the
    // Frozen Wasteland's Rime Wall (165) too, in the tribe editor's Wasteland mode.
    // With the switch on Single it is carried like any other building.
    if (isWall(node.type) && this.walls === "row") return this.startLine(node);
    if (this.line) this.endLine();
    this.selection = new Set([id]);
    // A single wall starts mid-view, as the line's does, so a finger sees it.
    const middle = isWall(node.type) ? this.input.middleWorld() : null;
    const start = middle ? this.spotUnder(middle, node.width) : node;
    this.moveGhost(node, start.x, start.y);
    this.input.beginCarry();
    this.refresh();
    return true;
  }

  /* ── Row or Single (owner, 31 Dec 2026) ─────────────────────────────── */

  get wallMode(): WallMode {
    return this.walls;
  }

  /**
   * The bar's Row / Single switch. With walls in hand the same stack goes on
   * the other way at once: corners not placed yet go, walls put down stay.
   */
  setWallMode(mode: WallMode): void {
    if (this.walls === mode) return;
    this.walls = mode;
    const next = this.wallInHand();
    if (!next) return;
    if (this.placing) this.abandonPlacement();
    this.startPlacing(next.id);
  }

  /** The wall that goes down next: the one in hand, or the line's first. */
  private wallInHand(): PlanNode | null {
    if (this.line) return this.lineStack()[0] ?? null;
    const node = this.placing ? this.plan.get(this.placing.id) : undefined;
    return node && isWall(node.type) ? node : null;
  }

  private wallsState(): PlannerWallsState | null {
    const held = this.wallInHand();
    if (!held) return null;
    const left = this.plan
      .storedNodes()
      .filter((node) => node.type === held.type && node.level === held.level).length;
    return { mode: this.line ? "row" : "single", left };
  }

  /* ── The wall line (owner, 16 Nov 2026) ─────────────────────────────── */

  /** Arms a stack of walls for a line: nothing in hand, the next tap is the first corner. */
  private startLine(node: PlanNode): boolean {
    // The Block in hand starts in the middle of the view, as the yard's does,
    // so a touch screen shows it before the first tap; a mouse takes it over.
    const middle = this.input.middleWorld();
    const start = middle ? this.spotUnder(middle, node.width) : null;
    this.line = new PlannerWallLine({ type: node.type, level: node.level }, node.width, start);
    this.selection.clear();
    this.faulted.clear();
    this.dragInvalid = false;
    this.refresh();
    return true;
  }

  /** True while a wall line is up. */
  get drawingLine(): boolean {
    return this.line !== null;
  }

  /** The line's stack in the drawer, lowest id first: the order a line places them in. */
  private lineStack(): PlanNode[] {
    const line = this.line;
    if (!line) return [];
    return this.plan
      .storedNodes()
      .filter((node) => node.type === line.type && node.level === line.level);
  }

  /** Whether a Block of the line can stand at `(x, y)` on the plan as it is now. */
  private readonly lineCheck = (x: number, y: number): SpotCheck => {
    const check = this.plan.canPlace(this.line?.type ?? 0, x, y);
    if (check.reason === null) return { x, y, problem: null, blockedBy: null };
    return {
      x,
      y,
      problem: check.reason === PlaceBlock.OCCUPIED ? "overlap" : "outOfBounds",
      blockedBy: check.blockedBy,
    };
  };

  /** The line's plan: with the live stretch to the pointer (`live`), or only its corners. */
  private linePlan(live: boolean, stock = this.lineStack().length): LinePlan | null {
    return this.line?.plan(this.lineCheck, stock, live) ?? null;
  }

  /** The line's spot under a world point: a Block centred on it, snapped to the grid. */
  private lineSpot(world: Point): Point {
    return this.spotUnder(world, this.line?.step ?? 0);
  }

  /** A `step`-wide Block centred on a world point, snapped to the grid. */
  private spotUnder(world: Point, step: number): Point {
    const yard = this.view.worldToYard(world.x, world.y);
    return { x: snap(yard.x - step / 2), y: snap(yard.y - step / 2) };
  }

  /** A click or tap on the yard with a line up: a corner, or (twice on the last one) the end. */
  private lineTap(world: Point): void {
    const line = this.line;
    if (!line || this.readOnly) return;
    line.tap(this.lineSpot(world), now());
    this.refresh();
  }

  /** The mouse moved (null: it left the yard): the live stretch follows it. */
  private lineHover(world: Point | null): void {
    const line = this.line;
    if (!line) return;
    if (line.hoverAt(world ? this.lineSpot(world) : null)) this.refresh();
  }

  /** ↶, Backspace, a right-click, Ctrl+Z: takes the last corner away. False when there was none. */
  undoCorner(): boolean {
    if (!this.line?.undo()) return false;
    this.refresh();
    return true;
  }

  /** ✗ and Escape: the corners go, the stack stays armed. */
  clearLine(): void {
    if (!this.line || this.line.anchors.length === 0) return;
    this.line.clear();
    this.refresh();
  }

  /** A double-click from outside the canvas's own taps (the bar, a test): ends the live stretch. */
  finishLine(): void {
    if (!this.line) return;
    this.line.finish();
    this.refresh();
  }

  /**
   * ✓ Place: puts the green Blocks between the corners down (never the live
   * stretch to the pointer), the stack's walls in id order, as one undo step.
   * The stack stays armed while it has walls left. Returns how many went down.
   */
  placeLine(): number {
    const line = this.line;
    if (!line || this.readOnly) return 0;
    const stack = this.lineStack();
    const plan = this.linePlan(false, stack.length);
    if (!plan || plan.build.length === 0) return 0;

    // The preview's walls go back to the drawer's hiding first: `place` draws them for real.
    this.hideLineGhosts();
    const entries: StoreEntry[] = [];
    plan.build.forEach((cell, index) => {
      const node = stack[index];
      const entry = node ? this.plan.place(node.id, cell.x, cell.y) : null;
      if (entry) entries.push(entry);
    });
    line.clear();
    if (entries.length === 0) {
      this.refresh();
      return 0;
    }
    this.recordStore(entries, storeLabel("Place", entries.length, this.plan, entries[0]?.id));
    return entries.length;
  }

  /** Stops drawing walls: Done, Put back, Escape with no corner, another tool. */
  private endLine(): void {
    if (!this.line) return;
    this.line = null;
    this.hideLineGhosts();
    this.refresh();
  }

  /** Puts the walls the preview drew back out of sight. */
  private hideLineGhosts(): void {
    if (this.lineGhosts.length === 0) return;
    this.lineGhosts = [];
    this.view.syncStored();
  }

  /**
   * Draws the line's green Blocks with the stack's own walls, the way a carry
   * out of the drawer draws the one in hand: the real art in either view.
   * Returns what the overlay outlines, or null with no line.
   */
  private drawLine(): { state: PlannerLineState; visual: LineVisual } | null {
    const line = this.line;
    if (!line) return null;
    const stack = this.lineStack();
    const plan = this.linePlan(true, stack.length);
    // Before the first corner, the one Block in hand (owner, 19 Nov 2026):
    // green with the stack's wall in it where it can stand, red and crossed
    // where it cannot, as the yard's own placing box. Drawn only: the state
    // below still counts nothing to place until a corner is down.
    const box = plan ? null : line.box(this.lineCheck);
    const boxCells: PlannedCell[] = box
      ? [{ x: box.x, y: box.y, state: box.problem ? "blocked" : "build", problem: box.problem, blockedBy: box.blockedBy }]
      : [];
    const before = this.lineGhosts;
    this.lineGhosts = [];
    if (before.length > 0) this.view.syncStored();
    (plan?.build ?? boxCells.filter((cell) => cell.state === "build")).forEach((cell, index) => {
      const node = stack[index];
      if (!node) return;
      this.view.ghost(node.id, cell.x, cell.y);
      this.lineGhosts.push(node.id);
    });
    if (before.length > 0 || this.lineGhosts.length > 0) this.view.resort();
    return {
      state: {
        type: line.type,
        level: line.level,
        anchors: line.anchors.length,
        place: plan?.build.length ?? 0,
        blocked: plan?.blocked ?? 0,
        short: plan?.short ?? 0,
        stock: stack.length,
        finished: line.finished,
      },
      visual: { type: line.type, cells: plan?.cells ?? boxCells, anchors: line.anchors },
    };
  }

  /** The line's state as last drawn, for `state()`. */
  private lineState(): PlannerLineState | null {
    return this.line ? this.lineDrawn : null;
  }

  private lineDrawn: PlannerLineState | null = null;

  /** Where the pointer would put the building in hand, and whether it fits. */
  private moveGhost(node: PlanNode, x: number, y: number): void {
    const check = this.plan.canPlace(node.type, x, y);
    this.placing = { id: node.id, x, y, ok: check.reason === null };
    this.dragInvalid = check.reason !== null;
    this.faulted =
      check.blockedBy === null ? new Set<number>() : new Set<number>([check.blockedBy]);
    this.view.ghost(node.id, x, y);
  }

  /** Follows the pointer with a building out of the drawer. */
  private dragPlacement(world: Point): void {
    const placing = this.placing;
    const node = placing ? this.plan.get(placing.id) : undefined;
    if (!placing || !node) {
      this.placing = null;
      return;
    }

    const yard = this.view.worldToYard(world.x, world.y);
    // By its centre, not its origin: a building picked out of a list was never
    // grabbed anywhere, so the only spot the pointer can mean is the middle.
    const x = snap(yard.x - node.width / 2);
    const y = snap(yard.y - node.height / 2);
    if (x === placing.x && y === placing.y) return;

    this.moveGhost(node, x, y);
    this.refresh();
  }

  /**
   * Puts the carried building down, then either takes the next one off the
   * same stack or lets go.
   *
   * Returning `"carry"` is how a refused drop says "still in hand", the same
   * answer `onRelease` gives a refused move — and, since #57, how an accepted
   * drop says "and the next one is in hand now". One undo entry per building
   * either way: a run of ten walls is ten Ctrl+Z, each putting one back, which
   * is what a player who overshot by one wants.
   *
   * The run ends when the stack is empty (the drop lands and nothing follows),
   * or from outside: Escape, the secondary button or the Put back chip
   * (`abandonPlacement`), another tool (`setTool`), or the drawer row clicked
   * again (the scene calls `putBack`).
   */
  private dropPlacement(world: Point): "carry" | void {
    // Touch sends no move before a press, so the ghost may still be wherever
    // the last move left it: walk it under this press before dropping.
    this.dragPlacement(world);

    const placing = this.placing;
    if (!placing) return;

    const entry = placing.ok ? this.plan.place(placing.id, placing.x, placing.y) : null;
    if (!entry) return "carry";

    const next = this.nextInStack(placing.id);
    this.placing = null;
    this.dragInvalid = false;
    this.faulted.clear();
    this.recordStore([entry], storeLabel("Place", 1, this.plan, entry.id));
    if (!next) return;

    // After `recordStore`, not before: it re-hides everything stored, which
    // would include the ghost. The ghost starts under the pointer, on the
    // cells just filled — so it reads as blocked until the pointer moves,
    // which is the truth, and a second click on the same spot is refused
    // rather than stacking two walls on one square.
    this.selection = new Set([next.id]);
    this.moveGhost(next, placing.x, placing.y);
    this.refresh();
    return "carry";
  }

  /** The lowest-id stored building of the same type and level, or null. */
  private nextInStack(placedId: number): PlanNode | null {
    const placed = this.plan.get(placedId);
    if (!placed) return null;
    // `storedNodes` is ascending by id, the order the drawer's rows hand them
    // out in, so a run comes out in the order it went in.
    return (
      this.plan
        .storedNodes()
        .find(
          (node) =>
            node.id !== placedId && node.type === placed.type && node.level === placed.level,
        ) ?? null
    );
  }

  /** Escape, the secondary button or the Put back chip: back to the drawer. */
  private abandonPlacement(): void {
    const placing = this.placing;
    this.placing = null;
    this.input.cancel();
    this.dragInvalid = false;
    this.faulted.clear();
    if (placing) {
      // Back to where the plan still says it is, then out of sight again.
      this.view.sync(placing.id);
      this.view.syncStored();
      // A building in the drawer is not on the yard, so it cannot stay
      // selected: the bar would say "1 selected" of something drawn nowhere.
      this.selection.delete(placing.id);
    }
    this.refresh();
  }

  /** Pushes an already-applied storage change and redraws what it changed. */
  private recordStore(entries: readonly StoreEntry[], label: string): void {
    this.stack.pushApplied(
      storeCommand(entries, (batch, reverse) => this.plan.setStored(batch, reverse), label),
    );
    for (const entry of entries) {
      if (!entry.store) continue;
      this.selection.delete(entry.id);
      this.faulted.delete(entry.id);
    }
    this.view.syncStored();
    this.view.syncSome(entries.filter((entry) => !entry.store).map((entry) => entry.id));
    this.view.resort();
    this.afterEdit();
  }

  /* ── Editing ────────────────────────────────────────────────────────── */

  /** Arrow keys: one grid step, or ten with Shift. */
  nudge(dx: number, dy: number): void {
    if (this.readOnly || this.wallPick || this.line) return;
    if (this.selection.size === 0) return;
    if (this.input.isGrabbing) this.cancel();
    this.plan.beginMove(this.selection);
    const entries = this.plan.commitMove(dx, dy);
    if (entries) this.record(entries);
    else this.plan.cancelMove();
    this.view.syncSome(this.selection);
    this.view.resort();
    this.afterEdit();
  }

  undo(): void {
    if (this.readOnly) return;
    // Corners down: Ctrl+Z (and two fingers) takes the last one, as ↶ does.
    if (this.undoCorner()) return;
    if (this.input.isGrabbing) this.cancel();
    if (this.stack.undo()) this.afterHistory();
  }

  redo(): void {
    if (this.readOnly) return;
    if (this.input.isGrabbing) this.cancel();
    if (this.stack.redo()) this.afterHistory();
  }

  /**
   * Called by the scene after it has switched the renderer's view.
   *
   * A drag or a carry is anchored to a world point in the view it started in,
   * and the two views put the same building in completely different places, so
   * a gesture cannot survive the switch — the next pointer move would read the
   * new position against the old anchor and jump. `cancel` puts it back;
   * guarding on `isGrabbing` keeps its other branch, which clears the
   * selection, out of an ordinary view switch.
   */
  viewChanged(): void {
    if (this.input.isGrabbing) this.cancel();
    // The pointer's spot was read in the other view.
    this.line?.hoverAt(null);
    this.refresh();
  }

  /* ── Taking the server's word for it ─────────────────────────────────── */

  /**
   * Re-reads a yard a batch action has changed under the plan.
   *
   * A wall upgrade is a server-side write that lands while the
   * planner is open, and the planner is not closed for it: the player is in the
   * middle of a layout and expects to carry on. So the plan absorbs the new
   * levels, the new traps and anything that has gone (`Plan.absorb`), the
   * selection drops whatever no longer exists, and every sprite is put back
   * where the plan — not the save — says it belongs.
   *
   * The undo stack is untouched on purpose. The moves it holds are still the
   * player's moves, and a wall that is now level 5 is the same wall at the same
   * place. A stack entry naming a building the re-read removed is skipped by
   * `Plan.move`, which already tolerates exactly this.
   *
   * The caller must have rebuilt the renderer's sprites from the new yard
   * first; this puts them in the right places, it does not create them.
   */
  rebase(yard: Yard): AbsorbResult {
    if (this.input.isGrabbing) this.cancel();

    this.yard = yard;
    // The caller has rebuilt the renderer's sprites, so everything is drawn
    // again: what the drawer holds has to be hidden a second time.
    this.view.forgetStored();
    const result = this.plan.absorb(yard);
    for (const id of result.removed) {
      this.selection.delete(id);
      this.faulted.delete(id);
    }

    this.afterHistory();
    return result;
  }

  /* ── Layouts ────────────────────────────────────────────────────────── */

  /** The `data` field for a save or an apply. */
  payload(): LayoutPayload {
    return payloadFor(this.plan);
  }

  /**
   * Loads a layout into the plan.
   *
   * A preview is the same load with the positions remembered, so leaving it
   * puts the plan back without going through the undo stack and without ever
   * marking the plan dirty (design §8, Q6).
   *
   * A read-only session has no other kind: an editing load would put the plan
   * somewhere Apply could never take the yard, so it is downgraded rather than
   * refused, and the player still gets to look at the layout.
   */
  load(layout: Layout, options: { preview?: boolean } = {}): LoadResult {
    this.dismissPreview();
    const result = planLoad(this.plan, layout);

    if (options.preview || this.readOnly) {
      this.preview = new Map();
      for (const node of this.plan.index().values()) {
        if (node.fixed) continue;
        this.preview.set(node.id, { x: node.x, y: node.y, stored: node.stored });
      }
      // Lifts, then moves, then places: each lands on cells the step before cleared.
      this.plan.setStored(result.lifts, false);
      this.plan.move(result.entries, false);
      this.plan.setStored(result.places, false);
    } else {
      this.pushLoad(result, `Load “${layout.name}”`);
      this.slot = layout.slot;
      this.slotName = layout.name;
    }

    this.afterHistory();
    return result;
  }

  /**
   * Puts an unsaved plan back (the planner's draft, `draft.ts`): the same
   * load as a slot's, "Clear first" included, as one undo, but it keeps the
   * slot the plan belonged to rather than naming one, and it leaves the plan
   * dirty, since nothing of it is saved anywhere but this device.
   */
  restore(layout: Layout, slot: number | null, slotName: string): LoadResult {
    this.dismissPreview();
    const result = planLoad(this.plan, layout);
    if (this.readOnly) return result;
    this.pushLoad(result, "Restore unsaved plan");
    this.slot = slot;
    this.slotName = slot === null ? "" : slotName;
    this.afterHistory();
    return result;
  }

  /**
   * One command for every part of a load: the drawer and the positions are
   * one gesture and have to be one undo. Reverted backwards, so the drawer
   * refills before the moves are undone and empties after.
   */
  private pushLoad(result: LoadResult, label: string): void {
    const setStored = (batch: readonly StoreEntry[], reverse: boolean) => this.plan.setStored(batch, reverse);
    const parts = [
      ...(result.lifts.length > 0 ? [storeCommand(result.lifts, setStored, label)] : []),
      moveCommand(result.entries, (batch, reverse) => this.plan.move(batch, reverse), label),
      ...(result.places.length > 0 ? [storeCommand(result.places, setStored, label)] : []),
    ];
    this.stack.push(parts.length === 1 ? parts[0]! : compositeCommand(label, parts));
  }

  /** Ends a read-only preview, restoring what was there before it. */
  dismissPreview(): void {
    const preview = this.preview;
    if (!preview) return;
    this.preview = null;
    const lifts: StoreEntry[] = [];
    const moves: MoveEntry[] = [];
    const places: StoreEntry[] = [];
    for (const [id, was] of preview) {
      const node = this.plan.get(id);
      if (!node) continue;
      if (was.stored && !node.stored) lifts.push({ id, x: node.x, y: node.y, store: true });
      else if (!was.stored && node.stored) places.push({ id, x: was.x, y: was.y, store: false });
      else if (!node.stored && (node.x !== was.x || node.y !== was.y)) {
        moves.push({ id, fromX: node.x, fromY: node.y, toX: was.x, toY: was.y });
      }
    }
    // The load's three steps undone in reverse order, each as one batch, so
    // no building is stamped onto cells another has not left yet.
    this.plan.setStored(lifts, false);
    this.plan.move(moves, false);
    this.plan.setStored(places, false);
    this.afterHistory();
  }

  /**
   * Records that the plan now matches a saved slot.
   *
   * The stack remembers the position rather than a flag being cleared, so
   * undoing back to here reads clean again and redoing forward reads dirty.
   */
  markSaved(slot: number, name: string): void {
    this.slot = slot;
    this.slotName = name;
    this.stack.markClean();
    this.refresh();
  }

  /**
   * The checks Apply runs before it calls the server: three blocking rows
   * about placement, and a warning row for decorations going into storage.
   */
  checklist(): Checklist {
    const checklist = buildChecklist(
      this.plan.index(),
      this.plan.validate(),
      this.plan.unplacedIds(),
      this.plan.toStorageIds(),
      this.drawerRemoves,
    );
    this.faulted = checklist.faulted;
    this.refresh();
    return checklist;
  }

  /** Puts the red outline on ids the server named. */
  faultIds(ids: Iterable<number>): void {
    this.faulted = new Set(ids);
    this.refresh();
  }

  /* ── Pointer ────────────────────────────────────────────────────────── */

  /**
   * What a press at `world` would start, without starting it (F14).
   *
   * `claim` cannot answer this, because answering is how it selects and lifts:
   * touch needs to know whether there is anything under the finger *before*
   * anything moves, since until the long press fires that finger still belongs
   * to the camera. Kept beside `claim` so the two cannot drift.
   */
  private wouldClaim(world: Point, shift: boolean): Grab | null {
    // Drawing a wall line, a finger is the camera's until it taps: then a corner.
    if (this.line) return null;
    if (this.tool === PlannerTool.BOX) return Grab.MARQUEE;
    // Picking walls with Select: a finger on a wall is a tap, never a carry.
    if (this.wallPick) return shift ? Grab.MARQUEE : null;
    const id = this.view.pick(world.x, world.y);
    if (id === null) return shift ? Grab.MARQUEE : null;
    return Grab.DRAG;
  }

  /**
   * A tap, which is touch's click (F14).
   *
   * It selects and stops there. On a mouse a click on an already-selected
   * building picks it up, but touch spells that as the long press, and a tap
   * that could also carry would turn every scroll past a building into a
   * gamble on how still the finger was.
   */
  private tap(world: Point, shift: boolean): void {
    this.onTap?.();
    if (this.line) {
      this.lineTap(world);
      return;
    }
    const id = this.view.pick(world.x, world.y);
    if (this.wallPick) {
      this.selection = togglePick(this.selection, id, (key) => this.plan.get(key));
      this.refresh();
      return;
    }
    if (id === null) {
      if (!shift) this.clearSelection();
      return;
    }

    if (!shift) this.selection = new Set([id]);
    else if (this.selection.has(id)) this.selection.delete(id);
    else this.selection.add(id);
    this.refresh();
  }

  private claim(world: Point, shift: boolean): Grab | null {
    // A wall line claims nothing: a drag pans, a click is a corner (`clickEmpty`).
    if (this.line) return null;
    if (this.tool === PlannerTool.BOX) return this.startMarquee(world);
    if (this.wallPick) return this.claimPick(world, shift);

    const id = this.view.pick(world.x, world.y);
    // A press on bare ground is the camera's, unless Shift asks for a marquee.
    if (id === null) return shift ? this.startMarquee(world) : null;

    if (shift) {
      if (this.selection.has(id)) this.selection.delete(id);
      else this.selection.add(id);
    } else if (!this.selection.has(id)) {
      this.selection = new Set([id]);
    }
    this.refresh();

    // Shift-clicking a building *out* of the selection still belongs to the
    // planner — it must not also pan the view — but there is nothing to drag.
    if (!this.selection.has(id)) return Grab.DRAG;

    // Read-only: the press is still the planner's, so it selects and does not
    // pan out from under the player, but no move is begun. With `pressWorld`
    // left null every later step — `onMove`, the carry test in `onRelease`,
    // `commitMove` — falls through to doing nothing, so there is one guard
    // here rather than four downstream.
    if (this.readOnly) return Grab.DRAG;

    this.pressWorld = world;
    this.dragDelta = { dx: 0, dy: 0 };
    this.dragInvalid = false;
    this.plan.beginMove(this.selection);
    return Grab.DRAG;
  }

  /**
   * A mouse press while picking walls with the Select tool: Shift draws a box,
   * a wall goes in or out, and bare ground is the camera's. Nothing is lifted.
   */
  private claimPick(world: Point, shift: boolean): Grab | null {
    if (shift) return this.startMarquee(world);
    const id = this.view.pick(world.x, world.y);
    if (id === null || !isPickableWall(this.plan.get(id))) return null;
    this.selection = togglePick(this.selection, id, (key) => this.plan.get(key));
    this.refresh();
    // Held by the planner so the press does not pan, with nothing to drag.
    return Grab.DRAG;
  }

  private startMarquee(world: Point): Grab {
    if (this.wallPick) this.pickBase = new Set(this.selection);
    this.pressWorld = world;
    this.marquee = rectFromCorners(world.x, world.y, world.x, world.y);
    return Grab.MARQUEE;
  }

  private onMove(world: Point, grab: Grab): void {
    // A building out of the drawer has no press to measure from: it follows
    // the pointer absolutely.
    if (this.placing) {
      if (grab === Grab.CARRY) this.dragPlacement(world);
      return;
    }

    const press = this.pressWorld;
    if (!press) return;

    if (grab === Grab.MARQUEE) {
      this.marquee = rectFromCorners(press.x, press.y, world.x, world.y);
      const boxed = this.view.inMarquee(this.marquee);
      this.selection = this.pickBase
        ? boxPick(this.pickBase, boxed, (id) => this.plan.get(id))
        : boxed;
      this.refresh();
      return;
    }

    const { dx, dy } = this.view.dragToYard(world.x - press.x, world.y - press.y);
    if (dx === this.dragDelta.dx && dy === this.dragDelta.dy) return;
    this.dragDelta = { dx, dy };

    const result = this.plan.testMove(dx, dy);
    this.dragInvalid = !result.valid;
    this.faulted = new Set<number>();
    for (const issue of result.issues) {
      this.faulted.add(issue.id);
      if (issue.otherId !== undefined) this.faulted.add(issue.otherId);
    }

    this.view.syncSome(this.selection, dx, dy);
    this.refresh();
  }

  private onRelease(world: Point, grab: Grab, travelled: boolean): "carry" | void {
    if (this.placing) return this.dropPlacement(world);

    const press = this.pressWorld;

    if (grab === Grab.MARQUEE) {
      this.pressWorld = null;
      const base = this.pickBase;
      this.pickBase = null;
      const get = (id: number): PlanNode | undefined => this.plan.get(id);
      if (base) {
        // Picking walls: a box that never left the press is a tap on a wall.
        this.selection =
          !travelled || !press
            ? togglePick(base, this.view.pick(world.x, world.y), get)
            : boxPick(base, this.view.inMarquee(rectFromCorners(press.x, press.y, world.x, world.y)), get);
      } else if (press) {
        this.selection = this.view.inMarquee(rectFromCorners(press.x, press.y, world.x, world.y));
      }
      this.marquee = null;
      this.refresh();
      return;
    }

    // A click on a selected building picks it up. `press` is null when the
    // press was a Shift toggle, which selects but never carries.
    if (grab === Grab.DRAG && !travelled && press && this.selection.size > 0) {
      this.dragDelta = { dx: 0, dy: 0 };
      this.dragInvalid = false;
      this.faulted.clear();
      this.view.syncSome(this.selection);
      this.refresh();
      return "carry";
    }

    const { dx, dy } = this.dragDelta;
    const entries = press ? this.plan.commitMove(dx, dy) : null;

    // A carried selection that cannot be dropped stays in hand: the grid is
    // reopened and the pointer keeps testing, exactly as before the click.
    if (grab === Grab.CARRY && !entries && (dx !== 0 || dy !== 0)) {
      this.plan.beginMove(this.selection);
      this.refresh();
      return "carry";
    }

    this.pressWorld = null;
    this.dragDelta = { dx: 0, dy: 0 };
    this.dragInvalid = false;
    this.faulted.clear();

    if (entries) this.record(entries);
    else this.plan.cancelMove();

    // Either way the sprites go to where the plan now says they are: forward
    // for an accepted drop, back to the start for a refused one.
    this.view.syncSome(this.selection);
    this.view.resort();
    this.afterEdit();
  }

  /**
   * Puts a carried selection back where it came from (F14).
   *
   * The touch spelling of the secondary button: a finger has none, so the bar
   * grows a "Put back" chip while something is in hand and it lands here. Same
   * path as Escape, and a no-op when nothing is in hand — the chip is hidden
   * then, and clearing the selection would be a surprising answer to a button
   * that says "put back".
   */
  putBack(): void {
    if (this.line) {
      this.endLine();
      return;
    }
    if (this.input.isGrabbing) this.cancel();
  }

  /** Cancels a live gesture; Escape with nothing in hand clears instead. */
  private cancel(): void {
    if (this.placing) {
      this.abandonPlacement();
      return;
    }
    // Escape lets a drawn line go first, then stops drawing.
    if (this.line) {
      if (this.line.anchors.length > 0) this.clearLine();
      else this.endLine();
      return;
    }
    if (!this.input.isGrabbing) {
      if (this.wallPick) this.onWallPickCancel?.();
      else this.clearSelection();
      return;
    }
    this.input.cancel();
    this.plan.cancelMove();
    // A box abandoned half-drawn (Escape, or a second finger) puts the pick back.
    if (this.pickBase) this.selection = new Set(this.pickBase);
    this.pickBase = null;
    this.marquee = null;
    this.pressWorld = null;
    this.dragDelta = { dx: 0, dy: 0 };
    this.dragInvalid = false;
    this.faulted.clear();
    this.view.syncSome(this.selection);
    this.refresh();
  }

  private onKey(event: KeyboardEvent): boolean {
    const action = plannerAction(event);
    if (!action) return false;
    // Picking walls nothing moves: the keys that would move or store the pick
    // are swallowed rather than let through to the page.
    if (
      this.wallPick &&
      (action.kind === "nudge" || action.kind === "store")
    ) {
      return true;
    }
    // Drawing a wall line: Backspace takes the last corner (Delete too), and
    // nothing is selected to nudge.
    if (this.line && (action.kind === "nudge" || action.kind === "store")) {
      if (action.kind === "store") this.undoCorner();
      return true;
    }

    switch (action.kind) {
      case "tool":
        this.setTool(action.tool === "box" ? PlannerTool.BOX : PlannerTool.SELECT);
        return true;
      case "nudge":
        this.nudge(action.dx, action.dy);
        return true;
      case "undo":
        this.undo();
        return true;
      case "redo":
        this.redo();
        return true;
      case "cancel":
        this.cancel();
        return true;
      case "view":
        this.onViewToggle();
        return true;
      case "find":
        // Deliberately does not touch the tool: the player is still selecting,
        // they are only choosing what with.
        this.onFind?.();
        return true;
      case "ranges":
        // The scene owns what is drawn over the yard, the same way it owns the
        // view switch: the session knows nothing about the overlays.
        this.onRanges?.();
        return true;
      case "store":
        this.store();
        return true;
    }
  }

  /* ── Bookkeeping ────────────────────────────────────────────────────── */

  /** Pushes an already-applied move. A label names it in the undo tooltip. */
  private record(entries: readonly MoveEntry[], label?: string): void {
    const move = (batch: readonly MoveEntry[], reverse: boolean): void =>
      this.plan.move(batch, reverse);
    this.stack.pushApplied(
      label === undefined ? moveCommand(entries, move) : moveCommand(entries, move, label),
    );
  }

  /** After an edit: the moved set may have changed and the plan is dirty. */
  private afterEdit(): void {
    this.moved = new Set(this.plan.movedIds());
    this.refresh();
  }

  /** After undo, redo or a load: every building may have moved. */
  private afterHistory(): void {
    // Before the sync, not after: a building undo has just taken out of the
    // drawer needs its sprite shown again before it is put back in place.
    this.view.syncStored();
    this.view.syncAll();
    this.view.resort();
    this.moved = new Set(this.plan.movedIds());
    this.refresh();
  }

  /**
   * Compare (#9): the pane's highlights in place of the planner's own moved
   * marks, and the pointer handed to the camera alone, since compare is
   * read-only. Null ends it.
   */
  setCompare(diff: CompareDiff | null): void {
    const was = this.compare !== null;
    // Compare is read-only: a wall line being drawn stops.
    if (diff && this.line) {
      this.line = null;
      this.hideLineGhosts();
    }
    this.compare = diff;
    if (diff && !was) this.input.detach();
    if (!diff && was) this.input.attach();
    this.refresh();
  }

  private compare: CompareDiff | null = null;

  private refresh(): void {
    // The stack ran out (the last walls placed, an undo, a rebase): the line ends.
    if (this.line && this.lineStack().length === 0) {
      this.line = null;
      this.hideLineGhosts();
    }
    const line = this.drawLine();
    this.lineDrawn = line?.state ?? null;
    const compare = this.compare;
    const held = inHandMarks({
      placing: this.placing,
      carrying: this.input.isCarrying,
      dragging:
        this.pressWorld !== null &&
        this.marquee === null &&
        (this.dragDelta.dx !== 0 || this.dragDelta.dy !== 0),
      faulted: this.faulted,
    });
    this.view.draw({
      line: compare ? null : (line?.visual ?? null),
      selected: compare ? EMPTY : this.selection,
      moved: compare ? EMPTY : this.moved,
      invalid: compare ? EMPTY : held.invalid,
      inHand: compare ? false : held.inHand,
      diff: compare,
      marquee: this.marquee,
      nearby: compare ? EMPTY : this.nearbyIds(),
    });
    this.onChange();
  }

  /**
   * What stands near whatever is in hand (#231), for the faint outlines:
   * the building out of the drawer at its spot, or the lifted selection at
   * the drag's offset. Nothing when nothing is in hand.
   *
   * Worked out on every refresh rather than cached, because a refresh is
   * already what a move to a new grid square costs: `onMove` and
   * `dragPlacement` return early while the snapped spot stays put.
   */
  private nearbyIds(): ReadonlySet<number> {
    const placing = this.placing;
    if (placing) {
      const node = this.plan.get(placing.id);
      return node ? this.plan.nearbySpot(placing.x, placing.y, node.width, node.height) : EMPTY;
    }
    // A press held on a building, or a carry: the plan has the selection lifted.
    if (this.pressWorld) return this.plan.nearbyLifted(this.dragDelta.dx, this.dragDelta.dy);
    return EMPTY;
  }
}
