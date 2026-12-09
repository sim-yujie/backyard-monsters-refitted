import { expect, test, type Page } from "@playwright/test";
import { closeAll } from "./game";
import type { Profile } from "./profiles";

/**
 * The outpost view's bonus panel (web/src/ui/yard/OutpostBonus.ts, owner
 * 9 Dec 2026) at its busiest: open with three rows, under the top bar on the
 * right, put on the sandbox yard by `__outpostBonusPreview()` (a sandbox has
 * no outposts); then folded to its header. Either way the panel must be
 * wholly on the screen, cover none of the HUD's other parts an outpost
 * shows, and have its header and every row pressable at their middle; a tap
 * on each row opens its explanation, which must be wholly on the screen and
 * cover none of those parts either.
 */

const TOLERANCE = 2;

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

interface Args {
  readonly tolerance: number;
  readonly others: Record<string, string>;
}

interface Report {
  readonly problems: string[];
  readonly notes: string[];
}

/**
 * Measured in the page (so all in one function): the panel, its header and
 * rows (`what: "panel"`), or the open explanation (`what: "list"`), each
 * against the screen and the HUD's other parts.
 */
const measure = ({ tolerance, others, what }: Args & { readonly what: "panel" | "list" }): Report => {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const fmt = (b: DOMRect): string =>
    `${Math.round(b.left)},${Math.round(b.top)} to ${Math.round(b.right)},${Math.round(b.bottom)}`;
  const boxProblems = (name: string, box: DOMRect): string[] => {
    const found: string[] = [];
    if (box.left < -tolerance || box.top < -tolerance || box.right > vw + tolerance || box.bottom > vh + tolerance)
      found.push(`${name} sticks out of the ${vw}x${vh} screen (${fmt(box)})`);
    for (const [part, selector] of Object.entries(others)) {
      for (const other of document.querySelectorAll(selector)) {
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

  if (what === "list") {
    const list = document.querySelector<HTMLElement>(".outpost-bonus__list");
    if (!list || list.hidden) return { problems: ["a tap on a row opens no explanation"], notes: [] };
    const problems = boxProblems("the explanation", list.getBoundingClientRect());
    if (list.querySelectorAll(".outpost-bonus__card:not([hidden])").length !== 1)
      problems.push("the explanation shows other than the one tapped row");
    return { problems, notes: [] };
  }

  const panel = document.querySelector<HTMLElement>(".outpost-bonus__panel");
  if (!panel) return { problems: ["no bonus panel on the screen"], notes: [] };
  const box = panel.getBoundingClientRect();
  const lines = [...panel.querySelectorAll<HTMLElement>(".outpost-bonus__line")].filter(
    (line) => line.getClientRects().length > 0,
  );
  const notes = [`panel ${fmt(box)}, ${lines.length} rows`];
  const problems = boxProblems("the bonus panel", box);
  for (const element of [panel.querySelector<HTMLElement>(".outpost-bonus__toggle"), ...lines]) {
    if (!element) {
      problems.push("the bonus panel has no header button");
      continue;
    }
    const b = element.getBoundingClientRect();
    const hit = document.elementFromPoint((b.left + b.right) / 2, (b.top + b.bottom) / 2);
    if (!hit || !element.contains(hit)) {
      const by = hit ? `${hit.tagName.toLowerCase()}.${String(hit.className).split(" ")[0]}` : "nothing";
      problems.push(`the bonus panel's ${element.dataset["part"] ?? "header"} is covered by ${by} at its middle`);
    }
  }
  return { problems, notes };
};

const tapOrClick = async (page: Page, profile: Profile, selector: string): Promise<void> => {
  const target = page.locator(selector).first();
  if (profile.touch) await target.tap();
  else await target.click();
};

/** Puts the busiest panel on the yard and checks it open and folded; the reason when it cannot, else null. */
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
  const args: Args = { tolerance: TOLERANCE, others: { ...OTHERS } };
  const notes: string[] = [];
  const problems: string[] = [];
  try {
    await page.waitForTimeout(300);
    const open = await page.evaluate(measure, { ...args, what: "panel" as const });
    notes.push(`open: ${open.notes.join("; ")}`);
    problems.push(...open.problems.map((problem) => `open: ${problem}`));

    // Each row's explanation in turn: the last opens lowest.
    for (const part of ["land", "height", "neighbours"]) {
      await tapOrClick(page, profile, `.outpost-bonus__line--${part}`);
      await page.waitForTimeout(300);
      const list = await page.evaluate(measure, { ...args, what: "list" as const });
      for (const problem of list.problems) problems.push(`${part}: ${problem}`);
      // Shut it (on an upright phone it covers the row that opened it).
      await page.keyboard.press("Escape");
      await page.waitForTimeout(200);
    }

    await tapOrClick(page, profile, ".outpost-bonus__toggle");
    await page.waitForTimeout(300);
    const folded = await page.evaluate(measure, { ...args, what: "panel" as const });
    notes.push(`folded: ${folded.notes.join("; ")}`);
    problems.push(...folded.problems.map((problem) => `folded: ${problem}`));
    if (!folded.notes.join("").includes(", 0 rows")) problems.push("folded: the rows still show");

    test.info().annotations.push({ type: "layout", description: `Outpost bonus panel: ${notes.join(" | ")}` });
    if (problems.length > 0) {
      const body = await page.screenshot({ timeout: 15_000 }).catch(() => null);
      if (body) await test.info().attach(`${profile.id}-outpost-bonus.png`, { body, contentType: "image/png" });
    }
    expect.soft(problems, `Outpost bonus panel on ${profile.label} (${profile.width}x${profile.height})`).toEqual([]);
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
