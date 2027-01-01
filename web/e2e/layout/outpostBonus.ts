import { expect, test, type Page } from "@playwright/test";
import { closeAll, openBuildingWindow } from "./game";
import type { Profile } from "./profiles";

/**
 * The outpost view's bonus (web/src/ui/yard/OutpostBonus.ts; bug #99 round
 * 2, owner 14 Dec 2026: an icon, not a text header): a round flag button in
 * the row under the top bar on the left, put on the sandbox yard by
 * `__outpostBonusPreview()` (a sandbox has no outposts) with the busiest
 * rows. The button must be wholly on the screen, cover none of the HUD's
 * other parts, take a press at its middle and give a finger 44px on a touch
 * screen. A tap opens the rows (the details), which must be wholly on the
 * screen, cover none of the HUD's top parts and take a press on each row; a
 * tap on each row opens its explanation, wholly on the screen.
 */

const TOLERANCE = 2;

/**
 * The HUD parts an outpost shows (no Events door there: it is the main yard's,
 * `plugins/events.ts` mounts only on it; the Notice Board's button is there
 * too since 15 Dec 2026; the check previews the panel on the sandbox main
 * yard), each by the selector the yard draws it with: the button covers none
 * of them.
 */
const OTHERS: Readonly<Record<string, string>> = {
  "top bar": ".hud--corner .hud__bar",
  "account pill": ".account-menu__button--pill",
  "Bob's ?": ".guide-help--float",
  "reset clock": ".reset-clock",
  "World chat": ".chat-box__tab",
  "status strip": ".hud-status__chip",
  "yard switcher": ".yard-switcher",
  "dock button": '.yard-dock__button:not([data-dock="events"])',
};

/**
 * The yard's notices (a standing one such as the old repair banner, the empty outpost's Kits hint):
 * the button must cover none and none may cover it, as the repair banner
 * did the old panel on upright screens (9 Dec 2026). Not the rows, a pop-up
 * of a moment that stands over everything under the row while it is open.
 */
const NOTICES: Readonly<Record<string, string>> = { "yard notice": ".yard-notices > .notice" };

/**
 * What the open rows must never cover: the top of the HUD (the bar, the
 * account pill) and the row they hang from. Like the reset
 * clock's list, they may stand over World chat's tab, the yard switcher and
 * the dock for the moment they are open.
 */
const TOP: Readonly<Record<string, string>> = {
  "top bar": ".hud--corner .hud__bar",
  "account pill": ".account-menu__button--pill",
  "Bob's ?": ".guide-help--float",
  "reset clock": ".reset-clock",
  "status strip": ".hud-status__chip",
  "flag button": ".outpost-bonus__dome",
};

/**
 * A standing notice in the yard's notice dock, built as Notices.ts builds
 * one (the old repair banner's words: the longest standing notice the dock
 * has held), unless one already shows; returns whether
 * it put one there.
 */
const standInNotice = (): boolean => {
  const dock = document.querySelector<HTMLElement>(".overlay__layer > .yard-notices");
  if (!dock) return false;
  const showing = [...dock.querySelectorAll<HTMLElement>(":scope > .notice")].some((n) => n.getClientRects().length > 0);
  if (showing) return false;
  const notice = document.createElement("div");
  notice.className = "notice notice--warning notice--standing layout-check-notice";
  const text = document.createElement("span");
  text.className = "notice__text";
  text.textContent = "Your yard was attacked: 3 buildings damaged";
  const action = document.createElement("button");
  action.type = "button";
  action.className = "btn btn--ghost";
  action.textContent = "Repair all";
  const dismiss = document.createElement("button");
  dismiss.type = "button";
  dismiss.className = "btn btn--ghost btn--icon";
  dismiss.textContent = "×";
  notice.append(text, action, dismiss);
  dock.append(notice);
  return true;
};


interface Args {
  readonly tolerance: number;
  readonly others: Record<string, string>;
  /** A touch screen: the button's box must be 44px at least. */
  readonly touch: boolean;
}

interface Report {
  readonly problems: string[];
  readonly notes: string[];
}

/**
 * Measured in the page (so all in one function): the button
 * (`what: "button"`), the open rows (`what: "rows"`) or the open
 * explanation (`what: "list"`), each against the screen and `others`.
 */
