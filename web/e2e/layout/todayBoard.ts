import { expect, test, type Page } from "@playwright/test";
import { closeAll } from "./game";
import type { Profile } from "./profiles";

/**
 * The Notice Board's Today tab on a desktop board (owner, 15 Dec 2026, desk
 * card nb-quests1: at 1366x768 the Alerts showed one or two rows before
 * scrolling). The Alerts take the whole first column; the Daily Shiny sits
 * over the daily quests in the middle; the weekly quests take the third (an
 * upright iPad: two columns, the Alerts down the first, the rest down the
 * second). On every screen that gets the desktop board:
 *
 * - no poster but the Alerts has its content squeezed (it scrolls inside):
 *   a screen too short for them scrolls the cork instead;
 * - three columns from 720 px high up (1280x720, 1366x768, 1024x768 and
 *   up), two columns from 1000 px high up (an upright iPad, 768x1024):
 *   nothing scrolls the cork. A narrower two-column board (Split View,
 *   694x768) has three posters down its second column and scrolls the cork;
 * - the posters stand where the owner put them.
 *
 * Phones swipe the posters one at a time (Daily Shiny, daily quests, weekly
 * quests, Alerts): nothing to check here.
 */

/** Rounding, and the poster's paper drawn a little tilted inside its slot. */
const TOLERANCE = 2;
/** From this height up the whole Today tab fits on a three-column cork (1280x720 and up). */
const FITS_FROM_HEIGHT = 720;
/** And on a two-column cork (an upright iPad, 768x1024). */
const FITS_TWO_COLUMNS_FROM_HEIGHT = 1000;

interface Args {
  readonly tolerance: number;
  readonly fitsFrom: number;
  readonly fitsTwoFrom: number;
}

interface Report {
  readonly phone: boolean;
  readonly problems: string[];
  readonly notes: string[];
}

const measure = ({ tolerance, fitsFrom, fitsTwoFrom }: Args): Report => {
  const phone = matchMedia("(max-width: 620px), (max-height: 500px)").matches;
  if (phone) return { phone, problems: [], notes: [] };
  const problems: string[] = [];
  const track = document.querySelector<HTMLElement>('.nb[data-tab="today"] .nb__track');
  if (!track) return { phone, problems: ["the Today tab's cork is not on the screen"], notes: [] };
  const slot = (id: string): HTMLElement | null => track.querySelector<HTMLElement>(`:scope > .nb__slot--${id}`);
  const box = (element: HTMLElement): DOMRect => element.getBoundingClientRect();
  const fmt = (b: DOMRect): string =>
    `${Math.round(b.left)},${Math.round(b.top)} to ${Math.round(b.right)},${Math.round(b.bottom)}`;
  for (const body of track.querySelectorAll<HTMLElement>(".nb__slot:not(.nb__slot--alerts) .nb-poster__body")) {
    if (body.scrollHeight > body.clientHeight + 1) {
      const id = [...(body.closest(".nb__slot")?.classList ?? [])].find((c) => c.startsWith("nb__slot--")) ?? "a poster";
      problems.push(`${id} is squeezed: ${body.scrollHeight}px of content in ${body.clientHeight}px`);
    }
  }
  const scrolls = track.scrollHeight > track.clientHeight + 1;
  const columns = getComputedStyle(track).gridTemplateColumns.split(" ").length;
  const mustFit = columns >= 3 ? fitsFrom : fitsTwoFrom;
  if (scrolls && window.innerHeight >= mustFit)
    problems.push(`the cork scrolls (${track.scrollHeight}px in ${track.clientHeight}px): Today must fit from ${mustFit}px high`);
  const alerts = slot("alerts");
  const claim = slot("claim");
  const quests = slot("quests");
  const weekly = slot("weekly");
  if (alerts && claim && quests) {
    const a = box(alerts);
    const c = box(claim);
    const q = box(quests);
    if (a.right > c.left + tolerance) problems.push(`the Alerts are not in the first column (${fmt(a)}, Daily Shiny ${fmt(c)})`);
    if (Math.abs(a.top - c.top) > tolerance) problems.push(`the Alerts do not start at the top (${fmt(a)}, Daily Shiny ${fmt(c)})`);
    if (a.bottom < q.bottom - tolerance) problems.push(`the Alerts stop above the daily quests' foot (${fmt(a)}, quests ${fmt(q)})`);
    if (c.bottom > q.top + tolerance || Math.abs(c.left - q.left) > tolerance)
      problems.push(`the Daily Shiny is not over the daily quests (${fmt(c)}, quests ${fmt(q)})`);
    if (weekly) {
      const w = box(weekly);
      const threeColumns = columns >= 3;
      if (threeColumns && (w.left < q.right - tolerance || Math.abs(w.top - c.top) > tolerance))
        problems.push(`the weekly quests are not down the third column (${fmt(w)}, quests ${fmt(q)})`);
      if (!threeColumns && w.top < q.bottom - tolerance) problems.push(`the weekly quests are not under the daily quests (${fmt(w)})`);
    }
  }
  const rows = track.querySelectorAll(".nb-alert").length;
  const notes = [
    `cork ${track.scrollHeight}/${track.clientHeight}px${scrolls ? " (scrolls)" : ""}`,
    `columns ${getComputedStyle(track).gridTemplateColumns}`,
    `${rows} alerts`,
  ];
  return { phone, problems, notes };
};

/** Opens the board on Today and checks it; skipped (a string) on a phone or without quests. */
export const checkTodayBoard = async (page: Page, profile: Profile): Promise<string | null> => {
  const opened = await page.evaluate(() => {
    const hooks = (window as { __noticeBoard?: { open(tab?: string): void } }).__noticeBoard;
    hooks?.open("today");
    return hooks !== undefined;
  });
  if (!opened) return "no Notice Board on this yard";
  const ready = await page
    .locator('.nb[data-tab="today"] .nb__slot--quests')
    .waitFor({ timeout: 20_000 })
    .then(() => true)
    .catch(() => false);
  if (!ready) {
    await closeAll(page);
    return "no quests on the board";
  }
  // The posters settle (fonts, pictures) before they are measured.
  await page.waitForTimeout(800);
  const report = await page.evaluate(measure, {
    tolerance: TOLERANCE,
    fitsFrom: FITS_FROM_HEIGHT,
    fitsTwoFrom: FITS_TWO_COLUMNS_FROM_HEIGHT,
  });
  if (report.phone) {
    await closeAll(page);
    return "a phone swipes the posters one at a time";
  }
  test.info().annotations.push({ type: "layout", description: `Today: ${report.notes.join(" | ")}` });
  if (report.problems.length > 0) {
    const body = await page.screenshot({ timeout: 15_000 }).catch(() => null);
    if (body) await test.info().attach(`${profile.id}-notice-board-today.png`, { body, contentType: "image/png" });
  }
  expect.soft(report.problems, `Notice Board Today on ${profile.label} (${profile.width}x${profile.height})`).toEqual([]);
  await closeAll(page);
  return null;
};
