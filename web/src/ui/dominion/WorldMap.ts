import type { Bookmark } from "@/api/bookmarks";
import type { AutoAttackPlanResponse, AutoAttackResponse, ShownPlan } from "@/api/autoAttack";
import type { MonsterPair, PracticeCell, PracticeView, RepeatPlanView, YardArmy } from "@/api/dominionTypes";
import { CellType, isPlayerCell, type GetAreaResponse, type MapCell, type PlayerCell, type TakeoverQuoteResponse } from "@/api/types";
import { artUrl } from "@/artUrl";
import type { Scene, SceneContext } from "@/app/SceneManager";
import { AREA_ZONE_SIZE, DEFAULT_ZOOM, MAX_ZOOM, WATER_MAX_HEIGHT, WORLD_HEIGHT, WORLD_WIDTH } from "@/config";
import type { RepeatPlanMemory } from "@/game/autoAttack/repeatPlanMemory";
import { Camera } from "@/game/Camera";
import { classicLook } from "@/game/classicLook";
import { LandFeature } from "@/game/combat/rules";
import { hexShape, mapRoomGrid, setHexShape, type OffsetCell } from "@/game/HexGrid";
import { reachText, reachTo, type RangeSource } from "@/game/maproom/attackRange";
import { cellMatchesFilter, filterOn, NO_FILTER, type FilterCount, type MapFilter } from "@/game/maproom/mapFilter";
import { MapInput } from "@/game/maproom/MapInput";
import { MapRenderer } from "@/game/maproom/MapRenderer";
import type { ArmyYard, MoveMode } from "@/game/maproom/transferPlan";
import { paintedMapOn } from "@/game/maproom/painted/paintedSwitch";
import { mainYardRange, outpostRange } from "@/game/maproom/rules/range";
import { Sight } from "@/game/maproom/Sight";
import { stageChanged } from "@/game/maproom/TiltView";
import type { CellRange } from "@/game/maproom/zones";
import { ZoneStore } from "@/game/maproom/ZoneStore";
import { MAIN_YARD_TITLE } from "@/game/yard/ownYards";
import { AutoAttackFlow } from "@/ui/attack/AutoAttackFlow";
import { el } from "@/ui/dom";
import { gameIcon, type GameIconName } from "@/ui/gameIcon";
import { hoverContentFor } from "@/ui/maproom/HoverCard";
import { MapRoomUi } from "@/ui/maproom/MapRoomUi";
import { TransferMode } from "@/ui/maproom/TransferMode";
import { attackRefusal, attackShortcut } from "./attackAccess";
import {
  armyYards, cellOfBaseid, eventBaseid, eventDistance, eventHousingSize, eventRepeatPlan, eventShield, monsterPairs,
} from "./eventMoves";
import { MAX_EVENT_BOOKMARKS, mapBookmarks } from "./mapBookmarks";
import { DOCK_WORDS } from "@/ui/yard/dockArt";
import { WarDial } from "./WarDial";
import "./worldMap.css";

export interface DominionMapActions {
  scout(cell: number): void;
  attack(cell: number): void;
  home(): void;
  signOut(): void;
  refresh(): Promise<PracticeView>;
  capture?(cell: number): Promise<PracticeView>;
  /** The event's clock. */
  now(): number;
  /** Start in move mode at this yard. */
  move?: { cell: number; mode: MoveMode };
  moveMonsters(pairs: MonsterPair[]): Promise<PracticeView>;
  repeatPlans: RepeatPlanMemory;
  repeatPlan(cell: number): Promise<RepeatPlanView>;
  repeat(cell: number, shown: Partial<ShownPlan> & { moves?: string }): Promise<PracticeView>;
  watch(battle: PracticeView["lastBattle"]): void;
  standings?(): void;
  activity?(): void;
  clock?(): void;
  practice?: boolean;
  /** Attacks on the player they have not looked at yet. */
  unseen?(): number;
}

type Coordinate = { x: number; y: number };
const wrap = (n: number, size: number): number => ((n % size) + size) % size;
const offset = ({ x, y }: Coordinate): OffsetCell => ({ col: x, row: y });
const offsetId = (id: number, size: number): OffsetCell => ({ col: id % size, row: Math.floor(id / size) });
const groundKind = { forest: LandFeature.FOREST, rocks: LandFeature.ROCKS, marsh: LandFeature.MARSH } as const;
const ZOOM_STEP = 1.2;
/** Below this zoom the plates of move mode have no room. */
const MOVE_MIN_ZOOM = 0.72;
const NO_ACTION = () => undefined;

