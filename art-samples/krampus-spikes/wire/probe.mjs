// Probe: log in, open the Arena, pick Krampus L6 vs Fomor L6, start, screenshot each step.
import { createRequire } from "node:module";
const WT = "/home/yujiesim/Coding/backyard-monsters-refitted/worktrees/krampus-spikes";
const require = createRequire(`${WT}/web/package.json`);
const { chromium } = require("playwright");
const out = `${WT}/.scratch/krampus-spikes/probe`;
const browser = await chromium.launch({ args: ["--mute-audio"] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const shot = (n) => page.screenshot({ path: `${out}-${n}.png` });
try {
  await page.goto(`http://localhost:5371/?arena=1&skin=auto&krampusspikes=today`);
  await page.getByRole("textbox", { name: "Email" }).fill("yardtester@test.com");
  await page.getByRole("textbox", { name: "Password" }).fill("Dev12345!");
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await page.getByRole("button", { name: "Map", exact: true }).waitFor({ timeout: 90000 });
  await page.waitForTimeout(4000);
  const prep = page.getByRole("button", { name: "Prepare defences" });
  if (await prep.isVisible().catch(() => false)) await prep.click();
  await page.evaluate(() => window.__yardSelect(592));
  await page.waitForTimeout(1000); await shot(1);
  await page.getByRole("button", { name: "Test attack" }).click();
  await page.waitForTimeout(1500);
  await page.getByRole("tab", { name: "Arena" }).click();
  await page.waitForTimeout(800); await shot(2);
  await page.locator(".arena-side--attacker .arena-chip", { hasText: "Krampus" }).click();
  await page.locator(".arena-side--defender .arena-chip", { hasText: "Fomor" }).click();
  await page.waitForTimeout(500); await shot(3);
  await page.getByRole("button", { name: "Start fight" }).click();
  await page.waitForTimeout(4000); await shot(4);
  console.log(await page.evaluate(() => !!window.__attackBattle));
} catch (e) { console.error(String(e).slice(0, 300)); await shot("err"); }
await browser.close();