const measure = ({ tolerance, others, touch, what }: Args & { readonly what: "button" | "rows" | "list" }): Report => {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const fmt = (b: DOMRect): string =>
    `${Math.round(b.left)},${Math.round(b.top)} to ${Math.round(b.right)},${Math.round(b.bottom)}`;
  const boxProblems = (name: string, box: DOMRect, self: Element): string[] => {
    const found: string[] = [];
    if (box.left < -tolerance || box.top < -tolerance || box.right > vw + tolerance || box.bottom > vh + tolerance)
      found.push(`${name} sticks out of the ${vw}x${vh} screen (${fmt(box)})`);
    for (const [part, selector] of Object.entries(others)) {
      for (const other of document.querySelectorAll(selector)) {
        if (other === self || self.contains(other) || other.contains(self)) continue;
        const o = other.getBoundingClientRect();
        if (o.width < 1 || o.height < 1 || getComputedStyle(other).visibility === "hidden") continue;
        if (
          box.left < o.right - tolerance &&
          box.right > o.left + tolerance &&
          box.top < o.bottom - tolerance &&
          box.bottom > o.top + tolerance
        )
          found.push(`${name} covers the ${part} (${fmt(box)} over ${fmt(o)})`);
      }
    }
    return found;
  };
  const pressable = (name: string, element: HTMLElement): string[] => {
    const b = element.getBoundingClientRect();
    const hit = document.elementFromPoint((b.left + b.right) / 2, (b.top + b.bottom) / 2);
    if (hit && element.contains(hit)) return [];
    const by = hit ? `${hit.tagName.toLowerCase()}.${String(hit.className).split(" ")[0]}` : "nothing";
    return [`${name} is covered by ${by} at its middle`];
  };

  if (what === "button") {
    const button = document.querySelector<HTMLElement>(".outpost-bonus__button");
    const dome = document.querySelector<HTMLElement>(".outpost-bonus__dome");
    if (!button || !dome || button.getClientRects().length === 0) return { problems: ["no bonus button on the screen"], notes: [] };
    const box = button.getBoundingClientRect();
    const problems = [...boxProblems("the bonus button", dome.getBoundingClientRect(), dome), ...pressable("the bonus button", button)];
    if (box.left < -tolerance || box.top < -tolerance || box.right > vw + tolerance || box.bottom > vh + tolerance)
      problems.push(`the bonus button's box sticks out of the screen (${fmt(box)})`);
    if (touch && (box.width < 44 - 0.5 || box.height < 44 - 0.5))
      problems.push(`the bonus button is ${Math.round(box.width)}x${Math.round(box.height)}, under a finger's 44px`);
    if (document.querySelector(".outpost-bonus__toggle, .outpost-bonus__heading"))
      problems.push("the bonus still has a text header");
    return { problems, notes: [`button ${fmt(box)}`] };
  }

  const panel = document.querySelector<HTMLElement>(".outpost-bonus__panel");
  if (!panel || panel.hidden || panel.getClientRects().length === 0)
    return { problems: ["a tap on the bonus button opens no rows"], notes: [] };

  if (what === "list") {
    const list = panel.querySelector<HTMLElement>(".outpost-bonus__list");
    if (!list || list.hidden) return { problems: ["a tap on a row opens no explanation"], notes: [] };
    const box = list.getBoundingClientRect();
    const problems: string[] = [];
    if (box.left < -tolerance || box.top < -tolerance || box.right > vw + tolerance || box.bottom > vh + tolerance)
      problems.push(`the explanation sticks out of the ${vw}x${vh} screen (${fmt(box)})`);
    if (list.querySelectorAll(".outpost-bonus__card:not([hidden])").length !== 1)
      problems.push("the explanation shows other than the one tapped row");
    const close = list.querySelector<HTMLElement>(".outpost-bonus__card:not([hidden]) .outpost-bonus__close");
    if (close) problems.push(...pressable("the explanation's close", close));
    return { problems, notes: [] };
  }

  const box = panel.getBoundingClientRect();
  const lines = [...panel.querySelectorAll<HTMLElement>(".outpost-bonus__line")].filter(
    (line) => line.getClientRects().length > 0,
  );
  const problems = boxProblems("the bonus rows", box, panel);
  for (const line of lines) problems.push(...pressable(`the bonus row ${line.dataset["part"] ?? "?"}`, line));
  if (lines.length !== 3) problems.push(`the busiest bonus shows ${lines.length} rows, not 3`);
  return { problems, notes: [`rows ${fmt(box)}, ${lines.length} rows`] };
};

