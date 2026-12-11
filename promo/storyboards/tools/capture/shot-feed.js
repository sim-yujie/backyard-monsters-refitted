// d07 gag: real "Feed now" on the level-1 Drull; fed Pokeys walk from their pen to the cage and burst.
await S.open(1920, 1080, 1);
await S.setLook("modern", "sunny");
await S.login("");
const p = S.page;
const prep = p.getByRole("button", { name: "Prepare defences" });
if (await prep.isVisible().catch(() => false)) { await prep.click(); await sleep(800); }
await S.cam(1725, 700, 1.4); await sleep(1200);
await p.mouse.click(960, 555); await sleep(1200);
await p.getByRole("button", { name: "Open Champion Cage" }).click(); await sleep(1500);
await p.getByRole("button", { name: "Feed now" }).click({ timeout: 5000 }); await sleep(300);
await p.keyboard.press("Escape"); await sleep(200);
await S.ui("none");
await S.cam(1713, 735, 2.5);
fs.mkdirSync(`${S.RAW}/feed`, { recursive: true });
await sleep(7000);
for (let i = 0; i < 90; i++) { await p.screenshot({ path: `${S.RAW}/feed/g${String(i).padStart(3, "0")}.jpg`, quality: 85, scale: "css" }); await sleep(150); }
return "feed shots";
