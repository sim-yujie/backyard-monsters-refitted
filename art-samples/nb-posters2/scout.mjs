// Scout: log in as yardtester, open Notice Board Events tab, screenshot + list poster classes.
import { createRequire } from "node:module";
const require = createRequire("/home/yujiesim/Coding/backyard-monsters-refitted/worktrees/nb-posters2/web/package.json");
const { chromium } = require("playwright");
const out = process.argv[2];
const browser = await chromium.launch({ args: ["--mute-audio"] });
const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
const page = await context.newPage();
await page.goto("http://localhost:5971/");
await page.getByRole("textbox", { name: "Email" }).fill("yardtester@test.com");
await page.getByRole("textbox", { name: "Password" }).fill("Dev12345!");
await page.getByRole("button", { name: "Play", exact: true }).click();
await page.locator(".nb__board, .yard-dock__button").first().waitFor({ timeout: 90000 });
await page.waitForTimeout(6000);
await page.screenshot({ path: `${out}/scout-0.png` });
if ((await page.locator(".nb__board").count()) === 0) {
  const board = page.locator('.yard-dock__button[data-dock="board"]').first();
  await board.click();
  await page.locator(".nb__board").waitFor({ timeout: 20000 });
}
await page.locator('.nb__tab[data-tab="events"]').click();
await page.waitForTimeout(3000);
await page.screenshot({ path: `${out}/scout-1.png` });
const info = await page.evaluate(() => [...document.querySelectorAll(".nb-poster")].map((p) => p.className + " | " + [...p.querySelectorAll("[class]")].slice(0, 4).map((e) => e.className).join(" ; ") + " | " + (p.textContent || "").slice(0, 60)));
console.log(info.join("\n"));
await browser.close();
