import {
  SPIKE_NAMES,
  SPIKE_OPTIONS,
  onSpikeOption,
  setSpikeOption,
  spikeOption,
  type SpikeOption,
} from "@/game/attack/krampusSpikes/spikeChoice";

// The picker's look, loaded only by the local test game (see `ArenaView.ts`).
if (import.meta.env.DEV) void import("@/ui/styles/arena.css");

/** A button's words: "Today", or the letter and the short name ("A Skewer"). */
const label = (option: SpikeOption): string =>
  option === "today" ? SPIKE_NAMES.today : `${option.toUpperCase()} ${SPIKE_NAMES[option]}`;

export interface SpikePickerOptions {
  /** Floats over a battle (a small chip in the corner) rather than sitting in the Arena tab. */
  readonly floating?: boolean;
}

/**
 * LOCAL TEST GAME ONLY: **Today | A | B | C | D**, which look Krampus's Ice Shards wear (owner, 2 Dec 2026: four
 * "juicy ice spikes" trials, `game/attack/krampusSpikes/`). In the Arena tab, and as a small chip over an arena
 * fight, so a pick can be changed mid-fight: it takes effect on his next shot, no reload. Only dev-only code
 * builds one (`ArenaView.ts`, `baiterPlugin.ts`'s arena branch), so a production build drops it.
 */
export class SpikePicker {
  readonly element: HTMLElement;
  private readonly buttons = new Map<SpikeOption, HTMLButtonElement>();
  private readonly stop: () => void;

  constructor(options: SpikePickerOptions = {}) {
    this.element = document.createElement("div");
    this.element.className = options.floating ? "spike-picker spike-picker--floating" : "spike-picker";
    this.element.setAttribute("role", "radiogroup");
    this.element.setAttribute("aria-label", "Krampus ice shards look (test)");
    const title = document.createElement("span");
    title.className = "spike-picker__title";
    title.textContent = options.floating ? "Ice shards" : "Krampus ice shards (test)";
    title.setAttribute("aria-hidden", "true");
    const row = document.createElement("div");
    row.className = "spike-picker__row";
    for (const option of SPIKE_OPTIONS) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "spike-picker__choice";
      button.setAttribute("role", "radio");
      button.dataset.option = option;
      button.title = label(option);
      button.setAttribute("aria-label", label(option));
      const letter = document.createElement("span");
      letter.className = "spike-picker__letter";
      letter.textContent = option === "today" ? "Today" : option.toUpperCase();
      button.append(letter);
      if (option !== "today") {
        const name = document.createElement("span");
        name.className = "spike-picker__name";
        name.textContent = SPIKE_NAMES[option];
        button.append(name);
      }
      button.addEventListener("click", (event) => {
        // A tap on the chip must not reach the yard under it (a drop).
        event.stopPropagation();
        setSpikeOption(option);
      });
      this.buttons.set(option, button);
      row.append(button);
    }
    // Taps on the floating chip never drop a champion on the yard under it.
    this.element.addEventListener("pointerdown", (event) => event.stopPropagation());
    this.element.append(title, row);
    // A tab rebuilt with its window leaves its old picker behind: it lets go once it has left the page.
    let shown = false;
    this.stop = onSpikeOption(() => {
      if (this.element.isConnected) shown = true;
      else if (shown) return this.stop();
      this.render();
    });
    this.render();
  }

  private render(): void {
    const picked = spikeOption();
    for (const [option, button] of this.buttons) {
      const on = option === picked;
      button.setAttribute("aria-checked", on ? "true" : "false");
      button.classList.toggle("spike-picker__choice--on", on);
    }
  }

  mount(container: HTMLElement): this {
    container.append(this.element);
    return this;
  }

  destroy(): void {
    this.stop();
    this.element.remove();
  }
}
