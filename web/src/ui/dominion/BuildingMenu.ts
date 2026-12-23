import { gateMessage } from "@/api/yardBuild";
import type { PracticeAction, PracticeView, PracticeYard } from "@/api/dominionTypes";
import type { SceneContext } from "@/app/SceneManager";
import type { Camera } from "@/game/Camera";
import { YardChangeReason, type YardListener, type YardStore, type YardUiBinding } from "@/game/yard/YardStore";
import { buildOffer, buildsAtOnce, type BuildContext } from "@/game/yard/buildCatalogue";
import { MonsterBuilding, MonstersTabId, type MonstersFocus, type MonstersTab } from "@/ui/monsters/monstersTab";
import { jobFor, monstersTabsFor } from "@/ui/monsters/tabs";
import type { EventJobContext } from "./EventJob";
import { championJob } from "./ChampionJob";
import { Hatchery } from "./Hatchery";
import { housingJob, bunkerJob, juiceJob } from "./HousingJob";
import { researchJob } from "./ResearchJob";
import { costOf, nameOf, WALL_TYPES } from "@/game/yard/buildingCosts";
import { BuildPlacement, type DropOutcome } from "@/game/yard/BuildPlacement";
import { lineBudgetOf, readLineModePreference, writeLineModePreference } from "@/game/yard/wallLine";
import { showKitPicture } from "@/game/yard/kitPictures";
import { YARD_PLANNER_TYPE } from "@/game/yard/planner/access";
import { STARTER_KIT_SUMMARIES } from "@/game/yard/starterKitData";
import type { YardRenderer } from "@/game/yard/YardRenderer";
import type { Yard, YardBuilding } from "@/game/yard/yardModel";
import { el } from "@/ui/dom";
import { formatCompact } from "@/ui/format";
import type { Notices } from "@/ui/maproom/Notices";
import { BuildingWindow } from "@/ui/monsters/BuildingWindow";
import { Popup } from "@/ui/Popup";
import { costAmounts } from "@/ui/resourceIcon";
import { BuildMenu, PLACING_LAYER_CLASS, PlacementBar, spotSentence } from "@/ui/yard/BuildMenu";
import { BuildingPanel } from "@/ui/yard/BuildingPanel";
import { MAP_ROOM_TYPE } from "@/ui/yard/buildingActions";
import { KIT_WARNING, kitContentsList } from "@/ui/yard/StarterKitPicker";
import { eventYardLoad } from "./eventYardLoad";
import { buildCosts, developmentOffer } from "./YardRules";
import { allow } from "./why";
import "./buildingMenu.css";

export interface BuildingMenuOptions {
  now: () => number;
  context: SceneContext;
  renderer: YardRenderer;
  camera: Camera;
  yard: Yard;
  state: PracticeView;
  prep: boolean;
  notices: Notices;
  command: (action: PracticeAction) => Promise<PracticeView>;
  /** The same, waiting its turn behind orders already made. `check` may stop it when its turn comes. */
  order: (action: PracticeAction, check?: () => string | null) => Promise<PracticeView>;
  layout: () => void;
  practice: boolean;
  repair: () => void;
  rebuildTraps: () => void;
  /** Fetches the open yard again. */
  refresh: () => void;
  map?: () => void;
  /** Opens the map to move monsters out of the open yard. */
  moveMonsters?: () => void;
}

const control = (label: string, run: () => void, disabled = false, primary = false): HTMLButtonElement => {
  const button = el("button", primary ? "btn btn--primary" : "btn", label);
  button.type = "button";
  button.disabled = disabled;
  button.addEventListener("click", run);
  return button;
};

const refusalWords = (error: unknown): string =>
  error instanceof Error ? error.message : "The event server refused this action.";

const withDisabled = (button: HTMLButtonElement, reason: string | null) => {
  if (reason) allow(button, false, reason);
  return button;
};

