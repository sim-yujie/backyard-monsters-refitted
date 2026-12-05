import { resourceAmount } from "@/ui/resourceIcon";
import { iconAmount } from "@/ui/gameIcon";

/**
 * A button that spends Shiny, pressed twice
 * (`docs/design/yard-buildings.md` §3.1: "A Shiny button needs a second tap
 * instead of a dialog").
 *
 * Shiny spends cannot be undone, so one click must not spend. The first click
 * arms the button: it turns amber and reads "Tap again · [shiny] 58". A second
 * click within {@link ARM_WINDOW_MS} spends; otherwise it quietly disarms.
 * Tapping anywhere else, leaving the button (blur) or pressing Escape disarms
 * at once. The armed
 * text is also announced, so a keyboard or screen-reader player hears what
 * the second press will cost before making it.
 *
 * The element is long-lived: the panel keeps one per action and updates its
 * price and state in place every second, so an armed button survives the
 * panel's once-a-second countdown refresh and keeps focus.
 */

/**
 * How long an armed button waits for the second tap. It was 3 s, and a slow
 * second tap on the Lab's Finish now did nothing (owner, p102-lab, 4 Dec
 * 2026): a tap anywhere else disarms at once, so the wait can be long.
 */
export const ARM_WINDOW_MS = 15_000;

export interface ShinyButtonTimers {
  set(fn: () => void, ms: number): unknown;
  clear(handle: unknown): void;
}

const browserTimers: ShinyButtonTimers = {
  set: (fn, ms) => window.setTimeout(fn, ms),
  clear: (handle) => window.clearTimeout(handle as number),
};

export interface ShinyButtonOptions {
  /** What the spend does: "Instant", "Finish now", "−1 h". */
  readonly label: string;
  /**
   * What it is spent on, for the accessible name where the label alone is
   * not enough ("Buy" on every card of the Shop): "Buy More Yardage, 300
   * Shiny", "Tap again to spend 300 Shiny on More Yardage".
   */
  readonly what?: string;
  /** Spells a Shiny price as the shared amount helper spells amounts. */
  readonly spell: (price: number) => string;
  /** Runs on the second tap. */
  readonly onSpend: () => void;
  readonly className?: string;
  readonly timers?: ShinyButtonTimers;
  /**
   * What the price is paid in: Shiny (the default) or event coins (a
   * decoration, owner decision 29). Coins show the coin icon and are named
   * "event coins" in the accessible name.
   */
  readonly currency?: "shiny" | "eventcoin";
}

export class ShinyButton {
  readonly element: HTMLButtonElement;

  private readonly label: string;
  private readonly what: string | undefined;
  private readonly spell: (price: number) => string;
  private readonly onSpend: () => void;
  private readonly timers: ShinyButtonTimers;
  private readonly currency: "shiny" | "eventcoin";
  private readonly labelNode: HTMLElement;
  private readonly priceNode: HTMLElement;
  private readonly noteNode: HTMLElement;
  private readonly live: HTMLElement;

  private price = 0;
  private free = 0;
  private reason: string | null = null;
  private note: readonly string[] | null = null;
  private busy = false;
  private armTimer: unknown = null;

