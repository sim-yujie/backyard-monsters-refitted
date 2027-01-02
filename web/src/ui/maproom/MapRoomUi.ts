import type { CellOpenSource } from "@/api/pointerSignal";
import type { CampVerdict } from "@/game/autoAttack/campVerdict";
import { shieldUrl } from "@/game/alliance/allianceRules";
import type { AutoAttackPlanResponse } from "@/api/autoAttack";
import type { Bookmark } from "@/api/bookmarks";
import type { Friend } from "@/api/friends";
import type { TakeoverPayment } from "@/api/maproom";
import { isPlayerCell, type MapCell, type PlayerCell, type Resources, type SightSource, type TakeoverQuoteResponse } from "@/api/types";
import { MAX_ZOOM, MIN_ZOOM } from "@/config";
import type { OffsetCell } from "@/game/HexGrid";
import type { RangeSource } from "@/game/maproom/attackRange";
import type { FilterCount, MapFilter } from "@/game/maproom/mapFilter";
import type { MapAlliance } from "@/game/maproom/mapAlliances";
import type { CellRange } from "@/game/maproom/zones";
import type { TakeoverCandidate, TakeoverKind } from "@/game/maproom/takeover";
import type { OwnOutpost } from "@/game/yard/ownYards";
import type { AchievementsDoor } from "@/ui/achievements/AchievementsDoor";
import { addFriendButton } from "@/ui/friends/AddFriendButton";
import { Hud } from "@/ui/Hud";
import { ZoomControl } from "@/ui/ZoomControl";
import type { CellPanelAction, CellPanelOptions, OwnFlinger, OwnMoves } from "./CellPanel";
import { BaseWindow, isBaseCell } from "./BaseWindow";
import { FindControl } from "./FindControl";
import { HoverCard, type HoverCardContent } from "./HoverCard";
import { Minimap } from "./Minimap";
import { TiltToggle } from "./TiltToggle";
import { PreparingMap } from "./PreparingMap";
import type { PrepareState } from "@/game/maproom/prepareProgress";
import { MapFilterControl, type IdleOutpost } from "./MapFilterControl";
import { MapLegend } from "./MapLegend";
import { NavPanel } from "./NavPanel";
import { Notices } from "./Notices";
import { RangeControl } from "./RangeControl";
import { AutoAttackControl, type AutoAttackControlOptions } from "./AutoAttackControl";
import { TakeoverControl } from "./TakeoverControl";
import { showTakenOver } from "./TakeoverDialog";
import { YardCard } from "./YardCard";

/**
 * The map's own shape of the shared zoom control: a fixed range taken once
 * at construction (the whole world always fits the same way, so this never
 * calls `setRange` again), a "0.60×" factor readout instead of a percentage,
 * the classes `maproom.css`'s `.zoom-controls` rules already style, and no
 * Fit button (issue #332 — `onFit` omitted below).
 */
const ZOOM_CLASSES = {
  root: "zoom-controls",
  slider: "zoom-controls__slider",
  readout: "zoom-controls__value",
  step: "btn btn--ghost btn--icon",
};
const ZOOM_LABELS = {
  out: "Zoom out",
  into: "Zoom in",
  slider: "Zoom level",
};

/**
 * Every piece of DOM the map screen puts on the overlay, behind one object.
 *
 * The scene should be about the map: the camera, the cache and the clock that
 * keeps them in step. Without this the scene spends two hundred lines building
 * panels and remembering to take them down again. Nothing here knows what a
 * zone is — it reports intent and displays what it is given.
 *
 * The cell inspector is created on first use rather than up front, because a
 * map with nothing selected should not have an empty panel on it.
 */