const landscapeOf = ({ height, lf, rv, terrain }: Pick<PracticeCell, "height" | "terrain" | "lf" | "rv">) => {
  if (height !== undefined && height <= WATER_MAX_HEIGHT) return {};
  const feature = lf ?? (terrain && groundKind[terrain]);
  return { ...(feature && { lf: feature }), ...(rv && { rv }) };
};

/** Wrap the renderer's coordinates before reading the server-projected event cells. */
export const dominionCellId = ({ col, row }: OffsetCell, size: number): number => wrap(row, size) * size + wrap(col, size);

export const dominionMapPayload = (
  site: PracticeCell,
  now: number,
  wallTime: number,
  points: number,
  owner: number,
  own?: { army: YardArmy | undefined; stock: PlayerCell["r"] },
): MapCell => {
  const i = site.height ?? 125;
  const b = site.kind === "wild" ? CellType.WILD_MONSTER :
    site.kind === "main" ? CellType.HOME_CELL : CellType.OUTPOST;
  const landscape = landscapeOf(site);
  const d = site.damage >= 90 ? 1 : 0;
  const bid = eventBaseid(site.id);
  if (b === CellType.WILD_MONSTER) {
    const n = site.name.split(" · ")[0] ?? site.name;
    return { b, i, bid, uid: 0, n, l: site.level ?? (site.name.includes("Training camp") ? 25 : 35), dm: site.damage, d, ...landscape };
  }
  const timeLeft = Math.max(0, site.shieldUntil - now);
  const inBattle = Math.max(0, (site.battleEndsAt ?? 0) - now);
  return {
    b, i, bid, uid: -1 - owner, n: site.name, mine: site.mine ? 1 : 0, aid: null,
    pic_square: null, v: points, l: 40, dm: site.damage, d, lo: 0, fr: 0, pi: 0,
    p: timeLeft > 0 ? 1 : 0,
    ...(timeLeft > 0 && { pe: wallTime + timeLeft }),
    ...(inBattle > 0 && { atk: wallTime + inBattle }),
    ...(site.mine && { f: site.flinger ?? (site.kind === "main" ? 4 : 0) }),
    ...(own?.army && { m: { housed: own.army.housed, space: own.army.capacity } }),
    ...(own?.stock && site.kind === "main" && { r: own.stock }),
    ...(site.kind === "outpost" ? { kit: site.kit } : { th: 10 }),
    ...landscape,
  };
};

const tool = (label: string, icon: GameIconName, run?: () => void): HTMLButtonElement => {
  const button = el("button", "mr2-tool kit win-maproom dominion-map-tool");
  button.type = "button";
  button.title = label;
  button.setAttribute("aria-label", label);
  button.append(gameIcon(icon, { size: 32, decorative: true }));
  if (run) button.addEventListener("click", run);
  return button;
};

/** The yard's Board button on the map, with its name: the leaderboard. */
const boardTool = (run: () => void): HTMLButtonElement => {
  const button = el("button", "mr2-tool kit win-maproom dominion-map-board");
  button.type = "button";
  button.title = "Leaderboard";
  button.setAttribute("aria-label", "Leaderboard");
  const picture = el("img", "dominion-map-board__art");
  picture.src = artUrl("/ui/dominion/board.webp");
  picture.alt = "";
  picture.draggable = false;
  button.append(picture, el("span", "", DOCK_WORDS.board));
  button.addEventListener("click", run);
  return button;
};

/**
 * Event cells feed the existing MR2 zone renderer. The render coordinates are
 * a tiled view of the small world so camera drags can cross any edge without a
 * seam. Every card, minimap jump, and event command uses the original cell ID.
 */
