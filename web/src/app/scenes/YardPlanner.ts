import type {
  ApplyLayoutResponse,
  BaseLoadResponse,
  BuildingDataMap,
  BuildingHealthData,
  FiredTrap,
  Layout,
  LayoutPayload,
  MushroomSave,
  Resources,
  TrapPlacement,
} from "@/api/types";
import { ApiError, NetworkError } from "@/api/http";
import {
  applyConflictIds,
  applyLayout,
  rearmTraps as postTrapRearm,
  upgradeWalls as postWallUpgrade,
} from "@/api/yardplanner";
import type { Camera } from "@/game/Camera";
import { TRAP_TYPES } from "@/game/yard/buildingCosts";
import { hasLayoutSlots } from "@/game/yard/planner/access";
import { blueprintToWorld } from "@/game/yard/planner/blueprint";
import type { Checklist } from "@/game/yard/planner/checklist";
import type { LoadMiss, LoadResult } from "@/game/yard/planner/layout";
import type { PlanNode } from "@/game/yard/planner/placement";
import { PlannerSession, PlannerTool, type PlannerState } from "@/game/yard/planner/PlannerSession";
import {
  CentreMarker,
  loadOverlays,
  RangeLayer,
  saveOverlays,
  type OverlayToggles,
} from "@/game/yard/planner/RangeLayer";
import { computeCoverage, coverageTowers, type Coverage } from "@/game/yard/planner/coverage";
import { DeadZoneLayer } from "@/game/yard/planner/DeadZoneLayer";
import { sameTypeIds } from "@/game/yard/planner/selectType";
import { isPickableWall } from "@/game/yard/planner/wallPick";
import { typeName } from "@/game/yard/planner/summary";
import { footprintCentre, footprintOf } from "@/game/yard/YardGrid";
import type { Yard } from "@/game/yard/yardModel";
import { YardView, type YardRenderer } from "@/game/yard/YardRenderer";
import type { Notices } from "@/ui/maproom/Notices";
import type { Panel } from "@/ui/Panel";
import { CoveragePanel } from "@/ui/yard/CoveragePanel";
import { ComparePanel } from "@/ui/yard/ComparePanel";
import { diffLayouts, sideStats, slotUnplaced, slotView, statRows } from "@/game/yard/planner/compare";
import type { CompareDiff } from "@/game/yard/planner/PlannerOverlay";
import { CENTRE_NOTE, onYardCentre } from "@/game/yard/planner/centreHover";
import { PlannerBar, type OverlayName } from "@/ui/yard/PlannerBar";
import {
  isPhone,
  type PhoneSheet,
  PlannerLayout,
  plannerLayout,
  shownSheet,
  undoName,
} from "@/ui/yard/plannerLayout";
import { InventoryPanel } from "@/ui/yard/InventoryPanel";
import { yardSnapshotPanel } from "@/ui/yard/YardSnapshotPanel";
import { captionLines, snapshotFileName, type SnapshotCaption } from "@/game/yard/yardSnapshot";
import { composeSnapshot, pictureBlob } from "@/game/yard/snapshotPicture";
import { notePlannerActivity } from "@/game/presence/plannerActivity";
import {
  applyPanel,
  banner,
  checklistPanel,
  confirmPanel,
  describeLoadProblems,
  didNotFitPanel,
  rearmPanel,
  type BannerAction,
} from "@/ui/yard/PlannerDialogs";
import {
  hasSeenPlannerHint,
  markPlannerHintSeen,
  plannerHelpPanel,
  type HelpTab,
} from "@/ui/yard/PlannerHelp";
import { SearchPanel } from "@/ui/yard/SearchPanel";
import { wallUpgradePanel, type WallUpgradePanel } from "@/ui/yard/WallUpgradePanel";
import { YardPlannerLayouts, type LayoutSlotStorage } from "./YardPlannerLayouts";
import { YardPlannerBlueprints } from "./YardPlannerBlueprints";
import { DRAFT_NAME, YardPlannerDraft } from "./YardPlannerDraft";

/**
 * Planner mode, from the scene's side.
 *
 * `YardScene` owns the yard and the camera and knows nothing about plans;
 * `PlannerSession` owns the plan and knows nothing about the network;
 * `YardPlannerLayouts` owns the slots. This is the seam between them, and it
 * holds the rules that are neither geometry nor transport: Apply is blocked by
 * the local checklist before the server ever sees it (design §3, F17 and §8,
 * Q4), a load reports what would not fit without placing it (§8, Q8), and
 * leaving with unsaved changes asks first.
 */

const NOTICE = "yard-planner";

/**
 * The three things that can fill a phone's one sheet slot (#45): the coverage
 * panel (still named "inspector", for the building sheet it replaced), a
 * docked panel (the drawer, the checklist, Find, Layouts, a dialog) and More. Whichever the player raised last is shown; the others stay open
 * underneath, keeping their state, and come back when it closes. "none" is
 * the yard kept clear while a building is moved (`shownSheet`).
 */
type Sheet = PhoneSheet;
const SHEET_CLASSES: readonly (Sheet | "none")[] = ["inspector", "dock", "more", "none"];


/** What an Apply did with decorations (#128), for the scene to merge and say. */
export interface AppliedStorage {
  /** Decorations the layout left out, now in storage. */
  readonly stored: readonly number[];
  /** Decorations put down out of storage. */
  readonly placed: readonly number[];
  readonly researchdata?: Record<string, unknown>;
  readonly buildinghealthdata?: BuildingHealthData;
  /** The mushrooms where the server put them: one a building landed on has moved (#263). */
  readonly mushrooms?: MushroomSave;
}

/** The slot pane's highlights while comparing (#9). */
export interface CompareVisuals {
  readonly diff: CompareDiff;
}

/**
 * What the scene does for compare (#9): the planner builds the slot's yard
 * and the figures; the scene owns the canvas, so it splits it and draws the
 * second pane.
 */
export interface PlannerCompareHooks {
  /** Splits the canvas and draws `yard` beside the plan; `labels` name the panes, plan's first. */
  start(yard: Yard, labels: readonly [string, string]): void;
  highlight(visuals: CompareVisuals): void;
  end(): void;
}