/** General Store, Baiter, Siege Factory, Siege Lab, Observatory: the Shop, raids and siege weapons are not in the event. */
const UNUSED_TYPES: ReadonlySet<number> = new Set([12, 19, 133, 134, 150]);
export const NOT_USED = "Not used in Dominion.";

/** Building selection and construction for an event save rendered in the regular yard. */
export class BuildingMenu {
  private panel: BuildingPanel | null = null;
  private buildingWindow: BuildingWindow | null = null;
  private popup: Popup | null = null;
  private buildMenu: BuildMenu | null = null;
  private readonly listeners = new Set<YardListener>();
  private placement: BuildPlacement | null = null;
  private bar: PlacementBar | null = null;
  private pending = false;
  /** Placements sent and not yet answered. */
  private placing = 0;
  private closed = false;

  constructor(private readonly options: BuildingMenuOptions) {}

  get interacting(): boolean {
    return this.pending || this.placing > 0 || this.popup !== null || (this.panel !== null && !this.tile?.mine);
  }

  tick(): void { this.buildingWindow?.tick(); }

  /** Whether the Build window stays up through a new snapshot of the same outpost. */
  refreshBuild(state: PracticeView, yard: Yard): boolean {
    if (!this.buildMenu?.isOpen || !state.yard?.mine || state.yard.id !== this.tile?.id || state.now >= state.endsAt) return false;
    this.options.yard = yard;
    this.options.state = state;
    for (const listener of this.listeners) listener({ reason: YardChangeReason.REFRESH, completed: [], predicted: [] });
    return true;
  }

  /** Keep the piece in hand, and the drops still waiting, through every answer for the same outpost. */
  refreshPlacement(state: PracticeView, yard: Yard): boolean {
    if ((!this.placement && !this.placing) || !state.yard?.mine || state.yard.id !== this.tile?.id || state.now >= state.endsAt) return false;
    this.options.yard = yard;
    this.options.state = state;
    if (this.placement) this.placement.rebase(yard);
    else if (!this.refreshJob(state, yard)) this.refreshBuild(state, yard);
    return true;
  }

  /** Keep the selected building, tab and job controls through event orders and periodic snapshots. */
  refreshJob(state: PracticeView, yard: Yard): boolean {
    const window = this.buildingWindow;
    if (window?.buildingId == null || !state.yard?.mine || state.yard.id !== this.tile?.id || state.now >= state.endsAt) return false;
    const current = yard.buildings.find(b => b.id === window.buildingId);
    if (!current) return false;
    this.options.yard = yard;
    this.options.state = state;
    this.options.prep = !!state.preparing;
    window.refresh(current);
    this.panel?.show(current);
    window.onChange({ reason: YardChangeReason.REFRESH, completed: [], predicted: [] });
    return true;
  }

  private openJob = (id: MonstersTabId, focus: MonstersFocus = {}) => {
    const yard = this.options.yard;
    const job = monstersTabsFor(yard.kind).find(tab => tab.id === id);
    if (!job) return;
    // As in the normal game: the building named, else the first of the kind that does the job.
    const does = (b: YardBuilding) => job.buildings.includes(b.type) && b.level > 0;
    const target = yard.buildings.find(b => b.id === focus.buildingId && does(b)) ?? job.buildings
      .map(type => yard.buildings.filter(b => b.type === type && does(b)).sort((a, b) => a.id - b.id)[0])
      .find(Boolean);
    if (target) return this.select(target, focus);
    const name = nameOf(id === MonstersTabId.HATCH ? MonsterBuilding.HATCHERY : job.buildings[0]!, yard.kind) || job.label;
    this.options.notices.show("build-first", `Build a ${name} first.`, { level: "info", timeoutMs: 6000 });
  };

  private openUpgrade = (id: number) => {
    const building = this.options.yard.buildings.find(b => b.id === id);
    if (!building) return;
    this.select(building);
    this.buildingWindow?.show("upgrade");
  };