export interface MapRoomUiHandlers {
  /** A separate event map has its own world size, no regular account actions or spending. */
  event?: {
    readonly worldSize: number;
    /** The event's own clock, and its camps' Repeat answers, kept apart from the normal game's. */
    readonly repeat: Required<Pick<AutoAttackControlOptions, "now" | "memory">>;
  };
  onSceneSelect: (id: string) => void;
  onSignOut: () => void;
  /** Before the Account menu's achievements screen opens (#204): it docks where the cell panel does. */
  onAchievementsOpen?: () => void;
  /** The Friends list's Visit (#372): the scene opens the friend's yard. */
  onVisitFriend?: (friend: Friend) => void;
  /** The Friends list's Message: the scene's mailbox writes to the friend. */
  onMessageFriend?: (friend: Friend) => void;
  onHome: () => void;
  onRefresh: () => void;
  /** `source`: what in Find asked for it, for the no-press log (`api/pointerSignal.ts` noteCellOpen). */
  onJump: (cell: OffsetCell, source?: CellOpenSource) => void;
  onBookmarkAdd: (name: string) => void;
  onBookmarkRemove: (index: number) => void;
  /** The cell inspector's own Bookmark button. */
  onBookmarkCell: (cell: OffsetCell) => void;
  canBookmark: () => boolean;
  /** The cell inspector's "View yard" button, on any cell with a yard. */
  onViewYard: () => void;
  /** The cell inspector's Attack gate and button; see `CellPanelOptions`. */
  attackRefusal: (payload: MapCell | undefined) => string | null;
  onAttack: () => void;
  /** The cell inspector's Take over action (issue #82); see `TakeoverControlOptions`. */
  takeoverQuote: (baseid: string) => Promise<TakeoverQuoteResponse>;
  takeOver: (baseid: string, payment: TakeoverPayment) => Promise<unknown>;
  /** Turns a player outpost's single chance down from the map (#187); see `TakeoverControlOptions`. */
  declineTakeover: (baseid: string) => Promise<{ protectedUntil?: number }>;
  onTakeoverDeclined: (cell: OffsetCell, protectedUntil: number | undefined) => void;
  onTakenOver: (
    cell: OffsetCell,
    candidate: TakeoverCandidate,
    quote: TakeoverQuoteResponse,
    payment: TakeoverPayment,
  ) => void;
  onZoom: (zoom: number) => void;
  onZoomStep: (direction: 1 | -1) => void;
  onCellPanelClose: () => void;
  /** "My range" turned on or off (#177), from the legend's switch or the own yard's cell panel. */
  onRangeToggle: (on: boolean) => void;
  /** The map filter (Starter Kit, idle workers, camps; owner 9 Dec 2026) was changed. */
  onFilterChange: (filter: MapFilter) => void;
  /** The filter's idle worker list: centre on that outpost, without opening its card. */
  onFilterJump: (cell: OffsetCell) => void;
  /** The filter's "Next idle" (owner, 9 Dec 2026): centre on the next idle outpost, nearest first. */
  onNextIdle: () => void;
  /** The map's Next idle button was closed: the run ends. */
  onStopIdle: () => void;
  /** The filter panel opened: send it the idle outposts and the count (`setFilterInfo`). */
  onFilterOpen: () => void;
  /** The "Tilted map" button was pressed (MR2 look plan step 4): tilt the map, or draw it flat. */
  onTiltToggle?: (tilted: boolean) => void;
  /** The cell panel's range chip (#174); see `CellPanelOptions.reach`. */
  reach: (cell: OffsetCell) => { text: string; inRange: boolean } | null;
  /** The cell panel's own-yard Flinger line (#174). */
  ownFlinger: (cell: OffsetCell, payload: PlayerCell) => OwnFlinger;
  /** Moves between the player's yards on an own cell (#186); see `CellPanelOptions`. */
  ownMoves: (cell: OffsetCell, payload: PlayerCell) => OwnMoves;
  onMoveMonsters: (cell: OffsetCell, payload: PlayerCell) => void;
  onRelocate: (cell: OffsetCell, payload: PlayerCell) => void;
  /** The cell panel's Message on another player's yard (#193). */
  onMessage?: (payload: PlayerCell) => void;
  /** Proposes a truce to another player's yard's owner (#203). */
  onTruce?: (payload: PlayerCell) => void;
  /** Invitations to move (#205): see `CellPanelOptions`. */
  onInvite?: (cell: OffsetCell, payload: PlayerCell) => void;
  onWithdrawInvite?: (cell: OffsetCell, payload: PlayerCell) => void;
  onInviteToOutpost?: (payload: PlayerCell) => void;
  canInviteToOutpost?: (payload: PlayerCell) => boolean;
  /** The alliance a cell's `aid` names, for the cell panel's alliance chip (beta 7). */
  allianceOf?: (allianceId: number) => MapAlliance | undefined;
  /** The player's own alliance id, or null. */
  myAlliance?: () => number | null;
  /**
   * The cell inspector's Repeat attack on a wild camp (issue #221); see
   * `AutoAttackControlOptions`. Absent: no Repeat attack.
   */
  autoAttackPlan?: (baseid: string) => Promise<AutoAttackPlanResponse>;
  /** The map's own answer for a camp's Repeat attack, or that only the server can say. */
  campVerdict?: (cell: OffsetCell, payload: MapCell | undefined) => CampVerdict | null;
  onRepeatAttack?: AutoAttackControlOptions["onRepeat"];
  /**
   * The yard info card (beta 7, owner's design B): clicking one of the
   * player's own yards opens `YardCard` in the middle instead of the side
   * panel. Absent: own yards keep the side panel.
   */
  yardCard?: YardCardHandlers;
}

