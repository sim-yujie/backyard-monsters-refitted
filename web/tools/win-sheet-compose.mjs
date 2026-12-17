// The window sheet's contact sheets (owner, 17 Dec 2026): lays the pictures
// e2e/layout/winSheet.shots.ts took out on labelled pages, one set of pages
// per look and screen, and lists the windows it could not open.
//
//   node tools/win-sheet-compose.mjs [folder]
//
// folder (default e2e/layout/win-sheet) holds shots/<look>-<screen>/ with
// their manifest.json; the pages go to <folder>/sheets/<look>-<screen>-pNN.jpg,
// with <look>-<screen>.txt listing every picture and every window not opened.
// The pages are drawn by a test browser (Playwright's WebKit, else Chromium).
// Exits 1 only when there is not a single picture.

import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { chromium, webkit } from "@playwright/test";

/* global document, requestAnimationFrame -- in the test browser's page (tab.evaluate) */

const root = resolve(process.argv[2] ?? "e2e/layout/win-sheet");
const shotsDir = join(root, "shots");
const sheetsDir = join(root, "sheets");

// Big enough to judge (owner: no shot under ~400 px wide): a phone at its
// own size, five across; a PC at 0.6 (820 px), two across.
const LAYOUTS = {
  phone: { scale: 1, columns: 5, rows: 2 },
  pc: { scale: 0.6, columns: 2, rows: 4 },
};

const escape = (text) =>
  String(text).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

const lookName = (look) => (look === "classic" ? "Classic" : "Modern");

const pageHtml = ({ manifest, cells, page, pages, width, cell, missing }) => `<!DOCTYPE html>
<html><head><meta charset="utf-8"><style>
  * { box-sizing: border-box; }
  body { margin: 0; padding: 16px; background: #1d1f24; color: #eee; font: 15px/1.3 system-ui, sans-serif; width: ${width}px; }
  h1 { margin: 0 0 12px; font-size: 22px; }
  h1 small { font-weight: normal; color: #aab; font-size: 15px; }
  .grid { display: flex; flex-wrap: wrap; gap: 16px; align-items: flex-start; }
  .cell { background: #2b2e35; padding: 6px; border-radius: 6px; width: ${cell}px; overflow-wrap: anywhere; }
  .cell b { display: block; font-size: 15px; margin-bottom: 2px; }
  .cell span { display: block; color: #aab; font-size: 13px; margin-bottom: 6px; }
  .cell img { display: block; outline: 1px solid #444; }
  .missing { margin-top: 18px; background: #3a2a22; padding: 10px 14px; border-radius: 6px; }
  .missing li { margin: 3px 0; }
</style></head><body>
<h1>Window sheet: ${escape(lookName(manifest.look))}, ${escape(manifest.screen.size)}
  <small>page ${page} of ${pages} · ${escape(manifest.screen.label)}${manifest.commit ? ` · ${escape(manifest.commit.slice(0, 9))}` : ""} · ${escape(manifest.taken.slice(0, 16).replace("T", " "))} UTC</small></h1>
<div class="grid">${cells}</div>
${missing}
</body></html>`;

const launch = async () => {
  for (const engine of [webkit, chromium]) {
    try {
      return await engine.launch();
    } catch {
      // Not installed here: try the next.
    }
  }
  throw new Error("No Playwright browser installed (npx playwright install webkit).");
};

const combos = existsSync(shotsDir)
  ? readdirSync(shotsDir).filter((name) => existsSync(join(shotsDir, name, "manifest.json"))).sort()
  : [];
mkdirSync(sheetsDir, { recursive: true });

let pictures = 0;
const browser = await launch();
try {
  for (const combo of combos) {
    const folder = join(shotsDir, combo);
    const manifest = JSON.parse(readFileSync(join(folder, "manifest.json"), "utf8"));
    const shots = manifest.shots.filter((shot) => existsSync(join(folder, shot.file)));
    pictures += shots.length;
    const kind = manifest.screen.size.startsWith("Phone") ? "phone" : "pc";
    const { scale, columns, rows } = LAYOUTS[kind];
    const w = Math.round(manifest.screen.width * scale);
    const h = Math.round(manifest.screen.height * scale);
    const width = 32 + columns * (w + 12) + (columns - 1) * 16;
    const perPage = columns * rows;
    const pages = Math.max(1, Math.ceil(shots.length / perPage));
    const look = lookName(manifest.look);
    const missingHtml = manifest.missing.length
      ? `<div class="missing"><b>Not opened on this screen (${manifest.missing.length}):</b><ul>${manifest.missing
          .map((item) => `<li>${escape(item.label)}: ${escape(item.why)}</li>`)
          .join("")}</ul></div>`
      : "";
    const context = await browser.newContext({ viewport: { width, height: 800 }, deviceScaleFactor: 1 });
    const tab = await context.newPage();
    for (let page = 1; page <= pages; page += 1) {
      const slice = shots.slice((page - 1) * perPage, page * perPage);
      const cells = slice
        .map((shot) => {
          const data = readFileSync(join(folder, shot.file)).toString("base64");
          const number = shots.indexOf(shot) + 1;
          return `<div class="cell"><b>${number}. ${escape(shot.label)}${shot.tab ? `: ${escape(shot.tab)}` : ""}</b>
<span>${escape(manifest.screen.size)} · ${look} · ${escape(shot.file)}</span>
<img src="data:image/jpeg;base64,${data}" width="${w}" height="${h}"></div>`;
        })
        .join("");
      await tab.setContent(
        pageHtml({ manifest, cells, page, pages, width, cell: w + 12, missing: page === pages ? missingHtml : "" }),
        { waitUntil: "load" },
      );
      // Every picture decoded and painted before the page is photographed
      // (WebKit drew some big pages with blank cells, run 50028954640).
      await tab.evaluate(() => Promise.all([...document.images].map((image) => image.decode().catch(() => undefined))));
      await tab.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
      const file = join(sheetsDir, `${combo}-p${String(page).padStart(2, "0")}.jpg`);
      await tab.screenshot({ path: file, fullPage: true, type: "jpeg", quality: 85 });
      console.log(file);
    }
    await context.close();
    writeFileSync(
      join(sheetsDir, `${combo}.txt`),
      [
        `Window sheet: ${look}, ${manifest.screen.size} (${manifest.screen.label})`,
        `commit ${manifest.commit ?? "local"}, taken ${manifest.taken}`,
        `${shots.length} pictures on ${pages} pages, ${manifest.missing.length} not opened`,
        "",
        ...shots.map((shot, index) => `${index + 1}. ${shot.label}${shot.tab ? `: ${shot.tab}` : ""} (${shot.file})`),
        "",
        "Not opened:",
        ...(manifest.missing.length ? manifest.missing.map((item) => `- ${item.label}: ${item.why}`) : ["- none"]),
        "",
      ].join("\n"),
    );
  }
} finally {
  await browser.close();
}

console.log(`${pictures} pictures from ${combos.length} looks and screens (${combos.join(", ") || "none"})`);
if (pictures === 0) process.exit(1);
