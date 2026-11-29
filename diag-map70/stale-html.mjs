// How an old game page can start again after a release (bug report 72 follow-up: a 9.1 client
// signing in 3 h after 9.2 went live). Serves a page the way Vercel serves the game's index.html
// (`Cache-Control: public, max-age=0, must-revalidate` + ETag), "releases" a new version, and
// checks which version the browser shows after a reload, a back navigation (bfcache off, as for a
// page it cannot keep), and a fresh tab; then the same with `no-store`.
//
//   node diag-map70/stale-html.mjs
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(join(here, "../web/package.json"));
const { chromium } = require("playwright");

let version = 1;
let cacheControl = "public, max-age=0, must-revalidate";
const server = createServer((req, res) => {
  if (req.url === "/other") {
    res.writeHead(200, { "content-type": "text/html" });
    res.end("<title>other</title><p>another site</p>");
    return;
  }
  const etag = `"v${version}"`;
  if (req.headers["if-none-match"] === etag) {
    res.writeHead(304, { etag, "cache-control": cacheControl });
    res.end();
    return;
  }
  res.writeHead(200, { "content-type": "text/html", etag, "cache-control": cacheControl });
  res.end(`<title>game</title><script>window.version=${version}</script><p>v${version}</p>`);
});
await new Promise((resolve) => server.listen(5399, resolve));
const base = "http://localhost:5399";

const browser = await chromium.launch({
  args: ["--mute-audio", "--disable-features=BackForwardCache"],
  executablePath:
    "/home/yujiesim/.cache/ms-playwright/chromium_headless_shell-1254/chrome-headless-shell-linux64/chrome-headless-shell",
});

const run = async (header) => {
  cacheControl = header;
  version = 1;
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(`${base}/`);
  const first = await page.evaluate(() => window.version);
  version = 2; // the release
  await page.goto(`${base}/other`);
  await page.goBack();
  const back = await page.evaluate(() => window.version);
  await page.reload();
  const reload = await page.evaluate(() => window.version);
  version = 3; // another release
  const tab = await context.newPage();
  await tab.goto(`${base}/`);
  const fresh = await tab.evaluate(() => window.version);
  await context.close();
  return { header, first, backAfterRelease: back, reloadAfterRelease: reload, newTabAfterNextRelease: fresh };
};

console.log(JSON.stringify(await run("public, max-age=0, must-revalidate")));
console.log(JSON.stringify(await run("no-store")));
await browser.close();
server.close();
