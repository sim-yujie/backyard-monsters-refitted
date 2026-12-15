// Phone shots of the yard dock: node shoot.mjs <modern|classic> <style|none> <outname> [measure]
// style = a folder under art-samples/hud-buttons/<style>/ holding map@2x.png, build@2x.png, more@2x.png
// (per look: <look>/map@2x.png). Swaps those three dock buttons to the sample art and hides their label signs.
import { createRequire } from "node:module";
import { readFileSync, existsSync, writeFileSync } from "node:fs";
const WT = "/home/yujiesim/Coding/backyard-monsters-refitted/worktrees/hud-buttons";
const require = createRequire(`${WT}/web/package.json`);
const { chromium } = require("playwright");
const [look, style, out, measure] = process.argv.slice(2);
const browser = await chromium.launch({ args: ["--mute-audio"] });
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, hasTouch: true, isMobile: true });
await context.addInitScript((s) => {
  try {
    if (s === "classic") localStorage.setItem("bymr.look", "classic");
    else localStorage.removeItem("bymr.look");
  } catch {}
}, look);
const page = await context.newPage();
try {
  await page.goto("http://localhost:5901/?skin=auto");
  await page.getByRole("textbox", { name: "Email" }).fill("yardtester@test.com");
  await page.getByRole("textbox", { name: "Password" }).fill("Dev12345!");
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await page.getByRole("button", { name: "Map", exact: true }).waitFor({ timeout: 60000 });
  await page.waitForTimeout(5000);
  // Close anything that popped up over the yard.
  for (let i = 0; i < 4; i++) {
    const close = page.locator(".window__close, [aria-label='Close']").first();
    if (await close.isVisible().catch(() => false)) { await close.click().catch(() => {}); await page.waitForTimeout(600); } else break;
  }
  if (style && style !== "none") {
    const art = {};
    for (const n of ["map", "build", "more"]) {
      const p = [`${WT}/art-samples/hud-buttons/${style}/${look}/${n}@2x.png`, `${WT}/art-samples/hud-buttons/${style}/${n}@2x.png`].find(existsSync);
      art[n] = p ? "data:image/png;base64," + readFileSync(p).toString("base64") : null;
    }
    await page.evaluate((art) => {
      for (const [n, src] of Object.entries(art)) {
        if (!src) continue;
        const btn = document.querySelector(`.yard-dock__button--${n}`) || document.querySelector(`[data-dock="${n}"]`);
        if (!btn) { console.log("no button", n); continue; }
        const disc = btn.querySelector(".yard-dock__disc");
        const label = btn.querySelector(".yard-dock__label");
        if (label) label.style.display = "none";
        const r = disc.getBoundingClientRect();
        // The painted button replaces the CSS disc: same box, no CSS frame.
        disc.style.border = "0"; disc.style.background = "none"; disc.style.boxShadow = "none";
        for (const c of [...disc.childNodes]) if (!(c instanceof HTMLElement && c.className.includes("badge"))) c.remove();
        const img = document.createElement("img");
        img.src = src; img.style.height = `${r.height}px`; img.style.width = "auto"; img.style.maxWidth = "none"; img.style.display = "block"; img.style.flex = "none";
        img.style.filter = "drop-shadow(0 2px 3px rgb(0 0 0 / 45%))";
        disc.prepend(img);
      }
    }, art);
    await page.waitForTimeout(800);
  }
  if (measure) {
    const info = await page.evaluate(() => [...document.querySelectorAll(".yard-dock__button, .yard-collect")].map((b) => {
      const d = b.querySelector(".yard-dock__disc") || b; const r = d.getBoundingClientRect(); const l = b.querySelector(".yard-dock__label, .yard-collect__label");
      const lr = l?.getBoundingClientRect();
      return { cls: b.className, dock: b.dataset.dock, hidden: b.hidden, disc: [r.x, r.y, r.width, r.height].map(Math.round), label: l?.textContent, lab: lr ? [lr.x, lr.y, lr.width, lr.height].map(Math.round) : null };
    }));
    console.log(JSON.stringify(info, null, 1));
  }
  const rects = await page.evaluate(() => Object.fromEntries(["map", "build", "more"].map((n) => {
    const b = document.querySelector(`.yard-dock__button--${n}`);
    const r = (b.querySelector(".yard-dock__disc img") || b.querySelector(".yard-dock__disc")).getBoundingClientRect();
    return [n, [r.x, r.y, r.width, r.height].map(Math.round)];
  })));
  writeFileSync(`${WT}/.shots/${out}.json`, JSON.stringify(rects));
  await page.screenshot({ path: `${WT}/.shots/${out}.png` });
} catch (e) {
  await page.screenshot({ path: `${WT}/.shots/${out}-error.png` }).catch(() => {});
  console.error("FAILED", String(e).slice(0, 400));
}
await context.close();
await browser.close();