export interface YardPlannerOptions {
  yard: Yard;
  renderer: YardRenderer;
  camera: Camera;
  canvas: HTMLCanvasElement;
  /** Where the bars and panels are docked. */
  overlay: HTMLElement;
  notices: Notices;
  /**
   * What covers the top of the canvas outside the planner (the yard's HUD
   * since #171), which stays mounted under the planner's bars and is
   * measured again once they are gone (see `onInset`).
   */
  readOnlyToolbar: HTMLElement;
  /**
   * Opens the planner for reading only (design §8, Q5): the yard is not the
   * player's own, or it is not loaded in build mode.
   *
   * The session refuses every edit and the bar drops the controls that would
   * write to the yard; Apply, the batch actions and the layout slots are never
   * reachable, so the three network calls below cannot fire.
   */
  readOnly?: boolean;
  /**
   * Traps the attack save recorded as fired, from the load response.
   *
   * One of the two sources the re-arm button counts; the other is whatever a
   * loaded layout named that this yard no longer has (plan §3.4).
   */
  firedtraps?: readonly FiredTrap[];
  /**
   * Called after a successful apply, with the yard the server wrote.
   *
   * `resources` is the pool as the server now holds it, and the scene raises
   * the "Moved N buildings" notice, because the planner closes on Apply (§8,
   * Q4) and takes its own notices with it. Apply starts no upgrades: planning
   * them in Layout was removed on 2026-11-03 (owner). `storage` is what Apply
   * did with decorations (#128): the storage and health it left, and which
   * went in and came out.
   */
  onApplied: (
    buildingdata: BuildingDataMap,
    moved: number,
    resources: Resources | undefined,
    storage: AppliedStorage,
  ) => void;
  /**
   * Called after a batch action the server completed, with the save as it now
   * holds it.
   *
   * Unlike `onApplied` this does **not** close the planner: the player is in
   * the middle of a layout and a wall upgrade is not the end of it. The scene
   * rebuilds its yard and must then call `rebase` so the plan keeps its
   * positions and its undo stack over the new levels. `mushrooms` comes with
   * a trap re-arm, which may have moved one (#263).
   */
  onYardChanged: (buildingdata: BuildingDataMap, resources: Resources, mushrooms?: MushroomSave) => void;
  /** Switches the renderer's view and re-bounds the camera to match. */
  onView: (view: YardView) => void;
  /**
   * Called whenever the chrome overlaying the canvas changes height, in CSS
   * px from the viewport's top and bottom edges, so the scene can keep the
   * fit-to-plot floor out from under the bars.
   */
  onInset: (inset: { top: number; bottom: number }) => void;
  /**
   * Called whenever the plan changes — a drag step, a drop, an undo, a load, a
   * rebase — so the scene can refresh anything drawn from the buildings'
   * current positions, the minimap above all.
   *
   * A bare signal rather than the plan itself, and optional, so the session
   * still knows nothing about what is listening. Fires once per pointer move
   * during a drag, which is exactly the rate a live minimap wants.
   */
  onPlanChanged?: () => void;
  /**
   * The pointer is over something worth naming in the yard's status line, or
   * over nothing.
   *
   * Today that is "Yard centre", when the pointer is on the middle of the
   * plot (`centreHover.ts`). The planner has no readout of its own — the bottom bar is the
   * plan's arithmetic and the summary is the selection's — so the line the
   * scene already owns is where this belongs.
   */
  onHint?: (note: string | null) => void;
  /** Called when the planner closes itself. */
  onExit: () => void;
  /**
   * The save the yard was read from, and the scene's side of compare (#9).
   * Both, or the Layouts panel offers no Compare.
   */
  save?: BaseLoadResponse;
  compare?: PlannerCompareHooks;
  /**
   * Why the Blueprint view cannot be opened in this yard, or null/absent
   * when it can (`access.ts`, `blueprintBlock`).
   */
  blueprintBlocked?: string | null;
  /**
   * Apply takes whatever is left in the drawer out of the yard instead of
   * refusing (the tribe yard editor, LOCAL only, where the plan designs the yard).
   */
  drawerRemoves?: boolean;
  /**
   * Why the Yard Planner tools are locked in this yard, or null/absent when
   * they are not (`access.ts`, `plannerToolBlock`; owner, beta 8): layout
   * slots past the first, Tower ranges and Dead zones, Find, the yard
   * picture, Compare and the many-walls Upgrade walls.
   */
  toolsBlocked?: string | null;
  /**
   * The outpost or Inferno yard this planner is over (outposts WP5): Apply,
   * the wall upgrade and the trap re-arm act on it, an outpost's charged to
   * the main pool and the Inferno's to the Inferno purse; the Inferno's
   * layout slots are its own. Undefined on the main yard.
   */
  baseid?: string;
  /**
   * Who the yard picture's caption names (owner, 2026-11-11): the player and
   * their level. Absent, the picture carries the game's name only.
   */
  snapshotCaption?: () => SnapshotCaption;
  /**
   * Where this yard's unsaved plan is kept on this device (`draft.ts`,
   * `draftKey`: the player and the yard), or absent for none: a read-only
   * planner and the tribe yard editor keep no draft.
   */
  draftKey?: string;
  /** An isolated yard uses its own slot storage and applies position changes only. */
  positionEdits?: {
    storage: LayoutSlotStorage;
    apply(payload: LayoutPayload): Promise<ApplyLayoutResponse>;
  };
}

export class YardPlanner {
  private readonly options: YardPlannerOptions;
  private readonly session: PlannerSession;
  private readonly layouts: YardPlannerLayouts;
  /** Shared blueprints (beta 12): the main yard's and the Inferno's own planner only. */
  private readonly blueprints: YardPlannerBlueprints | null;
  /** The unsaved plan kept on this device (owner, 20 Dec 2026), or null when none is kept. */
  private readonly draft: YardPlannerDraft | null;
  private readonly bar: PlannerBar;
  /** Re-measures the bars when they change height (#192). */
  private barObserver: ResizeObserver | null = null;
  private readonly dock: HTMLElement;
  /**
   * The coverage panel's own dock, on the other side of the canvas.
   *
   * Design §4.1 puts it opposite the stack of transient panels, so a checklist
   * or a search box docked in that column does not push it around. It used to
   * hold the building inspector too, which opened on every selection; that
   * was removed on 2026-11-03 (owner: nothing may open over the yard while a
   * building is picked up or moved).
   */
  private readonly inspectorDock: HTMLElement;
  /**
   * Where the help card sits: centred over the canvas rather than in the left
   * column with the checklist and the search box.
   *
   * It is the one panel here that is not a reply to something the player just
   * did — the first opening puts it up unasked — so it has to be where they
   * are already looking, and it has to be obvious enough that dismissing it is
   * a decision rather than an accident.
   */
  private readonly helpDock: HTMLElement;

  private openPanel: Panel | null = null;
  /** The compare panel while comparing with a slot (#9). */
  private comparePanel: ComparePanel | null = null;
  private helpPanel: Panel | null = null;
  private coveragePanel: CoveragePanel | null = null;
  private search: SearchPanel | null = null;
  private inventory: InventoryPanel | null = null;
  /** The drawer count the docked panels were last drawn from. */
  private storedShown = 0;
  private notice: HTMLElement | null = null;
  private applying = false;
  private batching = false;
  /** The Upgrade walls panel while walls are being picked, or null. */
  private wallPanel: WallUpgradePanel | null = null;
  /** The tool to give back when wall picking ends: the mode turns Box on. */
  private toolBeforePick: PlannerTool | null = null;
  /** The pick the wall panel last drew, so a still box redraws nothing. */
  private wallPickKey = "";

  /** The yard as the server last told us it is. Replaced by `rebase`. */
  private yard: Yard;
  /** Fired traps from the load response, struck off as they are put back. */
  private fired: readonly FiredTrap[];
  /** Trap positions a loaded layout named that this yard has no building for. */
  private missingTraps: readonly TrapPlacement[] = [];

  /** True when nothing in this session may change the yard (§8, Q5). */
  private readonly readOnly: boolean;

  /* ── The overlays (issues #4 and #54) ───────────────────────────────── */

  /** Every placed tower's reach, land and air kept apart. */
  private readonly ranges = new RangeLayer();
  /** What no tower reaches, hatched (#55). */
  private readonly deadZones = new DeadZoneLayer();
  /**
   * The plan's coverage (#55) and the towers it was sampled from, as a key:
   * sampled again only when a tower moves, levels or goes, not on every
   * refresh, which runs once per pointer move during a drag.
   */
  private coverage: Coverage | null = null;
  private coverageKey = "";
  /** The player closed the coverage view; it stays shut until Dead zones is turned on again. */
  private coverageClosed = false;
  /** The crosshair and axes at yard (0, 0). */
  private readonly centreMark = new CentreMarker();
  /** Which of them are on, remembered across sessions. */
  private overlays: OverlayToggles = loadOverlays();
  /** The last thing `onHint` was told, so a still pointer says nothing twice. */
  private hint: string | null = null;

  /* ── Phones (#45) ───────────────────────────────────────────────────── */

  private layout: PlannerLayout = PlannerLayout.DESKTOP;
  /** The screen is touched: help and the bar speak of taps. */
  private touch = false;
  /** The sheet the player raised last. */
  private sheet: Sheet = "inspector";
  /** The sheet actually showing, "none" while the yard is kept clear, or null off a phone. */
  private showing: Sheet | "none" | null = null;
  /**
   * A phone keeps the yard clear of sheets for a move: set when a building is
   * picked up, cleared by a tap or by anything that raises a sheet
   * (`shownSheet`). A player could not line a building up under its own sheet.
   */
  private yardClear = false;
  /** How far the bars cut into the viewport, for the edge scroll. */
  private insets = { top: 0, bottom: 0 };
  private dockObserver: MutationObserver | null = null;
  /** A phone's selection row, at the top of More: Select all of a type. */
  private readonly phoneTools: HTMLElement;
  private readonly selectAll: HTMLButtonElement;
  private selectAllIds: number[] = [];