const tapOrClick = async (page: Page, profile: Profile, selector: string): Promise<void> => {
  const target = page.locator(selector).first();
  if (profile.touch) await target.tap();
  else await target.click();
};

/** Puts the busiest bonus on the sandbox yard (and back off in the returned call), or null when it cannot. */
const placeBonus = async (page: Page): Promise<boolean> =>
  page.evaluate(() => {
    const hook = (globalThis as Record<string, unknown>)["__outpostBonusPreview"];
    if (typeof hook !== "function") return false;
    const remove = (hook as () => (() => void) | null)();
    (globalThis as Record<string, unknown>)["__outpostBonusRemove"] = remove;
    return remove !== null;
  });

const removeBonus = async (page: Page): Promise<void> => {
  await page
    .evaluate(() => {
      const remove = (globalThis as Record<string, unknown>)["__outpostBonusRemove"];
      if (typeof remove === "function") (remove as () => void)();
      document.querySelector(".layout-check-notice")?.remove();
    })
    .catch(() => undefined);
};

/** Checks the button, its rows and each row's explanation; the reason when it cannot, else null. */
export const checkOutpostBonus = async (page: Page, profile: Profile): Promise<string | null> => {
  await closeAll(page);
  if (!(await placeBonus(page))) return "no __outpostBonusPreview hook (not a layout-check build) or no corner HUD";
  await page.evaluate(standInNotice);
  const touch = profile.touch;
  const notes: string[] = [];
  const problems: string[] = [];
  try {
    await page.waitForTimeout(300);
    const button = await page.evaluate(measure, { tolerance: TOLERANCE, others: { ...OTHERS, ...NOTICES }, touch, what: "button" as const });
    notes.push(...button.notes);
    problems.push(...button.problems);

    if (button.problems.length === 0) {
      await tapOrClick(page, profile, ".outpost-bonus__button");
      await page.waitForTimeout(300);
      const rows = await page.evaluate(measure, { tolerance: TOLERANCE, others: { ...TOP }, touch, what: "rows" as const });
      notes.push(...rows.notes);
      problems.push(...rows.problems.map((problem) => `open: ${problem}`));

      // Each row's explanation in turn, the rows opened afresh for each.
      for (const part of rows.problems.length > 0 ? [] : ["land", "height", "neighbours"]) {
        if (!(await page.locator(".outpost-bonus__panel").first().isVisible())) {
          await tapOrClick(page, profile, ".outpost-bonus__button");
          await page.waitForTimeout(200);
        }
        await tapOrClick(page, profile, `.outpost-bonus__line--${part}`);
        await page.waitForTimeout(300);
        const list = await page.evaluate(measure, { tolerance: TOLERANCE, others: {}, touch, what: "list" as const });
        for (const problem of list.problems) problems.push(`${part}: ${problem}`);
        await page.keyboard.press("Escape");
        await page.waitForTimeout(200);
      }
      const shut = await page.evaluate(() => document.querySelector<HTMLElement>(".outpost-bonus__panel")?.hidden === true);
      if (!shut) problems.push("Escape leaves the rows open");
    }

    test.info().annotations.push({ type: "layout", description: `Outpost bonus: ${notes.join(" | ")}` });
    if (problems.length > 0) {
      const body = await page.screenshot({ timeout: 15_000 }).catch(() => null);
      if (body) await test.info().attach(`${profile.id}-outpost-bonus.png`, { body, contentType: "image/png" });
    }
    expect.soft(problems, `Outpost bonus on ${profile.label} (${profile.width}x${profile.height})`).toEqual([]);
  } finally {
    await page.keyboard.press("Escape").catch(() => undefined);
    await removeBonus(page);
  }
  return null;
};

/**
 * Bug #99 (live report, 13 Dec 2026): a building's side panel opened under
 * the open bonus panel, which hid its name, its close and its first lines.
 * Measured in the page: the button never crosses the building's window, and
 * its close and title take a press at their middle. Since 17 Dec 2026 the
 * window is centred, not docked on the right: rows the player opens over it
 * on purpose may reach its left edge on a narrow screen (the rows are a
 * pop-up, shut by a tap anywhere), so they are judged by the name and close
 * only.
 */
