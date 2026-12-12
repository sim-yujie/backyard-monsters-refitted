import { expect, test, type Page } from "@playwright/test";
import { BUSY_PAGE_TIMEOUT, closeAll, openWindows } from "./game";
import type { Profile } from "./profiles";

/**
 * More's fan (the bubble menu, web/src/ui/yard/BubbleMenu.ts) at its busiest:
 * every button it can hold shown (a sandbox yard hides Defences, Alliance and
 * Reports, so the check shows them), opened, and each bubble, its disc and its
 * sign, wholly on the screen below the top bar and pressable at its middle.
 * On a 390x664 phone the column ran up under the top bar and Mail, Alliance
 * and Reports could not be pressed; on a phone on its side the top row sat
 * half under it (old-layout fix, beta 9).
 */

const TOLERANCE = 2;
/** How long the bubbles take to fly out (bubble-menu.css: 300 ms, 40 ms apart). */
const FLY_MS = 900;

interface FanReport {
  readonly problems: string[];
  readonly notes: string[];
}

/** Shows every button the fan holds; returns the ones it showed, to hide again. */
const showAll = (): string[] => {
  const shown: string[] = [];
  for (const item of document.querySelectorAll<HTMLElement>(".bubble-menu__fan > .yard-dock__button")) {
    if (!item.hidden) continue;
    item.hidden = false;
    shown.push(item.dataset["dock"] ?? "");
  }
  return shown;
};

const hideAgain = (names: string[]): void => {
  for (const name of names) {
    const item = document.querySelector<HTMLElement>(
      `.bubble-menu__fan > .yard-dock__button[data-dock="${CSS.escape(name)}"]`,
    );
    if (item) item.hidden = true;
  }
};

/** Measured in the page: every bubble on the screen, under the top bar, not covered. */
const measureFan = (tolerance: number): FanReport => {
  const problems: string[] = [];
  const notes: string[] = [];
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const hud = document.querySelector(".hud");
  const hudBottom = hud ? Math.max(0, hud.getBoundingClientRect().bottom) : 0;
  const items = [...document.querySelectorAll<HTMLElement>(".bubble-menu__fan > .yard-dock__button")].filter(
    (item) => !item.hidden,
  );
  notes.push(`${items.length} bubbles, top bar ends at ${Math.round(hudBottom)}`);
  if (items.length === 0) problems.push("the fan shows no bubbles");
  for (const item of items) {
    const name = item.dataset["dock"] ?? "?";
    const disc = item.querySelector(".yard-dock__disc") ?? item;
    const label = item.querySelector(".yard-dock__label");
    for (const [part, element] of [["disc", disc], ["sign", label]] as const) {
      if (!element) continue;
      const box = element.getBoundingClientRect();
      if (box.width < 1 || box.height < 1) continue;
      if (box.top < hudBottom - tolerance)
        problems.push(`${name}'s ${part} runs under the top bar (top ${Math.round(box.top)}, bar ends ${Math.round(hudBottom)})`);
      else if (box.left < -tolerance || box.right > vw + tolerance || box.bottom > vh + tolerance)
        problems.push(
          `${name}'s ${part} sticks out of the ${vw}x${vh} screen (${Math.round(box.left)},${Math.round(box.top)} to ${Math.round(box.right)},${Math.round(box.bottom)})`,
        );
    }
    const box = disc.getBoundingClientRect();
    const hit = document.elementFromPoint((box.left + box.right) / 2, (box.top + box.bottom) / 2);
    if (!hit || !item.contains(hit)) {
      const what = hit ? `${hit.tagName.toLowerCase()}.${String(hit.className).split(" ")[0]}` : "nothing";
      problems.push(`${name} is covered by ${what} at its middle`);
    }
  }
  return { problems, notes };
};

