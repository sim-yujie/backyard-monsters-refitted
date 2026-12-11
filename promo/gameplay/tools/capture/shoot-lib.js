// Extra helpers for board D stills (loaded after lib.js).
S.snap = async (name) => { const p = `${S.RAW}/look/${name}.png`; await S.page.screenshot({ path: p, scale: "css" }); return p; };
S.setLook = async (look, weather = "sunny") => {
  await S.page.goto("http://localhost:5391/");
  await S.page.evaluate(([look, weather]) => {
    if (look === "classic") localStorage.setItem("bymr.look", "classic"); else localStorage.removeItem("bymr.look");
    localStorage.setItem("bymr.yardWeather", weather);
  }, [look, weather]);
  return look;
};
S.ui = async (mode) => S.page.evaluate((mode) => {
  let st = document.getElementById("trailer-ui"); if (!st) { st = document.createElement("style"); st.id = "trailer-ui"; document.head.appendChild(st); }
  st.textContent = mode === "none" ? ".overlay, .perf-overlay { display: none !important; }"
    : mode === "modal" ? ".overlay > :not(.overlay__layer--modal), .perf-overlay { display: none !important; } .popup-backdrop { background: transparent !important; }"
    : "";
  return mode;
}, mode);
// Yard units (buildingdata X/Y) -> world, for camera framing. Origin measured on yardtester's yard (TH at -65,-70).
S.O = { yard: [1721, 919], attack: [2000, 1186] }; S.scene = "yard";
S.yw = (X, Y) => { const o = S.O[S.scene]; return [o[0] + Math.floor(X - Y), o[1] + Math.floor((X + Y) * 0.5)]; };
S.camY = async (X, Y, z) => { const [x, y] = S.yw(X, Y); return S.cam(x, y, z); };
S.w2s = async (x, y) => S.page.evaluate(([x, y]) => globalThis.__bymrCamera.worldToScreen ? globalThis.__bymrCamera.worldToScreen({ x, y }) : null, [x, y]);
S.home = async () => { const p = S.page; const stop = p.getByRole("button", { name: "Stop", exact: true }); if (await stop.isEnabled().catch(() => false)) { await stop.click(); await sleep(1500); } const back = p.getByRole("button", { name: "Back to yard", exact: true }); if (await back.isVisible().catch(() => false)) { await back.click(); await sleep(6000); return "home"; } const y = p.getByRole("button", { name: "Yard", exact: true }); if (await y.isVisible().catch(() => false)) { await y.click(); await sleep(6000); } return "home"; };
S.s2y = async (sx, sy) => { const w = await S.s2w(sx, sy); const o = S.O[S.scene]; const a = w.x - o[0], b = 2 * (w.y - o[1]); return [Math.round((a + b) / 2), Math.round((b - a) / 2)]; };
return "shoot-lib loaded";
