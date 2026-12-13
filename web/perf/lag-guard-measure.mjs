// Patch 11.6 smoothness guard: before/after frame rates on the lag diagnosis's test phone
// (412x915 at 2x, processor slowed 4x, headless Chromium drawing in software). Built on
// diag/lag's web/perf/lag-measure.mjs; only RELATIVE numbers between runs mean anything.
//
//   node web/perf/lag-guard-measure.mjs <gameUrl> <outDir> <label> <mode> [configs]
//
// Modes:
//   yard      configs "quality:weather,...": the yard 8 s still, then 8 s panning, the guard off
//             (`?smoothguard=0`, so it does not change the look being measured).
//   mr2       configs "quality,...": Map Room 2 panned for 12 s, the guard off.
//   mr2step   configs "quality": Map Room 2 with the guard ON, panned for up to 90 s: when each step
//             was taken (from the first pan), and the frame rate in each 5 s before and after.
//   yardstep  configs "quality:weather": the yard with the guard ON, panned for up to 90 s, the same.
import { createRequire } from "node:module";
import { mkdirSync, writeFileSync, existsSync } from "node:fs";

const require = createRequire(new URL("../package.json", import.meta.url));
const { chromium } = require("playwright");

const [url, outDir, label, mode, configArg] = process.argv.slice(2);
mkdirSync(outDir, { recursive: true });
const configs = (configArg ?? "high:snowstorm").split(",");

const shell = "/home/yujiesim/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell";
const browser = await chromium.launch({
  args: ["--mute-audio", "--enable-unsafe-swiftshader", "--use-angle=swiftshader"],
  executablePath: existsSync(shell) ? shell : undefined,
});

