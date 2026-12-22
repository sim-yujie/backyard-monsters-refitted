import type { PracticeAction, PracticeView, PracticeYard } from "@/api/dominionTypes";
import type { SceneContext } from "@/app/SceneManager";
import type { Camera } from "@/game/Camera";
import { YardChangeReason } from "@/game/yard/YardStore";
import { MonstersTabId, type MonstersFocus, type MonstersTab } from "@/ui/monsters/monstersTab";
import { jobFor, monstersTabsFor } from "@/ui/monsters/tabs";
import type { EventJobContext } from "./EventJob";
import { championJob } from "./ChampionJob";
import { Hatchery } from "./Hatchery";
import { housingJob, bunkerJob, juiceJob } from "./HousingJob";
import { researchJob } from "./ResearchJob";
import { buildPictureUrl } from "@/game/yard/buildButtonArt";
import { nameOf } from "@/game/yard/buildingCosts";
import { BuildPlacement } from "@/game/yard/BuildPlacement";
import { showKitPicture } from "@/game/yard/kitPictures";
import { YARD_PLANNER_TYPE } from "@/game/yard/planner/access";
import { STARTER_KIT_SUMMARIES } from "@/game/yard/starterKitData";
import type { YardRenderer } from "@/game/yard/YardRenderer";
import type { Yard, YardBuilding } from "@/game/yard/yardModel";
import { el } from "@/ui/dom";
import type { Notices } from "@/ui/maproom/Notices";
import { BuildingWindow } from "@/ui/monsters/BuildingWindow";
import { Popup } from "@/ui/Popup";
import { costAmounts } from "@/ui/resourceIcon";
import { PLACING_LAYER_CLASS, PlacementBar, spotSentence } from "@/ui/yard/BuildMenu";
import { BuildingPanel } from "@/ui/yard/BuildingPanel";
import { MAP_ROOM_TYPE } from "@/ui/yard/buildingActions";
import { KIT_WARNING, contentItems } from "@/ui/yard/StarterKitPicker";
import { BUILD_CATEGORIES, buildCosts, buildOffer, developmentOffer } from "./YardRules";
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
  layout: () => void;
  practice: boolean;
  repair: () => void;
  scout?: (cell: number) => void;
  map?: () => void;
}

const control = (label: string, run: () => void, disabled = false, primary = false): HTMLButtonElement => {
  const button = el("button", primary ? "btn btn--primary" : "btn", label);
  button.type = "button";
  button.disabled = disabled;
  button.addEventListener("click", run);
  return button;
};

const withDisabled = (button: HTMLButtonElement, reason: string | null) => {
  if (reason) {
    button.disabled = true;
    button.title = reason;
  }
  return button;
};

/** Building selection and construction for an event save rendered in the regular yard. */
export class BuildingMenu {
  private panel: BuildingPanel | null = null;
  private buildingWindow: BuildingWindow | null = null;
  private popup: Popup | null = null;
  private placement: BuildPlacement | null = null;
  private bar: PlacementBar | null = null;
  private pending = false;
  private closed = false;

  constructor(private readonly options: BuildingMenuOptions) {}

  get interacting(): boolean {
    return this.busy || this.popup !== null || (this.panel !== null && !this.tile?.mine);
  }

