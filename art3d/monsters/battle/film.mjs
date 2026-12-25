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
// PHONE=1: a phone held sideways (touch, 3 pixels to the point), stills only at that sharpness.
const PHONE = Boolean(process.env.PHONE);
const [W, H] = PHONE ? [844, 390] : [1600, 900];
const ZOOM = Number(process.env.ZOOM ?? 0);
const SECONDS = Number(process.env.SECONDS ?? 16);
const ARMY = JSON.parse(process.env.ARMY ?? '{"C1":10,"C12":3,"C14":4}');

const { browser, card } = await launchOnGpu(chromium, { args: ["--mute-audio"] });
console.log("card", card);
const sheets = new Set();
const problems = [];
let video;
try {
  const context = await browser.newContext({ viewport: { width: W, height: H }, ...(PHONE ? { deviceScaleFactor: 3, isMobile: true, hasTouch: true } : {}), recordVideo: { dir: out, size: { width: W, height: H } } });
  await context.addInitScript(() => { try { localStorage.removeItem("bymr.look"); localStorage.setItem("bymr.quality", new URLSearchParams(location.search).get("q") ?? "high"); } catch {} });
  // GPU=1: count what really goes to the graphics card (RGBA bytes, mipmaps noted).
  if (process.env.GPU) await context.addInitScript(() => {
    const seen = (globalThis.__uploads = []);
    const size = (x) => [x?.naturalWidth || x?.videoWidth || x?.width || 0, x?.naturalHeight || x?.videoHeight || x?.height || 0];
    for (const C of [globalThis.WebGL2RenderingContext, globalThis.WebGLRenderingContext]) {
      if (!C) continue;
      for (const name of ["texImage2D", "texStorage2D", "texSubImage2D"]) {
        const old = C.prototype[name];
        if (!old) continue;
        C.prototype[name] = function (...a) {
          let w, h;
          if (name === "texStorage2D") [w, h] = [a[3], a[4]];
          else if (a.length <= 7) [w, h] = size(a.at(-1));
          else [w, h] = name === "texImage2D" ? [a[3], a[4]] : [a[4], a[5]];
          seen.push([name, w, h]);
          return old.apply(this, a);
        };
      }
      const mip = C.prototype.generateMipmap;
      C.prototype.generateMipmap = function (...a) { seen.push(["mip", 0, 0]); return mip.apply(this, a); };
    }
  });
  const page = await context.newPage();
  video = page.video();
  const t0 = Date.now();
  page.on("response", (r) => { if (/monsters\/.*-(3d|3d-battle|anim)(@|\.)/.test(r.url())) sheets.add(`${r.status()} ${r.url().replace(/^.*\/assets\//, "")}`); });
  page.on("console", (m) => { if (m.type() === "error") problems.push(`console: ${m.text().slice(0, 200)}`); });
  page.on("pageerror", (e) => problems.push(`page: ${String(e).slice(0, 200)}`));
  page.on("response", (r) => { if (r.status() >= 400) problems.push(`${r.status()} ${r.url().slice(0, 160)}`); });
  const shot = (k) => page.screenshot({ path: `${out}${which}-${k}.png` });
  try {
    await page.goto(`http://localhost:5511/?q=${process.env.QUALITY ?? "high"}${which === "3d" ? `&monsters3d=${process.env.TRIAL ?? "1"}` : ""}${process.env.EXTRA ?? ""}`);
    await page.getByRole("textbox", { name: "Email" }).fill("yardtester@test.com");
    await page.getByRole("textbox", { name: "Password" }).fill("Dev12345!");
    await page.getByRole("button", { name: "Play", exact: true }).click();
    await page.getByRole("button", { name: "Map", exact: true }).waitFor({ timeout: 90000 });
    await page.waitForTimeout(5000);
    if (process.env.STOP === "yard") {
      // The pen at home, zoomed in on PEN_X, PEN_Y; the film shows its monsters idle.
      const x = Number(process.env.PEN_X ?? 420), y = Number(process.env.PEN_Y ?? 330);
      for (let i = 0; i < Number(process.env.CLOSE ?? 0); i++) { await page.mouse.move(x, y); await page.mouse.wheel(0, -240); await page.waitForTimeout(250); }
      for (let i = 0; i < 4; i++) { await page.waitForTimeout(700); await shot(`yard${i}`); }
      await page.waitForTimeout(SECONDS * 1000);
    }
    else {
      await page.evaluate((army) => globalThis.__attackDock("baiter", army), ARMY);
      await page.waitForTimeout(9000);
      await shot("field");
      if (process.env.STOP === "field") console.log((await page.locator("body").ariaSnapshot()).slice(0, 2500));
      else {
        for (let i = 0; i < Math.abs(ZOOM); i++) { await page.mouse.move(800, 420); await page.mouse.wheel(0, ZOOM > 0 ? -240 : 240); await page.waitForTimeout(250); }
        const steps = (await import("./steps.mjs")).default;
        await steps(page, shot);
        // CLOSE=n: zoom in on the landing spot once the army is down.
        for (let i = 0; i < Number(process.env.CLOSE ?? 0); i++) { await page.mouse.move(Number(process.env.DROP_X ?? 420) + 40, Number(process.env.DROP_Y ?? 470)); await page.mouse.wheel(0, -240); await page.waitForTimeout(150); }
        writeFileSync(`${out}${which}.drop`, String(Date.now() - t0));
        for (let i = 1; i <= SECONDS; i++) { await page.waitForTimeout(1000); if (i % 2 === 0) await shot(`t${String(i).padStart(2, "0")}`); }
      }
    }
    if (process.env.GPU) writeFileSync(`${out}${which}-uploads.json`, JSON.stringify(await page.evaluate(() => globalThis.__uploads)));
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
