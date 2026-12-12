// Into yardtester's Inferno yard via the portal; returns any raid alert text.
await S.open(1920, 1080, 2);
await S.login("");
const p = S.page;
const prep = p.getByRole("button", { name: "Prepare defences" });
if (await prep.isVisible().catch(() => false)) { await prep.click(); await sleep(1000); }
await S.cam(1500, 700, 0.6); await sleep(800);
await p.mouse.click(490, 230); await sleep(1200);
await p.getByRole("button", { name: "Enter Cavern" }).click(); await sleep(12000);
for (let i = 0; i < 10; i++) {
  const t = await p.evaluate(() => document.querySelector(".popup-backdrop--alarm")?.textContent.slice(0, 300));
  if (t) return t;
  await p.getByRole("button", { name: /^OK$/ }).first().click({ timeout: 1000 }).catch(() => {});
  await sleep(1500);
}
await S.still("inferno3");
return "no alert";
