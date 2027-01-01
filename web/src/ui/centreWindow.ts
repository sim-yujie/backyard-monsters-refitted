/**
 * Middle windows (owner, 9 Nov 2026, option A).
 *
 * On a computer the game's windows open in the true middle of the screen, as
 * the pop-ups do and as Flash did, instead of some docked right, some left
 * and some at the top. One shared piece does it for all of them:
 *
 * - **Where.** {@link CENTRE_WINDOW_CLASS} on the window's `.panel`; ui.css
 *   centres it on both axes in the band between the HUD and the dock row.
 *   Each window keeps its own width, and its own height through
 *   `--centre-height` (else it fits its content), never taller than the band.
 *   A phone, upright or on its side, keeps each window's own sheet.
 * - **Clear of the HUD.** The band's top is measured too: the HUD's
 *   bottom, plus what of the window sticks up above its frame (the painted
 *   name plate and close X), plus {@link CENTRE_TOP_GAP}.
 * - **Clear of the dock, unless that makes it unusable** (tester, 9 Nov).
 *   The band's bottom is measured, not guessed: {@link fitCentreWindow}
 *   keeps the window above the top of every dock button under it (More,
 *   Monsters, Build, Collect all, Main yard, Map, Friends, their words
 *   and badges, in either look), and narrows a window that would reach the
 *   button column under the HUD's right end (Events), close X included. A
 *   window short of room gets shorter, its body scrolling, but never below
 *   its own minimum (`--centre-min-width`, `--centre-min-height` in its
 *   CSS; the Monsters screen and Build have one): rather than that it
 *   covers the Events column, or reaches down over the dock buttons it
 *   needs to (drawn above them; the dock is not used while a middle window
 *   is open). Its close X stays on the screen.
 * - **Notices stay readable.** While a middle window is open the yard's
 *   notices (a claim's "Day 1 claimed") hang just under its title bar rather
 *   than on it, so the name plate and close X stay in sight. Nothing moves to
 *   make room: the window keeps its place and the notice covers the top of
 *   its body until it goes.
 * - **One at a time.** {@link centreWindow} gives the window an `opened` and
 *   a `closed` to call; opening one closes the middle window open before it.
 * - **The building panel makes way.** {@link onCentreWindowOpen} tells the
 *   yard, which closes its building panel, as the Build menu always did.
 *
 * - **Small building cards stand at the side** (owner, 22 Dec 2026, beta 13:
 *   the card in the middle hid the building it was about). A window that
 *   sets {@link SIDE_ATTRIBUTE} (`BuildingWindow`: the Upgrade card and every
 *   building with no job) is a middle window in every other way, one at a
 *   time and clear of the HUD and the dock, but stands against the right
 *   side, beside the button column, or against the left where the right
 *   would cover its building ({@link pickSide}). The yard's notices hang in
 *   the yard left free beside it. The monster jobs stay in the middle.
 *
 * Besides those, only a few things stay at the side on purpose: the Yard
 * Planner's tools, world chat, the attack screen's tools and a friend's
 * building's help panel. None of them uses this.
 */

/** The class ui.css centres a window by. */
export const CENTRE_WINDOW_CLASS = "panel--centre";

/** On a middle window that stands at a side: which one (ui.css places it). A phone's sheets ignore it. */
export const SIDE_ATTRIBUTE = "data-side";
export type WindowSide = "left" | "right";

/** A middle window's link to the shared piece. */
export interface CentreWindow {
  /** Call as the window shows: closes the middle window open before it. */
  opened(): void;
  /** Call as the window shuts or hides. */
  closed(): void;
}

interface Entry {
  readonly element: HTMLElement;
  readonly close: () => void;
}

let current: Entry | null = null;
const listeners = new Set<() => void>();

/** Still on the page and not hidden: a scene left without closing its windows leaves stale ones. */
const shown = (element: HTMLElement): boolean => element.isConnected && !element.hidden;

