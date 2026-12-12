// explore.mjs <outdir> : local check (5371, frost_classic_r2_db, yardtester, Classic): the yard, then the Frozen Rift's
// Wasteland map, with every visible button's name logged.
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
const require = createRequire("/home/yujiesim/Coding/backyard-monsters-refitted/worktrees/frost-classic-r2/web/package.json");
const { chromium } = require("playwright");
const [out] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ args: ["--mute-audio"],
  executablePath: "/home/yujiesim/.cache/ms-playwright/chromium_headless_shell-1254/chrome-headless-shell-linux64/chrome-headless-shell" });
const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
await context.addInitScript(() => { try { localStorage.setItem("bymr.look", "classic"); } catch {} });
const page = await context.newPage();
const buttons = async () => (await page.getByRole("button").evaluateAll((els) => els.filter((e) => e.offsetParent).map((e) => (e.getAttribute("aria-label") || e.textContent || "").trim().slice(0, 40)))).join(" | ");
try {
  await page.goto("http://localhost:5371/");
  await page.getByRole("textbox", { name: "Email" }).fill("yardtester@test.com");
  await page.getByRole("textbox", { name: "Password" }).fill("Dev12345!");
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await page.getByRole("button", { name: "Map", exact: true }).waitFor({ timeout: 90000 });
  await page.waitForTimeout(6000);
  await page.keyboard.press("Escape").catch(() => {});
  await page.screenshot({ path: `${out}/x-yard.png` });
  console.log("YARD", await buttons());
  await page.evaluate(() => globalThis.__frozenRift?.open());
  await page.waitForTimeout(3000);
  await page.screenshot({ path: `${out}/x-map.png` });
  console.log("MAP", await buttons());
  await page.getByRole("button", { name: /Next open/ }).first().click();
  await page.waitForTimeout(2000);
  await page.screenshot({ path: `${out}/x-yardcard.png` });
  console.log("CARD", await buttons());
  const attack = page.getByRole("button", { name: /^Attack/ }).first();
  if (await attack.isVisible().catch(() => false)) {
    await attack.click();
    await page.waitForTimeout(15000);
    await page.screenshot({ path: `${out}/x-attack.png` });
    console.log("ATTACK", await buttons());
  }
} catch (e) {
  await page.screenshot({ path: `${out}/x-error.png` }).catch(() => {});
  console.error("FAILED", String(e).slice(0, 400));
}
await context.close();
await browser.close();
