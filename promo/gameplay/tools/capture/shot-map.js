// Map Room 2 camera move (UI hidden): S.mpath = [[t, worldX, worldY, zoom], ...] keyframes (map world pixels; smoothstep),
// S.take, S.secs. Pre-warms the path in real time first so every zone is loaded before the frames are taken.
const p = page, fps = 60;
await page.clock.resume().catch(() => {});
await p.keyboard.press("Escape").catch(() => {});
await S.ui("none"); await sleep(1500);
const cam = S.mpath;
const camAt = (t) => { let a = cam[0], b = cam[cam.length - 1]; for (let k = 0; k < cam.length - 1; k++) if (t >= cam[k][0] && t <= cam[k + 1][0]) { a = cam[k]; b = cam[k + 1]; } const u = b[0] === a[0] ? 0 : Math.min(1, Math.max(0, (t - a[0]) / (b[0] - a[0]))); const e = u * u * (3 - 2 * u); return [a[1] + (b[1] - a[1]) * e, a[2] + (b[2] - a[2]) * e, a[3] + (b[3] - a[3]) * e]; };
const put = (x, y, z) => p.evaluate(([x, y, z]) => { const c = globalThis.__bymrCamera; c.zoom = z; c.centreOn({ x, y }); c.dirty = true; }, [x, y, z]);
for (let k = 0; k <= 12; k++) { const [x, y, z] = camAt((k / 12) * S.secs); await put(x, y, z); await sleep(1800); }
const [x0, y0, z0] = camAt(0); await put(x0, y0, z0); await sleep(4000);
await p.evaluate(() => { globalThis.__effectsLog = []; });
const r = await S.film(S.take, Math.round(fps * S.secs), async (i) => { const [x, y, z] = camAt(i / fps); await put(x, y, z); }, fps);
const log = await p.evaluate(() => globalThis.__effectsLog);
fs.writeFileSync(`${S.RAW}/frames/${S.take}.sfx.json`, JSON.stringify(log));
return r + " " + (await S.encode(S.take, fps));
