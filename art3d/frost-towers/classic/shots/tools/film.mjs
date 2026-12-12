// film.mjs <outdir> [drift] : LOCAL in-game shots (5371, own DB copy frost_classic_r2_db, EVENTS_FORCE_ON=christmas-2026,
// a Frostmaw run switched on in the copy). yardtester (2503), CLASSIC look, a real Frozen Wasteland attack (the Frozen
// Rift's map, "Next open", Attack). Shoots the yard at 2x (whole view + the army panel closed), then fills the army,
// drops it at DROP points and films the fight (video + a picture every second), then the end.
import { createRequire } from "node:module";
import { mkdirSync, renameSync, readdirSync } from "node:fs";
const require = createRequire("/home/yujiesim/Coding/backyard-monsters-refitted/worktrees/frost-classic-r2/web/package.json");
const { chromium } = require("playwright");
const [out, drift = "Next open"] = process.argv.slice(2);
mkdirSync(`${out}/video`, { recursive: true });
const browser = await chromium.launch({ args: ["--mute-audio"],
  executablePath: "/home/yujiesim/.cache/ms-playwright/chromium_headless_shell-1254/chrome-headless-shell-linux64/chrome-headless-shell" });
const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 2,
  recordVideo: { dir: `${out}/video`, size: { width: 1280, height: 720 } } });
await context.addInitScript(() => { try { localStorage.setItem("bymr.look", "classic"); } catch {} });
const page = await context.newPage();
const shot = (name) => page.screenshot({ path: `${out}/${name}.png` });
const DROPS = (process.env.DROPS || "300,520;250,300").split(";").map((p) => p.split(",").map(Number));
try {
  await page.goto("http://localhost:5371/");
  await page.getByRole("textbox", { name: "Email" }).fill("yardtester@test.com");
  await page.getByRole("textbox", { name: "Password" }).fill("Dev12345!");
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await page.getByRole("button", { name: "Map", exact: true }).waitFor({ timeout: 90000 });
  await page.waitForTimeout(6000);
  await page.keyboard.press("Escape").catch(() => {});
  await page.evaluate(() => globalThis.__frozenRift?.open());
  await page.waitForTimeout(2500);
  await page.getByRole("button", { name: /Next open/ }).first().click();
  if (drift !== "Next open") { await page.waitForTimeout(1200); await page.getByRole("button", { name: new RegExp(drift) }).first().click(); }
  await page.waitForTimeout(1500);
  await page.getByRole("button", { name: /^Attack/ }).first().click();
  await page.getByRole("button", { name: "Retreat" }).waitFor({ timeout: 60000 });
  await page.waitForTimeout(9000);
  await shot("a-start");
  if (process.env.ZOOMS) for (let i = 0; i < Number(process.env.ZOOMS); i++) { await page.mouse.move(560, 380); await page.mouse.wheel(0, Number(process.env.ZDIR || 120)); await page.waitForTimeout(300); }
  await page.waitForTimeout(1500);
  await shot("a-yard");
  await page.getByRole("button", { name: "Fill all" }).click().catch(() => {});
  if (process.env.CHAMP) await page.getByRole("checkbox").nth(1).check().catch(() => {});
  await page.waitForTimeout(500);
  if (process.env.FAST) await page.getByRole("button", { name: "2x" }).click().catch(() => {});
  // Find open ground: try each DROPS point with a short press until a monster leaves (the "×N" count falls; a red
  // ring is "Too close to a building"), then hold there to send the rest.
  const left = async () => Number(((await page.getByText(/×\d+/).first().textContent({ timeout: 500 }).catch(() => "")) || "").replace(/\D/g, "")) || 0;
  if (process.env.FIT) { await page.getByRole("button", { name: "Fit" }).click().catch(() => {}); await page.waitForTimeout(800); }
  await shot("a-fit");
  for (const [x, y] of DROPS) {
    const before = await left();
    await page.mouse.move(x, y); await page.waitForTimeout(150); await page.mouse.down(); await page.waitForTimeout(120); await page.mouse.up();
    await page.waitForTimeout(400);
    const after = await left();
    console.log("probe", x, y, before, "->", after);
    if (after < before || after === 0) {
      await page.mouse.move(x, y); await page.mouse.down(); await page.waitForTimeout(Number(process.env.HOLD || 3000)); await page.mouse.up();
      console.log("dropped at", x, y, "left", await left());
      await shot(`d-${x}-${y}`);
      break;
    }
  }
  // the army panel folded away (its tab again), so the yard shows whole; then the camera closer on the fight
  await page.getByRole("button", { name: "Army", exact: true }).click().catch(() => {});
  await page.waitForTimeout(400);
  for (let i = 0; i < Number(process.env.ZOOMAFTER || 0); i++) { await page.mouse.move(...(process.env.ZAT || "400,330").split(",").map(Number)); await page.mouse.wheel(0, -120); await page.waitForTimeout(250); }
  await page.waitForTimeout(500);
  await shot("b-zoomed");
  for (let i = 0; i < Number(process.env.SECS || 60); i++) {
    await page.waitForTimeout(1000);
    if (i % 2 === 0) await shot(`f-${String(i).padStart(3, "0")}`);
  }
  await shot("z-end");
} catch (e) {
  await shot("error").catch(() => {});
  console.error("FAILED", String(e).slice(0, 400));
}
await context.close();
await browser.close();
const v = readdirSync(`${out}/video`).filter((f) => f.endsWith(".webm"));
if (v[0]) renameSync(`${out}/video/${v[0]}`, `${out}/video/fight.webm`);
console.log("done", v);
