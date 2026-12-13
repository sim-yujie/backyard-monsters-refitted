// In-game shots of Gobbard's card: node shoot.mjs <outdir>
// yardtester (user 2503) in gobbard_card_db, server 3751 / vite 5751. Modern then Classic.
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
const require = createRequire("/home/yujiesim/Coding/backyard-monsters-refitted/worktrees/gobbard-card/web/package.json");
const { chromium } = require("playwright");

const out = process.argv[2];
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({
  args: ["--mute-audio"],
  executablePath: "/home/yujiesim/.cache/ms-playwright/chromium_headless_shell-1254/chrome-headless-shell-linux64/chrome-headless-shell",
});

const dismiss = async (page) => {
  for (let i = 0; i < 4; i++) {
    const ok = page.getByRole("button", { name: /^(OK|Start the repairs.*|Close)$/ }).first();
    if (await ok.isVisible().catch(() => false)) {
      await ok.click().catch(() => {});
      await page.waitForTimeout(800);
    } else break;
  }
};

for (const look of ["modern", "classic"]) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 2 });
  await context.addInitScript((s) => {
    try {
      if (s === "classic") localStorage.setItem("bymr.look", "classic");
      else localStorage.removeItem("bymr.look");
    } catch {}
  }, look);
  const page = await context.newPage();
  const shot = (name) => page.screenshot({ path: `${out}/${name}-${look}.png` });
  try {
    await page.goto("http://localhost:5751/");
    await page.getByRole("textbox", { name: "Email" }).fill("yardtester@test.com");
    await page.getByRole("textbox", { name: "Password" }).fill("Dev12345!");
    await page.getByRole("button", { name: "Play", exact: true }).click();
    await page.getByRole("button", { name: "Map", exact: true }).waitFor({ timeout: 60000 });
    await page.waitForTimeout(4000);
    await dismiss(page);
    // Zoom out until the whole plot and Moloch's cave (top left) show, then tap the cave.
    await page.mouse.move(640, 400);
    for (let i = 0; i < 8; i++) {
      await page.mouse.wheel(0, 400);
      await page.waitForTimeout(150);
    }
    await page.waitForTimeout(1500);
    const enter = page.getByRole("button", { name: "Enter Cavern" });
    for (const [x, y] of [[285, 135], [280, 125], [295, 145], [270, 140]]) {
      await page.mouse.click(x, y);
      await page.waitForTimeout(1200);
      if (await enter.isVisible().catch(() => false)) break;
    }
    await enter.click();
    await page.getByRole("button", { name: /Bone:/ }).waitFor({ timeout: 60000 });
    await page.waitForTimeout(4000);
    await dismiss(page);
    await page.getByRole("button", { name: "Monsters", exact: true }).click();
    await page.waitForTimeout(1500);
    // Monster Locker (the Inferno's Strongbox, "Unlock" tab): Gobbard picked, the list scrolled to him.
    await page.getByRole("tab", { name: "Unlock" }).click();
    await page.waitForTimeout(800);
    const row = page.getByRole("button", { name: /^Gobbard/ }).first();
    await row.scrollIntoViewIfNeeded();
    await row.click();
    await page.waitForTimeout(1500);
    await shot("locker");
    // Incubator (the Inferno's HCC row): Gobbard's tile picked.
    await page.getByRole("tab", { name: "Hatch" }).click();
    await page.waitForTimeout(1500);
    const tile = page.getByRole("button", { name: /Gobbard/ }).first();
    if (await tile.isVisible().catch(() => false)) await tile.click();
    await page.waitForTimeout(1500);
    await shot("hatch");
    await page.getByRole("tab", { name: "Compound" }).click();
    await page.waitForTimeout(1500);
    await shot("compound");
  } catch (e) {
    await shot("error").catch(() => {});
    console.error(look, "FAILED", String(e).slice(0, 400));
  }
  await context.close();
}
await browser.close();
console.log("done", out);
