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

/** How many rows the long Alerts list gets: the most the server keeps. */
const LONG_ALERTS = 20;

/**
 * A long Alerts list (owner, 15 Dec 2026: "If its too long, its not
 * scrollable and out of the 'dimensions' of the poster"), on every screen,
 * phones too: the list scrolls inside its own paper, never past it, and the
 * title and Mark all read stay on the paper. The list is the server's 20 rows,
 * faked at the route, so any account shows it.
 */
const measureAlerts = (tolerance: number): string[] => {
  const problems: string[] = [];
  const paper = document.querySelector<HTMLElement>('.nb[data-tab="today"] .nb__slot--alerts .nb-poster');
  const list = paper?.querySelector<HTMLElement>(".nb-alerts");
  const all = paper?.querySelector<HTMLElement>(".nb-alerts__all");
  const head = paper?.querySelector<HTMLElement>(".nb-poster__head");
  if (!paper || !list || !all || !head) return ["the Alerts poster has no list, title or Mark all read"];
  const p = paper.getBoundingClientRect();
  const fmt = (b: DOMRect): string => `${Math.round(b.top)} to ${Math.round(b.bottom)}`;
  for (const [name, part] of [
    ["the list", list],
    ["Mark all read", all],
    ["the title", head],
  ] as const) {
    const b = part.getBoundingClientRect();
    if (b.top < p.top - tolerance || b.bottom > p.bottom + tolerance)
      problems.push(`${name} (${fmt(b)}) sticks out of the Alerts paper (${fmt(p)})`);
  }
  if (list.scrollHeight <= list.clientHeight + 1) problems.push(`the list does not scroll (${list.scrollHeight}px in ${list.clientHeight}px)`);
  if (getComputedStyle(list).overflowY !== "auto") problems.push("the list cannot be scrolled");
  if (list.clientHeight < 60) problems.push(`the list shows almost nothing (${list.clientHeight}px)`);
  return problems;
};

export const checkLongAlerts = async (page: Page, profile: Profile): Promise<string | null> => {
  const at = Math.floor(Date.now() / 1000);
  const notifications = Array.from({ length: LONG_ALERTS }, (_, i) => ({
    id: 9000 + i,
    kind: "achievement",
    baseid: null,
    at: at - i * 600,
    read: i > 3,
    jobs: [{ kind: "achievement", id: 20 + i, at: at - i * 600, t: null, detail: { name: `Layout check badge number ${i + 1}`, shiny: 5 } }],
  }));
  // Matched on the path: every GET carries the page's build (`?pb=`), which a
  // "**/bm/notifications" glob never matched, so the list never came and the
  // step waited out its 20 s on every screen, measuring nothing (16 Dec 2026).
  const route = (url: URL): boolean => url.pathname.endsWith("/bm/notifications");
  await page.route(route, (request) =>
    request.request().method() === "GET"
      ? request.fulfill({ json: { error: 0, notifications, unread: 4 } })
      : request.fallback(),
  );
  try {
    const opened = await page.evaluate(() => {
      const hooks = (window as { __noticeBoard?: { open(tab?: string): void } }).__noticeBoard;
      hooks?.open("today");
      return hooks !== undefined;
    });
    if (!opened) return "no Notice Board on this yard";
    const ready = await page
      .locator('.nb[data-tab="today"] .nb-alert')
      .nth(LONG_ALERTS - 1)
      .waitFor({ state: "attached", timeout: 20_000 })
      .then(() => true)
      .catch(() => false);
    if (!ready) return "the long Alerts list did not come";
    await page.waitForTimeout(500);
    const problems = await page.evaluate(measureAlerts, TOLERANCE);
    if (problems.length > 0) {
      const body = await page.screenshot({ timeout: 15_000 }).catch(() => null);
      if (body) await test.info().attach(`${profile.id}-notice-board-alerts.png`, { body, contentType: "image/png" });
    }
    expect.soft(problems, `Notice Board long Alerts on ${profile.label} (${profile.width}x${profile.height})`).toEqual([]);
    return null;
  } finally {
    await page.unroute(route);
    await closeAll(page);
  }
};
