import { expect, test, type Page } from "@playwright/test";
import { closeAll } from "./game";
import type { Profile } from "./profiles";

/**
 * The outpost view's bonus chips (web/src/ui/yard/OutpostBonus.ts, owner
 * 9 Dec 2026) at their busiest: three chips under the top bar on the right,
 * put on the sandbox yard by `__outpostBonusPreview()` (a sandbox has no
 * outposts). Each chip must be wholly on the screen, cover none of the HUD's
 * other parts an outpost shows, and be pressable at its middle; a tap on one
 * opens its explanation, which must be wholly on the screen too.
 */

const TOLERANCE = 2;

interface BonusReport {
  readonly problems: string[];
  readonly notes: string[];
}

/**
 * The HUD parts an outpost shows (no Events door there: it is the main
 * yard's), each by the selector the yard draws it with.
 */
const OTHERS: Readonly<Record<string, string>> = {
  "top bar": ".hud--corner .hud__bar",
  "account pill": ".account-menu__button--pill",
  "zoom rail": ".yard-viewtools--rail",
  "Bob's ?": ".guide-help--float",
  "reset clock": ".reset-clock",
  "World chat": ".chat-box__tab",
  "status strip": ".hud-status__chip",
  "yard switcher": ".yard-switcher",
  "dock button": '.yard-dock__button:not([data-dock="events"])',
};

const measure = ({ tolerance, others }: { tolerance: number; others: Record<string, string> }): BonusReport => {
  const problems: string[] = [];
  const notes: string[] = [];
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const shown = (element: Element): boolean => {
    const box = element.getBoundingClientRect();
    return box.width >= 1 && box.height >= 1 && getComputedStyle(element).visibility !== "hidden";
  };
  const text = (box: DOMRect): string =>
    `${Math.round(box.left)},${Math.round(box.top)} to ${Math.round(box.right)},${Math.round(box.bottom)}`;
  const chips = [...document.querySelectorAll<HTMLElement>(".outpost-bonus__chip")].filter(shown);
  notes.push(`${chips.length} chips`);
  if (chips.length === 0) problems.push("no bonus chips on the screen");
  for (const chip of chips) {
    const name = chip.dataset["part"] ?? "?";
    const box = chip.getBoundingClientRect();
    notes.push(`${name} ${text(box)}`);
    if (box.left < -tolerance || box.top < -tolerance || box.right > vw + tolerance || box.bottom > vh + tolerance)
      problems.push(`the ${name} chip sticks out of the ${vw}x${vh} screen (${text(box)})`);
    for (const [part, selector] of Object.entries(others)) {
      for (const other of document.querySelectorAll(selector)) {
        if (!shown(other) || other.contains(chip)) continue;
        const o = other.getBoundingClientRect();
        if (
          box.left < o.right - tolerance &&
          box.right > o.left + tolerance &&
          box.top < o.bottom - tolerance &&
          box.bottom > o.top + tolerance
        )
          problems.push(`the ${name} chip covers the ${part} (${text(box)} over ${text(o)})`);
      }
    }
    const hit = document.elementFromPoint((box.left + box.right) / 2, (box.top + box.bottom) / 2);
    if (!hit || !chip.contains(hit)) {
      const what = hit ? `${hit.tagName.toLowerCase()}.${String(hit.className).split(" ")[0]}` : "nothing";
      problems.push(`the ${name} chip is covered by ${what} at its middle`);
    }
  }
  return { problems, notes };
};

/** The open explanation: wholly on the screen, with its rows, covering none of the HUD's other parts. */
const measureList = ({ tolerance, others }: { tolerance: number; others: Record<string, string> }): string[] => {
  const list = document.querySelector<HTMLElement>(".outpost-bonus__list");
  if (!list || list.hidden) return ["a tap on a chip opens no explanation"];
  const box = list.getBoundingClientRect();
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const text = (b: DOMRect): string =>
    `${Math.round(b.left)},${Math.round(b.top)} to ${Math.round(b.right)},${Math.round(b.bottom)}`;
  const problems: string[] = [];
  if (box.left < -tolerance || box.top < -tolerance || box.right > vw + tolerance || box.bottom > vh + tolerance)
    problems.push(`the explanation sticks out of the ${vw}x${vh} screen (${text(box)})`);
  if (list.querySelectorAll(".outpost-bonus__row").length === 0) problems.push("the explanation has no rows");
  for (const [part, selector] of Object.entries(others)) {
    for (const other of document.querySelectorAll(selector)) {
      const o = other.getBoundingClientRect();
      if (o.width < 1 || o.height < 1) continue;
      if (
        box.left < o.right - tolerance &&
        box.right > o.left + tolerance &&
        box.top < o.bottom - tolerance &&
        box.bottom > o.top + tolerance
      )
        problems.push(`the explanation covers the ${part} (${text(box)} over ${text(o)})`);
    }
  }
  return problems;
};

/** Puts the busiest chips on the yard and checks them; the reason when it cannot, else null. */
export const checkOutpostBonus = async (page: Page, profile: Profile): Promise<string | null> => {
  await closeAll(page);
  const placed = await page.evaluate(() => {
    const hook = (globalThis as Record<string, unknown>)["__outpostBonusPreview"];
    if (typeof hook !== "function") return false;
    const remove = (hook as () => (() => void) | null)();
    (globalThis as Record<string, unknown>)["__outpostBonusRemove"] = remove;
    return remove !== null;
  });
  if (!placed) return "no __outpostBonusPreview hook (not a layout-check build) or no corner HUD";
  try {
    await page.waitForTimeout(300);
    const report = await page.evaluate(measure, { tolerance: TOLERANCE, others: OTHERS });
    // Each chip's explanation in turn: the last opens lowest.
    const listProblems: string[] = [];
    for (const part of ["land", "height", "neighbours"]) {
      const chip = page.locator(`.outpost-bonus__chip--${part}`);
      if (profile.touch) await chip.tap();
      else await chip.click();
      await page.waitForTimeout(300);
      for (const problem of await page.evaluate(measureList, { tolerance: TOLERANCE, others: OTHERS })) {
        listProblems.push(`${part}: ${problem}`);
      }
      if (profile.touch) await chip.tap();
      else await chip.click();
    }
    const problems = [...report.problems, ...listProblems];
    test.info().annotations.push({ type: "layout", description: `Outpost bonus chips: ${report.notes.join("; ")}` });
    if (problems.length > 0) {
      const body = await page.screenshot({ timeout: 15_000 }).catch(() => null);
      if (body) await test.info().attach(`${profile.id}-outpost-bonus.png`, { body, contentType: "image/png" });
    }
    expect.soft(problems, `Outpost bonus chips on ${profile.label} (${profile.width}x${profile.height})`).toEqual([]);
  } finally {
    await page.keyboard.press("Escape").catch(() => undefined);
    await page
      .evaluate(() => {
        const remove = (globalThis as Record<string, unknown>)["__outpostBonusRemove"];
        if (typeof remove === "function") (remove as () => void)();
      })
      .catch(() => undefined);
  }
  return null;
};
