// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  LAYOUT_VERSION,
  type BaseLoadResponse,
  type BuildingData,
  type Layout,
} from "@/api/types";
import type { Camera } from "@/game/Camera";
import type { Point, Rect } from "../YardGrid";
import { readYard, type Yard, type YardBuilding } from "../yardModel";
import { YardView, type YardRenderer } from "../YardRenderer";
import {
  BLUEPRINT_WORLD,
  blueprintToWorld,
  blueprintToYard,
  centredRect,
  rectContains,
  rectCorners,
  tileRect,
} from "./blueprint";
import type { Corners } from "./marquee";
import { PlannerSession, PlannerTool, type PlannerState } from "./PlannerSession";

/**
 * The planner's pointer behaviour, driven through real DOM events.
 *
 * `PlannerSession` is the thing that decides what a press means, so testing it
 * by calling its methods would test everything except the decision. These
 * dispatch `pointerdown`, `pointermove`, `pointerup` and `keydown` on a canvas
 * and let `PlannerInput` claim them exactly as it does in the browser, which is
 * the only way the click-to-carry rules — a click picks up, a refused drop stays
 * in hand, the secondary button puts it back — can be checked at all.
 *
 * Everything runs in the blueprint view, where a world pixel is a yard unit and
 * a drag is a plain translation. The isometric view's projection has its own
 * tests (`placement.test.ts`); repeating it here would only make every
 * coordinate in the file harder to read for no extra coverage.
 */

/* ── The yard under test ──────────────────────────────────────────────────── */

/**
 * Three buildings at expansion 0, whose plot is 1000 x 800 yard units.
 *
 * Two cannon towers (type 20, a 70-unit footprint) far enough apart to have
 * room between them, and one wall off in a corner. Small enough that every
 * coordinate below can be worked out by hand.
 */
const BUILDINGS: readonly BuildingData[] = [
  { id: 1, t: 20, X: 0, Y: 0 },
  { id: 2, t: 20, X: 200, Y: 0 },
  { id: 3, t: 17, X: -300, Y: -300 },
];

const yardOf = (buildings: readonly BuildingData[]): Yard =>
  readYard({
    error: 0,
    id: 1,
    baseid: "1",
    basesaveid: 1,
    worldsize: [800, 800],
    currenttime: 1_700_000_000,
    savetime: 1_700_000_000,
    storedata: { ENL: { q: 0 } },
    // Enough of everything that a planned upgrade is never held back for
    // resources: what these tests are about is workers, undo and the stack.
    resources: { r1: 1e9, r2: 1e9, r3: 1e9, r4: 1e9 },
    buildingdata: Object.fromEntries(buildings.map((entry) => [String(entry.id), entry])),
    mushrooms: { l: [] },
  } as unknown as BaseLoadResponse);

const testYard = (): Yard => yardOf(BUILDINGS);

/** The middle of a tile, which is where a press on that building lands. */
const tileCentre = (type: number, x: number, y: number): Point => {
  const rect = tileRect(type, x, y);
  return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
};

/** Press points: the two towers where they start, and bare ground. */
const ONE = tileCentre(20, 0, 0);
const TWO = tileCentre(20, 200, 0);
const GROUND = blueprintToWorld(400, 300);

/** A point `(dx, dy)` yard units away from another. */
const by = (from: Point, dx: number, dy: number): Point => ({ x: from.x + dx, y: from.y + dy });

/* ── Harness ──────────────────────────────────────────────────────────────── */

/** What the overlay was last handed of a wall line. */
interface LineVisualSeen {
  readonly cells: readonly { state: string; corners: Corners }[];
  readonly anchors: readonly (readonly [number, number])[];
  readonly flat?: boolean;
}

interface Harness {
  readonly session: PlannerSession;
  readonly canvas: HTMLCanvasElement;
  /** Every state the session pushed at its owner, newest last. */
  readonly states: PlannerState[];
  /** Every group operation the session reported, newest last. */
  /** The ids the session last asked for a red outline on. */
  readonly faulted: () => ReadonlySet<number>;
  /** The ids the session last asked for a faint nearby outline on (#231). */
  readonly nearby: () => ReadonlySet<number>;
  /** The wall line's Blocks the overlay was last handed, by state, or null with no line. */
  readonly lineCells: () => string[] | null;
  /** The wall line as the overlay last got it: Block corners and whether drawn flat. */
  readonly lineVisual: () => LineVisualSeen | null;
  /** Whether the overlay was last told the selection is in hand (boxed green or red). */
  readonly inHand: () => boolean;
  /** How many times the session asked its owner to open the search box. */
  readonly finds: () => number;
  /** How many taps the session reported to its owner (F14). */
  readonly taps: () => number;
  /** Where the renderer has each building drawn, in yard units. */
  readonly placements: ReadonlyMap<number, Point>;
  /**
   * The buildings the renderer has been told to stop drawing.
   *
   * Mutable, because one test has to forget them: rebuilding the sprites for a
   * rebase is exactly what clears them in the real renderer.
   */
  readonly hidden: Set<number>;
  readonly view: () => YardView;
  readonly setView: (view: YardView) => void;
  readonly press: (at: Point, init?: PointerEventInit) => void;
  readonly release: (at: Point, init?: PointerEventInit) => void;
  readonly click: (at: Point, init?: PointerEventInit) => void;
  readonly drag: (at: Point) => void;
  readonly key: (key: string, init?: KeyboardEventInit) => void;
  /** Fires a context menu and reports whether the planner swallowed it. */
  readonly contextMenu: () => boolean;
  readonly close: () => void;
}

const open: Harness[] = [];

afterEach(() => {
  while (open.length > 0) open.pop()?.close();
  document.body.replaceChildren();
});

/**
 * A session over the three-building yard, wired to a renderer that only
 * remembers where things are.
 *
 * The fake answers every geometric question in blueprint units whichever view
 * it reports, because the one test that switches views is about the gesture
 * being dropped rather than about where anything lands.
 */
const planner = (
  options: {
    readOnly?: boolean;
    buildings?: readonly BuildingData[];
    onWallPickCancel?: () => void;
  } = {},
): Harness => {
  const yard = yardOf(options.buildings ?? BUILDINGS);
  const canvas = document.createElement("canvas");
  document.body.append(canvas);

  // An identity camera: a client pixel is a world pixel, and jsdom reports the
  // canvas at the origin, so every coordinate in a test is a blueprint pixel.
  const camera = {
    screenToWorld: (screen: Point): Point => ({ x: screen.x, y: screen.y }),
  } as unknown as Camera;

  const byId = new Map(yard.buildings.map((building) => [building.id, building]));
  const placements = new Map<number, Point>(
    yard.buildings.map((building) => [building.id, { x: building.x, y: building.y }]),
  );

  let view: YardView = YardView.BLUEPRINT;
  const hidden = new Set<number>();

  const rectOf = (id: number): Rect | null => {
    const building = byId.get(id);
    const at = placements.get(id);
    return building && at ? tileRect(building.type, at.x, at.y) : null;
  };

  const renderer = {
    get view(): YardView {
      return view;
    },
    placeBuilding: (id: number, x: number, y: number): void => {
      placements.set(id, { x, y });
    },
    setBuildingStored: (id: number, stored: boolean): void => {
      if (stored) hidden.add(id);
      else hidden.delete(id);
    },
    resortByDepth: (): void => {},
    resetPlacements: (): void => {
      for (const building of yard.buildings) {
        placements.set(building.id, { x: building.x, y: building.y });
      }
      hidden.clear();
    },
    pick: (worldX: number, worldY: number): YardBuilding | null => {
      for (const building of yard.buildings) {
        if (hidden.has(building.id)) continue;
        const rect = rectOf(building.id);
        if (rect && rectContains(rect, worldX, worldY)) return building;
      }
      return null;
    },
    cornersOf: (id: number): Corners | null => {
      const rect = rectOf(id);
      return rect ? rectCorners(rect) : null;
    },
    centreOf: (id: number): Point | null => {
      const rect = rectOf(id);
      return rect ? { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 } : null;
    },
    plotCorners: (): Corners => rectCorners(centredRect(500, 400)),
    footprintCornersAt: (type: number, x: number, y: number): Corners => rectCorners(tileRect(type, x, y)),
    setPlannerVisuals: (
      visuals: {
        invalid: ReadonlySet<number>;
        nearby?: ReadonlySet<number>;
        line?: LineVisualSeen | null;
        inHand?: boolean;
      } | null,
    ): void => {
      faulted = visuals ? visuals.invalid : new Set<number>();
      inHand = visuals?.inHand ?? false;
      nearby = visuals?.nearby ?? new Set<number>();
      lineCells = visuals?.line?.cells.map((cell) => cell.state) ?? null;
      lineVisual = visuals?.line ?? null;
    },
    worldSize: (): { width: number; height: number } => ({
      width: BLUEPRINT_WORLD.width,
      height: BLUEPRINT_WORLD.height,
    }),
    fitRect: (): Rect => centredRect(540, 440),
    yardToWorld: (x: number, y: number): Point => blueprintToWorld(x, y),
    worldToYard: (worldX: number, worldY: number): Point => blueprintToYard(worldX, worldY),
    setZoom: (): void => {},
  } as unknown as YardRenderer;

  const states: PlannerState[] = [];
  let finds = 0;
  let taps = 0;
  let faulted: ReadonlySet<number> = new Set<number>();
  let nearby: ReadonlySet<number> = new Set<number>();
  let lineCells: string[] | null = null;
  let lineVisual: LineVisualSeen | null = null;
  let inHand = false;

  const setView = (next: YardView): void => {
    if (view === next) return;
    view = next;
    session.viewChanged();
  };

  const session = new PlannerSession({
    yard,
    renderer,
    camera,
    canvas,
    onChange: () => states.push(session.state()),
    onViewToggle: () =>
      setView(view === YardView.ISO ? YardView.BLUEPRINT : YardView.ISO),
    onFind: () => {
      finds++;
    },
    onTap: () => {
      taps++;
    },
    ...(options.readOnly === undefined ? {} : { readOnly: options.readOnly }),
    ...(options.onWallPickCancel ? { onWallPickCancel: options.onWallPickCancel } : {}),
  });
  session.attach();

  const pointer = (type: string, at: Point, init: PointerEventInit = {}): void => {
    canvas.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        cancelable: true,
        pointerId: 1,
        pointerType: "mouse",
        button: 0,
        buttons: 1,
        clientX: at.x,
        clientY: at.y,
        ...init,
      }),
    );
  };

  const harness: Harness = {
    session,
    canvas,
    states,
    faulted: () => faulted,
    nearby: () => nearby,
    lineCells: () => lineCells,
    lineVisual: () => lineVisual,
    inHand: () => inHand,
    finds: () => finds,
    taps: () => taps,
    placements,
    hidden,
    view: () => view,
    setView,
    press: (at, init) => pointer("pointerdown", at, init),
    release: (at, init) => pointer("pointerup", at, { buttons: 0, ...init }),
    click: (at, init) => {
      pointer("pointerdown", at, init);
      pointer("pointerup", at, { buttons: 0, ...init });
    },
    drag: (at) => pointer("pointermove", at),
    key: (key, init) => {
      canvas.dispatchEvent(
        new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init }),
      );
    },
    contextMenu: () =>
      !canvas.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true })),
    close: () => {
      session.detach();
      canvas.remove();
    },
  };

  open.push(harness);
  return harness;
};

