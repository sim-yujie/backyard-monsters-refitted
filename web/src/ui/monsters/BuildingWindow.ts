import { guideBus, GuideScreen } from "@/game/guide/guideBus";
import { tutTarget, TutTarget } from "@/game/guide/targets";
import { YardChangeReason, type YardChange, type YardUiBinding } from "@/game/yard/YardStore";
import type { Yard, YardBuilding } from "@/game/yard/yardModel";
import { centreWindow, clearSide, sideRoom, standAtSide, type CentreWindow, type SideRoom } from "@/ui/centreWindow";
import { buildPicture } from "@/game/yard/buildButtonArt";
import { gameIcon } from "@/ui/gameIcon";
import { isSpurtzCannonType } from "@/game/yard/spurtzReward";
import { Panel } from "@/ui/Panel";
import {
  MonsterBuilding,
  MonstersTabId,
  type MonstersFocus,
  type MonstersTab,
  type MonstersTabDefinition,
} from "./monstersTab";
import { jobFor } from "./tabs";

/**
 * A monster building's own window (owner, 15 Dec 2026: "go back to how flash
 * did it"). Clicking a monster building opens ONE window with two tabs: the
 * building's job first (`tabs.ts`: Unlock, Hatch, Housing, Juice, Bunker,
 * Train, Lab, Champion, Freeze), then Upgrade, which holds the yard's own
 * building panel (`BuildingPanel`) unchanged. The scene keeps driving that
 * panel as before (show, tick, its redraws); this window only hosts its
 * element in the Upgrade tab. It replaced the HUD's Monsters button and its
 * six-tab Monsters screen.
 *
 * The frame fits its tab (the owner's look B, desk mon-panels1): the job tab
 * at its own width (the Hatch tab its 1160px), Upgrade shrunk to the
 * building card (`monster-window.css`). A phone shows it as a full-screen sheet.
 *
 * On a computer and an iPad the card alone (Upgrade, or a building with no
 * job) stands at the right, and the yard slides over when the building it is
 * about would be under it (owner, 31 Dec 2026); the jobs open
 * in the middle (owner, 22 Dec 2026, `centreWindow.ts` `standAtSide`).
 *
 * The window stays its building's: on a Hatchery's Hatch tab the player can
 * pick another hatchery to fill, but the title and the Upgrade tab stay on
 * the hatchery that was clicked (owner, desk mon-panels1 "follow=clicked").
 *
 * Every other building opens in it too (owner, 17 Dec 2026: "every building
 * opens as the same centred fitted card as the Hatchery's Upgrade tab"), with
 * no job: no tabs, only the card, the frame fitted to it (`data-plain`,
 * monster-window.css). So does a monster building still on its first build,
 * and every building of someone else's yard (no binding).
 */

/** The job tabs dressed in the painted kit (kit.css): batch 1, then the rest in batch 7 (owner, 18 Dec 2026). */
const KIT_JOBS: ReadonlySet<MonstersTabId> = new Set([
  MonstersTabId.HATCH,
  MonstersTabId.HOUSING,
  MonstersTabId.UNLOCK,
  MonstersTabId.CHAMPION,
  MonstersTabId.FREEZE,
  MonstersTabId.TRAIN,
  MonstersTabId.LAB,
  MonstersTabId.JUICE,
  MonstersTabId.BUNKER,
]);

/**
 * Each batch-7 window's own root class (one per window, so a background
 * variant can be given to it later through --kit-bg; notes/active/window-style.md).
 */
const WIN_CLASS: Readonly<Partial<Record<MonstersTabId, string>>> = {
  [MonstersTabId.CHAMPION]: "win-champion",
  [MonstersTabId.FREEZE]: "win-chamber",
  [MonstersTabId.TRAIN]: "win-academy",
  [MonstersTabId.LAB]: "win-lab",
  [MonstersTabId.JUICE]: "win-juicer",
  [MonstersTabId.BUNKER]: "win-bunker",
};

/** Buildings named with their number when the yard has more than one ("Hatchery 2", "Housing 3"). */
const NUMBERED: ReadonlySet<number> = new Set([MonsterBuilding.HATCHERY, MonsterBuilding.HOUSING, MonsterBuilding.HOUSING_BUNKER]);

