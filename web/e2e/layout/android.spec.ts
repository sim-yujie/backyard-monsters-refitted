import { expect, test, type Page } from "@playwright/test";
import { retryOnlyBrowserCrashes } from "./crashRetry";
import { fillWorldChat, openGame } from "./game";
import type { Profile } from "./profiles";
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
 * the build's preview over the sign-in screen.
 *
 * The preview hook is there before the sign-in screen is (it loads with the
 * page, the game's first screen still says "Starting…"), and the switch to the
 * sign-in screen clears every window on the page, so a card opened that early
 * vanished and the check timed out waiting for it (CI, 2 Dec 2026: a busy
 * runner's late frames widened that moment). The cards open once the sign-in
 * screen shows.
 *
 * Every foot button must be the top element at its centre, and a real tap
 * there must reach it.
 */

// A retry only after a browser crash (crashRetry.ts).
retryOnlyBrowserCrashes();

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
      // The first screen settled: the sign-in screen is up, so no screen switch clears the card.
      await page.locator(".scene-centre--login").waitFor({ timeout: 60_000 });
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

/**
 * Android Chrome taps round the chat's emoji picker (live bug, 26 Dec 2026):
 * emojis scrolled out of sight took the taps meant for Send, so each press
 * added one more emoji (`emoji.css` `.emoji-picker__body`). The picker is scrolled bit by bit through a row and
 * more; every button round its grid must be the top element all over, and a
 * real tap on Send must send.
 */
const CHAT_SCREENS: readonly (readonly [number, number])[] = [
  [412, 915],
  [360, 740],
  [915, 412],
];

for (const [width, height] of CHAT_SCREENS) {
  test(`chat buttons take taps with the emojis open on Android Chrome, ${width}x${height}`, async ({ browser }, info) => {
    const profile: Profile = {
      id: `android-${width}x${height}`,
      label: "Android phone",
      width,
      height,
      touch: true,
      context: { viewport: { width, height }, screen: { width, height }, deviceScaleFactor: 1, hasTouch: true, isMobile: true },
    };
    const { context, page } = await openGame(browser, profile, info.parallelIndex);
    try {
      const said = await fillWorldChat(page, 2);
      // A full room without waiting for one: the lines sent, shown again and again.
      await page.evaluate(() => {
        const box = document.querySelector<HTMLElement>(".chat-box--open > .chat-box__lines")!;
        const sent = [...box.querySelectorAll(".chat-line")];
        for (let copy = 0; copy < 20; copy += 1) box.append(...sent.map((line) => line.cloneNode(true)));
      });
      const lines = await page.evaluate(async () => {
        const box = document.querySelector<HTMLElement>(".chat-box--open > .chat-box__lines")!;
        const found = new Set<string>();
        const most = box.scrollHeight - box.clientHeight;
        for (let scroll = Math.max(0, most - 120); scroll <= most; scroll += 6) {
          box.scrollTop = scroll;
          await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
          const { left, right, top, bottom } = box.getBoundingClientRect();
          for (const y of [top - 3, top - 8, top - 16, bottom + 3, bottom + 8, bottom + 16]) {
            for (const across of [0.15, 0.3, 0.5, 0.8]) {
              if (document.elementFromPoint(left + (right - left) * across, y)?.closest(".chat-line")) found.add(`${y < top ? "above" : "under"} the lines`);
            }
          }
        }
        return { room: most, found: [...found] };
      });
      expect(lines.room, `the chat has lines to scroll (${said})`).toBeGreaterThan(60);
      expect(lines.found, "no chat line takes taps outside its box").toEqual([]);
      await page.locator(".chat-box__form .emoji-button").tap();
      await page.locator(".emoji-picker__emoji img").first().waitFor({ timeout: 20_000 });
      await page.waitForTimeout(600);
      const covered = await page.evaluate(async () => {
        const body = document.querySelector<HTMLElement>(".emoji-picker__body")!;
        const found = new Set<string>();
        for (let scroll = 0; scroll <= 176; scroll += 8) {
          body.scrollTop = scroll;
          await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
          const around = document.querySelectorAll<HTMLElement>(
            ".chat-box__send, .chat-box__input, .chat-box__form .emoji-button, .emoji-picker__tab, .emoji-picker__close, .emoji-picker__search, .emoji-picker__jump",
          );
          const clip = document.querySelector(".emoji-picker__jumps")!.getBoundingClientRect();
          for (const one of around) {
            const box = one.getBoundingClientRect();
            const jump = one.classList.contains("emoji-picker__jump");
            for (const across of [0.1, 0.5, 0.9]) {
              for (const down of [0.08, 0.3, 0.5, 0.7, 0.92]) {
                const x = box.left + box.width * across;
                const y = box.top + box.height * down;
                if (box.width === 0 || (jump && (x < clip.left || x > clip.right))) continue;
                const top = document.elementFromPoint(x, y);
                if (top?.closest(".emoji-picker__emoji")) found.add(`${one.className}: an emoji is on top, scrolled ${scroll}`);
              }
            }
          }
        }
        return [...found];
      });
      expect(covered, "no emoji lies over a button round the picker").toEqual([]);
      const input = page.locator(".chat-box__input");
      const emojis = page.locator(".emoji-picker__emoji:visible");
      await emojis.nth(3).tap();
      await expect(input).not.toHaveValue("");
      const send = (await page.locator(".chat-box__send").boundingBox())!;
      await page.touchscreen.tap(send.x + send.width / 2, send.y + send.height / 2);
      await expect(input).toHaveValue("");
      await expect(page.locator(".emoji-picker")).toHaveCount(0);
    } finally {
      await context.close();
    }
  });
}
