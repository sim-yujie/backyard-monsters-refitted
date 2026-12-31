import {
  request,
  type Browser,
  type BrowserContext,
  type Locator,
  type Page,
} from "@playwright/test";
import { settings } from "./settings";
import { emptyCard, fillCard } from "./yourCard";
import type { Profile } from "./profiles";
import { capFrames, plainEdges } from "./frameCap";
import { SMOOTH_GUARD_KEY, YARD_QUIET, quietYard } from "./quietYard";

/**
 * Driving the game for the layout check: sign in, wait for the yard, open and
 * close windows, fill World chat. Everything goes through the real client and
 * the real server (started by playwright.config.ts).
 */

/** The account globalSetup made, one per worker so logins never sign each other out. */
export const account = (workerIndex: number): { email: string; password: string } => {
  const list = JSON.parse(process.env["LAYOUT_ACCOUNTS"] ?? "[]") as {
    email: string;
    password: string;
  }[];
  const picked = list[workerIndex % Math.max(1, list.length)];
  if (!picked)
    throw new Error(
      "No layout-check account: globalSetup did not run (LAYOUT_ACCOUNTS is empty).",
    );
  return picked;
};

/**
 * Signs in over the API and returns the session the client keeps in
 * localStorage (`bymr.session`, web/src/api/auth.ts). Each sign-in makes a new
 * token and drops the old one, so every context gets its own.
 */
const signIn = async (email: string, password: string): Promise<Record<string, unknown>> => {
  const api = await request.newContext({ baseURL: settings.serverUrl });
  try {
    const response = await api.post(`/api/${settings.apiVersion}/player/getinfo`, {
      form: { email, password, sessionType: "game" },
    });
    const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    if (
      !response.ok() ||
      typeof body["token"] !== "string" ||
      typeof body["userId"] !== "number"
    ) {
      throw new Error(
        `Sign-in for ${email} failed: HTTP ${response.status()} ${JSON.stringify(body).slice(0, 300)}`,
      );
    }
    return {
      token: body["token"],
      userId: body["userId"],
      username: body["username"] ?? null,
      picSquare: body["pic_square"] ?? null,
      sessionType: "game",
    };
  } finally {
    await api.dispose();
  }
};

export interface Game {
  readonly context: BrowserContext;
  readonly page: Page;
}

/**
 * A new context with the profile's device, signed in, on the yard. `look`
 * "classic" starts the page in the Classic look (Account Settings' switch,
 * web/src/game/classicLook.ts CLASSIC_LOOK_KEY), as the window sheet's
 * Classic pictures need; left out, the game's default (Modern).
 */
export const openGame = async (
  browser: Browser,
  profile: Profile,
  workerIndex: number,
  look?: "modern" | "classic",
): Promise<Game> => {
  const { email, password } = account(workerIndex);
  const session = await signIn(email, password);
  const context = await browser.newContext({ ...profile.context, baseURL: settings.webUrl });
  // Seeded once per tab: the game swaps the token for a fresh one on boot and
  // the server drops the old one, so a reload must keep the game's own copy.
  await context.addInitScript((stored) => {
    try {
      if (window.sessionStorage.getItem("layout-check-seeded")) return;
      window.localStorage.setItem("bymr.session", stored);
      window.sessionStorage.setItem("layout-check-seeded", "1");
    } catch {
      // No storage: the game shows its login screen and boot reports it.
    }
  }, JSON.stringify(session));
  await context.addInitScript(quietYard, { keys: YARD_QUIET, smoothKey: SMOOTH_GUARD_KEY });
  if (look === "classic") {
    await context.addInitScript(() => {
      try {
        window.localStorage.setItem("bymr.look", "classic");
      } catch {
        // No storage: the page stays Modern.
      }
    });
  }
  await context.addInitScript(capFrames, settings.fps);
  if (!settings.antialias) await context.addInitScript(plainEdges);
  await damageOwnYard(context);
  const page = await context.newPage();
  await page.goto("/");
  await waitForYard(page);
  return { context, page };
};

/** How many buildings come back damaged. */
const DAMAGED_BUILDINGS = 3;

/**
 * The yard comes back attacked (beta 9 play-test, 23 Nov 2026): a few
 * buildings below full health in the yard's answers, as for a player who
 * was raided. Then it brought a standing banner that sat on Build's tab row
 * and caught its taps; since 9 Dec 2026 it brings Flash's "Call the
 * repairman!" window instead, which the quiet login keeps shut here (the
 * check opens it as its own case, `openDamageWindow`). Only the browser's copy is changed: no walls, no
 * Town Hall, nothing saved. `/bm/yard/state` answers carry the health too
 * and would put it back, so they get the same damage.
 */
const damageOwnYard = async (context: BrowserContext): Promise<void> => {
  const damaged = new Set<string>();
  await context.route(/\/(base\/load|bm\/yard\/state)(\?|$)/, async (route) => {
    const response = await route.fetch();
    const text = await response.text();
    let body = text;
    try {
      const save = JSON.parse(text) as {
        buildingdata?: Record<string, { t?: unknown; rE?: unknown } | null>;
        buildinghealthdata?: unknown;
      };
      if (damaged.size === 0 && save.buildingdata && typeof save.buildingdata === "object") {
        for (const [key, building] of Object.entries(save.buildingdata)) {
          if (damaged.size >= DAMAGED_BUILDINGS) break;
          if (!building || typeof building.t !== "number" || building.t === 14 || building.t === 17) continue;
          if (building.rE) continue;
          damaged.add(key);
        }
      }
      if (damaged.size > 0 && "buildinghealthdata" in save) {
        // An empty one may come as [] (the save's PHP shape), which would drop string keys.
        const health: Record<string, number> =
          save.buildinghealthdata && !Array.isArray(save.buildinghealthdata) && typeof save.buildinghealthdata === "object"
            ? { ...(save.buildinghealthdata as Record<string, number>) }
            : {};
        for (const key of damaged) health[key] = 1;
        save.buildinghealthdata = health;
        body = JSON.stringify(save);
      }
    } catch {
      // Not JSON: passed on as it came.
    }
    await route.fulfill({ response, body });
  });
};

/** Waits for the own yard: Build enabled. Throws plainly for the ways a boot can fail. */
export const waitForYard = async (page: Page): Promise<void> => {
  const yard = page.locator('.yard-dock__button[data-dock="build"]:not([disabled])');
  const graphicsOff = page.locator(".graphics-off");
  const login = page.locator('input[type="password"]');
  await yard
    .or(graphicsOff)
    .or(login)
    .first()
    .waitFor({ state: "visible", timeout: settings.bootTimeout });
  if (await graphicsOff.isVisible()) {
    throw new Error(
      "The browser has no WebGL here (the game's 'graphics off' notice): not a layout fault.",
    );
  }
  if (await login.isVisible()) {
    throw new Error("The game showed its login screen: the stored session was refused.");
  }
  await expectQuietStart(page);
  await untilResponsive(page);
};

/**
 * Without a graphics card the first frames of the yard can hold the page for
 * many seconds: the first click after boot timed out on five screens while
 * the page was busy (layout check, 15 Nov). Waits until Build would take a
 * press and the page answers quickly twice in a row.
 */
const untilResponsive = async (page: Page, timeout = settings.bootTimeout): Promise<void> => {
  await page
    .locator('.yard-dock__button[data-dock="build"]:not([disabled])')
    .first()
    .click({ trial: true, timeout });
  const end = Date.now() + 15_000;
  let quick = 0;
  while (quick < 2 && Date.now() < end) {
    const start = Date.now();
    await page.evaluate(
      () => new Promise<void>((done) => requestAnimationFrame(() => setTimeout(done, 0))),
    );
    quick = Date.now() - start < 250 ? quick + 1 : 0;
  }
};

