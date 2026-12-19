import { championActions, type ChampionActions } from "@/api/yardChampion";
import { YardChangeReason, type YardChange } from "@/game/yard/YardStore";
import "@/ui/styles/housing.css";
import { ChamberPanel } from "@/ui/yard/ChamberPanel";
import { ChampionPanel, frost } from "@/ui/yard/ChampionPanel";
import { frozenChampions } from "@/game/yard/championModel";
import { crystalsHeld } from "@/game/events/crystals";
import { CrystalAbilities, crystalIcon } from "./CrystalAbilities";
import {
  MonsterBuilding,
  MonstersTabId,
  type MonstersFocus,
  type MonstersTab,
  type MonstersTabContext,
} from "./monstersTab";

export type ChampionTabView = "cage" | "chamber" | "abilities";

/** Which views a window's tab offers (owner, 15 Dec 2026). */
export interface ChampionTabOptions {
  /**
   * The Champion Cage's Champion tab: `["cage", "abilities"]`; the Champion
   * Chamber's Freeze tab: `["chamber"]`. All three when left out.
   */
  readonly views?: readonly ChampionTabView[];
}

/**
 * The Champion tab (owner, 12 Nov 2026: "can the champion panel be migrated
 * to be with monsters? I think it intuitively makes more sense").
 *
 * Three views behind a switch, Cage | Chamber ❄N | Abilities (owner, 30 Nov
 * 2026): the Champion Cage's controls (`ChampionPanel`: raise, the
 * champion's picture, Rename, health and Heal, evolution, hunger and
 * feeding, Evolve, how it fights, Freeze, and Krallen while she is awake),
 * the Champion Chamber's row of champions (`ChamberPanel`: the caged one
 * with Freeze, the frozen ones with Thaw; N counts the frozen), and the
 * Monster Madness abilities. Each view is its own scroll, so the Chamber no
 * longer sits under the whole cage. The buildings' panels keep their card
 * and an Open button brings this tab forward, as the Hatchery's does for
 * Hatch; the Chamber's lands on the Chamber view, the Cage's on the Cage.
 *
 * A yard holds one cage and one chamber (`YARD_PROPS.as` quantities), so
 * there is one of each panel at most; a view whose building is missing has
 * no switch button.
 *
 * Since 15 Dec 2026 each building has its own window (owner: "Champion is via
 * the cage. Freeze is via the chamber"): the Cage's Champion tab offers Cage
 * and Abilities, the Chamber's Freeze tab the Chamber alone, with no switch.
 * The cage's "Chamber" link opens the Chamber's window.
 */
export class ChampionTab implements MonstersTab {
  readonly element: HTMLElement;

  private readonly context: MonstersTabContext;
  private readonly actions: ChampionActions | undefined;
  private readonly scroll: HTMLElement;
  private readonly cageSection: HTMLElement;
  private readonly chamberView: HTMLElement;
  private readonly chamberSection: HTMLElement;
  private champion: ChampionPanel | null = null;
  private chamber: ChamberPanel | null = null;
  /** The Monster Madness abilities, the tab's third view (crystals, 27 Nov 2026). */
  private readonly abilities: CrystalAbilities;
  private readonly abilitiesView: HTMLElement;
  /** The switch and, in the Chamber view, its head line beside it. */
  private readonly bar: HTMLElement;
  private readonly switchCage: HTMLButtonElement;
  private readonly switchChamber: HTMLButtonElement;
  private readonly switchAbilities: HTMLButtonElement;
  private readonly switchCount: HTMLElement;
  /** The Cage | Chamber | Abilities switch, hidden when the tab offers one view. */
  private readonly switchGroup: HTMLElement;
  private readonly chamberCount: HTMLElement;
  private readonly views: readonly ChampionTabView[];
  private view: ChampionTabView;

