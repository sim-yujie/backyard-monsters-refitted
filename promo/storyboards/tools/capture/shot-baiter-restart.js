// Back to the yard, open the Baiter test again with the same army, then frame the right side.
await S.open(1920, 1080, 1);
await S.setLook("modern", "sunny");
await S.login("");
const p = S.page;
for (const name of ["Prepare defences", "OK"]) { const b = p.getByRole("button", { name, exact: true }); if (await b.isVisible().catch(() => false)) { await b.click(); await sleep(800); } }
await S.cam(1575, 1150, 1.4); await sleep(1200);
await p.mouse.click(930, 640); await sleep(1200);
await p.getByRole("button", { name: "Test attack" }).click(); await sleep(2000);
await p.getByLabel("Pokey in the test").fill("140"); await p.getByLabel("Pokey in the test").press("Tab");
await p.getByLabel("Octo-ooze in the test").fill("50"); await p.getByLabel("Octo-ooze in the test").press("Tab"); await sleep(500);
await p.getByRole("button", { name: "Start test" }).click(); await sleep(6000);
const x = p.getByRole("button", { name: "×" }).first(); if (await x.isVisible().catch(() => false)) await x.click();
const w = await S.s2w(1560, 560);
const r = await S.cam(w.x, w.y, 1.6); await sleep(1000);
await S.snap("bait-frame");
return [w, r];