/** Nothing may sit over the yard at the start: the guided start or a pop-up would block every click. */
const expectQuietStart = async (page: Page): Promise<void> => {
  // Give login pop-ups a moment to appear, then put away any the server sent anyway.
  await page.waitForTimeout(1500);
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const blocking = await page.evaluate(() =>
      [...document.querySelectorAll(".overlay__layer--modal > *, .overlay__layer--guide > *")]
        .filter(
          (element) =>
            element instanceof HTMLElement &&
            !element.hidden &&
            element.getBoundingClientRect().height > 0,
        )
        .map((element) =>
          typeof element.className === "string" ? element.className : element.tagName,
        ),
    );
    if (blocking.length === 0) return;
    if (attempt === 2) {
      throw new Error(
        `Something covers the yard at the start (${blocking.join(", ")}). The account must be a finished ` +
          "sandbox yard and the server must run with QUIET_LOGIN=1.",
      );
    }
    await page.keyboard.press("Escape");
    await page.waitForTimeout(500);
  }
};

/** The windows the check opens, by their own class. */
const WINDOW_CLASSES = [
  ".build-menu",
  ".goals-panel",
  ".events-panel",
  ".clear-pick",
  ".defences-screen",
  ".shop-screen",
  ".attacks-popup",
  // The chat on its Messages tab (messages.ts opens it as a window; a phone's sheet covers the dock).
  ".chat-box--open.chat-box--messages",
  ".monsters-screen",
  ".friends-window",
  ".friends-screen",
  ".ach-screen",
  ".alliance-window",
  ".building-panel",
  ".auto-attack--result",
  ".xfer-tray",
  ".attack-window",
  ".base-window",
  // The Frozen Wasteland's map room (Frostmaw), from the build's preview.
  ".wl-room",
  // A wave event's arrival pop-up (beta 10): it opens by itself on a yard
  // while a wave event is on, so it is closed with the rest.
  ".wave-intro",
  // The Notice Board (beta 12) and a poster opened big on it: one Escape
  // closes only the big poster, so both are closed by their ✕ ("Close the
  // big poster", then "Close the Notice Board"). The board also opens by
  // itself on a yard's first load of a UTC day, as on a run past midnight.
  ".nb",
];

/**
 * Shows a wave event's arrival pop-up again (beta 10): forgets that this
 * device saw it and reloads; it opens on its own while a wave event is on.
 * False when no wave event is on (the sandbox yard outside one).
 *
 * Not `waitForYard`: its quiet-start check presses Escape on any pop-up at
 * boot, which closed this one and marked it seen, so the case was always
 * skipped, even with a wave event on (wmi-events, 27 Nov 2026).
 */
export const openWaveIntro = async (page: Page): Promise<boolean> => {
  await page.evaluate(() => {
    try {
      window.localStorage.removeItem("bymr.waveIntroSeen");
    } catch {
      /* no storage: no pop-up either */
    }
  });
  // The own yard's load answer says whether a wave event is on (`wave`, null
  // with none): with none, no pop-up can come, so the 10 s wait is skipped
  // (16 Dec 2026: 10 s on every screen of every run). An answer without it
  // (an older server) leaves the yard to ask, and the wait stays.
  const loaded = page
    .waitForResponse((response) => /\/base\/load$/.test(new URL(response.url()).pathname), {
      timeout: settings.bootTimeout,
    })
    .then(async (response) => ((await response.json()) as { wave?: unknown }).wave)
    .catch(() => undefined);
  await page.reload();
  await page
    .locator('.yard-dock__button[data-dock="build"]:not([disabled])')
    .first()
    .waitFor({ state: "visible", timeout: settings.bootTimeout });
  if ((await loaded) === null) {
    // No pop-up to wait for, so the next window's press came while the yard
    // was still being drawn for the first time; Shop's press then timed out on
    // both desktops (PR #752, 17 Dec 2026). Wait as a boot does.
    // Not fatal: a pop-up over Build (the Notice Board on a UTC day's first load) is put away by the next step.
    await untilResponsive(page, BUSY_PAGE_TIMEOUT).catch(() => undefined);
    return false;
  }
  return page
    .locator(".overlay__layer .wave-intro")
    .first()
    .waitFor({ state: "visible", timeout: 10_000 })
    .then(() => true)
    .catch(() => false);
};

export const openWindows = (page: Page) =>
  page.locator(`.overlay__layer :is(${WINDOW_CLASSES.join(", ")})`);

/**
 * Closes every window the check opens, then the account menu and the dock's
 * fan; if one will not close, reloads the page and waits for the yard again.
 */
export const closeAll = async (page: Page): Promise<void> => {
  // Monster Dominion is another scene: leave it, then wait for the own yard.
  const left = await page
    .evaluate(() => {
      const leave = (globalThis as Record<string, unknown>)["__dominionLeave"];
      (globalThis as Record<string, unknown>)["__dominionLeave"] = null;
      if (typeof leave !== "function") return false;
      (leave as () => void)();
      return true;
    })
    .catch(() => false);
  if (left) await waitForYard(page);
  // Repeat attack's sheet from the build's preview: closed the way it opened
  // (its working bar has no button while it runs).
  await page
    .evaluate(() => {
      const shut = (globalThis as Record<string, unknown>)["__repeatSheetClose"];
      (globalThis as Record<string, unknown>)["__repeatSheetClose"] = null;
      if (typeof shut === "function") (shut as () => void)();
      // The move tray's preview (beta 9 #7) likewise.
      const tray = (globalThis as Record<string, unknown>)["__transferPreviewClose"];
      (globalThis as Record<string, unknown>)["__transferPreviewClose"] = null;
      if (typeof tray === "function") (tray as () => void)();
      // The map's base window's preview (owner, 1 Dec 2026) likewise.
      const base = (globalThis as Record<string, unknown>)["__baseWindowClose"];
      (globalThis as Record<string, unknown>)["__baseWindowClose"] = null;
      if (typeof base === "function") (base as () => void)();
      // "Graphics stopped" (patch 9.3) has no close: it goes when the graphics come back.
      const stopped = (globalThis as Record<string, unknown>)["__graphicsStoppedClose"];
      (globalThis as Record<string, unknown>)["__graphicsStoppedClose"] = null;
      if (typeof stopped === "function") (stopped as () => void)();
      // The map filter panel's preview (owner, 9 Dec 2026) likewise.
      const filter = (globalThis as Record<string, unknown>)["__mapFilterClose"];
      (globalThis as Record<string, unknown>)["__mapFilterClose"] = null;
      if (typeof filter === "function") (filter as () => void)();
      // The planner's "Restore it?" (owner, 20 Dec 2026): the planner closes and the draft goes.
      const draft = (globalThis as Record<string, unknown>)["__plannerDraftClose"];
      (globalThis as Record<string, unknown>)["__plannerDraftClose"] = null;
      if (typeof draft === "function") (draft as () => void)();
    })
    .catch(() => undefined);
  // The Repeat attack's result covers the dock's More bubble on a phone
  // upright, and the test's mouse rests there from the step that pressed
  // More. When the result closes, More is under the mouse again and opens
  // its fan by hover (BubbleMenu), which then covers World chat for the
  // next step. A real touch has no hover, so the mouse moves to the yard's
  // middle (on the result's scrim) first, and the result closes by key.
  const result = page
    .locator('.overlay__layer .auto-attack--result button[aria-label^="Close"]')
    .filter({ visible: true })
    .first();
  if ((await result.count()) > 0) {
    const size = page.viewportSize();
    if (size) await page.mouse.move(Math.round(size.width / 2), Math.round(size.height * 0.3));
    await result.press("Enter", { timeout: 3000 }).catch(() => undefined);
    await page.waitForTimeout(250);
  }
  // "Your card" and a profile open over Settings: each Escape closes the top one.
  const stacked = page.locator(".popup-backdrop > :is(.ycard-popup, .profile-popup, .account-settings-popup)");
  for (let round = 0; round < 3 && (await stacked.count()) > 0; round += 1) {
    await page.keyboard.press("Escape").catch(() => undefined);
    await page.waitForTimeout(100);
  }
  for (let round = 0; round < 4; round += 1) {
    const close = openWindows(page)
      .locator('button[aria-label^="Close"]')
      .filter({ visible: true })
      .first();
    if ((await close.count()) === 0) break;
    await close.click({ timeout: 3000 }).catch(() => undefined);
    await page.waitForTimeout(250);
  }
  await page.keyboard.press("Escape").catch(() => undefined);
  if ((await openWindows(page).filter({ visible: true }).count()) > 0) {
    await page.reload();
    await waitForYard(page);
  }
};

