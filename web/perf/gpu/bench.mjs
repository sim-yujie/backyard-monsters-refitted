// One measured run: node bench.mjs <sw|5070|3070> <desktop|phone> <outdir> [idleSeconds]
// Logs in as yardtester on the local copy (vite preview 5491), idles, measures
// CPU (this browser's processes, the PC's), GPU (nvidia-smi), rAF rate, and
// screenshots the yard, the Hatchery and the Notice Board.
import { chromium } from "playwright";
import { spawn, execSync } from "node:child_process";
import { readFileSync, readdirSync, mkdirSync, writeFileSync } from "node:fs";

const [setup, size, out, idleArg] = process.argv.slice(2);
const IDLE = Number(idleArg ?? 60);
mkdirSync(out, { recursive: true });
const tag = `${setup}-${size}`;

const GPU_ARGS = ["--use-angle=gl", "--ignore-gpu-blocklist", "--enable-gpu"];
const ADAPTER = { "5070": "5070", "3070": "3070" };
const args = ["--mute-audio", ...(setup === "sw" ? [] : GPU_ARGS)];
const env = setup === "sw" ? { ...process.env } : { ...process.env, GALLIUM_DRIVER: "d3d12", MESA_D3D12_DEFAULT_ADAPTER_NAME: ADAPTER[setup] };
const VIEW = size === "phone"
  ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, hasTouch: true, isMobile: true }
  : { viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 };

const HZ = 100;
const pidsUnder = (root) => {
  const kids = new Map();
  for (const d of readdirSync("/proc")) {
    if (!/^\d+$/.test(d)) continue;
    try {
      const s = readFileSync(`/proc/${d}/stat`, "utf8");
      const ppid = Number(s.slice(s.lastIndexOf(")") + 2).split(" ")[1]);
      if (!kids.has(ppid)) kids.set(ppid, []);
      kids.get(ppid).push(Number(d));
    } catch { /* gone, or not readable */ }
  }
  const all = []; const todo = [...(kids.get(root) ?? [])];
  while (todo.length) { const p = todo.pop(); all.push(p); todo.push(...(kids.get(p) ?? [])); }
  return all;
};
const cpuTicks = (pids) => {
  let t = 0;
  for (const p of pids) {
    try {
      const f = readFileSync(`/proc/${p}/stat`, "utf8").slice(0).split(") ")[1].split(" ");
      t += Number(f[11]) + Number(f[12]); // utime, stime
    } catch { /* gone, or not readable */ }
  }
  return t;
};
const rss = (pids) => pids.reduce((a, p) => { try { return a + Number(readFileSync(`/proc/${p}/statm`, "utf8").split(" ")[1]) * 4096; } catch { return a; } }, 0);
const pcTicks = () => { const f = readFileSync("/proc/stat", "utf8").split("\n")[0].trim().split(/\s+/).slice(1).map(Number); const idle = f[3] + f[4]; const tot = f.reduce((a, b) => a + b, 0); return { idle, tot }; };
const memAvail = () => Number(/MemAvailable:\s+(\d+)/.exec(readFileSync("/proc/meminfo", "utf8"))[1]) / 1048576;
const gpuNow = () => execSync("nvidia-smi --query-gpu=index,utilization.gpu,memory.used --format=csv,noheader,nounits").toString().trim().split("\n").map((l) => l.split(",").map((x) => Number(x.trim())));

