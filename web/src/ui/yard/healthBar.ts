import { formatAmount } from "@/ui/format";
import { gameIcon } from "@/ui/gameIcon";

/**
 * A building card's health: ONE bar with the numbers on it (owner, desk
 * win-layout1, 17 Dec 2026; notes/decisions/window-layout.md rules 3 and 6).
 * The heart on its left, "10,500 / 16,000" across the bar, and a small "F4"
 * at its right end while the building is fortified. A whole building shows
 * the bar alone; a damaged or repairing one puts it in the repair plate
 * (`RepairBlock`), the state word and the timer above it.
 */
export interface HealthBarState {
  readonly now: number;
  readonly max: number;
  /** "Damaged" draws the fill orange; whole and repairing are green. */
  readonly tone: "whole" | "damaged" | "repairing";
}

export class HealthBar {
  readonly element: HTMLElement;

  private readonly bar: HTMLElement;
  private readonly fill: HTMLElement;
  private readonly words: HTMLElement;

  /**
   * @param label - What the bar measures, for a screen reader ("Health", "Cage health").
   * @param fortified - The fortification step, 0 for none: the "F4" mark.
   * @param fortifyMax - The ladder's top, for the mark's tooltip.
   */
  constructor(state: HealthBarState, label = "Health", fortified = 0, fortifyMax = 0) {
    const row = document.createElement("div");
    row.className = "building-health";
    this.element = row;

    const heart = gameIcon("health", { size: 32, decorative: true, className: "building-health__heart" });

    this.bar = document.createElement("div");
    this.bar.className = "building-health__bar";
    this.bar.setAttribute("role", "progressbar");
    this.bar.setAttribute("aria-label", label);
    this.bar.setAttribute("aria-valuemin", "0");
    this.bar.setAttribute("aria-valuemax", "100");
    this.fill = document.createElement("span");
    this.fill.className = "building-health__fill";
    this.words = document.createElement("span");
    this.words.className = "building-health__words";
    this.bar.append(this.fill, this.words);
    row.append(heart, this.bar);

    if (fortified > 0) {
      const mark = document.createElement("span");
      mark.className = "building-health__fortify";
      mark.textContent = `F${fortified}`;
      const words = fortifyMax > 0 ? `Fortified F${fortified} of ${fortifyMax}` : `Fortified F${fortified}`;
      mark.title = words;
      mark.setAttribute("aria-label", words);
      this.bar.append(mark);
      row.classList.add("building-health--fortified");
    }
    this.update(state);
  }

  update(state: HealthBarState): void {
    const max = Math.max(0, state.max);
    const now = Math.max(0, Math.min(state.now, max));
    const fraction = max > 0 ? now / max : 1;
    this.fill.style.width = `${fraction * 100}%`;
    this.element.dataset["tone"] = state.tone;
    this.words.textContent = `${formatAmount(now)} / ${formatAmount(max)}`;
    this.bar.setAttribute("aria-valuenow", String(Math.round(fraction * 100)));
    this.bar.setAttribute("aria-valuetext", `${formatAmount(now)} of ${formatAmount(max)} health`);
  }
}