/** What the yard info card needs from the scene beyond the cell panel's own handlers. */
export interface YardCardHandlers {
  /** Housing one monster of a type takes, at the player's academy level. */
  sizeOf: (id: string) => number;
  /** Cells between a cell and the main yard, or null when not known. */
  cellsFromHome: (cell: OffsetCell) => number | null;
  /** "Bring monsters here": the transfer dialog with this yard as the target. */
  onBringMonsters: (cell: OffsetCell, payload: PlayerCell) => void;
}

/** One of the player's own yards, loaded: the cells the info card is for. */
const isOwnYard = (payload: MapCell | undefined): payload is PlayerCell =>
  payload !== undefined && isPlayerCell(payload) && payload.mine === 1;

export class MapRoomUi {
  readonly notices = new Notices();

  private readonly hud: Hud;
  private readonly navPanel: NavPanel;
  private readonly find: FindControl;
  private readonly hover = new HoverCard();
  private readonly minimap: Minimap;
  private readonly zoomControl: ZoomControl;
  private readonly tiltToggle: TiltToggle;
  /** The "Preparing map" loading screen over the map while the painted look compiles on a first open. */
  private readonly preparing = new PreparingMap();
  private readonly rangeControl: RangeControl;
  private readonly filterControl: MapFilterControl;
  /** The border colours' key (owner, 8 Nov 2026). */
  private readonly legend = new MapLegend();
  private readonly docks: HTMLElement[] = [];
  /** The tool row, bottom right: Range and the zoom, and what `placeTool` puts first. */
  private tools: HTMLElement | null = null;

  /** The centred base window (owner, 1 Dec 2026) on a camp or another player's yard. */
  private cellPanel: BaseWindow | null = null;
  /** The cell picked while its zone loads, to open once it is known to be a base. */
  private pendingBase: OffsetCell | null = null;
  /** The own yard's info card, open in the middle instead of the cell panel. */
  private yardCard: YardCard | null = null;
  /** Set while the map swaps the cell panel for the card, so its close is not the player's. */
  private swappingPanel = false;
  private rangeOn = false;
  private takeover: TakeoverControl | null = null;
  private autoAttack: AutoAttackControl | null = null;
  private container: HTMLElement | null = null;
  /** The overlay's modal layer, for the takeover dialogs. */
  private modal: HTMLElement | null = null;
  private readonly handlers: MapRoomUiHandlers;

