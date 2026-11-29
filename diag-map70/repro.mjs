// Bug report 72 follow-up ("Preparing map" stuck at 70% at Low): drives Map Room 2's first open
// on a local test server as an emulated Android tablet and records the loading card, the stall
// guard's report and the screen for one case.
//
//   node diag-map70/repro.mjs <case> [--serial] [--quality=low|medium|default] [--hold=<program regex>]
//                             [--restore=<ms>] [--throttle=4] [--base=http://localhost:5391]
//
// Cases (each in a fresh browser context, Quality Low, nothing warmed up):
//   baseline      no interference: how the card runs at Low.
//   creep         the ground's compile is held "not done yet" (as a slow Adreno compile looks
//                 to the page): where does the card rest, and does the guard end it?
//   lose33/lose70 the ground's compile is held; the WebGL context is lost when the card shows
//                 >= 33% / >= 70% and never comes back (as error 3718: "not restored in 10 s").
//   lose70back    the same at 70%, the context back after 1.5 s (a GPU-process restart).
//   lose70fast    the same at 70%, back after 20 ms (before the warmer's next 100 ms poll).
//   loseDone      the context lost 5 s after the card finished (as at 09:04 in the live log).
//   noframes70    the page's frame loop stops at 70% (no more animation frames), timers go on.
//   freeze70      the page's main thread blocked for 40 s at 70% (a sync GL call waiting on a
//                 stuck GPU process): no frames and no timers.
//   holdNet       the map's zone answers (getarea/getareas) held for 70 s.
//   holdArt       the painted look's pictures held for 70 s.
//   holdCode      the painted look's code (paintedLook chunk) held for 70 s.
//   loseOnPlace   the context is lost as the first sprite placement program starts compiling
//                 (just after the look's art, as in the live Medium opens); --restore=<ms> brings it
//                 back after that long. Then the next open on the same page, then a reload and an open.
//   leaveAt60     the player goes back to the yard 59.9 s after the open (use with --hold=...).
//   reload70      the card is reloaded by the player 40 s after the open (as 08:57:53 -> 08:58:41).
//
// Programs compile "in the background" (KHR_parallel_shader_compile, as Chromium-based browsers);
// where the test GPU lacks it the extension is stood in for. --serial hides it instead (one at a
// time, as Firefox, and as this headless Chromium's SwiftShader).
// Writes diag-map70/out/<case>[-serial].json and screenshots next to it.
import { createRequire } from "node:module";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(join(here, "../web/package.json"));
const { chromium } = require("playwright");

const args = process.argv.slice(2);
const kase = args.find((a) => !a.startsWith("--")) ?? "baseline";
const serial = args.includes("--serial");
const throttle = Number(args.find((a) => a.startsWith("--throttle="))?.split("=")[1] ?? 4);
const base = args.find((a) => a.startsWith("--base="))?.split("=")[1] ?? "http://localhost:5391";
const opt = (key, fallback) => args.find((a) => a.startsWith(`--${key}=`))?.split("=").slice(1).join("=") ?? fallback;
const level = opt("quality", "low"); // low | medium | high | default (the device's own: Medium on a tablet)
const restoreMs = opt("restore", null) === null ? null : Number(opt("restore", null));
const name = `${kase}${level !== "low" ? `-${level}` : ""}${serial ? "-serial" : ""}${restoreMs !== null ? `-back${restoreMs}` : ""}`;
const out = join(here, "out");
mkdirSync(out, { recursive: true });

const EDGE_ANDROID =
  "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36 EdgA/158.0.0.0";

const browser = await chromium.launch({
  args: ["--mute-audio", "--enable-unsafe-swiftshader", "--use-angle=swiftshader"],
  executablePath:
    "/home/yujiesim/.cache/ms-playwright/chromium_headless_shell-1254/chrome-headless-shell-linux64/chrome-headless-shell",
});
const context = await browser.newContext({
  viewport: { width: 1291, height: 807 },
  deviceScaleFactor: 1.49,
  hasTouch: true,
  isMobile: true,
  userAgent: EDGE_ANDROID,
});

