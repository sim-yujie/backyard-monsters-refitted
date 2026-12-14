// Patch 11.6 smoothness guard: in-game pictures (yardtester) on a local test server.
//
//   node web/perf/lag-guard-shots.mjs <gameUrl> <outDir> <job> [...args]
//
// Jobs:
//   storm <label> [w h]            the yard at High in a full Snowstorm, then the storm whitening from Clear
//                                  (Settings pick at t=0; shots at 15, 30, 45 and 70 s)
//   stormcover <label>             the storm's lying snow at set covers, same spot (dev `__yardAmbient`)
//   mapnote <modern|classic> <WxH>...  Map Room 2 on Medium, its two steps taken: the note, the map after
//   note <modern|classic> <WxH>... the yard, the guard's next step taken (dev `__smoothStep`), the note
//                                  shown; then its second step and Settings > Look (Weather, Quality)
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

/** A tight shot round `box`, at the page's size (enlarged 2x afterwards for the report). */
const crop = async (page, box, path, W, H, pad = 24) => {
  const x = Math.max(0, box.x - pad);
  const y = Math.max(0, box.y - pad);
  const clip = { x, y, width: Math.min(W - x, box.width + pad * 2), height: Math.min(H - y, box.height + pad * 2) };
  await page.screenshot({ path, clip });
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
  } else if (job === "mapnote") {
    // Map Room 2 on Medium, its next step taken (dev `__smoothStep`): the note, then the map after.
    const [skin, ...sizes] = args;
    for (const size of sizes) {
      const [W, H] = size.split("x").map(Number);
      const ctx = await context(W, H, {
        fn: (s) => {
          localStorage.setItem("bymr.quality", "medium");
          localStorage.setItem("bymr.yardWeather", "clear");
          localStorage.removeItem("bymr.smoothGuard");
          if (s === "classic") localStorage.setItem("bymr.look", "classic");
          else localStorage.removeItem("bymr.look");
        },
        arg: skin,
      });
      const page = await ctx.newPage();
      const tag = `${skin}-${W}x${H}`;
      try {
        await page.goto(`${url}?smoothguard=0`);
        await login(page);
        await page.waitForTimeout(3000);
        await page.getByRole("button", { name: "Map", exact: true }).click();
        await page.waitForTimeout(5000);
        for (let i = 0; i < 120 && (await page.locator(".mr2-prepare--shown").count()) > 0; i++) await page.waitForTimeout(1000);
        await page.waitForTimeout(4000);
        await page.screenshot({ path: `${outDir}/map-before-${tag}.png` });
        for (const step of [1, 2]) {
          const took = await page.evaluate(() => window.__smoothStep?.());
          await page.waitForTimeout(step === 1 ? 6000 : 3000);
          const marks = await page.evaluate(() => localStorage.getItem("bymr.smoothGuard"));
          console.log("map", tag, "step", step, took, marks);
          await page.screenshot({ path: `${outDir}/map-step${step}-${tag}.png` });
          const box = await page.locator(".notice", { hasText: "Graphics lowered" }).boundingBox();
          if (box) await crop(page, box, `${outDir}/map-note-${tag}-crop.png`, W, H);
        }
      } catch (error) {
        console.log("map", tag, "failed", String(error).slice(0, 200));
        await page.screenshot({ path: `${outDir}/map-${tag}-error.png` }).catch(() => {});
      }
      await ctx.close();
    }
  } else if (job === "note") {
    // For each look and screen: the guard's next step taken (dev `__smoothStep`, as a slow yard
    // would), the note shown; then the second step and Settings > Look with its lines.
    const [skin, ...sizes] = args;
    for (const size of sizes) {
      const [W, H] = size.split("x").map(Number);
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
      const tag = `${skin}-${W}x${H}`;
      try {
        await page.goto(`${url}?smoothguard=0&yardtime=12:00`);
        await login(page);
        await page.waitForTimeout(8000);
        const took = await page.evaluate(() => window.__smoothStep?.());
        await page.waitForTimeout(1500);
        await page.screenshot({ path: `${outDir}/note-${tag}.png` });
        const note = page.locator(".notice", { hasText: "Graphics lowered" });
        const box = await note.boundingBox();
        const marks = await page.evaluate(() => localStorage.getItem("bymr.smoothGuard"));
        console.log("note", tag, "took", took, "marks", marks, "box", JSON.stringify(box));
        if (box) await crop(page, box, `${outDir}/note-${tag}-crop.png`, W, H);
        // The second step, then Settings > Look.
        await page.evaluate(() => window.__smoothStep?.());
        await note.locator("button[aria-label='Dismiss']").click().catch(() => {});
        await page.locator(".account-menu__button").first().click();
        await page.getByRole("menuitem", { name: /^Settings$/i }).click();
        await page.locator("#account-settings-tab-look").click();
        for (const id of ["#settings-weather", "#settings-quality"]) {
          const row = page.locator(id);
          if (!(await row.count())) continue;
          await row.scrollIntoViewIfNeeded();
          await page.waitForTimeout(300);
          const hint = page.locator(`${id}-hint`);
          const a = await row.boundingBox();
          const b = await hint.boundingBox();
          if (a && b) {
            const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
            const area = { x, y, width: Math.max(a.x + a.width, b.x + b.width) - x, height: Math.max(a.y + a.height, b.y + b.height) - y };
            await crop(page, area, `${outDir}/settings-${id.slice(10)}-${tag}-crop.png`, W, H, 12);
            await page.screenshot({ path: `${outDir}/settings-${id.slice(10)}-${tag}.png` });
          }
        }
      } catch (error) {
        console.log("note", tag, "failed", String(error).slice(0, 200));
        await page.screenshot({ path: `${outDir}/note-${tag}-error.png` }).catch(() => {});
      }
      await ctx.close();
    }
  }
} finally {
  await browser.close();
}