  constructor(options: YardPlannerOptions) {
    this.options = options;
    this.yard = options.yard;
    this.fired = options.firedtraps ?? [];
    this.readOnly = options.readOnly ?? false;

    this.dock = document.createElement("div");
    this.dock.className = "planner-dock";
    options.overlay.append(this.dock);

    this.inspectorDock = document.createElement("div");
    this.inspectorDock.className = "planner-dock planner-dock--right";
    options.overlay.append(this.inspectorDock);

    this.helpDock = document.createElement("div");
    this.helpDock.className = "planner-help-dock";
    options.overlay.append(this.helpDock);

    this.phoneTools = document.createElement("div");
    this.phoneTools.className = "planner-inspector__tools";
    this.selectAll = document.createElement("button");
    this.selectAll.type = "button";
    this.selectAll.className = "btn btn--ghost planner-inspector__select-all";
    this.selectAll.addEventListener("click", () => this.session.selectOnly(this.selectAllIds));
    this.phoneTools.append(this.selectAll);

    this.session = new PlannerSession({
      yard: options.yard,
      renderer: options.renderer,
      camera: options.camera,
      canvas: options.canvas,
      onChange: () => this.refreshBar(),
      onViewToggle: () => {
        this.setView(
          this.session.state().view === YardView.ISO ? YardView.BLUEPRINT : YardView.ISO,
        );
      },
      onFind: () => this.openSearch(),
      onRanges: () => this.toggleOverlay("ranges"),
      onTap: () => this.tapped(),
      onWallPickCancel: () => this.endWallPick(),
      readOnly: this.readOnly,
      insets: () => this.insets,
      ...(options.drawerRemoves && { drawerRemoves: true }),
    });

    // Development only: the film scripts store walls and tap exact yard spots (wall line, 16 Nov 2026).
    if (import.meta.env.DEV) {
      const { camera, canvas, renderer } = options;
      (window as unknown as { __planner?: unknown }).__planner = {
        session: this.session,
        screenOf: (x: number, y: number) => {
          const screen = camera.worldToScreen(renderer.yardToWorld(x, y));
          const rect = canvas.getBoundingClientRect();
          return { x: screen.x + rect.left, y: screen.y + rect.top };
        },
        centreOn: (x: number, y: number, zoom?: number) => {
          const world = renderer.yardToWorld(x, y);
          if (zoom !== undefined) camera.zoomAt(zoom, camera.worldToScreen(world));
          camera.centreOn(world);
          camera.dirty = true;
        },
      };
    }

    const hasSlots = options.positionEdits !== undefined || hasLayoutSlots(options.yard);
    this.layouts = new YardPlannerLayouts({
      session: this.session,
      dock: this.dock,
      // An outpost has no layout slots (`BasePlanner.as:41`, #191): no panel, no Ctrl+S.
      // The Inferno yard has its own (owner decision 2026-10-29).
      readOnly: this.readOnly || !hasSlots,
      ...(options.positionEdits && { storage: options.positionEdits.storage }),
      ...(options.baseid !== undefined ? { baseid: options.baseid } : {}),
      onLoad: (layout) => this.loadLayout(layout, false),
      onPreview: (layout) => this.loadLayout(layout, true),
      locked: options.toolsBlocked ?? null,
      onLocked: () => this.toolLocked(),
      ...(options.save && options.compare && options.baseid === undefined
        ? { onCompare: (layout: Layout) => this.openCompare(layout) }
        : {}),
      notify: (message, level) =>
        options.notices.show(NOTICE, message, {
          level,
          ...(level === "info" ? { timeoutMs: 4000 } : {}),
        }),
    });

    // Shared blueprints (owner, 18 Dec 2026): in the main yard and the
    // Inferno, never an outpost or a read-only planner. The layer the last
    // visit showed comes back when the yard may use them.
    const yardKind = options.yard.kind;
    this.blueprints =
      !this.readOnly && !options.positionEdits && (yardKind === "main" || yardKind === "inferno")
        ? new YardPlannerBlueprints({
            session: this.session,
            dock: this.dock,
            renderer: options.renderer,
            kind: yardKind,
            expansion: options.yard.expansionLevel,
            ...(yardKind === "inferno" && options.baseid !== undefined ? { baseid: options.baseid } : {}),
            showBlueprintView: () => this.setView(YardView.BLUEPRINT),
            notify: (message, level) =>
              options.notices.show(NOTICE, message, {
                level,
                ...(level === "info" ? { timeoutMs: 4000 } : {}),
              }),
          })
        : null;
    if (this.blueprints && !(options.toolsBlocked ?? null)) void this.blueprints.restore();

    this.bar = new PlannerBar({
      onTool: (tool) => this.session.setTool(tool),
      onView: (view) => this.setView(view),
      onOverlay: (name) => this.toggleOverlay(name),
      onUndo: () => this.session.undo(),
      onRedo: () => this.session.redo(),
      onFind: () => this.toggleSearch(),
      onLayouts: () => {
        const panel = this.layouts.panelElement;
        if (panel && this.hiddenOnPhone(panel)) {
          this.reveal(panel);
          return;
        }
        void this.layouts.toggle();
      },
      ...(this.blueprints
        ? {
            onBlueprints: () => {
              // Sharing and pasting need a Yard Planner, as Blueprint view does.
              if (this.toolLocked()) return;
              const panel = this.blueprints?.panelElement;
              if (panel && this.hiddenOnPhone(panel)) {
                this.reveal(panel);
                return;
              }
              void this.blueprints?.toggle();
            },
          }
        : {}),
      onChecklist: () => this.showChecklist(),
      onUpgradeWalls: () => this.toggleWallPick(),
      onRearmTraps: () => this.showRearm(),
      onApply: () => this.apply(),
      onPutBack: () => this.session.putBack(),
      onLineUndo: () => this.session.undoCorner(),
      onLineClear: () => this.session.clearLine(),
      onLinePlace: () => this.session.placeLine(),
      onStore: () => this.storeSelection(),
      onClearYard: () => this.confirmClearYard(),
      onInventory: () => this.toggleInventory(),
      onHelp: () => this.openHelp("basics", false),
      onSnapshot: () => this.showSnapshot(),
      onExit: () => this.requestExit(),
      onMore: () => this.applySheet(),
    }, {
      readOnly: this.readOnly,
      layouts: hasSlots,
      positionOnly: options.positionEdits !== undefined,
    });
    this.bar.mount(options.overlay);
    // A press on the planner's own bars and panels is work in it, as a plan
    // edit is (`refreshBar`): "Stay protected?" waits while the player is busy
    // here, as Apply is the only save the server hears (#275, beta.4).
    if (!this.readOnly) {
      for (const chrome of [this.bar.toolbar, this.bar.actionBar, this.dock, this.inspectorDock, this.helpDock]) {
        chrome.addEventListener("pointerdown", this.noteWork, { passive: true });
      }
    }
    this.applyLayout();
    window.addEventListener("resize", this.onResize);
    // A panel docked on a phone is raised over the other sheets; one closing
    // lets whatever was under it show again.
    if (typeof MutationObserver !== "undefined") {
      this.dockObserver = new MutationObserver((records) => {
        if (records.some((record) => record.target === this.dock && record.addedNodes.length > 0)) {
          this.raise("dock");
        } else {
          this.applySheet();
        }
      });
      this.dockObserver.observe(this.dock, { childList: true });
      this.dockObserver.observe(this.inspectorDock, { childList: true });
    }
    this.reportPlannerInset();
    // The bars grow a row when their contents wrap (a slot name, a selection,
    // a narrower window): the zoom, minimap and fit follow them (#192).
    if (typeof ResizeObserver !== "undefined") {
      this.barObserver = new ResizeObserver(() => this.reportPlannerInset());
      this.barObserver.observe(this.bar.toolbar);
      this.barObserver.observe(this.bar.actionBar);
    }

    // The unsaved plan (owner, 20 Dec 2026): asked about before the first
    // refresh, which would clear a draft the open plan does not match.
    this.draft =
      !this.readOnly && !options.drawerRemoves && options.draftKey !== undefined
        ? new YardPlannerDraft({
            key: options.draftKey,
            session: this.session,
            yard: () => this.yard,
            dock: this.helpDock,
            onRestored: (result) => this.reportLoad(result, DRAFT_NAME, false, "plan"),
          })
        : null;
    this.draft?.start();
    if (this.draft) {
      window.addEventListener("pagehide", this.keepDraft);
      window.addEventListener("beforeunload", this.keepDraft);
      document.addEventListener("visibilitychange", this.onVisibility);
    }

    this.session.attach();
    this.mountOverlays();
    // The crosshair holds its size on screen, so it has to hear about a wheel
    // as well as about a plan edit.
    options.renderer.watchZoom((zoom) => this.centreMark.setZoom(zoom));
    this.bar.setOverlays(this.shownOverlays);
    this.bar.setBlueprintBlocked(options.blueprintBlocked ?? null);
    this.bar.setToolsLocked(this.toolsBlocked);
    options.canvas.addEventListener("pointermove", this.onHoverMove, { passive: true });
    this.refreshBar();
    this.bar.setRearmCount(this.rearmTargets().length);

    // First opening only. The flag is per browser rather than per account: it
    // is about whether this person has seen the card, and the client has no
    // per-player settings to hang it on.
    if (!hasSeenPlannerHint() && !this.draft?.asking) this.openHelp("basics", true);
  }

