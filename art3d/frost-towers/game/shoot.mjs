// shoot.mjs <outdir> <swap> [<swap> ...] : logs in as yardtester on the local test game (5361, own DB copy), Modern
// look, and shoots the yard 1280x720 for each swap (localStorage frostSwap: frostspire, aurorabeacon, hushtotem, or
// "none" for the yard as it is). Optional env PAN="dx,dy" drags the view before the shot; ZOOM=n wheel steps in;
// GROUND=snow (or another ground id) sets the yard ground.
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
const require = createRequire("/home/yujiesim/Coding/backyard-monsters-refitted/worktrees/frost-towers-files/web/package.json");
const { chromium } = require("playwright");

const [out, ...swaps] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({
  args: ["--mute-audio"],
  executablePath: "/home/yujiesim/.cache/ms-playwright/chromium_headless_shell-1254/chrome-headless-shell-linux64/chrome-headless-shell",
});
try {
  for (const swap of swaps) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
    await context.addInitScript(([s, g]) => {
      try {
        localStorage.removeItem("bymr.look");
        if (g) localStorage.setItem("bymr.ground", g);
        else localStorage.removeItem("bymr.ground");
        if (s === "none") localStorage.removeItem("frostSwap");
        else localStorage.setItem("frostSwap", s);
      } catch {}
    }, [swap, process.env.GROUND || ""]);
    const page = await context.newPage();
    try {
      await page.goto("http://localhost:5361/");
      await page.getByRole("textbox", { name: "Email" }).fill("yardtester@test.com");
      await page.getByRole("textbox", { name: "Password" }).fill("Dev12345!");
      await page.getByRole("button", { name: "Play", exact: true }).click();
      await page.getByRole("button", { name: "Map", exact: true }).waitFor({ timeout: 90000 });
      await page.waitForTimeout(6000);
      for (const name of ["Prepare defences", "Close", "OK"]) {
        const b = page.getByRole("button", { name, exact: true }).first();
        if (await b.isVisible().catch(() => false)) await b.click().catch(() => {});
      }
      await page.keyboard.press("Escape").catch(() => {});
      await page.waitForTimeout(1000);
      const pan = process.env.PAN;
      if (pan) {
        const [dx, dy] = pan.split(",").map(Number);
        await page.mouse.move(640, 400);
        await page.mouse.down();
        await page.mouse.move(640 + dx / 2, 400 + dy / 2, { steps: 10 });
        await page.mouse.move(640 + dx, 400 + dy, { steps: 10 });
        await page.mouse.up();
        await page.waitForTimeout(800);
      }
      for (let i = 0; i < Number(process.env.ZOOM || 0); i++) {
        await page.mouse.move(640, 360);
        await page.mouse.wheel(0, -120);
        await page.waitForTimeout(250);
      }
      await page.waitForTimeout(3000);
      await page.screenshot({ path: `${out}/${swap}${process.env.GROUND ? "-" + process.env.GROUND : ""}.png` });
      console.log("shot", swap);
    } catch (e) {
      await page.screenshot({ path: `${out}/${swap}-error.png` }).catch(() => {});
      console.error("FAILED", swap, String(e).slice(0, 300));
    }
    await context.close();
  }
} finally {
  await browser.close();
}