  constructor(handlers: MapRoomUiHandlers, activeScene: string, scenes: { id: string; label: string }[]) {
    this.handlers = handlers;

    this.hud = new Hud({
      scenes,
      onSceneSelect: handlers.onSceneSelect,
      onSignOut: handlers.onSignOut,
      ...(handlers.event && { accountBasics: true, spendingDisabled: true }),
      ...(handlers.onAchievementsOpen ? { onAchievementsOpen: handlers.onAchievementsOpen } : {}),
      ...(handlers.onVisitFriend ? { onVisitFriend: handlers.onVisitFriend } : {}),
      ...(handlers.onMessageFriend ? { onMessageFriend: handlers.onMessageFriend } : {}),
      // Glimmers buy decorations, which the map has none of (owner, 15 Nov 2026).
      coins: false,
    });
    // On an upright phone the map's bar is one band: the four resources in a
    // square of two rows at its left, Map/Yard, then Account over Shiny
    // (maproom.css, owner 15 Nov 2026).
    this.hud.element.classList.add("hud--map");
    this.hud.setActiveScene(activeScene);

    // Going somewhere from Find closes it: the place found is what matters.
    const went = (go: () => void): void => {
      go();
      this.find.setOpen(false);
    };
    this.navPanel = new NavPanel({
      onHome: () => went(handlers.onHome),
      onRefresh: handlers.onRefresh,
      onGoTo: (x, y) => went(() => handlers.onJump({ col: x, row: y }, "coords")),
      onJump: (x, y) => went(() => handlers.onJump({ col: x, row: y }, "outpost")),
      onBookmarkJump: (bookmark) => went(() => handlers.onJump({ col: bookmark.x, row: bookmark.y }, "bookmark")),
      onBookmarkAdd: handlers.onBookmarkAdd,
      onBookmarkRemove: handlers.onBookmarkRemove,
    });

    this.minimap = new Minimap({
      onJump: (cell) => handlers.onJump(cell, "minimap"),
      ...(handlers.event && { worldSize: handlers.event.worldSize }),
    });
    // The Navigate panel and the world map sit behind one Find button (#176).
    const world = document.createElement("div");
    world.className = "mr2-find__world";
    this.minimap.mount(world);
    this.navPanel.prepend(world);
    this.find = new FindControl(this.navPanel, (open) => {
      if (open) this.minimap.draw();
    });
    this.zoomControl = new ZoomControl({
      onZoom: handlers.onZoom,
      onStep: handlers.onZoomStep,
      minZoom: MIN_ZOOM,
      maxZoom: MAX_ZOOM,
      readout: "factor",
      classes: ZOOM_CLASSES,
      labels: ZOOM_LABELS,
    });

    this.tiltToggle = new TiltToggle((tilted) => this.handlers.onTiltToggle?.(tilted));
    this.rangeControl = new RangeControl({ onToggle: (on) => this.toggleRange(on) });
    this.filterControl = new MapFilterControl({
      onFilterChange: (filter) => this.handlers.onFilterChange(filter),
      onJump: (cell) => this.handlers.onFilterJump(cell),
      onNextIdle: () => this.handlers.onNextIdle(),
      onStopIdle: () => this.handlers.onStopIdle(),
      onOpen: () => this.handlers.onFilterOpen(),
      workers: !handlers.event,
    });
  }

  mount(container: HTMLElement, modal?: HTMLElement): this {
    this.container = container;
    // The Map key's alliance plaque sample wears the player's own shield.
    this.legend.setAllianceShield(() => {
      const id = this.handlers.myAlliance?.() ?? null;
      const alliance = id !== null ? this.handlers.allianceOf?.(id) : undefined;
      return alliance ? shieldUrl(alliance.image, "medium") : null;
    });
    this.modal = modal ?? null;
    container.append(this.hud.element);
    this.hud.element.addEventListener("pointerdown", this.makeWayForControl, true);
    this.notices.mount(container);

    this.hover.mount(container);
    this.find.mount(this.dock("map-dock mr2-find-dock"));
    // Over the map and its controls, under the top bar (maproom.css `.mr2-prepare`).
    container.append(this.preparing.element);
    this.docks.push(this.preparing.element);

    const bottomRight = this.dock("map-dock map-dock--bottom-right mr2-tools-dock");
    bottomRight.append(this.rangeControl.legend);
    const tools = document.createElement("div");
    tools.className = "mr2-toolrow";
    tools.append(this.filterControl.toggle, this.filterControl.element);
    // Next idle on the map: over the tool row; a phone puts it at the bottom, under the thumb (maproom.css).
    bottomRight.append(this.filterControl.nav);
    tools.append(this.legend.toggle, this.legend.element);
    tools.append(this.tiltToggle.element);
    this.zoomControl.mount(tools);
    bottomRight.append(tools);
    this.tools = tools;
    return this;
  }

  /** Puts a tool button at the head of the tool row: the Mail button (#193). */
  placeTool(element: HTMLElement): void {
    this.tools?.prepend(element);
  }

