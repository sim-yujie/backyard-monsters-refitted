// Films one Lab-ability fight in a real attack: yardtester flings an army at the rig's target yard (a copy
// of its own yard, see rig.sh). One muted headless browser, closed at the end. See README.md.
//
//   node film.mjs --out fink-r3 --monster C4 [--count 8] [--at -770,20] [--look modern|classic]
//                 [--labfx off|b|none] [--zoom 200] [--quality full|low] [--secs 6] [--video 1] [--map 858,345]
//
// Set the rank first: setrank.sh <monster> <rank> [count]. Writes into $LABFX_SHOTS/raw/: <out>.webm (the
// whole page, from login, with a magenta sync mark in its top-left corner for half a second from the
// fling), <out>.json (the camera's zoom, the monsters' screen points every 350 ms, what the Lab effects
// drew, frame times) and <out>-N.png stills.
import { createRequire } from "node:module";
import { existsSync, mkdirSync, renameSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";

const WT = process.env.LABFX_WT;
if (!WT) throw new Error("source tools/labfx/env.sh first (run through film.sh)");
const require = createRequire(`${WT}/web/package.json`);
const { chromium } = require("playwright");

// `--at -480,40` reads as `--at=-480,40`: parseArgs would take a value that starts with "-" for a flag of its own
// (so only `--at=x,y` worked); a value-taking flag followed by a negative number is joined to it.
const VALUED = new Set(["--out", "--monster", "--count", "--at", "--look", "--labfx", "--zoom", "--quality", "--secs", "--video", "--map", "--also"]);
const argv = [];
for (const word of process.argv.slice(2)) {
  const before = argv[argv.length - 1];
  if (VALUED.has(before) && /^-\d/.test(word)) argv[argv.length - 1] = `${before}=${word}`;
  else argv.push(word);
}
const { values: arg } = parseArgs({
  args: argv,
  options: {
    out: { type: "string" },
    monster: { type: "string" },
    count: { type: "string", default: "8" },
    at: { type: "string", default: "-770,20" },
    look: { type: "string", default: "modern" },
    labfx: { type: "string", default: "off" },
    zoom: { type: "string", default: "200" },
    quality: { type: "string", default: "full" },
    secs: { type: "string", default: "6" },
    video: { type: "string", default: "1" },
    map: { type: "string", default: "858,345" },
    // More monsters flung in the same fling, "C4:8,C2:4" (a mixed fight; the army must hold them).
    also: { type: "string", default: "" },
  },
});
if (!arg.out || !arg.monster) throw new Error("--out and --monster are needed");
const W = 1280, H = 800;
const dir = `${process.env.LABFX_SHOTS}/raw`;
mkdirSync(dir, { recursive: true });
const port = process.env.LABFX_VITE_PORT ?? "5631";
const email = process.env.LABFX_EMAIL ?? "yardtester@test.com";
const password = process.env.LABFX_PASSWORD ?? "Dev12345!";
const chrome = process.env.LABFX_CHROME;

const browser = await chromium.launch({
  args: ["--mute-audio"],
  ...(chrome && existsSync(chrome) ? { executablePath: chrome } : {}),
});
const context = await browser.newContext({
  viewport: { width: W, height: H },
  deviceScaleFactor: 1,
  ...(arg.video === "1" ? { recordVideo: { dir, size: { width: W, height: H } } } : {}),
});
await context.addInitScript(([look, quality]) => {
  try {
    if (look === "classic") localStorage.setItem("bymr.look", "classic");
    else localStorage.removeItem("bymr.look");
    localStorage.setItem("bymr.effectsQuality", quality);
  } catch {}
}, [arg.look, arg.quality]);
const page = await context.newPage();
const pageStart = Date.now();
const result = { ...arg, shots: [] };
const also = Object.fromEntries(arg.also ? arg.also.split(",").map((one) => { const [m, n] = one.split(":"); return [m, Number(n)]; }) : []);
const ids = [arg.monster, ...Object.keys(also)];
try {
  await page.goto(`http://localhost:${port}/?skin=auto${arg.labfx === "none" ? "" : `&labfx=${arg.labfx}`}`);
  await page.getByRole("textbox", { name: "Email" }).fill(email);
  await page.getByRole("textbox", { name: "Password" }).fill(password);
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await page.getByRole("button", { name: "Map", exact: true }).waitFor({ timeout: 90000 });
  await page.waitForTimeout(5000);
  await page.getByRole("button", { name: "Map", exact: true }).click();
  await page.getByRole("button", { name: /^Find a place/ }).waitFor({ timeout: 60000 });
  await page.waitForTimeout(6000);
  // The target yard's hex on the map (agenttester's, beside yardtester's own).
  const [mx, my] = arg.map.split(",").map(Number);
  await page.mouse.click(mx, my);
  await page.getByRole("button", { name: /^Attack\. Open this yard/ }).click({ timeout: 15000 });
  await page.getByRole("button", { name: /^Attack/ }).last().waitFor({ timeout: 15000 });
  await page.waitForTimeout(800);
  await page.getByRole("button", { name: /^Attack( anyway)?$/ }).last().click();
  await page.waitForTimeout(1500);
  const anyway = page.getByRole("button", { name: "Attack anyway", exact: true });
  if (await anyway.isVisible().catch(() => false)) await anyway.click();
  await page.waitForFunction(() => window.__attackBattle && window.__attackBattle.layer, null, { timeout: 60000 });
  await page.waitForTimeout(3000);
  // The camera's zoom, by the zoom slider (its aria-valuetext reads "N percent").
  const want = Number(arg.zoom);
  result.zoomSet = await page.evaluate((want) => {
    const el = document.querySelector('[aria-valuetext$=" percent"]');
    if (!el) return null;
    const read = () => parseFloat(el.getAttribute("aria-valuetext"));
    let best = Number(el.min), bestD = Infinity;
    for (let v = Number(el.min); v <= Number(el.max); v += 1) {
      el.value = String(v);
      el.dispatchEvent(new Event("input", { bubbles: true }));
      const d = Math.abs(read() - want);
      if (d < bestD) { bestD = d; best = v; }
    }
    el.value = String(best);
    el.dispatchEvent(new Event("input", { bubbles: true }));
    return parseFloat(el.getAttribute("aria-valuetext"));
  }, want);
  await page.waitForTimeout(600);
  result.ranks = await page.evaluate(() => window.__attackBattle.session.ranks);
  await page.evaluate(() => {
    const times = [];
    window.__frames = times;
    let last = performance.now();
    const tick = (now) => { times.push(now - last); last = now; if (times.length < 100000) requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  });
  const [ax, ay] = arg.at.split(",").map(Number);
  // The sync mark: a magenta square in the top-left corner (under the HUD bar, outside every crop) for
  // the half second from the fling, so panels.py lines separate fights up on the drop to the frame.
  await page.evaluate(([id, count, x, y, more]) => {
    const mark = document.createElement("div");
    mark.style.cssText = "position:fixed;left:0;top:0;width:14px;height:14px;background:#ff00ff;z-index:2147483647;pointer-events:none";
    document.body.appendChild(mark);
    window.__attackBattle.fling({ [id]: count, ...more }, { at: { x, y } });
    setTimeout(() => mark.remove(), 500);
  }, [arg.monster, Number(arg.count), ax, ay, also]);
  result.sync = true;
  // Bring the fight to the middle of the free screen (left of the army panel).
  await page.waitForTimeout(250);
  const mid = await page.evaluate((want) => {
    const xs = [], ys = [];
    for (const v of window.__attackBattle.layer.views.values()) {
      if (!want.includes(v.monsterId)) continue;
      const g = v.body.getGlobalPosition(); xs.push(g.x); ys.push(g.y);
    }
    xs.sort((a, b) => a - b); ys.sort((a, b) => a - b);
    return xs.length ? [xs[xs.length >> 1], ys[ys.length >> 1]] : null;
  }, ids);
  if (mid) {
    const dx = 520 - mid[0], dy = 400 - mid[1];
    await page.mouse.move(240, 700); await page.mouse.down();
    await page.mouse.move(240 + dx, 700 + dy, { steps: 6 }); await page.mouse.up();
  }
  const t0 = Date.now();
  result.filmStart = t0 - pageStart;
  let n = 0;
  while (Date.now() - t0 < Number(arg.secs) * 1000) {
    await page.waitForTimeout(350);
    const at = await page.evaluate((want) => {
      const pts = [];
      for (const v of window.__attackBattle.layer.views.values()) {
        if (!want.includes(v.monsterId)) continue;
        const g = v.body.getGlobalPosition();
        pts.push([Math.round(g.x), Math.round(g.y)]);
      }
      return pts;
    }, ids);
    // The camera now: world point (the engine's ground px) against screen point for a few monsters on the
    // field, so a drawn note's world point maps to the frame (labfx b2: framing on the drawn moments).
    const cam = await page.evaluate(() => {
      const pairs = [];
      for (const v of window.__attackBattle.layer.views.values()) {
        const g = v.body.getGlobalPosition();
        pairs.push([v.lastX, v.lastY, Math.round(g.x), Math.round(g.y)]);
        if (pairs.length >= 12) break;
      }
      return pairs;
    });
    const name = `${arg.out}-${n}.png`;
    await page.screenshot({ path: `${dir}/${name}` });
    result.shots.push({ name, t: Date.now() - t0, at, cam });
    n += 1;
  }
  result.drawn = await page.evaluate(() => {
    const lab = window.__attackBattle.layer.labEffects;
    return lab ? { abilities: lab.abilities, drawn: lab.drawn, flashes: lab.flashCount, failed: lab.failed } : null;
  });
  result.frames = await page.evaluate(() => {
    const f = window.__frames.slice(3);
    const s = [...f].sort((a, b) => a - b);
    const q = (p) => s[Math.min(s.length - 1, Math.floor(p * s.length))];
    const mean = f.reduce((a, b) => a + b, 0) / f.length;
    return { count: f.length, fps: 1000 / mean, p95: q(0.95), max: s[s.length - 1] };
  });
} catch (e) {
  await page.screenshot({ path: `${dir}/${arg.out}-error.png` }).catch(() => {});
  result.error = String(e).slice(0, 400);
  console.error("FAILED", result.error);
}
const video = page.video();
await context.close();
await browser.close();
if (video) renameSync(await video.path(), `${dir}/${arg.out}.webm`);
writeFileSync(`${dir}/${arg.out}.json`, JSON.stringify(result));
const dr = result.drawn ? result.drawn.drawn : [];
console.log(arg.out, JSON.stringify({ drawn: dr.length, hits: dr.map((x) => x.hits).join(""), ranks: result.ranks, zoom: result.zoomSet, fps: result.frames && Math.round(result.frames.fps), error: result.error }));
