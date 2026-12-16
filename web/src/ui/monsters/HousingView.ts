import {
  expansionEndsAt,
  housingBuildings,
  housingSummary,
  type HousedRow,
  type HousingBuildingRow,
} from "@/game/monsters/housing";
import { housingBlocks, livingHere, sharedRoom } from "@/game/monsters/housingPanel";
import { monsterRealmOf, monsterWords, type MonsterWords } from "@/game/monsters/realm";
import type { YardUiBinding } from "@/game/yard/YardStore";
import { formatAmount, formatCountdown } from "@/ui/format";
import { icon } from "@/ui/icons";
import "@/ui/styles/housing.css";
import { monsterPicture } from "./LockerTab";
import { MonstersTabId } from "./monstersTab";

/**
 * What lives in the yard's Housing, drawn as the approved Housing panel
 * (#170, mock-up R-Housing): the space as one big figure over a bar split
 * into one block per Housing, and the army as pictures with counts, biggest
 * space first, ending in a "Hatch more" tile. No card for monsters waiting
 * for room (owner, 16 Dec 2026: no such signal anywhere, as in Flash).
 *
 * Shared by the Housing building's panel (`BuildingPanel`), where the clicked
 * Housing's block is ringed "This one", and the Housing window's Housing tab
 * (`HousingTab`), which has the expansion in a section of its own below it.
 *
 * A block is the way to that Housing in the yard; a picture opens its
 * monster's card on the Unlock tab (the first tab on an outpost, which has
 * none).
 *
 * On the Inferno yard every Housing is a Compound and the expansion is the Compound Expansion (`EXHI`, Inferno WP 2.4).
 */

export interface HousingViewOptions {
  readonly binding: YardUiBinding;
  /** "Hatch more", and the empty army's way to hatch. */
  readonly onHatch: () => void;
  /**
   * True: Housing Expansion's time left shows under the bar while one runs.
   * The Housing tab leaves it out: it has an expansion section of its own.
   */
  readonly showExpansion?: boolean;
}

/** "10 free", "1,950 over". */
export const freeText = (used: number, total: number): string =>
  used <= total ? `${formatAmount(total - used)} free` : `${formatAmount(used - total)} over`;

/** "51 monsters · 7 kinds". */
export const armyCount = (rows: readonly HousedRow[]): string => {
  const monsters = rows.reduce((sum, row) => sum + row.count, 0);
  return (
    `${formatAmount(monsters)} ${monsters === 1 ? "monster" : "monsters"} · ` +
    `${rows.length} ${rows.length === 1 ? "kind" : "kinds"}`
  );
};

/** Why a Housing houses nothing, or what it houses at mid-upgrade; null when there is nothing to say. */
export const housingNote = (row: HousingBuildingRow): string | null => {
  if (row.zero === "building") return "Still being built: houses nothing yet.";
  if (row.zero === "damaged") return "Too damaged to house monsters: repair it.";
  if (row.upgrading) return `Upgrading: houses at level ${row.level} until it finishes.`;
  return null;
};

export class HousingView {
  readonly element: HTMLElement;

  private readonly options: HousingViewOptions;
  private readonly space: HTMLElement;
  private readonly living: HTMLElement;
  /** The Housing the panel is for, ringed "This one"; null in the Monsters screen. */
  private focus: number | null = null;
  /** The running expansion's end as last drawn, so its expiry redraws. */
  private drawnExpansion: number | null = null;
  private expansionClock: HTMLElement | null = null;

  constructor(options: HousingViewOptions) {
    this.options = options;
    this.element = document.createElement("div");
    this.element.className = "housing-view";
    this.space = document.createElement("div");
    this.space.className = "housing-space";
    this.living = document.createElement("section");
    this.living.className = "housing-living";
    this.living.setAttribute("aria-label", "Living here");
    this.element.append(this.space, this.living);
  }

  private get store() {
    return this.options.binding.store;
  }

  /** The words for this yard's buildings: "Housing", or "Compound" in the Inferno. */
  private get words(): MonsterWords {
    return monsterWords(monsterRealmOf(this.store.kind));
  }

  /** The Housing to ring as "This one", or null for none. */
  setFocus(id: number | null): void {
    this.focus = id;
  }

  render(): void {
    const save = this.store.save;
    const now = this.store.now();
    const summary = housingSummary(save, now);
    this.drawnExpansion = expansionEndsAt(save, now);
    this.renderSpace(housingBuildings(save, now), summary.used, summary.total, now);
    this.renderLiving(livingHere(save));
  }

  /** Once a second: the expansion's clock, and a redraw when it runs out. */
  tick(): void {
    const now = this.store.now();
    const ends = expansionEndsAt(this.store.save, now);
    if (ends !== this.drawnExpansion) {
      this.render();
      return;
    }
    if (ends !== null && this.expansionClock) this.expansionClock.textContent = formatCountdown(ends - now);
  }

  destroy(): void {
    this.element.remove();
  }

  /* ── The space ──────────────────────────────────────────────────────── */