// Before the game's own code: Quality Low, a fresh rescue mark, and hooks on WebGL2.
await context.addInitScript(
  ({ serial, level }) => {
    try {
      // Once per tab: a reload keeps what the game kept (the rescue, the report count).
      if (!sessionStorage.getItem("__map70")) {
        sessionStorage.setItem("__map70", "1");
        if (level === "default") localStorage.removeItem("bymr.quality");
        else localStorage.setItem("bymr.quality", level);
        localStorage.removeItem("bymr.mr2PrepareRescue");
        sessionStorage.removeItem("bymr.graphicsLog.sent");
      }
    } catch {}
    const m = (window.__m = {
      holdGround: false,
      programs: [],
      events: [],
      card: [],
      contexts: [],
    });
    const COMPLETION_STATUS_KHR = 0x91b1;
    const BIG = 20_000;
    const proto = WebGL2RenderingContext.prototype;
    const lengths = new WeakMap();
    const programLength = new WeakMap();
    const names = new WeakMap();
    const programName = new WeakMap();
    m.nameOf = (program) => programName.get(program) ?? "";
    const shaderSource = proto.shaderSource;
    proto.shaderSource = function (shader, text) {
      lengths.set(shader, text.length);
      const found = /#define SHADER_NAME (\S+)/.exec(text);
      if (found) names.set(shader, found[1].replace(/^mr2-(painted-)?/, "").replace(/-(fragment|vertex)(-\d+)?$/, ""));
      return shaderSource.call(this, shader, text);
    };
    const attachShader = proto.attachShader;
    proto.attachShader = function (program, shader) {
      programLength.set(program, (programLength.get(program) ?? 0) + (lengths.get(shader) ?? 0));
      if (names.has(shader)) programName.set(program, names.get(shader));
      return attachShader.call(this, program, shader);
    };
    const held = (program) =>
      m.holdGround && (m.holdName ? new RegExp(m.holdName).test(programName.get(program) ?? "") : (programLength.get(program) ?? 0) > BIG);
    const linkProgram = proto.linkProgram;
    proto.linkProgram = function (program) {
      const name = programName.get(program) ?? "";
      m.programs.push({ at: Math.round(performance.now()), length: programLength.get(program) ?? 0, name });
      const result = linkProgram.call(this, program);
      // Lose the context as this program starts compiling (e.g. the first sprite placement program).
      if (m.loseOnLink && new RegExp(m.loseOnLink.name).test(name) && !m.loseOnLink.done) {
        m.loseOnLink.done = true;
        const ext = this.getExtension("WEBGL_lose_context");
        const after = m.loseOnLink.restoreMs;
        m.events.push(["lose-on-link", Math.round(performance.now()), name]);
        setTimeout(() => {
          ext.loseContext();
          if (after !== null) setTimeout(() => ext.restoreContext(), after);
        }, 0);
      }
      return result;
    };
    // A slow compile as the page sees it: "not done yet" for the big ground program while held.
    const getProgramParameter = proto.getProgramParameter;
    proto.getProgramParameter = function (program, pname) {
      if (pname === COMPLETION_STATUS_KHR && held(program)) return false;
      // Parallel compile stood in where the test GPU (SwiftShader) has none: "done" once its link
      // status can be read (null, as the real query, for a lost context or another context's program).
      if (pname === COMPLETION_STATUS_KHR && !serial && !realParallel(this)) {
        const linked = getProgramParameter.call(this, program, this.LINK_STATUS);
        return linked === null ? null : true;
      }
      return getProgramParameter.call(this, program, pname);
    };
    const realExt = proto.getExtension;
    const realParallel = (gl) => realExt.call(gl, "KHR_parallel_shader_compile") !== null;
    const FAKE = Object.freeze({ COMPLETION_STATUS_KHR });
    if (!serial) {
      proto.getExtension = function (extension) {
        if (extension === "KHR_parallel_shader_compile" && !realParallel(this)) return FAKE;
        return realExt.call(this, extension);
      };
    }
    if (serial) {
      const getExtension = proto.getExtension;
      proto.getExtension = function (extension) {
        if (extension === "KHR_parallel_shader_compile") return null;
        return getExtension.call(this, extension);
      };
      const getSupported = proto.getSupportedExtensions;
      proto.getSupportedExtensions = function () {
        return (getSupported.call(this) ?? []).filter((e) => e !== "KHR_parallel_shader_compile");
      };
      // Serial: the fence after a held ground link stays unsignalled while held.
      const fenceSync = proto.fenceSync;
      const heldFences = new WeakSet();
      let lastBig = false;
      const link2 = proto.linkProgram;
      proto.linkProgram = function (program) {
        lastBig = held(program) || (!m.holdName && (programLength.get(program) ?? 0) > BIG);
        return link2.call(this, program);
      };
      proto.fenceSync = function (...a) {
        const fence = fenceSync.apply(this, a);
        if (fence && lastBig) heldFences.add(fence);
        return fence;
      };
      const getSyncParameter = proto.getSyncParameter;
      proto.getSyncParameter = function (sync, pname) {
        if (m.holdGround && heldFences.has(sync) && pname === this.SYNC_STATUS) return this.UNSIGNALED;
        return getSyncParameter.call(this, sync, pname);
      };
    }
    const getContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (type, attrs) {
      const gl = getContext.call(this, type, attrs);
      if (gl && type === "webgl2" && !m.contexts.includes(gl)) {
        m.contexts.push(gl);
        this.addEventListener("webglcontextlost", () => m.events.push(["contextlost", Math.round(performance.now())]));
        this.addEventListener("webglcontextrestored", () => m.events.push(["contextrestored", Math.round(performance.now())]));
      }
      return gl;
    };
    // The card as the page shows it, sampled on a timer (stops if the main thread stops).
    let last = "";
    setInterval(() => {
      const card = document.querySelector(".mr2-prepare");
      if (!card) return;
      const now = `${card.classList.contains("mr2-prepare--shown") ? "shown" : "hidden"} ${card.getAttribute("aria-valuenow") ?? "-"}`;
      if (now !== last) {
        last = now;
        m.card.push([Math.round(performance.now()), now]);
      }
    }, 100);
    // Frames: counted, so a stopped frame loop shows.
    m.frames = 0;
    const raf = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (fn) =>
      raf((t) => {
        if (m.dropFrames) return;
        m.frames += 1;
        fn(t);
      });
    window.addEventListener("error", (e) => m.events.push(["error", Math.round(performance.now()), String(e.message).slice(0, 200)]));
  },
  { serial, level },
);