class DominionWorldMap implements Scene {
  private readonly camera = new Camera({ minZoom: 0.2, zoom: DEFAULT_ZOOM });
  private readonly sites = new Map<number, PracticeCell>();
  private readonly payloads = new Map<number, MapCell>();
  private readonly saved: ReturnType<typeof mapBookmarks>;
  private readonly bookmarks: Bookmark[];
  private filter: MapFilter = NO_FILTER;
  private readonly origin: number;
  private readonly previousHex = hexShape();
  private readonly sight = new EventSight((x, y) => this.payloads.has(this.cellId({ col: x, row: y })));
  private readonly store = new ZoneStore({
    areasFetcher: async (zones) => zones.map(({ x, y }) => this.area(x, y)),
    onZone: (zone, previous) => this.renderer?.applyZone(zone, previous),
    onEvict: (zones) => this.renderer?.forgetZones(zones),
    skipZone: (zone) => this.sight.isZoneFullyFoggedByScan(zone),
  });
  private renderer: MapRenderer | null = null;
  private ui: MapRoomUi | null = null;
  private context: SceneContext | null = null;
  private input: MapInput | null = null;
  private selected: OffsetCell | null = null;
  private pointer: OffsetCell | null = null;
  private range: CellRange | null = null;
  private sources: RangeSource[] = [];
  private tile = "";
  private showRange = false;
  private timer?: number;
  private busy = false;
  private transfer: TransferMode | null = null;
  private drawnAt = 0;
  private drawNeeded = true;
  private hint: HTMLButtonElement | null = null;
  private readonly dial = new WarDial(() => this.actions.now(), "below");
  private title: HTMLElement | null = null;
  private status: HTMLElement | null = null;
  private readonly badge = el("span", "yard-dock__badge yard-dock__badge--warning");
  private over = false;

  constructor(private state: PracticeView, private readonly actions: DominionMapActions) {
    this.origin = Math.floor(WORLD_WIDTH / 2 / state.size) * state.size;
    this.saved = mapBookmarks(state, actions.practice === true);
    this.bookmarks = this.saved.read();
  }

  enter(context: SceneContext): void {
    this.context = context;
    setHexShape("flat", classicLook());
    const renderer = this.renderer = new MapRenderer(this.store, this.sight);
    renderer.attach(context.renderer);
    renderer.setPaintedMap(paintedMapOn({ serverFlag: 1 }));
    void renderer.loadPictures();
    context.stage.addChild(renderer.root);
    context.setRenderGate?.(() => {
      const now = performance.now();
      const draw = this.drawNeeded || stageChanged(context.stage) || now - this.drawnAt >= 1000;
      if (draw) this.drawnAt = now;
      this.drawNeeded = false;
      return draw;
    });
    this.camera.setBounds(mapRoomGrid.worldBounds(WORLD_WIDTH, WORLD_HEIGHT));
    this.camera.attach(context.canvas);
    this.ui = this.createUi().mount(context.overlay.content, context.overlay.modal);
    if (this.actions.clock) this.ui.placeTool(tool("Practice time", "time", this.actions.clock));
    if (this.actions.activity) {
      const activity = tool("Battle activity", "report", this.actions.activity);
      this.badge.hidden = true;
      activity.append(this.badge);
      this.ui.placeTool(activity);
    }
    if (this.actions.standings) this.ui.placeTool(boardTool(this.actions.standings));

    const banner = el("div", "map-dock dominion-map-actions");
    const words = el("div", "mr2-tool kit win-maproom dominion-map-day");
    this.title = el("strong", "");
    this.status = el("span", "");
    words.append(this.title, this.status);
    const day = el("div", "dominion-map-today");
    day.append(this.dial.element, words);
    this.hint = el("button", "mr2-tool kit win-maproom dominion-map-hint", "Return to battle");
    this.hint.type = "button";
    this.hint.addEventListener("click", () => {
      if (this.state.attack) this.actions.attack(this.state.attack.cell);
    });
    banner.append(day, this.hint);
    this.ui.placeEventActions(banner);

    this.ui.setBookmarks(this.bookmarks);
    this.showSnapshot(this.state);
    this.input = new MapInput({
      camera: this.camera,
      canvas: context.canvas,
      onHover: (cell) => {
        this.pointer = cell;
        this.transfer?.hoverCell(cell && offsetId(this.cellId(cell), this.state.size));
        this.showHover();
      },
      onSelect: (cell) => {
        const { col, row } = offsetId(this.cellId(cell), this.state.size);
        if (!this.transfer?.tapCell(col, row)) this.select(cell);
      },
      onZoomToCell: (cell) => {
        this.camera.settle();
        this.camera.zoomAt(this.camera.zoom * ZOOM_STEP, this.camera.worldToScreen(this.point(cell)));
        this.camera.centreOn(this.point(cell));
      },
      onZoomStep: (amount) => this.zoomBy(amount),
      onCancel: () => { if (this.transfer?.active) this.transfer.end(); else this.clearSelection(); },
      liftOf: renderer.liftAt,
    });
    this.input.attach();
    this.resize(context.width, context.height);
    this.jump(offsetId(this.state.home, this.state.size), false);
    let seconds = 0;
    this.timer = window.setInterval(() => {
      this.ui?.tickCell(Date.now() / 1000);
      if (++seconds % 15 === 0 && !document.hidden) void this.refresh();
    }, 1000);
    const { move } = this.actions;
    if (move) this.startMove(eventBaseid(move.cell), move.mode);
  }

