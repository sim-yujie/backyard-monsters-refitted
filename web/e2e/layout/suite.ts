import { expect, test, type Page } from "@playwright/test";
import {
  BUSY_PAGE_TIMEOUT,
  chatLines,
  closeAll,
  closeWorldChat,
  fillWorldChat,
  openGame,
  tapYardMiddle,
  yardIsUp,
  type Game,
} from "./game";
import { checkAttackDock, openAttack } from "./attackDock";
import { checkStripSteady } from "./stripSteady";
import { checkChatLayouts } from "./chatLayouts";
import { checkFan, checkFanPresses } from "./fan";
import { checkHudNew } from "./hudNew";
import { checkOutpostBonus, checkOutpostBonusBesidePanel } from "./outpostBonus";
import { checkLongAlerts, checkTodayBoard } from "./todayBoard";
import { checkTopBar } from "./topBar";
import { checkWeatherLock } from "./weatherLock";
import { checkFriendChat, checkFriendMenu, leaveFriendYard, openFriendYard } from "./friendYard";
import { knownFailure } from "./knownFailures";
import { retryOnlyBrowserCrashes } from "./crashRetry";
import { checkWindow, pageFacts, type CheckArgs, type CheckReport } from "./measure";
import { selectedProfiles, type Profile } from "./profiles";
import { settings } from "./settings";
import { CHAT_WINDOWS, MAX_TABS, WINDOWS, type WindowCase } from "./windows";

/**
 * The layout check's tests: for each screen in a spec file's group, one test
 * per selected part that boots the game and checks its windows in turn (see
 * defineLayoutSuite below). The measuring itself is in measure.ts.
 */

const TOLERANCE = 2;

/**
 * Lets a window finish opening: its finite animations end (glows that loop
 * forever are ignored), its own and those of the boxes around it, as the
 * Notice Board's fade sits on its wrapper (`.nb` around `.nb__board`): on a
 * CI runner short of frames that fade was still at the start for all of the
 * 8 s (run 50032595292, 17 Dec 2026: "the window (.nb__board) is not on the
 * screen" at 768x1024, then found by its next check).
 */
export const animationsDone = async (page: Page, selector: string): Promise<void> => {
  await page
    .evaluate(async (panelSelector) => {
      const panel = [...document.querySelectorAll(`.overlay__layer ${panelSelector}`)].pop();
      if (!panel) return;
      const running = document
        .getAnimations()
        .filter((animation) => {
          const target = (animation.effect as KeyframeEffect | null)?.target;
          return Boolean(target && (target.contains(panel) || panel.contains(target)));
        })
        .filter((animation) =>
          Number.isFinite(Number(animation.effect?.getComputedTiming().endTime ?? Infinity)),
        );
      await Promise.race([
        Promise.all(running.map((animation) => animation.finished.catch(() => undefined))),
        new Promise((done) => setTimeout(done, 2000)),
      ]);
    }, selector)
    .catch(() => undefined);
};

/** Measures until two readings in a row pass (lists load over the network), or time runs out. */
const settle = async (page: Page, args: CheckArgs, timeout = 8_000): Promise<CheckReport> => {
  await animationsDone(page, args.panelSelector);
  const end = Date.now() + timeout;
  let passes = 0;
  let last = await page.evaluate(checkWindow, args);
  while (Date.now() < end) {
    if (last.problems.length === 0) {
      passes += 1;
      if (passes >= 2) return last;
    } else {
      passes = 0;
    }
    await page.waitForTimeout(300);
    last = await page.evaluate(checkWindow, args);
  }
  return last;
};

/** A picture of the screen in the test's report (and the CI artifact). */
const attachShot = async (page: Page, name: string): Promise<void> => {
  const body = await page.screenshot({ timeout: 15_000 }).catch(() => null);
  const file = name.replace(/[^a-z0-9+-]+/gi, "-").replace(/-+$/, "");
  if (body) await test.info().attach(`${file}.png`, { body, contentType: "image/png" });
};

