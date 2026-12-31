import {
  expansionEndsAt,
  housingBuildings,
  housingSummary,
  type HousedRow,
  type HousingBuildingRow,
  type HousingSummary,
} from "@/game/monsters/housing";
import { housingBlocks, livingHere } from "@/game/monsters/housingPanel";
import { monsterRealmOf, monsterWords, type MonsterWords } from "@/game/monsters/realm";
import type { YardUiBinding } from "@/game/yard/YardStore";
import { formatAmount, formatCountdown } from "@/ui/format";
import { gameIcon } from "@/ui/gameIcon";
import { icon } from "@/ui/icons";
import "@/ui/styles/housing.css";
import { monsterPicture } from "./LockerTab";
import { MonstersTabId } from "./monstersTab";

/**
 * What lives in the yard's Housing, in the window layout (owner, desk
 * win-layout1, 17 Dec 2026; notes/decisions/window-layout.md): the space as
 * ONE housing bar, house and numbers over it ("2,040/2,160", as the Hatch
 * tab's housing bar says it), split into one numbered block per Housing;
 * then the army as the Hatch tab's monster cards, each with its count tag and
 * the space it takes, ending in a "Hatch" card. Only the numbers: no "free"
 * chip, no "Each block is..." legend, no "51 monsters · 7 kinds" line (rule
 * 9). The one hint, "Housing full", shows under the bar only while the army
 * fills the space. A Housing that houses nothing (being built, or too
 * damaged) is a dim block with the tools mark; its words are on hover. No
 * card for monsters waiting for room (owner, 16 Dec 2026, as in Flash).
 *
 * Shared by the Housing building's panel (`BuildingPanel`) and the Housing
 * window's Housing tab (`HousingTab`), which has the expansion in a plate of
 * its own below it. The block of the Housing the window is for is ringed; its
 * number is the one in the window's title ("Housing 2 · Level 6").
 *
 * A block is the way to that Housing in the yard; a card opens its monster on
 * the Unlock tab (the first tab on an outpost, which has none).
 *
 * On the Inferno yard every Housing is a Compound and the expansion is the Compound Expansion (`EXHI`, Inferno WP 2.4).
 */

interface SharedHousingOptions {
  /** "Hatch", and the empty army's way to hatch. */
  readonly onHatch: () => void;
}

interface YardHousingOptions extends SharedHousingOptions {
  readonly binding: YardUiBinding;
  /**
   * True: Housing Expansion's time left shows under the bar while one runs.
   * The Housing tab leaves it out: it has an expansion plate of its own.
   */
  readonly showExpansion?: boolean;
}

/** Dominion housing reads the event's shared army without binding an account yard. */
interface EventHousingOptions extends SharedHousingOptions {
  readonly housing: () => {
    readonly buildings: readonly HousingBuildingRow[];
    readonly summary: HousingSummary;
    readonly army: readonly HousedRow[];
  };
  readonly selectBuilding: (id: number) => void;
  readonly openMonster: (id: string) => void;
  readonly hatchBlocked: () => string | null;
}