/**
 * How long a dock press, or a control it brings up, may wait for the page.
 * Longer than a click needs: a busy page (the yard drawn without a graphics
 * card, worst just after it boots) can take seconds to answer at all.
 */
export const BUSY_PAGE_TIMEOUT = 20_000;

/**
 * Presses a round dock button by its `data-dock` name. On a phone or with the
 * bubble menu the button may be folded into Menu or More first.
 *
 * "No way in" (false) is decided from the page, never from a timer: no such
 * button, or the button switched off for this yard (its own `hidden`, as
 * Defences, Events and Alliance do), or still not shown after its holder
 * opened. A short wait on a page busy drawing the yard read as "no way in"
 * though Build was on screen (odd-980 on CI, 16 Nov 2026).
 */
export const pressDock = async (page: Page, name: string): Promise<boolean> => {
  const button = page.locator(`.yard-dock__button[data-dock="${name}"]`).first();
  if ((await button.count()) === 0) return false;
  if ((await button.getAttribute("hidden")) !== null) return false;
  if (!(await button.isVisible())) {
    // Folded into More (bubble menu) or Menu (phone): a shut fan or sheet hides it.
    for (const holder of ["more", "menu"]) {
      const opener = page.locator(`.yard-dock__button[data-dock="${holder}"]`);
      if (await opener.isVisible()) {
        await opener.click({ timeout: BUSY_PAGE_TIMEOUT });
        break;
      }
    }
    const shown = await button
      .waitFor({ state: "visible", timeout: BUSY_PAGE_TIMEOUT })
      .then(() => true)
      .catch(() => false);
    if (!shown) return false;
  }
  await untilStill(button);
  await button.click({ timeout: BUSY_PAGE_TIMEOUT });
  return true;
};

/**
 * Waits for a control's own finite animations to end before it is pressed.
 * More's bubbles fly out one after another (bubble-menu.css: each waits
 * 40 ms per place, then springs 300 ms). Playwright counts a bubble as steady
 * while it still waits folded on More; it then moved under the press, which
 * landed on nothing, and Alerts never opened (ipad-split on CI, run
 * 43879130176, 16 Nov 2026: the fan open, the window "not on the screen").
 */
export const untilStill = async (control: Locator): Promise<void> => {
  await control
    .evaluate(async (element) => {
      const running = element
        .getAnimations({ subtree: true })
        .filter((animation) =>
          Number.isFinite(Number(animation.effect?.getComputedTiming().endTime ?? Infinity)),
        );
      await Promise.race([
        Promise.all(running.map((animation) => animation.finished.catch(() => undefined))),
        new Promise((done) => setTimeout(done, 2000)),
      ]);
    })
    .catch(() => undefined);
};

/** Opens the full Friends screen: the Friends button's popup, then its "All friends". */
export const openFriendsScreen = async (page: Page): Promise<boolean> => {
  if (!(await pressDock(page, "friends"))) return false;
  const all = page.locator(".overlay__layer .friends-window__all").first();
  const shown = await all
    .waitFor({ state: "visible", timeout: BUSY_PAGE_TIMEOUT })
    .then(() => true)
    .catch(() => false);
  if (!shown) return false;
  await all.click({ timeout: BUSY_PAGE_TIMEOUT });
  return true;
};

/**
 * The Friends screen with counts on its Requests and Gifts tabs (patch 11.4,
 * Pixelses: the counts pushed Find out of the window). A fresh account has
 * none, so the list's answer is given 4 requests and 24 gifts (Pixelses'
 * screenshot) while the screen opens. Phone layouts keep their own sheet: no
 * way in there.
 */
export const openFriendsScreenWithCounts = async (page: Page): Promise<boolean> => {
  const size = page.viewportSize();
  if (!size || size.width <= 620 || size.height <= 500) return false;
  const list = (url: URL): boolean => url.pathname.endsWith("/bm/friends");
  await page.route(list, async (route) => {
    const response = await route.fetch();
    const body = (await response.json()) as Record<string, unknown>;
    await route.fulfill({ response, json: { ...body, requestsIn: 4, giftsWaiting: 24 } });
  });
  try {
    if (!(await openFriendsScreen(page))) return false;
    // Both counts must show, or the case would check nothing: a fault, not a skip.
    const counts = page.locator(".overlay__layer .friends-screen .friends-tabs__count:not([hidden])");
    await counts.nth(1).waitFor({ state: "visible", timeout: BUSY_PAGE_TIMEOUT });
    return true;
  } finally {
    await page.unroute(list);
  }
};

/** The own yard is still up (Build pressable); reloads once if not. */
export const yardIsUp = async (page: Page): Promise<boolean> => {
  const build = page.locator('.yard-dock__button[data-dock="build"]:not([disabled])');
  if (await build.isVisible()) return true;
  await page.reload();
  await waitForYard(page);
  return build.isVisible();
};

/** Opens the Shop from the Shiny readout in the top bar. */
export const openShop = async (page: Page): Promise<boolean> => {
  const shiny = page.locator('.hud__resource-button[data-resource="shiny"]');
  if (!(await shiny.isVisible())) return false;
  await shiny.click();
  return true;
};

/**
 * Opens Settings from the account menu on its Look and sound tab, where the
 * living yard's Weather rows are (5 Dec 2026).
 */
/**
 * The title picker (beta 12): Settings > Account, then Change on the Title
 * row. A new account has earned nothing, so it shows No title, a few locked
 * titles and More.
 */
/** "Your card" (beta 12 player cards), from Settings > Account's own card strip. */
export const openYourCard = async (page: Page): Promise<boolean> => {
  if (!(await openSettings(page))) return false;
  await page.locator("#account-settings-tab-account").click();
  const card = page.locator(".own-profile__title button.pcard");
  await card.waitFor({ state: "visible", timeout: BUSY_PAGE_TIMEOUT });
  await card.click();
  await page.locator(".ycard-popup .title-picker__pick").first().waitFor({ state: "visible", timeout: BUSY_PAGE_TIMEOUT });
  return true;
};

/** "Your card" at its fullest (`yourCard.ts`): thirty banners, every achievement, three medals, the longest names. */
export const openFullCard = async (page: Page): Promise<boolean> => {
  await fillCard(page);
  try {
    const opened = await openYourCard(page);
    // The lists of the other tabs load as the window opens.
    await page.locator(".ycard-popup .ycard-banner--locked").first().waitFor({ state: "attached", timeout: BUSY_PAGE_TIMEOUT });
    await page.locator(".ycard-popup .sc-pick").first().waitFor({ state: "attached", timeout: BUSY_PAGE_TIMEOUT });
    return opened;
  } finally {
    await emptyCard(page);
  }
};

