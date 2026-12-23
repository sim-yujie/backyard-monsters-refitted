import { expect, test, type Page } from "@playwright/test";
import type { Profile } from "./profiles";

/**
 * The new HUD arrangement (owner's grilling, 16 Dec 2026), the yard's default
 * (web/src/ui/hudLayout.ts). On every screen:
 *
 * - every piece of the HUD (the profile chip, the readouts, the shield and
 *   boosts, the row under the chip, the right-hand column, the bottom-right
 *   cluster and the folded chat) is wholly on the screen, at least a finger
 *   wide on a touch screen, and no two of them overlap;
 * - the column starts under the top bar;
 * - the pieces along an edge touch it, with no margin (owner, 16 Dec 2026):
 *   the chip (left, top), the top bar (top), the column (right), Build
 *   (right, bottom), Map (bottom; left on a phone) and the folded chat (left
 *   and bottom; left and right on a phone); on an upright phone the row
 *   (left);
 * - off an upright phone the chip and the row share one frame from the
 *   screen's top-left corner, and the top bar is in the middle of the
 *   screen, or as near it as clears that box (owner, 16 Dec 2026);
 * - the open chat shows its Chat and My yards tabs, uncovered; My yards shows
 *   the yards list with at least one yard, inside the chat, and the yard
 *   switcher's capsule opens the chat on that tab;
 * - every readout shows whole (owner, 16 Dec 2026: a phone on its side cut
 *   Shiny to "90" and hid the Glimmers): on the screen, inside its bar, its
 *   figure not cut; on a phone on its side Workers, Shiny and the Glimmers
 *   stand inside the top-left box and the four resources beside it;
 * - the four resources make one row or an even two by two (owner, 16 Dec
 *   2026: an upright iPad left Goo alone on a line of its own).
 *
 * The More fan is checked again by the caller (fan.ts) in this arrangement.
 */

/** Rounding and borders. */
const TOLERANCE = 2;
/** The smallest a button may be on a touch screen (the column's 40 px icons on a phone on its side). */
const MIN_TAP = 40;

interface Report {
  readonly problems: string[];
  readonly notes: string[];
}

