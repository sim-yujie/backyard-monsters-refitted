// Today's in-game chat (revamp) at 5 sizes x Modern/Classic, chat closed and open. Own server: vite 5371.
// Usage: node shoot-today.mjs [sizeLabel ...]
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
const require = createRequire("/home/yujiesim/Coding/backyard-monsters-refitted/web/package.json");
const { chromium } = require("playwright");
const OUT = new URL("./today/", import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });
const ALL = [["phone", 390, 844], ["phone-side", 844, 390], ["ipad", 1024, 768], ["pc", 1366, 768], ["pc-big", 1920, 1080]];
const want = process.argv.slice(2);
const SIZES = want.length ? ALL.filter(([l]) => want.includes(l)) : ALL;
const browser = await chromium.launch({ args: ["--mute-audio"], executablePath: "/home/yujiesim/.cache/ms-playwright/chromium_headless_shell-1254/chrome-headless-shell-linux64/chrome-headless-shell" });
for (const look of ["modern", "classic"]) for (const [label, w, h] of SIZES) {
  const touch = w <= 1024;
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, hasTouch: touch, isMobile: w < 900 });
  await ctx.addInitScript((s) => { try { if (s === "classic") localStorage.setItem("bymr.look", "classic"); else localStorage.removeItem("bymr.look"); } catch {} }, look);
  const page = await ctx.newPage();
  try {
    await page.goto("http://localhost:5371/");
    await page.getByRole("textbox", { name: "Email" }).fill("yardtester@test.com");
    await page.getByRole("textbox", { name: "Password" }).fill("Dev12345!");
    await page.getByRole("button", { name: "Play", exact: true }).click();
    await page.getByRole("button", { name: "Map", exact: true }).waitFor({ timeout: 90000 });
    await page.waitForTimeout(5000);
    for (const name of ["Prepare defences", "Close", "OK", "Later"]) {
      const b = page.getByRole("button", { name, exact: true }).first();
      if (await b.isVisible().catch(() => false)) { await b.click().catch(() => {}); await page.waitForTimeout(600); }
    }
    const tab = page.locator(".chat-box__tab");
    const open = async (want) => {
      const cur = (await tab.getAttribute("aria-expanded")) === "true";
      if (cur !== want) { await tab.click(); await page.waitForTimeout(900); }
    };
    await open(false);
    await page.screenshot({ path: `${OUT}today--${label}--${look}--collapsed.png` });
    const hide = await page.addStyleTag({ content: ".chat-box{display:none!important}" });
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${OUT}hud--${label}--${look}.png` });
    await hide.evaluate((el) => el.remove());
    await page.waitForTimeout(300);
    await open(true);
    await page.waitForTimeout(800);
    await page.screenshot({ path: `${OUT}today--${label}--${look}--open.png` });
    const lines = await page.locator(".chat-box__lines").evaluate((el) => {
      const box = el.getBoundingClientRect();
      return [...el.children].filter((c) => { const r = c.getBoundingClientRect(); return r.top >= box.top - 2 && r.bottom <= box.bottom + 2 && r.height > 0; }).length;
    }).catch(() => -1);
    console.log(`${label} ${look}: fully visible lines ${lines}`);
    await page.locator(".chat-box__lines").getByText("GM_Gorgon").first().scrollIntoViewIfNeeded().catch(() => {});
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${OUT}today--${label}--${look}--open-gm.png` });
  } catch (e) {
    await page.screenshot({ path: `${OUT}error--${label}--${look}.png` }).catch(() => {});
    console.log("FAILED", label, look, String(e).slice(0, 300));
  }
  await ctx.close();
}
await browser.close();
