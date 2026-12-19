// Round-3 poster shots: node r3/shoot.mjs <outdir> <tag> [look=modern|classic] [posters=krallen,madness,weekend,rookie] [krallen=a|b]
// krallen=b sets localStorage bymr.krallenPoster (the dev switch in posterArt.ts) to show Krallen take B.
// For each device (phone 390x844, pc 1280x720): Events tab, each poster card, then its big view.
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
const require = createRequire("/home/yujiesim/Coding/backyard-monsters-refitted/worktrees/nb-posters2/web/package.json");
const { chromium } = require("playwright");
const [out, tag, look = "modern", list = "krallen,madness,weekend,rookie", take = "a"] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const DEVICES = { phone: { width: 390, height: 844, scale: 2, touch: true }, pc: { width: 1280, height: 720, scale: 2, touch: false } };
const CARD = {
  krallen: ".nb-poster:has(.nb-event--krallen)",
  madness: ".nb-poster:has(.nb-event--monster-madness)",
  weekend: ".nb-poster--weekend",
  rookie: ".nb-poster--rookie",
};
const browser = await chromium.launch({ args: ["--mute-audio"] });
for (const [device, d] of Object.entries(DEVICES)) {
  const context = await browser.newContext({ viewport: { width: d.width, height: d.height }, deviceScaleFactor: d.scale, hasTouch: d.touch, isMobile: d.touch });
  await context.addInitScript(({ s, k }) => {
    try {
      if (s === "classic") localStorage.setItem("bymr.look", "classic"); else localStorage.removeItem("bymr.look");
      localStorage.removeItem("bymr.posterConcept"); if (k === "b") localStorage.setItem("bymr.krallenPoster", "b"); else localStorage.removeItem("bymr.krallenPoster");
    } catch {}
  }, { s: look, k: take });
  const page = await context.newPage();
  try {
    await page.goto("http://localhost:5971/");
    await page.getByRole("textbox", { name: "Email" }).fill("yardtester@test.com");
    await page.getByRole("textbox", { name: "Password" }).fill("Dev12345!");
    await page.getByRole("button", { name: "Play", exact: true }).click();
    await page.locator(".nb__board, .yard-dock__button").first().waitFor({ timeout: 90000 });
    await page.waitForTimeout(6000);
    const dismissNote = async () => {
      await page.evaluate(() => {
        for (const n of document.querySelectorAll("body *")) {
          if (n.children.length === 0 && (n.textContent || "").startsWith("Graphics lowered")) {
            let box = n;
            while (box.parentElement && !box.querySelector("button")) box = box.parentElement;
            const b = box.querySelector("button"); if (b) b.click(); else n.style.display = "none";
          }
        }
      });
    };
    const openBoard = async () => {
      if ((await page.locator(".nb__board").count()) > 0) return;
      const board = page.locator('.yard-dock__button[data-dock="board"]').first();
      if (!(await board.isVisible())) {
        for (const holder of ["more", "menu"]) {
          const opener = page.locator(`.yard-dock__button[data-dock="${holder}"]`);
          if (await opener.isVisible()) { await opener.click(); break; }
        }
      }
      await board.click();
      await page.locator(".nb__board").waitFor({ timeout: 20000 });
    };
    await openBoard();
    await page.locator('.nb__tab[data-tab="events"]').click();
    await page.waitForTimeout(2000);
    for (const p of list.split(",")) {
      const name = `${tag}-${p}-${look}-${device}`;
      try {
        const card = page.locator(CARD[p]).first();
        await card.waitFor({ timeout: 15000 });
        await card.scrollIntoViewIfNeeded();
        await page.waitForTimeout(2500);
        await dismissNote(); await page.waitForTimeout(400);
        await page.screenshot({ path: `${out}/${name}-tab.png` });
        await card.screenshot({ path: `${out}/${name}-card.png` });
        await card.getByRole("button", { name: "View" }).first().click();
        if (p === "weekend") await page.getByRole("button", { name: "OK", exact: true }).waitFor({ timeout: 15000 });
        else await page.locator(".nb-big__frame").waitFor({ timeout: 15000 });
        await page.waitForTimeout(2500);
        await dismissNote(); await page.waitForTimeout(400);
        await page.screenshot({ path: `${out}/${name}-big.png` });
        if (p === "weekend") { await page.getByRole("button", { name: "OK", exact: true }).click(); await page.waitForTimeout(800); }
        await page.keyboard.press("Escape");
        await page.waitForTimeout(800);
        if ((await page.locator(".nb-big__frame").count()) > 0) {
          const close = page.locator(".nb-big__close, .nb-big [aria-label='Close']").first();
          if (await close.count()) await close.click();
          await page.waitForTimeout(800);
        }
        if ((await page.locator(".nb__board").count()) === 0) { await openBoard(); await page.locator('.nb__tab[data-tab="events"]').click(); await page.waitForTimeout(1500); }
        console.log("ok", name);
      } catch (e) {
        console.log("FAIL", name, String(e).slice(0, 200));
        await page.screenshot({ path: `${out}/${name}-fail.png` });
      }
    }
  } catch (e) {
    console.log("FAIL", device, String(e).slice(0, 300));
  }
  await context.close();
}
await browser.close();