const measureHud = ({ tolerance, minTap, touch }: { tolerance: number; minTap: number; touch: boolean }): Report => {
  const fmt = (b: DOMRect): string =>
    `${Math.round(b.left)},${Math.round(b.top)} to ${Math.round(b.right)},${Math.round(b.bottom)}`;
  const shown = (element: Element | null): element is HTMLElement =>
    element instanceof HTMLElement &&
    element.getClientRects().length > 0 &&
    getComputedStyle(element).visibility !== "hidden" &&
    element.getBoundingClientRect().width > 0;
  const overlap = (a: DOMRect, b: DOMRect): boolean =>
    Math.min(a.right, b.right) - Math.max(a.left, b.left) > tolerance &&
    Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > tolerance;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const problems: string[] = [];

  if (document.documentElement.getAttribute("data-hud") !== "new") {
    return { problems: ["the yard did not wear the new HUD"], notes: [] };
  }
  const hud = document.querySelector<HTMLElement>(".hud--corner");
  const bar = hud?.querySelector<HTMLElement>(".hud__bar");
  if (!hud || !bar) return { problems: ["no corner HUD on the yard"], notes: [] };

  /** What each piece is called in a problem, and its box. */
  const pieces: { name: string; element: HTMLElement; tap: boolean }[] = [];
  const add = (name: string, element: Element | null, tap = true): void => {
    if (shown(element)) pieces.push({ name, element, tap });
  };
  add("the profile chip", hud.querySelector(".account-menu__button"));
  // A phone lays the bar out as the HUD's grid (`display: contents`): its readouts count one by one.
  if (getComputedStyle(bar).display === "contents" || getComputedStyle(bar.querySelector(".hud__resources") ?? bar).display === "contents") {
    for (const readout of hud.querySelectorAll(".hud__resource, .hud__workers")) {
      add(`the readout .${[...readout.classList].find((c) => c.includes("--")) ?? readout.classList[0]}`, readout, false);
    }
  } else {
    add("the top bar", bar, false);
  }
  for (const chip of document.querySelectorAll(".hud-status__chip")) add("a shield or boosts chip", chip);
  const label = (element: Element): string =>
    (element as HTMLElement).dataset["dock"] ?? [...element.classList].find((c) => !c.startsWith("yard-dock")) ?? element.classList[0] ?? "?";
  for (const element of document.querySelectorAll(".hud-new__row > *")) add(`row: ${label(element)}`, element);
  for (const element of document.querySelectorAll(".hud-new__column > *")) add(`column: ${label(element)}`, element);
  for (const element of document.querySelectorAll(".hud-new__corner > *")) {
    // Collect all's ring is its whole button; More's box holds its fan, measured by its button.
    const box = element.matches(".bubble-menu") ? element.querySelector(".yard-dock__button--more") : element;
    add(`corner: ${label(element)}`, box);
  }
  // Off by default (Settings, View buttons): measured where a run turns them on.
  for (const element of document.querySelectorAll(".view-buttons > *")) add(`view: ${(element as HTMLElement).dataset["view"]}`, element);
  add("the folded chat", document.querySelector(".chat-box:not(.chat-box--open) .chat-box__tab"), false);

  const expected = ["the profile chip", "column: board", "column: settings", "column: mail", "column: shop", "column: layout", "corner: map", "corner: friends", "corner: bubble-menu", "corner: build"];
  for (const name of expected) {
    // The Notice Board hides during the guided start only; Layout is the own yard's.
    if (!pieces.some((piece) => piece.name === name)) problems.push(`${name.replace("bubble-menu", "more")} is missing`);
  }

  for (const piece of pieces) {
    const b = piece.element.getBoundingClientRect();
    if (b.left < -tolerance || b.top < -tolerance || b.right > vw + tolerance || b.bottom > vh + tolerance)
      problems.push(`${piece.name} runs off the screen (${fmt(b)})`);
    if (touch && piece.tap && (b.width < minTap - tolerance || b.height < minTap - tolerance))
      problems.push(`${piece.name} is ${Math.round(b.width)}x${Math.round(b.height)}, under a finger's ${minTap} px`);
  }
  for (let i = 0; i < pieces.length; i += 1) {
    for (let j = i + 1; j < pieces.length; j += 1) {
      const a = pieces[i]!;
      const c = pieces[j]!;
      if (a.element.contains(c.element) || c.element.contains(a.element)) continue;
      const ra = a.element.getBoundingClientRect();
      const rc = c.element.getBoundingClientRect();
      if (overlap(ra, rc)) problems.push(`${a.name} ${fmt(ra)} overlaps ${c.name} ${fmt(rc)}`);
    }
  }
  // No margin from the screen's edges (owner, 16 Dec 2026): each piece on an edge touches it.
  const phone = vw <= 620;
  const flush = (name: string, element: Element | null, edges: readonly ("left" | "top" | "right" | "bottom")[]): void => {
    if (!shown(element)) return;
    const b = element.getBoundingClientRect();
    const gap = { left: b.left, top: b.top, right: vw - b.right, bottom: vh - b.bottom };
    for (const edge of edges) {
      if (Math.abs(gap[edge]) > tolerance) problems.push(`${name} stands ${Math.round(gap[edge])} px off the screen's ${edge} edge (${fmt(b)})`);
    }
  };
  flush("the profile chip", hud.querySelector(".account-menu__button"), ["left", "top"]);
  if (!phone) flush("the top bar", bar, ["top"]);
  const row = document.querySelector<HTMLElement>(".hud-new__row");
  if (phone) flush("the row under the chip", row?.querySelector(":scope > :not([hidden])") ?? null, ["left"]);
  else if (row && shown(row)) {
    // The chip and the row share one frame (the row's ::before) from the screen's top-left corner.
    const r = row.getBoundingClientRect();
    const f = getComputedStyle(row, "::before");
    const frame = new DOMRect(
      r.left + parseFloat(f.left),
      r.top + parseFloat(f.top),
      r.width - parseFloat(f.left) - parseFloat(f.right),
      r.height - parseFloat(f.top) - parseFloat(f.bottom),
    );
    if (f.content === "none" || Number.isNaN(frame.width)) problems.push("the chip and the row have no frame of their own");
    else {
      if (Math.abs(frame.left) > tolerance || Math.abs(frame.top) > tolerance)
        problems.push(`the top-left box stands off the screen's corner (${fmt(frame)})`);
      const chip = hud.querySelector(".account-menu__button")?.getBoundingClientRect();
      if (chip && (chip.right > frame.right + tolerance || chip.bottom > frame.bottom + tolerance))
        problems.push(`the profile chip ${fmt(chip)} sticks out of the top-left box ${fmt(frame)}`);
      const b = bar.getBoundingClientRect();
      if (overlap(frame, b)) problems.push(`the top bar ${fmt(b)} overlaps the top-left box ${fmt(frame)}`);
      // A phone on its side: the bar has no box; the three in the box, the four beside it.
      for (const readout of hud.querySelectorAll(".hud__resource, .hud__workers")) {
        if (!shown(readout)) continue;
        const r = readout.getBoundingClientRect();
        const inside = r.left >= frame.left - tolerance && r.right <= frame.right + tolerance && r.bottom <= frame.bottom + tolerance;
        if (!inside && overlap(frame, r))
          problems.push(`the readout .${[...readout.classList].find((c) => c.includes("--")) ?? readout.classList[0]} ${fmt(r)} is half in the top-left box ${fmt(frame)}`);
      }
      // The readouts in the middle of the screen, unless that would put them on the box.
      const centred = Math.abs((b.left + b.right) / 2 - vw / 2) <= tolerance;
      if (!centred && b.left > frame.right + 24)
        problems.push(`the top bar ${fmt(b)} is neither in the middle of the screen nor beside the top-left box ${fmt(frame)}`);
    }
  }
  for (const element of document.querySelectorAll(".hud-new__column > *")) flush(`column: ${label(element)}`, element, ["right"]);
  flush("corner: build", document.querySelector(".hud-new__corner > .yard-dock__button--build"), ["right", "bottom"]);
  flush("corner: map", document.querySelector(".hud-new__corner > .yard-dock__button--map"), phone ? ["left", "bottom"] : ["bottom"]);
  flush("the folded chat", document.querySelector(".chat-box--ticker:not(.chat-box--open)"), phone ? ["left", "right"] : ["left", "bottom"]);

  // Every readout whole: on the screen, inside its list where the list has a box, its figure not cut.
  const list = bar.querySelector<HTMLElement>(".hud__resources");
  const listBox = list && list.getClientRects().length > 0 ? list.getBoundingClientRect() : null;
  for (const readout of hud.querySelectorAll<HTMLElement>(".hud__resource, .hud__workers")) {
    if (!shown(readout)) continue;
    const name = `the readout .${[...readout.classList].find((c) => c.includes("--")) ?? readout.classList[0]}`;
    const r = readout.getBoundingClientRect();
    if (r.left < -tolerance || r.right > vw + tolerance) problems.push(`${name} runs off the screen (${fmt(r)})`);
    if (listBox && list!.contains(readout) && (r.left < listBox.left - tolerance || r.right > listBox.right + tolerance))
      problems.push(`${name} ${fmt(r)} is cut off by its bar ${fmt(listBox)}`);
    const value = readout.querySelector<HTMLElement>(".hud__resource-value");
    if (value && shown(value) && value.scrollWidth > value.clientWidth + 1) problems.push(`${name}'s figure is cut ("${value.textContent}")`);
  }
  // The four resources: one row, or an even two by two.
  const four = [1, 2, 3, 4].map((n) => hud.querySelector(`.hud__resource--r${n}`)).filter(shown).map((e) => e.getBoundingClientRect());
  if (four.length === 4) {
    const same = (a: number, b: number): boolean => Math.abs(a - b) <= tolerance;
    const row = four.every((r) => same(r.top, four[0]!.top));
    const [a, b, c, d] = four as [DOMRect, DOMRect, DOMRect, DOMRect];
    const square =
      same(a.top, b.top) && same(c.top, d.top) && same(a.left, c.left) && same(b.left, d.left) &&
      same(a.width, c.width) && same(b.width, d.width) && c.top > a.bottom - tolerance;
    if (!row && !square) problems.push(`the four resources are neither one row nor an even two by two (${four.map(fmt).join("; ")})`);
  }

  const column = document.querySelector<HTMLElement>(".hud-new__column");
  const top =Math.max(bar.getBoundingClientRect().bottom, hud.querySelector(".account-menu__button")?.getBoundingClientRect().bottom ?? 0);
  if (shown(column) && column.getBoundingClientRect().top < top - tolerance)
    problems.push(`the column starts under the top bar (${fmt(column.getBoundingClientRect())}, bar's foot ${Math.round(top)})`);
  return { problems, notes: [`${pieces.length} pieces`] };
};

