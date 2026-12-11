// d04/d06: drop the test army on the open grass at the right and shoot the yard's defence.
const p = S.page;
await p.getByRole("button", { name: "Fill all" }).click(); await sleep(400);
for (let i = 0; i < 16; i++) { await p.mouse.click(1330 + (i % 4) * 35, 700 + Math.floor(i / 4) * 30); await sleep(100); }
const info = await p.evaluate(() => document.body.innerText.match(/\d+ attacking/g));
await S.ui("none");
fs.rmSync(`${S.RAW}/bait`, { recursive: true, force: true }); fs.mkdirSync(`${S.RAW}/bait`, { recursive: true });
for (let i = 0; i < 160; i++) { await p.screenshot({ path: `${S.RAW}/bait/b${String(i).padStart(3, "0")}.jpg`, quality: 88, scale: "css" }); await sleep(120); }
return info;