  tick(): void { this.buildingWindow?.tick(); }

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
    const target = job?.buildings.map(type => yard.buildings.find(b => b.type === type &&
      (focus.buildingId === undefined || focus.buildingId === b.id))).find(Boolean);
    if (target) this.select(target, focus);
    else this.options.notices.show("dominion-building", "This building is unavailable here.", { level: "info", timeoutMs: 3000 });
  };

  private createJob(id: MonstersTabId, building: YardBuilding): MonstersTab {
    const ctx: EventJobContext = {
      building, practice: this.options.practice, yard: () => this.options.yard, state: () => this.options.state,
      open: this.openJob, pending: () => this.busy,
      command: async action => { await this.run(action); },
    };
    switch (id) {
      case MonstersTabId.HATCH:
        return new Hatchery(ctx, {
          now: this.options.now,
          command: this.hatchCommand,
          ...(this.options.scout && { scout: this.options.scout }),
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

  private buildingActions(building: YardBuilding, tile: PracticeYard): HTMLElement[] {
    const { layout, repair, prep, state, map } = this.options;
    const actions: HTMLElement[] = [
      control(building.type === YARD_PLANNER_TYPE ? "Open Yard Planner" : "Move building", () => this.open(layout), !this.editable),
    ];
    if (building.type === MAP_ROOM_TYPE) {
      actions.push(withDisabled(control("Open Map", () => { if (map) this.open(map); }, !map),
        prep ? "The map opens with the event." : null));
    }
    if (tile.damage > 0) {
      actions.push(control("Start repairs", () => this.open(repair),
        prep || !this.editable || tile.repairAt > state.now));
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

  build(): void {
    const tile = this.tile;
    if (this.busy || this.closed || !this.canBuild || !tile) return;
    this.select(null);
    const popup = this.openPopup("Build", "kit win-build dominion-build-popup");
    const list = el("div", "dominion-build-popup__list");
    const { resources } = this.options.state;
    for (const category of BUILD_CATEGORIES) {
      const group = el("section", "dominion-build-popup__category");
      group.append(el("h3", "", category.label));
      const items = el("div", "dominion-build-popup__items");
      for (const type of category.types) {
        const offer = buildOffer(tile, resources, type);
        if (!offer) continue;
        const name = nameOf(type, "outpost");
        const choose = withDisabled(control("", () => {
          popup.close();
          this.startPlacement(tile, type, buildCosts(offer.step));
        }), offer.refusal);
        const picture = el("img", "");
        picture.alt = "";
        picture.loading = "lazy";
        picture.src = buildPictureUrl(type, "outpost");
        choose.append(picture, el("strong", "", name), costAmounts(buildCosts(offer.step)) ?? "Free");
        if (offer.refusal) choose.append(el("small", "", offer.refusal));
        items.append(choose);
      }
      group.append(items);
      list.append(group);
    }
    popup.setContent(list);
    popup.focusFirst();
  }

  kits(): void {
    const tile = this.tile;
    if (this.busy || this.closed || !this.canBuild || !tile) return;
    this.select(null);
    const { resources } = this.options.state;
    const popup = this.openPopup("Starter Kits", "kit kit-picker");
    const cards = el("div", "kit-picker__cards");
    for (const kit of STARTER_KIT_SUMMARIES) {
      const card = el("article", "starter-card");
      const img = el("img", "starter-card__picture");
      img.alt = "";
      showKitPicture(img, kit);
      const contents = el("ul", "starter-card__contents");
      for (const item of contentItems(kit)) contents.append(el("li", "", item.line));
      const price = el("div", "starter-card__price");
      price.append(costAmounts(kit.resources) ?? "Free");
      const reason = tile.damage > 0 ? "Repair this outpost before replacing its kit."
        : (["r1", "r2", "r3"] as const).some(key => kit.resources[key] > resources[key])
          ? "You need more resources." : null;
      const buy = withDisabled(control(`Buy ${kit.name}`, () => {
        const confirm = control("Confirm purchase", () => void this.run({ kind: "kit", cell: tile.id, kit: kit.id }, popup), false, true);
        const back = control("Back", () => { popup.setContent(cards); popup.focusFirst(); });
        const details = el("div", "kit-picker__confirm");
        details.append(el("h3", "", kit.name), el("p", "", "This kit finishes immediately."),
          costAmounts(kit.resources) ?? "Free");
        if (Object.keys(tile.buildingdata).length > 1) details.append(el("p", "kit-picker__warning", KIT_WARNING));
        const actions = el("div", "kit-picker__actions");
        actions.append(back, confirm);
        details.append(actions);
        popup.setContent(details);
        popup.focusFirst();
      }, false, true), reason);
      const buttons = el("div", "starter-card__buttons");
      buttons.append(buy);
      card.append(img, el("h3", "starter-card__name", kit.name), contents, price, buttons);
      if (reason) card.append(el("p", "", reason));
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
      el("p", "", "All Dominion yards share the home Hatcheries, queue and Housing. Every monster uses Goo and hatches at ten times its usual speed."),
      el("p", "", "Select a monster, set a quantity and press Add. Hatcheries take the next monster in order. A completed monster waits when there is no room in Housing."),
      el("p", "", "Click a hatch or a waiting stack to remove monsters and recover Goo. Clear refunds the waiting stacks. Save repeat batches under Presets."),
    );
  };

  private hatchCommand = async (action: PracticeAction): Promise<PracticeView> => {
    if (this.busy || this.closed) throw new Error("Please wait for the previous order.");
    this.pending = true;
    this.buildingWindow?.onChange({ reason: YardChangeReason.PENDING, completed: [], predicted: [] });
    try {
      return await this.options.command(action);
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
      const words = error instanceof Error ? error.message : "The event server refused this action.";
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

  private startPlacement(tile: PracticeYard, type: number, cost: ReturnType<typeof buildCosts>): void {
    const { camera, context, renderer, yard } = this.options;
    const bar = new PlacementBar({
      type, kind: "outpost", cost, time: "At once", instant: false, instantPrice: 0,
      onCancel: () => this.endPlacement(),
      onBuildHere: () => this.placement?.dropHere(),
    }).mount(context.overlay.content);
    this.bar = bar;
    const placement = new BuildPlacement({
      type, yard, camera, canvas: context.canvas, layer: renderer.root,
      worldToYard: (x, y) => renderer.worldToYard(x, y),
      repeat: false,
      onCancel: () => this.endPlacement(),
      onDone: () => this.endPlacement(),
      onSpot: spot => bar.setSpot(spot?.problem ? spotSentence(spot, id => placement.grid.nameOf(id)) : null),
      onDrop: async (x, y) => {
        bar.setBuilding(true);
        const placed = await this.run({ kind: "build", cell: tile.id, type, x, y });
        if (this.bar === bar) bar.setBuilding(false);
        return placed ? "placed" : "refused";
      },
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