/** That player's profile as others see it, the pinned medals under the card: Settings' "Preview". */
export const openShowcaseProfile = async (page: Page): Promise<boolean> => {
  await fillCard(page);
  try {
    if (!(await openSettings(page))) return false;
    await page.locator("#account-settings-tab-account").click();
    await page.locator(".own-profile__preview").click();
    await page.locator(".profile-popup .sc-plate").waitFor({ state: "visible", timeout: BUSY_PAGE_TIMEOUT });
    return true;
  } finally {
    await emptyCard(page);
  }
};

export const openSettings = async (page: Page): Promise<boolean> => {
  // The new HUD (the default since 16 Dec 2026) has Settings in its right-hand column, not the account menu.
  const button = page.locator('.hud-new__column .yard-dock__button[data-dock="settings"]').first();
  if (await button.isVisible().catch(() => false)) {
    await button.click();
    const tab = page.locator("#account-settings-tab-look");
    await tab.waitFor({ state: "visible", timeout: BUSY_PAGE_TIMEOUT });
    await tab.click();
    return true;
  }
  const menu = page.locator(".account-menu__button").first();
  if (!(await menu.isVisible())) return false;
  await menu.click();
  const item = page.getByRole("menuitem", { name: /^Settings$/i });
  const shown = await item
    .waitFor({ state: "visible", timeout: BUSY_PAGE_TIMEOUT })
    .then(() => true)
    .catch(() => false);
  if (!shown) {
    await page.keyboard.press("Escape");
    return false;
  }
  await item.click({ timeout: BUSY_PAGE_TIMEOUT });
  const look = page.locator("#account-settings-tab-look");
  await look.waitFor({ state: "visible", timeout: BUSY_PAGE_TIMEOUT });
  await look.click();
  return true;
};

/** Opens Achievements from the account menu. */
export const openAchievements = async (page: Page): Promise<boolean> => {
  const menu = page.locator(".account-menu__button").first();
  if (!(await menu.isVisible())) return false;
  await menu.click();
  const item = page.getByRole("menuitem", { name: /Achievements/i });
  const shown = await item
    .waitFor({ state: "visible", timeout: BUSY_PAGE_TIMEOUT })
    .then(() => true)
    .catch(() => false);
  if (!shown) {
    await page.keyboard.press("Escape");
    return false;
  }
  await item.click({ timeout: BUSY_PAGE_TIMEOUT });
  return true;
};

/**
 * Taps the middle of the yard, where the Town Hall usually stands, hoping to
 * open a building's window (centred since 17 Dec 2026, a side panel before).
 * Best effort: the yard is a canvas, so the test skips when nothing opens.
 */
export const tapYardMiddle = async (page: Page, profile: Profile): Promise<boolean> => {
  const x = Math.round(profile.width / 2);
  const y = Math.round(profile.height / 2);
  if (profile.touch) await page.touchscreen.tap(x, y);
  else await page.mouse.click(x, y);
  try {
    await page
      .locator(".overlay__layer .building-window")
      .first()
      .waitFor({ state: "visible", timeout: 4000 });
    return true;
  } catch {
    return false;
  }
};

/**
 * Opens World chat and fills it with a few lines, as a busy chat on a short
 * screen may push windows about. Returns what it managed, for the report.
 */
export const fillWorldChat = async (page: Page, lines = 6): Promise<string> => {
  const tab = page.locator(".chat-box__tab").first();
  // Open, the ticker steps aside for the window's head (beta 12).
  const open = await page.locator(".chat-box--open").count() > 0;
  if (!open && !(await tab.isVisible().catch(() => false))) return "no World chat tab on this screen";
  if (!open) await tab.click();
  const input = page.locator(".chat-box__input").first();
  if (!(await input.isVisible().catch(() => false)))
    return "World chat opened but has no input";
  const before = await page.locator(".chat-line").count();
  for (let index = before; index < lines; index += 1) {
    await input.fill(
      `Layout check line ${index + 1}: a longer message so it wraps onto two rows on a phone.`,
    );
    await input.press("Enter");
    // The chat server takes one line per half second (server/src/chat/chatRooms.ts).
    await page.waitForTimeout(650);
  }
  await page
    .waitForFunction((want) => document.querySelectorAll(".chat-line").length >= want, lines, {
      timeout: 8000,
    })
    .catch(() => undefined);
  return `World chat open with ${await page.locator(".chat-line").count()} lines`;
};

/** Lines showing in World chat now. */
export const chatLines = (page: Page): Promise<number> => page.locator(".chat-line").count();

/** Shuts World chat again so later checks see the plain yard. */
export const closeWorldChat = async (page: Page): Promise<void> => {
  // Open, the chat folds by its painted close disc (beta 12).
  const close = page.locator(".chat-box--open .chat-box__close").first();
  if (await close.isVisible().catch(() => false)) await close.click().catch(() => undefined);
};

/**
 * The alliance Members tab as its Leader, with the activity columns, from the
 * build's preview (`__allianceMembers`, VITE_LAYOUT_CHECK): a fresh sandbox
 * account is in no alliance. Waits for the member rows.
 */
export const openAllianceMembers = async (page: Page): Promise<boolean> => {
  const opened = await page.evaluate(() => {
    const open = (globalThis as Record<string, unknown>)["__allianceMembers"];
    if (typeof open !== "function") return false;
    return typeof (open as () => unknown)() === "function";
  });
  if (!opened) return false;
  await page.locator(".overlay__layer .alliance-window .alliance__item").first().waitFor({ timeout: 10_000 });
  return true;
};

/**
 * The Repeat attack's result after a conquered camp, from the build's
 * preview (`__autoAttackResult`, VITE_LAYOUT_CHECK): the sandbox yard is not
 * on Map Room 2, so no real Repeat attack can reach it.
 */
export const openRepeatResult = async (page: Page): Promise<boolean> => {
  const opened = await page.evaluate(() => {
    const open = (globalThis as Record<string, unknown>)["__autoAttackResult"];
    if (typeof open !== "function") return false;
    return Boolean((open as (kind: string) => unknown)("won"));
  });
  if (!opened) return false;
  await page.locator(".overlay__layer .auto-attack--result").first().waitFor({ timeout: 10_000 });
  // The take-over price arrives a moment later (answered in the page).
  await page.locator(".overlay__layer .auto-attack--result .end-takeover__take:not([disabled])").first().waitFor({ timeout: 10_000 }).catch(() => undefined);
  return true;
};

/**
 * Repeat attack's sheet in one of its states (look A), from the build's
 * preview (`__autoAttackConfirm`, VITE_LAYOUT_CHECK), filled with a fixed busy
 * army: the sandbox yard is not on Map Room 2. `closeAll` closes it.
 */
export const openRepeatSheet = async (page: Page, state: string): Promise<boolean> => {
  const opened = await page.evaluate((which) => {
    const open = (globalThis as Record<string, unknown>)["__autoAttackConfirm"];
    if (typeof open !== "function") return false;
    const shut = (open as (state: string) => unknown)(which);
    (globalThis as Record<string, unknown>)["__repeatSheetClose"] = shut;
    return typeof shut === "function";
  }, state);
  if (!opened) return false;
  await page.locator(".overlay__layer .auto-attack--confirm, .overlay__layer .auto-attack--bar").first().waitFor({ timeout: 10_000 });
  // The portraits and icons size the tiles: wait for them.
  await page
    .waitForFunction(() => [...document.querySelectorAll(".overlay__layer .auto-attack img")].every((image) => (image as HTMLImageElement).complete), null, {
      timeout: 10_000,
    })
    .catch(() => undefined);
  return true;
};

