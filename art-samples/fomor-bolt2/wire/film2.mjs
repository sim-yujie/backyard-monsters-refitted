// Films Fomor's shot in a real attack (the labfx rig: yardtester attacks agenttester's copy of its own yard),
// today's orb (?fomorbolt=old) or the painted bolt. One muted headless browser, closed at the end.
//
//   node film-wire.mjs --out NAME [--bolt old|new] [--look modern|classic] [--zoom 100] [--speed 1|2]
//                      [--at -770,20] [--secs 9] [--stills 0] [--video 1]
//
// Source tools/labfx/env.sh first. Writes $FW_OUT/NAME.webm (from page load), NAME.json (when Fomor was flung,
// relative to the video's start, and whether the painted bolt was drawn) and NAME-N.png stills.
import { createRequire } from "node:module";
import { existsSync, mkdirSync, renameSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";

const WT = process.env.LABFX_WT;
if (!WT) throw new Error("source tools/labfx/env.sh first");
const require = createRequire(`${WT}/web/package.json`);
const { chromium } = require("playwright");

const { values: arg } = parseArgs({
  options: {
    out: { type: "string" },
    bolt: { type: "string", default: "new" },
    look: { type: "string", default: "modern" },
    zoom: { type: "string", default: "100" },
    speed: { type: "string", default: "1" },
    at: { type: "string", default: "-770,20" },
    secs: { type: "string", default: "9" },
    stills: { type: "string", default: "0" },
    video: { type: "string", default: "1" },
    map: { type: "string", default: "858,345" },
    champ: { type: "string", default: "6" },
    pokeys: { type: "string", default: "0" },
    centre: { type: "string", default: "560,360" },
  },
});
if (!arg.out) throw new Error("--out is needed");
const W = 1280, H = 720;
const dir = process.env.FW_OUT;
mkdirSync(dir, { recursive: true });
const port = process.env.LABFX_VITE_PORT;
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
await context.addInitScript((look) => {
  try {
    if (look === "classic") localStorage.setItem("bymr.look", "classic");
    else localStorage.removeItem("bymr.look");
    localStorage.setItem("bymr.effectsQuality", "full");
  } catch {}
}, arg.look);
const pageStart = Date.now();
const page = await context.newPage();
const result = { ...arg, stillsAt: [] };
try {
  await page.goto(`http://localhost:${port}/?skin=auto${arg.bolt === "new" ? "" : `&fomorbolt=${arg.bolt}`}${process.env.FW_QS ?? ""}`);
  await page.getByRole("textbox", { name: "Email" }).fill(process.env.LABFX_EMAIL ?? "yardtester@test.com");
  await page.getByRole("textbox", { name: "Password" }).fill(process.env.LABFX_PASSWORD ?? "Dev12345!");
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await page.getByRole("button", { name: "Map", exact: true }).waitFor({ timeout: 90000 });
  await page.waitForTimeout(5000);
  const prep = page.getByRole("button", { name: "Prepare defences" });
  if (await prep.isVisible().catch(() => false)) await prep.click();
  await page.getByRole("button", { name: "Map", exact: true }).click();
  await page.getByRole("button", { name: /^Find a place/ }).waitFor({ timeout: 60000 });
  await page.waitForTimeout(6000);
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
  if (arg.speed !== "1") await page.evaluate((s) => window.__attackBattle.session.setSpeed(s), Number(arg.speed));
  const [ax, ay] = arg.at.split(",").map(Number);
  result.flungAt = Date.now() - pageStart;
  await page.evaluate(([id, x, y, pokeys]) => {
    window.__attackBattle.fling(pokeys > 0 ? { C1: pokeys } : {}, { champion: { t: 3, l: Number(id) }, at: { x, y } });
  }, [arg.champ, ax, ay, Number(arg.pokeys)]);
  // Bring Fomor to the middle of the free screen (left of the army panel).
  await page.waitForTimeout(250);
  const mid = await page.evaluate(() => {
    for (const v of window.__attackBattle.layer.views.values()) {
      if (v.monsterId !== "G3") continue;
      const g = v.body.getGlobalPosition();
      return [g.x, g.y];
    }
    return null;
  });
  if (mid) {
    const [cx, cy] = arg.centre.split(",").map(Number);
    const dx = cx - mid[0], dy = cy - mid[1];
    await page.mouse.move(240, 600); await page.mouse.down();
    await page.mouse.move(240 + dx, 600 + dy, { steps: 6 }); await page.mouse.up();
  }
  result.centredAt = Date.now() - pageStart;
  // Who Fomor is fighting, every 250 ms: its quarry creep (a defender) or building, and the defenders out.
  await page.evaluate(() => {
    const out = [];
    window.__fwSamples = out;
    const t0 = performance.now();
    const timer = setInterval(() => {
      const L = window.__attackBattle?.layer;
      if (!L) return;
      let fomor = null, defenders = 0;
      for (const v of L.views.values()) {
        const s = v.snapshot;
        if (!s) continue;
        if (s.friendly) defenders += 1;
        if (v.monsterId === "G3") fomor = { creep: s.targetCreep, building: s.targetBuilding };
      }
      out.push([Math.round(performance.now() - t0), defenders, fomor?.creep ?? null, fomor?.building ?? null]);
      if (out.length > 400) clearInterval(timer);
    }, 250);
  });
  const probe = () => page.evaluate(() => {
    const L = window.__attackBattle.layer;
    const b = L.fomorBolt;
    const old = L.fx.projectiles.filter((s) => s.style === "fomor").length;
    let fomor = null;
    for (const v of L.views.values()) if (v.monsterId === "G3") { const q = v.body.getGlobalPosition(); fomor = [Math.round(q.x), Math.round(q.y)]; }
    return { painted: b ? { ready: b.ready, failed: b.failed, live: b.live } : null, oldOrbs: old, fomor, tick: L.fx.tick };
  });
  const stills = Number(arg.stills);
  if (stills > 0) {
    await page.waitForTimeout(2500);
    for (let n = 0; n < stills; n += 1) {
      const p = await probe();
      const name = `${arg.out}-${n}.png`;
      await page.screenshot({ path: `${dir}/${name}` });
      result.stillsAt.push({ name, ...p });
    }
  }
  const rest = Number(arg.secs) * 1000 - (Date.now() - pageStart - result.centredAt);
  if (rest > 0) await page.waitForTimeout(rest);
  result.end = await probe();
  result.samples = await page.evaluate(() => window.__fwSamples);
  result.endAt = Date.now() - pageStart;
} catch (e) {
  await page.screenshot({ path: `${dir}/${arg.out}-error.png` }).catch(() => {});
  result.error = String(e).slice(0, 400);
  console.error("FAILED", result.error);
}
await page.goto("about:blank").catch(() => {});
const video = page.video();
await context.close();
await browser.close();
if (video) renameSync(await video.path(), `${dir}/${arg.out}.webm`);
writeFileSync(`${dir}/${arg.out}.json`, JSON.stringify(result, null, 1));
console.log(arg.out, JSON.stringify({ zoom: result.zoomSet, flungAt: result.flungAt, centredAt: result.centredAt, end: result.end, error: result.error }));
