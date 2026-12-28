import "@/ui/styles/hud-new.css";
import "@/ui/styles/hud-new-surface.css";
import { ViewButtons, onViewButtons, viewButtonsOn } from "./ViewButtons";
import { HUD_ZOOMS, hudZooms, onHudSize, shownHudZoom } from "@/ui/hudSize";

/**
 * The own yard's new HUD arrangement (owner's grilling, 16 Dec 2026; the
 * default, `ui/hudLayout.ts`). It moves the yard's existing buttons, not
 * copies, into three boxes inside the dock, so every button keeps its own
 * press, badge, show/hide rules and Bob's pointer name (`data-tut`), and the
 * dock's own hide rules (the planner, a phone's sheets) still cover them:
 *
 * - **Top left**, under the profile chip (the account pill, which `hud-new.css`
 *   moves to the top bar's left end): the yard switcher, Bob's "?", the reset
 *   clock's hourglass and, on an outpost, its bonus.
 * - **Right**, a column under the top bar: the Notice Board, Settings,
 *   Shop and Layout.
 * - **Bottom right**: Build in the corner, Collect all (Kits on an outpost)
 *   over it, Map, Friends and More in a row left of it. On an upright phone
 *   (and a short screen) one row of five.
 *
 * On an upright phone the shield and boosts (`HudStatus`, top centre beside
 * the readouts elsewhere) end the row: the phone's top bar has no room.
 *
 * The buttons come from several files and some arrive late (Bob's "?", the
 * Notice Board, the outpost bonus): the arranger watches the yard's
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

/**
 * A phone on its side, and 901 to 1119 px wide (a small tablet, a zoomed
 * page, an iPad on its side), as hud-new.css has it: Workers, Shiny and the Glimmers stand in the
 * top-left box beside the critter, not in the top bar.
 */
export const PHONE_SIDE = "(min-width: 621px) and (max-height: 500px), (min-width: 901px) and (max-width: 1119.98px)";

/** The readouts that stand beside the critter on a phone on its side ({@link PHONE_SIDE}). */
const PURSE = ".hud__workers, .hud__resource--shiny, .hud__resource--coins";

/** The sizes {@link HudArranger} measures for the top-left box, set on the page's root. */
const BOX_SIZES = ["--hn-chip-width", "--hn-row-width", "--hn-bar-bottom", "--hn-purse-right", "--hn-plate-width"] as const;

/** On an upright phone the name plate keeps this far from Workers, and is never wider or (else it is the critter's square) narrower than these. */
const PLATE_GAP = 6;
const PLATE_MAX = 124;
const PLATE_MIN = 84;

/**
 * Set on the HUD for the moment {@link HudArranger} measures the chip: the
 * chip at its own width, not stretched to the row's (hud-new.css).
 */
export const CHIP_MEASURING_CLASS = "hud-new--measuring";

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
      '.yard-dock__button[data-dock="attack"]',
    ],
  },
];

/** The More fan's bubbles in the new arrangement: Layout has its own button in the column. */
export const HUD_NEW_BUBBLES: readonly string[] = ["goals", "defences", "alliance", "reports", "daydream"];

export interface HudArrangerOptions {
  /** The yard's overlay layer: the top bar, the dock, Friends, the hourglass and Bob's "?" are its children. */
  readonly layer: HTMLElement;
  /** The dock: the boxes go in it. */
  readonly dock: HTMLElement;
  /** The top bar (`Hud`): the outpost bonus is its child. */
  readonly hud: HTMLElement;
  /** Fits the top bar's readouts again: the HUD size changes the room they have. */
  readonly refit?: () => void;
  /** One zoom step, for the view buttons (`ViewButtons.ts`); none without it. */
  readonly onZoom?: (direction: 1 | -1) => void;
}

/** Where the view buttons start, from the top of the screen (hud-new.css). */
const VIEW_TOP = "--hn-view-top";
/** The folded chat over an upright phone's bottom row, as tall as it gets. */
const PHONE_CHAT = 100;
/** One step back for a top bar whose readouts do not fit at a larger HUD size. */
const TOP_STEP = 0.03;
/** Kept between the column's foot and the cluster under it. */
const COLUMN_GAP = 12;

export class HudArranger {
  /** The three boxes, by name. */
  readonly boxes: Readonly<Record<Slot["name"], HTMLElement>>;

