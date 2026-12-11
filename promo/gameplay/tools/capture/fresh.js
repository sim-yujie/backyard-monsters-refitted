// Fresh Baiter test: back to the yard (HUD "Yard"), open the Baiter's test window, set the army, start.
// S.army = [[index, count], ...] (card order: 0 Pokey, 1 Octo-ooze ...), S.champ = {name, mode} optional.
const p = page;
await page.clock.resume().catch(() => {});
await S.ui("");
const lp = p.getByRole("button", { name: "Leave planner", exact: true });
if (await lp.isVisible().catch(() => false)) { await lp.click(); await sleep(1500); for (const n of ["Leave", "Discard", "Yes", "OK"]) { const b = p.getByRole("button", { name: n, exact: true }); if (await b.isVisible().catch(() => false)) { await b.click(); await sleep(1000); } } }
await p.evaluate(() => globalThis.__ownYard("main")); await sleep(9000);
for (const n of ["Prepare defences", "OK", "Close"]) { const b = p.getByRole("button", { name: n, exact: true }); if (await b.isVisible().catch(() => false)) { await b.click(); await sleep(800); } }
S.scene = "yard";
await S.camY(S.baiterXY?.[0] ?? 200, S.baiterXY?.[1] ?? 350, 2.8); await sleep(2500);
const ta = p.getByRole("button", { name: "Test attack" });
for (let k = 0; k < 4 && !(await ta.isVisible().catch(() => false)); k++) { await p.mouse.click(960, 580); await sleep(2500); }
await ta.click(); await sleep(1500);
await p.getByRole("button", { name: "Clear", exact: true }).click().catch(() => {}); await sleep(200);
await p.getByRole("button", { name: "All max" }).click(); await sleep(300);
const inp = p.locator(".baiter__list input");
for (const [i, n] of S.army ?? [[0, 100], [1, 80]]) { await inp.nth(i).fill(String(n)); await inp.nth(i).press("Tab"); }
if (S.champSetup) await S.champSetup(p);
await sleep(300);
const size = await p.locator(".baiter__size").first().innerText().catch(() => "?");
if (S.noStart) return size;
await p.getByRole("button", { name: "Start test" }).click(); await sleep(6000);
S.scene = "attack";
return size + " started " + (await p.evaluate(() => !!globalThis.__attackBattle));