/**
 * Whether the plan still holds `id`'s cells.
 *
 * A lifted building is erased from the occupancy grid, so the only way to see
 * one left behind is to try to move something else onto it: that succeeds while
 * the cells are open and fails once they are closed again.
 *
 * `beginMove` puts down whatever was in hand first, so this is a question to
 * ask after a gesture has finished, never during one.
 */
const stillOccupies = (harness: Harness, id: number, mover: number): boolean => {
  const plan = harness.session.plan;
  const target = plan.get(id);
  const moving = plan.get(mover);
  if (!target || !moving) throw new Error("no such building");
  plan.beginMove([mover]);
  const blocked = !plan.testMove(target.x - moving.x, target.y - moving.y).valid;
  plan.cancelMove();
  return blocked;
};

/** Where the plan says a building is. */
const at = (harness: Harness, id: number): Point => {
  const node = harness.session.plan.get(id);
  if (!node) throw new Error("no such building");
  return { x: node.x, y: node.y };
};

/* ── Picking up and dropping ──────────────────────────────────────────────── */

describe("click to carry", () => {
  it("picks a building up on a click that does not travel", () => {
    const harness = planner();
    harness.click(ONE);

    expect(harness.session.state().carrying).toBe(true);
    expect(harness.session.selectedIds()).toEqual([1]);

    // Still lifted: the sprite follows the pointer with no button held, and
    // the plan answers drop questions about what is in hand.
    harness.drag(by(ONE, 100, 0));
    expect(harness.placements.get(1)).toEqual({ x: 100, y: 0 });
    expect(harness.session.plan.testMove(100, 0).valid).toBe(true);
    expect(harness.session.plan.testMove(200, 0).valid).toBe(false);
  });

  it("boxes what is in hand green, red where it cannot go, and a plain press not at all (desk fix B)", () => {
    const harness = planner();
    // Pressed, not moved: an ordinary selection, orange.
    harness.press(ONE);
    expect(harness.inHand()).toBe(false);
    // Dragged with the button held: in hand, green on a free spot, red on tower two.
    harness.drag(by(ONE, 100, 0));
    expect(harness.inHand()).toBe(true);
    expect(harness.faulted().has(1)).toBe(false);
    harness.drag(by(ONE, 200, 0));
    expect(harness.faulted().has(1)).toBe(true);
    harness.drag(ONE);
    harness.release(ONE);
    // Picked up by the click: in hand until it is put down.
    expect(harness.session.state().carrying).toBe(true);
    expect(harness.inHand()).toBe(true);
  });

  it("measures the carry from the pick-up point, not from the last move", () => {
    const harness = planner();
    harness.click(ONE);

    harness.drag(by(ONE, 100, 0));
    harness.drag(by(ONE, 50, 0));
    expect(harness.placements.get(1)).toEqual({ x: 50, y: 0 });

    harness.click(by(ONE, 50, 0));
    expect(at(harness, 1)).toEqual({ x: 50, y: 0 });
  });

  it("commits a drop onto free ground and records one undo entry", () => {
    const harness = planner();
    harness.click(ONE);
    harness.drag(by(ONE, 100, 0));
    harness.click(by(ONE, 100, 0));

    const state = harness.session.state();
    expect(state.carrying).toBe(false);
    expect(state.movedCount).toBe(1);
    expect(state.canUndo).toBe(true);
    expect(state.undoLabel).toBe("Move building");
    expect(at(harness, 1)).toEqual({ x: 100, y: 0 });
    expect(stillOccupies(harness, 1, 3)).toBe(true);
  });

  it("keeps a refused drop in hand until a legal one comes along", () => {
    const harness = planner();
    harness.click(ONE);

    // Straight on top of the second tower.
    harness.drag(TWO);
    harness.click(TWO);

    expect(harness.session.state().carrying).toBe(true);
    expect(harness.session.state().canUndo).toBe(false);
    expect(at(harness, 1)).toEqual({ x: 0, y: 0 });

    harness.drag(by(ONE, 100, 0));
    harness.click(by(ONE, 100, 0));

    expect(harness.session.state().carrying).toBe(false);
    expect(harness.session.state().movedCount).toBe(1);
    expect(at(harness, 1)).toEqual({ x: 100, y: 0 });
  });

  it("refuses a drop outside the plot and keeps it in hand", () => {
    const harness = planner();
    harness.click(ONE);
    harness.drag(by(ONE, 600, 0));
    harness.click(by(ONE, 600, 0));

    expect(harness.session.state().carrying).toBe(true);
    expect(at(harness, 1)).toEqual({ x: 0, y: 0 });
  });

  it("ends the carry with no undo entry when it is put back where it came from", () => {
    const harness = planner();
    harness.click(ONE);
    harness.drag(by(ONE, 100, 0));
    harness.drag(ONE);
    harness.click(ONE);

    const state = harness.session.state();
    expect(state.carrying).toBe(false);
    expect(state.canUndo).toBe(false);
    expect(state.movedCount).toBe(0);
    expect(at(harness, 1)).toEqual({ x: 0, y: 0 });
    expect(stillOccupies(harness, 1, 2)).toBe(true);
  });
});

/* ── Putting it back ──────────────────────────────────────────────────────── */

describe("cancelling a carry", () => {
  it("puts it back on the secondary button and swallows the context menu", () => {
    const harness = planner();
    harness.click(ONE);
    harness.drag(by(ONE, 100, 0));

    harness.press(by(ONE, 100, 0), { button: 2, buttons: 2 });
    const swallowed = harness.contextMenu();
    harness.release(by(ONE, 100, 0), { button: 2 });

    expect(swallowed).toBe(true);
    expect(harness.session.state().carrying).toBe(false);
    expect(harness.session.state().movedCount).toBe(0);
    expect(at(harness, 1)).toEqual({ x: 0, y: 0 });
    expect(harness.placements.get(1)).toEqual({ x: 0, y: 0 });
    expect(stillOccupies(harness, 1, 2)).toBe(true);
  });

  it("leaves an ordinary context menu alone", () => {
    const harness = planner();
    expect(harness.contextMenu()).toBe(false);
  });

  it("puts it back on Escape", () => {
    const harness = planner();
    harness.click(ONE);
    harness.drag(by(ONE, 100, 0));
    harness.key("Escape");

    expect(harness.session.state().carrying).toBe(false);
    expect(harness.session.selectedIds()).toEqual([1]);
    expect(at(harness, 1)).toEqual({ x: 0, y: 0 });
    expect(stillOccupies(harness, 1, 2)).toBe(true);
  });

  it("cancels the carry before it undoes", () => {
    const harness = planner();
    harness.click(ONE);
    harness.drag(by(ONE, 100, 0));
    harness.click(by(ONE, 100, 0));
    expect(at(harness, 1)).toEqual({ x: 100, y: 0 });

    harness.click(tileCentre(20, 100, 0));
    expect(harness.session.state().carrying).toBe(true);

    harness.key("z", { ctrlKey: true });

    const state = harness.session.state();
    expect(state.carrying).toBe(false);
    expect(state.canUndo).toBe(false);
    expect(state.movedCount).toBe(0);
    expect(at(harness, 1)).toEqual({ x: 0, y: 0 });
    expect(stillOccupies(harness, 1, 2)).toBe(true);
  });

  it("leaves nothing lifted and no grab cursor when the planner is left", () => {
    const harness = planner();
    harness.click(ONE);
    harness.drag(by(ONE, 100, 0));
    expect(harness.canvas.style.cursor).toBe("grabbing");

    harness.session.detach();

    expect(harness.canvas.style.cursor).toBe("");
    expect(at(harness, 1)).toEqual({ x: 0, y: 0 });
    expect(stillOccupies(harness, 1, 2)).toBe(true);
    expect(harness.placements.get(1)).toEqual({ x: 0, y: 0 });
  });
});

/* ── Selection ────────────────────────────────────────────────────────────── */

describe("selection", () => {
  it("never carries on a shift-click that deselects", () => {
    const harness = planner();
    harness.session.selectOnly([1, 2]);

    harness.click(ONE, { shiftKey: true });

    expect(harness.session.state().carrying).toBe(false);
    expect(harness.session.selectedIds()).toEqual([2]);
    expect(stillOccupies(harness, 1, 3)).toBe(true);
  });

  it("clears the selection on a click on bare ground", () => {
    const harness = planner();
    harness.session.selectOnly([1]);
    harness.click(GROUND);
    expect(harness.session.selectedIds()).toEqual([]);
  });
});

/* ── Views ────────────────────────────────────────────────────────────────── */

describe("switching views", () => {
  it("drops a carry rather than carrying it into the other view's pixels", () => {
    const harness = planner();
    harness.click(ONE);
    harness.drag(by(ONE, 100, 0));

    harness.setView(YardView.ISO);

    expect(harness.session.state().carrying).toBe(false);
    expect(harness.session.selectedIds()).toEqual([1]);
    expect(at(harness, 1)).toEqual({ x: 0, y: 0 });
    expect(stillOccupies(harness, 1, 2)).toBe(true);
  });

  it("keeps the selection when there was nothing in hand", () => {
    const harness = planner();
    harness.session.selectOnly([1, 2]);

    harness.setView(YardView.ISO);
    harness.setView(YardView.BLUEPRINT);

    expect(harness.session.selectedIds()).toEqual([1, 2]);
  });

  it("switches on Tab, which the session asks its owner to do", () => {
    const harness = planner();
    harness.key("Tab");
    expect(harness.view()).toBe(YardView.ISO);
    expect(harness.session.state().view).toBe(YardView.ISO);
  });
});

/* ── What the bar is told ─────────────────────────────────────────────────── */

describe("the state pushed to the bar", () => {
  it("says in hand on the pick-up and no longer on the drop", () => {
    const harness = planner();

    harness.click(ONE);
    expect(harness.states[harness.states.length - 1]?.carrying).toBe(true);

    harness.drag(by(ONE, 100, 0));
    harness.click(by(ONE, 100, 0));
    expect(harness.states[harness.states.length - 1]?.carrying).toBe(false);
  });

  it("says in hand again after a refused drop", () => {
    const harness = planner();
    harness.click(ONE);
    harness.drag(TWO);
    harness.click(TWO);
    expect(harness.states[harness.states.length - 1]?.carrying).toBe(true);
  });

  it("stops saying in hand the moment a carry is cancelled", () => {
    const harness = planner();
    harness.click(ONE);
    harness.key("Escape");
    expect(harness.states[harness.states.length - 1]?.carrying).toBe(false);
  });
});

