// Films Krampus's Ice Shards in the dev Champion Arena (Krampus L6 attacker vs a caged Fomor L6 by default).
// One muted headless browser, closed at the end. Run from <worktree>/web (playwright lives there):
//   node ../art-samples/krampus-spikes/wire/arena.mjs --out NAME --spikes today|a|b|c|d [--look modern|classic]
//        [--zoom 100] [--secs 14] [--video 1] [--stills 0] [--every 100] [--level 6] [--defender 3] [--low 0]
//        [--drop 450,470] [--extra ''] (extra flyers: JSON roster flung with him, e.g. '{"C14":4}')
// Writes art-samples/krampus-ridge/out/NAME.webm, NAME.json (when shots fired, video-relative ms) and NAME-N.png stills.
import { createRequire } from "node:module";
import { mkdirSync, renameSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";

const WT = "/home/yujiesim/Coding/backyard-monsters-refitted/worktrees/krampus-ridge";
const require = createRequire(`${WT}/web/package.json`);
const { chromium } = require("playwright");
const { values: arg } = parseArgs({
  options: {
    out: { type: "string" }, spikes: { type: "string", default: "today" }, look: { type: "string", default: "modern" },
    zoom: { type: "string", default: "100" }, secs: { type: "string", default: "14" }, video: { type: "string", default: "1" },
    stills: { type: "string", default: "0" }, every: { type: "string", default: "100" }, level: { type: "string", default: "6" },
    defender: { type: "string", default: "Fomor" }, attacker: { type: "string", default: "Krampus" }, low: { type: "string", default: "0" }, drop: { type: "string", default: "450,470" },
    extra: { type: "string", default: "" }, centre: { type: "string", default: "" }, port: { type: "string", default: "5391" },
    phone: { type: "string", default: "0" }, slow: { type: "string", default: "1" }, vw: { type: "string", default: "1280" }, vh: { type: "string", default: "720" }, full: { type: "string", default: "0" }, picker: { type: "string", default: "" },
  },
});
if (!arg.out) throw new Error("--out is needed");
const dir = process.env.KS_OUT ?? `${WT}/art-samples/krampus-ridge/out`;
mkdirSync(dir, { recursive: true });
const phone = arg.phone === "1";
const W = phone ? 390 : Number(arg.vw), H = phone ? 844 : Number(arg.vh);
const browser = await chromium.launch({ args: ["--mute-audio"] });
const context = await browser.newContext({
  viewport: { width: W, height: H }, deviceScaleFactor: 1, ...(phone ? { isMobile: true, hasTouch: true } : {}),
  ...(arg.video === "1" ? { recordVideo: { dir, size: { width: W, height: H } } } : {}),
});
await context.addInitScript(([look, low, quality]) => {
  try {
    if (look === "classic") localStorage.setItem("bymr.look", "classic"); else localStorage.removeItem("bymr.look");
    localStorage.setItem("bymr.effectsQuality", low === "1" ? "low" : "full");
    localStorage.removeItem("bymr.dev.krampusSpikes");
    if (quality) localStorage.setItem("bymr.quality", quality); else localStorage.removeItem("bymr.quality");
  } catch {}
}, [arg.look, arg.low, process.env.KS_QUALITY ?? ""]);
const pageStart = Date.now();
const page = await context.newPage();
const result = { ...arg, shots: [], stillsAt: [] };
const shot = (name) => page.screenshot({ path: `${dir}/${name}` });
try {
  await page.goto(`http://localhost:${arg.port}/?arena=1&skin=auto${arg.spikes ? `&krampusspikes=${arg.spikes}` : ""}`);
  await page.getByRole("textbox", { name: "Email" }).fill("yardtester@test.com");
  await page.getByRole("textbox", { name: "Password" }).fill("Dev12345!");
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await page.getByRole("button", { name: "Map", exact: true }).waitFor({ timeout: 90000 });
  await page.waitForTimeout(4000);
  const prep = page.getByRole("button", { name: "Prepare defences" });
  if (await prep.isVisible().catch(() => false)) await prep.click();
  await page.evaluate(() => window.__yardSelect(592));
  await page.waitForTimeout(800);
  await page.getByRole("button", { name: "Test attack" }).click();
  await page.waitForTimeout(1200);
  await page.getByRole("tab", { name: "Arena" }).click();
  await page.waitForTimeout(600);
  await page.locator(".arena-side--attacker .arena-chip", { hasText: arg.attacker }).click();
  await page.locator(".arena-side--attacker [aria-label='Attacker: level'] button", { hasText: arg.level }).click().catch(() => {});
  await page.locator(".arena-side--defender [aria-label='Defender: level'] button", { hasText: "6" }).click().catch(() => {});
  await page.locator(".arena-side--defender .arena-chip", { hasText: arg.defender }).click();
  if (arg.full === "1") await page.locator(".arena__empty-box").uncheck().catch(() => {});
  if (process.env.KS_TABPICK) {
    // The Arena tab's own picker row (scrolled into view on a phone), tapped as a player would.
    const b = page.locator(`.arena__spikes [data-option="${process.env.KS_TABPICK}"]`);
    await b.scrollIntoViewIfNeeded();
    if (phone) await b.tap(); else await b.click();
    result.tabPicked = await page.locator(".arena__spikes [aria-checked=true]").getAttribute("data-option");
    await shot(`${arg.out}-tabpick.png`);
  }
  if (arg.picker) { await shot(`${arg.out}-arena-tab.png`); }
  await page.getByRole("button", { name: "Start fight" }).click();
  await page.waitForFunction(() => window.__attackBattle && window.__attackBattle.layer, null, { timeout: 60000 });
  await page.waitForTimeout(2500);
  const want = Number(arg.zoom);
  result.zoomSet = await page.evaluate((want) => {
    const el = document.querySelector('[aria-valuetext$=" percent"]');
    if (!el) return null;
    const read = () => parseFloat(el.getAttribute("aria-valuetext"));
    let best = Number(el.min), bestD = Infinity;
    for (let v = Number(el.min); v <= Number(el.max); v += 1) {
      el.value = String(v); el.dispatchEvent(new Event("input", { bubbles: true }));
      const d = Math.abs(read() - want); if (d < bestD) { bestD = d; best = v; }
    }
    el.value = String(best); el.dispatchEvent(new Event("input", { bubbles: true }));
    return parseFloat(el.getAttribute("aria-valuetext"));
  }, want);
  await page.waitForTimeout(500);
  // Drop him: the dev hook (pulled onto the grid) at the drop spot's world point under the screen point.
  if (process.env.KS_PEEK) await shot(`${arg.out}-peek.png`);
  const [dx, dy] = arg.drop.split(",").map(Number);
  result.flungAt = Date.now() - pageStart;
  if (process.env.KS_HOOKDROP) await page.evaluate(([l, at]) => window.__attackBattle.fling({}, { champion: { t: 6, l }, ...(at ? { at: { x: at[0], y: at[1] } } : {}) }), [Number(arg.level), process.env.KS_HOOKAT ? process.env.KS_HOOKAT.split(",").map(Number) : null]);
  else await page.mouse.click(dx, dy);
  await page.locator(".notice__close, [aria-label='Dismiss'], [aria-label='Close notice']").first().click({ timeout: 1500 }).catch(() => {});
  if (arg.extra) {
    await page.waitForTimeout(Number(process.env.KS_EXTRA_DELAY ?? 1200));
    const [ex, ey] = (process.env.KS_EXTRA_AT ?? "").split(",").map(Number);
    await page.evaluate(([extra, ex, ey]) => window.__attackBattle.fling(JSON.parse(extra), Number.isFinite(ex) ? { at: { x: ex, y: ey } } : {}), [arg.extra, ex, ey]);
  }
  // Log each shot's swing (video-relative ms).
  await page.evaluate((pageStart) => {
    const L = window.__attackBattle.layer;
    window.__ksShots = [];
    const orig = L.paintFlyerShot.bind(L);
    const at = (id) => { const v = L.views.get(id); if (!v) return null; const g = v.body.getGlobalPosition(); return [Math.round(g.x), Math.round(g.y)]; };
    // A sync mark in the film: a magenta square in the top-left corner for 200 ms from each swing.
    const mark = document.createElement("div");
    mark.style.cssText = "position:fixed;left:0;top:0;width:8px;height:8px;z-index:2147483647;background:#000;pointer-events:none";
    document.body.append(mark);
    let off = 0;
    L.paintFlyerShot = (cue) => {
      const r = orig(cue);
      mark.style.background = "#ff00ff";
      clearTimeout(off);
      off = setTimeout(() => { mark.style.background = "#000"; }, 200);
      const s = L.krampusSpikes;
      const k = L.views.get(cue.casterId), f = L.views.get(cue.targetId);
      const span = k && f ? Math.round(Math.hypot(f.lastX - k.lastX, f.lastY - k.lastY)) : null;
      window.__ksShots.push([Date.now() - pageStart, cue.kind, cue.level, s ? s.option : null, s ? s.live : null, at(cue.casterId), at(cue.targetId), cue.targetId, span]);
      return r;
    };
  }, pageStart).catch(() => {});
  result.abs = true;

  result.loggedAt = Date.now() - pageStart;
  if (arg.centre) {
    // Drag the camera until Krampus stands at the asked screen point (a drag that starts on a building can miss).
    await page.waitForTimeout(1500);
    const [cx, cy] = arg.centre.split(",").map(Number);
    const where = () => page.evaluate(() => { for (const v of window.__attackBattle.layer.views.values()) if (v.monsterId === "G6") { const g = v.body.getGlobalPosition(); return [g.x, g.y]; } return null; });
    for (const [sx, sy] of [[700, 560], [300, 420], [620, 300], [820, 640]]) {
      const mid = await where();
      if (!mid || Math.hypot(cx - mid[0], cy - mid[1]) < 60) break;
      await page.mouse.move(sx, sy); await page.mouse.down();
      await page.mouse.move(sx + cx - mid[0], sy + cy - mid[1], { steps: 8 }); await page.mouse.up();
      await page.waitForTimeout(250);
    }
    result.centred = await where();
  }
  if (process.env.KS_CHIPPICK) {
    // The chip over the fight, tapped mid-fight: the next shot must wear the new pick, with no drop and no pan.
    await page.waitForFunction(() => window.__ksShots.length >= 2, null, { timeout: 30000 });
    const before = await page.evaluate(() => { for (const v of window.__attackBattle.layer.views.values()) if (v.monsterId === "G6") { const g = v.body.getGlobalPosition(); return [Math.round(g.x), Math.round(g.y)]; } return null; });
    const c = page.locator(`.spike-picker--floating [data-option="${process.env.KS_CHIPPICK}"]`);
    if (phone) await c.tap(); else await c.click();
    result.chipPickedAt = Date.now() - pageStart;
    result.chipBefore = before;
    result.chipAfter = await page.evaluate(() => { for (const v of window.__attackBattle.layer.views.values()) if (v.monsterId === "G6") { const g = v.body.getGlobalPosition(); return [Math.round(g.x), Math.round(g.y)]; } return null; });
    result.flungAfterChip = await page.evaluate(() => window.__attackBattle.session.flingLog().events.filter((e) => e.kind === "fling").length);
    await shot(`${arg.out}-chip.png`);
  }
  if (process.env.KS_PROBE) {
    await page.waitForFunction(() => window.__ksShots.length >= 1, null, { timeout: 30000 }).catch(() => {});
    result.probe = await page.evaluate(() => {
      const L = window.__attackBattle.layer; const out = [];
      for (const v of L.views.values()) {
        const b = v.body.getBounds(); const g = v.body.getGlobalPosition();
        out.push({ id: v.monsterId, lvl: v.snapshot?.level, flying: v.snapshot?.flying, champ: v.snapshot?.champion, lastX: v.lastX, lastY: v.lastY, top: v.top, gx: g.x, gy: g.y, b: [b.x, b.y, b.width, b.height], scale: v.body.worldTransform.a });
      }
      return out;
    });
    await shot(`${arg.out}-probe.png`);
  }
  const stills = Number(arg.stills);
  {
    // wait for the first shards (he has walked up and is shooting), then slow motion if asked, just after a shot
    const settle = Number(process.env.KS_SETTLE ?? 1);
    await page.waitForFunction((n) => window.__ksShots.length >= n, settle, { timeout: 40000 }).catch(() => {});
    result.settledAt = Date.now() - pageStart;
    if (arg.slow !== "1") {
      await page.waitForTimeout(Number(process.env.KS_SLOW_WAIT ?? 900));
      await page.evaluate((s) => { window.__attackBattle.session.speed_ = s; }, Number(arg.slow));
    }
  }
  if (stills > 0) {
    for (let n = 0; n < stills; n += 1) {
      const t = Date.now();
      const ages = await page.evaluate(() => window.__attackBattle.layer.krampusSpikes?.ages ?? []).catch(() => []);
      await shot(`${arg.out}-${n}.png`);
      const after = await page.evaluate(() => window.__attackBattle.layer.krampusSpikes?.ages ?? []).catch(() => []);
      const where = await page.evaluate(() => { const o = {}; for (const v of window.__attackBattle.layer.views.values()) { const g = v.body.getGlobalPosition(); o[v.monsterId] = [Math.round(g.x), Math.round(g.y)]; } return o; }).catch(() => ({}));
      result.stillsAt.push([Date.now() - pageStart, ages, after, where]);
      const wait = Number(arg.every) - (Date.now() - t);
      if (wait > 0) await page.waitForTimeout(wait);
    }
  }
  const rest = Number(arg.secs) * 1000 - (Date.now() - (process.env.KS_SECS_FROM_SETTLE ? result.settledAt : result.flungAt) - pageStart);
  if (rest > 0) await page.waitForTimeout(rest);
  result.shots = await page.evaluate(() => window.__ksShots).catch(() => []);
  result.endAt = Date.now() - pageStart;
} catch (e) {
  await shot(`${arg.out}-error.png`).catch(() => {});
  result.error = String(e).slice(0, 400);
  console.error("FAILED", result.error);
}
await page.goto("about:blank").catch(() => {});
const video = page.video();
await context.close();
await browser.close();
if (video) renameSync(await video.path(), `${dir}/${arg.out}.webm`);
writeFileSync(`${dir}/${arg.out}.json`, JSON.stringify(result, null, 1));
console.log(arg.out, JSON.stringify({ zoom: result.zoomSet, shots: result.shots.length, first: result.shots[0], error: result.error }));