  resize(width: number, height: number): void {
    this.camera.resize(width, height);
    // Never pull back far enough for the same yard to fill the viewport twice.
    const maxCols = this.state.size * mapRoomGrid.colStep;
    const maxRows = this.state.size * mapRoomGrid.rowStep;
    const floor = Math.min(MAX_ZOOM, Math.max(0.15, width / maxCols, height / maxRows));
    this.camera.setMinZoom(floor);
    this.ui?.setMinZoom(floor);
  }

  update(): void {
    if (!this.context || !this.renderer || !this.ui) return;
    if (this.camera.dirty) {
      this.drawNeeded = true;
      const view = this.camera.visibleWorldRect();
      const center = mapRoomGrid.pixelToCell((view.left + view.right) / 2, (view.top + view.bottom) / 2);
      // Keep canvas coordinates near the renderer's world centre. This only
      // happens after several whole circuits to keep camera gestures smooth.
      if (Math.abs(center.col - this.origin) > 160 || Math.abs(center.row - this.origin) > 160) {
        const x = (this.origin + wrap(center.col, this.state.size) - center.col) * mapRoomGrid.colStep;
        const y = (this.origin + wrap(center.row, this.state.size) - center.row) * mapRoomGrid.rowStep;
        this.camera.settle();
        this.camera.setPosition(this.camera.position.x + x, this.camera.position.y + y);
        this.clearSelection();
      }
      this.camera.dirty = false;
      const { zoom, position } = this.camera;
      this.renderer.root.scale.set(zoom);
      this.renderer.root.position.set(-position.x * zoom, -position.y * zoom);
      this.range = this.viewport();
      this.store.ensureVisible(this.range);
      this.ui.setZoom(zoom);
      this.ui.setViewport(this.minimapViewport(this.range));
      this.showHover();
      this.rangeOverlay();
      this.transfer?.place();
    }
    if (this.store.pendingRequests > 0) void this.store.pump();
    if (this.range) {
      const rebuilt = this.renderer.draw(this.range, this.camera.zoom);
      this.drawNeeded ||= rebuilt || this.renderer.paintedStepped;
    }
    this.ui.drawMinimap();
  }

  exit(): void {
    window.clearInterval(this.timer);
    this.input?.detach();
    this.camera.detach();
    this.store.stop();
    this.transfer?.destroy();
    this.transfer = null;
    this.ui?.destroy();
    this.ui = null;
    this.renderer?.destroy();
    this.renderer = null;
    this.context?.setRenderGate?.(null);
    this.context = null;
    setHexShape(this.previousHex, classicLook());
  }

