/**
 * Times Map Room 2 on a slowed-down phone-sized browser (bug #120): frame times, WebGL work and
 * chunk rebuilds while still, panning over loaded land, panning into new land and zooming, on the
 * crowded and the quiet part of `seed.ts`'s world.
 *
 *   node tools/map-lag/measure.mjs <label> [--quality=medium,low] [--area=crowded,quiet] [--runs=3]
 *        [--slow=6] [--phase=idle,pan,new,zoom] [--profile] [--trace] [--shot] [--tilt=off] [--base=http://localhost:5321]
 *
 * Writes .shots/<label>.json (and pictures and .cpuprofile files) in the worktree's root.
 */
/* global WebGL2RenderingContext, innerWidth, innerHeight, requestAnimationFrame */
import { chromium } from "playwright";
import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { launchOnGpu } from "../../e2e/support/gpuLaunch.ts";

const [label = "run", ...rest] = process.argv.slice(2);
const option = (name, fallback) => {
  const hit = rest.find((one) => one === `--${name}` || one.startsWith(`--${name}=`));
  return hit === undefined ? fallback : (hit.split("=")[1] ?? "1");
};
const list = (name, fallback) => option(name, fallback).split(",");
const base = option("base", "http://localhost:5321");
const slow = Number(option("slow", "6"));
const runs = Number(option("runs", "3"));
const out = fileURLToPath(new URL("../../../.shots/", import.meta.url));
mkdirSync(out, { recursive: true });

const AREAS = { crowded: { col: 239, row: 208 }, quiet: { col: 120, row: 120 } };
const PHASE_MS = { idle: 5000, pan: 8000, new: 8000, zoom: 8000 };

const { browser, card, renderer } = await launchOnGpu(chromium, { args: ["--mute-audio"] });
console.log(`card ${card}, ${renderer}`);
const results = [];

/** Counts WebGL calls and bytes, before the game makes its context. */
const countGl = () => {
  const n = { draws: 0, bufferBytes: 0, texUploads: 0, texPixels: 0, binds: 0 };
  globalThis.__gl = n;
  const proto = WebGL2RenderingContext.prototype;
  const wrap = (name, before) => {
    const real = proto[name];
    proto[name] = function (...args) {
      before(args);
      return real.apply(this, args);
    };
  };
  for (const name of ["drawElements", "drawArrays", "drawElementsInstanced", "drawArraysInstanced"]) wrap(name, () => n.draws++);
  const bytes = (args) => (n.bufferBytes += args[4] ? args[4] * (args[2]?.BYTES_PER_ELEMENT ?? 1) : (args.find((a) => ArrayBuffer.isView(a))?.byteLength ?? 0));
  wrap("bufferData", bytes);
  wrap("bufferSubData", bytes);
  wrap("bindTexture", () => n.binds++);
  for (const name of ["texImage2D", "texSubImage2D"]) {
    wrap(name, (args) => {
      const source = args.at(-1);
      const sized = args.length >= 8 ? [args[args.length === 9 && name === "texSubImage2D" ? 4 : 3], args[args.length === 9 && name === "texSubImage2D" ? 5 : 4]] : [source?.width ?? 0, source?.height ?? 0];
      n.texUploads++;
      n.texPixels += Number(sized[0]) * Number(sized[1]) || 0;
    });
  }
};

