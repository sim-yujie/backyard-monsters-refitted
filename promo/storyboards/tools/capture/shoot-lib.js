// Extra helpers for board D stills (loaded after lib.js).
S.snap = async (name) => { const p = `${S.RAW}/look/${name}.png`; await S.page.screenshot({ path: p, scale: "css" }); return p; };
S.setLook = async (look, weather = "sunny") => {
  await S.page.goto("http://localhost:5371/");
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
return "shoot-lib loaded";