const measureDrawer = ({ tolerance, page }: { tolerance: number; page: "chat" | "yards" }): Report => {
  const fmt = (b: DOMRect): string =>
    `${Math.round(b.left)},${Math.round(b.top)} to ${Math.round(b.right)},${Math.round(b.bottom)}`;
  const problems: string[] = [];
  const chat = document.querySelector<HTMLElement>(".chat-box.chat-box--open");
  if (!chat || chat.getClientRects().length === 0) return { problems: [`the chat did not open on ${page}`], notes: [] };
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const c = chat.getBoundingClientRect();
  /** Pressable at its middle: nothing else on top there. */
  const reachable = (element: HTMLElement, name: string): void => {
    const b = element.getBoundingClientRect();
    if (b.width === 0 || b.left < -tolerance || b.top < -tolerance || b.right > vw + tolerance || b.bottom > vh + tolerance) {
      problems.push(`${name} is off the screen (${fmt(b)})`);
      return;
    }
    const hit = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
    if (!hit || !(element === hit || element.contains(hit))) problems.push(`${name} is covered at its middle by .${hit?.classList[0] ?? "?"}`);
  };
  const tabs = [...chat.querySelectorAll<HTMLElement>(".chat-box__page-tab")];
  if (tabs.length !== 2) problems.push(`the chat has ${tabs.length} tabs, not Chat and My yards`);
  tabs.forEach((tab) => reachable(tab, `the ${tab.textContent} tab`));
  const close = chat.querySelector<HTMLElement>(".chat-box__close");
  if (close) reachable(close, "the chat's close disc");
  if (chat.dataset["page"] !== page) problems.push(`the chat shows ${chat.dataset["page"]}, not ${page}`);
  if (page === "yards") {
    const list = chat.querySelector<HTMLElement>(".chat-box__page .yard-switcher__list");
    if (!list || list.hidden) problems.push("My yards shows no yards list");
    else {
      const l = list.getBoundingClientRect();
      if (l.left < c.left - tolerance || l.right > c.right + tolerance || l.bottom > c.bottom + tolerance)
        problems.push(`the yards list ${fmt(l)} spills out of the chat ${fmt(c)}`);
      const rows = [...list.querySelectorAll<HTMLElement>(".yard-switcher__row")];
      const r = list.querySelector(".yard-switcher__rows")?.getBoundingClientRect();
      const whole = rows.filter((row) => {
        const b = row.getBoundingClientRect();
        return r && b.height > 0 && b.top >= r.top - tolerance && b.bottom <= r.bottom + tolerance;
      });
      if (whole.length < 1) problems.push(`the yards list shows no whole yard (${rows.length} rows)`);
    }
  } else if (!chat.querySelector(".chat-box__form") || chat.querySelector<HTMLElement>(".chat-box__form")!.getClientRects().length === 0) {
    problems.push("the Chat tab shows no input");
  }
  return { problems, notes: [`chat ${fmt(c)} on ${page}`] };
};