/* ── Search ───────────────────────────────────────────────────────────────── */

describe("the find key", () => {
  it("asks the owner to open the search box without changing the tool", () => {
    const harness = planner();
    harness.key("b");
    expect(harness.session.state().tool).toBe(PlannerTool.BOX);

    harness.key("f");

    expect(harness.finds()).toBe(1);
    expect(harness.session.state().tool).toBe(PlannerTool.BOX);
  });

  it("leaves the selection and the plan alone", () => {
    const harness = planner();
    harness.session.selectOnly([1, 2]);
    harness.key("f");

    expect(harness.session.selectedIds()).toEqual([1, 2]);
    expect(at(harness, 1)).toEqual({ x: 0, y: 0 });
  });
});

/* ── A yard the server changed underneath ─────────────────────────────────── */

describe("rebase", () => {
  it("keeps the plan's positions and the undo stack after a move", () => {
    const harness = planner();
    harness.click(ONE);
    harness.drag(by(ONE, 100, 0));
    harness.click(by(ONE, 100, 0));

    harness.session.rebase(testYard());

    // The yard still has the tower at the origin; the plan's move survives.
    expect(at(harness, 1)).toEqual({ x: 100, y: 0 });
    expect(harness.placements.get(1)).toEqual({ x: 100, y: 0 });

    const state = harness.session.state();
    expect(state.canUndo).toBe(true);
    expect(state.undoLabel).toBe("Move building");
    expect(state.movedCount).toBe(1);
  });

  it("takes the new level from the yard", () => {
    const harness = planner();
    expect(harness.session.plan.get(3)?.level).toBe(1);

    const result = harness.session.rebase(
      yardOf([BUILDINGS[0]!, BUILDINGS[1]!, { id: 3, t: 17, X: -300, Y: -300, l: 5 }]),
    );

    expect(result.changed).toEqual([3]);
    expect(harness.session.plan.get(3)?.level).toBe(5);
  });

  it("adds a trap the yard has gained, where the yard has it", () => {
    const harness = planner();
    const result = harness.session.rebase(
      yardOf([...BUILDINGS, { id: 4, t: 24, X: 50, Y: 200 }]),
    );

    expect(result.added).toEqual([4]);
    expect(at(harness, 4)).toEqual({ x: 50, y: 200 });
    expect(harness.placements.get(4)).toEqual({ x: 50, y: 200 });
    // Its yard position is its origin, so a fresh trap does not read as moved.
    expect(harness.session.state().movedCount).toBe(0);
    expect(harness.session.plan.hasMoved(4)).toBe(false);
  });

  it("removes a building the yard no longer has and frees its cells", () => {
    const harness = planner();
    harness.session.selectOnly([1, 2]);

    const result = harness.session.rebase(yardOf([BUILDINGS[0]!, BUILDINGS[2]!]));

    expect(result.removed).toEqual([2]);
    expect(harness.session.plan.get(2)).toBeUndefined();
    expect(harness.session.selectedIds()).toEqual([1]);

    // Where the second tower stood is open ground now.
    const plan = harness.session.plan;
    plan.beginMove([1]);
    expect(plan.testMove(200, 0).valid).toBe(true);
    plan.cancelMove();
  });

  it("puts a carried selection down before it re-reads", () => {
    const harness = planner();
    harness.click(ONE);
    harness.drag(by(ONE, 100, 0));
    expect(harness.session.state().carrying).toBe(true);

    harness.session.rebase(testYard());

    expect(harness.session.state().carrying).toBe(false);
    expect(at(harness, 1)).toEqual({ x: 0, y: 0 });
    expect(stillOccupies(harness, 1, 2)).toBe(true);
  });
});

/* ── Unsaved changes ──────────────────────────────────────────────────────── */

describe("the unsaved-changes flag", () => {
  it("starts clean and follows the undo stack in both directions", () => {
    const harness = planner();
    expect(harness.session.state().dirty).toBe(false);

    harness.click(ONE);
    harness.drag(by(ONE, 100, 0));
    harness.click(by(ONE, 100, 0));
    expect(harness.session.state().dirty).toBe(true);

    harness.session.undo();
    expect(harness.session.state().dirty).toBe(false);

    harness.session.redo();
    expect(harness.session.state().dirty).toBe(true);
  });

  it("treats a save as the new clean position", () => {
    const harness = planner();
    harness.click(ONE);
    harness.drag(by(ONE, 100, 0));
    harness.click(by(ONE, 100, 0));

    harness.session.markSaved(0, "Turtle");
    expect(harness.session.state().dirty).toBe(false);

    harness.session.undo();
    expect(harness.session.state().dirty).toBe(true);

    harness.session.redo();
    expect(harness.session.state().dirty).toBe(false);
  });

  it("stays clean through a carry that changes nothing", () => {
    const harness = planner();
    harness.click(ONE);
    harness.drag(by(ONE, 100, 0));
    harness.key("Escape");
    expect(harness.session.state().dirty).toBe(false);
  });
});

/* ── Read-only ────────────────────────────────────────────────────────────── */

/**
 * A read-only session (design §8, Q5).
 *
 * The rule is that the planner still *opens* — the views, the selection, the
 * search and the cost cells all answer questions about the yard — and that no
 * path through the pointer or the keyboard can move anything. These press the
 * canvas exactly as the editing tests do and check the plan afterwards, which
 * is the only way to know the refusal is in the session rather than in a
 * button the tests never touch.
 */
describe("read-only", () => {
  it("reports itself in the state, as read-only and as previewing", () => {
    const state = planner({ readOnly: true }).session.state();
    expect(state.readOnly).toBe(true);
    // One flag for "looking, not editing", whatever the cause, so Apply and
    // the slot label need no second condition.
    expect(state.previewing).toBe(true);
  });

  it("still selects on a click, because the cost cells read the selection", () => {
    const harness = planner({ readOnly: true });
    harness.click(ONE);
    expect(harness.session.selectedIds()).toEqual([1]);
    // Selected, but never picked up.
    expect(harness.session.state().carrying).toBe(false);
  });

  it("refuses a drag: the building is still where the save had it", () => {
    const harness = planner({ readOnly: true });

    harness.press(ONE);
    harness.drag(by(ONE, 100, 0));
    harness.release(by(ONE, 100, 0));

    expect(at(harness, 1)).toEqual({ x: 0, y: 0 });
    expect(harness.placements.get(1)).toEqual({ x: 0, y: 0 });
    expect(harness.session.state().dirty).toBe(false);
    expect(harness.session.state().canUndo).toBe(false);
  });

  it("refuses a carry: a click never puts anything in hand", () => {
    const harness = planner({ readOnly: true });

    harness.click(ONE);
    expect(harness.session.state().carrying).toBe(false);

    // A pointer move after the click would be the carry following it.
    harness.drag(by(ONE, 100, 0));
    expect(at(harness, 1)).toEqual({ x: 0, y: 0 });
    expect(harness.placements.get(1)).toEqual({ x: 0, y: 0 });
  });

  it("refuses a nudge from the arrow keys", () => {
    const harness = planner({ readOnly: true });
    harness.click(ONE);

    harness.key("ArrowRight");
    harness.session.nudge(10, 0);

    expect(at(harness, 1)).toEqual({ x: 0, y: 0 });
    expect(harness.session.state().dirty).toBe(false);
  });

  it("box-selects, which changes nothing but what the cost cells add up", () => {
    const harness = planner({ readOnly: true });
    harness.session.setTool(PlannerTool.BOX);

    harness.press(blueprintToWorld(-50, -50));
    harness.drag(blueprintToWorld(300, 100));
    harness.release(blueprintToWorld(300, 100));

    expect(harness.session.selectedIds().sort()).toEqual([1, 2]);
    expect(at(harness, 1)).toEqual({ x: 0, y: 0 });
    expect(at(harness, 2)).toEqual({ x: 200, y: 0 });
  });

  it("opens a layout as a preview, never as an edit", () => {
    const harness = planner({ readOnly: true });

    // Asked for as a real load; a read-only session downgrades it.
    harness.session.load(
      {
        slot: 0,
        name: "Turtle",
        version: LAYOUT_VERSION,
        expansion: 0,
        updatedAt: 1_700_000_000,
        nodes: [{ id: 1, t: 20, x: 400, y: 200 }],
      },
      { preview: false },
    );

    expect(harness.session.state().previewing).toBe(true);
    expect(harness.session.state().dirty).toBe(false);
    expect(harness.session.state().slot).toBeNull();

    harness.session.dismissPreview();
    expect(at(harness, 1)).toEqual({ x: 0, y: 0 });
  });

  it("leaves an editable session alone", () => {
    const harness = planner();
    expect(harness.session.state().readOnly).toBe(false);
    expect(harness.session.state().previewing).toBe(false);

    harness.press(ONE);
    harness.drag(by(ONE, 100, 0));
    harness.release(by(ONE, 100, 0));

    expect(at(harness, 1)).toEqual({ x: 100, y: 0 });
  });
});

/* ── Old layouts that still carry planned upgrades ───────────────────────── */

describe("loading a layout saved with planned upgrades", () => {
  it("moves the buildings and ignores the old plan", () => {
    const harness = planner();
    const old = {
      slot: 1,
      name: "Towers",
      version: LAYOUT_VERSION,
      expansion: 0,
      updatedAt: 1_700_000_000,
      nodes: [{ id: 1, t: 20, x: 400, y: 200, plan: { level: 4, order: 0 } }],
    } as unknown as Layout;
    harness.session.load(old);

    expect(at(harness, 1)).toEqual({ x: 400, y: 200 });
    expect(harness.session.plan.get(1)!.level).toBe(1);
    expect("plannedCount" in harness.session.state()).toBe(false);
  });
});

/* ── Touch and mobile gestures (F14) ──────────────────────────────────────── */

/** A press or release from a particular finger. */
const finger = (id: number): PointerEventInit => ({ pointerType: "touch", pointerId: id });

/**
 * Every `pointerdown` that got past the planner to the canvas.
 *
 * The planner listens on `window` in the capture phase and stops the presses it
 * claims, so a press that arrives here is one the camera will see — which is
 * the whole question for a pinch: the camera needs both pointers to have
 * pressed on it, and it never gets a second one if the planner ate the first.
 */
const reachedCanvas = (harness: Harness): number[] => {
  const seen: number[] = [];
  harness.canvas.addEventListener("pointerdown", (event) => {
    seen.push((event as PointerEvent).pointerId);
  });
  return seen;
};