const result = { setup, size, idleSeconds: IDLE, quality: process.env.QUALITY ?? "default" };
const vramBefore = gpuNow();
const browser = await chromium.launch({ args, env });
const context = await browser.newContext({ ...VIEW });
await context.addInitScript((quality) => {
  try {
    localStorage.removeItem("bymr.look"); localStorage.setItem("bymr.yardWeather", "snow");
    // QUALITY=high: the same look on every setup (a software browser starts on Low), the smoothness guard left off.
    if (quality) { localStorage.setItem("bymr.quality", quality); const now = Date.now(); localStorage.setItem("bymr.smoothGuard", JSON.stringify({ keptWeather: now, keptQuality: now })); }
  } catch { /* gone, or not readable */ }
}, process.env.QUALITY ?? "");
const page = await context.newPage();
const logs = [];
page.on("console", (m) => { if (["error", "warning"].includes(m.type())) logs.push(`${m.type()}: ${m.text()}`.slice(0, 300)); });
page.on("pageerror", (e) => logs.push(`pageerror: ${String(e).slice(0, 300)}`));
const shot = (name) => page.screenshot({ path: `${out}/${tag}-${name}.png` });
try {
  await page.goto("http://localhost:5491/");
  result.renderer = await page.evaluate(() => {
    const gl = document.createElement("canvas").getContext("webgl2");
    const e = gl && gl.getExtension("WEBGL_debug_renderer_info");
    return gl ? (e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)) : "no webgl2";
  });
  await page.getByRole("textbox", { name: "Email" }).fill("yardtester@test.com");
  await page.getByRole("textbox", { name: "Password" }).fill("Dev12345!");
  await page.getByRole("button", { name: "Play", exact: true }).click();
  const t0 = Date.now();
  await page.locator(".yard-dock__button").first().waitFor({ timeout: 120000 });
  result.loginToDockMs = Date.now() - t0;
  await page.waitForTimeout(8000);
  for (let i = 0; i < 3; i++) { await page.keyboard.press("Escape"); await page.waitForTimeout(300); }
  await page.waitForTimeout(2000);
  await shot("yard");

  // Idle: CPU and GPU over IDLE seconds.
  const smi = spawn("nvidia-smi", ["--query-gpu=index,utilization.gpu,memory.used", "--format=csv,noheader,nounits", "-lms", "1000"]);
  let smiOut = ""; smi.stdout.on("data", (d) => (smiOut += d));
  const pids0 = pidsUnder(process.pid);
  const c0 = cpuTicks(pids0), p0 = pcTicks(), w0 = Date.now();
  await page.waitForTimeout(IDLE * 1000);
  const pids1 = pidsUnder(process.pid);
  const c1 = cpuTicks(pids1), p1 = pcTicks(), secs = (Date.now() - w0) / 1000;
  smi.kill();
  result.browserProcs = pids1.length;
  result.browserCpuPct = +(((c1 - c0) / HZ / secs) * 100).toFixed(1); // 100 = one core
  result.pcCpuPct = +((1 - (p1.idle - p0.idle) / (p1.tot - p0.tot)) * 100).toFixed(1); // of all 32
  result.browserRssGB = +(rss(pids1) / 2 ** 30).toFixed(2);
  result.memAvailGB = +memAvail().toFixed(1);
  const rows = smiOut.trim().split("\n").map((l) => l.split(",").map((x) => Number(x.trim()))).filter((r) => r.length === 3);
  result.gpu = [0, 1].map((i) => {
    const mine = rows.filter((r) => r[0] === i);
    const util = mine.reduce((a, r) => a + r[1], 0) / Math.max(1, mine.length);
    const mem = Math.max(...mine.map((r) => r[2]));
    return { index: i, utilAvg: +util.toFixed(1), memMiB: mem, memDeltaMiB: mem - vramBefore.find((r) => r[0] === i)[2] };
  });

  // Frame rate: requestAnimationFrame callbacks over 10 s.
  result.fps = await page.evaluate(() => new Promise((done) => {
    let n = 0; const t0 = performance.now(); let worst = 0; let last = t0;
    const tick = (t) => { n++; worst = Math.max(worst, t - last); last = t; if (t - t0 < 10000) requestAnimationFrame(tick); else done({ fps: +(n / ((t - t0) / 1000)).toFixed(1), worstFrameMs: +worst.toFixed(0) }); };
    requestAnimationFrame(tick);
  }));

  await shot("yard-after");
  const hatch = await page.evaluate(() => {
    const list = globalThis.__yardBuildings, select = globalThis.__yardSelect;
    if (typeof list !== "function") return "no hooks";
    const b = list().filter((x) => x.type === 13 && x.level > 0).sort((a, b) => a.id - b.id)[0];
    return b ? select(b.id) : "no hatchery";
  });
  result.hatchery = hatch;
  await page.locator(".overlay__layer .building-window").first().waitFor({ timeout: 20000 }).catch(() => {});
  await page.waitForTimeout(2500);
  await shot("hatchery");
  for (let i = 0; i < 3; i++) { await page.keyboard.press("Escape"); await page.waitForTimeout(300); }
  await page.waitForTimeout(1000);
  const board = page.locator('.yard-dock__button[data-dock="board"]').first();
  if (!(await board.isVisible())) {
    for (const holder of ["more", "menu"]) {
      const o = page.locator(`.yard-dock__button[data-dock="${holder}"]`);
      if (await o.isVisible()) { await o.click(); break; }
    }
    await board.waitFor({ state: "visible", timeout: 10000 }).catch(() => {});
  }
  await board.click({ timeout: 20000 });
  await page.locator(".nb__board").first().waitFor({ timeout: 20000 }).catch(() => {});
  await page.waitForTimeout(2500);
  await shot("noticeboard");
} catch (e) {
  result.error = String(e).slice(0, 400);
  await shot("error").catch(() => {});
}
result.logs = logs.slice(0, 40);
result.logCount = logs.length;
writeFileSync(`${out}/${tag}.json`, JSON.stringify(result, null, 1));
await browser.close();
console.log(JSON.stringify({ ...result, logs: undefined }));