const report = async (page: Page, profile: Profile, what: string, result: Report): Promise<void> => {
  test.info().annotations.push({ type: "layout", description: `New HUD ${what}: ${result.notes.join(" | ")}` });
  if (result.problems.length > 0) {
    const body = await page.screenshot({ timeout: 15_000 }).catch(() => null);
    if (body) await test.info().attach(`${profile.id}-hud-new-${what}.png`, { body, contentType: "image/png" });
  }
  expect.soft(result.problems, `New HUD ${what} on ${profile.label} (${profile.width}x${profile.height})`).toEqual([]);
};

/** The arrangement, then the chat drawer on each tab and from the switcher's capsule. */
export const checkHudNew = async (page: Page, profile: Profile): Promise<string | null> => {
  await page.mouse.move(1, 1).catch(() => undefined);
  await report(page, profile, "arrangement", await page.evaluate(measureHud, { tolerance: TOLERANCE, minTap: MIN_TAP, touch: profile.touch }));

  const ticker = page.locator(".chat-box:not(.chat-box--open) .chat-box__tab");
  if (!(await ticker.isVisible().catch(() => false))) return "World chat is off on this yard";
  await ticker.click();
  await page.waitForTimeout(500);
  await report(page, profile, "chat tab", await page.evaluate(measureDrawer, { tolerance: TOLERANCE, page: "chat" as const }));
  await page.locator(".chat-box__page-tab", { hasText: "My yards" }).click();
  await page.waitForTimeout(500);
  await report(page, profile, "My yards tab", await page.evaluate(measureDrawer, { tolerance: TOLERANCE, page: "yards" as const }));
  await page.locator(".chat-box__close").click();
  await page.waitForTimeout(400);
  // The switcher's capsule opens the chat straight on My yards.
  const capsule = page.locator(".hud-new__row .yard-switcher__button");
  if (await capsule.isVisible().catch(() => false)) {
    await capsule.click();
    await page.waitForTimeout(500);
    await report(page, profile, "My yards from the capsule", await page.evaluate(measureDrawer, { tolerance: TOLERANCE, page: "yards" as const }));
    await page.locator(".chat-box__close").click();
    await page.waitForTimeout(400);
  }
  return null;
};