describe("touch gestures", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("picks a building up when a finger is held still on it, and drops it where the finger lifts", () => {
    const harness = planner();
    harness.press(ONE, finger(1));

    // Not yet. Anything shorter than this is a tap, and until it fires the
    // finger is the camera's.
    vi.advanceTimersByTime(399);
    expect(harness.session.state().carrying).toBe(false);

    vi.advanceTimersByTime(1);
    expect(harness.session.state().carrying).toBe(true);
    expect(harness.session.selectedIds()).toEqual([1]);

    // The finger drags it, and lifting the finger is the drop (#45, the
    // owner's call): no second tap.
    harness.drag(by(ONE, 100, 0));
    expect(harness.placements.get(1)).toEqual({ x: 100, y: 0 });

    harness.release(by(ONE, 100, 0), finger(1));
    expect(harness.session.state().carrying).toBe(false);
    expect(at(harness, 1)).toEqual({ x: 100, y: 0 });
    expect(harness.session.state().movedCount).toBe(1);
  });

  it("puts it down where it was when the finger lifts without moving", () => {
    const harness = planner();
    harness.press(ONE, finger(1));
    vi.advanceTimersByTime(400);
    harness.release(ONE, finger(1));

    const state = harness.session.state();
    expect(state.carrying).toBe(false);
    expect(state.movedCount).toBe(0);
    expect(at(harness, 1)).toEqual({ x: 0, y: 0 });
    expect(harness.session.selectedIds()).toEqual([1]);
  });

  it("tells its owner about a tap, but not about a long press or a drop", () => {
    // The scene keeps a phone's sheets off the yard during a move and brings
    // them back on a tap (a player could not line a building up under its sheet).
    const harness = planner();
    harness.press(ONE, finger(1));
    vi.advanceTimersByTime(400);
    harness.drag(by(ONE, 100, 0));
    harness.release(by(ONE, 100, 0), finger(1));
    expect(harness.taps()).toBe(0);

    harness.press(by(ONE, 100, 0), finger(1));
    harness.release(by(ONE, 100, 0), finger(1));
    expect(harness.taps()).toBe(1);
    expect(harness.session.selectedIds()).toEqual([1]);
  });

  it("keeps it in hand when the finger lifts where it cannot go, for a tap to drop", () => {
    const harness = planner();
    harness.press(ONE, finger(1));
    vi.advanceTimersByTime(400);
    // Onto tower two.
    harness.drag(TWO);
    harness.release(TWO, finger(1));

    expect(harness.session.state().carrying).toBe(true);
    expect(at(harness, 1)).toEqual({ x: 0, y: 0 });

    // Touch sends no `pointermove` before a press, so the drop has to read its
    // own position rather than the last drag's.
    harness.press(by(ONE, 100, 0), finger(1));
    expect(harness.session.state().carrying).toBe(false);
    expect(at(harness, 1)).toEqual({ x: 100, y: 0 });
  });

  it("ignores a second finger while the first is dragging a building", () => {
    const harness = planner();
    harness.press(ONE, finger(1));
    vi.advanceTimersByTime(400);
    harness.drag(by(ONE, 100, 0));
    const seen = reachedCanvas(harness);

    // Not a drop where it lands, and not the camera's either.
    harness.press(by(ONE, 300, 0), finger(2));
    expect(seen).toEqual([]);
    expect(harness.session.state().carrying).toBe(true);
    expect(at(harness, 1)).toEqual({ x: 0, y: 0 });

    harness.release(by(ONE, 100, 0), finger(1));
    expect(at(harness, 1)).toEqual({ x: 100, y: 0 });
  });

  it("keeps it in hand when the browser takes the finger away", () => {
    const harness = planner();
    harness.press(ONE, finger(1));
    vi.advanceTimersByTime(400);
    harness.drag(by(ONE, 100, 0));
    harness.canvas.dispatchEvent(
      new PointerEvent("pointercancel", { bubbles: true, ...finger(1), clientX: 100, clientY: 0 }),
    );

    // Nothing dropped where the finger happened to be: a tap drops it.
    expect(harness.session.state().carrying).toBe(true);
    expect(at(harness, 1)).toEqual({ x: 0, y: 0 });
    harness.press(by(ONE, 100, 0), finger(1));
    expect(at(harness, 1)).toEqual({ x: 100, y: 0 });
  });

  it("undoes on a two-finger tap", () => {
    const harness = planner();
    harness.press(ONE);
    harness.drag(by(ONE, 100, 0));
    harness.release(by(ONE, 100, 0));
    expect(at(harness, 1)).toEqual({ x: 100, y: 0 });

    harness.press(GROUND, finger(1));
    harness.press(by(GROUND, 60, 0), finger(2));
    harness.release(by(GROUND, 60, 0), finger(2));
    harness.release(GROUND, finger(1));

    expect(at(harness, 1)).toEqual({ x: 0, y: 0 });
    // Neither finger was a tap of its own: the selection is untouched.
    expect(harness.session.selectedIds()).toEqual([1]);
  });

  it("does not undo on a pinch", () => {
    const harness = planner();
    harness.press(ONE);
    harness.drag(by(ONE, 100, 0));
    harness.release(by(ONE, 100, 0));

    harness.press(GROUND, finger(1));
    harness.press(by(GROUND, 60, 0), finger(2));
    const spread = by(GROUND, -40, 0);
    harness.canvas.dispatchEvent(
      new PointerEvent("pointermove", { bubbles: true, ...finger(1), clientX: spread.x, clientY: spread.y }),
    );
    harness.release(by(GROUND, 60, 0), finger(2));
    harness.release(by(GROUND, -40, 0), finger(1));

    expect(at(harness, 1)).toEqual({ x: 100, y: 0 });
  });

  it("drops the click a tap leaves behind when a panel opened under the finger", () => {
    const harness = planner();
    // Stands in for the building sheet, opened by the tap under the finger.
    const panel = document.createElement("button");
    document.body.append(panel);
    const pressed = vi.fn();
    panel.addEventListener("click", pressed);

    harness.press(ONE, finger(1));
    harness.release(ONE, finger(1));
    expect(harness.session.selectedIds()).toEqual([1]);
    const ghost = new MouseEvent("click", { bubbles: true, cancelable: true });
    panel.dispatchEvent(ghost);
    expect(pressed).not.toHaveBeenCalled();
    expect(ghost.defaultPrevented).toBe(true);

    // Only that one: the next press on the panel is the player's.
    panel.click();
    expect(pressed).toHaveBeenCalledTimes(1);
    panel.remove();
  });

  it("gives up the hold as soon as the finger travels", () => {
    const harness = planner();
    harness.press(ONE, finger(1));
    harness.drag(by(ONE, 40, 0));
    vi.advanceTimersByTime(600);
    harness.release(by(ONE, 40, 0), finger(1));

    // A pan across a building, which is what this is, moves the view and
    // leaves the yard alone.
    expect(harness.session.state().carrying).toBe(false);
    expect(harness.session.selectedIds()).toEqual([]);
    expect(harness.placements.get(1)).toEqual({ x: 0, y: 0 });
  });

  it("selects on a tap and picks nothing up", () => {
    const harness = planner();
    harness.press(ONE, finger(1));
    vi.advanceTimersByTime(100);
    harness.release(ONE, finger(1));

    const state = harness.session.state();
    expect(harness.session.selectedIds()).toEqual([1]);
    expect(state.carrying).toBe(false);
    expect(state.movedCount).toBe(0);

    // And a tap on bare ground clears it again, as a click does.
    harness.press(GROUND, finger(1));
    harness.release(GROUND, finger(1));
    expect(harness.session.selectedIds()).toEqual([]);
  });

  it("adds to the selection when a tap comes with Shift", () => {
    const harness = planner();
    harness.press(ONE, finger(1));
    harness.release(ONE, finger(1));
    harness.press(TWO, { ...finger(1), shiftKey: true });
    harness.release(TWO, { ...finger(1), shiftKey: true });

    expect(harness.session.selectedIds()).toEqual([1, 2]);
  });

  it("leaves both fingers to the camera, so a pinch still zooms", () => {
    const harness = planner();
    const seen = reachedCanvas(harness);

    harness.press(ONE, finger(1));
    harness.press(by(ONE, 200, 200), finger(2));
    vi.advanceTimersByTime(600);

    expect(seen).toEqual([1, 2]);
    expect(harness.session.state().carrying).toBe(false);
    expect(harness.session.selectedIds()).toEqual([]);
  });

  it("draws a box from one finger and hands it back when a second lands", () => {
    const harness = planner();
    harness.session.setTool(PlannerTool.BOX);
    const seen = reachedCanvas(harness);

    // The box tool is the one press touch still claims on the way down: it has
    // nothing to do with what is under the finger.
    harness.press(GROUND, finger(1));
    harness.drag(by(GROUND, 20, 20));
    expect(seen).toEqual([]);

    harness.press(by(GROUND, 120, 120), finger(2));
    expect(seen).toEqual([2]);

    // The box is over rather than still growing: dragging the first finger
    // across a tower no longer sweeps it up.
    harness.drag(ONE);
    expect(harness.session.selectedIds()).toEqual([]);
  });

  it("puts a drag back when a second pointer joins it", () => {
    const harness = planner();
    harness.press(ONE);
    harness.drag(by(ONE, 100, 0));
    expect(harness.placements.get(1)).toEqual({ x: 100, y: 0 });

    harness.press(by(ONE, 300, 200), finger(2));

    // Restored, and the gesture is finished: both pointers are the camera's
    // now, so a pinch does not drag the building along with the zoom.
    expect(harness.placements.get(1)).toEqual({ x: 0, y: 0 });
    expect(at(harness, 1)).toEqual({ x: 0, y: 0 });
    expect(harness.session.state().movedCount).toBe(0);

    harness.drag(by(ONE, 200, 0));
    expect(harness.placements.get(1)).toEqual({ x: 0, y: 0 });
  });

  it("puts a carried selection back on the chip's behalf", () => {
    const harness = planner();
    harness.press(ONE, finger(1));
    vi.advanceTimersByTime(400);
    harness.drag(by(ONE, 100, 0));
    expect(harness.placements.get(1)).toEqual({ x: 100, y: 0 });

    harness.session.putBack();

    const state = harness.session.state();
    expect(state.carrying).toBe(false);
    expect(state.movedCount).toBe(0);
    expect(at(harness, 1)).toEqual({ x: 0, y: 0 });
    expect(harness.placements.get(1)).toEqual({ x: 0, y: 0 });
    // The selection survives: putting a move back is not a deselect.
    expect(harness.session.selectedIds()).toEqual([1]);
  });

  it("leaves the selection alone when nothing is in hand", () => {
    const harness = planner();
    harness.session.selectOnly([1, 2]);
    harness.session.putBack();
    expect(harness.session.selectedIds()).toEqual([1, 2]);
  });
});

/* ── Storing and placing (issue #50) ──────────────────────────────────────── */

