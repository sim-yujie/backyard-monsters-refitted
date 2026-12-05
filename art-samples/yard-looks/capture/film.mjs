// Films the yard look takes on yardtester's main yard (Modern look), one clip per take x state.
//   node film.mjs <outdir> <w> <h> <takes a,b,c,d> <states noon,dusk,rain,night,snow> [seconds] [perf]
// Each clip: its own page in one logged-in context, recorded; the clip is cut to the
// <seconds> after the yard has settled (ffmpeg), and a still is saved mid-clip.
// With "perf" as the last argument it records nothing and prints the frame-time readout instead.
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
const require = createRequire("/home/yujiesim/Coding/backyard-monsters-refitted/worktrees/yard-looks/web/package.json");
const { chromium } = require("playwright");

const [dir, w, h, takesArg, statesArg, secArg = "8", mode = ""] = process.argv.slice(2);
const W = Number(w), H = Number(h), SECONDS = Number(secArg);
const perf = mode === "perf";
const STATES = {
  noon: "yardtime=12:00&yardweather=clear",
  dusk: "yardtime=18:40&yardweather=cloudy",
  rain: "yardtime=22:00&yardweather=rain",
  night: "yardtime=22:00&yardweather=clear",
  snow: "yardtime=14:00&yardweather=snow",
  dayrain: "yardtime=13:00&yardweather=rain",
  off: "yardambient=off&yardtime=12:00",
};
mkdirSync(`${dir}/raw`, { recursive: true });
const browser = await chromium.launch({
  args: ["--mute-audio"],
  executablePath: "/home/yujiesim/.cache/ms-playwright/chromium_headless_shell-1254/chrome-headless-shell-linux64/chrome-headless-shell",
});
const mobile = W < 900;
const context = await browser.newContext({
  viewport: { width: W, height: H },
  deviceScaleFactor: 1,
  hasTouch: mobile,
  ...(perf ? {} : { recordVideo: { dir: `${dir}/raw`, size: { width: W, height: H } } }),
});
// Quality: High on the desktop (headless draws in software, which would pick Low), Medium on a phone
// (a phone's default), or QUALITY=low|medium|high.
const level = process.env.QUALITY || (mobile ? "medium" : "high");
await context.addInitScript((q) => {
  try {
    localStorage.removeItem("bymr.look");
    localStorage.setItem("bymr.quality", q);
  } catch {}
}, level);

const open = async (query) => {
  const page = await context.newPage();
  const t0 = Date.now();
  await page.goto(`http://localhost:5361/?skin=auto&${query}`);
  const email = page.getByRole("textbox", { name: "Email" });
  const map = page.getByRole("button", { name: "Map", exact: true });
  await Promise.race([email.waitFor({ timeout: 90000 }), map.waitFor({ timeout: 90000 })]);
  if (await email.isVisible().catch(() => false)) {
    await email.fill("yardtester@test.com");
    await page.getByRole("textbox", { name: "Password" }).fill("Dev12345!");
    await page.getByRole("button", { name: "Play", exact: true }).click();
    await map.waitFor({ timeout: 90000 });
  }
  // World chat lines from the test database float over the yard: hide them for the clips.
  await page.addStyleTag({ content: ".chat-line{visibility:hidden!important}" }).catch(() => {});
  return { page, t0 };
};

const results = [];
for (const take of takesArg.split(",")) {
  for (const state of statesArg.split(",")) {
    const name = `${take}-${state}${mobile ? "-phone" : ""}`;
    const query = `yardlook=${take}&${STATES[state]}${perf ? "&perf" : ""}`;
    try {
      const { page, t0 } = await open(query);
      await page.waitForTimeout(7000); // the yard, its art and the ambient layer settle
      if (perf) {
        await page.waitForTimeout(3000);
        const text = await page.locator(".perf-overlay").innerText().catch(() => "none");
        results.push({ name, perf: text.replace(/\n/g, " | ") });
        console.log(name, text.replace(/\n/g, " | "));
        await page.close();
        continue;
      }
      const start = (Date.now() - t0) / 1000;
      await page.waitForTimeout((SECONDS * 1000) / 2);
      await page.screenshot({ path: `${dir}/${name}.png` });
      await page.waitForTimeout((SECONDS * 1000) / 2 + 400);
      const video = page.video();
      await page.close();
      const raw = await video.path();
      execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-ss", String(start + 0.6), "-i", raw, "-t", String(SECONDS),
        "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "20", "-preset", "veryfast", `${dir}/${name}.mp4`]);
      rmSync(raw, { force: true });
      results.push({ name, start });
      console.log("ok", name);
    } catch (e) {
      console.error("FAILED", name, String(e).slice(0, 300));
    }
  }
}
await context.close();
await browser.close();
writeFileSync(`${dir}/${perf ? "perf" : "film"}-${mobile ? "phone" : "desk"}-${Date.now()}.json`, JSON.stringify(results, null, 1));