  private renderSpace(
    buildings: readonly HousingBuildingRow[],
    used: number,
    total: number,
    now: number,
  ): void {
    const tight = used >= total;
    this.space.classList.toggle("housing-space--tight", tight);

    const head = document.createElement("div");
    head.className = "housing-space__head";
    const figures = document.createElement("span");
    figures.className = "housing-space__figures";
    const value = document.createElement("span");
    value.className = "housing-space__used";
    value.textContent = formatAmount(used);
    const of = document.createElement("span");
    of.className = "housing-space__total";
    of.textContent = `/ ${formatAmount(total)} spaces`;
    figures.append(value, of);
    const free = document.createElement("span");
    free.className = "housing-space__free";
    free.classList.toggle("housing-space__free--tight", tight);
    free.textContent = freeText(used, total);
    head.append(figures, free);

    const name = this.words.housing;
    const bar = document.createElement("div");
    bar.className = "housing-space__bar";
    bar.setAttribute("role", "group");
    bar.setAttribute("aria-label", `${name} space: ${formatAmount(used)} of ${formatAmount(total)} used`);
    const blocks = housingBlocks(buildings, used);
    blocks.forEach((block, index) => {
      const row = buildings[index]!;
      const button = document.createElement("button");
      button.type = "button";
      button.className = "housing-space__block";
      button.dataset["building"] = String(block.id);
      button.style.flexGrow = String(Math.max(block.capacity, 1));
      const note = housingNote(row);
      button.classList.toggle("housing-space__block--zero", row.zero !== null);
      const mine = block.id === this.focus;
      if (mine) {
        button.classList.add("housing-space__block--this");
        button.setAttribute("aria-current", "true");
      }
      button.setAttribute(
        "aria-label",
        `${name} ${index + 1} of ${blocks.length}${mine ? ", this one" : ""}: ` +
          `${formatAmount(block.used)} of ${formatAmount(block.capacity)} spaces used` +
          (note ? `. ${note}` : ""),
      );
      button.title = note ? `${note} Show it in the yard.` : `Show this ${name} in the yard`;
      const fill = document.createElement("span");
      fill.className = "housing-space__fill";
      fill.style.width = `${+(block.fraction * 100).toFixed(1)}%`;
      button.append(fill);
      button.addEventListener("click", () => this.options.binding.scene.selectBuilding(block.id));
      bar.append(button);
    });

    const legend = document.createElement("div");
    legend.className = "housing-space__legend";
    const room = sharedRoom(buildings);
    const left = document.createElement("span");
    left.textContent =
      buildings.length === 0
        ? `No ${name} yet: build one to house monsters.`
        : room === null
          ? `Each block is one ${name}`
          : `Each block is one ${name}, ${formatAmount(room)} spaces`;
    legend.append(left);
    if (this.focus !== null && blocks.some((block) => block.id === this.focus)) {
      const key = document.createElement("span");
      key.className = "housing-space__key";
      const swatch = document.createElement("span");
      swatch.className = "housing-space__swatch";
      swatch.setAttribute("aria-hidden", "true");
      key.append(swatch, "This one");
      legend.append(key);
    }

    const parts: HTMLElement[] = [head, bar, legend];
    this.expansionClock = null;
    const ends = this.drawnExpansion;
    if (ends !== null && this.options.showExpansion) {
      const on = document.createElement("p");
      on.className = "housing-space__expansion";
      const clock = document.createElement("strong");
      clock.textContent = formatCountdown(ends - now);
      this.expansionClock = clock;
      on.append(`${this.words.expansion} on: every ${name} houses 25% more for `, clock, ".");
      parts.push(on);
    }
    this.space.replaceChildren(...parts);
  }

  /* ── Living here ────────────────────────────────────────────────────── */

  private renderLiving(rows: readonly HousedRow[]): void {
    const head = document.createElement("div");
    head.className = "housing-living__head";
    const title = document.createElement("h3");
    title.className = "housing-living__title";
    title.textContent = "Living here";
    const count = document.createElement("span");
    count.className = "housing-living__count";
    count.textContent = rows.length > 0 ? armyCount(rows) : "No monsters yet";
    head.append(title, count);

    const grid = document.createElement("div");
    grid.className = "housing-living__grid";
    for (const row of rows) grid.append(this.tile(row));

    const hatch = document.createElement("button");
    hatch.type = "button";
    hatch.className = "housing-living__hatch";
    hatch.setAttribute("aria-label", "Hatch more monsters");
    hatch.title = "Hatch more monsters";
    hatch.append(icon("plus", 22), "Hatch more");
    hatch.addEventListener("click", () => this.options.onHatch());
    grid.append(hatch);

    this.living.replaceChildren(head, grid);
  }

  private tile(row: HousedRow): HTMLButtonElement {
    const tile = document.createElement("button");
    tile.type = "button";
    tile.className = "housing-living__tile";
    tile.dataset["monster"] = row.monster.id;
    const label =
      `${row.monster.name}: ${formatAmount(row.count)} housed, ` +
      `${formatAmount(row.each)} ${row.each === 1 ? "space" : "spaces"} each, ${formatAmount(row.total)} in total`;
    tile.setAttribute("aria-label", label);
    tile.title = `${label}. Open its card.`;
    const count = document.createElement("span");
    count.className = "housing-living__badge";
    count.textContent = `×${formatAmount(row.count)}`;
    const name = document.createElement("span");
    name.className = "housing-living__name";
    name.textContent = row.monster.name;
    const space = document.createElement("span");
    space.className = "housing-living__space";
    space.textContent = `${formatAmount(row.total)} space`;
    tile.append(monsterPicture(row.monster, "small", "housing-living__picture"), count, name, space);
    tile.addEventListener("click", () =>
      this.options.binding.scene.openMonsters?.(MonstersTabId.UNLOCK, { monster: row.monster.id }),
    );
    return tile;
  }
}