/**
 * Opens smart moving (beta 9) on `state` from the build's preview: the "Bring
 * saved army?" sheet, or the Attack window with its "can't gather" note.
 * Closed by `closeAll` the way it opened, as Repeat attack's sheet is.
 */
export const openSmartMove = async (page: Page, state: string): Promise<boolean> => {
  const opened = await page.evaluate((which) => {
    const open = (globalThis as Record<string, unknown>)["__smartMove"];
    if (typeof open !== "function") return false;
    const shut = (open as (state: string) => unknown)(which);
    (globalThis as Record<string, unknown>)["__repeatSheetClose"] = shut;
    return typeof shut === "function";
  }, state);
  if (!opened) return false;
  await page.locator(".overlay__layer .attack-window, .overlay__layer .shielded-outposts-dialog").first().waitFor({ timeout: 10_000 });
  await page
    .waitForFunction(() => [...document.querySelectorAll(".overlay__layer .attack-window img, .overlay__layer .shielded-outposts-dialog img")].every((image) => (image as HTMLImageElement).complete), null, {
      timeout: 10_000,
    })
    .catch(() => undefined);
  return true;
};

/**
 * Opens the Baiter window's friend tabs (beta 9 #4) on `view`, or a friend's
 * test army with `view` "host", from the build's preview with a busy list.
 */
export const openBaiterPreview = async (page: Page, view: string): Promise<boolean> => {
  const opened = await page.evaluate((which) => {
    const hooks = globalThis as Record<string, unknown>;
    const open = which === "host" ? hooks["__baiterFriendTest"] : hooks["__baiterWindow"];
    if (typeof open !== "function") return false;
    const shut = which === "host" ? (open as () => unknown)() : (open as (view: string) => unknown)(which);
    return typeof shut === "function";
  }, view);
  if (!opened) return false;
  await page.locator(".overlay__layer .baiter-window").first().waitFor({ timeout: 10_000 });
  // The list fills from the preview's answer.
  if (view !== "host") await page.locator(".overlay__layer .baiter-window .friends-row").first().waitFor({ timeout: 10_000 }).catch(() => undefined);
  return true;
};

/**
 * The Yard Planner's "You have an unsaved plan from 14:32. Restore it?"
 * (owner, 20 Dec 2026): the build's `__plannerDraftPreview` (YardScene, dev
 * or VITE_LAYOUT_CHECK) keeps a draft for the yard and opens the planner on
 * it. `closeAll` closes the planner and drops the draft.
 */
export const openPlannerDraft = async (page: Page): Promise<boolean> => {
  const opened = await page.evaluate(() => {
    const open = (globalThis as Record<string, unknown>)["__plannerDraftPreview"];
    if (typeof open !== "function") return false;
    const shut = (open as () => unknown)();
    (globalThis as Record<string, unknown>)["__plannerDraftClose"] = shut;
    return typeof shut === "function";
  });
  if (!opened) return false;
  await page.locator(".planner-draft").first().waitFor({ state: "visible", timeout: 10_000 });
  return true;
};

/**
 * The world map's move tray (beta 9 #7), Bring to or Move from, from the
 * build's preview (`__transferPreview`, VITE_LAYOUT_CHECK): the sandbox yard
 * has no outposts. `closeAll` closes it with its close button.
 */
/**
 * The wild monster alert (beta 10) at its busiest, from the build's preview
 * (`__raidAlert`, VITE_LAYOUT_CHECK): Threat 14, 4 sides, a level 3 Fomor.
 * It has no close button (the player must answer); `closeAll` closes it the
 * way it opened.
 */
export const openRaidAlert = async (page: Page): Promise<boolean> => {
  const opened = await page.evaluate(() => {
    const open = (globalThis as Record<string, unknown>)["__raidAlert"];
    if (typeof open !== "function") return false;
    const shut = (open as (champion: number, level: number) => unknown)(3, 3);
    (globalThis as Record<string, unknown>)["__repeatSheetClose"] = shut;
    return typeof shut === "function";
  });
  if (!opened) return false;
  await page.locator(".overlay__layer .raid-alert").first().waitFor({ timeout: 10_000 });
  await page
    .waitForFunction(() => [...document.querySelectorAll(".overlay__layer .raid-alert img")].every((image) => (image as HTMLImageElement).complete), null, {
      timeout: 10_000,
    })
    .catch(() => undefined);
  return true;
};

/**
 * "Call the repairman!" (owner, 9 Dec 2026) at its busiest count, from the
 * build's preview (`__damageWindow(137)`): the real window, its answers doing
 * nothing. Closed by `closeAll` the way it opened, or by Repair now.
 */
export const openDamageWindow = async (page: Page): Promise<boolean> => {
  const opened = await page.evaluate(() => {
    const open = (globalThis as Record<string, unknown>)["__damageWindow"];
    if (typeof open !== "function") return false;
    const shut = (open as (count: number) => unknown)(137);
    (globalThis as Record<string, unknown>)["__repeatSheetClose"] = shut;
    return typeof shut === "function";
  });
  if (!opened) return false;
  await page.locator(".overlay__layer .damage-window").first().waitFor({ timeout: 10_000 });
  await page
    .waitForFunction(() => [...document.querySelectorAll(".overlay__layer .damage-window img")].every((image) => (image as HTMLImageElement).complete), null, {
      timeout: 10_000,
    })
    .catch(() => undefined);
  return true;
};

/**
 * The golden mushroom's pop-up in its Halloween dress, from the build's
 * preview (`__goldenMushroom("halloween")`): "Your worker found a
 * jack-o'-lantern!", the longest title on a pop-up as narrow as they come,
 * whose words must stay whole on its sign (owner, 10 Dec 2026). Closed by
 * `closeAll` the way it opened.
 */
export const openLongTitle = async (page: Page): Promise<boolean> => {
  const opened = await page.evaluate(() => {
    const open = (globalThis as Record<string, unknown>)["__goldenMushroom"];
    if (typeof open !== "function") return false;
    const shut = (open as (season: string) => unknown)("halloween");
    (globalThis as Record<string, unknown>)["__repeatSheetClose"] = shut;
    return typeof shut === "function";
  });
  if (!opened) return false;
  await page.locator(".overlay__layer .mushroom-reward").first().waitFor({ timeout: 10_000 });
  return true;
};

/**
 * A pop-up that opens on its own (window roll-out batch 8: Level up, What's
 * new, an announcement, the weekend event, All workers busy, the Starter
 * Kits), at its busiest, from the build's preview (`web/src/ui/popupPreviews.ts`,
 * hooks in main.ts). Closed by `closeAll` the way it opened.
 */
export const openPopupPreview = async (page: Page, hook: string, panel: string): Promise<boolean> => {
  const opened = await page.evaluate((name) => {
    const open = (globalThis as Record<string, unknown>)[name];
    if (typeof open !== "function") return false;
    const shut = (open as () => unknown)();
    (globalThis as Record<string, unknown>)["__repeatSheetClose"] = shut;
    return typeof shut === "function";
  }, hook);
  if (!opened) return false;
  await page.locator(`.overlay__layer ${panel}`).first().waitFor({ timeout: 10_000 });
  await page
    .waitForFunction(
      (selector) => [...document.querySelectorAll(`.overlay__layer ${selector} img`)].every((image) => (image as HTMLImageElement).complete),
      panel,
      { timeout: 10_000 },
    )
    .catch(() => undefined);
  return true;
};

