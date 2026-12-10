/**
 * A window's title always reads in full on its sign (owner, 10 Dec 2026:
 * "Why do some of the titles clip on mobile?").
 *
 * The sign (skin.css `.panel__title`) is one line, as wide as its words but
 * never wider than the window, and cut its words with "…" when they did not
 * fit: "Your worker struck g…" on a phone's 300px pop-up. A title that does
 * not fit now steps down instead, in skin.css:
 *   1. `small`: the words a step smaller, still one line;
 *   2. `wrap`: that smaller size on two lines, the sign keeping its height.
 * A title that fits is left exactly as it was, so a computer's or an iPad's
 * windows look the same as before.
 */

/** The step a title is on, on its `data-title-fit` (none: as drawn). */
export type TitleFit = "small" | "wrap";

/**
 * The steps, in order: how the words lie and their size against the size the
 * window's own style gives them (21-22px on a computer, 16px on a phone). A
 * step down is about one size smaller; the last two are for a title that two
 * lines of the smaller size still cannot hold (a long name on a narrow pop-up).
 */
const STEPS: readonly { readonly fit: TitleFit; readonly scale: number }[] = [
  { fit: "small", scale: 0.86 },
  { fit: "wrap", scale: 0.86 },
  { fit: "wrap", scale: 0.74 },
  { fit: "wrap", scale: 0.64 },
];

/** Never smaller than this, however long the words. */
const SMALLEST_PX = 12;

/**
 * More than two lines: the words' own box (a Range's) is taller than two lines
 * of glyphs, about 2.25em; three are about 3.3em. The sign's box alone cannot
 * tell: Classic's ribbon on a computer is 58px tall, room for three lines,
 * but its red band holds two (`Defence replay: / yardtester_long / name`).
 */
const pastTwoLines = (title: HTMLElement): boolean => {
  const range = typeof document.createRange === "function" ? document.createRange() : null;
  if (!range || typeof range.getBoundingClientRect !== "function") return false;
  range.selectNodeContents(title);
  const size = parseFloat(title.style.fontSize);
  return Number.isFinite(size) && range.getBoundingClientRect().height > size * 2.8;
};

/**
 * Words wider than their box, or, on two lines, taller than it or than two
 * lines. One line is only measured across: a Classic sign nudged down 3px
 * (`.friends-window`) sticks out of its box's foot by design.
 */
const overflows = (title: HTMLElement): boolean =>
  title.scrollWidth > title.clientWidth + 1 ||
  (title.dataset["titleFit"] === "wrap" && (title.scrollHeight > title.clientHeight + 1 || pastTwoLines(title)));

/**
 * Puts the title on the first step its words fit at, measuring each from the
 * window's own size up. Not drawn (a closed or hidden window) leaves it as drawn.
 */
export const fitTitle = (title: HTMLElement): TitleFit | null => {
  delete title.dataset["titleFit"];
  title.style.removeProperty("font-size");
  if (title.clientWidth === 0 || !overflows(title)) return null;
  const full = parseFloat(getComputedStyle(title).fontSize);
  if (!Number.isFinite(full) || full <= 0) return null;
  let last: TitleFit | null = null;
  for (const step of STEPS) {
    title.dataset["titleFit"] = step.fit;
    title.style.fontSize = `${Math.max(SMALLEST_PX, Math.round(full * step.scale))}px`;
    last = step.fit;
    if (!overflows(title)) break;
  }
  return last;
};

/**
 * Fits the title now and again whenever its box changes size: it is drawn
 * (a window opens with no size), the screen turns, or the display font loads.
 * Returns the way to stop.
 */
export const watchTitle = (title: HTMLElement): (() => void) => {
  if (typeof ResizeObserver === "undefined") return () => undefined;
  // Fitting keeps the box's size (its width is the window's cap on every
  // step), so the observer does not fire again for its own change.
  const observer = new ResizeObserver(() => fitTitle(title));
  observer.observe(title);
  let stopped = false;
  void document.fonts?.ready.then(() => {
    if (!stopped && title.isConnected) fitTitle(title);
  });
  return () => {
    stopped = true;
    observer.disconnect();
  };
};