const page = await context.newPage();
const t0 = Date.now();
const log = { case: name, throttle, posts: [], timings: [], notes: [], console: [] };
const note = (text) => {
  log.notes.push([Date.now() - t0, text]);
  console.log(`${((Date.now() - t0) / 1000).toFixed(1)}s ${text}`);
};
page.on("console", (msg) => {
  const text = msg.text();
  if (/painted|Preparing|stood still|context|WebGL|shader/i.test(text)) log.console.push([Date.now() - t0, msg.type(), text.slice(0, 300)]);
});
page.on("request", (request) => {
  const url = request.url();
  if (url.includes("/clienterrors")) {
    log.posts.push([Date.now() - t0, request.postData()?.slice(0, 1500)]);
    note(`error POST: ${request.postData()?.slice(0, 300)}`);
  }
  if (url.includes("/clienttiming")) {
    const body = request.postData() ?? "";
    log.timings.push([Date.now() - t0, body]);
    note(`timing POST: ${body.slice(0, 160)}`);
  }
});

// Held requests (released after `ms`).
const hold = async (pattern, ms) => {
  await page.route(pattern, async (route) => {
    note(`holding ${route.request().url().replace(base, "")}`);
    await new Promise((r) => setTimeout(r, ms));
    await route.continue().catch(() => {});
  });
};

const cardState = () =>
  page.evaluate(() => {
    const card = document.querySelector(".mr2-prepare");
    return {
      shown: card?.classList.contains("mr2-prepare--shown") ?? false,
      percent: Number(card?.getAttribute("aria-valuenow") ?? -1),
      frames: window.__m.frames,
    };
  });
const waitCard = async (test, timeoutMs) => {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    const state = await cardState().catch(() => null);
    if (state && test(state)) return state;
    await new Promise((r) => setTimeout(r, 100));
  }
  return null;
};
const shot = async (label) => {
  const path = join(out, `${name}-${label}.png`);
  await page.screenshot({ path, timeout: 15_000 }).catch((e) => note(`screenshot ${label} failed: ${String(e).slice(0, 120)}`));
  note(`shot ${path}`);
};
const loseContext = (restoreAfterMs) =>
  page.evaluate((after) => {
    const gl = window.__m.contexts[0];
    const ext = gl?.getExtension("WEBGL_lose_context");
    ext?.loseContext();
    if (after !== null) setTimeout(() => ext?.restoreContext(), after);
    return Boolean(ext);
  }, restoreAfterMs);

