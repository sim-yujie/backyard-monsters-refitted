import "@/ui/styles/hud-new.css";
import "@/ui/styles/hud-new-surface.css";

/**
 * The own yard's new HUD arrangement (owner's grilling, 16 Dec 2026; behind
 * `?hud=new`, `ui/hudLayout.ts`). It moves the yard's existing buttons, not
 * copies, into three boxes inside the dock, so every button keeps its own
 * press, badge, show/hide rules and Bob's pointer name (`data-tut`), and the
 * dock's own hide rules (the planner, a phone's sheets) still cover them:
 *
 * - **Top left**, under the profile chip (the account pill, which `hud-new.css`
 *   moves to the top bar's left end): the yard switcher, Bob's "?", the reset
 *   clock's hourglass and, on an outpost, its bonus.
 * - **Right**, a column under the top bar: the Notice Board, Settings, Mail,
 *   Shop and Layout.
 * - **Bottom right**: Build in the corner, Collect all (Kits on an outpost)
 *   over it, Map, Friends and More in a row left of it. On an upright phone
 *   (and a short screen) one row of five.
 *
 * On an upright phone the shield and boosts (`HudStatus`, top centre beside
 * the readouts elsewhere) end the row: the phone's top bar has no room.
 *
 * The buttons come from several files and some arrive late (Bob's "?", the
 * Notice Board, Mail, the outpost bonus): the arranger watches the yard's
 * layer, the dock and the top bar and gathers each as it arrives, in its
 * box's order, as the More fan gathers its bubbles (`BubbleMenu`).
 */

/** One box of the arrangement: its class and what goes in it, in order. */
interface Slot {
  readonly name: "row" | "column" | "corner";
  readonly selectors: readonly string[];
  /** What goes in it on an upright phone only ({@link PHONE_UPRIGHT}), after the rest; elsewhere it stays in the top bar. */
  readonly phoneOnly?: readonly string[];
}

/** An upright phone, as hud-new.css has it. */
export const PHONE_UPRIGHT = "(max-width: 620px)";

/** The sizes {@link HudArranger} measures for the top-left box, set on the page's root. */
const BOX_SIZES = ["--hn-chip-width", "--hn-row-width", "--hn-bar-bottom"] as const;

export const HUD_SLOTS: readonly Slot[] = [
  {
    name: "row",
    selectors: [".yard-switcher", ".guide-help--float", ".reset-clock", ".outpost-bonus"],
    phoneOnly: [".hud-status"],
  },
  {
    name: "column",
    selectors: [
      ".yard-dock__button--board",
      '.yard-dock__button[data-dock="settings"]',
      '.yard-dock__button[data-dock="mail"]',
      '.yard-dock__button[data-dock="shop"]',
      '.yard-dock__button[data-dock="layout"]',
    ],
  },
  {
    name: "corner",
    selectors: [
      '.yard-dock__button[data-dock="map"]',
      ".friends-button",
      ".bubble-menu",
      ".yard-collect",
      '.yard-dock__button[data-dock="kits"]',
      '.yard-dock__button[data-dock="build"]',
    ],
  },
];

/** The More fan's bubbles in the new arrangement: Mail and Layout have their own buttons in the column. */
export const HUD_NEW_BUBBLES: readonly string[] = ["goals", "defences", "alliance", "reports", "daydream"];

export interface HudArrangerOptions {
  /** The yard's overlay layer: the top bar, the dock, Friends, the hourglass and Bob's "?" are its children. */
  readonly layer: HTMLElement;
  /** The dock: the boxes go in it. */
  readonly dock: HTMLElement;
  /** The top bar (`Hud`): the outpost bonus is its child. */
  readonly hud: HTMLElement;
}

export class HudArranger {
  /** The three boxes, by name. */
  readonly boxes: Readonly<Record<Slot["name"], HTMLElement>>;

  private readonly options: HudArrangerOptions;
  private readonly watch: MutationObserver | null;
  private readonly media: MediaQueryList | null;
  /** Measures the profile chip and the row for their shared frame (hud-new.css: "The top-left box"). */
  private readonly sizes: ResizeObserver | null;
  private chip: HTMLElement | null = null;
  private bar: HTMLElement | null = null;
  private arranging = false;