  private createUi(): MapRoomUi {
    return new MapRoomUi({
      event: {
        worldSize: this.state.size,
        repeat: { now: this.actions.now, memory: this.actions.repeatPlans },
      },
      autoAttackPlan: async (baseid) => eventRepeatPlan(await this.actions.repeatPlan(cellOfBaseid(baseid)), baseid),
      onRepeatAttack: (cell, baseid, answer, options) => this.openRepeat(cell, baseid, answer, options?.confirm),
      yardCard: {
        sizeOf: eventHousingSize,
        cellsFromHome: (cell) => {
          const home = offsetId(this.state.home, this.state.size);
          return eventDistance({ x: home.col, y: home.row }, { x: cell.col, y: cell.row }, this.state.size);
        },
        onBringMonsters: (_cell, payload) => this.startMove(payload.bid, "in"),
      },
      onSceneSelect: (id) => { if (id === "yard") this.actions.home(); },
      onSignOut: () => this.actions.signOut(),
      onHome: () => this.jump(offsetId(this.state.home, this.state.size), false),
      onRefresh: () => void this.refresh(),
      onJump: (cell) => this.jump(cell),
      canBookmark: () => !!this.selected && this.bookmarks.length < MAX_EVENT_BOOKMARKS,
      onBookmarkAdd: (name) => this.addBookmark(name),
      onBookmarkRemove: (index) => {
        this.bookmarks.splice(index, 1);
        this.keepBookmarks();
      },
      onBookmarkCell: () => this.addBookmark(),
      onViewYard: () => {
        const site = this.selectedSite();
        if (site) this.actions.scout(site.id);
      },
      attackRefusal: () => attackRefusal(this.state, this.selectedSite()),
      onAttack: () => {
        const site = this.selectedSite();
        if (site) this.actions.attack(site.id);
      },
      takeoverQuote: async (baseid) => this.quote(baseid),
      takeOver: async (baseid, payment) => {
        const site = this.siteFor(baseid);
        if (!site || payment !== "resources" || !this.actions.capture) throw new Error("Outposts cost event resources.");
        return this.actions.capture(site.id);
      },
      onTakenOver: (cell) => {
        const site = this.sites.get(this.cellId(cell));
        if (site) this.actions.scout(site.id);
      },
      declineTakeover: async () => ({}),
      onTakeoverDeclined: NO_ACTION,
      onZoom: (zoom) => this.zoom(zoom),
      onZoomStep: (amount) => this.zoomBy(amount),
      // The window closes itself: let go of it, or the next camp would not open one.
      onCellPanelClose: () => this.clearSelection(),
      onRangeToggle: (on) => { this.showRange = on; this.tile = ""; this.rangeOverlay(); },
      onFilterChange: (filter) => {
        this.filter = filter;
        this.renderer?.setFilter(filter);
        this.countFilter();
      },
      onFilterJump: (cell) => this.jump(cell),
      onNextIdle: NO_ACTION,
      onStopIdle: NO_ACTION,
      onFilterOpen: () => this.countFilter(),
      reach: (cell) => {
        const site = this.sites.get(this.cellId(cell));
        if (!site) return null;
        const answer = this.reach(cell);
        const text = answer.inRange === site.inRange ? reachText(answer) : null;
        return { text: text ?? (site.inRange ? "In range" : "Out of range"), inRange: site.inRange };
      },
      ownFlinger: (_cell, payload) => ({
        level: payload.f ?? 0,
        reach: payload.b === CellType.HOME_CELL ? mainYardRange(payload.f) : outpostRange(payload.f),
      }),
      ownMoves: () => ({ monsters: this.state.armies.length > 1 && this.actions.now() < this.state.endsAt, relocate: false }),
      onMoveMonsters: (_cell, payload) => this.startMove(payload.bid, "out"),
      onRelocate: NO_ACTION,
    }, "map", [{ id: "yard", label: "Yard" }, { id: "map", label: "Map" }]);
  }

  private showSnapshot(next: PracticeView): void {
    const previous = [...this.payloads.keys()];
    const wallTime = Math.floor(Date.now() / 1000);
    const ranks = new Map([...next.standings].sort((a, b) => a.alias.localeCompare(b.alias))
      .map((row, index) => [row.alias, { points: row.points, owner: index }]));
    const armies = new Map(next.armies.map((army) => [army.cell, army]));
    const stock = { ...next.resources, r1max: next.cap, r2max: next.cap, r3max: next.cap, r4max: next.cap };
    const payloads = new Map<number, MapCell>();
    this.state = next;
    this.sites.clear();
    for (const ground of next.ground ?? []) {
      const terrain = { i: ground.height, ...landscapeOf(ground) };
      payloads.set(this.cellId(offset(ground)), terrain);
    }
    for (const site of next.cells) {
      this.sites.set(site.id, site);
      const rank = ranks.get(site.name);
      payloads.set(site.id, dominionMapPayload(site, next.now, wallTime, rank?.points ?? 0, rank?.owner ?? 0,
        site.mine ? { army: armies.get(site.id), stock } : undefined));
    }
    this.payloads.clear();
    for (const [id, payload] of payloads) this.payloads.set(id, payload);
    if (previous.some((id) => !payloads.has(id))) {
      const dropped = this.store.applySight(() => false, "");
      this.renderer?.forgetZones(dropped);
    }
    if (this.range) {
      this.store.ensureVisible(this.range);
      this.store.refreshVisible();
    }
    this.sources = next.cells.flatMap((site) => {
      if (!site.mine || site.kind === "wild") return [];
      const flinger = site.flinger ?? (site.kind === "main" ? 4 : 0);
      const reach = site.kind === "main" ? mainYardRange(flinger) : outpostRange(flinger);
      return reach ? [{ ...offset(site), flinger, reach, kind: site.kind }] : [];
    });
    this.ui?.setRangeSources(this.sources);
    this.ui?.setVisibleCells([...this.payloads.keys()].map((id) => offsetId(id, next.size)));
    this.ui?.setHome(offsetId(next.home, next.size));
    this.ui?.setOutposts(next.cells.filter((s) => s.mine && s.kind === "outpost").map((s) => ({
      baseid: eventBaseid(s.id), cell: offset(s),
    })));
    this.ui?.setResources(stock, undefined);
    const selected = this.selectedSite();
    if (this.selected) {
      if (selected) {
        this.ui?.updateCell(this.payloads.get(selected.id));
        this.ui?.refreshTakeover();
      }
      else this.clearSelection();
    }
    this.tile = "";
    this.countFilter();
    this.rangeOverlay();
    this.showHover();
    this.dial.update(next);
    if (this.title) {
      const over = next.now >= next.endsAt;
      this.title.textContent = over ? "Season over" : `Day ${next.day} of 14`;
      if (this.status) {
        this.status.textContent = over ? "Your orders are closed." : this.actions.practice ? "Practice" : "";
        this.status.hidden = !this.status.textContent;
      }
      if (over && !this.over) {
        this.over = true;
        this.actions.standings?.();
      }
    }
    const unseen = this.actions.unseen?.() ?? 0;
    this.badge.hidden = unseen === 0;
    this.badge.textContent = String(unseen);
    if (this.hint) {
      const shortcut = attackShortcut(next);
      this.hint.hidden = !shortcut;
      this.hint.textContent = shortcut?.label ?? "";
    }
  }

