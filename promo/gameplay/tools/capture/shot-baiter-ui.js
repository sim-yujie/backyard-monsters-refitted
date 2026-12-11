// Revamped #1: the Baiter's test window being filled (Clear, then rows set one by one), champion picked, Start test.
const p = page, fps = 60;
await p.getByRole("button", { name: "Clear", exact: true }).click(); await sleep(400);
const list = p.locator(".baiter__list"); await list.evaluate((el) => el.scrollTo(0, 0)); await sleep(300);
const inp = p.locator(".baiter__list input");
const plan = S.uiPlan ?? [[0.25, 0, 50], [0.55, 7, 20], [0.85, 11, 20], [1.15, 12, 20], [1.45, 16, 10]];
const champAt = S.champAt ?? 1.8, startAt = S.startAt ?? 2.4;
const r = await S.film(S.take ?? "baiterui", Math.round(fps * (S.secs ?? 3.6)), async (i) => {
  for (const [t, idx, n] of plan) if (i === Math.round(t * fps)) { await inp.nth(idx).fill(String(n)); await inp.nth(idx).dispatchEvent("change"); await inp.nth(idx).press("Tab").catch(() => {}); }
  if (i === Math.round(champAt * fps)) { const sel = p.locator(".baiter__champions select").first(); await sel.selectOption({ label: "Gorgo" }); }
  if (i === Math.round(startAt * fps)) await p.getByRole("button", { name: "Start test" }).click({ timeout: 3000 }).catch(() => {});
}, fps);
S.scene = "attack";
return r + " " + (await S.encode(S.take ?? "baiterui", fps));
