import { expect, type Page } from "@playwright/test";
import type { Profile } from "./profiles";
import { settings } from "./settings";

/**
 * World chat open, then with the yards list open too (owner, beta 12, 16 Dec 2026: the
 * open chat covered the "Your yards" list on a computer; the owner picked
 * layout A of three: the capsule at the top left, the chat growing up from
 * the bottom left, the list opening beside it). On every screen:
 *
 * - the open chat, its sign and its close disc are on the screen and the
 *   close disc, the room tabs and the input are not covered;
 * - the lines show at least one line's height;
 * - its rows (the sign, Chat | My yards, the rooms, the lines, the input) lie
 *   clear of each other, on an upright phone at two taller screens too (owner,
 *   24 Dec 2026: Chat | My yards lay on the rooms on a phone 771 px tall);
 * - the chat covers none of the dock's buttons, the yard switcher's capsule
 *   or its open list, the Notice Board's button, the top bar and the account
 *   pill (a phone's full sheet is the whole screen on purpose: only the
 *   half sheet is held to this);
 * - the yards list stays on the screen and off the dock, the Notice Board's
 *   button and the top bar.
 */

/** Rounding and borders. */
const TOLERANCE = 1;
/** Upright iPhones under Safari's bars, taller than the profile with bars (390x664). */
const TALLER_PHONES = [
  { width: 402, height: 724 },
  { width: 430, height: 771 },
  { width: 440, height: 800 },
] as const;
/** One line of chat, the least the lines may show. */
const MIN_LINES_PX = 30;

interface Report {
  readonly problems: string[];
  readonly notes: string[];
}

const measure = ({ tolerance, minLines, withList }: { tolerance: number; minLines: number; withList: boolean }): Report => {
  const fmt = (b: DOMRect): string =>
    `${Math.round(b.left)},${Math.round(b.top)} to ${Math.round(b.right)},${Math.round(b.bottom)}`;
  const shown = (element: Element | null): element is HTMLElement =>
    element instanceof HTMLElement && element.getClientRects().length > 0 && getComputedStyle(element).visibility !== "hidden";
  const overlap = (a: DOMRect, b: DOMRect): boolean =>
    Math.min(a.right, b.right) - Math.max(a.left, b.left) > tolerance &&
    Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > tolerance;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const offScreen = (b: DOMRect): boolean =>
    b.left < -tolerance || b.top < -tolerance || b.right > vw + tolerance || b.bottom > vh + tolerance;

  const problems: string[] = [];
  const list = document.querySelector<HTMLElement>(".yard-switcher__list");
  const listProblems = (): void => {
    if (!shown(list)) return;
    const b = list.getBoundingClientRect();
    if (offScreen(b)) problems.push(`the yards list runs off the screen (${fmt(b)})`);
    // A phone's yards sheet stands over the dock on purpose.
    const sheet = getComputedStyle(list).position === "fixed";
    const keep = sheet ? ".hud--corner .hud__bar" : ".yard-dock__button, .yard-collect, .friends-button, .hud--corner .hud__bar";
    for (const other of document.querySelectorAll<HTMLElement>(keep)) {
      if (!shown(other) || list.contains(other)) continue;
      const o = other.getBoundingClientRect();
      if (o.width > 0 && overlap(b, o)) problems.push(`the yards list ${fmt(b)} covers .${other.classList[0]} ${fmt(o)}`);
    }
  };
  const chat = document.querySelector<HTMLElement>(".chat-box.chat-box--open");
  if (!shown(chat)) {
    // A phone shows one sheet at a time: the yards sheet stands in for the chat.
    if (withList && shown(list) && getComputedStyle(list).position === "fixed") {
      listProblems();
      return { problems, notes: [`yards sheet ${fmt(list.getBoundingClientRect())}`] };
    }
    return { problems: ["World chat did not open"], notes: [] };
  }
  const c = chat.getBoundingClientRect();
  const full = chat.dataset["sheet"] === "full" && getComputedStyle(chat).zIndex !== "2";
  const parts: [string, HTMLElement | null][] = [
    ["sign", chat.querySelector(".chat-box__title")],
    ["close disc", chat.querySelector(".chat-box__close")],
    ["input", chat.querySelector(".chat-box__input")],
    ["room tabs", chat.querySelector(".chat-box__rooms")],
  ];
  if (offScreen(c)) problems.push(`the open chat runs off the screen (${fmt(c)})`);
  for (const [name, part] of parts) {
    if (!shown(part)) {
      // The sign steps aside where the tabs need its row (a short upright phone, a phone typing on its side).
      if (name !== "room tabs" && name !== "sign") problems.push(`the chat's ${name} does not show`);
      continue;
    }
    const b = part.getBoundingClientRect();
    if (offScreen(b)) problems.push(`the chat's ${name} runs off the screen (${fmt(b)})`);
    if (name === "sign") continue;
    const top = document.elementFromPoint(b.left + b.width / 2, b.top + Math.min(b.height / 2, 12));
    if (!top || !chat.contains(top)) {
      const by = top instanceof HTMLElement ? `.${[...top.classList].join(".") || top.tagName}` : "nothing";
      problems.push(`the chat's ${name} is covered by ${by}`);
    }
  }
  const lines = chat.querySelector<HTMLElement>(".chat-box__lines");
  const l = lines?.getBoundingClientRect();
  if (!l || l.height < minLines) problems.push(`the chat's lines are ${Math.round(l?.height ?? 0)} px tall: not one line`);

  const rows = [".chat-box__title", ".chat-box__page-tab", ".chat-box__room", ".chat-box__rule", ".chat-box__lines", ".chat-box__form"].map(
    (selector) => [...chat.querySelectorAll<HTMLElement>(selector)].filter(shown).map((part) => ({ selector, box: part.getBoundingClientRect() })),
  );
  rows.forEach((row, at) => {
    for (const under of rows.slice(at + 1).flat()) {
      const over = row.find((part) => overlap(part.box, under.box));
      if (over) problems.push(`the chat's ${over.selector} ${fmt(over.box)} lies on its ${under.selector} ${fmt(under.box)}`);
    }
  });

  const headParts = [...chat.querySelectorAll<HTMLElement>(".chat-box__title, .chat-box__close")]
    .filter(shown)
    .map((part) => part.getBoundingClientRect());
  const others: Record<string, string> = {
    "dock button": ".yard-dock__button, .yard-collect, .friends-button",
    "yard switcher": ".yard-switcher__capsule",
    "yards list": ".yard-switcher__list",
    "top bar": ".hud--corner .hud__bar, .account-menu__button--pill",
  };
  if (!full) {
    for (const [name, selector] of Object.entries(others)) {
      for (const other of document.querySelectorAll<HTMLElement>(selector)) {
        if (!shown(other) || chat.contains(other)) continue;
        const o = other.getBoundingClientRect();
        if (o.width === 0) continue;
        if ([c, ...headParts].some((part) => overlap(part, o)))
          problems.push(`the open chat ${fmt(c)} covers the ${name} ${fmt(o)}`);
      }
    }
  }
  listProblems();
  return { problems, notes: [`chat ${fmt(c)}${full ? " (full sheet)" : ""}, list ${shown(list) ? fmt(list.getBoundingClientRect()) : "closed"}`] };
};