  placeEventActions(element: HTMLElement): void {
    this.container?.append(element);
    this.docks.push(element);
  }

  destroy(): void {
    this.hud.destroy();
    this.find.destroy();
    this.hover.destroy();
    this.cellPanel?.close();
    this.cellPanel = null;
    this.takeover?.destroy();
    this.takeover = null;
    this.autoAttack?.destroy();
    this.autoAttack = null;
    this.closeYardCard();
    this.minimap.destroy();
    this.zoomControl.destroy();
    this.filterControl.destroy();
    this.legend.destroy();
    this.notices.destroy();
    this.preparing.destroy();
    for (const dock of this.docks) dock.remove();
    this.docks.length = 0;
    this.container = null;
    this.modal = null;
  }

  /* ── Display ────────────────────────────────────────────────────────── */

  setResources(
    resources: Resources,
    credits: number | undefined,
    options: { float?: boolean } = {},
  ): void {
    this.hud.setResources(resources, credits, options);
  }

  setBookmarks(bookmarks: readonly Bookmark[]): void {
    this.navPanel.setBookmarks(bookmarks);
  }

  setBookmarkTarget(cell: OffsetCell | null, reason?: string): void {
    this.navPanel.setBookmarkTarget(cell, reason);
  }

  setStatus(text: string): void {
    this.navPanel.setStatus(text);
  }

  setZoom(zoom: number): void {
    this.zoomControl.setZoom(zoom);
  }

  setViewport(range: CellRange): void {
    this.minimap.setViewport(range);
  }

  /** The tilted view's trapezoid for the minimap, in cells; null for the flat rectangle. */
  setViewShape(corners: readonly { col: number; row: number }[] | null): void {
    this.minimap.setViewShape(corners);
  }

  /** The "Tilted map" button: shown only when the map can tilt, pressed while it is tilted. */
  setTilt(state: { available: boolean; tilted: boolean }): void {
    this.tiltToggle.set(state);
  }

  /** The "Preparing map" loading screen: shown while the painted look compiles (`MapRenderer.prepareState`). */
  setPreparing(state: PrepareState): void {
    this.preparing.set(state);
  }

  /** Whether the loading screen is up: the map takes no keys meanwhile. */
  get preparingShown(): boolean {
    return this.preparing.showing;
  }

  /** The zoom floor moved (the tilted map cannot zoom out as far as the flat one). */
  setMinZoom(minZoom: number): void {
    this.zoomControl.setRange(minZoom, MAX_ZOOM);
  }

  setHome(cell: OffsetCell): void {
    this.minimap.setHome(cell);
  }

  /** The player's outposts, for the Navigate panel's buttons beside Home and the minimap's dots (#331). */
  setOutposts(outposts: readonly OwnOutpost[]): void {
    this.navPanel.setOutposts(outposts);
    this.minimap.setOutposts(outposts.map((outpost) => outpost.cell));
  }

  /** "My range" as the player last left it. */
  setRangeOn(on: boolean): void {
    this.rangeOn = on;
    this.rangeControl.setOn(on);
    this.cellPanel?.setRangeOn(on);
  }

  /** The map filter as the player last left it. */
  setFilter(filter: MapFilter): void {
    this.filterControl.setFilter(filter);
  }

  /** Whether the filter panel is open (the scene keeps its idle list and count fresh then). */
  get filterOpen(): boolean {
    return this.filterControl.open;
  }

  /**
   * The filter panel's idle outposts (of `total` own outposts), how many of them this Next idle run
   * has shown, and how many loaded cells stay bright.
   */
  setFilterInfo(idle: readonly IdleOutpost[], total: number, count: FilterCount | null, shown = 0): void {
    this.filterControl.setIdleOutposts(idle, total, shown);
    this.filterControl.setCount(count);
  }

  /**
   * Whether the open filter panel covers the screen's middle, `margin` pixels round it (an iPad
   * upright: the panel stays open after a jump there, but the outpost lands under it; critique r3).
   */
  filterCoversMiddle(margin: number): boolean {
    if (!this.filterControl.open) return false;
    const box = this.filterControl.element.getBoundingClientRect();
    const x = window.innerWidth / 2;
    const y = window.innerHeight / 2;
    return box.left < x + margin && box.right > x - margin && box.top < y + margin && box.bottom > y - margin;
  }

