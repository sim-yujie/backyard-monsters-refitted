import { guideBus, GuideScreen } from "@/game/guide/guideBus";
import { tutTarget, TutTarget } from "@/game/guide/targets";
import { YardChangeReason, type YardChange, type YardUiBinding } from "@/game/yard/YardStore";
import type { YardBuilding } from "@/game/yard/yardModel";
import { centreWindow, type CentreWindow } from "@/ui/centreWindow";
import { buildPictureUrl } from "@/game/yard/buildButtonArt";
import { gameIcon } from "@/ui/gameIcon";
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
 * The window stays its building's: on a Hatchery's Hatch tab the player can
 * pick another hatchery to fill, but the title and the Upgrade tab stay on
 * the hatchery that was clicked (owner, desk mon-panels1 "follow=clicked").
 */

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
  readonly binding: YardUiBinding;
  /** After the player (or another window) closes it: the scene drops the selection. */
  readonly onClose: () => void;
  /**
   * A job tab asks for another job (the Locker's "Hatch", Housing's "Juice
   * some"): the scene opens the window of the building that does it.
   */
  readonly openJob: (id: MonstersTabId, focus?: MonstersFocus) => void;
}

export class BuildingWindow {
  readonly element: HTMLElement;
  /** Where the scene mounts its `BuildingPanel` (the Upgrade tab). */
  readonly upgradeSlot: HTMLElement;

  private readonly binding: YardUiBinding;
  private readonly onClose: () => void;
  private readonly openJob: BuildingWindowOptions["openJob"];
  private readonly panel: Panel;
  private readonly centre: CentreWindow;
  private readonly jobButton: HTMLButtonElement;
  private readonly jobLabel: HTMLElement;
  private readonly jobPic: HTMLImageElement;
  private readonly upgradeButton: HTMLButtonElement;
  private readonly closeButton: HTMLButtonElement;
  private readonly jobSlot: HTMLElement;
  private readonly created = new Map<MonstersTabId, MonstersTab>();
  private readonly unsubscribe: () => void;

  private job: MonstersTabDefinition | null = null;
  private visible: MonstersTab | null = null;
  /** The building the window belongs to: the one clicked. */
  private building: YardBuilding | null = null;
  private tab: BuildingWindowTab = "job";
  private opened = false;
  private destroyed = false;

  constructor(options: BuildingWindowOptions) {
    this.binding = options.binding;
    this.onClose = options.onClose;
    this.openJob = options.openJob;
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

    const strip = document.createElement("div");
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
      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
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

    this.jobSlot = document.createElement("div");
    this.jobSlot.className = "monsters-body building-window__job";
    this.jobSlot.setAttribute("role", "tabpanel");
    this.upgradeSlot = document.createElement("div");
    this.upgradeSlot.className = "building-window__upgrade";
    this.upgradeSlot.setAttribute("role", "tabpanel");
    this.panel.setContent(this.jobSlot, this.upgradeSlot);
    this.unsubscribe = this.binding.store.subscribe((change) => this.onChange(change));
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

  /** The job showing (or last shown). */
  get jobId(): MonstersTabId | null {
    return this.job?.id ?? null;
  }

  mount(container: HTMLElement): this {
    container.append(this.element);
    return this;
  }

  /** Opens on `building` with `job` as its first tab (or on `tab` when given), the job told `focus`. */
  open(building: YardBuilding, job: MonstersTabDefinition, focus: MonstersFocus = {}, tab: BuildingWindowTab = "job"): void {
    if (this.destroyed) return;
    const sameJob = this.job?.id === job.id;
    this.job = job;
    this.building = building;
    this.jobLabel.textContent = job.label;
    this.jobPic.src = buildPictureUrl(building.type, this.binding.store.kind);
    tutTarget(this.jobButton, `${TutTarget.MONSTERS_TAB}${job.id}`);
    this.element.dataset["job"] = job.id;
    this.setTitle(building);
    if (!sameJob) this.hideVisible();
    const wasOpen = this.opened;
    this.opened = true;
    this.element.hidden = false;
    this.show(tab, { buildingId: building.id, ...focus }, !wasOpen);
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
    const job = this.job;
    if (!job || !this.opened) return;
    const switched = first || this.tab !== tab;
    this.tab = tab;
    // The frame's width and height follow the tab (monster-window.css); set
    // before the middle window measures itself.
    this.element.dataset["tab"] = tab === "job" ? job.id : "upgrade";
    this.jobButton.setAttribute("aria-selected", String(tab === "job"));
    this.upgradeButton.setAttribute("aria-selected", String(tab === "upgrade"));
    this.jobButton.tabIndex = tab === "job" ? 0 : -1;
    this.upgradeButton.tabIndex = tab === "upgrade" ? 0 : -1;
    this.jobSlot.hidden = tab !== "job";
    this.upgradeSlot.hidden = tab !== "upgrade";
    if (switched) this.centre.opened();
    if (tab === "job") {
      let view = this.created.get(job.id);
      if (!view) {
        view = job.create({ binding: this.binding, showTab: (id, next) => this.openJob(id, next) });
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
    if (first) (tab === "job" ? this.jobButton : this.upgradeButton).focus({ preventScroll: true });
    if (switched) {
      const screen = tab === "job" ? JOB_SCREEN[job.id] : GuideScreen.BUILDING;
      guideBus.emit("screen", { id: screen, root: this.element, header: this.panel.titlebar });
    }
  }

  /** Hides it; `silent` when the scene itself is moving on (no `onClose`). */
  close(silent = false): void {
    if (!this.opened) return;
    this.opened = false;
    this.element.hidden = true;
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
   * Upgrade spends on (astra round 1).
   */
  private nameOf(building: YardBuilding): string {
    if (building.type !== MonsterBuilding.HATCHERY) return building.name;
    const ids = this.binding.store.yard.buildings
      .filter((one) => one.type === MonsterBuilding.HATCHERY)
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
    this.panel.setTitle(building.level > 0 ? `${name} · Level ${building.level}` : name);
    this.closeButton.setAttribute("aria-label", `Close ${name}`);
  }

  private onChange(change: YardChange): void {
    if (!this.opened || this.tab !== "job") return;
    if (change.reason !== YardChangeReason.PENDING && this.building) {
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