  private createJob(id: MonstersTabId, building: YardBuilding): MonstersTab {
    const ctx: EventJobContext = {
      building, practice: this.options.practice, yard: () => this.options.yard, state: () => this.options.state,
      open: this.openJob, pending: () => this.busy,
      command: async action => { await this.run(action); },
      request: this.request,
      ...(this.canMove && { moveMonsters: this.options.moveMonsters }),
    };
    switch (id) {
      case MonstersTabId.HATCH:
        return new Hatchery(ctx, {
          now: this.options.now,
          refresh: this.options.refresh,
          upgrade: this.openUpgrade,
        });
      case MonstersTabId.HOUSING: return housingJob(ctx);
      case MonstersTabId.BUNKER: return bunkerJob(ctx);
      case MonstersTabId.JUICE: return juiceJob(ctx);
      case MonstersTabId.CHAMPION:
      case MonstersTabId.FREEZE: return championJob(ctx);
      case MonstersTabId.LAB:
      case MonstersTabId.TRAIN:
      case MonstersTabId.UNLOCK: return researchJob(ctx);
    }
  }

  get busy(): boolean { return this.placement !== null || this.pending; }

  private get tile(): PracticeYard | null { return this.options.state.yard; }

  private get editable(): boolean {
    const { state } = this.options;
    return this.tile?.mine === true && state.now < state.endsAt;
  }

  /** Moving needs a second yard of the player's own. */
  private get canMove(): boolean {
    return !!this.options.moveMonsters && this.editable && !this.options.prep && this.options.state.armies.length > 1;
  }

  private get canBuild(): boolean {
    return this.editable && !this.options.prep && this.tile?.kind === "outpost";
  }

  select(building: YardBuilding | null, focus: MonstersFocus = {}): void {
    if (this.busy || this.closed) return;
    this.closeBuilding();
    const { renderer, context, yard } = this.options;
    renderer.setSelected(building);
    if (!building) return;
    const tile = this.tile;
    const owned = tile?.mine === true;
    const job = owned ? jobFor(yard.kind, building.type) : null;
    const window = new BuildingWindow({
      binding: null,
      ...(owned && { inspectionYard: yard }),
      onClose: () => this.closeBuilding(),
      openJob: this.openJob,
      spotOf: one => this.spotOf(one),
      ...(job?.id === MonstersTabId.HATCH && { onHelp: this.hatchHelp }),
      ...(job && { inspectionJob: () => this.createJob(job.id, building) }),
    }).mount(context.overlay.content);
    this.buildingWindow = window;
    this.panel = new BuildingPanel({
      onClose: () => this.closeBuilding(),
      ...(owned && { inspection: {
        yard,
        actions: current => this.buildingActions(current, this.tile!),
      } }),
    });
    this.panel.setHosted(true);
    window.upgradeSlot.append(this.panel.element);
    this.panel.show(building);
    window.open(building, job, focus);
  }

  /** Where a building stands on the page, so its small card opens clear of it, as in the normal yard (YardScene). */
  private spotOf(building: YardBuilding): { readonly left: number; readonly right: number } {
    const { camera, context } = this.options;
    const page = context.canvas.getBoundingClientRect();
    const at = (x: number): number => page.left + camera.worldToScreen({ x, y: building.centreY }).x;
    const half = Math.max(building.box.width / 2, 1);
    return { left: at(building.centreX - half), right: at(building.centreX + half) };
  }