  /** Closes the filter panel (a phone, after a jump: it would cover the outpost). */
  closeFilter(): void {
    this.filterControl.setOpen(false);
  }

  /** The flingers the range is drawn from, for the legend (#177). */
  setRangeSources(sources: readonly RangeSource[]): void {
    this.rangeControl.setSources(sources);
  }

  /** The viewer's fog of war sight (#331), for the minimap's two tints: own circles, and the cells the alliance lights. */
  setSight(sources: readonly SightSource[], allyCells: Uint8Array | null): void {
    this.minimap.setSight(sources, allyCells);
  }

  setVisibleCells(cells: readonly OffsetCell[]): void {
    this.minimap.setVisibleCells(cells);
  }

  /** Revealed attacker bases (#331), own bases and outposts already excluded; see `Minimap.setAttackers`. */
  setAttackers(cells: readonly OffsetCell[]): void {
    this.minimap.setAttackers(cells);
  }

  /** Redraws the world map, while the Find panel that holds it is open. */
  drawMinimap(): void {
    if (this.find.isOpen) this.minimap.draw();
  }

  /** Names the cell under the pointer beside it (#176); see `HoverCard`. */
  showHover(content: HoverCardContent, at: { left: number; right: number; middle: number }): void {
    this.hover.show(content, at);
  }

  hideHover(): void {
    this.hover.hide();
  }

  /* ── Cell inspector ─────────────────────────────────────────────────── */

  get shownCell(): OffsetCell | null {
    // A picked cell still loading counts: the scene asks for it until it is there, and its window opens then.
    return this.cellPanel?.shownCell ?? this.yardCard?.cell ?? this.pendingBase;
  }

  showCell(cell: OffsetCell, payload: MapCell | undefined): void {
    this.minimap.setSelected(cell);
    this.pendingBase = null;
    if (this.showYardCard(cell, payload)) return;
    this.closeYardCard();

    // The base window for camps and other players' yards; water, fog and empty land open nothing.
    if (!isBaseCell(payload)) {
      this.closeCellPanelQuietly();
      if (payload === undefined) this.pendingBase = cell;
      return;
    }

    if (!this.cellPanel) {
      if (!this.container) return;
      this.takeover = new TakeoverControl({
        quote: this.handlers.takeoverQuote,
        takeOver: this.handlers.takeOver,
        onTaken: this.handlers.onTakenOver,
        ...(!this.handlers.event && { decline: this.handlers.declineTakeover }),
        onDeclined: this.handlers.onTakeoverDeclined,
        modal: () => this.modal ?? this.container,
      });
      const { autoAttackPlan, onRepeatAttack } = this.handlers;
      this.autoAttack =
        autoAttackPlan && onRepeatAttack
          ? new AutoAttackControl({
              plan: autoAttackPlan,
              onRepeat: onRepeatAttack,
              // An event's map has its own plans and clock: there the server is asked.
              ...(this.handlers.campVerdict && !this.handlers.event ? { local: this.handlers.campVerdict } : {}),
              ...this.handlers.event?.repeat,
            })
          : null;
      const extras: CellPanelAction[] = [this.takeover];
      if (this.autoAttack) extras.unshift(this.autoAttack);
      const options: CellPanelOptions = {
        onClose: () => {
          if (!this.swappingPanel) this.handlers.onCellPanelClose();
        },
        onBookmark: this.handlers.onBookmarkCell,
        canBookmark: this.handlers.canBookmark,
        onViewYard: this.handlers.onViewYard,
        attackRefusal: this.handlers.attackRefusal,
        onAttack: this.handlers.onAttack,
        reach: this.handlers.reach,
        ownFlinger: this.handlers.ownFlinger,
        ownMoves: this.handlers.ownMoves,
        onMoveMonsters: this.handlers.onMoveMonsters,
        onRelocate: this.handlers.onRelocate,
        ...(this.handlers.onMessage ? { onMessage: this.handlers.onMessage } : {}),
        ...(this.handlers.onTruce ? { onTruce: this.handlers.onTruce } : {}),
        ...(this.handlers.onInvite ? { onInvite: this.handlers.onInvite } : {}),
        ...(this.handlers.onWithdrawInvite ? { onWithdrawInvite: this.handlers.onWithdrawInvite } : {}),
        ...(this.handlers.onInviteToOutpost ? { onInviteToOutpost: this.handlers.onInviteToOutpost } : {}),
        ...(this.handlers.canInviteToOutpost ? { canInviteToOutpost: this.handlers.canInviteToOutpost } : {}),
        ...(this.handlers.allianceOf ? { allianceOf: this.handlers.allianceOf } : {}),
        ...(this.handlers.myAlliance ? { myAlliance: this.handlers.myAlliance } : {}),
        onRangeToggle: (on) => this.toggleRange(on),
        extraAction: extras,
        ...(this.handlers.event && { event: true }),
        ...(!this.handlers.event && { addFriend: (payload: PlayerCell) =>
          addFriendButton({
            userid: payload.uid,
            username: payload.n,
            friend: payload.fr === 1,
            className: "btn btn--outline mr2-cell__secondary",
          }) }),
      };
      this.cellPanel = new BaseWindow(options).mount(this.modal ?? this.container);
      this.cellPanel.setRangeOn(this.rangeOn);
    }
    this.cellPanel.show(cell, payload);
  }

