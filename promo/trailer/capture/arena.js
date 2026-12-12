// Opens the Champion Arena (dev ?arena=1) on yardtester's yard at 1280x720 x3 (3840x2160 frames).
await S.open(1280, 720, 3);
await S.login("&arena=1");
const p = S.page;
const prep = p.getByRole("button", { name: "Prepare defences" });
if (await prep.isVisible().catch(() => false)) { await prep.click(); await sleep(1000); }
for (let i = 0; i < 4; i++) { await p.keyboard.press("Escape"); await sleep(250); }
const click = (re) => p.evaluate((src) => { const r = new RegExp(src, "i"); const b = [...document.querySelectorAll("button")].find((x) => r.test((x.textContent || "").trim())); b?.click(); return Boolean(b); }, re.source);
await click(/^Fit$/); await sleep(600);
await p.mouse.click(585, 455); await sleep(800);
const t = await click(/test attack/); await sleep(800);
const a = await click(/^arena$/); await sleep(800);
await S.still("arena-setup");
return { t, a };
