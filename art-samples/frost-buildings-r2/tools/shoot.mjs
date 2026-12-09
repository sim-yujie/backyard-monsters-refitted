// Real in-game shots of the frost Town Hall and Silo (helper frost-buildings-r2): yardtester (user 2503) in the own
// DB copy frost_buildings_r2_db, server 3391, vite 5391, Redis slot 12, through the REAL Wasteland attack route
// (Frozen Rift -> map -> attack = POST /bm/wasteland/attack/start). Adapted from wasteland-layouts' wl-shoot.mjs.
//   node tools/shoot.mjs <outdir> <job> [<job> ...]
// A job is "<look>:<what>[:<baseid>]": look modern|classic; what
//   home           yardtester's own yard (a normal player yard)
//   attack:<id>    Wasteland yard <id> as served, whole yard (Fit) and as it opens
//   kept:<id>      the same with HEALTH (env, JSON {buildingId: hp}) as earlier attacks' damage on it
// Every start response's buildings of type 14 and 6 (id, level) are logged to <outdir>/log.txt.
// Pictures are 1600x900 at deviceScaleFactor 2 (crop and look at 2x).
import { createRequire } from "node:module";
import { mkdirSync, writeFileSync } from "node:fs";
import { execSync } from "node:child_process";
const WT = "/home/yujiesim/Coding/backyard-monsters-refitted/worktrees/frost-buildings-r2";
const require = createRequire(`${WT}/web/package.json`);
const { chromium } = require("playwright");
const [out, ...jobs] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const log = [];
const prep = (open) =>
  execSync(`cd ${WT}/server && DB_NAME=frost_buildings_r2_db REDIS_URL=redis://localhost:6379/12 OPEN=${open} bun ../art-samples/frost-buildings-r2/tools/prep.ts`,
    { stdio: "pipe", env: { ...process.env } }).toString();
const browser = await chromium.launch({ args: ["--mute-audio"] });
try {
  for (const job of jobs) {
    const [look, what, baseid] = job.split(":");
    const name = `${look}-${what}${baseid ? "-" + baseid : ""}${process.env.TAG ? "-" + process.env.TAG : ""}`;
    if (baseid) prep(baseid);
    else prep("0");
    const context = await browser.newContext({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 2 });
    await context.addInitScript((look) => {
      try {
        if (look === "classic") localStorage.setItem("bymr.look", "classic");
        else localStorage.removeItem("bymr.look");
      } catch {}
    }, look);
    const page = await context.newPage();
    page.on("pageerror", (e) => log.push(`${name} pageerror ${String(e).slice(0, 200)}`));
    const starts = [];
    page.on("response", async (res) => {
      if (!res.url().includes("/wasteland/attack/start")) return;
      try { starts.push({ status: res.status(), body: await res.json() }); } catch {}
    });
    const wait = (ms) => page.waitForTimeout(ms);
    const shot = (n) => page.screenshot({ path: `${out}/${n}.png` });
    try {
      await page.goto("http://localhost:5391/?skin=auto");
      await page.getByRole("textbox", { name: "Email" }).fill("yardtester@test.com");
      await page.getByRole("textbox", { name: "Password" }).fill("Dev12345!");
      await page.getByRole("button", { name: "Play", exact: true }).click();
      await page.getByRole("button", { name: "Map", exact: true }).waitFor({ timeout: 90000 });
      await wait(4000);
      for (const n of ["Prepare defences", "Close", "OK"]) {
        const b = page.getByRole("button", { name: n, exact: true }).first();
        if (await b.isVisible().catch(() => false)) await b.click().catch(() => {});
      }
      await page.keyboard.press("Escape");
      await wait(800);
      if (what === "home") {
        await page.mouse.move(1599, 600);
        await wait(2500);
        await shot(name);
      } else {
        await page.evaluate(() => globalThis.__frozenRift?.open());
        await wait(2500);
        // The map: pick the yard's node, then its card's Attack (WastelandScreen.ts).
        const node = page.locator(`g.wl-yard[data-baseid="${baseid}"]`).first();
        await node.waitFor({ state: "attached", timeout: 20000 });
        await node.dispatchEvent("click");
        await wait(1200);
        if (process.env.MAPSHOT) await shot(`${name}-map`);
        // The Ice Throne, at the centre, has its card in an arm's view (the arm tree ends in the throne).
        if (!(await page.getByRole("button", { name: "Attack", exact: true }).first().isVisible().catch(() => false))) {
          await page.getByRole("button", { name: /^Arm I$/ }).first().click();
          await wait(1200);
          const row = page.getByRole("button", { name: /^Ice Throne/ }).first();
          if (!(await page.getByRole("button", { name: "Attack", exact: true }).first().isVisible().catch(() => false))) await row.click();
          await wait(800);
          if (process.env.MAPSHOT) await shot(`${name}-card`);
        }
        await page.getByRole("button", { name: "Attack", exact: true }).first().click();
        for (let i = 0; i < 60 && starts.length === 0; i += 1) await wait(250);
        const start = starts[0];
        if (!start || start.status !== 200) throw new Error(`start ${baseid} refused: ${JSON.stringify(start).slice(0, 300)}`);
        const keep = Object.entries(start.body.base?.buildingdata ?? {})
          .filter(([, b]) => b.t === 14 || b.t === 6)
          .map(([id, b]) => `${id}:t${b.t}:l${b.l}`);
        const health = start.body.base?.buildinghealthdata ?? {};
        log.push(`${name}: ${keep.join(" ")} health ${JSON.stringify(health).slice(0, 300)}`);
        await page.locator(".attack-strip__retreat").waitFor({ timeout: 60000 });
        await wait(4000);
        await page.mouse.move(1599, 600);
        await shot(name);
        await page.getByRole("button", { name: "Fit" }).click().catch(async () => { await page.getByText("Fit", { exact: true }).click(); });
        await wait(2500);
        await shot(`${name}-whole`);
      }
      log.push(`shot ${name}`);
    } catch (e) {
      log.push(`FAILED ${name} ${String(e).slice(0, 300)}`);
      await shot(`${name}-error`).catch(() => {});
    }
    await page.goto("about:blank").catch(() => {});
    await context.close();
  }
} finally {
  await browser.close();
}
writeFileSync(`${out}/log.txt`, log.join("\n") + "\n", { flag: "a" });
console.log(log.join("\n"));
