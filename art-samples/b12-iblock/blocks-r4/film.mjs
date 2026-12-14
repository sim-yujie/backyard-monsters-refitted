// film.mjs <runs: opt:look,...> : real in-game shots of yardtester's Inferno yard (own server 5781, database copy
// iblocks4_db) with the dev switch ?blocks=<opt> (a = no switch, the wired look). One browser for the batch;
// each run is a fresh context: logs in, goes down the cave (CAVE=x,y on the 1280x800 screen), centres wall block
// BLOCK (default 206, the corner of the test wall: Blocks 1-2-3-4-4-5-5 turning into 5-5-4-4-3), zooms in and shoots the full screen.
import { createRequire } from "node:module";
const require = createRequire("/home/yujiesim/Coding/backyard-monsters-refitted/worktrees/inferno-yard-art/web/package.json");
const { chromium } = require("playwright");
const runs = (process.argv[2] ?? "a:modern").split(",").map((r) => r.split(":"));
const W = 1280, H = 800;
const out = "/home/yujiesim/Coding/backyard-monsters-refitted/worktrees/inferno-yard-art/.shots/blocks-r4/game";
const BLOCK = Number(process.env.BLOCK ?? 206), ZOOM = Number(process.env.ZOOM ?? 4);
const browser = await chromium.launch({ args: ["--mute-audio"], executablePath: "/home/yujiesim/.cache/ms-playwright/chromium_headless_shell-1254/chrome-headless-shell-linux64/chrome-headless-shell" });
const closePopups = async (page) => {
  for (let i = 0; i < 6; i++) {
    const ok = page.getByRole("button", { name: /^(OK|Close|Got it|Later|Let's play!)$|^Claim|^Start the repairs/ }).first();
    if (await ok.isVisible().catch(() => false)) { await ok.click().catch(() => {}); await page.waitForTimeout(500); } else break;
  }
};
for (const [opt, look] of runs) {
  const name = `${opt}-${look}`;
  const context = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
  await context.addInitScript((s) => { try { if (s === "classic") localStorage.setItem("bymr.look", "classic"); else localStorage.removeItem("bymr.look"); } catch {} }, look);
  const page = await context.newPage();
  try {
    await page.goto(`http://localhost:5781/${opt === "a" ? "" : `?blocks=${opt}`}`);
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
    // the cave stands outside the plot, up and left: drag the view right and down to bring it in
    await page.mouse.move(400, 400); await page.mouse.down();
    await page.mouse.move(800, 550, { steps: 8 }); await page.mouse.up();
    await page.waitForTimeout(800);
    await closePopups(page); await page.keyboard.press("Escape"); await page.waitForTimeout(600);
    await page.screenshot({ path: `${out}/_cave-${name}.png` });
    if (!process.env.CAVE) throw new Error("no CAVE given: see the _cave picture");
    const [cx, cy] = process.env.CAVE.split(",").map(Number);
    let found = false;
    for (const [ox, oy] of [[0, 0], [0, -15], [-20, 0], [20, 0], [0, 15]]) {
      await page.mouse.click(cx + ox, cy + oy);
      await page.waitForTimeout(900);
      const enter = page.getByRole("button", { name: /Enter Cavern/ }).first();
      if (await enter.isVisible().catch(() => false)) { await enter.click(); found = true; break; }
      await page.keyboard.press("Escape");
    }
    if (!found) throw new Error("cave not found");
    await page.waitForFunction(() => typeof window.__yardSelect === "function", null, { timeout: 60000 });
    await page.waitForTimeout(6000);
    await closePopups(page);
    const note = page.getByText("Repair all").locator("xpath=ancestor::*[count(.//button) > 1][1]").locator("button").last();
    if (await note.isVisible().catch(() => false)) await note.click().catch(() => {});
    if (!(await page.evaluate((n) => window.__yardSelect(n), BLOCK))) throw new Error("block not in this yard");
    await page.waitForTimeout(800);
    for (let i = 0; i < 3; i++) { await page.keyboard.press("Escape"); await page.waitForTimeout(400); }
    await page.mouse.move(W / 2, H / 2);
    for (let i = 0; i < ZOOM; i++) { await page.mouse.wheel(0, -300); await page.waitForTimeout(150); }
    await page.evaluate((n) => window.__yardSelect(n), BLOCK);
    await page.waitForTimeout(700);
    for (let i = 0; i < 3; i++) { await page.keyboard.press("Escape"); await page.waitForTimeout(400); }
    await closePopups(page);
    await page.mouse.move(W - 5, H / 2);
    await page.waitForTimeout(2500);
    await page.screenshot({ path: `${out}/${name}.png` });
    console.log("shot", name);
  } catch (e) {
    await page.screenshot({ path: `${out}/_fail-${name}.png` }).catch(() => {});
    console.log("FAIL", name, String(e).slice(0, 300));
  } finally {
    await context.close();
  }
}
await browser.close();
