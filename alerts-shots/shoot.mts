// Shoots the Alerts card: node shoot.mts <look:today|a|b|c> <w> <h> [probe]
import { createRequire } from "node:module";
import { mkdirSync, writeFileSync } from "node:fs";
const W0 = "/home/yujiesim/Coding/backyard-monsters-refitted/worktrees/alerts-tidy";
const require = createRequire(`${W0}/web/package.json`);
const { chromium } = require("playwright");
const { launchOnGpu } = await import(`${W0}/web/e2e/support/gpuLaunch.ts`);

const [look, w, h, mode] = process.argv.slice(2);
const W = Number(w), H = Number(h);
const out = `${W0}/alerts-shots/raw`;
mkdirSync(out, { recursive: true });
const phone = W < 621;
const tag = `${look}-${W}x${H}`;

const { browser, renderer } = await launchOnGpu(chromium, { args: ["--mute-audio"] });
console.log("renderer", renderer);
const context = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 2, hasTouch: phone, isMobile: phone });
await context.addInitScript(() => { try { localStorage.removeItem("bymr.look"); } catch {} });
const page = await context.newPage();
try {
  await page.goto(`http://localhost:5411/?skin=auto${look === "today" ? "" : `&alerts=${look}`}`);
  await page.getByRole("textbox", { name: "Email" }).fill("yardtester@test.com");
  await page.getByRole("textbox", { name: "Password" }).fill("Dev12345!");
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await page.getByRole("button", { name: "Map", exact: true }).waitFor({ timeout: 90000 });
  await page.waitForTimeout(5000);
  // The board may open by itself (first login of the day); else open it.
  if (!(await page.locator(".nb-alerts__body").isVisible().catch(() => false))) {
    const btn = page.getByRole("button", { name: /Notice Board/ }).first();
    await btn.click().catch(() => {});
    await page.waitForTimeout(2000);
  }
  if (mode === "probe") {
    writeFileSync(`${out}/probe-${tag}.html`, await page.content());
    await page.screenshot({ path: `${out}/probe-${tag}.png` });
  }
  // Phones: the dot of the Alerts card.
  const card = page.locator(".nb__slot--alerts").first();
  if (phone) {
    await page.locator('.nb__dot[aria-label^="Alerts"]').click({ force: true });
    await page.waitForTimeout(1200);
  }
  await page.waitForTimeout(1500);
  if (mode === "tap") {
    await page.locator("button.nb-pic").nth(1).click();
    await page.waitForTimeout(2500);
    console.log("board open after tap:", await page.locator(".nb__board").isVisible().catch(() => false));
    await page.screenshot({ path: `${out}/tap-${tag}.png` });
    throw new Error("tap check done");
  }
  if (look === "b") {
    // Open the busiest row (the 26 repairs).
    const chev = page.locator(".nb-tidy__chevron").first();
    await page.screenshot({ path: `${out}/${tag}-full.png` });
    await card.screenshot({ path: `${out}/${tag}-card.png` });
    await chev.click();
    await page.waitForTimeout(800);
    await page.screenshot({ path: `${out}/${look}open-${W}x${H}-full.png` });
    await card.screenshot({ path: `${out}/${look}open-${W}x${H}-card.png` });
  } else {
    await page.screenshot({ path: `${out}/${tag}-full.png` });
    await card.screenshot({ path: `${out}/${tag}-card.png` });
  }
  // The list scrolled to the fifth row: the repair alerts of 15 h ago (merged in c) and the 70 Blocks.
  const name = look === "b" ? `${look}open-${W}x${H}` : tag;
  if (look === "b") {
    // Open the merged-hour repairs (7 repairs) instead, so the scrolled shot shows chips too.
    await page.waitForTimeout(400);
    await page.locator(".nb-alerts > li").nth(4).locator(".nb-tidy__chevron").click();
  }
  await page.waitForTimeout(400);
  await page.locator(".nb-alerts").evaluate((list) => {
    const row = list.children[4];
    if (row) list.scrollTop += row.getBoundingClientRect().top - list.getBoundingClientRect().top - 4;
  });
  await page.waitForTimeout(600);
  await card.screenshot({ path: `${out}/${name}-card-scrolled.png` });
  await page.screenshot({ path: `${out}/${name}-full-scrolled.png` });
  console.log("shot", tag);
} catch (e) {
  await page.screenshot({ path: `${out}/error-${tag}.png` }).catch(() => {});
  console.error("FAILED", String(e).slice(0, 600));
}
await context.close();
await browser.close();