/**
 * Frostmaw's frost raid alert (beta 10) as a mystery at its busiest, from the
 * build's preview (`__raidAlert(0, 0, "mystery")`): Threat 14, 4 sides,
 * Krampus's card and three monster cards as silhouettes, "+??? more". Closed
 * by `closeAll` the way it opened.
 */
export const openFrostAlert = async (page: Page): Promise<boolean> => {
  const opened = await page.evaluate(() => {
    const open = (globalThis as Record<string, unknown>)["__raidAlert"];
    if (typeof open !== "function") return false;
    const shut = (open as (champion: number, level: number, frost: string) => unknown)(0, 0, "mystery");
    (globalThis as Record<string, unknown>)["__repeatSheetClose"] = shut;
    return typeof shut === "function";
  });
  if (!opened) return false;
  await page.locator(".overlay__layer .raid-alert--mystery").first().waitFor({ timeout: 10_000 });
  await page
    .waitForFunction(() => [...document.querySelectorAll(".overlay__layer .raid-alert img")].every((image) => (image as HTMLImageElement).complete), null, {
      timeout: 10_000,
    })
    .catch(() => undefined);
  return true;
};

/**
 * Moloch's raid alert on the Inferno yard (beta 11) at its busiest, from the
 * build's preview (`__raidAlert(0, 0, "inferno")`): 4 sides, Korath level 6
 * and three Inferno monster cards, "+N more", the Inferno title. Closed by
 * `closeAll` the way it opened.
 */
export const openInfernoAlert = async (page: Page): Promise<boolean> => {
  const opened = await page.evaluate(() => {
    const open = (globalThis as Record<string, unknown>)["__raidAlert"];
    if (typeof open !== "function") return false;
    const shut = (open as (champion: number, level: number, frost: string) => unknown)(0, 0, "inferno");
    (globalThis as Record<string, unknown>)["__repeatSheetClose"] = shut;
    return typeof shut === "function";
  });
  if (!opened) return false;
  await page.locator(".overlay__layer .raid-alert--inferno").first().waitFor({ timeout: 10_000 });
  await page
    .waitForFunction(() => [...document.querySelectorAll(".overlay__layer .raid-alert img")].every((image) => (image as HTMLImageElement).complete), null, {
      timeout: 10_000,
    })
    .catch(() => undefined);
  return true;
};

/** Frostmaw revealed (beta 10), from the build's preview (`__frostReveal`); it has its own close button. */
export const openFrostReveal = async (page: Page): Promise<boolean> => {
  const opened = await page.evaluate(() => {
    const open = (globalThis as Record<string, unknown>)["__frostReveal"];
    if (typeof open !== "function") return false;
    const shut = (open as () => unknown)();
    (globalThis as Record<string, unknown>)["__repeatSheetClose"] = shut;
    return typeof shut === "function";
  });
  if (!opened) return false;
  await page.locator(".overlay__layer .frostmaw-reveal").first().waitFor({ timeout: 10_000 });
  await page
    .waitForFunction(() => [...document.querySelectorAll(".overlay__layer .frostmaw-reveal img")].every((image) => (image as HTMLImageElement).complete), null, {
      timeout: 10_000,
    })
    .catch(() => undefined);
  return true;
};

/**
 * Frostmaw's word after a Frozen Wasteland battle (owner, 12 Dec 2026), in
 * Moloch's Descent popup: his longest line and the player's two answers
 * after a clear (owner, 13 Dec 2026), one OK after a loss, or his line as an
 * angry yard's battle starts, from
 * the build's preview (`__frostmawDialogue`); its buttons close it.
 */
export const openFrostmawDialogue = async (
  page: Page,
  look: "modern" | "classic",
  moment: "mapCleared" | "yardLost" | "angryStart" = "mapCleared",
): Promise<boolean> => {
  const opened = await page.evaluate(
    ([which, when]) => {
      const open = (globalThis as Record<string, unknown>)["__frostmawDialogue"];
      if (typeof open !== "function") return false;
      const shut = (open as (moment: string, look: string) => unknown)(when, which);
      (globalThis as Record<string, unknown>)["__repeatSheetClose"] = shut;
      return typeof shut === "function";
    },
    [look, moment] as const,
  );
  if (!opened) return false;
  await page.locator(".overlay__layer .inferno-popup--frostmaw").first().waitFor({ timeout: 10_000 });
  await page
    .waitForFunction(() => [...document.querySelectorAll(".overlay__layer .inferno-popup--frostmaw img")].every((image) => (image as HTMLImageElement).complete), null, {
      timeout: 10_000,
    })
    .catch(() => undefined);
  return true;
};

/** A battle event clear's pick pop-up (beta 10), from the build's preview (`__clearPick`). */
export const openClearPick = async (page: Page, state: "pick" | "crystal" = "pick"): Promise<boolean> => {
  const opened = await page.evaluate((which) => {
    const open = (globalThis as Record<string, unknown>)["__clearPick"];
    if (typeof open !== "function") return false;
    const shut = (open as (state: string) => unknown)(which);
    (globalThis as Record<string, unknown>)["__repeatSheetClose"] = shut;
    return typeof shut === "function";
  }, state);
  if (!opened) return false;
  await page.locator(".overlay__layer .clear-pick").first().waitFor({ timeout: 10_000 });
  await page
    .waitForFunction(() => [...document.querySelectorAll(".overlay__layer .clear-pick img")].every((image) => (image as HTMLImageElement).complete), null, {
      timeout: 10_000,
    })
    .catch(() => undefined);
  return true;
};

/**
 * Brukkarg War's leaderboard at its busiest (beta 12), from the build's
 * preview (`__brukwarBoardPreview`): a full top 100 and the player's row
 * below it.
 */
/** Brukkarg War's arrival pop-up (dev and layout builds: `__brukwarIntroPreview`, `main.ts`). */
export const openBrukwarIntro = async (page: Page): Promise<boolean> => {
  const opened = await page.evaluate(() => {
    const open = (globalThis as Record<string, unknown>)["__brukwarIntroPreview"];
    if (typeof open !== "function") return false;
    return typeof (open as () => unknown)() === "function";
  });
  if (!opened) return false;
  await page.locator(".overlay__layer .bruk-intro .bruk-intro__view").first().waitFor({ timeout: 10_000 });
  // The portrait decoded, so its box is measured at its size.
  await page.waitForFunction(() => document.querySelector<HTMLImageElement>(".bruk-intro__portrait")?.complete ?? true, null, { timeout: 10_000 }).catch(() => undefined);
  return true;
};

/** Brukkarg's talk after a wave, or the lost wave's result with his line (`brukkargTalkPreview.ts`). */
export const openBrukkargTalk = async (page: Page, wave: number, kind: "beaten" | "lost" | "gloat", look: "modern" | "classic"): Promise<boolean> => {
  const opened = await page.evaluate(
    ([n, what, which]) => {
      const open = (globalThis as Record<string, unknown>)["__brukkargTalk"];
      if (typeof open !== "function") return false;
      const shut = (open as (wave: number, kind: string, look: string) => unknown)(n, what, which);
      (globalThis as Record<string, unknown>)["__repeatSheetClose"] = shut;
      return typeof shut === "function";
    },
    [wave, kind, look] as const,
  );
  if (!opened) return false;
  await page.locator(kind === "gloat" ? ".wave-result__next" : ".inferno-popup--brukkarg .btn").first().waitFor({ timeout: 10_000 });
  return true;
};

