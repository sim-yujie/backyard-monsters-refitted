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
 * thing at its middle and its corners, and clear of the HUD parts a player
 * still needs to read under it (the top bar, the account pill, the zoom rail
 * kept for pan and zoom, and the dock's buttons).
 */

const TOLERANCE = 1;

/** What the banner must not cover, by the selector the yard draws each with. */
const KEEP_CLEAR: Readonly<Record<string, string>> = {
  "top bar": ".hud--corner .hud__bar",
  "account pill": ".account-menu__button--pill",
  "zoom rail": ".yard-viewtools--rail",
  "dock button": ".yard-dock__button",
};

interface Args {
  readonly tolerance: number;
  readonly keepClear: Readonly<Record<string, string>>;
}

interface Report {
  readonly problems: string[];
  readonly notes: string[];
}

const measure = ({ tolerance, keepClear }: Args): Report => {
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
      if (!top || !card.contains(top))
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
    const report = await page.evaluate(measure, { tolerance: TOLERANCE, keepClear: KEEP_CLEAR });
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