  constructor(context: MonstersTabContext, actions?: ChampionActions, options: ChampionTabOptions = {}) {
    this.context = context;
    this.actions = actions;
    this.views = options.views && options.views.length > 0 ? options.views : ["cage", "chamber", "abilities"];
    this.view = this.views[0] ?? "cage";

    this.element = document.createElement("div");
    this.element.className = "champion-tab";

    this.scroll = document.createElement("div");
    this.scroll.className = "champion-tab__scroll champion-tab__cage-view";
    this.cageSection = section("champion-tab__cage", "Champion Cage");
    this.scroll.append(this.cageSection);

    this.chamberView = document.createElement("div");
    this.chamberView.className = "champion-tab__scroll champion-tab__chamber-view";
    this.chamberSection = section("champion-tab__chamber", "Champion Chamber");
    this.chamberView.append(this.chamberSection);

    // Cage | Chamber | Abilities: the chamber and the crystals sit beside the cage, not in a 7th tab.
    const views = document.createElement("div");
    views.className = "champion-tab__views";
    this.switchGroup = views;
    views.setAttribute("role", "group");
    views.setAttribute("aria-label", "Champion view");
    this.switchCage = viewButton("Cage", "cage");
    this.switchChamber = viewButton("Chamber", "chamber");
    this.chamberCount = document.createElement("span");
    this.chamberCount.className = "champion-tab__view-count champion-tab__view-frozen";
    this.switchChamber.append(frost(), this.chamberCount);
    this.switchAbilities = viewButton("Abilities", "abilities");
    this.switchCount = document.createElement("span");
    this.switchCount.className = "champion-tab__view-count";
    this.switchAbilities.append(crystalIcon("champion-tab__view-crystal"), this.switchCount);
    this.switchCage.addEventListener("click", () => this.setView("cage"));
    this.switchChamber.addEventListener("click", () => this.setView("chamber"));
    this.switchAbilities.addEventListener("click", () => this.setView("abilities"));
    views.append(this.switchCage, this.switchChamber, this.switchAbilities);
    this.bar = document.createElement("div");
    this.bar.className = "champion-tab__bar";
    this.bar.append(views);

    this.abilities = new CrystalAbilities({
      read: () => this.store.save,
      actions: actions ?? championActions(this.store),
      popups: () => this.popups(),
    });
    this.abilitiesView = document.createElement("div");
    this.abilitiesView.className = "champion-tab__scroll champion-tab__abilities";
    this.abilitiesView.append(this.abilities.element);
    this.element.append(this.bar, this.scroll, this.chamberView, this.abilitiesView);
    this.syncView();
  }

  /** The Monsters screen's layer, where pop-ups go. */
  private popups(): HTMLElement {
    return (this.element.closest(".panel")?.parentElement as HTMLElement | null) ?? document.body;
  }

  private setView(view: ChampionTabView): void {
    if (!this.views.includes(view)) return;
    this.view = view;
    this.syncView();
    this.render();
  }

  /** The view shown: the one picked, unless its building is gone (then the cage, else the chamber). */
  private get shown(): ChampionTabView {
    const cage = this.views.includes("cage") && this.buildingOf(MonsterBuilding.CHAMPION_CAGE) !== null;
    const chamber = this.views.includes("chamber") && this.buildingOf(MonsterBuilding.CHAMPION_CHAMBER) !== null;
    if (this.view === "cage" && !cage && chamber) return "chamber";
    if (this.view === "chamber" && !chamber) return "cage";
    return this.view;
  }

  private syncView(): void {
    const shown = this.shown;
    this.scroll.hidden = shown !== "cage";
    this.chamberView.hidden = shown !== "chamber";
    this.abilitiesView.hidden = shown !== "abilities";
    this.switchCage.hidden = !this.views.includes("cage") || this.buildingOf(MonsterBuilding.CHAMPION_CAGE) === null;
    this.switchChamber.hidden =
      !this.views.includes("chamber") || this.buildingOf(MonsterBuilding.CHAMPION_CHAMBER) === null;
    this.switchAbilities.hidden = !this.views.includes("abilities");
    this.switchGroup.hidden =
      [this.switchCage, this.switchChamber, this.switchAbilities].filter((button) => !button.hidden).length < 2;
    this.switchCage.setAttribute("aria-pressed", String(shown === "cage"));
    this.switchChamber.setAttribute("aria-pressed", String(shown === "chamber"));
    this.switchAbilities.setAttribute("aria-pressed", String(shown === "abilities"));
    const crystals = crystalsHeld(this.store.save.rewards);
    this.switchCount.textContent = String(crystals);
    this.switchAbilities.setAttribute("aria-label", `Abilities, ${crystals} ${crystals === 1 ? "crystal" : "crystals"}`);
    const frozen = frozenChampions(this.store.save).length;
    this.chamberCount.textContent = String(frozen);
    this.switchChamber.setAttribute("aria-label", `Chamber, ${frozen} frozen`);
    // The Chamber's head line rides beside the switch: a phone on its side has no row to spare.
    const head = this.chamber?.head ?? null;
    if (head && shown === "chamber" && head.parentElement !== this.bar) this.bar.append(head);
    if (head && shown !== "chamber" && head.parentElement === this.bar) head.remove();
  }

