// Champions: the Champion Cage's Mode tabs (Offensive / Defensive / Hybrid) clicked in turn; cage window already open.
const p = page, fps = 60;
const tab = (name) => p.locator("button, [role=tab]", { hasText: new RegExp("^" + name) }).first();
const plan = S.tabPlan ?? [[0.5, "Defensive"], [1.3, "Offensive"], [2.0, "Hybrid"]];
const r = await S.film(S.take ?? "cage", Math.round(fps * (S.secs ?? 2.6)), async (i) => {
  for (const [t, name] of plan) if (i === Math.round(t * fps)) await tab(name).click({ timeout: 2000 }).catch((e) => S.lastErr = String(e));
}, fps);
return r + " " + (S.lastErr ?? "") + " " + (await S.encode(S.take ?? "cage", fps));
