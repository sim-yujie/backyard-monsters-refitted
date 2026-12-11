// d04/d06 payoff: a real wild monster raid on the repaired Modern yard ("Engage now").
await S.open(1920, 1080, 1);
await S.setLook("modern", "sunny");
await S.login("");
const p = S.page;
const eng = p.getByRole("button", { name: "Engage now" });
await eng.waitFor({ timeout: 20000 });
await eng.click(); await sleep(4000);
await S.ui("none");
await S.cam(1725, 860, 0.95);
fs.mkdirSync(`${S.RAW}/raid`, { recursive: true });
for (let i = 0; i < 300; i++) { await p.screenshot({ path: `${S.RAW}/raid/r${String(i).padStart(3, "0")}.jpg`, quality: 85, scale: "css" }); await sleep(250); }
return "raid shots";
