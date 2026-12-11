// Yard Planner flash (planner already open, UI shown): drag a tower across the yard, then switch to Blueprint.
const p = page;
const from = S.dragFrom ?? [530, 640], to = S.dragTo ?? [300, 760];
const fps = 60, n = Math.round(fps * (S.secs ?? 3));
const r = await S.film(S.take ?? "planner", n, async (i) => {
  const t = i / fps;
  if (i === 12) { await p.mouse.move(...from); await p.mouse.down(); }
  if (i > 12 && i <= 72) { const k = (i - 12) / 60, e = k * k * (3 - 2 * k); await p.mouse.move(from[0] + (to[0] - from[0]) * e, from[1] + (to[1] - from[1]) * e); }
  if (i === 80) await p.mouse.up();
  if (i === Math.round(fps * (S.bpAt ?? 1.8))) await p.getByRole("button", { name: "Blueprint", exact: true }).click({ timeout: 2000 }).catch(() => {});
}, fps);
return r + " " + (await S.encode(S.take ?? "planner", fps));
