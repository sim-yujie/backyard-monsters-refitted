/* global document, Image, innerWidth, innerHeight */
/**
 * Monster Dominion square publicity artwork only. Render the game's existing sprite files
 * at their own aspect ratios. No new buildings, character art or player data.
 * Run from web with node tools/dominion/art.mjs <output-directory>.
 */
import { chromium } from "playwright";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const output = process.argv[2];
if (!output) throw new Error("Pass an output directory");
const root = fileURLToPath(new URL("../../../", import.meta.url));
const assets = {
  // Same 4-column sheet as maproom/groundArt.ts, and the two markers in buildingAvatars.ts.
  terrain: "web/public/maproom/ground-painted@2x.webp",
  hall: "server/public/assets/buildings/townhall/top.new10@2x.webp",
  outpost: "server/public/assets/buildings/outpost/top.1.png",
  forest: "web/public/maproom/land/forest-icon@4x.webp",
  rocks: "web/public/maproom/land/rocks-icon@4x.webp",
  // The roster paints the owned Krampus with the G6 portrait (championLookId).
  krampus: "web/public/portraits/G6-L6.webp",
  krallen: "web/public/portraits/G5.webp",
  pokey: "server/public/assets/monsters/C1-150.png",
};
const src = Object.fromEntries(Object.entries(assets).map(([name, file]) => [
  name, `data:image/${file.split(".").pop()};base64,${readFileSync(resolve(root, file)).toString("base64")}`,
]));
const browser = await chromium.launch();
try {
  const size = { width: 1000, height: 1000 };
  const page = await browser.newPage({ viewport: size });
  await page.evaluate(async ({ src }) => {
    const canvas = document.createElement("canvas");
    const w = canvas.width = innerWidth;
    const h = canvas.height = innerHeight;
    const ctx = canvas.getContext("2d");
    document.body.style.margin = "0";
    document.body.append(canvas);
    const art = {};
    await Promise.all(Object.entries(src).map(async ([name, url]) => {
      const img = new Image();
      img.src = url;
      await img.decode();
      art[name] = img;
    }));
    ctx.fillStyle = "#19322a";
    ctx.fillRect(0, 0, w, h);
    ctx.translate(w / 2, 12);
    const sprite = (key, x, y, width) => {
      const img = art[key];
      const height = width * img.naturalHeight / img.naturalWidth;
      ctx.save();
      ctx.shadowColor = "rgba(10,17,18,.75)";
      ctx.shadowBlur = width * 0.04;
      ctx.shadowOffsetY = width * 0.045;
      ctx.drawImage(img, x - width / 2, y - height, width, height);
      ctx.restore();
    };
    // MR2 flat hexes at twice their world size. Paint the most distant cells first.
    const details = [];
    for (let row = -10; row <= 16; row++) {
      for (let col = -4; col <= 4; col++) {
        if ((row - col) % 2 !== 0) continue;
        const x = col * 225;
        const y = row * 75 + 516;
        const band = (col + 4) * 31 + (row + 10) * 13;
        const water = row < -6 || (col < -1 && row < -2) || (col > 1 && row > 3);
        const tile = water ? band % 3 : 5 + band % 5;
        const elevation = water ? 0 : 18 + (band % 3) * 6;
        ctx.drawImage(art.terrain, tile % 4 * 300, Math.floor(tile / 4) * 200, 300, 200,
          x - 150, y - 75 - elevation, 300, 200);
        if (!water && Math.abs(col) >= 1) {
          const post = (col === -1 && row === -3) || (col === 2 && row === -2) || (col === 1 && row === -5);
          if (post || band % 5 > 1) {
            const key = post ? "outpost" : band % 7 < 5 ? "forest" : "rocks";
            details.push([key, x, y + 31 - elevation, post ? 110 : 120]);
          }
        }
      }
    }
    for (const args of details) sprite(...args);
    const shade = ctx.createRadialGradient(0, 390, 90, 0, 450, 690);
    shade.addColorStop(0, "rgba(253,221,100,0.12)");
    shade.addColorStop(0.55, "rgba(9,27,25,0.32)");
    shade.addColorStop(1, "rgba(5,19,24,0.8)");
    ctx.fillStyle = shade;
    ctx.fillRect(-700, -100, 1400, 1700);
    sprite("hall", 0, 587, 404);
    sprite("krallen", -220, 827, 407);
    sprite("krampus", 210, 818, 464);
    sprite("pokey", -6, 908, 208);
  }, { src });
  await page.screenshot({ path: resolve(output, "key-art.png") });
} finally {
  await browser.close();
}
