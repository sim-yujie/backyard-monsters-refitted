import { expect, test, type Page } from "@playwright/test";
import { closeAll } from "./game";
import type { Profile } from "./profiles";

/**
 * Frostmaw's scene lock (web/src/ui/yard/WeatherLock.ts, owner 10 Dec 2026):
 * the "Weather anomaly detected / Stay indoors!" banner over the greyed yard,
 * put on the sandbox yard by `__weatherLockPreview()` (a sandbox plays no
 * scene). The owner's iPhone showed the lock without its banner (10 Dec
 * 2026), so on every screen the banner must be wholly on the screen, drawn
 * (nothing on its way to the page faded, hidden or folded away), the top
 * thing at its middle and its corners, in the middle of the screen (owner,
 * 10 Dec 2026: it may stand over the greyed buttons, but not over the zoom
 * rail, which stays usable), with its close X wholly on the screen, at least
 * 44 px, the top thing at its middle and not inert. A tap on the X takes the
 * banner away and leaves the yard locked and greyed — tapped with a real
 * finger on every touch profile (banner-tap, 10 Dec 2026), because the mouse
 * click this check used before worked while the owner's iPhone could not
 * close the sign at all.
 *
 * The X must also SIT ON the card, as every window's does (owner, 10 Dec
 * 2026: on his phone it floated off the corner, "the cancel button is
 * horrendous"): its middle inside the card and most of it over the card.
 */

const TOLERANCE = 1;
/** How far the card's middle may sit from the screen's (rounding, an odd border). */
const CENTRE_SLACK = 3;
/** A finger's target (Apple's 44 pt). */
const MIN_TAP = 44;
/**
 * How much of the close disc must rest on the card, so it reads as the card's
 * own and not as a loose button beside it. A window's disc (skin.css: 46 px,
 * 12 px above and 8 px past its frame) rests 61% on its window; the banner's
 * at the same spot rests 60%. Below half it starts to float.
 */
const MIN_X_ON_CARD = 0.5;

/**
 * The X must hold still, drawn and the same button, untouched, for this long
 * before it is tapped (banner-stable, 10 Dec 2026): a finger cannot hit a
 * button that slides, blinks or is swapped for a new one between frames.
 */
const STILL_MS = 1_000;
/** The fewest frames that make "held still" mean anything. */
const STILL_FRAMES = 3;
/**
 * How long the page may take to draw those frames. Headless WebKit draws
 * without a graphics card, and the first frames after the lock goes up are
 * slow there (greying a dozen doors and blurring under the card: 2-3 s a
 * frame on a busy CI runner at 768x1024, which is what timed out the old
 * `locator.click` in CI run 48550711842 while the X itself never moved).
 * Slow frames are reported, not failed; no frames at all is a hung page.
 */
const STILL_CAP_MS = 20_000;

/** What the banner must not cover, by the selector the yard draws each with: the one part still usable under the lock. */
const KEEP_CLEAR: Readonly<Record<string, string>> = {
  "zoom rail": ".yard-viewtools--rail",
};

interface Args {
  readonly tolerance: number;
  readonly centreSlack: number;
  readonly minTap: number;
  readonly minXOnCard: number;
  readonly keepClear: Readonly<Record<string, string>>;
}

interface Report {
  readonly problems: string[];
  readonly notes: string[];
}

