// baiter.mjs <outdir> : local in-game check only (the Baiter search was replaced by the yard's own wild raid). Logs in as yardtester (5361, own DB copy, Modern look,
// frostSwap=snowballmortar so every Cannon is drawn as the Snowball Mortar), finds the Wild Monster Baiter (clicks
// round the yard and reads the building panel's heading, unless x,y is given), opens its Test attack, starts it and
// shoots the practice battle every 1.5 s, so the Mortars can be seen turning at real monsters.
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
const require = createRequire("/home/yujiesim/Coding/backyard-monsters-refitted/worktrees/frost-towers-files/web/package.json");
const { chromium } = require("playwright");

const [out, at] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({
  args: ["--mute-audio"],
  executablePath: "/home/yujiesim/.cache/ms-playwright/chromium_headless_shell-1254/chrome-headless-shell-linux64/chrome-headless-shell",
});
const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
await context.addInitScript(() => {
  try { localStorage.removeItem("bymr.look"); localStorage.setItem("frostSwap", "snowballmortar"); } catch {}
});
const page = await context.newPage();
const heading = async () => (await page.locator(".building-panel__heading").first().textContent({ timeout: 300 }).catch(() => "")) || "";
try {
  await page.goto("http://localhost:5361/");
  await page.getByRole("textbox", { name: "Email" }).fill("yardtester@test.com");
  await page.getByRole("textbox", { name: "Password" }).fill("Dev12345!");
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await page.getByRole("button", { name: "Map", exact: true }).waitFor({ timeout: 90000 });
  await page.waitForTimeout(6000);
  await page.keyboard.press("Escape").catch(() => {});
  // the wild raid the yard is warned of ("Wild monsters spotted", "I'm Ready Now"): started now, the towers defend
  const ready = page.getByRole("button", { name: /Ready Now|Prepare defences/i }).first();
  await ready.waitFor({ timeout: 330000 });
  await page.screenshot({ path: `${out}/raid-warning.png` });
  await ready.click();
  for (let i = 0; i < 24; i++) {
    await page.waitForTimeout(1000);
    await page.screenshot({ path: `${out}/raid-${String(i).padStart(2, "0")}.png` });
  }
} catch (e) {
  await page.screenshot({ path: `${out}/baiter-error.png` }).catch(() => {});
  console.error("FAILED", String(e).slice(0, 300));
}
await context.close();
await browser.close();
