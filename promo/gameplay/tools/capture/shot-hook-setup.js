// Hook: reload, open the Baiter's test window, max levels, 100 Pokeys + 80 Octo-oozes, start the test.
if (!S.keep) await S.open(1920, 1080, 2);
if (!S.keep) await S.setLook("modern", "sunny");
if (!S.keep) await S.login("");
const p = S.page;
for (const name of ["Prepare defences", "OK"]) { const b = p.getByRole("button", { name, exact: true }); if (await b.isVisible().catch(() => false)) { await b.click(); await sleep(800); } }
S.scene = "yard"; await S.camY(200, 350, 1.4); await sleep(2500);
const ta = p.getByRole("button", { name: "Test attack" });
for (let k = 0; k < 4 && !(await ta.isVisible().catch(() => false)); k++) { await p.mouse.click(960, 580); await sleep(2500); }
await ta.click(); await sleep(1500);
await p.getByRole("button", { name: "All max" }).click(); await sleep(300);
const inp = p.locator(".baiter__list input");
await inp.nth(0).fill(String(S.hookArmy?.[0] ?? 100)); await inp.nth(0).press("Tab");
await inp.nth(1).fill(String(S.hookArmy?.[1] ?? 80)); await inp.nth(1).press("Tab");
await p.getByRole("button", { name: "Start test" }).click(); await sleep(6000);
S.scene = "attack";
await p.getByRole("button", { name: "Fill all" }).click(); await sleep(300);
return await p.locator(".baiter__size, [class*=army]").first().innerText().catch(() => "?");