export const openBrukwarBoard = async (page: Page): Promise<boolean> => {
  const opened = await page.evaluate(() => {
    const open = (globalThis as Record<string, unknown>)["__brukwarBoardPreview"];
    if (typeof open !== "function") return false;
    const shut = (open as () => unknown)();
    (globalThis as Record<string, unknown>)["__brukwarBoardClose"] = shut;
    return typeof shut === "function";
  });
  if (!opened) return false;
  await page.locator(".overlay__layer .brukwar-board-popup .leaderboard__row").first().waitFor({ timeout: 10_000 });
  return true;
};

export const openMoveTray = async (page: Page, state: "in" | "out"): Promise<boolean> => {
  const opened = await page.evaluate(async (which) => {
    const open = (globalThis as Record<string, unknown>)["__transferPreview"];
    if (typeof open !== "function") return false;
    const shut = await (open as (state: string) => Promise<() => void> | null)(which);
    (globalThis as Record<string, unknown>)["__transferPreviewClose"] = shut;
    return typeof shut === "function";
  }, state);
  if (!opened) return false;
  await page.locator(".overlay__layer .xfer-tray").first().waitFor({ timeout: 10_000 });
  await page
    .waitForFunction(() => [...document.querySelectorAll(".overlay__layer .xfer-tray img")].every((image) => (image as HTMLImageElement).complete), null, {
      timeout: 10_000,
    })
    .catch(() => undefined);
  return true;
};

/**
 * A monster building's own window (owner, 15 Dec 2026: the Monsters button
 * and its screen are gone): the first built building of `type`, opened on
 * its job tab through the build's `__yardBuildings` and `__yardSelect`
 * (YardScene, installed in the layout check's build). False when the yard
 * has none.
 */
export const openBuildingWindow = async (page: Page, type: number): Promise<boolean> => {
  const opened = await page.evaluate((wanted) => {
    const hooks = globalThis as Record<string, unknown>;
    const list = hooks["__yardBuildings"];
    const select = hooks["__yardSelect"];
    if (typeof list !== "function" || typeof select !== "function") return false;
    const found = (list() as { id: number; type: number; level: number }[])
      .filter((one) => one.type === wanted && one.level > 0)
      .sort((a, b) => a.id - b.id)[0];
    return found ? select(found.id) === true : false;
  }, type);
  if (!opened) return false;
  return page
    .locator(".overlay__layer .building-window")
    .first()
    .waitFor({ state: "visible", timeout: BUSY_PAGE_TIMEOUT })
    .then(() => true)
    .catch(() => false);
};

const MONSTER_LOCKER = 8;

/**
 * The Monster Locker's Story view (owner, 22 Dec 2026, beta 13) on the longest
 * story the account may read, whichever that is: the owner edits the texts.
 */
export const openLockerStory = async (page: Page): Promise<boolean> => {
  if (!(await openBuildingWindow(page, MONSTER_LOCKER))) return false;
  await page.locator('.locker [role="tab"][data-about="story"]').click();
  return page.evaluate(() => {
    const pick = (id: string): number => {
      document.querySelector<HTMLElement>(`.locker-card[data-monster="${id}"]`)?.click();
      return document.querySelector(".locker .champion__story")?.textContent?.length ?? 0;
    };
    const longest = [...document.querySelectorAll<HTMLElement>(".locker-card--unlocked")]
      .map((card) => card.dataset["monster"] ?? "")
      .map((id) => ({ id, length: pick(id) }))
      .sort((a, b) => b.length - a.length)[0];
    return longest !== undefined && pick(longest.id) > 0;
  });
};

const CHAMPION_CAGE = 114;
const CHAMPION_CHAMBER = 119;

/**
 * The Champion Cage window's Abilities view (Monster Madness crystals, 27 Nov
 * 2026). False without a Champion Cage.
 */
export const openChampionAbilities = async (page: Page): Promise<boolean> => {
  if (!(await openBuildingWindow(page, CHAMPION_CAGE))) return false;
  const abilities = page.locator(".building-window .champion-tab__view--abilities");
  if (!(await abilities.isVisible())) return false;
  await abilities.click();
  return true;
};

/** The Champion Chamber's window, its Freeze tab (owner, 15 Dec 2026): the row of champions on ice, or its empty line. */
export const openChampionChamber = async (page: Page): Promise<boolean> => {
  if (!(await openBuildingWindow(page, CHAMPION_CHAMBER))) return false;
  return page
    .locator(".building-window .champion-tab__chamber-view")
    .waitFor({ state: "visible", timeout: BUSY_PAGE_TIMEOUT })
    .then(() => true)
    .catch(() => false);
};

/**
 * The Champion Cage's Story (owner, 13 Dec 2026, beta 12): the Cage's window,
 * then the champion's Story switch. The sandbox yard's cage is empty, so the
 * first champion on offer is raised first (raising is free; the account keeps
 * it for the rest of the run). False without a cage.
 */
export const openChampionStory = async (page: Page): Promise<boolean> => {
  if (!(await openBuildingWindow(page, CHAMPION_CAGE))) return false;
  const cage = page.locator(".building-window .champion-tab__cage");
  const story = cage.locator('.champion__header--hero [data-about="story"]');
  if (!(await story.isVisible())) {
    const raise = cage.locator(".champion-card__raise").first();
    if (!(await raise.isVisible())) return false;
    await raise.click();
    const raised = await story
      .waitFor({ state: "visible", timeout: BUSY_PAGE_TIMEOUT })
      .then(() => true)
      .catch(() => false);
    if (!raised) return false;
  }
  await story.click();
  await cage.locator(".champion__story").waitFor({ state: "visible", timeout: 10_000 });
  return true;
};

/**
 * Opens the "Your outpost" card (bug 73) from the build's preview: a busy
 * outpost, seven kinds housed, every button (no outposts in a sandbox).
 */
export const openYardCard = async (page: Page): Promise<boolean> => {
  const opened = await page.evaluate(() => {
    const open = (globalThis as Record<string, unknown>)["__yardCardPreview"];
    if (typeof open !== "function") return false;
    const shut = (open as () => unknown)();
    (globalThis as Record<string, unknown>)["__yardCardClose"] = shut;
    return typeof shut === "function";
  });
  if (!opened) return false;
  await page.locator(".overlay__layer .yard-card").first().waitFor({ timeout: 10_000 });
  await page
    .waitForFunction(() => [...document.querySelectorAll(".overlay__layer .yard-card img")].every((image) => (image as HTMLImageElement).complete), null, {
      timeout: 10_000,
    })
    .catch(() => undefined);
  return true;
};

/**
 * The map's base window (owner, 1 Dec 2026) at its busiest, from the build's
 * preview (`__baseWindowPreview`): the sandbox yard is not on the map. `state`
 * is "camp" (a refused Repeat plan, eight kinds, two champions, four bombs),
 * "destroyed" (100%, Take over unaffordable) or "player" (another player's
 * protected outpost with its social row).
 */
export const openBaseWindow = async (page: Page, state: "camp" | "destroyed" | "player"): Promise<boolean> => {
  const opened = await page.evaluate((which) => {
    const open = (globalThis as Record<string, unknown>)["__baseWindowPreview"];
    if (typeof open !== "function") return false;
    const shut = (open as (state: string) => unknown)(which);
    (globalThis as Record<string, unknown>)["__baseWindowClose"] = shut;
    return typeof shut === "function";
  }, state);
  if (!opened) return false;
  await page.locator(".overlay__layer .base-window").first().waitFor({ timeout: 10_000 });
  // The plan's and the price's answers come a tick later; the portraits size the tiles.
  await page
    .locator(state === "player" ? ".overlay__layer .base-window__status" : ".overlay__layer .base-window :is(.base-window__army, .base-window__costs)")
    .first()
    .waitFor({ timeout: 10_000 })
    .catch(() => undefined);
  await page
    .waitForFunction(() => [...document.querySelectorAll(".overlay__layer .base-window img")].every((image) => (image as HTMLImageElement).complete), null, {
      timeout: 10_000,
    })
    .catch(() => undefined);
  return true;
};

