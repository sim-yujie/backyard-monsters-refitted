import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import { settings } from "./settings";
import { signIn, signUp, walkGuide } from "./walk";

/**
 * A brand-new account plays Bob's whole guided start on this project's screen
 * (playwright.config.ts) and must reach the end: the guide `done` on the
 * server, after the protection step. Header of playwright.config.ts: why and how.
 *
 * The Notice Board (beta 12, owner 14 Dec 2026) must not open during the
 * tutorial or right after it: its button may glow, and the board opens by
 * itself from the player's next day.
 */

const here = dirname(fileURLToPath(import.meta.url));

test("a new player finishes the whole tutorial", async ({ context, page }, testInfo) => {
  const project = testInfo.project;
  const touch = project.use.hasTouch === true;
  const look = (project.metadata as { look?: string } | undefined)?.look ?? "modern";
  // The new HUD arrangement behind ?hud=new (owner, 16 Dec 2026), on its own projects.
  const hud = (project.metadata as { hud?: string } | undefined)?.hud ?? "old";

  const account = await signUp(project.name.slice(0, 12));
  const session = await signIn(account.email);
  // Seeded once per tab: the game swaps the token for a fresh one on boot.
  await context.addInitScript(
    ([stored, classic]) => {
      try {
        if (window.sessionStorage.getItem("tutorial-walk-seeded")) return;
        window.localStorage.setItem("bymr.session", stored);
        if (classic) window.localStorage.setItem("bymr.look", "classic");
        window.sessionStorage.setItem("tutorial-walk-seeded", "1");
      } catch {
        // No storage: the game shows its login screen and the walk stalls at "loading".
      }
    },
    [JSON.stringify(session), look === "classic"] as const,
  );
  // Notes the guide step at which the Notice Board first appears, if it ever does.
  await context.addInitScript(() => {
    const w = window as unknown as { __nbAppeared?: string[] };
    w.__nbAppeared = [];
    new MutationObserver(() => {
      if (w.__nbAppeared!.length === 0 && document.querySelector(".nb")) {
        w.__nbAppeared!.push(document.querySelector(".overlay__layer--guide")?.getAttribute("data-guide-step") ?? "none");
      }
    }).observe(document.documentElement, { childList: true, subtree: true });
  });
  await page.goto(hud === "new" ? "/?hud=new" : "/");
  // The new yard is up and Bob has said hello (the guide layer names its step).
  await expect(page.locator(".overlay__layer--guide[data-guide-step]")).toBeAttached({
    timeout: settings.bootTimeout,
  });
  const result = await walkGuide(page, testInfo, touch, join(here, "shots", project.name));
  const table = result.steps.map((one) => `${one.step} ${one.seconds}s/${one.taps} taps`).join(", ");
  // A step that took many taps worked, but not smoothly: said in the log, not failed (the fight aside).
  const fiddly = result.steps.filter((one) => one.taps > 8 && one.step !== "attack" && one.step !== "raid");
  if (fiddly.length) console.log(`[${project.name}] WARNING many taps: ${fiddly.map((one) => `${one.step} ${one.taps}`).join(", ")}`);
  console.log(`[${project.name}] tutorial done in ${result.seconds} s (${look} look, ${hud} HUD): ${table}`);
  if (result.pageErrors.length) console.log(`[${project.name}] page errors: ${result.pageErrors.join(" | ")}`);
  await testInfo.attach("steps", { body: table, contentType: "text/plain" });
  // The milestones were all seen (a step that vanished would be a skipped or broken one).
  expect(result.steps.map((one) => one.step)).toEqual(
    expect.arrayContaining(["welcome", "collect", "build-sniper", "raid", "attack", "home-goals", "protection"]),
  );
  // Right after the tutorial (the board would have decided within 8 s): still no board.
  await page.waitForTimeout(10_000);
  const appeared = await page.evaluate(() => (window as unknown as { __nbAppeared?: string[] }).__nbAppeared ?? []);
  console.log(`[${project.name}] Notice Board during or after the tutorial: ${appeared.length ? `at ${appeared.join(", ")}` : "never"}`);
  expect(appeared, "the Notice Board opened during or right after the tutorial").toEqual([]);
});