  private buildingActions(building: YardBuilding, tile: PracticeYard): HTMLElement[] {
    const { layout, repair, prep, state, map } = this.options;
    const actions: HTMLElement[] = [
      ...(UNUSED_TYPES.has(building.type) ? [el("p", "building-panel__note", NOT_USED)] : []),
      control(building.type === YARD_PLANNER_TYPE ? "Open Yard Planner" : "Move building", () => this.open(layout), !this.editable),
    ];
    if (building.type === MAP_ROOM_TYPE) {
      actions.push(withDisabled(control("Open Map", () => { if (map) this.open(map); }, !map && !prep),
        prep ? "The map opens with the event." : null));
    }
    if (tile.damage > 0) {
      actions.push(control("Start repairs", () => this.open(repair),
        prep || !this.editable || tile.repairAt > state.now));
    }
    const fired = this.editable && !prep ? tile.firedTraps : undefined;
    if (fired) {
      const section = el("div", "dominion-building-panel__cost");
      section.append(costAmounts(fired.cost) ?? "Free",
        control(`Rebuild traps (${fired.count})`, () => this.open(this.options.rebuildTraps)));
      actions.push(section);
    }
    const source = tile.buildingdata[String(building.id)];
    if (this.canBuild && source) {
      for (const kind of ["upgrade", "fortify"] as const) {
        const offer = developmentOffer(tile, state.resources, source, kind);
        if (!offer) continue;
        const section = el("div", "dominion-building-panel__cost");
        const text = kind === "upgrade" ? `Upgrade to level ${offer.next}` : `Fortify to F${offer.next}`;
        const button = withDisabled(control(text, () => void this.run({
          kind, cell: tile.id, id: building.id,
        }), false, true), offer.refusal);
        section.append(costAmounts(buildCosts(offer.step)) ?? "Free", button);
        if (offer.refusal) section.append(el("small", "", offer.refusal));
        actions.push(section);
      }
    }
    return actions;
  }

  /** The game's own Build window, reading this event yard and its resources. */
  build(): void {
    const tile = this.tile;
    if (this.busy || this.closed || !this.canBuild || !tile) return;
    if (this.buildMenu?.isOpen) return this.buildMenu.close();
    this.select(null);
    this.buildMenu ??= new BuildMenu({
      binding: { store: this.buildStore(), notices: this.options.notices, scene: {} as YardUiBinding["scene"] },
      event: true,
      onPick: type => {
        const at = this.tile;
        const step = costOf(type, 0, "outpost");
        this.buildMenu?.close();
        if (at && step) this.startPlacement(at, type, buildCosts(step));
      },
    }).mount(this.options.context.overlay.content);
    this.buildMenu.open();
  }

  /** The read side of a yard store, over the event's latest snapshot. */
  private buildStore(): YardStore {
    const { options, listeners } = this;
    const view: BuildContext & { subscribe(listener: YardListener): () => void } = {
      kind: "outpost",
      get yard() { return options.yard; },
      get save() { return eventYardLoad(options.state, options.state.yard!); },
      get resources() { return options.state.resources; },
      credits: 0,
      eventCoins: 0,
      get caps() {
        const { cap } = options.state;
        return { r1: cap, r2: cap, r3: cap, r4: cap };
      },
      workers: { total: 1, busy: 0 } as BuildContext["workers"],
      now: () => options.now(),
      subscribe: listener => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    };
    return view as unknown as YardStore;
  }

  kits(): void {
    const tile = this.tile;
    if (this.busy || this.closed || !this.canBuild || !tile) return;
    this.select(null);
    const { resources } = this.options.state;
    const popup = this.openPopup("Starter Kits", "kit-picker kit win-starter");
    const cards = el("div", "kit-picker__cards");
    for (const kit of STARTER_KIT_SUMMARIES) {
      const card = el("article", "starter-card");
      const img = el("img", "starter-card__picture");
      img.alt = "";
      showKitPicture(img, kit);
      const price = el("div", "starter-card__price");
      price.append(costAmounts(kit.resources, formatCompact) ?? "Free");
      const reason = tile.damage > 0 ? "Repair this outpost before replacing its kit."
        : (["r1", "r2", "r3"] as const).some(key => kit.resources[key] > resources[key])
          ? "You need more resources." : null;
      const buy = withDisabled(control(`Buy ${kit.name}`, () => {
        const confirm = control("Confirm purchase", () => void this.run({ kind: "kit", cell: tile.id, kit: kit.id }, popup), false, true);
        const back = control("Back", () => { popup.setContent(cards); popup.focusFirst(); });
        const details = el("div", "kit-picker__confirm");
        details.append(el("h3", "", kit.name), el("p", "", "This kit finishes immediately."),
          costAmounts(kit.resources, formatCompact) ?? "Free");
        if (Object.keys(tile.buildingdata).length > 1) details.append(el("p", "kit-picker__warning", KIT_WARNING));
        const actions = el("div", "kit-picker__actions");
        actions.append(back, confirm);
        details.append(actions);
        popup.setContent(details);
        popup.focusFirst();
      }, false, true), reason);
      // Above the button, so the three buttons stay on one line.
      if (reason) price.append(el("p", "kit-picker__blocked", reason));
      const buttons = el("div", "starter-card__buttons");
      buttons.append(buy);
      card.append(img, el("h3", "starter-card__name", kit.name), kitContentsList(kit), price, buttons);
      cards.append(card);
    }
    popup.setContent(cards);
    popup.focusFirst();
  }