/** A box in px from the overlay layer's top-left corner. */
export interface Box {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

/** Where a middle window may go, as {@link fitCentreWindow} works it out. */
export interface CentreFit {
  /** A cap on the window's width in px, or null when its own width is kept. */
  readonly maxWidth: number | null;
  /** The px kept free under the window: from the layer's bottom to the window's lowest edge. */
  readonly bottom: number;
  /** Whether, to keep its minimum size, the window covers the Events column or dock buttons. */
  readonly over: boolean;
}

/** What {@link fitCentreWindow} knows of the window beyond its width. */
export interface CentreLimits {
  /** The band's top in px from the layer's top, when measured; without it no minimum height applies. */
  readonly top?: number | undefined;
  /** The narrowest the window may be made (never more than its own width). */
  readonly minWidth?: number;
  /** The shortest the band may leave the window. */
  readonly minHeight?: number;
}

/** Between the window's bottom edge and the top of the dock button under it. */
export const CENTRE_DOCK_GAP = 12;
/** Between the window's side and the button column under the HUD: the close X hangs ~16px out. */
export const CENTRE_SIDE_GAP = 28;
/** Under the window when no dock button is below it. */
export const CENTRE_MIN_BOTTOM = 16;
/** Between the HUD's bottom and the highest part of the window (its name plate or close X). */
export const CENTRE_TOP_GAP = 6;
/** A dock button this near the window's side counts as under it. */
const OVERLAP_SLACK = 8;

/**
 * Where a window `width` px wide may go in a `layer` holding the dock's
 * buttons at `buttons`. A button in the top half of the layer near its left
 * or right edge (Events, under the HUD) is a side column: the window is
 * narrowed to stay clear of it, by the same on both sides so it stays
 * centred, but not below `limits.minWidth`; wider than that, it covers the
 * column. A button in the bottom half is the dock row: the window's bottom
 * stays above the top of every one under it, unless that leaves less than
 * `limits.minHeight` under `limits.top`. Then it stops above the first
 * button down that leaves it that much (or at the layer's foot), covering
 * the ones above that line.
 */
export const fitCentreWindow = (
  layer: { readonly width: number; readonly height: number },
  width: number,
  buttons: readonly Box[],
  limits: CentreLimits = {},
): CentreFit => {
  const { row, leftColumn, rightColumn } = sortButtons(layer, buttons);
  const side = Math.max(leftColumn, rightColumn);
  const clear = side > 0 ? Math.max(0, Math.floor(layer.width - 2 * (side + CENTRE_SIDE_GAP))) : Infinity;
  const floor = Math.min(width, limits.minWidth ?? 0);
  const kept = Math.min(width, Math.max(clear, floor));
  const left = (layer.width - kept) / 2;
  const right = left + kept;
  const { edge, over } = bottomEdge(layer, left, right, row, limits);
  return {
    maxWidth: kept < width ? kept : null,
    bottom: Math.ceil(layer.height - edge),
    over: kept > clear || over,
  };
};

/** The lowest a window from `left` to `right` may reach, and whether it covers a dock button there. */
const bottomEdge = (
  layer: { readonly height: number },
  left: number,
  right: number,
  row: readonly Box[],
  limits: CentreLimits,
): { readonly edge: number; readonly over: boolean } => {
  // Each dock button under the window: the lowest its bottom edge may come to stay clear of it.
  const lines = row
    .filter((box) => box.right > left - OVERLAP_SLACK && box.left < right + OVERLAP_SLACK)
    .map((box) => box.top - CENTRE_DOCK_GAP);
  const lowest = limits.top !== undefined && limits.minHeight ? limits.top + limits.minHeight : -Infinity;
  let edge = layer.height - CENTRE_MIN_BOTTOM;
  for (const line of lines) if (line >= lowest) edge = Math.min(edge, line);
  return { edge, over: lines.some((line) => line < edge) };
};

/** Where a window at the side may go, as {@link fitSideWindow} works it out. */
export interface SideFit {
  /** The px kept free between the window and its side of the layer: past the button column, if any. */
  readonly inset: number;
  /** As {@link CentreFit.bottom}. */
  readonly bottom: number;
}

/** Between a window at the side and that edge of the screen when no button column stands there: the close X hangs ~16px out. */
export const SIDE_EDGE_GAP = 20;

const sideInset = (column: number): number => (column > 0 ? Math.ceil(column) + CENTRE_SIDE_GAP : SIDE_EDGE_GAP);

/**
 * Where a window `width` px wide goes against `side` of a `layer` holding the
 * dock's `buttons`: beside the button column there, its bottom clear of the
 * dock row as {@link fitCentreWindow} keeps it.
 */
export const fitSideWindow = (
  layer: { readonly width: number; readonly height: number },
  width: number,
  buttons: readonly Box[],
  side: WindowSide,
  limits: CentreLimits = {},
): SideFit => {
  const { row, leftColumn, rightColumn } = sortButtons(layer, buttons);
  const inset = sideInset(side === "right" ? rightColumn : leftColumn);
  const left = side === "right" ? layer.width - inset - width : inset;
  return { inset, bottom: Math.ceil(layer.height - bottomEdge(layer, left, left + width, row, limits).edge) };
};

/** The dock's buttons by where they stand: the row at the foot, and how far each side's column reaches in. */
const sortButtons = (
  layer: { readonly width: number; readonly height: number },
  buttons: readonly Box[],
): { readonly row: readonly Box[]; readonly leftColumn: number; readonly rightColumn: number } => {
  const row: Box[] = [];
  let leftColumn = 0;
  let rightColumn = 0;
  for (const box of buttons) {
    const middleX = (box.left + box.right) / 2;
    if ((box.top + box.bottom) / 2 >= layer.height / 2) row.push(box);
    else if (middleX > (layer.width * 3) / 4) rightColumn = Math.max(rightColumn, layer.width - box.left);
    else if (middleX < layer.width / 4) leftColumn = Math.max(leftColumn, box.right);
  }
  return { row, leftColumn, rightColumn };
};

/**
 * The dock's buttons as laid out in the yard (not the More fan's bubbles, which fold away).
 * The new HUD's top-left row (the switcher, "?", the hourglass; HudArranger) is not one: a
 * middle window may stand over it, as it stood over the "?" and the hourglass there before
 * (kept clear of it, a 980 px wide window was squeezed to 290 px between it and the column).
 */
const DOCK_BUTTONS = [
  ":scope > .yard-dock > :not(.yard-dock__left, .yard-dock__right, .yard-menu, .hud-new__row)",
  ":scope > .yard-dock > .yard-dock__left > *",
  ":scope > .yard-dock > .yard-dock__right > *",
  ":scope > .friends-button",
].join(", ");

/**
 * The same, with the new HUD's bottom-right cluster button by button: as one
 * box it reaches left of Map over the empty corner above Map, Friends and
 * More, and stopped a window that fits its content there (the Monster
 * Bunker ended 150 px above Map at 1280x720, window sheet 19 Dec 2026). Used
 * for a window with no minimum height; one with a minimum (Hatchery, Build,
 * Friends...) keeps the cluster as one box, which it has always covered,
 * and its inside is laid out for that.
 */
const DOCK_BUTTONS_SPLIT = [
  ":scope > .yard-dock > :not(.yard-dock__left, .yard-dock__right, .yard-menu, .hud-new__row, .hud-new__corner)",
  ":scope > .yard-dock > .yard-dock__left > *",
  ":scope > .yard-dock > .yard-dock__right > *",
  ":scope > .yard-dock > .hud-new__corner > *",
  ":scope > .friends-button",
].join(", ");

/** The badges that sit on a button's rim, partly outside its box. */
const BADGES = "[class*='__badge'], [class*='__count']";

const visibleBox = (element: Element): DOMRect | null => {
  const box = element.getBoundingClientRect();
  if (box.width <= 0 || box.height <= 0) return null;
  return getComputedStyle(element).visibility === "hidden" ? null : box;
};

/** Each dock button's box with its badges, from the layer's corner. */
const dockBoxes = (layer: HTMLElement, origin: DOMRect, split = false): Box[] => {
  const boxes: Box[] = [];
  for (const button of layer.querySelectorAll(split ? DOCK_BUTTONS_SPLIT : DOCK_BUTTONS)) {
    const box = visibleBox(button);
    if (!box) continue;
    let { left, top, right, bottom } = box;
    for (const badge of button.querySelectorAll(BADGES)) {
      if (badge.closest(".bubble-menu__fan")) continue;
      const rim = visibleBox(badge);
      if (!rim) continue;
      left = Math.min(left, rim.left);
      top = Math.min(top, rim.top);
      right = Math.max(right, rim.right);
      bottom = Math.max(bottom, rim.bottom);
    }
    boxes.push({
      left: left - origin.left,
      top: top - origin.top,
      right: right - origin.left,
      bottom: bottom - origin.top,
    });
  }
  return boxes;
};

/** The yard's HUD across the top (`ui/Hud.ts`). */
const HUD = ".hud--corner";

/**
 * The band's top in px from the layer's top: under the HUD's bottom by what
 * sticks up above the window's frame (the painted name plate, the close X)
 * and {@link CENTRE_TOP_GAP}. Undefined without the HUD: ui.css's own top.
 */
const centreTop = (element: HTMLElement, origin: DOMRect): number | undefined => {
  const hud = document.querySelector(HUD);
  const bar = hud ? visibleBox(hud) : null;
  if (!bar) return undefined;
  const frame = element.getBoundingClientRect();
  let highest = frame.top;
  for (const part of element.querySelectorAll(":scope > .panel__titlebar > *")) {
    const box = visibleBox(part);
    if (box) highest = Math.min(highest, box.top);
  }
  return Math.ceil(bar.bottom - origin.top + (frame.top - highest) + CENTRE_TOP_GAP);
};

/** A window's own px length from its CSS (`--centre-min-width: 1200px`), or 0. */
const lengthOf = (element: HTMLElement, name: string): number => {
  const value = Number.parseFloat(getComputedStyle(element).getPropertyValue(name));
  return Number.isFinite(value) && value > 0 ? value : 0;
};

/** The boxes a middle window's content scrolls in: its body, a tab's own scroll box inside it, or the building card's. */
const SCROLL_BOXES = ".panel__body, .tab-scroll, .building-window__upgrade";

const scrolls = (box: Element): boolean => /^(auto|scroll)$/.test(getComputedStyle(box).overflowY);

/**
 * How tall the window would be with nothing scrolled out of sight: its
 * height now plus what its scroll boxes hide (the outermost of each, so a
 * box inside another is not counted twice).
 */
export const contentHeight = (element: HTMLElement): number => {
  const counted: Element[] = [];
  let hidden = 0;
  for (const box of element.querySelectorAll(SCROLL_BOXES)) {
    const extra = box.scrollHeight - box.clientHeight;
    if (extra <= 0 || !scrolls(box) || counted.some((outer) => outer.contains(box))) continue;
    counted.push(box);
    hidden += extra;
  }
  return element.offsetHeight + hidden;
};

/**
 * Its minimum height: `--centre-min-height`, or for a window whose CSS sets
 * `--centre-min-content: 1` (the Hatch tab) at least its whole content. Such
 * a window stops above the dock only where all of it fits there, and else
 * reaches down over the dock rather than scroll. Without it the Hatch tab
 * stopped above the corner cluster's top (Collect all) on a 1919x919 screen
 * and scrolled its last row and Add out of sight (ZxCristian, 19 Dec 2026),
 * though below the cluster there was room enough.
 */
const minHeightOf = (element: HTMLElement): number => {
  const own = lengthOf(element, "--centre-min-height");
  return lengthOf(element, "--centre-min-content") > 0 ? Math.max(own, contentHeight(element)) : own;
};

/**
 * For a window that counts its content: the parts in its scroll boxes,
 * watched so the window is laid out again when they grow inside a window
 * already capped (which keeps its size, so no resize of its own is heard).
 */
const contentParts = (element: HTMLElement): Element[] =>
  lengthOf(element, "--centre-min-content") > 0
    ? [...element.querySelectorAll(SCROLL_BOXES)].flatMap((box) => [...box.children])
    : [];

/** Hangs the yard's notices under the window's title bar, not on it. */
const hangNotices = (element: HTMLElement, layer: HTMLElement, origin: DOMRect): void => {
  const bar = element.querySelector(":scope > .panel__titlebar");
  const head = (bar ?? element).getBoundingClientRect();
  const under = bar ? head.bottom : head.top + 48;
  layer.style.setProperty("--centre-notice-top", `${Math.round(under - origin.top + 8)}px`);
};

/** The narrowest a notice beside a window at the side is still easy to read in. */
const SIDE_NOTICE_MIN = 260;

/** Where the yard's notices hang beside a window at the side (ui.css): the middle of the yard left free, and its width. */
const SIDE_NOTICES = ["--side-notice-x", "--side-notice-room"] as const;

const sideOf = (element: HTMLElement): WindowSide | null => {
  const side = element.getAttribute(SIDE_ATTRIBUTE);
  return side === "left" || side === "right" ? side : null;
};

/** The box under the profile chip (the yard switcher, "?", the hourglass) a window on the left stands under when it fits. */
const TOP_LEFT_BOX = ":scope > .yard-dock > .hud-new__row";
/** What the box's painted frame stands out below its buttons (hud-new.css `--hn-box-pad`). */
const TOP_LEFT_FRAME = 12;

/**
 * Places a window at the side: under the HUD, beside the button column on
 * that side and clear of the dock as far as its minimum height lets it. On
 * the left it starts under the yard switcher where all of it fits there.
 */
const layoutSideWindow = (element: HTMLElement, layer: HTMLElement, origin: DOMRect, side: WindowSide): void => {
  const style = element.style;
  const buttons = dockBoxes(layer, origin, true);
  const minHeight = lengthOf(element, "--centre-min-height");
  let top = centreTop(element, origin);
  if (side === "left" && top !== undefined) {
    const box = layer.querySelector(TOP_LEFT_BOX);
    const row = box ? visibleBox(box) : null;
    const hud = document.querySelector(HUD);
    if (row && hud) {
      const under = top + Math.max(0, Math.ceil(row.bottom + TOP_LEFT_FRAME - hud.getBoundingClientRect().bottom));
      if (under + contentHeight(element) + CENTRE_MIN_BOTTOM <= origin.height) top = under;
    }
  }
  if (top === undefined) style.removeProperty("--centre-top");
  else style.setProperty("--centre-top", `${top}px`);
  const width = element.offsetWidth;
  const fit = fitSideWindow(origin, width, buttons, side, { top, minHeight });
  style.setProperty("--centre-bottom", `${fit.bottom}px`);
  style.setProperty("--side-inset", `${fit.inset}px`);
  // The notices: in the middle of what the window (and the open chat) leaves of the yard, or
  // under its title bar where that is too narrow to read them in.
  const chat = layer.querySelector(":scope > .chat-box--open");
  const chatRight = chat ? (visibleBox(chat)?.right ?? origin.left) - origin.left : 0;
  const from = side === "right" ? chatRight : fit.inset + width;
  const to = side === "right" ? origin.width - fit.inset - width : origin.width - sideInset(sortButtons(origin, buttons).rightColumn);
  const room = Math.round(to - from) - 2 * SIDE_EDGE_GAP;
  if (room < SIDE_NOTICE_MIN) {
    hangNotices(element, layer, origin);
    return;
  }
  layer.style.setProperty("--side-notice-x", `${Math.round((from + to) / 2)}px`);
  layer.style.setProperty("--side-notice-room", `${room}px`);
  layer.style.removeProperty("--centre-notice-top");
};

/** Yard kept between a building and the card about it, and the screen's other edge: its art stands wider than its footprint. */
const SIGHT_GAP = 28;

/**
 * Stands `element` at the right (owner, 31 Dec 2026: always there, the yard
 * slides over instead). Call before `opened()`; {@link clearSide} puts it
 * back in the middle.
 */
export const standAtSide = (element: HTMLElement): void => element.setAttribute(SIDE_ATTRIBUTE, "right");

/** What the yard has to give a card at the right: how far the building goes left, and how much of the screen the card takes, px. */
export interface SideRoom {
  readonly shift: number;
  readonly taken: number;
}

/**
 * How far something on the yard from `about.left` to `about.right` must go
 * left to be clear of a card `width` px wide at the right; never past `free`,
 * the left end of the yard in sight. 0 where it is clear already.
 */
export const shiftClear = (
  layerWidth: number,
  width: number,
  insetRight: number,
  free: number,
  about: { readonly left: number; readonly right: number },
): number => {
  const over = about.right + SIGHT_GAP - (layerWidth - insetRight - width);
  return Math.max(0, Math.min(over, about.left - free - SIGHT_GAP));
};

/**
 * {@link shiftClear} for `element` as it stands on the page, `about` in px
 * from the page's left edge; null on a phone, where the card is a sheet.
 */
export const sideRoom = (element: HTMLElement, about: { readonly left: number; readonly right: number }): SideRoom | null => {
  const layer = element.parentElement;
  if (!layer || !centredLayout()) return null;
  const origin = layer.getBoundingClientRect();
  const { leftColumn, rightColumn } = sortButtons(origin, dockBoxes(layer, origin, true));
  const inset = sideInset(rightColumn);
  const chat = layer.querySelector(":scope > .chat-box--open");
  const free = Math.max(leftColumn, chat ? (visibleBox(chat)?.right ?? origin.left) - origin.left : 0);
  const width = element.offsetWidth;
  return {
    shift: shiftClear(origin.width, width, inset, free, { left: about.left - origin.left, right: about.right - origin.left }),
    taken: inset + width + SIGHT_GAP,
  };
};

export const clearSide = (element: HTMLElement): void => element.removeAttribute(SIDE_ATTRIBUTE);

/**
 * Places the open middle window clear of the HUD, the dock and the Events
 * column as far as its minimum size lets it (`--centre-top`, `max-width`
 * and ui.css's `--centre-bottom`, inline on the window) and tells ui.css
 * where the yard's notices go (`--centre-notice-top` on the layer). A
 * phone's sheets, and a scene without the yard's dock, keep ui.css's own
 * places.
 */
const layoutCentreWindow = (element: HTMLElement): void => {
  const layer = element.parentElement;
  if (!layer || !shown(element)) return;
  const style = element.style;
  style.removeProperty("max-width");
  style.removeProperty("--side-inset");
  for (const name of SIDE_NOTICES) layer.style.removeProperty(name);
  if (!centredLayout() || layer.querySelector(":scope > .yard-dock") === null) {
    style.removeProperty("--centre-top");
    style.removeProperty("--centre-bottom");
    layer.style.removeProperty("--centre-notice-top");
    return;
  }
  const origin = layer.getBoundingClientRect();
  if (origin.width <= 0 || origin.height <= 0) return;
  const side = sideOf(element);
  if (side) {
    layoutSideWindow(element, layer, origin, side);
    return;
  }
  const top = centreTop(element, origin);
  if (top === undefined) style.removeProperty("--centre-top");
  else style.setProperty("--centre-top", `${top}px`);
  const minHeight = minHeightOf(element);
  const fit = fitCentreWindow(origin, element.offsetWidth, dockBoxes(layer, origin, minHeight === 0), {
    top,
    minWidth: lengthOf(element, "--centre-min-width"),
    minHeight,
  });
  if (fit.maxWidth !== null) style.maxWidth = `${fit.maxWidth}px`;
  style.setProperty("--centre-bottom", `${fit.bottom}px`);
  hangNotices(element, layer, origin);
};

/* The open window is laid out again as it or the screen changes size (a tab
   change, its content loading, the browser resized), and as its own
   attributes change (a tab's `data-tab` widening it): a window capped by
   `max-width` keeps its size when its CSS widens it, so no resize is heard. */
let watcher: ResizeObserver | null = null;
let marks: MutationObserver | null = null;
let watched: HTMLElement | null = null;
let resizeHeard = false;
/** The content parts watched for the open window (`contentParts`). */
const parts = new Set<Element>();

/** Watches the window's content parts not yet watched (a tab change brings new ones). */
const watchParts = (element: HTMLElement): void => {
  if (!watcher || watched !== element) return;
  for (const part of contentParts(element)) {
    if (parts.has(part)) continue;
    parts.add(part);
    watcher.observe(part);
  }
};

const relayout = (): void => {
  if (!current) return;
  layoutCentreWindow(current.element);
  watchParts(current.element);
};

/** Its own inline style is what the layout writes: only another attribute counts. */
const remark = (changes: MutationRecord[]): void => {
  if (changes.some((change) => change.attributeName !== "style")) relayout();
};

const watch = (element: HTMLElement): void => {
  if (typeof window === "undefined") return;
  if (!resizeHeard) {
    window.addEventListener("resize", relayout);
    resizeHeard = true;
  }
  if (watched === element) return;
  if (watched) unwatch(watched);
  if (typeof ResizeObserver !== "undefined") {
    watcher ??= new ResizeObserver(relayout);
    watcher.observe(element);
  }
  if (typeof MutationObserver !== "undefined") {
    marks ??= new MutationObserver(remark);
    marks.observe(element, { attributes: true });
  }
  watched = element;
  watchParts(element);
};

const unwatch = (element: HTMLElement): void => {
  if (watched !== element) return;
  watcher?.unobserve(element);
  for (const part of parts) watcher?.unobserve(part);
  parts.clear();
  marks?.disconnect();
  watched = null;
};

/**
 * Makes `element` a middle window: adds the class and returns its
 * `opened`/`closed`. `close` is how another window's opening shuts this one.
 */
export const centreWindow = (element: HTMLElement, close: () => void): CentreWindow => {
  element.classList.add(CENTRE_WINDOW_CLASS);
  const entry: Entry = { element, close };
  return {
    opened() {
      const before = current;
      current = entry;
      if (before && before !== entry && shown(before.element)) before.close();
      for (const listener of [...listeners]) listener();
      layoutCentreWindow(element);
      watch(element);
    },
    closed() {
      if (current === entry) current = null;
      unwatch(element);
    },
  };
};

/** Hears every middle window's opening (the yard closes its building panel). Returns the unsubscribe. */
export const onCentreWindowOpen = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/** Closes the open middle window, if any (a building's panel opening). */
export const closeCentreWindow = (): void => {
  const open = current;
  current = null;
  if (open && shown(open.element)) open.close();
};

/** The open middle window's element, or null. */
export const openCentreWindow = (): HTMLElement | null =>
  current && shown(current.element) ? current.element : null;

/** The screens ui.css centres middle windows on: not a phone, upright or on its side. */
export const CENTRED_LAYOUT_QUERY = "(min-width: 620.02px) and (min-height: 500.02px)";

/**
 * Whether windows open in the middle here. A phone keeps its sheets, and
 * with them its old ways: a monster building's click still opens its tab
 * over the panel, which waits under the sheet. True where nothing can tell
 * (a test's page without `matchMedia`).
 */
export const centredLayout = (): boolean =>
  typeof window.matchMedia !== "function" || window.matchMedia(CENTRED_LAYOUT_QUERY).matches;
