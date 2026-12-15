import { guideBus, GuideScreen } from "@/game/guide/guideBus";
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
import { monstersTabsFor } from "./tabs";

/**
 * A monster building's own window (owner, 15 Dec 2026: "go back to how flash
 * did it"). Clicking the Monster Locker, a Hatchery or the HCC opens ONE
 * window with two tabs: the building's job (Unlock, Hatch) first, then
 * Upgrade, which holds the yard's own building panel (`BuildingPanel`)
 * unchanged. The scene keeps driving that panel as before (show, tick, its
 * redraws); this window only hosts its element in the Upgrade tab.
 *
 * PROTOTYPE (feat/monster-panels): `?mpanel=a|b|c` picks one of the looks the
 * owner chooses between; without it the game keeps today's Monsters window.
 * The look only changes the frame's size and the tab plates (monster-window.css).
 */

/** The looks on trial (see `monster-window.css`). */
export type BuildingWindowLook = "a" | "b" | "c";

/** Which of the two tabs is showing. */
export type BuildingWindowTab = "job" | "upgrade";

/** `?mpanel=a|b|c`, or null for today's flow. Read once per page. */
export const buildingWindowLook = (): BuildingWindowLook | null => {
  if (typeof location === "undefined") return null;
  const value = new URLSearchParams(location.search).get("mpanel");
  return value === "a" || value === "b" || value === "c" ? value : null;
};

/** The buildings the prototype gives a window: the Locker, the Hatcheries and the HCC. */
const JOB_FOR: Readonly<Record<number, MonstersTabId>> = {
  [MonsterBuilding.LOCKER]: MonstersTabId.UNLOCK,
  [MonsterBuilding.HATCHERY]: MonstersTabId.HATCH,
  [MonsterBuilding.HCC]: MonstersTabId.HATCH,
};

/** The building's job tab, when it gets a window of its own here. */
export const jobTabFor = (binding: YardUiBinding, type: number): MonstersTabDefinition | null => {
  const id = JOB_FOR[type];
  if (!id) return null;
  return monstersTabsFor(binding.store.kind).find((tab) => tab.id === id) ?? null;
};

const JOB_SCREEN: Partial<Record<MonstersTabId, GuideScreen>> = {
  [MonstersTabId.UNLOCK]: GuideScreen.MONSTERS_UNLOCK,
  [MonstersTabId.HATCH]: GuideScreen.MONSTERS_HATCH,
};

export interface BuildingWindowOptions {
  readonly binding: YardUiBinding;
  readonly look: BuildingWindowLook;
  /** After the player (or another window) closes it: the scene drops the selection. */
  readonly onClose: () => void;
}

export class BuildingWindow {
  readonly element: HTMLElement;
  /** Where the scene mounts its `BuildingPanel` (the Upgrade tab). */
  readonly upgradeSlot: HTMLElement;

  private readonly binding: YardUiBinding;
  private readonly onClose: () => void;
  private readonly panel: Panel;
  private readonly centre: CentreWindow;
  private readonly jobButton: HTMLButtonElement;
  private readonly jobLabel: HTMLElement;
  private readonly jobPic: HTMLImageElement;
  private readonly upgradeButton: HTMLButtonElement;
  private readonly jobSlot: HTMLElement;
  /** Look c's big picture of the building beside its card on Upgrade. */
  private readonly picture: HTMLImageElement;
  private readonly pictureName: HTMLElement;
  private readonly created = new Map<MonstersTabId, MonstersTab>();
  private readonly unsubscribe: () => void;

  private job: MonstersTabDefinition | null = null;
  private visible: MonstersTab | null = null;
  private building: YardBuilding | null = null;
  private tab: BuildingWindowTab = "job";
  private opened = false;
  private destroyed = false;

