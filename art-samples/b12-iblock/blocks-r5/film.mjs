// film.mjs <runs: name:look,...> : real in-game shots of yardtester's Inferno yard (own server 3781 / vite 5781,
// database copy blocks_final_db), after round 4's film.mjs without the dev switch. One browser for the batch; each run
// is a fresh context: logs in, goes down the cave (CAVE=x,y on the 1280x800 screen), then
//   MODE=wall (default): centres wall block BLOCK (206, the corner of the test wall: Blocks 1-2-3-4-4-5-5), zooms in;
//   MODE=build: opens the Build menu at its Blocks;
//   MODE=raise: selects wall BLOCK and opens Upgrade walls (the "Raise to" levels with each level's picture).
// The wall's health (healthy / damaged / destroyed) is set in the database between batches, not here.
import { createRequire } from "node:module";
const require = createRequire("/home/yujiesim/Coding/backyard-monsters-refitted/worktrees/inferno-yard-art/web/package.json");
const { chromium } = require("playwright");
const runs = (process.argv[2] ?? "healthy:modern").split(",").map((r) => r.split(":"));
const W = 1280, H = 800;
const out = "/home/yujiesim/Coding/backyard-monsters-refitted/worktrees/inferno-yard-art/.shots/blocks-final";
const BLOCK = Number(process.env.BLOCK ?? 206), ZOOM = Number(process.env.ZOOM ?? 4), MODE = process.env.MODE ?? "wall";
const browser = await chromium.launch({ args: ["--mute-audio"], executablePath: "/home/yujiesim/.cache/ms-playwright/chromium_headless_shell-1254/chrome-headless-shell-linux64/chrome-headless-shell" });
const closePopups = async (page) => {
  for (let i = 0; i < 6; i++) {
    const ok = page.getByRole("button", { name: /^(OK|Close|Got it|Later|Let's play!)$|^Claim/ }).first();
    if (await ok.isVisible().catch(() => false)) { await ok.click().catch(() => {}); await page.waitForTimeout(500); } else break;
  }
};
// the repairman's pop-up on a yard with damaged walls (the quiet login does not hold in the Inferno): never "Start the repairs" (it would heal them)
const dismissRepair = async (page, ms = 12000) => {
  const pop = page.getByText("Call the repairman!").first();
  for (let t = 0; t < ms; t += 500) {
    if (await pop.isVisible().catch(() => false)) {
      // it has no close (as Flash's): take it off the page for the picture; nothing is repaired or sent
      await page.evaluate(() => document.querySelectorAll(".damage-window").forEach((el) => (el.closest(".popup-backdrop") ?? el).remove()));
      await page.waitForTimeout(600);
      if (!(await pop.isVisible().catch(() => false))) return;
    }
    await page.waitForTimeout(500);
  }
};
const escape3 = async (page) => { for (let i = 0; i < 3; i++) { await page.keyboard.press("Escape"); await page.waitForTimeout(400); } };
for (const [name0, look] of runs) {
  const name = `${MODE}-${name0}-${look}`;
  const context = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
  await context.addInitScript((s) => { try { if (s === "classic") localStorage.setItem("bymr.look", "classic"); else localStorage.removeItem("bymr.look"); } catch {} }, look);
  const page = await context.newPage();
  try {
    await page.goto("http://localhost:5781/");
    await page.getByRole("textbox", { name: "Email" }).fill("yardtester@test.com");
    await page.getByRole("textbox", { name: "Password" }).fill("Dev12345!");
    await page.getByRole("button", { name: "Play", exact: true }).click();
    await page.getByRole("button", { name: "Map", exact: true }).waitFor({ timeout: 90000 });
    await page.waitForTimeout(5000);
    await closePopups(page);
    await page.waitForTimeout(3000);
    await closePopups(page); await page.keyboard.press("Escape"); await page.waitForTimeout(600);
    await page.mouse.move(W / 2, H / 2);
    for (let i = 0; i < 10; i++) { await page.mouse.wheel(0, 300); await page.waitForTimeout(120); }
    await page.waitForTimeout(600);
    await page.mouse.move(400, 400); await page.mouse.down();
    await page.mouse.move(800, 550, { steps: 8 }); await page.mouse.up();
    await page.waitForTimeout(800);
    await closePopups(page); await page.keyboard.press("Escape"); await page.waitForTimeout(600);
    const [cx, cy] = (process.env.CAVE ?? "300,150").split(",").map(Number);
    let found = false;
    for (const [ox, oy] of [[0, 0], [0, -15], [-20, 0], [20, 0], [0, 15]]) {
      await page.mouse.click(cx + ox, cy + oy);
      await page.waitForTimeout(900);
      const enter = page.getByRole("button", { name: /Enter Cavern/ }).first();
      if (await enter.isVisible().catch(() => false)) { await enter.click(); found = true; break; }
      await page.keyboard.press("Escape");
    }
    if (!found) { await page.screenshot({ path: `${out}/_cave-${name}.png` }); throw new Error("cave not found"); }
    await page.waitForFunction(() => typeof window.__yardSelect === "function", null, { timeout: 60000 });
    await page.waitForTimeout(6000);
    await closePopups(page);
    await escape3(page);
    if (MODE === "build") {
      await page.getByRole("button", { name: "Build", exact: true }).click();
      await page.waitForTimeout(1500);
      await page.screenshot({ path: `${out}/${name}-open.png` });
      const tab = page.getByRole("tab", { name: /Defen|Wall|Fort/ }).first();
      if (await tab.isVisible().catch(() => false)) { await tab.click(); await page.waitForTimeout(1200); }
      const tile = page.getByText(/^Block$/).first();
      if (await tile.isVisible().catch(() => false)) await tile.scrollIntoViewIfNeeded().catch(() => {});
      await page.waitForTimeout(1000);
      await page.screenshot({ path: `${out}/${name}.png` });
      console.log("shot", name);
      continue;
    }
    if (!(await page.evaluate((n) => window.__yardSelect(n), BLOCK))) throw new Error("block not in this yard");
    await page.waitForTimeout(800);
    if (MODE === "raise") {
      await escape3(page);
      console.log(JSON.stringify(await page.evaluate(() => [...document.querySelectorAll("button")].filter((b) => b.offsetParent).map((b) => (b.getAttribute("aria-label") || b.textContent || "").trim().slice(0, 30)))));
      await page.getByRole("button", { name: /^More/ }).first().click();
      await page.waitForTimeout(1200);
      await page.screenshot({ path: `${out}/${name}-more.png` });
      await page.getByRole("button", { name: /Planner/i }).first().click();
      await page.waitForTimeout(2500);
      await closePopups(page);
      await page.screenshot({ path: `${out}/${name}-planner.png` });
      await page.getByRole("button", { name: /Upgrade walls/i }).first().click();
      await page.waitForTimeout(1500);
      await page.evaluate((n) => window.__yardSelect(n), BLOCK).catch(() => {});
      await page.waitForTimeout(1500);
      await page.screenshot({ path: `${out}/${name}.png` });
      console.log("shot", name);
      continue;
    }
    if (process.env.REPAIR_POP) await dismissRepair(page);
    await escape3(page);
    await page.mouse.move(W / 2, H / 2);
    for (let i = 0; i < ZOOM; i++) { await page.mouse.wheel(0, -300); await page.waitForTimeout(150); }
    await page.evaluate((n) => window.__yardSelect(n), BLOCK);
    await page.waitForTimeout(700);
    await escape3(page);
    await closePopups(page);
    if (process.env.REPAIR_POP) await dismissRepair(page, 3000);
    await page.mouse.move(W - 5, H / 2);
    await page.waitForTimeout(2500);
    await page.screenshot({ path: `${out}/${name}.png` });
    console.log("shot", name);
  } catch (e) {
    await page.screenshot({ path: `${out}/_fail-${name}.png` }).catch(() => {});
    console.log("FAIL", name, String(e).slice(0, 300));
  } finally {
    await page.goto("about:blank").catch(() => {});
    await context.close();
  }
}
await browser.close();