const measure = ({ tolerance, centreSlack, minTap, minXOnCard, keepClear }: Args): Report => {
  const fmt = (b: DOMRect): string =>
    `${Math.round(b.left)},${Math.round(b.top)} to ${Math.round(b.right)},${Math.round(b.bottom)}`;
  const shown = (element: Element): boolean => element.getClientRects().length > 0;
  const wrap = document.querySelector<HTMLElement>(".weather-lock");
  const card = wrap?.querySelector<HTMLElement>(".weather-lock__card");
  if (!wrap || !card || !shown(card)) return { problems: ["the banner is not on the page"], notes: [] };
  const problems: string[] = [];
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const c = card.getBoundingClientRect();
  if (c.left < -tolerance || c.top < -tolerance || c.right > vw + tolerance || c.bottom > vh + tolerance)
    problems.push(`the banner runs off the screen (${fmt(c)} on ${vw}x${vh})`);
  if (c.width < 120 || c.height < 40) problems.push(`the banner is squashed (${fmt(c)})`);
  const dx = (c.left + c.right) / 2 - vw / 2;
  const dy = (c.top + c.bottom) / 2 - vh / 2;
  if (Math.abs(dx) > centreSlack || Math.abs(dy) > centreSlack)
    problems.push(`the banner is not in the middle of the screen (${Math.round(dx)}, ${Math.round(dy)} px off)`);
  const close = wrap.querySelector<HTMLElement>(".weather-lock__close");
  const xr = close?.getBoundingClientRect();
  if (!close || !xr || !shown(close)) problems.push("the banner has no close X");
  else {
    if (!(close.getAttribute("aria-label") ?? "").startsWith("Close")) problems.push("the X's name does not start with Close");
    if (xr.width < minTap - tolerance || xr.height < minTap - tolerance)
      problems.push(`the X is ${Math.round(xr.width)}x${Math.round(xr.height)} px, under ${minTap}`);
    if (xr.left < -tolerance || xr.top < -tolerance || xr.right > vw + tolerance || xr.bottom > vh + tolerance)
      problems.push(`the X runs off the screen (${fmt(xr)})`);
    // On the corner, not floating beside it: its middle on the card, most of it over the card.
    const onX = Math.max(0, Math.min(c.right, xr.right) - Math.max(c.left, xr.left));
    const onY = Math.max(0, Math.min(c.bottom, xr.bottom) - Math.max(c.top, xr.top));
    const on = (onX * onY) / Math.max(1, xr.width * xr.height);
    if (on < minXOnCard)
      problems.push(
        `the X floats off the banner: only ${Math.round(on * 100)}% of it is on the card (want ${Math.round(minXOnCard * 100)}%+), X ${fmt(xr)} against ${fmt(c)}`,
      );
    const mx = (xr.left + xr.right) / 2;
    const my = (xr.top + xr.bottom) / 2;
    if (mx < c.left - tolerance || mx > c.right + tolerance || my < c.top - tolerance || my > c.bottom + tolerance)
      problems.push(`the X's middle (${Math.round(mx)},${Math.round(my)}) is outside the card ${fmt(c)}`);
    if (close.closest("[inert]")) problems.push("the X is inert");
    if (getComputedStyle(close).pointerEvents === "none") problems.push("the X takes no taps (pointer-events: none)");
    const top = document.elementFromPoint((xr.left + xr.right) / 2, (xr.top + xr.bottom) / 2);
    if (!top || !close.contains(top))
      problems.push(`something covers the X: ${top ? `.${[...top.classList].join(".") || top.tagName}` : "nothing"}`);
  }
  for (const line of card.querySelectorAll<HTMLElement>(".weather-lock__kicker, .weather-lock__title")) {
    const l = line.getBoundingClientRect();
    if (l.width === 0 || l.right > c.right + tolerance || l.left < c.left - tolerance)
      problems.push(`"${line.textContent}" is cut (${fmt(l)} in ${fmt(c)})`);
  }
  // Drawn: nothing from the card up to the page faded, hidden, folded or moved off by a transform.
  for (let node: HTMLElement | null = card; node; node = node.parentElement) {
    const style = getComputedStyle(node);
    const name = node.id ? `#${node.id}` : `.${[...node.classList].join(".") || node.tagName}`;
    if (Number(style.opacity) < 0.99) problems.push(`${name} is faded (opacity ${style.opacity})`);
    if (style.visibility !== "visible") problems.push(`${name} is ${style.visibility}`);
    if (style.display === "none") problems.push(`${name} is not displayed`);
    if (node === card && style.animationName !== "none")
      problems.push(`the card animates in (${style.animationName}): a phone may leave it at its first frame`);
  }
  if (wrap.closest("[inert]")) problems.push("the banner is inside an inert (greyed) part");
  // On top: the banner takes no taps (pointer-events: none), so lend it them for the look.
  const kept = [wrap.style.pointerEvents, card.style.pointerEvents];
  wrap.style.pointerEvents = "auto";
  card.style.pointerEvents = "auto";
  try {
    const inset = 6;
    const points: [string, number, number][] = [
      ["middle", (c.left + c.right) / 2, (c.top + c.bottom) / 2],
      ["top left", c.left + inset, c.top + inset],
      ["top right", c.right - inset, c.top + inset],
      ["bottom left", c.left + inset, c.bottom - inset],
      ["bottom right", c.right - inset, c.bottom - inset],
    ];
    for (const [where, x, y] of points) {
      if (x < 0 || y < 0 || x >= vw || y >= vh) continue;
      const top = document.elementFromPoint(x, y);
      // A corner under the X is the banner's own: the X hangs off the box
      // around the sign, not off the card, so it is a cousin of the card and
      // `card.contains` would call it a stranger (banner-tap, 10 Dec 2026).
      if (!top || !wrap.contains(top))
        problems.push(`something covers the banner's ${where}: ${top ? `.${[...top.classList].join(".") || top.tagName}` : "nothing"}`);
    }
  } finally {
    wrap.style.pointerEvents = kept[0] ?? "";
    card.style.pointerEvents = kept[1] ?? "";
  }
  const covered: string[] = [];
  for (const [name, selector] of Object.entries(keepClear)) {
    for (const other of document.querySelectorAll<HTMLElement>(selector)) {
      if (!shown(other)) continue;
      const o = other.getBoundingClientRect();
      const overlap =
        Math.min(c.right, o.right) - Math.max(c.left, o.left) > tolerance &&
        Math.min(c.bottom, o.bottom) - Math.max(c.top, o.top) > tolerance;
      if (overlap) covered.push(`${name} (${fmt(o)})`);
    }
  }
  if (covered.length > 0) problems.push(`the banner ${fmt(c)} covers ${covered.join(", ")}`);
  return { problems, notes: [`banner ${fmt(c)} on ${vw}x${vh}`] };
};

