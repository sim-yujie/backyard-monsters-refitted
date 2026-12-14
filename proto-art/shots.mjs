// Notice Board prototype pictures: node shots.mjs [looks=abc] [only=<context names comma>]
// One muted headless browser; logs in as yardtester per context; pictures in ../proto-shots/raw.
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
const WT = "/home/yujiesim/Coding/backyard-monsters-refitted/worktrees/notice-board";
const require = createRequire(`${WT}/web/package.json`);
const { chromium } = require("playwright");

const looks = (process.argv[2] ?? "abc").split("");
const only = process.argv[3]?.split(",") ?? null;
const OUT = `${WT}/proto-shots/raw`;
mkdirSync(OUT, { recursive: true });
const URL = "http://localhost:5781/?skin=auto&nb=a";

const CONTEXTS = [
  { name: "desk", w: 1366, h: 768, classic: false, dsf: 2 },
  { name: "deskc", w: 1366, h: 768, classic: true, dsf: 1 },
  { name: "phone", w: 390, h: 844, classic: false, dsf: 2, mobile: true },
  { name: "phonec", w: 390, h: 844, classic: true, dsf: 1, mobile: true },
  { name: "side", w: 844, h: 390, classic: false, dsf: 1, mobile: true },
];

const browser = await chromium.launch({
  args: ["--mute-audio"],
  executablePath: "/home/yujiesim/.cache/ms-playwright/chromium_headless_shell-1254/chrome-headless-shell-linux64/chrome-headless-shell",
});

const shot = async (page, name) => {
  await page.waitForTimeout(700);
  await page.screenshot({ path: `${OUT}/${name}.png` });
  console.log("shot", name);
};

const open = async (page, look, tab, newPlayer = false) => {
  await page.evaluate(([l, t, n]) => window.__nb.open(l, t, n), [look, tab, newPlayer]);
  await page.waitForTimeout(900);
  // wait for the pictures inside the board
  await page.evaluate(() =>
    Promise.all([...document.querySelectorAll(".nb img")].map((i) => (i.complete ? null : new Promise((r) => { i.onload = i.onerror = r; setTimeout(r, 4000); })))),
  );
};

for (const c of CONTEXTS) {
  if (only && !only.includes(c.name)) continue;
  const context = await browser.newContext({
    viewport: { width: c.w, height: c.h },
    deviceScaleFactor: c.dsf,
    hasTouch: !!c.mobile,
    isMobile: !!c.mobile,
  });
  await context.addInitScript((classic) => {
    try {
      if (classic) localStorage.setItem("bymr.look", "classic");
      else localStorage.removeItem("bymr.look");
    } catch {}
  }, c.classic);
  const page = await context.newPage();
  try {
    await page.goto(URL);
    await page.getByRole("textbox", { name: "Email" }).fill("yardtester@test.com");
    await page.getByRole("textbox", { name: "Password" }).fill("Dev12345!");
    await page.getByRole("button", { name: "Play", exact: true }).click();
    await page.getByRole("button", { name: "Map", exact: true }).waitFor({ timeout: 90000 });
    await page.waitForTimeout(6000);
    await page.waitForFunction(() => !!window.__nb, null, { timeout: 30000 });
    if (c.name === "desk" || c.name === "phone") await shot(page, `button-${c.name}`);
    for (const look of looks) {
      const p = `${look}-${c.name}`;
      if (c.name === "desk") {
        await open(page, look, "today");
        await shot(page, `${p}-today`);
        await page.locator(".nb__slot--claim .nb-poster").screenshot({ path: `${OUT}/${p}-crop-claim.png` });
        await open(page, look, "events");
        await shot(page, `${p}-events`);
        await page.locator(".nb__slot--bruk .nb-poster").screenshot({ path: `${OUT}/${p}-crop-bruk.png` });
        await open(page, look, "news");
        await shot(page, `${p}-news`);
        await open(page, look, "today", true);
        await shot(page, `${p}-today-new`);
      } else if (c.name === "deskc") {
        await open(page, look, "today");
        await shot(page, `${p}-today`);
        await open(page, look, "events");
        await shot(page, `${p}-events`);
      } else if (c.name === "phone" || c.name === "phonec") {
        await open(page, look, "today");
        await shot(page, `${p}-today`);
        if (c.name === "phone") {
          await page.evaluate(() => window.__nb.midSwipe(0.55));
          await shot(page, `${p}-today-swipe`);
          await open(page, look, "events");
          await shot(page, `${p}-events`);
          await open(page, look, "today", true);
          await page.evaluate(() => window.__nb.midSwipe(2));
          await shot(page, `${p}-today-new-starter`);
        }
      } else if (c.name === "side") {
        await open(page, look, "events");
        await shot(page, `${p}-events`);
        await open(page, look, "today");
        await shot(page, `${p}-today`);
      }
      await page.evaluate(() => window.__nb.close());
    }
  } catch (e) {
    await page.screenshot({ path: `${OUT}/error-${c.name}.png` }).catch(() => {});
    console.error("FAILED", c.name, String(e).slice(0, 400));
  }
  await page.goto("about:blank").catch(() => {});
  await context.close();
}
await browser.close();
console.log("done");
