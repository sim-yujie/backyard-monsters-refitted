// Climax: a Baiter test already started (fresh.js). Optional real dock moment (UI on: a row's Fill, tap ground),
// then waves flung by the dev hook, camera on a path or following a monster. Frames at 60 fps.
const p = page, fps = S.fpsF ?? 60;
const n = Math.round(fps * (S.secs ?? 14));
const W = S.clWaves ?? [];
const cam = S.clCam; // [[t, X, Y, zoom], ...] keyframes in yard units, smoothstep between
const camAt = (t) => { let a = cam[0], b = cam[cam.length - 1]; for (let k = 0; k < cam.length - 1; k++) if (t >= cam[k][0] && t <= cam[k + 1][0]) { a = cam[k]; b = cam[k + 1]; } const u = b[0] === a[0] ? 0 : Math.min(1, Math.max(0, (t - a[0]) / (b[0] - a[0]))); const e = u * u * (3 - 2 * u); return [a[1] + (b[1] - a[1]) * e, a[2] + (b[2] - a[2]) * e, a[3] + (b[3] - a[3]) * e]; };
await S.ui(S.dock ? "" : "none");
const [x0, y0, z0] = camAt(0); await S.camY(x0, y0, z0); await sleep(2000);
await p.evaluate(() => { globalThis.__effectsLog = []; globalThis.__trailerBattle = globalThis.__attackBattle && globalThis.__attackBattle.layer; });
const r = await S.film(S.take, n, async (i) => {
  const t = i / fps;
  if (S.dock) {
    if (i === Math.round(S.dock.fillAt * fps)) await p.locator("button.attack-army__fill").nth(S.dock.row).click({ timeout: 2000 }).catch((e) => S.lastErr = String(e));
    if (i === Math.round(S.dock.tapAt * fps)) {
      let xy = S.dock.tap;
      if (S.dock.tapY) xy = await p.evaluate(([x, y]) => { const s = globalThis.__bymrCamera.worldToScreen({ x, y }); return [s.x, s.y]; }, S.yw(...S.dock.tapY));
      S.tapXY = xy; await p.mouse.click(xy[0], xy[1]);
    }
    if (i === Math.round(S.dock.hideAt * fps)) await S.ui("none");
  }
  for (const [tw, X, Y, army, champ] of W) if (i === Math.round(tw * fps)) await p.evaluate(([a, m, c]) => globalThis.__attackBattle.fling(m, c ? { at: a, champion: c } : { at: a }), [{ x: X, y: Y }, army, champ ?? null]).catch((e) => S.lastErr = String(e));
  if (S.followOn && t >= S.followOn) { await p.evaluate(() => globalThis.__follow && globalThis.__follow()); }
  else { const [x, y, z] = camAt(t); await p.evaluate(([x, y, z]) => { const c = globalThis.__bymrCamera; c.zoom = z; c.centreOn({ x, y }); c.dirty = true; }, S.yw(x, y).concat([z])); }
}, fps);
const log = await p.evaluate(() => globalThis.__effectsLog);
fs.writeFileSync(`${S.RAW}/frames/${S.take}.sfx.json`, JSON.stringify(log));
return r + " tap " + JSON.stringify(S.tapXY ?? null) + " sfx " + log.length + " err " + (S.lastErr ?? "-") + " " + (await S.encode(S.take, fps));
