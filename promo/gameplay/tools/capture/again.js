// Stop the running Baiter test and start it again with the same army (the report's "Test again").
const p = page;
await page.clock.resume().catch(() => {});
const stop = p.getByRole("button", { name: "Stop", exact: true });
if (await stop.isEnabled().catch(() => false)) { await stop.click(); await sleep(2500); }
const again = p.getByRole("button", { name: S.againBtn ?? "Test again", exact: true });
await again.waitFor({ timeout: 20000 }); await again.click(); await sleep(6000);
if (S.againBtn === "Change army") return "changing";
const fa = p.getByRole("button", { name: "Fill all" }); if (await fa.isVisible().catch(() => false)) { await fa.click(); await sleep(300); }
return await p.evaluate(() => !!globalThis.__attackBattle);
