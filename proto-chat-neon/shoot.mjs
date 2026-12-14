// Shoots every neon direction at 5 sizes x 2 looks x states.
// Usage: node shoot.mjs <dir1> [dir2 ...]   (folder names under proto-chat-neon/neon/)
// Needs a static server serving proto-chat-neon/ (PORT, default 5811); BASE=neon-r2 for round 2.
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
const require = createRequire("/home/yujiesim/Coding/backyard-monsters-refitted/web/package.json");
const { chromium } = require("playwright");

const BASE = process.env.BASE || "neon";
const PORT = process.env.PORT || "5811";
const OUT = new URL(BASE === "neon" ? "./shots/" : `./shots-${BASE}/`, import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });
const SIZES = [
  ["phone", 390, 844],
  ["phone-side", 844, 390],
  ["ipad", 1024, 768],
  ["pc", 1366, 768],
  ["pc-big", 1920, 1080],
];
const dirs = process.argv.slice(2);
const browser = await chromium.launch({
  args: ["--mute-audio"],
  executablePath: "/home/yujiesim/.cache/ms-playwright/chromium_headless_shell-1254/chrome-headless-shell-linux64/chrome-headless-shell",
});
for (const dir of dirs) {
  for (const [label, w, h] of SIZES) {
    const mobile = w < 900;
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, hasTouch: mobile, isMobile: mobile });
    const page = await ctx.newPage();
    page.on("pageerror", (e) => console.log(`ERR ${dir} ${label}: ${e.message}`));
    const states = label.startsWith("phone") ? ["open", "collapsed", "full"] : ["open", "collapsed"];
    for (const look of ["modern", "classic"]) {
      for (const state of states) {
        await page.goto(`http://127.0.0.1:${PORT}/${BASE}/${dir}/index.html?look=${look}&state=${state}`);
        await page.waitForTimeout(700);
        await page.screenshot({ path: `${OUT}${dir}--${label}--${look}--${state}.png` });
      }
    }
    await ctx.close();
  }
  console.log(`shot ${dir}`);
}
await browser.close();