const expectWindow = async (
  page: Page,
  profile: Profile,
  win: WindowCase,
  where: string,
  withItems = true,
): Promise<void> => {
  const report = await settle(page, {
    panelSelector: win.panel,
    itemSelector: withItems ? win.items : null,
    minList: settings.minList,
    minListFull: settings.minListFull,
    tolerance: TOLERANCE,
    ...(win.closeButton === undefined ? {} : { closeSelector: win.closeButton }),
    ...(win.allTabs ? { allTabs: true } : {}),
    ...(win.inSight && (!win.inSightOn || win.inSightOn.includes(profile.id)) ? { inSight: win.inSight } : {}),
    ...(win.hud ? { hud: true } : {}),
    ...(win.list ? { listSelector: win.list } : {}),
    ...(win.listReachable ? { listReachable: true } : {}),
  });
  const box = report.panel
    ? `${report.panel.width}x${report.panel.height} at ${report.panel.left},${report.panel.top}`
    : "none";
  test.info().annotations.push({
    type: "layout",
    description:
      `${win.label} ${where}: window ${box}, list ${report.listHeight} px` +
      `${report.phoneLayout ? ", phone layout" : ""}${report.notes.length ? `; ${report.notes.join("; ")}` : ""}`,
  });
  if (report.problems.length > 0 || settings.allShots)
    await attachShot(page, `${profile.id}-${win.id}-${where}`);
  expect
    .soft(
      report.problems,
      `${win.label} ${where} on ${profile.label} (${profile.width}x${profile.height})`,
    )
    .toEqual([]);
};

/** Clicks through the window's first row of tabs, checking each. */
const checkTabs = async (page: Page, profile: Profile, win: WindowCase): Promise<void> => {
  const panel = page.locator(`.overlay__layer ${win.panel}`).last();
  const row = panel.locator('[role="tablist"], .tabs').filter({ visible: true }).first();
  if ((await row.count()) === 0) return;
  const tabs = row.locator('[role="tab"], .tabs__tab');
  const count = Math.min(MAX_TABS, await tabs.count());
  for (let index = 0; index < count; index += 1) {
    const tab = tabs.nth(index);
    if (!(await tab.isVisible()) || (await tab.isDisabled())) continue;
    const name = (await tab.innerText()).trim().replace(/\s+/g, " ").slice(0, 24);
    if ((await tab.getAttribute("aria-selected")) !== "true") {
      const clicked = await tab
        .click({ timeout: BUSY_PAGE_TIMEOUT })
        .then(() => true)
        .catch(() => false);
      expect
        .soft(clicked, `${win.label}: tab "${name}" can be pressed on ${profile.label}`)
        .toBe(true);
      if (!clicked) continue;
    }
    // A tab may be empty (an empty-state line counts as drawn), so its items are not required.
    await expectWindow(page, profile, win, `tab "${name}"`, false);
  }
};

/** What each screen's run did, attached as a summary. */
interface Tally {
  readonly checked: string[];
  readonly skipped: string[];
  readonly fixme: string[];
}

/**
 * One window's check, as a step; a thrown error is recorded and the run goes
 * on. `run` returns null when it checked the window, false when it skipped
 * and said why itself, or why there was no way in: that fails unless
 * `optional`, else the step is listed as skipped.
 */
const windowStep = async (
  page: Page,
  profile: Profile,
  win: WindowCase,
  stepId: string,
  tally: Tally,
  run: () => Promise<string | null | false>,
): Promise<void> => {
  const note = knownFailure(profile.id, stepId);
  await test.step(win.label + (stepId === win.id ? "" : ` (${stepId})`), async () => {
    if (note !== undefined) {
      tally.fixme.push(`${stepId} (${note})`);
      test.info().annotations.push({ type: "fixme", description: `${stepId}: ${note}` });
      return;
    }
    try {
      await closeAll(page);
      const yard = await yardIsUp(page);
      expect.soft(yard, `the yard is up before ${win.label} on ${profile.label}`).toBe(true);
      if (!yard) return;
      const noWayIn = await run();
      if (noWayIn === false) {
        // Skipped, and already recorded by the step itself.
      } else if (noWayIn === null) {
        tally.checked.push(stepId);
      } else if (win.optional) {
        const why = win.why ? `${noWayIn}: ${win.why}` : noWayIn;
        tally.skipped.push(`${stepId} (${why})`);
        test.info().annotations.push({ type: "skipped", description: `${stepId}: ${why}` });
      } else {
        await attachShot(page, `${profile.id}-${stepId}-no-way-in`);
        expect.soft(noWayIn, `${win.label} opens on ${profile.label}`).toBe("opened");
      }
    } catch (error) {
      await attachShot(page, `${profile.id}-${stepId}-error`);
      expect
        .soft(
          String(error instanceof Error ? error.message : error),
          `${win.label} on ${profile.label}`,
        )
        .toBe("no error");
    }
  });
};