  /** The page is being hidden or closed: the unsaved plan is kept now, not in two seconds. */
  private readonly keepDraft = (): void => this.draft?.flush();

  private readonly onVisibility = (): void => {
    if (document.visibilityState === "hidden") this.draft?.flush();
  };

  /** True when there are edits that have not been saved to a slot. */
  get hasUnsavedChanges(): boolean {
    return this.session.state().dirty;
  }

  /** Shows the yard flat or isometric. The plan is untouched either way. */
  setView(view: YardView): void {
    if (this.session.state().view === view) return;
    // The Blueprint view needs a Yard Planner and is never offered in an
    // outpost (2026-09-30); the Tab key says why rather than doing nothing.
    const blocked = this.options.blueprintBlocked ?? null;
    if (view === YardView.BLUEPRINT && blocked) {
      this.options.notices.show(NOTICE, `${blocked}.`, { level: "info", timeoutMs: 4000 });
      return;
    }
    this.options.onView(view);
    // The overlays hang off whichever view is showing, and the two draw the
    // same circle differently, so they move before the redraw `viewChanged`
    // sets off rather than after it.
    this.mountOverlays();
    this.session.viewChanged();
  }

  /** Asks before discarding, then closes. */
  requestExit(): void {
    if (
      this.hasUnsavedChanges &&
      !window.confirm("Leave the planner and discard the changes you have not saved?")
    ) {
      return;
    }
    // The player said discard: the draft goes with the changes.
    if (this.hasUnsavedChanges) this.draft?.drop();
    this.options.onExit();
  }

  /**
   * Re-reads a yard a batch action changed, without closing the planner.
   *
   * The scene has already rebuilt its sprites from the new `buildingdata`; this
   * puts them back where the *plan* has them and takes the server's word for
   * the levels, the new traps and anything that has gone.
   */
  rebase(yard: Yard): void {
    this.yard = yard;
    this.session.rebase(yard);
    // The wall panel prices its pick against the yard's new resources.
    this.wallPickKey = "";
    this.refreshBar();
    this.search?.setNodes(this.session.plan.buildings());
  }

  /* ── The overlays: tower ranges and the centre mark ─────────────────── */

  /**
   * Flips one switch in the View menu, remembers it and redraws.
   *
   * Turning Tower ranges on while both families are off would draw nothing and
   * look broken, so it brings Land and Air back with it. Turning the last
   * family off is read as turning the whole thing off, which is what the
   * player just asked for in as many words.
   */
  private toggleOverlay(name: OverlayName): void {
    if (name !== "centre" && this.toolLocked()) return;
    const now = { ...this.overlays, [name]: !this.overlays[name] };
    // Tower ranges and Dead zones both read Land and Air: turning either on
    // with both families off would draw nothing and look broken.
    if ((name === "ranges" || name === "deadZones") && now[name] && !now.land && !now.air) {
      now.land = true;
      now.air = true;
    }
    if ((name === "land" || name === "air") && !now.land && !now.air) {
      now.ranges = false;
      now.deadZones = false;
    }
    if ((name === "land" || name === "air") && now[name] && !now.ranges && !now.deadZones) {
      now.ranges = true;
    }

    if (name === "deadZones" && now.deadZones) this.coverageClosed = false;
    this.overlays = now;
    saveOverlays(now);
    this.bar.setOverlays(this.shownOverlays);
    this.drawOverlays();
    // With nothing selected the coverage panel is up while Dead zones is on,
    // and closed otherwise.
    this.refreshCoverage(this.session.selectedNodes());
  }

  /** Why the Yard Planner tools are locked here, or null (owner, beta 8). */
  private get toolsBlocked(): string | null {
    return this.options.toolsBlocked ?? null;
  }

  /**
   * The overlays as drawn: the saved switches, with Tower ranges and Dead
   * zones off while the tools are locked. The saved choice itself is kept,
   * so building a Yard Planner brings back what the player had on.
   */
  private get shownOverlays(): OverlayToggles {
    return this.toolsBlocked ? { ...this.overlays, ranges: false, deadZones: false } : this.overlays;
  }

  /**
   * True, after saying why, when the Yard Planner tools are locked: every
   * locked tool's way in (its button, its key, a wall pop-up) asks this
   * first, as `setView` does for Blueprint.
   */
  private toolLocked(): boolean {
    const blocked = this.toolsBlocked;
    if (!blocked) return false;
    this.options.notices.show(NOTICE, blocked, { level: "info", timeoutMs: 4000 });
    return true;
  }

  /** Hands both layers to whichever view is showing. */
  private mountOverlays(): void {
    const renderer = this.options.renderer;
    const host =
      renderer.view === YardView.BLUEPRINT ? renderer.flatDecals : renderer.isoDecals;
    host.addChild(this.centreMark.root, this.deadZones.root, this.ranges.root);
  }

  /**
   * Redraws both layers from the plan.
   *
   * Called from `refreshBar`, so once per plan edit, selection change, undo,
   * load and rebase — and once per pointer move during a drag, which is what
   * makes a dragged tower's disc travel with it. Positions come from the
   * renderer rather than from the plan for the same reason the selection
   * outlines do: the plan has not moved yet mid-drag, and the sprites have.
   */
  private drawOverlays(): void {
    const renderer = this.options.renderer;
    const on = this.shownOverlays;

    this.ranges.draw({
      nodes: on.ranges ? this.session.plan.buildings() : [],
      centreOf: (id) => renderer.centreOf(id),
      selected: new Set(this.session.selectedIds()),
      view: renderer.view,
      land: on.ranges && on.land,
      air: on.ranges && on.air,
      kind: this.yard.kind,
      height: this.yard.cellHeight,
      landPct: this.yard.landRangePct,
    });

    this.deadZones.draw({
      coverage: on.deadZones ? this.currentCoverage() : null,
      land: on.land,
      air: on.air,
      yardToWorld: (x, y) => renderer.yardToWorld(x, y),
    });

    if (!on.centre) {
      this.centreMark.draw(null);
      return;
    }
    const halfWidth = this.yard.bounds.yardWidth / 2;
    const halfHeight = this.yard.bounds.yardHeight / 2;
    const at = (x: number, y: number): { x: number; y: number } => renderer.yardToWorld(x, y);
    this.centreMark.draw({
      centre: at(0, 0),
      axes: [
        [at(-halfWidth, 0), at(halfWidth, 0)],
        [at(0, -halfHeight), at(0, halfHeight)],
      ],
    });
  }

  /**
   * The plan's coverage, sampled again only when the towers changed: where
   * one stands, its level (a planned one included) and what it reaches
   * (#55). The plot is the plan's, which is the yard's expansion.
   */
  private currentCoverage(): Coverage {
    const towers = coverageTowers(
      this.session.plan.buildings(),
      this.yard.kind,
      this.yard.cellHeight,
      this.yard.landRangePct,
    );
    const plot = this.session.plan.plot;
    const key = `${plot.halfWidth}x${plot.halfHeight};${towers
      .map((tower) => `${tower.x},${tower.y},${tower.range},${tower.land ? 1 : 0}${tower.air ? 1 : 0}`)
      .join(";")}`;
    if (!this.coverage || key !== this.coverageKey) {
      this.coverage = computeCoverage(towers, plot);
      this.coverageKey = key;
    }
    return this.coverage;
  }

  /** Pans to a yard point: a dead zone's "Show" (#55). */
  private showYardPoint(point: { readonly x: number; readonly y: number }): void {
    const { camera, renderer } = this.options;
    camera.centreOn(renderer.yardToWorld(point.x, point.y));
    camera.dirty = true;
  }

  /**
   * Names the middle cell under the pointer, for the yard's status line.
   *
   * A listener of its own rather than a hook into `PlannerInput`, because the
   * planner's input is about what a press *means* and this is about what the
   * pointer is merely over. It is passive and does nothing but compare two
   * numbers, so it costs nothing on a pointer that is dragging a wall run.
   */
  private readonly onHoverMove = (event: PointerEvent): void => {
    const { camera, canvas, renderer } = this.options;
    const rect = canvas.getBoundingClientRect();
    const pointer = { x: event.clientX - rect.left, y: event.clientY - rect.top };
    const world = camera.screenToWorld(pointer);
    const yard = renderer.worldToYard(world.x, world.y);
    const centre = camera.worldToScreen(renderer.yardToWorld(0, 0));
    this.setHint(onYardCentre(yard, pointer, centre) ? CENTRE_NOTE : null);
  };

