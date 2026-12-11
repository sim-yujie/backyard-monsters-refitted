// Long-running muted headless browser for filming. POST JS to http://localhost:9571/ and it runs
// with S (state), page, rec (frame recorder), sleep, logs, fs in scope. Stop: POST "S.quit()".
import { createRequire } from "node:module";
import http from "node:http";
import fs from "node:fs";
const require = createRequire(new URL("../../../../web/package.json", import.meta.url));
const { chromium } = require("playwright");

const browser = await chromium.launch({
  headless: true,
  args: ["--mute-audio", "--ignore-gpu-blocklist", "--enable-gpu-rasterization", ...(process.env.GL_ARGS ? process.env.GL_ARGS.split(" ") : [])],
});
const S = { browser };
const logs = [];
S.open = async (vw = 1920, vh = 1080, dsf = 2, opts = {}) => {
  if (S.ctx) await S.ctx.close();
  S.ctx = await browser.newContext({ viewport: { width: vw, height: vh }, deviceScaleFactor: dsf, ...opts });
  S.page = await S.ctx.newPage();
  S.page.on("console", (m) => { logs.push(`${m.type()}: ${m.text().slice(0, 300)}`); if (logs.length > 400) logs.shift(); });
  S.page.on("pageerror", (e) => logs.push(`pageerror: ${String(e).slice(0, 300)}`));
  return "opened";
};
S.quit = async () => { setTimeout(async () => { await browser.close(); process.exit(0); }, 100); return "bye"; };

// Frame recorder: deterministic when the page clock is installed (page.clock), else real time.
const rec = {
  dir: null, n: 0,
  start(dir) {
    fs.mkdirSync(dir, { recursive: true });
    for (const f of fs.readdirSync(dir)) fs.unlinkSync(dir + "/" + f);
    this.dir = dir; this.n = 0;
  },
  async shot(opts = {}) {
    const p = `${this.dir}/f${String(this.n++).padStart(5, "0")}.${opts.type ?? "jpeg"}`;
    await S.page.screenshot({ path: p, type: opts.type ?? "jpeg", quality: opts.type === "png" ? undefined : 93, animations: "allow", caret: "hide", scale: "device" });
    return p;
  },
  /** Step the fake clock one frame at a time and shoot each frame. `each(i)` runs before each step (camera moves). */
  async steps(n, fps = 30, each) {
    for (let i = 0; i < n; i++) {
      if (each) await each(i);
      await S.page.clock.runFor(1000 / fps);
      await this.shot();
    }
    return `${this.n} frames`;
  },
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
http.createServer(async (req, res) => {
  let body = "";
  for await (const c of req) body += c;
  try {
    const fn = new Function("S", "page", "rec", "sleep", "logs", "fs", `return (async () => { ${body} })();`);
    const out = await fn(S, S.page, rec, sleep, logs, fs);
    res.end(typeof out === "string" ? out : JSON.stringify(out ?? null, null, 1));
  } catch (e) {
    res.end("ERR " + (e.stack || e).toString().slice(0, 1500));
  }
}).listen(9571, "127.0.0.1", () => console.log("driver ready"));
