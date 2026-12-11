// Build montage: the real "Collect all" on the repaired Modern yard.
await S.open(1920, 1080, 1);
await S.setLook("modern", "sunny");
await S.login("");
const p = S.page;
for (const name of ["Prepare defences", "OK"]) { const b = p.getByRole("button", { name, exact: true }); if (await b.isVisible().catch(() => false)) { await b.click(); await sleep(800); } }
await S.cam(1725, 860, 1.15); await sleep(1500);
await p.getByRole("button", { name: /Collect all/ }).click();
await S.ui("none");
fs.rmSync(`${S.RAW}/collect`, { recursive: true, force: true }); fs.mkdirSync(`${S.RAW}/collect`, { recursive: true });
for (let i = 0; i < 25; i++) { await p.screenshot({ path: `${S.RAW}/collect/c${String(i).padStart(3, "0")}.jpg`, quality: 88, scale: "css" }); await sleep(100); }
return "collect";