/** Opens More with every bubble showing and checks them; the reason when there is no fan, else null. */
export const checkFan = async (page: Page, profile: Profile): Promise<string | null> => {
  await closeAll(page);
  const more = page.locator('.yard-dock__button[data-dock="more"]').first();
  if ((await more.count()) === 0 || !(await more.isVisible())) return "no More button on this screen";
  const shown = await page.evaluate(showAll);
  try {
    await more.click({ timeout: BUSY_PAGE_TIMEOUT });
    await page.waitForTimeout(FLY_MS);
    // Let the bubbles land (a busy CI page draws late), then measure until two readings agree.
    await page
      .evaluate(async () => {
        const fan = document.querySelector(".bubble-menu");
        const flying = fan?.getAnimations({ subtree: true }) ?? [];
        await Promise.race([
          Promise.all(flying.map((animation) => animation.finished.catch(() => undefined))),
          new Promise((done) => setTimeout(done, 3000)),
        ]);
      })
      .catch(() => undefined);
    let report = await page.evaluate(measureFan, TOLERANCE);
    for (let tries = 0; tries < 5 && report.problems.length > 0; tries += 1) {
      await page.waitForTimeout(400);
      report = await page.evaluate(measureFan, TOLERANCE);
    }
    test.info().annotations.push({ type: "layout", description: `More's fan: ${report.notes.join("; ")}` });
    if (report.problems.length > 0) {
      const body = await page.screenshot({ timeout: 15_000 }).catch(() => null);
      if (body) await test.info().attach(`${profile.id}-more-fan.png`, { body, contentType: "image/png" });
    }
    expect.soft(report.problems, `More's fan on ${profile.label} (${profile.width}x${profile.height})`).toEqual([]);
  } finally {
    await page.keyboard.press("Escape").catch(() => undefined);
    await page.evaluate(hideAgain, shown).catch(() => undefined);
    await page.waitForTimeout(400);
  }
  return null;
};

/** A press anywhere in More's box (More or a bubble): which, its click count, and when. */
interface FanPress {
  readonly dock: string;
  readonly detail: number;
  readonly at: number;
}

/** Starts (or empties) the page's record of presses in More's box. */
const recordPresses = (): void => {
  const record = globalThis as unknown as { __fanPresses?: FanPress[]; __fanPressWatch?: boolean };
  record.__fanPresses = [];
  if (record.__fanPressWatch) return;
  record.__fanPressWatch = true;
  document.addEventListener(
    "click",
    (event) => {
      const target = event.target instanceof Element ? event.target : null;
      if (!target?.closest(".bubble-menu")) return;
      record.__fanPresses?.push({
        dock: target.closest<HTMLElement>("[data-dock]")?.dataset["dock"] ?? "?",
        detail: event.detail,
        at: performance.now(),
      });
    },
    true,
  );
};

const readPresses = (): FanPress[] =>
  (globalThis as unknown as { __fanPresses?: FanPress[] }).__fanPresses ?? [];

/** Opens More by a press and reads what is under its middle 0, 50, 150 and 300 ms later. */
const underMoreAsItOpens = async (): Promise<string[]> => {
  const more = document.querySelector<HTMLElement>('.yard-dock__button[data-dock="more"]');
  if (!more) return ["no More button"];
  const box = (more.querySelector(".yard-dock__disc") ?? more).getBoundingClientRect();
  const x = (box.left + box.right) / 2;
  const y = (box.top + box.bottom) / 2;
  const problems: string[] = [];
  const start = performance.now();
  more.click();
  for (const at of [0, 50, 150, 300]) {
    const wait = start + at - performance.now();
    if (wait > 0) await new Promise((done) => setTimeout(done, wait));
    const hit = document.elementFromPoint(x, y);
    if (!hit || !more.contains(hit)) {
      const what = hit?.closest<HTMLElement>("[data-dock]")?.dataset["dock"] ?? hit?.tagName.toLowerCase() ?? "nothing";
      problems.push(`${Math.round(performance.now() - start)} ms after More opened, its middle is ${what}, not More`);
    }
  }
  if (!document.querySelector(".bubble-menu--open")) problems.push("a press on More did not open the fan");
  return problems;
};

const fanState = (page: Page) =>
  page.evaluate(() => ({
    open: document.querySelector(".bubble-menu")?.classList.contains("bubble-menu--open") === true,
    expanded:
      document.querySelector('.yard-dock__button[data-dock="more"]')?.getAttribute("aria-expanded") === "true",
  }));

/**
 * Quick presses on More (live bug #94, patch 11.1): the bubbles start folded
 * on More and the last one sat on top of it, so a second press soon after
 * the first opened Daydream or Reports, and on a desktop one press 150-300 ms
 * after the mouse came to rest on More did too. Checks that More's middle
 * stays More while the fan flies out, that hovering then one press pins the
 * fan open (a mouse), and that a double-click or double-tap leaves it open;
 * none of them may press a bubble or open a window.
 */
