// N game browsers at once: node scale.mjs <sw|gpu> <N> <outdir> [desktop|phone]
// Each browser its own account (accounts.json), desktop 1920x1080. Opens them
// one by one, stopping early when the PC's free memory drops under 8 GB or its
// processor stays above 85%; then measures 45 s and each page's frame rate.
import { chromium } from "playwright";
import { launchOnGpu } from "../../e2e/support/gpuLaunch.ts";
import { spawn } from "node:child_process";
import { readFileSync, readdirSync, writeFileSync, mkdirSync } from "node:fs";

const [mode, nArg, out, sizeArg] = process.argv.slice(2);
const N = Number(nArg); const size = sizeArg ?? "desktop";
mkdirSync(out, { recursive: true });
const accounts = JSON.parse(readFileSync(new URL("./accounts.json", import.meta.url), "utf8"));
const VIEW = size === "phone"
  ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, hasTouch: true, isMobile: true }
  : { viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 };

const pidsUnder = (root) => {
  const kids = new Map();
  for (const d of readdirSync("/proc")) {
    if (!/^\d+$/.test(d)) continue;
    try { const s = readFileSync(`/proc/${d}/stat`, "utf8"); const ppid = Number(s.slice(s.lastIndexOf(")") + 2).split(" ")[1]); (kids.get(ppid) ?? kids.set(ppid, []).get(ppid)).push(Number(d)); } catch { /* gone, or not readable */ }
  }
  const all = []; const todo = [...(kids.get(root) ?? [])];
  while (todo.length) { const p = todo.pop(); all.push(p); todo.push(...(kids.get(p) ?? [])); }
  return all;
};
const cpuTicks = (pids) => pids.reduce((t, p) => { try { const f = readFileSync(`/proc/${p}/stat`, "utf8").split(") ")[1].split(" "); return t + Number(f[11]) + Number(f[12]); } catch { return t; } }, 0);
const pcTicks = () => { const f = readFileSync("/proc/stat", "utf8").split("\n")[0].trim().split(/\s+/).slice(1).map(Number); return { idle: f[3] + f[4], tot: f.reduce((a, b) => a + b, 0) }; };
const memAvail = () => Number(/MemAvailable:\s+(\d+)/.exec(readFileSync("/proc/meminfo", "utf8"))[1]) / 1048576;
const pcLoad = async (ms) => { const a = pcTicks(); await new Promise((d) => setTimeout(d, ms)); const b = pcTicks(); return (1 - (b.idle - a.idle) / (b.tot - a.tot)) * 100; };

const res = { mode, asked: N, size, opened: [], stop: null };
const browsers = []; const pages = [];
for (let i = 0; i < N; i++) {
  const avail = memAvail();
  if (avail < 8) { res.stop = `free memory ${avail.toFixed(1)} GB before browser ${i + 1}`; break; }
  const load = await pcLoad(3000);
  if (load > 85) { res.stop = `PC ${load.toFixed(0)}% before browser ${i + 1}`; break; }
  const base = { args: ["--mute-audio"] };
  const got = mode === "gpu" ? await launchOnGpu(chromium, base) : { browser: await chromium.launch(base), card: null, renderer: "sw" };
  browsers.push(got.browser);
  const ctx = await got.browser.newContext({ ...VIEW });
  await ctx.addInitScript(() => { try { localStorage.removeItem("bymr.look"); localStorage.setItem("bymr.yardWeather", "snow"); } catch { /* gone, or not readable */ } });
  const page = await ctx.newPage();
  const t0 = Date.now();
  await page.goto("http://localhost:5491/");
  await page.getByRole("textbox", { name: "Email" }).fill(accounts[i].email);
  await page.getByRole("textbox", { name: "Password" }).fill(accounts[i].password);
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await page.locator(".yard-dock__button").first().waitFor({ timeout: 180000 });
  for (let k = 0; k < 3; k++) { await page.keyboard.press("Escape"); await page.waitForTimeout(200); }
  pages.push(page);
  res.opened.push({ card: got.card, renderer: got.renderer.slice(0, 80), loadMs: Date.now() - t0 });
  console.error(`opened ${i + 1} on ${got.card ?? "processor"} in ${Date.now() - t0} ms`);
  await page.waitForTimeout(4000);
}

// Settle, then measure 45 s.
await new Promise((d) => setTimeout(d, 8000));
const smi = spawn("nvidia-smi", ["--query-gpu=index,utilization.gpu,memory.used", "--format=csv,noheader,nounits", "-lms", "1000"]);
let smiOut = ""; smi.stdout.on("data", (d) => (smiOut += d));
const pids = pidsUnder(process.pid);
const c0 = cpuTicks(pids), p0 = pcTicks(), w0 = Date.now();
// Each page's frame rate over 10 s, all at once, and how long a plain round trip takes.
const fpsAll = await Promise.all(pages.map(async (p) => {
  const t = Date.now(); await p.evaluate(() => 1); const rtt = Date.now() - t;
  const f = await p.evaluate(() => new Promise((done) => { let n = 0; const t0 = performance.now(); const tick = (t) => { n++; if (t - t0 < 10000) requestAnimationFrame(tick); else done(n / ((t - t0) / 1000)); }; requestAnimationFrame(tick); }));
  return { fps: +f.toFixed(1), rttMs: rtt };
}));
await new Promise((d) => setTimeout(d, Math.max(0, 45000 - (Date.now() - w0))));
const pids1 = pidsUnder(process.pid);
const c1 = cpuTicks(pids1), p1 = pcTicks(), secs = (Date.now() - w0) / 1000;
smi.kill();
const rows = smiOut.trim().split("\n").map((l) => l.split(",").map((x) => Number(x.trim()))).filter((r) => r.length === 3);
res.browsers = pages.length;
res.browserCpuPct = +(((c1 - c0) / 100 / secs) * 100).toFixed(0);
res.pcCpuPct = +((1 - (p1.idle - p0.idle) / (p1.tot - p0.tot)) * 100).toFixed(1);
res.memAvailGB = +memAvail().toFixed(1);
res.pages = fpsAll;
res.gpu = [0, 1].map((i) => { const m = rows.filter((r) => r[0] === i); return { index: i, utilAvg: +(m.reduce((a, r) => a + r[1], 0) / Math.max(1, m.length)).toFixed(1), memMiB: Math.max(...m.map((r) => r[2])) }; });
await Promise.all(browsers.map((b) => b.close()));
writeFileSync(`${out}/scale-${mode}-${N}-${size}.json`, JSON.stringify(res, null, 1));
console.log(JSON.stringify(res));
