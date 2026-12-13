// Patch 11.6 smoothness guard: in-game pictures (yardtester) on a local test server.
//
//   node web/perf/lag-guard-shots.mjs <gameUrl> <outDir> <job> [...args]
//
// Jobs:
//   storm <label> [w h]            the yard at High in a full Snowstorm, then the storm whitening from Clear
//                                  (Settings pick at t=0; shots at 15, 30, 45 and 70 s)
//   note <modern|classic> <w> <h>  the yard, the guard's next step taken (dev `__smoothStep`), the note shown
//   settings <modern|classic> <w> <h>  Settings > Look after the guard's steps (Weather and Quality lines)
import { createRequire } from "node:module";
import { mkdirSync, existsSync } from "node:fs";

const require = createRequire(new URL("../package.json", import.meta.url));
const { chromium } = require("playwright");

const [url, outDir, job, ...args] = process.argv.slice(2);
mkdirSync(outDir, { recursive: true });
const shell = "/home/yujiesim/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell";
const browser = await chromium.launch({
  args: ["--mute-audio", "--enable-unsafe-swiftshader", "--use-angle=swiftshader"],
  executablePath: existsSync(shell) ? shell : undefined,
});

const login = async (page) => {
  await page.getByRole("textbox", { name: "Email" }).fill("yardtester@test.com");
  await page.getByRole("textbox", { name: "Password" }).fill("Dev12345!");
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await page.getByRole("button", { name: "Map", exact: true }).waitFor({ timeout: 120000 });
  for (const name of ["Prepare defences", "Close", "Later", "Not now"]) {
    const b = page.getByRole("button", { name, exact: true }).first();
    if (await b.isVisible().catch(() => false)) await b.click().catch(() => {});
  }
};

const context = async (w, h, init) => {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, hasTouch: w < 900 });
  await ctx.addInitScript(init.fn, init.arg);
  return ctx;
};