  /** Reports a change of hint, and only a change. */
  private setHint(note: string | null): void {
    if (note === this.hint) return;
    this.hint = note;
    this.options.onHint?.(note);
  }

  /* ── Storing (issue #50) ────────────────────────────────────────────── */

  /**
   * Store, from the bar button, the selection chip or Delete.
   *
   * The session drops mushrooms and anything else fixed out of the selection
   * silently, so a marquee that caught one still stores the rest; a press that
   * stored nothing at all is the one case worth a word, because the player
   * pressed a button and watched the yard not change.
   */
  private storeSelection(): void {
    if (this.readOnly) return;
    const stored = this.session.store();
    if (stored === 0) {
      this.options.notices.show(
        NOTICE,
        this.session.state().selectionCount === 0
          ? "Select some buildings first, then press Store."
          : "Nothing there can be stored: mushrooms stay where they are.",
        { level: "warning", timeoutMs: 4000 },
      );
      return;
    }
    // The drawer opens with them in it, and the bar's Undo puts them back: no
    // "Stored N buildings" notice (owner, 13 Nov 2026).
    this.openInventory();
  }

  /**
   * Clear yard: everything not fixed into the drawer, after asking.
   *
   * Asked about rather than simply done, although it is one Ctrl+Z away: a
   * player who mis-clicks watches their whole yard disappear, and undo is not
   * the first thing anyone thinks of in that second.
   */
  private confirmClearYard(): void {
    if (this.readOnly) return;
    const count = this.session.plan.buildings().length;
    // An empty yard is plain to see: nothing to ask, nothing to say (owner, 13 Nov 2026).
    if (count === 0) return;

    this.openDialog(
      confirmPanel({
        title: "Clear the yard?",
        message: `Store all ${count} ${plural(count, "building")}?`,
        note: `Nothing changes in your yard until you press Apply, and ${undoName(this.touch)} puts them all back.`,
        confirmLabel: "Clear yard",
        onConfirm: () => {
          this.closeDialog();
          // The yard empties into the drawer; the bar's Undo puts it all back.
          this.session.clearYard();
          this.openInventory();
        },
        onClose: () => this.closeDialog(),
      }),
    );
  }

  /** Opens the drawer, or brings its contents up to date if it is already up. */
  private openInventory(): void {
    if (this.readOnly) return;
    if (this.inventory && this.hiddenOnPhone(this.inventory.element)) this.reveal(this.inventory.element);
    const panel =
      this.inventory ??
      new InventoryPanel({
        kind: this.yard.kind,
        onPlace: (id) => this.session.startPlacing(id),
        onPutBack: () => this.session.putBack(),
        onClose: () => {
          this.inventory = null;
        },
      }).mount(this.dock);
    this.inventory = panel;
    panel.setNodes(this.session.storedNodes());
  }

  private toggleInventory(): void {
    if (this.inventory && this.hiddenOnPhone(this.inventory.element)) {
      this.reveal(this.inventory.element);
      return;
    }
    if (this.inventory) {
      this.inventory.close();
      this.inventory = null;
      return;
    }
    this.openInventory();
  }

  /** True while walls are drawn as a line from the drawer: the yard's hover outline steps aside. */
  get drawingLine(): boolean {
    return this.session.drawingLine;
  }

  destroy(): void {
    if (import.meta.env.DEV) delete (window as unknown as { __planner?: unknown }).__planner;
    // Closed some other way than Exit (a disconnect, another yard): the plan is kept.
    this.draft?.destroy();
    window.removeEventListener("pagehide", this.keepDraft);
    window.removeEventListener("beforeunload", this.keepDraft);
    document.removeEventListener("visibilitychange", this.onVisibility);
    window.removeEventListener("resize", this.onResize);
    this.dockObserver?.disconnect();
    this.dockObserver = null;
    const overlay = this.options.overlay;
    overlay.classList.remove("planner-phone", "planner-phone--portrait", "planner-phone--landscape");
    for (const name of SHEET_CLASSES) overlay.classList.remove(`planner-sheet--${name}`);
    this.closeCompare();
    this.closeDialog();
    this.helpPanel?.close();
    this.helpPanel = null;
    this.closeCoverage();
    this.search?.close();
    this.search = null;
    this.inventory?.close();
    this.inventory = null;
    this.layouts.destroy();
    this.blueprints?.destroy();
    this.options.canvas.removeEventListener("pointermove", this.onHoverMove);
    this.setHint(null);
    this.options.renderer.watchZoom(null);
    this.session.detach();
    this.ranges.destroy();
    this.deadZones.destroy();
    this.centreMark.destroy();
    this.barObserver?.disconnect();
    this.barObserver = null;
    this.bar.destroy();
    this.dock.remove();
    this.inspectorDock.remove();
    this.helpDock.remove();
    this.options.notices.clear(NOTICE);
    this.options.overlay.style.removeProperty("--planner-top");
    this.options.overlay.style.removeProperty("--planner-bottom");
    this.reportReadOnlyInset();
  }

  /* ── Loading a slot ─────────────────────────────────────────────────── */

  /**
   * Loads a slot, or opens it read-only.
   *
   * Whatever the layout could not place stays exactly where it stood and is
   * named in the banner. §8, Q4 forbids auto-placing it: a building left in the
   * yard can be sitting on the cells the layout wants, so guessing would hide a
   * collision rather than resolve one.
   */
  /* ── Compare (#9) ───────────────────────────────────────────────────── */

  /**
   * Shows `layout` beside the plan: the scene splits the canvas and draws the
   * slot as a yard of its own, both panes highlight what moved and what one
   * side has alone, and the panel sets the two sides' figures against each
   * other. Read-only until Close, or Load this layout.
   */
  private openCompare(layout: Layout): void {
    const { save, compare } = this.options;
    if (!save || !compare) return;
    if (this.toolLocked()) return;
    this.closeCompare();
    this.layouts.close();

    const plan = this.session.plan;
    const slot = slotView(save, layout);
    const diff = diffLayouts(plan.buildings(), layout);
    const rows = statRows(
      sideStats(plan.buildings(), this.yard, plan.plot, plan.unplacedIds().length),
      sideStats(slot.plan.buildings(), slot.yard, slot.plan.plot, slotUnplaced(this.yard, layout)),
    );
    const slotName = `Slot ${layout.slot + 1}: ${layout.name}`;

    compare.start(slot.yard, ["Your plan", slotName]);
    compare.highlight({
      diff: { moved: diff.moved, only: diff.onlySlot },
    });
    this.session.setCompare({ moved: diff.moved, only: diff.onlyPlan });
    this.options.overlay.classList.add("planner--comparing");

    const panel = new ComparePanel({
      slotName,
      rows,
      diff,
      onLoad: () => {
        this.closeCompare();
        this.loadLayout(layout, false);
      },
      onClose: () => this.closeCompare(),
    }).mount(this.options.overlay);
    this.comparePanel = panel;
    panel.focus();
  }

  /** Back to the plan alone, as it was. */
  private closeCompare(): void {
    const panel = this.comparePanel;
    if (!panel) return;
    this.comparePanel = null;
    panel.destroy();
    this.options.overlay.classList.remove("planner--comparing");
    this.session.setCompare(null);
    this.options.compare?.end();
  }

  private loadLayout(layout: Layout, preview: boolean): void {
    const result = this.session.load(layout, { preview });
    this.reportLoad(result, layout.name, preview);
  }