/**
 * The map's filter panel (owner, 9 Dec 2026) at its busiest, from the build's preview
 * (`__mapFilterPreview`): the sandbox yard is not on the map, so the preview puts the map's
 * tool row over the yard and opens the panel. `closeAll` takes it away.
 */
export const openMapFilter = async (page: Page, kind: "few" | "many" | "nav" = "few"): Promise<boolean> => {
  const opened = await page.evaluate((which) => {
    const open = (globalThis as Record<string, unknown>)["__mapFilterPreview"];
    if (typeof open !== "function") return false;
    const shut = (open as (kind: string) => unknown)(which);
    (globalThis as Record<string, unknown>)["__mapFilterClose"] = shut;
    return typeof shut === "function";
  }, kind);
  if (!opened) return false;
  await page.locator(kind === "nav" ? ".overlay__layer .mr2-idle-nav" : ".overlay__layer .mr2-filter").first().waitFor({ timeout: 10_000 });
  return true;
};

/**
 * "Graphics stopped" (patch 9.3) as it shows over a blank screen, from the
 * build's preview (`__graphicsStopped`, VITE_LAYOUT_CHECK): losing the real
 * graphics would end the check's page. `closeAll` takes it away.
 */
export const openGraphicsStopped = async (page: Page): Promise<boolean> => {
  const opened = await page.evaluate(() => {
    const open = (globalThis as Record<string, unknown>)["__graphicsStopped"];
    if (typeof open !== "function") return false;
    const shut = (open as () => unknown)();
    (globalThis as Record<string, unknown>)["__graphicsStoppedClose"] = shut;
    return typeof shut === "function";
  });
  if (!opened) return false;
  await page.locator(".overlay__layer .graphics-stopped__panel").first().waitFor({ timeout: 10_000 });
  return true;
};

/**
 * The Frozen Wasteland's map room (Frostmaw's Christmas event) at its
 * busiest, from the build's preview (`__wastelandRoomPreview`): the sandbox
 * yard has no Frostmaw run. A full-screen scene of its own, in the Modern or
 * the Classic look, a damaged yard picked so its card shows; its close goes
 * home to the yard.
 */
/** A Wasteland yard's View bar at its longest over the yard (`__wastelandViewBarPreview`, no server). */
export const openWastelandViewBar = async (page: Page, look: "modern" | "classic"): Promise<boolean> => {
  const opened = await page.evaluate(async (which) => {
    const open = (globalThis as Record<string, unknown>)["__wastelandViewBarPreview"];
    if (typeof open !== "function") return false;
    const shut = await (open as (look: string) => Promise<() => void>)(which);
    (globalThis as Record<string, unknown>)["__repeatSheetClose"] = shut;
    return typeof shut === "function";
  }, look);
  if (!opened) return false;
  await page.locator(".overlay__layer .wl-view .wl-view__go").first().waitFor({ timeout: 20_000 });
  return true;
};

export const openWastelandRoom = async (page: Page, look: "modern" | "classic", helpedNote = false, thanksNote = false, everyday = false): Promise<boolean> => {
  const opened = await page.evaluate(async ([which, note, thanks, solo]) => {
    const open = (globalThis as Record<string, unknown>)["__wastelandRoomPreview"];
    if (typeof open !== "function") return false;
    const shut = await (open as (look: string, pick: string | null, helpedNew: boolean, thanksNew: boolean, everyday: boolean) => Promise<() => void>)(
      which,
      "307",
      note,
      thanks,
      solo
    );
    (globalThis as Record<string, unknown>)["__repeatSheetClose"] = () => {
      for (const backdrop of document.querySelectorAll(".popup-backdrop:has(> .wl-helped-note)")) backdrop.remove();
      document.querySelector(".wl-room")?.remove();
      shut();
    };
    return typeof shut === "function";
  }, [look, helpedNote, thanksNote, everyday] as const);
  if (!opened) return false;
  await page.locator(".overlay__layer .wl-room .wl-room__card .wl-card__go").first().waitFor({ timeout: 20_000 });
  // The "who helped" note (patch 11.9) pops over the room once its map is read; the thank-you (11.10) likewise.
  if (helpedNote || thanksNote) await page.locator(".wl-helped-note .wl-helped-note__ok").first().waitFor({ timeout: 20_000 });
  return true;
};

/**
 * The Cinder Pit raid alert (beta 12), from the build's preview
 * (`__raidAlert(0, 0, "pit")`): his title and the 90% rule line.
 */
export const openPitAlert = async (page: Page): Promise<boolean> => {
  const opened = await page.evaluate(() => {
    const open = (globalThis as Record<string, unknown>)["__raidAlert"];
    if (typeof open !== "function") return false;
    const shut = (open as (champion: number, level: number, frost: string) => unknown)(0, 0, "pit");
    (globalThis as Record<string, unknown>)["__repeatSheetClose"] = shut;
    return typeof shut === "function";
  });
  if (!opened) return false;
  await page.locator(".overlay__layer .raid-alert--inferno").first().waitFor({ timeout: 10_000 });
  return true;
};

/**
 * The Cinder Pit's floor window (beta 12) at its busiest, from the build's
 * preview (`__pitWindow(4)`): four floors cleared, floor 5 next with its
 * reward, five locked. Closed by `closeAll` the way it opened.
 */
export const openPitWindow = async (page: Page): Promise<boolean> => {
  const opened = await page.evaluate(() => {
    const open = (globalThis as Record<string, unknown>)["__pitWindow"];
    if (typeof open !== "function") return false;
    const shut = (open as (cleared: number) => unknown)(4);
    (globalThis as Record<string, unknown>)["__repeatSheetClose"] = shut;
    return typeof shut === "function";
  });
  if (!opened) return false;
  await page.locator(".overlay__layer .pit-window").first().waitFor({ timeout: 10_000 });
  return true;
};

/**
 * Monster Dominion from the build's preview (`__dominionPreview`), over the
 * check server's private practice: the event yard, its map, or a new
 * outpost's Build window. `closeAll` leaves the event.
 */
export const openDominion = async (page: Page, view: "yard" | "map" | "move" | "build" | "kits" | "army" | "queues" | "damaged"): Promise<boolean> => {
  const opened = await page.evaluate((which) => {
    const open = (globalThis as Record<string, unknown>)["__dominionPreview"];
    if (typeof open !== "function") return false;
    const leave = (open as (view: string) => unknown)(which === "build" || which === "kits" ? "outpost" : which);
    (globalThis as Record<string, unknown>)["__dominionLeave"] = leave;
    return typeof leave === "function";
  }, view);
  if (!opened) return false;
  await page.locator(view === "move" ? ".xfer-tray" : view === "map" ? ".dominion-map-leave" : ".dominion-switcher").first().waitFor({ timeout: BUSY_PAGE_TIMEOUT });
  if (view === "damaged") await page.locator(".damage-window").first().waitFor({ timeout: BUSY_PAGE_TIMEOUT });
  if (view === "kits") {
    await page.locator('[data-dock="kits"]').first().click({ timeout: BUSY_PAGE_TIMEOUT });
    await page.locator(".kit-picker").first().waitFor({ timeout: BUSY_PAGE_TIMEOUT });
  }
  if (view !== "build") return true;
  await page.locator('[data-dock="build"]').first().click({ timeout: BUSY_PAGE_TIMEOUT });
  await page.locator(".overlay__layer .build-menu").first().waitFor({ timeout: BUSY_PAGE_TIMEOUT });
  return true;
};
