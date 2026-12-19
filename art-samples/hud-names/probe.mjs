// node probe.mjs <W> <H> <look> "<js expression evaluated in the page>" [shot.png]
import { createRequire } from "node:module";
const WT = "/home/yujiesim/Coding/backyard-monsters-refitted/worktrees/hud-names";
const require = createRequire(`${WT}/web/package.json`);
const { chromium } = require("playwright");
const [W, H, look, expr, shot] = process.argv.slice(2);
const browser = await chromium.launch({ args: ["--mute-audio"] });
const mobile = Number(W) < 1100;
const context = await browser.newContext({ viewport: { width: +W, height: +H }, deviceScaleFactor: 2, hasTouch: mobile, isMobile: mobile });
await context.addInitScript((s) => { try { if (s === "classic") localStorage.setItem("bymr.look", "classic"); else localStorage.removeItem("bymr.look"); } catch {} }, look);
const page = await context.newPage();
await page.goto(`http://localhost:5961/?skin=auto`);
await page.getByRole("textbox", { name: "Email" }).fill("yardtester@test.com");
await page.getByRole("textbox", { name: "Password" }).fill("Dev12345!");
await page.getByRole("button", { name: "Play", exact: true }).click();
await page.locator(".yard-dock__button--map").waitFor({ timeout: 90000 });
await page.waitForTimeout(5000);
for (let i = 0; i < 5; i++) { const c = page.locator(".nb [aria-label^='Close'], .window__close").first(); if (await c.isVisible().catch(() => false)) { await c.click().catch(() => {}); await page.waitForTimeout(700); } else break; }
console.log(JSON.stringify(await page.evaluate(expr), null, 1));
if (shot) await page.screenshot({ path: shot });
await browser.close();