interface Still {
  readonly frames: number;
  readonly elapsed: number;
  readonly slowest: number;
  readonly problems: string[];
}

/** Watches the X every frame until it has held still long enough: where it moved, blinked or was swapped. */
const watchStill = ({ stillMs, minFrames, capMs }: { stillMs: number; minFrames: number; capMs: number }): Promise<Still> =>
  new Promise((resolve) => {
    const first = document.querySelector<HTMLElement>(".weather-lock__close");
    const where = (element: Element): string => {
      const r = element.getBoundingClientRect();
      return `${r.left.toFixed(1)},${r.top.toFixed(1)} ${r.width.toFixed(1)}x${r.height.toFixed(1)}`;
    };
    if (!first) {
      resolve({ frames: 0, elapsed: 0, slowest: 0, problems: ["the X went before it could be watched"] });
      return;
    }
    const start = where(first);
    const moved = new Set<string>();
    let swapped = 0;
    let gone = 0;
    let hidden = 0;
    let frames = 0;
    let slowest = 0;
    const t0 = performance.now();
    let last = t0;
    const tick = (): void => {
      const now = performance.now();
      slowest = Math.max(slowest, now - last);
      last = now;
      frames++;
      const x = document.querySelector<HTMLElement>(".weather-lock__close");
      if (!x) gone++;
      else {
        if (x !== first) swapped++;
        const at = where(x);
        if (at !== start) moved.add(at);
        const style = getComputedStyle(x);
        if (x.getClientRects().length === 0 || style.visibility !== "visible" || Number(style.opacity) < 0.99) hidden++;
      }
      const elapsed = now - t0;
      if ((elapsed >= stillMs && frames >= minFrames) || elapsed >= capMs) {
        const problems: string[] = [];
        if (gone > 0) problems.push(`the X left the page in ${gone} of ${frames} frames, untouched`);
        if (swapped > 0) problems.push(`the X was swapped for a new button in ${swapped} of ${frames} frames, untouched`);
        if (hidden > 0) problems.push(`the X was not drawn (hidden, faded or folded) in ${hidden} of ${frames} frames`);
        if (moved.size > 0)
          problems.push(`the X moved while untouched: from ${start} to ${[...moved].slice(0, 3).join("; ")}`);
        if (frames < minFrames)
          problems.push(`the page drew only ${frames} frames in ${Math.round(elapsed)} ms with the banner up (hung)`);
        resolve({ frames, elapsed: Math.round(elapsed), slowest: Math.round(slowest), problems });
        return;
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });

/** Shows the lock on the own yard, checks its banner, takes it away; a reason when there is no way to show it. */
export const checkWeatherLock = async (page: Page, profile: Profile): Promise<string | null> => {
  await closeAll(page);
  const placed = await page.evaluate(() => {
    const hook = (globalThis as Record<string, unknown>)["__weatherLockPreview"];
    if (typeof hook !== "function") return false;
    const remove = (hook as () => (() => void) | null)();
    (globalThis as Record<string, unknown>)["__weatherLockRemove"] = remove;
    return remove !== null;
  });
  if (!placed) return "no __weatherLockPreview hook (not a layout-check build) or no yard overlay";
  try {
    await page.waitForTimeout(500);
    const report = await page.evaluate(measure, {
      tolerance: TOLERANCE,
      centreSlack: CENTRE_SLACK,
      minTap: MIN_TAP,
      minXOnCard: MIN_X_ON_CARD,
      keepClear: KEEP_CLEAR,
    });
    // The X: the banner goes, the yard stays locked. With a REAL FINGER on a
    // touch screen, never a mouse click (banner-tap, 10 Dec 2026: the owner's
    // iPhone could not close the sign while the mouse click this check used
    // worked everywhere, so the check passed and a dead X shipped). A phone
    // sends `touchstart`/`touchend` and only then, if it decided the touch was
    // a plain tap, a `click`; a mouse sends the click straight away. Tapping
    // through the touch screen is the only way to tell the two apart.
    // Still first: the old check's `locator.click` waited for the same thing
    // (two frames alike) and timed out in CI with no word of why (banner-stable).
    if (report.problems.length === 0) {
      const still = await page.evaluate(watchStill, { stillMs: STILL_MS, minFrames: STILL_FRAMES, capMs: STILL_CAP_MS });
      report.problems.push(...still.problems);
      report.notes.push(`X watched over ${still.frames} frames in ${still.elapsed} ms, slowest frame ${still.slowest} ms`);
    }
    if (report.problems.length === 0) {
      const spot = await page.evaluate(() => {
        const close = document.querySelector(".weather-lock__close");
        if (!close) return null;
        const r = close.getBoundingClientRect();
        return { x: Math.round((r.left + r.right) / 2), y: Math.round((r.top + r.bottom) / 2) };
      });
      if (!spot) report.problems.push("the X went before it could be tapped");
      else if (profile.touch) await page.touchscreen.tap(spot.x, spot.y);
      else await page.mouse.click(spot.x, spot.y);
      await page.waitForTimeout(300);
      const after = await page.evaluate(() => ({
        banner: document.querySelector(".weather-lock") !== null,
        locked: document.querySelector(".overlay__layer.weather-locked > [inert]") !== null,
        greyed: [...document.querySelectorAll(".overlay__layer.weather-locked > [inert]")].some(
          (node) => getComputedStyle(node).filter.includes("grayscale"),
        ),
      }));
      const how = profile.touch ? "A touch tap" : "A click";
      if (after.banner) report.problems.push(`${how} on the X left the banner`);
      if (!after.locked) report.problems.push(`${how} on the X unlocked the yard`);
      else if (!after.greyed) report.problems.push(`${how} on the X left the locked yard un-greyed`);
    }
    test.info().annotations.push({ type: "layout", description: `Weather lock banner: ${report.notes.join(" | ")}` });
    if (report.problems.length > 0) {
      const body = await page.screenshot({ timeout: 15_000 }).catch(() => null);
      if (body) await test.info().attach(`${profile.id}-weather-lock.png`, { body, contentType: "image/png" });
    }
    expect.soft(report.problems, `Weather lock banner on ${profile.label} (${profile.width}x${profile.height})`).toEqual([]);
  } finally {
    await page
      .evaluate(() => {
        const remove = (globalThis as Record<string, unknown>)["__weatherLockRemove"];
        if (typeof remove === "function") (remove as () => void)();
      })
      .catch(() => undefined);
  }
  return null;
};
