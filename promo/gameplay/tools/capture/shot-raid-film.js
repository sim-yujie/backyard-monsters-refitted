// Wild monster raid ("Engage now" already pressed): world-space camera path S.rpath = [[t, wx, wy, zoom], ...].
const p = page, fps = 60;
const cam = S.rpath;
const camAt = (t) => { let a = cam[0], b = cam[cam.length - 1]; for (let k = 0; k < cam.length - 1; k++) if (t >= cam[k][0] && t <= cam[k + 1][0]) { a = cam[k]; b = cam[k + 1]; } const u = b[0] === a[0] ? 0 : Math.min(1, Math.max(0, (t - a[0]) / (b[0] - a[0]))); const e = u * u * (3 - 2 * u); return [a[1] + (b[1] - a[1]) * e, a[2] + (b[2] - a[2]) * e, a[3] + (b[3] - a[3]) * e]; };
await p.evaluate(() => { globalThis.__effectsLog = []; });
const r = await S.film(S.take, Math.round(fps * S.secs), async (i) => {
  const [x, y, z] = camAt(i / fps);
  await p.evaluate(([x, y, z]) => { const c = globalThis.__bymrCamera; c.zoom = z; c.centreOn({ x, y }); c.dirty = true; }, [x, y, z]);
}, fps);
const log = await p.evaluate(() => globalThis.__effectsLog);
fs.writeFileSync(`${S.RAW}/frames/${S.take}.sfx.json`, JSON.stringify(log));
return r + " " + (await S.encode(S.take, fps));