  constructor(options: HudArrangerOptions) {
    this.options = options;
    const box = (name: Slot["name"], label: string): HTMLElement => {
      const element = document.createElement("div");
      element.className = `hud-new__${name}`;
      element.setAttribute("role", "group");
      element.setAttribute("aria-label", label);
      options.dock.append(element);
      return element;
    };
    this.boxes = {
      row: box("row", "Your yards"),
      column: box("column", "Board and tools"),
      corner: box("corner", "Yard actions"),
    };
    options.dock.classList.add("yard-dock--hud-new");
    this.watch = typeof MutationObserver === "undefined" ? null : new MutationObserver(() => this.arrange());
    this.watch?.observe(options.layer, { childList: true });
    this.watch?.observe(options.hud, { childList: true });
    this.watch?.observe(options.dock, { childList: true, subtree: true });
    this.media = typeof window === "undefined" ? null : (window.matchMedia?.(PHONE_UPRIGHT) ?? null);
    this.media?.addEventListener?.("change", this.onMediaChange);
    this.sizes = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => this.measureBox());
    this.sizes?.observe(this.boxes.row);
    this.arrange();
  }

  /** Gathers every button into its box, in the box's order; nothing moves when all are in place. */
  arrange(): void {
    if (this.arranging) return;
    this.arranging = true;
    try {
      const phone = this.media?.matches === true;
      for (const slot of HUD_SLOTS) {
        const box = this.boxes[slot.name];
        const wanted = [...slot.selectors, ...(phone ? (slot.phoneOnly ?? []) : [])]
          .map((selector) => this.find(selector))
          .filter((element): element is HTMLElement => element !== null);
        // Off an upright phone, what goes in the row only there goes back to the top bar.
        if (!phone) {
          for (const selector of slot.phoneOnly ?? []) {
            const element = box.querySelector<HTMLElement>(`:scope > ${selector}`);
            if (element) this.options.hud.append(element);
          }
        }
        const current = [...box.children];
        const inOrder = wanted.length === current.length && wanted.every((element, index) => current[index] === element);
        if (inOrder) continue;
        for (const element of wanted) {
          if (element.parentElement !== box) this.release(element);
        }
        box.append(...wanted);
      }
      this.watchChip();
    } finally {
      this.arranging = false;
    }
  }

  destroy(): void {
    this.watch?.disconnect();
    this.sizes?.disconnect();
    for (const name of BOX_SIZES) document.documentElement.style.removeProperty(name);
    this.media?.removeEventListener?.("change", this.onMediaChange);
    for (const box of Object.values(this.boxes)) box.remove();
    this.options.dock.classList.remove("yard-dock--hud-new");
  }

  /** The button for `selector`: in the dock (not inside the More fan's bubbles), or a child of the layer or the top bar. */
  private find(selector: string): HTMLElement | null {
    const { dock, layer, hud } = this.options;
    for (const candidate of dock.querySelectorAll<HTMLElement>(selector)) {
      // A button the fan holds stays there (its own list says which, `BubbleMenu`).
      if (!candidate.closest(".bubble-menu__fan")) return candidate;
    }
    for (const parent of [layer, hud]) {
      for (const child of parent.children) {
        if (child instanceof HTMLElement && child.matches(selector)) return child;
      }
    }
    return null;
  }

  private readonly onMediaChange = (): void => this.arrange();

  /** Follows the profile chip and the readouts' bar (the top bar may draw them again). */
  private watchChip(): void {
    const chip = this.options.hud.querySelector<HTMLElement>(".account-menu__button");
    const bar = this.options.hud.querySelector<HTMLElement>(".hud__bar");
    if (chip === this.chip && bar === this.bar) return;
    for (const old of [this.chip, this.bar]) if (old) this.sizes?.unobserve(old);
    this.chip = chip;
    this.bar = bar;
    for (const element of [chip, bar]) if (element) this.sizes?.observe(element);
    this.measureBox();
  }

  /**
   * The chip and the row share one frame: the row is at least as wide as the
   * chip (`--hn-chip-width`), and the top bar keeps clear of the frame
   * (`--hn-row-width`), and the right-hand column under the readouts
   * (`--hn-bar-bottom`). Where the name shows, the chip is stretched to the
   * row's width (hud-new.css); the row's least width is then the chip's less
   * two paddings, narrower than the row, so it settles at once: no loop.
   */
  private measureBox(): void {
    if (!this.sizes) return;
    const style = document.documentElement.style;
    const chip = this.chip?.getBoundingClientRect().width ?? 0;
    style.setProperty("--hn-chip-width", `${Math.ceil(chip)}px`);
    style.setProperty("--hn-row-width", `${Math.ceil(this.boxes.row.getBoundingClientRect().width)}px`);
    // Beside the box on a narrow screen the readouts may take a third line: the column stays under them.
    style.setProperty("--hn-bar-bottom", `${Math.ceil(this.bar?.getBoundingClientRect().bottom ?? 0)}px`);
  }

  /** What its old place set on it inline (Friends follows Map's column, `followMapColumn`) no longer applies. */
  private release(element: HTMLElement): void {
    for (const side of ["left", "right", "top", "bottom"] as const) element.style.removeProperty(side);
  }
}