  /** `live`: the payload is the live map's answer to a change (beta 9, `CellPanel.update`). */
  updateCell(payload: MapCell | undefined, live = false): void {
    const card = this.yardCard;
    if (card) {
      // Still loading again (a move just invalidated it): keep the card as it is.
      if (payload === undefined) return;
      if (isOwnYard(payload)) card.update(card.cell, payload);
      // No longer the player's (moved away, taken): back to the side panel.
      else this.showCell(card.cell, payload);
      return;
    }
    // The picked cell's zone came in, and it is a base.
    if (!this.cellPanel && this.pendingBase && isBaseCell(payload)) {
      this.showCell(this.pendingBase, payload);
      return;
    }
    const shown = this.cellPanel?.shownCell;
    // The panel opened while the zone loaded, and it turns out to be the player's own yard.
    if (shown && this.handlers.yardCard && isOwnYard(payload)) {
      this.showCell(shown, payload);
      return;
    }
    this.cellPanel?.update(payload, live);
  }

  tickCell(nowSeconds: number): void {
    this.cellPanel?.tick(nowSeconds);
    this.yardCard?.tick(nowSeconds);
  }

  /**
   * Opens (or refreshes) the yard info card when the cell is one of the
   * player's own yards, closing the side panel quietly. False when the card
   * is not for this cell, and nothing was done.
   */
  private showYardCard(cell: OffsetCell, payload: MapCell | undefined): boolean {
    const extra = this.handlers.yardCard;
    if (!extra || !isOwnYard(payload)) return false;
    if (this.yardCard) {
      this.yardCard.update(cell, payload);
      return true;
    }
    const container = this.modal ?? this.container;
    if (!container) return false;
    this.closeCellPanelQuietly();
    const handlers = this.handlers;
    this.yardCard = new YardCard(cell, payload, {
      onOpen: handlers.onViewYard,
      onBookmark: handlers.onBookmarkCell,
      canBookmark: handlers.canBookmark,
      sizeOf: extra.sizeOf,
      ownFlinger: handlers.ownFlinger,
      ownMoves: handlers.ownMoves,
      onMoveFrom: handlers.onMoveMonsters,
      onBringHere: extra.onBringMonsters,
      onRelocate: handlers.onRelocate,
      // The invitation is written in the mailbox, a window under this one: the card makes way.
      ...(handlers.onInvite ? { onInvite: (at: OffsetCell, own: PlayerCell) => this.leaveCardFor(() => handlers.onInvite?.(at, own)) } : {}),
      ...(handlers.onWithdrawInvite ? { onWithdrawInvite: handlers.onWithdrawInvite } : {}),
      cellsFromHome: extra.cellsFromHome,
      ...(handlers.event && { nameable: false }),
      onClose: () => {
        this.yardCard = null;
        handlers.onCellPanelClose();
      },
    }).mount(container);
    return true;
  }