/** Which of the two tabs is showing. */
export type BuildingWindowTab = "job" | "upgrade";

/** The building's job tab, when it has a window (a monster building on the own yard), else null. */
export const jobTabFor = (binding: YardUiBinding, type: number): MonstersTabDefinition | null =>
  jobFor(binding.store.kind, type);

/** The tutorial's screen id for each job (issue #227, `guideBus.ts`). */
const JOB_SCREEN: Readonly<Record<MonstersTabId, GuideScreen>> = {
  [MonstersTabId.UNLOCK]: GuideScreen.MONSTERS_UNLOCK,
  [MonstersTabId.HATCH]: GuideScreen.MONSTERS_HATCH,
  [MonstersTabId.HOUSING]: GuideScreen.MONSTERS_HOUSING,
  [MonstersTabId.JUICE]: GuideScreen.MONSTERS_JUICE,
  [MonstersTabId.BUNKER]: GuideScreen.MONSTERS_BUNKER,
  [MonstersTabId.TRAIN]: GuideScreen.MONSTERS_TRAIN,
  [MonstersTabId.LAB]: GuideScreen.MONSTERS_LAB,
  [MonstersTabId.CHAMPION]: GuideScreen.CHAMPION,
  [MonstersTabId.FREEZE]: GuideScreen.MONSTERS_FREEZE,
};

export interface BuildingWindowOptions {
  /** The own yard's; null on someone else's yard, where no building has a job. */
  readonly binding: YardUiBinding | null;
  /** Own-yard names and levels when the caller supplies its own building actions. */
  readonly inspectionYard?: Yard;
  /** A self-contained job for a yard using another save and command transport. */
  readonly inspectionJob?: () => MonstersTab;
  readonly onHelp?: () => void;
  /** After the player (or another window) closes it: the scene drops the selection. */
  readonly onClose: () => void;
  /**
   * A job tab asks for another job (the Locker's "Hatch", Housing's "Juice
   * some"): the scene opens the window of the building that does it.
   */
  readonly openJob: (id: MonstersTabId, focus?: MonstersFocus) => void;
  /** Where a building stands on the page now, left to right in px; null off the screen. */
  readonly spotOf?: (building: YardBuilding) => { readonly left: number; readonly right: number } | null;
  /** The card stands at the right: slide the yard so its building stays in sight. */
  readonly makeRoom?: (room: SideRoom) => void;
}

export class BuildingWindow {
  readonly element: HTMLElement;
  /** Where the scene mounts its `BuildingPanel` (the Upgrade tab). */
  readonly upgradeSlot: HTMLElement;

  private readonly binding: YardUiBinding | null;
  private readonly inspectionJob: BuildingWindowOptions["inspectionJob"];
  private readonly inspectionYard: Yard | undefined;
  private readonly onClose: () => void;
  private readonly openJob: BuildingWindowOptions["openJob"];
  private readonly spotOf: BuildingWindowOptions["spotOf"];
  private readonly makeRoom: BuildingWindowOptions["makeRoom"];
  private readonly panel: Panel;
  private readonly centre: CentreWindow;
  private readonly jobButton: HTMLButtonElement;
  private readonly jobLabel: HTMLElement;
  private readonly jobPic: HTMLImageElement;
  private readonly upgradeButton: HTMLButtonElement;
  private readonly closeButton: HTMLButtonElement;
  private readonly jobSlot: HTMLElement;
  private readonly strip: HTMLElement;
  private readonly created = new Map<MonstersTabId, MonstersTab>();
  private readonly unsubscribe: () => void;

  private job: MonstersTabDefinition | null = null;
  /** Opened with no job (any building but a working monster building): the card alone. */
  private plain = false;
  private visible: MonstersTab | null = null;
  /** The building the window belongs to: the one clicked. */
  private building: YardBuilding | null = null;
  private tab: BuildingWindowTab = "job";
  /** The building whose card is showing, for the side it stands at. */
  private cardOf: number | null = null;
  private opened = false;
  private destroyed = false;