const SAMPLER = () => {
  const w = window;
  w.__lag = { frames: [], inputs: [], on: false };
  let last = 0;
  const pending = [];
  const tick = (now) => {
    if (w.__lag.on) {
      if (last) w.__lag.frames.push([now, now - last]);
      while (pending.length) w.__lag.inputs.push(now - pending.shift());
    }
    last = now;
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  addEventListener("pointermove", (e) => { if (w.__lag.on) pending.push(e.timeStamp); }, { capture: true, passive: true });
};

const round = (value, places = 1) => Math.round(value * 10 ** places) / 10 ** places;
const summary = (frames, inputs = []) => {
  const ms = frames.map((f) => f[1]);
  const sum = ms.reduce((a, b) => a + b, 0);
  const sorted = [...ms].sort((a, b) => a - b);
  const ins = [...inputs].sort((a, b) => a - b);
  return {
    fps: sum ? round((ms.length / sum) * 1000) : 0,
    p50: sorted.length ? round(sorted[Math.floor(sorted.length / 2)]) : null,
    p90: sorted.length ? round(sorted[Math.floor(sorted.length * 0.9)]) : null,
    inputP50: ins.length ? round(ins[Math.floor(ins.length / 2)] / 1000, 3) : null,
    n: ms.length,
  };
};

const sample = async (page, ms, during) => {
  await page.evaluate(() => { const l = window.__lag; l.frames = []; l.inputs = []; l.on = true; });
  const started = Date.now();
  if (during) await during(ms);
  const left = ms - (Date.now() - started);
  if (left > 0) await page.waitForTimeout(left);
  const raw = await page.evaluate(() => { const l = window.__lag; l.on = false; return { frames: l.frames, inputs: l.inputs }; });
  return summary(raw.frames, raw.inputs);
};

const W = 412, H = 915;
const panOnce = async (page, dir) => {
  await page.mouse.move(W * 0.5, H * 0.5);
  await page.mouse.down();
  for (let step = 1; step <= 12; step++) {
    await page.mouse.move(W * 0.5 + dir * step * 14, H * 0.5 + dir * step * 7);
    await page.waitForTimeout(16);
  }
  await page.mouse.up();
};
const pan = (page) => async (ms) => {
  const end = Date.now() + ms;
  let dir = 1;
  while (Date.now() < end) {
    await panOnce(page, dir);
    dir = -dir;
  }
};

const login = async (page) => {
  await page.getByRole("textbox", { name: "Email" }).fill("yardtester@test.com");
  await page.getByRole("textbox", { name: "Password" }).fill("Dev12345!");
  await page.getByRole("button", { name: "Play", exact: true }).click();
  const mapButton = page.getByRole("button", { name: "Map", exact: true });
  await mapButton.waitFor({ timeout: 120000 });
  for (const name of ["Prepare defences", "Close", "Later", "Not now"]) {
    const b = page.getByRole("button", { name, exact: true }).first();
    if (await b.isVisible().catch(() => false)) await b.click().catch(() => {});
  }
  return mapButton;
};

/** Opens Map Room 2 and waits (up to 120 s) for "Preparing map" to go. */
const openMap = async (page, mapButton) => {
  await mapButton.click();
  await page.waitForTimeout(4000);
  const started = Date.now();
  while (Date.now() - started < 120000) {
    const preparing = (await page.locator(".mr2-prepare--shown").count()) > 0;
    if (!preparing) break;
    await page.waitForTimeout(1000);
  }
  await page.waitForTimeout(3000);
};

/** Pans for up to `ms`, noting when each guard step is kept, with the frames per 5 s. */
const watchSteps = async (page, ms, wanted) => {
  await page.evaluate(() => { const l = window.__lag; l.frames = []; l.inputs = []; l.on = true; });
  const t0 = await page.evaluate(() => performance.now());
  const steps = {};
  const end = Date.now() + ms;
  let dir = 1;
  let afterLast = null;
  while (Date.now() < end) {
    await panOnce(page, dir);
    dir = -dir;
    const kept = await page.evaluate(() => {
      const big = [...document.querySelectorAll(".panel, .popup-backdrop")]
        .filter((el) => { const b = el.getBoundingClientRect(); return b.width * b.height >= innerWidth * innerHeight * 0.4; })
        .map((el) => el.className.slice(0, 60));
      return [localStorage.getItem("bymr.smoothGuard"), performance.now(), JSON.stringify({ ...(window.__smoothState?.() ?? {}), big })];
    });
    if (process.env.LAG_DEBUG) console.log("guard", kept[2]);
    const marks = kept[0] ? JSON.parse(kept[0]) : {};
    for (const step of wanted) if (marks[step] && steps[step] === undefined) steps[step] = round((kept[1] - t0) / 1000);
    if (wanted.every((step) => steps[step] !== undefined)) {
      afterLast ??= Date.now();
      if (Date.now() - afterLast > 20000) break;
    }
  }
  const raw = await page.evaluate(() => { const l = window.__lag; l.on = false; return l.frames; });
  const buckets = [];
  for (const [at, dt] of raw) {
    const i = Math.floor((at - t0) / 5000);
    (buckets[i] ??= []).push([at, dt]);
  }
  return { steps, perFiveSeconds: buckets.map((b, i) => ({ from: i * 5, ...summary(b ?? []) })) };
};

for (const text of configs) {
  const [quality, weather = "clear"] = text.split(":");
  const guardOn = mode === "mr2step" || mode === "yardstep";
  const context = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 2, hasTouch: false });
  await context.addInitScript((c) => {
    try {
      localStorage.setItem("bymr.quality", c.quality);
      localStorage.setItem("bymr.yardWeather", c.weather);
      localStorage.setItem("bymr.yardLook", "a");
      localStorage.removeItem("bymr.look");
      if (!sessionStorage.getItem("lagGuardInit")) {
        sessionStorage.setItem("lagGuardInit", "1");
        localStorage.removeItem("bymr.smoothGuard");
        localStorage.removeItem("bymr.mr2PrepareRescue.2");
      }
    } catch {
      // No storage: the page starts as a player's would.
    }
  }, { quality, weather });
  await context.addInitScript(SAMPLER);
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  const result = { label, mode, config: text, at: new Date().toISOString() };
  try {
    await page.goto(`${url}?yardtime=12:00${guardOn ? "" : "&smoothguard=0"}`);
    const mapButton = await login(page);
    await page.waitForTimeout(8000);
    if (mode === "yard") {
      await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
      result.yardIdle = await sample(page, 8000);
      result.yardPan = await sample(page, 8000, pan(page));
    } else if (mode === "yardstep") {
      await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
      result.timeline = await watchSteps(page, 120000, ["weather", "low"]);
    } else {
      await openMap(page, mapButton);
      result.mapPainted = await page.evaluate(() => JSON.stringify(globalThis.__mr2Timing?.last ?? null).slice(0, 200)).catch(() => null);
      await page.screenshot({ path: `${outDir}/${label}-${mode}-${text.replaceAll(":", "_")}-before.png` });
      await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
      if (mode === "mr2") result.mapPan = await sample(page, 12000, pan(page));
      else result.timeline = await watchSteps(page, 150000, ["mapLow", "mapPlain"]);
      await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
      await page.waitForTimeout(3000);
      await page.screenshot({ path: `${outDir}/${label}-${mode}-${text.replaceAll(":", "_")}-after.png` });
    }
  } catch (error) {
    result.error = String(error).slice(0, 300);
  }
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 }).catch(() => {});
  await context.close();
  const rep = process.env.LAG_REP ? `-r${process.env.LAG_REP}` : "";
  writeFileSync(`${outDir}/${label}-${mode}-${text.replaceAll(":", "_")}${rep}.json`, JSON.stringify(result, null, 1));
  const brief = (s) => (s ? `${s.fps} fps p50 ${s.p50} ms in ${s.inputP50 ?? "-"} s` : "-");
  if (mode === "yard") console.log(label, text, "| idle", brief(result.yardIdle), "| pan", brief(result.yardPan), result.error ?? "");
  else if (mode === "mr2") console.log(label, text, "| map pan", brief(result.mapPan), result.error ?? "");
  else console.log(label, mode, text, "| steps", JSON.stringify(result.timeline?.steps), "|", (result.timeline?.perFiveSeconds ?? []).map((b) => `${b.from}s:${b.fps}`).join(" "), result.error ?? "");
}
await browser.close();