const openMap = async (quality) => {
  const context = await browser.newContext({
    viewport: { width: 360, height: 667 },
    screen: { width: 360, height: 800 },
    deviceScaleFactor: 2,
    hasTouch: true,
    isMobile: true,
    userAgent: "Mozilla/5.0 (Linux; Android 13; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36",
  });
  await context.addInitScript(countGl);
  await context.addInitScript((level) => localStorage.setItem("bymr.quality", level), quality);
  const page = await context.newPage();
  const net = [];
  page.on("response", (response) => {
    if (!/getarea/i.test(response.url())) return;
    void response.body().then((body) => net.push({ bytes: body.length, text: body.toString() })).catch(() => {});
  });
  page.on("pageerror", (error) => console.log("page error:", String(error).slice(0, 200)));
  await page.goto(`${base}/?smoothguard=0`);
  await page.getByRole("textbox", { name: "Email" }).fill("yardtester@test.com");
  await page.getByRole("textbox", { name: "Password" }).fill("Dev12345!");
  await page.getByRole("button", { name: "Play", exact: true }).click();
  const map = page.getByRole("button", { name: "Map", exact: true });
  await map.waitFor({ timeout: 90_000 });
  await page.waitForTimeout(4000);
  await map.dispatchEvent("click");
  await page.waitForFunction(() => globalThis.__bymrMr2TiltDebug !== undefined, null, { timeout: 60_000 });
  // The painted look in, every zone answered.
  await page.waitForFunction(() => globalThis.__bymrMr2TiltDebug.renderer.painted !== null, null, { timeout: 90_000 }).catch(() => console.log("no painted look"));
  await page.waitForTimeout(12_000);
  await page.evaluate(async () => {
    const calls = {};
    globalThis.__calls = calls;
    const count = (proto, name, key) => {
      const real = proto[name];
      proto[name] = function (...args) {
        const from = performance.now();
        const answer = real.apply(this, args);
        const entry = (calls[key] ??= { n: 0, ms: 0 });
        entry.n++;
        entry.ms += performance.now() - from;
        return answer;
      };
    };
    const { MapChunk } = await import("/src/game/maproom/MapChunk.ts");
    count(MapChunk.prototype, "build", "chunk build");
    count(MapChunk.prototype, "ensureText", "chunk text");
    count(MapChunk.prototype, "applyFilter", "marker filter");
    const debug = globalThis.__bymrMr2TiltDebug;
    count(Object.getPrototypeOf(debug.cluster), "update", "cluster update");
    count(Object.getPrototypeOf(debug.renderer), "draw", "renderer.draw");
    count(Object.getPrototypeOf(debug.renderer), "placeMarkers", "place markers");
  });
  // What opening the map (and the yard before it) brought: the zone answers, and pictures sent to the card.
  const answers = await page.evaluate((texts) => {
    const from = performance.now();
    for (const text of texts) JSON.parse(text);
    return performance.now() - from;
  }, net.map((one) => one.text));
  const gl = await page.evaluate(() => ({ ...globalThis.__gl }));
  const kb = net.reduce((a, b) => a + b.bytes, 0) / 1024;
  console.log(`${quality} opened: ${net.length} zone answers, ${kb.toFixed(0)} KB, largest ${(Math.max(0, ...net.map((one) => one.bytes)) / 1024).toFixed(0)} KB, all parsed in ${answers.toFixed(1)} ms unslowed; ${gl.texUploads} texture uploads, ${(gl.texPixels / 1e6).toFixed(1)} Mpx`);
  return { context, page, net };
};

/** Goes to an area and lets it load and settle. */
const goTo = async (page, area) => {
  const tilt = option("tilt");
  if (tilt) await page.evaluate((strength) => globalThis.__bymrMr2Tilt(strength), tilt);
  await page.evaluate(async (cell) => {
    const { mapRoomGrid } = await import("/src/game/HexGrid.ts");
    const { camera } = globalThis.__bymrMr2TiltDebug;
    camera.zoom = 0.6;
    camera.centreOn(mapRoomGrid.cellToPixel(cell.col, cell.row));
    camera.dirty = true;
  }, AREAS[area]);
  await page.waitForTimeout(5000);
};

