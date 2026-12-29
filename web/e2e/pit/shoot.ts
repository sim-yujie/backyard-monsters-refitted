import { readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
import { createServer } from "vite";
import { launchOnGpu } from "../support/gpuLaunch.ts";

/**
 * Pictures of pit floors, drawn by the game: `<yard>.jpg` beside each yard
 * file. Needs the pictures' server (`VITE_PROXY_TARGET`, by default the one on 3001).
 *
 *   cd web && node e2e/pit/shoot.ts <yard.json ...> [--width 1800]
 */
const args = process.argv.slice(2);
const at = args.indexOf("--width");
const width = at >= 0 ? Number(args.splice(at, 2)[1]) : 1800;
const web = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const server = await createServer({ root: web, server: { port: 5390, strictPort: false, hmr: false, watch: null }, logLevel: "error" });
await server.listen();
const { browser } = await launchOnGpu(chromium, { args: ["--mute-audio"] });
try {
  const page = await browser.newPage();
  page.on("pageerror", (error) => console.error("page:", error.message));
  await page.goto(`${server.resolvedUrls!.local[0]}e2e/pit/picture.html`);
  await page.waitForFunction(() => "pitPicture" in window, undefined, { timeout: 60_000 });
  for (const file of args) {
    const { buildings } = JSON.parse(readFileSync(file, "utf8")) as { buildings: number[][] };
    const url = await page.evaluate(([rows, wide]) => (window as unknown as { pitPicture: (r: unknown, w: unknown) => Promise<string> }).pitPicture(rows, wide), [buildings, width] as const);
    const out = join(dirname(file), `${basename(file, ".json")}.jpg`);
    writeFileSync(out, Buffer.from(url.split(",")[1]!, "base64"));
    console.log(out);
  }
} finally {
  await browser.close();
  await server.close();
}
process.exit(0);