  constructor(options: BuildingWindowOptions) {
    this.binding = options.binding;
    this.inspectionYard = options.inspectionYard;
    this.inspectionJob = options.inspectionJob;
    this.onClose = options.onClose;
    this.openJob = options.openJob;
    this.spotOf = options.spotOf;
    this.makeRoom = options.makeRoom;
    this.panel = new Panel({ title: "", className: "monsters-screen building-window", closable: false });
    this.element = this.panel.element;
    this.element.hidden = true;
    this.element.setAttribute("role", "region");
    this.centre = centreWindow(this.element, () => this.close());
    this.element.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && !event.defaultPrevented) {
        event.stopPropagation();
        this.close();
      }
    });

    const strip = (this.strip = document.createElement("div"));
    strip.className = "tabs tab-row monsters-tabs building-window__tabs";
    strip.setAttribute("role", "tablist");
    // The job tab carries the building's own build-menu picture; Upgrade the painted level-up arrow.
    this.jobPic = document.createElement("img");
    this.jobPic.className = "building-window__tab-pic";
    this.jobPic.alt = "";
    this.jobPic.draggable = false;
    this.jobLabel = document.createElement("span");
    this.jobLabel.className = "building-window__tab-word";
    this.jobButton = this.tabButton("job", this.jobPic, this.jobLabel);
    const upPic = gameIcon("levelup", { size: 32, decorative: true, className: "building-window__tab-pic" });
    const upWord = document.createElement("span");
    upWord.className = "building-window__tab-word";
    upWord.textContent = "Upgrade";
    this.upgradeButton = this.tabButton("upgrade", upPic, upWord);
    tutTarget(this.upgradeButton, `${TutTarget.MONSTERS_TAB}upgrade`);
    strip.append(this.jobButton, this.upgradeButton);
    strip.addEventListener("keydown", (event) => {
      if ((event.key !== "ArrowLeft" && event.key !== "ArrowRight") || this.plain) return;
      event.preventDefault();
      const next = this.tab === "job" ? "upgrade" : "job";
      this.show(next);
      (next === "job" ? this.jobButton : this.upgradeButton).focus();
    });

    this.closeButton = document.createElement("button");
    this.closeButton.type = "button";
    this.closeButton.className = "btn btn--ghost btn--icon monsters-screen__close";
    this.closeButton.setAttribute("aria-label", "Close");
    this.closeButton.textContent = "×";
    this.closeButton.addEventListener("click", () => this.close());
    this.panel.titlebar.append(strip, this.closeButton);
    if (options.onHelp) {
      const help = document.createElement("button");
      help.type = "button";
      help.className = "btn btn--ghost btn--icon guide-help";
      help.textContent = "?";
      help.setAttribute("aria-label", "Hatchery Help");
      help.addEventListener("click", options.onHelp);
      this.closeButton.before(help);
    }

    this.jobSlot = document.createElement("div");
    this.jobSlot.className = "monsters-body building-window__job";
    this.jobSlot.setAttribute("role", "tabpanel");
    this.upgradeSlot = document.createElement("div");
    this.upgradeSlot.className = "building-window__upgrade";
    this.upgradeSlot.setAttribute("role", "tabpanel");
    this.panel.setContent(this.jobSlot, this.upgradeSlot);
    this.unsubscribe = this.binding?.store.subscribe((change) => this.onChange(change)) ?? (() => undefined);
  }

  get isOpen(): boolean {
    return this.opened;
  }

  get activeTab(): BuildingWindowTab {
    return this.tab;
  }

  /** The building the window belongs to while open. */
  get buildingId(): number | null {
    return this.opened ? (this.building?.id ?? null) : null;
  }

  /** The job showing (or last shown); null on a building with none. */
  get jobId(): MonstersTabId | null {
    return this.plain ? null : (this.job?.id ?? null);
  }

  mount(container: HTMLElement): this {
    container.append(this.element);
    return this;
  }

  /**
   * Opens on `building` with `job` as its first tab (or on `tab` when given),
   * the job told `focus`. With no job (`null`) it is the building's card alone.
   */
  open(
    building: YardBuilding,
    job: MonstersTabDefinition | null,
    focus: MonstersFocus = {},
    tab: BuildingWindowTab = "job",
  ): void {
    if (this.destroyed) return;
    const wasOpen = this.opened;
    const wasPlain = this.plain;
    this.building = building;
    this.plain = job === null;
    this.strip.hidden = this.plain;
    this.element.toggleAttribute("data-plain", this.plain);
    // The painted parts kit (kit.css, owner 17 Dec 2026): the Hatchery's
    // window, and every building card with no job, which shares the
    // Hatchery's Upgrade card (the layout pilot, desk win-layout1); then, in
    // the roll-out's first batch (desk hatch-layout1), the Housing's and the
    // Locker's; batch 7 the rest (Cage, Chamber, Academy, Lab, Juicer, Bunker).
    this.element.classList.toggle("kit", job === null || KIT_JOBS.has(job.id));
    for (const [id, name] of Object.entries(WIN_CLASS)) this.element.classList.toggle(name, job?.id === id);
    if (job) {
      if (this.job?.id !== job.id || wasPlain) this.hideVisible();
      this.job = job;
      this.jobLabel.textContent = job.label;
      const kind = this.binding?.store.kind ?? this.inspectionYard?.kind;
      if (kind) {
        // Classic's picture is Flash's button, on white: a small rounded card on the steel tab, not scaled up.
        const picture = buildPicture(building.type, kind);
        this.jobPic.src = picture.url;
        this.jobPic.classList.toggle("building-window__tab-pic--flash", !picture.modern);
      }
      tutTarget(this.jobButton, `${TutTarget.MONSTERS_TAB}${job.id}`);
      this.element.dataset["job"] = job.id;
    } else {
      this.hideVisible();
      delete this.element.dataset["job"];
    }
    this.setTitle(building);
    this.opened = true;
    this.element.hidden = false;
    this.show(this.plain ? "upgrade" : tab, { buildingId: building.id, ...focus }, !wasOpen || this.plain !== wasPlain);
  }

  /**
   * The clicked building changed under the window (a level gained, a new
   * yard drawn): its title follows. Another building is ignored: the window
   * stays the clicked one's (follow=clicked).
   */
  refresh(building: YardBuilding): void {
    if (!this.opened || building.id !== this.building?.id) return;
    this.building = building;
    this.setTitle(building);
    this.markOwner();
  }

  show(tab: BuildingWindowTab, focus: MonstersFocus = {}, first = false): void {
    if (!this.opened) return;
    // A building with no job has only its card.
    if (this.plain) tab = "upgrade";
    const job = this.plain ? null : this.job;
    if (!job && tab === "job") return;
    const switched = first || this.tab !== tab;
    this.tab = tab;
    // The frame's width and height follow the tab (monster-window.css); set
    // before the middle window measures itself.
    this.element.dataset["tab"] = tab === "job" && job ? job.id : "upgrade";
    this.jobButton.setAttribute("aria-selected", String(tab === "job"));
    this.upgradeButton.setAttribute("aria-selected", String(tab === "upgrade"));
    this.jobButton.tabIndex = tab === "job" ? 0 : -1;
    this.upgradeButton.tabIndex = tab === "upgrade" ? 0 : -1;
    this.jobSlot.hidden = tab !== "job";
    this.upgradeSlot.hidden = tab !== "upgrade";
    if (tab === "job") clearSide(this.element);
    else if (switched || this.cardOf !== this.building?.id) {
      // The small card stands at the right, its building in sight beside it (owner, 22 and 31 Dec 2026).
      standAtSide(this.element);
      const spot = this.building && this.spotOf?.(this.building);
      const room = spot ? sideRoom(this.element, spot) : null;
      if (room) this.makeRoom?.(room);
    }
    this.cardOf = tab === "upgrade" ? (this.building?.id ?? null) : null;
    if (switched) this.centre.opened();
    if (tab === "job" && job) {
      const binding = this.binding;
      let view = this.created.get(job.id);
      if (!view) {
        view = binding ? job.create({ binding, showTab: (id, next) => this.openJob(id, next) }) : this.inspectionJob?.();
        if (!view) return;
        this.created.set(job.id, view);
      }
      if (this.visible !== view) {
        this.hideVisible();
        this.jobSlot.replaceChildren(view.element);
      }
      this.visible = view;
      view.show(focus.buildingId === undefined && this.building ? { ...focus, buildingId: this.building.id } : focus);
      this.markOwner();
    } else {
      this.hideVisible();
    }
    if (first) (this.plain ? this.closeButton : tab === "job" ? this.jobButton : this.upgradeButton).focus({ preventScroll: true });
    // Account tutorial steps describe permanent-yard purchases and progression.
    if (switched && !this.inspectionJob) {
      const screen = tab === "job" && job ? JOB_SCREEN[job.id] : GuideScreen.BUILDING;
      guideBus.emit("screen", { id: screen, root: this.element, header: this.panel.titlebar });
    }
  }

  /** Hides it; `silent` when the scene itself is moving on (no `onClose`). */
  close(silent = false): void {
    if (!this.opened) return;
    this.opened = false;
    this.element.hidden = true;
    this.cardOf = null;
    this.centre.closed();
    this.hideVisible();
    if (!silent) this.onClose();
  }

  /** Once a second, from the scene. */
  tick(): void {
    if (!this.opened || this.tab !== "job") return;
    this.visible?.tick();
    this.markOwner();
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.unsubscribe();
    for (const view of this.created.values()) view.destroy();
    this.created.clear();
    this.element.remove();
  }

  private tabButton(tab: BuildingWindowTab, ...parts: HTMLElement[]): HTMLButtonElement {
    const button = document.createElement("button");
    button.type = "button";
    button.className = `tabs__tab monsters-tabs__tab building-window__tab building-window__tab--${tab}`;
    button.setAttribute("role", "tab");
    button.append(...parts);
    button.addEventListener("click", () => this.show(tab));
    return button;
  }

  /**
   * "Hatchery 2" when the yard has more than one: the number the Hatch tab
   * and the yard show (#268, oldest is 1), so the player knows which one
   * Upgrade spends on (astra round 1). A Housing (a Compound in the Inferno)
   * too: "Housing 2", the number on its block in the Housing tab's bar
   * (window layout rule 2, roll-out batch 1).
   */
  private nameOf(building: YardBuilding): string {
    const yard = this.binding?.store.yard ?? this.inspectionYard;
    if (!NUMBERED.has(building.type) || !yard) return building.name;
    const ids = yard.buildings
      .filter((one) => one.type === building.type)
      .map((one) => one.id)
      .sort((a, b) => a - b);
    return ids.length > 1 ? `${building.name} ${ids.indexOf(building.id) + 1}` : building.name;
  }

  /** Rings the window's own hatchery card in the Hatch tab and badges it with its number. */
  private markOwner(): void {
    const building = this.building;
    if (!building) return;
    const number = this.nameOf(building).match(/ (\d+)$/)?.[1] ?? "";
    for (const card of this.jobSlot.querySelectorAll<HTMLElement>("[data-hatchery]")) {
      const mine = card.dataset["hatchery"] === String(building.id) && card.classList.contains("hatch-now");
      card.classList.toggle("building-window__owner", mine);
      if (mine && number) card.dataset["bwNumber"] = `#${number}`;
      else delete card.dataset["bwNumber"];
    }
  }

  private setTitle(building: YardBuilding): void {
    const name = this.nameOf(building);
    // As the building's own card names it (BuildingPanel.show): no level on
    // someone else's yard, nor on a Spurtz Cannon, which has only its tier.
    const levelled = building.level > 0 && (this.binding !== null || this.inspectionYard !== undefined) &&
      !isSpurtzCannonType(building.type);
    this.panel.setTitle(building.used ? `${name} · Used` : levelled ? `${name} · Level ${building.level}` : name);
    this.closeButton.setAttribute("aria-label", `Close ${name}`);
  }

  onChange(change: YardChange): void {
    if (!this.opened || this.tab !== "job") return;
    if (change.reason !== YardChangeReason.PENDING && this.building && this.binding) {
      const now = this.binding.store.yard.buildings.find((one) => one.id === this.building?.id);
      if (now) this.setTitle(now);
    }
    this.visible?.update(change);
    this.markOwner();
  }

  private hideVisible(): void {
    this.visible?.hide?.();
    this.visible = null;
  }
}