describe("storing", () => {
  it("takes the selection off the yard on Delete", () => {
    const harness = planner();
    harness.click(ONE);
    harness.key("Delete");

    const state = harness.session.state();
    expect(state.storedCount).toBe(1);
    expect(harness.session.plan.get(1)?.stored).toBe(true);
    // Drawn nowhere, and out of the selection: it cannot be dragged now.
    expect(harness.hidden.has(1)).toBe(true);
    expect(harness.session.selectedIds()).toEqual([]);
  });

  it("takes Backspace too, and frees the cells it left", () => {
    const harness = planner();
    harness.click(ONE);
    harness.key("Backspace");

    expect(harness.session.state().storedCount).toBe(1);
    // Tower two can now be dragged onto tower one's old spot.
    harness.press(TWO);
    harness.drag(by(TWO, -200, 0));
    harness.release(by(TWO, -200, 0));
    expect(at(harness, 2)).toEqual({ x: 0, y: 0 });
  });

  it("is one undo entry however many it took", () => {
    const harness = planner();
    harness.session.selectOnly([1, 2]);

    expect(harness.session.store()).toBe(2);
    expect(harness.session.state().undoLabel).toBe("Store · 2 buildings");

    harness.session.undo();

    expect(harness.session.state().storedCount).toBe(0);
    expect(at(harness, 1)).toEqual({ x: 0, y: 0 });
    expect(at(harness, 2)).toEqual({ x: 200, y: 0 });
    // Drawn again, and back where they stood.
    expect(harness.hidden.size).toBe(0);
    expect(harness.placements.get(1)).toEqual({ x: 0, y: 0 });
  });

  it("names the one building it stored", () => {
    const harness = planner();
    harness.session.selectOnly([1]);
    harness.session.store();
    expect(harness.session.state().undoLabel).toContain("Store ");
  });

  it("does nothing with an empty selection", () => {
    const harness = planner();
    expect(harness.session.store()).toBe(0);
    expect(harness.session.state().canUndo).toBe(false);
  });

  it("clears the whole yard as one entry", () => {
    const harness = planner();
    const total = harness.session.plan.buildings().length;

    expect(harness.session.clearYard()).toBe(total);

    expect(harness.session.state().storedCount).toBe(total);
    expect(harness.session.plan.buildings()).toEqual([]);
    expect(harness.session.state().undoLabel).toBe(`Store · ${total} buildings`);

    harness.session.undo();
    expect(harness.session.state().storedCount).toBe(0);
    expect(harness.session.plan.buildings()).toHaveLength(total);
  });

  it("blocks Apply while anything is in the drawer, and names it", () => {
    const harness = planner();
    expect(harness.session.checklist().ok).toBe(true);

    harness.session.selectOnly([1]);
    harness.session.store();

    const checklist = harness.session.checklist();
    expect(checklist.ok).toBe(false);
    const row = checklist.rows.find((entry) => entry.key === "placed");
    expect(row?.ok).toBe(false);
    expect(row?.items.map((item) => item.id)).toEqual([1]);
    expect(row?.items[0]?.label).toContain("drawer");
  });

  it("refuses every part of it in a read-only session", () => {
    const harness = planner({ readOnly: true });
    harness.session.selectOnly([1]);

    expect(harness.session.store()).toBe(0);
    expect(harness.session.clearYard()).toBe(0);
    harness.key("Delete");

    expect(harness.session.state().storedCount).toBe(0);
    expect(harness.session.state().canUndo).toBe(false);
  });
});

describe("placing from the drawer", () => {
  /** Stores tower one and picks it back up. */
  const inHand = (): Harness => {
    const harness = planner();
    harness.session.selectOnly([1]);
    harness.session.store();
    expect(harness.session.startPlacing(1)).toBe(true);
    return harness;
  };

  it("follows the pointer by its own centre, then drops on a click", () => {
    const harness = inHand();
    expect(harness.session.state().placing).toBe(true);
    expect(harness.session.state().carrying).toBe(true);

    // A 70-unit tower centred on (400, 300) has its origin at (365, 265),
    // snapped onto the five-unit grid.
    const target = blueprintToWorld(400, 300);
    harness.drag(target);
    expect(harness.placements.get(1)).toEqual({ x: 365, y: 265 });

    harness.press(target);

    const state = harness.session.state();
    expect(state.placing).toBe(false);
    expect(state.storedCount).toBe(0);
    expect(at(harness, 1)).toEqual({ x: 365, y: 265 });
    expect(harness.hidden.has(1)).toBe(false);
    expect(state.undoLabel).toContain("Place ");
  });

  it("is boxed green on a free spot and red on a building or off the plot (desk fix B)", () => {
    const harness = inHand();
    harness.drag(blueprintToWorld(400, 300));
    expect(harness.inHand()).toBe(true);
    expect(harness.faulted().has(1)).toBe(false);

    // Half on tower two at (200, 0): red, and tower two outlined as the one in the way.
    harness.drag(blueprintToWorld(235, 35));
    expect(harness.faulted().has(1)).toBe(true);
    expect(harness.faulted().has(2)).toBe(true);

    // Off the plot, where nothing is in the way: still red.
    harness.drag(blueprintToWorld(-700, 0));
    expect(harness.faulted().has(1)).toBe(true);
    // A click there still puts nothing down.
    harness.press(blueprintToWorld(-700, 0));
    expect(harness.session.state().placing).toBe(true);
    expect(harness.session.state().storedCount).toBe(1);
  });

  it("undoes back into the drawer", () => {
    const harness = inHand();
    const target = blueprintToWorld(400, 300);
    harness.drag(target);
    harness.press(target);

    harness.session.undo();

    expect(harness.session.state().storedCount).toBe(1);
    expect(harness.session.plan.get(1)?.stored).toBe(true);
    expect(harness.hidden.has(1)).toBe(true);
  });

  it("keeps it in hand when the spot is taken", () => {
    const harness = inHand();

    // Straight over tower two, which has not moved.
    harness.drag(TWO);
    expect(harness.session.state().dragInvalid).toBe(true);
    harness.press(TWO);

    const state = harness.session.state();
    expect(state.placing).toBe(true);
    expect(state.storedCount).toBe(1);
    expect(state.canUndo).toBe(true); // the store, not a placement
    expect(state.undoLabel).toContain("Store");
  });

  it("goes back to the drawer on Escape", () => {
    const harness = inHand();
    harness.drag(blueprintToWorld(400, 300));

    harness.key("Escape");

    const state = harness.session.state();
    expect(state.placing).toBe(false);
    expect(state.carrying).toBe(false);
    expect(state.storedCount).toBe(1);
    expect(harness.hidden.has(1)).toBe(true);
    // Nothing was committed, so the only entry is the store itself.
    expect(state.undoLabel).toContain("Store");
  });

  it("goes back to the drawer on the Put back chip", () => {
    const harness = inHand();
    harness.drag(blueprintToWorld(400, 300));

    harness.session.putBack();

    expect(harness.session.state().placing).toBe(false);
    expect(harness.session.state().storedCount).toBe(1);
  });

  it("refuses a building that is not in the drawer, and a read-only session", () => {
    const harness = planner();
    expect(harness.session.startPlacing(1)).toBe(false);

    const readOnly = planner({ readOnly: true });
    expect(readOnly.session.startPlacing(1)).toBe(false);
  });

  it("hides the drawer's buildings again after a rebase rebuilds the sprites", () => {
    const harness = planner();
    harness.session.selectOnly([1]);
    harness.session.store();
    expect(harness.hidden.has(1)).toBe(true);

    // A batch action rebuilds the renderer's sprites from the new save, and
    // fresh sprites are all visible.
    harness.hidden.clear();
    harness.session.rebase(testYard());

    expect(harness.session.state().storedCount).toBe(1);
    expect(harness.hidden.has(1)).toBe(true);
  });

  it("drops a stored building the yard no longer has", () => {
    const harness = planner();
    harness.session.selectOnly([3]);
    harness.session.store();

    harness.session.rebase(yardOf([BUILDINGS[0]!, BUILDINGS[1]!]));

    expect(harness.session.state().storedCount).toBe(0);
    expect(harness.session.plan.get(3)).toBeUndefined();
  });
});