/** The fewest World chat lines that count as a busy chat. */
const CHAT_MIN_LINES = 3;

/**
 * One test per screen and part, one step per window. Each test boots once
 * (a failed test would make Playwright start a new worker and boot again), and
 * soft checks let every window report, not just the first that breaks. A
 * known failure (knownFailures.ts) skips its step and is listed as "fixme".
 */
export const defineLayoutSuite = (profileIds: readonly string[]): void => {
  // Timed on the iPad: the move tray finishes about halfway through the
  // run. Keep both tray cases together and all yard transitions in part two.
  // Local runs default to the complete sequence on a single page.
  const part = process.env["LAYOUT_PART"] ?? "all";
  const split = WINDOWS.findIndex((win) => win.id === "raid-alert");
  if (split <= 0 || !["windows", "yard", "all"].includes(part)) {
    throw new Error(`Invalid layout partition: ${part} at index ${split}`);
  }
  const partition = part === "windows" ? WINDOWS.slice(0, split) : part === "yard" ? WINDOWS.slice(split) : WINDOWS;
  const focus = process.env["LAYOUT_WINDOWS"];
  const wanted = focus?.split(",").map((id) => id.trim());
  if (wanted) {
    if (process.env["CI"]) throw new Error("LAYOUT_WINDOWS is only for local checks");
    for (const id of wanted) {
      if (!partition.some((win) => win.id === id)) {
        throw new Error(`Unknown window "${id}" in layout part ${part}`);
      }
    }
  }
  const cases = wanted ? partition.filter((win) => wanted.includes(win.id)) : partition;
  const label = wanted ? cases.map((win) => win.id).join(", ") : part === "all" ? "every window" : part;
  retryOnlyBrowserCrashes();
  for (const profile of selectedProfiles().filter((item) => profileIds.includes(item.id))) {
    test(`${profile.id} ${profile.width}x${profile.height}: ${label}`, async ({
      browser,
    }) => {
      test.setTimeout(settings.bootTimeout + 12 * 60_000);
      const tally: Tally = { checked: [], skipped: [], fixme: [] };
      const game: Game = await openGame(browser, profile, test.info().parallelIndex);
      const page = game.page;
      try {
        await test.step("the game sees this screen as intended", async () => {
          const facts = await page.evaluate(pageFacts);
          test.info().annotations.push({ type: "screen", description: JSON.stringify(facts) });
          expect.soft(facts.viewport, "viewport").toBe(`${profile.width}x${profile.height}`);
          // BuildMenu and the chat pick their touch layout from (pointer: coarse);
          // if WebKit's touch emulation does not set it, the touch screens here
          // are not testing the iPad's layout at all.
          const note = knownFailure(profile.id, "screen");
          if (note !== undefined) {
            test.info().annotations.push({ type: "fixme", description: `screen: ${note}` });
            return;
          }
          expect
            .soft(
              facts.coarse,
              `(pointer: coarse) on a ${profile.touch ? "touch" : "mouse"} screen`,
            )
            .toBe(profile.touch);
        });

        for (const win of cases) {
          await windowStep(page, profile, win, win.id, tally, async () => {
            if (!(await win.open(page))) return "no way in on this screen";
            await expectWindow(page, profile, win, "as opened");
            if (win.tabs) await checkTabs(page, profile, win);
            return null;
          });
        }

        if (wanted || part === "windows") return;

        for (const id of CHAT_WINDOWS) {
          const win = WINDOWS.find((item) => item.id === id);
          if (!win) continue;
          await windowStep(page, profile, win, `${win.id}+chat`, tally, async () => {
            const said = await fillWorldChat(page);
            test.info().annotations.push({ type: "chat", description: said });
            if (said.startsWith("no World chat")) {
              tally.skipped.push(`${win.id}+chat (${said})`);
              return false;
            }
            // A phone on its side opens World chat as a full sheet over the
            // dock (beta 12): there is no window to open beside it.
            const fullSheet = page.locator('.chat-box--open[data-sheet="full"]');
            const full = await fullSheet.isVisible();
            if (full && profile.height > 500) {
              // A fresh worker may have to type all six lines. Focusing the
              // input expands chat. Reopen it for reading so Build is tested
              // whether or not the other worker already filled the room.
              await fullSheet.locator(".chat-box__close").click();
              await page.locator(".chat-box__tab").first().click();
              await expect(page.locator('.chat-box--open[data-sheet="half"]')).toBeVisible();
            } else if (full) {
              const why = "World chat is a full sheet on this screen";
              tally.skipped.push(`${win.id}+chat (${why})`);
              test.info().annotations.push({ type: "skipped", description: `${win.id}+chat: ${why}` });
              await closeWorldChat(page);
              return false;
            }
            expect
              .soft(await chatLines(page), `World chat lines on ${profile.label}`)
              .toBeGreaterThanOrEqual(CHAT_MIN_LINES);
            if (!(await win.open(page))) return "no way in on this screen";
            await expectWindow(page, profile, win, "with World chat full");
            return null;
          });
        }
        await closeAll(page);
        await closeWorldChat(page);

        // World chat open, then with the yards list (chatLayouts.ts, beta 12).
        const chatLayouts: WindowCase = {
          id: "chat-layouts",
          label: "World chat open with the yards list",
          panel: ".chat-box",
          items: null,
          optional: true,
          why: "World chat is off on this yard",
          tabs: false,
          open: async () => true,
        };
        await windowStep(page, profile, chatLayouts, chatLayouts.id, tally, () => checkChatLayouts(page, profile));
        await closeWorldChat(page);

        // The top bar (topBar.ts): every readout whole, clear of the account
        // pill, within its band (the iPad bar clipped Shiny, 9 Dec 2026).
        const topBar: WindowCase = {
          id: "top-bar",
          label: "Yard top bar",
          panel: ".hud--corner",
          items: null,
          tabs: false,
          open: async () => true,
        };
        await windowStep(page, profile, topBar, topBar.id, tally, () => checkTopBar(page, profile));

        // More's fan at its busiest (fan.ts): every bubble under the top bar.
        const fan: WindowCase = {
          id: "more-fan",
          label: "More's fan",
          panel: ".bubble-menu",
          items: null,
          optional: true,
          why: "the bubble menu is off or More is hidden",
          tabs: false,
          open: async () => true,
        };
        await windowStep(page, profile, fan, fan.id, tally, () => checkFan(page, profile));

        // Quick presses on More (fan.ts): never a hidden bubble (live bug #94).
        const fanPresses: WindowCase = { ...fan, id: "more-presses", label: "Quick presses on More" };
        await windowStep(page, profile, fanPresses, fanPresses.id, tally, () => checkFanPresses(page, profile));

        // The Notice Board's Today tab on a desktop board (todayBoard.ts): every
        // poster whole, the Alerts down the first column (owner, 15 Dec 2026).
        const today: WindowCase = {
          id: "notice-board-today",
          label: "Notice Board Today",
          panel: ".nb__board",
          items: null,
          optional: true,
          why: "phones swipe it; the layout account may have no quests",
          tabs: false,
          open: async () => true,
        };
        await windowStep(page, profile, today, today.id, tally, () => checkTodayBoard(page, profile));

        // A long Alerts list scrolls inside its own paper, phones too (owner, 15 Dec 2026).
        const longAlerts: WindowCase = {
          id: "notice-board-alerts",
          label: "Notice Board long Alerts",
          panel: ".nb__board",
          items: null,
          optional: true,
          why: "no Notice Board on this yard",
          tabs: false,
          open: async () => true,
        };
        await windowStep(page, profile, longAlerts, longAlerts.id, tally, () => checkLongAlerts(page, profile));

        // The outpost view's bonus button and its busiest rows (OutpostBonus.ts),
        // put on the sandbox yard's row under the top bar: a sandbox has no outposts.
        const outpostBonus: WindowCase = {
          id: "outpost-bonus",
          label: "Outpost bonus button",
          panel: ".outpost-bonus",
          items: null,
          optional: true,
          why: "not a layout-check build",
          tabs: false,
          open: async () => true,
        };
        await windowStep(page, profile, outpostBonus, outpostBonus.id, tally, () => checkOutpostBonus(page, profile));

        // Frostmaw's scene lock (weatherLock.ts): its banner drawn, on top and on
        // the screen over the greyed yard (the owner's iPhone showed none, 10 Dec 2026).
        const weatherLock: WindowCase = {
          id: "weather-lock",
          label: "Frostmaw's lock banner",
          panel: ".weather-lock",
          items: null,
          optional: true,
          why: "not a layout-check build",
          tabs: false,
          open: async () => true,
        };
        await windowStep(page, profile, weatherLock, weatherLock.id, tally, () => checkWeatherLock(page, profile));

        // Late: a blind tap on the yard may leave a building picked up (the
        // friend's-yard step after it reloads the page anyway).
        const building: WindowCase = {
          id: "building",
          // Every building's card is a centred window now (owner, 17 Dec 2026).
          label: "Building window",
          panel: ".building-window",
          items: null,
          optional: true,
          tabs: false,
          open: async () => true,
        };
        await windowStep(page, profile, building, building.id, tally, async () => {
          if (!(await tapYardMiddle(page, profile))) {
            return "no building under the middle of the screen (the yard is a canvas; the tap is blind)";
          }
          await expectWindow(page, profile, building, "as opened");
          return null;
        });

        // A building's window beside the outpost bonus (live bug #99,
        // 13 Dec 2026): its rows shut, and open again, its name and close clear.
        const bonusBeside: WindowCase = {
          id: "outpost-bonus-beside-panel",
          label: "Outpost bonus beside a building's window",
          panel: ".building-window",
          items: null,
          optional: true,
          tabs: false,
          open: async () => true,
        };
        await windowStep(page, profile, bonusBeside, bonusBeside.id, tally, () =>
          checkOutpostBonusBesidePanel(page, profile),
        );

        // The account menu in a friend's yard (bug report #70, 24 Nov 2026),
        // then back home for the steps after it.
        const friendMenu: WindowCase = {
          id: "friend-account-menu",
          label: "Account menu in a friend's yard",
          panel: ".account-menu__list",
          items: null,
          tabs: false,
          open: async () => true,
        };
        await windowStep(page, profile, friendMenu, friendMenu.id, tally, async () => {
          const noWayIn = await openFriendYard(page);
          if (noWayIn !== null) {
            await leaveFriendYard(page);
            return noWayIn;
          }
          try {
            await checkFriendChat(page, profile);
            await checkFriendMenu(page, profile);
          } finally {
            await leaveFriendYard(page);
          }
          return null;
        });

        // The new HUD arrangement, the default (owner's grilling, 16 Dec 2026;
        // hudNew.ts): every step above ran in it; here its pieces, every
        // readout whole, and the chat drawer's tabs.
        const hudNew: WindowCase = {
          id: "hud-new",
          label: "New HUD arrangement",
          panel: ".hud--corner",
          items: null,
          tabs: false,
          open: async () => true,
        };
        await windowStep(page, profile, hudNew, hudNew.id, tally, () => checkHudNew(page, profile));

        // Very last: the attack screen's dock (owner, 18 Nov 2026), on a real
        // attack on a wild monster tribe. It leaves the yard, so nothing follows.
        const attackDock: WindowCase = {
          id: "attack-dock",
          label: "Attack dock",
          panel: ".attack-dock",
          items: null,
          tabs: false,
          open: async () => true,
        };
        await windowStep(page, profile, attackDock, attackDock.id, tally, async () => {
          const noWayIn = await openAttack(page);
          if (noWayIn !== null) return noWayIn;
          // Retreat keeps its place as the readouts tick (#114).
          await checkStripSteady(page, profile);
          await checkAttackDock(page, profile);
          return null;
        });

        // Then the Baiter's test (beta 9 play-test, 23 Nov 2026): its test
        // line above the army left one army row in sight; the army window
        // must still show a few rows under it.
        const baiterDock: WindowCase = { ...attackDock, id: "baiter-dock", label: "Baiter test dock" };
        await windowStep(page, profile, baiterDock, baiterDock.id, tally, async () => {
          const noWayIn = await openAttack(page, "baiter");
          if (noWayIn !== null) return noWayIn;
          await checkAttackDock(page, profile);
          return null;
        });
      } finally {
        test.info().annotations.push({
          type: "summary",
          description:
            `checked ${tally.checked.length}: ${tally.checked.join(", ") || "none"}` +
            ` | skipped ${tally.skipped.length}: ${tally.skipped.join(", ") || "none"}` +
            ` | fixme ${tally.fixme.length}: ${tally.fixme.join(", ") || "none"}`,
        });
        await game.context.close();
      }
    });
  }
};
