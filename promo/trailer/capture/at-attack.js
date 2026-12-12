// agenttester attacks yardtester's main yard (yardtester's caged champion defends). Leaves the army panel open, camera at 0.6.
await S.open(1920, 1080, 2);
await S.login("", "agenttester@test.com");
const p = S.page;
const prep = p.getByRole("button", { name: "Prepare defences" });
if (await prep.isVisible().catch(() => false)) { await prep.click(); await sleep(1500); }
await p.getByRole("button", { name: "Map", exact: true }).click(); await sleep(7000);
await p.mouse.click(728, 592); await sleep(2500);
await p.locator("button.mr2-cell__primary").click(); await sleep(4000);
await p.getByRole("button", { name: "Attack", exact: true }).last().click(); await sleep(3000);
const any = p.getByRole("button", { name: "Attack anyway" });
if (await any.isVisible().catch(() => false)) await any.click();
await sleep(8000);
await S.cam(1852, 1044, 0.6); await sleep(300);
return "ready";