/**
 * Lets the chat's and the yards list's opening slides end: measured mid-slide
 * (WebKit draws slowly in CI) a sheet still stands 12 or 40 px low.
 */
const settled = (page: Page): Promise<unknown> =>
  page.evaluate(() =>
    Promise.all(
      [...document.querySelectorAll(".chat-box, .yard-switcher__list")]
        .flatMap((element) => element.getAnimations())
        .map((animation) => animation.finished.catch(() => undefined)),
    ),
  );

/** Opens the chat, then the yards list too where the yard has one, and measures. */
export const checkChatLayouts = async (page: Page, profile: Profile): Promise<string | null> => {
  const tab = page.locator(".chat-box__tab").first();
  if ((await page.locator(".chat-box").count()) === 0) return "no World chat on this yard";
  const close = page.locator(".chat-box--open .chat-box__close").first();
  if (await close.isVisible().catch(() => false)) await close.click();
  await page.keyboard.press("Escape").catch(() => undefined);
  await tab.click();
  await page.waitForTimeout(400);
  await settled(page);
  const where = `World chat on ${profile.label} (${profile.width}x${profile.height})`;
  const alone = await page.evaluate(measure, { tolerance: TOLERANCE, minLines: MIN_LINES_PX, withList: false });
  expect.soft(alone.problems, `${where}: ${alone.notes.join("; ")}`).toEqual([]);
  if (profile.touch && profile.width <= 620) {
    // The click's mouse would hover over More on the next screen and open its fan, which hides the chat.
    await page.mouse.move(4, 4);
    for (const size of TALLER_PHONES) {
      await page.setViewportSize(size);
      await page.waitForTimeout(400);
      await settled(page);
      if (settings.allShots) await page.screenshot({ path: `e2e/layout/results/chat-${size.width}x${size.height}.png` });
      const taller = await page.evaluate(measure, { tolerance: TOLERANCE, minLines: MIN_LINES_PX, withList: false });
      expect.soft(taller.problems, `World chat on a phone ${size.width}x${size.height}: ${taller.notes.join("; ")}`).toEqual([]);
    }
    await page.setViewportSize({ width: profile.width, height: profile.height });
    await page.waitForTimeout(400);
  }
  // A full sheet (a phone on its side) stands over the dock: the yards
  // list is opened with the chat folded, as a player would.
  if (await page.locator('.chat-box--open[data-sheet="full"]').isVisible().catch(() => false)) {
    await close.click();
    await page.waitForTimeout(300);
  }
  const capsule = page.locator(".yard-switcher__button").first();
  // The new HUD (the default since 16 Dec 2026) opens the yards list as the chat's My yards tab: hudNew.ts checks it.
  const drawer = await page.evaluate(() => document.documentElement.getAttribute("data-hud") === "new");
  if (!drawer && (await capsule.isVisible().catch(() => false))) {
    await capsule.click();
    await page.waitForTimeout(400);
    await settled(page);
    const both = await page.evaluate(measure, { tolerance: TOLERANCE, minLines: MIN_LINES_PX, withList: true });
    expect.soft(both.problems, `${where}, yards list open: ${both.notes.join("; ")}`).toEqual([]);
  }
  await page.keyboard.press("Escape").catch(() => undefined);
  if (await close.isVisible().catch(() => false)) await close.click();
  return null;
};
