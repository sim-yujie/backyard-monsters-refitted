// Shared in-driver helpers: S.login(url), S.hideUi(on), S.cam(x,y,zoom), S.film(name, frames, each), S.encode(name)
// S.follow needs a local, never-committed hook while filming: in AttackBattleLayer's constructor,
//   if (import.meta.env.DEV) (globalThis as Record<string, unknown>).__trailerBattle = this;
const RAW = "/home/yujiesim/Coding/backyard-monsters-refitted/worktrees/trailer-gameplay/promo/gameplay/raw";
S.RAW = RAW;
S.login = async (query = "", email = "yardtester@test.com") => {
  const page = S.page;
  await page.clock.install();
  await page.goto(`http://localhost:5391/?quality=high${query}`);
  await page.getByRole("textbox", { name: "Email" }).fill(email);
  await page.getByRole("textbox", { name: "Password" }).fill("Dev12345!");
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await page.getByRole("button", { name: "Map", exact: true }).waitFor({ timeout: 90000 });
  await page.addStyleTag({ content: ".hide-ui .overlay, .hide-ui .perf-overlay { display: none !important; } .hide-chat .chat-box { display:none !important; }" });
  await sleep(5000);
  return "in";
};
S.hideUi = async (on = true) => S.page.evaluate((on) => document.body.classList.toggle("hide-ui", on), on);
S.cam = async (x, y, z) => S.page.evaluate(([x, y, z]) => {
  const c = globalThis.__bymrCamera; if (!c) return "no cam";
  if (z) c.zoom = z;
  c.centreOn({ x, y }); c.dirty = true;
  const r = c.visibleWorldRect();
  return { zoom: c.zoom, min: c.minZoom, max: c.maxZoom, centre: [(r.left + r.right) / 2, (r.top + r.bottom) / 2] };
}, [x, y, z]);
S.camState = async () => S.page.evaluate(() => { const c = globalThis.__bymrCamera; const r = c.visibleWorldRect(); return { zoom: c.zoom, min: c.minZoom, max: c.maxZoom, centre: [(r.left + r.right) / 2, (r.top + r.bottom) / 2] }; });
S.still = async (name, scale = "css") => { await S.page.screenshot({ path: `${RAW}/look/${name}.jpg`, quality: 80, scale }); return `${RAW}/look/${name}.jpg`; };
/** Pause the page clock and film n frames at 30 fps (frame-stepped), then let time run again. */
S.film = async (name, n, each, fps = 30) => {
  const page = S.page;
  const now = await page.evaluate(() => Date.now());
  await page.clock.pauseAt(now + 50);
  rec.start(`${RAW}/frames/${name}`);
  const t0 = Date.now();
  const perf0 = await page.evaluate(() => performance.now());
  fs.writeFileSync(`${RAW}/frames/${name}.meta.json`, JSON.stringify({ fps, perf0, n }));
  await rec.steps(n, fps, each);
  await page.clock.resume();
  return `${name}: ${n} frames in ${((Date.now() - t0) / 1000).toFixed(1)} s`;
};
S.s2w = async (x, y) => S.page.evaluate(([x, y]) => globalThis.__bymrCamera.screenToWorld({ x, y }), [x, y]);
S.toAgent = async () => {
  const p = S.page;
  await p.getByRole("button", { name: "Map", exact: true }).click(); await sleep(7000);
  await p.mouse.click(1180, 478); await sleep(2500);
  await p.locator("button.mr2-cell__primary").click(); await sleep(4000);
  await p.getByRole("button", { name: "Attack", exact: true }).last().click(); await sleep(3000);
  await p.getByRole("button", { name: "Attack anyway" }).click(); await sleep(8000);
  return "attacking";
};
S.champ = async (i, x, y) => { const p = S.page; await p.locator("input[type=checkbox]").nth(i).check(); await sleep(200); await p.mouse.click(x, y); await sleep(100); };
/** Where a creep is (world), by monster id (e.g. "G4"), or null. */
S.creeps = async () => S.page.evaluate(() => {
  const b = globalThis.__trailerBattle, c = globalThis.__bymrCamera; if (!b || !c) return [];
  return [...b.views.values()].map((v) => { const g = v.body.getGlobalPosition(); const w = c.screenToWorld({ x: g.x, y: g.y }); return { id: v.id, m: v.monsterId, x: Math.round(w.x), y: Math.round(w.y), vis: v.body.visible && v.body.worldVisible }; });
});
/** Install an in-page follower: each call to __follow() eases the camera toward the creep (by monster id) plus an offset. */
S.follow = async (monsterId, zoom, ease = 0.08, off = [0, 0]) => S.page.evaluate(([m, zoom, ease, off]) => {
  globalThis.__followCfg = { m, zoom, ease, off };
  globalThis.__follow = () => {
    const b = globalThis.__trailerBattle, c = globalThis.__bymrCamera, cfg = globalThis.__followCfg; if (!b || !c || !cfg) return null;
    const v = [...b.views.values()].find((v) => String(v.monsterId).startsWith(cfg.m) && v.body.visible !== false && v.body.parent);
    const r = c.visibleWorldRect(); const cx = (r.left + r.right) / 2, cy = (r.top + r.bottom) / 2;
    if (cfg.zoom) c.zoom = c.zoom + (cfg.zoom - c.zoom) * cfg.ease;
    if (!v) { c.centreOn({ x: cx, y: cy }); c.dirty = true; return null; }
    const w = { x: v.body.x, y: v.body.y };
    const tx = w.x + cfg.off[0], ty = w.y + cfg.off[1];
    c.centreOn({ x: cx + (tx - cx) * cfg.ease, y: cy + (ty - cy) * cfg.ease }); c.dirty = true;
    return [Math.round(tx), Math.round(ty)];
  };
  return "follow on";
}, [monsterId, zoom, ease, off]);
S.filmFollow = async (name, n) => S.film(name, n, async () => { await S.page.evaluate(() => globalThis.__follow && globalThis.__follow()); });
/** Film n frames while the camera eases from a=[x,y,z] to b=[x,y,z] (smoothstep). */
S.filmPath = async (name, n, a, b) => S.film(name, n, async (i) => {
  const t = n <= 1 ? 0 : i / (n - 1); const e = t * t * (3 - 2 * t);
  await S.page.evaluate(([x, y, z]) => { const c = globalThis.__bymrCamera; c.zoom = z; c.centreOn({ x, y }); c.dirty = true; },
    [a[0] + (b[0] - a[0]) * e, a[1] + (b[1] - a[1]) * e, a[2] + (b[2] - a[2]) * e]);
});
/** Encode a frame folder to a high-quality MP4 in raw/clips/. */
S.encode = async (name, fps = 30) => { const { execSync } = await import("node:child_process"); fs.mkdirSync(`${RAW}/clips`, { recursive: true }); execSync(`ffmpeg -v error -y -framerate ${fps} -i ${RAW}/frames/${name}/f%05d.jpeg -c:v libx264 -preset slow -crf 14 -pix_fmt yuv420p -movflags +faststart ${RAW}/clips/${name}.mp4`); for (const ext of ['meta', 'sfx']) if (fs.existsSync(`${RAW}/frames/${name}.${ext}.json`)) fs.copyFileSync(`${RAW}/frames/${name}.${ext}.json`, `${RAW}/clips/${name}.${ext}.json`); fs.rmSync(`${RAW}/frames/${name}`, { recursive: true, force: true }); return `${RAW}/clips/${name}.mp4`; };
return "lib loaded";