describe("placing a run from the drawer (issue #57)", () => {
  /** Stores both cannon towers — one stack of two — and picks the first up. */
  const armed = (): Harness => {
    const harness = planner();
    harness.session.selectOnly([1, 2]);
    harness.session.store();
    expect(harness.session.startPlacing(1)).toBe(true);
    expect(harness.session.armedStack()).toEqual({ type: 20, level: 1 });
    return harness;
  };

  const FIRST = blueprintToWorld(400, 300);
  const SECOND = blueprintToWorld(200, 300);

  it("keeps the row armed after a drop while the stack has more", () => {
    const harness = armed();
    harness.drag(FIRST);
    harness.press(FIRST);

    const state = harness.session.state();
    expect(at(harness, 1)).toEqual({ x: 365, y: 265 });
    expect(state.storedCount).toBe(1);
    // Tower two is in hand now, without another trip to the drawer.
    expect(state.placing).toBe(true);
    expect(state.carrying).toBe(true);
    expect(harness.session.selectedIds()).toEqual([2]);
    expect(harness.session.armedStack()).toEqual({ type: 20, level: 1 });
    expect(harness.hidden.has(2)).toBe(false);
  });

  it("starts the next one under the pointer, blocked until it moves", () => {
    const harness = armed();
    harness.drag(FIRST);
    harness.press(FIRST);
    expect(harness.session.state().dragInvalid).toBe(true);

    // A second click on the same spot puts nothing down and drops nothing.
    harness.press(FIRST);
    expect(harness.session.state().storedCount).toBe(1);
    expect(harness.session.state().placing).toBe(true);

    harness.drag(SECOND);
    expect(harness.session.state().dragInvalid).toBe(false);
  });

  it("lets go when the stack runs out", () => {
    const harness = armed();
    harness.drag(FIRST);
    harness.press(FIRST);
    harness.drag(SECOND);
    harness.press(SECOND);

    const state = harness.session.state();
    expect(state.storedCount).toBe(0);
    expect(state.placing).toBe(false);
    expect(state.carrying).toBe(false);
    expect(harness.session.armedStack()).toBeNull();
    expect(at(harness, 2)).toEqual({ x: 165, y: 265 });
  });

  it("is one undo entry per building", () => {
    const harness = armed();
    harness.drag(FIRST);
    harness.press(FIRST);
    harness.drag(SECOND);
    harness.press(SECOND);
    expect(harness.session.state().undoLabel).toContain("Place ");

    harness.session.undo();
    expect(harness.session.state().storedCount).toBe(1);
    expect(harness.session.plan.get(2)?.stored).toBe(true);
    expect(harness.session.plan.get(1)?.stored).toBe(false);

    harness.session.undo();
    expect(harness.session.state().storedCount).toBe(2);

    // The third entry back is the store itself.
    expect(harness.session.state().undoLabel).toContain("Store");
  });

  it("stops on Escape and puts the one in hand back", () => {
    const harness = armed();
    harness.drag(FIRST);
    harness.press(FIRST);

    harness.key("Escape");

    const state = harness.session.state();
    expect(state.placing).toBe(false);
    expect(state.carrying).toBe(false);
    expect(state.storedCount).toBe(1);
    expect(harness.hidden.has(2)).toBe(true);
    expect(harness.session.armedStack()).toBeNull();
    // The one already placed stays placed: Escape is not an undo.
    expect(at(harness, 1)).toEqual({ x: 365, y: 265 });
  });

  it("leaves nothing selected once the one in hand is back in the drawer", () => {
    const harness = armed();
    harness.drag(FIRST);
    harness.press(FIRST);
    // Tower two is in hand, and selected while it is.
    expect(harness.session.selectedIds()).toEqual([2]);

    harness.key("Escape");
    expect(harness.session.state().selectionCount).toBe(0);
    expect(harness.session.selectedIds()).toEqual([]);

    // The Put back chip is the same path.
    harness.session.startPlacing(2);
    harness.session.putBack();
    expect(harness.session.selectedIds()).toEqual([]);

    // Whereas the last one placed is on the yard, so it stays selected.
    harness.session.startPlacing(2);
    harness.drag(SECOND);
    harness.press(SECOND);
    expect(harness.session.state().placing).toBe(false);
    expect(harness.session.selectedIds()).toEqual([2]);
  });

  it("stops on the secondary button", () => {
    const harness = armed();
    harness.drag(FIRST);
    harness.press(FIRST);

    harness.press(SECOND, { button: 2, buttons: 2 });

    expect(harness.session.state().placing).toBe(false);
    expect(harness.session.state().storedCount).toBe(1);
  });

  it("stops when another tool is chosen", () => {
    const harness = armed();
    harness.drag(FIRST);
    harness.press(FIRST);

    harness.session.setTool(PlannerTool.BOX);

    const state = harness.session.state();
    expect(state.tool).toBe(PlannerTool.BOX);
    expect(state.placing).toBe(false);
    expect(state.storedCount).toBe(1);
    expect(harness.hidden.has(2)).toBe(true);
  });

  it("only follows with the same type and level", () => {
    // One tower and one wall stored: placing the tower leaves the wall alone.
    const harness = planner();
    harness.session.selectOnly([1, 3]);
    harness.session.store();
    harness.session.startPlacing(1);
    harness.drag(FIRST);
    harness.press(FIRST);

    const state = harness.session.state();
    expect(state.placing).toBe(false);
    expect(state.storedCount).toBe(1);
    expect(harness.session.plan.get(3)?.stored).toBe(true);
  });
});

/* ── Nearby outlines (#231) ───────────────────────────────────────────────── */

describe("nearby outlines while something is in hand (#231)", () => {
  // A cannon looks 140 units out round its 70-unit footprint: tower one at
  // (0, 0) sees tower two at (200, 0), and the wall at (-300, -300) is out.

  it("outlines the neighbours of a carried building, not the building itself", () => {
    const harness = planner();
    harness.click(ONE);
    expect(harness.nearby()).toEqual(new Set([2]));

    // Over by the wall, away from tower two.
    harness.drag(by(ONE, -200, -200));
    expect(harness.nearby()).toEqual(new Set([3]));
  });

  it("clears them once the carry is dropped or put back", () => {
    const harness = planner();
    harness.click(ONE);
    harness.drag(by(ONE, 0, 150));
    harness.click(by(ONE, 0, 150));
    expect(harness.session.state().carrying).toBe(false);
    expect(harness.nearby().size).toBe(0);

    // Tower two still has tower one, in its new spot, beside it.
    harness.click(TWO);
    expect(harness.nearby()).toEqual(new Set([1]));
    harness.key("Escape");
    expect(harness.nearby().size).toBe(0);
  });

  it("shows them through a press-and-drag too, and not for a marquee", () => {
    const harness = planner();
    harness.press(ONE);
    harness.drag(by(ONE, 20, 0));
    expect(harness.nearby()).toEqual(new Set([2]));
    harness.release(by(ONE, 20, 0));
    expect(harness.nearby().size).toBe(0);

    harness.press(GROUND, { shiftKey: true });
    harness.drag(by(GROUND, 50, 50));
    expect(harness.nearby().size).toBe(0);
  });

  it("shows nothing in a read-only session, where nothing can be picked up", () => {
    const harness = planner({ readOnly: true });
    harness.click(ONE);
    expect(harness.nearby().size).toBe(0);
  });

  it("outlines round a building out of the drawer, at the spot it follows", () => {
    const harness = planner();
    harness.session.selectOnly([1]);
    harness.session.store();
    harness.session.startPlacing(1);
    // Starts where it was stored from, beside tower two.
    expect(harness.nearby()).toEqual(new Set([2]));

    harness.drag(blueprintToWorld(400, 300));
    expect(harness.nearby().size).toBe(0);

    harness.key("Escape");
    expect(harness.nearby().size).toBe(0);
  });

  it("takes in each building of a run as it lands", () => {
    const harness = planner();
    harness.session.selectOnly([1, 2]);
    harness.session.store();
    harness.session.startPlacing(1);

    harness.drag(blueprintToWorld(400, 300));
    harness.press(blueprintToWorld(400, 300));
    // Tower two is in hand on the spot tower one just took.
    expect(harness.session.state().placing).toBe(true);
    expect(harness.nearby()).toEqual(new Set([1]));

    harness.drag(blueprintToWorld(250, 300));
    expect(harness.nearby()).toEqual(new Set([1]));
  });
});

/* ── Half-finished layouts (owner decision 2026-10-05) ───────────────────── */

describe("a layout with buildings in the drawer", () => {
  /** The three-building yard as saved with tower 2 in the drawer. */
  const halfLayout = (): Layout => ({
    slot: 4,
    name: "Half",
    version: LAYOUT_VERSION,
    expansion: 0,
    updatedAt: 1_700_000_000,
    nodes: [
      { id: 1, t: 20, x: 0, y: 200 },
      { id: 3, t: 17, x: -300, y: -300 },
    ],
    stored: [{ id: 2, t: 20 }],
  });

  it("puts the drawer into the save payload", () => {
    const harness = planner();
    harness.session.selectOnly([2]);
    harness.session.store();

    const payload = harness.session.payload();
    expect(payload.nodes.map((node) => node.id).sort()).toEqual([1, 3]);
    expect(payload.stored).toEqual([{ id: 2, t: 20 }]);
  });

  it("sends no drawer field when the drawer is empty", () => {
    const harness = planner();
    expect("stored" in harness.session.payload()).toBe(false);
  });

  it("loads the stored buildings back into the drawer, as one undo", () => {
    const harness = planner();
    harness.session.load(halfLayout());

    expect(harness.session.plan.storedIds()).toEqual([2]);
    expect(at(harness, 1)).toEqual({ x: 0, y: 200 });
    expect(harness.session.state().unplacedCount).toBe(1);
    // Apply stays blocked on it.
    expect(harness.session.checklist().ok).toBe(false);

    harness.session.undo();
    expect(harness.session.plan.storedIds()).toEqual([]);
    expect(at(harness, 1)).toEqual({ x: 0, y: 0 });
    expect(at(harness, 2)).toEqual({ x: 200, y: 0 });
  });

  it("lets a placed building land where a lifted one stood", () => {
    const harness = planner();
    const layout = halfLayout();
    layout.nodes[0] = { id: 1, t: 20, x: 200, y: 0 };

    const result = harness.session.load(layout);

    expect(result.didNotFit).toEqual([]);
    expect(at(harness, 1)).toEqual({ x: 200, y: 0 });
    expect(harness.session.plan.storedIds()).toEqual([2]);
    harness.session.undo();
    expect(at(harness, 1)).toEqual({ x: 0, y: 0 });
    expect(at(harness, 2)).toEqual({ x: 200, y: 0 });
  });

  it("puts a building the layout does not name in the drawer when it stands on a saved spot, as one undo", () => {
    const harness = planner();
    // Saved before tower 2 existed, with tower 1 where tower 2 stands now.
    const result = harness.session.load({
      ...halfLayout(),
      nodes: [
        { id: 1, t: 20, x: 200, y: 0 },
        { id: 3, t: 17, x: -300, y: -300 },
      ],
      stored: [],
    });

    expect(result.cleared.map((miss) => miss.id)).toEqual([2]);
    expect(at(harness, 1)).toEqual({ x: 200, y: 0 });
    expect(harness.session.plan.storedIds()).toEqual([2]);
    expect(harness.session.plan.validate().valid).toBe(true);
    // Apply waits until it is placed.
    expect(harness.session.checklist().ok).toBe(false);

    harness.session.undo();
    expect(harness.session.plan.storedIds()).toEqual([]);
    expect(at(harness, 1)).toEqual({ x: 0, y: 0 });
    expect(at(harness, 2)).toEqual({ x: 200, y: 0 });
  });

  it("takes buildings out of the drawer when the layout places them (Clear yard, then Load)", () => {
    const harness = planner();
    harness.session.clearYard();

    harness.session.load({
      ...halfLayout(),
      nodes: [
        { id: 1, t: 20, x: 0, y: 0 },
        { id: 2, t: 20, x: 200, y: 200 },
        { id: 3, t: 17, x: -300, y: -300 },
      ],
      stored: [],
    });

    expect(harness.session.plan.storedIds()).toEqual([]);
    expect(at(harness, 2)).toEqual({ x: 200, y: 200 });
    expect(stillOccupies(harness, 2, 1)).toBe(true);

    harness.session.undo();
    expect(harness.session.plan.storedIds()).toEqual([1, 2, 3]);
  });

  it("puts the drawer back when a preview is closed", () => {
    const harness = planner();
    harness.session.selectOnly([3]);
    harness.session.store();

    harness.session.load(halfLayout(), { preview: true });
    expect(harness.session.plan.storedIds()).toEqual([2]);
    expect(at(harness, 3)).toEqual({ x: -300, y: -300 });

    harness.session.dismissPreview();
    expect(harness.session.plan.storedIds()).toEqual([3]);
    expect(at(harness, 1)).toEqual({ x: 0, y: 0 });
    expect(at(harness, 2)).toEqual({ x: 200, y: 0 });
    expect(stillOccupies(harness, 2, 1)).toBe(true);
    expect(harness.session.state().dirty).toBe(true);
  });
});

/* ── The unsaved plan's restore (owner, 20 Dec 2026) ─────────────────────── */