const besidePanel = ({ tolerance, rows }: { readonly tolerance: number; readonly rows: boolean }): string[] => {
  const side = [...document.querySelectorAll<HTMLElement>(".overlay__layer > .building-window")].find(
    (one) => !one.hidden && one.getClientRects().length > 0,
  );
  if (!side) return ["no building window"];
  const problems: string[] = [];
  // A phone, upright or on its side: the flag steps away while the sheet is open (outpost-bonus.css).
  const upright = window.innerWidth <= 620 || window.innerHeight <= 500;
  const button = document.querySelector<HTMLElement>(".outpost-bonus__button");
  const away = !button || button.getClientRects().length === 0;
  if (upright && !away) problems.push("the bonus button stays on a phone while a building's sheet is open");
  if (upright) return problems;
  const fmt = (r: DOMRect): string => `${Math.round(r.left)},${Math.round(r.top)} to ${Math.round(r.right)},${Math.round(r.bottom)}`;
  const b = side.getBoundingClientRect();
  const parts: [string, string][] = [["the bonus button", ".outpost-bonus__button"]];
  for (const [name, selector] of parts) {
    const element = document.querySelector<HTMLElement>(selector);
    if (!element || element.getClientRects().length === 0) {
      problems.push(`${name}: not on the screen`);
      continue;
    }
    const a = element.getBoundingClientRect();
    if (a.left < b.right - tolerance && a.right > b.left + tolerance && a.top < b.bottom - tolerance && a.bottom > b.top + tolerance)
      problems.push(`${name} covers the building's panel (${fmt(a)} over ${fmt(b)})`);
  }
  const own: [string, HTMLElement | null][] = [
    ["close", side.querySelector<HTMLElement>(':scope > .panel__titlebar > button[aria-label^="Close"]')],
    ["title", side.querySelector<HTMLElement>(":scope > .panel__titlebar > .panel__title")],
  ];
  for (const [name, element] of own) {
    if (!element || element.getClientRects().length === 0) continue;
    const r = element.getBoundingClientRect();
    const hit = document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2);
    if (!hit || !element.contains(hit)) {
      const by = hit ? `${hit.tagName.toLowerCase()}.${String(hit.className).split(" ")[0]}` : "nothing";
      problems.push(`the building panel's ${name} is covered by ${by} at its middle${rows ? " (bonus rows open)" : ""}`);
    }
  }
  return problems;
};

/** A building with a card alone, no job window. */
const TOWN_HALL = 14;

/**
 * The busiest bonus with its rows open, then the Town Hall's card opened in
 * the middle of the screen: the rows shut, the button stays clear of
 * the window, and a tap on the button opens the rows again, the window's name
 * and close still clear (bug #99). On a phone, upright or on its side, the
 * button steps away while the sheet is open. The reason when it cannot run,
 * else null.
 */
export const checkOutpostBonusBesidePanel = async (page: Page, profile: Profile): Promise<string | null> => {
  await closeAll(page);
  if (!(await placeBonus(page))) return "no __outpostBonusPreview hook (not a layout-check build) or no corner HUD";
  try {
    await page.waitForTimeout(300);
    await tapOrClick(page, profile, ".outpost-bonus__button");
    await page.waitForTimeout(200);
    // By its type, not by a blind tap: a card slides the yard (beta 14.1), so a tap may meet a building
    // with a job, whose wide window in the middle stands over the button and always has.
    if (!(await openBuildingWindow(page, TOWN_HALL))) return "no Town Hall on the yard, or no __yardSelect hook";
    await page.waitForTimeout(400);
    const problems = await page.evaluate(besidePanel, { tolerance: TOLERANCE, rows: false });
    const shut = await page.evaluate(() => document.querySelector<HTMLElement>(".outpost-bonus__panel")?.hidden === true);
    if (!shut) problems.push("the bonus rows stay open as a building's panel opens");
    if (problems.length === 0 && profile.width > 620 && profile.height > 500) {
      await tapOrClick(page, profile, ".outpost-bonus__button");
      await page.waitForTimeout(400);
      problems.push(...(await page.evaluate(besidePanel, { tolerance: TOLERANCE, rows: true })));
    }
    if (problems.length > 0) {
      const body = await page.screenshot({ timeout: 15_000 }).catch(() => null);
      if (body) await test.info().attach(`${profile.id}-outpost-bonus-beside-panel.png`, { body, contentType: "image/png" });
    }
    expect.soft(problems, `Outpost bonus beside a building's panel on ${profile.label} (${profile.width}x${profile.height})`).toEqual([]);
  } finally {
    await page.keyboard.press("Escape").catch(() => undefined);
    await closeAll(page).catch(() => undefined);
    await removeBonus(page);
  }
  return null;
};