try {
  if (kase === "holdNet") await hold(/worldmapv2\/getarea/, 70_000);
  if (kase === "holdArt") await hold(/maproom\/painted\/.*\.webp/, 70_000);
  if (kase === "holdCode") await hold(/painted\/paintedLook/, 70_000);

  await page.goto(`${base}/`);
  await page.getByRole("textbox", { name: "Email" }).fill("yardtester@test.com");
  await page.getByRole("textbox", { name: "Password" }).fill("Dev12345!");
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await page.getByRole("button", { name: "Map", exact: true }).waitFor({ timeout: 90_000 });
  note("yard up");
  await page.waitForTimeout(3000);
  const info = await page.evaluate(() => {
    const gl = window.__m.contexts[0];
    return {
      contexts: window.__m.contexts.length,
      parallel: Boolean(gl?.getExtension("KHR_parallel_shader_compile")),
      renderer: gl ? gl.getParameter(gl.RENDERER) : null,
      quality: localStorage.getItem("bymr.quality"),
    };
  });
  log.info = info;
  note(`device ${JSON.stringify(info)}`);
  const cdp = await context.newCDPSession(page);
  if (throttle > 1) await cdp.send("Emulation.setCPUThrottlingRate", { rate: throttle });

  if (kase === "loseOnPlace")
    await page.evaluate((after) => (window.__m.loseOnLink = { name: "^place-", restoreMs: after }), restoreMs);
  const holdName = opt("hold", null);
  if (holdName) await page.evaluate((n) => ((window.__m.holdName = n), (window.__m.holdGround = true)), holdName);
  const holds = ["noframes70", "creep", "lose33", "lose70", "lose70back", "lose70fast", "freeze70", "reload70"];
  if (holds.includes(kase)) await page.evaluate(() => (window.__m.holdGround = true));

  const prep = page.getByRole("button", { name: "Prepare defences" });
  if (await prep.isVisible().catch(() => false)) await prep.click();
  await page.getByRole("button", { name: "Map", exact: true }).click();
  const openedAt = Date.now();
  note("map clicked");
  const first = await waitCard((s) => s.shown, 20_000);
  note(`card first shown: ${JSON.stringify(first)}`);

  const at = async (pct) => {
    const s = await waitCard((x) => x.shown && x.percent >= pct, 150_000);
    note(`card at ${pct}%: ${JSON.stringify(s)}`);
    return s;
  };

  switch (kase) {
    case "baseline":
    case "holdNet":
    case "holdArt":
    case "holdCode": {
      await page.waitForTimeout(kase === "baseline" ? 1500 : 8000);
      await shot("during");
      await waitCard((s) => !s.shown, 80_000);
      note(`card gone: ${JSON.stringify(await cardState())}`);
      await page.waitForTimeout(3000);
      await shot("after");
      break;
    }
    case "creep": {
      await at(70);
      await shot("at70");
      await page.waitForTimeout(20_000);
      note(`20 s later: ${JSON.stringify(await cardState())}`);
      await shot("resting");
      const gone = await waitCard((s) => !s.shown, 60_000);
      note(`card gone (guard?): ${JSON.stringify(gone)}`);
      await page.waitForTimeout(8000);
      await shot("after-guard");
      break;
    }
    case "lose33":
    case "lose70":
    case "lose70back":
    case "lose70fast": {
      const pct = kase === "lose33" ? 33 : 70;
      await at(pct);
      const restore = kase === "lose70back" ? 1500 : kase === "lose70fast" ? 20 : null;
      note(`losing context (restore ${restore})`);
      await loseContext(restore);
      await page.waitForTimeout(2000);
      note(`2 s after loss: ${JSON.stringify(await cardState())}`);
      await shot("after-loss");
      if (restore !== null) await page.evaluate(() => (window.__m.holdGround = false));
      await page.waitForTimeout(43_000);
      note(`45 s after loss: ${JSON.stringify(await cardState())}`);
      await shot("45s-after-loss");
      break;
    }
    case "loseDone": {
      await waitCard((s) => !s.shown, 60_000);
      note(`card finished: ${JSON.stringify(await cardState())}`);
      await page.waitForTimeout(5000);
      await loseContext(null);
      note("context lost");
      await page.waitForTimeout(3000);
      await shot("after-loss");
      await page.waitForTimeout(12_000);
      // Back to the yard and the map again, on the lost context.
      await page.getByRole("button", { name: /yard|home|back/i }).first().click({ timeout: 5000 }).catch((e) => note(`no back button: ${String(e).slice(0, 80)}`));
      await page.waitForTimeout(6000);
      await shot("yard-after-loss");
      await page.getByRole("button", { name: "Map", exact: true }).click({ timeout: 5000 }).catch((e) => note(`no map button: ${String(e).slice(0, 80)}`));
      await page.waitForTimeout(10_000);
      note(`reopened: ${JSON.stringify(await cardState())}`);
      await shot("reopen-after-loss");
      break;
    }
    case "noframes70": {
      // The frame loop stops (the browser stops giving frames, or the ticker dies); timers go on.
      await at(70);
      await page.evaluate(() => (window.__m.dropFrames = true));
      note("frames stopped");
      await page.waitForTimeout(50_000);
      note(`50 s later: ${JSON.stringify(await cardState())}`);
      await shot("50s-no-frames");
      break;
    }
    case "loseOnPlace": {
      // Hold until the card ends (guard or done), then the next open on the same page, then a reload.
      const full = await waitCard((s) => s.shown && s.percent >= 100, 60_000);
      note(`card at 100%: ${JSON.stringify(full)}`);
      if (full) {
        await page.waitForTimeout(3000);
        await shot("card-100");
      }
      const gone = await waitCard((s) => !s.shown && s.percent >= 0, 60_000);
      note(`card gone: ${JSON.stringify(gone)}`);
      await shot("card-gone");
      const mid = await page.evaluate(() => ({ events: window.__m.events, card: window.__m.card.slice(-6), rescue: localStorage.getItem("bymr.mr2PrepareRescue") }));
      note(`first open: ${JSON.stringify(mid)}`);
      await page.waitForTimeout(8000);
      await page.getByRole("button", { name: "Yard", exact: true }).click({ timeout: 5000 }).catch((e) => note(`no Yard: ${String(e).slice(0, 80)}`));
      await page.waitForTimeout(5000);
      await page.getByRole("button", { name: "Map", exact: true }).click({ timeout: 5000 }).catch((e) => note(`no Map: ${String(e).slice(0, 80)}`));
      await page.waitForTimeout(15_000);
      note(`second open, same page: ${JSON.stringify(await cardState())}`);
      await shot("reopen-same-page");
      // Long enough for the reporter's next batch (30 s after the last one).
      await page.waitForTimeout(30_000);
      await page.reload();
      await page.getByRole("button", { name: "Map", exact: true }).waitFor({ timeout: 90_000 }).catch(() => note("no yard after reload"));
      await page.waitForTimeout(3000);
      await page.getByRole("button", { name: "Map", exact: true }).click({ timeout: 5000 }).catch((e) => note(`no Map: ${String(e).slice(0, 80)}`));
      await page.waitForTimeout(20_000);
      note(`after reload: ${JSON.stringify(await cardState())} rescue ${await page.evaluate(() => localStorage.getItem("bymr.mr2PrepareRescue"))}`);
      await shot("reopen-after-reload");
      await page.waitForTimeout(8000);
      break;
    }
    case "leaveAt60": {
      // The player leaves the map 59.9 s after the open (as the 09:31:41 open).
      const wait = Math.max(0, 59_900 - (Date.now() - openedAt));
      await page.waitForTimeout(wait);
      note(`leaving: ${JSON.stringify(await cardState())}`);
      await shot("before-leave");
      await page.getByRole("button", { name: "Yard", exact: true }).click({ timeout: 5000 }).catch((e) => note(`no Yard: ${String(e).slice(0, 80)}`));
      await page.waitForTimeout(40_000);
      break;
    }
    case "freeze70": {
      await at(70);
      note("blocking main thread 40 s");
      void page.evaluate(() => {
        const end = performance.now() + 40_000;
        while (performance.now() < end);
      }).catch(() => {});
      await page.waitForTimeout(1000);
      // A screenshot needs a frame; the page cannot give one while blocked.
      await page.waitForTimeout(41_000);
      note(`after freeze: ${JSON.stringify(await cardState())}`);
      await shot("after-freeze");
      await page.waitForTimeout(40_000);
      note(`40 s after freeze: ${JSON.stringify(await cardState())}`);
      break;
    }
    case "reload70": {
      await at(70);
      const wait = Math.max(0, 40_000 - (Date.now() - openedAt));
      await page.waitForTimeout(wait);
      note(`reloading 40 s after open: ${JSON.stringify(await cardState())}`);
      await shot("before-reload");
      await page.reload();
      await page.waitForTimeout(15_000);
      break;
    }
  }
} catch (error) {
  note(`FAILED ${String(error).slice(0, 300)}`);
  await shot("error");
}
log.page = await page.evaluate(() => ({ card: window.__m.card, events: window.__m.events, programs: window.__m.programs, frames: window.__m.frames })).catch(() => null);
writeFileSync(join(out, `${name}.json`), JSON.stringify(log, null, 1));
await context.close();
await browser.close();
note("done");
