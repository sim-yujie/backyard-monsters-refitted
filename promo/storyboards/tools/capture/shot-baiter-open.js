// Open the Wild Monster Baiter's "Test attack" window on the repaired Modern yard.
await S.open(1920, 1080, 1);
await S.setLook("modern", "sunny");
await S.login("");
const p = S.page;
for (const name of ["Prepare defences", "OK"]) { const b = p.getByRole("button", { name, exact: true }); if (await b.isVisible().catch(() => false)) { await b.click(); await sleep(800); } }
await S.cam(1575, 1150, 1.4); await sleep(1200);
await p.mouse.click(930, 640); await sleep(1200);
await p.getByRole("button", { name: "Test attack" }).click(); await sleep(2000);
await S.snap("baiter-win");
return await p.evaluate(() => [...document.querySelectorAll(".overlay__layer--modal button, .overlay__layer--modal input")].filter(b => b.offsetParent).map(b => (b.textContent.trim() || b.getAttribute("aria-label") || b.type)).slice(0, 80));
