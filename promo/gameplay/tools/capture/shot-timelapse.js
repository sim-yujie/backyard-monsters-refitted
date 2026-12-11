// Timelapse: stage S.stage was written to the DB by stage.mjs; reload the own yard and film S.secs at one fixed camera.
const p = page;
await page.clock.resume().catch(() => {});
await S.ui("");
await p.evaluate(() => globalThis.__ownYard("main")); await sleep(9000);
for (const n of ["Prepare defences", "OK", "Close"]) { const b = p.getByRole("button", { name: n, exact: true }); if (await b.isVisible().catch(() => false)) { await b.click(); await sleep(800); } }
await p.keyboard.press("Escape").catch(() => {});
S.scene = "yard";
await S.ui("none");
await S.camY(S.tlCam[0], S.tlCam[1], S.tlCam[2]); await sleep(3000);
const r = await S.film(S.take, Math.round((S.secs ?? 1.2) * 60), null, 60);
return r + " " + (await S.encode(S.take, 60));
