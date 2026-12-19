// In-game shots of the painted dock, yardtester in the helper's own db copy (one muted browser for the batch):
//   node shoot.mjs <outdir> [port] [only-name-filter]
// Each case: a look, a screen, the dock as it is and with the More fan open; also measures every dock
// button (disc box, painted or not, label shown) into <outdir>/<case>.json.
import { createRequire } from "node:module";
import { mkdirSync, writeFileSync } from "node:fs";
const WT = "/home/yujiesim/Coding/backyard-monsters-refitted/worktrees/hud-names";
const require = createRequire(`${WT}/web/package.json`);
const { chromium } = require("playwright");
const [outdir, port = "5361", only = ""] = process.argv.slice(2);
mkdirSync(outdir, { recursive: true });
const SCREENS = [
  { name: "phone", width: 390, height: 844, scale: 3, mobile: true },
  { name: "phone-side", width: 844, height: 390, scale: 3, mobile: true },
  { name: "desktop", width: 1280, height: 720, scale: 1, mobile: false },
  { name: "desktop-hd", width: 1920, height: 1080, scale: 1, mobile: false },
  { name: "ipad", width: 1024, height: 768, scale: 2, mobile: true },
];
const LOOKS = ["modern", "classic"];
const browser = await chromium.launch({ args: ["--mute-audio"] });
for (const screen of SCREENS) {
  for (const look of LOOKS) {
    const id = `${process.env.INFERNO ? "inferno-" : process.env.VISIT ? "visit-" : ""}${screen.name}-${look}`;
    if (only && !id.includes(only)) continue;
    const context = await browser.newContext({
      viewport: { width: screen.width, height: screen.height },
      deviceScaleFactor: screen.scale,
      hasTouch: screen.mobile,
      isMobile: screen.mobile,
    });
    await context.addInitScript((s) => {
      try {
        if (s === "classic") localStorage.setItem("bymr.look", "classic");
        else localStorage.removeItem("bymr.look");
      } catch {}
    }, look);
    const page = await context.newPage();
    try {
      await page.goto(`http://localhost:${port}/?skin=auto`);
      await page.getByRole("textbox", { name: "Email" }).fill("yardtester@test.com");
      await page.getByRole("textbox", { name: "Password" }).fill("Dev12345!");
      await page.getByRole("button", { name: "Play", exact: true }).click();
      await page.locator(".yard-dock__button--map").waitFor({ timeout: 90000 });
      await page.waitForTimeout(6000);
      // Close what opened over the yard (the Notice Board on the first login of the day, notices).
      for (let i = 0; i < 5; i++) {
        const close = page.locator(".nb [aria-label^='Close'], .window__close, .panel [aria-label^='Close']").first();
        if (await close.isVisible().catch(() => false)) {
          await close.click().catch(() => {});
          await page.waitForTimeout(800);
        } else break;
      }
      await page.waitForTimeout(1500);
      // OUTPOST=1: the next yard in the switcher (an outpost), where the board's button shows too.
      if (process.env.OUTPOST) {
        await page.getByRole("button", { name: "Next yard" }).first().click();
        await page.waitForTimeout(7000);
        for (let i = 0; i < 4; i++) {
          const close = page.locator(".nb [aria-label^='Close'], .window__close, .panel [aria-label^='Close']").first();
          if (await close.isVisible().catch(() => false)) {
            await close.click().catch(() => {});
            await page.waitForTimeout(800);
          } else break;
        }
      }
      if (process.env.INFERNO) {
        // The Inferno portal's panel (dev hook), then Enter Cavern.
        await page.evaluate(() => globalThis.__infernoPreview?.tap());
        await page.waitForTimeout(1500);
        await page.getByRole("button", { name: /Enter Cavern/i }).first().click();
        await page.waitForTimeout(9000);
        // The repairman's pop-up on a damaged Inferno yard (this test copy only).
        const repairs = page.getByRole("button", { name: /Start the repairs/ }).first();
        if (await repairs.isVisible().catch(() => false)) {
          await repairs.click().catch(() => {});
          await page.waitForTimeout(1200);
        }
        for (let i = 0; i < 5; i++) {
          const close = page.locator(".nb [aria-label^='Close'], .window__close, .panel [aria-label^='Close'], .popup [aria-label^='Close']").first();
          if (await close.isVisible().catch(() => false)) {
            await close.click().catch(() => {});
            await page.waitForTimeout(800);
          } else break;
        }
      }
      if (process.env.VISIT) {
        // A friend's yard (Prev / Next beside Map): Friends, then the first Visit.
        await page.locator(".friends-button").first().click();
        await page.waitForTimeout(2500);
        const visit = page.getByRole("button", { name: /^Visit/ }).first();
        if (!(await visit.isVisible().catch(() => false))) {
          await page.getByText("agenttester", { exact: true }).first().click();
          await page.waitForTimeout(2000);
        }
        if (await visit.isVisible().catch(() => false)) await visit.click();
        await page.waitForTimeout(9000);
      }
      const measure = () =>
        page.evaluate(() =>
          [...document.querySelectorAll(".yard-dock__button, .yard-collect, .friends-button, .friend-hop, .yard-switcher, .chat-box, .yard-viewtools--rail, .hud__bar, .hud-status, .guide-help, .reset-clock")]
            .filter((b) => b.offsetParent !== null)
            .map((b) => {
              const d = b.matches(".chat-box") ? (b.querySelector(".chat-box__tab") || b) : b.querySelector(".yard-dock__disc, .yard-collect__ring") || b;
              const r = d.getBoundingClientRect();
              const l = b.querySelector(".yard-dock__label, .yard-collect__label");
              const lr = l?.getBoundingClientRect();
              return {
                dock: b.dataset.dock ?? b.className.split(" ")[0],
                painted: !!b.querySelector(".yard-dock__disc--painted"),
                disc: [r.x, r.y, r.width, r.height].map(Math.round),
                name: b.getAttribute("aria-label") ?? l?.textContent ?? null,
                labelShown: l ? getComputedStyle(l).clipPath === "none" && lr.width > 2 : false,
              };
            }),
        );
      writeFileSync(`${outdir}/${id}.json`, JSON.stringify(await measure(), null, 1));
      await page.screenshot({ path: `${outdir}/${id}.png` });
      const more = page.locator(".yard-dock__button--more");
      if (await more.isVisible().catch(() => false)) {
        await more.click();
        await page.waitForTimeout(1200);
        writeFileSync(`${outdir}/${id}-fan.json`, JSON.stringify(await measure(), null, 1));
        await page.screenshot({ path: `${outdir}/${id}-fan.png` });
      }
    } catch (e) {
      await page.screenshot({ path: `${outdir}/${id}-error.png` }).catch(() => {});
      console.error("FAILED", id, String(e).slice(0, 300));
    }
    await page.goto("about:blank").catch(() => {});
    await context.close();
  }
}
await browser.close();
console.log("done");