  constructor(options: BuildingWindowOptions) {
    this.binding = options.binding;
    this.onClose = options.onClose;
    this.panel = new Panel({ title: "", className: "monsters-screen building-window", closable: false });
    this.element = this.panel.element;
    this.element.dataset["look"] = options.look;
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
    strip.append(this.jobButton, this.upgradeButton);
    strip.addEventListener("keydown", (event) => {
      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
      event.preventDefault();
      const next = this.tab === "job" ? "upgrade" : "job";
      this.show(next);
      (next === "job" ? this.jobButton : this.upgradeButton).focus();
    });

    const close = document.createElement("button");
    close.type = "button";
    close.className = "btn btn--ghost btn--icon monsters-screen__close";
    close.setAttribute("aria-label", "Close building window");
    close.textContent = "×";
    close.addEventListener("click", () => this.close());
    this.panel.titlebar.append(strip, close);

    this.jobSlot = document.createElement("div");
    this.jobSlot.className = "monsters-body building-window__job";
    this.jobSlot.setAttribute("role", "tabpanel");
    this.upgradeSlot = document.createElement("div");
    this.upgradeSlot.className = "building-window__upgrade";
    this.upgradeSlot.setAttribute("role", "tabpanel");
    const figure = document.createElement("figure");
    figure.className = "building-window__picture";
    this.picture = document.createElement("img");
    this.picture.alt = "";
    this.picture.draggable = false;
    this.pictureName = document.createElement("figcaption");
    this.pictureName.className = "building-window__picture-name";
    figure.append(this.picture, this.pictureName);
    this.upgradeSlot.append(figure);
    this.panel.setContent(this.jobSlot, this.upgradeSlot);
    this.unsubscribe = this.binding.store.subscribe((change) => this.onChange(change));
  }

  get isOpen(): boolean {
    return this.opened;
  }

  get activeTab(): BuildingWindowTab {
    return this.tab;
  }

  mount(container: HTMLElement): this {
    container.append(this.element);
    return this;
  }

  /** Opens on `building` with `job` as its first tab (or `tab` when given). */
  open(building: YardBuilding, job: MonstersTabDefinition, tab: BuildingWindowTab = "job"): void {
    if (this.destroyed) return;
    const sameJob = this.job?.id === job.id;
    this.job = job;
    this.building = building;
    this.jobLabel.textContent = job.label;
    this.jobPic.src = buildPictureUrl(building.type, this.binding.store.kind);
    this.element.dataset["job"] = job.id;
    this.setTitle(building);
    if (!sameJob) this.hideVisible();
    const wasOpen = this.opened;
    this.opened = true;
    this.element.hidden = false;
    this.show(tab, { buildingId: building.id }, !wasOpen);
  }

  /** The building changed under the window (the Hatch tab picked another hatchery): its name follows. */
  follow(building: YardBuilding): void {
    if (!this.opened) return;
    this.building = building;
    this.setTitle(building);
    this.markOwner();
  }

  show(tab: BuildingWindowTab, focus: MonstersFocus = {}, first = false): void {
    const job = this.job;
    if (!job || !this.opened) return;
    const switched = first || this.tab !== tab;
    // Looks a and c keep the frame's size on Upgrade: its height as the job tab left it.
    if (!first && this.tab === "job" && tab === "upgrade") {
      const box = this.element.getBoundingClientRect();
      this.element.style.setProperty("--bw-job-height", `${Math.round(box.height)}px`);
      this.element.style.setProperty("--bw-job-width", `${Math.round(box.width)}px`);
      // And its place: the tabs and the close button stay where they were (astra round 1).
      this.element.style.setProperty("--bw-job-top", `${Math.round(this.element.offsetTop)}px`);
    }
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
    if (first || switched) this.centre.opened();
    if (tab === "job") {
      let view = this.created.get(job.id);
      if (!view) {
        view = job.create({ binding: this.binding, showTab: () => undefined });
        this.created.set(job.id, view);
      }
      if (this.visible !== view) {
        this.hideVisible();
        this.jobSlot.replaceChildren(view.element);
      }
      this.visible = view;
      view.show(focus.buildingId === undefined && this.building ? { buildingId: this.building.id } : focus);
      this.markOwner();
    } else {
      this.hideVisible();
    }
    if (first) (tab === "job" ? this.jobButton : this.upgradeButton).focus({ preventScroll: true });
    if (switched) {
      const screen = tab === "job" ? JOB_SCREEN[job.id] : GuideScreen.BUILDING;
      if (screen) guideBus.emit("screen", { id: screen, root: this.element, header: this.panel.titlebar });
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

  /** Rings the owner's card in the Hatch tab and badges it with its number. */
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
    this.picture.src = buildPictureUrl(building.type, this.binding.store.kind);
    this.pictureName.textContent = name;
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