export type HousingViewOptions = YardHousingOptions | EventHousingOptions;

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
    this.living.setAttribute("aria-label", "Your army");
    this.element.append(this.space, this.living);
  }

  /** The words for this yard's buildings: "Housing", or "Compound" in the Inferno. */
  private get words(): MonsterWords {
    return monsterWords("binding" in this.options ? monsterRealmOf(this.options.binding.store.kind) : "surface");
  }

  /** The Housing to ring as "This one", or null for none. */
  setFocus(id: number | null): void {
    this.focus = id;
  }

  render(): void {
    if ("housing" in this.options) {
      const { buildings, summary, army } = this.options.housing();
      this.renderSpace(buildings, summary.used, summary.total, 0);
      this.renderLiving(army);
      return;
    }
    const { store } = this.options.binding;
    const save = store.save;
    const now = store.now();
    const summary = housingSummary(save, now);
    this.drawnExpansion = expansionEndsAt(save, now);
    this.renderSpace(housingBuildings(save, now), summary.used, summary.total, now);
    this.renderLiving(livingHere(save));
  }

  /** Once a second: the expansion's clock, and a redraw when it runs out. */
  tick(): void {
    if (!("binding" in this.options)) return;
    const { store } = this.options.binding;
    const now = store.now();
    const ends = expansionEndsAt(store.save, now);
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
    const full = buildings.length > 0 && used >= total;
    const over = used > total;
    this.space.classList.toggle("housing-space--full", full);
    this.space.classList.toggle("housing-space--over", over);
    const name = this.words.housing;

    // House and numbers, as the Hatch tab's housing bar has them.
    const numbers = document.createElement("div");
    numbers.className = "housing-space__numbers";
    const figures = document.createElement("span");
    figures.className = "housing-space__figures";
    figures.textContent = `${formatAmount(used)}/${formatAmount(total)}`;
    numbers.title = `${name} space: ${formatAmount(used)} of ${formatAmount(total)} used, ${freeText(used, total)}`;
    numbers.append(gameIcon("housing", { size: 24, decorative: true, className: "housing-space__icon" }), figures);

    const bar = document.createElement("div");
    bar.className = "housing-space__bar";
    bar.setAttribute("role", "group");
    bar.setAttribute("aria-label", `${name} space: ${formatAmount(used)} of ${formatAmount(total)} used`);
    const blocks = housingBlocks(buildings, used);
    // A Housing that houses nothing keeps the width of a working one.
    const widest = Math.max(1, ...blocks.map((block) => block.capacity));
    blocks.forEach((block, index) => {
      const row = buildings[index]!;
      const button = document.createElement("button");
      button.type = "button";
      button.className = "housing-space__block";
      button.dataset["building"] = String(block.id);
      button.style.flexGrow = String(row.zero !== null ? widest : Math.max(block.capacity, 1));
      const note = housingNote(row);
      button.classList.toggle("housing-space__block--zero", row.zero !== null);
      const mine = block.id === this.focus;
      if (mine) {
        button.classList.add("housing-space__block--this");
        button.setAttribute("aria-current", "true");
      }
      const words =
        `${name} ${index + 1} of ${blocks.length}${mine ? ", this one" : ""}: ` +
        `${formatAmount(block.used)} of ${formatAmount(block.capacity)} spaces used` +
        (note ? `. ${note}` : "");
      button.setAttribute("aria-label", words);
      button.title = `${words}. Show it in the yard.`;
      const fill = document.createElement("span");
      fill.className = "housing-space__fill";
      fill.style.width = `${+(block.fraction * 100).toFixed(1)}%`;
      const number = document.createElement("span");
      number.className = "housing-space__number";
      number.setAttribute("aria-hidden", "true");
      number.textContent = String(index + 1);
      button.append(fill, number);
      if (row.zero !== null) button.append(gameIcon("tools", { size: 16, decorative: true, className: "housing-space__mark" }));
      const options = this.options;
      button.addEventListener("click", () =>
        "binding" in options ? options.binding.scene.selectBuilding(block.id) : options.selectBuilding(block.id));
      bar.append(button);
    });

    const parts: HTMLElement[] = [numbers, bar];
    // The tab's one hint, only when the player must act (rule 9): none built;
    // this Housing too damaged to house anything (what to do about it); else full.
    const mine = buildings.findIndex((row) => row.id === this.focus);
    const words =
      buildings.length === 0
        ? `Build a ${name} to house monsters`
        : mine >= 0 && buildings[mine]!.zero === "damaged"
          ? `Repair ${name} ${mine + 1} to use its space`
          : full
            ? `${name} full`
            : null;
    if (words) {
      const hint = document.createElement("p");
      hint.className = "housing-space__hint";
      hint.textContent = words;
      parts.push(hint);
    }
    // A Compound from before beta 14 keeps its old room for now (owner, 31 Dec 2026).
    if (buildings.some((row) => row.kept)) {
      const old = document.createElement("p");
      old.className = "housing-space__hint housing-space__hint--calm";
      old.textContent = `You keep your old room of ${formatAmount(total)} until your ${name}s hold more together`;
      parts.push(old);
    }
    this.expansionClock = null;
    const ends = this.drawnExpansion;
    if (ends !== null && "binding" in this.options && this.options.showExpansion) {
      const on = document.createElement("p");
      on.className = "housing-space__expansion";
      const clock = document.createElement("strong");
      clock.textContent = formatCountdown(ends - now);
      this.expansionClock = clock;
      on.title = `${this.words.expansion}: every ${name} houses 25% more`;
      on.append(gameIcon("housing", { size: 16, decorative: true }), "+25% · ", clock);
      numbers.append(on);
    }
    this.space.replaceChildren(...parts);
  }

  /* ── Living here ────────────────────────────────────────────────────── */

  private renderLiving(rows: readonly HousedRow[]): void {
    const head = document.createElement("h3");
    head.className = "housing-living__title";
    const words = document.createElement("span");
    // One army for every Housing: not "Living here", which read as this building's (astra).
    words.textContent = "Your army";
    head.append(words);
    head.title = rows.length > 0 ? armyCount(rows) : "No monsters yet";

    const grid = document.createElement("ul");
    grid.className = "housing-living__grid";
    for (const row of rows) grid.append(this.tile(row));

    const hatch = document.createElement("button");
    hatch.type = "button";
    hatch.className = "hatch-monster housing-living__hatch";
    hatch.setAttribute("aria-label", "Hatch more monsters");
    hatch.title = "Hatch more monsters";
    const hatchBlocked = "hatchBlocked" in this.options ? this.options.hatchBlocked() : null;
    hatch.disabled = hatchBlocked !== null;
    if (hatchBlocked) hatch.title = hatchBlocked;
    const plus = document.createElement("span");
    plus.className = "housing-living__plus";
    plus.append(icon("plus", 28));
    const label = document.createElement("span");
    label.className = "hatch-monster__name";
    label.textContent = "Hatch";
    hatch.append(plus, label);
    hatch.addEventListener("click", () => this.options.onHatch());
    const item = document.createElement("li");
    item.append(hatch);
    grid.append(item);

    this.living.replaceChildren(head, grid);
  }

  private tile(row: HousedRow): HTMLLIElement {
    const tile = document.createElement("button");
    tile.type = "button";
    tile.className = "hatch-monster housing-living__tile";
    tile.dataset["monster"] = row.monster.id;
    const label =
      `${row.monster.name}: ${formatAmount(row.count)} housed, ` +
      `${formatAmount(row.each)} ${row.each === 1 ? "space" : "spaces"} each, ${formatAmount(row.total)} in total`;
    tile.setAttribute("aria-label", label);
    tile.title = `${label}. Open its card.`;
    const count = document.createElement("span");
    count.className = "kit-badge housing-living__badge";
    count.textContent = `×${formatAmount(row.count)}`;
    const name = document.createElement("span");
    name.className = "hatch-monster__name housing-living__name";
    name.textContent = row.monster.name;
    const space = document.createElement("span");
    space.className = "hatch-monster__note housing-living__space";
    space.append(gameIcon("housing", { size: 16, decorative: true }), formatAmount(row.total));
    tile.append(monsterPicture(row.monster, "small", "hatch-monster__picture"), count, name, space);
    const options = this.options;
    tile.addEventListener("click", () => {
      if ("binding" in options) options.binding.scene.openMonsters?.(MonstersTabId.UNLOCK, { monster: row.monster.id });
      else options.openMonster(row.monster.id);
    });
    const item = document.createElement("li");
    item.append(tile);
    return item;
  }
}
