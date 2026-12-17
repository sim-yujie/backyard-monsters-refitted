import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "@playwright/test";
import { openAttack } from "./attackDock";
import { BUSY_PAGE_TIMEOUT, closeAll, openGame, tapYardMiddle, yardIsUp } from "./game";
import { selectedProfiles, type Profile } from "./profiles";
import { animationsDone } from "./suite";
import { MAX_TABS, WINDOWS, type WindowCase } from "./windows";

/**
 * The window sheet's pictures (winSheet.config.ts): for each screen and look,
 * one test that boots the game once and photographs every window in
 * windows.ts as it opens and on each of its tabs, then a building's side
 * panel and the attack dock. Nothing is measured or judged; a window with no
 * way in is listed in the manifest. tools/win-sheet-compose.mjs lays the
 * pictures out on labelled contact sheets.
 */

type Look = "modern" | "classic";

const here = dirname(fileURLToPath(import.meta.url));
const OUT = resolve(process.env["WIN_SHEET_OUT"] || join(here, "win-sheet", "shots"));

/** The sheet's screens (owner, 17 Dec 2026): a phone upright and a PC; LAYOUT_PROFILES narrows them. */
const SHEET_PROFILES = ["phone-upright", "desktop"];
/** Modern only unless asked: one interface for both looks (owner, 17 Dec 2026), so Classic pages would repeat it. */
const LOOKS: readonly Look[] = (process.env["WIN_SHEET_LOOKS"] || "modern")
  .split(",")
  .map((look) => look.trim())
  .filter((look): look is Look => look === "modern" || look === "classic");

/** How a screen is named on the sheet. */
const sizeName = (profile: Profile): string =>
  `${profile.touch && profile.width < 600 ? "Phone" : "PC"} ${profile.width}x${profile.height}`;

/**
 * The windows for one look. A few cases open a preview in a set look
 * (`wasteland-room` Modern, `wasteland-room-classic` Classic): each look
 * keeps its own one.
 */
const windowsFor = (look: Look): readonly WindowCase[] => {
  const ids = new Set(WINDOWS.map((win) => win.id));
  return WINDOWS.filter((win) =>
    look === "classic" ? !ids.has(`${win.id}-classic`) : !win.id.endsWith("-classic"),
  );
};

interface Shot {
  readonly file: string;
  readonly window: string;
  readonly label: string;
  readonly tab: string | null;
}

interface Missing {
  readonly window: string;
  readonly label: string;
  readonly why: string;
}

/** Lets a window finish opening: animations, its pictures, a list that loads over the network. */
const steady = async (page: Page, panel: string): Promise<void> => {
  // Faded in by its holder (the Notice Board's `.nb` gets `nb--in` a frame
  // after it opens, and frames come 5 a second here): wait until the window
  // and everything around it is fully drawn.
  await page
    .waitForFunction(
      (selector) => {
        const found = [...document.querySelectorAll(`.overlay__layer ${selector}`)].pop();
        for (let element = found ?? null; element; element = element.parentElement) {
          if (Number(getComputedStyle(element).opacity) < 0.99) return false;
        }
        return true;
      },
      panel,
      { timeout: 4000 },
    )
    .catch(() => undefined);
  await animationsDone(page, panel);
  // Fades and slides on the rest of the page (a backdrop, a sheet's holder).
  await page
    .evaluate(async () => {
      const running = document
        .getAnimations()
        .filter((animation) => Number.isFinite(Number(animation.effect?.getComputedTiming().endTime ?? Infinity)));
      await Promise.race([
        Promise.all(running.map((animation) => animation.finished.catch(() => undefined))),
        new Promise((done) => setTimeout(done, 2000)),
      ]);
    })
    .catch(() => undefined);
  await page
    .waitForFunction(
      () =>
        [...document.querySelectorAll(".overlay__layer img")].every(
          (image) => (image as HTMLImageElement).complete,
        ),
      null,
      { timeout: 5000 },
    )
    .catch(() => undefined);
  await page.waitForTimeout(600);
};

const tidy = (text: string): string =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);

