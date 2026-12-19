import { YardChangeReason, type YardChange } from "@/game/yard/YardStore";
import "@/ui/styles/housing.css";
import { scrollFade } from "@/ui/scrollFade";
import { BunkerPanel } from "@/ui/yard/BunkerPanel";
import { housingSection } from "./housingParts";
import { MonsterBuilding, type MonstersFocus, type MonstersTab, type MonstersTabContext } from "./monstersTab";

/**
 * The Monster Bunker's Bunker tab (owner, 15 Dec 2026: the bunker has its own
 * window, as in Flash, and left the Housing tab): the clicked bunker's
 * controls (`BunkerPanel.ts`, §7.1), with a button per bunker to switch when
 * the yard has several.
 */
export class BunkerTab implements MonstersTab {
  readonly element: HTMLElement;

  private readonly context: MonstersTabContext;
  private readonly section: HTMLElement;
  /** One button per built bunker when there are several; empty for one. */
  private readonly pick: HTMLElement;
  private bunker: BunkerPanel | null = null;
  /** The bunker shown (by building id); the first one when unset or gone. */
  private choice: number | null = null;
  /** Stops the fade at the list's foot. */
  private readonly stopFade: () => void;

  constructor(context: MonstersTabContext) {
    this.context = context;
    this.element = document.createElement("div");
    this.element.className = "housing housing--bunker";
    const scroll = document.createElement("div");
    scroll.className = "housing__scroll";
    this.section = housingSection("housing-bunkers", "Monster Bunker");
    this.pick = document.createElement("div");
    // The bunker's own From housing / Buy switch look (bunker.css).
    this.pick.className = "bunker-switch housing-bunkers__pick";
    this.pick.setAttribute("role", "group");
    this.pick.setAttribute("aria-label", "Bunkers");
    this.section.append(this.pick);
    scroll.append(this.section);
    this.element.append(scroll);
    // On a screen too short for both plates the list ends on a fade, not a hard cut
    // under the window's rim (window sheet, 19 Dec 2026: "In the bunker" was cut).
    this.stopFade = scrollFade(scroll, this.section);
  }

  private get store() {
    return this.context.binding.store;
  }

  show(focus: MonstersFocus): void {
    const opener = focus.buildingId === undefined ? undefined : this.store.building(focus.buildingId);
    if (opener?.type === MonsterBuilding.BUNKER) this.choice = opener.id;
    this.render();
  }

  update(change: YardChange): void {
    if (change.reason !== YardChangeReason.PENDING) this.render();
    this.bunker?.syncPending();
  }

  tick(): void {
    this.bunker?.syncPending();
  }

  destroy(): void {
    this.stopFade();
    this.bunker?.destroy();
    this.bunker = null;
    this.element.remove();
  }

  private render(): void {
    const bunkers = this.store.yard.buildings
      .filter((building) => building.type === MonsterBuilding.BUNKER && building.level > 0)
      .sort((a, b) => a.id - b.id);
    const title = this.section.querySelector(".housing-section__title");
    if (title) title.textContent = bunkers.length > 1 ? "Monster Bunkers" : "Monster Bunker";
    const chosen = bunkers.find((building) => building.id === this.choice) ?? bunkers[0] ?? null;
    if (this.bunker && this.bunker.bunkerId !== chosen?.id) {
      this.bunker.destroy();
      this.bunker = null;
    }
    if (chosen && !this.bunker) {
      this.bunker = new BunkerPanel({ store: this.store, bunkerId: chosen.id });
      this.section.append(this.bunker.element);
    }
    this.bunker?.show();
    this.bunker?.syncPending();

    this.pick.hidden = bunkers.length < 2;
    this.pick.replaceChildren(
      ...(bunkers.length < 2
        ? []
        : bunkers.map((building, index) => {
            const button = document.createElement("button");
            button.type = "button";
            const on = building.id === chosen?.id;
            button.className = `bunker-switch__option${on ? " bunker-switch__option--on" : ""}`;
            button.textContent = `Bunker ${index + 1}`;
            button.setAttribute("aria-pressed", String(on));
            button.addEventListener("click", () => {
              if (this.choice === building.id && this.bunker?.bunkerId === building.id) return;
              this.choice = building.id;
              this.render();
              this.pick.querySelector<HTMLElement>('[aria-pressed="true"]')?.focus();
            });
            return button;
          })),
    );
  }
}