  private get store() {
    return this.context.binding.store;
  }

  show(focus: MonstersFocus): void {
    if (focus.view && this.views.includes(focus.view)) {
      this.view = focus.view;
    } else if (focus.buildingId !== undefined) {
      // A building's Open button: the Chamber's opens its view, the Cage's the cage.
      const chamber = this.buildingOf(MonsterBuilding.CHAMPION_CHAMBER);
      const cage = this.buildingOf(MonsterBuilding.CHAMPION_CAGE);
      if (chamber && focus.buildingId === chamber.id && this.views.includes("chamber")) this.view = "chamber";
      else if (cage && focus.buildingId === cage.id && this.views.includes("cage")) this.view = "cage";
    }
    this.syncView();
    this.render();
    this.scroll.scrollTop = 0;
    this.chamberView.scrollTop = 0;
  }

  update(change: YardChange): void {
    if (change.reason === YardChangeReason.PENDING) {
      this.champion?.syncPending();
      this.chamber?.syncPending();
      return;
    }
    this.render();
  }

  tick(): void {
    this.champion?.tick();
    this.chamber?.tick();
  }

  destroy(): void {
    this.champion?.destroy();
    this.champion = null;
    this.chamber?.head.remove();
    this.chamber?.destroy();
    this.chamber = null;
    this.element.remove();
  }

  /* ── Drawing ────────────────────────────────────────────────────────── */

  private buildingOf(type: number) {
    return this.store.yard.buildings.find((building) => building.type === type) ?? null;
  }

  /** Makes or drops each panel as its building comes and goes, then redraws them. */
  private render(): void {
    const store = this.store;
    const actions = this.actions ? { actions: this.actions } : {};

    const cage = this.views.includes("cage") ? this.buildingOf(MonsterBuilding.CHAMPION_CAGE) : null;
    if (cage && !this.champion) {
      this.champion = new ChampionPanel({
        store,
        ...actions,
        // The Chamber is its own building's window when this tab has no Chamber view.
        openChamber: () =>
          this.views.includes("chamber") ? this.setView("chamber") : this.context.showTab(MonstersTabId.FREEZE),
      });
      this.cageSection.append(this.champion.element);
    } else if (!cage && this.champion) {
      this.champion.destroy();
      this.champion = null;
    }
    this.cageSection.hidden = !cage;

    const chamber = this.views.includes("chamber") ? this.buildingOf(MonsterBuilding.CHAMPION_CHAMBER) : null;
    if (chamber && !this.chamber) {
      this.chamber = new ChamberPanel({ store, ...actions, popups: () => this.popups() });
      this.chamberSection.append(this.chamber.element);
    } else if (!chamber && this.chamber) {
      this.chamber.head.remove();
      this.chamber.destroy();
      this.chamber = null;
    }
    this.chamberSection.hidden = !chamber;

    this.champion?.show();
    this.chamber?.show();
    this.syncView();
    if (this.shown === "abilities") this.abilities.render();
  }
}

const viewButton = (label: string, view: ChampionTabView): HTMLButtonElement => {
  const button = document.createElement("button");
  button.type = "button";
  button.className = `champion-tab__view champion-tab__view--${view}`;
  const words = document.createElement("span");
  words.textContent = label;
  button.append(words);
  return button;
};

const section = (className: string, title: string): HTMLElement => {
  const element = document.createElement("section");
  element.className = `housing-section champion-tab__section ${className}`;
  const heading = document.createElement("h3");
  heading.className = "housing-section__title";
  heading.id = `${className.replace(/_/g, "-")}-title`;
  heading.textContent = title;
  element.setAttribute("aria-labelledby", heading.id);
  element.append(heading);
  return element;
};