describe("restoring an unsaved plan", () => {
  const draftLayout = (): Layout => ({
    slot: -1,
    name: "Your unsaved plan",
    version: LAYOUT_VERSION,
    expansion: 0,
    updatedAt: 1_700_000_000,
    nodes: [
      { id: 1, t: 20, x: 0, y: 200 },
      { id: 3, t: 17, x: -300, y: -300 },
    ],
    stored: [{ id: 2, t: 20 }],
  });

  it("puts positions and the drawer back as one undo, leaving the plan unsaved", () => {
    const harness = planner();
    harness.session.restore(draftLayout(), null, "");

    expect(at(harness, 1)).toEqual({ x: 0, y: 200 });
    expect(harness.session.plan.storedIds()).toEqual([2]);
    const state = harness.session.state();
    expect(state.dirty).toBe(true);
    expect(state.slot).toBeNull();
    expect(state.undoLabel).toBe("Restore unsaved plan");

    harness.session.undo();
    expect(at(harness, 1)).toEqual({ x: 0, y: 0 });
    expect(harness.session.plan.storedIds()).toEqual([]);
  });

  it("keeps the slot the plan belonged to, so Save goes back to it", () => {
    const harness = planner();
    harness.session.restore(draftLayout(), 3, "Ring");
    expect(harness.session.state().slot).toBe(3);
    expect(harness.session.state().slotName).toBe("Ring");
    expect(harness.session.state().dirty).toBe(true);
  });

  it("a yard changed since: a building gone is skipped, one built on a restored spot goes in the drawer", () => {
    // Tower 2 sold; tower 4 built since, standing where the plan puts tower 1.
    const harness = planner({
      buildings: [
        { id: 1, t: 20, X: 0, Y: 0 },
        { id: 3, t: 17, X: -300, Y: -300 },
        { id: 4, t: 20, X: 0, Y: 200 },
      ],
    });
    const result = harness.session.restore(draftLayout(), null, "");

    expect(at(harness, 1)).toEqual({ x: 0, y: 200 });
    expect(result.cleared.map((miss) => miss.id)).toEqual([4]);
    expect(harness.session.plan.storedIds()).toEqual([4]);
    expect(harness.session.plan.validate().valid).toBe(true);
    // Apply waits until it is placed.
    expect(harness.session.checklist().ok).toBe(false);
  });

  it("a read-only planner restores nothing", () => {
    const harness = planner({ readOnly: true });
    harness.session.restore(draftLayout(), null, "");
    expect(at(harness, 1)).toEqual({ x: 0, y: 0 });
    expect(harness.session.state().canUndo).toBe(false);
  });
});

/* ── Upgrade walls: picking (owner, 2026-11-04) ───────────────────────────── */