  /** What a load, a preview or a restored draft could not do, in the banner. */
  private reportLoad(result: LoadResult, name: string, preview: boolean, noun?: "layout" | "plan"): void {
    this.layouts.setCurrentSlot(this.session.state().slot);

    const missed = result.didNotFit.length;
    const missedStored = result.didNotFit.filter((miss) => miss.stored).length;
    const message = describeLoadProblems({
      name,
      ...(noun ? { noun } : {}),
      layoutExpansion: result.expansion,
      yardExpansion: this.session.plan.expansion,
      cleared: result.cleared.length,
      didNotFit: missed - missedStored,
      didNotFitStored: missedStored,
      missing: result.missing.length,
    });

    // A preview reports exactly what a load does. It changes nothing, but what
    // it could not place is the whole reason to look at a layout before
    // committing to it — and a read-only session has no other kind of load
    // (issue #17), so returning early here silenced the report for every
    // planner opened on somebody else's yard.
    const actions: BannerAction[] =
      missed > 0
        ? [{ label: "Show me", run: () => this.showDidNotFit(result.didNotFit, result.expansion) }]
        : [];

    if (preview) {
      const head = `Previewing “${name}”. Nothing has been changed.`;
      // Both buttons, not one: a preview that also left something behind has
      // two things to offer, and dropping either strands the player with a
      // preview they cannot close or a list they cannot reach.
      actions.push({
        label: "Close preview",
        run: () => {
          this.session.dismissPreview();
          this.clearBanner();
        },
      });
      this.showBanner(
        message === null ? head : `${head} ${message}`,
        message === null ? "info" : "warning",
        actions,
      );
      return;
    }

    // A saved node with no building is the second source of fired-trap
    // positions: a trap that exploded is deleted from the save, so a layout
    // that still names it is the only record of where it stood.
    this.missingTraps = result.missing
      .filter((entry) => TRAP_TYPES.includes(entry.t))
      .map((entry) => ({ t: entry.t, x: entry.x, y: entry.y }));
    this.bar.setRearmCount(this.rearmTargets().length);

    // What the load put in the drawer has to be placed before Apply. A desktop
    // lists it straight away, as Store and Clear yard do; a phone shows one
    // sheet at a time and the drawer would hide this banner, so the banner
    // gets a button for it instead.
    if (result.cleared.length + missedStored > 0) {
      if (isPhone(this.layout)) actions.push({ label: "Stored", run: () => this.openInventory() });
      else this.openInventory();
    }

    if (message === null) {
      this.clearBanner();
      return;
    }
    this.showBanner(message, "warning", actions);
  }

  /** The per-building list behind the banner's "Show me" (issue #17). */
  private showDidNotFit(misses: readonly LoadMiss[], expansion: number): void {
    this.selectAndFrame(misses.filter((miss) => !miss.stored).map((miss) => miss.id));
    this.openDialog(
      didNotFitPanel({
        misses,
        layoutExpansion: expansion,
        yardExpansion: this.session.plan.expansion,
        onShow: (id) => this.selectAndFrame([id]),
        onClose: () => this.closeDialog(),
      }),
    );
  }

  /* ── Checklist and Apply ────────────────────────────────────────────── */

  private showChecklist(): void {
    const checklist = this.session.checklist();
    this.bar.setBlocking(blockingCount(checklist));
    this.openDialog(
      checklistPanel({
        checklist,
        onShow: (id) => this.selectAndFrame([id]),
        ...(this.readOnly ? {} : { onOpenInventory: () => this.openInventory() }),
        onClose: () => this.closeDialog(),
      }),
    );
  }

  /**
   * Apply: check locally, then say what the click is about to do.
   *
   * The blocking checklist still comes first and still refuses outright (§8,
   * Q4). Apply only moves buildings; it starts no upgrades (owner, 2026-11-03).
   */
  private apply(): void {
    if (this.readOnly || this.applying) return;

    const checklist = this.session.checklist();
    this.bar.setBlocking(blockingCount(checklist));
    if (!checklist.ok) {
      // The checklist opens and says why: no notice beside it (owner, 13 Nov 2026).
      this.showChecklist();
      return;
    }

    const state = this.session.state();
    this.openDialog(
      applyPanel({
        moved: this.session.plan.movedIds().length,
        ...(this.options.drawerRemoves && { removed: this.session.plan.unplacedIds().length }),
        slotName: state.slot === null ? null : state.slotName || `Slot ${state.slot + 1}`,
        dirty: state.dirty,
        onConfirm: (choice) => {
          this.closeDialog();
          void this.runApply(choice);
        },
        onClose: () => this.closeDialog(),
      }),
    );
  }

  /**
   * Sends the layout, optionally saving it to its slot first.
   *
   * The save is awaited rather than fired alongside: Apply closes the planner,
   * so a plan that is not saved first is gone. A failed save is reported and
   * the apply is abandoned, because applying after a failed save is exactly
   * the case the checkbox exists to prevent.
   */
  private async runApply(choice: { saveFirst: boolean }): Promise<void> {
    if (this.readOnly || this.applying) return;
    this.applying = true;
    try {
      const state = this.session.state();
      if (choice.saveFirst && state.slot !== null) {
        await this.layouts.saveTo(state.slot, state.slotName || `Slot ${state.slot + 1}`);
        if (this.session.state().dirty) {
          this.options.notices.show(
            NOTICE,
            "The layout could not be saved, so nothing was applied. Try again, or untick “save first”.",
            { level: "error" },
          );
          return;
        }
      }

      const payload = this.session.payload();
      const response = await (this.options.positionEdits
        ? this.options.positionEdits.apply(payload)
        : applyLayout(payload, this.options.baseid));
      // Applied: the yard is the plan now, so the unsaved plan goes (owner, 20 Dec 2026).
      this.draft?.drop();
      this.options.onApplied(
        response.buildingdata,
        response.moved,
        response.resources,
        {
          stored: response.stored ?? [],
          placed: response.placed ?? [],
          ...(response.researchdata ? { researchdata: response.researchdata } : {}),
          ...(response.buildinghealthdata ? { buildinghealthdata: response.buildinghealthdata } : {}),
          ...(response.mushrooms ? { mushrooms: response.mushrooms } : {}),
        },
      );
    } catch (caught) {
      const ids = applyConflictIds(caught);
      if (ids.length > 0) this.session.faultIds(ids);
      this.options.notices.show(NOTICE, describe(caught, "The server refused the layout."), {
        level: "error",
      });
    } finally {
      this.applying = false;
    }
  }

  /* ── Batch wall upgrade ─────────────────────────────────────────────── */

  /** The bar's Upgrade walls: starts picking, or ends it when it is running. */
  private toggleWallPick(): void {
    if (this.session.wallPicking) this.endWallPick();
    else this.startWallPick();
  }

  /**
   * Upgrade walls (owner, 2026-11-04): a mode for picking walls on the yard,
   * with the wall panel open beside it.
   *
   * The player presses the button first and picks second: a box picks the
   * walls it touches and nothing else, a tap or click takes one wall in or
   * out, and the panel has Select all, Clear and Affordable and says what the
   * pick costs. Walls already selected when the mode starts stay picked, so
   * Find's Walls row still works; `ids`, from a wall's own pop-up, picks those.
   */
  startWallPick(ids?: readonly number[]): void {
    if (this.readOnly || this.options.positionEdits) return;
    // Many walls at once is a Yard Planner tool; one wall upgrades from its pop-up.
    if (this.toolLocked()) return;
    if (this.session.wallPicking && this.wallPanel) {
      if (ids) this.session.selectOnly(ids);
      return;
    }
    if (!this.session.wallPicking) {
      this.toolBeforePick = this.session.state().tool;
      this.session.setWallPick(true);
      // Box on: every drag draws a box, mouse or finger, without Shift. A
      // phone switches it off to scroll the yard between boxes.
      this.session.setTool(PlannerTool.BOX);
    }
    if (ids) this.session.selectOnly(ids);

    const panel = wallUpgradePanel({
      nodes: this.session.selectedNodes(),
      yard: this.yard,
      pick: {
        // Walls only: the level follows the lowest wall, not a level-1 tower.
        allWalls: () => this.session.plan.buildings().filter(isPickableWall),
        onPick: (picked) => this.session.selectOnly(picked),
        touch: this.touch,
      },
      onConfirm: (picked, level) => {
        this.endWallPick();
        this.session.clearSelection();
        void this.runWallUpgrade(picked, level);
      },
      onClose: () => this.endWallPick(),
    });
    this.openDialog(panel);
    this.wallPanel = panel;
    this.wallPickKey = "";
    this.refreshBar();
  }

  /** Leaves wall picking: Cancel, Escape, the panel's close, or another dialog. */
  private endWallPick(): void {
    const panel = this.wallPanel;
    this.wallPanel = null;
    if (this.session.wallPicking) {
      this.session.setWallPick(false);
      if (this.toolBeforePick) this.session.setTool(this.toolBeforePick);
    }
    this.toolBeforePick = null;
    if (panel && this.openPanel === panel) this.closeDialog();
  }

  /** Hands the wall panel the pick, when it changed. */
  private refreshWallPick(): void {
    const panel = this.wallPanel;
    if (!panel) return;
    const nodes = this.session.selectedNodes();
    const key = nodes
      .map((node) => node.id)
      .sort((a, b) => a - b)
      .join(",");
    if (key === this.wallPickKey) return;
    this.wallPickKey = key;
    panel.setNodes(nodes, this.yard);
  }