  setZoom(zoom: number): void { this.placement?.setZoom(zoom); }

  destroy(): void {
    this.closed = true;
    this.closeBuilding();
    this.popup?.close();
    this.buildMenu?.destroy();
    this.buildMenu = null;
    this.endPlacement();
  }

  private closeBuilding(): void {
    const panel = this.panel;
    const window = this.buildingWindow;
    if (!panel && !window) return;
    this.panel = this.buildingWindow = null;
    window?.close(true);
    window?.destroy();
    panel?.close();
    this.options.renderer.setSelected(null);
  }

  private openPopup(title: string, className: string): Popup {
    this.popup?.close();
    const popup = new Popup({ title, className, onClose: () => { this.popup = null; } });
    this.popup = popup.mount(this.options.context.overlay.modal);
    return popup;
  }

  private open(show: () => void): void {
    this.select(null);
    show();
  }

  private hatchHelp = () => {
    const popup = this.openPopup("Hatching in Dominion", "kit");
    popup.setContent(
      el("p", "", "Each Dominion yard hatches into its own Housing. Every monster uses your shared Goo and hatches at ten times its usual speed."),
      el("p", "", "Select a monster, set a quantity and press Add. A completed monster waits when there is no room in Housing."),
      el("p", "", "A Hatchery Control Centre gives a yard's Hatcheries one shared queue. From your home yard, its arrows also run every outpost that has one."),
      el("p", "", "Click a hatch or a waiting stack to remove monsters and recover Goo. Clear refunds the waiting stacks. Save repeat batches under Presets: one list for home, and one all your outposts share."),
    );
  };

  private request = async (action: PracticeAction): Promise<PracticeView> => {
    if (this.busy || this.closed) throw new Error("Please wait for the previous order.");
    this.pending = true;
    this.buildingWindow?.onChange({ reason: YardChangeReason.PENDING, completed: [], predicted: [] });
    try {
      return await this.options.order(action);
    } finally {
      this.pending = false;
      this.buildingWindow?.onChange({ reason: YardChangeReason.PENDING, completed: [], predicted: [] });
    }
  };

  private async run(action: PracticeAction, popup?: Popup): Promise<boolean> {
    if (this.pending || this.closed) return false;
    this.pending = true;
    if (popup) popup.element.querySelector<HTMLElement>(".panel__body")!.inert = true;
    try {
      await this.options.command(action);
      popup?.close();
      return true;
    } catch (error) {
      const words = refusalWords(error);
      if (!this.closed) {
        if (popup) {
          const body = popup.element.querySelector<HTMLElement>(".panel__body")!;
          body.querySelector(".kit-picker__status")?.remove();
          const notice = el("p", "kit-picker__status kit-picker__status--error", words);
          notice.setAttribute("role", "alert");
          body.append(notice);
        }
        this.options.notices.show("dominion-building", words, { level: "error", timeoutMs: 5600 });
      }
      return false;
    } finally {
      this.pending = false;
      this.buildingWindow?.onChange({ reason: YardChangeReason.PENDING, completed: [], predicted: [] });
      if (popup) popup.element.querySelector<HTMLElement>(".panel__body")!.inert = false;
    }
  }