  private async refresh(): Promise<void> {
    await this.run(() => this.actions.refresh());
  }

  private async run(action: () => Promise<PracticeView>): Promise<void> {
    if (this.busy || !this.context) return;
    this.busy = true;
    try {
      const view = await action();
      if (this.context) this.showSnapshot(view);
    } catch (error) {
      this.ui?.notices.show("event-order", error instanceof Error ? error.message : "The event could not be updated.",
        { timeoutMs: 4500 });
    } finally {
      this.busy = false;
    }
  }

  private selectedSite(): PracticeCell | undefined {
    return this.selected === null ? undefined : this.sites.get(this.cellId(this.selected));
  }

  private siteFor(baseid: string): PracticeCell | undefined {
    return this.sites.get(cellOfBaseid(baseid));
  }

  private quote(baseid: string): TakeoverQuoteResponse {
    const site = this.siteFor(baseid);
    if (!site) return { baseid, error: 0, now: this.state.now, eligible: false, reason: "notFound" };
    const price = site.captureCost;
    const affordable = Object.values(this.state.resources).every((amount) => amount >= price);
    const reason = !site.inRange ? "outOfRange" : site.damage < 90 ? "notDestroyed" :
      !site.canCapture || this.state.now >= this.state.endsAt ? "noTakeoverChance" : null;
    return {
      error: 0, now: this.state.now, baseid, eligible: reason === null, reason,
      kind: site.kind === "wild" ? "camp" : "outpost",
      resources: price, shinyLocked: true, affordable: { resources: affordable, shiny: false },
    };
  }

  /** Repeat attack from the camp's window: the working bar and the result, or the sheet when monsters must move first. */
  private openRepeat(cell: OffsetCell, baseid: string, answer: AutoAttackPlanResponse | null, confirm = false): void {
    const modal = this.ui?.modalLayer();
    if (!modal) return;
    const id = cellOfBaseid(baseid);
    let landed: PracticeView | undefined;
    void new AutoAttackFlow({
      baseid, cell, modal, progressBar: true, now: this.actions.now,
      shield: eventShield(() => this.state, this.actions.now),
      calls: {
        plan: async () => eventRepeatPlan(await this.actions.repeatPlan(id), baseid),
        run: async (_baseid, moves, shown): Promise<AutoAttackResponse> => {
          landed = await this.actions.repeat(id, { ...shown, ...(moves && { moves }) });
          return { ...landed.repeatResult!, baseid, error: 0 };
        },
        quote: async () => this.quote(baseid),
        takeOver: async () => this.actions.capture?.(id),
      },
      onAttacked: () => {
        if (landed && this.context) this.showSnapshot(landed);
        this.ui?.refreshAutoAttack();
      },
      watch: () => this.actions.watch(landed?.lastBattle),
      onTaken: () => this.actions.scout(id),
    }).start(answer ?? undefined, { direct: !confirm });
  }