  private async runWallUpgrade(ids: number[], level: number): Promise<void> {
    if (this.readOnly || this.batching || this.options.positionEdits) return;
    this.batching = true;
    try {
      const response = await postWallUpgrade(ids, level, this.options.baseid);
      // The walls change and the cost floats on the top bar: no notice (owner, 13 Nov 2026).
      this.options.onYardChanged(response.buildingdata, response.resources);
    } catch (caught) {
      this.reportBatchFailure(caught, "The server refused the upgrade.");
    } finally {
      this.batching = false;
    }
  }

  /* ── Trap re-arm ────────────────────────────────────────────────────── */

  /**
   * Every fired trap the planner knows a position for.
   *
   * The two sources — the save's own `firedtraps` and whatever a loaded layout
   * named that this yard has lost — can report the same spot, so they are
   * de-duplicated by type and position. A trap that fired twice at one spot is
   * still one trap to put back.
   */
  private rearmTargets(): TrapPlacement[] {
    const seen = new Set<string>();
    const targets: TrapPlacement[] = [];

    const consider = (trap: TrapPlacement): void => {
      if (!TRAP_TYPES.includes(trap.t)) return;
      const key = `${trap.t}:${trap.x}:${trap.y}`;
      if (seen.has(key)) return;
      seen.add(key);
      targets.push(trap);
    };

    for (const entry of this.fired) consider({ t: entry.t, x: entry.X, y: entry.Y });
    for (const entry of this.missingTraps) consider(entry);
    return targets;
  }

  private showRearm(): void {
    if (this.options.positionEdits) return;
    const traps = this.rearmTargets();
    this.openDialog(
      rearmPanel({
        traps,
        yard: this.yard,
        canPlace: (type, x, y) => this.session.plan.canPlace(type, x, y),
        onShow: (trap) => this.frameSpot(trap),
        onConfirm: (chosen) => {
          this.closeDialog();
          void this.runRearm(chosen);
        },
        onClose: () => this.closeDialog(),
      }),
    );
  }

  private async runRearm(traps: TrapPlacement[]): Promise<void> {
    if (this.readOnly || this.batching || this.options.positionEdits) return;
    this.batching = true;
    try {
      const response = await postTrapRearm(traps, this.options.baseid);

      // The server's list is authoritative for what is still outstanding; the
      // layout-derived half is local, so the placed spots are struck off here.
      this.fired = response.firedtraps ?? [];
      const placed = new Set(traps.map((trap) => `${trap.t}:${trap.x}:${trap.y}`));
      this.missingTraps = this.missingTraps.filter(
        (trap) => !placed.has(`${trap.t}:${trap.x}:${trap.y}`),
      );

      // The traps come back and the cost floats on the top bar: no notice (owner, 13 Nov 2026).
      this.options.onYardChanged(response.buildingdata, response.resources, response.mushrooms);
      this.bar.setRearmCount(this.rearmTargets().length);
    } catch (caught) {
      this.reportBatchFailure(caught, "The server refused the re-arm.");
    } finally {
      this.batching = false;
    }
  }

  private reportBatchFailure(caught: unknown, fallback: string): void {
    const ids = applyConflictIds(caught);
    if (ids.length > 0) this.session.faultIds(ids);
    this.options.notices.show(NOTICE, describe(caught, fallback), { level: "error" });
  }

  /* ── Find ───────────────────────────────────────────────────────────── */

  /**
   * F: open the search box, or put the caret back in it.
   *
   * The key is "find", not "toggle find": a player who presses it while the
   * box is already open wants to search again, not to lose it. The toolbar
   * button is the one that closes it.
   */
  private openSearch(): void {
    if (this.toolLocked()) return;
    if (this.search) {
      if (this.hiddenOnPhone(this.search.element)) this.reveal(this.search.element);
      this.search.focus();
      return;
    }
    const panel = new SearchPanel({
      kind: this.yard.kind,
      onSelect: (ids) => this.selectAndFrame(ids),
      onClose: () => {
        this.search = null;
      },
    }).mount(this.dock);
    this.search = panel;
    panel.setNodes(this.session.plan.buildings());
    panel.focus();
  }

  private toggleSearch(): void {
    if (this.search && this.hiddenOnPhone(this.search.element)) {
      this.reveal(this.search.element);
      this.search.focus();
      return;
    }
    if (this.search) {
      this.search.close();
      this.search = null;
      return;
    }
    this.openSearch();
  }

  /* ── Chrome ─────────────────────────────────────────────────────────── */

  /**
   * Rewrites the bar, the overlays and a phone's selection row from the
   * session's state. The bar carries buttons only (owner, 2026-11-04): what
   * walls cost is in the Upgrade walls window.
   */
  private refreshBar(): void {
    this.options.onPlanChanged?.();
    // A move, a placement, a turn, an undo, a selection or a tool: the player
    // at work, which keeps "Stay protected?" away (`plannerActivity.ts`).
    if (!this.readOnly) this.noteWork();
    this.draft?.changed();
    const state = this.session.state();
    this.bar.update(state);
    this.drawOverlays();

    const nodes = this.session.selectedNodes();
    this.bar.setWallCount(this.session.wallCount());
    this.refreshWallPick();

    // The drawer and the Find list are views over the plan, so they follow
    // every store and every placement. Only then, though: this runs once per
    // pointer move during a drag, and regrouping 575 buildings into stacks at
    // that rate would cost more than the drag does. Every edit that moves a
    // building between the yard and the drawer changes the count, and every
    // edit refreshes, so the count is a complete signal here.
    if (state.storedCount !== this.storedShown) {
      this.storedShown = state.storedCount;
      this.inventory?.setNodes(this.session.storedNodes());
      this.search?.setNodes(this.session.plan.buildings());
    }
    // Outside the count guard: Escape ends a run of placements without moving
    // anything between the yard and the drawer, and the pressed row has to let
    // go all the same (#57). The panel ignores a repeat of the same answer.
    this.inventory?.setArmed(this.session.armedStack(), state.line !== null);

    this.refreshCoverage(nodes);
    this.refreshPhoneTools(nodes);
    this.keepYardClear(state);
  }

  /**
   * Opens, redraws or closes the coverage panel (#55).
   *
   * It shows only while nothing is selected and View › Dead zones is on.
   * Selecting, picking up or moving a building never opens a panel over the
   * yard (owner, 2026-11-03): the building inspector that used to open here,
   * with its upgrade ladder, was removed so a player can line buildings up.
   */
  private refreshCoverage(nodes: readonly PlanNode[]): void {
    const show = nodes.length === 0 && this.shownOverlays.deadZones && !this.coverageClosed;
    if (!show) {
      this.closeCoverage();
      return;
    }

    let panel = this.coveragePanel;
    if (!panel) {
      const opened: CoveragePanel = new CoveragePanel({
        onShowPoint: (point) => this.showYardPoint(point),
        onClose: () => {
          // Only the player's own close keeps it shut; `closeCoverage` lets go first.
          if (this.coveragePanel !== opened) return;
          this.coveragePanel = null;
          this.coverageClosed = true;
        },
      }).mount(this.inspectorDock);
      panel = opened;
      this.coveragePanel = opened;
    }
    panel.showCoverage(this.currentCoverage(), { land: this.overlays.land, air: this.overlays.air });
  }

  /** Takes the coverage panel down without counting it as the player's close. */
  private closeCoverage(): void {
    const panel = this.coveragePanel;
    this.coveragePanel = null;
    panel?.close();
  }

  /**
   * Puts the camera on a bare spot, which is what "show me" means for a trap
   * that is not there any more.
   *
   * `renderer.centreOf` only answers for a building that exists, so the point
   * is worked out from the position itself, in whichever projection is showing.
   */
  private frameSpot(trap: TrapPlacement): void {
    const [width, height] = footprintOf(trap.t);
    const centre =
      this.session.state().view === YardView.BLUEPRINT
        ? blueprintToWorld(trap.x + width / 2, trap.y + height / 2)
        : footprintCentre(this.yard.bounds, trap.t, trap.x, trap.y);
    this.options.camera.centreOn(centre);
    this.options.camera.dirty = true;
  }

  /** Reports how far the planner's own top and bottom bars cut into the canvas. */
  private reportPlannerInset(): void {
    const top = this.bar.toolbar.getBoundingClientRect().bottom;
    const bottom = window.innerHeight - this.bar.actionBar.getBoundingClientRect().top;
    // The docks and the help card sit between the bars as they measure now,
    // however many rows either wraps to (planner.css, #45).
    this.options.overlay.style.setProperty("--planner-top", `${top}px`);
    this.options.overlay.style.setProperty("--planner-bottom", `${bottom}px`);
    this.insets = { top, bottom };
    this.options.onInset({ top, bottom });
  }