  /** Closes the card as the player would (the selection goes too), then does `next`. */
  private leaveCardFor(next: () => void): void {
    this.yardCard?.popup.close();
    next();
  }

  /** Takes the card down without telling the scene: the map is closing or replacing it. */
  private closeYardCard(): void {
    const card = this.yardCard;
    this.yardCard = null;
    card?.dismiss();
  }

  /** Takes the side panel down without the scene clearing its selection. */
  private closeCellPanelQuietly(): void {
    if (!this.cellPanel) return;
    this.swappingPanel = true;
    try {
      this.cellPanel.close();
    } finally {
      this.swappingPanel = false;
    }
    this.cellPanel = null;
    this.takeover?.destroy();
    this.takeover = null;
    this.autoAttack?.destroy();
    this.autoAttack = null;
  }

  /** Asks the server again whether the shown cell can be taken over. */
  refreshTakeover(): void {
    this.takeover?.refresh();
  }

  /** Asks the server again what the shown camp's Repeat attack would do (#221). */
  refreshAutoAttack(): void {
    this.autoAttack?.refresh();
  }

  /** The overlay's modal layer, where the auto-attack sheets open (#221). */
  modalLayer(): HTMLElement | null {
    return this.modal ?? this.container;
  }

  /** Opens a dialog on the overlay's modal layer: Move monsters, Move main yard here (#186). */
  openDialog(dialog: { mount: (container: HTMLElement) => unknown }): void {
    const container = this.modal ?? this.container;
    if (container) dialog.mount(container);
  }

  /** Flash's "Veni, Vidi, Vici!" for a yard just taken over. */
  showTakenOver(kind: TakeoverKind, name: string): void {
    const container = this.modal ?? this.container;
    if (container) showTakenOver(container, kind, name);
  }

  /** The achievements screen behind the HUD's Account menu (#204). */
  get achievements(): AchievementsDoor | null {
    return this.hud.achievements;
  }

  /** The bottom edge of the HUD: the map shows nothing above it. */
  /**
   * The HUD's boxes over the map in viewport pixels: the top bar and every button and field in the
   * docks. Map pin clustering keeps its plaques and crests clear of them. Read about once a second.
   */
  coverRects(): DOMRect[] {
    const out: DOMRect[] = [this.hud.element.getBoundingClientRect()];
    if (!this.container) return out;
    // Buttons and fields, and the bars that hold them, and the open filter panel.
    for (const el of this.container.querySelectorAll("button, input, select, .mr2-toolrow, .mr2-filter")) {
      if (this.hud.element.contains(el)) continue;
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) out.push(r);
    }
    return out;
  }

  hudBottom(): number {
    return this.hud.element.getBoundingClientRect().bottom;
  }

  closeCell(): void {
    this.pendingBase = null;
    this.closeYardCard();
    this.cellPanel?.close();
    this.cellPanel = null;
    this.takeover?.destroy();
    this.takeover = null;
    this.autoAttack?.destroy();
    this.autoAttack = null;
    this.minimap.setSelected(null);
  }

  /** Either switch for "My range" moved: keep both in step and tell the scene. */
  private toggleRange(on: boolean): void {
    this.setRangeOn(on);
    this.handlers.onRangeToggle(on);
  }

  /**
   * A press on one of the map's own controls (the top bar, Find, Mail, Filter, Key, the
   * minimap…) closes the base window first, as the player's X would: what it opens never
   * stacks with the window, under or over it. Zoom and the tilt switch only change the
   * view, so the window stays for them.
   */
  private readonly makeWayForControl = (event: Event): void => {
    if (!this.cellPanel) return;
    const target = event.target instanceof Element ? event.target : null;
    const control = target?.closest("button, input, select, a, [role='button'], [role='switch'], [role='tab']");
    if (!control || control.closest(".zoom-controls, .mr2-tilt-toggle")) return;
    this.cellPanel.close();
  };

  private dock(className: string): HTMLElement {
    const element = document.createElement("div");
    element.className = className;
    element.addEventListener("pointerdown", this.makeWayForControl, true);
    this.container?.append(element);
    this.docks.push(element);
    return element;
  }
}