  /** Why one more of `type` can't be built on the latest snapshot, in the normal game's words. */
  private refusal(type: number): string | null {
    const offer = buildOffer(type, this.buildStore());
    if (!offer) return "That cannot be built here.";
    return offer.gate && gateMessage(offer.gate);
  }

  /** As the main yard's own `startPlacement` (`YardScene.ts`): a wall or trap stays in hand, and walls can be drawn in a line. */
  private startPlacement(tile: PracticeYard, type: number, cost: ReturnType<typeof buildCosts>): void {
    const { camera, context, renderer, yard } = this.options;
    const repeat = buildsAtOnce(type, "outpost");
    const lineable = repeat && WALL_TYPES.includes(type);
    const lineOn = lineable && readLineModePreference();
    const bar = new PlacementBar({
      ...(lineable && {
        line: {
          on: lineOn,
          onToggle: (on: boolean) => {
            writeLineModePreference(on);
            bar.setMessage(null);
            placement.setLineMode(on);
          },
          onConfirm: () => void placement.confirmLine(),
          onClear: () => placement.clearLine(),
          onUndo: () => placement.undoAnchor(),
        },
      }),
      type, kind: "outpost", cost, time: "At once", instant: false, instantPrice: 0,
      onCancel: () => this.endPlacement(),
      onBuildHere: () => this.placement?.dropHere(),
    }).mount(context.overlay.content);
    this.bar = bar;
    const send = async (action: PracticeAction, said: (view: PracticeView) => void): Promise<DropOutcome> => {
      this.placing++;
      try {
        const view = await this.options.order(action, () => this.refusal(type));
        if (this.placement === placement) said(view);
        return "placed";
      } catch (error) {
        const words = refusalWords(error);
        if (this.placement === placement) bar.setMessage(words, "bad");
        else if (!this.closed) this.options.notices.show("dominion-building", words, { level: "error", timeoutMs: 5600 });
        return "refused";
      } finally {
        this.placing--;
      }
    };
    const placement = new BuildPlacement({
      type, yard, camera, canvas: context.canvas, layer: renderer.root,
      worldToYard: (x, y) => renderer.worldToYard(x, y),
      repeat,
      onCancel: () => this.endPlacement(),
      onDone: () => this.endPlacement(),
      onSpot: spot => bar.setSpot(spot?.problem ? spotSentence(spot, id => placement.grid.nameOf(id)) : null),
      onDrop: async (x, y) => {
        if (!repeat) bar.setBuilding(true);
        const outcome = await send({ kind: "build", cell: tile.id, type, x, y }, () => { if (repeat) bar.setBuiltAgain(); });
        if (!repeat && this.bar === bar) bar.setBuilding(false);
        return outcome;
      },
      ...(lineable && {
        line: {
          on: lineOn,
          budget: () => lineBudgetOf(buildOffer(type, this.buildStore()), this.options.state.resources),
          unitCost: cost,
          onPlan: (plan, stage) => bar.setLine(plan, stage),
          onBuild: cells => send({ kind: "walls", cell: tile.id, type, cells: cells.map(({ x, y }) => ({ x, y })) },
            view => bar.setMessage(view.message, "good")),
        },
      }),
    });
    this.placement = placement;
    const centre = camera.screenToWorld({ x: context.width / 2, y: context.height / 2 });
    const at = renderer.worldToYard(centre.x, centre.y);
    const spot = placement.grid.spotAt(type, at.x, at.y);
    placement.moveTo(spot.x, spot.y);
    renderer.setHovered(null);
    renderer.setRangeHover(null);
  }

  private endPlacement(): void {
    this.placement?.destroy();
    this.placement = null;
    this.bar?.destroy();
    this.bar = null;
    this.options.context.overlay.content.classList.remove(PLACING_LAYER_CLASS);
  }
}