  constructor(options: ShinyButtonOptions) {
    this.label = options.label;
    this.what = options.what;
    this.spell = options.spell;
    this.onSpend = options.onSpend;
    this.timers = options.timers ?? browserTimers;
    this.currency = options.currency ?? "shiny";

    this.element = document.createElement("button");
    this.element.type = "button";
    this.element.className = `btn shiny-button${options.className ? ` ${options.className}` : ""}`;

    this.labelNode = document.createElement("span");
    this.labelNode.className = "shiny-button__label";
    this.priceNode = document.createElement("span");
    this.priceNode.className = "shiny-button__price";
    // Lines under the label and price: what the spend also means
    // ("Finishes now" / "35 min unused"), kept in the armed state as the confirm.
    this.noteNode = document.createElement("span");
    this.noteNode.className = "shiny-button__note";
    this.noteNode.hidden = true;
    // The armed state is announced through this, not through the button's own
    // name changing under the cursor, which screen readers do not all repeat.
    this.live = document.createElement("span");
    this.live.className = "u-visually-hidden";
    this.live.setAttribute("aria-live", "polite");
    this.element.append(this.labelNode, this.priceNode, this.noteNode, this.live);

    this.element.addEventListener("click", this.onClick);
    this.element.addEventListener("blur", this.disarm);
    this.element.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && this.armed) {
        event.stopPropagation();
        this.disarm();
      }
    });
    this.draw();
  }

  get armed(): boolean {
    return this.armTimer !== null;
  }

  /** The price on the button. A change while armed keeps it armed. */
  setPrice(price: number): void {
    if (price === this.price) return;
    this.price = price;
    this.draw();
  }

  /** Free ones held (an event's speed-ups): the price reads "Free (n left)" instead of Shiny. */
  setFree(count: number): void {
    if (count === this.free) return;
    this.free = count;
    this.draw();
  }

  /** Lines under the label, one each, or null for none. A change while armed keeps it armed. */
  setNote(note: readonly string[] | null): void {
    const same =
      note === this.note ||
      (note !== null && this.note !== null && note.length === this.note.length && note.every((line, i) => line === this.note![i]));
    if (same) return;
    this.note = note;
    this.draw();
  }

  /** Why the button cannot be pressed, or null. Disabling disarms. */
  setBlocked(reason: string | null): void {
    if (reason === this.reason) return;
    this.reason = reason;
    if (reason !== null) this.disarm();
    this.draw();
  }

  /** While the spend's own request runs. */
  setBusy(busy: boolean): void {
    if (busy === this.busy) return;
    this.busy = busy;
    if (busy) this.disarm();
    this.draw();
  }

  destroy(): void {
    this.disarm();
    this.element.remove();
  }

  private readonly onClick = (): void => {
    if (this.reason !== null || this.busy) return;
    if (!this.armed) {
      // "Tap again" is shorter than most labels: without this the button
      // shrinks, its row reflows and the second tap lands on the next button
      // (the cage's Evolve now slid under "Feed with Shiny", 30 Oct).
      const width = this.element.getBoundingClientRect().width;
      if (width > 0) this.element.style.minWidth = `${width}px`;
      this.armTimer = this.timers.set(this.disarm, ARM_WINDOW_MS);
      // Capture, so a tap elsewhere disarms even where the button never had
      // focus to lose (Safari does not focus a tapped button).
      document.addEventListener("pointerdown", this.onPointerElsewhere, true);
      const spend = this.free > 0 ? "use a free one" : `spend ${this.spell(this.price)} ${this.unit}`;
      this.live.textContent = `Tap again to ${spend}${this.note ? ` (${this.note.join(", ")})` : ""}.`;
      this.draw();
      return;
    }
    this.disarm();
    this.onSpend();
  };

  private readonly onPointerElsewhere = (event: PointerEvent): void => {
    if (!(event.target instanceof Node && this.element.contains(event.target))) this.disarm();
  };

  private readonly disarm = (): void => {
    if (this.armTimer === null) return;
    this.timers.clear(this.armTimer);
    this.armTimer = null;
    document.removeEventListener("pointerdown", this.onPointerElsewhere, true);
    this.element.style.minWidth = "";
    this.live.textContent = "";
    this.draw();
  };

  /** The currency's name in words. */
  private get unit(): string {
    return this.currency === "eventcoin" ? "Glimmers" : "Shiny";
  }

  private draw(): void {
    const armed = this.armed;
    const freeText = this.free > 0 ? `Free (${this.free} left)` : null;
    const priceText = freeText ?? this.spell(this.price);
    this.labelNode.textContent = armed ? "Tap again" : this.label;
    if (freeText) this.priceNode.textContent = freeText;
    else
      this.priceNode.replaceChildren(
        this.currency === "eventcoin"
          ? iconAmount("eventcoin", priceText, { decorative: true })
          : resourceAmount("shiny", priceText, { decorative: true }),
      );
    this.element.classList.toggle("shiny-button--armed", armed);
    this.element.classList.toggle("shiny-button--free", freeText !== null);
    this.element.classList.toggle("shiny-button--noted", this.note !== null);
    this.noteNode.hidden = this.note === null;
    this.noteNode.replaceChildren(
      ...(this.note ?? []).map((text) => {
        const line = document.createElement("span");
        line.className = "shiny-button__note-line";
        line.textContent = text;
        return line;
      }),
    );
    this.element.disabled = this.reason !== null || this.busy;
    this.element.setAttribute("aria-pressed", armed ? "true" : "false");
    const cost = freeText ? `a free one, ${this.free} left` : `${priceText} ${this.unit}`;
    const noted = this.note ? ` (${this.note.join(", ")})` : "";
    const name = armed
      ? `Tap again to ${freeText ? "use" : "spend"} ${cost} on ${this.what ?? this.label}${noted}`
      : `${this.what ? `${this.label} ${this.what}` : this.label}${noted}, ${cost}`;
    this.element.setAttribute("aria-label", this.reason ? `${name}. ${this.reason}` : name);
    this.element.title = this.reason ?? (armed ? `Tap again within ${ARM_WINDOW_MS / 1000} seconds to spend` : "");
  }
}