export const checkFanPresses = async (page: Page, profile: Profile): Promise<string | null> => {
  await closeAll(page);
  const more = page.locator('.yard-dock__button[data-dock="more"]').first();
  if ((await more.count()) === 0 || !(await more.isVisible())) return "no More button on this screen";
  const shown = await page.evaluate(showAll);
  const where = `${profile.label} (${profile.width}x${profile.height})`;
  const size = page.viewportSize() ?? { width: profile.width, height: profile.height };
  const away = { x: Math.round(size.width / 2), y: Math.round(size.height * 0.3) };
  const shut = async () => {
    await page.keyboard.press("Escape").catch(() => undefined);
    await page.waitForTimeout(500);
  };
  const strayPresses = (presses: FanPress[]) =>
    presses.filter((press) => press.dock !== "more").map((press) => press.dock);
  const windowsOpen = () => openWindows(page).filter({ visible: true }).count();
  const faults: string[] = [];
  const want = (ok: boolean, what: string) => {
    if (!ok) faults.push(what);
  };
  try {
    await page.evaluate(recordPresses);

    // 1. More's middle stays More while the bubbles fly out of it.
    faults.push(...(await page.evaluate(underMoreAsItOpens)));
    await shut();
    if (!profile.touch) await page.mouse.move(away.x, away.y);

    const box = await more.locator(".yard-dock__disc").boundingBox();
    if (!box) return "More has no disc to press";
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;

    // 2. A mouse rests on More (the fan opens by itself after 90 ms), one press 200 ms later.
    if (!profile.touch) {
      await page.evaluate(recordPresses);
      await page.mouse.move(cx, cy, { steps: 3 });
      await page.waitForTimeout(200);
      await page.mouse.down();
      await page.mouse.up();
      await page.waitForTimeout(400);
      // Pinned: the fan stays when the mouse leaves.
      await page.mouse.move(away.x, away.y);
      await page.waitForTimeout(700);
      const state = await fanState(page);
      const presses = await page.evaluate(readPresses);
      want(state.open && state.expanded, "hover, then one press on More: the fan is not open and pinned");
      want(strayPresses(presses).length === 0, `hover, then one press on More pressed ${strayPresses(presses).join(", ")}`);
      want((await windowsOpen()) === 0, "hover, then one press on More opened a window");
      await shut();
      await closeAll(page);
    }

    // 3. A double-click (a mouse) or double-tap (a touch screen) on More.
    await page.evaluate(recordPresses);
    if (profile.touch) {
      await page.touchscreen.tap(cx, cy);
      await page.touchscreen.tap(cx, cy);
    } else {
      await page.mouse.dblclick(cx, cy);
    }
    await page.waitForTimeout(800);
    const state = await fanState(page);
    const presses = await page.evaluate(readPresses);
    const what = profile.touch ? "a double-tap" : "a double-click";
    want(strayPresses(presses).length === 0, `${what} on More pressed ${strayPresses(presses).join(", ")}`);
    want((await windowsOpen()) === 0, `${what} on More opened a window`);
    // Two presses that the page saw as one double press must leave the fan open
    // (a page too busy to take the second tap within 300 ms saw two single taps).
    const [first, second] = presses;
    const double = second !== undefined && first !== undefined && (second.detail > 1 || second.at - first.at < 300);
    test.info().annotations.push({
      type: "fan presses",
      description: `${what}: ${presses.map((press) => `${press.dock}(${press.detail})@${Math.round(press.at - (first?.at ?? 0))}ms`).join(" ")}`,
    });
    if (double) want(state.open, `${what} on More shut the fan`);

    if (faults.length > 0) {
      const body = await page.screenshot({ timeout: 15_000 }).catch(() => null);
      if (body) await test.info().attach(`${profile.id}-more-presses.png`, { body, contentType: "image/png" });
    }
    expect.soft(faults, `Quick presses on More on ${where}`).toEqual([]);
  } finally {
    await shut();
    await page.evaluate(hideAgain, shown).catch(() => undefined);
    await page.waitForTimeout(400);
  }
  return null;
};
