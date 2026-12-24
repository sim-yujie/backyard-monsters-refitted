// Films the three trial monsters in a real fight on the test account's own yard (the Baiter scene: the real battle
// engine and layer, fought in the browser), with today's pictures or the 3D ones.
//   BYMR_GPU=3070 node art3d/monsters/battle/film.mjs today      -> work/today.webm + stills
//   BYMR_GPU=3070 node art3d/monsters/battle/film.mjs 3d
// Needs the worktree's own test game (vite on 5511). Env: STOP=field (one still, then out), ZOOM, SECONDS, ARMY.
import { chromium } from "../../../web/node_modules/playwright/index.mjs";
import { launchOnGpu } from "../../../web/e2e/support/gpuLaunch.ts";
import { mkdirSync, renameSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const which = process.argv[2] ?? "today";
const out = fileURLToPath(new URL("./work/", import.meta.url));
mkdirSync(out, { recursive: true });
const W = 1600, H = 900;
const ZOOM = Number(process.env.ZOOM ?? 0);
const SECONDS = Number(process.env.SECONDS ?? 16);
const ARMY = JSON.parse(process.env.ARMY ?? '{"C1":10,"C12":3,"C14":4}');

const { browser, card } = await launchOnGpu(chromium, { args: ["--mute-audio"] });
console.log("card", card);
const sheets = new Set();
const problems = [];
let video;
try {
  const context = await browser.newContext({ viewport: { width: W, height: H }, recordVideo: { dir: out, size: { width: W, height: H } } });
  await context.addInitScript(() => { try { localStorage.removeItem("bymr.look"); localStorage.setItem("bymr.quality", "high"); } catch {} });
  const page = await context.newPage();
  video = page.video();
  const t0 = Date.now();
  page.on("response", (r) => { if (/monsters\/.*-(3d|anim)(@|\.)/.test(r.url())) sheets.add(`${r.status()} ${r.url().replace(/^.*\/assets\//, "")}`); });
  page.on("console", (m) => { if (m.type() === "error") problems.push(`console: ${m.text().slice(0, 200)}`); });
  page.on("pageerror", (e) => problems.push(`page: ${String(e).slice(0, 200)}`));
  page.on("response", (r) => { if (r.status() >= 400) problems.push(`${r.status()} ${r.url().slice(0, 160)}`); });
  const shot = (k) => page.screenshot({ path: `${out}${which}-${k}.png` });
  try {
    await page.goto(`http://localhost:5511/${which === "3d" ? "?monsters3d=1" : ""}`);
    await page.getByRole("textbox", { name: "Email" }).fill("yardtester@test.com");
    await page.getByRole("textbox", { name: "Password" }).fill("Dev12345!");
    await page.getByRole("button", { name: "Play", exact: true }).click();
    await page.getByRole("button", { name: "Map", exact: true }).waitFor({ timeout: 90000 });
    await page.waitForTimeout(5000);
    if (process.env.STOP === "yard") { await shot("yard"); }
    else {
      await page.evaluate((army) => globalThis.__attackDock("baiter", army), ARMY);
      await page.waitForTimeout(9000);
      await shot("field");
      if (process.env.STOP === "field") console.log((await page.locator("body").ariaSnapshot()).slice(0, 2500));
      else {
        for (let i = 0; i < Math.abs(ZOOM); i++) { await page.mouse.move(800, 420); await page.mouse.wheel(0, ZOOM > 0 ? -240 : 240); await page.waitForTimeout(250); }
        const steps = (await import("./steps.mjs")).default;
        await steps(page, shot);
        writeFileSync(`${out}${which}.drop`, String(Date.now() - t0));
        for (let i = 1; i <= SECONDS; i++) { await page.waitForTimeout(1000); if (i % 2 === 0) await shot(`t${String(i).padStart(2, "0")}`); }
      }
    }
  } catch (e) {
    console.error("FAILED", String(e).slice(0, 700));
    await shot("error").catch(() => {});
  }
  await context.close();
} finally {
  await browser.close();
}
if (video) renameSync(await video.path(), `${out}${which}.webm`);
console.log([...sheets].join("\n"));
console.log(`problems: ${problems.length}`);
for (const p of new Set(problems)) console.log(`PROBLEM ${p}`);