  /** Move mode, as on Map Room 2: a plate on each own yard, and the tray at the bottom. */
  private startMove(anchor: string, mode: MoveMode): void {
    const { context } = this;
    if (!context) return;
    this.clearSelection();
    this.ui?.hideHover();
    const size = this.state.size;
    const home = offsetId(cellOfBaseid(anchor), size);
    if (this.camera.zoom < MOVE_MIN_ZOOM) this.zoom(MOVE_MIN_ZOOM);
    this.jump(home, false);
    this.transfer ??= new TransferMode({
      layer: context.overlay.content,
      sizeOf: eventHousingSize,
      distance: (a, b) => eventDistance(a, b, size),
      nameOf: (yard) => yard.main ? MAIN_YARD_TITLE : `${yard.x}, ${yard.y}`,
      place: (yard) => this.placeOf(yard),
      load: async () => armyYards(await this.actions.refresh()),
      send: async (pairs) => {
        const view = await this.actions.moveMonsters(monsterPairs(pairs));
        if (this.context) this.showSnapshot(view);
        return { yards: armyYards(view).map(({ baseid, housed, capacity }) => ({ baseid, housed: { ...housed }, capacity })) };
      },
      onMoved: NO_ACTION,
      mark: (marks) => this.renderer?.setMarks(marks && marks.flatMap(({ kind, ...cell }) => {
        const near = this.nearestCopy(cell);
        return [-size, 0, size].flatMap((x) => [-size, 0, size].map((y) => ({ cell: { col: near.col + x, row: near.row + y }, kind })));
      })),
      onEnd: () => { this.renderer?.setMarks(null); this.showHover(); },
    });
    void this.transfer.start(anchor, mode).then(() => {
      // Its yard in the middle of the map left between the top bar and the tray.
      const trayTop = this.transfer?.trayTop();
      if (!this.ui || trayTop == null) return;
      const at = this.camera.worldToScreen(this.point(this.nearestCopy(home)));
      this.camera.settle();
      this.camera.panByScreen(context.canvas.clientWidth / 2 - at.x, (this.ui.hudBottom() + trayTop) / 2 - at.y);
    });
  }

  private placeOf({ x, y }: ArmyYard): { x: number; y: number; hexWidth: number } | null {
    const canvas = this.context?.canvas;
    if (!canvas) return null;
    const at = this.camera.worldToScreen(this.point(this.nearestCopy({ col: x, row: y })));
    const hexWidth = mapRoomGrid.cellWidth * this.camera.zoom;
    const outside = at.x < -hexWidth || at.y < -hexWidth || at.x > canvas.clientWidth + hexWidth || at.y > canvas.clientHeight + hexWidth;
    return outside ? null : { x: at.x, y: at.y, hexWidth };
  }

  private cellId(cell: OffsetCell): number {
    return dominionCellId(cell, this.state.size);
  }

  private area(x: number, y: number): GetAreaResponse {
    const data: GetAreaResponse["data"] = {};
    for (let col = x; col <= x + AREA_ZONE_SIZE; col++) {
      const column: Record<string, MapCell> = {};
      for (let row = y; row <= y + AREA_ZONE_SIZE; row++) {
        column[row] = this.payloads.get(this.cellId({ col, row })) ?? { fog: 1 };
      }
      data[col] = column;
    }
    return { x, y, error: 0, data };
  }

  private point(cell: OffsetCell) {
    const point = mapRoomGrid.cellToPixel(cell.col, cell.row);
    return { x: point.x, y: point.y + (this.renderer?.liftAt(cell.col, cell.row) ?? 0) };
  }

  private zoom(zoom: number): void {
    const canvas = this.context?.canvas;
    if (canvas) this.camera.zoomAt(zoom, { x: canvas.clientWidth / 2, y: canvas.clientHeight / 2 });
  }

  private zoomBy(amount: number): void {
    this.zoom(this.camera.zoom * Math.pow(ZOOM_STEP, amount));
  }

  /** The copy of a cell nearest to the middle of the screen. The small world repeats on every side. */
  private nearestCopy(cell: OffsetCell): OffsetCell {
    const view = this.camera.visibleWorldRect();
    const nearby = mapRoomGrid.pixelToCell((view.left + view.right) / 2, (view.top + view.bottom) / 2);
    const size = this.state.size;
    const local = offsetId(this.cellId(cell), size);
    const col = nearby.col < this.origin - 160 ? this.origin : nearby.col;
    const row = nearby.row < this.origin - 160 ? this.origin : nearby.row;
    return {
      col: local.col + Math.round((col - local.col) / size) * size,
      row: local.row + Math.round((row - local.row) / size) * size,
    };
  }

  private jump(cell: OffsetCell, select = true): void {
    const display = this.nearestCopy(cell);
    this.camera.settle();
    this.camera.centreOn(this.point(display));
    if (select) this.select(display);
    else this.clearSelection();
  }