try {
  if (job === "storm") {
    const [label, w = "1280", h = "720"] = args;
    const W = Number(w), H = Number(h);
    // A full storm on opening (the ground as the storm leaves it), at High.
    let ctx = await context(W, H, {
      fn: () => {
        localStorage.setItem("bymr.quality", "high");
        localStorage.setItem("bymr.yardWeather", "snowstorm");
        localStorage.setItem("bymr.yardLook", "a");
        localStorage.removeItem("bymr.look");
        localStorage.removeItem("bymr.smoothGuard");
      },
    });
    let page = await ctx.newPage();
    await page.goto(`${url}?smoothguard=0&yardtime=12:00`);
    await login(page);
    await page.waitForTimeout(12000);
    await page.screenshot({ path: `${outDir}/storm-full-${label}.png` });
    await ctx.close();
    // The storm whitening a Clear yard: picked at t=0 through the same call Settings makes.
    ctx = await context(W, H, {
      fn: () => {
        localStorage.setItem("bymr.quality", "high");
        localStorage.setItem("bymr.yardWeather", "clear");
        localStorage.setItem("bymr.yardLook", "a");
        localStorage.removeItem("bymr.look");
        localStorage.removeItem("bymr.smoothGuard");
      },
    });
    page = await ctx.newPage();
    await page.goto(`${url}?smoothguard=0&yardtime=12:00`);
    await login(page);
    await page.waitForTimeout(10000);
    await page.screenshot({ path: `${outDir}/storm-t00-${label}.png` });
    // The weather module, as Settings imports it (vite serves it by path).
    await page.evaluate(async () => {
      const weather = await import("/src/game/yard/ambient/weather.ts");
      // A pick shows at once, the ground white already; Auto's own change whitens it over a minute.
      // To film that, the pick is made and the ambient's cover set back to nothing in the same task
      // (dev hook `__yardAmbient`; a build without it, beta 11.5, gets the pick only).
      weather.setWeatherChoice("snowstorm");
      const ambient = window.__yardAmbient?.();
      if (ambient) {
        ambient.primeCover = false;
        ambient.cover = 0;
      }
      return Boolean(ambient);
    }).then((hooked) => console.log("ambient hook", hooked));
    const t0 = Date.now();
    for (const at of [15, 30, 40, 45, 52, 70]) {
      const wait = at * 1000 - (Date.now() - t0);
      if (wait > 0) await page.waitForTimeout(wait);
      await page.screenshot({ path: `${outDir}/storm-t${String(at).padStart(2, "0")}-${label}.png` });
    }
    await ctx.close();
  } else if (job === "stormcover") {
    // The storm's lying snow at set covers (0-1, the ambient's own measure), same spot, either build.
    const [label, w = "1280", h = "720"] = args;
    const W = Number(w), H = Number(h);
    const ctx = await context(W, H, {
      fn: () => {
        localStorage.setItem("bymr.quality", "high");
        localStorage.setItem("bymr.yardWeather", "clear");
        localStorage.setItem("bymr.yardLook", "a");
        localStorage.removeItem("bymr.look");
        localStorage.removeItem("bymr.smoothGuard");
      },
    });
    const page = await ctx.newPage();
    await page.goto(`${url}?smoothguard=0&yardtime=12:00`);
    await login(page);
    await page.waitForTimeout(8000);
    await page.evaluate(async () => {
      const weather = await import("/src/game/yard/ambient/weather.ts");
      weather.setWeatherChoice("snowstorm");
    });
    await page.waitForTimeout(6000);
    for (const cover of [0, 0.15, 0.3, 0.4, 0.5, 0.65, 0.85, 1]) {
      await page.evaluate((c) => {
        const ambient = window.__yardAmbient();
        ambient.primeCover = false;
        ambient.cover = c;
      }, cover);
      await page.waitForTimeout(400);
      await page.screenshot({ path: `${outDir}/cover-${String(Math.round(cover * 100)).padStart(3, "0")}-${label}.png` });
    }
    await ctx.close();
  } else if (job === "note" || job === "settings") {
    const [skin, w, h] = args;
    const W = Number(w), H = Number(h);
    const ctx = await context(W, H, {
      fn: (s) => {
        localStorage.setItem("bymr.quality", "high");
        localStorage.setItem("bymr.yardWeather", "snowstorm");
        localStorage.setItem("bymr.yardLook", "a");
        localStorage.removeItem("bymr.smoothGuard");
        if (s === "classic") localStorage.setItem("bymr.look", "classic");
        else localStorage.removeItem("bymr.look");
      },
      arg: skin,
    });
    const page = await ctx.newPage();
    await page.goto(`${url}?smoothguard=0&yardtime=12:00`);
    await login(page);
    await page.waitForTimeout(8000);
    const took = await page.evaluate(() => window.__smoothStep?.());
    await page.waitForTimeout(1500);
    const tag = `${skin}-${W}x${H}`;
    if (job === "note") {
      await page.screenshot({ path: `${outDir}/note-${tag}.png` });
      const box = await page.locator(".notice", { hasText: "Graphics lowered" }).boundingBox();
      console.log("note", tag, "took", took, "box", JSON.stringify(box));
      if (box) {
        const pad = 24;
        const clip = {
          x: Math.max(0, box.x - pad),
          y: Math.max(0, box.y - pad),
          width: Math.min(W - Math.max(0, box.x - pad), box.width + pad * 2),
          height: Math.min(H - Math.max(0, box.y - pad), box.height + pad * 2),
        };
        await page.screenshot({ path: `${outDir}/note-${tag}-crop.png`, clip, scale: "device" });
      }
    } else {
      await page.evaluate(() => window.__smoothStep?.());
      await page.waitForTimeout(500);
      // Settings, Look tab.
      await page.getByRole("button", { name: /account|settings|menu/i }).first().click().catch(() => {});
      console.log("settings: open by hand in this job is not wired; see note job");
    }
    await ctx.close();
  }
} finally {
  await browser.close();
}
