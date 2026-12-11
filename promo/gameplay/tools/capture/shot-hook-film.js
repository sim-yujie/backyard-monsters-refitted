// Hook film: four waves of Pokeys + Octo-oozes flung at the walled Town Hall from four sides, camera on the TH.
const TH = [-65, -70];
const R = S.hookR ?? 300;
const W = S.hookWaves ?? [[0, R, 0], [0.3, 0, R], [0.6, R * 0.7, -R * 0.7], [0.9, -R * 0.7, R * 0.7]];
const fps = S.fps ?? 60, secs = S.secs ?? 8;
S.scene = "attack";
await S.ui("none");
await S.camY(TH[0] + (S.camOff?.[0] ?? 0), TH[1] + (S.camOff?.[1] ?? 0), S.zoom ?? 1.5);
await sleep(1500);
await page.evaluate(() => { globalThis.__effectsLog = []; });
const name = S.take ?? "hook";
const res = await S.film(name, Math.round(fps * secs), async (i) => {
  for (const [t, dx, dy, army] of W) if (i === Math.round(t * fps)) await page.evaluate(([a, m]) => globalThis.__attackBattle.fling(m, { at: a }), [{ x: TH[0] + dx, y: TH[1] + dy }, army ?? S.hookWave ?? { C1: 25, C2: 20 }]);
  if (S.zoomTo) await page.evaluate(([z]) => { const c = globalThis.__bymrCamera; const r = c.visibleWorldRect(); const cx = (r.left + r.right) / 2, cy = (r.top + r.bottom) / 2; c.zoom = z; c.centreOn({ x: cx, y: cy }); c.dirty = true; }, [S.zoom + (S.zoomTo - S.zoom) * (i / (fps * secs))]);
}, fps);
const log = await page.evaluate(() => globalThis.__effectsLog);
fs.writeFileSync(`${S.RAW}/frames/${name}.sfx.json`, JSON.stringify(log));
return res + " sfx " + log.length;
