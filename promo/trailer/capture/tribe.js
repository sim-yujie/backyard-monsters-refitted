// yardtester attacks the level-35 Abunakki camp (map cell next to the outposts); army panel open.
await S.open(1920, 1080, 2);
await S.login("");
const p = S.page;
const prep = p.getByRole("button", { name: "Prepare defences" });
if (await prep.isVisible().catch(() => false)) { await prep.click(); await sleep(1000); }
await p.getByRole("button", { name: "Map", exact: true }).click(); await sleep(7000);
await p.mouse.click(1020, 722); await sleep(2500);
await p.locator("button.mr2-cell__primary").click(); await sleep(4000);
await p.getByRole("button", { name: "Attack", exact: true }).last().click(); await sleep(9000);
return "attacking camp";