  private readonly options: HudArrangerOptions;
  private readonly watch: MutationObserver | null;
  private readonly media: MediaQueryList | null;
  private readonly side: MediaQueryList | null;
  /** Measures the profile chip and the row for their shared frame (hud-new.css: "The top-left box"). */
  private readonly sizes: ResizeObserver | null;
  private chip: HTMLElement | null = null;
  private bar: HTMLElement | null = null;
  /** Workers, Shiny and the Glimmers, measured on a phone on its side. */
  private purse: readonly HTMLElement[] = [];
  private arranging = false;
  private readonly stopSize: () => void;
  private readonly stopView: () => void;
  /** Zoom, sound and full screen, while the player has them on (Settings). */
  private view: ViewButtons | null = null;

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
    this.side = typeof window === "undefined" ? null : (window.matchMedia?.(PHONE_SIDE) ?? null);
    this.side?.addEventListener?.("change", this.onSideChange);
    this.sizes = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => {
      this.measureBox();
      // The amounts come after the yard, and grow.
      this.fitTop();
    });
    this.sizes?.observe(this.boxes.row);
    this.stopSize = onHudSize(this.resize);
    window.addEventListener("resize", this.resize);
    this.stopView = onViewButtons((on) => this.showView(on));
    this.resize();
    this.arrange();
    this.showView(viewButtonsOn());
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
        if (slot.name === "column") this.fitColumn();
      }
      this.watchChip();
    } finally {
      this.arranging = false;
    }
  }

  destroy(): void {
    this.watch?.disconnect();
    this.sizes?.disconnect();
    this.stopSize();
    this.stopView();
    this.view?.destroy();
    window.removeEventListener("resize", this.resize);
    for (const name of [...BOX_SIZES, ...Object.values(HUD_ZOOMS), VIEW_TOP]) document.documentElement.style.removeProperty(name);
    this.media?.removeEventListener?.("change", this.onMediaChange);
    this.side?.removeEventListener?.("change", this.onSideChange);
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

  /** The player's HUD size (`hudSize.ts`), as far as this screen has room for it. */
  private readonly resize = (): void => {
    const zoom = shownHudZoom();
    const style = document.documentElement.style;
    if (zoom === 1) {
      const grown = style.getPropertyValue(HUD_ZOOMS.top) !== "";
      for (const name of Object.values(HUD_ZOOMS)) style.removeProperty(name);
      if (!grown) {
        this.fitPlate();
        this.placeView();
        return;
      }
    } else {
      const { top, dock } = hudZooms(zoom, window.innerWidth, window.innerHeight);
      style.setProperty(HUD_ZOOMS.top, top.toFixed(3));
      style.setProperty(HUD_ZOOMS.dock, dock.toFixed(3));
      style.setProperty(HUD_ZOOMS.text, String(zoom));
    }
    this.options.refit?.();
    this.measureBox();
    this.fitTop();
  };

  /** Never a readout cut off, or the name dropped, for the sake of size: the top bar steps back until all of it shows. */
  private fitTop(): void {
    const hud = this.options.hud;
    const list = hud.querySelector<HTMLElement>(".hud__resources");
    const cut = (): boolean => list !== null && (list.scrollWidth > list.clientWidth + 1 || hud.classList.contains("hud--nameless"));
    const style = document.documentElement.style;
    let top = Number(style.getPropertyValue(HUD_ZOOMS.top)) || 1;
    while (top > 1 && cut()) {
      top = Math.max(1, top - TOP_STEP);
      style.setProperty(HUD_ZOOMS.top, top.toFixed(3));
      this.options.refit?.();
      this.measureBox();
    }
  }

  private showView(on: boolean): void {
    const { onZoom, dock } = this.options;
    if (!on || !onZoom) {
      this.view?.destroy();
      this.view = null;
      return;
    }
    if (this.view) return;
    this.view = new ViewButtons({ onZoom });
    dock.append(this.view.element);
    this.placeView();
  }

  /** The view buttons under the column where the screen has room for them there, else beside it. */
  private placeView(): void {
    const view = this.view?.element;
    if (!view) return;
    view.classList.remove("view-buttons--beside");
    const column = this.boxes.column.getBoundingClientRect();
    // At a larger size Collect all stands beside the chat, over Build: the cluster's top is above it already.
    const chat = this.media?.matches === true && shownHudZoom() === 1 ? PHONE_CHAT : 0;
    const foot = this.boxes.corner.getBoundingClientRect().top - chat - COLUMN_GAP;
    const beside = column.bottom + COLUMN_GAP + view.getBoundingClientRect().height > foot;
    view.classList.toggle("view-buttons--beside", beside);
    // On an upright phone the row under the chip reaches that far across: they start under it.
    const top = this.media?.matches === true ? Math.max(column.top, this.boxes.row.getBoundingClientRect().bottom + COLUMN_GAP) : column.top;
    document.documentElement.style.setProperty(VIEW_TOP, `${Math.round(beside ? top : column.bottom + COLUMN_GAP)}px`);
  }

  /** The column grows only as far as the cluster under it allows; the view buttons follow it. */
  private fitColumn(): void {
    this.growColumn();
    this.placeView();
  }

  private growColumn(): void {
    const zoom = shownHudZoom();
    if (zoom === 1) return;
    const style = document.documentElement.style;
    style.setProperty(HUD_ZOOMS.column, "1");
    const column = this.boxes.column.getBoundingClientRect();
    const room = this.boxes.corner.getBoundingClientRect().top - column.top - COLUMN_GAP;
    const fits = column.height > 0 ? Math.max(1, Math.min(zoom, room / column.height)) : zoom;
    style.setProperty(HUD_ZOOMS.column, fits.toFixed(3));
  }

  private readonly onMediaChange = (): void => this.arrange();
  private readonly onSideChange = (): void => this.measureBox();

  /** Follows the profile chip, the readouts' bar and the three beside the critter (the top bar may draw them again). */
  private watchChip(): void {
    const chip = this.options.hud.querySelector<HTMLElement>(".account-menu__button");
    const bar = this.options.hud.querySelector<HTMLElement>(".hud__bar");
    const purse = bar ? [...bar.querySelectorAll<HTMLElement>(PURSE)] : [];
    const same = purse.length === this.purse.length && purse.every((element, index) => this.purse[index] === element);
    if (chip === this.chip && bar === this.bar && same) return;
    for (const old of [this.chip, this.bar, ...this.purse]) if (old) this.sizes?.unobserve(old);
    this.chip = chip;
    const late = this.bar !== bar;
    this.bar = bar;
    this.purse = purse;
    for (const element of [chip, bar, ...purse]) if (element) this.sizes?.observe(element);
    this.measureBox();
    // The readouts came after the size was set.
    if (late && shownHudZoom() !== 1) this.resize();
  }

  /**
   * The chip and the row share one frame: the row is at least as wide as the
   * chip (`--hn-chip-width`), and the top bar keeps clear of the frame
   * (`--hn-row-width`), and the right-hand column under the readouts
   * (`--hn-bar-bottom`). Where the name shows, the chip is stretched to the
   * row's width, never narrower than its own (hud-new.css). The chip is
   * measured at its own width, unstretched: measured stretched, a row
   * narrower than the chip (the Inferno's, with no yard switcher) took the
   * chip down 12 px a round until the name and the bar were gone and
   * "Level N" stood off the plate (owner, 18 Dec 2026).
   */
  private measureBox(): void {
    if (!this.sizes) return;
    const style = document.documentElement.style;
    const hud = this.options.hud;
    // The chip and the row are drawn grown (a transform): their own sizes are what the page shows, less that.
    const zoom = Number(style.getPropertyValue(HUD_ZOOMS.top)) || 1;
    hud.classList.add(CHIP_MEASURING_CLASS);
    let chip = (this.chip?.getBoundingClientRect().width ?? 0) / zoom;
    hud.classList.remove(CHIP_MEASURING_CLASS);
    // On a phone on its side the three stand beside the critter: the frame goes round them too.
    if (this.side?.matches === true) {
      const left = this.options.hud.getBoundingClientRect().left;
      const right = Math.max(
        this.chip?.getBoundingClientRect().right ?? left,
        ...this.purse.filter((element) => element.getClientRects().length > 0).map((element) => element.getBoundingClientRect().right),
      );
      style.setProperty("--hn-purse-right", `${Math.ceil((right - left) / zoom)}px`);
      chip = (right - left) / zoom + parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--hn-box-pad") || "0");
    } else {
      style.removeProperty("--hn-purse-right");
    }
    style.setProperty("--hn-chip-width", `${Math.ceil(chip)}px`);
    style.setProperty("--hn-row-width", `${Math.ceil(this.boxes.row.getBoundingClientRect().width / zoom)}px`);
    // Beside the box on a narrow screen the readouts may take a third line: the column stays under them.
    // (On a phone on its side the bar has no box of its own: its readouts' foot, and the rail's padding.)
    style.setProperty("--hn-bar-bottom", `${Math.ceil(this.barBottom())}px`);
    this.fitPlate();
    this.fitColumn();
  }

  /**
   * An upright phone's name plate (hudChip.css): the critter and the banner's
   * subject, in the room left before Workers and no more. The readouts have
   * their own places in the top row's grid, so the plate never moves them.
   */
  private fitPlate(): void {
    const style = document.documentElement.style;
    const workers = this.purse.find((element) => element.matches(".hud__workers"));
    let width = 0;
    if (this.media?.matches === true && this.chip && workers && workers.getClientRects().length > 0) {
      const zoom = Number(style.getPropertyValue(HUD_ZOOMS.top)) || 1;
      const room = (workers.getBoundingClientRect().left - this.chip.getBoundingClientRect().left) / zoom;
      width = Math.min(PLATE_MAX, Math.floor(room - PLATE_GAP));
    }
    if (width >= PLATE_MIN) style.setProperty("--hn-plate-width", `${width}px`);
    else style.removeProperty("--hn-plate-width");
  }

  /** The foot of the readouts' bar, or of the rail behind them where the bar has no box (a phone on its side). */
  private barBottom(): number {
    const bar = this.bar;
    if (!bar) return 0;
    if (bar.getClientRects().length > 0) return bar.getBoundingClientRect().bottom;
    // An upright phone lays the readouts out in its own two-row top (yard-hud.css): the column has its own place there.
    if (this.side?.matches !== true) return 0;
    let foot = 0;
    for (const item of bar.querySelectorAll<HTMLElement>(".hud__resource")) {
      if (item.matches(PURSE) || item.getClientRects().length === 0) continue;
      foot = Math.max(foot, item.getBoundingClientRect().bottom + parseFloat(getComputedStyle(item).marginBottom || "0"));
    }
    return foot;
  }

  /** What its old place set on it inline (Friends follows Map's column, `followMapColumn`) no longer applies. */
  private release(element: HTMLElement): void {
    for (const side of ["left", "right", "top", "bottom"] as const) element.style.removeProperty(side);
  }
}