/** One phase inside the page: moves the camera with the clock and notes every frame. */
const runPhase = (page, phase, ms, run) =>
  page.evaluate(
    async ({ phase, ms, run }) => {
      const { camera, stageDraws } = globalThis.__bymrMr2TiltDebug;
      const gl = globalThis.__gl;
      const glBefore = { ...gl };
      const drawsBefore = stageDraws();
      for (const key of Object.keys(globalThis.__calls)) delete globalThis.__calls[key];
      const start = { x: camera.position.x, y: camera.position.y, zoom: camera.zoom };
      const middle = { x: innerWidth / 2, y: innerHeight / 2 };
      const frames = [];
      const from = performance.now();
      let last = from;
      const long = [];
      const watch = new PerformanceObserver((entries) => long.push(...entries.getEntries().map((one) => one.duration)));
      watch.observe({ type: "longtask" });
      await new Promise((done) => {
        const step = (now) => {
          const t = Math.max(0, now - from) / 1000;
          if (last !== from) frames.push(now - last);
          last = now;
          if (now - from >= ms) return done();
          if (phase === "pan") {
            // A thumb going round over land already loaded, about 500 px a second.
            camera.setPosition(start.x + (Math.sin(t * 2.2) * 230) / start.zoom, start.y + (Math.sin(t * 1.1) * 330) / start.zoom);
            camera.dirty = true;
          } else if (phase === "new") {
            // Straight on over land not seen yet, 450 px a second, another way each run.
            const angle = [-0.6, 2.5, 0.9, 4.0][run % 4];
            camera.setPosition(start.x + (Math.cos(angle) * 450 * t) / start.zoom, start.y + (Math.sin(angle) * 450 * t) / start.zoom);
            camera.dirty = true;
          } else if (phase === "zoom") {
            const next = 0.6 * Math.pow(2, Math.sin(t * 1.6) * 1.25);
            camera.zoomAt(next, middle);
            camera.dirty = true;
          }
          requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      });
      watch.disconnect();
      camera.zoom = start.zoom;
      camera.setPosition(start.x, start.y);
      camera.dirty = true;
      const sorted = [...frames].sort((a, b) => a - b);
      const at = (share) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))];
      const delta = Object.fromEntries(Object.entries(gl).map(([key, value]) => [key, value - glBefore[key]]));
      return {
        frames: frames.length,
        fps: (frames.length * 1000) / ms,
        median: at(0.5),
        p95: at(0.95),
        max: sorted.at(-1),
        longTasks: long.length,
        longTaskMs: long.reduce((a, b) => a + b, 0),
        stageDraws: stageDraws() - drawsBefore,
        gl: delta,
        calls: structuredClone(globalThis.__calls),
        markers: globalThis.__bymrMr2TiltDebug.markers(),
      };
    },
    { phase, ms, run },
  );

/** Self and inclusive time by function from a CPU profile, in ms. */
const digest = (profile) => {
  const byId = new Map(profile.nodes.map((node) => [node.id, node]));
  const own = new Map();
  profile.samples.forEach((id, i) => own.set(id, (own.get(id) ?? 0) + profile.timeDeltas[i] / 1000));
  const name = (node) => `${node.callFrame.functionName || "(anonymous)"} ${node.callFrame.url.split("/").pop().split("?")[0]}:${node.callFrame.lineNumber + 1}`;
  const self = new Map();
  const total = new Map();
  const walk = (node, seen) => {
    const key = name(node);
    const first = !seen.has(key);
    if (first) seen.add(key);
    let sum = own.get(node.id) ?? 0;
    self.set(key, (self.get(key) ?? 0) + sum);
    for (const child of node.children ?? []) sum += walk(byId.get(child), seen);
    if (first) {
      total.set(key, (total.get(key) ?? 0) + sum);
      seen.delete(key);
    }
    return sum;
  };
  walk(profile.nodes[0], new Set());
  const top = (map, n) => [...map].sort((a, b) => b[1] - a[1]).slice(0, n).map(([key, ms]) => `${ms.toFixed(0)} ${key}`);
  return { self: top(self, 30), total: top(total, 70) };
};

/** What makes the page work out its styles again: elements per pass, and why, most common first. */
const startTrace = async (cdp) => {
  const events = [];
  cdp.on("Tracing.dataCollected", ({ value }) => events.push(...value));
  await cdp.send("Tracing.start", {
    transferMode: "ReportEvents",
    traceConfig: { includedCategories: ["devtools.timeline", "disabled-by-default-devtools.timeline.invalidationTracking", "blink.debug", "disabled-by-default-blink.debug"] },
  });
  return async () => {
    const done = new Promise((resolve) => cdp.once("Tracing.tracingComplete", resolve));
    await cdp.send("Tracing.end");
    await done;
    const passes = events.filter((e) => e.name === "UpdateLayoutTree" && e.dur);
    const why = new Map();
    for (const e of events) {
      const d = e.args?.data;
      if (!/Invalidat|ScheduleStyle/.test(e.name) || !d) continue;
      const key = `${e.name} | ${d.nodeName ?? ""} | ${d.reason ?? ""} | ${d.extraData ?? d.changedClass ?? d.changedAttribute ?? d.changedPseudo ?? ""} | ${(d.selectors ?? []).slice(0, 2).map((x) => x.selector).join(" ; ")} | ${d.stackTrace?.[0]?.functionName ?? ""}`;
      why.set(key, (why.get(key) ?? 0) + 1);
    }
    const spent = new Map();
    for (const e of events) if (e.dur) spent.set(e.name, (spent.get(e.name) ?? 0) + e.dur / 1000);
    return [
      `${passes.length} style passes, ${passes.reduce((a, e) => a + e.dur / 1000, 0).toFixed(0)} ms, ${(passes.reduce((a, e) => a + (e.args?.elementCount ?? 0), 0) / passes.length).toFixed(0)} elements each`,
      ...[...spent].sort((a, b) => b[1] - a[1]).slice(0, 14).map(([name, ms]) => `  ${ms.toFixed(0)} ms ${name}`),
      ...[...why].sort((a, b) => b[1] - a[1]).slice(0, 30).map(([key, n]) => `  ${n}x ${key}`),
    ].join("\n");
  };
};