describe("wall picking", () => {
  /** Two towers, and three walls: one far off, two beside the towers. */
  const WALLED: readonly BuildingData[] = [
    ...BUILDINGS,
    { id: 4, t: 17, X: 0, Y: 100 },
    { id: 5, t: 17, X: 40, Y: 100 },
  ];
  const WALL_3 = tileCentre(17, -300, -300);
  const WALL_4 = tileCentre(17, 0, 100);

  const picking = (cancel?: () => void): Harness => {
    const harness = planner(
      cancel ? { buildings: WALLED, onWallPickCancel: cancel } : { buildings: WALLED },
    );
    harness.session.setWallPick(true);
    harness.session.setTool(PlannerTool.BOX);
    return harness;
  };

  const sorted = (harness: Harness): number[] =>
    harness.session.selectedIds().sort((a, b) => a - b);

  it("picks only the walls a box touches, and moves nothing", () => {
    const harness = picking();

    harness.press(blueprintToWorld(-50, -50));
    harness.drag(blueprintToWorld(300, 150));
    // Live while the box is drawn, walls only.
    expect(sorted(harness)).toEqual([4, 5]);
    harness.release(blueprintToWorld(300, 150));

    expect(sorted(harness)).toEqual([4, 5]);
    expect(harness.session.state().wallPicking).toBe(true);
    expect(at(harness, 1)).toEqual({ x: 0, y: 0 });
    expect(harness.session.state().dirty).toBe(false);
  });

  it("adds each new box to the pick rather than replacing it", () => {
    const harness = picking();

    harness.press(blueprintToWorld(-50, 50));
    harness.drag(blueprintToWorld(100, 150));
    harness.release(blueprintToWorld(100, 150));
    harness.press(blueprintToWorld(-350, -350));
    harness.drag(blueprintToWorld(-250, -250));
    harness.release(blueprintToWorld(-250, -250));

    expect(sorted(harness)).toEqual([3, 4, 5]);
  });

  it("takes a wall in or out with a click, and ignores a click on anything else", () => {
    const harness = picking();

    harness.click(WALL_3);
    harness.click(WALL_4);
    expect(sorted(harness)).toEqual([3, 4]);

    harness.click(WALL_4);
    harness.click(ONE);
    harness.click(GROUND);
    expect(sorted(harness)).toEqual([3]);
    expect(at(harness, 1)).toEqual({ x: 0, y: 0 });
    expect(harness.session.state().carrying).toBe(false);
  });

  it("draws the box with one finger, without Shift", () => {
    const harness = picking();

    harness.press(blueprintToWorld(-50, -50), finger(1));
    harness.drag(blueprintToWorld(300, 150));
    harness.release(blueprintToWorld(300, 150), finger(1));

    expect(sorted(harness)).toEqual([4, 5]);
  });

  it("puts the pick back when a second finger turns the box into a pinch", () => {
    const harness = picking();
    harness.session.selectOnly([3]);

    harness.press(blueprintToWorld(-50, -50), finger(1));
    harness.drag(blueprintToWorld(300, 150));
    harness.press(blueprintToWorld(400, 300), finger(2));

    expect(sorted(harness)).toEqual([3]);
  });

  it("with Select, a tap picks a wall and bare ground is left to the camera", () => {
    vi.useFakeTimers();
    try {
      const harness = picking();
      harness.session.setTool(PlannerTool.SELECT);
      const seen = reachedCanvas(harness);

      harness.click(WALL_4, finger(1));
      harness.click(ONE, finger(1));
      expect(sorted(harness)).toEqual([4]);

      // A long press on a wall never lifts it while picking.
      harness.press(WALL_4, finger(1));
      vi.advanceTimersByTime(2000);
      harness.release(WALL_4, finger(1));
      expect(harness.session.state().carrying).toBe(false);
      expect(seen.length).toBeGreaterThan(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("Select all picks every wall; entering keeps only the walls of a selection", () => {
    const harness = planner({ buildings: WALLED });
    harness.session.selectOnly([1, 2, 4]);
    harness.session.setWallPick(true);
    expect(sorted(harness)).toEqual([4]);

    harness.session.pickAllWalls();
    expect(sorted(harness)).toEqual([3, 4, 5]);
    expect(harness.session.wallCount()).toBe(3);

    // Find's rows pick the walls among what they name.
    harness.session.selectOnly([1, 5]);
    expect(sorted(harness)).toEqual([5]);
  });

  it("Escape asks the owner to end the mode instead of clearing the pick", () => {
    const cancel = vi.fn();
    const harness = picking(cancel);
    harness.session.selectOnly([3, 4]);

    harness.key("Escape");
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(sorted(harness)).toEqual([3, 4]);
  });

  it("swallows the keys that would move or store the pick", () => {
    const harness = picking();
    harness.session.selectOnly([4]);

    harness.key("ArrowRight");
    harness.key("Delete");
    expect(at(harness, 4)).toEqual({ x: 0, y: 100 });
    expect(harness.session.state().storedCount).toBe(0);
  });

  it("is refused to a read-only session", () => {
    const harness = planner({ buildings: WALLED, readOnly: true });
    harness.session.setWallPick(true);
    expect(harness.session.state().wallPicking).toBe(false);
  });
});

/* ── The wall line (owner, 16 Nov 2026) ───────────────────────────────────── */

describe("drawing walls from the drawer as a line (owner, 16 Nov 2026)", () => {
  /**
   * Tower one at (0, 0) and four walls off in a corner, all stored and the
   * Block stack armed. A main-yard wall is 20 units across.
   */
  const WALLS: readonly BuildingData[] = [
    { id: 1, t: 20, X: 0, Y: 0 },
    { id: 10, t: 17, X: -300, Y: -300 },
    { id: 11, t: 17, X: -280, Y: -300 },
    { id: 12, t: 17, X: -260, Y: -300 },
    { id: 13, t: 17, X: -240, Y: -300 },
  ];

  /** Where a click lands to put a corner on the Block whose origin is `(x, y)`. */
  const block = (x: number, y: number): Point => blueprintToWorld(x + 10, y + 10);

  const drawing = (): Harness => {
    const harness = planner({ buildings: WALLS });
    harness.session.selectOnly([10, 11, 12, 13]);
    expect(harness.session.store()).toBe(4);
    expect(harness.session.startPlacing(10)).toBe(true);
    return harness;
  };

  /**
   * A straight line from x = -100 to x = 100 along y = 20: eleven Blocks, the
   * four from x = 0 to 60 on tower one. Four walls: four green, four red,
   * three grey.
   */
  const across = (harness: Harness): void => {
    harness.click(block(-100, 20));
    harness.click(block(100, 20));
  };

  it("arms the stack without putting anything in hand", () => {
    const harness = drawing();
    const state = harness.session.state();
    expect(state.carrying).toBe(false);
    expect(state.placing).toBe(false);
    expect(state.line).toMatchObject({ type: 17, anchors: 0, place: 0, stock: 4 });
    expect(harness.session.armedStack()).toEqual({ type: 17, level: state.line?.level });
    expect(harness.session.selectedIds()).toEqual([]);
  });

  it("puts single walls down one click each with the switch on Single (owner, 31 Dec 2026)", () => {
    const harness = drawing();
    expect(harness.session.state().walls).toEqual({ mode: "row", left: 4 });
    // A corner put down and not placed goes with the switch.
    harness.click(block(-100, 20));
    harness.session.setWallMode("single");
    expect(harness.session.state()).toMatchObject({
      line: null,
      placing: true,
      carrying: true,
      walls: { mode: "single", left: 4 },
    });

    harness.click(block(-100, 20));
    expect(harness.placements.get(10)).toEqual({ x: -100, y: 20 });
    expect(harness.session.state()).toMatchObject({ storedCount: 3, walls: { mode: "single", left: 3 } });
    // On tower one: refused, still in hand.
    harness.click(block(20, 20));
    expect(harness.session.state()).toMatchObject({ storedCount: 3, placing: true });

    // Back to Row: the wall put down stays, the rest are a line again.
    harness.session.setWallMode("row");
    expect(harness.session.state()).toMatchObject({
      storedCount: 3,
      placing: false,
      carrying: false,
      line: { type: 17, anchors: 0, stock: 3 },
      walls: { mode: "row", left: 3 },
    });
    harness.session.undo();
    expect(harness.session.state().storedCount).toBe(4);
  });

  it("starts on the mode chosen before, and leaves other buildings alone", () => {
    const harness = planner({ buildings: WALLS });
    harness.session.setWallMode("single");
    harness.session.selectOnly([1, 10]);
    harness.session.store();
    expect(harness.session.state().walls).toBeNull();
    harness.session.startPlacing(1);
    expect(harness.session.state()).toMatchObject({ placing: true, walls: null });
    harness.session.setWallMode("row");
    expect(harness.session.state()).toMatchObject({ placing: true, line: null });
    harness.session.setWallMode("single");
    harness.session.startPlacing(10);
    expect(harness.session.state().walls).toEqual({ mode: "single", left: 1 });
    harness.click(block(-100, 20));
    expect(harness.session.state()).toMatchObject({ placing: false, walls: null });
  });

  it("draws Rime Walls (165) as a line too, in a Frozen Wasteland yard (owner, 11 Dec 2026)", () => {
    const harness = planner({
      buildings: [
        { id: 1, t: 20, X: 0, Y: 0 },
        { id: 20, t: 165, X: -300, Y: -300 },
        { id: 21, t: 165, X: -280, Y: -300 },
      ],
    });
    harness.session.selectOnly([20, 21]);
    expect(harness.session.store()).toBe(2);
    expect(harness.session.startPlacing(20)).toBe(true);
    const state = harness.session.state();
    expect(state.carrying).toBe(false);
    expect(state.line).toMatchObject({ type: 165, anchors: 0, place: 0, stock: 2 });
  });

  it("shows the Block in hand under the mouse before the first click, green or red (desk fix B)", () => {
    const harness = drawing();
    harness.drag(block(-100, 20));
    expect(harness.lineCells()).toEqual(["build"]);
    expect(harness.placements.get(10)).toEqual({ x: -100, y: 20 });
    // On tower one: red, and no wall drawn there.
    harness.drag(block(20, 20));
    expect(harness.lineCells()).toEqual(["blocked"]);
    expect(harness.hidden.has(10)).toBe(true);
    // The box alone places nothing: ✓ needs a corner.
    expect(harness.session.state().line).toMatchObject({ anchors: 0, place: 0, blocked: 0 });
    expect(harness.session.placeLine()).toBe(0);
    // The first click puts a corner where the box was.
    harness.click(block(-100, 20));
    expect(harness.session.state().line?.anchors).toBe(1);
  });

  it("puts a corner down per click, and says what each Block comes to", () => {
    const harness = drawing();
    across(harness);
    expect(harness.session.state().line).toMatchObject({ anchors: 2, place: 4, blocked: 4, short: 3, stock: 4 });
    // x = -100 to -40 green; -20 is free but the fifth, so grey; 0 to 60 on
    // the tower, red; 80 and 100 grey.
    expect(harness.lineCells()).toEqual([
      ...["build", "build", "build", "build"],
      "short",
      ...["blocked", "blocked", "blocked", "blocked"],
      ...["short", "short"],
    ]);
  });

  it("draws the stack's own walls on the green Blocks, and hides them again when it stops", () => {
    const harness = drawing();
    across(harness);
    expect(harness.placements.get(10)).toEqual({ x: -100, y: 20 });
    expect(harness.placements.get(13)).toEqual({ x: -40, y: 20 });
    for (const id of [10, 11, 12, 13]) expect(harness.hidden.has(id)).toBe(false);
    // Nothing is placed until ✓: the plan still has all four in the drawer.
    expect(harness.session.state().storedCount).toBe(4);

    harness.session.putBack();
    expect(harness.session.state().line).toBeNull();
    for (const id of [10, 11, 12, 13]) expect(harness.hidden.has(id)).toBe(true);
    expect(harness.lineCells()).toBeNull();
  });

  it("places the green Blocks in order as one undo step; the grey ones are not placed", () => {
    const harness = drawing();
    across(harness);
    expect(harness.session.placeLine()).toBe(4);

    expect([10, 11, 12, 13].map((id) => at(harness, id))).toEqual([
      { x: -100, y: 20 },
      { x: -80, y: 20 },
      { x: -60, y: 20 },
      { x: -40, y: 20 },
    ]);
    const state = harness.session.state();
    expect(state.storedCount).toBe(0);
    // The stack is empty, so the line is done and the drawer row lets go.
    expect(state.line).toBeNull();
    expect(harness.session.armedStack()).toBeNull();
    expect(state.undoLabel).toBe("Place · 4 buildings");

    harness.session.undo();
    expect(harness.session.state().storedCount).toBe(4);
    expect(harness.session.plan.get(10)?.stored).toBe(true);
  });

  it("keeps drawing from the stack while walls are left", () => {
    const harness = drawing();
    harness.click(block(-100, 20));
    harness.click(block(-80, 20));
    expect(harness.session.placeLine()).toBe(2);
    const state = harness.session.state();
    expect(state.line).toMatchObject({ anchors: 0, stock: 2 });
    expect(state.storedCount).toBe(2);
  });

  it("takes the last corner on Backspace, a right-click, Ctrl+Z and ↶", () => {
    const harness = drawing();
    harness.click(block(-100, 20));
    harness.click(block(100, 20));
    harness.click(block(100, 100));
    harness.click(block(200, 100));
    expect(harness.session.state().line?.anchors).toBe(4);

    harness.key("Backspace");
    expect(harness.session.state().line?.anchors).toBe(3);
    // Backspace does not store anything while drawing.
    expect(harness.session.state().storedCount).toBe(4);

    expect(harness.contextMenu()).toBe(true);
    expect(harness.session.state().line?.anchors).toBe(2);

    harness.key("z", { ctrlKey: true });
    expect(harness.session.state().line?.anchors).toBe(1);

    expect(harness.session.undoCorner()).toBe(true);
    expect(harness.session.state().line?.anchors).toBe(0);
    expect(harness.session.undoCorner()).toBe(false);

    // With no corner left, a right-click stops drawing.
    expect(harness.contextMenu()).toBe(true);
    expect(harness.session.state().line).toBeNull();
    // And with nothing drawn, the browser's menu is left alone.
    expect(harness.contextMenu()).toBe(false);
  });

  it("lets the line go on Escape, then stops on a second Escape", () => {
    const harness = drawing();
    across(harness);
    harness.key("Escape");
    expect(harness.session.state().line).toMatchObject({ anchors: 0 });
    harness.key("Escape");
    expect(harness.session.state().line).toBeNull();
    expect(harness.session.state().storedCount).toBe(4);
  });

  it("follows the mouse with the next stretch, but ✓ places only the corners put down", () => {
    const harness = drawing();
    harness.click(block(-100, 20));
    harness.drag(block(-40, 20));
    expect(harness.session.state().line?.place).toBe(4);
    // The mouse leaves the yard for the bar: the live stretch goes.
    harness.canvas.dispatchEvent(new PointerEvent("pointerleave", { pointerType: "mouse" }));
    expect(harness.session.state().line?.place).toBe(1);
    harness.drag(block(-40, 20));
    expect(harness.session.placeLine()).toBe(1);
    expect(at(harness, 10)).toEqual({ x: -100, y: 20 });
  });

  it("ends the line on a double-click on the last corner: the stretch stops following", () => {
    const harness = drawing();
    harness.click(block(-100, 20));
    harness.click(block(-60, 20));
    harness.click(block(-60, 20));
    expect(harness.session.state().line).toMatchObject({ anchors: 2, finished: true, place: 3 });
    harness.drag(block(-60, 200));
    expect(harness.session.state().line?.place).toBe(3);
  });

  it("draws on the blueprint's own squares, flat, one per Block on the grid", () => {
    const harness = drawing();
    across(harness);
    const seen = harness.lineVisual();
    expect(seen?.flat).toBe(true);
    // The first Block, at (-100, 20): the 20-unit tile a wall there would have.
    expect(seen?.cells[0]?.corners).toEqual(rectCorners(tileRect(17, -100, 20)));
    expect(seen?.anchors[0]).toEqual([blueprintToWorld(-90, 30).x, blueprintToWorld(-90, 30).y]);
  });

  it("keeps the line across a switch to 3D and back; only the stretch to the mouse goes", () => {
    const harness = drawing();
    across(harness);
    harness.drag(block(100, 100));
    expect(harness.lineCells()).toHaveLength(15);

    harness.setView(YardView.ISO);
    // The pointer was read in the other view: the live stretch goes, the corners stay.
    expect(harness.session.state().line).toMatchObject({ anchors: 2, place: 4, blocked: 4, short: 3 });
    expect(harness.lineCells()).toHaveLength(11);
    expect(harness.lineVisual()?.flat).toBe(false);

    harness.setView(YardView.BLUEPRINT);
    expect(harness.lineVisual()?.flat).toBe(true);
    expect(harness.session.state().line?.anchors).toBe(2);
    expect(harness.session.placeLine()).toBe(4);
    expect(at(harness, 10)).toEqual({ x: -100, y: 20 });
    expect(at(harness, 13)).toEqual({ x: -40, y: 20 });
  });

  it("pans on a drag rather than putting a corner down", () => {
    const harness = drawing();
    harness.press(block(-100, 20));
    harness.drag(block(0, 200));
    harness.release(block(0, 200));
    expect(harness.session.state().line?.anchors).toBe(0);
  });

  it("takes a finger's taps as corners and a double-tap as the end", () => {
    const harness = drawing();
    const touch = { pointerType: "touch" } as const;
    harness.click(block(-100, 20), touch);
    harness.click(block(-60, 20), touch);
    harness.click(block(-60, 20), touch);
    expect(harness.session.state().line).toMatchObject({ anchors: 2, finished: true, place: 3 });
    expect(harness.session.placeLine()).toBe(3);
  });

  it("stops when another tool is chosen or wall picking starts, putting the walls back out of sight", () => {
    const harness = drawing();
    across(harness);
    harness.session.setTool(PlannerTool.BOX);
    expect(harness.session.state().line).toBeNull();
    for (const id of [10, 11, 12, 13]) expect(harness.hidden.has(id)).toBe(true);

    harness.session.setTool(PlannerTool.SELECT);
    harness.session.startPlacing(10);
    harness.session.setWallPick(true);
    expect(harness.session.state().line).toBeNull();
  });

  it("leaves one building at a time for anything that is not a wall (#57)", () => {
    const harness = planner({ buildings: WALLS });
    harness.session.selectOnly([1]);
    harness.session.store();
    harness.session.startPlacing(1);
    expect(harness.session.state().line).toBeNull();
    expect(harness.session.state().placing).toBe(true);
  });

  it("refuses a read-only session", () => {
    const harness = planner({ buildings: WALLS, readOnly: true });
    expect(harness.session.startPlacing(10)).toBe(false);
    expect(harness.session.state().line).toBeNull();
  });
});