  /* ── Phones (#45) ───────────────────────────────────────────────────── */

  /**
   * Says the player is at work here (`plannerActivity.ts`). On the main yard
   * it hands over the plan, read only if a "stay" tap goes, which the tap
   * carries for the server's bot check; an outpost's plan is not the main
   * yard's, so none goes from there.
   */
  private readonly noteWork = (): void => {
    if (this.options.positionEdits) return;
    notePlannerActivity(this.options.baseid === undefined ? this.planJson : undefined);
  };

  private readonly planJson = (): string => JSON.stringify(this.session.payload());

  private readonly onResize = (): void => {
    this.applyLayout();
  };

  /**
   * Works out the planner's shape from the window and the pointer, and lays
   * the chrome out for it: the bars and the classes the stylesheet reads.
   * Run on open and on every resize,
   * which is also what turning a phone round sends.
   */
  private applyLayout(): void {
    const coarse = typeof window.matchMedia === "function" && window.matchMedia("(pointer: coarse)").matches;
    const layout = plannerLayout(window.innerWidth, window.innerHeight, coarse);
    const changed = layout !== this.layout;
    this.layout = layout;
    this.touch = coarse;
    this.bar.setLayout(layout, coarse);

    const overlay = this.options.overlay;
    overlay.classList.toggle("planner-phone", isPhone(layout));
    overlay.classList.toggle("planner-phone--portrait", layout === PlannerLayout.PORTRAIT);
    overlay.classList.toggle("planner-phone--landscape", layout === PlannerLayout.LANDSCAPE);
    if (!changed) return;

    this.refreshPhoneTools(this.session.selectedNodes());
    this.applySheet();
    this.reportPlannerInset();
  }

  /**
   * A phone's selection row, for the current selection, in the Selection
   * section at the top of More (#45). Off a phone the row is not shown at all.
   */
  private refreshPhoneTools(nodes: readonly PlanNode[]): void {
    if (!isPhone(this.layout)) {
      this.bar.setSelectionTools(null);
      return;
    }
    const all = sameTypeIds(nodes, this.session.plan.buildings());
    this.selectAllIds = all?.ids ?? [];
    this.selectAll.hidden = all === null;
    if (all) {
      this.selectAll.textContent = `Select all ${all.ids.length}`;
      this.selectAll.title = `Select every ${typeName(all.type, this.yard.kind)} on the yard`;
    }
    this.phoneTools.hidden = this.selectAll.hidden;
    this.bar.setSelectionTools(this.phoneTools);
  }

  /**
   * Clears a phone's sheets off the yard when a building is picked up from it.
   *
   * A building out of the drawer is left alone: there the drawer's strip is
   * what the player is working in, and it is already folded down to one row.
   */
  private keepYardClear(state: PlannerState): void {
    if (!isPhone(this.layout) || this.yardClear || !state.carrying || state.placing) return;
    this.yardClear = true;
    this.bar.setMoreOpen(false);
    this.applySheet();
  }

  /** A tap on the yard: the sheets a move cleared away may come back. */
  private tapped(): void {
    if (!this.yardClear) return;
    this.yardClear = false;
    this.applySheet();
  }

  /** Raises one of a phone's sheets over the others. */
  private raise(sheet: Sheet): void {
    this.sheet = sheet;
    this.yardClear = false;
    if (sheet !== "more") this.bar.setMoreOpen(false);
    this.applySheet();
  }

  /**
   * Shows one sheet on a phone: More while it is open, else the one raised
   * last if it has anything in it, else whichever does. The stylesheet hides
   * the rest; nothing is closed, so a drawer under the coverage panel keeps
   * its search and its folds.
   */
  private applySheet(): void {
    const shown = shownSheet({
      layout: this.layout,
      moreOpen: this.bar.isMoreOpen,
      raised: this.sheet,
      dockFilled: this.dock.childElementCount > 0,
      inspectorFilled: this.inspectorDock.childElementCount > 0,
      yardClear: this.yardClear,
    });
    this.showing = shown;
    for (const name of SHEET_CLASSES) {
      this.options.overlay.classList.toggle(`planner-sheet--${name}`, shown === name);
    }
  }

  /**
   * True when a docked panel is up but out of sight on a phone: another sheet
   * is showing, or another panel is in front of it (a phone shows the newest
   * docked panel only). Its button then brings it back rather than closing it.
   */
  private hiddenOnPhone(element: HTMLElement): boolean {
    if (!isPhone(this.layout)) return false;
    return this.showing !== "dock" || this.dock.lastElementChild !== element;
  }

  /** Brings a docked panel to the front of a phone's sheet slot. */
  private reveal(element: HTMLElement): void {
    if (this.dock.lastElementChild !== element) this.dock.append(element);
    this.raise("dock");
  }

  /** Reports the read-only toolbar's inset, once the planner's own bars are gone. */
  private reportReadOnlyInset(): void {
    const top = this.options.readOnlyToolbar.getBoundingClientRect().bottom;
    this.options.onInset({ top, bottom: 0 });
  }

  /** Selects buildings and puts the camera on the first of them. */
  private selectAndFrame(ids: number[]): void {
    this.session.selectOnly(ids);
    const first = ids[0];
    if (first === undefined) return;
    const centre = this.options.renderer.centreOf(first);
    if (!centre) return;
    this.options.camera.centreOn(centre);
    this.options.camera.dirty = true;
  }

  /**
   * Opens the help card, on the tab asked for.
   *
   * Closing it in any way sets the "seen" flag, not just the "Got it" button.
   * A player who shuts a card with its cross has read as much of it as they
   * mean to, and showing it to them again every time they open the planner
   * would be the worst kind of help — the `?` button is right there, and it
   * brings the same card back.
   */
  private openHelp(tab: HelpTab, firstOpen: boolean): void {
    this.helpPanel?.close();
    this.helpPanel = plannerHelpPanel({
      tab,
      firstOpen,
      touch: this.touch,
      onClose: () => {
        this.helpPanel = null;
        markPlannerHintSeen();
      },
    }).mount(this.helpDock);
  }

  /**
   * The yard picture to share (owner, 2026-11-11): the whole yard as the plan
   * now has it, centred, with no trap in it, in a window with Save and Copy.
   * The renderer draws it in one go and puts the screen back before the
   * window opens, so nothing on screen changes.
   */
  private showSnapshot(): void {
    if (this.toolLocked()) return;
    const caption = this.options.snapshotCaption?.() ?? {};
    const drawn = this.options.renderer.snapshot();
    const picture = drawn
      ? composeSnapshot(drawn, captionLines(caption)).then((canvas) => {
          if (!canvas) throw new Error("No 2D canvas for the yard picture.");
          return pictureBlob(canvas);
        })
      : null;
    // The window catches a failure and says so; this keeps it off the console's unhandled list.
    picture?.catch(() => undefined);
    this.openDialog(
      yardSnapshotPanel({
        picture,
        fileName: snapshotFileName(caption.name),
        onClose: () => this.closeDialog(),
      }),
    );
  }

  private openDialog(panel: Panel): void {
    this.closeDialog();
    this.openPanel = panel.mount(this.dock);
  }

  private closeDialog(): void {
    this.openPanel?.close();
    this.openPanel = null;
  }

  private showBanner(
    message: string,
    level: "info" | "warning" | "error",
    actions: readonly BannerAction[] = [],
  ): void {
    this.clearBanner();
    this.notice = banner({
      message,
      level,
      ...(actions.length > 0 ? { actions } : {}),
      onDismiss: () => this.clearBanner(),
    });
    this.dock.prepend(this.notice);
  }

  private clearBanner(): void {
    this.notice?.remove();
    this.notice = null;
  }
}

const plural = (count: number, word: string): string => (count === 1 ? word : `${word}s`);

/**
 * How many checklist rows actually stop Apply.
 *
 * Warning rows are left out: a planned upgrade with no free worker is started
 * on the next Apply, not a reason to refuse this one
 * (`docs/design/planner-upgrades.md` §5.5), so counting it on the Checklist
 * button would put a red badge on a plan that is perfectly fine.
 */
const blockingCount = (checklist: Checklist): number =>
  checklist.rows.filter((row) => !row.ok && !row.warning).length;

const describe = (caught: unknown, fallback: string): string => {
  if (caught instanceof NetworkError) return "Could not reach the server.";
  if (caught instanceof ApiError) return caught.message || fallback;
  return fallback;
};
