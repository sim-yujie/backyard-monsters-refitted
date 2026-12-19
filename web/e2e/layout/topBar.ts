import { expect, test, type Page } from "@playwright/test";
import type { Profile } from "./profiles";

/**
 * The yard's top bar (owner, 9 Dec 2026): on an iPad the bar clipped its
 * end, Shiny's figure cut to "907.1" and the event coins gone at 1024x768,
 * the fourth resource too at 768x1024 (yard-hud.css, "A tablet"). On every
 * screen, each readout (the four resources, Shiny, the event coins, Workers)
 * is whole inside its strip and on the screen, the bar does not run under
 * the account pill, and it is no taller than the `--hud-bar-height` the rest
 * of the HUD is laid out by (World chat, the notices and Events sit under it).
 */

/** Rounding and borders. */
const TOLERANCE = 1;
/** The one-row bar already stands 9 px past its 70 px band (its padding), as it always has. */
const HEIGHT_SLACK = 12;

interface Report {
  readonly problems: string[];
  readonly notes: string[];
}

const measure = ({ tolerance, slack }: { tolerance: number; slack: number }): Report => {
  const fmt = (b: DOMRect): string =>
    `${Math.round(b.left)},${Math.round(b.top)} to ${Math.round(b.right)},${Math.round(b.bottom)}`;
  const shown = (element: Element): boolean => element.getClientRects().length > 0;
  const hud = document.querySelector<HTMLElement>(".hud--corner");
  const bar = hud?.querySelector<HTMLElement>(".hud__bar");
  const strip = bar?.querySelector<HTMLElement>(".hud__resources");
  if (!hud || !bar || !strip) return { problems: ["no corner HUD on the yard"], notes: [] };
  const problems: string[] = [];
  const vw = window.innerWidth;
  const s = strip.getBoundingClientRect();
  // The phone lays the strip out as part of the HUD's grid (`display: contents`): measure against the screen.
  const contents = getComputedStyle(strip).display === "contents";
  const readouts = [
    ...strip.querySelectorAll<HTMLElement>(":scope > .hud__resource"),
    ...bar.querySelectorAll<HTMLElement>(".hud__workers"),
  ].filter(shown);
  for (const readout of readouts) {
    const r = readout.getBoundingClientRect();
    const name = [...readout.classList].find((c) => c.startsWith("hud__resource--") || c === "hud__workers") ?? "a readout";
    if (r.left < -tolerance || r.right > vw + tolerance) problems.push(`${name} runs off the screen (${fmt(r)})`);
    if (!contents && readout.parentElement === strip && (r.right > s.right + tolerance || r.left < s.left - tolerance))
      problems.push(`${name} is cut by the bar (${fmt(r)} in ${fmt(s)})`);
  }
  const b = bar.getBoundingClientRect();
  const account = hud.querySelector<HTMLElement>(".account-menu");
  if (!contents && account && shown(account)) {
    const a = account.getBoundingClientRect();
    // Either side of it: the old HUD has the pill at the right end, the new one at the left.
    if (Math.min(b.right, a.right) - Math.max(b.left, a.left) > tolerance && b.top < a.bottom && b.bottom > a.top)
      problems.push(`the bar runs under the account pill (${fmt(b)} over ${fmt(a)})`);
  }
  const root = getComputedStyle(document.documentElement);
  const band = parseFloat(root.getPropertyValue("--hud-bar-height"));
  if (!contents && Number.isFinite(band) && b.height > band + slack)
    problems.push(`the bar is ${Math.round(b.height)} px tall in a ${band} px band: what sits under it is covered`);
  const notes = [`bar ${fmt(b)}, ${readouts.length} readouts, band ${band}px`];
  return { problems, notes };
};

/** Checks the top bar on the own yard; never skipped (every screen has it). */
export const checkTopBar = async (page: Page, profile: Profile): Promise<string | null> => {
  const report = await page.evaluate(measure, { tolerance: TOLERANCE, slack: HEIGHT_SLACK });
  test.info().annotations.push({ type: "layout", description: `Top bar: ${report.notes.join(" | ")}` });
  if (report.problems.length > 0) {
    const body = await page.screenshot({ timeout: 15_000 }).catch(() => null);
    if (body) await test.info().attach(`${profile.id}-top-bar.png`, { body, contentType: "image/png" });
  }
  expect.soft(report.problems, `Top bar on ${profile.label} (${profile.width}x${profile.height})`).toEqual([]);
  return null;
};