  private select(cell: OffsetCell): void {
    const id = this.cellId(cell);
    if (!this.sites.has(id)) return this.clearSelection();
    this.selected = cell;
    this.renderer?.setSelected(cell);
    this.ui?.showCell(offsetId(id, this.state.size), this.payloads.get(id));
    this.ui?.setBookmarkTarget(offsetId(id, this.state.size));
    this.showHover();
  }

  private clearSelection(): void {
    this.selected = null;
    this.renderer?.setSelected(null);
    this.ui?.closeCell();
  }

  private showHover(): void {
    const cell = this.pointer;
    const site = cell && this.sites.get(this.cellId(cell));
    const covered = this.selected || this.transfer?.active;
    this.renderer?.setHovered(covered || !site ? null : cell);
    if (!site || !cell || covered || !this.context) return this.ui?.hideHover();
    const hover = hoverContentFor(this.payloads.get(site.id), this.reach(cell));
    if (!hover) return this.ui?.hideHover();
    const screen = this.camera.worldToScreen(this.point(cell));
    const radius = mapRoomGrid.cellWidth * this.camera.zoom * 0.45;
    this.ui?.showHover(hover, { left: screen.x - radius, right: screen.x + radius, middle: screen.y });
  }

  private addBookmark(name?: string): void {
    if (!this.selected || this.bookmarks.length >= MAX_EVENT_BOOKMARKS) return;
    const site = this.selectedSite();
    const { col, row } = offsetId(this.cellId(this.selected), this.state.size);
    this.bookmarks.push({ x: col, y: row, name: name?.trim() || site?.name || `${col}, ${row}` });
    this.keepBookmarks();
  }

  private keepBookmarks(): void {
    this.saved.write(this.bookmarks);
    this.ui?.setBookmarks(this.bookmarks);
  }

  /** The filter panel's line: how many of the world's cells stay bright. */
  private countFilter(): void {
    const count = { outposts: 0, camps: 0 };
    if (filterOn(this.filter)) {
      for (const cell of this.payloads.values()) {
        if (cellMatchesFilter(cell, this.filter)) count[isPlayerCell(cell) ? "outposts" : "camps"]++;
      }
    }
    this.ui?.setFilterInfo([], 0, count satisfies FilterCount);
  }

  private viewport(): CellRange {
    const { left, top, right, bottom } = this.camera.visibleWorldRect();
    const a = mapRoomGrid.pixelToCell(left, top);
    const b = mapRoomGrid.pixelToCell(right, bottom);
    return { minCol: a.col - 1, minRow: a.row - 2, maxCol: b.col + 1, maxRow: b.row + 2 };
  }

  private minimapViewport(range: CellRange): CellRange {
    const size = this.state.size;
    const col = Math.floor((range.maxCol + range.minCol) / 2 / size) * size;
    const row = Math.floor((range.maxRow + range.minRow) / 2 / size) * size;
    return {
      minCol: range.minCol - col, maxCol: range.maxCol - col,
      minRow: range.minRow - row, maxRow: range.maxRow - row,
    };
  }

  private reach(cell: OffsetCell) {
    const size = this.state.size;
    const tileCol = Math.floor(cell.col / size) * size;
    const tileRow = Math.floor(cell.row / size) * size;
    return reachTo(cell, this.tiledSources(tileCol, tileRow));
  }

  private tiledSources(col: number, row: number): RangeSource[] {
    const size = this.state.size;
    return this.sources.flatMap((source) => [-size, 0, size].flatMap((x) => [-size, 0, size].map((y) => ({
      ...source, col: source.col + col + x, row: source.row + row + y,
    }))));
  }

  private rangeOverlay(): void {
    if (!this.showRange || !this.range) return this.renderer?.setRange(null);
    const size = this.state.size;
    const col = Math.floor((this.range.maxCol + this.range.minCol) / 2 / size) * size;
    const row = Math.floor((this.range.maxRow + this.range.minRow) / 2 / size) * size;
    if (this.tile === `${col},${row}`) return;
    this.tile = `${col},${row}`;
    this.renderer?.setRange(this.tiledSources(col, row));
  }
}

class EventSight extends Sight {
  constructor(private readonly visible: (x: number, y: number) => boolean) {
    super({ fetcher: async () => ({ error: 0, sv: "event", sources: [], revealed: [] }) });
  }

  override get loaded(): boolean { return true; }
  override isCellVisible(x: number, y: number): boolean { return this.visible(x, y); }
}

export const createWorldMap = (state: PracticeView, actions: DominionMapActions): Scene => new DominionWorldMap(state, actions);
