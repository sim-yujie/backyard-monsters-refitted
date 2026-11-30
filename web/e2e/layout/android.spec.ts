import { expect, test, type Page } from "@playwright/test";
import { settings } from "./settings";

/**
 * Android Chrome taps on the "Your outpost" card's buttons (live bug, 29 Nov
 * 2026). In Chrome a monster tile half-hidden under the card's buttons took
 * the taps meant for them: on some phones Open did nothing, on others Move
 * out and Bring in too, and with the phone on its side every button. Safari
 * (the rest of the layout check) was fine, so this one file runs in Chromium
 * (the `android-chromium` project in playwright.config.ts), on the screens
 * where it failed, with both of the build's preview cards: a plain outpost
 * with one kind housed, and the busiest one. No sign-in: the cards open from
 * the build's preview over the sign-in screen, once it is up (see
 * `waitForSignInScreen`).
 *
 * Every foot button must be the top element at its centre, and a real tap
 * there must reach it.
 */

/** Android Chrome screens (CSS px) where a tile sat under the buttons. */
const SCREENS: readonly (readonly [number, number])[] = [
  [412, 732],
  [412, 760],
  [393, 760],
  [412, 915],
  [393, 873],
  [844, 390],
  [915, 412],
];

const KINDS = ["few", "busy"] as const;

/**
 * Waits until the game shows its sign-in screen. Every scene change empties
 * the overlay (`SceneManager.exitCurrent` clears every layer), and a fresh
 * page changes scene twice: into the boot screen, then on a later frame to
 * the sign-in screen. The card preview's hook is often ready before either,
 * so a card opened then was wiped and never seen (flaky, 30 Nov 2026). The
 * sign-in screen's wrapper goes in straight after the last clear, so once it
 * is there the card stays.
 */
const waitForSignInScreen = async (page: Page): Promise<void> => {
  await page.locator(".overlay__layer .scene-centre--login").waitFor({ timeout: 60_000 });
};

/** Opens the preview card of `kind`, its pictures loaded and its opening done. */
const openCard = async (page: Page, kind: (typeof KINDS)[number]): Promise<void> => {
  const opened = await page.evaluate((which) => {
    const open = (globalThis as Record<string, unknown>)["__yardCardPreview"];
    if (typeof open !== "function") return false;
    const shut = (open as (kind: string) => unknown)(which);
    (globalThis as Record<string, unknown>)["__yardCardClose"] = shut;
    return typeof shut === "function";
  }, kind);
  expect(opened, "the build's yard card preview opens").toBe(true);
  const card = page.locator(".overlay__layer .yard-card").first();
  await card.waitFor({ timeout: 10_000 });
  await page
    .waitForFunction(
      () => [...document.querySelectorAll(".overlay__layer .yard-card img")].every((image) => (image as HTMLImageElement).complete),
      null,
      { timeout: 10_000 },
    )
    .catch(() => undefined);
  await page.evaluate(async () => {
    const card = document.querySelector(".overlay__layer .yard-card");
    const running = card?.getAnimations({ subtree: true }) ?? [];
    await Promise.race([Promise.all(running.map((one) => one.finished.catch(() => undefined))), new Promise((done) => setTimeout(done, 2000))]);
  });
};

const closeCard = async (page: Page): Promise<void> => {
  await page.evaluate(() => {
    const shut = (globalThis as Record<string, unknown>)["__yardCardClose"];
    if (typeof shut === "function") (shut as () => void)();
  });
  await page.locator(".overlay__layer .yard-card").waitFor({ state: "detached", timeout: 5_000 });
};

/** Each shown foot button: its name, its centre, and what is on top there. */
const footButtons = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>(".overlay__layer .yard-card .yard-card__foot .btn")]
      .filter((button) => button.getBoundingClientRect().width > 0)
      .map((button) => {
        const box = button.getBoundingClientRect();
        const x = box.left + box.width / 2;
        const y = box.top + box.height / 2;
        const top = document.elementFromPoint(x, y);
        const name = /yard-card__(?!label)[\w-]+/.exec(button.className)?.[0] ?? button.className;
        return {
          name,
          x,
          y,
          onTop: top !== null && button.contains(top),
          top: top ? `${top.tagName.toLowerCase()}.${String(top.className).split(" ")[0]}` : "nothing",
        };
      }),
  );

for (const [width, height] of SCREENS) {
  test(`yard card buttons take taps on Android Chrome, ${width}x${height}`, async ({ browser }) => {
    const context = await browser.newContext({
      viewport: { width, height },
      deviceScaleFactor: 1,
      hasTouch: true,
      isMobile: true,
    });
    const page = await context.newPage();
    try {
      await page.goto(settings.webUrl);
      await page.waitForFunction(() => typeof (globalThis as Record<string, unknown>)["__yardCardPreview"] === "function", null, {
        timeout: 60_000,
      });
      await waitForSignInScreen(page);
      const problems: string[] = [];
      for (const kind of KINDS) {
        await openCard(page, kind);
        const buttons = await footButtons(page);
        expect(buttons.length, `${kind} card shows its buttons`).toBeGreaterThan(2);
        for (const button of buttons) {
          if (!button.onTop) problems.push(`${kind}: ${button.name} is under ${button.top}`);
        }
        await page.evaluate(() => {
          const heard: string[] = [];
          (globalThis as Record<string, unknown>)["__yardCardTaps"] = heard;
          for (const button of document.querySelectorAll<HTMLElement>(".overlay__layer .yard-card .yard-card__foot .btn")) {
            const name = /yard-card__(?!label)[\w-]+/.exec(button.className)?.[0] ?? button.className;
            button.addEventListener("click", () => heard.push(name), { capture: true });
          }
        });
        for (const button of buttons) {
          await page.touchscreen.tap(button.x, button.y);
          await page.waitForTimeout(150);
        }
        const heard = await page.evaluate(() => (globalThis as Record<string, unknown>)["__yardCardTaps"] as string[]);
        for (const button of buttons) {
          if (!heard.includes(button.name)) problems.push(`${kind}: a tap on ${button.name} did not reach it`);
        }
        if (problems.some((problem) => problem.startsWith(`${kind}:`))) {
          await page.screenshot({ path: test.info().outputPath(`yard-card-${kind}-${width}x${height}.png`) }).catch(() => undefined);
        }
        await closeCard(page);
      }
      expect(problems, "every yard card button takes its tap").toEqual([]);
    } finally {
      await context.close();
    }
  });
}
