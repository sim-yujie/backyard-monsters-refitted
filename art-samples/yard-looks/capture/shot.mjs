// Base shots of yardtester's Modern main yard: node shot.mjs <outdir> <w> <h> <name> [query]
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
const require = createRequire("/home/yujiesim/Coding/backyard-monsters-refitted/worktrees/yard-looks/web/package.json");
const { chromium } = require("playwright");
const [dir, w, h, name, query = ""] = process.argv.slice(2);
mkdirSync(dir, { recursive: true });
const W = Number(w), H = Number(h);
const browser = await chromium.launch({ args: ["--mute-audio"], executablePath: "/home/yujiesim/.cache/ms-playwright/chromium_headless_shell-1254/chrome-headless-shell-linux64/chrome-headless-shell" });
const context = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1, hasTouch: W < 900 });
await context.addInitScript(() => { try { localStorage.removeItem("bymr.look"); } catch {} });
const page = await context.newPage();
try {
  await page.goto(`http://localhost:5361/?skin=auto${query}`);
  await page.getByRole("textbox", { name: "Email" }).fill("yardtester@test.com");
  await page.getByRole("textbox", { name: "Password" }).fill("Dev12345!");
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await page.getByRole("button", { name: "Map", exact: true }).waitFor({ timeout: 90000 });
  await page.waitForTimeout(6000);
  for (let i = 0; i < Number(process.env.ZOOM || 0); i++) { await page.keyboard.press("Equal"); await page.mouse.wheel(0, -300); await page.waitForTimeout(400); }
  await page.waitForTimeout(2500);
  await page.screenshot({ path: `${dir}/${name}.png` });
} catch (e) {
  await page.screenshot({ path: `${dir}/${name}-error.png` }).catch(() => {});
  console.error("FAILED", String(e).slice(0, 400));
}
await context.close(); await browser.close();
console.log("ok", name);
