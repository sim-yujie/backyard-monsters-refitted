// node explore.mjs <user> <w> <h> <out>
import { createRequire } from "node:module";
const require = createRequire("/home/yujiesim/Coding/backyard-monsters-refitted/worktrees/titles-r2/web/package.json");
const { chromium } = require("playwright");
const { launchOnGpu } = await import("/home/yujiesim/Coding/backyard-monsters-refitted/worktrees/titles-r2/web/e2e/support/gpuLaunch.ts");
const [user, w, h, out] = process.argv.slice(2);
const dir = "/home/yujiesim/Coding/backyard-monsters-refitted/worktrees/titles-r2/titles-r2-shots/raw";
const { browser } = await launchOnGpu(chromium, { args: ["--mute-audio"] });
const ctx = await browser.newContext({ viewport: { width: +w, height: +h }, deviceScaleFactor: 1, hasTouch: +w < 900 });
const page = await ctx.newPage();
try {
  await page.goto(`http://localhost:5421/`);
  await page.getByRole("textbox", { name: "Email" }).fill(`${user}@test.com`);
  await page.getByRole("textbox", { name: "Password" }).fill("Dev12345!");
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await page.waitForTimeout(15000);
  await page.screenshot({ path: `${dir}/${out}.png` });
  const info = await page.evaluate(() => ({
    chat: [...document.querySelectorAll(".chat-box")].map((c) => c.className),
    lines: [...document.querySelectorAll(".chat-line, [data-line]")].slice(-8).map((l) => l.textContent?.slice(0, 80)),
    buttons: [...document.querySelectorAll("button")].filter((b) => b.offsetParent).map((b) => b.getAttribute("aria-label") || b.textContent?.trim().slice(0, 20)).slice(0, 60),
  }));
  console.log(JSON.stringify(info, null, 1));
} catch (e) { console.error(String(e).slice(0, 300)); await page.screenshot({ path: `${dir}/${out}-err.png` }); }
await browser.close();