try {
  for (const quality of list("quality", "medium,low")) {
    const { context, page, net } = await openMap(quality);
    const cdp = await context.newCDPSession(page);
    for (const area of list("area", "crowded,quiet")) {
      await goTo(page, area);
      if (option("shot")) await page.screenshot({ path: `${out}${label}-${quality}-${area}.png` });
      // And zoomed out, where plaques and crests stand for the outposts (map pin clustering).
      if (option("shot") && area === "crowded") {
        for (const zoom of [0.4, 0.28]) {
          await page.evaluate((next) => {
            const { camera } = globalThis.__bymrMr2TiltDebug;
            camera.zoomAt(next, { x: innerWidth / 2, y: innerHeight / 2 });
            camera.dirty = true;
          }, zoom);
          await page.waitForTimeout(2500);
          await page.screenshot({ path: `${out}${label}-${quality}-${area}-zoom${zoom}.png` });
        }
        await goTo(page, area);
      }
      await cdp.send("Emulation.setCPUThrottlingRate", { rate: slow });
      for (const phase of list("phase", "idle,pan,zoom,new")) {
        for (let run = 0; run < runs; run++) {
          net.length = 0;
          const profiled = option("profile") && run === runs - 1;
          await cdp.send("Performance.enable");
          const metric = async () => Object.fromEntries((await cdp.send("Performance.getMetrics")).metrics.map((m) => [m.name, m.value]));
          const before = await metric();
          if (profiled) {
            await cdp.send("Profiler.enable");
            await cdp.send("Profiler.setSamplingInterval", { interval: 500 });
            await cdp.send("Profiler.start");
          }
          const traced = option("trace") ? await startTrace(cdp) : null;
          const result = await runPhase(page, phase, PHASE_MS[phase], run);
          if (traced) console.log(await traced());
          let profile;
          if (profiled) {
            ({ profile } = await cdp.send("Profiler.stop"));
            writeFileSync(`${out}${label}-${quality}-${area}-${phase}.cpuprofile`, JSON.stringify(profile));
          }
          const after = await metric();
          const page_ = Object.fromEntries(["ScriptDuration", "LayoutDuration", "RecalcStyleDuration", "TaskDuration"].map((key) => [key, (after[key] - before[key]) * 1000]));
          results.push({ quality, area, phase, run, profiled: Boolean(profiled), ...result, page: page_, net: net.map((one) => one.bytes), ...(profile && { digest: digest(profile) }) });
          const calls = Object.entries(result.calls).map(([key, one]) => `${key} ${one.n}/${one.ms.toFixed(0)}ms`).join(", ");
          console.log(
            `${quality} ${area} ${phase} #${run}${profiled ? " (profiled)" : ""}: ${result.fps.toFixed(0)} fps, median ${result.median.toFixed(1)}, p95 ${result.p95.toFixed(1)}, max ${result.max.toFixed(0)} | per frame: task ${(page_.TaskDuration / result.frames).toFixed(1)} ms, script ${(page_.ScriptDuration / result.frames).toFixed(1)}, style ${(page_.RecalcStyleDuration / result.frames).toFixed(2)}, layout ${(page_.LayoutDuration / result.frames).toFixed(2)}, draws ${(result.gl.draws / result.frames).toFixed(0)}, buffers ${(result.gl.bufferBytes / result.frames / 1024).toFixed(0)} KB, tex ${(result.gl.texPixels / result.frames / 1000).toFixed(0)} kpx | markers ${result.markers.count}/${result.markers.drawn} | ${calls} | net ${net.length}, ${(net.reduce((a, b) => a + b.bytes, 0) / 1024).toFixed(0)} KB`,
          );
          await page.waitForTimeout(phase === "new" ? 5000 : 1500);
        }
      }
      await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
    }
    await context.close();
  }
} finally {
  await browser.close();
  writeFileSync(`${out}${label}.json`, JSON.stringify(results, null, 1));
}