for (const look of LOOKS) {
  for (const profile of selectedProfiles().filter((item) => SHEET_PROFILES.includes(item.id))) {
    test(`${look} ${profile.id} ${profile.width}x${profile.height}: every window's picture`, async ({ browser }) => {
      test.setTimeout(45 * 60_000);
      const folder = join(OUT, `${look}-${profile.id}`);
      mkdirSync(folder, { recursive: true });
      const shots: Shot[] = [];
      const missing: Missing[] = [];
      const save = (): void =>
        writeFileSync(
          join(folder, "manifest.json"),
          JSON.stringify(
            {
              look,
              screen: { id: profile.id, label: profile.label, size: sizeName(profile), width: profile.width, height: profile.height },
              commit: process.env["GITHUB_SHA"] ?? null,
              taken: new Date().toISOString(),
              shots,
              missing,
            },
            null,
            2,
          ),
        );

      const game = await openGame(browser, profile, test.info().parallelIndex, look);
      const page = game.page;

      const shoot = async (window: string, label: string, tab: string | null): Promise<void> => {
        const file = `${String(shots.length + 1).padStart(3, "0")}-${window}${tab ? `-${tidy(tab)}` : ""}.jpg`;
        await page.screenshot({ path: join(folder, file), type: "jpeg", quality: 90, timeout: 20_000 });
        shots.push({ file, window, label, tab });
        save();
      };

      save();
      try {
        for (const win of windowsFor(look)) {
          await test.step(win.label, async () => {
            try {
              await closeAll(page);
              if (!(await yardIsUp(page))) {
                missing.push({ window: win.id, label: win.label, why: "the yard was not up" });
                return;
              }
              if (!(await win.open(page))) {
                missing.push({ window: win.id, label: win.label, why: win.why ?? "no way in on this screen" });
                return;
              }
              await page
                .locator(`.overlay__layer ${win.panel}`)
                .last()
                .waitFor({ state: "visible", timeout: 10_000 })
                .catch(() => undefined);
              await steady(page, win.panel);
              const panel = page.locator(`.overlay__layer ${win.panel}`).last();
              const row = panel.locator('[role="tablist"], .tabs').filter({ visible: true }).first();
              const tabs = row.locator('[role="tab"], .tabs__tab');
              const count = win.tabs && (await row.count()) > 0 ? Math.min(MAX_TABS, await tabs.count()) : 0;
              const name = async (index: number): Promise<string> =>
                (await tabs.nth(index).innerText()).trim().replace(/\s+/g, " ").slice(0, 24);
              let first: string | null = null;
              for (let index = 0; index < count; index += 1) {
                if ((await tabs.nth(index).getAttribute("aria-selected")) === "true") first = await name(index);
              }
              await shoot(win.id, win.label, first);
              for (let index = 0; index < count; index += 1) {
                const tab = tabs.nth(index);
                if (!(await tab.isVisible()) || (await tab.isDisabled())) continue;
                if ((await tab.getAttribute("aria-selected")) === "true") continue;
                const tabName = await name(index);
                const clicked = await tab
                  .click({ timeout: BUSY_PAGE_TIMEOUT })
                  .then(() => true)
                  .catch(() => false);
                if (!clicked) {
                  missing.push({ window: win.id, label: `${win.label}, tab ${tabName}`, why: "its tab could not be pressed" });
                  continue;
                }
                await steady(page, win.panel);
                await shoot(win.id, win.label, tabName);
              }
            } catch (error) {
              missing.push({
                window: win.id,
                label: win.label,
                why: String(error instanceof Error ? error.message : error).split("\n")[0]!.slice(0, 200),
              });
            }
            save();
          });
        }

        // A building's side panel: a blind tap on the middle of the yard (the Town Hall, usually).
        await test.step("Building side panel", async () => {
          try {
            await closeAll(page);
            if (await tapYardMiddle(page, profile)) {
              await steady(page, ".building-panel");
              await shoot("building", "Building side panel", null);
            } else {
              missing.push({ window: "building", label: "Building side panel", why: "no building under the middle of the screen" });
            }
          } catch (error) {
            missing.push({ window: "building", label: "Building side panel", why: String(error).split("\n")[0]!.slice(0, 200) });
          }
          save();
        });

        // Last: the attack dock, on an attack on a wild monster tribe (it leaves the yard).
        await test.step("Attack dock", async () => {
          try {
            const noWayIn = await openAttack(page);
            if (noWayIn === null) await shoot("attack-dock", "Attack dock", null);
            else missing.push({ window: "attack-dock", label: "Attack dock", why: noWayIn });
          } catch (error) {
            missing.push({ window: "attack-dock", label: "Attack dock", why: String(error).split("\n")[0]!.slice(0, 200) });
          }
          save();
        });
      } finally {
        save();
        test.info().annotations.push({
          type: "win-sheet",
          description: `${shots.length} pictures; not opened: ${missing.map((item) => `${item.label} (${item.why})`).join("; ") || "none"}`,
        });
        await game.context.close();
      }
      // The sheet's only failure: no pictures at all.
      expect(shots.length, `pictures taken on ${profile.label}, ${look}`).toBeGreaterThan(0);
    });
  }
}
